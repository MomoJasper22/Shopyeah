import { createClient, type Session, type User } from '@supabase/supabase-js';
import { CACHE_KEYS, getCached, setCached, invalidateCache } from './cache';

export type UserRole = 'customer' | 'admin';

export interface AddressData {
  street?: string;
  barangay?: string;
  city?: string;
  province?: string;
  zip?: string;
}

export interface Profile {
  id: string;
  customer_code?: string;
  email: string;
  full_name: string;
  phone: string;
  avatar_url: string;
  default_address: AddressData;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface ProductOptionValue {
  label: string;
  hex?: string;
  delta?: number;
  default?: boolean;
  image_url?: string;
  description?: string;
  stock?: number;
}

export interface ProductOptionGroup {
  name: string;
  kind: 'color' | 'chip';
  values: ProductOptionValue[];
}

export interface ProductVariantCombination {
  options: Record<string, string>;
  price?: number;
  originalPrice?: number;
  stock?: number;
  image_url?: string;
  description?: string;
  badge?: string;
}

export interface ProductOptionsConfig {
  title?: string;
  groups: ProductOptionGroup[];
  variants?: ProductVariantCombination[];
}

export interface ProductMetadata {
  originalPrice?: number;
  badge?: string;
  rating?: number;
  reviews?: number;
  image_position?: string;
  image_zoom?: number;
  max_cart_qty?: number | null;
  max_buy_qty?: number | null;
  options_config?: ProductOptionsConfig;
}

export interface ProductRow {
  id: number;
  product_code?: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image_url: string;
  stock: number;
  metadata: ProductMetadata | null;
  created_at?: string;
  updated_at?: string;
}

/** Normalized product shape matching the preserved Product Card & Check modal UI */
export interface Product {
  id: number;
  productCode: string;
  name: string;
  description: string;
  price: number;
  originalPrice: number;
  category: string;
  badge: string;
  rating: number;
  reviews: number;
  image: string;
  imagePosition: string;
  imageZoom: number;
  stock: number;
  maxCartQty: number | null;
  maxBuyQty: number | null;
  optionsConfig: ProductOptionsConfig | null;
}

export interface HeroFeaturedItem {
  id: string;
  product_id: string;
  badge_label: string;
  title: string;
  price: string;
}

export interface CartItem {
  id: number;
  key: string;
  name: string;
  category: string;
  price: number;
  originalPrice: number;
  image: string;
  quantity: number;
  variantLabel: string;
  options: Record<string, string>;
  heroDeal?: boolean;
  heroSlideId?: string;
}

export interface OrderItemRow {
  id?: string;
  order_id?: string;
  product_id: number | null;
  product_name: string;
  variant_label: string;
  image_url: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface OrderRow {
  id: string;
  tracking_id: string;
  payment_code?: string | null;
  user_id: string;
  customer_name: string;
  customer_phone: string;
  shipping_address: string;
  payment_method: 'cod' | 'online' | 'gcash' | 'maya' | 'card';
  payment_status: 'pending' | 'paid' | 'failed' | 'unpaid';
  order_status: 'processing' | 'shipped' | 'delivered' | 'cancelled';
  subtotal: number;
  shipping_fee: number;
  discount_amount: number;
  total_amount: number;
  promo_code: string | null;
  paymongo_checkout_id: string | null;
  paymongo_checkout_url: string | null;
  created_at: string;
  updated_at?: string;
  order_items?: OrderItemRow[];
}

export interface LandingContentRow {
  key: string;
  section: string;
  label: string;
  content_type: 'text' | 'textarea' | 'image' | 'json';
  value: string;
  updated_at?: string;
}

export type LandingContentMap = Record<string, string>;

const SUPABASE_URL = import.meta.env.PUBLIC_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  console.error(
    'SHOPYEAH: Missing PUBLIC_SUPABASE_URL or PUBLIC_SUPABASE_PUBLISHABLE_KEY at build time. Ensure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are set in Vercel Environment Variables and redeploy.'
  );
}

export const supabase = createClient(
  SUPABASE_URL || 'https://invalid.supabase.co',
  SUPABASE_PUBLISHABLE_KEY || 'missing-publishable-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

export function formatProductCode(id: number, existingCode?: string | null): string {
  if (existingCode && /^P-\d{4,}$/i.test(existingCode)) return existingCode.toUpperCase();
  return `P-${String(Math.max(0, Number(id) || 0)).padStart(4, '0')}`;
}

export function formatCustomerCode(profile: Pick<Profile, 'id' | 'customer_code'>): string {
  if (profile.customer_code && /^C-[A-Z0-9]{6}$/i.test(profile.customer_code)) {
    return profile.customer_code.toUpperCase();
  }
  return `C-${(profile.id || '000000').replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase().padEnd(6, '0')}`;
}

export function formatPaymentCode(order: Pick<OrderRow, 'id' | 'payment_code'>): string {
  if (order.payment_code && /^S-[A-Z0-9]{8}$/i.test(order.payment_code)) {
    return order.payment_code.toUpperCase();
  }
  return `S-${(order.id || '00000000').replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase().padEnd(8, '0')}`;
}

export function parsePositiveIntLimit(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.floor(n);
}

export function getProductTotalStock(row: Pick<ProductRow, 'stock' | 'metadata'>): number {
  const variants = row.metadata?.options_config?.variants;
  if (Array.isArray(variants) && variants.length > 0) {
    const withStock = variants.filter((v) => typeof v.stock === 'number' && Number.isFinite(v.stock));
    if (withStock.length > 0) {
      return withStock.reduce((sum, v) => sum + Math.max(0, Math.floor(v.stock as number)), 0);
    }
  }
  const groups = row.metadata?.options_config?.groups;
  if (Array.isArray(groups) && groups.length > 0) {
    for (const g of groups) {
      if (
        Array.isArray(g.values) &&
        g.values.length > 0 &&
        g.values.every((v) => typeof v.stock === 'number' && Number.isFinite(v.stock))
      ) {
        return g.values.reduce((sum, v) => sum + Math.max(0, Math.floor(v.stock as number)), 0);
      }
    }
  }
  return typeof row.stock === 'number' && Number.isFinite(row.stock) ? Math.max(0, Math.floor(row.stock)) : 0;
}

export function normalizeProduct(row: ProductRow): Product {
  const meta = row.metadata || {};
  const price = Number(row.price) || 0;
  const originalPrice = Number(meta.originalPrice) || price;
  const rating = typeof meta.rating === 'number' ? meta.rating : 4.8;
  const reviews = typeof meta.reviews === 'number' ? meta.reviews : 0;
  const rawZoom = Number(meta.image_zoom);
  const imageZoom = Number.isFinite(rawZoom) ? Math.min(2.5, Math.max(1, rawZoom)) : 1;

  return {
    id: row.id,
    productCode: formatProductCode(row.id, row.product_code),
    name: row.name,
    description: row.description || '',
    price,
    originalPrice,
    category: row.category,
    badge: meta.badge || '',
    rating,
    reviews,
    image: row.image_url ? row.image_url.trim() : '',
    imagePosition: meta.image_position || '50% 50%',
    imageZoom,
    stock: getProductTotalStock(row),
    maxCartQty: parsePositiveIntLimit(meta.max_cart_qty),
    maxBuyQty: parsePositiveIntLimit(meta.max_buy_qty),
    optionsConfig: meta.options_config && meta.options_config.groups?.length ? meta.options_config : null,
  };
}

export async function getSession(): Promise<Session | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session;
}

export async function getCurrentUser(): Promise<User | null> {
  const session = await getSession();
  return session?.user ?? null;
}

export async function getAccessToken(): Promise<string | null> {
  const session = await getSession();
  return session?.access_token ?? null;
}

function hasSupabaseSessionToken(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
        const val = window.localStorage.getItem(k);
        if (val && val.includes('access_token')) return true;
      }
    }
  } catch {
    /* ignore */
  }
  return false;
}

export function getCachedProfileSync(): Profile | null {
  if (!hasSupabaseSessionToken()) {
    invalidateCache(CACHE_KEYS.PROFILE, 'local');
    return null;
  }
  return getCached<Profile>(CACHE_KEYS.PROFILE, 30 * 60 * 1000, 'local');
}

export function setCachedProfile(profile: Profile | null): void {
  if (profile) {
    setCached(CACHE_KEYS.PROFILE, profile, 'local');
  } else {
    invalidateCache(CACHE_KEYS.PROFILE, 'local');
  }
}

export async function getCurrentProfile(forceRefresh = false): Promise<Profile | null> {
  const user = await getCurrentUser();
  if (!user) {
    setCachedProfile(null);
    return null;
  }

  if (!forceRefresh) {
    const cached = getCachedProfileSync();
    if (cached && cached.id === user.id) {
      return cached;
    }
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error || !data) return null;
  const profile = data as Profile;
  setCachedProfile(profile);
  return profile;
}

/**
 * Upload an image file to the public `site-assets` Supabase Storage bucket.
 * Requires authenticated admin permissions per Storage RLS.
 */
export async function uploadSiteAsset(file: File, folder = 'uploads'): Promise<string> {
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Unsupported image format. Please upload JPG, PNG, WebP, GIF, or SVG.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image file must be 5MB or smaller.');
  }

  const ext = (file.name.split('.').pop() || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const safeFolder = folder.replace(/[^a-z0-9_-]/gi, '');
  const filePath = `${safeFolder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from('site-assets')
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type,
    });

  if (uploadError) {
    throw new Error(uploadError.message || 'Failed to upload image to site-assets.');
  }

  const { data } = supabase.storage.from('site-assets').getPublicUrl(filePath);
  return data.publicUrl;
}

export function formatPeso(amount: number): string {
  return (
    '₱' +
    Number(amount || 0).toLocaleString('en-PH', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })
  );
}

export function escapeHtml(str: string | number | null | undefined): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function showToast(message: string, type: 'success' | 'error' | 'info' = 'success'): void {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  let iconSvg = '';
  if (type === 'success') {
    iconSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
  } else if (type === 'error') {
    iconSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
  } else {
    iconSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
  }

  toast.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px) scale(0.95)';
    setTimeout(() => toast.remove(), 260);
  }, 3200);
}
