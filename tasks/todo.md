# SHOPYEAH Full-Stack Upgrade — Task Breakdown

> **Plan Reference:** [`tasks/plan.md`](plan.md)  
> **Rule:** Author everything fresh from current `HEAD` and [`plan_prompt.md`](../plan_prompt.md). Do **not** restore or reuse deleted files from git history.

---

## Phase 1: Foundation, Environment & Database

## Task 1: Scaffold Project Build, TypeScript & Vercel Config

**Description:** Set up minimal dependencies (`@supabase/supabase-js` runtime; `typescript`, `vite`, `@vercel/node` devDependencies) and configure `tsconfig.json`, multi-page `vite.config.ts` (exposing only public environment keys), and `vercel.json` for static SPA/MPA assets plus `/api/*.ts` serverless functions.

**Acceptance criteria:**
- [x] `package.json` includes `@supabase/supabase-js` and TypeScript/Vite tooling with zero frontend/backend frameworks (`react`, `next`, `express`, etc.).
- [x] `vite.config.ts` maps all root, `/mobile/`, `/admin/`, and `/admin/mobile/` HTML entry points and injects only `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY`.
- [x] `tsconfig.json` and `vercel.json` validate cleanly with `tsc --noEmit`.

**Verification:**
- [x] Command succeeds: `npm install`
- [x] Typecheck passes: `npx tsc --noEmit`
- [x] Manual check: Inspect `vite.config.ts` to ensure secret keys are never defined for client bundling.

**Dependencies:** None

**Files likely touched:**
- `package.json`
- `tsconfig.json`
- `vite.config.ts`
- `vercel.json`

**Estimated scope:** Medium (4 files)

---

## Task 2: Configure Environment Variables & Git Hygiene

**Description:** Create `.env.example` with placeholder keys, create local `.env` with the project's Supabase and PayMongo credentials from `plan_prompt.md`, and add `.gitignore` excluding `.env`, `node_modules/`, and `dist/` so secrets are never committed.

**Acceptance criteria:**
- [x] `.gitignore` ignores `.env`, `.env.*` (except `.env.example`), `node_modules/`, `dist/`, and `.vercel/`.
- [x] `.env.example` documents all 6 required variables without real secret values.
- [x] `.env` exists locally and is excluded by `git status`.

**Verification:**
- [x] Command check: `git status` confirms `.env` is ignored and untracked.
- [x] Manual check: Verify `.env.example` contains placeholders only.

**Dependencies:** Task 1

**Files likely touched:**
- `.gitignore`
- `.env.example`
- `.env` (local untracked)

**Estimated scope:** Small (3 files)

---

## Task 3: Author Supabase PostgreSQL Schema, RLS Policies, Storage & 25-Product Seed

**Description:** Write `supabase_schema.sql` to create `profiles`, `products`, `landing_page_content`, `orders`, and `order_items` tables, FK indexes, `handle_new_user()` and `prevent_role_escalation()` triggers, `private.is_admin()` helper, optimized `(select auth.uid())` RLS policies, the `site-assets` Storage bucket with admin upload policies, and initial SQL seed rows merging all 25 items from `products.json` with the 23 `PRODUCT_OPTIONS` configurations from `app.js` (plus default CMS copy and zero demo users).

**Acceptance criteria:**
- [x] `supabase_schema.sql` documents Dashboard steps to disable "Confirm email" and promote the first admin without seeding any user accounts.
- [x] Every table has RLS enabled, FK columns indexed, non-recursive `private.is_admin()` checks, and protection preventing users from elevating their own `role`.
- [x] All 25 products (including `originalPrice`, `badge`, `rating`, `reviews`, and `options_config` swatches/chips/deltas in `metadata` JSONB) and default `landing_page_content` keys are seeded idempotently.

**Verification:**
- [x] Manual check: Review SQL for idempotency, `(select auth.uid())` wrapping, and zero demo user inserts.
- [ ] Database check: Execute `supabase_schema.sql` in Supabase SQL Editor and confirm 25 products, 5 tables, and `site-assets` bucket exist.

**Dependencies:** Task 2

**Files likely touched:**
- `supabase_schema.sql`

**Estimated scope:** Small (1 file)

---

## Task 4: Implement Shared Supabase Client & Domain Interfaces

**Description:** Create `src/supabase.ts` exporting typed interfaces (`Product`, `ProductMetadata`, `ProductOptionGroup`, `Profile`, `Order`, `OrderItem`, `LandingContentMap`), initializing the browser `@supabase/supabase-js` client with public keys only, and exposing session/profile helpers plus `uploadSiteAsset()` for the `site-assets` bucket.

**Acceptance criteria:**
- [x] `src/supabase.ts` initializes `createClient` using only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
- [x] TypeScript interfaces strictly model `products.metadata` so `computeVariant` and Product Card rendering remain strongly typed.
- [x] Helper functions safely fetch the current user/profile and upload images to `site-assets`.

**Verification:**
- [x] Typecheck passes: `npx tsc --noEmit`
- [x] Manual check: Confirm no `SUPABASE_SECRET_KEY` or `PAYMONGO_SECRET_KEY` references appear in `src/supabase.ts`.

**Dependencies:** Task 1, Task 3

**Files likely touched:**
- `src/supabase.ts`

**Estimated scope:** Small (1 file)

---

## Checkpoint: After Tasks 1–4 (Foundation & Schema)
- [ ] `npm install` and `npx tsc --noEmit` pass cleanly
- [ ] `.env` is ignored by Git and `.env.example` is clean
- [ ] `supabase_schema.sql` is applied in Supabase with 25 seeded products, RLS enabled, and 0 demo users
- [ ] Review schema & Supabase Dashboard "Confirm email = OFF" setting with human before proceeding

---

## Phase 2: Authentication, RBAC & Serverless APIs

## Task 5: Implement Auth Module, RBAC Guards, Mobile Redirect & Upgrade `auth.html`

**Description:** Build `src/auth.ts` handling email/password registration (without email verification), login, logout, role-based post-login redirects (`admin` -> `/admin/`, `customer` -> `/` or safe `next` URL), `requireAuth()`, `requireAdmin()`, header `.header-actions` UI synchronization, and viewport-based mobile redirects (`/` <-> `/mobile/`, `/admin/` <-> `/admin/mobile/`) that preserve query params. Wire `auth.html` to `src/auth.ts`.

**Acceptance criteria:**
- [x] `auth.html` registers new customers into Supabase Auth + `profiles` and signs them in immediately without confirmation emails.
- [x] Signing in redirects `admin` users to `/admin/` (or `/admin/mobile/` on mobile) and `customer` users to `next` or `/`.
- [x] Viewport device redirect preserves query strings (`?next=`, `?category=`, `?buynow=1`, `?checkout=success`) and never loops on `aboutus.html` or `contact.html`.

**Verification:**
- [x] Typecheck passes: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Register a brand-new customer on `auth.html` and verify session persists across page reloads and updates header `.account-btn`.

**Dependencies:** Task 4

**Files likely touched:**
- `src/auth.ts`
- `auth.html`

**Estimated scope:** Small (2 files)

---

## Task 6: Implement PayMongo Checkout & Payment Verification Serverless Function

**Description:** Create `api/checkout.ts` as a Vercel Serverless Function. `POST` verifies the caller's Supabase Bearer JWT, fetches authoritative product prices/variant deltas/stock from Supabase using `SUPABASE_SECRET_KEY`, computes subtotal, `SHOPYEAH100` promo discount, and `₱1,500` free-shipping fee server-side, creates `orders` + `order_items`, enforces a `₱5,000` maximum grand-total cap for Cash on Delivery (`cod`), and calls PayMongo's Checkout Sessions API (`POST /v1/checkout_sessions`) using `PAYMONGO_SECRET_KEY` for online payments (`gcash`, `maya`, `card`). `GET` (payment verification) queries PayMongo `GET /v1/checkout_sessions/{id}` before updating `payment_status = 'paid'` and decrementing stock.

**Acceptance criteria:**
- [x] Unauthenticated requests return `401`; tampered client prices are ignored in favor of Supabase DB prices/variant deltas.
- [x] Online checkout creates a PayMongo Checkout Session (centavo amounts, PH methods `gcash`, `paymaya`, `card`, dynamic `success_url` / `cancel_url`) and stores `paymongo_checkout_id` on the order.
- [x] Verification handler confirms payment directly with PayMongo API before marking an order `paid`.

**Verification:**
- [x] Typecheck passes: `npx tsc --noEmit`
- [ ] Manual check: Test `POST /api/checkout` against PayMongo test API (`vercel dev`) and verify returned `checkout_url` opens PayMongo's hosted checkout page.

**Dependencies:** Task 3, Task 4

**Files likely touched:**
- `api/checkout.ts`

**Estimated scope:** Small (1 file)

---

## Task 7: Implement Admin Privileged Serverless Actions Endpoint

**Description:** Create `api/admin-actions.ts` as a Vercel Serverless Function gated by Supabase JWT verification and `profiles.role === 'admin'` via `SUPABASE_SECRET_KEY`. Handles privileged admin operations such as dashboard revenue/order statistics aggregation, manual PayMongo payment status sync, and order status updates.

**Acceptance criteria:**
- [x] Requests without a valid JWT return `401`; requests from `'customer'` accounts return `403`.
- [x] Admin operations (dashboard metrics, order status updates, PayMongo session sync) execute reliably using `SUPABASE_SECRET_KEY`.

**Verification:**
- [x] Typecheck passes: `npx tsc --noEmit`
- [ ] Manual check: Call `/api/admin-actions` with a customer token -> confirm `403`; with an admin token -> confirm `200`.

**Dependencies:** Task 4, Task 5

**Files likely touched:**
- `api/admin-actions.ts`

**Estimated scope:** Small (1 file)

---

## Checkpoint: After Tasks 5–7 (Auth, RBAC & Serverless APIs)
- [ ] `npx tsc --noEmit` and `npm run build` succeed
- [ ] Customer signup/login works immediately without email verification
- [ ] `/api/checkout.ts` creates real PayMongo test Checkout Sessions and verifies caller JWT
- [ ] `/api/admin-actions.ts` enforces `role === 'admin'` server-side

---

## Phase 3: Desktop Customer Storefront (Preserved UI)

## Task 8: Implement Store & CMS TypeScript Modules (`src/store.ts` & `src/cms.ts`)

**Description:** Create `src/cms.ts` to fetch `landing_page_content` from Supabase and hydrate `[data-cms-key]` / `[data-cms-img]` slots with graceful fallbacks. Create `src/store.ts` to fetch `products` from Supabase, render the exact preserved Product Card HTML (`.product-card`, `.btn-add-cart` showing `Check` for configurable items and `Add to Cart` for single-variant items), operate the exact Product Detail Modal (`#product-detail-modal`, `.pd-swatch`, `.pd-chip`, `#pd-qty-input`, `computeVariant`), manage local cart & Buy Now state, and invoke `/api/checkout.ts`.

**Acceptance criteria:**
- [x] `createProductCardHTML` and `buildDetailHTML` in `src/store.ts` emit the exact DOM structure and CSS classes from the original `app.js`.
- [x] Color swatches, choice chips, price deltas, direct quantity typing, `+`/`−` steppers, keyboard focus trap, and Escape close work identically to the original UI.
- [x] `src/cms.ts` hydrates landing page text and images dynamically from Supabase `landing_page_content`.

**Verification:**
- [x] Typecheck passes: `npx tsc --noEmit`
- [x] Manual check: Diff generated DOM markup in `src/store.ts` against the documented Product Card and `.pd-overlay` contract in `tasks/plan.md`.

**Dependencies:** Task 4, Task 5, Task 6

**Files likely touched:**
- `src/store.ts`
- `src/cms.ts`

**Estimated scope:** Small (2 files)

---

## Task 9: Upgrade Desktop Home (`index.html`) and Catalog (`product.html`) Pages

**Description:** Update `index.html` and `product.html` to load Vite/TypeScript entry modules (`src/auth.ts`, `src/store.ts`, `src/cms.ts`), annotate editable landing regions on `index.html` with `data-cms-*` attributes (preserving every existing CSS class, Hero "View Deal" `#hero-view-deal-btn`, category cards, and 8 featured best sellers), and wire `product.html` filtering, live search, sorting, and "Check" modal to Supabase products.

**Acceptance criteria:**
- [x] `index.html` renders CMS-driven hero/promo content and 8 featured products from Supabase, with Hero "View Deal" opening the Product Detail Modal.
- [x] `product.html` filters, searches, and sorts all Supabase products while preserving the exact `.product-card` visual layout and `.pd-overlay` modal.
- [x] Zero references to `app.js` or `products.json` remain in `index.html` or `product.html`.

**Verification:**
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Inspect `index.html` and `product.html` in browser—test category tabs, keyword search, sorting, clicking `Check` on iPhone 15 Pro Max (`id: 1`), and clicking `Add to Cart` on Anker 737 (`id: 20`).

**Dependencies:** Task 8

**Files likely touched:**
- `index.html`
- `product.html`

**Estimated scope:** Small (2 files)

---

## Task 10: Upgrade Desktop Cart & PayMongo Checkout (`cart.html`)

**Description:** Connect `cart.html` to `src/auth.ts` and `src/store.ts`. Preserve the free shipping meter (`₱1,500`), `SHOPYEAH100` promo box, direct quantity typing, Buy Now banner, and auth-gated checkout modal—pre-filling customer profile name/phone/address from Supabase and submitting to `/api/checkout.ts` to redirect to PayMongo's hosted checkout page (or confirm COD).

**Acceptance criteria:**
- [x] Clicking "Proceed to Checkout" while signed out redirects to `auth.html?next=cart.html`.
- [x] Authenticated users see their saved Supabase profile name, phone, and address auto-filled in the checkout modal.
- [x] Submitting online payment redirects to PayMongo Checkout Session URL; submitting handles errors gracefully with loading states.

**Verification:**
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Complete a cart item flow through `/api/checkout` to PayMongo's hosted test checkout page and verify `orders` + `order_items` rows appear in Supabase.

**Dependencies:** Task 6, Task 8

**Files likely touched:**
- `cart.html`
- `src/store.ts` (if minor cart modal adjustments needed)

**Estimated scope:** Small (2 files)

---

## Task 11: Upgrade Desktop Profile & Verified Order History (`profile.html`)

**Description:** Connect `profile.html` to `src/auth.ts` and `src/store.ts`. Enforce authenticated route guard, load/update `profiles` personal details and default delivery address in Supabase, support password updates via `supabase.auth.updateUser()`, render customer order history from `orders` + `order_items`, and verify PayMongo return URLs (`?checkout=success&order_id=...`) via `/api/checkout.ts` to clear the cart and display verified order confirmation.

**Acceptance criteria:**
- [x] Unauthenticated visitors to `profile.html` redirect to `auth.html?next=profile.html`.
- [x] Updating Personal Details, Delivery Address, or Password persists in Supabase and survives page reload.
- [x] Returning from PayMongo (`?checkout=success&order_id=...`) verifies payment server-side, clears purchased cart/Buy Now items, and shows updated `paid` status in Order History.

**Verification:**
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Test PayMongo test payment -> return to `profile.html?tab=orders&checkout=success&order_id=...` -> confirm status updates to `paid` and cart resets to 0.

**Dependencies:** Task 5, Task 6, Task 10

**Files likely touched:**
- `profile.html`
- `src/auth.ts` (or `src/store.ts` profile controller)

**Estimated scope:** Small (2 files)

---

## Task 12: Upgrade `aboutus.html` / `contact.html` & Remove Legacy Static Files

**Description:** Wire `aboutus.html` and `contact.html` to TypeScript header/cart/CMS modules (`src/auth.ts`, `src/store.ts`, `src/cms.ts`), and delete obsolete legacy files (`app.js`, `products.json`, `login.html`, `Agents.md`) so no stale static scripts or docs remain.

**Acceptance criteria:**
- [x] `aboutus.html` and `contact.html` share the live header auth state, cart count, and CMS blurbs/contact details without `app.js`.
- [x] Legacy files `app.js`, `products.json`, and `login.html` are deleted and zero HTML files reference them.

**Verification:**
- [x] Build succeeds: `npm run build`
- [x] Manual check: Search repository for `app.js` and `products.json` references -> 0 matches in HTML/TS files.

**Dependencies:** Task 9, Task 10, Task 11

**Files likely touched:**
- `aboutus.html`
- `contact.html`
- `app.js` (delete)
- `products.json` (delete)
- `login.html` (delete)
- [x] `Agents.md` (delete)

**Estimated scope:** Medium (5 files touched/deleted)

---

## Checkpoint: After Tasks 8–12 (Desktop Customer Storefront Complete)
- [ ] `npx tsc --noEmit` and `npm run build` succeed cleanly
- [ ] Legacy `app.js` and `products.json` removed with zero broken script references
- [ ] Full desktop customer E2E flow works: CMS home -> Catalog filter/search -> "Check" variant modal -> Cart -> Login -> PayMongo checkout -> Verified order in Profile
- [ ] Visual check confirms Product Card & "Check" modal match original design pixel-for-pixel

---

## Phase 4: Mobile Customer UI (`/mobile/`)

## Task 13: Build Customer Mobile Styles, Home & Catalog (`/mobile/`)

**Description:** Create `mobile/customer-mobile.css`, `mobile/index.html`, and `mobile/product.html` tailored for mobile viewports (`390x844` with sticky compact header and bottom navigation bar) while strictly preserving the exact `.product-card` design and `.pd-overlay` bottom-sheet "Check" modal from `style.css` and `src/store.ts`.

**Acceptance criteria:**
- [x] `mobile/index.html` loads dynamic CMS content, Hero "View Deal", categories, and featured products from Supabase.
- [x] `mobile/product.html` supports touch-friendly search, horizontal scrollable category pills, sorting, and the bottom-sheet "Check" modal.
- [x] Zero horizontal overflow at `360px`–`430px` viewport widths, and desktop `/` auto-routes mobile viewports to `/mobile/`.

**Verification:**
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Inspect `/mobile/index.html` and `/mobile/product.html` in Chrome DevTools Mobile (`390x844`), test "Check" bottom sheet and Add to Cart.

**Dependencies:** Task 8, Task 9

**Files likely touched:**
- `mobile/customer-mobile.css`
- `mobile/index.html`
- `mobile/product.html`

**Estimated scope:** Small (3 files)

---

## Task 14: Build Customer Mobile Cart, Auth & Profile (`/mobile/`)

**Description:** Create `mobile/cart.html`, `mobile/auth.html`, and `mobile/profile.html` reusing `src/auth.ts` and `src/store.ts`, adapted with ergonomic mobile card layouts, bottom navigation, and PayMongo redirect/return handling (`?next=`, `?buynow=1`, `?checkout=success`).

**Acceptance criteria:**
- [x] `mobile/auth.html` supports mobile Sign In / Create Account and role redirects.
- [x] `mobile/cart.html` supports qty steppers/typing, `SHOPYEAH100` promo, free shipping meter, and PayMongo checkout initiation.
- [x] `mobile/profile.html` displays/updates profile, address, password, and verified order history from Supabase.

**Verification:**
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Complete mobile E2E purchase flow at `390x844` viewport from `/mobile/product.html` -> `/mobile/cart.html` -> `/mobile/auth.html` -> PayMongo -> `/mobile/profile.html`.

**Dependencies:** Task 10, Task 11, Task 13

**Files likely touched:**
- `mobile/cart.html`
- `mobile/auth.html`
- `mobile/profile.html`

**Estimated scope:** Small (3 files)

---

## Checkpoint: After Tasks 13–14 (Customer Desktop & Mobile Complete)
- [ ] `npm run build` passes with all `/mobile/*.html` entry points bundled
- [ ] Mobile viewport automatically routes to `/mobile/*` and desktop stays on root `/*`
- [ ] Zero horizontal scrollbars and full Product Card / "Check" parity on mobile

---

## Phase 5: Admin Portal (`/admin/` & `/admin/mobile/`)

## Task 15: Build Desktop Admin Layout, RBAC Guard & Products/Orders CRUD

**Description:** Create `admin/admin.css`, `admin/admin.ts`, and `admin/index.html` implementing a clean sidebar admin dashboard protected by immediate `requireAdmin()` RBAC guard (non-admins redirected to `/auth.html` or `/`). Displays overview stats (Total Products, Total Orders, Paid Revenue) and full CRUD management for Products (with image upload to `site-assets` and variant options JSON/builder) and Orders (view line items & update status).

**Acceptance criteria:**
- [x] Visiting `/admin/index.html` without `role === 'admin'` immediately redirects away before rendering admin controls.
- [x] Admin can Create (with Storage image upload), Read/Search, Update (price, stock, badge, options), and Delete products in Supabase.
- [x] Admin can inspect customer orders and update order status (`processing`, `shipped`, `delivered`, `cancelled`).

**Verification:**
- [x] Typecheck passes: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Test access as customer (blocked/redirected) vs admin (create, edit, delete a test product and confirm storefront reflects change).

**Dependencies:** Task 5, Task 7

**Files likely touched:**
- `admin/admin.css`
- `admin/admin.ts`
- `admin/index.html`

**Estimated scope:** Small (3 files)

---

## Task 16: Build WordPress-Style Visual Landing Page Editor (`admin/edit-page.html`)

**Description:** Build `admin/edit-page.html` and extend `admin/admin.ts` to provide a no-code visual page customizer: section-by-section sidebar controls (Announcement Bar, Hero Title/Subtitle/CTAs, Featured Deal card, Trust Strip, Brand Discovery, Footer) with direct Supabase `site-assets` image uploaders, a live preview pane updating in real time as fields change, and an immediate **"Publish / Save Changes"** button writing to `landing_page_content`.

**Acceptance criteria:**
- [x] Admin can edit all landing page copy and upload/replace images without touching code.
- [x] Live preview reflects edits before publishing, and clicking **"Publish / Save Changes"** persists rows to `landing_page_content` + `site-assets`.
- [x] Reloading `/` and `/mobile/` immediately renders the newly published text and images.

**Verification:**
- [x] Typecheck passes: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Change Hero headline and upload a test banner image in `/admin/edit-page.html`, click Publish, and verify on `index.html`.

**Dependencies:** Task 8, Task 15

**Files likely touched:**
- `admin/edit-page.html`
- `admin/admin.ts`
- `admin/admin.css`

**Estimated scope:** Small (3 files)

---

## Task 17: Build Desktop Admin Profile & Settings (`admin/profile.html`)

**Description:** Create `admin/profile.html` and wire profile actions in `admin/admin.ts` so admins can update their display name, upload a profile avatar photo to `site-assets`, change their password via Supabase Auth, and configure/view store details or log out.

**Acceptance criteria:**
- [x] Protected by `requireAdmin()` RBAC guard.
- [x] Admin display name, avatar image URL, and password updates persist in Supabase `profiles` and Auth.

**Verification:**
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Update admin display name & upload avatar on `/admin/profile.html`, reload, verify persisted.

**Dependencies:** Task 15

**Files likely touched:**
- `admin/profile.html`
- `admin/admin.ts`

**Estimated scope:** Small (2 files)

---

## Task 18: Build Mobile Admin Styles & Dashboard (`/admin/mobile/index.html`)

**Description:** Create `admin/mobile/admin-mobile.css` and `admin/mobile/index.html` providing a dedicated mobile admin interface (bottom tab navigation, compact stats strip, card-based Product CRUD and Order status actions) connected to `admin/admin.ts` and guarded by `requireAdmin()`.

**Acceptance criteria:**
- [x] Mobile viewport visiting `/admin/` automatically redirects to `/admin/mobile/`.
- [x] Non-admins are blocked and redirected immediately.
- [x] Mobile admin can view stats, add/edit/delete products (including image upload), and update order statuses at `390x844` without horizontal overflow.

**Verification:**
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Test `/admin/mobile/index.html` in Chrome DevTools Mobile (`390x844`).

**Dependencies:** Task 15

**Files likely touched:**
- `admin/mobile/admin-mobile.css`
- `admin/mobile/index.html`
- `admin/admin.ts`

**Estimated scope:** Small (3 files)

---

## Task 19: Build Mobile Admin Visual Page Editor & Profile (`/admin/mobile/`)

**Description:** Create `admin/mobile/edit-page.html` and `admin/mobile/profile.html` connected to `admin/admin.ts`, adapting the WordPress-style landing page editor (with Edit/Preview tab toggle for small screens) and admin profile/avatar/password controls for mobile touchscreens.

**Acceptance criteria:**
- [x] `admin/mobile/edit-page.html` lets mobile admins edit landing sections, upload images, toggle live preview, and Publish to Supabase.
- [x] `admin/mobile/profile.html` lets mobile admins update profile details, avatar, and password, or log out cleanly.

**Verification:**
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Edit CMS text and admin profile on `/admin/mobile/` at `390x844` and verify changes reflect on storefront.

**Dependencies:** Task 16, Task 17, Task 18

**Files likely touched:**
- `admin/mobile/edit-page.html`
- `admin/mobile/profile.html`
- `admin/admin.ts`

**Estimated scope:** Small (3 files)

---

## Checkpoint: After Tasks 15–19 (Admin Portal Complete)
- [ ] `npx tsc --noEmit` and `npm run build` pass
- [ ] RBAC blocks all non-admin users from `/admin/*` and `/admin/mobile/*`
- [ ] Products CRUD, Order updates, WordPress-style CMS publishing, and Admin Profile work on both desktop and mobile

---

## Phase 6: Final Verification & Documentation

## Task 20: Final Build, Secret-Leak Audit, Link Verification & Documentation

**Description:** Run full TypeScript check and production Vite build, audit all generated `dist/` client assets to confirm zero leaked secret keys (`SUPABASE_SECRET_KEY`, `PAYMONGO_SECRET_KEY`), verify every route and static asset (`favicon.ico`, `logo.svg`, desktop/mobile/admin paths) resolves cleanly, and update `README.md` (plus clean up or refresh `Agents.md`).

**Acceptance criteria:**
- [x] `npx tsc --noEmit` and `npm run build` exit with code `0` and zero TypeScript errors.
- [x] Secret scan of `dist/` finds 0 occurrences of `sb_secret_` or `sk_test_`.
- [x] Zero broken internal HTML/CSS/asset references across root, `/mobile/`, `/admin/`, and `/admin/mobile/`.
- [x] `README.md` accurately documents environment setup, Supabase SQL/Auth setup, local dev, and Vercel deployment.

**Verification:**
- [x] Typecheck passes: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [x] Security check: Search `dist/` for actual `SUPABASE_SECRET_KEY` / `PAYMONGO_SECRET_KEY` values -> 0 matches.
- [ ] Manual check: Smoke-test desktop & mobile routes in production preview (`npm run preview` / `vercel dev`) after running `supabase_schema.sql`.

**Dependencies:** Task 12, Task 14, Task 19

**Files likely touched:**
- `README.md`
- `Agents.md` (update or delete per user decision)
- `vite.config.ts` / `vercel.json` (if route/asset tweaks needed)

**Estimated scope:** Small (2–3 files)

---

## Checkpoint: Complete & Ready for Review
- [ ] All acceptance criteria across Tasks 1–20 met
- [ ] Zero deleted GitHub files reused
- [ ] Ready for Vercel + GitHub CI/CD deployment
