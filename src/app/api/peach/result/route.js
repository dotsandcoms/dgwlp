import { NextResponse } from "next/server";
import { confirmAndMarkPeachPaid, parsePeachIncoming } from "@/lib/peach-order";
import {
  peachOrchestrationConfigured,
  verifyPeachOrchestrationReturnSignature,
} from "@/lib/peach-orchestration";
import { requestSiteOrigin } from "@/lib/security";

function siteBase(req) {
  return requestSiteOrigin(req);
}

function redirectPaid(req) {
  return NextResponse.redirect(`${siteBase(req)}/order/success?peach=paid`, 303);
}
function redirectCheckout(req, flag) {
  return NextResponse.redirect(`${siteBase(req)}/checkout?peach=${flag}`, 303);
}

/**
 * Orchestration return_url. Browser params are a hint only — we re-query Peach.
 * @param {Record<string, string>} params
 */
async function handleOrchestrationReturn(req, params) {
  const paymentId = params.payment_id || params.paymentId || "";
  if (!paymentId) return redirectCheckout(req, "invalid");

  verifyPeachOrchestrationReturnSignature(params);

  const result = await confirmAndMarkPeachPaid({
    checkoutId: paymentId,
    merchantTransactionId: paymentId,
    orderNo: params.order_no || "",
    claimedAmount: params.amount ? String(Number(params.amount) / 100) : undefined,
  });

  if (result.ok) return redirectPaid(req);
  if (result.reason === "pending") {
    return NextResponse.redirect(`${siteBase(req)}/order/success?peach=pending`, 303);
  }
  if (result.reason === "not_successful") {
    const status = String(params.status || result.resultCode || "");
    const cancelled = /cancel/i.test(status) || status === "cancelled";
    return redirectCheckout(req, cancelled ? "cancelled" : "failed");
  }
  console.warn("[peach/result] orchestration confirm failed", result);
  return redirectCheckout(req, "error");
}

async function paramsFromRequest(req) {
  const url = new URL(req.url);
  /** @type {Record<string, string>} */
  const params = {};
  url.searchParams.forEach((v, k) => {
    params[k] = v;
  });
  if (req.method === "POST") {
    const raw = await req.text();
    const ct = req.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      try {
        const json = JSON.parse(raw || "{}");
        for (const [k, v] of Object.entries(json)) {
          if (v != null && typeof v !== "object") params[k] = String(v);
        }
      } catch {
        /* ignore */
      }
    } else {
      for (const [k, v] of new URLSearchParams(raw || "")) params[k] = v;
    }
    return { params, raw };
  }
  return { params, raw: "" };
}

async function handleClassic(req, raw) {
  const parsed = parsePeachIncoming(raw, {
    contentType: req.headers.get("content-type") || "",
    requireSignature: Boolean(process.env.PEACH_SECRET_TOKEN),
  });

  if (!parsed.ok) {
    console.warn("[peach/result] rejected", parsed.error);
    return redirectCheckout(req, "invalid");
  }

  if (parsed.checkoutId) {
    const result = await confirmAndMarkPeachPaid({
      checkoutId: parsed.checkoutId,
      merchantTransactionId: parsed.merchantTransactionId,
      orderNo: parsed.orderNo,
      claimedAmount: parsed.amount,
    });
    if (result.ok) return redirectPaid(req);
    if (result.reason === "pending") {
      return NextResponse.redirect(`${siteBase(req)}/order/success?peach=pending`, 303);
    }
    if (result.reason === "not_successful") {
      const cancelled = /cancel/i.test(parsed.resultDescription || "") || String(parsed.resultCode || "").startsWith("100.396");
      return redirectCheckout(req, cancelled ? "cancelled" : "failed");
    }
    console.warn("[peach/result] confirm failed", result);
    return redirectCheckout(req, "error");
  }

  if (parsed.success) {
    console.warn("[peach/result] success payload missing checkoutId");
  }

  const cancelled = /cancel/i.test(parsed.resultDescription || "") || String(parsed.resultCode || "").startsWith("100.396");
  return redirectCheckout(req, cancelled ? "cancelled" : "failed");
}

/**
 * GET/POST /api/peach/result
 * Orchestration returns the shopper here with payment_id.
 * Classic Checkout V2 POSTs a signed form.
 */
async function handle(req) {
  try {
    const { params, raw } = await paramsFromRequest(req);
    if (peachOrchestrationConfigured() && (params.payment_id || params.paymentId)) {
      return handleOrchestrationReturn(req, params);
    }
    if (req.method === "GET") {
      return NextResponse.redirect(`${siteBase(req)}/checkout`, 303);
    }
    return handleClassic(req, raw);
  } catch (e) {
    console.error("[peach/result]", e);
    return redirectCheckout(req, "error");
  }
}

export async function GET(req) {
  return handle(req);
}

export async function POST(req) {
  return handle(req);
}
