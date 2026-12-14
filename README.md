# Doron Goldstein Photography — E‑commerce site

A production-ready **Next.js 14 (App Router) + Tailwind + Supabase** store for
signed, limited-edition wildlife prints. Minimalist black-and-white brand with the
olive-green accent, a dynamic "see it on your wall" configurator, parallax + full-screen
showcase, slide-out cart, registration + multi-step checkout, and a custom admin panel.

**It runs out of the box on demo data** — you only add keys when you're ready for real
products, logins, payments and email.

---

## 1. Run it locally

Requires **Node 18.17+**.

```bash
npm install
cp .env.local.example .env.local   # optional for now
npm run dev
```

Open http://localhost:3000. The whole site works immediately on sample data:
storefront, product configurator, cart, checkout, account, and `/admin`.

Build for production any time with `npm run build && npm start`.

---

## 2. Connect Supabase (real products, logins, orders)

1. Create a project at https://supabase.com.
2. In **SQL Editor**, paste and run **`supabase/schema.sql`** (builds every table,
   the full price list, RLS, and the `prints` storage bucket).
3. Copy your keys from **Project Settings → API** into `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=...
   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
   SUPABASE_SERVICE_ROLE_KEY=...   # server-only, used by payment webhooks
   ```
4. Restart `npm run dev`. The storefront now reads published products from Supabase
   (and falls back to demo data if none exist yet).
5. Make yourself an admin — after registering once, run in SQL Editor:
   ```sql
   insert into admins (user_id)
   select id from auth.users where email = 'you@dotsandcoms.co.za';
   ```

### Loading your prints
Upload each photograph to the **`prints`** storage bucket, then insert a product row and
call `select generate_variants('<product-id>');` to price every size × finish from the
price list. (A full admin "create product" write path is scaffolded in `src/components/admin.jsx`
— wire the Save button to Supabase inserts when you're ready.)

---

## 3. Payments

Checkout redirects to the selected gateway. Orders are marked **paid** only after
server-side verification (signatures + amount match + provider confirmation).

- **PayFast** → `/api/payfast/checkout` (signed form) · `/api/payfast/notify` (ITN)
- **Peach Payments** → `/api/peach/checkout` (Orchestration Hosted Checkout) · `/api/peach/notify` · `/api/peach/result`

Set `PEACH_ORCHESTRATION_SECRET_KEY` in `.env.local` (see `.env.local.example`).
On the Orchestration profile set webhook URL `https://your-domain/api/peach/notify`
and use return URL `/api/peach/result`. PayFast notify:
`https://your-domain/api/payfast/notify`.

---

## 4. Email (Resend + Supabase `send-email` edge function)

Order emails go out on checkout (receipt), payment confirmation (`paid` from Peach Payments/PayFast
webhooks), and every admin status change. Delivery is handled by the Supabase edge function
**`send-email`** (same pattern as other Dots projects).

### Deploy the function

```bash
supabase functions deploy send-email --project-ref flbskxcwywqiqrhofrqx
supabase secrets set RESEND_API_KEY=re_… EMAIL_FROM="Doron Goldstein Photography <orders@dgwlp.co.za>" ORDERS_BCC=orders@dgwlp.co.za PRINTERS_BCC=chrisdw@candggroup.co.za SITE_URL=https://your-domain
```

Secrets needed on the function: `RESEND_API_KEY`, `EMAIL_FROM` (verified domain), optional `SITE_URL`,
optional `ORDERS_BCC` (defaults to `orders@dgwlp.co.za`) and `PRINTERS_BCC` (defaults to
`chrisdw@candggroup.co.za`) — both BCC'd on every order email.

### Invoke from the app

```js
import { sendEmail } from "@/lib/emails";

await sendEmail({
  to: customerEmail,
  template: "shipped", // receipt | pending | paid | shipped | delivered | cancelled | refunded
  variables: { orderId, items, subtotal, shipping, total, tracking, delivery, date },
});
```

Server / webhooks use `sendEmailServer` (service-role bearer).

**Preview the template locally:** `/api/email/preview?type=shipped` (also `receipt`, `paid`, etc.).

Without Resend / the function, sends no-op or fall back safely so checkout and admin still work.

---

## 5. Deploy

Recommended: **Vercel** (zero-config for Next.js).
1. Push this folder to a Git repo.
2. Import it on Vercel, add the same env vars.
3. Point `photography.dotsandcoms.co.za` at the Vercel deployment.

Any Node host works too (`npm run build` then `npm start`).

---

## Project map

```
src/
  app/                 routes (home, shop, product/[slug], about, contact,
                       checkout, account, auth, order/success, admin, api/*)
  components/          UI: chrome (header/footer/cart/toasts), home, shop,
                       product, checkout, account, admin, primitives, forms
  context/providers    cart + toast + auth (localStorage in demo, Supabase when configured)
  lib/                 pricing model, mock data, Supabase client, data access
supabase/schema.sql    the full database migration
```

## Notes
- **100% responsive**: hamburger nav, single-column grids, full-width cart drawer,
  horizontally scrolling admin tables — tested down to small phones.
- **Images**: the demo uses on-brand placeholder plates; real photos from Supabase
  Storage drop into the exact same components (`<Plate>` renders an image when present).
- Cart, wishlist and demo auth persist in `localStorage` until Supabase auth is wired in.
