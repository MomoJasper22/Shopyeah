# SHOPYEAH — Philippine Tech & Gadgets E-Commerce Platform

Full-stack e-commerce storefront and admin CMS built with **HTML5, CSS3, Vanilla TypeScript (Vite MPA)**, **Vercel Serverless Functions (`/api/*.ts`)**, **Supabase** (Auth, PostgreSQL + RLS, Storage), and **PayMongo Checkout Sessions**.

---

## Architecture Overview

- **Zero UI Frameworks:** Clean HTML5, CSS3 design tokens (`style.css`), and Vanilla TypeScript modules (`src/`, `admin/`).
- **Automatic Desktop & Mobile UI Detection (`src/auth.ts`):** Automatically detects desktop vs. mobile devices and viewport breakpoints on load and on resize/orientation changes, routing seamlessly between desktop pages and dedicated mobile views (with explicit `?view=desktop` and `?view=mobile` overrides for previewing).
- **Preserved Product Card & "Check" UI:** Every product card and the variant configuration modal (`Check` / `View Deal` with color swatches, memory/storage chips, price deltas, and quantity steppers) retain the original SHOPYEAH design.
- **Dedicated Mobile & Admin Portals:**
  - Customer Desktop (`/`): `index.html`, `product.html`, `cart.html`, `auth.html`, `profile.html`, `aboutus.html`, `contact.html`
  - Customer Mobile (`/mobile/`): `index.html`, `product.html`, `cart.html`, `auth.html`, `profile.html`, `aboutus.html`, `contact.html`, `customer-mobile.css`
  - Admin Desktop (`/admin/`):
    - `index.html` (**Dashboard**: overview metrics, Products CRUD, Orders & PayMongo sync)
    - `edit-page.html` (**Edit Storefront**: WordPress-style visual CMS for Home, About Us, and Contact Us pages with instant live preview)
    - `profile.html` (**Admin Profile**: administrator identity, avatar upload, and password security)
    - `admin.css`, `admin.ts`
  - Admin Mobile (`/admin/mobile/`): `index.html`, `edit-page.html`, `profile.html`, `admin-mobile.css`
- **Payments & Security (`/api/*.ts`):**
  - `api/checkout.ts`: Authenticates user JWT via Supabase, recomputes canonical product/variant prices, `SHOPYEAH100` promo discount, and `₱1,500` free shipping threshold server-side. Supports **Cash on Delivery (up to ₱5,000)** and **PayMongo Checkout Sessions** (`GCash`, `Maya`, `Card`) with server-side payment verification.
  - `api/admin-actions.ts`: Admin-only serverless endpoint for dashboard metrics, order status updates, and PayMongo payment sync.

---

## Setup Instructions

### 1. Environment Variables
Copy `.env.example` to `.env` (never commit `.env`) and configure the same keys in Vercel Project Settings:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` *(server-only)*
- `SUPABASE_JWKS_URL`
- `PAYMONGO_SECRET_KEY` *(server-only)*
- `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY`

### 2. Supabase Database & Auth Setup
1. Open your Supabase project's **SQL Editor** and run [`supabase_schema.sql`](supabase_schema.sql) to create tables (`profiles`, `products`, `landing_page_content`, `orders`, `order_items`), RLS policies, `site-assets` Storage bucket, the 25-product catalog seed, and Storefront CMS defaults (Home, About Us, Contact Us).
2. Disable email verification in **Supabase Dashboard → Authentication → Providers → Email → Confirm email = OFF** so newly registered users are logged in immediately.
3. No demo users are seeded. To create your first administrator, register an account via `/auth.html` and promote it in SQL Editor:
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'your-admin@example.com';
   ```

### 3. Local Development & Build
```bash
npm install
npm run typecheck
npm run build
```
For full-stack local testing including `/api/*.ts` serverless endpoints, run `npx vercel dev`.

---

## Team Contributors

- **Kate Alliet**
- **Angel Lohr Mallorca**
- **Mary Joy Equibal**
- **Momo, Jasper E.**
- **Flores, Dewi Sri**

© 2026 **SHOPYEAH Philippines**. All rights reserved.
