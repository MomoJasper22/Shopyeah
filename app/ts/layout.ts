import { getCurrentUserProfile, getSession } from './supabaseClient';
import type { CartItem } from './types';

export const CART_STORAGE_KEY = 'shopyeah_cart_v2';
export const PROMO_STORAGE_KEY = 'shopyeah_applied_promo_v2';

export function formatPeso(amount: number): string {
  return `₱${Number(amount || 0).toLocaleString('en-PH', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function getSafeNextUrl(fallback: string): string {
  const raw = new URLSearchParams(window.location.search).get('next') || '';
  if (!raw) return fallback;
  if (raw.startsWith('/app/') || raw.startsWith('/admin/')) {
    return raw;
  }
  if (/^[a-zA-Z0-9_-]+\.html(\?.*)?$/.test(raw)) {
    return `/app/${raw}`;
  }
  return fallback;
}

export function getCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

export function saveCart(items: CartItem[]): void {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  updateCartBadge();
  window.dispatchEvent(new CustomEvent('cart-updated', { detail: { items } }));
}

export function clearCart(): void {
  localStorage.removeItem(CART_STORAGE_KEY);
  localStorage.removeItem(PROMO_STORAGE_KEY);
  updateCartBadge();
  window.dispatchEvent(new CustomEvent('cart-updated', { detail: { items: [] } }));
}

export function addToCart(item: CartItem): void {
  const cart = getCart();
  const existing = cart.find((entry) => entry.productId === item.productId);
  if (existing) {
    existing.quantity = Math.min(item.stock, Math.min(10, existing.quantity + item.quantity));
    existing.price = item.price;
    existing.stock = item.stock;
  } else {
    cart.push({
      ...item,
      quantity: Math.max(1, Math.min(item.stock, Math.min(10, item.quantity))),
    });
  }
  saveCart(cart);
}

export function getCartCount(): number {
  return getCart().reduce((sum, item) => sum + item.quantity, 0);
}

export function updateCartBadge(): void {
  const badge = document.getElementById('cart-badge');
  if (badge) {
    const count = getCartCount();
    badge.textContent = String(count);
    badge.setAttribute('aria-label', `${count} items in cart`);
  }
}

export function showToast(
  message: string,
  variant: 'success' | 'error' | 'info' = 'info',
): void {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${variant}`;
  toast.textContent = message;
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.remove();
  }, 3400);
}

/** Initialize mobile menu toggle, cart badge listeners, and header auth link state. */
export async function initSharedLayout(): Promise<void> {
  updateCartBadge();

  window.addEventListener('cart-updated', updateCartBadge);
  window.addEventListener('storage', (event) => {
    if (event.key === CART_STORAGE_KEY) {
      updateCartBadge();
    }
  });

  const hamburgerBtn = document.getElementById('hamburger-btn');
  const mobileNav = document.getElementById('mobile-nav');
  if (hamburgerBtn && mobileNav) {
    hamburgerBtn.addEventListener('click', () => {
      const nextOpen = !mobileNav.classList.contains('is-open');
      mobileNav.classList.toggle('is-open', nextOpen);
      hamburgerBtn.setAttribute('aria-expanded', String(nextOpen));
    });
  }

  const accountLink = document.getElementById('account-link') as HTMLAnchorElement | null;
  const accountLabel = document.getElementById('account-label');
  const mobileAccountLink = document.getElementById('mobile-account-link') as HTMLAnchorElement | null;

  const session = await getSession();
  if (!session) {
    if (accountLink) accountLink.href = '/app/auth.html';
    if (accountLabel) accountLabel.textContent = 'Login';
    if (mobileAccountLink) {
      mobileAccountLink.href = '/app/auth.html';
      mobileAccountLink.textContent = 'Login';
    }
    return;
  }

  const profile = await getCurrentUserProfile();
  const displayName = profile?.full_name?.trim() || 'My Profile';
  const shortLabel = displayName.split(/\s+/)[0] || 'Profile';

  if (accountLink) accountLink.href = '/app/profile.html';
  if (accountLabel) accountLabel.textContent = shortLabel;
  if (mobileAccountLink) {
    mobileAccountLink.href = '/app/profile.html';
    mobileAccountLink.textContent = displayName;
  }

  if (profile?.role === 'admin') {
    const actions = document.querySelector('.header-actions');
    if (actions && !document.getElementById('header-admin-pill')) {
      const adminPill = document.createElement('a');
      adminPill.id = 'header-admin-pill';
      adminPill.href = '/admin/index.html';
      adminPill.className = 'admin-nav-pill';
      adminPill.textContent = 'Admin';
      actions.insertBefore(adminPill, actions.firstChild);
    }
  }
}
