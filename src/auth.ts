import {
  supabase,
  getSession,
  getCurrentProfile,
  getCachedProfileSync,
  setCachedProfile,
  showToast,
  type Profile,
  type UserRole,
  type LandingContentMap,
} from './supabase';
import { CACHE_KEYS, invalidateCache, invalidateCachePrefix, initLinkPrefetch } from './cache';
import { initCms, getLatestLandingContent } from './cms';
import {
  clearAllLocalCartState,
  purgeLegacyCartStorage,
  syncCartBadgeFromCache,
  refreshCartBadgeForCurrentUser,
} from './cart';
import {
  clearPageCache,
  navigateCachedPage,
  isPageCacheRouterActive,
} from './page-cache';

const VIEW_MODE_SESSION_KEY = 'shopyeah_view_mode_v1';
const MIN_PASSWORD_LENGTH = 8;

const DESKTOP_TO_MOBILE: Record<string, string> = {
  '/': '/mobile/index.html',
  '/index.html': '/mobile/index.html',
  '/product': '/mobile/product.html',
  '/product.html': '/mobile/product.html',
  '/cart': '/mobile/cart.html',
  '/cart.html': '/mobile/cart.html',
  '/auth': '/mobile/auth.html',
  '/auth.html': '/mobile/auth.html',
  '/profile': '/mobile/profile.html',
  '/profile.html': '/mobile/profile.html',
  '/aboutus': '/mobile/aboutus.html',
  '/aboutus.html': '/mobile/aboutus.html',
  '/contact': '/mobile/contact.html',
  '/contact.html': '/mobile/contact.html',
  '/admin': '/admin/mobile/index.html',
  '/admin/': '/admin/mobile/index.html',
  '/admin/index.html': '/admin/mobile/index.html',
  '/admin/products': '/admin/mobile/products.html',
  '/admin/products.html': '/admin/mobile/products.html',
  '/admin/orders': '/admin/mobile/orders.html',
  '/admin/orders.html': '/admin/mobile/orders.html',
  '/admin/ledger': '/admin/mobile/ledger.html',
  '/admin/ledger.html': '/admin/mobile/ledger.html',
  '/admin/users': '/admin/mobile/users.html',
  '/admin/users.html': '/admin/mobile/users.html',
  '/admin/support': '/admin/mobile/support.html',
  '/admin/support.html': '/admin/mobile/support.html',
  '/admin/edit-page': '/admin/mobile/edit-page.html',
  '/admin/edit-page.html': '/admin/mobile/edit-page.html',
  '/admin/profile': '/admin/mobile/profile.html',
  '/admin/profile.html': '/admin/mobile/profile.html',
};

const MOBILE_TO_DESKTOP: Record<string, string> = {
  '/mobile': '/index.html',
  '/mobile/': '/index.html',
  '/mobile/index.html': '/index.html',
  '/mobile/product': '/product.html',
  '/mobile/product.html': '/product.html',
  '/mobile/cart': '/cart.html',
  '/mobile/cart.html': '/cart.html',
  '/mobile/auth': '/auth.html',
  '/mobile/auth.html': '/auth.html',
  '/mobile/profile': '/profile.html',
  '/mobile/profile.html': '/profile.html',
  '/mobile/aboutus': '/aboutus.html',
  '/mobile/aboutus.html': '/aboutus.html',
  '/mobile/contact': '/contact.html',
  '/mobile/contact.html': '/contact.html',
  '/admin/mobile': '/admin/index.html',
  '/admin/mobile/': '/admin/index.html',
  '/admin/mobile/index.html': '/admin/index.html',
  '/admin/mobile/products': '/admin/products.html',
  '/admin/mobile/products.html': '/admin/products.html',
  '/admin/mobile/orders': '/admin/orders.html',
  '/admin/mobile/orders.html': '/admin/orders.html',
  '/admin/mobile/ledger': '/admin/ledger.html',
  '/admin/mobile/ledger.html': '/admin/ledger.html',
  '/admin/mobile/users': '/admin/users.html',
  '/admin/mobile/users.html': '/admin/users.html',
  '/admin/mobile/support': '/admin/support.html',
  '/admin/mobile/support.html': '/admin/support.html',
  '/admin/mobile/edit-page': '/admin/edit-page.html',
  '/admin/mobile/edit-page.html': '/admin/edit-page.html',
  '/admin/mobile/profile': '/admin/profile.html',
  '/admin/mobile/profile.html': '/admin/profile.html',
};

let mobileRedirectListenersBound = false;

export function isMobileViewport(): boolean {
  const narrowViewport = window.matchMedia('(max-width: 768px)').matches;
  const touchLandscapePhone =
    window.matchMedia('(hover: none) and (pointer: coarse)').matches &&
    window.matchMedia('(max-height: 540px)').matches;
  const uaDataMobile = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true;
  const mobileUserAgent = /Android.*Mobile|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  return narrowViewport || touchLandscapePhone || uaDataMobile || mobileUserAgent;
}

export function isMobilePath(pathname = window.location.pathname): boolean {
  return pathname.startsWith('/mobile/') || pathname === '/mobile' || pathname.startsWith('/admin/mobile');
}

function isTopLevelWindow(): boolean {
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

function checkAndApplyDeviceRedirect(): boolean {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const viewOverride = params.get('view');
  const topLevel = isTopLevelWindow();

  if (viewOverride === 'desktop' || viewOverride === 'mobile') {
    if (topLevel) {
      try {
        window.sessionStorage.setItem(VIEW_MODE_SESSION_KEY, viewOverride);
      } catch {
        /* ignore */
      }
    }
    return false;
  }

  let effectiveMobile = isMobileViewport();
  if (topLevel) {
    try {
      const savedView = window.sessionStorage.getItem(VIEW_MODE_SESSION_KEY);
      if (savedView === 'desktop') effectiveMobile = false;
      else if (savedView === 'mobile') effectiveMobile = true;
    } catch {
      /* ignore */
    }
  }

  const target = effectiveMobile ? DESKTOP_TO_MOBILE[path] : MOBILE_TO_DESKTOP[path];
  if (target && target !== path) {
    window.location.replace(`${target}${window.location.search}${window.location.hash}`);
    return true;
  }
  return false;
}

/**
 * Automatically detect desktop vs mobile and apply the corresponding UI,
 * both on initial load and dynamically when the viewport size or orientation changes.
 */
export function initMobileRedirect(): boolean {
  if (checkAndApplyDeviceRedirect()) {
    return true;
  }

  if (!mobileRedirectListenersBound && typeof window !== 'undefined') {
    mobileRedirectListenersBound = true;
    let resizeTimer: number | undefined;
    const recheck = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        checkAndApplyDeviceRedirect();
      }, 120);
    };

    const mql = window.matchMedia('(max-width: 768px)');
    mql.addEventListener('change', recheck);
    window.addEventListener('resize', recheck, { passive: true });
    window.addEventListener('orientationchange', recheck, { passive: true });
  }

  return false;
}

export function getSafeNextUrl(fallback = '/index.html'): string {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  if (!next || next.startsWith('//') || /^[a-z]+:/i.test(next)) {
    return fallback;
  }
  if (/^\/?(mobile\/|admin\/(mobile\/)?)?[a-z0-9_-]+\.html(\?[^#\s]*)?$/i.test(next)) {
    return next.startsWith('/') ? next : `/${next}`;
  }
  return fallback;
}

export function getRoleLandingUrl(role: UserRole): string {
  const mobile = isMobileViewport() || isMobilePath();
  if (role === 'admin') {
    return mobile ? '/admin/mobile/index.html' : '/admin/index.html';
  }
  return mobile ? '/mobile/index.html' : '/index.html';
}

export function getAuthPageUrl(nextPath?: string): string {
  const base = isMobileViewport() || isMobilePath() ? '/mobile/auth.html' : '/auth.html';
  return nextPath ? `${base}?next=${encodeURIComponent(nextPath)}` : base;
}

export function getProfilePageUrl(query = ''): string {
  const base = isMobileViewport() || isMobilePath() ? '/mobile/profile.html' : '/profile.html';
  return query ? `${base}${query.startsWith('?') ? query : `?${query}`}` : base;
}

export async function signUpCustomer(params: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}): Promise<{ profile: Profile | null }> {
  const { data, error } = await supabase.auth.signUp({
    email: params.email.trim().toLowerCase(),
    password: params.password,
    options: {
      data: {
        full_name: params.fullName.trim(),
        phone: params.phone.replace(/[\s-]/g, ''),
      },
    },
  });

  if (error) {
    throw new Error(error.message);
  }

  if (!data.session) {
    throw new Error(
      'Account created, but email confirmation is still enabled in Supabase Auth. Disable "Confirm email" in Supabase Dashboard to enable instant sign-in.'
    );
  }

  clearAllLocalCartState();
  const profile = await getCurrentProfile(true);
  setCachedProfile(profile);
  void refreshCartBadgeForCurrentUser(profile?.id ?? null);
  return { profile };
}

export async function signInWithPassword(email: string, password: string): Promise<{ profile: Profile | null }> {
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) {
    throw new Error(error.message);
  }

  clearAllLocalCartState();
  const profile = await getCurrentProfile(true);
  setCachedProfile(profile);
  void refreshCartBadgeForCurrentUser(profile?.id ?? null);
  return { profile };
}

export async function signOutUser(): Promise<void> {
  clearAllLocalCartState();
  clearPageCache();
  setCachedProfile(null);
  invalidateCache(CACHE_KEYS.ADMIN_DASHBOARD, 'session');
  invalidateCachePrefix(CACHE_KEYS.ORDERS_PREFIX, 'session');
  await supabase.auth.signOut();
  await updateAccountUI();
}

export async function requireAuth(): Promise<Profile | null> {
  const session = await getSession();
  if (!session) {
    const nextUrl = `${window.location.pathname}${window.location.search}`;
    window.location.replace(getAuthPageUrl(nextUrl));
    return null;
  }

  const profile = await getCurrentProfile();
  if (!profile) {
    // Profile row might still be inserting right after signup; retry once
    await new Promise((r) => setTimeout(r, 250));
    const retry = await getCurrentProfile();
    if (retry) return retry;
    window.location.replace(getAuthPageUrl(`${window.location.pathname}${window.location.search}`));
    return null;
  }
  return profile;
}

export async function requireAdmin(): Promise<Profile | null> {
  const profile = await requireAuth();
  if (!profile) return null;

  if (profile.role !== 'admin') {
    showToast('Admin access required.', 'error');
    setTimeout(() => {
      window.location.replace(isMobileViewport() ? '/mobile/index.html' : '/index.html');
    }, 450);
    return null;
  }
  return profile;
}

export function syncCartBadgeFromStorage(): void {
  syncCartBadgeFromCache();
}

function getStorefrontUrls() {
  const mobile = isMobileViewport() || isMobilePath();
  const prefix = mobile ? '/mobile' : '';
  return {
    home: `${prefix}/index.html`,
    products: `${prefix}/product.html`,
    profile: `${prefix}/profile.html`,
    contact: `${prefix}/contact.html`,
    about: `${prefix}/aboutus.html`,
  };
}

function renderAccountDropdown(profile: Profile | null): void {
  const link = document.getElementById('account-link') as HTMLAnchorElement | null;
  if (!link) return;

  const mobile = isMobilePath();
  if (!profile && !mobile) {
    document.getElementById('account-dropdown')?.remove();
    link.removeAttribute('aria-haspopup');
    link.removeAttribute('aria-expanded');
    link.dataset.dropdownEnabled = 'false';
    return;
  }

  let wrap = link.closest('.account-menu-wrap') as HTMLElement | null;
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'account-menu-wrap';
    link.parentElement?.insertBefore(wrap, link);
    wrap.appendChild(link);
  }

  let dropdown = document.getElementById('account-dropdown');
  if (!dropdown) {
    dropdown = document.createElement('div');
    dropdown.id = 'account-dropdown';
    dropdown.className = 'account-dropdown';
    dropdown.setAttribute('role', 'menu');
    dropdown.hidden = true;
    wrap.appendChild(dropdown);
  }

  link.dataset.dropdownEnabled = 'true';
  link.setAttribute('aria-haspopup', 'menu');
  if (!link.hasAttribute('aria-expanded')) {
    link.setAttribute('aria-expanded', 'false');
  }

  const urls = getStorefrontUrls();
  if (!profile) {
    dropdown.innerHTML = `
      <a href="${urls.home}" class="account-dropdown-item" role="menuitem">Home</a>
      <a href="${urls.products}" class="account-dropdown-item" role="menuitem">Products</a>
      <a href="${urls.contact}" class="account-dropdown-item" role="menuitem">Contact Us</a>
      <a href="${urls.about}" class="account-dropdown-item" role="menuitem">About Us</a>
      <div class="account-dropdown-divider" role="separator"></div>
      <a href="${getAuthPageUrl()}" class="account-dropdown-item account-dropdown-signin" role="menuitem">Login / Register</a>
    `;
  } else {
    const adminItem =
      profile.role === 'admin'
        ? `<a href="${getRoleLandingUrl('admin')}" class="account-dropdown-item account-dropdown-admin" role="menuitem">Admin Portal</a>`
        : '';
    const navItems = mobile
      ? `
        <a href="${urls.home}" class="account-dropdown-item" role="menuitem">Home</a>
        <a href="${urls.products}" class="account-dropdown-item" role="menuitem">Products</a>
        <a href="${urls.profile}" class="account-dropdown-item" role="menuitem">Profile</a>
        <a href="${urls.contact}" class="account-dropdown-item" role="menuitem">Contact Us</a>
        <a href="${urls.about}" class="account-dropdown-item" role="menuitem">About Us</a>
      `
      : `
        <a href="${urls.profile}" class="account-dropdown-item" role="menuitem">Profile</a>
      `;

    dropdown.innerHTML = `
      ${adminItem}
      ${navItems}
      <div class="account-dropdown-divider" role="separator"></div>
      <button type="button" class="account-dropdown-item account-dropdown-logout" id="header-dropdown-logout" role="menuitem">Log Out</button>
    `;

    dropdown.querySelector('#header-dropdown-logout')?.addEventListener('click', async () => {
      dropdown!.hidden = true;
      link.setAttribute('aria-expanded', 'false');
      await signOutUser();
      showToast('You have been logged out', 'info');
      setTimeout(() => {
        window.location.href = getAuthPageUrl();
      }, 300);
    });
  }

  if (!link.dataset.dropdownBound) {
    link.dataset.dropdownBound = 'true';
    link.addEventListener('click', (e) => {
      if (link.dataset.dropdownEnabled !== 'true') {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const dd = document.getElementById('account-dropdown');
      if (!dd) return;
      const willOpen = dd.hidden;
      dd.hidden = !willOpen;
      link.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('click', (e) => {
      const dd = document.getElementById('account-dropdown');
      const menuWrap = link.closest('.account-menu-wrap');
      if (dd && !dd.hidden && menuWrap && !menuWrap.contains(e.target as Node)) {
        dd.hidden = true;
        link.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const dd = document.getElementById('account-dropdown');
        if (dd && !dd.hidden) {
          dd.hidden = true;
          link.setAttribute('aria-expanded', 'false');
          link.focus();
        }
      }
    });
  }
}

function applyAccountUIProfile(profile: Profile | null): void {
  const label = document.getElementById('account-label');
  const link = document.getElementById('account-link') as HTMLAnchorElement | null;
  const mobileLink = document.getElementById('mobile-account-link') as HTMLAnchorElement | null;

  const displayName = profile?.full_name?.trim() || profile?.email?.split('@')[0] || '';
  const firstName = displayName ? displayName.split(/\s+/)[0] : '';
  const targetUrl = profile
    ? profile.role === 'admin'
      ? getRoleLandingUrl('admin')
      : getProfilePageUrl()
    : getAuthPageUrl();

  if (label) {
    label.textContent = profile
      ? profile.role === 'admin'
        ? 'Admin'
        : firstName || 'Profile'
      : 'Login';
  }
  if (link) {
    link.href = targetUrl;
    link.setAttribute(
      'aria-label',
      profile
        ? profile.role === 'admin'
          ? 'Open Admin menu'
          : `Account menu (${displayName})`
        : 'Account & navigation menu'
    );
    const defaultSvg = link.querySelector<SVGElement>('svg');
    let avatarImg = link.querySelector<HTMLImageElement>('img.header-account-avatar');
    const avatarUrl = profile?.avatar_url?.trim() || '';
    if (avatarUrl) {
      if (defaultSvg) defaultSvg.style.display = 'none';
      if (!avatarImg) {
        avatarImg = document.createElement('img');
        avatarImg.className = 'header-account-avatar';
        avatarImg.alt = '';
        avatarImg.setAttribute('aria-hidden', 'true');
        link.insertBefore(avatarImg, label || link.firstChild);
      }
      if (avatarImg.src !== avatarUrl) {
        avatarImg.src = avatarUrl;
      }
    } else {
      if (avatarImg) avatarImg.remove();
      if (defaultSvg) defaultSvg.style.display = '';
    }
  }
  if (mobileLink) {
    mobileLink.href = targetUrl;
    mobileLink.textContent = profile
      ? profile.role === 'admin'
        ? 'Admin Portal'
        : `My Profile (${firstName || 'Account'})`
      : 'Login';
  }
  renderAccountDropdown(profile);
}

export function hydrateAccountUISync(): Profile | null {
  const cached = getCachedProfileSync();
  applyAccountUIProfile(cached);
  return cached;
}

export async function updateAccountUI(): Promise<void> {
  const cached = hydrateAccountUISync();
  const profile = await getCurrentProfile(Boolean(cached));
  applyAccountUIProfile(profile);
  void refreshCartBadgeForCurrentUser(profile?.id ?? null);
}

function buildCatalogRedirectUrl(search: string, category: string, sort: string): string {
  const base = isMobilePath() ? '/mobile/product.html' : '/product.html';
  const params = new URLSearchParams();
  if (category && category !== 'All') params.set('category', category);
  if (sort && sort !== 'featured') params.set('sort', sort);
  if (search) params.set('search', search);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function initHeaderSearch(): void {
  const form = document.getElementById('header-search-form') as HTMLFormElement | null;
  const input = document.getElementById('header-search-input') as HTMLInputElement | null;
  const clearBtn = document.getElementById('header-search-clear');
  const filterBtn = document.getElementById('header-filter-btn') as HTMLButtonElement | null;
  const filterMenu = document.getElementById('header-filter-menu') as HTMLElement | null;
  const filterSort = document.getElementById('header-filter-sort') as HTMLSelectElement | null;
  const filterCategory = document.getElementById('header-filter-category') as HTMLSelectElement | null;

  if (filterBtn && filterMenu && !filterBtn.dataset.bound) {
    filterBtn.dataset.bound = 'true';
    filterBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = filterMenu.hidden;
      filterMenu.hidden = !willOpen;
      filterBtn.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('click', (e) => {
      if (!filterMenu.hidden && !filterMenu.contains(e.target as Node) && !filterBtn.contains(e.target as Node)) {
        filterMenu.hidden = true;
        filterBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !filterMenu.hidden) {
        filterMenu.hidden = true;
        filterBtn.setAttribute('aria-expanded', 'false');
        filterBtn.focus();
      }
    });
  }

  if (!form || !input || form.dataset.searchBound) return;
  form.dataset.searchBound = 'true';

  const onCatalogPage = () => Boolean(document.getElementById('product-grid'));
  const navigateWithFilters = () => {
    const dest = buildCatalogRedirectUrl(
      input.value.trim(),
      filterCategory?.value || 'All',
      filterSort?.value || 'featured'
    );
    if (isPageCacheRouterActive()) {
      void navigateCachedPage(dest);
    } else {
      window.location.href = dest;
    }
  };

  filterCategory?.addEventListener('change', () => {
    if (!onCatalogPage()) navigateWithFilters();
  });
  filterSort?.addEventListener('change', () => {
    if (!onCatalogPage()) navigateWithFilters();
  });

  input.addEventListener('input', () => {
    if (!onCatalogPage()) {
      clearBtn?.classList.toggle('visible', input.value.trim().length > 0);
    }
  });
  clearBtn?.addEventListener('click', () => {
    if (!onCatalogPage()) {
      input.value = '';
      clearBtn.classList.remove('visible');
      input.focus();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!onCatalogPage()) navigateWithFilters();
  });
}

export function initHeaderNav(): void {
  purgeLegacyCartStorage();
  syncCartBadgeFromCache();
  initLinkPrefetch();
  hydrateAccountUISync();
  initHeaderSearch();

  const hamburgerBtn = document.getElementById('hamburger-btn');
  const mobileNav = document.getElementById('mobile-nav');
  if (hamburgerBtn && mobileNav && !hamburgerBtn.dataset.bound) {
    hamburgerBtn.dataset.bound = 'true';
    hamburgerBtn.addEventListener('click', () => {
      const isExpanded = hamburgerBtn.getAttribute('aria-expanded') === 'true';
      hamburgerBtn.setAttribute('aria-expanded', String(!isExpanded));
      mobileNav.classList.toggle('is-open', !isExpanded);
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 768 && mobileNav.classList.contains('is-open')) {
        mobileNav.classList.remove('is-open');
        hamburgerBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }
}

export async function initAuthPage(): Promise<void> {
  const loginForm = document.getElementById('login-form') as HTMLFormElement | null;
  const registerForm = document.getElementById('register-form') as HTMLFormElement | null;
  if (!loginForm || !registerForm) return;

  const existingSession = await getSession();
  const existingProfile = existingSession ? await getCurrentProfile() : null;
  const searchParams = new URLSearchParams(window.location.search);
  const nextParam = searchParams.get('next');
  const isCmsPreview =
    (typeof window !== 'undefined' && window.self !== window.top) ||
    searchParams.has('cms_preview');

  if (existingSession && !existingProfile) {
    const loginErrBox = loginForm.querySelector<HTMLElement>('.auth-form-error');
    if (loginErrBox) {
      loginErrBox.textContent =
        'Signed in, but could not load your profile. Please try again or contact support.';
      loginErrBox.hidden = false;
    }
  }

  if (existingProfile && !isCmsPreview) {
    if (nextParam) {
      window.location.replace(getSafeNextUrl(getRoleLandingUrl(existingProfile.role)));
      return;
    }
    window.location.replace(
      existingProfile.role === 'admin' ? getRoleLandingUrl('admin') : getProfilePageUrl()
    );
    return;
  }

  const title = document.getElementById('auth-title');
  const subtitle = document.getElementById('auth-subtitle');
  const tabLogin = document.getElementById('tab-login') as HTMLButtonElement | null;
  const tabRegister = document.getElementById('tab-register') as HTMLButtonElement | null;
  const tabs: Record<'login' | 'register', HTMLButtonElement | null> = {
    login: tabLogin,
    register: tabRegister,
  };

  const defaultCopy = {
    login: {
      title: 'Welcome back',
      subtitle: 'Sign in to check out faster and keep track of your orders.',
    },
    register: {
      title: 'Create your account',
      subtitle: 'Register in seconds—no email confirmation required.',
    },
  };

  let activeTab: 'login' | 'register' = 'login';

  function applyAuthHeaderCopy(content?: LandingContentMap): void {
    const map = content || getLatestLandingContent();
    const tKey = activeTab === 'login' ? 'auth_login_title' : 'auth_register_title';
    const sKey = activeTab === 'login' ? 'auth_login_subtitle' : 'auth_register_subtitle';
    if (title) title.textContent = (map[tKey] || '').trim() || defaultCopy[activeTab].title;
    if (subtitle) subtitle.textContent = (map[sKey] || '').trim() || defaultCopy[activeTab].subtitle;
  }

  function switchTab(which: 'login' | 'register', moveFocus: boolean): void {
    activeTab = which;
    const isLogin = which === 'login';
    loginForm!.hidden = !isLogin;
    registerForm!.hidden = isLogin;
    (Object.keys(tabs) as Array<'login' | 'register'>).forEach((key) => {
      const btn = tabs[key];
      if (!btn) return;
      const active = key === which;
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    });
    applyAuthHeaderCopy();
    if (moveFocus) tabs[which]?.focus();
  }

  document.addEventListener('shopyeah:cms-applied', (e) => {
    const custom = e as CustomEvent<LandingContentMap>;
    applyAuthHeaderCopy(custom.detail);
  });

  (Object.keys(tabs) as Array<'login' | 'register'>).forEach((key) => {
    const btn = tabs[key];
    if (!btn) return;
    btn.addEventListener('click', () => switchTab(key, false));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        switchTab(key === 'login' ? 'register' : 'login', true);
      }
    });
  });

  document.querySelectorAll('[data-auth-switch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-auth-switch') === 'register' ? 'register' : 'login';
      switchTab(targetTab, false);
      const first = (targetTab === 'login' ? loginForm : registerForm).querySelector('input');
      first?.focus();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.password-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.getAttribute('data-target') || '') as HTMLInputElement | null;
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', String(show));
    });
  });

  function setFieldError(input: HTMLInputElement, message: string): void {
    const err = document.getElementById(`${input.id}-error`);
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (err) err.textContent = message || '';
  }

  function setFormError(form: HTMLFormElement, message: string): void {
    const box = form.querySelector<HTMLElement>('.auth-form-error');
    if (box) {
      box.textContent = message || '';
      box.hidden = !message;
    }
  }

  function clearErrors(form: HTMLFormElement): void {
    form.querySelectorAll<HTMLInputElement>('input').forEach((i) => setFieldError(i, ''));
    setFormError(form, '');
  }

  function focusFirstInvalid(form: HTMLFormElement): void {
    const bad = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    bad?.focus();
  }

  function setBusy(btn: HTMLButtonElement, busy: boolean, busyText = ''): void {
    if (busy) {
      btn.dataset.label = btn.textContent || '';
      btn.textContent = busyText;
    } else if (btn.dataset.label) {
      btn.textContent = btn.dataset.label;
    }
    btn.disabled = busy;
  }

  const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  const phoneOk = (v: string) => /^(09|\+639)\d{9}$/.test(v.replace(/[\s-]/g, ''));

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(loginForm);
    const email = document.getElementById('login-email') as HTMLInputElement;
    const password = document.getElementById('login-password') as HTMLInputElement;

    if (!email.value.trim()) setFieldError(email, 'Enter your email address.');
    else if (!emailOk(email.value.trim())) setFieldError(email, 'Enter a valid email, like name@example.com.');
    if (!password.value) setFieldError(password, 'Enter your password.');
    if (loginForm.querySelector('[aria-invalid="true"]')) {
      focusFirstInvalid(loginForm);
      return;
    }

    const submitBtn = loginForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    setBusy(submitBtn, true, 'Signing in…');

    try {
      const { profile } = await signInWithPassword(email.value, password.value);
      if (!profile) {
        setBusy(submitBtn, false);
        setFormError(
          loginForm,
          'Signed in, but could not load your profile. Please try again or contact support.'
        );
        return;
      }
      const role: UserRole = profile.role === 'admin' ? 'admin' : 'customer';
      const first = (profile.full_name || email.value).split(/[\s@]+/)[0];
      showToast(`Welcome back, ${first}!`, 'success');

      const dest =
        role === 'admin'
          ? getRoleLandingUrl('admin')
          : getSafeNextUrl(getRoleLandingUrl('customer'));

      setTimeout(() => {
        window.location.href = dest;
      }, 450);
    } catch (err) {
      setBusy(submitBtn, false);
      setFormError(
        loginForm,
        err instanceof Error ? err.message : 'Incorrect email or password.'
      );
    }
  });

  const forgotBtn = document.getElementById('forgot-password-btn');
  forgotBtn?.addEventListener('click', () => {
    const emailEl = document.getElementById('login-email') as HTMLInputElement | null;
    openForgotPasswordFlow(emailEl?.value.trim() || '');
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(registerForm);

    const name = document.getElementById('register-name') as HTMLInputElement;
    const email = document.getElementById('register-email') as HTMLInputElement;
    const phone = document.getElementById('register-phone') as HTMLInputElement;
    const password = document.getElementById('register-password') as HTMLInputElement;
    const confirm = document.getElementById('register-confirm') as HTMLInputElement;

    if (name.value.trim().length < 2) setFieldError(name, 'Enter your full name.');
    if (!email.value.trim()) setFieldError(email, 'Enter your email address.');
    else if (!emailOk(email.value.trim())) setFieldError(email, 'Enter a valid email, like name@example.com.');
    if (!phone.value.trim()) setFieldError(phone, 'Enter your mobile number.');
    else if (!phoneOk(phone.value.trim())) {
      setFieldError(phone, 'Use a Philippine mobile number, like 09171234567.');
    }
    if (password.value.length < MIN_PASSWORD_LENGTH) {
      setFieldError(password, `Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    if (!confirm.value) setFieldError(confirm, 'Re-enter your password.');
    else if (confirm.value !== password.value) setFieldError(confirm, 'Passwords do not match.');

    if (registerForm.querySelector('[aria-invalid="true"]')) {
      focusFirstInvalid(registerForm);
      return;
    }

    const submitBtn = registerForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    setBusy(submitBtn, true, 'Creating account…');

    try {
      const { profile } = await signUpCustomer({
        fullName: name.value,
        email: email.value,
        phone: phone.value,
        password: password.value,
      });

      if (!profile) {
        setBusy(submitBtn, false);
        setFormError(
          registerForm,
          'Account created, but could not load your profile. Please try signing in again.'
        );
        return;
      }

      const role: UserRole = profile.role === 'admin' ? 'admin' : 'customer';
      showToast('Account created. Welcome to SHOPYEAH!', 'success');
      const dest = getSafeNextUrl(getRoleLandingUrl(role));
      setTimeout(() => {
        window.location.href = dest;
      }, 500);
    } catch (err) {
      setBusy(submitBtn, false);
      setFormError(
        registerForm,
        err instanceof Error ? err.message : 'Unable to create account right now.'
      );
    }
  });

  switchTab(
    new URLSearchParams(window.location.search).get('tab') === 'register' ? 'register' : 'login',
    false
  );
}

// Auto-bootstrap when imported directly by auth.html / mobile/auth.html
if (typeof window !== 'undefined') {
  initMobileRedirect();
}

if (typeof document !== 'undefined') {
  const bootAuth = () => {
    if (initMobileRedirect()) return;
    initHeaderNav();
    void updateAccountUI();
    if (document.getElementById('auth-page-root') || document.getElementById('login-form')) {
      void initCms();
      void initAuthPage();
    }
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) {
        syncCartBadgeFromCache();
        void updateAccountUI();
        if (document.getElementById('auth-page-root') || document.getElementById('login-form')) {
          void initCms();
        }
      }
    });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootAuth);
  } else {
    bootAuth();
  }
}

export function openForgotPasswordFlow(
  prefillEmail = '',
  options: { keepSignedIn?: boolean } = {}
): void {
  const keepSignedIn = options.keepSignedIn === true;

  let modal = document.getElementById('forgot-password-modal') as HTMLElement | null;
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'forgot-password-modal';
    modal.className = 'modal-overlay';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'fp-modal-title');
    modal.innerHTML = `
      <div class="modal-content fp-modal-card">
        <button type="button" class="modal-close-btn" id="fp-close-btn" aria-label="Close password reset">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>

        <div class="fp-header">
          <div class="fp-icon-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
          </div>
          <div>
            <h2 id="fp-modal-title" class="fp-title">Reset your password</h2>
            <p id="fp-subtitle" class="fp-subtitle">We'll email you an 8-digit verification code before you set a new password.</p>
          </div>
        </div>

        <div class="fp-steps" aria-label="Password reset steps">
          <span class="fp-step-pill is-active" data-fp-step-pill="1">1. Email</span>
          <span class="fp-step-pill" data-fp-step-pill="2">2. 8-Digit Code</span>
          <span class="fp-step-pill" data-fp-step-pill="3">3. New Password</span>
        </div>

        <div id="fp-error" class="auth-form-error" role="alert" hidden></div>

        <form id="fp-step-1-form" class="fp-form" novalidate>
          <div class="form-group">
            <label class="form-label" for="fp-email">Account Email</label>
            <input type="email" id="fp-email" class="form-input" autocomplete="email" placeholder="you@example.com" required />
          </div>
          <div class="fp-actions">
            <button type="submit" class="btn btn-lg btn-block" id="fp-send-btn">Send 8-Digit Code</button>
          </div>
        </form>

        <form id="fp-step-2-form" class="fp-form" hidden novalidate>
          <p class="fp-code-sent-note">Enter the 8-digit verification code sent to <strong id="fp-target-email"></strong>.</p>
          <div class="form-group">
            <label class="form-label" for="fp-code">8-Digit Verification Code</label>
            <input
              type="text"
              id="fp-code"
              class="form-input fp-code-input"
              inputmode="numeric"
              pattern="[0-9]{8}"
              maxlength="8"
              autocomplete="one-time-code"
              placeholder="00000000"
              required
            />
          </div>
          <div class="fp-actions">
            <button type="submit" class="btn btn-lg btn-block" id="fp-verify-btn">Verify Code</button>
            <div class="fp-secondary-actions">
              <button type="button" class="btn btn-outline btn-sm" id="fp-resend-btn">Resend Code</button>
              <button type="button" class="link-btn" id="fp-change-email-btn">Change email</button>
            </div>
          </div>
        </form>

        <form id="fp-step-3-form" class="fp-form" hidden novalidate>
          <div class="form-group">
            <label class="form-label" for="fp-new-password">New Password</label>
            <div class="password-field">
              <input
                type="password"
                id="fp-new-password"
                class="form-input"
                autocomplete="new-password"
                minlength="8"
                placeholder="At least 8 characters"
                required
              />
              <button type="button" class="password-toggle" id="fp-toggle-new" aria-label="Show password">Show</button>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="fp-confirm-password">Confirm New Password</label>
            <div class="password-field">
              <input
                type="password"
                id="fp-confirm-password"
                class="form-input"
                autocomplete="new-password"
                minlength="8"
                placeholder="Re-enter new password"
                required
              />
              <button type="button" class="password-toggle" id="fp-toggle-confirm" aria-label="Show password">Show</button>
            </div>
          </div>
          <div class="fp-actions">
            <button type="submit" class="btn btn-lg btn-block" id="fp-update-btn">Update Password</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
  }

  const step1Form = modal.querySelector('#fp-step-1-form') as HTMLFormElement;
  const step2Form = modal.querySelector('#fp-step-2-form') as HTMLFormElement;
  const step3Form = modal.querySelector('#fp-step-3-form') as HTMLFormElement;
  const emailInput = modal.querySelector('#fp-email') as HTMLInputElement;
  const codeInput = modal.querySelector('#fp-code') as HTMLInputElement;
  const newPwdInput = modal.querySelector('#fp-new-password') as HTMLInputElement;
  const confirmPwdInput = modal.querySelector('#fp-confirm-password') as HTMLInputElement;
  const targetEmailEl = modal.querySelector('#fp-target-email') as HTMLElement;
  const errorBox = modal.querySelector('#fp-error') as HTMLElement;
  const sendBtn = modal.querySelector('#fp-send-btn') as HTMLButtonElement;
  const verifyBtn = modal.querySelector('#fp-verify-btn') as HTMLButtonElement;
  const resendBtn = modal.querySelector('#fp-resend-btn') as HTMLButtonElement;
  const changeEmailBtn = modal.querySelector('#fp-change-email-btn') as HTMLButtonElement;
  const updateBtn = modal.querySelector('#fp-update-btn') as HTMLButtonElement;
  const closeBtn = modal.querySelector('#fp-close-btn') as HTMLButtonElement;
  const stepPills = Array.from(modal.querySelectorAll<HTMLElement>('[data-fp-step-pill]'));

  let currentStep = 1;
  let activeEmail = prefillEmail.trim();
  let verifiedRecovery = false;
  let cooldownTimer: number | null = null;
  let cooldownSeconds = 0;

  const setError = (msg: string) => {
    if (!msg) {
      errorBox.hidden = true;
      errorBox.textContent = '';
    } else {
      errorBox.textContent = msg;
      errorBox.hidden = false;
    }
  };

  const setFpBusy = (btn: HTMLButtonElement, busy: boolean, label?: string) => {
    if (busy) {
      btn.dataset.fpOrigLabel = btn.textContent || '';
      if (label) btn.textContent = label;
      btn.disabled = true;
    } else {
      if (btn.dataset.fpOrigLabel !== undefined) {
        btn.textContent = btn.dataset.fpOrigLabel;
        delete btn.dataset.fpOrigLabel;
      }
      btn.disabled = false;
    }
  };

  const isFpEmailValid = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

  const stopCooldown = () => {
    if (cooldownTimer !== null) {
      window.clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
    cooldownSeconds = 0;
    resendBtn.disabled = false;
    resendBtn.textContent = 'Resend Code';
  };

  const startCooldown = (seconds = 60) => {
    stopCooldown();
    cooldownSeconds = seconds;
    resendBtn.disabled = true;
    resendBtn.textContent = `Resend in ${cooldownSeconds}s`;
    cooldownTimer = window.setInterval(() => {
      cooldownSeconds -= 1;
      if (cooldownSeconds <= 0) {
        stopCooldown();
      } else {
        resendBtn.textContent = `Resend in ${cooldownSeconds}s`;
      }
    }, 1000);
  };

  const goToStep = (step: 1 | 2 | 3) => {
    currentStep = step;
    setError('');
    step1Form.hidden = step !== 1;
    step2Form.hidden = step !== 2;
    step3Form.hidden = step !== 3 || !verifiedRecovery;

    stepPills.forEach((pill) => {
      const n = Number(pill.dataset.fpStepPill);
      pill.classList.toggle('is-active', n === step);
      pill.classList.toggle('is-done', n < step);
    });
  };

  const closeModal = () => {
    stopCooldown();
    modal!.classList.remove('is-active');
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKeyDown);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    }
  };

  const bindToggle = (btnId: string, input: HTMLInputElement) => {
    const btn = modal!.querySelector(`#${btnId}`) as HTMLButtonElement | null;
    if (!btn) return;
    btn.onclick = () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    };
  };
  bindToggle('fp-toggle-new', newPwdInput);
  bindToggle('fp-toggle-confirm', confirmPwdInput);

  codeInput.oninput = () => {
    codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 8);
  };

  closeBtn.onclick = closeModal;
  modal.onclick = (e) => {
    if (e.target === modal) closeModal();
  };

  changeEmailBtn.onclick = () => {
    stopCooldown();
    verifiedRecovery = false;
    goToStep(1);
    emailInput.focus();
  };

  const sendRecoveryCode = async (email: string, btn: HTMLButtonElement) => {
    setError('');
    setFpBusy(btn, true, 'Sending code…');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) throw error;
      activeEmail = email;
      targetEmailEl.textContent = email;
      codeInput.value = '';
      verifiedRecovery = false;
      goToStep(2);
      startCooldown(60);
      showToast('8-digit verification code sent to your email.', 'success');
      window.setTimeout(() => codeInput.focus(), 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification code.');
    } finally {
      setFpBusy(btn, false);
    }
  };

  step1Form.onsubmit = async (e) => {
    e.preventDefault();
    const email = emailInput.value.trim();
    if (!email || !isFpEmailValid(email)) {
      setError('Enter a valid email address.');
      emailInput.focus();
      return;
    }
    await sendRecoveryCode(email, sendBtn);
  };

  resendBtn.onclick = async () => {
    if (!activeEmail || cooldownSeconds > 0) return;
    await sendRecoveryCode(activeEmail, resendBtn);
  };

  step2Form.onsubmit = async (e) => {
    e.preventDefault();
    setError('');
    const code = codeInput.value.replace(/\D/g, '').trim();
    if (!/^\d{8}$/.test(code)) {
      setError('Enter the 8-digit verification code from your email.');
      codeInput.focus();
      return;
    }

    setFpBusy(verifyBtn, true, 'Verifying…');
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: activeEmail,
        token: code,
        type: 'recovery',
      });
      if (error) throw error;
      verifiedRecovery = true;
      stopCooldown();
      newPwdInput.value = '';
      confirmPwdInput.value = '';
      goToStep(3);
      showToast('Code verified. Set your new password.', 'success');
      window.setTimeout(() => newPwdInput.focus(), 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired 8-digit code.');
    } finally {
      setFpBusy(verifyBtn, false);
    }
  };

  step3Form.onsubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!verifiedRecovery) {
      goToStep(2);
      setError('Please verify your 8-digit email code first.');
      return;
    }

    const newPwd = newPwdInput.value;
    const confirmPwd = confirmPwdInput.value;
    if (newPwd.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      newPwdInput.focus();
      return;
    }
    if (newPwd !== confirmPwd) {
      setError('Passwords do not match.');
      confirmPwdInput.focus();
      return;
    }

    setFpBusy(updateBtn, true, 'Updating…');
    try {
      const { error } = await supabase.auth.updateUser({ password: newPwd });
      if (error) throw error;

      if (!keepSignedIn) {
        await signOutUser();
        const loginEmail = document.getElementById('login-email') as HTMLInputElement | null;
        if (loginEmail && activeEmail) loginEmail.value = activeEmail;
        closeModal();
        showToast('Password updated! Sign in with your new password.', 'success');
      } else {
        closeModal();
        showToast('Password updated successfully!', 'success');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setFpBusy(updateBtn, false);
    }
  };

  // Reset modal state on open
  verifiedRecovery = false;
  emailInput.value = activeEmail;
  codeInput.value = '';
  newPwdInput.value = '';
  confirmPwdInput.value = '';
  newPwdInput.type = 'password';
  confirmPwdInput.type = 'password';
  stopCooldown();
  goToStep(1);
  modal.classList.add('is-active');
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', onKeyDown);
  window.setTimeout(() => {
    if (currentStep === 1) emailInput.focus();
  }, 50);
}
