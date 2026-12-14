import { createClient } from "@supabase/supabase-js";
import { sendOrderStatusEmailByOrderNo } from "@/lib/order-email";
import {
  getPeachCheckoutStatus,
  isPeachSuccessCode,
  peachParam,
  verifyPeachPayloadSignature,
  verifyPeachWebhookHeaders,
} from "@/lib/peach";

/**
 * Parse Peach notify / shopperResult form or JSON body.
 * @param {string} raw
 * @param {{ contentType?: string, webhookHeaders?: object, requireSignature?: boolean }} [opts]
 */
export function parsePeachIncoming(raw, opts = {}) {
  const contentType = opts.contentType || "";
  /** @type {Record<string, string>} */
  let params = {};

  if (contentType.includes("application/json")) {
    try {
      const json = JSON.parse(raw || "{}");
      params = flattenPeachJson(json);
    } catch {
      return { ok: false, error: "Invalid JSON" };
    }
  } else {
    params = Object.fromEntries(new URLSearchParams(raw || ""));
  }

  if (opts.webhookHeaders && process.env.PEACH_WEBHOOK_SECRET) {
    const headerOk = verifyPeachWebhookHeaders({
      ...opts.webhookHeaders,
      secret: process.env.PEACH_WEBHOOK_SECRET,
    });
    if (!headerOk) {
      return { ok: false, error: "Invalid webhook signature headers" };
    }
  }

  const secret = process.env.PEACH_SECRET_TOKEN;
  const requireSignature = opts.requireSignature !== false && Boolean(secret);
  if (requireSignature) {
    if (!params.signature) {
      return { ok: false, error: "Missing Peach signature" };
    }
    if (!verifyPeachPayloadSignature(params, secret)) {
      return { ok: false, error: "Invalid Peach signature" };
    }
  }

  const resultCode = peachParam(params, "result.code") || peachParam(params, "result_code");
  const resultDescription =
    peachParam(params, "result.description") || peachParam(params, "result_description");
  const merchantTransactionId = peachParam(params, "merchantTransactionId");
  const checkoutId = peachParam(params, "checkoutId");
  const transactionId = peachParam(params, "id");
  const amount = peachParam(params, "amount");
  const orderNo =
    peachParam(params, "customParameters[order_no]") ||
    peachParam(params, "customParameters.order_no") ||
    "";

  return {
    ok: true,
    success: isPeachSuccessCode(resultCode),
    resultCode,
    resultDescription,
    merchantTransactionId,
    checkoutId,
    transactionId,
    amount,
    orderNo,
    params,
  };
}

/** Flatten nested JSON into dotted keys. */
function flattenPeachJson(obj, prefix = "", out = {}) {
  if (!obj || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v != null && typeof v === "object" && !Array.isArray(v)) {
      flattenPeachJson(v, key, out);
    } else {
      out[key] = v == null ? "" : String(v);
    }
  }
  return out;
}

/**
 * Confirm payment with Peach's status API, then mark the order paid.
 * Never trusts the browser redirect alone.
 */
export async function confirmAndMarkPeachPaid({
  checkoutId,
  merchantTransactionId,
  orderNo,
  claimedAmount,
}) {
  if (!checkoutId && !merchantTransactionId) {
    return { ok: false, reason: "missing_ids" };
  }

  // Authoritative check against Peach
  let status = null;
  if (checkoutId) {
    try {
      status = await getPeachCheckoutStatus(checkoutId);
    } catch (e) {
      console.error("[peach] status query failed", e);
      return { ok: false, reason: "status_query_failed", error: e?.message };
    }
    if (!status.success) {
      if (status.open || status.status === "processing" || status.status === "requires_customer_action") {
        return { ok: false, reason: "pending", resultCode: status.resultCode || status.status };
      }
      return { ok: false, reason: "not_successful", resultCode: status.resultCode };
    }
  }

  const txId = status?.merchantTransactionId || merchantTransactionId;
  const amount = status?.amount || claimedAmount;
  const paymentRef = status?.transactionId || status?.checkoutId || checkoutId || txId;

  return markPeachOrderPaid({
    merchantTransactionId: txId,
    orderNo,
    paymentRef,
    amount,
    checkoutId: status?.checkoutId || checkoutId,
  });
}

/**
 * Mark an order paid after verified Peach success.
 * Enforces amount match and payment_ref ownership.
 */
export async function markPeachOrderPaid({
  merchantTransactionId,
  orderNo,
  paymentRef,
  amount,
  checkoutId,
}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return { ok: false, reason: "no_supabase" };

  const sb = createClient(url, serviceKey, { auth: { persistSession: false } });

  let existing = null;
  if (merchantTransactionId) {
    const { data } = await sb
      .from("orders")
      .select("id,order_no,status,total_cents,payment_ref,delivery")
      .eq("payment_ref", merchantTransactionId)
      .maybeSingle();
    existing = data;
  }
  // Fallback: checkoutId stored on delivery.peach
  if (!existing && checkoutId) {
    const { data: rows } = await sb
      .from("orders")
      .select("id,order_no,status,total_cents,payment_ref,delivery")
      .eq("payment_provider", "peach")
      .in("status", ["pending", "quote_accepted", "quote_sent", "paid"])
      .limit(80);
    existing =
      (rows || []).find(
        (r) =>
          r.delivery?.peach?.checkoutId === checkoutId ||
          r.delivery?.peach?.paymentId === checkoutId ||
          r.payment_ref === checkoutId
      ) || null;
  }
  if (!existing && orderNo) {
    const { data } = await sb
      .from("orders")
      .select("id,order_no,status,total_cents,payment_ref,delivery")
      .eq("order_no", orderNo)
      .maybeSingle();
    existing = data;
    // Refuse if this order was started under a different merchant tx
    if (
      existing?.payment_ref &&
      merchantTransactionId &&
      existing.payment_ref !== merchantTransactionId
    ) {
      console.warn("[peach] payment_ref mismatch", {
        order: existing.order_no,
        expected: existing.payment_ref,
        got: merchantTransactionId,
      });
      return { ok: false, reason: "payment_ref_mismatch" };
    }
  }
  if (!existing) return { ok: false, reason: "order_not_found" };

  if (amount != null && amount !== "" && existing.total_cents != null) {
    const paidCents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(paidCents) || Math.abs(paidCents - existing.total_cents) > 1) {
      console.error("[peach] amount mismatch — refusing to mark paid", {
        paidCents,
        expected: existing.total_cents,
        order: existing.order_no,
      });
      return { ok: false, reason: "amount_mismatch" };
    }
  }

  const alreadyPaid = existing.status === "paid";
  const delivery = {
    ...(existing.delivery && typeof existing.delivery === "object" ? existing.delivery : {}),
    peach: {
      ...(existing.delivery?.peach || {}),
      checkoutId: checkoutId || existing.delivery?.peach?.checkoutId || null,
      paidRef: paymentRef || merchantTransactionId,
      verifiedAt: new Date().toISOString(),
    },
  };

  await sb
    .from("orders")
    .update({
      status: "paid",
      payment_provider: "peach",
      payment_ref: paymentRef || merchantTransactionId || existing.payment_ref,
      paid_at: new Date().toISOString(),
      delivery,
    })
    .eq("id", existing.id);

  if (!alreadyPaid) {
    await sendOrderStatusEmailByOrderNo(sb, existing.order_no, "paid").catch(() => {});
  }

  return { ok: true, orderNo: existing.order_no, alreadyPaid };
}
