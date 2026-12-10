# Implementation Plan: SHOPYEAH PH Storefront, Checkout, Caching & Admin UI Overhaul

## Overview
This plan delivers 16 coordinated improvements across the SHOPYEAH Philippines storefront (desktop and mobile), Admin Portal (desktop and mobile), Checkout/PayMongo API, and Supabase schema. Key themes include: client-side Stale-While-Revalidate (SWR) caching and synchronous auth hydration to eliminate loading flashes across page navigations; a streamlined desktop header with centered search, cart badge (shown when count ≥ 1), and a unified profile dropdown containing navigation (`Home`, `Products`, `About Us`, `Contact Us`) and account actions; simplified 2-option Checkout (`COD` and `Online Payment` via PayMongo); grey animated shimmer placeholders replacing all stock photo URLs (with SQL `UPDATE` cleanup for existing DB rows); a continuous marquee announcement carousel with Admin speed controls; and a fixed-viewport (`100vh`) Admin UI adhering to the 60-30-10 color rule with Customer Orders moved to its own sidebar route.

## Architecture Decisions
- **SWR Client Caching (`src/cache.ts`)**: Because SHOPYEAH is a multi-page Vite app (`*.html`), full page navigations clear JS heap memory. We will store versioned JSON payloads with TTLs in `sessionStorage` (catalog, CMS content, orders, admin stats) and `localStorage` (lightweight logged-in profile summary so `#account-label` renders immediately without flashing `"Login"`). Every view renders cached data immediately, then revalidates against Supabase in the background and patches the DOM only on changes. Mutations (checkout, profile save, admin product/order/CMS edits) explicitly invalidate relevant cache keys.
- **Unified Desktop Header & Profile Dropdown (`src/auth.ts`, `style.css`, desktop HTMLs)**:
  - On desktop storefront pages, remove the inline `<nav><ul class="nav-links">` bar (`Home`, `Products`, `About Us`, `Contact`) and place the catalog search box centrally in `.header-container` between the brand logo and `.header-actions`.
  - Clicking the header profile/account button opens an accessible dropdown menu:
    - **Customer (logged in):** `Home`, `Products`, `Profile Settings`, `Contact Us`, `About Us`, `Log out`.
    - **Admin (logged in):** `Admin Portal`, `Home`, `Products`, `Profile Settings`, `Contact Us`, `About Us`, `Log out`.
    - **Guest (logged out):** `Home`, `Products`, `About Us`, `Contact Us`, `Sign In / Register`.
  - Cart count badge (`.cart-badge`) is visible only when `count >= 1` (hidden when `0`) on both the desktop header Cart button and the mobile bottom-nav Cart link. Mobile top headers remove `.cart-btn` completely.
- **PayMongo All-Online Payment Gateway (`api/checkout.ts`)**: Frontend checkout offers strictly two options: `cod` (capped at ₱5,000) and `online` (PayMongo). On the server, when `paymentMethod === 'online'`, omitting `payment_method_types` in the PayMongo Checkout Session request instructs PayMongo to present all online payment channels enabled on the merchant's PayMongo account (Card, GCash, Maya, GrabPay, QRPh, BillEase, DOB, etc.)—excluding COD. `orders.payment_method` check constraint retains `'gcash' | 'maya' | 'card'` alongside `'cod' | 'online'` for backward compatibility with historical rows.
- **Fixed-Viewport Admin Desktop Layout (`admin/*.html`, `admin/admin.css`)**: On desktop (`> 900px`), Dashboard, Customer Orders, and Edit Storefront lock `.admin-shell` and `.admin-main` to `100vh` (`overflow: hidden`) with compact headers/stats and `flex: 1; min-height: 0; overflow-y: auto` inside the table/CMS container so the outer page never scrolls.
  - **Sidebar & Logout**: `Customer Orders` moves to `/admin/orders.html` (`admin/mobile/orders.html` on mobile). `Admin Profile` is removed from `.admin-nav`, and the bottom sidebar `.admin-user-chip` becomes a clickable link to `/admin/profile.html` above the sidebar footer `Log Out` button. All `[data-admin-logout]` buttons inside the `admin/profile.html` and `admin/mobile/profile.html` page bodies are removed, while the mobile admin top-header Sign Out button remains accessible.
- **60-30-10 Admin Color Rule (`admin/admin.css`)**:
  - **60% Neutral Base**: `#f8fafc` workspace canvas and `#ffffff` card/table surfaces.
  - **30% Secondary Structure**: `#0f172a` / `#1e293b` dark slate sidebar & preview bar, plus `#eef2f7` / `#e2e8f0` structural headers and borders.
  - **10% Accent**: `#1e56cf` brand primary for active sidebar indicator, primary CTA buttons, and key highlights.
- **Grey Animated Photo Placeholders (`supabase_schema.sql`, `style.css`, `src/store.ts`)**: Remove all hardcoded Unsplash URLs from `supabase_schema.sql` seed data, HTML templates, CMS defaults, and TS fallbacks, and include idempotent `UPDATE` statements in `supabase_schema.sql` to clear existing `images.unsplash.com` URLs in `public.products` and `public.landing_page_content`. Any missing or failed image renders a `.media-placeholder` grey box with a smooth shimmer loading animation until an actual photo is uploaded.
- **Continuous Announcement Carousel (`src/cms.ts`, `style.css`, `admin/admin.ts`)**: The top `.announcement-bar` renders a continuous horizontal marquee ticker controlled by `promo_speed` (seconds per loop, adjustable via `-` / `+` stepper and numeric input in Admin Edit Storefront with live iframe preview).

## Task List

### Phase 1: Caching, Instant Auth Hydration & Header UX
- [ ] Task 1: Build shared SWR cache helper & instant account hydration (`src/cache.ts`, `src/supabase.ts`, `src/auth.ts`, `src/cms.ts`, `vercel.json`)
- [ ] Task 2: Implement header account dropdown (with Home/Products/Profile/Contact/About/Logout + Guest menu) & remove profile page logout buttons (`src/auth.ts`, `src/store.ts`, `admin/admin.ts`, `style.css`, desktop/mobile HTML files)
- [ ] Task 3: Show cart count badge when count ≥ 1 & remove mobile header cart button (`style.css`, `mobile/customer-mobile.css`, `src/auth.ts`, `mobile/*.html`)
- [ ] Task 4: Move desktop search bar to header, convert categories to dropdown & remove product count label (`index.html`, `product.html`, `cart.html`, `profile.html`, `aboutus.html`, `contact.html`, `style.css`, `src/store.ts`)

### Checkpoint: Phase 1 Verification
- [ ] Verify `npm run typecheck` and `npm run build` pass
- [ ] Confirm logged-in header never flashes "Login", dropdown routes & logout work, cart badges appear only when ≥ 1, mobile header has no cart button, desktop header search & category dropdown work

### Phase 2: Storefront Visuals, Carousel, Profile Security & Two-Option Checkout
- [ ] Task 5: Replace stock/JSON photo links with grey animated placeholders & add SQL UPDATE cleanup (`supabase_schema.sql`, `src/supabase.ts`, `src/store.ts`, `admin/admin.ts`, `admin/index.html`, `admin/mobile/index.html`, `index.html`, `mobile/index.html`, `style.css`, `admin/admin.css`)
- [ ] Task 6: Convert announcement bar to continuous horizontal marquee carousel with CMS speed control (`style.css`, `mobile/customer-mobile.css`, `src/cms.ts`, `admin/admin.ts`, `supabase_schema.sql`)
- [ ] Task 7: Add Confirm New Password field to Customer Profile (`profile.html`, `mobile/profile.html`, `src/store.ts`)
- [ ] Task 8: Simplify checkout to COD + Online Payment (all PayMongo methods) (`supabase_schema.sql`, `src/supabase.ts`, `api/checkout.ts`, `src/store.ts`)

### Checkpoint: Phase 2 Verification
- [ ] Verify `npm run typecheck` and `npm run build` pass
- [ ] Verify grey animated placeholders, continuous marquee carousel + speed control, customer confirm-password validation, and 2-option PayMongo checkout

### Phase 3: Admin Portal Restructure, 60-30-10 Theme & Fixed-Viewport Pages
- [ ] Task 9: Move Customer Orders to dedicated Admin sidebar page & wire clickable sidebar footer profile (`admin/orders.html`, `admin/mobile/orders.html`, `admin/index.html`, `admin/edit-page.html`, `admin/profile.html`, `admin/mobile/*.html`, `vite.config.ts`, `src/auth.ts`, `admin/admin.ts`)
- [ ] Task 10: Apply 60-30-10 design rule & fixed `100vh` layout to Admin UI (`admin/admin.css`, `admin/mobile/admin-mobile.css`, `admin/index.html`, `admin/orders.html`, `admin/edit-page.html`)
- [ ] Task 11: Make Security & Password subtle on Admin Profile (`admin/profile.html`, `admin/mobile/profile.html`, `admin/admin.css`)

### Checkpoint: Complete
- [ ] `npm run typecheck` passes with zero errors
- [ ] `npm run build` succeeds cleanly across all HTML entry points
- [ ] End-to-end check of desktop + mobile storefront, checkout, profile, and all admin pages

## Risks and Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| Stale cache showing outdated product stock, prices, or order status after mutations | Medium | Use short TTL (2–5 min) with immediate background revalidation, plus explicit cache invalidation on checkout, profile update, and admin CRUD/CMS publish. |
| PayMongo account may have specific online methods disabled in test/live mode | Medium | Omit `payment_method_types` when creating `online` Checkout Sessions so PayMongo automatically presents every active online method on the merchant's dashboard without 400 errors. |
| Running `supabase_schema.sql` clears seeded Unsplash URLs on existing DB rows | Low | Explicitly requested by user; scope `UPDATE` statements with `WHERE image_url LIKE 'https://images.unsplash.com%'` (and `hero_banner_url` matching Unsplash) so custom uploaded `site-assets` URLs are preserved. |
| Fixed `100vh` admin layout clipping content on smaller laptop screens (e.g., 768px height) | High | Use `height: 100vh` with `flex: 1; min-height: 0` and internal `overflow-y: auto` on table/editor containers, compact padding, and responsive fallback below `900px` width. |
| Moving `Home` and `Products` into the profile dropdown could hide navigation for logged-out guests | Medium | Provide a Guest menu in `#account-link` (`Home`, `Products`, `About Us`, `Contact Us`, `Sign In / Register`) so guests can navigate freely from the header too. |
