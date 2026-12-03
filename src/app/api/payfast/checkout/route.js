import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  buildPayfastCheckoutFields,
  getPayfastConfig,
  payfastConfigured,
} from "@/lib/payfast";
import { clientIp, rateLimit } from "@/lib/rate-limit";

/**
 * POST /api/payfast/checkout
 * Body: { orderNo }
 * Returns signed form fields + action URL for client-side POST redirect.
 */
export async function POST(req) {
  try {
    const cfg = await getPayfastConfig();
    if (!payfastConfigured(cfg)) {
      return NextResponse.json(
        { error: "PayFast is not configured. Add sandbox merchant id/key in admin or .env.local." },
        { status: 503 }
      );
    }

    const ip = clientIp(req);
    const limited = rateLimit(`payfast-checkout:${ip}`, { limit: 10, windowMs: 10 * 60_000 });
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
      .select("id,order_no,user_id,email,status,total_cents,delivery")
      .eq("order_no", orderNo)
      .maybeSingle();

    if (orderErr) throw orderErr;
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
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

    const site = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
    const delivery = order.delivery || {};
    const nameParts = String(delivery.name || userData.user.user_metadata?.full_name || "").trim().split(/\s+/);

    const checkout = buildPayfastCheckoutFields({
      cfg,
      orderNo: order.order_no,
      amount,
      itemName: `DGWLP order ${order.order_no}`,
      email: order.email || userData.user.email || "",
      nameFirst: nameParts[0] || "Customer",
      nameLast: nameParts.slice(1).join(" ") || "Shopper",
      siteUrl: site,
    });

    await sb
      .from("orders")
      .update({
        status: "pending",
        payment_provider: "payfast",
      })
      .eq("id", order.id);

    return NextResponse.json({ ok: true, ...checkout });
  } catch (e) {
    console.error("[payfast/checkout]", e);
    return NextResponse.json({ error: e?.message || "Could not start PayFast checkout" }, { status: 500 });
  }
}
