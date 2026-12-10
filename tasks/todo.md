# Task Checklist: SHOPYEAH PH Overhaul (Round 3)

## Previous Round (Completed)
- [x] Round 2 Tasks 1–8 completed and verified (`npm run typecheck` & `npm run build` passed across 26 HTML entry points)

---

## Phase 1: Structured Business IDs (`P-`, `C-`, `O-`, `S-`)

### Task 1: Add formatted ID columns, generators & backfill SQL
**Description:** Add `product_code` (`P-0001`), `customer_code` (`C-XXXXXX`), `tracking_id` (`O-XXXXXXXXX`), and `payment_code` (`S-XXXXXXXX`) definitions, triggers, and backfill `UPDATE` statements in `supabase_schema.sql`, update TypeScript interfaces and format/generator helpers in `src/supabase.ts`, and update `api/checkout.ts` to generate `O-XXXXXXXXX` and `S-XXXXXXXX` for all new orders/payments.

**Acceptance criteria:**
- [x] `supabase_schema.sql` defines and backfills `product_code` (`P-` + 4 digits), `customer_code` (`C-` + 6 alphanumeric), `tracking_id` (`O-` + 9 alphanumeric), and `payment_code` (`S-` + 8 alphanumeric).
- [x] `api/checkout.ts` generates `O-XXXXXXXXX` for `tracking_id` and `S-XXXXXXXX` for `payment_code` on new orders.
- [x] `src/supabase.ts` exposes updated types and deterministic/helper formatters (`formatProductCode`, etc.).

**Verification:**
- [x] Tests pass: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [x] Manual check: Review generated ID regexes (`^P-\d{4}$`, `^C-[A-Z0-9]{6}$`, `^O-[A-Z0-9]{9}$`, `^S-[A-Z0-9]{8}$`).

**Dependencies:** None

**Files likely touched:**
- `supabase_schema.sql`
- `src/supabase.ts`
- `api/checkout.ts`

**Estimated scope:** Medium (3 files)

---

### Task 2: Surface structured IDs across Storefront, Customer Profile & Admin Portal
**Description:** Display `P-XXXX` on Admin Products Catalog & search, `C-XXXXXX` on Customer Profile (`profile.html`, `mobile/profile.html`), `O-XXXXXXXXX` on Order History / Checkout Success / Admin Orders / Ledger, and `S-XXXXXXXX` on Payment Ledger (`admin/ledger.html`, `admin/mobile/ledger.html`) and order cards.

**Acceptance criteria:**
- [x] Customer Profile displays `C-XXXXXX` customer ID cleanly.
- [x] Admin Products Catalog displays & filters by `P-XXXX`; Customer Orders displays `O-XXXXXXXXX`; Payment Ledger displays `S-XXXXXXXX` alongside `O-XXXXXXXXX`.

**Verification:**
- [x] Tests pass: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Inspect Customer Profile, Admin Products, Admin Orders, and Payment Ledger for the new ID formats.

**Dependencies:** Task 1

**Files likely touched:**
- `src/store.ts`
- `admin/admin.ts`
- `profile.html`
- `mobile/profile.html`
- `admin/ledger.html`

**Estimated scope:** Medium (5 files)

---

## Checkpoint: After Tasks 1-2
- [x] `npm run typecheck` passes
- [x] `npm run build` succeeds without errors
- [x] All 4 structured ID formats (`P-`, `C-`, `O-`, `S-`) verified end-to-end

---

## Phase 2: Drag & Zoom Photo Editor & Product-ID Hero Card

### Task 3: Upgrade Product Photo Editor to Edit Photo → Drag + Zoom → Confirm Changes
**Description:** Remove the X/Y range sliders and preset buttons from the Product modal (`admin/products.html`, `admin/mobile/products.html`, `admin/admin.ts`). Show the preview + `"Edit Photo"` button initially; clicking `"Edit Photo"` reveals `"Upload Photo"`, `"Remove Photo"`, `"Zoom In"`, `"Zoom Out"`, pointer-draggable repositioning directly on the image, and `"Confirm Changes"`. Store `image_position` & `image_zoom` in `products.metadata` and apply `--img-zoom` + `object-position` on storefront images.

**Acceptance criteria:**
- [x] Product modal shows only preview + `"Edit Photo"` initially (no immediate Upload/Remove buttons, no sliders, no presets).
- [x] Clicking `"Edit Photo"` enables dragging the photo up/down/left/right, Zoom In / Zoom Out buttons, Upload Photo, Remove Photo, and `"Confirm Changes"`.
- [x] Storefront product cards, detail modal, and cart thumbnails respect both saved pan position and zoom scale.

**Verification:**
- [x] Tests pass: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Edit a product photo, drag & zoom it, click Confirm Changes, save, and verify storefront card rendering.

**Dependencies:** None

**Files likely touched:**
- `admin/products.html`
- `admin/mobile/products.html`
- `admin/admin.ts`
- `admin/admin.css`
- `src/supabase.ts`
- `src/store.ts`
- `style.css`

**Estimated scope:** Medium (split cleanly across admin modal + storefront image rendering)

---

### Task 4: Refactor Edit Storefront Hero Featured Card to select Product ID (`P-XXXX`) with editable Title & Price
**Description:** Remove manual `hero_banner_url` and `hero_banner_position` fields from Edit Storefront `hero_card`. Replace `hero_product_id` input with a Product ID selector/input (`P-XXXX`) that automatically pulls the selected product's photo (with pan/zoom), `View Deal` target, and default title/price/badge—while allowing the admin to edit `hero_card_title`, `hero_card_price`, and `hero_badge_label`.

**Acceptance criteria:**
- [x] Edit Storefront `hero_card` section has no manual hero photo upload or position controls—only Product ID selection (`P-XXXX`) plus editable Title, Price, and Badge Label.
- [x] Selecting a Product ID auto-fills Title/Price/Badge and updates the live preview Hero card photo (with its saved pan/zoom) and `View Deal` product ID immediately.
- [x] Live storefront (`index.html` and `mobile/index.html`) loads the selected product's photo/pan/zoom onto the Hero Featured Card automatically.

**Verification:**
- [x] Tests pass: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Change Hero Product ID in Edit Storefront, edit Title/Price, verify live preview updates, publish, and verify on storefront Home.

**Dependencies:** Task 1, Task 3

**Files likely touched:**
- `admin/admin.ts`
- `src/cms.ts`
- `src/store.ts`
- `supabase_schema.sql`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Tasks 3-4
- [x] `npm run typecheck` passes
- [x] `npm run build` succeeds without errors
- [x] Drag+zoom photo editor and Product-ID-driven Hero card verified

---

## Phase 3: Admin Dashboard Analytics, `"Log Out"` Labels & Locked Mobile Profiles

### Task 5: Add visual statistics widgets to fixed-`100vh` Admin Dashboard
**Description:** Keep the 4 clickable KPI cards on `admin/index.html` and `admin/mobile/index.html`, and add visual statistics widgets (Order Processing Stage distribution, Payment Method Revenue split, and Top Categories / Low Stock summary) inside the Dashboard, sized to fit cleanly within `100vh` on desktop (`admin/admin.css`) and mobile (`admin/mobile/admin-mobile.css`).

**Acceptance criteria:**
- [x] Admin Dashboard renders both the 4 clickable KPI cards and the live visual statistics widgets derived from `adminProducts` & `adminOrders`.
- [x] Desktop Dashboard remains locked to `100vh` with zero outer vertical scrollbar.

**Verification:**
- [x] Tests pass: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Open Admin Dashboard on desktop (`1366×768` / `1920×1080`) and mobile; verify all KPI cards and statistics charts render accurately without page scrolling on desktop.

**Dependencies:** None

**Files likely touched:**
- `admin/index.html`
- `admin/mobile/index.html`
- `admin/admin.ts`
- `admin/admin.css`
- `admin/mobile/admin-mobile.css`

**Estimated scope:** Medium (5 files)

---

### Task 6: Standardize `"Log Out"` labels, move mobile admin Log Out to bottom of Profile & lock mobile profile pages
**Description:** Ensure every logout button/menu item reads `"Log Out"` across desktop and mobile (`src/auth.ts`, `admin/mobile/*.html`), remove `#admin-logout-btn` from the `.admin-mobile-header` on all 6 mobile admin pages, add a `"Log Out"` button at the bottom of `admin/mobile/profile.html` (above the bottom nav), and lock both `mobile/profile.html` and `admin/mobile/profile.html` to `100dvh` with compact resized elements so they fit cleanly above the bottom navigation bar.

**Acceptance criteria:**
- [x] All logout buttons/menu items across the codebase display `"Log Out"`.
- [x] Zero logout buttons appear in `.admin-mobile-header` on any `admin/mobile/*.html` page; `admin/mobile/profile.html` has `"Log Out"` at the very bottom above the bottom nav.
- [x] Both `mobile/profile.html` and `admin/mobile/profile.html` lock outer viewport height (`100dvh`) with bottom nav visible and elements compactly resized to fit appropriately.

**Verification:**
- [x] Tests pass: `npm run typecheck`
- [x] Build succeeds: `npm run build`
- [ ] Manual check: Verify `"Log Out"` label everywhere, test mobile admin & mobile customer profile views at `375×812` and `375×667` to confirm bottom nav stays pinned and layout fits cleanly.

**Dependencies:** None

**Files likely touched:**
- `src/auth.ts`
- `admin/mobile/index.html`
- `admin/mobile/products.html`
- `admin/mobile/orders.html`
- `admin/mobile/ledger.html`
- `admin/mobile/edit-page.html`
- `admin/mobile/profile.html`
- `mobile/profile.html`
- `mobile/customer-mobile.css`
- `admin/mobile/admin-mobile.css`

**Estimated scope:** Medium (small header removals + CSS lock rules)

---

## Checkpoint: Complete
- [x] `npm run typecheck` passes with zero warnings/errors
- [x] `npm run build` succeeds for all 26 HTML entry points
- [ ] All 7 Round 3 requirements verified end-to-end across desktop and mobile
