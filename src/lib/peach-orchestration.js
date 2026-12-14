import crypto from "crypto";

/**
 * Peach Payments Orchestration (sandbox-next / live) helpers.
 * Docs: https://playground.sandbox-next.peachpayments.com
 * Secret keys: snd_ (sandbox) / prd_ (live). Never expose on the client.
 */

const PAID = new Set(["succeeded"]);
const FAILED = new Set(["failed", "cancelled"]);
const OPEN = new Set([
  "requires_payment_method",
  "requires_confirmation",
  "requires_customer_action",
  "processing",
  "requires_capture",
]);

/**
 * Peach Orchestration billing/shipping phone must be PhoneDetails, not a string.
 * South African mobiles are stored locally as 082…; Peach wants
 * `{ country_code: "+27", number: "82…" }`.
 * @param {string | { number?: string, country_code?: string } | null | undefined} raw
 * @param {string} [defaultCountry]
 * @returns {{ number: string, country_code: string } | undefined}
 */
export function toPeachPhoneDetails(raw, defaultCountry = "ZA") {
  if (raw && typeof raw === "object") {
    const number = String(raw.number || "").replace(/\D/g, "").replace(/^0/, "");
    const country = String(raw.country_code || "").trim();
    if (number && country) return { number, country_code: country.startsWith("+") ? country : `+${country}` };
  }

  const input = String(raw || "").trim();
  if (!input) return undefined;
  let digits = input.replace(/\D/g, "");
  if (!digits) return undefined;
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (digits.startsWith("27") && digits.length >= 11) {
    return { country_code: "+27", number: digits.slice(2).replace(/^0/, "") };
  }
  if (defaultCountry === "ZA" && digits.startsWith("0") && digits.length === 10) {
    return { country_code: "+27", number: digits.slice(1) };
  }
  if (defaultCountry === "ZA" && digits.length === 9) {
    return { country_code: "+27", number: digits };
  }
  return undefined;
}

/** National number for Peach string phone fields (max 10 digits, keep leading 0). */
export function toPeachPhoneString(raw) {
  const details = toPeachPhoneDetails(raw);
  if (!details) {
    const digits = String(raw || "").replace(/\D/g, "");
    return digits ? digits.slice(0, 10) : undefined;
  }
  if (details.country_code === "+27") return `0${details.number}`.slice(0, 10);
  return details.number.slice(0, 10);
}

/** @returns {string} */
export function peachOrchestrationSecret() {
  return String(process.env.PEACH_ORCHESTRATION_SECRET_KEY || "").trim();
}

/** @returns {boolean} */
export function peachOrchestrationConfigured() {
  const key = peachOrchestrationSecret();
  return key.startsWith("snd_") || key.startsWith("prd_");
}

/** @returns {boolean} */
export function peachOrchestrationIsSandbox() {
  const key = peachOrchestrationSecret();
  if (key.startsWith("prd_")) return false;
  if (key.startsWith("snd_")) return true;
  return process.env.PEACH_SANDBOX !== "false";
}

/** @returns {string} */
export function peachOrchestrationBase() {
  return peachOrchestrationIsSandbox()
    ? "https://app.sandbox-next.peachpayments.com/api"
    : "https://app.next.peachpayments.com/api";
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: object, query?: Record<string, string | number | boolean | undefined> }} [opts]
 */
export async function peachOrchestrationFetch(path, opts = {}) {
  const key = peachOrchestrationSecret();
  if (!key) throw new Error("Peach Orchestration secret key is not configured");

  const url = new URL(`${peachOrchestrationBase()}${path.startsWith("/") ? path : `/${path}`}`);
  if (opts.query) {
    for (const [k, v] of Object.entries(opts.query)) {
      if (v === undefined || v === null || v === "") continue;
      url.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(url, {
    method: opts.method || "GET",
    headers: {
      "api-key": key,
      Accept: "application/json",
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data?.error?.message ||
      data?.message ||
      data?.error_message ||
      `Peach Orchestration request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.code = data?.error?.code;
    err.raw = data;
    throw err;
  }
  return data;
}

/**
 * Peach Address is `{ address, phone: PhoneDetails, email }`.
 * @param {object | undefined} raw
 * @param {string | undefined} phone
 * @param {string | undefined} email
 */
function normalizePeachAddress(raw, phone, email) {
  if (!raw && !phone && !email) return undefined;
  const src = raw && typeof raw === "object" ? raw : {};
  const nested = src.address && typeof src.address === "object" ? src.address : src;
  const phoneDetails = toPeachPhoneDetails(src.phone || phone);
  const address = {
    line1: nested.line1 || undefined,
    line2: nested.line2 || undefined,
    city: nested.city || undefined,
    state: nested.state || undefined,
    zip: nested.zip || undefined,
    country: nested.country || undefined,
    first_name: nested.first_name || undefined,
    last_name: nested.last_name || undefined,
  };
  const hasAddress = Object.values(address).some(Boolean);
  if (!hasAddress && !phoneDetails && !(src.email || email)) return undefined;
  return {
    address: hasAddress ? address : undefined,
    phone: phoneDetails,
    email: src.email || email || undefined,
  };
}

/**
 * Create a Hosted Checkout payment link (shopper pays on Peach).
 * Amount is in minor units (cents).
 */
export async function createPeachOrchestrationCheckout(opts) {
  const {
    amountCents,
    currency = "ZAR",
    orderNo,
    returnUrl,
    email,
    name,
    phone,
    billing,
    shipping,
    siteUrl,
  } = opts;

  const origin = (siteUrl || process.env.NEXT_PUBLIC_SITE_URL || "https://dgwlp.co.za").replace(/\/$/, "");
  const supabase = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const logo =
    process.env.PEACH_CHECKOUT_LOGO_URL ||
    (supabase ? `${supabase}/storage/v1/object/public/images/hero.jpg` : `${origin}/images/hero.jpg`);

  const body = {
    amount: Math.round(Number(amountCents)),
    currency,
    confirm: false,
    payment_link: true,
    session_expiry: 1800,
    capture_method: "automatic",
    authentication_type: "three_ds",
    description: `Order ${orderNo}`,
    merchant_order_reference_id: String(orderNo).slice(0, 255),
    return_url: returnUrl,
    email: email || undefined,
    name: name || undefined,
    phone: toPeachPhoneString(phone),
    billing: normalizePeachAddress(billing, phone, email),
    shipping: normalizePeachAddress(shipping, phone, email),
    metadata: {
      order_no: String(orderNo),
    },
    payment_link_config: {
      theme: "#556B2F",
      logo,
      seller_name: "Doron Goldstein Photography",
      sdk_layout: "tabs",
      display_sdk_only: false,
      enabled_saved_payment_method: false,
      hide_card_nickname_field: true,
      show_card_form_by_default: true,
      enable_button_only_on_form_ready: true,
      details_layout: "layout1",
      payment_button_text: "Pay now",
      branding_visibility: true,
      transaction_details: [
        { key: "Order", value: String(orderNo) },
      ],
    },
  };

  if (process.env.PEACH_PROFILE_ID) {
    body.profile_id = process.env.PEACH_PROFILE_ID;
  } else {
    body.business_country = process.env.PEACH_BUSINESS_COUNTRY || "ZA";
    body.business_label = process.env.PEACH_BUSINESS_LABEL || "default";
  }

  if (!body.phone) delete body.phone;

  const data = await peachOrchestrationFetch("/payments", { method: "POST", body });
  const redirectUrl = data?.payment_link?.link || data?.payment_link?.url || data?.next_action?.redirect_to_url;
  const paymentId = data.payment_id;
  if (!redirectUrl || !paymentId) {
    throw new Error("Peach Orchestration did not return a hosted checkout URL");
  }

  return {
    redirectUrl,
    checkoutId: paymentId,
    paymentId,
    merchantId: data.merchant_id || "",
    profileId: data.profile_id || "",
    clientSecret: data.client_secret || "",
    status: data.status || "",
    raw: data,
  };
}

/**
 * Authoritative payment lookup. Amount is returned in major units to match classic helpers.
 * @param {string} paymentId
 * @param {{ forceSync?: boolean }} [opts]
 */
export async function getPeachOrchestrationStatus(paymentId, opts = {}) {
  if (!paymentId) throw new Error("paymentId required");
  const data = await peachOrchestrationFetch(`/payments/${encodeURIComponent(paymentId)}`, {
    query: {
      force_sync: opts.forceSync === false ? undefined : true,
      expand_attempts: true,
    },
  });
  const status = String(data.status || "");
  const amountCents = Number(data.amount_received || data.amount || 0);
  return {
    raw: data,
    status,
    resultCode: status,
    resultDescription: data.error_message || data.unified_message || status,
    success: PAID.has(status),
    failed: FAILED.has(status),
    open: OPEN.has(status),
    amount: Number.isFinite(amountCents) ? (amountCents / 100).toFixed(2) : "",
    amountCents,
    currency: data.currency || "",
    merchantTransactionId: data.payment_id || paymentId,
    checkoutId: data.payment_id || paymentId,
    transactionId: data.connector_transaction_id || data.payment_id || paymentId,
    orderNo: data.metadata?.order_no || data.merchant_order_reference_id || "",
    merchantId: data.merchant_id || "",
    profileId: data.profile_id || "",
    paymentMethod: data.payment_method || "",
  };
}

/** @param {string} paymentId */
export async function cancelPeachOrchestrationPayment(paymentId, reason = "requested_by_customer") {
  return peachOrchestrationFetch(`/payments/${encodeURIComponent(paymentId)}/cancel`, {
    method: "POST",
    body: { cancellation_reason: reason },
  });
}

/** List payment methods enabled for a client secret / amount. */
export async function listPeachOrchestrationPaymentMethods({ clientSecret, amountCents, currency = "ZAR" } = {}) {
  return peachOrchestrationFetch("/account/payment_methods", {
    query: {
      client_secret: clientSecret,
      amount: amountCents,
      accepted_currencies: currency,
    },
  });
}

/**
 * Verify Orchestration webhook HMAC-SHA512 of the raw body.
 * @param {string} rawBody
 * @param {string} signatureHeader
 * @param {string} [secret]
 */
export function verifyPeachOrchestrationWebhook(rawBody, signatureHeader, secret = process.env.PEACH_PAYMENT_RESPONSE_HASH_KEY) {
  if (!secret) return false;
  const received = String(signatureHeader || "").trim().toLowerCase();
  if (!received) return false;
  const expected = crypto.createHmac("sha512", secret).update(rawBody || "").digest("hex");
  try {
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(received, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Verify return_url signature when present. Payload construction is
 * HMAC-SHA512 over the sorted non-signature query/form values.
 */
export function verifyPeachOrchestrationReturnSignature(params, secret = process.env.PEACH_PAYMENT_RESPONSE_HASH_KEY) {
  if (!secret) return true;
  const received = String(params?.signature || "").trim();
  if (!received) return true;
  const copy = { ...params };
  delete copy.signature;
  delete copy.signature_algorithm;
  const keys = Object.keys(copy).sort();
  const message = keys.map((k) => `${k}=${copy[k] ?? ""}`).join("&");
  const expected = crypto.createHmac("sha512", secret).update(message).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received.toLowerCase()));
  } catch {
    // Still fulfil from GET /payments — return params are not authoritative.
    return false;
  }
}
