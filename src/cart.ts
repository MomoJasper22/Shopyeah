import {
  supabase,
  getSession,
  getCachedProfileSync,
  type CartItem,
} from './supabase';

const CART_CACHE_PREFIX = 'shopyeah_cart_v2_';
const BUY_NOW_PREFIX = 'shopyeah_buy_now_v2_';
const PROMO_PREFIX = 'shopyeah_promo_v2_';
const PENDING_CHECKOUT_PREFIX = 'shopyeah_pending_checkout_v2_';

const LEGACY_CART_KEYS = [
  'shopyeah_cart_v1',
  'shopyeah_applied_promo',
  'shopyeah_buy_now_item',
  'shopyeah_pending_checkout_mode',
] as const;

const SCOPED_PREFIXES = [
  CART_CACHE_PREFIX,
  BUY_NOW_PREFIX,
  PROMO_PREFIX,
  PENDING_CHECKOUT_PREFIX,
] as const;

interface CartItemDbRow {
  id?: string;
  user_id: string;
  item_key: string;
  product_id: number;
  quantity: number;
  options: Record<string, string> | null;
  variant_label: string | null;
  hero_deal: boolean | null;
  hero_slide_id: string | null;
  item_snapshot: {
    name?: string;
    category?: string;
    price?: number;
    originalPrice?: number;
    image?: string;
  } | null;
}

let missingTableWarned = false;
let useLocalFallback = false;

export function getCartCacheKey(userId: string): string {
  return `${CART_CACHE_PREFIX}${userId}`;
}

function getBuyNowKey(userId: string): string {
  return `${BUY_NOW_PREFIX}${userId}`;
}

function getPromoKey(userId: string): string {
  return `${PROMO_PREFIX}${userId}`;
}

function getPendingCheckoutKey(userId: string): string {
  return `${PENDING_CHECKOUT_PREFIX}${userId}`;
}

function isMissingCartTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  return /cart_items/i.test(error.message || '') && /does not exist|schema cache|not find/i.test(error.message || '');
}

function handleFallbackActivation(error: { code?: string; message?: string }): void {
  useLocalFallback = true;
  if (!missingTableWarned) {
    missingTableWarned = true;
    console.warn(
      'SHOPYEAH: public.cart_items table is not yet available in Supabase; falling back to user-scoped local storage until supabase_schema.sql is applied.',
      error.message || error.code
    );
  }
}

function dispatchCartUpdated(cart: CartItem[]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('cart-updated', { detail: { cart } }));
}

function readCachedCartArray(userId: string): CartItem[] {
  if (typeof window === 'undefined') return [];
  const key = getCartCacheKey(userId);
  const stores: Storage[] = useLocalFallback
    ? [window.localStorage, window.sessionStorage]
    : [window.sessionStorage, window.localStorage];
  for (const store of stores) {
    try {
      const raw = store.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as CartItem[];
      }
    } catch {
      /* ignore corrupt storage */
    }
  }
  return [];
}

function writeCachedCartArray(userId: string, cart: CartItem[]): void {
  if (typeof window === 'undefined') return;
  const key = getCartCacheKey(userId);
  const payload = JSON.stringify(cart);
  try {
    window.sessionStorage.setItem(key, payload);
  } catch {
    /* ignore quota errors */
  }
  if (useLocalFallback) {
    try {
      window.localStorage.setItem(key, payload);
    } catch {
      /* ignore quota errors */
    }
  }
}

function mapDbRowToCartItem(row: CartItemDbRow): CartItem {
  const snap = row.item_snapshot || {};
  const price = Number(snap.price ?? 0);
  const originalPrice = Number(snap.originalPrice ?? price);
  const options =
    row.options && typeof row.options === 'object' ? row.options : {};
  return {
    id: Number(row.product_id),
    key: row.item_key || String(row.product_id),
    name: String(snap.name || 'Product'),
    category: String(snap.category || ''),
    price: Number.isFinite(price) ? price : 0,
    originalPrice: Number.isFinite(originalPrice) ? originalPrice : 0,
    image: String(snap.image || ''),
    quantity: Math.max(1, Math.floor(Number(row.quantity || 1))),
    variantLabel: String(row.variant_label || ''),
    options,
    ...(row.hero_deal
      ? {
          heroDeal: true,
          heroSlideId: row.hero_slide_id || undefined,
        }
      : {}),
  };
}

function mapCartItemToDbRow(userId: string, item: CartItem): CartItemDbRow {
  return {
    user_id: userId,
    item_key: item.key || String(item.id),
    product_id: item.id,
    quantity: Math.max(1, Math.floor(item.quantity || 1)),
    options: item.options || {},
    variant_label: item.variantLabel || '',
    hero_deal: Boolean(item.heroDeal),
    hero_slide_id: item.heroSlideId || '',
    item_snapshot: {
      name: item.name,
      category: item.category,
      price: item.price,
      originalPrice: item.originalPrice,
      image: item.image,
    },
  };
}

/**
 * Remove legacy unscoped cart keys from browser storage so guests or other
 * accounts never inherit stale unauthenticated items.
 */
export function purgeLegacyCartStorage(): void {
  if (typeof window === 'undefined') return;
  for (const store of [window.localStorage, window.sessionStorage]) {
    try {
      for (const key of LEGACY_CART_KEYS) {
        store.removeItem(key);
      }
    } catch {
      /* ignore */
    }
  }
}

/**
 * Wipe all client-side cart, Buy Now, promo, and pending-checkout caches and reset badges.
 */
export function clearAllLocalCartState(): void {
  purgeLegacyCartStorage();
  if (typeof window !== 'undefined') {
    for (const store of [window.localStorage, window.sessionStorage]) {
      try {
        const toRemove: string[] = [];
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (k && SCOPED_PREFIXES.some((prefix) => k.startsWith(prefix))) {
            toRemove.push(k);
          }
        }
        toRemove.forEach((k) => store.removeItem(k));
      } catch {
        /* ignore */
      }
    }
  }
  renderCartBadgeCount(0);
  dispatchCartUpdated([]);
}

export function renderCartBadgeCount(count: number): void {
  if (typeof document === 'undefined') return;
  const safeCount = Math.max(0, Math.floor(count));
  document.querySelectorAll<HTMLElement>('.cart-badge, #cart-badge').forEach((badge) => {
    badge.textContent = safeCount > 0 ? String(safeCount) : '';
    badge.hidden = safeCount <= 0;
    badge.setAttribute('aria-label', `${safeCount} items in cart`);
  });
}

function updateBadgeFromItems(items: CartItem[]): void {
  const count = items.reduce((sum, item) => sum + Math.max(1, item.quantity || 1), 0);
  renderCartBadgeCount(count);
}

/**
 * Synchronously hydrate the header/bottom-nav cart badge from the signed-in user's cache.
 * Shows 0 / hidden whenever signed out.
 */
export function syncCartBadgeFromCache(): void {
  purgeLegacyCartStorage();
  const profile = getCachedProfileSync();
  if (!profile?.id) {
    renderCartBadgeCount(0);
    return;
  }
  updateBadgeFromItems(readCachedCartArray(profile.id));
}

/**
 * Fetch the active user's private cart from Supabase to keep the header badge accurate.
 */
export async function refreshCartBadgeForCurrentUser(userId?: string | null): Promise<void> {
  let uid: string | null = userId ?? null;
  if (userId === undefined) {
    const session = await getSession();
    uid = session?.user?.id ?? null;
  }
  if (!uid) {
    renderCartBadgeCount(0);
    return;
  }
  await loadUserCart(uid);
}

export async function loadUserCart(userId: string): Promise<CartItem[]> {
  if (!userId) {
    renderCartBadgeCount(0);
    return [];
  }

  if (useLocalFallback) {
    const fallbackItems = readCachedCartArray(userId);
    updateBadgeFromItems(fallbackItems);
    return fallbackItems;
  }

  const { data, error } = await supabase
    .from('cart_items')
    .select('id, user_id, item_key, product_id, quantity, options, variant_label, hero_deal, hero_slide_id, item_snapshot')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingCartTableError(error)) {
      handleFallbackActivation(error);
      const fallbackItems = readCachedCartArray(userId);
      updateBadgeFromItems(fallbackItems);
      return fallbackItems;
    }
    console.error('Failed to load user cart:', error.message);
    const cached = readCachedCartArray(userId);
    updateBadgeFromItems(cached);
    return cached;
  }

  const items = ((data || []) as CartItemDbRow[]).map(mapDbRowToCartItem);
  writeCachedCartArray(userId, items);
  updateBadgeFromItems(items);
  return items;
}

export async function upsertUserCartItem(userId: string, item: CartItem): Promise<CartItem[]> {
  const key = item.key || String(item.id);
  const normalizedItem: CartItem = { ...item, key };

  if (!useLocalFallback) {
    const row = mapCartItemToDbRow(userId, normalizedItem);
    const { error } = await supabase
      .from('cart_items')
      .upsert(row, { onConflict: 'user_id,item_key' });

    if (!error) {
      const next = await loadUserCart(userId);
      dispatchCartUpdated(next);
      return next;
    }
    if (!isMissingCartTableError(error)) {
      throw new Error(error.message || 'Could not save item to cart.');
    }
    handleFallbackActivation(error);
  }

  const current = readCachedCartArray(userId);
  const idx = current.findIndex((i) => (i.key || String(i.id)) === key);
  if (idx > -1) current[idx] = normalizedItem;
  else current.push(normalizedItem);
  writeCachedCartArray(userId, current);
  updateBadgeFromItems(current);
  dispatchCartUpdated(current);
  return current;
}

export async function updateUserCartItemQty(
  userId: string,
  key: string,
  newQty: number
): Promise<CartItem[]> {
  if (newQty <= 0) {
    return removeUserCartItem(userId, key);
  }

  if (!useLocalFallback) {
    const { error } = await supabase
      .from('cart_items')
      .update({ quantity: Math.max(1, Math.floor(newQty)) })
      .eq('user_id', userId)
      .eq('item_key', key);

    if (!error) {
      const next = await loadUserCart(userId);
      dispatchCartUpdated(next);
      return next;
    }
    if (!isMissingCartTableError(error)) {
      throw new Error(error.message || 'Could not update cart quantity.');
    }
    handleFallbackActivation(error);
  }

  const current = readCachedCartArray(userId);
  const target = current.find((i) => (i.key || String(i.id)) === key);
  if (target) target.quantity = Math.max(1, Math.floor(newQty));
  writeCachedCartArray(userId, current);
  updateBadgeFromItems(current);
  dispatchCartUpdated(current);
  return current;
}

export async function removeUserCartItem(userId: string, key: string): Promise<CartItem[]> {
  if (!useLocalFallback) {
    const { error } = await supabase
      .from('cart_items')
      .delete()
      .eq('user_id', userId)
      .eq('item_key', key);

    if (!error) {
      const next = await loadUserCart(userId);
      dispatchCartUpdated(next);
      return next;
    }
    if (!isMissingCartTableError(error)) {
      throw new Error(error.message || 'Could not remove item from cart.');
    }
    handleFallbackActivation(error);
  }

  const next = readCachedCartArray(userId).filter((i) => (i.key || String(i.id)) !== key);
  writeCachedCartArray(userId, next);
  updateBadgeFromItems(next);
  dispatchCartUpdated(next);
  return next;
}

export async function clearUserCart(userId: string): Promise<void> {
  if (!userId) return;

  if (!useLocalFallback) {
    const { error } = await supabase
      .from('cart_items')
      .delete()
      .eq('user_id', userId);

    if (error && isMissingCartTableError(error)) {
      handleFallbackActivation(error);
    } else if (error) {
      throw new Error(error.message || 'Could not clear cart.');
    }
  }

  if (typeof window !== 'undefined') {
    const cacheKey = getCartCacheKey(userId);
    try {
      window.sessionStorage.removeItem(cacheKey);
      window.localStorage.removeItem(cacheKey);
    } catch {
      /* ignore */
    }
  }
  setAppliedPromoForUser(userId, null);
  renderCartBadgeCount(0);
  dispatchCartUpdated([]);
}

export function getBuyNowItemForUser(userId: string | null): CartItem | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const data = window.sessionStorage.getItem(getBuyNowKey(userId));
    return data ? (JSON.parse(data) as CartItem) : null;
  } catch {
    return null;
  }
}

export function setBuyNowItemForUser(userId: string | null, item: CartItem | null): void {
  if (!userId || typeof window === 'undefined') return;
  const key = getBuyNowKey(userId);
  try {
    if (item) window.sessionStorage.setItem(key, JSON.stringify(item));
    else window.sessionStorage.removeItem(key);
  } catch (e) {
    console.error('Error saving Buy Now item', e);
  }
}

export function getAppliedPromoForUser(userId: string | null): string {
  if (!userId || typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(getPromoKey(userId)) || '';
  } catch {
    return '';
  }
}

export function setAppliedPromoForUser(userId: string | null, code: string | null): void {
  if (!userId || typeof window === 'undefined') return;
  const key = getPromoKey(userId);
  try {
    if (code) window.sessionStorage.setItem(key, code);
    else window.sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function getPendingCheckoutModeForUser(userId: string | null): 'buynow' | 'cart' | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const v = window.sessionStorage.getItem(getPendingCheckoutKey(userId));
    return v === 'buynow' || v === 'cart' ? v : null;
  } catch {
    return null;
  }
}

export function setPendingCheckoutModeForUser(
  userId: string | null,
  mode: 'buynow' | 'cart' | null
): void {
  if (!userId || typeof window === 'undefined') return;
  const key = getPendingCheckoutKey(userId);
  try {
    if (mode) window.sessionStorage.setItem(key, mode);
    else window.sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
