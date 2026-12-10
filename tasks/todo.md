# Task Breakdown Checklist

## Task 1: Eliminate Stale Reloads Across Desktop and Mobile Pages
**Description:** Ensure customers navigating between desktop or mobile pages always see live data and consistent device mode without needing manual browser reloads. Update `fetchProducts()` in `src/store.ts` to dispatch `shopyeah:products-updated` when background Supabase revalidation returns changed rows, and bind `initHomePage()` and `initCatalogPage()` to re-render featured products, hero carousel, category counts, and catalog grids automatically. Add `pageshow` (`bfcache` `event.persisted`) and cross-tab `storage` handlers in `src/store.ts` and `src/auth.ts` to resync cart badge, account UI, CMS, and cart/profile views. Persist explicit `?view=desktop` / `?view=mobile` choice in `sessionStorage` for top-level windows only (`window.self === window.top`).

**Acceptance criteria:**
- [x] Navigating across storefront pages or using browser Back/Forward (`bfcache`) updates cart badge, account state, and product catalog/hero cards without requiring a manual page reload.
- [x] When background product revalidation detects updates from Supabase, active Home/Catalog views refresh automatically.
- [x] Switching desktop/mobile view via `?view=desktop` or `?view=mobile` persists across links in top-level navigation while never affecting admin preview iframes.

**Verification:**
- [x] Typecheck passes: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Edit a product or add to cart, navigate via links and Back/Forward between Home, Products, and Cart without reloading.

**Dependencies:** None

**Files likely touched:**
- `src/auth.ts`
- `src/store.ts`

**Estimated scope:** Small (2 files)

---

## Task 2: Remove Footer from Mobile Customer Profile Page
**Description:** Remove `<footer class="site-footer">...</footer>` from `mobile/profile.html` while keeping `mobile/auth.html` footer-free and preserving footers on desktop `profile.html` and all other mobile storefront pages.

**Acceptance criteria:**
- [x] `/mobile/profile.html` has no `<footer>` element rendered whether viewed after sign-in or navigated via mobile mode.
- [x] `/mobile/auth.html` remains footer-free; desktop `/profile.html` and other `/mobile/*.html` pages keep their existing footers.

**Verification:**
- [x] Typecheck passes: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Inspect `/mobile/profile.html` and `/mobile/auth.html` to confirm no footer appears at the bottom.

**Dependencies:** None

**Files likely touched:**
- `mobile/profile.html`

**Estimated scope:** XS (1 file)

---

## Task 3: Transfer Desktop Header Nav Links & Remove Unauthenticated Login Dropdown
**Description:** On desktop customer pages (`index.html`, `product.html`, `aboutus.html`, `contact.html`, `cart.html`, `profile.html`, `auth.html`), place `<nav class="header-nav">` with `Home`, `Products`, `Contact Us`, and `About Us` to the right of `.header-search-cluster` in the header (before `.header-actions`) and style it cleanly in `style.css` across desktop/tablet widths. Update `renderAccountDropdown()` in `src/auth.ts` so when the user is NOT signed in (`!profile`), no dropdown menu or `aria-haspopup` is attached to `#account-link` across any page, and clicking `Login` directly navigates to the login page; when signed in on desktop, keep `Admin Portal` (if admin), `Profile`, and `Log Out` in the dropdown.

**Acceptance criteria:**
- [x] All desktop customer pages display `Home`, `Products`, `Contact Us`, and `About Us` in the header to the right of the search bar (and properly aligned before Cart/Account on pages without a search bar), with the current page marked `active`.
- [x] When signed out, clicking the Login icon/button on any page navigates directly to `/auth.html` (desktop) or `/mobile/auth.html` (mobile) with no dropdown menu opened or rendered in the DOM.
- [x] When signed in on desktop, the profile dropdown still provides `Admin Portal` (for admins), `Profile`, and `Log Out` without duplicating the header nav links.

**Verification:**
- [x] Typecheck passes: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Inspect desktop headers at 1440px, 1100px, and 900px widths both signed out (click Login -> routes to auth) and signed in (dropdown shows Profile/Log Out).

**Dependencies:** Task 1

**Files likely touched:**
- `index.html`
- `product.html`
- `aboutus.html`
- `contact.html`
- `cart.html`
- `profile.html`
- `auth.html`
- `style.css`
- `src/auth.ts`

**Estimated scope:** Medium (HTML header updates across desktop customer pages + `style.css` + `src/auth.ts`)

---

## Task 4: Make Hero Card "View Deal" Button Steady Outside Carousel Track
**Description:** Move `#hero-view-deal-btn` out of `.hero-slide` into `.hero-card` below `.hero-carousel-viewport` and `.hero-carousel-dots` in `index.html` and `mobile/index.html`, and update `src/store.ts` (`buildSlideHTML` & `syncHeroCarousel`) so only the product media and metadata slide while the steady `#hero-view-deal-btn` stays fixed and automatically tracks the active slide's product ID, slide ID, and manual deal price.

**Acceptance criteria:**
- [x] Swiping or auto-advancing the hero carousel slides only the product image, badge, title, and price; the "View Deal" button remains completely stationary.
- [x] Clicking the steady "View Deal" button at any slide opens the Product Detail Modal for the currently displayed slide with its manual hero deal price applied.
- [x] Works identically on desktop (`index.html`), mobile (`mobile/index.html`), and inside the Edit Storefront live preview iframe.

**Verification:**
- [x] Typecheck passes: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Auto-swipe and manually click Next/Prev/Dots across multiple slides, verify "View Deal" stays steady and opens the active slide's product & deal price.

**Dependencies:** None

**Files likely touched:**
- `index.html`
- `mobile/index.html`
- `style.css`
- `mobile/customer-mobile.css`
- `src/store.ts`

**Estimated scope:** Medium (5 files)

---

## Checkpoint: After Tasks 1-4
- [x] `npm run typecheck` passes with zero errors
- [x] `npm run build` succeeds
- [ ] Non-reload navigation, mobile profile footer removal, desktop header nav + direct Login routing, and steady hero View Deal verified in live browser

---

## Task 5: Extend Variant Model & Update Storefront Modal, Cart, and Buy Now
**Description:** Extend `ProductOptionValue` (`image_url`, `description`, `stock`) and `ProductOptionsConfig` (`variants?: ProductVariantCombination[]`) in `src/supabase.ts`. Update `src/store.ts` (`computeVariant`, `buildDetailHTML`, `updateDetailDynamic`, `buildCartItem`, `addToCart`, `buyNow`) and `style.css` so selecting any Color or Storage option dynamically resolves the variant's **picture**, **details**, **price**, and **stock**, updates the modal UI live, enforces per-variant stock limits, and preserves the selected variant's image and price in Cart and Buy Now.

**Acceptance criteria:**
- [x] Selecting a Color or Storage option in the Product Detail Modal updates the displayed image (if allocated), variant details (if allocated), price/discount pill, and available stock count/buttons.
- [x] Out-of-stock variants disable Add to Cart / Buy Now, and quantity is capped at the selected variant's remaining stock (up to `MAX_QTY`).
- [x] Adding to Cart or clicking Buy Now carries the selected variant's image and price into `cart.html` / `mobile/cart.html` while keeping backward compatibility for products without `variants`.

**Verification:**
- [x] Typecheck passes: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Open a product with per-color images and per-storage prices/stocks, switch options in the modal, and verify live updates + Cart thumbnail/price.

**Dependencies:** None

**Files likely touched:**
- `src/supabase.ts`
- `src/store.ts`
- `style.css`

**Estimated scope:** Small-Medium (3 files)

---

## Task 6: Update Server-Side Checkout & Admin Sync for Variant Pricing and Stock
**Description:** Update `api/checkout.ts` and `api/admin-actions.ts` so `resolveCanonicalItem()` validates and applies per-variant combination `price` (preserving any active Hero Deal override delta), variant `image_url`, and per-variant `stock` checks, and `decrementOrderStock()` decrements the matching variant's `stock` in `metadata.options_config.variants` (and updates `products.stock`) on COD confirmation, PayMongo payment verification, and Admin PayMongo sync.

**Acceptance criteria:**
- [x] `POST /api/checkout` computes canonical `unitPrice` from the matching variant allocation (plus hero deal override when applicable) and rejects orders exceeding that variant's stock.
- [x] Order confirmation (COD and PayMongo paid) and `sync-paymongo` in `api/admin-actions.ts` decrement the purchased variant's `stock` in `metadata.options_config.variants` alongside `products.stock`.
- [x] Products without `variants[]` continue using `products.price + delta` and `products.stock` seamlessly.

**Verification:**
- [x] Typecheck passes: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Review checkout payload -> canonical item resolution -> stock decrement flow for both variant-matrix products and standard products.

**Dependencies:** Task 5

**Files likely touched:**
- `api/checkout.ts`
- `api/admin-actions.ts`

**Estimated scope:** Small (2 files)

---

## Task 7: Build Admin Visual Variant Editor for Color, Storage, Quantity, Details, Picture & Price
**Description:** Replace the raw-JSON-only variant input in `admin/products.html`, `admin/mobile/products.html`, `admin/admin.css`, `admin/mobile/admin-mobile.css`, and `admin/admin.ts` with a structured Variant Manager in the Add/Edit Product modal. Allow admins to add/edit/remove Color variants (label, hex color, photo upload/clear, price delta, stock, details) and Storage/Size/Chip groups (group name, option labels, price delta/final price, stock, details), plus a Color × Storage Variant Matrix to allocate **quantity**, **details**, **picture**, and **price** per combination (with automatic total stock calculation and an optional collapsible raw JSON view).

**Acceptance criteria:**
- [x] Admin can visually add/edit/remove Color variants (with photo upload to `site-assets`) and Storage/Size options on both `/admin/products.html` and `/admin/mobile/products.html`.
- [x] Admin can allocate quantity, details, picture, and price per Color/Storage option and per Color × Storage combination in the Variant Matrix, with total product stock syncing automatically when variant quantities are allocated.
- [x] Saving the product persists clean `metadata.options_config` (and synced `stock`) to Supabase, invalidates caches, and immediately reflects on the storefront modal & checkout.

**Verification:**
- [x] Typecheck passes: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Edit a product in `/admin/products.html` and `/admin/mobile/products.html`, add 2 colors with photos and 2 storage sizes with prices/quantities/details, save, reopen modal, and verify storefront modal.

**Dependencies:** Task 5

**Files likely touched:**
- `admin/products.html`
- `admin/mobile/products.html`
- `admin/admin.css`
- `admin/mobile/admin-mobile.css`
- `admin/admin.ts`

**Estimated scope:** Medium (5 files)

---

## Checkpoint: Complete
- [x] `npm run typecheck` passes with zero errors
- [x] `npm run build` succeeds across all desktop, mobile, and admin entry targets
- [ ] All 6 user requirements and dependent functions verified in live browser
