-- ============================================================================
-- SHOPYEAH Philippines — Supabase PostgreSQL Schema, RLS, Storage & Catalog
-- Follows Supabase Postgres Best Practices (types, indexes, cached RLS, least privilege)
-- Note: Zero demo users or passwords are included in this file.
-- ============================================================================

create extension if not exists pgcrypto;

-- Non-API-exposed schema for internal SECURITY DEFINER helpers and triggers
create schema if not exists private;

-- ----------------------------------------------------------------------------
-- 1. Profiles Table (Linked to auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  phone text not null default '',
  avatar_url text,
  role text not null default 'customer',
  default_address jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('admin', 'customer'));
  end if;
end $$;

create index if not exists profiles_role_idx on public.profiles (role);

-- ----------------------------------------------------------------------------
-- 2. Private Helper & Trigger Functions
-- ----------------------------------------------------------------------------
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, phone, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    'customer'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function private.prevent_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role is distinct from old.role then
    if current_user not in ('postgres', 'supabase_admin', 'service_role')
       and coalesce((select auth.role()), '') <> 'service_role'
       and not (select private.is_admin()) then
      raise exception 'Only administrators may modify user roles';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

drop trigger if exists profiles_prevent_role_escalation on public.profiles;
create trigger profiles_prevent_role_escalation
  before update on public.profiles
  for each row execute function private.prevent_role_escalation();

-- ----------------------------------------------------------------------------
-- 3. Site Content Table (Dynamic Landing Page CMS & Store Settings)
-- ----------------------------------------------------------------------------
create table if not exists public.site_content (
  key text primary key,
  section_label text not null,
  content jsonb not null default '{}'::jsonb,
  is_visible boolean not null default true,
  sort_order integer not null default 0,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists site_content_updated_by_idx on public.site_content (updated_by);

drop trigger if exists site_content_set_updated_at on public.site_content;
create trigger site_content_set_updated_at
  before update on public.site_content
  for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Products Table
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text not null default '',
  category text not null default 'Accessories',
  price numeric(12,2) not null,
  original_price numeric(12,2),
  badge text,
  image_url text,
  stock integer not null default 25,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'products_price_non_negative'
      and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_price_non_negative check (price >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'products_original_price_non_negative'
      and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_original_price_non_negative check (original_price is null or original_price >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'products_stock_non_negative'
      and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_stock_non_negative check (stock >= 0);
  end if;
end $$;

create index if not exists products_active_category_idx
  on public.products (category, created_at desc)
  where is_active = true;

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row execute function private.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Orders & Order Items Tables
-- ----------------------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text unique not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  customer_name text not null,
  customer_phone text not null,
  shipping_address text not null,
  payment_method text not null default 'paymongo',
  promo_code text,
  discount_amount numeric(12,2) not null default 0,
  shipping_fee numeric(12,2) not null default 0,
  total_amount numeric(12,2) not null,
  paymongo_checkout_id text unique,
  paymongo_payment_id text,
  payment_status text not null default 'pending',
  fulfillment_status text not null default 'processing',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_amounts_non_negative'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_amounts_non_negative check (
        discount_amount >= 0 and shipping_fee >= 0 and total_amount >= 0
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_payment_status_check'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_payment_status_check check (payment_status in ('pending', 'paid', 'failed'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_fulfillment_status_check'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_fulfillment_status_check check (
        fulfillment_status in ('processing', 'shipped', 'delivered', 'cancelled')
      );
  end if;
end $$;

create index if not exists orders_user_id_created_idx
  on public.orders (user_id, created_at desc);

create index if not exists orders_pending_created_idx
  on public.orders (created_at desc)
  where payment_status = 'pending';

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function private.set_updated_at();

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  unit_price numeric(12,2) not null,
  quantity integer not null,
  line_total numeric(12,2) not null,
  image_url text
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'order_items_positive_values'
      and conrelid = 'public.order_items'::regclass
  ) then
    alter table public.order_items
      add constraint order_items_positive_values check (
        unit_price >= 0 and quantity > 0 and line_total >= 0
      );
  end if;
end $$;

create index if not exists order_items_order_id_idx on public.order_items (order_id);
create index if not exists order_items_product_id_idx on public.order_items (product_id);

-- ----------------------------------------------------------------------------
-- 6. Row Level Security (RLS) Policies
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.site_content enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- Profiles
drop policy if exists profiles_select_own_or_admin on public.profiles;
create policy profiles_select_own_or_admin on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists profiles_update_own_or_admin on public.profiles;
create policy profiles_update_own_or_admin on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

-- Site Content
drop policy if exists site_content_public_select on public.site_content;
create policy site_content_public_select on public.site_content
  for select to anon, authenticated
  using (true);

drop policy if exists site_content_admin_insert on public.site_content;
create policy site_content_admin_insert on public.site_content
  for insert to authenticated
  with check ((select private.is_admin()));

drop policy if exists site_content_admin_update on public.site_content;
create policy site_content_admin_update on public.site_content
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists site_content_admin_delete on public.site_content;
create policy site_content_admin_delete on public.site_content
  for delete to authenticated
  using ((select private.is_admin()));

-- Products (separate anon vs authenticated SELECT so anon never evaluates private.is_admin())
drop policy if exists products_anon_select on public.products;
create policy products_anon_select on public.products
  for select to anon
  using (is_active = true);

drop policy if exists products_authenticated_select on public.products;
create policy products_authenticated_select on public.products
  for select to authenticated
  using (is_active = true or (select private.is_admin()));

drop policy if exists products_admin_insert on public.products;
create policy products_admin_insert on public.products
  for insert to authenticated
  with check ((select private.is_admin()));

drop policy if exists products_admin_update on public.products;
create policy products_admin_update on public.products
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists products_admin_delete on public.products;
create policy products_admin_delete on public.products
  for delete to authenticated
  using ((select private.is_admin()));

-- Orders
drop policy if exists orders_select_own_or_admin on public.orders;
create policy orders_select_own_or_admin on public.orders
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists orders_insert_own on public.orders;
create policy orders_insert_own on public.orders
  for insert to authenticated
  with check (user_id = (select auth.uid()) and payment_status = 'pending');

drop policy if exists orders_admin_update on public.orders;
create policy orders_admin_update on public.orders
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists orders_admin_delete on public.orders;
create policy orders_admin_delete on public.orders
  for delete to authenticated
  using ((select private.is_admin()));

-- Order Items
drop policy if exists order_items_select_own_or_admin on public.order_items;
create policy order_items_select_own_or_admin on public.order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and (o.user_id = (select auth.uid()) or (select private.is_admin()))
    )
  );

drop policy if exists order_items_insert_own on public.order_items;
create policy order_items_insert_own on public.order_items
  for insert to authenticated
  with check (
    exists (
      select 1 from public.orders o
      where o.id = order_id
        and o.user_id = (select auth.uid())
    )
  );

drop policy if exists order_items_admin_update on public.order_items;
create policy order_items_admin_update on public.order_items
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists order_items_admin_delete on public.order_items;
create policy order_items_admin_delete on public.order_items
  for delete to authenticated
  using ((select private.is_admin()));

-- ----------------------------------------------------------------------------
-- 7. Supabase Storage Bucket (`site-assets`) & Policies
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('site-assets', 'site-assets', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists site_assets_public_read on storage.objects;
create policy site_assets_public_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'site-assets');

drop policy if exists site_assets_admin_insert on storage.objects;
create policy site_assets_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site-assets' and (select private.is_admin()));

drop policy if exists site_assets_admin_update on storage.objects;
create policy site_assets_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'site-assets' and (select private.is_admin()))
  with check (bucket_id = 'site-assets' and (select private.is_admin()));

drop policy if exists site_assets_admin_delete on storage.objects;
create policy site_assets_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'site-assets' and (select private.is_admin()));

-- ----------------------------------------------------------------------------
-- 8. Product Catalog Import (25 Legacy Gadgets + 10 Additional PH Tech Items)
-- ----------------------------------------------------------------------------
insert into public.products (slug, name, description, category, price, original_price, badge, image_url, stock, is_active)
values
  -- Original 25 items from products.json
  ('apple-iphone-15-pro-max-256gb', 'Apple iPhone 15 Pro Max (256GB)', 'Aerospace-grade titanium design with A17 Pro chip, 48MP main camera system with 5x telephoto optical zoom, and Action button.', 'Smartphones', 74990.00, 84990.00, 'Best Seller', 'https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=600&q=80', 25, true),
  ('samsung-galaxy-s24-ultra-512gb', 'Samsung Galaxy S24 Ultra 5G (512GB)', 'Galaxy AI-powered flagship featuring Titanium frame, 200MP camera with Quad Telephoto, Snapdragon 8 Gen 3 for Galaxy, and built-in S-Pen.', 'Smartphones', 79990.00, 89990.00, 'Flash Deal', 'https://images.unsplash.com/photo-1610945415295-d9bbf067e59c?auto=format&fit=crop&w=600&q=80', 20, true),
  ('poco-x6-pro-5g-512gb', 'POCO X6 Pro 5G (12GB + 512GB)', 'Flagship MediaTek Dimensity 8300-Ultra processor, 120Hz CrystalRes Flow AMOLED display, 64MP OIS triple camera, and 67W turbo charging.', 'Smartphones', 17999.00, 20999.00, 'Hot Deal', 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=600&q=80', 40, true),
  ('xiaomi-redmi-note-13-pro-plus-5g', 'Xiaomi Redmi Note 13 Pro+ 5G', '200MP ultra-clear camera with OIS, 1.5K 120Hz curved AMOLED display, IP68 water and dust resistance, and 120W HyperCharge.', 'Smartphones', 21999.00, 24999.00, 'Popular', 'https://images.unsplash.com/photo-1511707171634-5f897ff02560?auto=format&fit=crop&w=600&q=80', 35, true),
  ('apple-macbook-air-m2-256gb', 'Apple MacBook Air 13.6" M2 Chip (256GB)', 'Strikingly thin design with blazing-fast Apple M2 chip, 13.6-inch Liquid Retina display, 1080p FaceTime HD camera, and up to 18 hours battery life.', 'Laptops', 54990.00, 64990.00, 'Best Seller', 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=600&q=80', 18, true),
  ('asus-tuf-gaming-a15-rtx4060', 'ASUS TUF Gaming A15 (RTX 4060, Ryzen 7)', 'Military-grade durability with NVIDIA GeForce RTX 4060 GPU, AMD Ryzen 7 7735HS, 144Hz FHD IPS display, and 16GB DDR5 memory.', 'Laptops', 59995.00, 67995.00, 'Hot Deal', 'https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=600&q=80', 15, true),
  ('acer-nitro-v-15-rtx4050', 'Acer Nitro V 15 Gaming Laptop (RTX 4050)', '13th Gen Intel Core i5-13420H with RTX 4050 6GB GDDR6, 15.6-inch 144Hz display, dual fan cooling, and Thunderbolt 4 connectivity.', 'Laptops', 45999.00, 52999.00, 'Flash Deal', 'https://images.unsplash.com/photo-1588872657578-7efd1f1555ed?auto=format&fit=crop&w=600&q=80', 22, true),
  ('lenovo-ideapad-slim-3-i5', 'Lenovo IdeaPad Slim 3 15.6" (Intel Core i5)', 'Lightweight student and office laptop powered by 13th Gen Intel Core i5, 16GB RAM, 512GB NVMe SSD, and Rapid Charge Boost.', 'Laptops', 32995.00, 37995.00, 'Essential', 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=600&q=80', 30, true),
  ('apple-airpods-pro-2nd-gen-usbc', 'Apple AirPods Pro (2nd Gen) with USB-C', 'Next-level active noise cancellation with Adaptive Audio, Transparency mode, Personalized Spatial Audio, and USB-C MagSafe charging case.', 'Audio', 13490.00, 14990.00, 'Best Seller', 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=600&q=80', 45, true),
  ('sony-wh-1000xm5-anc-headphones', 'Sony WH-1000XM5 Wireless ANC Headphones', 'Industry-leading noise cancellation with Auto NC Optimizer, 8 microphones, 30-hour battery life, and crystal clear hands-free calling.', 'Audio', 18999.00, 21999.00, 'Hot Deal', 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=600&q=80', 25, true),
  ('marshall-emberton-ii-speaker', 'Marshall Emberton II Portable Bluetooth Speaker', 'Iconic vintage Marshall design with 360° True Stereophonic sound, 30+ hours of portable playtime, and IP67 dust and water resistance.', 'Audio', 9490.00, 10990.00, 'Popular', 'https://images.unsplash.com/photo-1545454675-3531b543be5d?auto=format&fit=crop&w=600&q=80', 30, true),
  ('jbl-flip-6-waterproof-speaker', 'JBL Flip 6 Waterproof Portable Bluetooth Speaker', 'Bold JBL Original Pro Sound with 2-way speaker system, racetrack-shaped woofer, IP67 waterproof and dustproof, and 12 hours playtime.', 'Audio', 6499.00, 7499.00, 'Best Seller', 'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=600&q=80', 50, true),
  ('apple-ipad-10th-gen-64gb', 'Apple iPad 10th Gen 10.9" Wi-Fi (64GB)', 'All-screen design with 10.9-inch Liquid Retina display, A14 Bionic chip, landscape 12MP Ultra Wide front camera, and USB-C connectivity.', 'Tablets', 22990.00, 25990.00, 'Best Seller', 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=600&q=80', 28, true),
  ('xiaomi-pad-6-256gb', 'Xiaomi Pad 6 (8GB + 256GB)', '11-inch 144Hz WQHD+ eye-care display powered by Snapdragon 870, quad stereo speakers with Dolby Atmos, and massive 8840mAh battery.', 'Tablets', 16999.00, 19999.00, 'Flash Deal', 'https://images.unsplash.com/photo-1561154464-82e9adf32764?auto=format&fit=crop&w=600&q=80', 32, true),
  ('samsung-galaxy-tab-s9-fe-128gb', 'Samsung Galaxy Tab S9 FE 10.9" (128GB with S-Pen)', 'Crisp 90Hz display with included water-resistant IP68 S-Pen, Exynos 1380 processor, dual AKG speakers, and Samsung DeX productivity.', 'Tablets', 24990.00, 29990.00, 'Sale', 'https://images.unsplash.com/photo-1589739900243-4b52cd9b104e?auto=format&fit=crop&w=600&q=80', 20, true),
  ('apple-watch-series-9-41mm', 'Apple Watch Series 9 GPS 41mm', 'Powerful S9 SiP chip featuring magical Double Tap gesture control, brighter Always-On display, Precision Finding for iPhone, and ECG tracking.', 'Wearables', 24990.00, 27990.00, 'Best Seller', 'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?auto=format&fit=crop&w=600&q=80', 25, true),
  ('samsung-galaxy-watch-6-44mm', 'Samsung Galaxy Watch 6 44mm Bluetooth', '20% larger sapphire crystal display with 30% slimmer bezel, personalized sleep coaching, heart health monitoring, and One UI 5 Watch.', 'Wearables', 14990.00, 17990.00, 'Sale', 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=600&q=80', 30, true),
  ('xiaomi-smart-band-8-active', 'Xiaomi Smart Band 8 Active Fitness Tracker', '1.47-inch vibrant color display, all-day SpO2 & heart rate monitoring, 50+ workout modes, 5ATM water resistance, and 14 days battery life.', 'Wearables', 1190.00, 1490.00, 'Best Seller', 'https://images.unsplash.com/photo-1576243345690-4e4b79b63288?auto=format&fit=crop&w=600&q=80', 80, true),
  ('huawei-watch-gt-4-46mm', 'Huawei Watch GT 4 46mm Smartwatch', 'Geometric octagonal stainless steel aesthetics, up to 14 days ultra-long battery life, TruSeen 5.5+ vital sign monitoring, and iOS/Android compatibility.', 'Wearables', 10999.00, 12999.00, 'Popular', 'https://images.unsplash.com/photo-1510017803434-a899398421b3?auto=format&fit=crop&w=600&q=80', 24, true),
  ('anker-737-power-bank-24k', 'Anker 737 Power Bank (PowerCore 24K 140W)', 'Ultra-powerful two-way fast charging with 140W output and 24,000mAh capacity. Features a smart digital display showing output wattage and recharge time.', 'Accessories', 6995.00, 8995.00, 'Best Seller', 'https://images.unsplash.com/photo-1609592426868-b7a66fbc04a9?auto=format&fit=crop&w=600&q=80', 35, true),
  ('ugreen-nexode-65w-gan-charger', 'UGREEN Nexode 65W GaN Fast Charger 3-Port', 'Compact GaN III fast charger with 2x USB-C and 1x USB-A ports. Charges MacBook Air, iPhone 15, and Samsung phones simultaneously.', 'Accessories', 1499.00, 1999.00, 'Essential', 'https://images.unsplash.com/photo-1622445262464-84b1456045b6?auto=format&fit=crop&w=600&q=80', 60, true),
  ('ugreen-9-in-1-usbc-hub', 'UGREEN 9-in-1 USB-C Hub with 4K HDMI & Ethernet', 'Full aluminum expansion hub with 4K@60Hz HDMI, 100W PD charging, Gigabit RJ45 Ethernet, SD/TF card reader, and 3x USB 3.0 ports.', 'Accessories', 1899.00, 2499.00, 'Popular', 'https://images.unsplash.com/photo-1544652478-6653e09f18a2?auto=format&fit=crop&w=600&q=80', 45, true),
  ('nintendo-switch-oled-white', 'Nintendo Switch OLED Model (White Joy-Con)', '7-inch vibrant OLED screen with deep blacks and rich colors, wide adjustable kickstand, wired LAN dock, and 64GB internal storage.', 'Gaming', 14490.00, 16990.00, 'Best Seller', 'https://images.unsplash.com/photo-1578303512597-81e6cc155b3e?auto=format&fit=crop&w=600&q=80', 22, true),
  ('sony-ps5-slim-disc-edition', 'Sony PlayStation 5 Slim Disc Edition', 'Slimmer PS5 console design with 1TB ultra-high speed SSD, ray tracing, 4K-TV gaming at up to 120fps, and DualSense haptic wireless controller.', 'Gaming', 27990.00, 30790.00, 'Hot Deal', 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?auto=format&fit=crop&w=600&q=80', 14, true),
  ('logitech-g502-hero-mouse', 'Logitech G502 HERO High Performance Gaming Mouse', 'HERO 25K optical sensor with sub-micron tracking, 11 programmable buttons, adjustable weights, and customizable LIGHTSYNC RGB lighting.', 'Gaming', 2395.00, 3295.00, 'Best Seller', 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?auto=format&fit=crop&w=600&q=80', 55, true),

  -- 10 Additional PH Tech Gadgets
  ('samsung-galaxy-z-flip6-256gb', 'Samsung Galaxy Z Flip6 5G (256GB)', 'Pocketable foldable flagship with FlexCam 50MP AI camera, Snapdragon 8 Gen 3, Armor Aluminum frame, and crisp Super AMOLED cover screen.', 'Smartphones', 64990.00, 70990.00, 'New Arrival', 'https://images.unsplash.com/photo-1610945265064-0e34e5519bbf?auto=format&fit=crop&w=600&q=80', 15, true),
  ('google-pixel-9-pro-256gb', 'Google Pixel 9 Pro 5G (256GB)', 'Pro-grade triple rear camera system powered by Google Tensor G4, Super Actua 120Hz LTPO OLED display, and Gemini AI built-in.', 'Smartphones', 59990.00, 65990.00, 'Popular', 'https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?auto=format&fit=crop&w=600&q=80', 16, true),
  ('apple-macbook-pro-14-m3-pro', 'Apple MacBook Pro 14" M3 Pro (512GB)', 'Pro performance laptop with M3 Pro 11-core CPU, 14.2-inch Liquid Retina XDR display, MagSafe 3, HDMI, SDXC, and 18-hour battery life.', 'Laptops', 119990.00, 129990.00, 'Best Seller', 'https://images.unsplash.com/photo-1541807084-5c52b6b3adef?auto=format&fit=crop&w=600&q=80', 10, true),
  ('asus-rog-zephyrus-g14-oled', 'ASUS ROG Zephyrus G14 OLED (RTX 4060)', 'Ultra-sleek CNC aluminum creator & gaming laptop featuring 120Hz 3K ROG Nebula OLED display, Ryzen 9 8945HS, and RTX 4060.', 'Laptops', 94995.00, 104995.00, 'Hot Deal', 'https://images.unsplash.com/photo-1593642632559-0c6d3fc62b89?auto=format&fit=crop&w=600&q=80', 12, true),
  ('sony-wf-1000xm5-earbuds', 'Sony WF-1000XM5 Truly Wireless ANC Earbuds', 'Flagship compact earbuds with Dynamic Driver X, dual noise sensor processors, LDAC hi-res wireless audio, and multipoint Bluetooth.', 'Audio', 14990.00, 16990.00, 'Popular', 'https://images.unsplash.com/photo-1606220588913-b3aacb4d2f46?auto=format&fit=crop&w=600&q=80', 30, true),
  ('apple-ipad-air-11-m2-128gb', 'Apple iPad Air 11" M2 Wi-Fi (128GB)', 'Supercharged by Apple M2 chip with landscape 12MP Ultra Wide front camera, Apple Pencil Pro support, and Wi-Fi 6E.', 'Tablets', 38990.00, 42990.00, 'New Arrival', 'https://images.unsplash.com/photo-1585790050230-5dd28404ccb9?auto=format&fit=crop&w=600&q=80', 22, true),
  ('garmin-forerunner-265-gps', 'Garmin Forerunner 265 AMOLED GPS Smartwatch', 'Lightweight multisport running watch with vibrant AMOLED touchscreen, dual-frequency GPS, training readiness, and 13-day battery.', 'Wearables', 24990.00, 27990.00, 'Popular', 'https://images.unsplash.com/photo-1575311373937-040b8e1fd5b6?auto=format&fit=crop&w=600&q=80', 18, true),
  ('keychron-k2-pro-mechanical-kb', 'Keychron K2 Pro QMK/VIA Wireless Mechanical Keyboard', '75% layout hot-swappable wireless mechanical keyboard with PBT keycaps, Mac/Windows support, and QMK/VIA custom keymapping.', 'Accessories', 5490.00, 6490.00, 'Best Seller', 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=600&q=80', 35, true),
  ('logitech-mx-master-3s-mouse', 'Logitech MX Master 3S Wireless Productivity Mouse', '8000 DPI Darkfield track-on-glass sensor, Quiet Clicks, MagSpeed electromagnetic scroll wheel, and multi-device Flow support.', 'Accessories', 5695.00, 6595.00, 'Essential', 'https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7?auto=format&fit=crop&w=600&q=80', 40, true),
  ('valve-steam-deck-oled-512gb', 'Valve Steam Deck OLED 512GB Handheld', 'Portable PC gaming powerhouse with 7.4-inch 90Hz HDR OLED screen, Wi-Fi 6E, longer battery life, and carrying case included.', 'Gaming', 36990.00, 41990.00, 'Flash Deal', 'https://images.unsplash.com/photo-1612287230202-1ff1d85d1bdf?auto=format&fit=crop&w=600&q=80', 15, true)
on conflict (slug) do nothing;
