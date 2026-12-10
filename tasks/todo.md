# Task Checklist: SHOPYEAH PH Overhaul (Round 2)

## Phase 1: Storefront Header, Seamless Carousel & Mobile Alignment

### Task 1: Scope header search bar to Home & Products and merge Sort + Category into header "Filter"
**Description:** Remove `#header-search-form` from non-catalog/non-home desktop pages (`cart.html`, `profile.html`, `aboutus.html`, `contact.html`), remove the `.catalog-toolbar` box (`Sort by:` + `Category:`) from `product.html`, and place a unified `"Filter"` dropdown/popover (containing both Sort by and Category options) on the left side of the header search bar on `index.html` and `product.html`.

**Acceptance criteria:**
- [ ] Only `index.html` and `product.html` (and mobile equivalents in Task 3) include the header search bar + Filter control; `cart.html`, `profile.html`, `aboutus.html`, and `contact.html` do not render `#header-search-form`.
- [ ] `product.html` no longer renders `.catalog-toolbar`; Filter sits on the left side of `#header-search-input` in the header.
- [ ] Selecting Sort or Category in Filter filters live on `product.html`, and navigates to `product.html?category=...&sort=...` from `index.html`.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Verify Search + Filter appear only on Home and Products, Filter merges Sort + Category on the left of Search, and filtering works from both Home and Products.

**Dependencies:** None

**Files likely touched:**
- `index.html`
- `product.html`
- `cart.html`
- `profile.html`
- `aboutus.html`
- `contact.html`
- `style.css`
- `src/store.ts`

**Estimated scope:** Medium (HTML headers + `style.css` + `src/store.ts`)

---

### Task 2: Seamless continuous announcement carousel persisted across page transitions
**Description:** Fix `.announcement-bar` marquee CSS so items repeat seamlessly with zero jump/gap (`padding-left: 0`, dual `.announcement-group` tracks), and synchronize `animation-delay` in `src/cms.ts` (and `admin/admin.ts` preview) using a wall-clock modulo offset so the carousel never restarts when navigating between pages.

**Acceptance criteria:**
- [ ] Marquee loops seamlessly with no blank gap or snap at loop boundaries.
- [ ] Navigating between storefront pages preserves the continuous scroll position without restarting from the right edge.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Watch announcement bar while navigating `index.html` → `product.html` → `aboutus.html` and confirm continuous scroll without restart.

**Dependencies:** None

**Files likely touched:**
- `style.css`
- `src/cms.ts`
- `admin/admin.ts`

**Estimated scope:** Small (3 files)

---

### Task 3: Remove mobile hamburger icon & align mobile UI with desktop design
**Description:** Remove `#hamburger-btn` and `#mobile-nav` from all `mobile/*.html` pages, remove `.catalog-toolbar` and `#product-count-meta` from `mobile/product.html`, and render the unified Filter + Search header bar on `mobile/index.html` and `mobile/product.html` styled cleanly in `mobile/customer-mobile.css`.

**Acceptance criteria:**
- [ ] No hamburger icon or `.mobile-nav` drawer exists on `mobile/index.html`, `mobile/product.html`, `mobile/aboutus.html`, or `mobile/contact.html`.
- [ ] `mobile/index.html` and `mobile/product.html` feature the merged Filter + Search header bar matching desktop behavior; `mobile/cart.html`, `mobile/profile.html`, `mobile/aboutus.html`, `mobile/contact.html`, and `mobile/auth.html` have no search bar.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Inspect mobile views at `375px` width; confirm no hamburger button, Filter + Search works on Mobile Home & Products, and bottom nav + profile dropdown handle navigation.

**Dependencies:** Task 1

**Files likely touched:**
- `mobile/index.html`
- `mobile/product.html`
- `mobile/aboutus.html`
- `mobile/contact.html`
- `mobile/customer-mobile.css`
- `src/auth.ts`

**Estimated scope:** Medium (6 files)

---

## Checkpoint: After Tasks 1-3
- [ ] `npm run typecheck` passes
- [ ] `npm run build` succeeds without errors
- [ ] Storefront header search/filter scoping, seamless marquee, and hamburger-free mobile alignment verified

---

## Phase 2: Upload-Only Photos & Image Position Controls

### Task 4: Delete product photos and remove all Image URL inputs (upload-only media)
**Description:** Remove all `"Image URL"` text inputs from Product Add/Edit, Admin Profile Avatar, and Edit Storefront CMS image fields so admins must upload an actual image file (or remove the photo), and add `UPDATE public.products SET image_url = '';` in `supabase_schema.sql` to clear all existing product photos.

**Acceptance criteria:**
- [ ] No visible `"Image URL"` input exists in the Product modal, Admin Profile form, or Edit Storefront CMS editor.
- [ ] Admins can upload an actual photo file (to Supabase `site-assets`) or click Remove Photo to clear it back to the animated grey placeholder.
- [ ] `supabase_schema.sql` clears all existing `public.products.image_url` values.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Open Product Add/Edit, Admin Profile, and Edit Storefront; confirm only file upload + preview + remove controls appear.

**Dependencies:** None

**Files likely touched:**
- `supabase_schema.sql`
- `admin/admin.ts`
- `admin/profile.html`
- `admin/mobile/profile.html`
- `admin/products.html` (or `admin/index.html` prior to Task 6)
- `admin/mobile/products.html`

**Estimated scope:** Medium (5+ files; coordinate cleanly with Task 6)

---

### Task 5: Add image position (`object-position`) controls to Edit Product & Edit Storefront
**Description:** Add focal-point positioning controls (X% and Y% sliders + quick focal presets with a live cropped preview) to both the Edit Product modal (`metadata.image_position`) and Edit Storefront image fields (`hero_banner_position`), and apply `object-position` across product cards, detail modal, cart thumbnails, and hero card on desktop & mobile storefronts.

**Acceptance criteria:**
- [ ] Edit Product modal lets admin adjust X/Y image position (`0%`–`100%`) with live preview and saves `metadata.image_position`.
- [ ] Edit Storefront includes `hero_banner_position` X/Y controls that patch the live preview iframe immediately and persist to `landing_page_content`.
- [ ] Storefront product cards, detail modal, cart thumbnails, and hero card render images with the saved `object-position`.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Adjust image position in Edit Product & Edit Storefront, verify live cropped preview updates, save, and inspect storefront rendering.

**Dependencies:** Task 4

**Files likely touched:**
- `src/supabase.ts`
- `src/store.ts`
- `src/cms.ts`
- `admin/admin.ts`
- `admin/admin.css`
- `supabase_schema.sql`

**Estimated scope:** Medium (6 files)

---

## Checkpoint: After Tasks 4-5
- [ ] `npm run typecheck` passes
- [ ] `npm run build` succeeds cleanly
- [ ] Upload-only media and image position controls verified

---

## Phase 3: Admin Sidebar Pages, Payment Ledger & Fixed Admin Profile

### Task 6: Make Admin Dashboard statistics-only with clickable cards & move Products Catalog to sidebar
**Description:** Create `admin/products.html` and `admin/mobile/products.html` for Products CRUD (removing `#1`, `#2`, etc. product IDs from product rows), strip the Products table/modal out of `admin/index.html` and `admin/mobile/index.html` so Dashboard displays only the 4 clickable statistic cards (`Total Products` → `products.html`, `Total Orders` → `orders.html`, `Confirmed Revenue` → `ledger.html`, `Processing Orders` → `orders.html?status=processing`), and add `Products Catalog` to the sidebar & mobile nav.

**Acceptance criteria:**
- [ ] `admin/index.html` and `admin/mobile/index.html` display only the 4 clickable statistics cards (zero product tables/modals).
- [ ] `admin/products.html` and `admin/mobile/products.html` host the Products Catalog CRUD + upload-only/position modal, and `#<id>` labels are removed from product rows.
- [ ] Clicking each Dashboard stat card routes to its corresponding target page (`products.html`, `orders.html`, `ledger.html`, `orders.html?status=processing`).

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Click all 4 Dashboard stat cards and verify each navigates to the right page; test Products CRUD on `admin/products.html`.

**Dependencies:** Task 4, Task 5

**Files likely touched:**
- `admin/index.html`
- `admin/products.html` (new)
- `admin/mobile/index.html`
- `admin/mobile/products.html` (new)
- `admin/admin.ts`
- `admin/admin.css`
- `vite.config.ts`
- `src/auth.ts`

**Estimated scope:** Medium (split across dashboard + new products page)

---

### Task 7: Update Customer Orders (stage filter, remove PayMongo/Sync) & create Payment Ledger page
**Description:** Update `admin/orders.html` and `admin/mobile/orders.html` to remove the `PayMongo` column and `Sync PayMongo` buttons, add a processing-stage filter (`All Stages`, `Processing`, `Shipped`, `Delivered`, `Cancelled`) supporting `?status=processing`, and create `admin/ledger.html` and `admin/mobile/ledger.html` (linked from sidebar, mobile nav, and Dashboard `Confirmed Revenue`) showing revenue totals, payment methods, payment status, PayMongo references, and `Sync PayMongo`.

**Acceptance criteria:**
- [ ] `admin/orders.html` and `admin/mobile/orders.html` have no PayMongo column or Sync PayMongo buttons, and filter cleanly by processing stage (honoring `?status=`).
- [ ] `admin/ledger.html` and `admin/mobile/ledger.html` are added to all admin sidebars/navs, `vite.config.ts`, and `src/auth.ts`, displaying confirmed revenue summary, payment records, payment filters, and `Sync PayMongo`.
- [ ] All Admin desktop pages (`index.html`, `products.html`, `orders.html`, `ledger.html`, `edit-page.html`, `profile.html`) share the updated 6-link sidebar (`Dashboard`, `Products Catalog`, `Customer Orders`, `Payment Ledger`, `Edit Storefront`, `View Live Store`) + clickable bottom profile chip + Log Out.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Test stage filtering on Customer Orders, verify PayMongo is gone from Customer Orders, and verify Payment Ledger totals, filters, and PayMongo sync.

**Dependencies:** Task 6

**Files likely touched:**
- `admin/orders.html`
- `admin/ledger.html` (new)
- `admin/mobile/orders.html`
- `admin/mobile/ledger.html` (new)
- `admin/edit-page.html`
- `admin/profile.html`
- `admin/mobile/edit-page.html`
- `admin/mobile/profile.html`
- `admin/admin.ts`
- `vite.config.ts`
- `src/auth.ts`

**Estimated scope:** Medium (HTML nav consistency + ledger rendering in `admin.ts`)

---

### Task 8: Make Admin Profile fixed-viewport (`100vh`) without scrolling & finalize Mobile Admin nav
**Description:** Add `admin-fixed-page` to `admin/profile.html` and resize/grid the Identity Banner, Personal Information, Account Summary, and subtle Security & Password disclosure in `admin/admin.css` so desktop `admin/profile.html` fits within `100vh` with zero page scrolling; polish `admin/mobile/admin-mobile.css` 5-item bottom nav (`Dashboard`, `Products`, `Orders`, `Ledger`, `CMS`).

**Acceptance criteria:**
- [ ] Desktop `admin/profile.html` (`> 900px`) fits within `100vh` (`document.documentElement.scrollHeight <= window.innerHeight`) with elements cleanly resized.
- [ ] Mobile admin bottom nav displays all 5 admin routes cleanly without wrapping or clipping.

**Verification:**
- [ ] Tests pass: `npm run typecheck`
- [ ] Build succeeds: `npm run build`
- [ ] Manual check: Open `admin/profile.html` at `1366×768` and `1920×1080` and confirm no outer vertical scrollbar is needed; check mobile admin bottom nav at `375px`.

**Dependencies:** Task 7

**Files likely touched:**
- `admin/profile.html`
- `admin/admin.css`
- `admin/mobile/admin-mobile.css`

**Estimated scope:** Small (3 files)

---

## Checkpoint: Complete
- [ ] `npm run typecheck` passes with zero warnings/errors
- [ ] `npm run build` succeeds for all HTML entry points
- [ ] All 8 requirements verified end-to-end across desktop and mobile
