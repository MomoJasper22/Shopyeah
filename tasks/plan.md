# Implementation Plan: Navigation UX, Live Sync, Steady Hero Deal CTA & Per-Variant Product Allocation

## Overview
This plan covers six interconnected enhancements across the customer desktop/mobile storefronts, authentication/CMS sync, admin product editor, and server-side checkout API:
1. **No-Reload Page Hydration & Navigation Sync:** Eliminate stale data and redundant reload loops across desktop and mobile navigation by persisting explicit device-view overrides per tab, re-rendering storefront grids/carousels when background SWR fetches finish, and syncing `pageshow` (`bfcache`) and cross-tab `storage` updates.
2. **Remove Footer on Mobile Customer Profile/Account Pages:** Remove `<footer class="site-footer">` from `/mobile/profile.html` (keeping `/mobile/auth.html` footer-free and preserving footers on desktop and all other mobile pages).
3. **Desktop Customer Header Navigation & Direct Login Routing:** Transfer `Home`, `Products`, `Contact Us`, and `About Us` onto the desktop header to the right of the search bar across desktop customer pages, and remove the dropdown menu from the `#account-link` button whenever the user is not signed in so clicking `Login` routes directly to the login page.
4. **Steady "View Deal" Button on Hero Featured Card:** Keep `#hero-view-deal-btn` stationary below the sliding hero carousel viewport and dynamically sync its target product and manual deal price as slides change.
5. **Per-Variant Quantity, Details, Picture & Price Allocation:** Add structured support for per-color and per-storage (and Color × Storage combination) stock quantity, details, picture upload, and price across the Admin Product Editor (desktop & mobile), Storefront Product Detail modal, Cart/Buy Now, and server-side Checkout/Admin stock APIs.

## Architecture Decisions
- **SWR Re-render & `bfcache` Sync:** Keep fast `sessionStorage` SWR caches for instant first paint, but emit `shopyeah:products-updated` whenever `fetchProducts()` background revalidation returns changed rows so Home, Carousel, and Catalog re-render automatically without requiring a page reload. Add `pageshow` (`e.persisted`) and `storage` listeners for cart badge, account UI, and CMS sync. Store explicit `?view=desktop`/`?view=mobile` choices in `sessionStorage` only for top-level windows (`window.self === window.top`) so admin iframe previews never interfere.
- **Desktop Header Layout & Auth Dropdown Cleanup:** Use `<nav class="header-nav"><ul class="nav-links">...</ul></nav>` between `.header-search-cluster` and `.header-actions` on desktop customer pages. When `!profile` in `src/auth.ts`, clean up `#account-dropdown` and let clicking `#account-link` navigate natively to `getAuthPageUrl()`. When signed in on desktop, keep only account actions (`Admin Portal`, `Profile`, `Log Out`) inside `#account-dropdown` while mobile keeps full links since mobile lacks the desktop `.header-nav`.
- **Steady Hero CTA Sync:** Move `#hero-view-deal-btn` out of `.hero-slide` into `.hero-card` below `.hero-carousel-dots`. `syncHeroCarousel()` updates `#hero-view-deal-btn` (`data-open-product`, `data-hero-slide-id`, `data-hero-deal-price`) on initialization and on every slide transition (`goToTrack`).
- **Backward-Compatible Variant Allocations (`metadata.options_config`):** Extend `ProductOptionValue` with optional `image_url`, `description`, `stock` and `ProductOptionsConfig` with optional `variants: ProductVariantCombination[]` (`key`, `options`, `price`, `stock`, `image_url`, `description`). Existing seeded products without `variants` continue to work via `basePrice + deltas` and top-level `stock`/`image_url`/`description`. When `variants` are defined, both `src/store.ts` and `api/checkout.ts` resolve exact combination price, image, details, and stock, and decrement matching variant stock in `api/checkout.ts` and `api/admin-actions.ts`.

## Dependency Graph
```text
Task 1 (No-Reload SWR/bfcache/View Sync)             [Independent]
Task 2 (Remove Mobile Customer Profile Footer)       [Independent]
Task 3 (Desktop Header Nav + Direct Login Routing)   [Depends on Task 1 auth/view helpers]
Task 4 (Steady Hero View Deal Button)                [Independent]

Task 5 (Variant Schema Types & Storefront Variant Modal/Cart)
  ├── Task 6 (Checkout & Admin Stock API Variant Support) [Depends on Task 5]
  └── Task 7 (Admin Visual Variant Editor: Color/Storage/Qty/Details/Photo/Price) [Depends on Task 5]
```

## Task List

### Phase 1: Navigation, Header, Mobile Profile & Hero CTA
- [ ] Task 1: Eliminate Stale Reloads Across Desktop and Mobile Pages
- [ ] Task 2: Remove Footer from Mobile Customer Profile Page
- [ ] Task 3: Transfer Desktop Header Nav Links & Remove Unauthenticated Login Dropdown
- [ ] Task 4: Make Hero Card "View Deal" Button Steady Outside Carousel Track

### Checkpoint: Phase 1 Verification
- [ ] `npm run typecheck` and `npm run build` pass cleanly
- [ ] All desktop and mobile customer headers, login routing, steady View Deal button, and non-reload hydration verified

### Phase 2: Per-Variant Allocation (Color & Storage) End-to-End
- [ ] Task 5: Extend Variant Model & Update Storefront Modal, Cart, and Buy Now
- [ ] Task 6: Update Server-Side Checkout & Admin Sync for Variant Pricing and Stock
- [ ] Task 7: Build Admin Visual Variant Editor for Color, Storage, Quantity, Details, Picture & Price

### Checkpoint: Complete
- [ ] `npm run typecheck` and `npm run build` pass with zero errors across all modules and HTML targets
- [ ] All 6 user requirements and dependent functions verified end-to-end

## Risks and Mitigations
| Risk | Impact | Mitigation |
|------|--------|------------|
| Admin iframe preview (`?view=desktop` / `?view=mobile`) accidentally saves view override to `sessionStorage` | High | Only read/write device view override in `sessionStorage` when `window.self === window.top` |
| Desktop header crowding when search bar + 4 nav links + Cart + Profile sit in one row | Medium | Use `flex: 1; min-width: 0` on `.header-search-cluster`, `white-space: nowrap` on `.nav-links a`, and responsive spacing/hamburger breakpoint below `960px` |
| Rapid carousel swipes desync steady `#hero-view-deal-btn` from visible slide | Medium | Centralize `syncSteadyDealButton(realIdx)` inside `goToTrack()` and initial render so DOM state always matches the active slide index |
| Variant stock out of sync between `products.stock` and `options_config.variants[].stock` | High | Admin modal auto-sums variant stocks into `products.stock` when variant stocks exist; `api/checkout.ts` and `api/admin-actions.ts` decrement both the matched variant stock and `products.stock` |

## Open Questions
- None — all requirements map cleanly onto existing Supabase tables (`products.metadata` jsonb, `order_items.variant_label`), frontend controllers, and API endpoints.
