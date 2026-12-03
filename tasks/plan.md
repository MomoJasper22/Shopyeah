# Implementation Plan: Shopyeah Full-Stack TypeScript Overhaul

## Overview

Overhaul the existing client-side static storefront (`ShopyeahPH`) into a database-backed, full-stack TypeScript e-commerce platform using **Vanilla HTML5, CSS3, and TypeScript (zero UI frameworks)**, **Vite** (strictly as a multi-page TypeScript/CSS bundler), **Supabase** (Auth, PostgreSQL with RLS, and Storage), **PayMongo** (Checkout Sessions & Webhooks), and **Vercel Serverless Functions** (`/api/*`). The platform serves dedicated Desktop and Mobile UIs for both Customers (`/customer/`, `/customer/mobile/`) and Admins (`/admin/`, `/admin/mobile/`), including a WordPress-style no-code Landing Page CMS editor (`edit-page.html`) backed by `site_content` and Supabase Storage (`landing-media`).

---

## Codebase Audit Findings (Current State)

Inspection of the current repository revealed the following starting baseline:
- **Git state**: Only `shopyeah_prompt.md` is currently tracked on `main`; the 15 legacy static storefront files (`index.html`, `product.html`, `cart.html`, `auth.html`, `profile.html`, `aboutus.html`, `contact.html`, `login.html`, `app.js`, `style.css`, `products.json`, `logo.svg`, `favicon.ico`, `README.md`, `Agents.md`) are untracked in the working directory, and `tasks/` is empty.
- **Design & domain assets to preserve**:
  - `style.css` (~4,132 lines) defines the brand CSS design tokens (`--color-primary: #1e56cf`, `--color-primary-dark: #123e9c`, `--color-accent: #f5f874`, `--max-width: 1460px`, shadows, radii, and transitions) and responsive styling.
  - `products.json` holds 25 curated tech products across 7 categories (`Smartphones`, `Laptops`, `Audio`, `Tablets`, `Wearables`, `Accessories`, `Gaming`), and `app.js` defines `PRODUCT_OPTIONS` (color swatches + storage/memory/add-on price deltas for 22 items), Philippine shipping rules (₱1,500 free shipping threshold, ₱120 standard fee), and promo code `SHOPYEAH100` (₱100 off).
  - `logo.svg` and `favicon.ico` provide brand vector and icon assets.
- **Security observations**:
  - `shopyeah_prompt.md` currently contains inline credential values on `main`; `.env` must remain gitignored and `.env.example` must contain placeholders only.

---

## Architecture Decisions

1. **Bundler & MPA Strategy (Vite + TypeScript, Zero UI Frameworks)**
   - Use **Vite** (`vite.config.ts`) purely as a multi-page application (MPA) TypeScript/CSS compiler targeting `dist/`, with zero frontend frameworks.
   - Explicitly `define` only the 3 public client config variables (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY`) from `.env` / process environment in `vite.config.ts` instead of broadening `envPrefix`, guaranteeing `SUPABASE_SECRET_KEY` and `PAYMONGO_SECRET_KEY` can never enter the browser bundle.
   - Use **Vercel Serverless Functions** (`/api/*.ts`) with `jose` for asymmetric JWT verification via `SUPABASE_JWKS_URL`, plus `@vercel/node` types.

2. **Directory Structure & Shared Storefront Core**
   - Keep the exact clean target structure from `shopyeah_prompt.md` (`api/`, `admin/`, `admin/mobile/`, `customer/`, `customer/mobile/`, `shared/`, `assets/`).
   - Place shared TypeScript types in `shared/types.ts`, Supabase client/RBAC/data helpers in `shared/supabase.ts` (including cart/variant/currency helpers or a minimal `shared/` helper so Desktop and Mobile UIs never duplicate business logic), and viewport/UA redirection in `shared/device-router.ts`.
   - Desktop customer views load `customer/customer.ts` and `style.css`; mobile customer views load `customer/mobile/mobile-customer.ts` and `customer/mobile/mobile-customer.css`. Desktop admin views load `admin/admin.ts` and `admin/admin.css`; mobile admin views load `admin/mobile/mobile-admin.ts` and `admin/mobile/mobile-admin.css`.
   - Place shared server-side JWT/admin-role verification in `api/_auth.ts` (Vercel ignores `_`-prefixed files in `api/` as HTTP endpoints) so `checkout.ts` and `admin-actions.ts` share one verified auth path without duplicating logic.

3. **Routing & Legacy Compatibility**
   - Root `index.html` acts as a clean storefront entrypoint invoking `device-router.ts` to route `/` cleanly to `/customer/index.html` or `/customer/mobile/index.html` (and `vercel.json` handles clean rewrites for `/`, `/admin`, `/customer`, `/api/*`, and legacy root `*.html` paths).
   - `shared/device-router.ts` only redirects paths that have an explicit mobile counterpart (`index.html`, `product.html`, `cart.html`, `profile.html`, `auth.html` under `/customer/`; `index.html`, `edit-page.html`, `profile.html` under `/admin/`), preventing 404s on `aboutus.html` or `contact.html` and supporting a `?view=desktop` session override to avoid redirect traps.

4. **Database Schema, RLS & Security Hardening (`supabase_schema.sql`)**
   - Make all DDL, triggers, policies, bucket creation, and seeds strictly idempotent (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`, `ON CONFLICT`).
   - Seed the 25 products (preserving `original_price`, `badge`, `rating`, `reviews_count`, and `options` JSONB from legacy data) and reset the `products.id` identity sequence via `setval` so subsequent Admin product inserts do not collide on PK `1..25`.
   - Include zero demo user accounts. The `auth.users` insert trigger (`SECURITY DEFINER`, `set search_path = ''`) always creates `public.profiles` with `role = 'customer'`.
   - Prevent RLS recursion and privilege escalation: create `private.is_admin()` (`SECURITY DEFINER`, `set search_path = ''`, checking `(select auth.uid())`) for admin policies, wrap `auth.uid()` calls in `(select auth.uid())`, index all RLS/FK columns (`orders(user_id)`, `order_items(order_id)`), and block authenticated customers from modifying `profiles.role`.
   - Store default delivery address (`default_address jsonb`) and `phone` on `profiles` so customer checkout autofill works across devices via Supabase instead of `localStorage`.

5. **Server-Authoritative Checkout & PayMongo Verification**
   - Cart items live in `localStorage` (storing `product_id`, `variant_key`, `quantity`) and are hydrated against live Supabase `products` prices/stock on render.
   - `api/checkout.ts` verifies the user's Bearer JWT, queries authoritative `products` prices/stock and `options` deltas via `SUPABASE_SECRET_KEY`, computes subtotal, `SHOPYEAH100` promo discount, and ₱1,500-threshold shipping on the server, creates a `pending` row in `orders` + `order_items`, creates a PayMongo Checkout Session (`gcash`, `paymaya`, `card`), and stores `paymongo_checkout_id`.
   - `api/webhook.ts` handles PayMongo events, verifies `Paymongo-Signature` when `PAYMONGO_WEBHOOK_SECRET` is configured AND double-checks session status via PayMongo REST API (`GET /v1/checkout_sessions/{id}` using `PAYMONGO_SECRET_KEY`), then idempotently marks `payment_status = 'paid' | 'failed'` and decrements product stock once. `api/checkout.ts` also supports authenticated `GET ?verify_order_id=...` fallback verification on PayMongo `success_url` return.

6. **Customer Storefront & No-Code Admin CMS**
   - `customer/product.html` preserves catalog search, category tabs, sorting, and the variant configuration modal (`Check` / `View Deal`) while hydrating live from Supabase `products`.
   - `admin/edit-page.html` (and mobile counterpart) provides a block-based CMS editor mapped 1-to-1 to `site_content` keys (`announcement_bar`, `hero_banner`, `hero_featured`, `trust_strip`, `brand_discovery`, `about_story`, `contact_info`) with direct image uploads to `landing-media` and live preview before publishing.

7. **Safe Incremental Replacement**
   - Keep legacy root files temporarily untouched during build-out so each vertical slice can be referenced and verified cleanly; prune obsolete files (`app.js`, `products.json`, `login.html`, `Agents.md`, legacy root pages) in a dedicated cleanup task once replacements are verified.

---

## Dependency Graph

```text
[Tasks 1-2: Scaffolding, Vite MPA, Vercel, CI, Assets]
          │
          ├──► [Task 3: supabase_schema.sql (Tables, RLS, Buckets, Product & CMS Seeds)]
          │           │
          │           ▼
          ├──► [Tasks 4-5: Shared TS Layer (types, supabase client, device-router, root index)]
          │           │
          │           ├──► [Tasks 6-8: Vercel API (/api/checkout, /api/webhook, /api/admin-actions)]
          │           │
          │           ├──► [Tasks 9-13: Customer Desktop (/customer/*)]
          │           │           │
          │           │           └──► [Tasks 14-16: Customer Mobile (/customer/mobile/*)]
          │           │
          │           └──► [Tasks 17-19: Admin Desktop (/admin/* + CMS Editor)]
          │                       │
          │                       └──► [Tasks 20-21: Admin Mobile (/admin/mobile/*)]
          │
          ▼
[Tasks 22-23: Legacy Pruning, Full Typecheck/Build/Secret Audit, README Update]
```

---

## Task List

### Phase 1: Foundation, Schema & Shared Layer
- [ ] Task 1: Initialize TypeScript project and environment configuration
- [ ] Task 2: Configure Vite MPA build, Vercel routing, CI workflow, and static assets
- [ ] Task 3: Author idempotent Supabase schema, RLS policies, storage buckets, and product seed
- [ ] Task 4: Implement shared TypeScript domain types and Supabase client helpers
- [ ] Task 5: Implement device router and root storefront entry point

### Checkpoint: Foundation & Schema
- [ ] `npx tsc --noEmit` and `npm run build` succeed with zero errors
- [ ] `supabase_schema.sql` contains zero demo users, resets identity sequence, and enforces admin/customer RLS
- [ ] `.env` is ignored by git and `.env.example` has placeholders only

### Phase 2: Backend Serverless Functions (`/api/*`)
- [ ] Task 6: Implement shared JWT verifier and PayMongo checkout endpoint
- [ ] Task 7: Implement PayMongo payment webhook handler
- [ ] Task 8: Implement privileged Admin actions endpoint

### Checkpoint: Backend API Contracts
- [ ] `npx tsc --noEmit` passes across `api/` and `shared/`
- [ ] Server-side total calculation, JWT + role guards, and idempotent payment updates verified

### Phase 3: Customer Desktop Storefront (`/customer/*`)
- [ ] Task 9: Refactor base stylesheet tokens and build customer auth page
- [ ] Task 10: Build dynamic customer landing, about, and contact pages
- [ ] Task 11: Build customer product catalog and variant detail modal

### Checkpoint: Customer Storefront & Catalog
- [ ] Auth (no email confirmation), CMS landing page, and Supabase product catalog render cleanly

- [ ] Task 12: Build customer cart and PayMongo checkout flow
- [ ] Task 13: Build customer profile, saved address, and order history page

### Checkpoint: Customer Desktop End-to-End
- [ ] All desktop customer pages build cleanly and render dynamic Supabase CMS + product data
- [ ] Cart calculation, PayMongo checkout trigger, and profile orders work end-to-end

### Phase 4: Customer Mobile UI (`/customer/mobile/*`)
- [ ] Task 14: Build mobile customer shell, styles, and auth view
- [ ] Task 15: Build mobile customer home and catalog views
- [ ] Task 16: Build mobile customer cart and profile views

### Checkpoint: Customer Mobile & Device Routing
- [ ] Mobile customer pages build cleanly and `device-router.ts` routes mobile/desktop cleanly without redirect loops

### Phase 5: Admin Desktop Portal & CMS (`/admin/*`)
- [ ] Task 17: Build admin desktop shell, RBAC guard, and product/order/user CRUD
- [ ] Task 18: Build WordPress-style no-code landing page CMS editor
- [ ] Task 19: Build admin profile and store settings page

### Checkpoint: Admin Desktop & CMS Sync
- [ ] Non-admins are immediately redirected away from `/admin/*`
- [ ] Product CRUD, image uploads (`product-images`, `landing-media`), and CMS publishing reflect on customer pages

### Phase 6: Admin Mobile UI (`/admin/mobile/*`)
- [ ] Task 20: Build mobile admin dashboard and CRUD views
- [ ] Task 21: Build mobile admin landing page editor and profile view

### Checkpoint: Admin Mobile & RBAC
- [ ] All mobile admin pages build cleanly, enforce admin RBAC, and support touch navigation

### Phase 7: Cleanup, Verification & Documentation
- [ ] Task 22: Prune obsolete legacy files and verify directory structure
- [ ] Task 23: Run full build/security verification and update `README.md`

### Checkpoint: Complete
- [ ] All acceptance criteria met
- [ ] `npx tsc --noEmit`, `npm run build`, and client secret-leak scan pass
- [ ] Ready for human review and deployment

---

## Parallelization Opportunities

- **Independent after Task 5 + Checkpoint 1**:
  - Track A: Backend `/api/*` endpoints (Tasks 6–8)
  - Track B: Customer Desktop UI (Tasks 9–13, using the agreed `/api/checkout` contract)
  - Track C: Admin Desktop UI (Tasks 17–19, using the agreed `/api/admin-actions` contract)
- **Independent after Desktop counterparts**:
  - Mobile Customer (Tasks 14–16) can run in parallel with Admin Desktop (Tasks 17–19) once `shared/` helpers stabilize.
  - Mobile Admin (Tasks 20–21) can run in parallel with late verification preparation.
- **Must remain sequential**:
  - Schema (`Task 3`) -> `shared/types.ts` & `shared/supabase.ts` (`Task 4`) -> UI & API consumers.
  - Legacy file deletion (`Task 22`) MUST wait until all new Desktop and Mobile views are built and verified.

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Credentials committed in `shopyeah_prompt.md` on `main` | High | Keep `.env` strictly in `.gitignore`, use placeholders in `.env.example`, never embed `SUPABASE_SECRET_KEY` or `PAYMONGO_SECRET_KEY` in client TS, and recommend rotating exposed test/project keys if repo is public. |
| Infinite RLS recursion on `profiles` admin checks | High | Use a `SECURITY DEFINER` helper `private.is_admin()` with `set search_path = ''` and `(select auth.uid())`, revoking public execute, instead of querying `public.profiles` inline inside `profiles` policies. |
| Customer self-promoting `role` to `'admin'` | High | Enforce default `'customer'` inside `auth.users` signup trigger and block `role` column updates via RLS `WITH CHECK` / column privilege guard. |
| Vite `envPrefix` leaking `SUPABASE_SECRET_KEY` to client JS | High | Do NOT broaden `envPrefix`; explicitly `define` only `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY` in `vite.config.ts`, and verify `dist/` via string scan in Task 23. |
| `products.id` identity collision after seeding IDs 1–25 | Med | Reset `products` identity sequence via `setval` at the end of `supabase_schema.sql`. |
| Local dev webhook delivery failure from PayMongo to `localhost` | Med | Support both `api/webhook.ts` (signature + PayMongo API re-fetch) AND authenticated `GET /api/checkout?verify_order_id=...` fallback on `success_url` redirect. |
| Mobile redirect 404 on pages without `/mobile/` views (`aboutus.html`, `contact.html`) | Med | Restrict `device-router.ts` redirects strictly to routes with matching `/mobile/` pages and provide `?view=desktop` bypass. |
| Double stock deduction on duplicate PayMongo webhook retries | Med | Update `orders.payment_status` conditionally (`WHERE id = $1 AND payment_status <> 'paid'`) before decrementing `products.stock`. |

---

## Open Questions

1. **Cash on Delivery (COD) support**: The legacy storefront supported COD alongside GCash, Maya, and Cards, while `shopyeah_prompt.md` specifies PayMongo Checkout Sessions (GCash, Maya, Cards). Should `cart.html` keep a COD option (inserting a `pending` order directly without redirecting to PayMongo) or route all checkouts strictly through PayMongo?
2. **Legacy `shopyeah_prompt.md` keys**: Since `shopyeah_prompt.md` is already committed to `main` with project keys, do you want to keep it in the repo as-is or rotate/scrub the secret keys after setup?
3. **Mobile `About Us` & `Contact` pages**: Section 4 omits `aboutus.html` and `contact.html` from `/customer/mobile/`. Should mobile footer links point to `/customer/aboutus.html` and `/customer/contact.html` (styled responsively via `style.css`), or would you prefer adding mobile variants too?
