# SHOPYEAH — Philippine Tech & Gadgets Full-Stack Platform

Full-stack TypeScript e-commerce platform built with **Vanilla HTML5, CSS3, and TypeScript (zero UI frameworks)**, **Vite**, **Supabase** (Auth, PostgreSQL + RLS, Storage), **PayMongo** (Checkout Sessions & Webhooks), and **Vercel Serverless Functions**.

---

## Architecture Overview

- **Customer Desktop (`/customer/*`):** Dynamic storefront (`index.html`), live catalog with search/filters/variant modal (`product.html`), cart with PayMongo + COD ≤ ₱15,000 checkout (`cart.html`), auth without email verification (`auth.html`), profile & live order tracking (`profile.html`), plus `aboutus.html` and `contact.html`.
- **Customer Mobile (`/customer/mobile/*`):** Touch-first mobile storefront, catalog, cart, auth, and profile views with sticky bottom cart bar and bottom-tab navigation (`aboutus.html` & `contact.html` link to the responsive desktop pages).
- **Admin Portal (`/admin/*` & `/admin/mobile/*`):** Strict RBAC-guarded (`role === 'admin'`) dashboard for Products CRUD (`product-images` bucket), Orders fulfillment/payment updates, Users role management, Profile/Settings, and a WordPress-style No-Code Landing Page CMS Editor (`edit-page.html` + `landing-media` bucket).
- **Serverless APIs (`/api/*`):**
  - `POST /api/register` — Immediate customer signup (`email_confirm: true`) without requiring email verification.
  - `POST /api/checkout` & `GET /api/checkout?verify_order_id=...` — JWT verification (`SUPABASE_JWKS_URL`), server-computed totals/shipping/promo (`SHOPYEAH100`), COD ₱15,000 cap enforcement, and PayMongo Checkout Session creation.
  - `POST /api/webhook` — Signature + PayMongo REST session verification with idempotent stock decrement.
  - `POST /api/admin-actions` — Admin-only CRUD for users and orders.
- **Device Routing (`/shared/device-router.ts`):** Automatically routes mobile viewports (`<= 768px`) / mobile user-agents between Desktop and `/mobile/` pages (supports `?view=desktop` override).

---

## Project Structure

```text
/
├── api/
│   ├── _auth.ts
│   ├── admin-actions.ts
│   ├── checkout.ts
│   ├── register.ts
│   └── webhook.ts
├── admin/
│   ├── index.html
│   ├── edit-page.html
│   ├── profile.html
│   ├── admin.css
│   ├── admin.ts
│   └── mobile/
│       ├── index.html
│       ├── edit-page.html
│       ├── profile.html
│       ├── mobile-admin.css
│       └── mobile-admin.ts
├── customer/
│   ├── index.html
│   ├── product.html
│   ├── cart.html
│   ├── profile.html
│   ├── auth.html
│   ├── aboutus.html
│   ├── contact.html
│   ├── customer.ts
│   └── mobile/
│       ├── index.html
│       ├── product.html
│       ├── cart.html
│       ├── profile.html
│       ├── auth.html
│       ├── mobile-customer.css
│       └── mobile-customer.ts
├── shared/
│   ├── device-router.ts
│   ├── supabase.ts
│   └── types.ts
├── assets/
│   ├── favicon.ico
│   └── logo.svg
├── .github/workflows/ci.yml
├── index.html
├── style.css
├── supabase_schema.sql
├── tsconfig.json
├── vercel.json
├── vite.config.ts
└── package.json
```

---

## Setup Guide

### 1. Install Dependencies & Configure Environment
```bash
npm install
cp .env.example .env
```
Fill in `.env` with your Supabase and PayMongo credentials. Never commit `.env`.

### 2. Initialize Supabase Database & Storage
1. Open your Supabase project's **SQL Editor**.
2. Paste and execute [`supabase_schema.sql`](./supabase_schema.sql). It is idempotent and seeds the 25 catalog products and default `site_content` CMS blocks (with zero demo users).
3. In **Authentication → Providers → Email**, disable **Confirm email** so customers can sign up and log in immediately.

### 3. Promote Your First Admin Account
1. Register a normal account at `/customer/auth.html`.
2. Promote that account to `'admin'` in the Supabase SQL Editor:
```sql
UPDATE public.profiles
SET role = 'admin'
WHERE email = 'your-admin-email@example.com';
```

### 4. Local Development & Verification
```bash
npm run typecheck   # Strict tsc --noEmit
npm run build       # Vite MPA production build -> dist/
npm run dev         # Local Vite dev server (use `vercel dev` to run /api/* locally)
```

### 5. Deploy to Vercel & Register PayMongo Webhook
1. Add all keys from `.env.example` in **Vercel Project Settings → Environment Variables**.
2. Deploy (`vercel --prod` or push to `main`).
3. In the **PayMongo Dashboard → Developers → Webhooks**, register:
   - Endpoint URL: `https://<your-vercel-domain>/api/webhook`
   - Events: `checkout_session.payment.paid`, `payment.paid`, `payment.failed`
   - Copy the generated signing secret (`whsec_...`) to `PAYMONGO_WEBHOOK_SECRET` in Vercel environment variables.

> **Security Note:** Rotate any Supabase or PayMongo keys that were previously committed in git history before going live.
