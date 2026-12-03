import { routeByDevice } from '../../shared/device-router';
import {
  addToCart,
  buildCartItem,
  clearCart,
  computeOrderSummary,
  computeVariant,
  defaultSelections,
  escapeHtml,
  fetchActiveProducts,
  fetchMyOrders,
  fetchSiteContentMap,
  formatPeso,
  getAccessToken,
  getAppliedPromo,
  getBuyNowItem,
  getCart,
  getCartCount,
  getCurrentProfile,
  getSafeNextUrl,
  removeFromCart,
  requireAuth,
  setAppliedPromo,
  setBuyNowItem,
  showToast,
  signInWithPassword,
  signOutUser,
  signUpCustomer,
  supabase,
  updateCartBadge,
  updateCartQuantity,
} from '../../shared/supabase';
import {
  PRICING_CONSTANTS,
  type CartItem,
  type CheckoutResponsePayload,
  type Order,
  type PaymentMethod,
  type Product,
  type SavedAddress,
  type SiteContentSection,
} from '../../shared/types';

routeByDevice();

let allProducts: Product[] = [];
let siteContent: Record<string, SiteContentSection> = {};
let activeCategory = 'All';
let activeSearch = '';
let activeSort = 'featured';
let buyNowMode = false;

interface SheetState {
  product: Product;
  selections: Record<string, number>;
  quantity: number;
}
let sheetState: SheetState | null = null;

function syncStickyCartBar(): void {
  const bar = document.getElementById('m-sticky-cart-bar');
  const countEl = document.getElementById('m-sticky-cart-count');
  const totalEl = document.getElementById('m-sticky-cart-total');
  updateCartBadge();

  if (!bar) return;
  const cart = getCart();
  const count = getCartCount();
  if (count === 0) {
    bar.hidden = true;
    return;
  }
  const subtotal = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
  if (countEl) countEl.textContent = `${count} item${count === 1 ? '' : 's'}`;
  if (totalEl) totalEl.textContent = formatPeso(subtotal);
  bar.hidden = false;
}

async function syncHeaderAccount(): Promise<void> {
  const profile = await getCurrentProfile();
  const chip = document.getElementById('m-account-chip') as HTMLAnchorElement | null;
  const navAccount = document.getElementById('m-nav-account') as HTMLAnchorElement | null;

  if (profile) {
    const dest = profile.role === 'admin' ? '/admin/mobile/index.html' : '/customer/mobile/profile.html';
    const label = profile.role === 'admin' ? 'Admin' : (profile.full_name || 'Profile').split(' ')[0];
    if (chip) {
      chip.href = dest;
      chip.textContent = label;
    }
    if (navAccount) navAccount.href = dest;
  }
}

function hydrateAnnouncement(): void {
  const el = document.getElementById('m-cms-announcement');
  const ann = siteContent.announcement_bar;
  if (el && ann) {
    el.textContent = `${ann.title}${ann.subtitle ? ` • Code: ${ann.subtitle}` : ''}`;
  }
}

function renderMobileCard(product: Product): string {
  const hasOpts = Array.isArray(product.options) && product.options.length > 0;
  const oos = product.stock <= 0;
  return `
    <article class="m-card" data-product-id="${product.id}">
      <div class="m-card-media">
        ${
          oos
            ? '<span class="m-badge sale">Sold Out</span>'
            : product.badge
              ? `<span class="m-badge">${escapeHtml(product.badge)}</span>`
              : ''
        }
        <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" loading="lazy" />
      </div>
      <div class="m-card-body">
        <span class="m-card-cat">${escapeHtml(product.category)}</span>
        <h3 class="m-card-title">${escapeHtml(product.name)}</h3>
        <div class="m-card-price">${formatPeso(product.price)}</div>
        <div class="m-card-stock">${oos ? 'Out of stock' : `${product.stock} in stock`}</div>
        ${
          oos
            ? '<button type="button" class="m-btn m-btn-sm m-btn-block" disabled>Out of Stock</button>'
            : hasOpts
              ? `<button type="button" class="m-btn m-btn-sm m-btn-block m-btn-check" data-id="${product.id}">Check</button>`
              : `<button type="button" class="m-btn m-btn-sm m-btn-block m-btn-add" data-id="${product.id}">Add to Cart</button>`
        }
      </div>
    </article>`;
}

function ensureSheet(): HTMLElement {
  let overlay = document.getElementById('m-variant-sheet');
  if (overlay) return overlay;

  overlay = document.createElement('div');
  overlay.id = 'm-variant-sheet';
  overlay.className = 'm-sheet-overlay';
  overlay.innerHTML = '<div class="m-sheet" id="m-variant-sheet-body"></div>';
  document.body.appendChild(overlay);

  overlay.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target === overlay || target.closest('#m-sheet-close')) {
      overlay?.classList.remove('is-active');
      sheetState = null;
      return;
    }
    if (!sheetState) return;

    const optBtn = target.closest('.m-opt-btn') as HTMLElement | null;
    if (optBtn) {
      const gIdx = optBtn.getAttribute('data-group');
      const vIdx = Number(optBtn.getAttribute('data-value'));
      if (gIdx !== null) {
        sheetState.selections[gIdx] = vIdx;
        renderSheetBody();
      }
      return;
    }

    const maxAllowed = Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, Math.max(1, sheetState.product.stock));
    if (target.closest('#m-sheet-dec') && sheetState.quantity > 1) {
      sheetState.quantity -= 1;
      renderSheetBody();
      return;
    }
    if (target.closest('#m-sheet-inc')) {
      if (sheetState.quantity < maxAllowed) {
        sheetState.quantity += 1;
        renderSheetBody();
      }
      return;
    }

    if (target.closest('#m-sheet-add')) {
      addToCart(sheetState.product, sheetState.quantity, sheetState.selections);
      showToast('Added to cart!', 'success');
      overlay?.classList.remove('is-active');
      sheetState = null;
      syncStickyCartBar();
      return;
    }

    if (target.closest('#m-sheet-buy')) {
      const item = buildCartItem(sheetState.product, sheetState.selections, sheetState.quantity);
      setBuyNowItem(item);
      overlay?.classList.remove('is-active');
      sheetState = null;
      void getCurrentProfile().then((p) => {
        if (!p) {
          window.location.href = `/customer/mobile/auth.html?next=${encodeURIComponent('/customer/mobile/cart.html?buynow=1')}`;
        } else {
          window.location.href = '/customer/mobile/cart.html?buynow=1';
        }
      });
    }
  });

  return overlay;
}

function renderSheetBody(): void {
  if (!sheetState) return;
  const body = document.getElementById('m-variant-sheet-body');
  if (!body) return;
  const { product, selections, quantity } = sheetState;
  const v = computeVariant(product, selections);
  const maxAllowed = Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, Math.max(1, product.stock));

  const groupsHtml = (product.options || [])
    .map((g, gIdx) => {
      const picked = selections[String(gIdx)] ?? 0;
      const btns = g.values
        .map(
          (val, vIdx) => `
          <button type="button" class="m-opt-btn ${vIdx === picked ? 'is-selected' : ''}" data-group="${gIdx}" data-value="${vIdx}">
            ${escapeHtml(val.label)}${val.delta ? ` (${val.delta > 0 ? '+' : '-'}${formatPeso(Math.abs(val.delta))})` : ''}
          </button>`
        )
        .join('');
      return `<div><strong style="font-size:0.85rem;">${escapeHtml(g.name)}</strong><div class="m-opt-row" style="margin-top:0.35rem;">${btns}</div></div>`;
    })
    .join('');

  body.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <strong style="font-size:1rem;">${escapeHtml(product.name)}</strong>
      <button type="button" id="m-sheet-close" class="m-btn m-btn-secondary m-btn-sm">Close</button>
    </div>
    <div style="font-size:1.25rem; font-weight:800; color:var(--color-primary);">${formatPeso(v.price)}</div>
    <p style="font-size:0.85rem; color:var(--color-text-muted);">${escapeHtml(product.description)}</p>
    ${groupsHtml}
    <div class="m-qty-row">
      <strong style="font-size:0.85rem; margin-right:auto;">Quantity (${product.stock} left)</strong>
      <button type="button" class="m-qty-btn" id="m-sheet-dec">−</button>
      <input type="number" class="m-qty-input" value="${quantity}" min="1" max="${maxAllowed}" readonly />
      <button type="button" class="m-qty-btn" id="m-sheet-inc">+</button>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.65rem;">
      <button type="button" class="m-btn m-btn-secondary" id="m-sheet-add">Add to Cart</button>
      <button type="button" class="m-btn" id="m-sheet-buy">Buy Now</button>
    </div>`;
}

function openMobileDetail(productId: number): void {
  const product = allProducts.find((p) => p.id === productId);
  if (!product) return;
  sheetState = { product, selections: defaultSelections(product), quantity: 1 };
  const overlay = ensureSheet();
  renderSheetBody();
  overlay.classList.add('is-active');
}

function attachGridListeners(grid: HTMLElement): void {
  grid.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const addBtn = target.closest('.m-btn-add') as HTMLElement | null;
    if (addBtn) {
      const p = allProducts.find((x) => x.id === Number(addBtn.getAttribute('data-id')));
      if (p) {
        addToCart(p, 1);
        syncStickyCartBar();
        showToast(`Added ${p.name}`, 'success');
      }
      return;
    }
    const checkBtn = target.closest('.m-btn-check') as HTMLElement | null;
    if (checkBtn) {
      openMobileDetail(Number(checkBtn.getAttribute('data-id')));
    }
  });
}

async function initMobileHome(): Promise<void> {
  const grid = document.getElementById('m-featured-grid');
  if (!grid) return;

  allProducts = await fetchActiveProducts();
  const hero = siteContent.hero_banner;
  if (hero) {
    const t = document.getElementById('m-cms-hero-title');
    const b = document.getElementById('m-cms-hero-desc');
    const cta = document.getElementById('m-cms-hero-cta') as HTMLAnchorElement | null;
    if (t && hero.title) t.textContent = hero.title;
    if (b && hero.body_text) b.textContent = hero.body_text;
    if (cta && hero.button_text) cta.textContent = hero.button_text;
  }

  const feat = siteContent.hero_featured;
  let featId = 1;
  if (feat) {
    const ft = document.getElementById('m-cms-feat-title');
    const fp = document.getElementById('m-cms-feat-price');
    const fi = document.getElementById('m-cms-feat-img') as HTMLImageElement | null;
    if (ft && feat.title) ft.textContent = feat.title;
    if (fp && feat.body_text) fp.textContent = feat.body_text;
    if (fi && feat.image_url) fi.src = feat.image_url;
    if (feat.extra_json && typeof feat.extra_json.product_id === 'number') {
      featId = feat.extra_json.product_id;
    }
  }

  document.getElementById('m-hero-deal-btn')?.addEventListener('click', () => openMobileDetail(featId));

  const featured = allProducts.filter((p) => p.badge || p.rating >= 4.8).slice(0, 6);
  grid.innerHTML = featured.map(renderMobileCard).join('');
  attachGridListeners(grid);
}

async function initMobileCatalog(): Promise<void> {
  const grid = document.getElementById('m-catalog-grid');
  if (!grid) return;

  allProducts = await fetchActiveProducts();
  const params = new URLSearchParams(window.location.search);
  if (params.get('category')) activeCategory = params.get('category') || 'All';
  if (params.get('search')) activeSearch = params.get('search') || '';

  const searchInput = document.getElementById('m-search-input') as HTMLInputElement | null;
  const sortSelect = document.getElementById('m-sort-select') as HTMLSelectElement | null;
  const pills = document.querySelectorAll('#m-category-pills .m-pill');

  if (searchInput && activeSearch) searchInput.value = activeSearch;
  pills.forEach((p) => {
    const cat = p.getAttribute('data-category') || 'All';
    p.classList.toggle('active', cat.toLowerCase() === activeCategory.toLowerCase());
    p.addEventListener('click', () => {
      pills.forEach((x) => x.classList.remove('active'));
      p.classList.add('active');
      activeCategory = cat;
      renderMobileCatalog();
    });
  });

  searchInput?.addEventListener('input', () => {
    activeSearch = searchInput.value.trim();
    renderMobileCatalog();
  });
  sortSelect?.addEventListener('change', () => {
    activeSort = sortSelect.value;
    renderMobileCatalog();
  });

  function renderMobileCatalog() {
    let list = [...allProducts];
    if (activeCategory !== 'All') {
      list = list.filter((p) => p.category.toLowerCase() === activeCategory.toLowerCase());
    }
    if (activeSearch) {
      const q = activeSearch.toLowerCase();
      list = list.filter(
        (p) => p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
      );
    }
    if (activeSort === 'price-low') list.sort((a, b) => a.price - b.price);
    else if (activeSort === 'price-high') list.sort((a, b) => b.price - a.price);
    else if (activeSort === 'rating') list.sort((a, b) => b.rating - a.rating);

    const countEl = document.getElementById('m-catalog-count');
    if (countEl) countEl.textContent = `${list.length} items`;

    grid!.innerHTML = list.length
      ? list.map(renderMobileCard).join('')
      : '<div class="m-panel" style="grid-column:1/-1; text-align:center;">No matching products found.</div>';
  }

  renderMobileCatalog();
  attachGridListeners(grid);
  if (params.get('id')) openMobileDetail(Number(params.get('id')));
}

async function initMobileAuth(): Promise<void> {
  const loginForm = document.getElementById('m-login-form') as HTMLFormElement | null;
  const regForm = document.getElementById('m-register-form') as HTMLFormElement | null;
  if (!loginForm || !regForm) return;

  const existing = await getCurrentProfile();
  if (existing) {
    window.location.replace(
      existing.role === 'admin'
        ? '/admin/mobile/index.html'
        : getSafeNextUrl('/customer/mobile/profile.html')
    );
    return;
  }

  const tabLogin = document.getElementById('m-tab-login');
  const tabReg = document.getElementById('m-tab-register');
  const switchAuth = (which: 'login' | 'register') => {
    loginForm.hidden = which !== 'login';
    regForm.hidden = which !== 'register';
    tabLogin?.classList.toggle('active', which === 'login');
    tabReg?.classList.toggle('active', which === 'register');
  };
  tabLogin?.addEventListener('click', () => switchAuth('login'));
  tabReg?.addEventListener('click', () => switchAuth('register'));

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('m-login-error');
    const email = (document.getElementById('m-login-email') as HTMLInputElement).value;
    const password = (document.getElementById('m-login-password') as HTMLInputElement).value;
    const { error } = await signInWithPassword(email, password);
    if (error) {
      if (errEl) errEl.textContent = error.message;
      return;
    }
    const profile = await getCurrentProfile();
    window.location.href =
      profile?.role === 'admin'
        ? '/admin/mobile/index.html'
        : getSafeNextUrl('/customer/mobile/profile.html');
  });

  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('m-reg-error');
    const name = (document.getElementById('m-reg-name') as HTMLInputElement).value.trim();
    const email = (document.getElementById('m-reg-email') as HTMLInputElement).value.trim();
    const phone = (document.getElementById('m-reg-phone') as HTMLInputElement).value.trim();
    const pwd = (document.getElementById('m-reg-password') as HTMLInputElement).value;
    if (pwd.length < 8) {
      if (errEl) errEl.textContent = 'Password must be at least 8 characters.';
      return;
    }
    const { data, error } = await signUpCustomer(name, email, phone, pwd);
    if (error) {
      if (errEl) errEl.textContent = error.message;
      return;
    }
    if (!data.session) await signInWithPassword(email, pwd);
    window.location.href = getSafeNextUrl('/customer/mobile/profile.html');
  });
}

async function initMobileCart(): Promise<void> {
  const root = document.getElementById('m-cart-root');
  if (!root) return;

  allProducts = await fetchActiveProducts();
  const params = new URLSearchParams(window.location.search);
  buyNowMode = params.get('buynow') === '1' && !!getBuyNowItem();

  if (params.get('checkout') === 'success' && params.get('order_id')) {
    const token = await getAccessToken();
    if (token) {
      const res = await fetch(
        `/api/checkout?verify_order_id=${encodeURIComponent(params.get('order_id') || '')}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = (await res.json()) as { order?: Order };
        if (buyNowMode) setBuyNowItem(null);
        else clearCart();
        setAppliedPromo('');
        syncStickyCartBar();
        if (data.order) {
          showToast(`Order ${data.order.order_number} confirmed!`, 'success');
        }
      }
    }
  } else if (params.get('checkout') === 'cancelled') {
    showToast('Checkout cancelled. Cart preserved.', 'info');
  }

  const getItems = () => {
    if (buyNowMode) {
      const i = getBuyNowItem();
      return i ? [i] : [];
    }
    return getCart();
  };

  function render() {
    const items: CartItem[] = getItems();
    if (items.length === 0) {
      root!.innerHTML = `
        <div class="m-panel" style="text-align:center; padding:2rem 1rem;">
          <h3>Your cart is empty</h3>
          <p style="font-size:0.875rem; color:var(--color-text-muted);">Browse our gadgets and deals to start shopping.</p>
          <a href="/customer/mobile/product.html" class="m-btn">Browse Gadgets</a>
        </div>`;
      return;
    }

    const promo = getAppliedPromo();
    const summary = computeOrderSummary(items, promo);

    root!.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:0.75rem;">
        ${items
          .map(
            (item) => `
          <div class="m-cart-item">
            <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" />
            <div style="flex:1; min-width:0;">
              <div style="font-weight:700; font-size:0.9rem;">${escapeHtml(item.name)}</div>
              ${
                item.variant_label
                  ? `<div style="font-size:0.75rem; color:var(--color-text-muted);">${escapeHtml(item.variant_label)}</div>`
                  : ''
              }
              <div style="font-weight:800; color:var(--color-primary); margin:0.25rem 0;">${formatPeso(item.price * item.quantity)}</div>
              <div class="m-qty-row">
                <button type="button" class="m-qty-btn m-dec" data-key="${escapeHtml(item.key)}">−</button>
                <span style="min-width:24px; text-align:center; font-weight:700;">${item.quantity}</span>
                <button type="button" class="m-qty-btn m-inc" data-key="${escapeHtml(item.key)}">+</button>
                <button type="button" class="m-btn m-btn-secondary m-btn-sm m-rem" data-key="${escapeHtml(item.key)}" style="margin-left:auto;">Remove</button>
              </div>
            </div>
          </div>`
          )
          .join('')}
      </div>

      <div class="m-panel">
        <div style="font-size:0.82rem; font-weight:700; color:var(--color-primary-dark);">
          ${
            summary.isFreeShipping
              ? 'FREE Shipping unlocked!'
              : `Add ${formatPeso(summary.remainingForFreeShipping)} more for FREE shipping`
          }
        </div>
        <form id="m-promo-form" class="m-search-bar">
          <input type="text" id="m-promo-input" class="m-input" placeholder="Promo (SHOPYEAH100)" value="${escapeHtml(promo)}" />
          <button type="submit" class="m-btn m-btn-secondary m-btn-sm">Apply</button>
        </form>
        <div style="display:flex; justify-content:space-between; font-size:0.9rem;"><span>Subtotal</span><span>${formatPeso(summary.subtotal)}</span></div>
        <div style="display:flex; justify-content:space-between; font-size:0.9rem;"><span>Shipping</span><span>${summary.isFreeShipping ? 'FREE' : formatPeso(summary.shippingFee)}</span></div>
        ${
          summary.promoDiscount > 0
            ? `<div style="display:flex; justify-content:space-between; font-size:0.9rem; color:var(--color-success);"><span>Promo</span><span>-${formatPeso(summary.promoDiscount)}</span></div>`
            : ''
        }
        <div style="display:flex; justify-content:space-between; font-size:1.1rem; font-weight:800; border-top:1px solid var(--color-border); padding-top:0.5rem;">
          <span>Grand Total</span><span>${formatPeso(summary.grandTotal)}</span>
        </div>
        <button type="button" id="m-btn-checkout" class="m-btn m-btn-block">Checkout Now</button>
      </div>

      <div class="m-sheet-overlay" id="m-checkout-sheet">
        <div class="m-sheet">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>Shipping &amp; Payment</strong>
            <button type="button" id="m-checkout-close" class="m-btn m-btn-secondary m-btn-sm">Close</button>
          </div>
          <form id="m-checkout-form" style="display:flex; flex-direction:column; gap:0.75rem;">
            <div class="m-form-group"><label>Full Name</label><input type="text" id="m-co-name" class="m-input" required /></div>
            <div class="m-form-group"><label>Mobile Phone</label><input type="tel" id="m-co-phone" class="m-input" required /></div>
            <div class="m-form-group"><label>Delivery Address</label><textarea id="m-co-addr" class="m-textarea" required></textarea></div>
            <div class="m-form-group">
              <label>Payment Method</label>
              <select id="m-co-method" class="m-select">
                <option value="paymongo">PayMongo (GCash / Maya / Card)</option>
                <option value="cod" ${summary.codAllowed ? '' : 'disabled'}>Cash on Delivery ${summary.codAllowed ? '(≤ ₱15,000)' : '(Disabled > ₱15,000)'}</option>
              </select>
            </div>
            <button type="submit" id="m-co-submit" class="m-btn m-btn-block">Pay ${formatPeso(summary.grandTotal)}</button>
          </form>
        </div>
      </div>`;

    root!.querySelectorAll('.m-dec').forEach((b) =>
      b.addEventListener('click', () => {
        const key = b.getAttribute('data-key') || '';
        const item = getItems().find((i) => i.key === key);
        if (!item) return;
        if (buyNowMode) {
          if (item.quantity <= 1) setBuyNowItem(null);
          else {
            item.quantity -= 1;
            setBuyNowItem(item);
          }
        } else {
          updateCartQuantity(key, item.quantity - 1);
        }
        syncStickyCartBar();
        render();
      })
    );

    root!.querySelectorAll('.m-inc').forEach((b) =>
      b.addEventListener('click', () => {
        const key = b.getAttribute('data-key') || '';
        const item = getItems().find((i) => i.key === key);
        if (!item) return;
        if (buyNowMode) {
          item.quantity = Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, item.quantity + 1);
          setBuyNowItem(item);
        } else {
          updateCartQuantity(key, item.quantity + 1);
        }
        syncStickyCartBar();
        render();
      })
    );

    root!.querySelectorAll('.m-rem').forEach((b) =>
      b.addEventListener('click', () => {
        const key = b.getAttribute('data-key') || '';
        if (buyNowMode) setBuyNowItem(null);
        else removeFromCart(key);
        syncStickyCartBar();
        render();
      })
    );

    document.getElementById('m-promo-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = (document.getElementById('m-promo-input') as HTMLInputElement).value.trim().toUpperCase();
      if (!val) setAppliedPromo('');
      else if (val === PRICING_CONSTANTS.VALID_PROMO_CODE) {
        setAppliedPromo(val);
        showToast('Promo SHOPYEAH100 applied!', 'success');
      } else {
        showToast('Invalid promo code', 'error');
      }
      render();
    });

    const sheet = document.getElementById('m-checkout-sheet');
    document.getElementById('m-btn-checkout')?.addEventListener('click', async () => {
      const profile = await getCurrentProfile();
      if (!profile) {
        window.location.href = `/customer/mobile/auth.html?next=${encodeURIComponent('/customer/mobile/cart.html')}`;
        return;
      }
      (document.getElementById('m-co-name') as HTMLInputElement).value = profile.full_name || '';
      (document.getElementById('m-co-phone') as HTMLInputElement).value = profile.phone || '';
      const addr = profile.default_address || {};
      (document.getElementById('m-co-addr') as HTMLTextAreaElement).value = [
        addr.street,
        addr.barangay,
        addr.city,
        addr.province,
        addr.zip,
      ]
        .filter(Boolean)
        .join(', ');
      sheet?.classList.add('is-active');
    });

    document.getElementById('m-checkout-close')?.addEventListener('click', () =>
      sheet?.classList.remove('is-active')
    );

    document.getElementById('m-checkout-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const token = await getAccessToken();
      if (!token) return;

      const submitBtn = document.getElementById('m-co-submit') as HTMLButtonElement;
      const method = (document.getElementById('m-co-method') as HTMLSelectElement).value as PaymentMethod;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Processing...';

      try {
        const res = await fetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            items: getItems().map((i) => ({
              product_id: i.product_id,
              quantity: i.quantity,
              selections: i.selections,
            })),
            recipient_name: (document.getElementById('m-co-name') as HTMLInputElement).value.trim(),
            phone: (document.getElementById('m-co-phone') as HTMLInputElement).value.trim(),
            shipping_address: (document.getElementById('m-co-addr') as HTMLTextAreaElement).value.trim(),
            promo_code: getAppliedPromo(),
            payment_method: method,
            return_base_path: '/customer/mobile/cart.html',
          }),
        });

        const data = (await res.json()) as CheckoutResponsePayload & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Checkout failed');

        if (data.payment_method === 'paymongo' && data.checkout_url) {
          window.location.href = data.checkout_url;
          return;
        }

        if (buyNowMode) setBuyNowItem(null);
        else clearCart();
        setAppliedPromo('');
        syncStickyCartBar();
        sheet?.classList.remove('is-active');
        showToast(`Order ${data.order_number} placed via COD!`, 'success');
        window.location.href = '/customer/mobile/profile.html';
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = `Pay ${formatPeso(summary.grandTotal)}`;
        showToast(err instanceof Error ? err.message : 'Checkout error', 'error');
      }
    });
  }

  render();
}

async function initMobileProfile(): Promise<void> {
  if (!document.getElementById('m-profile-root')) return;
  const profile = await requireAuth('/customer/mobile/auth.html');
  if (!profile) return;

  const setVal = (id: string, val?: string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && val) el.value = val;
  };
  const headerName = document.getElementById('m-prof-header-name');
  if (headerName) headerName.textContent = profile.full_name || profile.email;

  setVal('m-prof-name', profile.full_name);
  setVal('m-prof-phone', profile.phone);
  const addr = profile.default_address || {};
  setVal('m-addr-street', addr.street);
  setVal('m-addr-barangay', addr.barangay);
  setVal('m-addr-city', addr.city);
  setVal('m-addr-province', addr.province);
  setVal('m-addr-zip', addr.zip);

  document.getElementById('m-prof-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: (document.getElementById('m-prof-name') as HTMLInputElement).value.trim(),
        phone: (document.getElementById('m-prof-phone') as HTMLInputElement).value.trim(),
      })
      .eq('id', profile.id);
    showToast(error ? error.message : 'Profile saved!', error ? 'error' : 'success');
  });

  document.getElementById('m-addr-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const defaultAddress: SavedAddress = {
      street: (document.getElementById('m-addr-street') as HTMLInputElement).value.trim(),
      barangay: (document.getElementById('m-addr-barangay') as HTMLInputElement).value.trim(),
      city: (document.getElementById('m-addr-city') as HTMLInputElement).value.trim(),
      province: (document.getElementById('m-addr-province') as HTMLInputElement).value.trim(),
      zip: (document.getElementById('m-addr-zip') as HTMLInputElement).value.trim(),
    };
    const { error } = await supabase
      .from('profiles')
      .update({ default_address: defaultAddress })
      .eq('id', profile.id);
    showToast(error ? error.message : 'Address saved!', error ? 'error' : 'success');
  });

  const ordersBox = document.getElementById('m-orders-list');
  if (ordersBox) {
    const orders = await fetchMyOrders();
    ordersBox.innerHTML = orders.length
      ? orders
          .map(
            (o) => `
          <div class="m-panel">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>${escapeHtml(o.order_number)}</strong>
              <span class="m-status-pill ${o.payment_status === 'paid' ? 'paid' : ''}">${escapeHtml(o.payment_status)}</span>
            </div>
            <div style="font-size:0.82rem; color:var(--color-text-muted);">${new Date(o.created_at).toLocaleDateString('en-PH')} • ${escapeHtml(o.payment_method)}</div>
            <div style="font-weight:800; color:var(--color-primary-dark);">${formatPeso(o.total_amount)}</div>
          </div>`
          )
          .join('')
      : '<p style="font-size:0.875rem; color:var(--color-text-muted);">No orders placed yet.</p>';
  }

  document.getElementById('m-logout-btn')?.addEventListener('click', async () => {
    await signOutUser();
    window.location.href = '/customer/mobile/auth.html';
  });
}

async function init(): Promise<void> {
  syncStickyCartBar();
  siteContent = await fetchSiteContentMap();
  hydrateAnnouncement();
  await syncHeaderAccount();
  await initMobileAuth();
  await initMobileHome();
  await initMobileCatalog();
  await initMobileCart();
  await initMobileProfile();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void init());
} else {
  void init();
}
