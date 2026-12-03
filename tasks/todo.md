# Implementation Tasks: SHOPYEAH Overhaul & TypeScript Migration

Plan reference: [plan.md](file:///d:/Documents/ShopyeahPH/tasks/plan.md)

---

## Phase 1: Foundation, Tooling & Database Schema

## Task 1: Initialize package manifest, TypeScript config, and Vite multi-page build

**Description:** Set up the minimal zero-framework build and type-checking foundation using TypeScript, Vite in multi-page mode, `@supabase/supabase-js`, `jose`, `@vercel/node`, and `.gitignore` so `.env`, `node_modules`, and `dist` are never committed and existing legacy files remain untouched.

**Acceptance criteria:**
- [x] `.gitignore` ignores `node_modules/`, `dist/`, `.env`, `.env.local`, `.vercel/`, and `prompt.md`.
- [x] `package.json` defines `typecheck` (`tsc --noEmit`), `build` (`tsc --noEmit && vite build`), and `dev` (`vite`) scripts with strictly minimal dependencies (`@supabase/supabase-js`, `jose`, `typescript`, `vite`, `@vercel/node`).
- [x] `tsconfig.json` compiles strictly (`strict: true`, `noEmit: true`) covering `app/ts/**/*`, `admin/ts/**/*`, and `api/**/*`.
- [x] `vite.config.ts` registers all 7 HTML entry points in `/app` and `/admin`, sets `outDir: 'dist'`, `publicDir: false`, and strictly whitelists `envPrefix` to public keys only (`VITE_`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY`).

**Verification:**
- [x] `node_modules` matches `package-lock.json`
- [x] Command succeeds: `npx tsc --noEmit`
- [x] `git check-ignore -v .env prompt.md` confirms secrets are ignored.

**Dependencies:** None

**Files likely touched:**
- `.gitignore`
- `package.json`
- `tsconfig.json`
- `vite.config.ts`

**Estimated scope:** Medium (4 files)

---

## Task 2: Configure environment templates, Vercel routing, and GitHub Actions CI

**Description:** Create `.env` (local only) and `.env.example` (placeholders only), configure `vercel.json` to serve the compiled `/app` and `/admin` subfolders cleanly alongside `/api/*` serverless routes, and add `.github/workflows/ci.yml` to enforce `tsc --noEmit` and `vite build` on pushes and PRs.

**Acceptance criteria:**
- [x] `.env.example` documents all required Supabase and PayMongo variable names using placeholders only (zero real secret values).
- [x] `.env` holds local configuration (gitignored), while `PAYMONGO_SECRET_KEY` remains excluded from Git commits for manual Vercel setup.
- [x] `vercel.json` configures `outputDirectory: "dist"`, `cleanUrls: true`, rewrites `/` -> `/app/index.html`, `/app` -> `/app/index.html`, `/admin` -> `/admin/index.html`, and preserves `/api/*` routing.
- [x] `.github/workflows/ci.yml` runs `npm ci`, `npx tsc --noEmit`, and `npm run build` on push and pull request events.

**Verification:**
- [x] Command succeeds: `git check-ignore -v .env prompt.md`
- [x] Validated JSON syntax of `vercel.json` and workflow structure of `.github/workflows/ci.yml`.

**Dependencies:** Task 1

**Files likely touched:**
- `.env.example`
- `.env`
- `vercel.json`
- `.github/workflows/ci.yml`

**Estimated scope:** Medium (4 files)

---

## Task 3: Author Supabase schema, RLS policies, and Storage bucket

**Description:** Write `supabase/schema.sql` following `supabase-postgres-best-practices` (proper data types, FK indexes, partial indexes, `(select auth.uid())` RLS caching, private-schema `SECURITY DEFINER` `is_admin()`, idempotent `DO $$` constraints) defining `profiles`, `site_content`, `products`, `orders`, `order_items`, and `site-assets` Storage bucket, plus idempotently importing the 25 items from `products.json` and 10 additional gadgets (zero demo users), and provision `admin@shopyah.com` via Supabase Auth Admin API.

**Acceptance criteria:**
- [x] `profiles` links to `auth.users(id)` via `AFTER INSERT` trigger (`role` forced to `'customer'`), includes `full_name`, `phone`, `avatar_url`, `default_address` (`jsonb`), and a `BEFORE UPDATE` trigger blocking non-admins from changing `role`.
- [x] `site_content`, `products`, `orders`, and `order_items` include all required columns, constraints (`price >= 0`, `stock >= 0`, valid status enums), FK indexes, partial indexes (`products` active, `orders` pending), and `updated_at` triggers.
- [x] RLS is enabled on all tables and `storage.objects` (`site-assets` bucket) using `(select auth.uid())` and `private.is_admin()` with zero recursion.
- [ ] Zero hardcoded user credentials or demo seed users appear in `supabase/schema.sql`; all 25 legacy products plus 10 new gadgets (35 total) are idempotently imported via unique `slug` (`ON CONFLICT (slug) DO NOTHING`), and `admin@shopyah.com` is provisioned via Supabase Auth Admin API (pending `schema.sql` execution in Supabase).

**Verification:**
- [x] Reviewed SQL statements for `supabase-postgres-best-practices` compliance, absence of RLS recursion, and zero committed user passwords.
- [ ] Apply `supabase/schema.sql` in Supabase SQL Editor and provision `admin@shopyah.com` Admin profile (`products` query currently returns `404 PGRST205`).

**Dependencies:** None

**Files likely touched:**
- `supabase/schema.sql`

**Estimated scope:** Small (1 file)

---

## Checkpoint: After Tasks 1–3
- [x] `npx tsc --noEmit` runs cleanly and `.env` / `prompt.md` are gitignored
- [ ] Apply `supabase/schema.sql` in Supabase SQL Editor, then provision `admin@shopyah.com` (`role = 'admin'`)
- [ ] Review foundation with user before proceeding to Phase 2

---

## Phase 2: Shared TypeScript Core & Serverless API

## Task 4: Implement shared TypeScript domain types and browser Supabase client

**Description:** Create strict TypeScript interfaces matching the Supabase schema and a lightweight, singleton browser Supabase client module under `app/ts/` using only the public Supabase URL and publishable key.

**Acceptance criteria:**
- [x] `app/ts/types.ts` defines interfaces for `Profile`, `DeliveryAddress`, `SiteContentBlock`, `Product`, `CartItem`, `Order`, `OrderItem`, `StoreSettings`, and `UserRole`.
- [x] `app/ts/supabaseClient.ts` initializes `createClient` using `import.meta.env.SUPABASE_URL` and `import.meta.env.SUPABASE_PUBLISHABLE_KEY` with session persistence enabled and zero references to secret keys.
- [x] Helper functions `getCurrentProfile()` and `getAuthHeaders()` return typed user/session metadata cleanly.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Confirmed zero `SUPABASE_SECRET_KEY` or `PAYMONGO_SECRET_KEY` appears in `app/ts/`.

**Dependencies:** Task 1, Task 3

**Files likely touched:**
- `app/ts/types.ts`
- `app/ts/supabaseClient.ts`

**Estimated scope:** Small (2 files)

---

## Task 5: Implement server-side JWKS auth and Supabase admin client utilities

**Description:** Create internal Vercel server helpers in `api/_lib/` to instantiate a Supabase service-role client using `SUPABASE_SECRET_KEY` and verify incoming Bearer JWTs against `SUPABASE_JWKS_URL` using `jose`.

**Acceptance criteria:**
- [x] `api/_lib/supabaseAdmin.ts` exports a server-only Supabase client configured with `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (`persistSession: false`).
- [x] `api/_lib/auth.ts` extracts `Authorization: Bearer <token>`, verifies signature/issuer/expiration via `createRemoteJWKSet(new URL(SUPABASE_JWKS_URL))` (`jose`), and exposes `requireUser(req)` and `requireAdmin(req)` (re-checking `profiles.role === 'admin'`).
- [x] Missing/invalid tokens or non-admin users return clean `401` or `403` JSON errors without leaking stack traces.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Inspected `api/_lib/auth.ts` error paths for `401` (unauthenticated) and `403` (forbidden).

**Dependencies:** Task 1, Task 2, Task 3

**Files likely touched:**
- `api/_lib/supabaseAdmin.ts`
- `api/_lib/auth.ts`

**Estimated scope:** Small (2 files)

---

## Task 6: Build PayMongo checkout session serverless endpoint

**Description:** Implement `/api/create-checkout.ts` to authenticate customers, validate cart items against authoritative `products` prices and stock in Supabase, compute shipping/promo totals server-side, create a `pending` order in Supabase, and return a PayMongo Checkout Session URL (`gcash`, `paymaya`, `card`). Also support owner-authenticated `GET ?order_id=...` status reconciliation for redirect returns.

**Acceptance criteria:**
- [x] `POST /api/create-checkout` requires a valid user JWT, validates quantities (> 0) and active stock, computes PHP subtotal, promo (`SHOPYEAH100` = ₱100 off), and shipping (free >= ₱1,500, else ₱120) server-side, and converts totals to integer centavos for PayMongo.
- [x] Inserts `orders` (`payment_status: 'pending'`) and `order_items` using `supabaseAdmin`, calls `POST https://api.paymongo.com/v1/checkout_sessions` with `PAYMONGO_SECRET_KEY`, stores `paymongo_checkout_id`, and returns `{ checkoutUrl, orderId, orderNumber }`.
- [x] `GET /api/create-checkout?order_id=...` verifies ownership and queries PayMongo's Checkout Session API if `payment_status === 'pending'` to synchronize `paid` status reliably.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Reviewed `POST` / `GET` auth checks and authoritative server-side pricing logic.

**Dependencies:** Task 5

**Files likely touched:**
- `api/create-checkout.ts`

**Estimated scope:** Small (1 file)

---

## Task 7: Build PayMongo webhook handler

**Description:** Implement `/api/paymongo-webhook.ts` to process PayMongo webhook events (`checkout_session.payment.paid`, `payment.paid`, `payment.failed`) securely and update `orders.payment_status` and `paymongo_payment_id` idempotently in Supabase.

**Acceptance criteria:**
- [x] Parses webhook payload safely, verifies `Paymongo-Signature` HMAC-SHA256 when `PAYMONGO_WEBHOOK_SECRET` is configured, and validates session state against PayMongo's Checkout Session API using `PAYMONGO_SECRET_KEY`.
- [x] Updates matching `orders` row (`payment_status` to `'paid'` or `'failed'`, plus `paymongo_payment_id`) idempotently without overwriting already-paid orders back to pending.
- [x] Returns `200 OK` on handled or ignored non-target event types and `400`/`401` on malformed or invalid signatures.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Reviewed webhook signature verification and idempotency logic in `api/paymongo-webhook.ts`.

**Dependencies:** Task 5

**Files likely touched:**
- `api/paymongo-webhook.ts`

**Estimated scope:** Small (1 file)

---

## Task 8: Build protected Admin actions endpoint

**Description:** Implement `/api/admin-actions.ts` verified via `requireAdmin(req)` (`SUPABASE_JWKS_URL` + `profiles.role === 'admin'`) to handle privileged server-side Admin operations including listing registered user profiles, updating user roles (`'admin'` | `'customer'`) with self-demotion protection, and server-verified deletion/management actions.

**Acceptance criteria:**
- [x] All HTTP methods verify caller via `requireAdmin(req)` before touching any data, rejecting non-admins with `403`.
- [x] Supports `GET` (list profiles ordered by `created_at` desc) and `POST` actions (`update-role`, `delete-order`) with strict payload validation.
- [x] Prevents an Admin from demoting their own active account so the system cannot lock out its last Admin.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Confirmed `requireAdmin` runs before any action handler in `api/admin-actions.ts`.

**Dependencies:** Task 5

**Files likely touched:**
- `api/admin-actions.ts`

**Estimated scope:** Small (1 file)

---

## Checkpoint: After Tasks 4–8
- [x] `npx tsc --noEmit` passes with zero errors across `app/ts` and `api`
- [x] Zero server secrets (`SUPABASE_SECRET_KEY`, `PAYMONGO_SECRET_KEY`) referenced in `app/ts`
- [x] API contract aligns with customer checkout and admin RBAC flows

---

## Phase 3: Customer Storefront (`/app`)

## Task 9: Build shared customer stylesheet and header/footer layout controller

**Description:** Port and modernize SHOPYEAH's clean visual identity (blue `#1e56cf` / yellow `#f5f874` tokens, 1460px max-width, responsive grid, modals, toasts) into `app/styles/main.css` and implement `app/ts/layout.ts` for consistent header auth-state sync, cart badge count, mobile menu drawer, and toast alerts across all `/app/*.html` pages.

**Acceptance criteria:**
- [x] `app/styles/main.css` defines the SHOPYEAH color/spacing/radius tokens, responsive navigation, hero, cards, store/cart drawers, profile accordion, modals, and toasts without external CSS frameworks.
- [x] `app/ts/layout.ts` initializes mobile drawer toggle, updates header Account button (`Login` vs `My Profile` / `Admin` shortcut if admin), syncs cart item badge from `localStorage`, and exports `showToast()` and `formatPeso()`.
- [x] All relative links in `/app` navigate cleanly (`/app/index.html`, `/app/store.html`, `/app/auth.html`, `/app/profile.html`).

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Verified CSS tokens match SHOPYEAH brand colors and responsive breakpoints.

**Dependencies:** Task 4

**Files likely touched:**
- `app/styles/main.css`
- `app/ts/layout.ts`

**Estimated scope:** Small (2 files)

---

## Task 10: Build Customer Auth page without email verification

**Description:** Create `/app/auth.html` and `app/ts/auth.ts` implementing the SHOPYEAH Sign In and Create Account experience backed by Supabase Auth with email confirmation disabled so new users are logged in immediately upon registration.

**Acceptance criteria:**
- [x] `app/auth.html` renders the distraction-free SHOPYEAH auth card with `Sign in` and `Create account` tabs (Name, Email, Mobile Phone, Password, Confirm Password).
- [x] Registration calls `supabase.auth.signUp({ email, password, options: { data: { full_name, phone } } })` and logs the user in immediately without an email-verification gate; surfaces an actionable error if the Supabase project still requires email confirmation.
- [x] Redirects authenticated users safely to internal `next` URL (`store.html`, `profile.html`, or `/admin/index.html` if `role === 'admin'`), blocking open redirects.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Register a brand-new user in browser -> verify immediate login, `profiles` row creation (`role = 'customer'`), and redirect without email verification.

**Dependencies:** Task 4, Task 9

**Files likely touched:**
- `app/auth.html`
- `app/ts/auth.ts`

**Estimated scope:** Small (2 files)

---

## Task 11: Build Dynamic CMS Landing Page

**Description:** Create `/app/index.html` and `app/ts/cmsRenderer.ts` mirroring the legacy SHOPYEAH landing page (announcement bar, hero showcase, 4 trust badges, 7 categories, featured deals preview, brand discovery, about story, and footer care details) while fetching live text, images, and visibility flags from Supabase `site_content`.

**Acceptance criteria:**
- [x] `app/index.html` reproduces the SHOPYEAH landing page layout with semantic `#cms-*` anchors and clean links to `/app/store.html`, `/app/auth.html`, and `/app/profile.html`.
- [x] `app/ts/cmsRenderer.ts` fetches `site_content` + top active featured `products` from Supabase and renders live updates immediately on load, falling back gracefully to built-in SHOPYEAH default content if `site_content` has no rows yet.
- [x] Exported default CMS schema/blocks and `applyCmsBlocksToDocument()` in `app/ts/cmsRenderer.ts` are reused by `/admin/edit-page.html` so customer rendering and admin editing never drift.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Open `/app/index.html` in browser and confirm all sections render cleanly with zero console errors.

**Dependencies:** Task 4, Task 9

**Files likely touched:**
- `app/index.html`
- `app/ts/cmsRenderer.ts`

**Estimated scope:** Small (2 files)

---

## Task 12: Build Customer Store Catalog and Cart UI

**Description:** Create `/app/store.html` and `app/ts/store.ts` combining the product catalog (live Supabase `products` fetch, keyword search, category pills, sorting, product detail modal) with an interactive shopping cart panel (line items, quantity steppers, ₱1,500 free-shipping progress meter, `SHOPYEAH100` promo code).

**Acceptance criteria:**
- [x] Fetches active products (`is_active = true`) from Supabase, supports live search, category filtering, and sorting (`featured`, `price-low`, `price-high`, `name-az`), and displays an empty state when no active products exist.
- [x] Product detail modal displays image, description, stock status, quantity stepper (bounded by stock and max 10), and "Add to Cart" / "Buy Now" actions.
- [x] Cart panel persists items in `localStorage`, updates header badge live, computes ₱1,500 free-shipping threshold progress, applies `SHOPYEAH100` (₱100 off), and handles item quantity updates and removal.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Filter products, open modal, add/remove items in cart, verify totals and promo code calculation.

**Dependencies:** Task 4, Task 9

**Files likely touched:**
- `app/store.html`
- `app/ts/store.ts`

**Estimated scope:** Small (2 files)

---

## Task 13: Integrate Store Checkout with PayMongo Checkout Session

**Description:** Wire the Checkout modal and submission flow in `/app/store.html` and `app/ts/store.ts` to verify authentication, pre-fill shipping info from the customer's Supabase `profiles` record, call `POST /api/create-checkout`, and redirect to PayMongo's hosted checkout page.

**Acceptance criteria:**
- [x] Clicking "Proceed to Checkout" requires an active Supabase session (otherwise redirects to `/app/auth.html?next=/app/store.html`).
- [x] Pre-fills recipient name, mobile phone, and default delivery address from the signed-in user's `profiles` row.
- [x] Submits shipping info, promo code, and cart items to `POST /api/create-checkout` with `Authorization: Bearer <token>`, disables button during request, clears cart only on redirect/completion, and redirects browser to `checkoutUrl`; shows cancellation toast when returning with `?checkout=cancelled`.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Test authenticated checkout -> verify `orders` (`pending`) created in Supabase and browser redirects to PayMongo test checkout URL.

**Dependencies:** Task 6, Task 10, Task 12

**Files likely touched:**
- `app/store.html`
- `app/ts/store.ts`

**Estimated scope:** Small (2 files)

---

## Task 14: Build Customer Profile, Address, and Order History page

**Description:** Create `/app/profile.html` and `app/ts/profile.ts` with an auth guard, Personal Details form, Default Delivery Address form, live Supabase Order History (with PayMongo return status sync), Password Change form, responsive mobile accordion tabs, and Logout button.

**Acceptance criteria:**
- [x] Unauthenticated visitors are redirected immediately to `/app/auth.html?next=/app/profile.html`.
- [x] Personal Details and Default Delivery Address forms read/update `profiles` in Supabase; Change Password calls `supabase.auth.updateUser({ password })`.
- [x] Order History fetches user's `orders` + `order_items` from Supabase, triggers `GET /api/create-checkout?order_id=...` if returning with `?checkout=success`, clears local cart on confirmed payment, and renders an empty state when zero orders exist.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Update address, refresh page to confirm persistence, and verify completed test order shows `paid` status in Order History.

**Dependencies:** Task 6, Task 10, Task 13

**Files likely touched:**
- `app/profile.html`
- `app/ts/profile.ts`

**Estimated scope:** Small (2 files)

---

## Checkpoint: After Tasks 9–14
- [x] `npx tsc --noEmit` and `npm run build` succeed with zero errors
- [ ] Customer signup -> browse `/app/index.html` -> add to cart in `/app/store.html` -> PayMongo test checkout -> view order in `/app/profile.html` works end-to-end (pending Supabase schema apply)
- [ ] Review customer experience with user before proceeding to Admin portal

---

## Phase 4: Isolated Admin Portal (`/admin`)

## Task 15: Build Admin RBAC guard, sidebar layout, and admin styles

**Description:** Create `admin/styles/admin.css` and `admin/ts/rbacGuard.ts` inside the isolated `/admin` directory, establishing the responsive Sidebar Navigation layout and strict client-side RBAC check that hides admin UI until verified and redirects non-admins immediately.

**Acceptance criteria:**
- [x] `admin/styles/admin.css` styles the persistent Sidebar Layout (Home/CRUD, Edit Landing Page, Profile & Settings, Storefront link, Logout), data tables, modals, badges, and split-pane editor cleanly using SHOPYEAH brand tokens.
- [x] `admin/ts/rbacGuard.ts` verifies both `supabase.auth.getSession()` and `profiles.role === 'admin'`; redirects guests to `/app/auth.html?next=...` and customers to `/app/index.html` before revealing admin content.
- [x] Shared sidebar initializer renders active nav highlights, admin identity, mobile drawer toggle, and Logout handler across all `/admin/*.html` pages.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [ ] Manual check: Attempt to open `/admin/index.html` while logged out or signed in as a `customer` -> confirm immediate redirect and no admin UI exposure.

**Dependencies:** Task 4

**Files likely touched:**
- `admin/styles/admin.css`
- `admin/ts/rbacGuard.ts`

**Estimated scope:** Small (2 files)

---

## Task 16: Build Admin Dashboard with Products, Orders, and Users CRUD

**Description:** Create `/admin/index.html` and `admin/ts/crud.ts` providing clean summary metrics and tabbed CRUD tables/modals for managing Products (including Supabase Storage `site-assets` image upload), Orders (inspecting line items and updating fulfillment status), and Users & Roles (via `/api/admin-actions`).

**Acceptance criteria:**
- [x] Summary metrics strip shows live counts for Active Products, Total Orders, Paid Revenue (₱), and Registered Users.
- [x] Products tab supports Create, Read, Update, Toggle Active, Delete, and direct image upload to `site-assets` bucket.
- [x] Orders tab displays customer shipping details, PayMongo `payment_status`, line items modal, and fulfillment status updates (`processing`, `shipped`, `delivered`, `cancelled`).
- [x] Users tab fetches all profiles and updates roles (`admin` / `customer`) exclusively via `/api/admin-actions` with `Authorization: Bearer <token>`.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Create/edit/delete a product with an uploaded image, verify it updates `/app/store.html`, update an order status, and inspect Users tab.

**Dependencies:** Task 8, Task 15

**Files likely touched:**
- `admin/index.html`
- `admin/ts/crud.ts`

**Estimated scope:** Small (2 files)

---

## Task 17: Build WordPress-like No-Code Visual Landing Page Editor

**Description:** Create `/admin/edit-page.html` and `admin/ts/pageBuilder.ts` providing an intuitive WordPress-style visual editor where the Admin can edit every Landing Page text block, CTA label, section visibility toggle, and picture (uploading directly to Supabase Storage `site-assets`) with real-time live preview and one-click "Publish / Save Changes".

**Acceptance criteria:**
- [x] Left inspector panel organizes all `site_content` blocks (`Announcement Bar`, `Hero Banner & Featured Card`, `Trust Badges`, `Categories Header`, `Brand Discovery`, `About Story`, `Footer & Contact`) with inputs, image file uploaders (`site-assets`), and visibility toggles.
- [x] Right live preview pane renders `/app/index.html?preview=1` via iframe and updates immediately in real time on input or image upload before publishing.
- [x] Clicking "Publish / Save Changes" upserts all edited blocks into `site_content` in Supabase so `/app/index.html` reflects changes immediately upon refresh; "Reload Saved" restores saved Supabase state.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Edit hero headline, toggle a section, upload a hero image in `/admin/edit-page.html`, click Publish, and verify `/app/index.html` displays the exact changes.

**Dependencies:** Task 11, Task 15

**Files likely touched:**
- `admin/edit-page.html`
- `admin/ts/pageBuilder.ts`

**Estimated scope:** Small (2 files)

---

## Task 18: Build Admin Profile and Store Settings page

**Description:** Create `/admin/profile.html` and `admin/ts/settings.ts` within the shared Sidebar layout so the Admin can update their display name, upload a profile photo to `site-assets`, change their password, and configure global store settings (`store_name`, `currency_symbol`, `shipping_threshold`, `shipping_fee`, `support_email`, `support_phone`) saved in `site_content`.

**Acceptance criteria:**
- [x] Admin profile form updates `profiles.full_name` and uploads `avatar_url` directly to Supabase Storage `site-assets`.
- [x] Security form updates password via `supabase.auth.updateUser({ password })` with validation (min 8 chars).
- [x] Store Settings form saves `store_settings` into `site_content`, updating store metadata dynamically across `/app` pages.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Upload Admin avatar, update Store Name / Shipping Threshold, and verify persistence across reloads.

**Dependencies:** Task 15

**Files likely touched:**
- `admin/profile.html`
- `admin/ts/settings.ts`

**Estimated scope:** Small (2 files)

---

## Checkpoint: After Tasks 15–18
- [x] `npx tsc --noEmit` and `npm run build` succeed cleanly
- [ ] Non-admins cannot access `/admin/*` or `/api/admin-actions` (pending Supabase schema apply)
- [ ] Admin CRUD, Visual CMS Editor, Image Storage uploads, and Store Settings all work end-to-end (pending Supabase schema apply)

---

## Phase 5: Final Verification & Audit

## Task 19: Run full TypeScript check, production build, secret leak scan, and legacy preservation audit

**Description:** Execute comprehensive build, type-safety, secret-exposure, and legacy-preservation verification across the entire workspace to guarantee production readiness with zero regressions.

**Acceptance criteria:**
- [x] `npx tsc --noEmit` exits with code `0` and zero warnings/errors.
- [x] `npm run build` produces clean `dist/app/*` and `dist/admin/*` bundles with zero leaked secret values (`sb_secret_U9...`, `sk_test_SN...`, `SUPABASE_SECRET_KEY`, `PAYMONGO_SECRET_KEY`, `shopyeahadmin` absent from `dist/`).
- [x] `git status` confirms `.env` and `prompt.md` are ignored and all original legacy root files remain untouched.
- [x] Zero demo users, mock credentials, or frontend/backend frameworks appear anywhere in the new codebase.

**Verification:**
- [x] Command succeeds: `npx tsc --noEmit`
- [x] Command succeeds: `npm run build`
- [x] Scanned `dist/` and verified `git status --short` confirms `.env` and `prompt.md` exclusion.

**Dependencies:** Tasks 1–18

**Files likely touched:**
- `tasks/todo.md`

**Estimated scope:** Small (verification only)

---

## Checkpoint: Complete
- [x] Full TypeScript compilation (`tsc --noEmit`) and production Vite build pass
- [x] Legacy files preserved; zero demo users; secrets isolated to `/api` and gitignored `.env`
- [ ] Apply [schema.sql](file:///d:/Documents/ShopyeahPH/supabase/schema.sql) in Supabase SQL Editor, provision `admin@shopyah.com`, and add `PAYMONGO_SECRET_KEY` on Vercel before live verification
