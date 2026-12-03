import { DEFAULT_CMS_BLOCKS } from './cmsRenderer';
import {
  PROMO_STORAGE_KEY,
  addToCart,
  clearCart,
  escapeHtml,
  formatPeso,
  getCart,
  initSharedLayout,
  saveCart,
  showToast,
} from './layout';
import { getAuthHeaders, getCurrentUserProfile, getSession, supabase } from './supabaseClient';
import type { Product, StoreSettings } from './types';

let products: Product[] = [];
let activeCategory = 'All';
let searchQuery = '';
let sortOrder = 'featured';
let storeSettings: StoreSettings = { ...DEFAULT_CMS_BLOCKS.store_settings.content };

function getFilteredProducts(): Product[] {
  const q = searchQuery.trim().toLowerCase();
  const filtered = products.filter((p) => {
    const matchesCat = activeCategory === 'All' || p.category.toLowerCase() === activeCategory.toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  if (sortOrder === 'price-low') {
    return [...filtered].sort((a, b) => Number(a.price) - Number(b.price));
  }
  if (sortOrder === 'price-high') {
    return [...filtered].sort((a, b) => Number(b.price) - Number(a.price));
  }
  if (sortOrder === 'name-az') {
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }
  return filtered;
}

function renderCatalog(): void {
  const grid = document.getElementById('store-product-grid');
  const countMeta = document.getElementById('product-count-meta');
  if (!grid) return;

  const list = getFilteredProducts();
  if (countMeta) {
    countMeta.textContent = `Showing ${list.length} of ${products.length} products`;
  }

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <h3>No matching products found</h3>
        <p>Try clearing your search or selecting a different category.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = list
    .map(
      (p) => `
      <article class="product-card">
        <div class="product-image-wrap">
          <img src="${escapeHtml(p.image_url || 'https://images.unsplash.com/photo-1511707171634-5f897ff02560?auto=format&fit=crop&w=600&q=80')}" alt="${escapeHtml(p.name)}" loading="lazy" />
          ${p.badge ? `<span class="product-badge ${p.badge.toLowerCase().includes('sale') || p.badge.toLowerCase().includes('deal') ? 'is-sale' : ''}">${escapeHtml(p.badge)}</span>` : ''}
        </div>
        <div class="product-body">
          <span class="product-category">${escapeHtml(p.category)}</span>
          <h3 class="product-title">${escapeHtml(p.name)}</h3>
          <p class="product-desc">${escapeHtml(p.description)}</p>
          <div class="product-price-row">
            <span class="product-price">${formatPeso(Number(p.price))}</span>
            ${p.original_price ? `<span class="product-original-price">${formatPeso(Number(p.original_price))}</span>` : ''}
          </div>
          <p class="product-stock-meta">${p.stock > 0 ? `${p.stock} in stock` : 'Out of stock'}</p>
          <div class="product-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-view-product="${escapeHtml(p.id)}">Details</button>
            <button type="button" class="btn btn-sm" data-add-product="${escapeHtml(p.id)}" ${p.stock < 1 ? 'disabled' : ''}>
              ${p.stock < 1 ? 'Sold Out' : 'Add to Cart'}
            </button>
          </div>
        </div>
      </article>
    `,
    )
    .join('');

  grid.querySelectorAll<HTMLButtonElement>('[data-add-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add-product');
      const product = products.find((p) => p.id === id);
      if (!product) return;
      addToCart({
        productId: product.id,
        slug: product.slug,
        name: product.name,
        price: Number(product.price),
        image_url: product.image_url,
        quantity: 1,
        stock: product.stock,
      });
      renderCartPanel();
      showToast(`Added ${product.name} to cart.`, 'success');
    });
  });

  grid.querySelectorAll<HTMLButtonElement>('[data-view-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-view-product');
      const product = products.find((p) => p.id === id);
      if (product) openDetailModal(product);
    });
  });
}

function openDetailModal(product: Product): void {
  const modal = document.getElementById('product-detail-modal');
  const body = document.getElementById('detail-modal-body');
  if (!modal || !body) return;

  let qty = 1;
  const maxAllowed = Math.max(1, Math.min(10, product.stock));

  body.innerHTML = `
    <img src="${escapeHtml(product.image_url || '')}" alt="${escapeHtml(product.name)}" style="width: 100%; height: 240px; object-fit: cover; border-radius: var(--radius-md); margin-bottom: 1rem;" />
    <span class="product-category">${escapeHtml(product.category)}</span>
    <h2 id="detail-modal-title" style="color: var(--color-primary-dark); margin: 0.25rem 0 0.5rem;">${escapeHtml(product.name)}</h2>
    <p style="color: var(--color-text-muted); font-size: 0.9375rem; margin-bottom: 1rem;">${escapeHtml(product.description)}</p>
    <div style="display: flex; align-items: baseline; gap: 0.75rem; margin-bottom: 1rem;">
      <span style="font-size: 1.5rem; font-weight: 800; color: var(--color-primary-dark);">${formatPeso(Number(product.price))}</span>
      ${product.original_price ? `<span class="product-original-price">${formatPeso(Number(product.original_price))}</span>` : ''}
    </div>
    <div style="display: flex; align-items: center; gap: 1rem; margin-bottom: 1.25rem;">
      <span style="font-weight: 600; font-size: 0.9rem;">Quantity:</span>
      <div class="qty-stepper" style="margin-top: 0;">
        <button type="button" id="detail-qty-dec">-</button>
        <span id="detail-qty-val">1</span>
        <button type="button" id="detail-qty-inc">+</button>
      </div>
      <span style="font-size: 0.84rem; color: var(--color-text-muted);">${product.stock} available</span>
    </div>
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
      <button type="button" class="btn btn-secondary" id="detail-btn-add" ${product.stock < 1 ? 'disabled' : ''}>Add to Cart</button>
      <button type="button" class="btn" id="detail-btn-buy" ${product.stock < 1 ? 'disabled' : ''}>Buy Now</button>
    </div>
  `;

  const qtySpan = document.getElementById('detail-qty-val');
  document.getElementById('detail-qty-dec')?.addEventListener('click', () => {
    qty = Math.max(1, qty - 1);
    if (qtySpan) qtySpan.textContent = String(qty);
  });
  document.getElementById('detail-qty-inc')?.addEventListener('click', () => {
    qty = Math.min(maxAllowed, qty + 1);
    if (qtySpan) qtySpan.textContent = String(qty);
  });

  document.getElementById('detail-btn-add')?.addEventListener('click', () => {
    addToCart({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      price: Number(product.price),
      image_url: product.image_url,
      quantity: qty,
      stock: product.stock,
    });
    renderCartPanel();
    modal.classList.remove('is-active');
    showToast(`Added ${qty} × ${product.name} to cart.`, 'success');
  });

  document.getElementById('detail-btn-buy')?.addEventListener('click', async () => {
    addToCart({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      price: Number(product.price),
      image_url: product.image_url,
      quantity: qty,
      stock: product.stock,
    });
    renderCartPanel();
    modal.classList.remove('is-active');
    await initiateCheckoutModal();
  });

  modal.classList.add('is-active');
}

function computeTotals(): {
  subtotal: number;
  shippingFee: number;
  promoCode: string;
  discount: number;
  grandTotal: number;
  freeThreshold: number;
} {
  const cart = getCart();
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const freeThreshold = Number(storeSettings.free_shipping_threshold || 1500);
  const standardFee = Number(storeSettings.standard_shipping_fee || 120);
  const validPromo = String(storeSettings.promo_code || 'SHOPYEAH100').toUpperCase();
  const promoDiscount = Number(storeSettings.promo_discount_amount || 100);

  const isFree = subtotal >= freeThreshold || subtotal === 0;
  const shippingFee = isFree ? 0 : standardFee;
  const appliedPromo = (localStorage.getItem(PROMO_STORAGE_KEY) || '').trim().toUpperCase();
  const discount = appliedPromo === validPromo && subtotal > 0 ? Math.min(subtotal, promoDiscount) : 0;
  const grandTotal = Math.max(0, subtotal - discount + shippingFee);

  return {
    subtotal,
    shippingFee,
    promoCode: discount > 0 ? validPromo : '',
    discount,
    grandTotal,
    freeThreshold,
  };
}

function renderCartPanel(): void {
  const body = document.getElementById('cart-panel-body');
  if (!body) return;

  const cart = getCart();
  if (cart.length === 0) {
    body.innerHTML = `
      <div class="empty-state" style="padding: 2rem 1rem;">
        <h3>Your cart is empty</h3>
        <p style="font-size: 0.875rem;">Add gadgets from the catalog to begin checkout.</p>
      </div>
    `;
    return;
  }

  const { subtotal, shippingFee, promoCode, discount, grandTotal, freeThreshold } = computeTotals();
  const progressPct = Math.min(100, Math.round((subtotal / freeThreshold) * 100));
  const remaining = Math.max(0, freeThreshold - subtotal);

  body.innerHTML = `
    <div class="shipping-progress-wrapper">
      <div>
        ${
          remaining === 0
            ? '<strong>Free nationwide shipping unlocked!</strong>'
            : `Add <strong>${formatPeso(remaining)}</strong> more for FREE shipping.`
        }
      </div>
      <div class="shipping-progress-bar-bg">
        <div class="shipping-progress-bar-fill" style="width: ${progressPct}%"></div>
      </div>
    </div>

    <div class="cart-items-list">
      ${cart
        .map(
          (item) => `
          <div class="cart-item-row">
            <img class="cart-item-img" src="${escapeHtml(item.image_url || '')}" alt="${escapeHtml(item.name)}" />
            <div>
              <div class="cart-item-title">${escapeHtml(item.name)}</div>
              <div class="cart-item-price">${formatPeso(item.price)}</div>
              <div class="qty-stepper">
                <button type="button" data-qty-dec="${escapeHtml(item.productId)}">-</button>
                <span>${item.quantity}</span>
                <button type="button" data-qty-inc="${escapeHtml(item.productId)}">+</button>
              </div>
            </div>
            <button type="button" class="link-btn" data-remove-item="${escapeHtml(item.productId)}" style="color: var(--color-sale); font-size: 0.8rem;">Remove</button>
          </div>
        `,
        )
        .join('')}
    </div>

    <form class="promo-box" id="promo-form">
      <input type="text" class="form-input" id="promo-input" placeholder="Promo (${escapeHtml(storeSettings.promo_code)})" value="${escapeHtml(promoCode)}" />
      <button type="submit" class="btn btn-secondary btn-sm">Apply</button>
    </form>

    <div class="summary-row"><span>Subtotal</span><span>${formatPeso(subtotal)}</span></div>
    <div class="summary-row"><span>Shipping</span><span>${shippingFee === 0 ? '<strong style="color:var(--color-success)">FREE</strong>' : formatPeso(shippingFee)}</span></div>
    ${discount > 0 ? `<div class="summary-row" style="color: var(--color-success);"><span>Promo (${escapeHtml(promoCode)})</span><span>-${formatPeso(discount)}</span></div>` : ''}
    <div class="summary-row total-row"><span>Total</span><span>${formatPeso(grandTotal)}</span></div>

    <button type="button" class="btn btn-lg btn-block" id="btn-open-checkout">Buy / Checkout with PayMongo</button>
  `;

  body.querySelectorAll<HTMLButtonElement>('[data-qty-dec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-qty-dec');
      const next = getCart()
        .map((i) => (i.productId === id ? { ...i, quantity: i.quantity - 1 } : i))
        .filter((i) => i.quantity > 0);
      saveCart(next);
      renderCartPanel();
    });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-qty-inc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-qty-inc');
      const next = getCart().map((i) => {
        if (i.productId !== id) return i;
        return { ...i, quantity: Math.min(i.stock, Math.min(10, i.quantity + 1)) };
      });
      saveCart(next);
      renderCartPanel();
    });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-remove-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-remove-item');
      saveCart(getCart().filter((i) => i.productId !== id));
      renderCartPanel();
    });
  });

  document.getElementById('promo-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = ((document.getElementById('promo-input') as HTMLInputElement)?.value || '')
      .trim()
      .toUpperCase();
    const validPromo = String(storeSettings.promo_code || 'SHOPYEAH100').toUpperCase();

    if (!code) {
      localStorage.removeItem(PROMO_STORAGE_KEY);
      renderCartPanel();
      return;
    }

    if (code === validPromo) {
      localStorage.setItem(PROMO_STORAGE_KEY, validPromo);
      showToast(`Promo ${validPromo} applied!`, 'success');
      renderCartPanel();
    } else {
      showToast(`Invalid promo code. Try ${validPromo}.`, 'error');
    }
  });

  document.getElementById('btn-open-checkout')?.addEventListener('click', () => {
    void initiateCheckoutModal();
  });
}

async function initiateCheckoutModal(): Promise<void> {
  const session = await getSession();
  if (!session) {
    showToast('Please sign in or register before checking out.', 'info');
    window.setTimeout(() => {
      window.location.href = '/app/auth.html?next=/app/store.html';
    }, 550);
    return;
  }

  const cart = getCart();
  if (cart.length === 0) {
    showToast('Your cart is empty.', 'error');
    return;
  }

  const profile = await getCurrentUserProfile();
  const nameInput = document.getElementById('checkout-name') as HTMLInputElement | null;
  const phoneInput = document.getElementById('checkout-phone') as HTMLInputElement | null;
  const addressInput = document.getElementById('checkout-address') as HTMLTextAreaElement | null;
  const totalLabel = document.getElementById('checkout-modal-total');

  if (profile) {
    if (nameInput && !nameInput.value.trim()) nameInput.value = profile.full_name || '';
    if (phoneInput && !phoneInput.value.trim()) phoneInput.value = profile.phone || '';
    if (addressInput && !addressInput.value.trim() && profile.default_address) {
      const a = profile.default_address;
      addressInput.value = [a.street, a.barangay, a.city, a.province, a.zip].filter(Boolean).join(', ');
    }
  }

  const { grandTotal } = computeTotals();
  if (totalLabel) totalLabel.textContent = formatPeso(grandTotal);

  document.getElementById('checkout-modal')?.classList.add('is-active');
}

async function handleCheckoutSubmit(event: Event): Promise<void> {
  event.preventDefault();

  const submitBtn = document.getElementById('btn-submit-checkout') as HTMLButtonElement | null;
  const customerName = (document.getElementById('checkout-name') as HTMLInputElement).value.trim();
  const customerPhone = (document.getElementById('checkout-phone') as HTMLInputElement).value.trim();
  const shippingAddress = (document.getElementById('checkout-address') as HTMLTextAreaElement).value.trim();

  if (!customerName || !customerPhone || !shippingAddress) {
    showToast('Please fill in all required shipping fields.', 'error');
    return;
  }

  const cart = getCart();
  if (cart.length === 0) {
    showToast('Your cart is empty.', 'error');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating PayMongo Session...';
  }

  try {
    const headers = await getAuthHeaders();
    const { promoCode } = computeTotals();

    const response = await fetch('/api/create-checkout', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        items: cart.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
        customerName,
        customerPhone,
        shippingAddress,
        promoCode,
      }),
    });

    const data = (await response.json()) as { checkoutUrl?: string; error?: string };
    if (!response.ok || !data.checkoutUrl) {
      throw new Error(data.error || 'Could not initialize PayMongo checkout.');
    }

    window.location.href = data.checkoutUrl;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Checkout failed.';
    showToast(msg, 'error');
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Proceed to PayMongo';
    }
  }
}

async function initStorePage(): Promise<void> {
  if (!document.getElementById('store-page-root')) return;

  await initSharedLayout();

  const params = new URLSearchParams(window.location.search);
  const initialCategory = params.get('category');
  if (initialCategory) {
    activeCategory = initialCategory;
    document.querySelectorAll('.filter-pill').forEach((pill) => {
      const cat = pill.getAttribute('data-category');
      pill.classList.toggle('active', cat?.toLowerCase() === initialCategory.toLowerCase());
    });
  }

  if (params.get('checkout') === 'cancelled') {
    showToast('Payment was cancelled. Your cart items are still saved.', 'info');
  }

  const [{ data: prodRows }, { data: settingsRow }] = await Promise.all([
    supabase.from('products').select('*').eq('is_active', true).order('created_at', { ascending: true }),
    supabase.from('site_content').select('content').eq('key', 'store_settings').maybeSingle(),
  ]);

  products = (prodRows as Product[] | null) ?? [];
  if (settingsRow?.content) {
    storeSettings = {
      ...storeSettings,
      ...(settingsRow.content as Partial<StoreSettings>),
    };
  }

  renderCatalog();
  renderCartPanel();

  document.getElementById('catalog-search-input')?.addEventListener('input', (e) => {
    searchQuery = (e.target as HTMLInputElement).value;
    renderCatalog();
  });

  document.getElementById('catalog-sort-select')?.addEventListener('change', (e) => {
    sortOrder = (e.target as HTMLSelectElement).value;
    renderCatalog();
  });

  document.querySelectorAll('.filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      activeCategory = pill.getAttribute('data-category') || 'All';
      document.querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      renderCatalog();
    });
  });

  document.getElementById('btn-clear-cart')?.addEventListener('click', () => {
    if (getCart().length === 0) return;
    clearCart();
    renderCartPanel();
    showToast('Cart cleared.', 'info');
  });

  document.getElementById('detail-modal-close')?.addEventListener('click', () => {
    document.getElementById('product-detail-modal')?.classList.remove('is-active');
  });
  document.getElementById('checkout-modal-close')?.addEventListener('click', () => {
    document.getElementById('checkout-modal')?.classList.remove('is-active');
  });

  document.getElementById('checkout-form')?.addEventListener('submit', (e) => {
    void handleCheckoutSubmit(e);
  });
}

void initStorePage();
