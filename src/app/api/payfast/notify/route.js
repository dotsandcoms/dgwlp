import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendOrderStatusEmailByOrderNo } from "@/lib/order-email";
import {
  generatePayfastSignature,
  getPayfastConfig,
  validatePayfastItn,
} from "@/lib/payfast";
import { clientIp, rateLimit } from "@/lib/rate-limit";

/**
 * PayFast ITN — verify signature, server-validate, amount-match, then mark paid.
 * https://developers.payfast.co.za/docs#step_4_confirm_payment
 */
export async function POST(req) {
  try {
    const ip = clientIp(req);
    const limited = rateLimit(`payfast-itn:${ip}`, { limit: 60, windowMs: 60_000 });
    if (!limited.ok) {
      return new NextResponse("Too many requests", { status: 429 });
    }

    const bodyText = await req.text();
    const params = Object.fromEntries(new URLSearchParams(bodyText));
    const cfg = await getPayfastConfig();

    const receivedSig = String(params.signature || "");
    // ITN signature uses posted field order (URLSearchParams insertion order)
    const ordered = {};
    for (const [k, v] of new URLSearchParams(bodyText)) {
      if (k === "signature") continue;
      ordered[k] = v;
    }
    const expectedSig = generatePayfastSignature(ordered, cfg.passphrase);
    if (!receivedSig || expectedSig !== receivedSig) {
      console.warn("[payfast/notify] bad signature");
      return new NextResponse("Invalid signature", { status: 401 });
    }

    // Confirm merchant id matches our account
    if (cfg.merchantId && params.merchant_id && params.merchant_id !== cfg.merchantId) {
      console.warn("[payfast/notify] merchant_id mismatch");
      return new NextResponse("Invalid merchant", { status: 401 });
    }

    const valid = await validatePayfastItn(params, cfg.sandbox);
    if (!valid) {
      console.warn("[payfast/notify] PayFast validate returned INVALID");
      return new NextResponse("Invalid ITN", { status: 401 });
    }

    const orderNo = params.m_payment_id;
    const paymentRef = params.pf_payment_id;
    const status = params.payment_status;
    const amountGross = params.amount_gross;

    if (status !== "COMPLETE" || !orderNo) {
      return new NextResponse("OK", { status: 200 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) {
      return new NextResponse("OK", { status: 200 });
    }

    const sb = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: existing } = await sb
      .from("orders")
      .select("id,status,total_cents,order_no")
      .eq("order_no", orderNo)
      .maybeSingle();

    if (!existing) {
      console.warn("[payfast/notify] order not found", orderNo);
      return new NextResponse("OK", { status: 200 });
    }

    if (amountGross != null && existing.total_cents != null) {
      const paidCents = Math.round(Number(amountGross) * 100);
      if (!Number.isFinite(paidCents) || Math.abs(paidCents - existing.total_cents) > 1) {
        console.error("[payfast/notify] amount mismatch", {
          paidCents,
          expected: existing.total_cents,
          orderNo,
        });
        return new NextResponse("Amount mismatch", { status: 400 });
      }
    }

    const alreadyPaid = existing.status === "paid";
    await sb
      .from("orders")
      .update({
        status: "paid",
        payment_provider: "payfast",
        payment_ref: paymentRef || orderNo,
        paid_at: new Date().toISOString(),
      })
      .eq("id", existing.id);

    if (!alreadyPaid) {
      await sendOrderStatusEmailByOrderNo(sb, existing.order_no, "paid").catch(() => {});
    }

    return new NextResponse("OK", { status: 200 });
  } catch (e) {
    console.error("[payfast/notify]", e);
    return new NextResponse("ERROR", { status: 500 });
  }
}
