import crypto from "crypto";
import { getServerSettings } from "@/lib/settings-server";

/**
 * PayFast helpers — signature generation, host selection, ITN verification.
 * https://developers.payfast.co.za/docs
 */

/** Official attribute order for payment request signatures (not alphabetical). */
export const PAYFAST_REQUEST_KEYS = [
  "merchant_id",
  "merchant_key",
  "return_url",
  "cancel_url",
  "notify_url",
  "name_first",
  "name_last",
  "email_address",
  "cell_number",
  "m_payment_id",
  "amount",
  "item_name",
  "item_description",
  "custom_int1",
  "custom_int2",
  "custom_int3",
  "custom_int4",
  "custom_int5",
  "custom_str1",
  "custom_str2",
  "custom_str3",
  "custom_str4",
  "custom_str5",
  "email_confirmation",
  "confirmation_address",
  "payment_method",
];

/**
 * PayFast uses a non-standard encode: spaces as +, and encodeURIComponent then uppercase hex.
 * @param {string} value
 */
export function payfastEncode(value) {
  return encodeURIComponent(String(value).trim()).replace(/%20/g, "+");
}

/**
 * @param {Record<string, string>} data ordered key/values (skip blanks)
 * @param {string} [passphrase]
 * @param {string[]} [keyOrder] if omitted, use object insertion order (ITN)
 */
export function generatePayfastSignature(data, passphrase, keyOrder) {
  const keys = keyOrder || Object.keys(data);
  const parts = [];
  for (const key of keys) {
    if (key === "signature") continue;
    const val = data[key];
    if (val === undefined || val === null || String(val).trim() === "") continue;
    parts.push(`${key}=${payfastEncode(val)}`);
  }
  let paramString = parts.join("&");
  if (passphrase && String(passphrase).trim()) {
    paramString += `&passphrase=${payfastEncode(passphrase)}`;
  }
  return crypto.createHash("md5").update(paramString).digest("hex");
}

export async function getPayfastConfig() {
  const { payfast } = await getServerSettings();
  const merchantId = (payfast.merchantId || process.env.PAYFAST_MERCHANT_ID || "").trim();
  const merchantKey = (payfast.merchantKey || process.env.PAYFAST_MERCHANT_KEY || "").trim();
  const passphrase = (payfast.passphrase || process.env.PAYFAST_PASSPHRASE || "").trim();
  const sandbox =
    process.env.PAYFAST_SANDBOX === "false"
      ? false
      : process.env.PAYFAST_SANDBOX === "true"
        ? true
        : Boolean(payfast.sandbox);
  return { merchantId, merchantKey, passphrase, sandbox };
}

export function payfastConfigured(cfg) {
  return Boolean(cfg?.merchantId && cfg?.merchantKey);
}

export function payfastProcessUrl(sandbox) {
  return sandbox
    ? "https://sandbox.payfast.co.za/eng/process"
    : "https://www.payfast.co.za/eng/process";
}

export function payfastValidateHost(sandbox) {
  return sandbox ? "sandbox.payfast.co.za" : "www.payfast.co.za";
}

/**
 * Build signed checkout fields for an order.
 */
export function buildPayfastCheckoutFields({
  cfg,
  orderNo,
  amount,
  itemName,
  email,
  nameFirst,
  nameLast,
  siteUrl,
}) {
  const site = siteUrl.replace(/\/$/, "");
  const data = {
    merchant_id: cfg.merchantId,
    merchant_key: cfg.merchantKey,
    return_url: `${site}/order/success?payfast=paid`,
    cancel_url: `${site}/checkout?payfast=cancelled`,
    notify_url: site.includes("localhost") ? undefined : `${site}/api/payfast/notify`,
    name_first: (nameFirst || "").slice(0, 100),
    name_last: (nameLast || "").slice(0, 100),
    email_address: email || "",
    m_payment_id: String(orderNo).slice(0, 100),
    amount: Number(amount).toFixed(2),
    item_name: String(itemName || `Order ${orderNo}`).slice(0, 100),
  };

  // Drop empties before signing
  const cleaned = {};
  for (const key of PAYFAST_REQUEST_KEYS) {
    if (data[key] !== undefined && data[key] !== null && String(data[key]).trim() !== "") {
      cleaned[key] = String(data[key]).trim();
    }
  }

  cleaned.signature = generatePayfastSignature(cleaned, cfg.passphrase, PAYFAST_REQUEST_KEYS);
  return {
    action: payfastProcessUrl(cfg.sandbox),
    fields: cleaned,
  };
}

/**
 * Confirm ITN with PayFast server (VALID / INVALID).
 */
export async function validatePayfastItn(params, sandbox) {
  const host = payfastValidateHost(sandbox);
  const body = new URLSearchParams(params).toString();
  const res = await fetch(`https://${host}/eng/query/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const text = (await res.text()).trim();
  return text === "VALID";
}
