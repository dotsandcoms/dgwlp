/**
 * Peach Orchestration integration tests.
 * Creates UNPAID payment intents only (confirm:false, payment_link:true).
 * No card data is sent and nothing is captured.
 *
 * Usage: node scripts/peach-orchestration-tests.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(root, ".env.local"), "utf8")
    .split("\n")
    .filter((l) => l && !l.trim().startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      let v = l.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      return [l.slice(0, i).trim(), v];
    })
);

const KEY = env.PEACH_ORCHESTRATION_SECRET_KEY;
if (!KEY) {
  console.error("PEACH_ORCHESTRATION_SECRET_KEY missing");
  process.exit(1);
}

const BASE = KEY.startsWith("prd_")
  ? "https://app.next.peachpayments.com/api"
  : "https://app.sandbox-next.peachpayments.com/api";

const results = [];
function rec(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

async function api(apiPath, { method = "GET", body, query } = {}) {
  const url = new URL(BASE + apiPath);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v == null || v === "") continue;
      url.searchParams.set(k, String(v));
    }
  }
  const res = await fetch(url, {
    method,
    headers: {
      "api-key": KEY,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function redact(obj) {
  return JSON.parse(
    JSON.stringify(obj, (k, v) =>
      /secret|hash_key|api_key|password|client_secret/i.test(k) && v ? "***" : v
    )
  );
}

const created = [];

async function createPayment(label, extra = {}) {
  const body = {
    amount: 100,
    currency: "ZAR",
    confirm: false,
    payment_link: true,
    session_expiry: 900,
    capture_method: "automatic",
    authentication_type: "three_ds",
    description: `DGWLP unpaid test: ${label}`,
    merchant_order_reference_id: `TEST-${Date.now().toString().slice(-8)}`,
    return_url: "https://dgwlp.co.za/api/peach/result",
    profile_id: env.PEACH_PROFILE_ID || undefined,
    metadata: { test: label },
    payment_link_config: {
      theme: "#556B2F",
      logo: "https://dgwlp.co.za/favicon.ico",
      seller_name: "Doron Goldstein Photography",
      sdk_layout: "tabs",
      display_sdk_only: false,
      enabled_saved_payment_method: false,
      hide_card_nickname_field: true,
      show_card_form_by_default: true,
      enable_button_only_on_form_ready: true,
      payment_button_text: "Pay now",
    },
    ...extra,
  };
  return api("/payments", { method: "POST", body });
}

async function main() {
  console.log(`Environment: ${KEY.startsWith("prd_") ? "LIVE" : "SANDBOX"}  base=${BASE}`);
  rec("secret key present", Boolean(KEY), KEY.slice(0, 4) + "…");

  {
    const { status, data } = await api("/payments/list");
    rec("GET /payments/list", status === 200, `HTTP ${status} size=${data.size ?? "?"}`);
  }

  const merchantIdEnv = env.PEACH_ORCHESTRATION_MERCHANT_ID;
  const profileIdEnv = env.PEACH_PROFILE_ID;
  rec("profile id present", Boolean(profileIdEnv), profileIdEnv || "missing");
  if (merchantIdEnv && profileIdEnv) {
    const got = await api(`/account/${merchantIdEnv}/business_profile/${profileIdEnv}`);
    rec(
      "GET business profile by supplied ids",
      got.status === 200,
      `HTTP ${got.status} name=${got.data?.profile_name || got.data?.error?.message || ""} webhook=${got.data?.webhook_details?.webhook_url || "none"}`
    );
    const listed = await api(`/account/${merchantIdEnv}/business_profile`);
    rec(
      "LIST business profiles",
      listed.status === 200,
      `HTTP ${listed.status} ${Array.isArray(listed.data) ? listed.data.map((p) => p.profile_id).join(",") : listed.data?.error?.message || ""}`
    );
  }

  let hosted;
  {
    const { status, data } = await createPayment("hosted-all-methods");
    hosted = data;
    const link = data?.payment_link?.link;
    rec(
      "POST hosted checkout (all methods)",
      status < 300 && Boolean(data.payment_id) && Boolean(link),
      `HTTP ${status} id=${data.payment_id || data?.error?.message} status=${data.status} link=${link ? "yes" : "no"}`
    );
    if (data.payment_id) created.push(data.payment_id);
    console.log("  merchant_id:", data.merchant_id);
    console.log("  profile_id:", data.profile_id);
    console.log("  payment_link:", link);
    console.log("  allowed:", JSON.stringify(data.allowed_payment_method_types));
    if (status >= 400) console.log("  error body:", JSON.stringify(redact(data)));
  }

  if (hosted?.payment_id) {
    const { status, data } = await api(`/payments/${hosted.payment_id}`, {
      query: { force_sync: true, expand_attempts: true },
    });
    rec(
      "GET payment force_sync",
      status === 200 && data.payment_id === hosted.payment_id,
      `HTTP ${status} status=${data.status} amount=${data.amount}`
    );
  }

  if (hosted?.client_secret) {
    const { status, data } = await api("/account/payment_methods", {
      query: { client_secret: hosted.client_secret, amount: 100, accepted_currencies: "ZAR" },
    });
    rec(
      "GET account payment_methods",
      status === 200,
      `HTTP ${status} ${JSON.stringify(redact(data)).slice(0, 500)}`
    );
    fs.writeFileSync("/tmp/peach_methods.json", JSON.stringify(redact(data), null, 2));
  }

  const methodSets = [
    ["credit"],
    ["debit"],
    ["peach_eft"],
    ["capitec_pay"],
    ["pay_shap"],
    ["scan_to_pay"],
    ["apple_pay"],
    ["google_pay"],
    ["samsung_pay"],
    ["payflex"],
    ["payjustnow"],
    ["zero_pay"],
    ["float"],
    ["happy_pay"],
    ["one_for_you"],
    ["rcs"],
  ];
  for (const types of methodSets) {
    const { status, data } = await createPayment(`method-${types[0]}`, {
      allowed_payment_method_types: types,
    });
    const ok = status < 300 && Boolean(data.payment_id);
    rec(
      `hosted checkout method ${types[0]}`,
      ok,
      ok
        ? `id=${data.payment_id} status=${data.status} link=${data?.payment_link?.link ? "yes" : "no"}`
        : `HTTP ${status} ${data?.error?.message || data?.error_message || JSON.stringify(data).slice(0, 180)}`
    );
    if (data.payment_id) created.push(data.payment_id);
  }

  {
    const { status, data } = await createPayment("manual-capture", { capture_method: "manual" });
    rec(
      "manual capture unpaid intent",
      status < 300 && Boolean(data.payment_id),
      `HTTP ${status} capture_method=${data.capture_method} status=${data.status} ${data?.error?.message || ""}`
    );
    if (data.payment_id) created.push(data.payment_id);
  }

  {
    const { status, data } = await createPayment("no-3ds", { authentication_type: "no_three_ds" });
    rec(
      "no_three_ds unpaid intent",
      status < 300 && Boolean(data.payment_id),
      `HTTP ${status} auth=${data.authentication_type} ${data?.error?.message || ""}`
    );
    if (data.payment_id) created.push(data.payment_id);
  }

  if (hosted?.payment_id) {
    const { status, data } = await api(`/payments/${hosted.payment_id}/confirm`, {
      method: "POST",
      body: {},
    });
    rec(
      "confirm without payment method (expect fail or requires_payment_method)",
      status >= 400 || ["requires_payment_method", "requires_confirmation", "failed"].includes(data.status),
      `HTTP ${status} status=${data.status || data?.error?.message}`
    );

    const cap = await api(`/payments/${hosted.payment_id}/capture`, {
      method: "POST",
      body: { amount_to_capture: 100 },
    });
    rec(
      "capture unpaid intent (expect reject)",
      cap.status >= 400,
      `HTTP ${cap.status} ${cap.data?.error?.message || cap.data.status || ""}`
    );

    const refund = await api("/refunds", {
      method: "POST",
      body: { payment_id: hosted.payment_id, amount: 100, reason: "DGWLP test unpaid refund" },
    });
    rec(
      "refund unpaid intent (expect reject)",
      refund.status >= 400,
      `HTTP ${refund.status} ${refund.data?.error?.message || refund.data.status || ""}`
    );
  }

  let customerId;
  {
    const { status, data } = await api("/customers", {
      method: "POST",
      body: {
        email: `dgwlp-test-${Date.now()}@example.com`,
        name: "DGWLP Test",
        phone: "+27820000000",
        description: "orchestration setup test",
      },
    });
    customerId = data.customer_id || data.id;
    rec("POST /customers", status < 300 && Boolean(customerId), `HTTP ${status} id=${customerId || data?.error?.message}`);
  }
  if (customerId) {
    const got = await api(`/customers/${customerId}`);
    rec("GET /customers/{id}", got.status === 200, `HTTP ${got.status}`);
    const upd = await api(`/customers/${customerId}`, { method: "POST", body: { name: "DGWLP Test Updated" } });
    rec("POST update customer", upd.status < 300, `HTTP ${upd.status}`);
    const pms = await api(`/customers/${customerId}/payment_methods`);
    rec("GET customer payment methods", pms.status === 200 || pms.status === 404, `HTTP ${pms.status}`);
    const del = await api(`/customers/${customerId}`, { method: "DELETE" });
    rec("DELETE customer", del.status < 300, `HTTP ${del.status} ${del.data?.error?.message || ""}`);
  }

  const merchantId = hosted?.merchant_id;
  const profileId = hosted?.profile_id;
  if (merchantId && profileId) {
    const got = await api(`/account/${merchantId}/business_profile/${profileId}`);
    rec(
      "GET business profile",
      got.status === 200,
      `HTTP ${got.status} webhook=${got.data?.webhook_details?.webhook_url || "none"} hash=${got.data?.payment_response_hash_key ? "present" : "missing"}`
    );
    fs.writeFileSync(
      "/tmp/peach_profile.json",
      JSON.stringify(
        redact({
          merchant_id: got.data.merchant_id,
          profile_id: got.data.profile_id,
          profile_name: got.data.profile_name,
          return_url: got.data.return_url,
          enable_payment_response_hash: got.data.enable_payment_response_hash,
          webhook_details: got.data.webhook_details,
          payment_link_config: got.data.payment_link_config,
        }),
        null,
        2
      )
    );
    if (got.data.payment_response_hash_key) {
      fs.writeFileSync("/tmp/peach_hash_key.txt", got.data.payment_response_hash_key, { mode: 0o600 });
    }

    const upd = await api(`/account/${merchantId}/business_profile/${profileId}`, {
      method: "POST",
      body: {
        webhook_details: {
          webhook_url: "https://dgwlp.co.za/api/peach/notify",
          payment_created_enabled: true,
          payment_succeeded_enabled: true,
          payment_failed_enabled: true,
          payment_statuses_enabled: ["succeeded", "failed", "partially_captured", "requires_merchant_action"],
          refund_statuses_enabled: ["success", "failure"],
        },
        return_url: "https://dgwlp.co.za/api/peach/result",
        enable_payment_response_hash: true,
      },
    });
    rec(
      "POST profile webhook + return_url",
      upd.status < 300,
      `HTTP ${upd.status} ${upd.data?.error?.message || upd.data?.webhook_details?.webhook_url || ""}`
    );
  } else {
    rec("profile ids from payment", false, "merchant_id/profile_id missing");
  }

  for (const id of created) {
    const { status, data } = await api(`/payments/${id}/cancel`, {
      method: "POST",
      body: { cancellation_reason: "requested_by_customer" },
    });
    rec(
      `cancel ${id}`,
      status < 300 || /cancel/i.test(String(data.status || data?.error?.message || "")),
      `HTTP ${status} status=${data.status || data?.error?.message}`
    );
  }

  const pass = results.filter((r) => r.ok).length;
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\nSUMMARY ${pass} passed, ${fail} failed, ${results.length} checks`);
  fs.writeFileSync("/tmp/peach_test_results.json", JSON.stringify(results, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
