# SHOPYEAH Philippines — E-Commerce Storefront & Visual CMS

SHOPYEAH is a Vanilla TypeScript e-commerce storefront for Filipino tech consumers, powered by **Supabase** (PostgreSQL, Auth, Storage), **PayMongo** Checkout Sessions (GCash, Maya, Cards), and **Vercel** Serverless Functions.

## Architecture & Directory Structure

- `app/` — Customer storefront (`/app/index.html`, `/app/store.html`, `/app/auth.html`, `/app/profile.html`), CSS (`app/styles/main.css`), and Vanilla TypeScript modules (`app/ts/*`).
- `admin/` — Isolated Admin portal (`/admin/index.html`, `/admin/edit-page.html`, `/admin/profile.html`), styles (`admin/styles/admin.css`), and RBAC/CRUD/Visual CMS scripts (`admin/ts/*`).
- `api/` — Vercel Serverless Functions (`create-checkout.ts`, `paymongo-webhook.ts`, `admin-actions.ts`) plus internal server utilities (`api/_lib/*`).
- `supabase/schema.sql` — PostgreSQL schema, RLS policies, `site-assets` Storage bucket, and initial 35-item gadget catalog.
- `public/` — Static public assets (`favicon.ico`).

## Local Development

```bash
npm install
cp .env.example .env
# Fill in your Supabase and PayMongo credentials in .env
npm run dev
```

## Build & Typecheck

```bash
npm run typecheck   # tsc --noEmit
npm run build       # tsc --noEmit && vite build
```

## Vercel Deployment Checklist

1. **Apply Database Schema:** Execute `supabase/schema.sql` in the **Supabase Dashboard → SQL Editor**.
2. **Disable Email Confirmation:** In **Supabase Dashboard → Authentication → Providers → Email**, disable **Confirm email** for immediate signup login.
3. **Set Vercel Environment Variables:** Add the following variables in **Vercel Project Settings → Environment Variables** (never commit secret keys to Git):
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SECRET_KEY`
   - `SUPABASE_JWKS_URL`
   - `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY`
   - `PAYMONGO_SECRET_KEY`
   - `PAYMONGO_WEBHOOK_SECRET` *(optional, recommended once webhook URL is registered)*
4. **Provision Initial Admin:** Sign up once via `/app/auth.html` and run:
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'admin@shopyah.com';
   ```
