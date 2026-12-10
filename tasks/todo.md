# Task Checklist: SHOPYEAH PH Overhaul

## Phase 1: Caching, Instant Auth Hydration & Header UX

### Task 1: Build shared SWR cache helper & instant account hydration
**Description:** Create a lightweight client-side cache utility (`src/cache.ts`) backed by `localStorage`/`sessionStorage` with TTL and invalidation helpers, integrate SWR caching into product, CMS, profile, and order fetches, add speculative link prefetching on hover, configure static asset cache headers in `vercel.json`, and eliminate the header `"Login"` flash on page navigation by hydrating `#account-label` synchronously from cached profile state.

**Acceptance criteria:**
- [ ] `src/cache.ts` provides `getCached`, `setCached`, `invalidateCache`, and `invalidateCachePrefix` with JSON safety and TTL support.
- [ ] Cached profile summary updates `#account-label` and `#account-link` synchronously on script execution before network requests complete, preventing any `"Login"` flash for signed-in users.
- [ ] Products, CMS content, customer orders, and admin data render cached results immediately and revalidate silently in the background.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Log in as customer or admin, navigate across pages (`index.html` → `product.html` → `aboutus.html` → `contact.html`), and confirm header never flashes "Login" and pages render immediately without loading flicker.

**Dependencies:** None

**Files likely touched:**
- `src/cache.ts` (new)
- `src/supabase.ts`
- `src/auth.ts`
- `src/cms.ts`
- `vercel.json`

**Estimated scope:** Medium (5 files)

---

### Task 2: Header account dropdown (nav + account actions) & remove profile page logout buttons
**Description:** Convert the header profile/account button into a unified dropdown trigger: logged-in customers see `Home`, `Products`, `Profile Settings`, `Contact Us`, `About Us`, and `Log out`; logged-in admins see `Admin Portal` plus those items; logged-out guests see `Home`, `Products`, `About Us`, `Contact Us`, and `Sign In / Register`. Remove the logout buttons from customer and admin profile page bodies (keeping desktop admin sidebar footer logout and mobile admin top-header Sign Out).

**Acceptance criteria:**
- [ ] Clicking `#account-link` opens the accessible dropdown menu with the role-appropriate links (`Home`, `Products`, `Profile Settings`, `Contact Us`, `About Us`, `Log out`, plus `Admin Portal` for admins, or Guest navigation + `Sign In / Register` when logged out).
- [ ] Dropdown closes on outside click, `Escape`, or item click, with full `aria-expanded`/`aria-haspopup` support.
- [ ] `#profile-btn-logout` is removed from `profile.html` and `mobile/profile.html`; `[data-admin-logout]` is removed from `admin/profile.html` and `admin/mobile/profile.html` body (mobile admin top-header Sign Out stays).

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Test dropdown in Guest, Customer, and Admin states on desktop and mobile headers; verify no logout button exists inside customer or admin profile page bodies.

**Dependencies:** Task 1

**Files likely touched:**
- `src/auth.ts`
- `src/store.ts`
- `admin/admin.ts`
- `style.css`
- `profile.html`
- `mobile/profile.html`
- `admin/profile.html`
- `admin/mobile/profile.html`

**Estimated scope:** Medium (3 TS/CSS core files + HTML removals)

---

### Task 3: Show cart count badge when count ≥ 1 & remove mobile header cart button
**Description:** Remove `display: none !important` from `.cart-badge` in `style.css` and show the cart count badge only when 1 or more items are in the cart (`count >= 1`, hidden when `0`), remove `.cart-btn` from the top header on all mobile customer pages (`mobile/*.html`), and add the live cart count badge to the Cart icon in `.mobile-bottom-nav`.

**Acceptance criteria:**
- [ ] `.cart-badge` is hidden when cart count is `0` and clearly displays the item count when `count >= 1` on desktop header Cart button and mobile bottom-nav Cart link.
- [ ] Top header `.cart-btn` is removed from `mobile/index.html`, `mobile/product.html`, `mobile/cart.html`, `mobile/profile.html`, `mobile/aboutus.html`, `mobile/contact.html`, and `mobile/auth.html` (if present).

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: With 0 items, badge is hidden; add items and verify badge displays exact count on desktop header and mobile bottom nav; confirm no cart button appears in mobile header.

**Dependencies:** None

**Files likely touched:**
- `style.css`
- `mobile/customer-mobile.css`
- `src/auth.ts`
- `mobile/index.html`
- `mobile/product.html`
- `mobile/cart.html`
- `mobile/profile.html`
- `mobile/aboutus.html`
- `mobile/contact.html`

**Estimated scope:** Medium (3 core + mobile HTML headers)

---

### Task 4: Desktop header search bar, category dropdown & remove product count label
**Description:** Remove the inline desktop nav links bar (`Home`, `Products`, `About Us`, `Contact`—now in the profile dropdown), move the search bar into the center of the desktop header across storefront pages, replace the category filter pills on desktop `product.html` with a `<select>` dropdown menu, and remove `"Showing 25 of 25 products"`.

**Acceptance criteria:**
- [ ] Desktop header across `index.html`, `product.html`, `cart.html`, `profile.html`, `aboutus.html`, and `contact.html` displays Brand Logo, centered Search Bar (`#header-search-input`), Cart button, and Profile dropdown button.
- [ ] Typing in `#header-search-input` on `product.html` filters products live; submitting from other desktop pages navigates to `product.html?search=...`.
- [ ] Desktop `product.html` uses a category `<select>` dropdown (`#catalog-category-select`) instead of pill buttons, and `#product-count-meta` (`"Showing 25 of 25 products"`) is removed.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Search from Home and Products pages, filter via category dropdown and sort dropdown on `product.html`, and verify `"Showing 25 of 25 products"` is absent.

**Dependencies:** Task 2

**Files likely touched:**
- `index.html`
- `product.html`
- `cart.html`
- `profile.html`
- `aboutus.html`
- `contact.html`
- `style.css`
- `src/store.ts`

**Estimated scope:** Medium (6 desktop HTML files + `style.css` + `src/store.ts`)

---

## Checkpoint: After Tasks 1-4
- [ ] `npm run typecheck` passes
- [ ] `npm run build` succeeds without errors
- [ ] Header UX, SWR caching, instant auth state, profile dropdown, cart badges, search, and category dropdown verified

---

## Phase 2: Storefront Visuals, Carousel, Profile Security & Two-Option Checkout

### Task 5: Replace stock/JSON photo links with animated grey placeholders & SQL cleanup
**Description:** Remove all hardcoded Unsplash photo URLs from `supabase_schema.sql`, `src/supabase.ts`, `src/store.ts`, `admin/admin.ts`, `index.html`, and `mobile/index.html`; add idempotent `UPDATE` statements in `supabase_schema.sql` to clear existing Unsplash URLs in `public.products` and `public.landing_page_content`; make product image URL optional in admin forms; and render a grey container with a smooth shimmer loading animation whenever a photo is empty or fails to load.

**Acceptance criteria:**
- [ ] Zero `images.unsplash.com` URLs remain in `src/`, `admin/`, or HTML templates; `supabase_schema.sql` seeds empty `image_url` / `hero_banner_url` and includes safe `UPDATE` statements clearing existing Unsplash URLs while preserving custom `site-assets` uploads.
- [ ] Missing or broken images in product cards, detail modal, hero card, cart items, and admin product tables display a grey animated shimmer placeholder (`.media-placeholder`).
- [ ] Admin product form allows saving products without an image URL.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: View products and hero card with empty `image_url` and verify animated grey shimmer placeholder displays cleanly; upload a real image in Admin and confirm it replaces the placeholder.

**Dependencies:** None

**Files likely touched:**
- `supabase_schema.sql`
- `src/supabase.ts`
- `src/store.ts`
- `admin/admin.ts`
- `admin/index.html`
- `admin/mobile/index.html`
- `index.html`
- `mobile/index.html`
- `style.css`
- `admin/admin.css`

**Estimated scope:** Medium (split across storefront + admin + SQL)

---

### Task 6: Convert announcement bar to continuous marquee carousel with CMS speed control
**Description:** Turn the top announcement bar (`"Flash Sale! Free nationwide shipping on orders over ₱1,500 | Use code SHOPYEAH100 for ₱100 OFF"`) into a smooth continuous horizontal marquee ticker, add a `promo_speed` CMS setting in `landing_page_content`, and expose increase/decrease speed controls in Admin Edit Storefront (`admin/admin.ts`) with live preview updates.

**Acceptance criteria:**
- [ ] `.announcement-bar` renders a smooth infinite horizontal marquee ticker across desktop and mobile storefront pages (respecting `prefers-reduced-motion`).
- [ ] `promo_speed` (seconds per loop, e.g., `5`–`60`, default `18`) is seeded in `supabase_schema.sql` and `DEFAULT_CMS_FIELDS` in `admin/admin.ts`.
- [ ] Admin Edit Storefront provides `-` / `+` speed adjustment controls for `promo_speed` and updates the live preview iframe speed immediately.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Increase/decrease announcement marquee speed in Admin Edit Storefront, verify live preview pace changes, publish, and verify on storefront.

**Dependencies:** Task 1

**Files likely touched:**
- `style.css`
- `mobile/customer-mobile.css`
- `src/cms.ts`
- `admin/admin.ts`
- `supabase_schema.sql`

**Estimated scope:** Medium (5 files)

---

### Task 7: Add Confirm New Password field to Customer Profile
**Description:** Add a `"Confirm New Password"` input (`#change-pwd-confirm`) to the Security & Password tab on both `profile.html` and `mobile/profile.html`, and validate that the new password and confirmation match in `src/store.ts` before calling Supabase `updateUser`.

**Acceptance criteria:**
- [ ] Both `profile.html` and `mobile/profile.html` include `#change-pwd-confirm` under Security & Password.
- [ ] Submitting mismatched passwords shows a clear error toast, focuses `#change-pwd-confirm`, and prevents updating the password.
- [ ] Matching passwords update cleanly and clear all three password inputs on success.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Test mismatch validation and successful password change on customer profile page.

**Dependencies:** None

**Files likely touched:**
- `profile.html`
- `mobile/profile.html`
- `src/store.ts`

**Estimated scope:** Small (3 files)

---

### Task 8: Simplify checkout to COD and Online Payment (all PayMongo methods)
**Description:** Restrict checkout payment selection to strictly two choices: `Cash on Delivery (COD)` and `Online Payment (PayMongo)`, and configure `api/checkout.ts` so `online` creates a PayMongo Checkout Session omitting `payment_method_types` (so PayMongo displays all enabled online payment methods on the merchant's PayMongo gateway, excluding COD). Update `supabase_schema.sql` and `src/supabase.ts` types accordingly.

**Acceptance criteria:**
- [ ] Checkout modal dropdown in `src/store.ts` has only two options: `cod` and `online`.
- [ ] `api/checkout.ts` accepts `'cod' | 'online'` (rejecting COD above ₱5,000), and when `'online'`, creates a PayMongo Checkout Session without restricting `payment_method_types` so all active PayMongo online options appear (never COD).
- [ ] `supabase_schema.sql` updates `orders_payment_method_check` to allow `'online'` alongside existing values, and order history/admin views display `'Online Payment (PayMongo)'` cleanly.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Inspect checkout modal options, verify COD > ₱5,000 disables COD and selects Online Payment, and verify PayMongo payload includes no `cod`.

**Dependencies:** None

**Files likely touched:**
- `src/store.ts`
- `api/checkout.ts`
- `src/supabase.ts`
- `supabase_schema.sql`

**Estimated scope:** Small (4 files)

---

## Checkpoint: After Tasks 5-8
- [ ] `npm run typecheck` passes
- [ ] `npm run build` succeeds cleanly
- [ ] Placeholders, announcement marquee + speed control, customer confirm password, and 2-option PayMongo checkout verified

---

## Phase 3: Admin Portal Restructure, 60-30-10 Theme & Fixed-Viewport Pages

### Task 9: Move Customer Orders to Admin sidebar page & wire clickable sidebar footer profile
**Description:** Remove the Customer Orders section from `admin/index.html` and `admin/mobile/index.html`, create dedicated `admin/orders.html` and `admin/mobile/orders.html` pages, add `"Customer Orders"` to the Admin sidebar and mobile bottom nav, remove the `"Admin Profile"` nav link from the sidebar, make the bottom sidebar admin identity chip (avatar, name, email) clickable to `/admin/profile.html` (keeping the sidebar footer `Log Out` button below it), and keep Sign Out in the mobile admin top header while adding a clickable profile link in mobile admin header.

**Acceptance criteria:**
- [ ] `admin/orders.html` and `admin/mobile/orders.html` are created, registered in `vite.config.ts`, and mapped in `src/auth.ts`.
- [ ] Desktop Admin sidebar lists `Dashboard`, `Customer Orders`, `Edit Storefront`, and `View Live Store` (no `Admin Profile` link in `.admin-nav`).
- [ ] Bottom sidebar `.admin-user-chip` routes to `/admin/profile.html` when clicked; sidebar footer `Log Out` button remains below it; mobile admin header has Sign Out button + clickable profile chip and bottom nav has `Dashboard`, `Orders`, `Storefront`, `Store`.
- [ ] `admin/admin.ts` cleanly initializes Dashboard, Orders page, and invalidates shared admin cache on updates.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Navigate via sidebar to Dashboard, Customer Orders, Edit Storefront, and click sidebar footer avatar/name/email to reach Admin Profile.

**Dependencies:** Task 1

**Files likely touched:**
- `admin/orders.html` (new)
- `admin/mobile/orders.html` (new)
- `admin/index.html`
- `admin/edit-page.html`
- `admin/profile.html`
- `admin/mobile/index.html`
- `admin/mobile/edit-page.html`
- `admin/mobile/profile.html`
- `vite.config.ts`
- `src/auth.ts`
- `admin/admin.ts`

**Estimated scope:** Medium (split HTML updates + `admin.ts` + `vite.config.ts`)

---

### Task 10: Apply 60-30-10 design rule & fixed 100vh layout to Admin UI
**Description:** Refactor `admin/admin.css` and `admin/mobile/admin-mobile.css` to enforce the 60-30-10 color palette (60% neutral base `#f8fafc`/`#ffffff`, 30% secondary slate `#0f172a`/`#1e293b`/`#eef2f7`, 10% brand accent `#1e56cf`) and lock the desktop Admin Dashboard, Customer Orders, and Edit Storefront pages to `100vh` (`overflow: hidden` on outer page) with proportionally sized topbars/stats and internal scrolling inside table/CMS containers when needed.

**Acceptance criteria:**
- [ ] Desktop (`> 900px`) `admin/index.html`, `admin/orders.html`, and `admin/edit-page.html` fit within `100vh` with zero outer page scrolling; tables and CMS controls scroll internally inside their bounded containers if items overflow.
- [ ] Admin CSS tokens clearly define and apply the 60% base, 30% secondary, and 10% accent color distribution across sidebar, cards, table headers, and buttons.
- [ ] Admin Profile page remains readable and aligned with the 60-30-10 palette.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: View Dashboard, Customer Orders, and Edit Storefront at standard desktop viewport heights (`1366×768` and `1920×1080`) and confirm `document.documentElement.scrollHeight <= window.innerHeight` (no outer page scrollbar).

**Dependencies:** Task 9

**Files likely touched:**
- `admin/admin.css`
- `admin/mobile/admin-mobile.css`
- `admin/index.html`
- `admin/orders.html`
- `admin/edit-page.html`

**Estimated scope:** Medium (5 files)

---

### Task 11: Make Security & Password subtle on Admin Profile
**Description:** Redesign the Security & Password section on `admin/profile.html` and `admin/mobile/profile.html` into a subtle, low-emphasis collapsible disclosure control (`<details>` / compact muted row) rather than a prominent equal-weight primary card.

**Acceptance criteria:**
- [ ] Security & Password on Admin Profile is collapsed by default with muted styling (secondary border, quiet summary row), keeping Personal Information and Account Summary visually primary.
- [ ] Expanding it reveals the full current/new/confirm password form, which remains fully functional.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Open `admin/profile.html` and `admin/mobile/profile.html`, verify Security & Password looks subtle/collapsed, expand it, and verify password validation/toggles work.

**Dependencies:** Task 2, Task 10

**Files likely touched:**
- `admin/profile.html`
- `admin/mobile/profile.html`
- `admin/admin.css`

**Estimated scope:** Small (3 files)

---

## Checkpoint: Complete
- [ ] `npm run typecheck` passes with zero warnings/errors
- [ ] `npm run build` succeeds for all entry points
- [ ] All 16 user requirements verified across desktop and mobile
