import { NextResponse } from "next/server";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { isAllowedOrigin, looksLikeEmail, scrubText } from "@/lib/security";
import { buildContactEmailHtml } from "@/lib/order-email";

/**
 * POST /api/contact
 * Body: { name, email, subject?, msg, company? }
 * `company` is a honeypot — if filled, pretend success and drop.
 * Sends the enquiry to CONTACT_TO / info@dgwlp.co.za and a copy to the enquirer.
 */
export async function POST(req) {
  try {
    if (!isAllowedOrigin(req)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const ip = clientIp(req);
    const limited = rateLimit(`contact:${ip}`, { limit: 5, windowMs: 10 * 60_000 });
    if (!limited.ok) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limited.retryAfterSec || 60) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    // Honeypot
    if (body.company || body.website || body.url) {
      return NextResponse.json({ ok: true });
    }

    const name = scrubText(body.name, 120);
    const email = scrubText(body.email, 254);
    const subject = scrubText(body.subject, 200) || "Website enquiry";
    const msg = scrubText(body.msg || body.message, 5000);

    if (!name || !looksLikeEmail(email) || !msg || msg.length < 10) {
      return NextResponse.json({ error: "Invalid message" }, { status: 400 });
    }

    const key = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM || "Doron Goldstein Photography <onboarding@resend.dev>";
    const to = process.env.CONTACT_TO || "info@dgwlp.co.za";

    if (!key) {
      // Demo mode — accept without sending
      return NextResponse.json({ ok: true, skipped: true });
    }

    const payload = { name, email, subject, message: msg };
    const adminHtml = buildContactEmailHtml({ ...payload, variant: "admin" });
    const enquirerHtml = buildContactEmailHtml({ ...payload, variant: "enquirer" });

    const headers = {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    };

    const adminRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers,
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: email,
        subject: `[Contact] ${subject}`,
        html: adminHtml,
      }),
    });

    if (!adminRes.ok) {
      const detail = await adminRes.text().catch(() => "");
      console.error("[contact] Resend admin failed", adminRes.status, detail.slice(0, 300));
      return NextResponse.json({ error: "Send failed" }, { status: 502 });
    }

    // Copy to the person who enquired — same content, confirmation wording
    if (email.toLowerCase() !== String(to).toLowerCase()) {
      const copyRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers,
        body: JSON.stringify({
          from,
          to: [email],
          reply_to: to,
          subject: `We received your message — ${subject}`,
          html: enquirerHtml,
        }),
      });

      if (!copyRes.ok) {
        const detail = await copyRes.text().catch(() => "");
        console.error("[contact] Resend enquirer copy failed", copyRes.status, detail.slice(0, 300));
        // Admin mail already sent — still treat as success
      }
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[contact]", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
