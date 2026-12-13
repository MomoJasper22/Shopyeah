/**
 * Lightweight client-side Stale-While-Revalidate (SWR) cache & speculative link prefetcher
 * for multi-page navigation without loading flashes.
 */

export type CacheStorageKind = 'session' | 'local';

interface CacheEnvelope<T> {
  ts: number;
  data: T;
}

export const CACHE_KEYS = {
  PRODUCTS: 'shopyeah_cache_products_v1',
  CMS: 'shopyeah_cache_cms_v1',
  PROFILE: 'shopyeah_cache_profile_v1',
  ORDERS_PREFIX: 'shopyeah_cache_orders_v1_',
  ADMIN_DASHBOARD: 'shopyeah_cache_admin_dash_v1',
  ADMIN_USERS: 'shopyeah_cache_admin_users_v1',
  ADMIN_SUPPORT: 'shopyeah_cache_admin_support_v1',
} as const;

function getStore(kind: CacheStorageKind): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function getCached<T>(
  key: string,
  maxAgeMs = 5 * 60 * 1000,
  kind: CacheStorageKind = 'session'
): T | null {
  const store = getStore(kind);
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (maxAgeMs > 0 && Date.now() - parsed.ts > maxAgeMs) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function setCached<T>(
  key: string,
  data: T,
  kind: CacheStorageKind = 'session'
): void {
  const store = getStore(kind);
  if (!store) return;
  try {
    const payload: CacheEnvelope<T> = { ts: Date.now(), data };
    store.setItem(key, JSON.stringify(payload));
  } catch {
    /* ignore quota errors */
  }
}

export function invalidateCache(
  key: string,
  kind: CacheStorageKind | 'both' = 'both'
): void {
  if (kind === 'session' || kind === 'both') {
    try {
      getStore('session')?.removeItem(key);
    } catch {
      /* ignore */
    }
  }
  if (kind === 'local' || kind === 'both') {
    try {
      getStore('local')?.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

export function invalidateCachePrefix(
  prefix: string,
  kind: CacheStorageKind | 'both' = 'both'
): void {
  const targets: CacheStorageKind[] = kind === 'both' ? ['session', 'local'] : [kind];
  for (const k of targets) {
    const store = getStore(k);
    if (!store) continue;
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key && key.startsWith(prefix)) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => store.removeItem(key));
    } catch {
      /* ignore */
    }
  }
}

const prefetchedUrls = new Set<string>();
let prefetchBound = false;

/**
 * Prefetch same-origin HTML pages on pointer hover / touchstart so MPA transitions feel instant.
 */
export function initLinkPrefetch(): void {
  if (typeof document === 'undefined' || prefetchBound) return;
  prefetchBound = true;

  const prefetch = (href: string) => {
    try {
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!/\.html$/i.test(url.pathname) && url.pathname !== '/' && !url.pathname.endsWith('/')) return;
      const normalized = url.pathname + url.search;
      if (prefetchedUrls.has(normalized)) return;
      prefetchedUrls.add(normalized);

      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.as = 'document';
      link.href = normalized;
      document.head.appendChild(link);
    } catch {
      /* ignore */
    }
  };

  const handler = (e: Event) => {
    const target = e.target as Element | null;
    const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    prefetch(href);
  };

  document.addEventListener('pointerenter', handler, { capture: true, passive: true });
  document.addEventListener('touchstart', handler, { capture: true, passive: true });
}
