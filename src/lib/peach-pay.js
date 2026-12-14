import { browserClient, hasSupabase } from "@/lib/supabase";

/** True when the customer can still pay this order online. */
export function orderNeedsPayment(order) {
  const raw = String(order?.rawStatus || "").toLowerCase();
  if (raw) return raw === "pending" || raw === "quote_accepted";
  const label = String(order?.status || "").toLowerCase();
  return label === "pending" || label === "awaiting payment" || label.startsWith("quote accepted");
}

/** @returns {Promise<string>} */
async function authBearer() {
  const sb = browserClient();
  const { data: sess } = await sb.auth.getSession();
  const token = sess?.session?.access_token;
  if (!token) throw new Error("Please sign in to complete payment");
  return token;
}

/**
 * Start Peach Hosted Checkout for an existing unpaid order.
 * @param {string} orderNo
 * @returns {Promise<boolean>}
 */
export async function redirectToPeachCheckout(orderNo) {
  if (!hasSupabase || !orderNo) return false;
  const token = await authBearer();
  const res = await fetch("/api/peach/checkout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ orderNo }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Could not start Peach Payments checkout");
  }
  if (!data.redirectUrl) {
    throw new Error("Peach Payments did not return a checkout URL");
  }
  window.location.href = data.redirectUrl;
  return true;
}
