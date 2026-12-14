import crypto from "crypto";
import {
  peachOrchestrationConfigured,
  createPeachOrchestrationCheckout,
  getPeachOrchestrationStatus,
} from "@/lib/peach-orchestration";

/**
 * Peach Payments helpers.
 * Prefers Orchestration hosted checkout when PEACH_ORCHESTRATION_SECRET_KEY is set
 * (https://playground.sandbox-next.peachpayments.com). Falls back to classic
 * Hosted Checkout V2 (sandbox-dashboard.peachpayments.com).
 */

const tokenCache = { token: null, expiresAt: 0 };

/** @returns {boolean} */
export function peachConfigured() {
  if (peachOrchestrationConfigured()) return true;
  return Boolean(
    process.env.PEACH_ENTITY_ID &&
      process.env.PEACH_CLIENT_ID &&
      process.env.PEACH_CLIENT_SECRET &&
      process.env.PEACH_MERCHANT_ID
  );
}

export { peachOrchestrationConfigured };

/** @returns {boolean} */
export function peachIsSandbox() {
  return process.env.PEACH_SANDBOX !== "false";
}

/** Auth + checkout base URLs for the active environment. */
export function peachEndpoints() {
  if (peachIsSandbox()) {
    return {
      auth: "https://sandbox-dashboard.peachpayments.com",
      checkout: "https://testsecure.peachpayments.com",
    };
  }
  return {
    auth: "https://dashboard.peachpayments.com",
    checkout: "https://secure.peachpayments.com",
  };
}

/**
 * OAuth access token for Checkout API calls.
 * @returns {Promise<string>}
 */
export async function getPeachAccessToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }
  if (!peachConfigured()) {
    throw new Error("Peach Payments is not configured (missing env credentials)");
  }

  const { auth } = peachEndpoints();
  const res = await fetch(`${auth}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: process.env.PEACH_CLIENT_ID,
      clientSecret: process.env.PEACH_CLIENT_SECRET,
      merchantId: process.env.PEACH_MERCHANT_ID,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data.message || data.error || `Peach auth failed (${res.status})`);
  }

  const ttlSec = Number(data.expires_in) || 3600;
  tokenCache.token = data.access_token;
  tokenCache.expiresAt = Date.now() + Math.max(60, ttlSec - 60) * 1000;
  return tokenCache.token;
}

/**
 * Peach success codes start with 000. (live 000.000.000, sandbox often 000.100.110).
 * Pending/created codes also start with 000.200.* — those are NOT paid.
 * @param {string | null | undefined} code
 */
export function isPeachSuccessCode(code) {
  if (typeof code !== "string" || !code) return false;
  // Paid / approved in live + sandbox integrator test mode
  if (code === "000.000.000" || code === "000.100.110") return true;
  // Some acquirers return other 000.100.* success variants
  if (/^000\.100\./.test(code) && !/^000\.100\.2/.test(code)) return true;
  return false;
}

/**
 * Query checkout status from Peach (authoritative — do not trust browser redirects alone).
 * @param {string} checkoutId
 */
export async function getPeachCheckoutStatus(checkoutId) {
  if (!checkoutId) throw new Error("checkoutId required");
  if (peachOrchestrationConfigured()) {
    return getPeachOrchestrationStatus(checkoutId);
  }
  const token = await getPeachAccessToken();
  const { checkout } = peachEndpoints();
  const res = await fetch(`${checkout}/v2/checkout/${encodeURIComponent(checkoutId)}/status`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.result?.description || data.message || `Peach status failed (${res.status})`);
  }
  const resultCode = data.result?.code || data["result.code"] || "";
  return {
    raw: data,
    resultCode,
    resultDescription: data.result?.description || "",
    success: isPeachSuccessCode(resultCode),
    amount: data.amount != null ? String(data.amount) : "",
    currency: data.currency || "",
    merchantTransactionId: data.merchantTransactionId || "",
    checkoutId: data.checkoutId || checkoutId,
    transactionId: data.id || "",
  };
}

/**
 * Build a unique merchantTransactionId (Peach requires 8–16 characters).
 * @returns {string}
 */
export function newPeachMerchantTxId() {
  return crypto.randomBytes(8).toString("hex");
}

/**
 * Ensure invoice id meets Peach length rules (8–255).
 * @param {string} orderNo
 */
export function peachInvoiceId(orderNo) {
  const raw = String(orderNo || "order").replace(/\s+/g, "");
  if (raw.length >= 8) return raw.slice(0, 255);
  return `INV-${raw}`.padEnd(8, "0").slice(0, 255);
}

/**
 * Create a Hosted Checkout V2 session and return redirectUrl + checkoutId.
 * @param {object} opts
 */
export async function createPeachCheckout(opts) {
  const {
    amount,
    currency = "ZAR",
    merchantTransactionId,
    merchantInvoiceId,
    shopperResultUrl,
    notificationUrl,
    cancelUrl,
    customer,
    customParameters,
    siteUrl,
    amountCents,
    orderNo,
    email,
  } = opts;

  if (peachOrchestrationConfigured()) {
    const cents = amountCents != null ? amountCents : Math.round(Number(amount) * 100);
    return createPeachOrchestrationCheckout({
      amountCents: cents,
      currency,
      orderNo: orderNo || merchantInvoiceId,
      returnUrl: shopperResultUrl,
      email: email || customer?.email,
      name: [customer?.givenName, customer?.surname].filter(Boolean).join(" ") || undefined,
      phone: customer?.mobile,
      billing: customer?.billing,
      shipping: customer?.shipping,
      siteUrl,
    });
  }

  const token = await getPeachAccessToken();
  const { checkout } = peachEndpoints();
  const origin = (siteUrl || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

  const body = {
    authentication: { entityId: process.env.PEACH_ENTITY_ID },
    amount: Number(Number(amount).toFixed(2)),
    currency,
    paymentType: "DB",
    merchantTransactionId,
    merchantInvoiceId,
    nonce: crypto.randomUUID().replace(/-/g, ""),
    shopperResultUrl,
    notificationUrl: notificationUrl || undefined,
    cancelUrl: cancelUrl || undefined,
    customer: customer || undefined,
    customParameters: customParameters || undefined,
  };

  const res = await fetch(`${checkout}/v2/checkout`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      Origin: origin,
      Referer: `${origin}/`,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data.result?.description ||
      data.message ||
      data.error ||
      (typeof data === "string" ? data : null) ||
      `Peach checkout failed (${res.status})`;
    throw new Error(msg);
  }

  const redirectUrl = data.redirectUrl || data.redirect_url;
  const checkoutId = data.checkoutId || data.id;
  if (!redirectUrl) {
    throw new Error("Peach checkout response missing redirectUrl");
  }

  return { redirectUrl, checkoutId, raw: data };
}

/**
 * Verify classic Peach payload signature (HMAC SHA256 of sorted key+value pairs).
 * @param {Record<string, string>} params
 * @param {string} [secret]
 */
export function verifyPeachPayloadSignature(params, secret = process.env.PEACH_SECRET_TOKEN) {
  if (!secret) return true;
  const received = params.signature;
  if (!received) return false;

  const copy = { ...params };
  delete copy.signature;
  const keys = Object.keys(copy).sort();

  const candidates = [
    // Include empty values (docs: “even empty ones”)
    keys.map((k) => `${k}${copy[k] ?? ""}`).join(""),
    // Some Peach payloads omit empties in practice
    keys
      .filter((k) => copy[k] != null && String(copy[k]) !== "")
      .map((k) => `${k}${copy[k]}`)
      .join(""),
  ];

  for (const secretString of candidates) {
    const expected = crypto.createHmac("sha256", secret).update(secretString).digest("hex");
    try {
      if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(received)))) {
        return true;
      }
    } catch {
      /* length mismatch */
    }
  }
  return false;
}

/**
 * Optional Dashboard webhook-signing headers.
 * Message: `${timestamp}.${webhookId}.${url}.${rawBody}`
 */
export function verifyPeachWebhookHeaders({ timestamp, webhookId, url, rawBody, signature, secret }) {
  if (!secret) return true;
  if (!timestamp || !webhookId || !signature) return false;
  const message = `${timestamp}.${webhookId}.${url}.${rawBody}`;
  const expected = crypto.createHmac("sha256", secret).update(message).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(signature)));
  } catch {
    return false;
  }
}

/**
 * Normalize Peach form / JSON keys (result.code vs result_code).
 * @param {Record<string, string>} params
 * @param {string} key
 */
export function peachParam(params, key) {
  if (params[key] != null && params[key] !== "") return String(params[key]);
  const underscored = key.replace(/\./g, "_");
  if (params[underscored] != null && params[underscored] !== "") return String(params[underscored]);
  return "";
}
