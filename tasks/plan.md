# Implementation Plan: SHOPYEAH PH Overhaul (Round 3)

## Overview
This phase upgrades the SHOPYEAH PH storefront and Admin Portal across six cohesive areas: structured human-readable IDs (`P-XXXX`, `C-XXXXXX`, `O-XXXXXXXXX`, `S-XXXXXXXX`) across database, APIs, and UI; an interactive drag-and-zoom product photo editor gated behind `Edit Photo` / `Confirm Changes`; a Product-ID-driven Hero Featured Card in Edit Storefront (with editable title/price); visual analytics widgets on the fixed-`100vh` Admin Dashboard; standardized `"Log Out"` button labels everywhere; and locked-viewport mobile customer/admin profile pages with mobile admin `Log Out` moved from the header to the bottom of the mobile admin profile page.

## Architecture Decisions
- **Structured Business IDs Alongside Relational Keys (`supabase_schema.sql`, `src/supabase.ts`, `api/checkout.ts`)**:
  - Keep internal PostgreSQL primary/foreign keys (`products.id` integer, `profiles.id` uuid, `orders.id` uuid) intact so auth, RLS, and joins remain rock-solid, while adding/enforcing structured display codes:
    - **Products:** `product_code` (`P-0001`, 4-digit zero-padded sequence derived from `id` via trigger/backfill, e.g., `P-${String(id).padStart(4, '0')}`).
    - **Customers:** `customer_code` (`C-XXXXXX`, `C-` + 6 uppercase alphanumeric chars on `public.profiles`, generated in `handle_new_user()` and backfilled for existing profiles).
    - **Orders:** `orders.tracking_id` (`O-XXXXXXXXX`, `O-` + 9 uppercase alphanumeric chars generated in `api/checkout.ts` and backfilled for legacy `#SY-*` rows if desired).
    - **Payments:** `orders.payment_code` (`S-XXXXXXXX`, `S-` + 8 uppercase alphanumeric chars generated in `api/checkout.ts` and backfilled for existing orders).
- **Drag-to-Pan & Zoom Product Photo Editor (`admin/products.html`, `admin/mobile/products.html`, `admin/admin.ts`, `src/store.ts`)**:
  - Initially, the modal shows only the square photo preview (or grey shimmer placeholder) and an **Edit Photo** button.
  - Clicking **Edit Photo** reveals: `Upload Photo`, `Remove Photo`, `Zoom In (+)`, `Zoom Out (−)`, pointer-draggable preview canvas (mouse & touch drag up/down/left/right clamping pan offset within frame bounds), and `Confirm Changes` (which commits the staged URL/position/zoom to the form and collapses back to the clean view).
  - Persist `image_position` (`"${x}% ${y}%"`) and `image_zoom` (numeric scale `1`–`2.5`) in `products.metadata`, applying `object-position` and `transform: scale(zoom)` on storefront product cards, detail modal, cart thumbnails, and hero card.
- **Product-ID-Driven Hero Featured Card (`admin/admin.ts`, `src/cms.ts`, `src/store.ts`, `supabase_schema.sql`)**:
  - In Edit Storefront (`hero_card` section), remove `hero_banner_url` and `hero_banner_position` manual inputs.
  - `hero_product_id` becomes a Product ID selector/input (`P-XXXX` / product picker) that automatically loads the selected product's uploaded photo (with its `image_position` & `image_zoom`) and `View Deal` target, and auto-populates `hero_card_title`, `hero_card_price`, and `hero_badge_label`—while keeping `hero_card_title` and `hero_card_price` (and badge) editable by the admin.
- **Admin Dashboard Analytics (`admin/index.html`, `admin/mobile/index.html`, `admin/admin.ts`, `admin/admin.css`)**:
  - Keep the 4 clickable KPI cards (`Total Products`, `Total Orders`, `Confirmed Revenue`, `Processing Orders`) and add compact visual analytics widgets below them inside the fixed `100vh` desktop grid: Order Fulfillment Breakdown (Processing / Shipped / Delivered / Cancelled progress bars), Payment Method Revenue Split (`COD` vs `Online Payment`), and Inventory Health / Category Distribution.
- **Locked Mobile Profile Pages & Unified `"Log Out"` (`mobile/profile.html`, `admin/mobile/profile.html`, `admin/mobile/*.html`, `src/auth.ts`)**:
  - Rename every `"Sign Out"` / `"Log out"` button or menu item to `"Log Out"`.
  - Remove `#admin-logout-btn` from `.admin-mobile-header` on all 6 `admin/mobile/*.html` pages and place it at the very bottom of `admin/mobile/profile.html` above the persistent bottom navigation bar.
  - Lock `mobile/profile.html` and `admin/mobile/profile.html` to `100dvh` (`overflow: hidden` outer page, compact resized header/avatar/tabs/form cards, internal scroll only inside tab content if a list like Order History exceeds card height) while keeping the bottom navigation bar fixed at the bottom.

## Task List

### Phase 1: Structured Business IDs (`P-`, `C-`, `O-`, `S-`)
- [ ] Task 1: Add formatted ID columns, generators & backfill SQL (`supabase_schema.sql`, `src/supabase.ts`, `api/checkout.ts`)
- [ ] Task 2: Surface `P-XXXX`, `C-XXXXXX`, `O-XXXXXXXXX`, `S-XXXXXXXX` across storefront, customer profile & admin tables (`src/store.ts`, `admin/admin.ts`, `profile.html`, `mobile/profile.html`, `admin/orders.html`, `admin/ledger.html`)

### Checkpoint: Phase 1 Verification
- [ ] Verify `npm run typecheck` and `npm run build` pass
- [ ] Confirm all ID formats (`P-0001`, `C-XXXXXX`, `O-XXXXXXXXX`, `S-XXXXXXXX`) render consistently and checkout generates `O-` / `S-` IDs

### Phase 2: Drag & Zoom Photo Editor & Product-ID Hero Card
- [ ] Task 3: Replace product photo sliders/presets with Edit Photo → Drag-to-Pan + Zoom In/Out → Confirm Changes (`admin/products.html`, `admin/mobile/products.html`, `admin/admin.ts`, `admin/admin.css`, `src/supabase.ts`, `src/store.ts`, `style.css`)
- [ ] Task 4: Refactor Edit Storefront Hero Featured Card to select Product ID (`P-XXXX`) with editable title/price (`admin/admin.ts`, `src/cms.ts`, `src/store.ts`, `supabase_schema.sql`)

### Checkpoint: Phase 2 Verification
- [ ] Verify `npm run typecheck` and `npm run build` pass
- [ ] Confirm drag + zoom + Edit Photo/Confirm Changes flow and Product-ID Hero card auto-photo + editable title/price work cleanly

### Phase 3: Admin Dashboard Analytics, `"Log Out"` Standardization & Locked Mobile Profiles
- [ ] Task 5: Add visual statistics widgets to fixed-`100vh` Admin Dashboard (`admin/index.html`, `admin/mobile/index.html`, `admin/admin.ts`, `admin/admin.css`, `admin/mobile/admin-mobile.css`)
- [ ] Task 6: Standardize `"Log Out"` labels, move mobile admin Log Out to bottom of Profile, and lock mobile Customer & Admin profile pages (`src/auth.ts`, `admin/mobile/*.html`, `mobile/profile.html`, `mobile/customer-mobile.css`, `admin/mobile/admin-mobile.css`)

### Checkpoint: Complete
- [ ] `npm run typecheck` passes with zero errors
- [ ] `npm run build` succeeds across all 26 HTML entry points
- [ ] All 7 Round 3 requirements verified end-to-end across desktop and mobile

## Risks and Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| Legacy orders in Supabase still have `#SY-XXXXXX` tracking IDs or null `payment_code` | Medium | Include safe backfill `UPDATE` statements in `supabase_schema.sql` and graceful fallback formatting in `admin.ts` / `store.ts` when `payment_code` is null before migration runs. |
| CSS `transform: scale(zoom)` on product images conflicting with `.product-card:hover .product-image { transform: scale(1.05); }` | Medium | Apply base zoom via CSS custom property `--img-zoom` (`transform: scale(var(--img-zoom, 1))`) and multiply on hover (`scale(calc(var(--img-zoom, 1) * 1.04))`). |
| Locking `mobile/profile.html` and `admin/mobile/profile.html` to `100dvh` on short mobile screens (e.g., 667px) | High | Keep outer `body` locked to `100dvh` (`overflow: hidden`) above `.mobile-bottom-nav`, resize padding/headers/inputs compactly, and give the active tab panel / inner scroll box `flex: 1; min-height: 0; overflow-y: auto` so nothing ever clips on small phones. |
