# Implementation Plan: SHOPYEAH Overhaul & Vanilla TypeScript Migration

## Overview

Overhaul the **SHOPYEAH Philippines** gadget and electronics storefront by migrating application logic to **Vanilla TypeScript** (zero frontend/backend frameworks), replacing browser-only `localStorage` persistence with **Supabase** (PostgreSQL + Row Level Security, Auth without email verification, and Storage), integrating **PayMongo** Checkout Sessions (GCash, Maya, Cards) via Vercel Serverless Functions, and adding an isolated `/admin` portal with strict RBAC and a WordPress-like No-Code Visual Landing Page Editor. Existing files may be modified or deleted if necessary, and `/` will route directly to the overhauled storefront.

---

## Existing Codebase Discovery Summary

Inspected all existing repository files:
- **Domain & Brand (`index.html`, `aboutus.html`, `contact.html`, `logo.svg`, `style.css`):** SHOPYEAH Philippines — top gadgets & electronics across 7 categories (`Smartphones`, `Laptops`, `Audio`, `Tablets`, `Wearables`, `Accessories`, `Gaming`), featuring a blue/yellow design system (`--color-primary: #1e56cf`, `--color-secondary: #3b82f6`, `--color-tertiary: #6dd1f4`, `--color-accent: #f5f874`, `--max-width: 1460px`), SVG "S" monogram logo, promotional announcement bar (`SHOPYEAH100` for ₱100 off, free shipping over ₱1,500), 4 trust badges, brand discovery CTA, and footer customer care info (`shopyeah@gmail.com`, `09123456789`, `+2123456`, `Mon–Sat: 9:00 AM – 6:00 PM PHT`).
- **Catalog & Store Logic (`products.json`, `product.html`, `cart.html`, `app.js`):** 25 gadgets priced in Philippine Pesos (₱), supporting keyword search, category tabs, sorting, variant/color/storage options, quantity steppers (max 10), ₱120 standard shipping waived at ₱1,500+, and `SHOPYEAH100` promo discount.
- **Auth & Profile (`auth.html`, `profile.html`):** Client-side salted SHA-256 auth, editable full name/phone, saved delivery address fields (street, barangay, city, province, postal code), and empty-by-default order history.

---

## Architecture Decisions

1. **Multi-Page Vanilla TypeScript Build (`vite` + `tsc`) & Root Routing**
   - Use Vite in multi-page mode (`vite.config.ts`) compiling all 7 new HTML entry points (`/app/index.html`, `/app/auth.html`, `/app/store.html`, `/app/profile.html`, `/admin/index.html`, `/admin/edit-page.html`, `/admin/profile.html`) into `dist/`. `vercel.json` rewrites `/` directly to `/app/index.html`.
   - Run `tsc --noEmit` across `/app/ts`, `/admin/ts`, and `/api` before Vite builds.
   - Configure `envPrefix` in `vite.config.ts` strictly to exact public keys (`['VITE_', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY']`) so `SUPABASE_SECRET_KEY` and `PAYMONGO_SECRET_KEY` can **never** leak into client bundles.

2. **Serverless Boundary & Secret Hygiene (`/api/*`)**
   - Internal server helpers live in `api/_lib/` (`auth.ts`, `supabaseAdmin.ts`) so Vercel does not expose them as public routes, leaving only the 3 specified endpoints: `/api/create-checkout.ts`, `/api/paymongo-webhook.ts`, and `/api/admin-actions.ts`.
   - Keep `PAYMONGO_SECRET_KEY` and `SUPABASE_SECRET_KEY` strictly out of Git commits (local `.env` only, gitignored; PayMongo secret key entered manually in Vercel Environment Variables). Never commit real keys in `.env.example` or source files.
   - Never trust client-submitted product prices or totals: `/api/create-checkout.ts` verifies the customer's Supabase JWT, fetches active `products` prices directly from Supabase, calculates subtotal/promo/shipping server-side, creates a `pending` order, converts PHP pesos to integer centavos (`Math.round(amount * 100)`), and calls PayMongo Checkout Sessions API (`payment_method_types: ["gcash", "paymaya", "card"]`).
   - `/api/paymongo-webhook.ts` verifies incoming events (via `Paymongo-Signature` HMAC-SHA256 when `PAYMONGO_WEBHOOK_SECRET` is set, plus direct PayMongo Checkout Session API verification via `PAYMONGO_SECRET_KEY`) and updates `orders.payment_status` idempotently.

3. **Postgres Schema (`supabase-postgres-best-practices`), RLS & Admin Setup (`supabase/schema.sql`)**
   - Apply Supabase Postgres Best Practices: `text` over `varchar(n)`, `timestamptz`, `numeric(12,2)` for currency, `uuid` primary keys, explicit indexes on every foreign key (`orders.user_id`, `order_items.order_id`, `order_items.product_id`, `site_content.updated_by`), partial indexes for active products and pending orders, idempotent `DO $$` constraint blocks, and `(select auth.uid())` caching in RLS policies.
   - Define `private.is_admin()` (`SECURITY DEFINER`, `set search_path = ''`, residing in a non-API-exposed `private` schema) so RLS policies check admin role without triggering Postgres RLS infinite recursion.
   - `handle_new_user()` trigger always assigns `role = 'customer'` on signup (email verification is disabled under Supabase Auth Email provider settings for immediate login); a `BEFORE UPDATE` trigger on `profiles` blocks non-admins from changing `role`.
   - Zero demo/seed user records in SQL. Provision `admin@shopyah.com` (`role = 'admin'`) directly via Supabase Auth Admin API during setup.
   - Idempotently import all 25 curated items from `products.json` plus 10 additional Filipino tech gadgets (35 products total across all 7 categories) via `ON CONFLICT (slug) DO NOTHING`.

4. **CMS Fallback & Live Visual Editing**
   - `site_content` stores structured JSON blocks (`announcement`, `hero`, `trust_badges`, `categories`, `featured_section`, `brand_discovery`, `about_story`, `footer_contact`, `store_settings`) plus `is_visible` and `sort_order`.
   - `app/ts/cmsRenderer.ts` includes clean SHOPYEAH default block definitions mirroring the legacy landing page so `/app/index.html` renders completely even before an Admin first publishes to `site_content`.
   - `/admin/edit-page.html` renders a split-pane No-Code editor (section/field controls + Supabase Storage `site-assets` image uploader + real-time preview pane) that updates `site_content` on Publish.

5. **Admin RBAC Isolation (`/admin/*`)**
   - `admin/ts/rbacGuard.ts` hides the page until session + `profiles.role === 'admin'` verify cleanly, redirecting guests to `/app/auth.html` and non-admin users to `/app/index.html`.
   - User role promotions/demotions and cross-user admin actions run through `/api/admin-actions.ts`, which verifies the caller's Bearer JWT against `SUPABASE_JWKS_URL` using `jose` and re-checks `role === 'admin'` via `SUPABASE_SECRET_KEY`.

---

## Task List

Detailed task specifications, acceptance criteria, and verification steps are recorded in [todo.md](file:///d:/Documents/ShopyeahPH/tasks/todo.md).

### Phase 1: Foundation, Tooling & Database Schema
- [ ] Task 1: Initialize package manifest, TypeScript config, and Vite multi-page build
- [ ] Task 2: Configure environment templates, Vercel routing, and GitHub Actions CI
- [ ] Task 3: Author Supabase schema, RLS policies, Storage bucket, and catalog import (25 + 10 products)

### Checkpoint: Foundation (After Tasks 1–3)
- [ ] Dependencies install cleanly, `tsc --noEmit` runs, `supabase/schema.sql` ready/applied, `admin@shopyah.com` provisioned

### Phase 2: Shared TypeScript Core & Serverless API
- [ ] Task 4: Implement shared TypeScript domain types and browser Supabase client
- [ ] Task 5: Implement server-side JWKS auth and Supabase admin client utilities
- [ ] Task 6: Build PayMongo checkout session serverless endpoint
- [ ] Task 7: Build PayMongo webhook handler
- [ ] Task 8: Build protected Admin actions endpoint

### Checkpoint: Core & API (After Tasks 4–8)
- [ ] `npx tsc --noEmit` passes with zero errors; zero secret keys imported in client modules

### Phase 3: Customer Storefront (`/app`)
- [ ] Task 9: Build shared customer stylesheet and header/footer layout controller
- [ ] Task 10: Build Customer Auth page without email verification
- [ ] Task 11: Build Dynamic CMS Landing Page
- [ ] Task 12: Build Customer Store Catalog and Cart UI
- [ ] Task 13: Integrate Store Checkout with PayMongo Checkout Session
- [ ] Task 14: Build Customer Profile, Address, and Order History page

### Checkpoint: Customer Storefront (After Tasks 9–14)
- [ ] Full customer flow works end-to-end (Sign up -> Dynamic Home -> Store & Cart -> PayMongo -> Profile Order History)

### Phase 4: Isolated Admin Portal (`/admin`)
- [ ] Task 15: Build Admin RBAC guard, sidebar layout, and admin styles
- [ ] Task 16: Build Admin Dashboard with Products, Orders, and Users CRUD
- [ ] Task 17: Build WordPress-like No-Code Visual Landing Page Editor
- [ ] Task 18: Build Admin Profile and Store Settings page

### Checkpoint: Admin Portal (After Tasks 15–18)
- [ ] Non-admins blocked; Admin CRUD, Storage uploads, and live CMS publish reflected on `/app/index.html`

### Phase 5: Final Verification
- [ ] Task 19: Run full TypeScript check, production build, and secret leak audit

### Checkpoint: Complete
- [ ] All acceptance criteria met and ready for review

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Secret keys (`SUPABASE_SECRET_KEY`, `PAYMONGO_SECRET_KEY`) leaked into client bundle or Git | High — full DB & payment account compromise | Strict Vite `envPrefix` whitelist, separate server utilities under `api/_lib/`, `.gitignore` excluding `.env` and `prompt.md`, manual PayMongo secret entry in Vercel, and final `dist/` + Git grep check in Task 19 |
| RLS infinite recursion or client self-promotion to `admin` | High — auth breakdown or privilege escalation | Use `private.is_admin()` (`SECURITY DEFINER`) and `BEFORE UPDATE` trigger blocking `role` mutation by non-admins |
| PayMongo webhook delayed or unreachable in local dev / preview | Med — order stays `pending` after user returns from PayMongo | Support owner-authenticated `GET /api/create-checkout?order_id=...` status reconciliation against PayMongo API on return to `/app/profile.html` |
| Empty `site_content` table on first deployment | Med — blank landing page | Built-in SHOPYEAH CMS fallback blocks in `cmsRenderer.ts` render immediately until published |

---

## Resolved Decisions

- **Files & Root Routing:** Existing files may be modified or deleted if necessary; `vercel.json` rewrites `/` to `/app/index.html`.
- **Initial Admin Account:** Provision `admin@shopyah.com` (`role = 'admin'`) directly via Supabase Auth Admin API during Phase 1 setup (zero hardcoded credentials in Git).
- **Auth & PayMongo Secrets:** Email confirmation is disabled in Supabase Auth Email provider settings for immediate login. PayMongo secret key (`PAYMONGO_SECRET_KEY`) stays out of Git commits and is configured manually in Vercel Environment Variables.
- **Product Catalog Import:** Import the 25 items from `products.json` plus 10 additional curated PH tech gadgets (35 total) idempotently in `supabase/schema.sql`.
