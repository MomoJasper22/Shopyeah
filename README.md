# SHOPYEAH — Philippine Tech & Gadgets E-Commerce Platform

[![Live Site](https://img.shields.io/badge/Live%20Website-shopyeah.vercel.app-1e56cf?style=for-the-badge&logo=vercel)](https://shopyeah.vercel.app)

Full-stack e-commerce storefront and admin CMS built with **HTML5, CSS3, Vanilla TypeScript (Vite MPA)**, **Vercel Serverless Functions (`/api/*.ts`)**, **Supabase** (Auth, PostgreSQL + RLS, Storage), and **PayMongo Checkout Sessions**.

---

## Live Demo

- **Live Website:** [https://shopyeah.vercel.app](https://shopyeah.vercel.app)

### Demo Credentials

| Role | Email | Password | Portal Access |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@shopyeah.com` | `123456789` | Storefront + Admin Dashboard (`/admin/`), Visual CMS, Orders & PayMongo Sync |
| **Customer** | `customer@gmail.com` | `123456789` | Storefront, Cart, Checkout (COD / PayMongo), Profile & Order Tracking |

> Sign in at [`/auth.html`](https://shopyeah.vercel.app/auth.html) — users are automatically routed to the appropriate portal based on their role and device viewport.

---

## Key Features

- **Zero UI Frameworks:** Clean HTML5, CSS3 design tokens (`style.css`), and modular Vanilla TypeScript (`src/`, `admin/`).
- **Automatic Desktop & Mobile UI Routing (`src/auth.ts`):** Detects desktop vs. mobile devices and viewport breakpoints on load and resize/orientation changes, routing seamlessly between desktop pages and dedicated mobile views (supports `?view=desktop` and `?view=mobile` overrides).
- **Product Catalog & Variant Configurator:** Search, sort, category filtering across 7 tech departments, and a variant configuration modal (`Check` / `View Deal`) supporting color swatches, memory/storage chips, price deltas, and quantity steppers.
- **Server-Verified Checkout & Payments (`api/checkout.ts`):** Authenticates user JWT via Supabase and recomputes canonical product/variant prices, `SHOPYEAH100` (`₱100 OFF`) promo discount, and `₱1,500` free shipping threshold server-side. Supports **Cash on Delivery (up to ₱5,000)** and **PayMongo Checkout Sessions** (`GCash`, `Maya`, `Card`).
- **Admin Portal & Visual Storefront CMS (`/admin/`):**
  - **Dashboard (`admin/index.html`):** Overview metrics, Products CRUD with `site-assets` image uploads, order status management, and manual PayMongo payment sync (`api/admin-actions.ts`).
  - **Edit Storefront (`admin/edit-page.html`):** Live side-by-side CMS editor for Home, About Us, and Contact Us pages.
  - **Admin Profile (`admin/profile.html`):** Administrator identity, avatar upload, and password management.

---

## Project Structure

```text
├── api/
│   ├── admin-actions.ts      # Admin-only dashboard metrics, order status, PayMongo sync
│   └── checkout.ts           # Server-verified COD & PayMongo Checkout Sessions API
├── admin/                    # Admin desktop & mobile portals (/admin/, /admin/mobile/)
├── mobile/                   # Dedicated customer mobile views (/mobile/)
├── src/
│   ├── auth.ts               # Auth flows, role/device routing, header navigation state
│   ├── cms.ts                # Storefront CMS loader & DOM binder
│   ├── store.ts              # Catalog, variant modal, cart, checkout, profile & orders
│   └── supabase.ts           # Supabase client, shared types, storage & UI helpers
├── index.html                # Storefront home (plus product, cart, auth, profile, aboutus, contact)
├── style.css                 # Shared design system & storefront stylesheet
├── supabase_schema.sql       # PostgreSQL tables, RLS policies, storage bucket & seed data
├── vite.config.ts            # Vite Multi-Page Application build configuration
└── vercel.json               # Vercel build config, redirects & security headers
```

---

## Local Setup & Deployment

### 1. Environment Variables
Copy `.env.example` to `.env` (never commit `.env`) and configure the same variables in **Vercel Project Settings → Environment Variables**:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` *(server-only)*
- `PAYMONGO_SECRET_KEY` *(server-only — `sk_test_...` or `sk_live_...`)*

### 2. Supabase Database & Auth Setup
1. Open your Supabase project's **SQL Editor** and execute [`supabase_schema.sql`](supabase_schema.sql) to create tables (`profiles`, `products`, `landing_page_content`, `orders`, `order_items`), RLS policies, the `site-assets` storage bucket, the 25-product catalog seed, and Storefront CMS defaults.
2. Disable email confirmation in **Supabase Dashboard → Authentication → Providers → Email → Confirm email = OFF** for instant registration sign-in.
3. To promote an administrator account via SQL Editor:
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'admin@shopyeah.com';
   ```

### 3. Local Development & Build
```bash
npm install
npm run typecheck
npm run build
```
For full-stack local testing including `/api/*.ts` serverless endpoints, run `npx vercel dev`.

---

## Team Contributors

- **Kate Alliet**
- **Angel Lohr Mallorca**
- **Mary Joy Equibal**
- **Momo, Jasper E.**
- **Flores, Dewi Sri**

© 2026 **SHOPYEAH Philippines**. All rights reserved.
