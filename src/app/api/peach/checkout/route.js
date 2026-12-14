import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  peachConfigured,
  peachOrchestrationConfigured,
  createPeachCheckout,
  newPeachMerchantTxId,
  peachInvoiceId,
} from "@/lib/peach";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { requestSiteOrigin } from "@/lib/security";

/**
 * POST /api/peach/checkout
 * Body: { orderNo: string }
 * Creates a Peach Hosted Checkout session for a pending order and returns redirectUrl.
 */
export async function POST(req) {
  try {
    if (!peachConfigured()) {
      return NextResponse.json(
        { error: "Peach Payments is not configured. Add sandbox credentials to .env.local." },
        { status: 503 }
      );
    }
    if (!peachOrchestrationConfigured() && !process.env.PEACH_SECRET_TOKEN) {
      return NextResponse.json(
        { error: "PEACH_SECRET_TOKEN is required to verify payment callbacks securely." },
        { status: 503 }
      );
    }

    const ip = clientIp(req);
    const limited = rateLimit(`peach-checkout:${ip}`, { limit: 10, windowMs: 10 * 60_000 });
    if (!limited.ok) {
      return NextResponse.json({ error: "Too many payment attempts" }, { status: 429 });
    }

    const body = await req.json().catch(() => ({}));
    const orderNo = String(body.orderNo || body.order_no || "").trim();
    if (!orderNo) {
      return NextResponse.json({ error: "orderNo is required" }, { status: 400 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !serviceKey || !anon) {
      return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
    }

    const authHeader = req.headers.get("authorization") || "";
    const jwt = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!jwt) {
      return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    }

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    }

    const sb = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: order, error: orderErr } = await sb
      .from("orders")
      .select("id,order_no,user_id,email,status,total_cents,delivery,payment_provider")
      .eq("order_no", orderNo)
      .maybeSingle();

    if (orderErr) throw orderErr;
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (order.user_id && order.user_id !== userData.user.id) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (order.status === "paid") {
      return NextResponse.json({ error: "Order is already paid" }, { status: 400 });
    }
    if (!["pending", "quote_accepted", "quote_sent"].includes(order.status)) {
      return NextResponse.json({ error: `Order cannot be paid (status: ${order.status})` }, { status: 400 });
    }

    const amount = (order.total_cents || 0) / 100;
    if (!(amount > 0)) {
      return NextResponse.json({ error: "Order total must be greater than zero" }, { status: 400 });
    }

    const site = requestSiteOrigin(req);
    const merchantTransactionId = newPeachMerchantTxId();
    const orderDelivery = order.delivery && typeof order.delivery === "object" ? order.delivery : {};
    const nameParts = String(orderDelivery.name || userData.user.user_metadata?.full_name || "").trim().split(/\s+/);
    const givenName = nameParts[0] || "Customer";
    const surname = nameParts.slice(1).join(" ") || "Shopper";

    const billingAddress = {
      line1: orderDelivery.street || orderDelivery.line1 || undefined,
      line2: orderDelivery.suburb || orderDelivery.line2 || undefined,
      city: orderDelivery.city || undefined,
      state: orderDelivery.province || undefined,
      zip: orderDelivery.postal || undefined,
      country: (orderDelivery.countryCode || (orderDelivery.destination === "international" ? undefined : "ZA")),
      first_name: givenName.slice(0, 48),
      last_name: surname.slice(0, 48),
    };

    const checkout = await createPeachCheckout({
      amount,
      amountCents: order.total_cents,
      currency: "ZAR",
      orderNo: order.order_no,
      email: order.email || userData.user.email || undefined,
      merchantTransactionId,
      merchantInvoiceId: peachInvoiceId(order.order_no),
      shopperResultUrl: `${site}/api/peach/result`,
      // Localhost notify URLs only work via a public tunnel; production should set NEXT_PUBLIC_SITE_URL.
      notificationUrl: site.includes("localhost") ? undefined : `${site}/api/peach/notify`,
      siteUrl: site,
      customer: {
        merchantCustomerId: String(userData.user.id).replace(/-/g, "").slice(0, 32),
        givenName: givenName.slice(0, 48),
        surname: surname.slice(0, 48),
        email: order.email || userData.user.email || undefined,
        mobile: orderDelivery.phone || undefined,
        billing: { address: billingAddress, email: order.email || userData.user.email || undefined, phone: orderDelivery.phone || undefined },
        shipping: { address: billingAddress },
      },
      customParameters: {
        order_no: order.order_no,
      },
    });

    const paymentRef = checkout.paymentId || merchantTransactionId;
    const delivery = {
      ...orderDelivery,
      peach: {
        checkoutId: checkout.checkoutId || null,
        paymentId: checkout.paymentId || checkout.checkoutId || null,
        merchantTransactionId: paymentRef,
        startedAt: new Date().toISOString(),
      },
    };

    // Keep/restore pending while the customer is on Peach Checkout (matches admin status flow).
    await sb
      .from("orders")
      .update({
        status: "pending",
        payment_provider: "peach",
        payment_ref: paymentRef,
        delivery,
      })
      .eq("id", order.id);

    return NextResponse.json({
      ok: true,
      redirectUrl: checkout.redirectUrl,
      checkoutId: checkout.checkoutId,
      merchantTransactionId,
    });
  } catch (e) {
    console.error("[peach/checkout]", e);
    const raw = e?.message || "Could not start Peach checkout";
    const error = /PhoneDetails|Json deserialize error/i.test(raw)
      ? "Could not start Peach checkout with the mobile number on this order. Please try again or contact us."
      : raw;
    return NextResponse.json({ error }, { status: 500 });
  }
}
