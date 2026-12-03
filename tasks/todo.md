# Task Breakdown: Shopyeah Full-Stack TypeScript Overhaul

> Companion to [plan.md](./plan.md). Execute tasks in dependency order and clear every checkpoint before advancing.

---

## Task 1: Initialize TypeScript project and environment configuration

**Description:** Set up the minimal TypeScript package manifest, strict compiler configuration, gitignore rules, and local/example environment variable files so the project builds cleanly and protects secret keys from day one.

**Acceptance criteria:**
- [ ] `package.json` includes minimal dependencies (`@supabase/supabase-js`, `jose`, `typescript`, `vite`, `@vercel/node`) and scripts (`dev`, `build`, `typecheck`).
- [ ] `tsconfig.json` enables `"strict": true`, `"noEmit": true`, modern ES module resolution, and covers `api/`, `shared/`, `customer/`, and `admin/`.
- [ ] `.gitignore` ignores `.env`, `node_modules/`, `dist/`, and `.vercel/`; `.env` holds local configuration while `.env.example` uses safe placeholder values only.

**Verification:**
- [ ] Tests pass: `npm install` completes cleanly and `git status` confirms `.env` is ignored
- [ ] Build succeeds: `npx tsc --noEmit` exits `0`
- [ ] Manual check: Confirm `.env.example` contains zero real secret keys (`sk_test_`, `sb_secret_`)

**Dependencies:** None

**Files likely touched:**
- `.gitignore`
- `.env`
- `.env.example`
- `package.json`
- `tsconfig.json`

**Estimated scope:** Medium (5 files)

---

## Task 2: Configure Vite MPA build, Vercel routing, CI workflow, and static assets

**Description:** Configure Vite as a multi-page TypeScript/CSS bundler that exposes only safe public client constants, wire Vercel serverless/static routing and GitHub Actions CI checks, and relocate static brand assets into `assets/`.

**Acceptance criteria:**
- [ ] `vite.config.ts` compiles all HTML entry points into `dist/` and explicitly `define`s only `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY`.
- [ ] `vercel.json` routes `/api/*` serverless functions, clean storefront/admin routes, and legacy root `*.html` redirects.
- [ ] `.github/workflows/ci.yml` runs `npm ci`, `npx tsc --noEmit`, and `npm run build` on push/PR; `assets/logo.svg` and `assets/favicon.ico` exist cleanly.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit`
- [ ] Build succeeds: `npm run build` (once root `index.html` exists or with placeholder entry)
- [ ] Manual check: Inspect `vite.config.ts` `define` block to confirm `SUPABASE_SECRET_KEY` and `PAYMONGO_SECRET_KEY` are never referenced for client bundling

**Dependencies:** Task 1

**Files likely touched:**
- `vite.config.ts`
- `vercel.json`
- `.github/workflows/ci.yml`
- `assets/logo.svg`
- `assets/favicon.ico`

**Estimated scope:** Medium (5 files)

---

## Task 3: Author idempotent Supabase schema, RLS policies, storage buckets, and product seed

**Description:** Create `supabase_schema.sql` with idempotent PostgreSQL tables (`profiles`, `products`, `orders`, `order_items`, `site_content`), the `auth.users` auto-profile trigger (`role = 'customer'`), `private.is_admin()` helper, optimized RLS policies, public Storage buckets (`landing-media`, `product-images`) with admin-only write policies, default CMS section entries, and the 25-product seed migrated from `products.json` and `PRODUCT_OPTIONS` (with zero demo users).

**Acceptance criteria:**
- [ ] All tables, FK indexes (`orders(user_id)`, `order_items(order_id)`), RLS policies (`(select auth.uid())` + `private.is_admin()`), and `profiles.role` escalation protection are idempotent.
- [ ] All 25 products from `products.json` (including `original_price`, `badge`, `rating`, `reviews_count`, and `options` JSONB) and default `site_content` keys seed idempotently, followed by `setval` identity sequence reset on `products.id`.
- [ ] Zero demo user rows or `auth.users` inserts exist anywhere in the SQL script.

**Verification:**
- [ ] Tests pass: Execute `supabase_schema.sql` twice consecutively in Supabase SQL Editor (must succeed both times without duplicate errors)
- [ ] Build succeeds: N/A (SQL migration asset)
- [ ] Manual check: Verify `SELECT count(*) FROM public.products;` returns `25` and `SELECT count(*) FROM public.profiles;` returns `0`

**Dependencies:** Task 1

**Files likely touched:**
- `supabase_schema.sql`

**Estimated scope:** Small (1 file)

---

## Checkpoint: After Tasks 1–3 (Foundation & Schema)
- [ ] `package.json`, `tsconfig.json`, `vite.config.ts`, `vercel.json`, and `.github/workflows/ci.yml` are in place
- [ ] `supabase_schema.sql` runs idempotently twice in Supabase SQL Editor with 25 seeded products and 0 demo users
- [ ] `.env` is ignored by git and `.env.example` contains placeholders only
- [ ] Review schema & config with human before proceeding

---

## Task 4: Implement shared TypeScript domain types and Supabase client helpers

**Description:** Build `shared/types.ts` for all database entities, variant configurations, cart items, PayMongo payloads, and CMS content blocks, and build `shared/supabase.ts` for client initialization, auth session/profile helpers, RBAC guards (`requireAuth`, `requireAdmin`), cart storage/variant pricing calculations, and CMS/catalog query helpers.

**Acceptance criteria:**
- [ ] `shared/types.ts` defines strict TypeScript interfaces (`UserProfile`, `Product`, `ProductOptionGroup`, `CartItem`, `Order`, `OrderItem`, `LandingPageCMS`) matching `supabase_schema.sql`.
- [ ] `shared/supabase.ts` initializes `@supabase/supabase-js` with public env keys only, implements sign-up/login without email verification handling, exposes `requireAdmin()` / `requireAuth()`, and centralizes cart + variant delta math (`FREE_SHIPPING_THRESHOLD = 1500`, `STANDARD_SHIPPING_FEE = 120`, `SHOPYEAH100`).
- [ ] Zero secret keys (`SUPABASE_SECRET_KEY`, `PAYMONGO_SECRET_KEY`) appear in `shared/`.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npx vite build` (or module check) compiles cleanly
- [ ] Manual check: Search `shared/` for `SECRET` or `sk_test` and confirm zero matches

**Dependencies:** Task 2, Task 3

**Files likely touched:**
- `shared/types.ts`
- `shared/supabase.ts`

**Estimated scope:** Small (2 files)

---

## Task 5: Implement device router and root storefront entry point

**Description:** Build `shared/device-router.ts` to detect mobile viewports (`<= 768px`) or mobile user-agents and route seamlessly between Desktop and `/mobile/` pages (restricted strictly to routes that have mobile counterparts, preserving query parameters and `?view=desktop` override), plus create a clean root `index.html` storefront entry point.

**Acceptance criteria:**
- [ ] `shared/device-router.ts` redirects `/` to `/customer/index.html` or `/customer/mobile/index.html`, and maps `/customer/*.html` <-> `/customer/mobile/*.html` and `/admin/*.html` <-> `/admin/mobile/*.html`.
- [ ] Routes without mobile equivalents (`/customer/aboutus.html`, `/customer/contact.html`) never redirect to non-existent `/mobile/` URLs.
- [ ] Root `index.html` acts as a fast, zero-dependency bootstrapper calling `device-router.ts` with a `<noscript>` fallback link to `/customer/index.html`.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` outputs `dist/index.html`
- [ ] Manual check: Verify `index.html` redirects cleanly at desktop (`1280px`) and mobile (`375px`) viewports without redirect loops

**Dependencies:** Task 2, Task 4

**Files likely touched:**
- `shared/device-router.ts`
- `index.html`

**Estimated scope:** Small (2 files)

---

## Checkpoint: After Tasks 4–5 (Shared TypeScript Layer)
- [ ] `npx tsc --noEmit` and `npm run build` succeed cleanly
- [ ] Shared types, Supabase helpers, RBAC guards, and device routing compile with zero secret exposure

---

## Task 6: Implement shared JWT verifier and PayMongo checkout endpoint

**Description:** Create `api/_auth.ts` to verify Supabase Bearer JWTs against `SUPABASE_JWKS_URL` using `jose` and resolve the caller's `profiles.role`, and implement `api/checkout.ts` to compute authoritative order totals on the server from Supabase `products`, insert `pending` `orders` + `order_items`, create a PayMongo Checkout Session (`gcash`, `paymaya`, `card`), and support authenticated `GET ?verify_order_id=...` status verification on return.

**Acceptance criteria:**
- [ ] `api/_auth.ts` validates Bearer JWT signatures via `SUPABASE_JWKS_URL` and rejects missing/invalid/expired tokens with `401`.
- [ ] `api/checkout.ts` ignores client-supplied prices, validates stock and `options` price deltas from Supabase using `SUPABASE_SECRET_KEY`, applies `SHOPYEAH100` & ₱1,500 shipping threshold server-side, creates `orders` (`payment_status: 'pending'`) + `order_items`, and returns PayMongo `checkout_url`.
- [ ] `GET /api/checkout?verify_order_id=...` confirms session status against PayMongo API for the owning user and updates `payment_status` idempotently.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` succeeds
- [ ] Manual check: Review `api/checkout.ts` to confirm server-computed totals and `401` on unauthenticated calls

**Dependencies:** Task 3, Task 4

**Files likely touched:**
- `api/_auth.ts`
- `api/checkout.ts`

**Estimated scope:** Small (2 files)

---

## Task 7: Implement PayMongo payment webhook handler

**Description:** Implement `api/webhook.ts` to process PayMongo checkout/payment webhook callbacks, verify `Paymongo-Signature` when configured and cross-verify the Checkout Session directly via PayMongo's API using `PAYMONGO_SECRET_KEY`, update `orders.payment_status` (`'paid'` or `'failed'`), and decrement `products.stock` idempotently.

**Acceptance criteria:**
- [ ] Rejects invalid signatures (when `PAYMONGO_WEBHOOK_SECRET` is set) and unverifiable PayMongo session IDs with `400`/`401`.
- [ ] Updates `orders.payment_status` to `'paid'` or `'failed'` and stores `payment_method`.
- [ ] Idempotency check ensures duplicate webhook deliveries never decrement `products.stock` more than once.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` succeeds
- [ ] Manual check: Simulate webhook payload verification logic and verify conditional update avoids double stock deduction

**Dependencies:** Task 3, Task 6

**Files likely touched:**
- `api/webhook.ts`

**Estimated scope:** Small (1 file)

---

## Task 8: Implement privileged Admin actions endpoint

**Description:** Implement `api/admin-actions.ts` protected by `api/_auth.ts` (`role === 'admin'`) to execute privileged operations using `SUPABASE_SECRET_KEY`, including listing/updating customer profiles and roles, deleting user accounts from Supabase Auth + `profiles`, updating order fulfillment status, and performing verified admin mutations.

**Acceptance criteria:**
- [ ] Non-admin callers receive `403 Forbidden`; unauthenticated callers receive `401 Unauthorized`.
- [ ] Supports explicit typed action handlers: `list_users`, `update_user_role`, `delete_user`, `list_orders`, `update_order_status` (preventing self-demotion or deleting own admin account).
- [ ] Returns sanitized JSON error messages without leaking stack traces or secret keys.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` succeeds
- [ ] Manual check: Verify RBAC checks and self-deletion guard in `api/admin-actions.ts`

**Dependencies:** Task 3, Task 6

**Files likely touched:**
- `api/admin-actions.ts`

**Estimated scope:** Small (1 file)

---

## Checkpoint: After Tasks 6–8 (Backend APIs)
- [ ] `npx tsc --noEmit` and `npm run build` pass across `api/*` and `shared/*`
- [ ] All secret keys (`SUPABASE_SECRET_KEY`, `PAYMONGO_SECRET_KEY`) exist exclusively inside `api/*`
- [ ] Checkout, Webhook, and Admin Actions enforce JWT & role authorization

---

## Task 9: Refactor base stylesheet tokens and build customer auth page

**Description:** Clean up `style.css` design tokens and reusable storefront/auth styles, and build `/customer/auth.html` + initial `/customer/customer.ts` shell handling Supabase Auth login and signup with zero email verification and immediate role-based redirect (`admin` -> `/admin/`, `customer` -> `next` URL or `/customer/profile.html`).

**Acceptance criteria:**
- [ ] `style.css` retains the SHOPYEAH design tokens (`--color-primary`, `--max-width: 1460px`, shadows, buttons, modals, header/footer) and adds clean states for loading/errors.
- [ ] `customer/auth.html` renders the distraction-free Sign In / Create Account tabs with password visibility toggles and field validation.
- [ ] `customer/customer.ts` signs up (`supabase.auth.signUp` with `full_name` and `phone` metadata, establishing session immediately without email confirmation) and routes admins to `/admin/index.html` and customers to `next` or `/customer/profile.html`.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `customer/auth.html`
- [ ] Manual check: Register a new customer in browser and confirm immediate authenticated session without email confirmation

**Dependencies:** Task 4, Task 5

**Files likely touched:**
- `style.css`
- `customer/auth.html`
- `customer/customer.ts`

**Estimated scope:** Medium (3 files)

---

## Task 10: Build dynamic customer landing, about, and contact pages

**Description:** Create `/customer/index.html`, `/customer/aboutus.html`, and `/customer/contact.html` wired to `customer/customer.ts` and `style.css`, hydrating hero banners, announcement bar, trust strip, featured deals, about mission/vision, and contact info dynamically from Supabase `site_content` and `products`.

**Acceptance criteria:**
- [ ] `customer/index.html` dynamically renders `site_content` sections (`announcement_bar`, `hero_banner`, `hero_featured`, `trust_strip`, `brand_discovery`) and top 8 active products from Supabase.
- [ ] `customer/aboutus.html` and `customer/contact.html` hydrate editable CMS copy/contact details from `site_content` with static defaults as graceful fallback if a section key is absent.
- [ ] Header actions update live from Supabase session (`Login` vs `My Profile` / `Admin`), cart badge syncs from `localStorage`, and `device-router.ts` runs on load.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `customer/index.html`, `customer/aboutus.html`, and `customer/contact.html`
- [ ] Manual check: Edit a `site_content` row in Supabase and reload `/customer/index.html` to confirm live text/image update

**Dependencies:** Task 9

**Files likely touched:**
- `customer/index.html`
- `customer/aboutus.html`
- `customer/contact.html`
- `customer/customer.ts`
- `style.css`

**Estimated scope:** Medium (5 files)

---

## Task 11: Build customer product catalog and variant detail modal

**Description:** Migrate `/customer/product.html` and extend `customer/customer.ts` + `style.css` to fetch live active products from Supabase `products`, preserve keyword search, 7 category filter pills, sorting, out-of-stock states, and the interactive `Check` / `View Deal` variant configuration modal with dynamic price calculation and Add to Cart / Buy Now actions.

**Acceptance criteria:**
- [ ] `customer/product.html` loads all active products from Supabase (supports `?category=`, `?search=`, `?id=` deep links), filters by category/search, and sorts by featured, price, name, or rating.
- [ ] Multi-variant products show `Check` and open the variant modal (color swatches, chip options, direct-typed quantity stepper capped by `stock`); single-variant products support 1-click Add to Cart.
- [ ] Out-of-stock (`stock <= 0`) items clearly disable purchasing and prevent adding beyond available stock.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `customer/product.html`
- [ ] Manual check: Filter, search, sort, configure a variant in the modal, and add items to cart

**Dependencies:** Task 10

**Files likely touched:**
- `customer/product.html`
- `customer/customer.ts`
- `style.css`

**Estimated scope:** Medium (3 files)

---

## Checkpoint: After Tasks 9–11 (Customer Auth, Storefront & Catalog)
- [ ] `npx tsc --noEmit` and `npm run build` compile `auth.html`, `index.html`, `aboutus.html`, `contact.html`, and `product.html`
- [ ] Registration/login (no email confirmation), CMS rendering, and catalog search/filter/variant modal work end-to-end

---

## Task 12: Build customer cart and PayMongo checkout flow

**Description:** Migrate `/customer/cart.html` and extend `customer/customer.ts` + `style.css` to render cart/Buy-Now line items hydrated with current Supabase prices, free-shipping progress meter (₱1,500), `SHOPYEAH100` promo box, mandatory Supabase auth gate, saved address pre-fill, and PayMongo hosted Checkout redirect + post-payment return verification.

**Acceptance criteria:**
- [ ] `customer/cart.html` supports quantity typing/`+`/`−` steppers, item removal, clear cart, free shipping meter, and `SHOPYEAH100` promo code toggle.
- [ ] Clicking Proceed to Checkout checks Supabase Auth session (redirecting guests to `/customer/auth.html?next=cart.html`), pre-fills `profiles.default_address`, calls `POST /api/checkout`, and redirects to PayMongo's `checkout_url`.
- [ ] Returning with `?checkout=success&order_id=...` triggers `GET /api/checkout?verify_order_id=...`, clears the ordered cart items, and displays the confirmation state with a link to order history.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `customer/cart.html`
- [ ] Manual check: Complete a test PayMongo checkout flow from `/customer/cart.html` and verify order creation in Supabase `orders`

**Dependencies:** Task 6, Task 11

**Files likely touched:**
- `customer/cart.html`
- `customer/customer.ts`
- `style.css`

**Estimated scope:** Medium (3 files)

---

## Task 13: Build customer profile, saved address, and order history page

**Description:** Migrate `/customer/profile.html` and extend `customer/customer.ts` + `style.css` to enforce auth guard (`requireAuth`), update personal details (`full_name`, `phone`) and saved `default_address` in Supabase `profiles`, render live `orders` + `order_items` with PayMongo `payment_status` badges, and update passwords via `supabase.auth.updateUser`.

**Acceptance criteria:**
- [ ] Unauthenticated visitors to `/customer/profile.html` redirect immediately to `/customer/auth.html?next=profile.html`.
- [ ] Personal Details and Delivery Addresses tabs load from and persist to Supabase `profiles` (`full_name`, `phone`, `default_address`).
- [ ] Order History tab queries Supabase `orders` + `order_items` for the current user (zero mock orders) and Security tab updates password via Supabase Auth + handles Logout cleanly.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `customer/profile.html`
- [ ] Manual check: Update profile name/address, reload page, verify persistence, and confirm placed orders appear in Order History

**Dependencies:** Task 9, Task 12

**Files likely touched:**
- `customer/profile.html`
- `customer/customer.ts`
- `style.css`

**Estimated scope:** Medium (3 files)

---

## Checkpoint: After Tasks 12–13 (Customer Checkout & Profile)
- [ ] `npx tsc --noEmit` and `npm run build` pass cleanly
- [ ] Full customer desktop journey verified: Register -> Browse CMS Home -> Filter Catalog -> Add Variant -> Checkout via PayMongo -> View Order in Profile
- [ ] Review desktop customer UX before building mobile UI

---

## Task 14: Build mobile customer shell, styles, and auth view

**Description:** Create the dedicated mobile customer design system (`customer/mobile/mobile-customer.css`), shared mobile navigation/bottom-tab shell (`customer/mobile/mobile-customer.ts`), and touch-first mobile auth view (`customer/mobile/auth.html`) using the shared `shared/supabase.ts` auth and cart primitives.

**Acceptance criteria:**
- [ ] `customer/mobile/mobile-customer.css` provides mobile-first touch targets (`>= 44px`), sticky top bar, bottom tab navigation (`Home`, `Shop`, `Cart`, `Account`), and safe-area spacing.
- [ ] `customer/mobile/auth.html` delivers thumb-friendly Sign In / Create Account tabs with immediate session & role-based routing.
- [ ] `customer/mobile/mobile-customer.ts` wires `device-router.ts`, bottom-nav cart badge sync, and mobile auth forms without duplicating auth logic.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `customer/mobile/auth.html`
- [ ] Manual check: Inspect at `375x812` mobile viewport in browser devtools for zero horizontal overflow

**Dependencies:** Task 5, Task 9

**Files likely touched:**
- `customer/mobile/mobile-customer.css`
- `customer/mobile/mobile-customer.ts`
- `customer/mobile/auth.html`

**Estimated scope:** Medium (3 files)

---

## Task 15: Build mobile customer home and catalog views

**Description:** Build `/customer/mobile/index.html` and `/customer/mobile/product.html` wired to `customer/mobile/mobile-customer.ts` and `mobile-customer.css` with dynamic CMS hero rendering, horizontal category chips, 2-column mobile product cards, bottom-sheet variant selector modal, and a sticky bottom quick-cart bar.

**Acceptance criteria:**
- [ ] `customer/mobile/index.html` renders dynamic `site_content` hero/deals, scrollable category chips, and top featured products from Supabase.
- [ ] `customer/mobile/product.html` provides sticky search bar, horizontal category pills, sort sheet, and a touch-friendly bottom-sheet variant picker (`Check` / `Add to Cart`).
- [ ] Sticky bottom bar reflects live cart item count and total when cart is non-empty.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `customer/mobile/index.html` and `customer/mobile/product.html`
- [ ] Manual check: Test search, category chips, and bottom-sheet variant selection at `375x812` viewport

**Dependencies:** Task 14, Task 11

**Files likely touched:**
- `customer/mobile/index.html`
- `customer/mobile/product.html`
- `customer/mobile/mobile-customer.ts`
- `customer/mobile/mobile-customer.css`

**Estimated scope:** Medium (4 files)

---

## Task 16: Build mobile customer cart and profile views

**Description:** Build `/customer/mobile/cart.html` and `/customer/mobile/profile.html` wired to `customer/mobile/mobile-customer.ts` and `mobile-customer.css`, delivering sticky bottom PayMongo checkout CTA, promo/shipping bar, and mobile accordion/tab profile sections for details, delivery address, order history, and logout.

**Acceptance criteria:**
- [ ] `customer/mobile/cart.html` displays compact cart item cards, quantity steppers, promo input, sticky PayMongo checkout footer, and post-payment verification banner.
- [ ] `customer/mobile/profile.html` enforces `requireAuth()`, allows editing `profiles` details + `default_address`, displays live order cards, and provides password change + logout.
- [ ] Both views stay strictly within `375px` viewport width with zero horizontal scrolling.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `customer/mobile/cart.html` and `customer/mobile/profile.html`
- [ ] Manual check: Walk through mobile cart -> auth gate -> checkout trigger -> mobile profile at `375x812`

**Dependencies:** Task 12, Task 13, Task 15

**Files likely touched:**
- `customer/mobile/cart.html`
- `customer/mobile/profile.html`
- `customer/mobile/mobile-customer.ts`
- `customer/mobile/mobile-customer.css`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Tasks 14–16 (Customer Mobile & Device Routing)
- [ ] `npx tsc --noEmit` and `npm run build` pass across all desktop & mobile customer entry points
- [ ] `device-router.ts` routes cleanly between `/customer/*` and `/customer/mobile/*` while leaving `aboutus.html` and `contact.html` accessible
- [ ] Mobile touch layout verified at `375px` and `430px` viewports

---

## Task 17: Build admin desktop shell, RBAC guard, and product/order/user CRUD

**Description:** Create the desktop admin sidebar layout (`admin/admin.css`), strict RBAC guard (`requireAdmin` redirecting non-admins immediately before revealing dashboard UI), and `admin/index.html` + `admin/admin.ts` providing full Products CRUD (including `product-images` Supabase Storage upload and variant options JSON editing), Orders management (status updates), and Users overview via Supabase & `/api/admin-actions`.

**Acceptance criteria:**
- [ ] Visiting `/admin/index.html` while unauthenticated or with `role !== 'admin'` immediately redirects to `/customer/auth.html` or `/customer/index.html` without flashing admin data.
- [ ] Products tab supports Create, Read, Update, Delete (and `is_active` toggle) plus direct image upload to Supabase Storage `product-images`.
- [ ] Orders & Users tabs load via `/api/admin-actions`, allowing order fulfillment status changes and user role management.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `admin/index.html`
- [ ] Manual check: Verify a `'customer'` account is redirected out of `/admin/index.html`, and an `'admin'` user can create, edit, upload an image for, and delete a test product

**Dependencies:** Task 4, Task 5, Task 8

**Files likely touched:**
- `admin/index.html`
- `admin/admin.css`
- `admin/admin.ts`

**Estimated scope:** Medium (3 files)

---

## Task 18: Build WordPress-style no-code landing page CMS editor

**Description:** Build `/admin/edit-page.html` and extend `admin/admin.ts` + `admin/admin.css` to deliver a block-based visual CMS editor with live storefront preview for all `site_content` sections (Announcement Bar, Hero Banner, Hero Featured Card, Trust Strip, Brand Discovery, About Story, Contact Details) and direct image upload to Supabase Storage `landing-media`.

**Acceptance criteria:**
- [ ] Admin can select any `site_content` block, edit headings/subtitles/body text/CTA labels, upload replacement images directly to `landing-media`, and preview changes before publishing.
- [ ] Clicking "Publish / Save Changes" upserts `site_content` in Supabase (`updated_at` refreshed) and updates the live preview immediately.
- [ ] Publishing changes reflects immediately upon reloading `/customer/index.html` and `/customer/mobile/index.html` with zero code edits.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `admin/edit-page.html`
- [ ] Manual check: Upload a hero image and change hero headline in `/admin/edit-page.html`, click Publish, and verify customer home displays the new content

**Dependencies:** Task 10, Task 17

**Files likely touched:**
- `admin/edit-page.html`
- `admin/admin.css`
- `admin/admin.ts`

**Estimated scope:** Medium (3 files)

---

## Task 19: Build admin profile and store settings page

**Description:** Build `/admin/profile.html` and extend `admin/admin.ts` + `admin/admin.css` so admins can update their display name, avatar image (uploaded to `landing-media` or `product-images`/avatar path), password via Supabase Auth, and basic store settings stored in `site_content`, plus log out cleanly.

**Acceptance criteria:**
- [ ] Enforces strict `requireAdmin()` guard on load and displays current admin summary in sidebar/profile header.
- [ ] Allows updating `full_name`, `avatar_url`, password (`supabase.auth.updateUser`), and global store contact/announcement settings.
- [ ] Logout button clears Supabase session and redirects to `/customer/auth.html`.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `admin/profile.html`
- [ ] Manual check: Update admin profile display name & store announcement text and verify persistence across reload

**Dependencies:** Task 17

**Files likely touched:**
- `admin/profile.html`
- `admin/admin.css`
- `admin/admin.ts`

**Estimated scope:** Medium (3 files)

---

## Checkpoint: After Tasks 17–19 (Admin Desktop & CMS)
- [ ] `npx tsc --noEmit` and `npm run build` pass across all `/admin/*` pages
- [ ] Non-admin RBAC redirect verified
- [ ] Product CRUD, Order management, image uploads, and CMS publishing verified end-to-end

---

## Task 20: Build mobile admin dashboard and CRUD views

**Description:** Create `/admin/mobile/mobile-admin.css`, `/admin/mobile/mobile-admin.ts`, and `/admin/mobile/index.html` featuring a mobile-first bottom navigation bar / drawer, strict `requireAdmin()` RBAC guard, and touch-friendly Products CRUD (with camera/file upload to `product-images`), Orders status updates, and Users management.

**Acceptance criteria:**
- [ ] `admin/mobile/index.html` enforces `requireAdmin()` and replaces desktop sidebar with a fixed mobile bottom nav (`Dashboard`, `CMS Editor`, `Profile`) + section tabs (`Products`, `Orders`, `Users`).
- [ ] Full product create/edit/delete + `product-images` upload and order status updates work cleanly at `375px` width.
- [ ] Shares API & Supabase helpers from `shared/` with zero duplicated business logic.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `admin/mobile/index.html`
- [ ] Manual check: Test admin CRUD and RBAC guard at `375x812` mobile viewport

**Dependencies:** Task 17

**Files likely touched:**
- `admin/mobile/index.html`
- `admin/mobile/mobile-admin.css`
- `admin/mobile/mobile-admin.ts`

**Estimated scope:** Medium (3 files)

---

## Task 21: Build mobile admin landing page editor and profile view

**Description:** Build `/admin/mobile/edit-page.html` and `/admin/mobile/profile.html` wired to `admin/mobile/mobile-admin.ts` and `mobile-admin.css`, offering accordion-based no-code CMS block editing with `landing-media` uploads and mobile admin profile/password/logout controls.

**Acceptance criteria:**
- [ ] `admin/mobile/edit-page.html` exposes all `site_content` sections in touch-friendly collapsible blocks with image upload and Publish action.
- [ ] `admin/mobile/profile.html` provides admin name/avatar/password updates and logout button.
- [ ] `device-router.ts` routes seamlessly between `/admin/*` and `/admin/mobile/*`.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` exits `0`
- [ ] Build succeeds: `npm run build` compiles `admin/mobile/edit-page.html` and `admin/mobile/profile.html`
- [ ] Manual check: Edit a CMS block on mobile admin editor (`375x812`) and verify change appears on `/customer/mobile/index.html`

**Dependencies:** Task 18, Task 19, Task 20

**Files likely touched:**
- `admin/mobile/edit-page.html`
- `admin/mobile/profile.html`
- `admin/mobile/mobile-admin.css`
- `admin/mobile/mobile-admin.ts`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Tasks 20–21 (Admin Mobile UI)
- [ ] `npx tsc --noEmit` and `npm run build` pass across every desktop and mobile admin page
- [ ] Desktop <-> Mobile admin routing verified with `requireAdmin()` intact on every entry point

---

## Task 22: Prune obsolete legacy files and verify directory structure

**Description:** Remove replaced legacy static files (`app.js`, `products.json`, `login.html`, `Agents.md`, root `logo.svg`/`favicon.ico` duplicates, and legacy root `aboutus.html`, `auth.html`, `cart.html`, `contact.html`, `product.html`, `profile.html`) and verify no broken relative links or stale script references remain across the repository.

**Acceptance criteria:**
- [ ] All obsolete legacy files (`app.js`, `products.json`, `login.html`, `Agents.md`, and superseded root customer HTMLs) are deleted.
- [ ] Repository tree matches the clean target structure in `shopyeah_prompt.md` Section 4 (with `tasks/` preserved for project tracking).
- [ ] Zero references to `app.js` or `products.json` remain in any HTML, TS, or config file.

**Verification:**
- [ ] Tests pass: Search repository for `app.js` and `products.json` references (must return zero in HTML/TS/JSON)
- [ ] Build succeeds: `npm run build` succeeds after deletion of legacy files
- [ ] Manual check: Inspect directory tree against Section 4 of `shopyeah_prompt.md`

**Dependencies:** Task 16, Task 21

**Files likely touched:**
- Delete legacy root files (`app.js`, `products.json`, `login.html`, `Agents.md`, legacy root customer `.html` files, root `logo.svg`, root `favicon.ico`)

**Estimated scope:** Small (cleanup of superseded files; verify `npm run build` right after)

---

## Task 23: Run full build/security verification and update `README.md`

**Description:** Execute the full verification suite (`tsc --noEmit`, `vite build`, client bundle secret-leak scan, and link audit) and rewrite `README.md` with clear, accurate setup instructions for `.env` configuration, `supabase_schema.sql` execution, first-admin role promotion, PayMongo webhook registration, and Vercel deployment.

**Acceptance criteria:**
- [ ] `npx tsc --noEmit` and `npm run build` pass with zero warnings/errors.
- [ ] Security scan of `dist/` confirms zero occurrences of `SUPABASE_SECRET_KEY`, `PAYMONGO_SECRET_KEY`, `sb_secret_`, or `sk_test_`.
- [ ] `README.md` accurately documents the TypeScript + Vite + Supabase + PayMongo + Vercel architecture, local setup, SQL setup, first-admin promotion SQL snippet, and webhook URL configuration.

**Verification:**
- [ ] Tests pass: `npx tsc --noEmit` and secret-scan script exit `0`
- [ ] Build succeeds: `npm run build` exits `0`
- [ ] Manual check: Follow `README.md` setup steps from scratch and inspect `dist/` output structure

**Dependencies:** Task 22

**Files likely touched:**
- `README.md`
- `package.json` (if adding a `verify` / `check` script)

**Estimated scope:** Small (2 files)

---

## Checkpoint: Final (Complete Acceptance Gate)
- [ ] All 23 tasks marked complete with verified acceptance criteria
- [ ] `npx tsc --noEmit` and `npm run build` pass after final edit
- [ ] Zero secret keys leaked in `dist/` or client-side TypeScript
- [ ] Both Desktop and Mobile Customer/Admin flows verified end-to-end
- [ ] Ready for final review and deployment
