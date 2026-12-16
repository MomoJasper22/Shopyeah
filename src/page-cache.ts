export type PageShell =
  | 'customer-desktop'
  | 'customer-mobile'
  | 'admin-desktop'
  | 'admin-mobile';

export interface PageActivationContext {
  pathname: string;
  search: string;
  hash: string;
  isCachedHit: boolean;
  searchChanged: boolean;
  fromPopState: boolean;
}

export interface PageCacheRouterOptions {
  shell?: PageShell;
  onPageActivate: (ctx: PageActivationContext) => Promise<void> | void;
  onMobileSearchRowAdded?: () => void;
}

interface CachedPageEntry {
  pathname: string;
  mainNode: HTMLElement;
  extraModals: HTMLElement[];
  title: string;
  bodyId: string;
  bodyClasses: string[];
  hasMobileSearchRow: boolean;
  scrollY: number;
  mainScrollTop: number;
  initialized: boolean;
  lastSearch: string;
}

const SHELL_PATHS: Record<PageShell, readonly string[]> = {
  'customer-desktop': [
    '/index.html',
    '/product.html',
    '/cart.html',
    '/profile.html',
    '/aboutus.html',
    '/contact.html',
  ],
  'customer-mobile': [
    '/mobile/index.html',
    '/mobile/product.html',
    '/mobile/cart.html',
    '/mobile/profile.html',
    '/mobile/aboutus.html',
    '/mobile/contact.html',
  ],
  'admin-desktop': [
    '/admin/index.html',
    '/admin/products.html',
    '/admin/orders.html',
    '/admin/ledger.html',
    '/admin/users.html',
    '/admin/support.html',
    '/admin/edit-page.html',
    '/admin/profile.html',
  ],
  'admin-mobile': [
    '/admin/mobile/index.html',
    '/admin/mobile/products.html',
    '/admin/mobile/orders.html',
    '/admin/mobile/ledger.html',
    '/admin/mobile/users.html',
    '/admin/mobile/support.html',
    '/admin/mobile/edit-page.html',
    '/admin/mobile/profile.html',
  ],
};

const GLOBAL_OVERLAY_IDS = new Set([
  'product-detail-modal',
  'toast-container',
  'forgot-password-modal',
  'avatar-crop-modal',
  'cms-page-bg-layer',
]);

const TRANSIENT_BODY_CLASSES = new Set([
  'admin-loading',
  'has-cms-page-bg',
]);

const NAV_ACTIVE_SELECTORS = [
  '.header-nav .nav-links a[href]',
  '.mobile-nav-links a[href]',
  '.header-actions .cart-btn[href]',
  '.mobile-bottom-nav .mobile-bottom-link[href]',
  '.admin-nav .admin-nav-link[href]',
  '.admin-mobile-bottom-nav .admin-mobile-nav-link[href]',
];

const pageCache = new Map<string, CachedPageEntry>();
const htmlCache = new Map<string, string>();
const inFlightHtml = new Map<string, Promise<string | null>>();

let activeShell: PageShell | null = null;
let currentPathname = '';
let mainSlotAnchor: Comment | null = null;
let routerOptions: PageCacheRouterOptions | null = null;
let listenersBound = false;
let navToken = 0;

export function normalizePathname(rawPath: string): string {
  let path = (rawPath || '/').trim();
  if (!path.startsWith('/')) path = `/${path}`;
  if (path === '/') return '/index.html';
  if (path === '/mobile' || path === '/mobile/') return '/mobile/index.html';
  if (path === '/admin' || path === '/admin/') return '/admin/index.html';
  if (path === '/admin/mobile' || path === '/admin/mobile/') return '/admin/mobile/index.html';
  if (!path.endsWith('.html') && !path.endsWith('/')) {
    const candidate = `${path}.html`;
    for (const paths of Object.values(SHELL_PATHS)) {
      if (paths.includes(candidate)) return candidate;
    }
  }
  return path;
}

export function getPageShell(rawPath: string): PageShell | null {
  const normalized = normalizePathname(rawPath);
  for (const [shell, paths] of Object.entries(SHELL_PATHS) as Array<[PageShell, readonly string[]]>) {
    if (paths.includes(normalized)) return shell;
  }
  return null;
}

export function isPageCacheRouterActive(): boolean {
  return Boolean(activeShell && mainSlotAnchor && routerOptions);
}

function isTopLevelWindow(): boolean {
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

function canSoftNavigateTo(url: URL): boolean {
  if (!activeShell) return false;
  if (url.origin !== window.location.origin) return false;
  if (url.searchParams.has('view')) return false;
  return getPageShell(url.pathname) === activeShell;
}

function extractBodyClasses(el: HTMLElement): string[] {
  return Array.from(el.classList).filter((cls) => !TRANSIENT_BODY_CLASSES.has(cls));
}

function collectExtraModals(rootBody: HTMLElement): HTMLElement[] {
  return Array.from(rootBody.children).filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement &&
      el.classList.contains('modal-overlay') &&
      !GLOBAL_OVERLAY_IDS.has(el.id)
  );
}

function closeTransientOverlays(): void {
  document.querySelectorAll<HTMLElement>('.modal-overlay.is-active').forEach((m) => {
    m.classList.remove('is-active');
  });
  const accountDd = document.getElementById('account-dropdown');
  if (accountDd) accountDd.hidden = true;
  const accountLink = document.getElementById('account-link');
  if (accountLink?.getAttribute('aria-expanded') === 'true') {
    accountLink.setAttribute('aria-expanded', 'false');
  }
  const filterMenu = document.getElementById('header-filter-menu');
  if (filterMenu) filterMenu.hidden = true;
  const filterBtn = document.getElementById('header-filter-btn');
  if (filterBtn?.getAttribute('aria-expanded') === 'true') {
    filterBtn.setAttribute('aria-expanded', 'false');
  }
  const mobileNav = document.getElementById('mobile-nav');
  if (mobileNav?.classList.contains('is-open')) {
    mobileNav.classList.remove('is-open');
  }
  const hamburgerBtn = document.getElementById('hamburger-btn');
  if (hamburgerBtn?.getAttribute('aria-expanded') === 'true') {
    hamburgerBtn.setAttribute('aria-expanded', 'false');
  }
  document.body.style.overflow = '';
}

function updateActiveNavLinks(targetPathname: string): void {
  for (const selector of NAV_ACTIVE_SELECTORS) {
    document.querySelectorAll<HTMLAnchorElement>(selector).forEach((link) => {
      const href = link.getAttribute('href') || '';
      if (!href || href.startsWith('#')) return;
      try {
        const parsed = new URL(href, window.location.href);
        if (parsed.origin !== window.location.origin) {
          link.classList.remove('active');
          return;
        }
        const match = normalizePathname(parsed.pathname) === targetPathname;
        link.classList.toggle('active', match);
      } catch {
        /* ignore invalid href */
      }
    });
  }
}

async function fetchHtmlOnce(pathname: string): Promise<string | null> {
  const existing = htmlCache.get(pathname);
  if (existing !== undefined) return existing;

  const inflight = inFlightHtml.get(pathname);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const res = await fetch(pathname, { credentials: 'same-origin' });
      if (!res.ok) return null;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
        return null;
      }
      const html = await res.text();
      htmlCache.set(pathname, html);
      return html;
    } catch {
      return null;
    } finally {
      inFlightHtml.delete(pathname);
    }
  })();

  inFlightHtml.set(pathname, promise);
  return promise;
}

function warmSameShellLink(href: string): void {
  if (!isPageCacheRouterActive()) return;
  try {
    const url = new URL(href, window.location.href);
    if (!canSoftNavigateTo(url)) return;
    const norm = normalizePathname(url.pathname);
    if (pageCache.has(norm) || htmlCache.has(norm)) return;
    void fetchHtmlOnce(norm);
  } catch {
    /* ignore */
  }
}

function buildEntryFromHtml(pathname: string, html: string): CachedPageEntry | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const parsedMain = doc.querySelector('main');
  if (!parsedMain) return null;

  const mainNode = document.importNode(parsedMain, true) as HTMLElement;
  const extraModals = collectExtraModals(doc.body).map(
    (modal) => document.importNode(modal, true) as HTMLElement
  );

  const fetchedSearchRow = doc.querySelector<HTMLElement>(
    'header.site-header .mobile-header-search-row'
  );
  if (
    activeShell === 'customer-mobile' &&
    fetchedSearchRow &&
    !document.querySelector('header.site-header .mobile-header-search-row')
  ) {
    const headerEl = document.querySelector('header.site-header');
    if (headerEl) {
      const importedRow = document.importNode(fetchedSearchRow, true) as HTMLElement;
      headerEl.appendChild(importedRow);
      routerOptions?.onMobileSearchRowAdded?.();
    }
  }

  return {
    pathname,
    mainNode,
    extraModals,
    title: doc.title || document.title,
    bodyId: doc.body.id || '',
    bodyClasses: extractBodyClasses(doc.body),
    hasMobileSearchRow: Boolean(fetchedSearchRow),
    scrollY: 0,
    mainScrollTop: 0,
    initialized: false,
    lastSearch: '',
  };
}

function detachEntry(entry: CachedPageEntry): void {
  entry.scrollY = window.scrollY || window.pageYOffset || 0;
  entry.mainScrollTop = entry.mainNode.scrollTop || 0;
  entry.title = document.title;
  entry.bodyId = document.body.id;
  entry.bodyClasses = extractBodyClasses(document.body);
  entry.mainNode.remove();
  entry.extraModals.forEach((m) => m.remove());
}

function mountEntry(entry: CachedPageEntry): void {
  if (!mainSlotAnchor?.parentNode) return;
  mainSlotAnchor.parentNode.insertBefore(entry.mainNode, mainSlotAnchor.nextSibling);
  for (const modal of entry.extraModals) {
    document.body.appendChild(modal);
  }
  document.title = entry.title;
  document.body.id = entry.bodyId;
  document.body.className = entry.bodyClasses.join(' ');

  if (activeShell === 'customer-mobile') {
    const liveSearchRow = document.querySelector<HTMLElement>(
      'header.site-header .mobile-header-search-row'
    );
    if (liveSearchRow) {
      liveSearchRow.hidden = !entry.hasMobileSearchRow;
    }
  }
}

function restoreScroll(entry: CachedPageEntry, hash: string, fromPopState: boolean): void {
  if (hash) {
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    const target = id ? document.getElementById(id) : null;
    if (target) {
      target.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
  }
  if (fromPopState) {
    window.scrollTo(0, entry.scrollY);
    entry.mainNode.scrollTop = entry.mainScrollTop;
  } else {
    window.scrollTo(0, 0);
    entry.mainNode.scrollTop = 0;
  }
}

export async function navigateCachedPage(
  targetUrl: string,
  opts: { replace?: boolean; fromPopState?: boolean } = {}
): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(targetUrl, window.location.href);
  } catch {
    return false;
  }

  if (!isPageCacheRouterActive() || !canSoftNavigateTo(url)) {
    if (opts.replace) window.location.replace(url.href);
    else window.location.href = url.href;
    return false;
  }

  const targetPathname = normalizePathname(url.pathname);
  const targetSearch = url.search;
  const targetHash = url.hash;

  const currentEntry = pageCache.get(currentPathname);
  if (
    targetPathname === currentPathname &&
    targetSearch === (currentEntry?.lastSearch ?? window.location.search)
  ) {
    if (!opts.fromPopState && url.href !== window.location.href) {
      history.pushState({ shopyeahPath: targetPathname }, '', url.pathname + url.search + url.hash);
    }
    if (targetHash && currentEntry) {
      restoreScroll(currentEntry, targetHash, false);
    }
    return true;
  }

  const token = ++navToken;
  closeTransientOverlays();

  let targetEntry = pageCache.get(targetPathname) || null;
  let isCachedHit = Boolean(targetEntry && targetEntry.initialized);

  if (!targetEntry) {
    const html = await fetchHtmlOnce(targetPathname);
    if (token !== navToken) return false;
    if (!html) {
      if (!opts.fromPopState) {
        if (opts.replace) window.location.replace(url.href);
        else window.location.href = url.href;
      }
      return false;
    }
    targetEntry = buildEntryFromHtml(targetPathname, html);
    if (!targetEntry) {
      if (!opts.fromPopState) {
        if (opts.replace) window.location.replace(url.href);
        else window.location.href = url.href;
      }
      return false;
    }
    pageCache.set(targetPathname, targetEntry);
    isCachedHit = false;
  }

  if (currentEntry && currentEntry !== targetEntry) {
    detachEntry(currentEntry);
  }

  if (!opts.fromPopState) {
    const nextRelative = `${url.pathname}${targetSearch}${targetHash}`;
    if (opts.replace) {
      history.replaceState({ shopyeahPath: targetPathname }, '', nextRelative);
    } else {
      history.pushState({ shopyeahPath: targetPathname }, '', nextRelative);
    }
  }

  currentPathname = targetPathname;
  const searchChanged = targetEntry.initialized && targetEntry.lastSearch !== targetSearch;

  mountEntry(targetEntry);
  updateActiveNavLinks(targetPathname);

  if (routerOptions) {
    await routerOptions.onPageActivate({
      pathname: targetPathname,
      search: targetSearch,
      hash: targetHash,
      isCachedHit,
      searchChanged,
      fromPopState: Boolean(opts.fromPopState),
    });
  }

  if (token !== navToken) return false;

  targetEntry.initialized = true;
  targetEntry.lastSearch = targetSearch;
  restoreScroll(targetEntry, targetHash, Boolean(opts.fromPopState));
  return true;
}

function bindRouterListeners(): void {
  if (listenersBound || typeof document === 'undefined') return;
  listenersBound = true;

  document.addEventListener('click', (e) => {
    if (!isPageCacheRouterActive()) return;
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    if (anchor.hasAttribute('download') || anchor.hasAttribute('data-no-cache')) return;
    const targetAttr = (anchor.getAttribute('target') || '').trim().toLowerCase();
    if (targetAttr && targetAttr !== '_self') return;

    const rawHref = (anchor.getAttribute('href') || '').trim();
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      rawHref.startsWith('mailto:') ||
      rawHref.startsWith('tel:') ||
      rawHref.startsWith('javascript:')
    ) {
      return;
    }

    let url: URL;
    try {
      url = new URL(anchor.href, window.location.href);
    } catch {
      return;
    }
    if (!canSoftNavigateTo(url)) return;

    e.preventDefault();
    void navigateCachedPage(url.href);
  });

  const warmHandler = (e: Event) => {
    const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    const rawHref = anchor.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
      return;
    }
    warmSameShellLink(anchor.href);
  };

  document.addEventListener('pointerenter', warmHandler, { capture: true, passive: true });
  document.addEventListener('touchstart', warmHandler, { capture: true, passive: true });

  window.addEventListener('popstate', () => {
    if (!isPageCacheRouterActive()) return;
    const targetUrl = window.location.href;
    let url: URL;
    try {
      url = new URL(targetUrl);
    } catch {
      return;
    }
    if (!canSoftNavigateTo(url)) {
      window.location.reload();
      return;
    }
    void navigateCachedPage(targetUrl, { fromPopState: true });
  });
}

export function clearPageCache(): void {
  for (const [path, entry] of pageCache.entries()) {
    if (path !== currentPathname) {
      entry.mainNode.remove();
      entry.extraModals.forEach((m) => m.remove());
      pageCache.delete(path);
    }
  }
  htmlCache.clear();
}

export async function initPageCacheRouter(options: PageCacheRouterOptions): Promise<void> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const fallbackPath = normalizePathname(window.location.pathname);
  const activateWithoutCache = async () => {
    await options.onPageActivate({
      pathname: fallbackPath,
      search: window.location.search,
      hash: window.location.hash,
      isCachedHit: false,
      searchChanged: false,
      fromPopState: false,
    });
  };

  if (!isTopLevelWindow()) {
    await activateWithoutCache();
    return;
  }

  const detectedShell = options.shell || getPageShell(window.location.pathname);
  if (!detectedShell) {
    await activateWithoutCache();
    return;
  }

  const initialMain = document.querySelector('main');
  if (!initialMain || !initialMain.parentElement) {
    await activateWithoutCache();
    return;
  }

  activeShell = detectedShell;
  routerOptions = options;
  currentPathname = normalizePathname(window.location.pathname);

  if (!mainSlotAnchor) {
    mainSlotAnchor = document.createComment('shopyeah-main-slot');
    initialMain.parentElement.insertBefore(mainSlotAnchor, initialMain);
  }

  const initialEntry: CachedPageEntry = {
    pathname: currentPathname,
    mainNode: initialMain,
    extraModals: collectExtraModals(document.body),
    title: document.title,
    bodyId: document.body.id || '',
    bodyClasses: extractBodyClasses(document.body),
    hasMobileSearchRow: Boolean(
      document.querySelector('header.site-header .mobile-header-search-row')
    ),
    scrollY: window.scrollY || 0,
    mainScrollTop: initialMain.scrollTop || 0,
    initialized: false,
    lastSearch: window.location.search,
  };
  pageCache.set(currentPathname, initialEntry);

  try {
    history.replaceState(
      { shopyeahPath: currentPathname },
      '',
      `${window.location.pathname}${window.location.search}${window.location.hash}`
    );
  } catch {
    /* ignore */
  }

  updateActiveNavLinks(currentPathname);
  bindRouterListeners();

  await options.onPageActivate({
    pathname: currentPathname,
    search: window.location.search,
    hash: window.location.hash,
    isCachedHit: false,
    searchChanged: false,
    fromPopState: false,
  });

  initialEntry.initialized = true;
  initialEntry.lastSearch = window.location.search;
}
