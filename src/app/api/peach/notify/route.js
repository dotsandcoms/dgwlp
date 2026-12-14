import { NextResponse } from "next/server";
import { confirmAndMarkPeachPaid, parsePeachIncoming } from "@/lib/peach-order";
import {
  peachOrchestrationConfigured,
  verifyPeachOrchestrationWebhook,
} from "@/lib/peach-orchestration";

/**
 * POST /api/peach/notify
 * Classic Checkout webhook or Orchestration signed JSON events.
 * Must return 200 or Peach retries.
 */
export async function POST(req) {
  try {
    const raw = await req.text();

    if (peachOrchestrationConfigured()) {
      const sig =
        req.headers.get("x-webhook-signature-512") ||
        req.headers.get("X-Webhook-Signature-512") ||
        "";
      const hashKey = process.env.PEACH_PAYMENT_RESPONSE_HASH_KEY;
      if (hashKey) {
        if (!verifyPeachOrchestrationWebhook(raw, sig, hashKey)) {
          console.warn("[peach/notify] invalid orchestration signature");
          return new NextResponse("Invalid webhook", { status: 401 });
        }
      } else if (sig) {
        console.warn("[peach/notify] orchestration signature present but PEACH_PAYMENT_RESPONSE_HASH_KEY unset");
      }

      let event = {};
      try {
        event = JSON.parse(raw || "{}");
      } catch {
        return new NextResponse("Invalid JSON", { status: 400 });
      }

      const obj = event?.content?.object || event;
      const paymentId = obj.payment_id || event.payment_id || "";
      const status = obj.status || "";
      const orderNo = obj.metadata?.order_no || obj.merchant_order_reference_id || "";
      const amountMajor =
        obj.amount_received != null
          ? String(Number(obj.amount_received) / 100)
          : obj.amount != null
            ? String(Number(obj.amount) / 100)
            : "";

      if (paymentId && (status === "succeeded" || event.event_type === "payment_succeeded")) {
        const result = await confirmAndMarkPeachPaid({
          checkoutId: paymentId,
          merchantTransactionId: paymentId,
          orderNo,
          claimedAmount: amountMajor,
        });
        if (!result.ok && result.reason === "status_query_failed") {
          return new NextResponse("RETRY", { status: 503 });
        }
        if (!result.ok && result.reason !== "not_successful" && result.reason !== "pending") {
          console.warn("[peach/notify] orchestration mark failed", result);
        }
      }

      return new NextResponse("OK", { status: 200 });
    }

    const reqUrl = new URL(req.url);
    const publicUrl = `${(process.env.NEXT_PUBLIC_SITE_URL || reqUrl.origin).replace(/\/$/, "")}/api/peach/notify`;

    const parsed = parsePeachIncoming(raw, {
      contentType: req.headers.get("content-type") || "",
      requireSignature: Boolean(process.env.PEACH_SECRET_TOKEN),
      webhookHeaders: {
        timestamp: req.headers.get("x-webhook-timestamp"),
        webhookId: req.headers.get("x-webhook-id"),
        signature: req.headers.get("x-webhook-signature"),
        url: publicUrl,
        rawBody: raw,
      },
    });

    if (!parsed.ok) {
      console.warn("[peach/notify] rejected", parsed.error);
      return new NextResponse(parsed.error || "Invalid webhook", { status: 401 });
    }

    if (parsed.success && parsed.checkoutId) {
      const result = await confirmAndMarkPeachPaid({
        checkoutId: parsed.checkoutId,
        merchantTransactionId: parsed.merchantTransactionId,
        orderNo: parsed.orderNo,
        claimedAmount: parsed.amount,
      });
      if (!result.ok && result.reason !== "not_successful") {
        console.warn("[peach/notify] mark failed", result);
        if (result.reason === "status_query_failed") {
          return new NextResponse("RETRY", { status: 503 });
        }
      }
    }

    return new NextResponse("OK", { status: 200 });
  } catch (e) {
    console.error("[peach/notify]", e);
    return new NextResponse("ERROR", { status: 500 });
  }
}
