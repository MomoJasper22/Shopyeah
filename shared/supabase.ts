import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import {
  PRICING_CONSTANTS,
  type CartItem,
  type ComputedVariant,
  type Order,
  type Product,
  type ProductOptionGroup,
  type SiteContentSection,
  type UserProfile,
} from './types';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const CART_STORAGE_KEY = 'shopyeah_cart_v1';
const PROMO_STORAGE_KEY = 'shopyeah_applied_promo';
const BUY_NOW_STORAGE_KEY = 'shopyeah_buy_now_item';

// ----------------------------------------------------------------------------
// Auth & RBAC Helpers
// ----------------------------------------------------------------------------

export async function getSession(): Promise<Session | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session;
}

export async function getAccessToken(): Promise<string | null> {
  const session = await getSession();
  return session?.access_token ?? null;
}

export async function getCurrentProfile(): Promise<UserProfile | null> {
  const session = await getSession();
  if (!session?.user) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error || !data) return null;
  return data as UserProfile;
}

export async function requireAuth(loginUrl: string): Promise<UserProfile | null> {
  const profile = await getCurrentProfile();
  if (!profile) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.replace(`${loginUrl}?next=${next}`);
    return null;
  }
  return profile;
}

export async function requireAdmin(
  loginUrl = '/customer/auth.html',
  storefrontUrl = '/customer/index.html'
): Promise<UserProfile | null> {
  const session = await getSession();
  if (!session?.user) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.replace(`${loginUrl}?next=${next}`);
    return null;
  }

  const profile = await getCurrentProfile();
  if (!profile || profile.role !== 'admin') {
    window.location.replace(storefrontUrl);
    return null;
  }
  return profile;
}

export async function signInWithPassword(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
}

export async function signUpCustomer(
  fullName: string,
  email: string,
  phone: string,
  password: string
) {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanName = fullName.trim();
  const cleanPhone = phone.replace(/[\s-]/g, '');

  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: cleanName,
        email: normalizedEmail,
        phone: cleanPhone,
        password,
      }),
    });

    if (res.ok) {
      return supabase.auth.signInWithPassword({ email: normalizedEmail, password });
    }

    if (res.status !== 404 && res.status !== 405) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        data: { user: null, session: null },
        error: { message: body.error || 'Unable to create account.' },
      };
    }
  } catch {
    // Fallback to direct Supabase signup if /api/register is unreachable
  }

  return supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      data: {
        full_name: cleanName,
        phone: cleanPhone,
      },
    },
  });
}

export async function signOutUser(): Promise<void> {
  await supabase.auth.signOut();
}

// ----------------------------------------------------------------------------
// Supabase Data Queries & Storage
// ----------------------------------------------------------------------------

function normalizeProduct(row: Record<string, unknown>): Product {
  return {
    id: Number(row.id),
    name: String(row.name ?? ''),
    description: String(row.description ?? ''),
    price: Number(row.price ?? 0),
    original_price: row.original_price !== null && row.original_price !== undefined ? Number(row.original_price) : null,
    stock: Number(row.stock ?? 0),
    category: String(row.category ?? 'Accessories'),
    badge: row.badge ? String(row.badge) : null,
    rating: Number(row.rating ?? 4.8),
    reviews_count: Number(row.reviews_count ?? 0),
    options: Array.isArray(row.options) ? (row.options as ProductOptionGroup[]) : [],
    image_url: String(row.image_url ?? ''),
    is_active: Boolean(row.is_active ?? true),
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export async function fetchActiveProducts(): Promise<Product[]> {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('is_active', true)
    .order('id', { ascending: true });

  if (error || !data) {
    console.error('Failed to fetch products:', error);
    return [];
  }
  return data.map((r) => normalizeProduct(r as Record<string, unknown>));
}

export async function fetchAllProductsAdmin(): Promise<Product[]> {
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .order('id', { ascending: true });

  if (error || !data) {
    console.error('Failed to fetch admin products:', error);
    return [];
  }
  return data.map((r) => normalizeProduct(r as Record<string, unknown>));
}

export async function fetchSiteContentMap(): Promise<Record<string, SiteContentSection>> {
  const { data, error } = await supabase.from('site_content').select('*');
  if (error || !data) {
    console.error('Failed to fetch site_content:', error);
    return {};
  }
  const map: Record<string, SiteContentSection> = {};
  for (const row of data as SiteContentSection[]) {
    map[row.section_key] = row;
  }
  return map;
}

export async function upsertSiteContent(section: Partial<SiteContentSection> & { section_key: string }) {
  return supabase
    .from('site_content')
    .upsert(section, { onConflict: 'section_key' })
    .select()
    .single();
}

export async function uploadPublicMedia(
  bucket: 'landing-media' | 'product-images',
  file: File,
  folder = 'uploads'
): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filePath = `${folder}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from(bucket).upload(filePath, file, {
    cacheControl: '3600',
    upsert: false,
  });

  if (error) {
    throw new Error(error.message || 'Failed to upload image');
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(filePath);
  return data.publicUrl;
}

export async function fetchMyOrders(): Promise<Order[]> {
  const session = await getSession();
  if (!session?.user) return [];

  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false });

  if (error || !data) {
    console.error('Failed to fetch orders:', error);
    return [];
  }
  return data as Order[];
}

// ----------------------------------------------------------------------------
// Variant Pricing & Cart Management
// ----------------------------------------------------------------------------

export function defaultSelections(product: Product): Record<string, number> {
  const selections: Record<string, number> = {};
  const groups = product.options || [];
  groups.forEach((group, idx) => {
    const defIdx = group.values.findIndex((v) => v.default);
    selections[String(idx)] = defIdx >= 0 ? defIdx : 0;
  });
  return selections;
}

export function computeVariant(
  product: Product,
  selections: Record<string, number> = {}
): ComputedVariant {
  const groups = product.options || [];
  if (!groups.length) {
    return {
      key: String(product.id),
      title: product.name,
      price: Number(product.price),
      original_price: product.original_price,
      variant_label: '',
    };
  }

  const parts: string[] = [];
  let delta = 0;

  groups.forEach((group, idx) => {
    const pickedIdx = selections[String(idx)] ?? 0;
    const picked = group.values[pickedIdx] || group.values[0];
    if (picked) {
      parts.push(picked.label);
      delta += Number(picked.delta || 0);
    }
  });

  return {
    key: [product.id, ...parts].join('|'),
    title: product.name,
    price: Math.max(0, Number(product.price) + delta),
    original_price: product.original_price !== null ? Math.max(0, Number(product.original_price) + delta) : null,
    variant_label: parts.join(' • '),
  };
}

export function getCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CartItem[]) : [];
  } catch {
    return [];
  }
}

export function saveCart(cart: CartItem[]): void {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    updateCartBadge();
    window.dispatchEvent(new CustomEvent('cart-updated', { detail: { cart } }));
  } catch (err) {
    console.error('Error saving cart', err);
  }
}

export function buildCartItem(
  product: Product,
  selections: Record<string, number>,
  quantity: number
): CartItem {
  const variant = computeVariant(product, selections);
  return {
    product_id: product.id,
    key: variant.key,
    name: variant.title,
    category: product.category,
    price: variant.price,
    original_price: variant.original_price,
    image_url: product.image_url,
    quantity,
    variant_label: variant.variant_label,
    selections,
  };
}

export function addToCart(
  product: Product,
  quantity = 1,
  selections?: Record<string, number>
): CartItem[] {
  if (product.stock <= 0) {
    showToast('This product is currently out of stock', 'error');
    return getCart();
  }
  const chosen = selections || defaultSelections(product);
  const newItem = buildCartItem(product, chosen, quantity);
  const cart = getCart();
  const maxAllowed = Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, product.stock);
  const existing = cart.find((c) => c.key === newItem.key);

  if (existing) {
    existing.quantity = Math.min(maxAllowed, existing.quantity + quantity);
  } else {
    newItem.quantity = Math.min(maxAllowed, Math.max(1, quantity));
    cart.push(newItem);
  }
  saveCart(cart);
  return cart;
}

export function updateCartQuantity(key: string, quantity: number, maxStock: number = PRICING_CONSTANTS.MAX_QTY_PER_ITEM): void {
  const cart = getCart();
  if (quantity <= 0) {
    saveCart(cart.filter((i) => i.key !== key));
    return;
  }
  const target = cart.find((i) => i.key === key);
  if (target) {
    target.quantity = Math.min(Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, maxStock), quantity);
    saveCart(cart);
  }
}

export function removeFromCart(key: string): void {
  saveCart(getCart().filter((i) => i.key !== key));
}

export function clearCart(): void {
  saveCart([]);
}

export function getCartCount(): number {
  return getCart().reduce((sum, item) => sum + (item.quantity || 1), 0);
}

export function updateCartBadge(): void {
  const count = getCartCount();
  document.querySelectorAll('.cart-badge, #cart-badge').forEach((el) => {
    el.textContent = String(count);
    el.setAttribute('aria-label', `${count} items in cart`);
  });
}

export function getBuyNowItem(): CartItem | null {
  try {
    const raw = sessionStorage.getItem(BUY_NOW_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CartItem) : null;
  } catch {
    return null;
  }
}

export function setBuyNowItem(item: CartItem | null): void {
  try {
    if (item) sessionStorage.setItem(BUY_NOW_STORAGE_KEY, JSON.stringify(item));
    else sessionStorage.removeItem(BUY_NOW_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getAppliedPromo(): string {
  try {
    return localStorage.getItem(PROMO_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setAppliedPromo(code: string): void {
  try {
    if (code) localStorage.setItem(PROMO_STORAGE_KEY, code);
    else localStorage.removeItem(PROMO_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function computeOrderSummary(items: CartItem[], promoCode: string) {
  const subtotal = items.reduce((sum, item) => sum + item.price * (item.quantity || 1), 0);
  const isFreeShipping = subtotal >= PRICING_CONSTANTS.FREE_SHIPPING_THRESHOLD;
  const shippingFee = items.length === 0 ? 0 : isFreeShipping ? 0 : PRICING_CONSTANTS.STANDARD_SHIPPING_FEE;
  const remainingForFreeShipping = Math.max(0, PRICING_CONSTANTS.FREE_SHIPPING_THRESHOLD - subtotal);
  const shippingProgressPercent = Math.min(
    100,
    Math.round((subtotal / PRICING_CONSTANTS.FREE_SHIPPING_THRESHOLD) * 100)
  );
  const normalizedPromo = promoCode.trim().toUpperCase();
  const promoDiscount =
    normalizedPromo === PRICING_CONSTANTS.VALID_PROMO_CODE
      ? Math.min(subtotal, PRICING_CONSTANTS.PROMO_DISCOUNT_AMOUNT)
      : 0;
  const grandTotal = Math.max(0, subtotal - promoDiscount + shippingFee);
  const codAllowed = grandTotal <= PRICING_CONSTANTS.COD_MAX_AMOUNT;

  return {
    subtotal,
    isFreeShipping,
    shippingFee,
    remainingForFreeShipping,
    shippingProgressPercent,
    promoDiscount,
    grandTotal,
    codAllowed,
  };
}

// ----------------------------------------------------------------------------
// UI & Formatting Helpers
// ----------------------------------------------------------------------------

export function formatPeso(amount: number): string {
  return '₱' + Number(amount || 0).toLocaleString('en-PH');
}

export function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderStars(rating: number): string {
  const fullStars = Math.floor(rating || 5);
  let html = '';
  for (let i = 1; i <= 5; i++) {
    html +=
      i <= fullStars
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>'
        : '<svg class="star-empty" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
  }
  return html;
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
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('toast-out');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  }, 3000);
}

export function getSafeNextUrl(fallback = '/customer/index.html'): string {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  if (
    /^\/(customer|admin)\/(mobile\/)?[a-z0-9_-]+\.html(\?[^#\s]*)?$/i.test(next) ||
    /^[a-z0-9_-]+\.html(\?[^#\s]*)?$/i.test(next)
  ) {
    return next;
  }
  return fallback;
}
