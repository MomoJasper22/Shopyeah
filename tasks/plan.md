# Implementation Plan: SHOPYEAH PH Navigation, Upload-Only Media, Image Positioning & Admin Architecture Overhaul

## Overview
This plan refactors the storefront header/filter UX, makes the announcement marquee truly continuous across page transitions, removes all product photos and `"Image URL"` inputs in favor of mandatory file uploads with adjustable focal-point positioning, restructures the Admin Portal so the Dashboard displays only clickable statistics routing to dedicated sidebar pages (`Products Catalog`, `Customer Orders` with stage filtering and no PayMongo column, and a new `Payment Ledger` page), makes Admin Profile fixed-viewport (`100vh`), and removes the mobile hamburger icon while aligning mobile UI with the desktop design.

## Architecture Decisions
- **Unified Header Filter + Search (`index.html`, `product.html`, `mobile/index.html`, `mobile/product.html`, `src/store.ts`)**:
  - Header search appears **only** on Home (`index.html`, `mobile/index.html`) and Products (`product.html`, `mobile/product.html`). It is removed from `cart.html`, `profile.html`, `aboutus.html`, and `contact.html` (and mobile equivalents).
  - The standalone `.catalog-toolbar` box on `product.html` and `mobile/product.html` is removed. Instead, a compact **Filter** button with a popover/dropdown containing both `Sort by` and `Category` sits directly on the left side of the search input in the header.
  - On Products pages, Filter + Search updates the grid live. On Home pages, changing Filter or submitting Search navigates to `product.html?category=...&sort=...&search=...`.
- **Cross-Page Continuous Announcement Marquee (`style.css`, `src/cms.ts`)**:
  - `.announcement-track` removes `padding-left: 100%` and renders two identical `.announcement-group` blocks so `translateX(0)` → `translateX(-50%)` loops seamlessly without blank gaps.
  - On every page load, `src/cms.ts` computes a synchronized negative `animation-delay` (`-((Date.now() % (speedSec * 1000)) / 1000)s`) from the wall-clock epoch so navigating across pages never resets the marquee position.
- **Upload-Only Media & Focal Position Controls (`supabase_schema.sql`, `src/supabase.ts`, `admin/admin.ts`, `src/store.ts`, `src/cms.ts`)**:
  - Remove all `"Image URL"` text inputs from Product Add/Edit, Admin Profile Avatar, and Edit Storefront CMS image fields; users upload real image files to Supabase Storage (`site-assets`) or clear the photo to revert to the animated grey shimmer placeholder.
  - Clear all existing `public.products.image_url` rows in `supabase_schema.sql` (`UPDATE public.products SET image_url = '';`).
  - Store product focal position in `products.metadata.image_position` (e.g. `"50% 50%"`) and storefront hero focal position in `landing_page_content` (`hero_banner_position`). Provide live X% / Y% range sliders + quick preset buttons with an interactive cropped preview box in both Edit Product and Edit Storefront, applying `object-position` on all storefront `<img>` elements.
- **Admin Portal Information Architecture (`admin/*.html`, `admin/mobile/*.html`, `admin/admin.ts`, `admin/admin.css`)**:
  - **Dashboard (`admin/index.html`, `admin/mobile/index.html`)**: Contains **only** the 4 overview statistic cards, each acting as a clickable link:
    - `Total Products` → `/admin/products.html`
    - `Total Orders` → `/admin/orders.html`
    - `Confirmed Revenue` → `/admin/ledger.html`
    - `Processing Orders` → `/admin/orders.html?status=processing`
  - **Products Catalog (`admin/products.html`, `admin/mobile/products.html`)**: Dedicated sidebar page for products CRUD; removes `#1`, `#2`, etc. product ID labels from rows.
  - **Customer Orders (`admin/orders.html`, `admin/mobile/orders.html`)**: Dedicated sidebar page with an order processing-stage filter (`All Stages`, `Processing`, `Shipped`, `Delivered`, `Cancelled`) honoring `?status=`, with the `PayMongo` column and `Sync PayMongo` buttons completely removed.
  - **Payment Ledger (`admin/ledger.html`, `admin/mobile/ledger.html`)**: Dedicated sidebar page showing Confirmed Revenue totals, payment method (`COD` / `Online Payment`), payment status (`paid`, `pending`, `unpaid`, `failed`), PayMongo checkout reference, and `Sync PayMongo` button, plus payment status/method filters.
  - **Admin Profile (`admin/profile.html`)**: Locked to `100vh` (`admin-fixed-page`) on desktop (`> 900px`) with compact 2-column sizing so no vertical scrolling is needed.
- **Mobile UI Design Alignment (`mobile/*.html`, `mobile/customer-mobile.css`, `admin/mobile/*.html`)**:
  - Remove `#hamburger-btn` and `#mobile-nav` from all `mobile/*.html` headers (navigation lives in the persistent `.mobile-bottom-nav` and the `#account-link` dropdown).
  - Update `mobile/index.html` and `mobile/product.html` headers/sub-bars to match the desktop Filter + Search layout, without `.catalog-toolbar` or `#product-count-meta`.

## Task List

### Phase 1: Storefront Header, Seamless Carousel & Mobile Alignment
- [ ] Task 1: Scope header search bar to Home & Products and merge Sort + Category into a header "Filter" control (`index.html`, `product.html`, `cart.html`, `profile.html`, `aboutus.html`, `contact.html`, `style.css`, `src/store.ts`)
- [ ] Task 2: Make announcement carousel loop seamlessly without restarting across page transitions (`style.css`, `src/cms.ts`, `admin/admin.ts`)
- [ ] Task 3: Remove mobile hamburger icon and align mobile customer UI with desktop Filter + Search design (`mobile/index.html`, `mobile/product.html`, `mobile/aboutus.html`, `mobile/contact.html`, `mobile/customer-mobile.css`, `src/auth.ts`)

### Checkpoint: Phase 1 Verification
- [ ] Verify `npm run typecheck` and `npm run build` pass
- [ ] Confirm search/filter appears only on Home & Products, Filter sits left of Search, announcement loop continues seamlessly across pages, and mobile header has no hamburger icon

### Phase 2: Upload-Only Photos & Image Position Controls
- [ ] Task 4: Delete product photos and remove all Image URL inputs (upload-only media) (`supabase_schema.sql`, `admin/admin.ts`, `admin/profile.html`, `admin/mobile/profile.html`, `admin/products.html`, `admin/mobile/products.html`)
- [ ] Task 5: Add image position (`object-position` X/Y) controls to Edit Product & Edit Storefront (`src/supabase.ts`, `src/store.ts`, `src/cms.ts`, `admin/admin.ts`, `admin/admin.css`, `supabase_schema.sql`)

### Checkpoint: Phase 2 Verification
- [ ] Verify `npm run typecheck` and `npm run build` pass
- [ ] Confirm no Image URL text inputs exist anywhere, product/hero images upload cleanly, and position sliders crop/align previews & storefront cards accurately

### Phase 3: Admin Sidebar Pages, Payment Ledger & Fixed Admin Profile
- [ ] Task 6: Make Admin Dashboard statistics-only with clickable cards & move Products Catalog to sidebar (`admin/index.html`, `admin/products.html`, `admin/mobile/index.html`, `admin/mobile/products.html`, `admin/admin.ts`, `admin/admin.css`, `vite.config.ts`, `src/auth.ts`)
- [ ] Task 7: Add stage filter & remove PayMongo from Customer Orders, and create Payment Ledger page (`admin/orders.html`, `admin/ledger.html`, `admin/mobile/orders.html`, `admin/mobile/ledger.html`, `admin/edit-page.html`, `admin/profile.html`, `admin/mobile/edit-page.html`, `admin/mobile/profile.html`, `admin/admin.ts`, `vite.config.ts`, `src/auth.ts`)
- [ ] Task 8: Make Admin Profile fixed-viewport (`100vh`) without scrolling & align mobile admin nav (`admin/profile.html`, `admin/admin.css`, `admin/mobile/admin-mobile.css`)

### Checkpoint: Complete
- [ ] `npm run typecheck` passes with zero errors
- [ ] `npm run build` succeeds cleanly across all HTML entry points
- [ ] All 8 new requirements verified end-to-end across desktop and mobile

## Risks and Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| Clearing all `public.products.image_url` rows removes existing product images on run | Expected | Explicitly requested by user ("delete all the photos of the product"); animated grey placeholders keep cards visually clean until real photos are uploaded. |
| Mobile header width too narrow for Brand + Filter + Search + Account pill on 360px screens | Medium | Keep top mobile header row clean (Brand + Account pill) and place the unified Filter + Search bar as a compact integrated header bar row directly beneath it on `mobile/index.html` and `mobile/product.html`. |
| Fixed `100vh` Admin Profile (`admin/profile.html`) overflowing when Security & Password `<details>` is opened | Medium | Use compact grid layout (`Personal Information` + `Account Summary` side-by-side) with tight spacing and allow internal scroll on `.admin-profile-stack` only if the user expands Security & Password on short screens (`768px`). |
| Circular/missing links across 6 Admin HTML files (Dashboard, Products, Orders, Ledger, Edit Storefront, Profile) | Medium | Update all desktop and mobile admin navbars consistently and register every new HTML entry in both `vite.config.ts` and `src/auth.ts`. |

## Open Questions
- None — all ambiguities were clarified and confirmed prior to planning.
