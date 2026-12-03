import { routeByDevice } from '../shared/device-router';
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
  getCurrentProfile,
  getSafeNextUrl,
  removeFromCart,
  renderStars,
  requireAuth,
  saveCart,
  setAppliedPromo,
  setBuyNowItem,
  showToast,
  signInWithPassword,
  signOutUser,
  signUpCustomer,
  supabase,
  updateCartBadge,
  updateCartQuantity,
} from '../shared/supabase';
import {
  PRICING_CONSTANTS,
  type CartItem,
  type CheckoutResponsePayload,
  type Order,
  type PaymentMethod,
  type Product,
  type SavedAddress,
  type SiteContentSection,
  type UserProfile,
} from '../shared/types';

if (routeByDevice()) {
  // Redirecting to /customer/mobile/*
}

const MIN_PASSWORD_LENGTH = 8;

let allProducts: Product[] = [];
let siteContent: Record<string, SiteContentSection> = {};
let activeCategory = 'All';
let activeSearchQuery = '';
let activeSortOption = 'featured';
let buyNowMode = false;

interface DetailModalState {
  product: Product;
  selections: Record<string, number>;
  quantity: number;
}
let detailState: DetailModalState | null = null;
let detailLastFocus: HTMLElement | null = null;

// ----------------------------------------------------------------------------
// Header & Shared CMS Hydration
// ----------------------------------------------------------------------------

function initHeader(): void {
  const hamburgerBtn = document.getElementById('hamburger-btn');
  const mobileNav = document.getElementById('mobile-nav');

  if (hamburgerBtn && mobileNav) {
    hamburgerBtn.addEventListener('click', () => {
      const expanded = hamburgerBtn.getAttribute('aria-expanded') === 'true';
      hamburgerBtn.setAttribute('aria-expanded', String(!expanded));
      mobileNav.classList.toggle('is-open');
    });

    document.addEventListener('click', (e) => {
      const target = e.target as Node;
      if (
        mobileNav.classList.contains('is-open') &&
        !mobileNav.contains(target) &&
        !hamburgerBtn.contains(target)
      ) {
        hamburgerBtn.setAttribute('aria-expanded', 'false');
        mobileNav.classList.remove('is-open');
      }
    });
  }

  updateCartBadge();
}

async function updateAccountUI(): Promise<UserProfile | null> {
  const profile = await getCurrentProfile();
  const accountLink = document.getElementById('account-link') as HTMLAnchorElement | null;
  const accountLabel = document.getElementById('account-label');
  const mobileAccountLink = document.getElementById('mobile-account-link') as HTMLAnchorElement | null;

  if (profile) {
    const dest = profile.role === 'admin' ? '/admin/index.html' : '/customer/profile.html';
    const label =
      profile.role === 'admin'
        ? 'Admin'
        : (profile.full_name || 'Profile').trim().split(/\s+/)[0];

    if (accountLink) {
      accountLink.href = dest;
      accountLink.setAttribute(
        'aria-label',
        profile.role === 'admin' ? 'Open Admin Portal' : `My Profile (${profile.full_name})`
      );
    }
    if (accountLabel) accountLabel.textContent = label;
    if (mobileAccountLink) {
      mobileAccountLink.href = dest;
      mobileAccountLink.textContent =
        profile.role === 'admin' ? 'Admin Portal' : `My Profile (${label})`;
    }
  } else {
    if (accountLink) {
      accountLink.href = '/customer/auth.html';
      accountLink.setAttribute('aria-label', 'Log in or create an account');
    }
    if (accountLabel) accountLabel.textContent = 'Login';
    if (mobileAccountLink) {
      mobileAccountLink.href = '/customer/auth.html';
      mobileAccountLink.textContent = 'Login';
    }
  }

  return profile;
}

function hydrateSharedAnnouncement(): void {
  const bar = document.getElementById('cms-announcement-bar');
  const ann = siteContent.announcement_bar;
  if (!bar || !ann) return;

  const iconSvg =
    '<svg class="announcement-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L3 14h8l-1 8 11-12h-8l1-8z" /></svg>';
  const code = ann.subtitle ? `<strong>${escapeHtml(ann.subtitle)}</strong>` : '';
  bar.innerHTML = `${iconSvg}${escapeHtml(ann.title)} ${ann.body_text ? `| ${escapeHtml(ann.body_text)}` : ''} ${code}`;
}

// ----------------------------------------------------------------------------
// Product Card & Variant Modal
// ----------------------------------------------------------------------------

function productHasOptions(product: Product): boolean {
  return Array.isArray(product.options) && product.options.length > 0;
}

function createProductCardHTML(product: Product): string {
  const hasOptions = productHasOptions(product);
  const outOfStock = product.stock <= 0;
  const discountPercent =
    product.original_price && product.original_price > product.price
      ? Math.round(((product.original_price - product.price) / product.original_price) * 100)
      : 0;

  let stockText = `In stock (${product.stock})`;
  let stockClass = '';
  if (outOfStock) {
    stockText = 'Out of stock';
    stockClass = 'is-out';
  } else if (product.stock <= 5) {
    stockText = `Only ${product.stock} left`;
    stockClass = 'is-low';
  }

  const actionButton = outOfStock
    ? `<button type="button" class="btn-add-cart" disabled>Out of Stock</button>`
    : hasOptions
      ? `<button type="button" class="btn-add-cart btn-check-options" data-product-id="${product.id}">Check</button>`
      : `<button type="button" class="btn-add-cart btn-add-to-cart" data-product-id="${product.id}">
           <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
             <circle cx="9" cy="21" r="1"></circle>
             <circle cx="20" cy="21" r="1"></circle>
             <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
           </svg>
           Add to Cart
         </button>`;

  return `
    <article class="product-card" data-product-id="${product.id}">
      <div class="card-badges">
        ${
          outOfStock
            ? `<span class="badge-tag badge-promo">Sold Out</span>`
            : product.badge
              ? `<span class="badge-tag ${
                  product.badge === 'Flash Deal' || product.badge === 'Sale' || product.badge === 'Hot Deal'
                    ? 'badge-promo'
                    : 'badge-category'
                }">${escapeHtml(product.badge)}</span>`
              : ''
        }
      </div>

      <div class="product-image-container">
        <img
          src="${escapeHtml(product.image_url)}"
          alt="${escapeHtml(product.name)}"
          class="product-image"
          loading="lazy"
          onerror="this.src='data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%22400%22 height=%22300%22><rect width=%22400%22 height=%22300%22 fill=%22%23ffffff%22/><text x=%2250%25%22 y=%2250%25%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 fill=%22%231e56cf%22 font-family=%22sans-serif%22 font-size=%2216%22 font-weight=%22bold%22>SHOPYEAH Tech</text></svg>'"
        />
      </div>

      <span class="product-category-text">${escapeHtml(product.category)}</span>
      <h3 class="product-title">${escapeHtml(product.name)}</h3>

      <div class="product-rating">
        <div class="stars-wrapper" aria-label="Rated ${product.rating} out of 5">
          ${renderStars(product.rating)}
        </div>
        <span class="rating-score">${Number(product.rating).toFixed(1)}</span>
        <span class="rating-count">(${product.reviews_count})</span>
      </div>

      <p class="product-desc">${escapeHtml(product.description)}</p>
      <p class="product-stock-meta ${stockClass}">${stockText}</p>

      <div class="product-price-row">
        <span class="current-price">${formatPeso(product.price)}</span>
        ${
          product.original_price && product.original_price > product.price
            ? `<span class="original-price">${formatPeso(product.original_price)}</span>
               <span class="discount-pill">-${discountPercent}%</span>`
            : ''
        }
      </div>

      ${actionButton}
    </article>
  `;
}

function formatDelta(delta?: number): string {
  if (!delta) return '';
  return delta > 0 ? ` (+${formatPeso(delta)})` : ` (-${formatPeso(Math.abs(delta))})`;
}

function ensureDetailModal(): HTMLElement {
  let modal = document.getElementById('product-detail-modal');
  if (modal) return modal;

  modal = document.createElement('div');
  modal.id = 'product-detail-modal';
  modal.className = 'modal-overlay';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'detail-modal-title');
  modal.innerHTML = '<div class="modal-content detail-modal-content" id="detail-modal-body"></div>';
  document.body.appendChild(modal);

  modal.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target === modal || target.closest('#detail-close-btn')) {
      closeProductDetail();
      return;
    }
    if (!detailState) return;

    const optBtn = target.closest('.option-choice') as HTMLElement | null;
    if (optBtn) {
      const gIdx = optBtn.getAttribute('data-group');
      const vIdx = Number(optBtn.getAttribute('data-value'));
      if (gIdx !== null) {
        detailState.selections[gIdx] = vIdx;
        optBtn
          .closest('.option-values')
          ?.querySelectorAll('.option-choice')
          .forEach((b) => {
            const selected = b === optBtn;
            b.classList.toggle('is-selected', selected);
            b.setAttribute('aria-checked', String(selected));
          });
        updateDetailDynamic();
      }
      return;
    }

    const maxAllowed = Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, Math.max(1, detailState.product.stock));
    if (target.closest('#detail-qty-dec')) {
      if (detailState.quantity > 1) {
        detailState.quantity -= 1;
        updateDetailDynamic();
      }
      return;
    }

    if (target.closest('#detail-qty-inc')) {
      if (detailState.quantity >= maxAllowed) {
        showToast(`Maximum ${maxAllowed} available for this item`, 'info');
        return;
      }
      detailState.quantity += 1;
      updateDetailDynamic();
      return;
    }

    if (target.closest('#detail-add-cart-btn')) {
      if (detailState.product.stock <= 0) {
        showToast('This product is out of stock', 'error');
        return;
      }
      addToCart(detailState.product, detailState.quantity, detailState.selections);
      const variant = computeVariant(detailState.product, detailState.selections);
      showToast(`Added ${detailState.quantity}x ${variant.title} to your cart!`, 'success');
      closeProductDetail();
      return;
    }

    if (target.closest('#detail-buy-now-btn')) {
      if (detailState.product.stock <= 0) {
        showToast('This product is out of stock', 'error');
        return;
      }
      const item = buildCartItem(detailState.product, detailState.selections, detailState.quantity);
      setBuyNowItem(item);
      closeProductDetail();
      void getCurrentProfile().then((prof) => {
        if (!prof) {
          showToast('Please sign in to complete your purchase', 'info');
          window.location.href = `/customer/auth.html?next=${encodeURIComponent('/customer/cart.html?buynow=1')}`;
        } else {
          window.location.href = '/customer/cart.html?buynow=1';
        }
      });
    }
  });

  modal.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    if (input.id === 'detail-qty-input' && detailState) {
      const maxAllowed = Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, Math.max(1, detailState.product.stock));
      let val = parseInt(input.value, 10);
      if (isNaN(val) || val < 1) val = 1;
      if (val > maxAllowed) {
        val = maxAllowed;
        showToast(`Maximum ${maxAllowed} available`, 'info');
      }
      detailState.quantity = val;
      updateDetailDynamic();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal?.classList.contains('is-active')) {
      closeProductDetail();
    }
  });

  return modal;
}

function buildDetailHTML(state: DetailModalState): string {
  const { product, selections, quantity } = state;
  const v = computeVariant(product, selections);
  const outOfStock = product.stock <= 0;
  const maxAllowed = Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, Math.max(1, product.stock));

  const groupsHtml = (product.options || [])
    .map((group, gIdx) => {
      const pickedIdx = selections[String(gIdx)] ?? 0;
      const pickedLabel = group.values[pickedIdx]?.label || '';
      const valuesHtml = group.values
        .map((val, vIdx) => {
          const isSelected = vIdx === pickedIdx;
          if (group.kind === 'color') {
            return `
              <button type="button" class="option-choice option-swatch ${isSelected ? 'is-selected' : ''}"
                data-group="${gIdx}" data-value="${vIdx}" role="radio" aria-checked="${isSelected}"
                aria-label="${escapeHtml(val.label)}" title="${escapeHtml(val.label)}">
                <span class="swatch-dot" style="background:${escapeHtml(val.hex || '#ccc')}"></span>
              </button>`;
          }
          return `
            <button type="button" class="option-choice option-chip ${isSelected ? 'is-selected' : ''}"
              data-group="${gIdx}" data-value="${vIdx}" role="radio" aria-checked="${isSelected}">
              ${escapeHtml(val.label)}${escapeHtml(formatDelta(val.delta))}
            </button>`;
        })
        .join('');

      return `
        <div class="option-group" role="radiogroup" aria-label="${escapeHtml(group.name)}">
          <div class="option-label">
            <span>${escapeHtml(group.name)}:</span>
            <strong data-group-picked="${gIdx}">${escapeHtml(pickedLabel)}</strong>
          </div>
          <div class="option-values">${valuesHtml}</div>
        </div>`;
    })
    .join('');

  return `
    <button type="button" class="modal-close-btn" id="detail-close-btn" aria-label="Close product details">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
        <line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>
    </button>
    <div class="detail-grid">
      <div class="detail-media">
        <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" />
      </div>
      <div class="detail-info">
        <span class="product-category-label">${escapeHtml(product.category)}</span>
        <h2 class="detail-title" id="detail-modal-title">${escapeHtml(product.name)}</h2>
        <div class="product-rating">
          <div class="stars">${renderStars(product.rating)}</div>
          <span>${Number(product.rating).toFixed(1)} (${product.reviews_count} reviews) • ${outOfStock ? 'Out of stock' : `${product.stock} in stock`}</span>
        </div>
        <div class="detail-price-row">
          <span class="product-price" id="detail-price">${formatPeso(v.price)}</span>
          <span class="product-original-price" id="detail-original-price" ${
            v.original_price && v.original_price > v.price ? '' : 'hidden'
          }>${v.original_price ? formatPeso(v.original_price) : ''}</span>
        </div>
        <p class="detail-desc">${escapeHtml(product.description)}</p>
        ${groupsHtml}
        <div class="detail-qty-row">
          <span class="option-label-text">Quantity:</span>
          <div class="qty-controller">
            <button type="button" class="qty-btn" id="detail-qty-dec" aria-label="Decrease quantity">−</button>
            <input type="number" min="1" max="${maxAllowed}" class="qty-input" id="detail-qty-input" value="${quantity}" aria-label="Quantity" />
            <button type="button" class="qty-btn" id="detail-qty-inc" aria-label="Increase quantity">+</button>
          </div>
        </div>
        <div class="detail-ctas">
          <button type="button" class="btn btn-secondary btn-lg" id="detail-add-cart-btn" ${outOfStock ? 'disabled' : ''}>Add to Cart</button>
          <button type="button" class="btn btn-lg" id="detail-buy-now-btn" ${outOfStock ? 'disabled' : ''}>Buy Now — <span id="detail-buy-total">${formatPeso(v.price * quantity)}</span></button>
        </div>
      </div>
    </div>`;
}

function updateDetailDynamic(): void {
  if (!detailState) return;
  const { product, selections, quantity } = detailState;
  const v = computeVariant(product, selections);

  const priceEl = document.getElementById('detail-price');
  const origEl = document.getElementById('detail-original-price');
  const qtyInput = document.getElementById('detail-qty-input') as HTMLInputElement | null;
  const totalEl = document.getElementById('detail-buy-total');

  if (priceEl) priceEl.textContent = formatPeso(v.price);
  if (origEl) {
    if (v.original_price && v.original_price > v.price) {
      origEl.textContent = formatPeso(v.original_price);
      origEl.hidden = false;
    } else {
      origEl.hidden = true;
    }
  }
  if (qtyInput) qtyInput.value = String(quantity);
  if (totalEl) totalEl.textContent = formatPeso(v.price * quantity);

  (product.options || []).forEach((group, gIdx) => {
    const pickedEl = document.querySelector(`[data-group-picked="${gIdx}"]`);
    const picked = group.values[selections[String(gIdx)] ?? 0];
    if (pickedEl && picked) pickedEl.textContent = picked.label;
  });
}

function openProductDetail(productId: number, triggerEl?: HTMLElement | null): void {
  const product = allProducts.find((p) => p.id === productId);
  if (!product) return;

  detailLastFocus = triggerEl || (document.activeElement as HTMLElement | null);
  detailState = {
    product,
    selections: defaultSelections(product),
    quantity: 1,
  };

  const modal = ensureDetailModal();
  const body = document.getElementById('detail-modal-body');
  if (body) body.innerHTML = buildDetailHTML(detailState);
  modal.classList.add('is-active');
  document.getElementById('detail-close-btn')?.focus();
}

function closeProductDetail(): void {
  const modal = document.getElementById('product-detail-modal');
  if (modal) modal.classList.remove('is-active');
  detailState = null;
  detailLastFocus?.focus?.();
  detailLastFocus = null;
}

function attachProductGridListeners(container: HTMLElement): void {
  container.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const addBtn = target.closest('.btn-add-to-cart') as HTMLElement | null;
    if (addBtn) {
      const pid = Number(addBtn.getAttribute('data-product-id'));
      const product = allProducts.find((p) => p.id === pid);
      if (product) {
        addToCart(product, 1);
        showToast(`Added ${product.name} to your cart!`, 'success');
      }
      return;
    }

    const checkBtn = target.closest('.btn-check-options') as HTMLElement | null;
    if (checkBtn) {
      const pid = Number(checkBtn.getAttribute('data-product-id'));
      openProductDetail(pid, checkBtn);
    }
  });
}

// ----------------------------------------------------------------------------
// Page Controllers
// ----------------------------------------------------------------------------

async function initAuthPage(): Promise<void> {
  const loginForm = document.getElementById('login-form') as HTMLFormElement | null;
  const registerForm = document.getElementById('register-form') as HTMLFormElement | null;
  if (!loginForm || !registerForm) return;

  const existing = await getCurrentProfile();
  if (existing) {
    window.location.replace(
      existing.role === 'admin'
        ? '/admin/index.html'
        : getSafeNextUrl('/customer/profile.html')
    );
    return;
  }

  const title = document.getElementById('auth-title');
  const subtitle = document.getElementById('auth-subtitle');
  const tabs = {
    login: document.getElementById('tab-login') as HTMLButtonElement,
    register: document.getElementById('tab-register') as HTMLButtonElement,
  };
  const copy = {
    login: { title: 'Welcome back', subtitle: 'Sign in to check out faster and keep track of your orders.' },
    register: { title: 'Create your account', subtitle: 'No email verification needed — sign up and shop right away.' },
  };

  function switchTab(which: 'login' | 'register', moveFocus: boolean): void {
    const isLogin = which === 'login';
    loginForm!.hidden = !isLogin;
    registerForm!.hidden = isLogin;
    (['login', 'register'] as const).forEach((k) => {
      const active = k === which;
      tabs[k].setAttribute('aria-selected', String(active));
      tabs[k].tabIndex = active ? 0 : -1;
    });
    if (title) title.textContent = copy[which].title;
    if (subtitle) subtitle.textContent = copy[which].subtitle;
    if (moveFocus) tabs[which].focus();
  }

  tabs.login.addEventListener('click', () => switchTab('login', false));
  tabs.register.addEventListener('click', () => switchTab('register', false));
  document.querySelectorAll('[data-auth-switch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = (btn.getAttribute('data-auth-switch') === 'register' ? 'register' : 'login') as
        | 'login'
        | 'register';
      switchTab(target, false);
    });
  });

  document.querySelectorAll('.password-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.getAttribute('data-target') || '') as HTMLInputElement | null;
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', String(show));
    });
  });

  const setFieldError = (input: HTMLInputElement, msg: string) => {
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    const err = document.getElementById(`${input.id}-error`);
    if (err) err.textContent = msg;
  };
  const setFormError = (form: HTMLFormElement, msg: string) => {
    const box = form.querySelector('.auth-form-error') as HTMLElement | null;
    if (box) {
      box.textContent = msg;
      box.hidden = !msg;
    }
  };
  const clearErrors = (form: HTMLFormElement) => {
    form.querySelectorAll('input').forEach((i) => setFieldError(i, ''));
    setFormError(form, '');
  };

  const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  const phoneOk = (v: string) => /^(09|\+639)\d{9}$/.test(v.replace(/[\s-]/g, ''));

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(loginForm);
    const email = document.getElementById('login-email') as HTMLInputElement;
    const password = document.getElementById('login-password') as HTMLInputElement;
    const btn = loginForm.querySelector('button[type="submit"]') as HTMLButtonElement;

    if (!email.value.trim() || !emailOk(email.value.trim())) {
      setFieldError(email, 'Enter a valid email address.');
    }
    if (!password.value) {
      setFieldError(password, 'Enter your password.');
    }
    if (loginForm.querySelector('[aria-invalid="true"]')) return;

    btn.disabled = true;
    btn.textContent = 'Signing in...';

    const { error } = await signInWithPassword(email.value, password.value);
    if (error) {
      btn.disabled = false;
      btn.textContent = 'Sign in';
      setFormError(loginForm, error.message || 'Incorrect email or password.');
      return;
    }

    const profile = await getCurrentProfile();
    showToast(`Welcome back${profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}!`, 'success');
    const dest =
      profile?.role === 'admin' ? '/admin/index.html' : getSafeNextUrl('/customer/profile.html');
    window.location.href = dest;
  });

  document.getElementById('forgot-password-btn')?.addEventListener('click', () => {
    showToast('Contact shopyeah@gmail.com for password assistance.', 'info');
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(registerForm);
    const name = document.getElementById('register-name') as HTMLInputElement;
    const email = document.getElementById('register-email') as HTMLInputElement;
    const phone = document.getElementById('register-phone') as HTMLInputElement;
    const password = document.getElementById('register-password') as HTMLInputElement;
    const confirm = document.getElementById('register-confirm') as HTMLInputElement;
    const btn = registerForm.querySelector('button[type="submit"]') as HTMLButtonElement;

    if (name.value.trim().length < 2) setFieldError(name, 'Enter your full name.');
    if (!emailOk(email.value.trim())) setFieldError(email, 'Enter a valid email address.');
    if (!phoneOk(phone.value.trim())) setFieldError(phone, 'Use a PH mobile number, e.g. 09171234567.');
    if (password.value.length < MIN_PASSWORD_LENGTH) {
      setFieldError(password, `Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    if (confirm.value !== password.value) setFieldError(confirm, 'Passwords do not match.');
    if (registerForm.querySelector('[aria-invalid="true"]')) return;

    btn.disabled = true;
    btn.textContent = 'Creating account...';

    const { data, error } = await signUpCustomer(name.value, email.value, phone.value, password.value);
    if (error) {
      btn.disabled = false;
      btn.textContent = 'Create account';
      setFormError(registerForm, error.message || 'Unable to create account.');
      return;
    }

    if (!data.session) {
      // Fallback sign-in if Supabase returned user cleanly
      await signInWithPassword(email.value, password.value);
    }

    showToast('Account created! Welcome to SHOPYEAH.', 'success');
    window.location.href = getSafeNextUrl('/customer/profile.html');
  });

  if (new URLSearchParams(window.location.search).get('tab') === 'register') {
    switchTab('register', false);
  }
}

async function initHomePage(): Promise<void> {
  const featuredGrid = document.getElementById('featured-product-grid');
  if (!featuredGrid) return;

  allProducts = await fetchActiveProducts();

  // Hydrate Hero Banner CMS
  const hero = siteContent.hero_banner;
  if (hero) {
    const heroTitle = document.getElementById('cms-hero-title');
    const heroDesc = document.getElementById('cms-hero-desc');
    const heroPrimary = document.getElementById('cms-hero-primary-btn') as HTMLAnchorElement | null;
    const heroSecondary = document.getElementById('cms-hero-secondary-btn') as HTMLAnchorElement | null;
    if (heroTitle && hero.title) heroTitle.textContent = hero.title;
    if (heroDesc && hero.body_text) heroDesc.textContent = hero.body_text;
    if (heroPrimary) {
      if (hero.button_text) heroPrimary.textContent = hero.button_text;
      if (hero.button_link) heroPrimary.href = hero.button_link;
    }
    const extra = hero.extra_json || {};
    if (heroSecondary && typeof extra.secondary_button_text === 'string') {
      heroSecondary.textContent = extra.secondary_button_text;
    }
  }

  // Hydrate Hero Featured Card
  const feat = siteContent.hero_featured;
  let featuredProductId = 1;
  if (feat) {
    const badgeEl = document.getElementById('cms-hero-card-badge');
    const titleEl = document.getElementById('cms-hero-card-title');
    const priceEl = document.getElementById('cms-hero-card-price');
    const imgEl = document.getElementById('cms-hero-card-img') as HTMLImageElement | null;
    const btnEl = document.getElementById('hero-view-deal-btn');
    if (badgeEl && feat.subtitle) badgeEl.textContent = feat.subtitle;
    if (titleEl && feat.title) titleEl.textContent = feat.title;
    if (priceEl && feat.body_text) priceEl.textContent = feat.body_text;
    if (imgEl && feat.image_url) imgEl.src = feat.image_url;
    if (btnEl && feat.button_text) btnEl.textContent = feat.button_text;
    if (feat.extra_json && typeof feat.extra_json.product_id === 'number') {
      featuredProductId = feat.extra_json.product_id;
    }
  }

  // Hydrate Trust Strip
  const trustItems = siteContent.trust_strip?.extra_json?.items;
  if (Array.isArray(trustItems)) {
    trustItems.slice(0, 4).forEach((item: Record<string, unknown>, idx: number) => {
      const tEl = document.getElementById(`cms-trust-title-${idx}`);
      const bEl = document.getElementById(`cms-trust-body-${idx}`);
      if (tEl && typeof item.title === 'string') tEl.textContent = item.title;
      if (bEl && typeof item.body === 'string') bEl.textContent = item.body;
    });
  }

  // Hydrate Brand Discovery
  const disc = siteContent.brand_discovery;
  if (disc) {
    const t = document.getElementById('cms-discovery-title');
    const b = document.getElementById('cms-discovery-desc');
    const btn = document.getElementById('cms-discovery-btn') as HTMLAnchorElement | null;
    if (t && disc.title) t.textContent = disc.title;
    if (b && disc.body_text) b.textContent = disc.body_text;
    if (btn && disc.button_text) {
      btn.textContent = disc.button_text;
      if (disc.button_link) btn.href = disc.button_link;
    }
  }

  // Update category counts dynamically from live products
  const counts = new Map<string, number>();
  for (const p of allProducts) {
    counts.set(p.category, (counts.get(p.category) || 0) + 1);
  }
  document.querySelectorAll('[data-category-count]').forEach((el) => {
    const cat = el.getAttribute('data-category-count') || '';
    const count = counts.get(cat) || 0;
    el.textContent = `${count} Product${count === 1 ? '' : 's'}`;
  });

  const heroDealBtn = document.getElementById('hero-view-deal-btn');
  heroDealBtn?.addEventListener('click', () => openProductDetail(featuredProductId, heroDealBtn));

  const featured = allProducts.filter((p) => p.badge || p.rating >= 4.8).slice(0, 8);
  featuredGrid.innerHTML = featured.length
    ? featured.map(createProductCardHTML).join('')
    : '<p class="loading-state">No featured products found yet.</p>';
  attachProductGridListeners(featuredGrid);
}

function initAboutAndContactCMS(): void {
  const about = siteContent.about_story;
  if (about && document.getElementById('about-page-root')) {
    const titleEl = document.getElementById('cms-about-title');
    const subEl = document.getElementById('cms-about-tag');
    const bodyEl = document.getElementById('cms-about-body');
    const missionEl = document.getElementById('cms-about-mission');
    const visionEl = document.getElementById('cms-about-vision');
    if (subEl && about.subtitle) subEl.textContent = about.subtitle;
    if (titleEl && about.title) titleEl.textContent = about.title;
    if (bodyEl && about.body_text) bodyEl.textContent = about.body_text;
    const extra = about.extra_json || {};
    if (missionEl && typeof extra.mission === 'string') missionEl.textContent = extra.mission;
    if (visionEl && typeof extra.vision === 'string') visionEl.textContent = extra.vision;
  }

  const contact = siteContent.contact_info;
  if (contact && document.getElementById('contact-page-root')) {
    const extra = contact.extra_json || {};
    const emailEl = document.getElementById('cms-contact-email') as HTMLAnchorElement | null;
    const mobileEl = document.getElementById('cms-contact-mobile') as HTMLAnchorElement | null;
    const telEl = document.getElementById('cms-contact-tel') as HTMLAnchorElement | null;
    const hoursEl = document.getElementById('cms-contact-hours');
    if (emailEl && typeof extra.email === 'string') {
      emailEl.textContent = extra.email;
      emailEl.href = `mailto:${extra.email}`;
    }
    if (mobileEl && typeof extra.mobile === 'string') {
      mobileEl.textContent = extra.mobile;
      mobileEl.href = `tel:${extra.mobile}`;
    }
    if (telEl && typeof extra.telephone === 'string') {
      telEl.textContent = extra.telephone;
      telEl.href = `tel:${extra.telephone}`;
    }
    if (hoursEl && contact.subtitle) hoursEl.textContent = contact.subtitle;
  }

  const contactForm = document.getElementById('contact-form') as HTMLFormElement | null;
  if (contactForm) {
    contactForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = (document.getElementById('contact-name') as HTMLInputElement).value.trim();
      const email = (document.getElementById('contact-email') as HTMLInputElement).value.trim();
      const message = (document.getElementById('contact-message') as HTMLTextAreaElement).value.trim();
      if (!name || !email || !message) {
        showToast('Please fill out all required fields', 'error');
        return;
      }
      showToast('Message received! Our Pinoy Care team will reply within 24 hours.', 'success');
      contactForm.reset();
    });
  }
}

async function initCatalogPage(): Promise<void> {
  const grid = document.getElementById('product-grid');
  if (!grid) return;

  grid.innerHTML = '<div class="loading-state">Loading products...</div>';
  allProducts = await fetchActiveProducts();

  const params = new URLSearchParams(window.location.search);
  const catParam = params.get('category');
  const searchParam = params.get('search');
  const idParam = params.get('id');

  if (catParam) activeCategory = catParam;
  if (searchParam) activeSearchQuery = searchParam;

  const pills = document.querySelectorAll('#category-filter-pills .filter-pill');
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

  const searchInput = document.getElementById('catalog-search-input') as HTMLInputElement | null;
  const clearBtn = document.getElementById('catalog-search-clear');
  if (searchInput) {
    if (activeSearchQuery) {
      searchInput.value = activeSearchQuery;
      clearBtn?.classList.add('visible');
    }
    searchInput.addEventListener('input', () => {
      activeSearchQuery = searchInput.value.trim();
      clearBtn?.classList.toggle('visible', activeSearchQuery.length > 0);
      renderFilteredCatalog();
    });
    clearBtn?.addEventListener('click', () => {
      searchInput.value = '';
      activeSearchQuery = '';
      clearBtn.classList.remove('visible');
      renderFilteredCatalog();
    });
  }

  const sortSelect = document.getElementById('catalog-sort-select') as HTMLSelectElement | null;
  sortSelect?.addEventListener('change', () => {
    activeSortOption = sortSelect.value;
    renderFilteredCatalog();
  });

  renderFilteredCatalog();
  attachProductGridListeners(grid);

  if (idParam) {
    const pid = Number(idParam);
    if (pid) openProductDetail(pid);
  }
}

function renderFilteredCatalog(): void {
  const grid = document.getElementById('product-grid');
  const countMeta = document.getElementById('product-count-meta');
  if (!grid) return;

  let filtered = [...allProducts];
  if (activeCategory !== 'All') {
    filtered = filtered.filter((p) => p.category.toLowerCase() === activeCategory.toLowerCase());
  }
  if (activeSearchQuery) {
    const q = activeSearchQuery.toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }

  if (activeSortOption === 'price-low') filtered.sort((a, b) => a.price - b.price);
  else if (activeSortOption === 'price-high') filtered.sort((a, b) => b.price - a.price);
  else if (activeSortOption === 'name-az') filtered.sort((a, b) => a.name.localeCompare(b.name));
  else if (activeSortOption === 'rating') filtered.sort((a, b) => b.rating - a.rating);

  if (countMeta) {
    countMeta.textContent = `Showing ${filtered.length} of ${allProducts.length} products`;
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <h3>No products found</h3>
        <p>No gadgets matched "${escapeHtml(activeSearchQuery)}" in ${escapeHtml(activeCategory)}.</p>
        <button type="button" class="btn btn-secondary" id="reset-catalog-filters-btn">Reset Filters</button>
      </div>`;
    document.getElementById('reset-catalog-filters-btn')?.addEventListener('click', () => {
      activeCategory = 'All';
      activeSearchQuery = '';
      const searchInput = document.getElementById('catalog-search-input') as HTMLInputElement | null;
      if (searchInput) searchInput.value = '';
      document.getElementById('catalog-search-clear')?.classList.remove('visible');
      document.querySelectorAll('#category-filter-pills .filter-pill').forEach((p) => {
        p.classList.toggle('active', p.getAttribute('data-category') === 'All');
      });
      renderFilteredCatalog();
    });
    return;
  }

  grid.innerHTML = filtered.map(createProductCardHTML).join('');
}

// ----------------------------------------------------------------------------
// Cart & PayMongo / COD Checkout Controller
// ----------------------------------------------------------------------------

function getActiveCartItems(): CartItem[] {
  if (buyNowMode) {
    const item = getBuyNowItem();
    return item ? [item] : [];
  }
  return getCart();
}

function updateActiveItemQty(key: string, qty: number): void {
  const product = allProducts.find((p) => key === String(p.id) || key.startsWith(`${p.id}|`));
  const maxStock = product ? product.stock : PRICING_CONSTANTS.MAX_QTY_PER_ITEM;
  if (buyNowMode) {
    const item = getBuyNowItem();
    if (!item) return;
    if (qty <= 0) setBuyNowItem(null);
    else {
      item.quantity = Math.min(Math.min(PRICING_CONSTANTS.MAX_QTY_PER_ITEM, maxStock), qty);
      setBuyNowItem(item);
    }
    window.dispatchEvent(new CustomEvent('cart-updated'));
  } else {
    updateCartQuantity(key, qty, maxStock);
  }
}

function removeActiveItem(key: string): void {
  if (buyNowMode) {
    setBuyNowItem(null);
    window.dispatchEvent(new CustomEvent('cart-updated'));
  } else {
    removeFromCart(key);
  }
}

function syncCartPricesFromCatalog(): void {
  if (!allProducts.length) return;
  const prodMap = new Map(allProducts.map((p) => [p.id, p]));
  const cart = getCart();
  let changed = false;

  const updated = cart
    .filter((item) => prodMap.has(item.product_id))
    .map((item) => {
      const p = prodMap.get(item.product_id)!;
      const v = computeVariant(p, item.selections || {});
      if (v.price !== item.price || p.image_url !== item.image_url || p.name !== item.name) {
        changed = true;
      }
      return {
        ...item,
        name: v.title,
        price: v.price,
        original_price: v.original_price,
        image_url: p.image_url,
        variant_label: v.variant_label,
      };
    });

  if (changed || updated.length !== cart.length) {
    saveCart(updated);
  }
}

async function initCartPage(): Promise<void> {
  const cartRoot = document.getElementById('cart-page-root');
  if (!cartRoot) return;

  allProducts = await fetchActiveProducts();
  syncCartPricesFromCatalog();

  const params = new URLSearchParams(window.location.search);
  buyNowMode = params.get('buynow') === '1' && !!getBuyNowItem();
  if (!buyNowMode) setBuyNowItem(null);

  const checkoutState = params.get('checkout');
  const orderId = params.get('order_id');

  if (checkoutState === 'success' && orderId) {
    await verifyReturnedPaymongoOrder(orderId);
  } else if (checkoutState === 'cancelled') {
    showToast('PayMongo checkout was cancelled. Your items are still in your cart.', 'info');
  }

  renderCartView();
  window.addEventListener('cart-updated', () => renderCartView());
}

async function verifyReturnedPaymongoOrder(orderId: string): Promise<void> {
  const token = await getAccessToken();
  if (!token) return;

  try {
    const res = await fetch(`/api/checkout?verify_order_id=${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const data = (await res.json()) as { order?: Order };
    const order = data.order;
    if (!order) return;

    if (buyNowMode) setBuyNowItem(null);
    else clearCart();
    setAppliedPromo('');
    updateCartBadge();

    renderCartView();
    showOrderSuccessModal(order);
  } catch (err) {
    console.error('Order verification failed:', err);
  }
}

function showOrderSuccessModal(order: {
  order_number: string;
  payment_method: string;
  payment_status: string;
  recipient_name: string;
}): void {
  const modal = document.getElementById('order-success-modal');
  if (!modal) return;
  const trackEl = document.getElementById('success-tracking-id');
  const payEl = document.getElementById('success-payment-method');
  const recEl = document.getElementById('success-recipient');

  if (trackEl) trackEl.textContent = order.order_number;
  if (payEl) {
    const statusLabel = order.payment_status === 'paid' ? 'Paid' : 'Pending';
    payEl.textContent = `${order.payment_method.toUpperCase()} (${statusLabel})`;
  }
  if (recEl) recEl.textContent = order.recipient_name;

  modal.classList.add('is-active');
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('is-active');
  });
}

function formatSavedAddress(addr?: SavedAddress): string {
  if (!addr) return '';
  return [addr.street, addr.barangay, addr.city, addr.province, addr.zip].filter(Boolean).join(', ');
}

function renderCartView(): void {
  const cartRoot = document.getElementById('cart-page-root');
  if (!cartRoot) return;

  const items = getActiveCartItems();
  const itemCount = items.reduce((sum, i) => sum + (i.quantity || 1), 0);

  if (items.length === 0) {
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
        <p>Explore our best-selling smartphones, laptops, audio gear, and gaming tech.</p>
        <a href="/customer/product.html" class="btn btn-lg">Go to Products</a>
      </div>
      ${buildSuccessModalHTML()}
    `;
    return;
  }

  const appliedPromo = getAppliedPromo();
  const summary = computeOrderSummary(items, appliedPromo);

  cartRoot.innerHTML = `
    <div class="cart-layout">
      <section class="cart-items-panel" aria-label="Cart Items">
        <div class="cart-panel-header">
          <h2 class="cart-panel-title">${buyNowMode ? 'Buy Now' : 'Your Items'} (${itemCount})</h2>
          ${buyNowMode ? '' : '<button type="button" class="cart-clear-btn" id="btn-clear-cart">Clear Cart</button>'}
        </div>

        ${
          buyNowMode
            ? `<div class="buynow-banner">
                 <span>Checking out this item only. Your saved cart is unchanged.</span>
                 <a href="/customer/cart.html">View full cart</a>
               </div>`
            : ''
        }

        <div class="cart-items-list">
          ${items
            .map(
              (item) => `
            <div class="cart-item-row" data-key="${escapeHtml(item.key)}">
              <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" class="cart-item-thumb" loading="lazy" />
              <div class="cart-item-details">
                <span class="cart-item-category">${escapeHtml(item.category)}</span>
                <h3 class="cart-item-title">${escapeHtml(item.name)}</h3>
                ${item.variant_label ? `<span class="cart-item-variant">${escapeHtml(item.variant_label)}</span>` : ''}
                <span class="cart-item-unit-price">${formatPeso(item.price)} each</span>
              </div>
              <div class="qty-controller">
                <button type="button" class="qty-btn btn-qty-dec" data-key="${escapeHtml(item.key)}" aria-label="Decrease quantity">−</button>
                <input type="number" min="1" max="${PRICING_CONSTANTS.MAX_QTY_PER_ITEM}" class="qty-input" value="${item.quantity}" data-key="${escapeHtml(item.key)}" aria-label="Quantity" />
                <button type="button" class="qty-btn btn-qty-inc" data-key="${escapeHtml(item.key)}" aria-label="Increase quantity">+</button>
              </div>
              <div class="cart-item-subtotal">${formatPeso(item.price * item.quantity)}</div>
              <button type="button" class="cart-item-remove" data-key="${escapeHtml(item.key)}" aria-label="Remove item">
                <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
              </button>
            </div>`
            )
            .join('')}
        </div>
      </section>

      <aside class="order-summary-card" aria-label="Order Summary">
        <h2 class="summary-title">Order Summary</h2>
        <div class="shipping-progress-wrapper">
          <div class="shipping-progress-text">
            ${
              summary.isFreeShipping
                ? '<span class="shipping-unlocked-msg">You\'ve unlocked <strong>FREE Shipping!</strong></span>'
                : `<span>Add <strong>${formatPeso(summary.remainingForFreeShipping)}</strong> more for FREE Shipping!</span>`
            }
          </div>
          <div class="shipping-progress-bar-bg">
            <div class="shipping-progress-bar-fill" style="width: ${summary.shippingProgressPercent}%"></div>
          </div>
        </div>

        <div class="summary-row">
          <span>Items Subtotal</span>
          <span>${formatPeso(summary.subtotal)}</span>
        </div>
        <div class="summary-row">
          <span>Estimated Shipping</span>
          <span>${summary.isFreeShipping ? '<strong style="color:var(--color-success)">FREE</strong>' : formatPeso(summary.shippingFee)}</span>
        </div>
        ${
          summary.promoDiscount > 0
            ? `<div class="summary-row" style="color:var(--color-success)">
                 <span>Promo Code (${escapeHtml(appliedPromo)})</span>
                 <span>-${formatPeso(summary.promoDiscount)}</span>
               </div>`
            : ''
        }

        <form class="promo-box" id="promo-code-form">
          <input type="text" class="promo-input" id="promo-code-input" placeholder="Promo code (SHOPYEAH100)" value="${escapeHtml(appliedPromo)}" aria-label="Promo Code" />
          <button type="submit" class="btn btn-secondary btn-sm">${appliedPromo ? 'Applied' : 'Apply'}</button>
        </form>
        <div id="promo-feedback-msg" class="promo-message"></div>

        <div class="summary-row total-row">
          <span>Grand Total</span>
          <span class="total-amount">${formatPeso(summary.grandTotal)}</span>
        </div>

        <button type="button" class="btn btn-block btn-lg" id="btn-proceed-checkout">Proceed to Checkout</button>

        <div class="checkout-trust-badges">
          <span class="checkout-trust-pill">PayMongo Secured</span>
          <span>•</span>
          <span>GCash / Maya / Card</span>
          <span>•</span>
          <span>COD ≤ ₱15,000</span>
        </div>
      </aside>
    </div>

    <!-- Checkout Modal -->
    <div class="modal-overlay" id="checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-modal-title">
      <div class="modal-content">
        <button type="button" class="modal-close-btn" id="modal-close-x" aria-label="Close checkout modal">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
        <div class="modal-header">
          <h2 class="modal-title" id="checkout-modal-title">Complete Your Order</h2>
          <p class="modal-subtitle">Review your delivery details and select your payment method.</p>
        </div>

        <form id="checkout-form">
          <div class="form-group">
            <label class="form-label" for="checkout-name">Full Name *</label>
            <input type="text" id="checkout-name" class="form-input" required placeholder="e.g. Juan Dela Cruz" />
          </div>
          <div class="form-group">
            <label class="form-label" for="checkout-phone">Mobile Phone Number *</label>
            <input type="tel" id="checkout-phone" class="form-input" required placeholder="e.g. 09171234567" />
          </div>
          <div class="form-group">
            <label class="form-label" for="checkout-address">Complete Delivery Address *</label>
            <textarea id="checkout-address" class="form-textarea" required rows="3" placeholder="House/Unit No., Street, Barangay, City, Province"></textarea>
          </div>
          <div class="form-group">
            <span class="form-label">Payment Method *</span>
            <div class="payment-choice-group">
              <label class="payment-choice-card is-selected">
                <input type="radio" name="checkout-payment" value="paymongo" checked />
                <div>
                  <div class="payment-choice-title">PayMongo Online Checkout</div>
                  <div class="payment-choice-desc">GCash, Maya, Credit/Debit Card</div>
                </div>
              </label>
              <label class="payment-choice-card ${summary.codAllowed ? '' : 'is-disabled'}">
                <input type="radio" name="checkout-payment" value="cod" ${summary.codAllowed ? '' : 'disabled'} />
                <div>
                  <div class="payment-choice-title">Cash on Delivery (COD)</div>
                  <div class="payment-choice-desc">Pay cash upon courier arrival (orders up to ₱15,000)</div>
                  ${
                    summary.codAllowed
                      ? ''
                      : '<div class="cod-limit-note">Unavailable: Orders over ₱15,000 require PayMongo online payment.</div>'
                  }
                </div>
              </label>
            </div>
          </div>

          <div style="background-color:var(--color-bg); padding:1rem; border-radius:var(--radius-md); margin-bottom:1.25rem;">
            <div style="display:flex; justify-content:space-between;">
              <span>Amount to Pay:</span>
              <strong style="color:var(--color-primary); font-size:1.125rem;">${formatPeso(summary.grandTotal)}</strong>
            </div>
          </div>

          <button type="submit" class="btn btn-block btn-lg" id="btn-submit-order">
            Confirm &amp; Continue
          </button>
        </form>
      </div>
    </div>
    ${buildSuccessModalHTML()}
  `;

  attachCartListeners(summary.codAllowed);
}

function buildSuccessModalHTML(): string {
  return `
    <div class="modal-overlay" id="order-success-modal" role="dialog" aria-modal="true">
      <div class="modal-content" style="text-align:center;">
        <div class="modal-icon-success">
          <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg>
        </div>
        <h2 class="modal-title">Salamat! Order Confirmed</h2>
        <p class="modal-subtitle" style="margin-bottom:1.25rem;">
          Your order <strong id="success-tracking-id">#SY-000000</strong> has been recorded.
        </p>
        <div style="background:var(--color-bg); padding:1rem; border-radius:var(--radius-md); margin-bottom:1.5rem; font-size:0.875rem; text-align:left;">
          <p style="margin-bottom:0.4rem;"><strong>Payment:</strong> <span id="success-payment-method">PayMongo</span></p>
          <p style="margin-bottom:0.4rem;"><strong>Delivery To:</strong> <span id="success-recipient">Customer</span></p>
          <p style="margin:0;"><strong>Estimated Arrival:</strong> 2–4 Business Days</p>
        </div>
        <div style="display:flex; flex-direction:column; gap:0.65rem;">
          <a href="/customer/profile.html?tab=orders" class="btn btn-secondary btn-block">View in Order History</a>
          <a href="/customer/product.html" class="btn btn-block">Continue Shopping</a>
        </div>
      </div>
    </div>`;
}

function attachCartListeners(codAllowed: boolean): void {
  document.querySelectorAll('.btn-qty-dec').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-key') || '';
      const item = getActiveCartItems().find((i) => i.key === key);
      if (item) updateActiveItemQty(key, item.quantity - 1);
    });
  });

  document.querySelectorAll('.btn-qty-inc').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-key') || '';
      const item = getActiveCartItems().find((i) => i.key === key);
      if (item) updateActiveItemQty(key, item.quantity + 1);
    });
  });

  document.querySelectorAll('.qty-input').forEach((input) => {
    input.addEventListener('change', () => {
      const el = input as HTMLInputElement;
      const key = el.getAttribute('data-key') || '';
      let val = parseInt(el.value, 10);
      if (isNaN(val) || val < 1) val = 1;
      updateActiveItemQty(key, val);
    });
  });

  document.querySelectorAll('.cart-item-remove').forEach((btn) => {
    btn.addEventListener('click', () => removeActiveItem(btn.getAttribute('data-key') || ''));
  });

  document.getElementById('btn-clear-cart')?.addEventListener('click', () => {
    if (window.confirm('Clear all items in your cart?')) clearCart();
  });

  document.getElementById('promo-code-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('promo-code-input') as HTMLInputElement;
    const feedback = document.getElementById('promo-feedback-msg');
    const code = input.value.trim().toUpperCase();
    if (!code) {
      setAppliedPromo('');
      renderCartView();
      return;
    }
    if (code === PRICING_CONSTANTS.VALID_PROMO_CODE) {
      setAppliedPromo(code);
      renderCartView();
      showToast('Promo code applied: ₱100 OFF!', 'success');
    } else if (feedback) {
      feedback.className = 'promo-message error';
      feedback.textContent = 'Invalid promo code. Try SHOPYEAH100';
    }
  });

  const checkoutBtn = document.getElementById('btn-proceed-checkout');
  const checkoutModal = document.getElementById('checkout-modal');
  const closeModalBtn = document.getElementById('modal-close-x');
  const checkoutForm = document.getElementById('checkout-form') as HTMLFormElement | null;

  const openCheckoutModal = async () => {
    const profile = await getCurrentProfile();
    if (!profile) {
      showToast('Please sign in to proceed with checkout', 'info');
      const next = buyNowMode ? '/customer/cart.html?buynow=1' : '/customer/cart.html';
      window.location.href = `/customer/auth.html?next=${encodeURIComponent(next)}`;
      return;
    }
    const nameInput = document.getElementById('checkout-name') as HTMLInputElement | null;
    const phoneInput = document.getElementById('checkout-phone') as HTMLInputElement | null;
    const addrInput = document.getElementById('checkout-address') as HTMLTextAreaElement | null;

    if (nameInput && !nameInput.value.trim()) nameInput.value = profile.full_name || '';
    if (phoneInput && !phoneInput.value.trim()) phoneInput.value = profile.phone || '';
    if (addrInput && !addrInput.value.trim()) addrInput.value = formatSavedAddress(profile.default_address);

    checkoutModal?.classList.add('is-active');
  };

  checkoutBtn?.addEventListener('click', () => {
    void openCheckoutModal();
  });

  closeModalBtn?.addEventListener('click', () => checkoutModal?.classList.remove('is-active'));
  checkoutModal?.addEventListener('click', (e) => {
    if (e.target === checkoutModal) checkoutModal.classList.remove('is-active');
  });

  document.querySelectorAll('input[name="checkout-payment"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      document.querySelectorAll('.payment-choice-card').forEach((c) => c.classList.remove('is-selected'));
      (radio as HTMLInputElement).closest('.payment-choice-card')?.classList.add('is-selected');
    });
  });

  if (buyNowMode && checkoutModal) {
    void openCheckoutModal();
  }

  checkoutForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = await getAccessToken();
    if (!token) {
      window.location.href = '/customer/auth.html?next=/customer/cart.html';
      return;
    }

    const name = (document.getElementById('checkout-name') as HTMLInputElement).value.trim();
    const phone = (document.getElementById('checkout-phone') as HTMLInputElement).value.trim();
    const address = (document.getElementById('checkout-address') as HTMLTextAreaElement).value.trim();
    const selectedRadio = document.querySelector(
      'input[name="checkout-payment"]:checked'
    ) as HTMLInputElement | null;
    const paymentMethod: PaymentMethod =
      selectedRadio?.value === 'cod' && codAllowed ? 'cod' : 'paymongo';

    if (!name || !phone || !address) {
      showToast('Please complete all required shipping fields', 'error');
      return;
    }

    const submitBtn = document.getElementById('btn-submit-order') as HTMLButtonElement;
    submitBtn.disabled = true;
    submitBtn.textContent =
      paymentMethod === 'paymongo' ? 'Redirecting to PayMongo...' : 'Placing Order...';

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          items: getActiveCartItems().map((i) => ({
            product_id: i.product_id,
            quantity: i.quantity,
            selections: i.selections,
          })),
          recipient_name: name,
          phone,
          shipping_address: address,
          promo_code: getAppliedPromo(),
          payment_method: paymentMethod,
          return_base_path: '/customer/cart.html',
        }),
      });

      const data = (await res.json()) as CheckoutResponsePayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Checkout failed');
      }

      if (data.payment_method === 'paymongo' && data.checkout_url) {
        window.location.href = data.checkout_url;
        return;
      }

      checkoutModal?.classList.remove('is-active');
      if (buyNowMode) setBuyNowItem(null);
      else clearCart();
      setAppliedPromo('');
      updateCartBadge();

      showOrderSuccessModal({
        order_number: data.order_number,
        payment_method: 'Cash on Delivery',
        payment_status: data.payment_status,
        recipient_name: name,
      });
      showToast('Order placed successfully!', 'success');
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Confirm & Continue';
      showToast(err instanceof Error ? err.message : 'Checkout error', 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// Profile Page Controller
// ----------------------------------------------------------------------------

async function initProfilePage(): Promise<void> {
  if (!document.getElementById('profile-page-root')) return;

  const profile = await requireAuth('/customer/auth.html');
  if (!profile) return;

  const nameEl = document.getElementById('sidebar-user-name');
  const emailEl = document.getElementById('sidebar-user-email');
  const initialsEl = document.getElementById('profile-initials');

  const updateSidebarUser = (name: string) => {
    if (nameEl) nameEl.textContent = name || 'Customer';
    if (initialsEl) {
      const parts = (name || 'SY').trim().split(/\s+/);
      initialsEl.textContent = (
        parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)
      ).toUpperCase();
    }
  };

  updateSidebarUser(profile.full_name);
  if (emailEl) emailEl.textContent = profile.email;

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

  // Tabs & responsive inline slots
  const navButtons = document.querySelectorAll('.profile-nav-btn');
  const tabPanels = document.querySelectorAll('.profile-tab-content');
  const mainPanel = document.querySelector('.profile-main-panel');
  const TAB_KEYS = ['personal', 'address', 'orders', 'security'];

  function syncLayout() {
    const isMobile = window.innerWidth <= 900;
    TAB_KEYS.forEach((key) => {
      const panel = document.getElementById(`tab-panel-${key}`);
      const slot = document.querySelector(`.profile-mobile-slot[data-slot="${key}"]`);
      if (!panel) return;
      if (isMobile && slot && panel.parentElement !== slot) slot.appendChild(panel);
      else if (!isMobile && mainPanel && panel.parentElement !== mainPanel) mainPanel.appendChild(panel);
    });
  }

  function activateTab(key: string) {
    navButtons.forEach((b) => {
      const active = b.getAttribute('data-tab') === key;
      b.classList.toggle('active', active);
      b.setAttribute('aria-expanded', String(active));
    });
    tabPanels.forEach((p) => {
      const active = p.id === `tab-panel-${key}`;
      (p as HTMLElement).hidden = !active;
      p.classList.toggle('active', active);
    });
  }

  syncLayout();
  window.addEventListener('resize', syncLayout);
  navButtons.forEach((b) =>
    b.addEventListener('click', () => activateTab(b.getAttribute('data-tab') || 'personal'))
  );

  const initialTab = new URLSearchParams(window.location.search).get('tab');
  if (initialTab && TAB_KEYS.includes(initialTab)) activateTab(initialTab);

  // Save Personal Details
  document.getElementById('profile-personal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fullName = nameInput?.value.trim() || '';
    const phone = phoneInput?.value.trim() || '';
    if (!fullName || !phone) {
      showToast('Please fill out name and mobile number', 'error');
      return;
    }

    const { error } = await supabase
      .from('profiles')
      .update({ full_name: fullName, phone })
      .eq('id', profile.id);

    if (error) {
      showToast(error.message || 'Failed to update profile', 'error');
      return;
    }
    updateSidebarUser(fullName);
    await updateAccountUI();
    showToast('Personal details saved!', 'success');
  });

  // Save Address
  document.getElementById('profile-address-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const defaultAddress: SavedAddress = {
      street: (document.getElementById('address-street') as HTMLInputElement).value.trim(),
      barangay: (document.getElementById('address-barangay') as HTMLInputElement).value.trim(),
      city: (document.getElementById('address-city') as HTMLInputElement).value.trim(),
      province: (document.getElementById('address-province') as HTMLInputElement).value.trim(),
      zip: (document.getElementById('address-zip') as HTMLInputElement).value.trim(),
    };

    if (!defaultAddress.street || !defaultAddress.barangay || !defaultAddress.city || !defaultAddress.province) {
      showToast('Please complete all required address fields', 'error');
      return;
    }

    const { error } = await supabase
      .from('profiles')
      .update({ default_address: defaultAddress })
      .eq('id', profile.id);

    if (error) {
      showToast(error.message || 'Failed to save address', 'error');
      return;
    }
    showToast('Delivery address saved!', 'success');
  });

  // Render Order History from Supabase
  const ordersContainer = document.getElementById('profile-orders-list');
  if (ordersContainer) {
    ordersContainer.innerHTML = '<div class="loading-state">Loading orders...</div>';
    const orders = await fetchMyOrders();
    if (orders.length === 0) {
      ordersContainer.innerHTML = `
        <div class="empty-state" style="padding: 3rem 1.5rem;">
          <h3>No orders placed yet</h3>
          <p>When you place an order on SHOPYEAH, you can track its payment and delivery status here.</p>
          <a href="/customer/product.html" class="btn btn-secondary">Shop Famous Gadgets</a>
        </div>`;
    } else {
      ordersContainer.innerHTML = orders
        .map((order) => {
          const payBadgeClass =
            order.payment_status === 'paid'
              ? 'order-status-paid'
              : order.payment_status === 'failed'
                ? 'order-status-failed'
                : 'order-status-pending';

          const itemsHtml = (order.order_items || [])
            .map(
              (item) => `
              <div class="order-item-snippet">
                <span class="order-item-name">${escapeHtml(item.product_name)}${
                  item.variant_label ? ` (${escapeHtml(item.variant_label)})` : ''
                }</span>
                <span class="order-item-qty">x${item.quantity}</span>
                <span class="order-item-price">${formatPeso(item.unit_price * item.quantity)}</span>
              </div>`
            )
            .join('');

          return `
            <article class="order-history-card">
              <div class="order-card-header">
                <div>
                  <span class="order-card-id">${escapeHtml(order.order_number)}</span>
                  <span class="order-card-date">• ${new Date(order.created_at).toLocaleDateString('en-PH', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}</span>
                </div>
                <div style="display:flex; gap:0.4rem;">
                  <span class="order-status-badge ${payBadgeClass}">Pay: ${escapeHtml(order.payment_status)}</span>
                  <span class="order-status-badge order-status-processing">${escapeHtml(order.order_status)}</span>
                </div>
              </div>
              <div class="order-card-body">
                <div class="order-items-list">${itemsHtml}</div>
              </div>
              <div class="order-card-footer">
                <div class="order-card-payment">Method: <strong>${escapeHtml(order.payment_method)}</strong></div>
                <div class="order-card-total">Total: <strong>${formatPeso(order.total_amount)}</strong></div>
              </div>
            </article>`;
        })
        .join('');
    }
  }

  // Change Password
  document.getElementById('profile-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPwdInput = document.getElementById('change-pwd-new') as HTMLInputElement;
    const newPassword = newPwdInput.value;
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      showToast(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`, 'error');
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      showToast(error.message || 'Failed to update password', 'error');
      return;
    }
    newPwdInput.value = '';
    const currInput = document.getElementById('change-pwd-current') as HTMLInputElement | null;
    if (currInput) currInput.value = '';
    showToast('Password updated successfully!', 'success');
  });

  // Logout
  document.getElementById('profile-btn-logout')?.addEventListener('click', async () => {
    await signOutUser();
    showToast('Logged out successfully', 'info');
    window.location.href = '/customer/auth.html';
  });
}

// ----------------------------------------------------------------------------
// App Bootstrap
// ----------------------------------------------------------------------------

async function initApp(): Promise<void> {
  initHeader();
  siteContent = await fetchSiteContentMap();
  hydrateSharedAnnouncement();
  await updateAccountUI();
  await initAuthPage();
  await initHomePage();
  initAboutAndContactCMS();
  await initCatalogPage();
  await initCartPage();
  await initProfilePage();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void initApp());
} else {
  void initApp();
}
