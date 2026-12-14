/** Shared request checks for public API routes. */

/** Live storefront origin used in customer emails and payment returns. */
export const CANONICAL_SITE_URL = "https://www.dgwlp.co.za";

/**
 * Public site origin for links. The Vercel default host is rewritten to the
 * custom domain so email buttons do not send customers to dgwlp.vercel.app.
 * @param {string} [raw]
 */
export function publicSiteUrl(raw) {
  const fallback = CANONICAL_SITE_URL;
  const value = String(raw || process.env.NEXT_PUBLIC_SITE_URL || fallback).trim().replace(/\/$/, "");
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1") return url.origin;
    if (host === "dgwlp.vercel.app" || host === "dgwlp.co.za" || host === "www.dgwlp.co.za") {
      return fallback;
    }
    return url.origin;
  } catch {
    return fallback;
  }
}

/**
 * Build allowlist from NEXT_PUBLIC_SITE_URL, including www + apex variants.
 * @param {string} site
 */
export function originAllowlist(site) {
  const base = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://dgwlp.co.za",
    "https://www.dgwlp.co.za",
    "https://dgwlp.vercel.app",
  ];
  if (!site) return base;
  const out = new Set([...base, site]);
  try {
    const u = new URL(site);
    const host = u.hostname.replace(/^www\./, "");
    out.add(`${u.protocol}//${host}`);
    out.add(`${u.protocol}//www.${host}`);
  } catch {
    /* ignore bad SITE_URL */
  }
  return [...out];
}

/**
 * Origin the shopper is actually using, if it is on the site allowlist.
 * Keeps Peach return URLs on www, apex, vercel.app, or localhost instead of
 * forcing a different host from NEXT_PUBLIC_SITE_URL.
 * @param {Request} req
 */
export function requestSiteOrigin(req) {
  const fallback = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
  const host = (req?.headers?.get("x-forwarded-host") || req?.headers?.get("host") || "")
    .split(",")[0]
    .trim();
  if (!host) return publicSiteUrl(fallback);
  const protoHeader = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  const proto = protoHeader || (/localhost|127\.0\.0\.1/.test(host) ? "http" : "https");
  const origin = `${proto}://${host}`.replace(/\/$/, "");
  if (!originAllowlist(fallback).includes(origin)) return publicSiteUrl(fallback);
  return publicSiteUrl(origin);
}

export function isAllowedOrigin(req) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");

  // Same-origin browser calls send Origin; server-to-server may not.
  if (!origin && !referer) return true;
  if (!site) return true;

  const allowed = originAllowlist(site);
  if (origin && allowed.some((a) => origin === a || origin.startsWith(`${a}/`))) return true;
  if (referer && allowed.some((a) => referer === a || referer.startsWith(`${a}/`))) return true;
  return false;
}

export function looksLikeEmail(v) {
  return typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) && v.length < 254;
}

export function scrubText(v, max = 5000) {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}
