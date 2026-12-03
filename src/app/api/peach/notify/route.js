import { NextResponse } from "next/server";
import { confirmAndMarkPeachPaid, parsePeachIncoming } from "@/lib/peach-order";

/**
 * POST /api/peach/notify
 * Peach Checkout webhook. Must return 200 or Peach retries for up to 30 days.
 * https://developer.peachpayments.com/docs/checkout-webhooks
 */
export async function POST(req) {
  try {
    const raw = await req.text();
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

    // Only act on terminal success — ignore created/pending/cancelled noise
    if (parsed.success && parsed.checkoutId) {
      const result = await confirmAndMarkPeachPaid({
        checkoutId: parsed.checkoutId,
        merchantTransactionId: parsed.merchantTransactionId,
        orderNo: parsed.orderNo,
        claimedAmount: parsed.amount,
      });
      if (!result.ok && result.reason !== "not_successful") {
        console.warn("[peach/notify] mark failed", result);
        // 200 still — avoid infinite retries for amount_mismatch / not_found after investigation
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
