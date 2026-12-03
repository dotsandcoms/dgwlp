"use client";
import React from "react";
import { X } from "lucide-react";
import { C, HEAD } from "@/lib/pricing";

const ORDERS_EMAIL = "orders@dgwlp.co.za";

/**
 * Render policy body text with mailto links for the orders inbox.
 * @param {string} text
 */
function PolicyText({ text }) {
  const parts = String(text).split(/(orders@dgwlp\.co\.za)/g);
  return parts.map((part, i) =>
    part === ORDERS_EMAIL ? (
      <a
        key={`${part}-${i}`}
        href={`mailto:${ORDERS_EMAIL}`}
        className="underline underline-offset-2 hover:opacity-80"
        style={{ color: C.green }}
      >
        {ORDERS_EMAIL}
      </a>
    ) : (
      <React.Fragment key={`${i}-${part.slice(0, 24)}`}>{part}</React.Fragment>
    )
  );
}

export const LEGAL_DOCS = {
  terms: {
    title: "Terms & conditions",
    eyebrow: "LEGAL",
    sections: [
      {
        heading: "About these terms",
        body: "These terms apply when you browse or buy from Doron Goldstein Photography (the “Site”). By placing an order you agree to them. If you have questions, contact us before you purchase.",
      },
      {
        heading: "Products",
        body: "We sell signed, limited-edition fine-art photographic prints on archival paper and canvas. Images on the Site are representative; slight variation in colour can occur between screen and print. Edition details and finishes are as described on each product page at the time of order.",
      },
      {
        heading: "Orders & payment",
        body: "Orders are confirmed once payment is successfully processed (or, for international shipping quotes, once we have agreed shipping and taken payment). Prices are shown in South African rand (ZAR). Any USD amount shown is an approximate guide only and is not charged. We reserve the right to cancel an order if an item is unavailable, mispriced, or payment fails — in that case we will refund any amount already taken.",
      },
      {
        heading: "Copyright",
        body: "All photographs and Site content remain the copyright of Doron Goldstein / Doron Goldstein Photography. Purchase of a print is for personal display only. You may not reproduce, publish, redistribute, or commercially exploit the image without written permission.",
      },
      {
        heading: "Returns",
        body: "Because prints are made to order and signed, we do not offer change-of-mind returns. If your order arrives damaged or defective, please contact us within 7 days of delivery with photos of the packaging and print so we can arrange a repair, replacement, or refund as appropriate.",
      },
      {
        heading: "Liability",
        body: "To the fullest extent permitted by South African law, our liability for any claim arising from an order is limited to the amount you paid for that order. Nothing in these terms excludes rights you have under the Consumer Protection Act that cannot be limited.",
      },
      {
        heading: "Changes",
        body: "We may update these terms from time to time. The version in force when you place an order applies to that order.",
      },
    ],
  },
  shipping: {
    title: "Shipping terms",
    eyebrow: "DELIVERY",
    sections: [
      {
        heading: "South Africa",
        body: "We ship nationwide by courier. Standard and express options (and any free-shipping threshold) are shown at checkout and may change. Delivery times are estimates from dispatch and exclude weekends and public holidays. You are responsible for providing a complete, accurate address and any access notes.",
      },
      {
        heading: "International",
        body: "International shipping is quoted on request and is not charged automatically at checkout. Request a quote from checkout or Contact with your destination and cart details. We will confirm cost, timing, and any customs implications before you pay for shipping.",
      },
      {
        heading: "Unframed for overseas",
        body: "Where enabled in our store settings, international orders are limited to unframed finishes (for safer packing and shipping). Framed options remain available for South African delivery.",
      },
      {
        heading: "Packing & risk",
        body: "Prints are packed for courier transport. Risk of loss or damage passes to you on delivery to the address supplied, except where damage is due to our packing failure — report that within 7 days as set out in our Terms.",
      },
      {
        heading: "Delays & customs",
        body: "We are not responsible for delays caused by the courier, weather, incorrect addresses, or customs clearance. International buyers are responsible for any import duties, taxes, or brokerage fees charged in their country.",
      },
      {
        heading: "Tracking",
        body: "Where tracking is available, we will share it once your order has shipped. If you have not received tracking or your parcel within a reasonable time after dispatch, contact us and we will follow up with the courier.",
      },
    ],
  },
  refund: {
    title: "Refund policy",
    eyebrow: "POLICIES",
    sections: [
      {
        heading: "Made to order",
        body: "Doron Goldstein Wildlife Photography prints are produced to order as fine-art photographic prints on archival paper or canvas. Because each piece is custom-made (and often signed), we are unable to offer change-of-mind returns or exchanges once production has begun.",
      },
      {
        heading: "Choosing the right print",
        body: "To help you order with confidence, every product page includes high-resolution imagery with zoom, size and finish options, and framing choices. If you need guidance on size, ratio, or framing for your space, contact us at orders@dgwlp.co.za before you purchase.",
      },
      {
        heading: "Damaged or defective deliveries",
        body: "If your order arrives damaged or defective, please contact us within 14 days of delivery at orders@dgwlp.co.za. Include your order number and clear photos (and, where possible, a short video) of the packaging and the print. Do not discard the packaging until we have confirmed next steps.\n\nWhere shipping damage or a production defect is confirmed, we will arrange a reprint, repair, or refund as appropriate. Reprint or replacement under this section is at no extra cost when the conditions above are met.",
      },
      {
        heading: "Framed prints",
        body: "Framed works are packed carefully for courier transport. Minor marks on a frame can often be touched up by a local framer. If glass or frame damage occurs in transit, contact us promptly with photos so we can advise — we may replace the print under the damaged-delivery process above; frame or glass replacement may be quoted separately depending on the circumstances.",
      },
      {
        heading: "Refunds outside standard policy",
        body: "Where a refund is approved as a goodwill gesture or for another reason outside this policy, we may deduct reasonable payment-processing or banking fees. Any fee will be confirmed with you before the refund is processed.",
      },
      {
        heading: "Promotional codes",
        body: "Discount or promotional codes must be applied at checkout and cannot be applied retrospectively to a completed order.",
      },
      {
        heading: "Contact",
        body: "Questions about refunds or replacements: orders@dgwlp.co.za. We will respond as soon as we can.",
      },
    ],
  },
  cancellation: {
    title: "Cancellation policy",
    eyebrow: "POLICIES",
    sections: [
      {
        heading: "Before production",
        body: "You may request cancellation of an order before production has started and before the order has been dispatched. Email orders@dgwlp.co.za with your order number as soon as possible. If payment has already been taken and we can cancel in time, we will refund the amount paid (less any non-refundable payment-gateway fees where applicable).",
      },
      {
        heading: "After production has started",
        body: "Once printing, finishing, or framing has begun, the order is made specifically for you and cannot normally be cancelled. We do not offer change-of-mind cancellations after production is underway.",
      },
      {
        heading: "International quotes",
        body: "If you requested an international shipping quote and have not yet paid, you may decline the quote without charge. Once shipping is accepted and payment is completed, the same cancellation rules as other paid orders apply.",
      },
      {
        heading: "Our right to cancel",
        body: "We may cancel an order if an item cannot be fulfilled, was mispriced, payment fails, or we cannot verify the order. If we cancel, any amount already paid for that order will be refunded.",
      },
      {
        heading: "How to cancel",
        body: "Write to orders@dgwlp.co.za with your order number and the reason for cancellation. We will confirm whether cancellation is possible and outline any refund timing.",
      },
    ],
  },
};

/**
 * Scrollable legal document modal (terms, shipping, refund, cancellation).
 */
export function LegalModal({ docKey, onClose }) {
  const doc = LEGAL_DOCS[docKey];
  if (!doc) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0"
        style={{ background: "rgba(20,20,18,.55)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }}
        onClick={onClose}
      />
      <div
        className="relative w-full sm:max-w-[640px] max-h-[90vh] bg-white flex flex-col overflow-hidden sm:rounded-2xl rounded-t-2xl"
        style={{ boxShadow: "0 24px 80px rgba(0,0,0,.28)" }}
      >
        <div
          className="shrink-0 px-5 sm:px-6 pt-5 pb-4 flex items-start justify-between gap-4"
          style={{ borderBottom: `1px solid ${C.line}`, background: `linear-gradient(180deg, ${C.greenSoft}, #fff 88%)` }}
        >
          <div>
            <p className="text-[11px] tracking-[.2em] mb-1" style={{ fontFamily: HEAD, color: C.green }}>{doc.eyebrow}</p>
            <h2 id="legal-modal-title" className="text-[24px] sm:text-[28px] leading-none" style={{ fontFamily: HEAD, fontWeight: 300 }}>
              {doc.title}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/5 shrink-0">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          {doc.sections.map((s) => (
            <section key={s.heading}>
              <h3 className="text-[15px] mb-2" style={{ fontFamily: HEAD }}>{s.heading}</h3>
              {String(s.body).split(/\n\n+/).map((para) => (
                <p key={para.slice(0, 48)} className="text-[14px] leading-relaxed text-neutral-600 mb-3 last:mb-0">
                  <PolicyText text={para} />
                </p>
              ))}
            </section>
          ))}
          <p className="text-[12px] text-neutral-400 pt-2" style={{ borderTop: `1px solid ${C.line}` }}>
            Doron Goldstein Photography · Pretoria, South Africa ·{" "}
            <a href={`mailto:${ORDERS_EMAIL}`} className="underline underline-offset-2 hover:opacity-80" style={{ color: C.green }}>
              {ORDERS_EMAIL}
            </a>
          </p>
        </div>

        <div className="shrink-0 px-5 sm:px-6 py-4 flex justify-end" style={{ borderTop: `1px solid ${C.line}` }}>
          <button
            type="button"
            onClick={onClose}
            className="text-[13px] px-5 py-2.5 rounded-full text-white"
            style={{ background: C.green, fontFamily: HEAD }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
