import {
  supabase,
  normalizeProduct,
  getSession,
  getAccessToken,
  getCurrentProfile,
  setCachedProfile,
  saveUserAvatar,
  submitContactMessage,
  formatProductCode,
  formatCustomerCode,
  formatPaymentCode,
  formatPaymentMethodLabel,
  formatPeso,
  escapeHtml,
  showToast,
  type Product,
  type ProductRow,
  type ProductOptionValue,
  type ProductOptionsConfig,
  type ProductVariantCombination,
  type CartItem,
  type OrderRow,
  type Profile,
  type HeroFeaturedItem,
  type LandingContentMap,
} from './supabase';
import { CACHE_KEYS, getCached, setCached, invalidateCache, invalidateCachePrefix } from './cache';
import {
  initMobileRedirect,
  initHeaderNav,
  initHeaderSearch,
  updateAccountUI,
  hydrateAccountUISync,
  requireAuth,
  signOutUser,
  getAuthPageUrl,
  getProfilePageUrl,
  isMobilePath,
  openForgotPasswordFlow,
} from './auth';
import {
  initPageCacheRouter,
  navigateCachedPage,
  isPageCacheRouterActive,
  getPageShell,
  type PageActivationContext,
} from './page-cache';
import {
  getCartCacheKey,
  clearAllLocalCartState,
  syncCartBadgeFromCache,
  loadUserCart,
  upsertUserCartItem,
  updateUserCartItemQty,
  removeUserCartItem,
  clearUserCart,
  getBuyNowItemForUser,
  setBuyNowItemForUser,
  getAppliedPromoForUser,
  setAppliedPromoForUser,
  getPendingCheckoutModeForUser,
  setPendingCheckoutModeForUser,
} from './cart';
import {
  initCms,
  applyLandingContent,
  getLatestLandingContent,
  parseHeroFeaturedItems,
  parseHeroCarouselInterval,
  parsePesoPrice,
  buildInlineTextStyleAttr,
} from './cms';
import { openAvatarCropModal } from './avatar-editor';

const PRODUCTS_DIRTY_STORAGE_KEY = 'shopyeah_products_dirty_at';

const FREE_SHIPPING_THRESHOLD = 1500;
const STANDARD_SHIPPING_FEE = 120;
const VALID_PROMO_CODE = 'SHOPYEAH100';
const PROMO_DISCOUNT_AMOUNT = 100;
const COD_MAX_AMOUNT = 5000;

function getEffectiveCartMax(product: Product, variantStock: number): number {
  const safeStock = Math.max(0, Math.floor(variantStock));
  return product.maxCartQty !== null ? Math.min(safeStock, product.maxCartQty) : safeStock;
}

function getEffectiveBuyMax(product: Product, variantStock: number): number {
  const safeStock = Math.max(0, Math.floor(variantStock));
  return product.maxBuyQty !== null ? Math.min(safeStock, product.maxBuyQty) : safeStock;
}

function getModalInputMax(product: Product, variantStock: number): number {
  const safeStock = Math.max(0, Math.floor(variantStock));
  if (safeStock <= 0) return 0;
  return Math.max(getEffectiveCartMax(product, safeStock), getEffectiveBuyMax(product, safeStock));
}

interface HeroDealOverride {
  price: number;
  slideId: string;
}

interface DetailState {
  product: Product;
  config: ProductOptionsConfig | null;
  selections: Record<string, string>;
  qty: number;
  heroDealOverride?: HeroDealOverride | null;
}

interface ComputedVariant {
  key: string;
  title: string;
  options: Record<string, string>;
  label: string;
  price: number;
  originalPrice: number;
  image: string;
  description: string;
  badge: string;
  stock: number;
  heroDeal?: boolean;
  heroSlideId?: string;
}

let allProducts: Product[] = [];
let activeCategory = 'All';
let activeSearchQuery = '';
let activeSortOption = 'featured';

let buyNowMode = false;
let buyNowModalShown = false;
let cachedCartProfile: Profile | null | undefined;
let activeCartUserId: string | null = null;
let activeCartItems: CartItem[] = [];
let cartListenersBound = false;
let isReconcilingCart = false;
let detailState: DetailState | null = null;
let detailLastFocus: Element | null = null;

/* ==========================================================================
   Cart State Management (Supabase Private Per-User Cart + Scoped Buy Now)
   ========================================================================== */

function itemKey(item: CartItem): string {
  return item.key || String(item.id);
}

function getCartItems(): CartItem[] {
  if (!activeCartUserId) return [];
  if (buyNowMode) {
    const item = getBuyNowItemForUser(activeCartUserId);
    return item ? [item] : [];
  }
  return activeCartItems;
}

function buildCartItem(product: Product, variant: ComputedVariant, quantity: number): CartItem {
  return {
    id: product.id,
    key: variant.key,
    name: variant.title,
    category: product.category,
    price: variant.price,
    originalPrice: variant.originalPrice,
    image: variant.image || product.image,
    quantity,
    variantLabel: variant.label,
    options: variant.options,
    ...(variant.heroDeal ? { heroDeal: true, heroSlideId: variant.heroSlideId } : {}),
  };
}

async function addToCart(
  product: Product,
  quantity = 1,
  triggerBtn: HTMLButtonElement | null = null,
  variant: ComputedVariant | null = null
): Promise<void> {
  const session = await getSession();
  const userId = session?.user?.id || null;
  if (!userId) {
    showToast('Please sign in to add items to your cart.', 'info');
    const nextUrl = `${window.location.pathname}${window.location.search}`;
    setTimeout(() => {
      window.location.href = getAuthPageUrl(nextUrl);
    }, 600);
    return;
  }

  const v = variant || computeVariant(product, defaultSelections(getProductConfig(product), product));
  if (v.stock <= 0) {
    showToast(`"${v.title}"${v.label ? ` (${v.label})` : ''} is currently out of stock.`, 'error');
    return;
  }

  const maxAllowed = getEffectiveCartMax(product, v.stock);
  if (maxAllowed <= 0) {
    showToast(`"${v.title}" is currently unavailable for cart.`, 'error');
    return;
  }

  const wasDisabled = triggerBtn?.disabled ?? false;
  if (triggerBtn) triggerBtn.disabled = true;

  try {
    activeCartUserId = userId;
    const cart = await loadUserCart(userId);
    activeCartItems = cart;

    const existingIndex = cart.findIndex((item) => itemKey(item) === v.key);
    const existingQty = existingIndex > -1 ? cart[existingIndex].quantity : 0;

    if (existingQty >= maxAllowed) {
      if (product.maxCartQty !== null && product.maxCartQty <= v.stock) {
        showToast(`Maximum Add to Cart limit is ${product.maxCartQty} for "${v.title}".`, 'info');
      } else {
        showToast(`Only ${v.stock} in stock for this variant.`, 'info');
      }
      return;
    }

    if (existingIndex === -1 && quantity > maxAllowed) {
      if (product.maxCartQty !== null && product.maxCartQty < v.stock) {
        showToast(`Maximum Add to Cart quantity is ${product.maxCartQty}. Please lower quantity to add to cart.`, 'info');
        return;
      }
      showToast(`Only ${v.stock} in stock for this variant.`, 'info');
      return;
    }

    let targetItem: CartItem;
    if (existingIndex > -1) {
      const nextQty = Math.min(maxAllowed, existingQty + quantity);
      if (nextQty < existingQty + quantity && product.maxCartQty !== null && maxAllowed === product.maxCartQty) {
        showToast(`Added up to Add to Cart limit (${product.maxCartQty}).`, 'info');
      }
      targetItem = { ...cart[existingIndex], quantity: nextQty };
    } else {
      targetItem = buildCartItem(product, v, Math.min(maxAllowed, quantity));
    }

    activeCartItems = await upsertUserCartItem(userId, targetItem);

    if (triggerBtn) {
      const originalText = triggerBtn.innerHTML;
      triggerBtn.classList.add('added');
      triggerBtn.innerHTML = `
        <svg viewBox="0 0 24 24" style="width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2.5;" aria-hidden="true">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        <span>Added</span>
      `;
      setTimeout(() => {
        triggerBtn.classList.remove('added');
        triggerBtn.innerHTML = originalText;
      }, 1400);
    }

    showToast(`Added "${v.title}"${v.label ? ` (${v.label})` : ''} to cart!`, 'success');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Unable to add item to cart.', 'error');
  } finally {
    if (triggerBtn) triggerBtn.disabled = wasDisabled;
  }
}

async function buyNow(
  product: Product,
  quantity: number,
  variant: ComputedVariant
): Promise<void> {
  const session = await getSession();
  const userId = session?.user?.id || null;
  if (!userId) {
    showToast('Please sign in to buy now.', 'info');
    const nextUrl = `${window.location.pathname}${window.location.search}`;
    setTimeout(() => {
      window.location.href = getAuthPageUrl(nextUrl);
    }, 600);
    return;
  }

  if (variant.stock <= 0) {
    showToast(`"${variant.title}"${variant.label ? ` (${variant.label})` : ''} is currently out of stock.`, 'error');
    return;
  }
  const maxBuyAllowed = getEffectiveBuyMax(product, variant.stock);
  if (quantity > maxBuyAllowed) {
    if (product.maxBuyQty !== null && product.maxBuyQty <= variant.stock) {
      showToast(`Maximum Buy Now quantity is ${product.maxBuyQty}. Please lower quantity to buy now.`, 'info');
    } else {
      showToast(`Only ${variant.stock} in stock for this variant.`, 'info');
    }
    return;
  }
  const safeQty = Math.min(maxBuyAllowed, Math.max(1, quantity));
  const item = buildCartItem(product, variant, safeQty);
  setBuyNowItemForUser(userId, item);
  const cartPath = isMobilePath() ? '/mobile/cart.html?buynow=1' : '/cart.html?buynow=1';
  if (isPageCacheRouterActive()) {
    void navigateCachedPage(cartPath);
  } else {
    window.location.href = cartPath;
  }
}

async function updateCartQuantity(key: string, newQty: number): Promise<void> {
  if (!activeCartUserId) return;
  if (buyNowMode) {
    const current = getBuyNowItemForUser(activeCartUserId);
    if (!current || itemKey(current) !== key) return;
    if (newQty <= 0) {
      setBuyNowItemForUser(activeCartUserId, null);
      showToast('Item removed from Buy Now', 'info');
    } else {
      setBuyNowItemForUser(activeCartUserId, { ...current, quantity: newQty });
    }
    window.dispatchEvent(new CustomEvent('cart-updated', { detail: { cart: getCartItems() } }));
    return;
  }
  try {
    if (newQty <= 0) {
      activeCartItems = await removeUserCartItem(activeCartUserId, key);
      showToast('Item removed from cart', 'info');
    } else {
      activeCartItems = await updateUserCartItemQty(activeCartUserId, key, newQty);
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Unable to update cart.', 'error');
  }
}

async function removeFromCart(key: string): Promise<void> {
  if (!activeCartUserId) return;
  if (buyNowMode) {
    setBuyNowItemForUser(activeCartUserId, null);
    window.dispatchEvent(new CustomEvent('cart-updated', { detail: { cart: [] } }));
    showToast('Item removed', 'info');
    return;
  }
  try {
    activeCartItems = await removeUserCartItem(activeCartUserId, key);
    showToast('Item removed from cart', 'info');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Unable to remove item.', 'error');
  }
}

async function clearCart(): Promise<void> {
  if (!activeCartUserId) return;
  try {
    await clearUserCart(activeCartUserId);
    activeCartItems = [];
    showToast('Your cart has been cleared', 'info');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Unable to clear cart.', 'error');
  }
}

/* ==========================================================================
   Products Fetching & Preserved Card UI
   ========================================================================== */

let activeProductsFetch: Promise<Product[]> | null = null;
let lastProductsFetchAt = 0;

function getCacheStoredTimestamp(): number {
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEYS.PRODUCTS);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { ts?: number };
    return typeof parsed?.ts === 'number' ? parsed.ts : 0;
  } catch {
    return 0;
  }
}

function isProductCacheInvalidated(): boolean {
  try {
    const dirtyAt = Number(window.localStorage.getItem(PRODUCTS_DIRTY_STORAGE_KEY) || '0');
    const cacheTs = getCacheStoredTimestamp();
    return Number.isFinite(dirtyAt) && dirtyAt > cacheTs;
  } catch {
    return false;
  }
}

async function fetchProducts(forceRefresh = false): Promise<Product[]> {
  const dirty = isProductCacheInvalidated();
  if (dirty) {
    invalidateCache(CACHE_KEYS.PRODUCTS, 'session');
  }

  const runLiveFetch = async (): Promise<Product[]> => {
    if (activeProductsFetch) return activeProductsFetch;
    activeProductsFetch = (async () => {
      try {
        const prevSerialized = JSON.stringify(allProducts);
        const { data, error } = await supabase
          .from('products')
          .select('*')
          .order('id', { ascending: true });

        if (error) {
          console.error('Failed to load products from Supabase:', error.message);
          return allProducts;
        }

        lastProductsFetchAt = Date.now();
        setCached(CACHE_KEYS.PRODUCTS, data || [], 'session');
        allProducts = ((data || []) as ProductRow[]).map(normalizeProduct);
        if (JSON.stringify(allProducts) !== prevSerialized) {
          document.dispatchEvent(new CustomEvent('shopyeah:products-updated', { detail: allProducts }));
        }
        return allProducts;
      } finally {
        activeProductsFetch = null;
      }
    })();
    return activeProductsFetch;
  };

  if (!forceRefresh && !dirty) {
    if (allProducts.length > 0) {
      if (Date.now() - lastProductsFetchAt > 15_000) {
        void runLiveFetch();
      }
      return allProducts;
    }
    const cached = getCached<ProductRow[]>(CACHE_KEYS.PRODUCTS, 5 * 60 * 1000, 'session');
    if (cached && cached.length > 0) {
      allProducts = cached.map(normalizeProduct);
      void runLiveFetch();
      return allProducts;
    }
  }

  return runLiveFetch();
}

function renderStars(rating: number): string {
  const fullStars = Math.floor(rating);
  let starsHtml = '';
  for (let i = 0; i < 5; i++) {
    if (i < fullStars) {
      starsHtml += `<svg viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
    } else {
      starsHtml += `<svg viewBox="0 0 24 24" style="opacity:0.3"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
    }
  }
  return starsHtml;
}

function getProductConfig(product: Product): ProductOptionsConfig | null {
  return product.optionsConfig;
}

function productHasOptions(product: Product): boolean {
  const config = getProductConfig(product);
  return Boolean(config && config.groups && config.groups.length > 0);
}

function renderMediaOrPlaceholder(
  src: string,
  alt: string,
  className: string,
  extraAttrs = '',
  objectPosition = '50% 50%',
  zoom = 1
): string {
  const clean = (src || '').trim();
  if (!clean) {
    return `<div class="media-placeholder ${className}-placeholder" role="img" aria-label="${escapeHtml(alt)}"></div>`;
  }
  const safeZoom = Number.isFinite(zoom) ? Math.min(2.5, Math.max(1, zoom)) : 1;
  const zoomStyle =
    className === 'product-image'
      ? `--img-zoom:${safeZoom};`
      : safeZoom !== 1
        ? `transform:scale(${safeZoom});`
        : '';
  return `<img src="${escapeHtml(clean)}" alt="${escapeHtml(alt)}" class="${className}" style="object-position:${escapeHtml(objectPosition)};${zoomStyle}" ${extraAttrs} onerror="this.outerHTML='<div class=&quot;media-placeholder ${className}-placeholder&quot; role=&quot;img&quot; aria-label=&quot;Image loading placeholder&quot;></div>'" />`;
}

/**
 * Exact preserved Product Card HTML matching original style.css & app.js
 */
function getVariantCombinationStock(product: Product, combo: ProductVariantCombination): number {
  if (typeof combo.stock === 'number' && Number.isFinite(combo.stock)) {
    return Math.max(0, Math.floor(combo.stock));
  }
  return Math.max(0, Math.floor(product.stock));
}

function getComboOptionValue(
  combo: ProductVariantCombination,
  groupName: string
): string {
  if (!combo.options) return '';
  const direct = combo.options[groupName] ?? combo.options[groupName.trim()];
  return String(direct ?? '').trim();
}

function getOptionValueTotalStock(
  product: Product,
  config: ProductOptionsConfig | null,
  groupName: string,
  val: ProductOptionValue
): number {
  if (typeof val.stock === 'number' && Number.isFinite(val.stock) && val.stock <= 0) {
    return 0;
  }
  const targetLabel = val.label.trim();
  const variants = config?.variants;
  if (Array.isArray(variants) && variants.length > 0) {
    const matching = variants.filter((c) => getComboOptionValue(c, groupName) === targetLabel);
    if (matching.length > 0) {
      return matching.reduce((sum, c) => sum + getVariantCombinationStock(product, c), 0);
    }
  }
  if (typeof val.stock === 'number' && Number.isFinite(val.stock)) {
    return Math.max(0, Math.floor(val.stock));
  }
  return Math.max(0, Math.floor(product.stock));
}

function isOptionValueAvailableForSelections(
  product: Product,
  config: ProductOptionsConfig | null,
  groupIndex: number,
  val: ProductOptionValue,
  selections: Record<string, string>
): boolean {
  const groups = config?.groups || [];
  const group = groups[groupIndex];
  if (!group) return false;

  if (typeof val.stock === 'number' && Number.isFinite(val.stock) && val.stock <= 0) {
    return false;
  }

  const targetLabel = val.label.trim();
  const variants = config?.variants;
  if (Array.isArray(variants) && variants.length > 0) {
    // Primary group (index 0) stays clickable as long as ANY combination using it has stock > 0.
    // Dependent groups (index > 0) require a stocked combination compatible with earlier selected groups.
    const matching = variants.filter((c) => {
      if (getComboOptionValue(c, group.name) !== targetLabel) return false;
      for (let i = 0; i < groupIndex; i++) {
        const prevGroup = groups[i];
        const prevSel = (selections[prevGroup.name] ?? '').trim();
        if (prevSel && getComboOptionValue(c, prevGroup.name) !== prevSel) return false;
      }
      return true;
    });
    if (matching.length > 0) {
      return matching.some((c) => getVariantCombinationStock(product, c) > 0);
    }
  }

  return getOptionValueTotalStock(product, config, group.name, val) > 0;
}

function isProductOutOfStock(product: Product): boolean {
  if (product.stock <= 0) return true;
  const config = getProductConfig(product);
  const groups = config?.groups || [];
  const variants = config?.variants || [];
  if (variants.length > 0) {
    return !variants.some((c) => getVariantCombinationStock(product, c) > 0);
  }
  if (groups.length > 0) {
    return groups.some((g) => g.values.length > 0 && g.values.every((v) => typeof v.stock === 'number' && v.stock <= 0));
  }
  return false;
}

function createProductCardHTML(product: Product): string {
  const hasOptions = productHasOptions(product);
  const outOfStock = isProductOutOfStock(product);
  const discountPercent =
    product.originalPrice && product.originalPrice > product.price
      ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
      : 0;

  return `
      <article class="product-card${outOfStock ? ' is-out-of-stock' : ''}" data-id="${product.id}" data-category="${escapeHtml(product.category)}">
        <div class="card-badges">
          <span class="badge-tag badge-category">${escapeHtml(product.category)}</span>
          ${
            outOfStock
              ? '<span class="badge-tag badge-out-of-stock">Out of Stock</span>'
              : product.badge
                ? `<span class="badge-tag badge-promo">${escapeHtml(product.badge)}</span>`
                : ''
          }
        </div>
        
        <div class="product-image-container" ${outOfStock ? 'aria-disabled="true"' : `data-open-product="${product.id}"`}>
          ${renderMediaOrPlaceholder(product.image, product.name, 'product-image', 'loading="lazy" width="300" height="300"', product.imagePosition, product.imageZoom)}
        </div>

        <div class="product-category-text">${escapeHtml(product.category)}</div>
        <h3 class="product-title" title="${escapeHtml(product.name)}"><button type="button" class="product-open-btn" ${outOfStock ? 'disabled aria-disabled="true"' : `data-open-product="${product.id}"`}>${escapeHtml(product.name)}</button></h3>

        <div class="product-rating" aria-label="Rated ${product.rating} out of 5 stars with ${product.reviews} reviews">
          <div class="stars-wrapper" aria-hidden="true">${renderStars(product.rating)}</div>
          <span class="rating-score">${product.rating.toFixed(1)}</span>
          <span class="rating-count">(${product.reviews})</span>
        </div>

        <div class="product-price-row">
          <span class="current-price">${formatPeso(product.price)}</span>
          ${
            product.originalPrice && product.originalPrice > product.price
              ? `
            <span class="original-price">${formatPeso(product.originalPrice)}</span>
            <span class="discount-pill">-${discountPercent}%</span>
          `
              : ''
          }
        </div>

        <button 
          type="button" 
          class="btn-add-cart" 
          data-product-id="${product.id}" 
          ${outOfStock ? 'disabled aria-disabled="true"' : ''}
          aria-label="${outOfStock ? `${escapeHtml(product.name)} is out of stock` : `${hasOptions ? 'Check' : 'Add'} ${escapeHtml(product.name)}${hasOptions ? '' : ' to cart'}`}"
        >
          ${
            outOfStock
              ? `Out of Stock`
              : hasOptions
                ? `Check`
                : `
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="9" cy="21" r="1"></circle>
            <circle cx="20" cy="21" r="1"></circle>
            <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
          </svg>
          Add to Cart`
          }
        </button>
      </article>
    `;
}

function attachProductGridEventListeners(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>('.btn-add-cart').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const productId = parseInt(btn.getAttribute('data-product-id') || '', 10);
      const product = allProducts.find((p) => p.id === productId);
      if (!product || isProductOutOfStock(product)) return;
      if (productHasOptions(product)) {
        openProductDetail(product.id, btn);
      } else {
        void addToCart(product, 1, btn);
      }
    });
  });

  container.querySelectorAll<HTMLElement>('[data-open-product]').forEach((el) => {
    el.addEventListener('click', () => {
      const pid = parseInt(el.getAttribute('data-open-product') || '', 10);
      const product = allProducts.find((p) => p.id === pid);
      if (!pid || (product && isProductOutOfStock(product))) return;
      openProductDetail(pid, el.matches('button') ? el : null);
    });
  });
}

/* ==========================================================================
   Preserved Product Detail Modal ("Check" View)
   ========================================================================== */

function defaultSelections(config: ProductOptionsConfig | null, product?: Product): Record<string, string> {
  const selections: Record<string, string> = {};
  const groups = (config && config.groups) || [];
  groups.forEach((group, gi) => {
    const pick = product
      ? group.values.find(
          (v) => v.default && isOptionValueAvailableForSelections(product, config, gi, v, selections)
        ) ||
        group.values.find((v) =>
          isOptionValueAvailableForSelections(product, config, gi, v, selections)
        ) ||
        group.values.find((v) => v.default) ||
        group.values[0]
      : group.values.find((v) => v.default) || group.values[0];
    if (pick) selections[group.name] = pick.label;
  });
  return selections;
}

function normalizeDependentSelections(
  product: Product,
  config: ProductOptionsConfig | null,
  selections: Record<string, string>
): void {
  const groups = (config && config.groups) || [];
  groups.forEach((group, gi) => {
    const cur = group.values.find((v) => v.label === selections[group.name]);
    if (cur && isOptionValueAvailableForSelections(product, config, gi, cur, selections)) {
      return;
    }
    const nextAvail = group.values.find((v) =>
      isOptionValueAvailableForSelections(product, config, gi, v, selections)
    );
    if (nextAvail) {
      selections[group.name] = nextAvail.label;
    }
  });
}

function findMatchingVariantCombination(
  config: ProductOptionsConfig | null,
  selections: Record<string, string>
): ProductVariantCombination | null {
  const variants = config?.variants;
  if (!variants || !variants.length) return null;
  return (
    variants.find((v) => {
      const entries = Object.entries(v.options || {});
      return (
        entries.length > 0 &&
        entries.every(
          ([k, val]) => (selections[k] ?? selections[k.trim()] ?? '').trim() === String(val ?? '').trim()
        )
      );
    }) || null
  );
}

function computeVariant(
  product: Product,
  selections: Record<string, string>,
  heroDealOverride: HeroDealOverride | null = null
): ComputedVariant {
  const config = getProductConfig(product);
  const options: Record<string, string> = {};
  const labels: string[] = [];
  const matchedValues: Array<{ groupKind: 'color' | 'chip'; value: ProductOptionValue }> = [];
  let delta = 0;

  ((config && config.groups) || []).forEach((group) => {
    const value =
      group.values.find((v) => v.label === selections[group.name]) || group.values[0];
    if (value) {
      options[group.name] = value.label;
      labels.push(value.label);
      delta += Number(value.delta || 0);
      matchedValues.push({ groupKind: group.kind, value });
    }
  });

  const combo = findMatchingVariantCombination(config, options);
  const comboPrice =
    combo && typeof combo.price === 'number' && Number.isFinite(combo.price) ? combo.price : null;

  const basePrice = heroDealOverride
    ? comboPrice !== null
      ? heroDealOverride.price + (comboPrice - product.price)
      : heroDealOverride.price + delta
    : comboPrice !== null
      ? comboPrice
      : product.price + delta;

  const originalDelta = comboPrice !== null ? comboPrice - product.price : delta;
  const comboOriginal =
    combo && typeof combo.originalPrice === 'number' && Number.isFinite(combo.originalPrice)
      ? combo.originalPrice
      : null;
  const originalBase = heroDealOverride
    ? Math.max(comboOriginal ?? product.originalPrice ?? product.price, product.price) + originalDelta
    : comboOriginal !== null
      ? comboOriginal
      : (product.originalPrice || product.price) + originalDelta;
  const dealMarker = heroDealOverride ? `hero:${heroDealOverride.slideId}` : '';

  const colorImg = matchedValues.find((m) => m.groupKind === 'color' && m.value.image_url?.trim())?.value.image_url?.trim();
  const anyOptImg = matchedValues.find((m) => m.value.image_url?.trim())?.value.image_url?.trim();
  const image = combo?.image_url?.trim() || colorImg || anyOptImg || product.image;

  const chipDesc = matchedValues.find((m) => m.groupKind === 'chip' && m.value.description?.trim())?.value.description?.trim();
  const anyOptDesc = matchedValues.find((m) => m.value.description?.trim())?.value.description?.trim();
  const description = combo?.description?.trim() || chipDesc || anyOptDesc || product.description || '';
  const badge = combo?.badge?.trim() || product.badge || '';

  let stock = product.stock;
  if (combo && typeof combo.stock === 'number' && Number.isFinite(combo.stock)) {
    stock = Math.max(0, Math.floor(combo.stock));
  } else {
    const optStocks = matchedValues
      .map((m) => m.value.stock)
      .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
    if (optStocks.length > 0) {
      stock = Math.max(0, Math.floor(Math.min(...optStocks)));
    }
  }

  return {
    key: [product.id, ...(dealMarker ? [dealMarker] : []), ...labels].join('|'),
    title: (config && config.title) || product.name,
    options,
    label: labels.join(', '),
    price: Math.max(0, basePrice),
    originalPrice: Math.max(0, originalBase),
    image,
    description,
    badge,
    stock,
    heroDeal: Boolean(heroDealOverride),
    heroSlideId: heroDealOverride?.slideId,
  };
}

function formatDelta(delta?: number): string {
  if (!delta) return '';
  return (delta > 0 ? '+' : '−') + formatPeso(Math.abs(delta));
}

function ensureDetailModal(): HTMLElement {
  let overlay = document.getElementById('product-detail-modal');
  if (overlay) return overlay;

  overlay = document.createElement('div');
  overlay.id = 'product-detail-modal';
  overlay.className = 'modal-overlay pd-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'pd-title');
  overlay.innerHTML = `
      <div class="modal-content pd-content">
        <button type="button" class="modal-close-btn pd-close" id="pd-close" aria-label="Close product details">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
        <div id="pd-body"></div>
      </div>
    `;
  document.body.appendChild(overlay);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeProductDetail();
  });
  overlay.querySelector('#pd-close')?.addEventListener('click', closeProductDetail);

  overlay.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement | null;
    if (!input || !detailState) return;
    if (input.matches('input[data-group]')) {
      if (input.disabled) return;
      const groupName = input.getAttribute('data-group');
      if (groupName) {
        detailState.selections[groupName] = input.value;
        normalizeDependentSelections(detailState.product, detailState.config, detailState.selections);
      }
      updateDetailDynamic();
    } else if (input.id === 'pd-qty-input') {
      const v = computeVariant(
        detailState.product,
        detailState.selections,
        detailState.heroDealOverride || null
      );
      const maxAllowed = getModalInputMax(detailState.product, v.stock);
      let val = parseInt(input.value, 10);
      if (isNaN(val) || val < 1) {
        val = maxAllowed > 0 ? 1 : 0;
      } else if (maxAllowed > 0 && val > maxAllowed) {
        val = maxAllowed;
        showToast(
          maxAllowed < v.stock ? `Maximum allowed quantity is ${maxAllowed}` : `Only ${maxAllowed} in stock`,
          'info'
        );
      } else if (maxAllowed === 0) {
        val = 0;
      }
      detailState.qty = val;
      input.value = String(val);
      updateDetailDynamic();
    }
  });

  overlay.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement | null;
    if (input && input.id === 'pd-qty-input' && detailState) {
      const v = computeVariant(
        detailState.product,
        detailState.selections,
        detailState.heroDealOverride || null
      );
      const maxAllowed = getModalInputMax(detailState.product, v.stock);
      let val = parseInt(input.value, 10);
      if (!isNaN(val) && val >= 1) {
        if (maxAllowed > 0 && val > maxAllowed) {
          val = maxAllowed;
          input.value = String(maxAllowed);
          showToast(
            maxAllowed < v.stock ? `Maximum allowed quantity is ${maxAllowed}` : `Only ${maxAllowed} in stock`,
            'info'
          );
        }
        detailState.qty = val;
        const totalEl = document.getElementById('pd-total');
        if (totalEl) totalEl.textContent = formatPeso(v.price * val);
        const decBtn = document.getElementById('pd-qty-dec') as HTMLButtonElement | null;
        const incBtn = document.getElementById('pd-qty-inc') as HTMLButtonElement | null;
        if (decBtn) decBtn.disabled = val <= 1 || maxAllowed <= 0;
        if (incBtn) incBtn.disabled = maxAllowed <= 0 || val >= maxAllowed;
      }
    }
  });

  overlay.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (target && target.id === 'pd-qty-input' && e.key === 'Enter') {
      e.preventDefault();
      target.blur();
    }
  });

  overlay.addEventListener('click', (e) => {
    if (!detailState) return;
    const target = e.target as HTMLElement;
    if (target.closest('.is-out-of-stock')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const qtyBtn = target.closest('[data-pd-qty]');
    if (qtyBtn) {
      const v = computeVariant(
        detailState.product,
        detailState.selections,
        detailState.heroDealOverride || null
      );
      const maxAllowed = getModalInputMax(detailState.product, v.stock);
      if (maxAllowed <= 0) return;
      const step = qtyBtn.getAttribute('data-pd-qty') === 'inc' ? 1 : -1;
      detailState.qty = Math.min(maxAllowed, Math.max(1, detailState.qty + step));
      const qtyInput = document.getElementById('pd-qty-input') as HTMLInputElement | null;
      if (qtyInput) qtyInput.value = String(detailState.qty);
      updateDetailDynamic();
      return;
    }

    const addBtn = target.closest('#pd-add') as HTMLButtonElement | null;
    if (addBtn) {
      const { product, selections, heroDealOverride } = detailState;
      const v = computeVariant(product, selections, heroDealOverride || null);
      const maxAllowed = getModalInputMax(product, v.stock);
      const qtyInput = document.getElementById('pd-qty-input') as HTMLInputElement | null;
      if (qtyInput && maxAllowed > 0) {
        const val = parseInt(qtyInput.value, 10);
        if (!isNaN(val) && val >= 1) {
          detailState.qty = Math.min(maxAllowed, Math.max(1, val));
        }
      }
      void addToCart(product, detailState.qty, addBtn, v);
      return;
    }

    if (target.closest('#pd-buy')) {
      const { product, selections, heroDealOverride } = detailState;
      const v = computeVariant(product, selections, heroDealOverride || null);
      const maxAllowed = getModalInputMax(product, v.stock);
      const qtyInput = document.getElementById('pd-qty-input') as HTMLInputElement | null;
      if (qtyInput && maxAllowed > 0) {
        const val = parseInt(qtyInput.value, 10);
        if (!isNaN(val) && val >= 1) {
          detailState.qty = Math.min(maxAllowed, Math.max(1, val));
        }
      }
      void buyNow(product, detailState.qty, v);
    }
  });

  document.addEventListener('shopyeah:products-updated', () => {
    if (!detailState) return;
    const latest = allProducts.find((p) => p.id === detailState!.product.id);
    if (!latest) return;
    detailState.product = latest;
    detailState.config = getProductConfig(latest);
    normalizeDependentSelections(latest, detailState.config, detailState.selections);
    updateDetailDynamic();
  });

  document.addEventListener('keydown', (e) => {
    if (!overlay?.classList.contains('is-active')) return;
    if (e.key === 'Escape') {
      closeProductDetail();
      return;
    }
    if (e.key === 'Tab') {
      const focusable = overlay.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href]'
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  return overlay;
}

function buildDetailHTML(state: DetailState): string {
  const { product, config } = state;
  const title = (config && config.title) || product.name;

  const groupsHtml = ((config && config.groups) || [])
    .map((group, gi) => {
      const selected = state.selections[group.name];
      const items = group.values
        .map((v) => {
          const available = isOptionValueAvailableForSelections(product, config, gi, v, state.selections);
          const checked = v.label === selected ? 'checked' : '';
          const disabledAttr = available ? '' : 'disabled aria-disabled="true"';
          const oosClass = available ? '' : ' is-out-of-stock';
          const titleText = available ? v.label : `${v.label} (Out of Stock)`;
          const common = `type="radio" name="pd-opt-${gi}" value="${escapeHtml(v.label)}" data-group="${escapeHtml(group.name)}" ${checked} ${disabledAttr}`;
          if (group.kind === 'color') {
            return `
                <label class="pd-swatch${oosClass}" title="${escapeHtml(titleText)}">
                  <input ${common} aria-label="${escapeHtml(titleText)}">
                  <span class="pd-swatch-face" style="background:${escapeHtml(v.hex || '#cbd5e1')}"></span>
                </label>`;
          }
          const delta = formatDelta(v.delta);
          return `
              <label class="pd-chip${oosClass}" title="${escapeHtml(titleText)}">
                <input ${common}>
                <span class="pd-chip-face">
                  <span class="pd-chip-label">${escapeHtml(v.label)}</span>
                  ${available ? (delta ? `<span class="pd-chip-delta">${delta}</span>` : '') : `<span class="pd-chip-delta">Out of stock</span>`}
                </span>
              </label>`;
        })
        .join('');

      return `
          <div class="pd-group" role="radiogroup" aria-labelledby="pd-group-${gi}">
            <div class="pd-group-head">
              <span class="pd-group-name" id="pd-group-${gi}">${escapeHtml(group.name)}</span>
              <span class="pd-group-value" data-selected-for="${escapeHtml(group.name)}">${escapeHtml(selected)}</span>
            </div>
            <div class="pd-options ${group.kind === 'color' ? 'pd-options-color' : 'pd-options-chip'}">${items}</div>
          </div>`;
    })
    .join('');

  return `
      <div class="pd-layout">
        <div class="pd-media">
          <div class="pd-badges" id="pd-badges">
            ${product.badge ? `<span class="badge-tag badge-promo">${escapeHtml(product.badge)}</span>` : ''}
          </div>
          <div id="pd-media-slot" style="width:100%;display:flex;align-items:center;justify-content:center;">
            ${renderMediaOrPlaceholder(product.image, title, 'pd-image', '', product.imagePosition, product.imageZoom)}
          </div>
        </div>

        <div class="pd-info">
          <div class="product-category-text">${escapeHtml(product.category)}</div>
          <h2 class="pd-title" id="pd-title">${escapeHtml(title)}</h2>

          <div class="product-rating" aria-label="Rated ${product.rating} out of 5 stars with ${product.reviews} reviews">
            <div class="stars-wrapper" aria-hidden="true">${renderStars(product.rating)}</div>
            <span class="rating-score">${product.rating.toFixed(1)}</span>
            <span class="rating-count">(${product.reviews} reviews)</span>
          </div>

          <div class="pd-price-row" aria-live="polite">
            <span class="pd-price" id="pd-price"></span>
            <span class="original-price" id="pd-original"></span>
            <span class="discount-pill" id="pd-discount"></span>
          </div>

          <p class="pd-desc" id="pd-desc">${escapeHtml(product.description || '')}</p>

          ${groupsHtml ? `<div class="pd-groups">${groupsHtml}</div>` : ''}

          <div class="pd-qty-row">
            <div class="pd-qty-label-wrap">
              <span class="pd-group-name" id="pd-qty-label">Quantity</span>
              <span class="pd-stock-badge" id="pd-stock-badge"></span>
              <span class="pd-limits-note" id="pd-limits-note" hidden></span>
            </div>
            <div class="pd-qty" role="group" aria-labelledby="pd-qty-label">
              <button type="button" class="pd-qty-btn" data-pd-qty="dec" id="pd-qty-dec" aria-label="Decrease quantity">−</button>
              <input type="number" class="pd-qty-input" id="pd-qty-input" min="1" ${product.stock > 0 ? `max="${Math.max(1, getModalInputMax(product, product.stock))}"` : ''} value="${state.qty || 1}" aria-label="Quantity">
              <button type="button" class="pd-qty-btn" data-pd-qty="inc" id="pd-qty-inc" aria-label="Increase quantity">+</button>
            </div>
          </div>

          <div class="pd-actions">
            <div class="pd-total-row">
              <span>Total</span>
              <strong id="pd-total"></strong>
            </div>
            <div class="pd-buttons">
              <button type="button" class="btn btn-secondary btn-lg pd-btn" id="pd-add" ${product.stock <= 0 ? 'disabled' : ''}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle>
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
                </svg>
                <span>${product.stock <= 0 ? 'Out of Stock' : 'Add to Cart'}</span>
              </button>
              <button type="button" class="btn btn-lg pd-btn" id="pd-buy" ${product.stock <= 0 ? 'disabled' : ''}>Buy Now</button>
            </div>
            <p class="pd-perks">Official warranty. Free shipping on orders over ${formatPeso(FREE_SHIPPING_THRESHOLD)}. COD (up to ${formatPeso(COD_MAX_AMOUNT)}), QR Ph, GCash, Maya or card.</p>
          </div>
        </div>
      </div>
    `;
}

function updateDetailDynamic(): void {
  if (!detailState) return;
  const { product, config, selections, heroDealOverride } = detailState;
  const v = computeVariant(product, selections, heroDealOverride || null);
  const maxAllowed = getModalInputMax(product, v.stock);
  if (maxAllowed === 0) {
    detailState.qty = 0;
  } else {
    if (detailState.qty < 1) detailState.qty = 1;
    if (detailState.qty > maxAllowed) detailState.qty = maxAllowed;
  }
  const qty = detailState.qty;
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;

  // Refresh availability & disabled states on every option swatch/chip
  ((config && config.groups) || []).forEach((group, gi) => {
    const selectedLabel = selections[group.name] || '';
    document
      .querySelectorAll<HTMLInputElement>(`#product-detail-modal input[name="pd-opt-${gi}"]`)
      .forEach((radio) => {
        const valObj = group.values.find((gv) => gv.label === radio.value);
        if (!valObj) return;
        const available = isOptionValueAvailableForSelections(product, config, gi, valObj, selections);
        radio.disabled = !available;
        radio.checked = radio.value === selectedLabel;
        if (available) radio.removeAttribute('aria-disabled');
        else radio.setAttribute('aria-disabled', 'true');

        const labelEl = radio.closest('label');
        if (labelEl) {
          labelEl.classList.toggle('is-out-of-stock', !available);
          labelEl.title = available ? valObj.label : `${valObj.label} (Out of Stock)`;
          const deltaEl = labelEl.querySelector('.pd-chip-delta');
          if (deltaEl && group.kind !== 'color') {
            deltaEl.textContent = available ? formatDelta(valObj.delta) : 'Out of stock';
          }
        }
      });
  });

  const mediaSlot = byId('pd-media-slot');
  if (mediaSlot && mediaSlot.dataset.currentImage !== v.image) {
    mediaSlot.dataset.currentImage = v.image;
    const isBaseImage = v.image === product.image;
    mediaSlot.innerHTML = renderMediaOrPlaceholder(
      v.image,
      v.title,
      'pd-image',
      '',
      isBaseImage ? product.imagePosition : '50% 50%',
      isBaseImage ? product.imageZoom : 1
    );
  }

  const badgesEl = byId('pd-badges');
  if (badgesEl) {
    badgesEl.innerHTML = v.badge
      ? `<span class="badge-tag badge-promo">${escapeHtml(v.badge)}</span>`
      : '';
  }

  const descEl = byId('pd-desc');
  if (descEl) {
    descEl.textContent = v.description || product.description || '';
  }

  const stockBadge = byId('pd-stock-badge');
  if (stockBadge) {
    stockBadge.textContent = v.stock > 0 ? `${v.stock} in stock` : 'Out of Stock';
    stockBadge.classList.toggle('is-out', v.stock <= 0);
  }
  const limitsNote = byId('pd-limits-note');
  if (limitsNote) {
    const parts: string[] = [];
    if (product.maxCartQty !== null) parts.push(`Cart max ${product.maxCartQty}`);
    if (product.maxBuyQty !== null) parts.push(`Buy Now max ${product.maxBuyQty}`);
    if (parts.length > 0 && v.stock > 0) {
      limitsNote.textContent = `(${parts.join(' · ')})`;
      limitsNote.hidden = false;
    } else {
      limitsNote.textContent = '';
      limitsNote.hidden = true;
    }
  }

  const priceEl = byId('pd-price');
  if (priceEl) priceEl.textContent = formatPeso(v.price);

  const hasDiscount = v.originalPrice > v.price;
  const original = byId('pd-original');
  const pill = byId('pd-discount');
  if (original && pill) {
    original.hidden = !hasDiscount;
    pill.hidden = !hasDiscount;
    if (hasDiscount) {
      original.textContent = formatPeso(v.originalPrice);
      pill.textContent =
        '-' + Math.round(((v.originalPrice - v.price) / v.originalPrice) * 100) + '%';
    }
  }

  const totalEl = byId('pd-total');
  if (totalEl) totalEl.textContent = formatPeso(v.price * Math.max(0, qty));

  const qtyInput = byId<HTMLInputElement>('pd-qty-input');
  if (qtyInput) {
    qtyInput.max = String(Math.max(0, maxAllowed));
    qtyInput.disabled = v.stock <= 0;
    if (document.activeElement !== qtyInput) {
      qtyInput.value = String(v.stock > 0 ? qty : 0);
    }
  }
  const decBtn = byId<HTMLButtonElement>('pd-qty-dec');
  const incBtn = byId<HTMLButtonElement>('pd-qty-inc');
  if (decBtn) decBtn.disabled = qty <= 1 || v.stock <= 0;
  if (incBtn) incBtn.disabled = qty >= maxAllowed || v.stock <= 0;

  const addBtn = byId<HTMLButtonElement>('pd-add');
  const buyBtn = byId<HTMLButtonElement>('pd-buy');
  if (addBtn) {
    const cartCap = getEffectiveCartMax(product, v.stock);
    addBtn.disabled = v.stock <= 0 || cartCap <= 0;
    const labelSpan = addBtn.querySelector('span');
    if (labelSpan) labelSpan.textContent = v.stock <= 0 ? 'Out of Stock' : 'Add to Cart';
  }
  if (buyBtn) {
    const buyCap = getEffectiveBuyMax(product, v.stock);
    buyBtn.disabled = v.stock <= 0 || buyCap <= 0;
  }

  document.querySelectorAll<HTMLElement>('#product-detail-modal [data-selected-for]').forEach((el) => {
    const key = el.getAttribute('data-selected-for') || '';
    el.textContent = selections[key] || '';
  });
}

function openProductDetail(
  productId: number,
  triggerEl: Element | null = null,
  heroDealOverride: HeroDealOverride | null = null
): void {
  const product = allProducts.find((p) => p.id === productId);
  if (!product || isProductOutOfStock(product)) return;

  const overlay = ensureDetailModal();
  const config = getProductConfig(product);
  detailState = {
    product,
    config,
    selections: defaultSelections(config, product),
    qty: 1,
    heroDealOverride,
  };
  detailLastFocus = triggerEl || document.activeElement;

  const body = document.getElementById('pd-body');
  if (body) body.innerHTML = buildDetailHTML(detailState);
  updateDetailDynamic();

  const content = overlay.querySelector<HTMLElement>('.pd-content');
  if (content) content.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  overlay.classList.add('is-active');
  (overlay.querySelector('#pd-close') as HTMLElement | null)?.focus();
  void fetchProducts(true);
}

function closeProductDetail(): void {
  const overlay = document.getElementById('product-detail-modal');
  if (!overlay) return;
  overlay.classList.remove('is-active');
  document.body.style.overflow = '';
  detailState = null;
  if (detailLastFocus && typeof (detailLastFocus as HTMLElement).focus === 'function') {
    (detailLastFocus as HTMLElement).focus();
  }
}

/* ==========================================================================
   Home & Catalog Controllers (index.html, product.html, mobile/*)
   ========================================================================== */

async function initHomePage(): Promise<void> {
  const featuredGrid = document.getElementById('featured-product-grid');
  const heroCard = document.getElementById('hero-featured-card');
  const heroTrack = document.getElementById('hero-carousel-track');
  const heroViewport = document.getElementById('hero-carousel-viewport');
  const heroPrevBtn = document.getElementById('hero-carousel-prev') as HTMLButtonElement | null;
  const heroNextBtn = document.getElementById('hero-carousel-next') as HTMLButtonElement | null;
  const heroDots = document.getElementById('hero-carousel-dots');
  const legacyHeroDealBtn = document.getElementById('hero-view-deal-btn');
  if (!featuredGrid && !heroTrack && !legacyHeroDealBtn) return;

  await fetchProducts();

  // Sync live category product counts on home category cards
  const syncCategoryCounts = () => {
    document.querySelectorAll<HTMLElement>('.category-card').forEach((card) => {
      const href = card.getAttribute('href') || '';
      const match = href.match(/category=([^&]+)/i);
      if (!match) return;
      const catName = decodeURIComponent(match[1]);
      const count = allProducts.filter((p) => p.category.toLowerCase() === catName.toLowerCase()).length;
      const span = card.querySelector('span');
      if (span && allProducts.length > 0) {
        span.textContent = `${count} Product${count === 1 ? '' : 's'}`;
      }
    });
  };
  syncCategoryCounts();

  interface HeroCarouselController {
    slideCount: number;
    trackIndex: number;
    intervalSec: number;
    paused: boolean;
    lastSwipeEndAt: number;
    timerId: number | null;
    snapTimerId: number | null;
    goNext: () => void;
    goPrev: () => void;
    goToSlide: (realIdx: number) => void;
    goToTrack: (idx: number, animate: boolean) => void;
    restartTimer: () => void;
    stopTimer: () => void;
  }

  const carousel: HeroCarouselController = {
    slideCount: 1,
    trackIndex: 0,
    intervalSec: 5,
    paused: false,
    lastSwipeEndAt: 0,
    timerId: null,
    snapTimerId: null,
    goNext: () => {},
    goPrev: () => {},
    goToSlide: () => {},
    goToTrack: () => {},
    restartTimer: () => {},
    stopTimer: () => {},
  };

  const resolveHeroProduct = (rawId: string): Product | undefined => {
    const clean = (rawId || '1').trim();
    return (
      allProducts.find(
        (p) =>
          String(p.id) === clean ||
          formatProductCode(p.id, p.productCode).toUpperCase() === clean.toUpperCase()
      ) || allProducts[0]
    );
  };

  const formatSlidePriceDisplay = (rawPrice: string, product?: Product): string => {
    const trimmed = rawPrice.trim();
    if (trimmed) {
      const numeric = parsePesoPrice(trimmed);
      if (numeric !== null && !trimmed.includes('₱') && !/php/i.test(trimmed)) {
        return formatPeso(numeric);
      }
      return trimmed;
    }
    return product ? formatPeso(product.price) : '';
  };

  const buildSlideHTML = (item: HeroFeaturedItem, isClone = false): string => {
    const product = resolveHeroProduct(item.product_id);
    const title = item.title || product?.name || 'Featured Product';
    const outOfStock = product ? isProductOutOfStock(product) : false;
    const badge = outOfStock ? 'Out of Stock' : item.badge_label || product?.badge || '';
    const displayPrice = formatSlidePriceDisplay(item.price, product);
    const mediaHtml = renderMediaOrPlaceholder(
      product?.image || '',
      title,
      'hero-card-img',
      'draggable="false"',
      product?.imagePosition || '50% 50%',
      product?.imageZoom || 1
    );

    const badgeStyleAttr = buildInlineTextStyleAttr(item.badge_style);
    const titleStyleAttr = buildInlineTextStyleAttr(item.title_style);
    const priceStyleAttr = buildInlineTextStyleAttr(item.price_style);

    return `
      <div class="hero-slide${outOfStock ? ' is-out-of-stock' : ''}" ${isClone ? 'aria-hidden="true"' : ''}>
        <div class="hero-card-media">${mediaHtml}</div>
        <div class="hero-card-meta">
          <div>
            ${badge ? `<span class="hero-card-badge${outOfStock ? ' is-out-of-stock' : ''}"${badgeStyleAttr}>${escapeHtml(badge)}</span>` : ''}
            <div class="hero-card-title"${titleStyleAttr}>${escapeHtml(title)}</div>
          </div>
          <div class="hero-card-price"${priceStyleAttr}>${escapeHtml(displayPrice)}</div>
        </div>
      </div>
    `;
  };

  let activeHeroItems: HeroFeaturedItem[] = [];
  const heroDealBtn = document.getElementById('hero-view-deal-btn') as HTMLButtonElement | null;

  const syncSteadyDealButton = (realIdx: number) => {
    if (!heroDealBtn || !activeHeroItems.length) return;
    const item = activeHeroItems[realIdx] || activeHeroItems[0];
    const product = resolveHeroProduct(item.product_id);
    const outOfStock = product ? isProductOutOfStock(product) : false;
    const productId = product ? product.id : parseInt(item.product_id, 10) || 1;
    const parsedOverride = parsePesoPrice(item.price);
    heroDealBtn.setAttribute('data-open-product', String(productId));
    heroDealBtn.setAttribute('data-hero-slide-id', item.id);
    heroDealBtn.setAttribute('data-hero-deal-price', parsedOverride !== null ? String(parsedOverride) : '');
    heroDealBtn.disabled = outOfStock;
    heroDealBtn.classList.toggle('is-out-of-stock', outOfStock);
    heroDealBtn.textContent = outOfStock ? 'Out of Stock' : 'View Deal';
  };

  const syncHeroCarousel = (cmsContent?: LandingContentMap) => {
    if (!heroTrack) return;
    const content = cmsContent && Object.keys(cmsContent).length ? cmsContent : getLatestLandingContent();
    const items = parseHeroFeaturedItems(content);
    activeHeroItems = items;
    const intervalSec = parseHeroCarouselInterval(content.hero_carousel_interval);

    carousel.stopTimer();
    if (carousel.snapTimerId !== null) {
      window.clearTimeout(carousel.snapTimerId);
      carousel.snapTimerId = null;
    }

    const count = items.length;
    carousel.slideCount = count;
    carousel.intervalSec = intervalSec;

    if (count <= 1) {
      heroTrack.innerHTML = buildSlideHTML(items[0]);
      carousel.trackIndex = 0;
      heroTrack.style.transition = 'none';
      heroTrack.style.transform = 'translate3d(0%, 0, 0)';
      if (heroPrevBtn) heroPrevBtn.hidden = true;
      if (heroNextBtn) heroNextBtn.hidden = true;
      if (heroDots) {
        heroDots.innerHTML = '';
        heroDots.hidden = true;
      }
      syncSteadyDealButton(0);
      return;
    }

    // Clone last slide before index 0 and first slide after index N-1 for seamless swipe-left wrap
    const firstClone = buildSlideHTML(items[0], true);
    const lastClone = buildSlideHTML(items[count - 1], true);
    heroTrack.innerHTML = lastClone + items.map((it) => buildSlideHTML(it, false)).join('') + firstClone;

    if (heroPrevBtn) heroPrevBtn.hidden = false;
    if (heroNextBtn) heroNextBtn.hidden = false;
    if (heroDots) {
      heroDots.hidden = false;
      heroDots.innerHTML = items
        .map(
          (it, idx) =>
            `<button type="button" class="hero-carousel-dot${idx === 0 ? ' active' : ''}" data-hero-dot="${idx}" aria-label="Show featured product ${idx + 1}: ${escapeHtml(it.title || 'Product')}"></button>`
        )
        .join('');
    }

    const updateDots = (realIdx: number) => {
      if (!heroDots) return;
      heroDots.querySelectorAll<HTMLButtonElement>('.hero-carousel-dot').forEach((dot, idx) => {
        dot.classList.toggle('active', idx === realIdx);
      });
    };

    let currentTranslatePct = 0;

    const setTrackTransform = (idx: number, animate: boolean) => {
      const targetPct = -(idx * 100);
      if (animate) {
        const dur = window.getComputedStyle(heroTrack).transitionDuration;
        const cssDisabled = !dur || dur === '0s' || dur === '0ms';
        if (cssDisabled && typeof heroTrack.animate === 'function') {
          heroTrack.style.transition = 'none';
          const fromTransform = `translate3d(${currentTranslatePct}%, 0, 0)`;
          const toTransform = `translate3d(${targetPct}%, 0, 0)`;
          heroTrack.animate([{ transform: fromTransform }, { transform: toTransform }], {
            duration: 450,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards',
          });
        } else {
          heroTrack.style.transition = 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)';
        }
      } else {
        heroTrack.style.transition = 'none';
        if (typeof heroTrack.getAnimations === 'function') {
          heroTrack.getAnimations().forEach((a) => a.cancel());
        }
      }
      currentTranslatePct = targetPct;
      heroTrack.style.transform = `translate3d(${targetPct}%, 0, 0)`;
    };

    const normalizeIfCloned = () => {
      if (carousel.trackIndex >= count + 1) {
        carousel.trackIndex = 1;
        setTrackTransform(1, false);
        void heroTrack.offsetWidth;
      } else if (carousel.trackIndex <= 0) {
        carousel.trackIndex = count;
        setTrackTransform(count, false);
        void heroTrack.offsetWidth;
      }
    };

    carousel.goToTrack = (idx: number, animate: boolean) => {
      carousel.trackIndex = idx;
      if (animate) {
        window.requestAnimationFrame(() => {
          setTrackTransform(idx, true);
        });
      } else {
        setTrackTransform(idx, false);
      }
      const realIdx = ((idx - 1) % count + count) % count;
      updateDots(realIdx);
      syncSteadyDealButton(realIdx);

      if (carousel.snapTimerId !== null) {
        window.clearTimeout(carousel.snapTimerId);
        carousel.snapTimerId = null;
      }
      if (animate && (idx <= 0 || idx >= count + 1)) {
        carousel.snapTimerId = window.setTimeout(() => {
          normalizeIfCloned();
          carousel.snapTimerId = null;
        }, 470);
      }
    };

    carousel.goNext = () => {
      normalizeIfCloned();
      carousel.goToTrack(carousel.trackIndex + 1, true);
    };

    carousel.goPrev = () => {
      normalizeIfCloned();
      carousel.goToTrack(carousel.trackIndex - 1, true);
    };

    carousel.goToSlide = (realIdx: number) => {
      const clamped = Math.max(0, Math.min(count - 1, realIdx));
      carousel.goToTrack(clamped + 1, true);
    };

    carousel.stopTimer = () => {
      if (carousel.timerId !== null) {
        window.clearInterval(carousel.timerId);
        carousel.timerId = null;
      }
    };

    carousel.restartTimer = () => {
      carousel.stopTimer();
      if (count > 1 && intervalSec > 0) {
        carousel.timerId = window.setInterval(() => {
          if (!carousel.paused && !document.hidden && heroTrack.isConnected) {
            carousel.goNext();
          }
        }, intervalSec * 1000);
      }
    };

    carousel.trackIndex = 1;
    setTrackTransform(1, false);
    updateDots(0);
    syncSteadyDealButton(0);
    carousel.restartTimer();
  };

  if (heroDealBtn && !heroDealBtn.dataset.dealBound) {
    heroDealBtn.dataset.dealBound = 'true';
    heroDealBtn.addEventListener('click', () => {
      if (heroDealBtn.disabled) return;
      const pid = parseInt(heroDealBtn.getAttribute('data-open-product') || '1', 10);
      const rawDealPrice = heroDealBtn.getAttribute('data-hero-deal-price');
      const slideId = heroDealBtn.getAttribute('data-hero-slide-id') || 'slide-1';
      const parsedDeal = rawDealPrice ? parsePesoPrice(rawDealPrice) : null;
      const override: HeroDealOverride | null =
        parsedDeal !== null ? { price: parsedDeal, slideId } : null;
      openProductDetail(pid, heroDealBtn, override);
    });
  }

  if (heroTrack && !heroTrack.dataset.carouselBound) {
    heroTrack.dataset.carouselBound = 'true';

    heroTrack.addEventListener('transitionend', (e) => {
      if (e.target !== heroTrack || e.propertyName !== 'transform') return;
      if (carousel.slideCount <= 1) return;
      if (carousel.trackIndex >= carousel.slideCount + 1) {
        carousel.goToTrack(1, false);
      } else if (carousel.trackIndex <= 0) {
        carousel.goToTrack(carousel.slideCount, false);
      }
    });
  }

  if (heroPrevBtn && !heroPrevBtn.dataset.bound) {
    heroPrevBtn.dataset.bound = 'true';
    heroPrevBtn.addEventListener('click', () => {
      carousel.goPrev();
      carousel.restartTimer();
    });
  }

  if (heroNextBtn && !heroNextBtn.dataset.bound) {
    heroNextBtn.dataset.bound = 'true';
    heroNextBtn.addEventListener('click', () => {
      carousel.goNext();
      carousel.restartTimer();
    });
  }

  if (heroDots && !heroDots.dataset.bound) {
    heroDots.dataset.bound = 'true';
    heroDots.addEventListener('click', (e) => {
      const dot = (e.target as HTMLElement).closest('[data-hero-dot]') as HTMLElement | null;
      if (!dot) return;
      const idx = parseInt(dot.getAttribute('data-hero-dot') || '0', 10);
      carousel.goToSlide(idx);
      carousel.restartTimer();
    });
  }

  if (heroCard && !heroCard.dataset.hoverBound) {
    heroCard.dataset.hoverBound = 'true';
    heroCard.addEventListener('mouseenter', () => {
      carousel.paused = true;
    });
    heroCard.addEventListener('mouseleave', () => {
      carousel.paused = false;
    });
  }

  if (heroViewport && !heroViewport.dataset.swipeBound) {
    heroViewport.dataset.swipeBound = 'true';
    let tracking = false;
    let swiping = false;
    let startX = 0;
    let startY = 0;
    let currentDx = 0;
    let activePointerId = -1;

    heroViewport.addEventListener('pointerdown', (e) => {
      if (carousel.slideCount <= 1) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if ((e.target as HTMLElement).closest('.hero-carousel-btn')) return;

      tracking = true;
      swiping = false;
      startX = e.clientX;
      startY = e.clientY;
      currentDx = 0;
      activePointerId = e.pointerId;
      carousel.paused = true;
    });

    heroViewport.addEventListener('pointermove', (e) => {
      if (!tracking || e.pointerId !== activePointerId || !heroTrack) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!swiping) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          swiping = true;
          try {
            heroViewport.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          heroTrack.style.transition = 'none';
        } else if (Math.abs(dy) > 12) {
          tracking = false;
          carousel.paused = false;
          return;
        }
      }

      if (swiping) {
        currentDx = dx;
        heroTrack.style.transform = `translate3d(calc(-${carousel.trackIndex * 100}% + ${dx}px), 0, 0)`;
      }
    });

    const finishSwipe = (e: PointerEvent) => {
      if (!tracking || e.pointerId !== activePointerId) return;
      tracking = false;
      carousel.paused = false;
      if (swiping) {
        swiping = false;
        carousel.lastSwipeEndAt = Date.now();
        try {
          if (heroViewport.hasPointerCapture(e.pointerId)) {
            heroViewport.releasePointerCapture(e.pointerId);
          }
        } catch {
          /* ignore */
        }
        if (currentDx < -40) {
          carousel.goNext();
        } else if (currentDx > 40) {
          carousel.goPrev();
        } else {
          carousel.goToTrack(carousel.trackIndex, true);
        }
        carousel.restartTimer();
      }
      currentDx = 0;
    };

    heroViewport.addEventListener('pointerup', finishSwipe);
    heroViewport.addEventListener('pointercancel', finishSwipe);
  }

  syncHeroCarousel(getLatestLandingContent());
  document.addEventListener('shopyeah:cms-applied', (e) => {
    const custom = e as CustomEvent<LandingContentMap>;
    syncHeroCarousel(custom.detail);
  });

  document.querySelectorAll<HTMLElement>('[data-open-product]').forEach((el) => {
    if (el === heroDealBtn || el.closest('#hero-carousel-track')) return;
    el.addEventListener('click', () => {
      const pid = parseInt(el.getAttribute('data-open-product') || '', 10);
      if (pid) openProductDetail(pid, el.matches('button') ? el : null);
    });
  });

  const renderFeaturedGrid = () => {
    if (!featuredGrid) return;
    const featured = allProducts.filter((p) => p.badge || p.rating >= 4.8).slice(0, 8);
    featuredGrid.innerHTML = featured.map(createProductCardHTML).join('');
    attachProductGridEventListeners(featuredGrid);
  };

  renderFeaturedGrid();

  document.addEventListener('shopyeah:products-updated', () => {
    syncCategoryCounts();
    syncHeroCarousel(getLatestLandingContent());
    renderFeaturedGrid();
  });
}

let catalogProductsListenerBound = false;

function syncCatalogControlValues(): void {
  const pillsContainer = document.getElementById('category-filter-pills');
  if (pillsContainer) {
    pillsContainer.querySelectorAll<HTMLButtonElement>('.filter-pill').forEach((pill) => {
      const cat = pill.getAttribute('data-category') || 'All';
      pill.classList.toggle('active', cat.toLowerCase() === activeCategory.toLowerCase());
    });
  }

  const categorySelect = (document.getElementById('header-filter-category') ||
    document.getElementById('catalog-category-select')) as HTMLSelectElement | null;
  if (categorySelect) {
    const matchOpt = Array.from(categorySelect.options).find(
      (o) => o.value.toLowerCase() === activeCategory.toLowerCase()
    );
    categorySelect.value = matchOpt ? matchOpt.value : 'All';
    activeCategory = categorySelect.value;
  }

  const catalogSearchInput = (document.getElementById('catalog-search-input') ||
    document.getElementById('header-search-input')) as HTMLInputElement | null;
  const catalogSearchClear =
    document.getElementById('catalog-search-clear') ||
    document.getElementById('header-search-clear');
  if (catalogSearchInput) {
    catalogSearchInput.value = activeSearchQuery;
    catalogSearchClear?.classList.toggle('visible', activeSearchQuery.length > 0);
  }

  const sortSelect = (document.getElementById('header-filter-sort') ||
    document.getElementById('catalog-sort-select')) as HTMLSelectElement | null;
  if (sortSelect) {
    const matchSort = Array.from(sortSelect.options).find((o) => o.value === activeSortOption);
    sortSelect.value = matchSort ? matchSort.value : 'featured';
    activeSortOption = sortSelect.value;
  }
}

function syncCatalogFromUrl(): void {
  const urlParams = new URLSearchParams(window.location.search);
  activeCategory = urlParams.get('category') || 'All';
  activeSearchQuery = (urlParams.get('search') || '').trim();
  activeSortOption = urlParams.get('sort') || 'featured';
  syncCatalogControlValues();
  renderFilteredCatalog();
}

async function initCatalogPage(): Promise<void> {
  const grid = document.getElementById('product-grid');
  if (!grid) return;

  await fetchProducts();

  const urlParams = new URLSearchParams(window.location.search);
  activeCategory = urlParams.get('category') || 'All';
  activeSearchQuery = (urlParams.get('search') || '').trim();
  activeSortOption = urlParams.get('sort') || 'featured';

  const pillsContainer = document.getElementById('category-filter-pills');
  if (pillsContainer) {
    const pills = pillsContainer.querySelectorAll<HTMLButtonElement>('.filter-pill');
    pills.forEach((pill) => {
      const cat = pill.getAttribute('data-category') || 'All';
      pill.classList.toggle('active', cat.toLowerCase() === activeCategory.toLowerCase());
      pill.addEventListener('click', () => {
        pills.forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        activeCategory = cat;
        renderFilteredCatalog();
      });
    });
  }

  const categorySelect = (document.getElementById('header-filter-category') ||
    document.getElementById('catalog-category-select')) as HTMLSelectElement | null;
  if (categorySelect && !categorySelect.dataset.catalogBound) {
    categorySelect.dataset.catalogBound = 'true';
    categorySelect.addEventListener('change', (e) => {
      if (!document.getElementById('product-grid')) return;
      activeCategory = (e.target as HTMLSelectElement).value;
      renderFilteredCatalog();
    });
  }

  const catalogSearchInput = (document.getElementById('catalog-search-input') ||
    document.getElementById('header-search-input')) as HTMLInputElement | null;
  const catalogSearchClear =
    document.getElementById('catalog-search-clear') ||
    document.getElementById('header-search-clear');

  if (catalogSearchInput && !catalogSearchInput.dataset.catalogBound) {
    catalogSearchInput.dataset.catalogBound = 'true';
    catalogSearchInput.addEventListener('input', (e) => {
      if (!document.getElementById('product-grid')) return;
      activeSearchQuery = (e.target as HTMLInputElement).value.trim();
      catalogSearchClear?.classList.toggle('visible', activeSearchQuery.length > 0);
      renderFilteredCatalog();
    });

    if (catalogSearchClear && !catalogSearchClear.dataset.catalogBound) {
      catalogSearchClear.dataset.catalogBound = 'true';
      catalogSearchClear.addEventListener('click', () => {
        if (!document.getElementById('product-grid')) return;
        catalogSearchInput.value = '';
        activeSearchQuery = '';
        catalogSearchClear.classList.remove('visible');
        renderFilteredCatalog();
        catalogSearchInput.focus();
      });
    }
  }

  const sortSelect = (document.getElementById('header-filter-sort') ||
    document.getElementById('catalog-sort-select')) as HTMLSelectElement | null;
  if (sortSelect && !sortSelect.dataset.catalogBound) {
    sortSelect.dataset.catalogBound = 'true';
    sortSelect.addEventListener('change', (e) => {
      if (!document.getElementById('product-grid')) return;
      activeSortOption = (e.target as HTMLSelectElement).value;
      renderFilteredCatalog();
    });
  }

  syncCatalogControlValues();
  renderFilteredCatalog();
  if (!catalogProductsListenerBound) {
    catalogProductsListenerBound = true;
    document.addEventListener('shopyeah:products-updated', () => {
      if (document.getElementById('product-grid')) {
        renderFilteredCatalog();
      }
    });
  }
}

function renderFilteredCatalog(): void {
  const grid = document.getElementById('product-grid');
  const countMeta = document.getElementById('product-count-meta');
  if (!grid) return;

  let filtered = [...allProducts];

  if (activeCategory && activeCategory !== 'All') {
    filtered = filtered.filter((p) => p.category.toLowerCase() === activeCategory.toLowerCase());
  }

  if (activeSearchQuery) {
    const q = activeSearchQuery.toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q))
    );
  }

  if (activeSortOption === 'price-low') {
    filtered.sort((a, b) => a.price - b.price);
  } else if (activeSortOption === 'price-high') {
    filtered.sort((a, b) => b.price - a.price);
  } else if (activeSortOption === 'name-az') {
    filtered.sort((a, b) => a.name.localeCompare(b.name));
  } else if (activeSortOption === 'rating') {
    filtered.sort((a, b) => b.rating - a.rating);
  }

  if (countMeta) {
    countMeta.textContent = `Showing ${filtered.length} of ${allProducts.length} products`;
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-state-icon">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          </div>
          <h3>No products found</h3>
          <p>We couldn't find any items matching "${escapeHtml(activeSearchQuery)}" in ${escapeHtml(activeCategory)}. Try clearing filters or using different keywords.</p>
          <button type="button" class="btn btn-secondary" id="reset-catalog-filters-btn">Reset Filters</button>
        </div>
      `;

    document.getElementById('reset-catalog-filters-btn')?.addEventListener('click', () => {
      activeCategory = 'All';
      activeSearchQuery = '';
      activeSortOption = 'featured';
      document.querySelectorAll('.filter-pill').forEach((p) => {
        p.classList.toggle('active', p.getAttribute('data-category') === 'All');
      });
      const catSelect = (document.getElementById('header-filter-category') ||
        document.getElementById('catalog-category-select')) as HTMLSelectElement | null;
      if (catSelect) catSelect.value = 'All';
      const sortEl = (document.getElementById('header-filter-sort') ||
        document.getElementById('catalog-sort-select')) as HTMLSelectElement | null;
      if (sortEl) sortEl.value = 'featured';
      const searchInput = (document.getElementById('catalog-search-input') ||
        document.getElementById('header-search-input')) as HTMLInputElement | null;
      if (searchInput) searchInput.value = '';
      document.getElementById('catalog-search-clear')?.classList.remove('visible');
      document.getElementById('header-search-clear')?.classList.remove('visible');
      renderFilteredCatalog();
    });
    return;
  }

  grid.innerHTML = filtered.map(createProductCardHTML).join('');
  attachProductGridEventListeners(grid);
}

/* ==========================================================================
   Shopping Cart & PayMongo Checkout (cart.html & mobile/cart.html)
   ========================================================================== */

function renderCartSignInGate(cartRoot: HTMLElement): void {
  const productsLink = isMobilePath() ? '/mobile/product.html' : '/product.html';
  const cartTarget = isMobilePath() ? '/mobile/cart.html' : '/cart.html';
  cartRoot.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
          </svg>
        </div>
        <h3>Sign in to view your cart</h3>
        <p>Your shopping cart is private to your account. Sign in or create an account to add gadgets and check out.</p>
        <div style="display:flex;gap:0.75rem;justify-content:center;flex-wrap:wrap;">
          <a href="${getAuthPageUrl(cartTarget)}" class="btn btn-lg">Sign In / Create Account</a>
          <a href="${productsLink}" class="btn btn-secondary btn-lg">Browse Products</a>
        </div>
      </div>
    `;
}

async function syncCartPageSessionState(): Promise<void> {
  const cartRoot = document.getElementById('cart-page-root');
  if (!cartRoot) return;

  const session = await getSession();
  if (!session?.user) {
    activeCartUserId = null;
    activeCartItems = [];
    buyNowMode = false;
    cachedCartProfile = null;
    clearAllLocalCartState();
    renderCartSignInGate(cartRoot);
    return;
  }

  const userId = session.user.id;
  activeCartUserId = userId;

  const params = new URLSearchParams(window.location.search);
  buyNowMode = params.get('buynow') === '1' && Boolean(getBuyNowItemForUser(userId));
  if (!buyNowMode) setBuyNowItemForUser(userId, null);

  cachedCartProfile = await getCurrentProfile();
  await fetchProducts(true);
  if (!buyNowMode) {
    activeCartItems = await loadUserCart(userId);
  }
  await renderCartView();
}

async function initCartPage(): Promise<void> {
  const cartRoot = document.getElementById('cart-page-root');
  if (!cartRoot) return;

  const params = new URLSearchParams(window.location.search);
  if (params.get('checkout') === 'cancelled') {
    showToast('PayMongo checkout was cancelled. Your items are still in your cart.', 'info');
  }

  await syncCartPageSessionState();

  if (!cartListenersBound) {
    cartListenersBound = true;
    window.addEventListener('cart-updated', () => {
      if (!isReconcilingCart && document.getElementById('cart-page-root')) {
        void renderCartView();
      }
    });
    document.addEventListener('shopyeah:products-updated', () => {
      if (document.getElementById('cart-page-root')) {
        void renderCartView();
      }
    });
  }
}

function getCartItemLimits(item: CartItem): {
  liveStock: number | null;
  maxAllowed: number | null;
  adminLimit: number | null;
} {
  const product = allProducts.find((p) => p.id === item.id);
  if (!product) {
    return { liveStock: null, maxAllowed: null, adminLimit: null };
  }
  const v = computeVariant(product, item.options || {});
  const adminLimit = buyNowMode ? product.maxBuyQty : product.maxCartQty;
  const maxAllowed = buyNowMode
    ? getEffectiveBuyMax(product, v.stock)
    : getEffectiveCartMax(product, v.stock);
  return { liveStock: v.stock, maxAllowed, adminLimit };
}

async function renderCartView(): Promise<void> {
  const cartRoot = document.getElementById('cart-page-root');
  if (!cartRoot) return;

  if (!activeCartUserId) {
    renderCartSignInGate(cartRoot);
    return;
  }

  if (allProducts.length === 0) {
    await fetchProducts(true);
  }

  let cart = getCartItems();
  const removedMissingKeys: string[] = [];
  const adjustedItems: Array<{ key: string; qty: number }> = [];

  if (allProducts.length > 0) {
    cart = cart.filter((item) => {
      const exists = allProducts.some((p) => p.id === item.id);
      if (!exists) {
        removedMissingKeys.push(itemKey(item));
      }
      return exists;
    });
  }

  // Clamp any cart quantity that exceeds live stock or admin limit
  cart = cart.map((item) => {
    const { liveStock, maxAllowed } = getCartItemLimits(item);
    if (liveStock !== null && maxAllowed !== null && maxAllowed > 0 && item.quantity > maxAllowed) {
      adjustedItems.push({ key: itemKey(item), qty: maxAllowed });
      return { ...item, quantity: maxAllowed };
    }
    return item;
  });

  if (removedMissingKeys.length > 0 || adjustedItems.length > 0) {
    isReconcilingCart = true;
    try {
      if (buyNowMode) {
        setBuyNowItemForUser(activeCartUserId, cart[0] || null);
      } else {
        for (const key of removedMissingKeys) {
          activeCartItems = await removeUserCartItem(activeCartUserId, key);
        }
        for (const adj of adjustedItems) {
          activeCartItems = await updateUserCartItemQty(activeCartUserId, adj.key, adj.qty);
        }
        activeCartItems = cart;
      }
    } catch (err) {
      console.warn('Cart reconciliation warning:', err);
    } finally {
      isReconcilingCart = false;
    }
    if (adjustedItems.length > 0) {
      showToast('Adjusted item quantities to match current stock and order limits.', 'info');
    }
  }

  const itemCount = cart.reduce((total, item) => total + (item.quantity || 1), 0);
  const productsLink = isMobilePath() ? '/mobile/product.html' : '/product.html';
  const cartLink = isMobilePath() ? '/mobile/cart.html' : '/cart.html';
  const ordersProfileLink = getProfilePageUrl('tab=orders');

  const hasUnavailableCartItem = cart.some((item) => {
    const { liveStock, maxAllowed } = getCartItemLimits(item);
    return liveStock !== null && maxAllowed !== null && (liveStock <= 0 || item.quantity > maxAllowed);
  });

  if (cart.length === 0) {
    cartRoot.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">
            <svg viewBox="0 0 24 24">
              <circle cx="9" cy="21" r="1"></circle>
              <circle cx="20" cy="21" r="1"></circle>
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
            </svg>
          </div>
          <h3>No products in your cart yet</h3>
          <p>Explore our best-selling smartphones, laptops, audio gear, and gaming tech to fill your cart.</p>
          <a href="${productsLink}" class="btn btn-lg">Go to Products</a>
        </div>
      `;
    return;
  }

  const subtotal = cart.reduce((sum, item) => sum + item.price * (item.quantity || 1), 0);
  const isFreeShipping = subtotal >= FREE_SHIPPING_THRESHOLD;
  const shippingFee = isFreeShipping ? 0 : STANDARD_SHIPPING_FEE;
  const remainingForFreeShipping = Math.max(0, FREE_SHIPPING_THRESHOLD - subtotal);
  const shippingProgressPercent = Math.min(100, Math.round((subtotal / FREE_SHIPPING_THRESHOLD) * 100));

  const appliedPromo = getAppliedPromoForUser(activeCartUserId);
  const promoDiscount =
    appliedPromo === VALID_PROMO_CODE ? Math.min(subtotal, PROMO_DISCOUNT_AMOUNT) : 0;
  const grandTotal = Math.max(0, subtotal - promoDiscount + shippingFee);
  const codAllowed = grandTotal <= COD_MAX_AMOUNT;

  if (cachedCartProfile === undefined) {
    cachedCartProfile = await getCurrentProfile();
  }
  const profile = cachedCartProfile;
  const savedAddr = profile?.default_address;
  const formattedAddress = savedAddr
    ? [savedAddr.street, savedAddr.barangay, savedAddr.city, savedAddr.province, savedAddr.zip]
        .filter(Boolean)
        .join(', ')
    : '';

  cartRoot.innerHTML = `
      <div class="cart-layout">
        <section class="cart-items-panel" aria-label="Cart Items">
          <div class="cart-panel-header">
            <h2 class="cart-panel-title">${buyNowMode ? 'Buy Now' : 'Your Items'} (${itemCount})</h2>
            ${buyNowMode ? '' : '<button type="button" class="cart-clear-btn" id="btn-clear-cart">Clear Cart</button>'}
          </div>

          ${
            buyNowMode
              ? `
          <div class="buynow-banner">
            <span>You're checking out this item only. Your saved cart is unchanged.</span>
            <a href="${cartLink}">View full cart</a>
          </div>`
              : ''
          }

          <div class="cart-items-list">
            ${cart
              .map((item) => {
                const { liveStock, maxAllowed, adminLimit } = getCartItemLimits(item);
                const maxAttr = maxAllowed !== null ? `max="${Math.max(1, maxAllowed)}"` : '';
                const isOos = liveStock !== null && liveStock <= 0;
                const decDisabled = item.quantity <= 1 || isOos ? 'disabled' : '';
                const incDisabled = isOos || (maxAllowed !== null && item.quantity >= maxAllowed) ? 'disabled' : '';
                const stockBadge =
                  liveStock === null
                    ? ''
                    : liveStock <= 0
                      ? '<span class="cart-item-stock is-out">Out of Stock</span>'
                      : `<span class="cart-item-stock">${liveStock} in stock</span>`;
                const limitNote =
                  adminLimit !== null
                    ? `<span class="cart-item-limit">${buyNowMode ? 'Max Buy Now' : 'Max Cart'}: ${adminLimit}</span>`
                    : '';
                return `
              <div class="cart-item-row${isOos ? ' is-out-of-stock' : ''}" data-key="${escapeHtml(itemKey(item))}">
                ${renderMediaOrPlaceholder(item.image, item.name, 'cart-item-thumb', 'loading="lazy"')}
                
                <div class="cart-item-details">
                  <span class="cart-item-category">${escapeHtml(item.category)}</span>
                  <h3 class="cart-item-title">${escapeHtml(item.name)}</h3>
                  ${item.variantLabel ? `<span class="cart-item-variant">${escapeHtml(item.variantLabel)}</span>` : ''}
                  <span class="cart-item-unit-price">${formatPeso(item.price)} each ${stockBadge} ${limitNote}</span>
                </div>

                <div class="qty-controller">
                  <button type="button" class="qty-btn btn-qty-dec" data-key="${escapeHtml(itemKey(item))}" ${decDisabled} aria-label="Decrease quantity for ${escapeHtml(item.name)}">−</button>
                  <input type="number" min="1" ${maxAttr} class="qty-input" value="${item.quantity}" data-key="${escapeHtml(itemKey(item))}" ${isOos ? 'disabled' : ''} aria-label="Quantity for ${escapeHtml(item.name)}">
                  <button type="button" class="qty-btn btn-qty-inc" data-key="${escapeHtml(itemKey(item))}" ${incDisabled} aria-label="Increase quantity for ${escapeHtml(item.name)}">+</button>
                </div>

                <div class="cart-item-subtotal">
                  ${formatPeso(item.price * item.quantity)}
                </div>

                <button type="button" class="cart-item-remove" data-key="${escapeHtml(itemKey(item))}" aria-label="Remove ${escapeHtml(item.name)} from cart">
                  <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                </button>
              </div>
            `;
              })
              .join('')}
          </div>
        </section>

        <aside class="order-summary-card" aria-label="Order Summary">
          <h2 class="summary-title">Order Summary</h2>

          <div class="shipping-progress-wrapper">
            <div class="shipping-progress-text">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="1" y="3" width="15" height="13"></rect>
                <polygon points="16 8 20 8 23 11 23 16 16 16 16 8"></polygon>
                <circle cx="5.5" cy="18.5" r="2.5"></circle>
                <circle cx="18.5" cy="18.5" r="2.5"></circle>
              </svg>
              ${
                isFreeShipping
                  ? `<span class="shipping-unlocked-msg">You've unlocked <strong>FREE Shipping!</strong></span>`
                  : `<span>Add <strong>${formatPeso(remainingForFreeShipping)}</strong> more for FREE Shipping!</span>`
              }
            </div>
            <div class="shipping-progress-bar-bg">
              <div class="shipping-progress-bar-fill" style="width: ${shippingProgressPercent}%"></div>
            </div>
          </div>

          <div class="summary-row">
            <span>Items Subtotal</span>
            <span>${formatPeso(subtotal)}</span>
          </div>

          <div class="summary-row">
            <span>Estimated Shipping</span>
            <span>${isFreeShipping ? '<strong style="color:var(--color-success)">FREE</strong>' : formatPeso(shippingFee)}</span>
          </div>

          ${
            promoDiscount > 0
              ? `
            <div class="summary-row" style="color:var(--color-success)">
              <span>Promo Code (${escapeHtml(appliedPromo || '')})</span>
              <span>-${formatPeso(promoDiscount)}</span>
            </div>`
              : ''
          }

          <form class="promo-box" id="promo-code-form">
            <input 
              type="text" 
              class="promo-input" 
              id="promo-code-input" 
              placeholder="Promo code (SHOPYEAH100)" 
              value="${appliedPromo ? escapeHtml(appliedPromo) : ''}"
              aria-label="Promo Code"
            />
            <button type="submit" class="btn btn-secondary btn-sm" id="btn-apply-promo">
              ${appliedPromo ? 'Applied' : 'Apply'}
            </button>
          </form>
          <div id="promo-feedback-msg" class="promo-message"></div>

          <div class="summary-row total-row">
            <span>Grand Total</span>
            <span class="total-amount">${formatPeso(grandTotal)}</span>
          </div>

          <button type="button" class="btn btn-block btn-lg" id="btn-proceed-checkout" ${hasUnavailableCartItem ? 'disabled aria-disabled="true"' : ''}>
            ${hasUnavailableCartItem ? 'Remove Out-of-Stock Items to Checkout' : 'Proceed to Checkout'}
          </button>

          <div class="checkout-trust-badges">
            <span class="checkout-trust-pill">Secure Checkout</span>
            <span>•</span>
            <span>COD (≤ ₱5k)</span>
            <span>•</span>
            <span>Online Payment (PayMongo)</span>
          </div>
        </aside>
      </div>

      <!-- Checkout Confirmation Modal -->
      <div class="modal-overlay" id="checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-modal-title">
        <div class="modal-content">
          <button type="button" class="modal-close-btn" id="modal-close-x" aria-label="Close checkout modal">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
          
          <div class="modal-header">
            <h2 class="modal-title" id="checkout-modal-title">Complete Your Order</h2>
            <p class="modal-subtitle">Review your shipping details to place your SHOPYEAH order.</p>
          </div>

          <form id="checkout-form">
            <div class="form-group">
              <label class="form-label" for="checkout-name">Full Name *</label>
              <input type="text" id="checkout-name" class="form-input" required placeholder="e.g. Juan Dela Cruz" value="${escapeHtml(profile?.full_name || '')}">
            </div>

            <div class="form-group">
              <label class="form-label" for="checkout-phone">Mobile Phone Number *</label>
              <input type="tel" id="checkout-phone" class="form-input" required placeholder="e.g. 09171234567" value="${escapeHtml(profile?.phone || '')}">
            </div>

            <div class="form-group">
              <label class="form-label" for="checkout-address">Complete Delivery Address *</label>
              <textarea id="checkout-address" class="form-textarea" required rows="3" placeholder="House/Unit No., Street, Barangay, City, Province">${escapeHtml(formattedAddress)}</textarea>
            </div>

            <div class="form-group">
              <label class="form-label" for="checkout-payment">Payment Method *</label>
              <select id="checkout-payment" class="form-select" required>
                <option value="cod" ${codAllowed ? '' : 'disabled'}>${codAllowed ? 'Cash on Delivery (COD)' : 'Cash on Delivery (Max ₱5,000 limit exceeded)'}</option>
                <option value="qrph" ${codAllowed ? '' : 'selected'}>QR Ph (Scan to Pay — GCash, Maya, BPI, BDO, UnionBank &amp; More)</option>
                <option value="gcash">GCash (PayMongo)</option>
                <option value="maya">Maya (PayMongo)</option>
                <option value="card">Credit / Debit Card (PayMongo)</option>
                <option value="online">All Online Payments (PayMongo — QR Ph, GCash, Maya, Card &amp; More)</option>
              </select>
              ${
                codAllowed
                  ? `<small class="form-help-text">Choose Cash on Delivery (up to ${formatPeso(COD_MAX_AMOUNT)}) or PayMongo (QR Ph, GCash, Maya, Card &amp; more).</small>`
                  : `<small class="form-help-text" style="color: var(--color-sale-text);">Orders over ${formatPeso(COD_MAX_AMOUNT)} require PayMongo Online Payment (QR Ph, GCash, Maya, Card).</small>`
              }
            </div>

            <div style="background-color:var(--color-bg); padding:1rem; border-radius:var(--radius-md); margin-bottom:1.5rem;">
              <div style="display:flex; justify-content:space-between; margin-bottom:0.25rem;">
                <span style="font-size:0.875rem; color:var(--color-text-muted);">Amount to Pay:</span>
                <span style="font-size:1.125rem; font-weight:800; color:var(--color-primary);">${formatPeso(grandTotal)}</span>
              </div>
              <p style="font-size:0.75rem; color:var(--color-text-light); margin:0;">Includes standard delivery &amp; applicable promos.</p>
            </div>

            <button type="submit" class="btn btn-block btn-lg" id="btn-submit-order">
              Confirm &amp; Place Order
            </button>
          </form>
        </div>
      </div>

      <!-- COD Order Success Modal -->
      <div class="modal-overlay" id="order-success-modal" role="dialog" aria-modal="true">
        <div class="modal-content" style="text-align:center;">
          <div class="modal-icon-success">
            <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg>
          </div>
          <h2 class="modal-title">Salamat! Order Confirmed</h2>
          <p class="modal-subtitle" style="margin-bottom:1.25rem;">
            Your gadget order <strong id="success-tracking-id">#SY-000000</strong> has been received and is being prepared for dispatch.
          </p>
          <div style="background:var(--color-bg); padding:1rem; border-radius:var(--radius-md); margin-bottom:1.75rem; font-size:0.875rem; text-align:left;">
            <p style="margin-bottom:0.4rem;"><strong>Payment:</strong> <span id="success-payment-method">Cash on Delivery</span></p>
            <p style="margin-bottom:0.4rem;"><strong>Delivery To:</strong> <span id="success-recipient">Customer</span></p>
            <p style="margin:0;"><strong>Estimated Arrival:</strong> 2–4 Business Days</p>
          </div>
          <div style="display:flex; flex-direction:column; gap:0.65rem;">
            <a href="${ordersProfileLink}" class="btn btn-secondary btn-block">View in Order History</a>
            <a href="${productsLink}" class="btn btn-block">Continue Shopping</a>
          </div>
        </div>
      </div>
    `;

  attachCartEventListeners(grandTotal);
}

function attachCartEventListeners(grandTotal: number): void {
  document.querySelectorAll<HTMLButtonElement>('.btn-qty-dec').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-key') || '';
      const item = getCartItems().find((i) => itemKey(i) === key);
      if (item) void updateCartQuantity(key, item.quantity - 1);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.btn-qty-inc').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-key') || '';
      const item = getCartItems().find((i) => itemKey(i) === key);
      if (item) {
        const { liveStock, maxAllowed, adminLimit } = getCartItemLimits(item);
        if (liveStock !== null && liveStock <= 0) {
          showToast(`"${item.name}" is out of stock.`, 'error');
          return;
        }
        if (maxAllowed !== null && item.quantity >= maxAllowed) {
          const msg =
            adminLimit !== null && liveStock !== null && adminLimit <= liveStock
              ? `Maximum ${buyNowMode ? 'Buy Now' : 'cart'} limit is ${adminLimit} for this item`
              : `Only ${liveStock} in stock for this item`;
          showToast(msg, 'info');
          return;
        }
        void updateCartQuantity(key, item.quantity + 1);
      }
    });
  });

  document.querySelectorAll<HTMLInputElement>('.qty-input').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.getAttribute('data-key') || '';
      const item = getCartItems().find((i) => itemKey(i) === key);
      const { liveStock, maxAllowed, adminLimit } = item
        ? getCartItemLimits(item)
        : { liveStock: null, maxAllowed: null, adminLimit: null };
      let val = parseInt(input.value, 10);
      if (isNaN(val) || val < 1) val = 1;
      else if (maxAllowed !== null && val > maxAllowed) {
        val = Math.max(1, maxAllowed);
        const msg =
          adminLimit !== null && liveStock !== null && adminLimit <= liveStock
            ? `Maximum ${buyNowMode ? 'Buy Now' : 'cart'} limit is ${adminLimit} for this item`
            : `Only ${liveStock} in stock for this item`;
        showToast(msg, 'info');
      }
      input.value = String(val);
      void updateCartQuantity(key, val);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.cart-item-remove').forEach((btn) => {
    btn.addEventListener('click', () => {
      void removeFromCart(btn.getAttribute('data-key') || '');
    });
  });

  document.getElementById('btn-clear-cart')?.addEventListener('click', () => {
    if (window.confirm('Are you sure you want to clear all items in your cart?')) {
      void clearCart();
    }
  });

  document.getElementById('promo-code-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('promo-code-input') as HTMLInputElement | null;
    const feedback = document.getElementById('promo-feedback-msg');
    const code = input ? input.value.trim().toUpperCase() : '';

    if (!code) {
      setAppliedPromoForUser(activeCartUserId, null);
      void renderCartView();
      return;
    }

    if (code === VALID_PROMO_CODE) {
      setAppliedPromoForUser(activeCartUserId, VALID_PROMO_CODE);
      void renderCartView();
      showToast('Promo code applied: ₱100 OFF!', 'success');
    } else if (feedback) {
      feedback.className = 'promo-message error';
      feedback.textContent = 'Invalid promo code. Try SHOPYEAH100';
    }
  });

  const checkoutBtn = document.getElementById('btn-proceed-checkout');
  const checkoutModal = document.getElementById('checkout-modal');
  const modalCloseX = document.getElementById('modal-close-x');
  const checkoutForm = document.getElementById('checkout-form') as HTMLFormElement | null;
  const successModal = document.getElementById('order-success-modal');

  const openCheckoutIfAuthed = async () => {
    const session = await getSession();
    if (!session) {
      showToast('Please sign in or create an account to proceed with checkout', 'info');
      const nextUrl = `${window.location.pathname}${window.location.search}`;
      setTimeout(() => {
        window.location.href = getAuthPageUrl(nextUrl);
      }, 650);
      return;
    }
    checkoutModal?.classList.add('is-active');
  };

  if (checkoutBtn && checkoutModal) {
    checkoutBtn.addEventListener('click', () => {
      void openCheckoutIfAuthed();
    });
    modalCloseX?.addEventListener('click', () => checkoutModal.classList.remove('is-active'));
    checkoutModal.addEventListener('click', (e) => {
      if (e.target === checkoutModal) checkoutModal.classList.remove('is-active');
    });
  }

  if (buyNowMode && !buyNowModalShown && checkoutModal) {
    buyNowModalShown = true;
    setTimeout(() => {
      void openCheckoutIfAuthed();
    }, 120);
  }

  checkoutForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameInput = document.getElementById('checkout-name') as HTMLInputElement;
    const phoneInput = document.getElementById('checkout-phone') as HTMLInputElement;
    const addrInput = document.getElementById('checkout-address') as HTMLTextAreaElement;
    const paySelect = document.getElementById('checkout-payment') as HTMLSelectElement;
    const submitBtn = document.getElementById('btn-submit-order') as HTMLButtonElement;

    const customerName = nameInput.value.trim();
    const customerPhone = phoneInput.value.trim();
    const shippingAddress = addrInput.value.trim();
    const paymentMethod = paySelect.value as OrderRow['payment_method'];

    if (!customerName || !customerPhone || !shippingAddress) {
      showToast('Please complete all required shipping fields', 'error');
      return;
    }

    if (paymentMethod === 'cod' && grandTotal > COD_MAX_AMOUNT) {
      showToast(`Cash on Delivery is limited to ${formatPeso(COD_MAX_AMOUNT)}. Choose Online Payment.`, 'error');
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      window.location.href = getAuthPageUrl(`${window.location.pathname}${window.location.search}`);
      return;
    }

    const purchasedItems = getCartItems();
    const promoCode = getAppliedPromoForUser(activeCartUserId);

    const originalLabel = submitBtn.textContent || 'Confirm & Place Order';
    submitBtn.disabled = true;
    submitBtn.textContent = paymentMethod === 'cod' ? 'Placing order…' : 'Connecting to PayMongo…';

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items: purchasedItems.map((i) => ({
            productId: i.id,
            quantity: i.quantity,
            options: i.options || {},
            heroDeal: Boolean(i.heroDeal),
            heroSlideId: i.heroSlideId || undefined,
          })),
          customerName,
          customerPhone,
          shippingAddress,
          paymentMethod,
          promoCode,
          isMobile: isMobilePath(),
          isBuyNow: buyNowMode,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        mode?: 'cod' | 'paymongo';
        checkoutUrl?: string;
        trackingId?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || `Checkout failed (HTTP ${res.status}).`);
      }

      if (data.mode === 'paymongo' && data.checkoutUrl) {
        setPendingCheckoutModeForUser(activeCartUserId, buyNowMode ? 'buynow' : 'cart');
        window.location.href = data.checkoutUrl;
        return;
      }

      // COD order confirmed immediately
      if (buyNowMode) {
        setBuyNowItemForUser(activeCartUserId, null);
      } else if (activeCartUserId) {
        await clearUserCart(activeCartUserId);
        activeCartItems = [];
      }
      setAppliedPromoForUser(activeCartUserId, null);
      invalidateCachePrefix(CACHE_KEYS.ORDERS_PREFIX, 'session');
      syncCartBadgeFromCache();

      checkoutModal?.classList.remove('is-active');
      if (successModal) {
        const trackSpan = document.getElementById('success-tracking-id');
        const paySpan = document.getElementById('success-payment-method');
        const recSpan = document.getElementById('success-recipient');
        if (trackSpan) trackSpan.textContent = data.trackingId || '#SY-CONFIRMED';
        if (paySpan) paySpan.textContent = 'Cash on Delivery (COD)';
        if (recSpan) recSpan.textContent = customerName;

        successModal.classList.add('is-active');
        successModal.addEventListener('click', (ev) => {
          if (ev.target === successModal) {
            successModal.classList.remove('is-active');
            void renderCartView();
          }
        });
      }
      showToast('Order confirmed successfully!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to complete checkout.', 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = originalLabel;
    }
  });
}

/* ==========================================================================
   Profile Page Controller (profile.html & mobile/profile.html)
   ========================================================================== */

async function verifyReturnPaymentIfPresent(userIdOverride?: string): Promise<string | null> {
  const params = new URLSearchParams(window.location.search);
  const checkoutStatus = params.get('checkout');
  const orderId = params.get('order_id');
  if (checkoutStatus !== 'success' || !orderId) return null;

  const session = await getSession();
  const token = session?.access_token ?? null;
  const userId = userIdOverride || session?.user?.id || null;
  if (!token) return null;

  try {
    const res = await fetch(`/api/checkout?order_id=${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json().catch(() => ({}))) as { verified?: boolean; order?: OrderRow };
    if (res.ok && data.verified) {
      if (userId) {
        const mode = getPendingCheckoutModeForUser(userId);
        setPendingCheckoutModeForUser(userId, null);
        if (mode === 'buynow') {
          setBuyNowItemForUser(userId, null);
        } else {
          await clearUserCart(userId);
          activeCartItems = [];
        }
        setAppliedPromoForUser(userId, null);
      }
      invalidateCachePrefix(CACHE_KEYS.ORDERS_PREFIX, 'session');
      syncCartBadgeFromCache();
      showToast(
        `Payment verified! Order ${data.order?.tracking_id || ''} is confirmed.`,
        'success'
      );
    } else {
      showToast('Payment is awaiting confirmation from PayMongo.', 'info');
    }
  } catch (err) {
    console.warn('Payment verification check failed:', err);
  }

  // Clean checkout query params while keeping tab=orders
  const cleanUrl = `${window.location.pathname}?tab=orders`;
  window.history.replaceState({}, '', cleanUrl);
  return 'orders';
}

let profileTabActivator: ((tab: string, isUserClick?: boolean) => void) | null = null;
let profileOrdersReloader: (() => Promise<void>) | null = null;

async function refreshProfileOnActivate(search: string): Promise<void> {
  const profile = await requireAuth();
  if (!profile) return;

  const forcedTab = await verifyReturnPaymentIfPresent(profile.id);
  const urlTabParam = forcedTab || new URLSearchParams(search).get('tab');
  if (urlTabParam && ['personal', 'address', 'orders', 'security'].includes(urlTabParam)) {
    profileTabActivator?.(urlTabParam);
  }

  const ordersCacheKey = `${CACHE_KEYS.ORDERS_PREFIX}${profile.id}`;
  const cachedOrders = getCached<OrderRow[]>(ordersCacheKey, 2 * 60 * 1000, 'session');
  if (!cachedOrders && profileOrdersReloader) {
    await profileOrdersReloader();
  }
}

async function initProfilePage(): Promise<void> {
  const profileRoot = document.getElementById('profile-page-root');
  if (!profileRoot) return;

  const profile = await requireAuth();
  if (!profile) return;

  const forcedTab = await verifyReturnPaymentIfPresent(profile.id);

  const nameEl = document.getElementById('sidebar-user-name');
  const emailEl = document.getElementById('sidebar-user-email');
  const avatarContainer = document.getElementById('profile-avatar');
  const avatarEditBtn = document.getElementById('profile-avatar-edit') as HTMLButtonElement | null;
  const avatarClearBtn = document.getElementById('profile-avatar-clear') as HTMLButtonElement | null;
  const avatarUploadLabel = document.getElementById('profile-avatar-upload-label') as HTMLElement | null;
  const avatarFileInput = document.getElementById('profile-avatar-file') as HTMLInputElement | null;
  const customerCodeEl = document.getElementById('profile-customer-code');
  if (customerCodeEl) {
    customerCodeEl.textContent = formatCustomerCode(profile);
  }

  let currentAvatarUrl = profile.avatar_url || '';

  const renderCustomerAvatar = (url: string, fullName: string, email: string) => {
    currentAvatarUrl = url;
    if (avatarUploadLabel) avatarUploadLabel.hidden = Boolean(url);
    if (avatarEditBtn) avatarEditBtn.hidden = !url;
    if (avatarClearBtn) avatarClearBtn.hidden = !url;
    if (!avatarContainer) return;

    const display = fullName || email.split('@')[0];
    const parts = display.trim().split(/\s+/);
    const initials =
      (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase() || 'SY';

    if (url) {
      avatarContainer.innerHTML = `<img src="${escapeHtml(url)}" alt="${escapeHtml(display)}" />`;
    } else {
      avatarContainer.innerHTML = `<span id="profile-initials">${escapeHtml(initials)}</span>`;
    }
  };

  const updateSidebarIdentity = (fullName: string, email: string) => {
    const display = fullName || email.split('@')[0];
    if (nameEl) nameEl.textContent = display;
    if (emailEl) emailEl.textContent = email;
    renderCustomerAvatar(currentAvatarUrl, fullName, email);
  };
  updateSidebarIdentity(profile.full_name, profile.email);

  const persistCustomerAvatar = async (file: File | null) => {
    const nextUrl = await saveUserAvatar(file);
    const nextProfile: Profile = { ...profile, avatar_url: nextUrl };
    profile.avatar_url = nextUrl;
    setCachedProfile(nextProfile);
    renderCustomerAvatar(nextUrl, nextProfile.full_name, nextProfile.email);
    hydrateAccountUISync();
  };

  const openEditCurrentAvatar = () => {
    if (!currentAvatarUrl) {
      avatarFileInput?.click();
      return;
    }
    openAvatarCropModal(currentAvatarUrl, {
      title: 'Edit Profile Picture',
      onSave: async (croppedFile) => {
        await persistCustomerAvatar(croppedFile);
        showToast('Profile picture updated!', 'success');
      },
    });
  };

  avatarContainer?.addEventListener('click', openEditCurrentAvatar);
  avatarContainer?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openEditCurrentAvatar();
    }
  });

  avatarFileInput?.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    openAvatarCropModal(file, {
      title: 'Edit Profile Picture',
      onSave: async (croppedFile) => {
        await persistCustomerAvatar(croppedFile);
        showToast('Profile picture updated!', 'success');
      },
    });
  });

  avatarEditBtn?.addEventListener('click', openEditCurrentAvatar);

  avatarClearBtn?.addEventListener('click', async () => {
    try {
      await persistCustomerAvatar(null);
      showToast('Profile photo removed.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove photo.', 'error');
    }
  });

  const nameInput = document.getElementById('profile-name') as HTMLInputElement | null;
  const phoneInput = document.getElementById('profile-phone') as HTMLInputElement | null;
  const emailInput = document.getElementById('profile-email') as HTMLInputElement | null;
  const memberDateInput = document.getElementById('profile-member-date') as HTMLInputElement | null;

  if (nameInput) nameInput.value = profile.full_name || '';
  if (phoneInput) phoneInput.value = profile.phone || '';
  if (emailInput) emailInput.value = profile.email || '';
  if (memberDateInput && profile.created_at) {
    memberDateInput.value = new Date(profile.created_at).toLocaleDateString('en-PH', {
      month: 'long',
      year: 'numeric',
    });
  }

  const addr = profile.default_address || {};
  const setVal = (id: string, val?: string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && val) el.value = val;
  };
  setVal('address-street', addr.street);
  setVal('address-barangay', addr.barangay);
  setVal('address-city', addr.city);
  setVal('address-province', addr.province);
  setVal('address-zip', addr.zip);

  // Tab Navigation & Responsive Accordion Slots
  const navButtons = document.querySelectorAll<HTMLButtonElement>('.profile-nav-btn');
  const tabPanels = document.querySelectorAll<HTMLElement>('.profile-tab-content');
  const mainPanel = document.querySelector<HTMLElement>('.profile-main-panel');
  const TAB_KEYS = ['personal', 'address', 'orders', 'security'];

  function activateProfileTab(targetTab: string, isUserClick = false): void {
    const isMobile = window.matchMedia('(max-width: 900px)').matches;
    if (isUserClick && isMobile && mainPanel) {
      const currentActiveBtn = document.querySelector(`.profile-nav-btn[data-tab="${targetTab}"].active`);
      if (currentActiveBtn) {
        currentActiveBtn.classList.remove('active');
        currentActiveBtn.setAttribute('aria-expanded', 'false');
        const panel = document.getElementById(`tab-panel-${targetTab}`);
        if (panel) {
          panel.hidden = true;
          panel.classList.remove('active');
        }
        return;
      }
    }

    navButtons.forEach((b) => {
      const isActive = b.getAttribute('data-tab') === targetTab;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-expanded', isActive ? 'true' : 'false');
    });

    tabPanels.forEach((panel) => {
      const match = panel.id === `tab-panel-${targetTab}`;
      panel.hidden = !match;
      panel.classList.toggle('active', match);
    });
  }
  profileTabActivator = activateProfileTab;

  function syncProfilePanelsLayout(): void {
    if (!mainPanel) return;
    const isMobile = window.matchMedia('(max-width: 900px)').matches;

    TAB_KEYS.forEach((tab) => {
      const panel = document.getElementById(`tab-panel-${tab}`);
      if (!panel) return;
      if (isMobile) {
        const slot = document.querySelector(`.profile-mobile-slot[data-slot="${tab}"]`);
        if (slot && panel.parentElement !== slot) slot.appendChild(panel);
      } else if (panel.parentElement !== mainPanel) {
        mainPanel.appendChild(panel);
      }
    });

    if (!isMobile) {
      const hasActive = Array.from(navButtons).some((b) => b.classList.contains('active'));
      if (!hasActive) activateProfileTab('personal');
    }
  }

  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab') || 'personal';
      activateProfileTab(tab, true);
      if (window.matchMedia('(max-width: 900px)').matches && btn.classList.contains('active')) {
        btn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
  });

  document.getElementById('mobile-profile-logout-btn')?.addEventListener('click', async () => {
    await signOutUser();
    showToast('You have been logged out', 'info');
    setTimeout(() => {
      window.location.href = getAuthPageUrl();
    }, 300);
  });

  const mql = window.matchMedia('(max-width: 900px)');
  mql.addEventListener('change', syncProfilePanelsLayout);
  syncProfilePanelsLayout();

  const urlTabParam = forcedTab || new URLSearchParams(window.location.search).get('tab');
  if (urlTabParam && TAB_KEYS.includes(urlTabParam)) {
    activateProfileTab(urlTabParam);
  }

  // Personal Details Update
  document.getElementById('profile-personal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newName = nameInput?.value.trim() || '';
    const newPhone = phoneInput?.value.trim() || '';
    if (!newName) {
      showToast('Please enter your full name', 'error');
      return;
    }

    const { error } = await supabase
      .from('profiles')
      .update({ full_name: newName, phone: newPhone })
      .eq('id', profile.id);

    if (error) {
      showToast(error.message || 'Failed to update personal details', 'error');
      return;
    }

    profile.full_name = newName;
    profile.phone = newPhone;
    setCachedProfile({ ...profile, full_name: newName, phone: newPhone });
    updateSidebarIdentity(newName, profile.email);
    await updateAccountUI();
    showToast('Personal details updated successfully!', 'success');
  });

  // Delivery Address Update
  document.getElementById('profile-address-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const street = (document.getElementById('address-street') as HTMLInputElement).value.trim();
    const barangay = (document.getElementById('address-barangay') as HTMLInputElement).value.trim();
    const city = (document.getElementById('address-city') as HTMLInputElement).value.trim();
    const province = (document.getElementById('address-province') as HTMLInputElement).value.trim();
    const zip = (document.getElementById('address-zip') as HTMLInputElement).value.trim();

    if (!street || !barangay || !city || !province) {
      showToast('Please fill out all required address fields', 'error');
      return;
    }

    const { error } = await supabase
      .from('profiles')
      .update({ default_address: { street, barangay, city, province, zip } })
      .eq('id', profile.id);

    if (error) {
      showToast(error.message || 'Failed to save delivery address', 'error');
      return;
    }
    setCachedProfile({ ...profile, default_address: { street, barangay, city, province, zip } });
    showToast('Delivery address saved successfully!', 'success');
  });

  // Order History (SWR Cached)
  const ordersContainer = document.getElementById('profile-orders-list');
  if (ordersContainer) {
    const ordersCacheKey = `${CACHE_KEYS.ORDERS_PREFIX}${profile.id}`;
    const renderOrdersHtml = (orders: OrderRow[]) => {
      if (orders.length === 0) {
        const shopHref = isMobilePath() ? '/mobile/product.html' : '/product.html';
        ordersContainer.innerHTML = `
          <div class="empty-state" style="padding: 3rem 1.5rem; text-align: center;">
            <div class="empty-state-icon">
              <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <line x1="16.5" y1="9.4" x2="7.5" y2="4.21"></line>
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
                <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
                <line x1="12" y1="22.08" x2="12" y2="12"></line>
              </svg>
            </div>
            <h3 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 0.5rem; color: var(--color-primary-dark);">No orders placed yet</h3>
            <p style="color: var(--color-text-muted); font-size: 0.9375rem; margin-bottom: 1.5rem; max-width: 440px; margin-left: auto; margin-right: auto;">
              When you place an order on SHOPYEAH, you can track its delivery status and review line items here.
            </p>
            <a href="${shopHref}" class="btn btn-secondary">Shop Famous Gadgets</a>
          </div>
        `;
      } else {
        ordersContainer.innerHTML = orders.map(renderOrderCardHTML).join('');
      }
    };

    const loadProfileOrders = async () => {
      const cachedOrders = getCached<OrderRow[]>(ordersCacheKey, 2 * 60 * 1000, 'session');
      if (cachedOrders) {
        renderOrdersHtml(cachedOrders);
      }

      const { data: ordersData, error: ordersErr } = await supabase
        .from('orders')
        .select('*, order_items(*)')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false });

      const orders = (ordersData || []) as OrderRow[];
      if (ordersErr && !cachedOrders) {
        ordersContainer.innerHTML = `
            <div class="empty-state" style="padding: 2.5rem 1.5rem; text-align: center;">
              <h3 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 0.5rem; color: var(--color-sale-text);">Unable to load order history</h3>
              <p style="color: var(--color-text-muted); font-size: 0.9375rem; margin: 0;">${escapeHtml(ordersErr.message)}</p>
            </div>
          `;
      } else if (!ordersErr) {
        setCached(ordersCacheKey, orders, 'session');
        if (!cachedOrders || JSON.stringify(cachedOrders) !== JSON.stringify(orders)) {
          renderOrdersHtml(orders);
        }
      }
    };
    profileOrdersReloader = loadProfileOrders;
    await loadProfileOrders();
  }

  // Change Password
  document.getElementById('profile-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentInput = document.getElementById('change-pwd-current') as HTMLInputElement;
    const newInput = document.getElementById('change-pwd-new') as HTMLInputElement;
    const confirmInput = document.getElementById('change-pwd-confirm') as HTMLInputElement | null;
    const currentPwd = currentInput.value;
    const newPwd = newInput.value;
    const confirmPwd = confirmInput ? confirmInput.value : newPwd;

    if (!currentPwd || !newPwd) {
      showToast('Please enter both your current and new password', 'error');
      return;
    }
    if (newPwd.length < 8) {
      showToast('New password must be at least 8 characters', 'error');
      return;
    }
    if (confirmInput && confirmPwd !== newPwd) {
      showToast('New password and confirmation do not match', 'error');
      confirmInput.focus();
      return;
    }

    // Re-authenticate with current password before updating
    const { error: verifyErr } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password: currentPwd,
    });
    if (verifyErr) {
      showToast('Current password does not match', 'error');
      return;
    }

    const { error: updateErr } = await supabase.auth.updateUser({ password: newPwd });
    if (updateErr) {
      showToast(updateErr.message || 'Unable to update password', 'error');
      return;
    }

    currentInput.value = '';
    newInput.value = '';
    if (confirmInput) confirmInput.value = '';
    showToast('Password updated successfully!', 'success');
  });

  document.getElementById('profile-forgot-pwd-btn')?.addEventListener('click', () => {
    openForgotPasswordFlow(profile.email || '', { keepSignedIn: true });
  });
}

function renderOrderCardHTML(order: OrderRow): string {
  const statusClass =
    order.order_status === 'delivered' ? 'order-status-delivered' : 'order-status-processing';
  const placedDate = new Date(order.created_at).toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const itemsHtml = (order.order_items || [])
    .map(
      (item) => `
      <div class="order-item-snippet">
        <span class="order-item-name">${escapeHtml(item.product_name)}</span>
        <span class="order-item-qty">x${item.quantity}</span>
        <span class="order-item-price">${formatPeso(item.line_total)}</span>
      </div>
    `
    )
    .join('');

  return `
      <article class="order-history-card">
        <div class="order-card-header">
          <div>
            <span class="order-card-id">${escapeHtml(order.tracking_id)}</span>
            <span class="order-card-date">• Placed on ${escapeHtml(placedDate)}</span>
          </div>
          <span class="order-status-badge ${statusClass}">${escapeHtml(order.order_status)} (${escapeHtml(order.payment_status)})</span>
        </div>

        <div class="order-card-body">
          <div class="order-items-list">${itemsHtml}</div>
        </div>

        <div class="order-card-footer">
          <div class="order-card-payment">Payment: <strong>${escapeHtml(formatPaymentMethodLabel(order.payment_method))}</strong> • <span class="order-payment-code">${escapeHtml(formatPaymentCode(order))}</span></div>
          <div class="order-card-total">Order Total: <strong>${formatPeso(order.total_amount)}</strong></div>
        </div>
      </article>
    `;
}

/* ==========================================================================
   Contact Page Controller (contact.html)
   ========================================================================== */

function initContactPage(): void {
  const contactForm = document.getElementById('contact-form') as HTMLFormElement | null;
  if (!contactForm) return;

  const nameInput = document.getElementById('contact-name') as HTMLInputElement | null;
  const emailInput = document.getElementById('contact-email') as HTMLInputElement | null;
  const orderInput = document.getElementById('contact-order') as HTMLInputElement | null;
  const messageInput = document.getElementById('contact-message') as HTMLTextAreaElement | null;
  const submitBtn = document.getElementById('btn-contact-submit') as HTMLButtonElement | null;

  void getCurrentProfile(false).then((prof) => {
    if (!prof) return;
    if (nameInput && !nameInput.value && prof.full_name) nameInput.value = prof.full_name;
    if (emailInput && !emailInput.value && prof.email) emailInput.value = prof.email;
  });

  contactForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameInput?.value.trim() || '';
    const email = emailInput?.value.trim() || '';
    const orderNumber = orderInput?.value.trim() || '';
    const message = messageInput?.value.trim() || '';

    if (!name || !email || !message) {
      showToast('Please fill out all required fields', 'error');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showToast('Please enter a valid email address', 'error');
      emailInput?.focus();
      return;
    }

    const prevLabel = submitBtn?.textContent || 'Send Message';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending…';
    }

    try {
      await submitContactMessage({ name, email, orderNumber, message });
      const formPanel = document.querySelector('.contact-form-panel');
      if (formPanel) {
        formPanel.innerHTML = `
            <div style="text-align: center; padding: 2rem 1rem;">
              <div class="modal-icon-success">
                <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg>
              </div>
              <h2 style="font-size: 1.5rem; font-weight: 800; color: var(--color-primary-dark); margin-bottom: 0.5rem;">
                Message Received!
              </h2>
              <p style="color: var(--color-text-muted); font-size: 0.9375rem; margin-bottom: 1.5rem;">
                Thank you, <strong>${escapeHtml(name)}</strong>. Our customer care representative will respond to <strong>${escapeHtml(email)}</strong> within 24 business hours.
              </p>
              <div style="display:flex;justify-content:center;gap:0.75rem;flex-wrap:wrap;">
                <a href="${isMobilePath() ? '/mobile/product.html' : '/product.html'}" class="btn btn-secondary">Explore Our Catalog</a>
                <button type="button" class="btn btn-outline" id="contact-send-another">Send Another Message</button>
              </div>
            </div>
          `;
        document.getElementById('contact-send-another')?.addEventListener('click', () => {
          window.location.reload();
        });
      }
      showToast('Your message has been sent successfully!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to send your message right now.', 'error');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevLabel;
      }
    }
  });
}

/* ==========================================================================
   Storefront Bootstrapper
   ========================================================================== */

async function activateStorefrontPage(ctx: PageActivationContext): Promise<void> {
  applyLandingContent(getLatestLandingContent());
  syncCartBadgeFromCache();

  if (!ctx.isCachedHit) {
    await Promise.all([initHomePage(), initCatalogPage(), initCartPage(), initProfilePage()]);
    initContactPage();
    return;
  }

  if (document.getElementById('product-grid')) {
    if (ctx.searchChanged) {
      syncCatalogFromUrl();
    } else {
      syncCatalogControlValues();
    }
  }
  if (document.getElementById('cart-page-root')) {
    await syncCartPageSessionState();
  }
  if (document.getElementById('profile-page-root')) {
    await refreshProfileOnActivate(ctx.search);
  }
}

async function initStorefront(): Promise<void> {
  if (initMobileRedirect()) return;

  initHeaderNav();
  void updateAccountUI();
  void initCms();

  const shell = getPageShell(window.location.pathname);
  if (shell === 'customer-desktop' || shell === 'customer-mobile') {
    await initPageCacheRouter({
      shell,
      onMobileSearchRowAdded: () => {
        initHeaderSearch();
      },
      onPageActivate: activateStorefrontPage,
    });
  } else {
    await Promise.all([initHomePage(), initCatalogPage(), initCartPage(), initProfilePage()]);
    initContactPage();
  }

  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    syncCartBadgeFromCache();
    void updateAccountUI();
    void initCms();
    if (document.getElementById('cart-page-root')) {
      void syncCartPageSessionState();
    }
    if (document.getElementById('featured-product-grid') || document.getElementById('product-grid') || document.getElementById('hero-carousel-track')) {
      void fetchProducts(true).then(() => {
        document.dispatchEvent(new CustomEvent('shopyeah:products-updated', { detail: allProducts }));
      });
    }
  });

  window.addEventListener('storage', (e) => {
    if (activeCartUserId && e.key === getCartCacheKey(activeCartUserId)) {
      syncCartBadgeFromCache();
      if (document.getElementById('cart-page-root')) {
        void loadUserCart(activeCartUserId).then((items) => {
          activeCartItems = items;
          void renderCartView();
        });
      }
    } else if (e.key && e.key.startsWith('sb-') && e.key.endsWith('-auth-token')) {
      void updateAccountUI();
      if (document.getElementById('cart-page-root')) {
        void syncCartPageSessionState();
      }
    } else if (e.key === PRODUCTS_DIRTY_STORAGE_KEY) {
      void fetchProducts(true);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void fetchProducts(true);
    }
  });

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    const payload = event.data as { type?: string } | null;
    if (payload?.type === 'shopyeah:refresh-products') {
      void fetchProducts(true);
    }
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void initStorefront());
  } else {
    void initStorefront();
  }
}
