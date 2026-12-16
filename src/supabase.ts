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

export interface AdminUserSummary extends Profile {
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  orders_count: number;
  total_spent: number;
  last_order_at: string | null;
  recent_orders: Array<{
    id: string;
    tracking_id: string;
    total_amount: number;
    order_status: string;
    payment_status: string;
    created_at: string;
  }>;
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
  badge_style?: string;
  title_style?: string;
  price_style?: string;
}

export type ContactMessageStatus = 'open' | 'in_progress' | 'resolved';

export interface ContactMessageRow {
  id: string;
  user_id?: string | null;
  customer_name: string;
  customer_email: string;
  order_number: string;
  message: string;
  status: ContactMessageStatus;
  admin_note: string;
  created_at: string;
  updated_at?: string;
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
  payment_method: 'cod' | 'online' | 'qrph' | 'gcash' | 'maya' | 'card';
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

export function formatPaymentMethodLabel(method: string, short = false): string {
  const m = (method || '').trim().toLowerCase();
  if (m === 'cod') return short ? 'COD' : 'Cash on Delivery';
  if (m === 'qrph') return short ? 'QR Ph' : 'QR Ph (PayMongo)';
  if (m === 'gcash') return short ? 'GCash' : 'GCash (PayMongo)';
  if (m === 'maya') return short ? 'Maya' : 'Maya (PayMongo)';
  if (m === 'card') return short ? 'Card' : 'Card (PayMongo)';
  if (m === 'online') return short ? 'Online' : 'Online Payment (PayMongo)';
  return method || 'Online';
}

export function parsePositiveIntLimit(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.floor(n);
}

export function resolveProductOptionsConfig(
  row: Pick<ProductRow, 'price' | 'stock' | 'image_url' | 'description' | 'metadata'>
): ProductOptionsConfig | null {
  const cfg = row.metadata?.options_config;
  const rawGroups = Array.isArray(cfg?.groups) ? cfg!.groups : [];
  const activeGroups = rawGroups.filter(
    (g) => g && g.name?.trim() && Array.isArray(g.values) && g.values.some((v) => v && v.label?.trim())
  );
  if (!activeGroups.length) return null;

  const existingVariants = Array.isArray(cfg?.variants) ? cfg!.variants : [];
  const basePrice = Number(row.price) || 0;
  const rawOrig = Number(row.metadata?.originalPrice);
  const baseOriginal = Number.isFinite(rawOrig) && rawOrig >= 0 ? rawOrig : undefined;
  const baseStock =
    typeof row.stock === 'number' && Number.isFinite(row.stock) ? Math.max(0, Math.floor(row.stock)) : 0;

  if (existingVariants.length > 0) {
    return {
      ...(cfg?.title ? { title: cfg.title } : {}),
      groups: activeGroups,
      variants: existingVariants.map((c) => ({
        ...c,
        stock: typeof c.stock === 'number' && Number.isFinite(c.stock) ? Math.max(0, Math.floor(c.stock)) : 0,
      })),
    };
  }

  // Matches Admin Unified Editor behavior: when groups exist without an explicit variants matrix yet,
  // build combinations deterministically so variant #0 inherits product stock (or option-level stocks)
  // and remaining unconfigured variants default to 0 until stocked by Admin.
  let combos: Array<Record<string, string>> = [{}];
  for (const group of activeGroups) {
    const gName = group.name.trim();
    const vals = group.values.map((v) => v.label.trim()).filter(Boolean);
    const next: Array<Record<string, string>> = [];
    for (const prefix of combos) {
      for (const label of vals) {
        next.push({ ...prefix, [gName]: label });
      }
    }
    combos = next;
  }

  const synthesizedVariants: ProductVariantCombination[] = combos.map((options, idx) => {
    let deltaSum = 0;
    let hasDelta = false;
    let legacyStock: number | undefined;
    let legacyImg = '';
    const legacyDescParts: string[] = [];

    for (const g of activeGroups) {
      const val = g.values.find((v) => v.label.trim() === options[g.name.trim()]);
      if (!val) continue;
      if (typeof val.delta === 'number' && Number.isFinite(val.delta) && val.delta !== 0) {
        deltaSum += val.delta;
        hasDelta = true;
      }
      if (typeof val.stock === 'number' && Number.isFinite(val.stock)) {
        legacyStock = legacyStock === undefined ? val.stock : Math.min(legacyStock, val.stock);
      }
      if (val.image_url?.trim() && (!legacyImg || g.kind === 'color')) {
        legacyImg = val.image_url.trim();
      }
      if (val.description?.trim()) {
        legacyDescParts.push(val.description.trim());
      }
    }

    const stockVal =
      legacyStock !== undefined
        ? Math.max(0, Math.floor(legacyStock))
        : idx === 0
          ? baseStock
          : 0;

    return {
      options,
      price: hasDelta ? Math.max(0, basePrice + deltaSum) : basePrice,
      ...(typeof baseOriginal === 'number'
        ? { originalPrice: hasDelta ? Math.max(0, baseOriginal + deltaSum) : baseOriginal }
        : {}),
      stock: stockVal,
      ...(legacyImg ? { image_url: legacyImg } : row.image_url?.trim() ? { image_url: row.image_url.trim() } : {}),
      ...(legacyDescParts.length
        ? { description: legacyDescParts.join(' · ') }
        : row.description?.trim()
          ? { description: row.description.trim() }
          : {}),
      ...(row.metadata?.badge?.trim() ? { badge: row.metadata.badge.trim() } : {}),
    };
  });

  return {
    ...(cfg?.title ? { title: cfg.title } : {}),
    groups: activeGroups,
    variants: synthesizedVariants,
  };
}

export function getProductTotalStock(
  row: Pick<ProductRow, 'price' | 'stock' | 'image_url' | 'description' | 'metadata'>
): number {
  const resolved = resolveProductOptionsConfig(row);
  if (resolved?.variants && resolved.variants.length > 0) {
    return resolved.variants.reduce((sum, v) => sum + Math.max(0, Math.floor(v.stock ?? 0)), 0);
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
  const optionsConfig = resolveProductOptionsConfig(row);
  const stock = optionsConfig?.variants?.length
    ? optionsConfig.variants.reduce((sum, v) => sum + Math.max(0, Math.floor(v.stock ?? 0)), 0)
    : typeof row.stock === 'number' && Number.isFinite(row.stock)
      ? Math.max(0, Math.floor(row.stock))
      : 0;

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
    stock,
    maxCartQty: parsePositiveIntLimit(meta.max_cart_qty),
    maxBuyQty: parsePositiveIntLimit(meta.max_buy_qty),
    optionsConfig,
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

export async function saveUserAvatar(file: File | null): Promise<string> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Please sign in again to update your profile picture.');
  }

  let imageDataUrl = '';
  if (file) {
    imageDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read cropped image.'));
      reader.readAsDataURL(file);
    });
  }

  const res = await fetch('/api/avatar', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(file ? { imageDataUrl } : { remove: true }),
  }).catch(() => null);

  if (res && res.ok) {
    const json = (await res.json()) as { avatarUrl?: string };
    return json.avatarUrl || '';
  }

  if (res && res.status !== 404) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    if (errJson.error) throw new Error(errJson.error);
  }

  // Fallback to direct Supabase storage under user-scoped folder avatars/<uid>/
  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('Session expired.');

  const nextUrl = file ? await uploadSiteAsset(file, `avatars/${uid}`) : '';
  const { error: profErr } = await supabase
    .from('profiles')
    .update({ avatar_url: nextUrl })
    .eq('id', uid);
  if (profErr) throw new Error(profErr.message);
  return nextUrl;
}

export async function submitContactMessage(payload: {
  name: string;
  email: string;
  orderNumber?: string;
  message: string;
}): Promise<void> {
  const token = await getAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch('/api/contact', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  }).catch(() => null);

  if (res && res.ok) return;
  if (res && res.status !== 404) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    if (errJson.error) throw new Error(errJson.error);
  }

  const { data: userData } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
  const { error } = await supabase.from('contact_messages').insert({
    user_id: userData.user?.id || null,
    customer_name: payload.name.trim(),
    customer_email: payload.email.trim().toLowerCase(),
    order_number: (payload.orderNumber || '').trim(),
    message: payload.message.trim(),
    status: 'open',
  });
  if (error) {
    throw new Error(error.message || 'Unable to send your message right now.');
  }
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
