# SHOPYEAH — Philippine Tech & Gadgets E-Commerce Platform

[![Live Site](https://img.shields.io/badge/Live%20Website-shopyeah.vercel.app-1e56cf?style=for-the-badge&logo=vercel)](https://shopyeah.vercel.app)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict%20MPA-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](tsconfig.json)
[![Vite](https://img.shields.io/badge/Vite-8.x-646cff?style=for-the-badge&logo=vite&logoColor=white)](vite.config.ts)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%7C%20Postgres%20RLS%20%7C%20Storage-3ecf8e?style=for-the-badge&logo=supabase&logoColor=white)](supabase_schema.sql)
[![PayMongo](https://img.shields.io/badge/PayMongo-Checkout%20Sessions-0f172a?style=for-the-badge)](api/checkout.ts)

Full-stack e-commerce storefront and administrative CMS built for the Philippine market with **HTML5, CSS3, Vanilla TypeScript (Vite Multi-Page Application)**, **Vercel Serverless Functions (`/api/*.ts`)**, **Supabase** (Authentication, PostgreSQL with Row-Level Security, Storage), and **PayMongo Checkout Sessions**.

---

## Table of Contents

- [Live Demo & Credentials](#live-demo--credentials)
- [Key Features](#key-features)
  - [Customer Storefront & Catalog](#customer-storefront--catalog)
  - [Private Account-Scoped Cart & Buy Now](#private-account-scoped-cart--buy-now)
  - [Server-Verified Checkout & Payments](#server-verified-checkout--payments)
  - [Customer Account & Support](#customer-account--support)
  - [Admin Portal & Visual Storefront CMS](#admin-portal--visual-storefront-cms)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [API Endpoints](#api-endpoints)
- [Database Schema & Row-Level Security (RLS)](#database-schema--row-level-security-rls)
- [Local Setup & Deployment](#local-setup--deployment)
- [Team Contributors](#team-contributors)

---

## Live Demo & Credentials

- **Live Website:** [https://shopyeah.vercel.app](https://shopyeah.vercel.app)

### Demo Accounts

| Role | Email | Password | Portal Access |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@shopyeah.com` | `123456789` | Storefront + Admin Portal (`/admin/`), Products & Variant Matrix CRUD, Orders, Ledger, Users, Support & Visual CMS |
| **Customer** | `customer@gmail.com` | `123456789` | Storefront, Private Cart, Buy Now, Checkout (COD / PayMongo), Profile, Avatar Cropper & Order Tracking |

> Sign in at [`/auth.html`](https://shopyeah.vercel.app/auth.html) — users are automatically routed to the appropriate desktop or mobile portal based on their role and viewport.

---

## Key Features

### Customer Storefront & Catalog
- **Zero UI Frameworks:** Built with semantic HTML5, custom CSS3 design tokens (`style.css`, `mobile/customer-mobile.css`), and modular strict TypeScript (`src/`, `admin/`).
- **Automatic Desktop & Mobile Routing (`src/auth.ts`):** Detects device type, touch capabilities, and viewport breakpoints (`<= 768px`) on load, resize, and orientation changes to route seamlessly between desktop views (`/`) and dedicated mobile views (`/mobile/`, `/admin/mobile/`), with `?view=desktop` and `?view=mobile` session overrides.
- **Catalog, Search & Filtering (`src/store.ts`):** Browse 25 seeded tech products across **7 categories** (*Smartphones, Laptops, Audio, Tablets, Wearables, Accessories, Gaming*) with live keyword search, category pills/dropdowns, and sorting (*Featured, Price Low–High, Price High–Low, Name A–Z, Highest Rated*).
- **Interactive Variant Configurator (`Check` / `View Deal` Modal):** Supports color swatches, memory/storage chips, per-variant pricing & stock matrices, option-specific images/descriptions, quantity steppers, and admin-configured per-product cart/buy limits (`max_cart_qty`, `max_buy_qty`).
- **CMS-Driven Hero Deal Carousel:** Dynamic hero slides with customizable featured product overrides, deal prices, badge/title/price typography styles, swipe support, and auto-advance intervals.
- **Fast Multi-Page Transitions & Keep-Alive Page Caching (`src/cache.ts`, `src/page-cache.ts`):** Lightweight Stale-While-Revalidate (SWR) data caching, hover/touch HTML warming, and a detached-DOM Keep-Alive router across both **Customer** (desktop & mobile) and **Admin** (desktop & mobile) portals so visited pages swap back in instantaneously without full reloads, preserving state while syncing cart, order, and CMS updates.

### Private Account-Scoped Cart & Buy Now
- **Authentication Required (`src/cart.ts`, `src/store.ts`):** Guests cannot add items to the cart, trigger **Buy Now**, or view/manage cart contents. Unauthenticated attempts prompt the user and redirect to `/auth.html?next=...`.
- **Strictly Owner-Only Database Persistence (`public.cart_items`):** Cart items are persisted per user in PostgreSQL with strict RLS policies enforcing `(SELECT auth.uid()) = user_id` for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`. Anonymous (`anon`) access is revoked, and **admins have zero RLS access** to any other user's cart items.
- **Clean Session & Storage Isolation:** Legacy unscoped browser keys are purged automatically, client caches are scoped by `user_id` (`shopyeah_cart_v2_<uid>`), and all local cart/Buy Now/promo/pending-checkout state is wiped on sign-out and account switch.
- **Automatic Reconciliation & Stock/Limit Clamping:** Live product stock, admin order limits (`max_cart_qty` / `max_buy_qty`), and header/mobile cart badges stay synchronized across pages, tabs, and browser history (`pageshow`).

### Server-Verified Checkout & Payments
- **Canonical Server Validation (`api/checkout.ts`):** Authenticates the caller's Supabase JWT, fetches authoritative product/variant prices, Hero Deal overrides, and stock from PostgreSQL, enforces `max_cart_qty` / `max_buy_qty` limits, validates stock availability, and computes totals server-side.
- **Promos & Shipping Rules:**
  - **Free Nationwide Shipping:** Orders with subtotal `>= ₱1,500` qualify for free shipping (otherwise `₱120` standard shipping).
  - **Promo Code:** `SHOPYEAH100` applies a `₱100 OFF` discount.
- **Flexible Payment Methods:**
  - **Cash on Delivery (COD):** Available for orders up to `₱5,000`; immediately confirms the order, decrements product/variant stock, and clears the user's cart on both server and client.
  - **Online Payment (PayMongo Checkout Sessions):** Dynamically queries enabled merchant capabilities (`card`, `gcash`, `paymaya`, `grab_pay`, `qrph`, `billease`, `dob`, `dob_ubp` with safe fallback) and redirects to PayMongo hosted checkout. Returning to `profile.html` verifies payment status via `GET /api/checkout?order_id=...`, decrements stock, and clears the user's cart.

### Customer Account & Support
- **Instant Registration & 8-Digit OTP Password Recovery (`src/auth.ts`):** Sign up with instant session login (when email confirmation is disabled in Supabase), sign in, or reset forgotten passwords using a 3-step 8-digit email OTP verification modal.
- **Customer Profile Portal (`profile.html`, `mobile/profile.html`):**
  - Manage personal details (`full_name`, `phone`) and default Philippine delivery address (`street`, `barangay`, `city`, `province`, `zip`).
  - **Interactive Avatar Cropper (`src/avatar-editor.ts` & `api/avatar.ts`):** Pan-and-zoom circular cropper exporting `400x400` images to the `site-assets` bucket under `avatars/<user_id>/`.
  - **Order History:** View tracking IDs (`O-xxxxxxxxx`), payment codes (`S-xxxxxxxx`), itemized line items, payment status, and order fulfillment status.
- **Customer Support Form (`contact.html`, `api/contact.ts`):** Authenticated or guest support inquiries saved to `public.contact_messages` with optional order reference number.

### Admin Portal & Visual Storefront CMS
Accessible exclusively to users with `role = 'admin'` via `/admin/` and `/admin/mobile/`:
- **Dashboard (`admin/index.html`):** Live KPI overview (total products, total orders, paid revenue, pending orders) and quick navigation.
- **Products & Variant Matrix CRUD (`admin/products.html`):** Create, edit, and delete products, manage multi-group variant combinations with individual prices/stocks/images, configure `max_cart_qty` / `max_buy_qty`, upload images to `site-assets`, and automatically strip light studio backgrounds (`src/image-bg.ts`).
- **Orders & PayMongo Sync (`admin/orders.html`, `api/admin-actions.ts`):** Filter orders by stage, update `order_status` (`processing`, `shipped`, `delivered`, `cancelled`) and `payment_status`, and manually verify pending PayMongo sessions (`sync-paymongo`).
- **Sales Ledger (`admin/ledger.html`):** Filterable transaction ledger by payment method, status, and date range with revenue summaries.
- **User Management (`admin/users.html`):** View customer and admin profiles, order counts, total spent, recent orders, create new accounts, and deactivate accounts.
- **Support Inbox (`admin/support.html`):** Triage customer inquiries (`open`, `in_progress`, `resolved`), record internal admin notes, and delete resolved messages.
- **Live Visual Storefront CMS (`admin/edit-page.html`):** Side-by-side live iframe preview and editor for Home, Products, About Us, Contact Us, Auth copy, Announcement bar, Hero Deal carousel slides, and per-page background images (`src/cms.ts`).
- **Admin Profile (`admin/profile.html`):** Manage administrator profile details, cropped avatar, and password updates.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | HTML5, CSS3, Vanilla TypeScript (`strict: true`), Vite 8 MPA |
| **Backend / Serverless** | Vercel Serverless Functions (`@vercel/node`, `/api/*.ts`) |
| **Database & Auth** | Supabase PostgreSQL with Row-Level Security (RLS) & Supabase Auth |
| **File Storage** | Supabase Storage (`site-assets` public bucket with scoped RLS) |
| **Payments** | PayMongo Checkout Sessions API (`GCash`, `Maya`, `Card`, `GrabPay`, `QRPh`, etc.) |
| **Hosting** | Vercel (`vercel.json` security headers, redirects & static asset caching) |

---

## Project Structure

```text
├── api/
│   ├── admin-actions.ts      # Admin-only API: stats, orders, PayMongo sync, users, support
│   ├── avatar.ts             # Authenticated user avatar upload & removal
│   ├── checkout.ts           # Server-verified COD & PayMongo Checkout Sessions + cart clearing
│   └── contact.ts            # Storefront contact form submission endpoint
├── admin/                    # Admin Desktop Portal (index, products, orders, ledger, users, support, edit-page, profile)
│   ├── admin.css             # Admin portal styles
│   ├── admin.ts              # Admin portal controller & CMS editor logic
│   └── mobile/               # Dedicated Admin Mobile Portal (/admin/mobile/*.html + admin-mobile.css)
├── mobile/                   # Dedicated Customer Mobile Storefront (/mobile/*.html + customer-mobile.css)
├── src/
│   ├── auth.ts               # Auth flows, 8-digit OTP recovery, device/role routing, header nav
│   ├── avatar-editor.ts      # Interactive pan & zoom avatar cropper modal
│   ├── cache.ts              # Client SWR cache & speculative MPA link prefetcher
│   ├── cart.ts               # Private per-user cart persistence (public.cart_items), Buy Now & badge sync
│   ├── cms.ts                # Storefront CMS loader, hero carousel parser & DOM binder
│   ├── image-bg.ts           # Client-side edge flood-fill background removal for product images
│   ├── page-cache.ts         # Detached-DOM Keep-Alive page cache & soft navigation router
│   ├── store.ts              # Catalog, variant modal, auth-gated cart/Buy Now, checkout & profile
│   ├── supabase.ts           # Supabase browser client, shared TypeScript types & helpers
│   └── vite-env.d.ts         # Vite client & build-time env typings
├── index.html                # Storefront Home (plus product, cart, auth, profile, aboutus, contact)
├── style.css                 # Shared design tokens & storefront stylesheet
├── supabase_schema.sql       # Complete PostgreSQL schema, triggers, RLS policies, storage & 25-product seed
├── package.json              # Scripts & dependencies
├── tsconfig.json             # Strict TypeScript compiler configuration
├── vite.config.ts            # Vite Multi-Page Application (30 HTML entry points) config
├── vercel.json               # Vercel build config, /login.html redirect & security headers
└── .env.example              # Required environment variable template
```

---

## API Endpoints

| Endpoint | Methods | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/checkout` | `POST`, `GET` | User JWT | `POST`: Recomputes canonical prices/discounts/shipping, validates stock & limits, creates order, clears `cart_items` on COD or creates PayMongo Checkout Session. `GET`: Verifies PayMongo payment status on return and decrements stock. |
| `/api/admin-actions` | `GET`, `POST` | Admin JWT | Dashboard stats, order listing & status updates, PayMongo session sync, user directory & account creation/deactivation, support message management. |
| `/api/avatar` | `POST` | User JWT | Validates and uploads base64 JPEG/PNG/WebP cropped avatars to `site-assets/avatars/<uid>/` or clears the user's avatar. |
| `/api/contact` | `POST` | Optional JWT | Validates and stores customer support inquiries in `public.contact_messages`. |

---

## Database Schema & Row-Level Security (RLS)

All tables live in `public` with RLS enabled (`supabase_schema.sql`):

| Table | Purpose | RLS Access Model |
| :--- | :--- | :--- |
| `public.profiles` | User profile, customer code (`C-xxxxxx`), default address, avatar & `role` | Users can read/update only their own row; admins can read/update all; `prevent_role_escalation` trigger blocks self-promotion. |
| `public.products` | Product catalog, pricing, stock, product code (`P-xxxx`) & `metadata` (variants, limits) | Public `SELECT`; admin-only `INSERT`, `UPDATE`, `DELETE`. |
| `public.landing_page_content` | Storefront CMS text, images, backgrounds & hero carousel JSON | Public `SELECT`; admin-only `INSERT`, `UPDATE`, `DELETE`. |
| `public.cart_items` | Private per-user shopping cart items & variant selections | **Strictly owner-only** (`(SELECT auth.uid()) = user_id`) for authenticated users; **`anon` revoked; no admin access**. |
| `public.orders` | Customer orders, tracking ID (`O-xxxxxxxxx`), payment code (`S-xxxxxxxx`) & PayMongo IDs | Users can read/insert only their own orders; admins can read/update/delete all. |
| `public.order_items` | Order line items & snapshots | Users can read/insert items belonging to their own orders; admins have full management access. |
| `public.contact_messages` | Customer support tickets & admin triage status/notes | Public/authenticated `INSERT`; admin-only `SELECT`, `UPDATE`, `DELETE`. |

---

## Local Setup & Deployment

### 1. Environment Variables
Copy `.env.example` to `.env` (never commit `.env`) and configure the same variables in **Vercel Project Settings → Environment Variables**:

```env
# Supabase
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key_here
SUPABASE_SECRET_KEY=sb_secret_your_key_here

# PayMongo (Server-only Checkout Sessions Secret Key)
PAYMONGO_SECRET_KEY=sk_test_your_secret_key_here
```

> `SUPABASE_SECRET_KEY` and `PAYMONGO_SECRET_KEY` are strictly server-side and are never bundled into client assets (`vite.config.ts` only injects `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`).

### 2. Supabase Database, Storage & Auth Setup
1. Open your Supabase project's **SQL Editor** and run [`supabase_schema.sql`](supabase_schema.sql) to create all 7 tables (including `public.cart_items`), triggers, RLS policies, the `site-assets` storage bucket, the 25-product catalog seed, and Storefront CMS defaults.
2. In **Supabase Dashboard → Authentication → Providers → Email**, turn **OFF** **Confirm email** so newly registered customers are signed in immediately.
3. Register an account via `/auth.html`, then promote it to admin in the **SQL Editor**:
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'admin@shopyeah.com';
   ```

### 3. Local Development & Build
```bash
npm install
npm run typecheck
npm run build
```

- Run `npm run dev` to preview the Vite frontend locally.
- Run `npx vercel dev` for full-stack local testing including `/api/*.ts` serverless functions (`checkout`, `admin-actions`, `avatar`, `contact`).

### 4. Production Deployment (Vercel)
Push to your connected GitHub repository or deploy via Vercel CLI (`vercel --prod`). Vercel runs `npm run build` (`vite.config.ts`) and serves `dist/` alongside `/api/*.ts` serverless functions with the security headers defined in [`vercel.json`](vercel.json).

---

## Team Contributors

- **Kate Alliet**
- **Angel Lohr Mallorca**
- **Mary Joy Equibal**
- **Momo, Jasper E.**
- **Flores, Dewi Sri**

© 2026 **SHOPYEAH Philippines**. All rights reserved.
