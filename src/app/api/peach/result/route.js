import { NextResponse } from "next/server";
import { confirmAndMarkPeachPaid, parsePeachIncoming } from "@/lib/peach-order";

function siteBase() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
}

/**
 * POST /api/peach/result
 * shopperResultUrl — Peach POSTs here after checkout.
 * We verify the payload signature (if configured) AND re-query Peach status before marking paid.
 */
export async function POST(req) {
  try {
    const raw = await req.text();
    const parsed = parsePeachIncoming(raw, {
      contentType: req.headers.get("content-type") || "",
      // Signature required whenever secret token is configured
      requireSignature: Boolean(process.env.PEACH_SECRET_TOKEN),
    });

    if (!parsed.ok) {
      console.warn("[peach/result] rejected", parsed.error);
      return NextResponse.redirect(`${siteBase()}/checkout?peach=invalid`, 303);
    }

    if (parsed.checkoutId) {
      const result = await confirmAndMarkPeachPaid({
        checkoutId: parsed.checkoutId,
        merchantTransactionId: parsed.merchantTransactionId,
        orderNo: parsed.orderNo,
        claimedAmount: parsed.amount,
      });
      if (result.ok) {
        return NextResponse.redirect(`${siteBase()}/order/success?peach=paid`, 303);
      }
      if (result.reason === "not_successful") {
        const cancelled = /cancel/i.test(parsed.resultDescription || "") || String(parsed.resultCode || "").startsWith("100.396");
        return NextResponse.redirect(`${siteBase()}/checkout?peach=${cancelled ? "cancelled" : "failed"}`, 303);
      }
      console.warn("[peach/result] confirm failed", result);
      return NextResponse.redirect(`${siteBase()}/checkout?peach=error`, 303);
    }

    if (parsed.success) {
      // No checkoutId — cannot safely verify; refuse to mark paid
      console.warn("[peach/result] success payload missing checkoutId");
    }

    const cancelled = /cancel/i.test(parsed.resultDescription || "") || String(parsed.resultCode || "").startsWith("100.396");
    return NextResponse.redirect(`${siteBase()}/checkout?peach=${cancelled ? "cancelled" : "failed"}`, 303);
  } catch (e) {
    console.error("[peach/result]", e);
    return NextResponse.redirect(`${siteBase()}/checkout?peach=error`, 303);
  }
}

export async function GET() {
  return NextResponse.redirect(`${siteBase()}/checkout`, 303);
}
