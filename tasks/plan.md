# Implementation Plan: SHOPYEAH Full-Stack Upgrade

## Overview

Upgrade the static **SHOPYEAH** Philippine e-commerce storefront (`index.html`, `product.html`, `cart.html`, `auth.html`, `profile.html`, `aboutus.html`, `contact.html`, `style.css`, `app.js`, `products.json`) into a dynamic, production-ready web application powered by **HTML5, CSS3, Vanilla TypeScript**, **Vercel Serverless Functions** (`/api/*.ts`), **Supabase** (Auth, PostgreSQL with RLS, Storage bucket `site-assets`), and **PayMongo** Checkout Sessions.

The upgrade introduces database-backed product catalog & order management, a Role-Based Access Control (RBAC) split between Customer (`/` and `/mobile/`) and Admin (`/admin/` and `/admin/mobile/`), a WordPress-like no-code Visual Landing Page Editor (`/admin/edit-page.html`), and dedicated mobile UIs—while strictly preserving the exact Product Card UI and **"Check" / Product Detail Modal** design, layout, CSS classes, and interactive feel from the current codebase.

> **Clean-Room Constraint:** All code in this plan is authored fresh from the current repository `HEAD` and [`plan_prompt.md`](../plan_prompt.md). No deleted files from prior GitHub commit history will be restored or reused.

---

## Audit Summary: Preserved UI & Data Contract

Auditing all 15 existing files in the repository established the exact markup, CSS, and data contracts that must remain intact during the TypeScript & Supabase migration:

1. **Product Card UI ([`app.js`](../app.js#L775-L855), [`style.css`](../style.css#L1023-L1232), [`style.css`](../style.css#L2884-L2903)):**
   - Grid containers: `.product-grid#featured-product-grid` on [`index.html`](../index.html#L313) (top 8 items) and `.product-grid#product-grid` on [`product.html`](../product.html#L162).
   - Card root: `<article class="product-card" data-id="..." data-category="...">`.
   - Internal structure (exact class names):
     - `.card-badges` containing `.badge-tag.badge-category` and optional `.badge-tag.badge-promo`.
     - `.product-image-container[data-open-product]` wrapping `img.product-image` (`width="300" height="300" loading="lazy"`).
     - `.product-category-text`, `h3.product-title > button.product-open-btn[data-open-product]`.
     - `.product-rating` containing `.stars-wrapper` (5 star SVGs), `.rating-score`, and `.rating-count`.
     - `.product-price-row` containing `.current-price`, and when `originalPrice > price`, `.original-price` + `.discount-pill` (`-XX%`).
     - `button.btn-add-cart[data-product-id]`:
       - Renders plain text `Check` (no icon) when `productHasOptions(product)` is true, opening the Product Detail Modal.
       - Renders cart SVG + `Add to Cart` when no variant options exist, adding 1 item directly and showing temporary `.added` state (`Added`).
   - Hero spotlight on [`index.html`](../index.html#L129-L132): `#hero-view-deal-btn[data-open-product="1"]` opens the detail modal for the featured product.

2. **Product Detail Modal / "Check" View ([`app.js`](../app.js#L857-L1208), [`style.css`](../style.css#L1615-L1676), [`style.css`](../style.css#L2905-L3338)):**
   - Modal overlay: `#product-detail-modal.modal-overlay.pd-overlay` (`role="dialog" aria-modal="true"`) containing `.modal-content.pd-content`, `#pd-close.modal-close-btn.pd-close`, and `#pd-body`.
   - Two-column desktop layout (`.pd-layout`) that transforms into a bottom sheet at `<= 768px`:
     - `.pd-media`: `.pd-badges` + `img.pd-image`.
     - `.pd-info`: `.product-category-text`, `h2#pd-title.pd-title`, `.product-rating`, `.pd-price-row` (`#pd-price.pd-price`, `#pd-original.original-price`, `#pd-discount.discount-pill`), `p.pd-desc`.
     - `.pd-groups`: option groups (`.pd-group` with `.pd-group-head` -> `.pd-group-name` + `.pd-group-value[data-selected-for]`). Supports color swatches (`.pd-options-color`, `label.pd-swatch > input[type=radio] + span.pd-swatch-face`) and choice chips (`.pd-options-chip`, `label.pd-chip > input[type=radio] + span.pd-chip-face > span.pd-chip-label + span.pd-chip-delta`).
     - `.pd-qty-row`: `.pd-qty` containing `#pd-qty-dec`, `input#pd-qty-input[type=number]`, `#pd-qty-inc` (`MAX_QTY = 10`).
     - Sticky `.pd-actions`: `.pd-total-row` (`#pd-total`), `.pd-buttons` (`#pd-add` Add to Cart, `#pd-buy` Buy Now), and `.pd-perks`.
   - `updateDetailDynamic()` updates prices, discount pills, total, qty button disabled states, and selected option labels in place without replacing the DOM so keyboard focus is preserved.

3. **Catalog & Variant Data Consolidation ([`products.json`](../products.json), [`app.js`](../app.js#L33-L162)):**
   - [`products.json`](../products.json) holds 25 products (`id` 1–25 across 7 categories).
   - `PRODUCT_OPTIONS` in [`app.js`](../app.js#L33-L162) holds variant definitions for **23** of those 25 products (items `20` and `25` intentionally have no options and use `Add to Cart` directly).
   - Both datasets must be merged into the Supabase `products` table (`metadata` JSONB storing `original_price`/`originalPrice`, `badge`, `rating`, `reviews`, and `options_config`) so the dynamic storefront preserves every color swatch, storage/memory chip, and peso delta.

4. **Business Constants & UX Flows to Preserve:**
   - Free shipping threshold: `₱1,500`; standard shipping fee: `₱120`.
   - Promo code: `SHOPYEAH100` for `₱100` off subtotal.
   - Auth-gated checkout (`cart.html`) and Buy Now (`?buynow=1`), redirect allowlist (`getSafeNextUrl`), and Philippine mobile number format validation (`09...` or `+639...`).

---

## Architecture Decisions

1. **Lightweight Vite (Vanilla TypeScript MPA) + Vercel Serverless Functions (`/api/*.ts`):**
   - *Decision:* Use `vite` (devDependency only, zero UI framework) configured as a Multi-Page Application (MPA) targeting all root, `/mobile/`, `/admin/`, and `/admin/mobile/` HTML pages, paired with `typescript` (`tsc --noEmit`) and Vercel Serverless Functions in `/api/*.ts`.
   - *Rationale:* Browser `<script type="module">` cannot resolve bare npm specifiers like `@supabase/supabase-js` without either a bundler or fragile CDN import maps. Vite bundles `src/*.ts` and `admin/admin.ts` cleanly, allows `vite.config.ts` to expose **only** `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY` from `.env` (guaranteeing `SUPABASE_SECRET_KEY` and `PAYMONGO_SECRET_KEY` are never bundled), and integrates directly with Vercel deployments.

2. **Database Design & Security Hardening (`supabase_schema.sql`):**
   - *Tables:* `profiles` (linked to `auth.users`), `products` (with `metadata` JSONB), `landing_page_content`, `orders`, and `order_items`.
   - *RLS & Privilege Escalation Guard:* Enable RLS on all public tables. Wrap `auth.uid()` in `(select auth.uid())` for statement-level caching. Implement a `private.is_admin()` `SECURITY DEFINER` function (`SET search_path = ''`) to check admin status without recursive RLS queries on `profiles`. Add a `BEFORE UPDATE` trigger on `profiles` so non-admin authenticated users cannot mutate their own `role` column to `'admin'`. Index all foreign keys (`orders.user_id`, `order_items.order_id`, `order_items.product_id`) and RLS lookup columns.
   - *No Email Verification & Zero Demo Users:* Document in `supabase_schema.sql` the required Supabase Dashboard toggle (**Authentication -> Providers -> Email -> Confirm email = OFF**) and how to promote the first admin via SQL Editor, with zero hardcoded or seeded user records.

3. **Server-Side Checkout Integrity & Payment Verification (`/api/checkout.ts`):**
   - *Decision:* `/api/checkout.ts` verifies the customer's Supabase access token (`Authorization: Bearer <jwt>`), fetches authoritative product prices, variant deltas, and stock counts directly from Supabase using `SUPABASE_SECRET_KEY`, recomputes shipping (`₱1,500` threshold) and `SHOPYEAH100` discount server-side, creates `orders` + `order_items`, and calls PayMongo's Checkout Sessions API (`POST /v1/checkout_sessions`) using `PAYMONGO_SECRET_KEY`.
   - *Return Verification:* When PayMongo redirects back to `profile.html` (or `/mobile/profile.html`) with `?checkout=success&order_id=...`, the page calls `/api/checkout.ts` verification handler which queries PayMongo (`GET /v1/checkout_sessions/{id}`) server-side before marking `payment_status = 'paid'`, preventing URL-spoofed payment confirmations.
   - *COD Policy:* Cash on Delivery (COD) remains supported in `/api/checkout.ts` (`payment_method = 'cod'`, `payment_status = 'unpaid'` / `order_status = 'processing'`) strictly for orders with grand total `<= ₱5,000` (enforced both in UI and server-side); orders above `₱5,000` must use PayMongo (`gcash`, `paymaya`, or `card`).

4. **Device Routing Without Loops or Lost Context:**
   - *Decision:* Implement a lightweight viewport check (`window.matchMedia('(max-width: 768px)')`) inside `src/auth.ts` that maps desktop customer paths (`/`, `/index.html`, `/product.html`, `/cart.html`, `/auth.html`, `/profile.html`) <-> `/mobile/...` and admin paths (`/admin/...`) <-> `/admin/mobile/...`, preserving `window.location.search` and `hash`, supporting a `?desktop=1` session override if needed, and leaving `aboutus.html` and `contact.html` safely accessible on mobile without bouncing back to `/mobile/index.html`.

5. **CMS Hydration With Flash-Free Fallbacks (`src/cms.ts`):**
   - *Decision:* Keep existing HTML content as default fallback text/imagery in `index.html` and `mobile/index.html`, and tag editable regions with `data-cms-key` attributes. `src/cms.ts` fetches `landing_page_content` from Supabase and patches matching elements cleanly on load.

---

## Dependency Graph

```text
[1. Project Scaffolding] ──> [2. Env & Git Hygiene]
         │                             │
         └──────────────┬──────────────┘
                        ▼
             [3. supabase_schema.sql]
                        │
                        ▼
        [4. src/supabase.ts & types]
          ┌─────────────┴──────────────┐
          ▼                            ▼
  [5. src/auth.ts + auth.html]   [6. api/checkout.ts]
          │                            │
          ├───> [7. api/admin-actions.ts]
          │                            │
          └─────────────┬──────────────┘
                        ▼
         [8. src/store.ts & src/cms.ts]
          ┌─────────────┼──────────────┐
          ▼             ▼              ▼
  [9. index/product] [10. cart.html] [11. profile + static + cleanup]
          │             │              │
          └─────────────┼──────────────┘
                        ▼
      [12-13. /mobile/ Customer Pages]
                        │
                        ▼
      [14-18. /admin/ & /admin/mobile/ Portal]
                        │
                        ▼
      [19. Final Build, Security Scan & Docs]
```

---

## Task List

Full task details, acceptance criteria, and verification steps live in [`tasks/todo.md`](todo.md).

### Phase 1: Foundation, Environment & Database
- [x] **Task 1:** Scaffold `package.json`, `tsconfig.json`, `vite.config.ts`, and `vercel.json`
- [x] **Task 2:** Configure `.gitignore`, `.env.example`, and local `.env` secrets
- [x] **Task 3:** Author `supabase_schema.sql` with tables, RLS, Storage bucket, and 25-product seed
- [x] **Task 4:** Implement `src/supabase.ts` (typed client, interfaces, storage upload helper)
- **Checkpoint: Phase 1 Complete** (`tsc --noEmit` & schema authored)

### Phase 2: Authentication, RBAC & Serverless APIs
- [x] **Task 5:** Implement `src/auth.ts` and upgrade `auth.html` (RBAC, login/signup, mobile router)
- [x] **Task 6:** Implement `/api/checkout.ts` (PayMongo Checkout Sessions & payment verification)
- [x] **Task 7:** Implement `/api/admin-actions.ts` (admin verification, analytics, order actions)
- **Checkpoint: Phase 2 Complete** (Auth flow & API endpoints typechecked)

### Phase 3: Desktop Customer Storefront (Preserved UI)
- [x] **Task 8:** Implement `src/store.ts` and `src/cms.ts` (Supabase catalog, exact card/modal UI, CMS)
- [x] **Task 9:** Upgrade `index.html` and `product.html` to dynamic TypeScript modules
- [x] **Task 10:** Upgrade `cart.html` to authenticated PayMongo checkout flow
- [x] **Task 11:** Upgrade `profile.html` for Supabase profile, addresses, and verified order history
- [x] **Task 12:** Upgrade `aboutus.html`, `contact.html` and remove obsolete `app.js`, `products.json`, `login.html`, `Agents.md`
- **Checkpoint: Phase 3 Complete** (Full desktop customer storefront built cleanly)

### Phase 4: Mobile Customer UI (`/mobile/`)
- [x] **Task 13:** Build `mobile/customer-mobile.css`, `mobile/index.html`, and `mobile/product.html`
- [x] **Task 14:** Build `mobile/cart.html`, `mobile/auth.html`, and `mobile/profile.html`
- **Checkpoint: Phase 4 Complete** (Customer mobile UI & device redirects built)

### Phase 5: Admin Portal (`/admin/` & `/admin/mobile/`)
- [x] **Task 15:** Build `admin/admin.css`, `admin/admin.ts`, and `admin/index.html` (RBAC + Products/Orders CRUD)
- [x] **Task 16:** Build `admin/edit-page.html` (WordPress-like Visual Landing Page Editor + live preview)
- [x] **Task 17:** Build `admin/profile.html` (Admin display name, avatar upload, password settings)
- [x] **Task 18:** Build `admin/mobile/admin-mobile.css` and `admin/mobile/index.html` (Mobile Admin CRUD)
- [x] **Task 19:** Build `admin/mobile/edit-page.html` and `admin/mobile/profile.html` (Mobile CMS & Settings)
- **Checkpoint: Phase 5 Complete** (Admin desktop & mobile portals built)

### Phase 6: Final Verification & Launch Readiness
- [x] **Task 20:** Final `tsc` + `vite build`, bundle secret scan, broken-link check, and `README.md` update
- **Checkpoint: Build Complete & Ready for Live DB / Browser Testing**

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Supabase "Confirm email" still enabled in Dashboard | High — new signups get `session = null` and cannot log in immediately | Document Dashboard setting prominently in `supabase_schema.sql` & `README.md`; detect `session === null` in `auth.ts` with clear actionable error message. |
| Secret keys accidentally leaked into client `dist/` bundle | Critical — compromises Supabase admin access & PayMongo account | Strictly read `SUPABASE_SECRET_KEY` and `PAYMONGO_SECRET_KEY` only in `/api/*.ts`; configure `vite.config.ts` `define` allowlist for public keys only; run automated grep scan on `dist/` in Task 20. |
| PayMongo test-mode payment method restrictions | Medium — `checkout_sessions` call fails if an unsupported method type is requested | Request `['gcash', 'paymaya', 'card']` (standard PayMongo PH methods), handle PayMongo API errors cleanly in `/api/checkout.ts`, and verify against PayMongo test keys early in Task 6. |
| Recursive RLS or role escalation on `profiles` | High — SQL 42P17 errors or unauthorized admin promotion | Use `SECURITY DEFINER` `private.is_admin()` with `SET search_path = ''` and a `BEFORE UPDATE` trigger blocking non-admin `role` changes. |
| Mobile redirect loops or broken query params | Medium — breaks `?next=cart.html`, `?buynow=1`, `?checkout=success` | Preserve `location.search` and `location.hash` on redirects; guard against redirecting when already inside `/mobile/` or `/admin/mobile/` and exempt `aboutus.html`/`contact.html`. |
| Breaking the Product Card or "Check" modal visual parity | High — violates UI Preservation Rule | Preserve exact CSS class names (`.product-card`, `.pd-overlay`, `.pd-swatch`, `.pd-chip`, etc.), keep `style.css` rules intact, and visually diff rendered DOM against original `app.js` templates. |
| No browser test coverage for non-existent `PRODUCT_OPTIONS` items (`id: 20, 25`) | Low — wrong CTA label (`Check` vs `Add to Cart`) | Explicitly test both configurable (`id: 1`) and single-variant (`id: 20, 25`) products in Task 8/9 verification. |

---

## Resolved Decisions

1. **Cash on Delivery (COD):** Keep COD alongside PayMongo, capped at a **₱5,000** grand-total limit (orders > ₱5,000 require PayMongo `GCash`, `Maya`, or `Card`).
2. **Mobile `aboutus.html` & `contact.html`:** Keep at root and exempt from mobile-home redirects.
3. **Supabase Dashboard Setup:** User will disable **Confirm email** in Supabase Auth settings and promote the first admin email via SQL Editor.
4. **Legacy Docs:** Remove `Agents.md` alongside `app.js`, `products.json`, and `login.html`.
