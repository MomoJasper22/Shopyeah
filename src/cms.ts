import {
  supabase,
  escapeHtml,
  type HeroFeaturedItem,
  type LandingContentMap,
  type LandingContentRow,
} from './supabase';
import { CACHE_KEYS, getCached, setCached } from './cache';

let cachedContent: LandingContentMap | null = null;
let previewListenerBound = false;

export type CmsStorefrontPageKey = 'home' | 'products' | 'about' | 'contact' | 'auth';

export function getCurrentStorefrontPageKey(): CmsStorefrontPageKey | null {
  if (typeof window === 'undefined') return null;
  const p = window.location.pathname.toLowerCase();
  if (p.includes('/admin/') || p.includes('cart.html') || p.includes('profile.html')) {
    return null;
  }
  if (p.includes('product')) return 'products';
  if (p.includes('aboutus')) return 'about';
  if (p.includes('contact')) return 'contact';
  if (p.includes('auth')) return 'auth';
  if (p === '/' || p === '/mobile' || p === '/mobile/' || p.includes('index')) return 'home';
  return null;
}

export function applyPageBackgroundContent(content: LandingContentMap): void {
  if (typeof document === 'undefined') return;
  const pageKey = getCurrentStorefrontPageKey();
  const existingLayer = document.getElementById('cms-page-bg-layer');

  if (!pageKey) {
    existingLayer?.remove();
    document.body.classList.remove('has-cms-page-bg');
    return;
  }

  const imageUrl = (content[`bg_image_${pageKey}`] || '').trim();
  const rawPos = (content[`bg_pos_${pageKey}`] || '50% 50%').trim();
  const pos = /^\d+%\s+\d+%$/.test(rawPos) ? rawPos : '50% 50%';
  const rawZoom = Number(content[`bg_zoom_${pageKey}`]);
  const zoom = Number.isFinite(rawZoom) ? Math.min(2.5, Math.max(1, rawZoom)) : 1;
  const rawOpacity = Number(content[`bg_opacity_${pageKey}`]);
  const opacity = Number.isFinite(rawOpacity) ? Math.min(1, Math.max(0.05, rawOpacity)) : 1;

  if (!imageUrl) {
    existingLayer?.remove();
    document.body.classList.remove('has-cms-page-bg');
    return;
  }

  let layer = existingLayer;
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'cms-page-bg-layer';
    layer.className = 'cms-page-bg-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = '<img class="cms-page-bg-img" alt="" />';
    document.body.insertBefore(layer, document.body.firstChild);
  }

  const img = layer.querySelector<HTMLImageElement>('.cms-page-bg-img');
  if (img) {
    if (img.getAttribute('src') !== imageUrl) {
      img.src = imageUrl;
    }
    img.style.objectPosition = pos;
    img.style.transformOrigin = pos;
    img.style.transform = zoom !== 1 ? `scale(${zoom})` : 'none';
    img.style.opacity = String(opacity);
  }
  document.body.classList.add('has-cms-page-bg');
}

function applySectionBackground(
  containerSelector: string,
  layerId: string,
  imageUrlRaw: string | undefined,
  posRaw: string | undefined,
  zoomRaw: string | undefined,
  opacityRaw: string | undefined
): void {
  if (typeof document === 'undefined') return;
  const host = document.querySelector<HTMLElement>(containerSelector);
  if (!host) return;
  const existingLayer = document.getElementById(layerId);
  const imageUrl = (imageUrlRaw || '').trim();
  const cleanPos = (posRaw || '50% 50%').trim();
  const pos = /^\d+%\s+\d+%$/.test(cleanPos) ? cleanPos : '50% 50%';
  const numZoom = Number(zoomRaw);
  const zoom = Number.isFinite(numZoom) ? Math.min(2.5, Math.max(1, numZoom)) : 1;
  const numOpacity = Number(opacityRaw);
  const opacity = Number.isFinite(numOpacity) ? Math.min(1, Math.max(0.05, numOpacity)) : 1;

  if (!imageUrl) {
    existingLayer?.remove();
    host.classList.remove('has-cms-section-bg');
    return;
  }

  let layer = existingLayer;
  if (!layer) {
    layer = document.createElement('div');
    layer.id = layerId;
    layer.className = 'cms-section-bg-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = '<img class="cms-section-bg-img" alt="" />';
    host.insertBefore(layer, host.firstChild);
  }
  const img = layer.querySelector<HTMLImageElement>('.cms-section-bg-img');
  if (img) {
    if (img.getAttribute('src') !== imageUrl) {
      img.src = imageUrl;
    }
    img.style.objectPosition = pos;
    img.style.transformOrigin = pos;
    img.style.transform = zoom !== 1 ? `scale(${zoom})` : 'none';
    img.style.opacity = String(opacity);
  }
  host.classList.add('has-cms-section-bg');
}

const CMS_FONT_MAP: Record<string, { stack: string; google?: string }> = {
  default: {
    stack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  },
  inter: {
    stack: '"Inter", "Segoe UI", Roboto, sans-serif',
    google: 'Inter:wght@400;500;600;700;800',
  },
  poppins: {
    stack: '"Poppins", "Segoe UI", Roboto, sans-serif',
    google: 'Poppins:wght@400;500;600;700;800',
  },
  montserrat: {
    stack: '"Montserrat", "Segoe UI", Roboto, sans-serif',
    google: 'Montserrat:wght@400;500;600;700;800',
  },
  playfair: {
    stack: '"Playfair Display", Georgia, serif',
    google: 'Playfair+Display:wght@500;600;700;800',
  },
  lora: {
    stack: '"Lora", Georgia, serif',
    google: 'Lora:wght@400;500;600;700',
  },
  jetbrains: {
    stack: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    google: 'JetBrains+Mono:wght@400;500;600;700',
  },
};

export function applyTypographyContent(content: LandingContentMap): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (window.location.pathname.toLowerCase().includes('/admin/')) return;

  const fontKey = (content.theme_font_family || 'default').trim();
  const fontCfg = CMS_FONT_MAP[fontKey] || CMS_FONT_MAP.default;

  const existingLink = document.getElementById('cms-google-font') as HTMLLinkElement | null;
  if (fontCfg.google) {
    const href = `https://fonts.googleapis.com/css2?family=${fontCfg.google}&display=swap`;
    if (existingLink) {
      if (existingLink.href !== href) existingLink.href = href;
    } else {
      const link = document.createElement('link');
      link.id = 'cms-google-font';
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }
  } else {
    existingLink?.remove();
  }

  document.body.style.fontFamily = fontCfg.stack;

  const rawSize = Number(content.theme_font_size);
  const fontSizePx = Number.isFinite(rawSize) ? Math.min(22, Math.max(13, Math.round(rawSize))) : 16;
  document.documentElement.style.fontSize = `${fontSizePx}px`;

  const isHex = (v?: string) => Boolean(v && /^#[0-9a-fA-F]{6}$/.test(v.trim()));
  const bodyColor = isHex(content.theme_font_color) ? content.theme_font_color!.trim() : '#1e293b';
  const headingColor = isHex(content.theme_heading_color) ? content.theme_heading_color!.trim() : '#1e293b';
  const mutedColor = isHex(content.theme_muted_color) ? content.theme_muted_color!.trim() : '#64748b';

  document.documentElement.style.setProperty('--color-text', bodyColor);
  document.documentElement.style.setProperty('--color-text-muted', mutedColor);

  let styleEl = document.getElementById('cms-typography-override') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'cms-typography-override';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `
    body { font-family: ${fontCfg.stack}; color: ${bodyColor}; }
    h1, h2, h3, .section-title, .page-title, .hero-title, .product-title, .auth-title, .about-hero-title {
      color: ${headingColor};
    }
  `;
}

export function getLatestLandingContent(): LandingContentMap {
  return cachedContent || {};
}

export function parsePesoPrice(raw?: string | number | null): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  const cleaned = String(raw ?? '')
    .replace(/[₱,\s]|php/gi, '')
    .trim();
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function parseHeroCarouselInterval(raw?: string | number | null): number {
  const str = String(raw ?? '').trim();
  if (!str) return 5;
  const n = Number(str);
  if (!Number.isFinite(n)) return 5;
  if (n <= 0) return 0;
  return Math.min(60, Math.max(1, Math.round(n)));
}

export function parseHeroFeaturedItems(content: LandingContentMap): HeroFeaturedItem[] {
  const rawJson = (content.hero_featured_items || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const normalized: HeroFeaturedItem[] = [];
        parsed.forEach((entry, idx) => {
          if (!entry || typeof entry !== 'object') return;
          const rec = entry as Record<string, unknown>;
          const productId = String(rec.product_id ?? '').trim();
          if (!productId) return;
          normalized.push({
            id: String(rec.id || `slide-${idx + 1}`).trim() || `slide-${idx + 1}`,
            product_id: productId,
            badge_label: String(rec.badge_label ?? '').trim(),
            title: String(rec.title ?? '').trim(),
            price: String(rec.price ?? '').trim(),
          });
        });
        if (normalized.length > 0) return normalized;
      }
    } catch {
      /* fallback to legacy keys */
    }
  }

  return [
    {
      id: 'slide-1',
      product_id: (content.hero_product_id || '1').trim() || '1',
      badge_label: (content.hero_badge_label ?? 'PH Best Seller').trim(),
      title: (content.hero_card_title ?? 'iPhone 15 Pro Max').trim(),
      price: (content.hero_card_price ?? '₱74,990').trim(),
    },
  ];
}

export async function fetchLandingContent(forceRefresh = false): Promise<LandingContentMap> {
  if (!forceRefresh) {
    if (cachedContent) return cachedContent;
    const stored = getCached<LandingContentMap>(CACHE_KEYS.CMS, 5 * 60 * 1000, 'session');
    if (stored) {
      cachedContent = stored;
      return stored;
    }
  }

  try {
    const { data, error } = await supabase.from('landing_page_content').select('key, value');
    if (error || !data) {
      return cachedContent || {};
    }
    const map: LandingContentMap = {};
    for (const row of data as Pick<LandingContentRow, 'key' | 'value'>[]) {
      map[row.key] = row.value;
    }
    cachedContent = map;
    setCached(CACHE_KEYS.CMS, map, 'session');
    return map;
  } catch (err) {
    console.warn('Could not load landing_page_content from Supabase:', err);
    return cachedContent || {};
  }
}

function formatPromoSegment(value: string): string {
  const escaped = escapeHtml(value).replace(
    /SHOPYEAH100/g,
    '<strong>SHOPYEAH100</strong>'
  );
  return `<span class="announcement-item"><svg class="announcement-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L3 14h8l-1 8 11-12h-8l1-8z" /></svg>${escaped}</span>`;
}

export function applyAnnouncementMarquee(el: HTMLElement, value: string): void {
  const seg = formatPromoSegment(value);
  const group = `${seg}${seg}${seg}`;
  el.classList.add('announcement-track');
  el.innerHTML = `<span class="announcement-group">${group}</span><span class="announcement-group" aria-hidden="true">${group}</span>`;
}

export function applyAnnouncementSpeed(rawSpeed?: string): void {
  const parsed = Number(rawSpeed);
  const seconds = Number.isFinite(parsed) ? Math.min(60, Math.max(5, parsed)) : 18;
  const offsetSec = -((Date.now() % (seconds * 1000)) / 1000);
  document.querySelectorAll<HTMLElement>('.announcement-bar').forEach((bar) => {
    bar.style.setProperty('--announcement-speed', `${seconds}s`);
    bar.style.setProperty('--announcement-delay', `${offsetSec.toFixed(3)}s`);
  });
}

export function applyLandingContent(content: LandingContentMap): void {
  if (!content || !Object.keys(content).length) return;
  cachedContent = { ...(cachedContent || {}), ...content };

  if (content.promo_speed) {
    applyAnnouncementSpeed(content.promo_speed);
  }

  document.querySelectorAll<HTMLElement>('[data-cms-key]').forEach((el) => {
    const key = el.getAttribute('data-cms-key');
    if (!key || !(key in content) || !content[key]) return;
    const value = content[key];

    if (key === 'promo_text') {
      applyAnnouncementMarquee(el, value);
      return;
    }

    if (key === 'hero_title') {
      const escaped = escapeHtml(value).replace(
        /SHOPYEAH/g,
        '<span>SHOPYEAH</span>'
      );
      el.innerHTML = escaped;
      return;
    }

    el.textContent = value;
  });

  document.querySelectorAll<HTMLImageElement>('[data-cms-img]').forEach((img) => {
    const key = img.getAttribute('data-cms-img');
    if (!key || key === 'hero_banner_url') return;
    const val = (content[key] || '').trim();
    const rawOp = Number((cachedContent || content)[`${key}_opacity`]);
    const op = Number.isFinite(rawOp) ? Math.min(1, Math.max(0.05, rawOp)) : 1;
    const wrap = img.closest('.hero-card-media');
    const placeholder = wrap?.querySelector<HTMLElement>('.media-placeholder');
    if (val) {
      img.src = val;
      img.style.opacity = String(op);
      img.hidden = false;
      if (placeholder) placeholder.hidden = true;
    } else {
      img.removeAttribute('src');
      img.style.opacity = '';
      img.hidden = true;
      if (placeholder) placeholder.hidden = false;
    }
  });

  document.querySelectorAll<HTMLAnchorElement>('[data-cms-href]').forEach((link) => {
    const key = link.getAttribute('data-cms-href');
    if (!key || !(key in content) || !content[key]) return;
    const rawVal = content[key].trim();
    if (key === 'contact_email') {
      link.href = `mailto:${rawVal}`;
    } else if (key === 'contact_mobile' || key === 'contact_telephone') {
      link.href = `tel:${rawVal.replace(/\s+/g, '')}`;
    }
  });

  if (content.hero_product_id) {
    const heroBtn = document.getElementById('hero-view-deal-btn');
    const rawHero = content.hero_product_id.trim();
    if (heroBtn && rawHero) {
      heroBtn.setAttribute('data-open-product', rawHero);
    }
  }
  applyTypographyContent(cachedContent || content);
  applyPageBackgroundContent(cachedContent || content);
  applySectionBackground(
    '.hero-banner',
    'cms-hero-bg-layer',
    (cachedContent || content).hero_bg_image,
    (cachedContent || content).hero_bg_pos,
    (cachedContent || content).hero_bg_zoom,
    (cachedContent || content).hero_bg_opacity
  );
  applySectionBackground(
    '.auth-aside',
    'cms-auth-aside-bg-layer',
    (cachedContent || content).auth_aside_bg_image,
    (cachedContent || content).auth_aside_bg_pos,
    (cachedContent || content).auth_aside_bg_zoom,
    (cachedContent || content).auth_aside_bg_opacity
  );
  document.dispatchEvent(new CustomEvent('shopyeah:cms-applied', { detail: cachedContent || content }));
}

function bindLivePreviewListener(): void {
  if (typeof window === 'undefined' || previewListenerBound) return;
  previewListenerBound = true;
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    const payload = event.data as { type?: string; content?: LandingContentMap } | null;
    if (!payload || payload.type !== 'shopyeah:cms-preview' || !payload.content) return;
    cachedContent = { ...payload.content };
    applyLandingContent(cachedContent);
  });
  if (window.parent && window.parent !== window) {
    try {
      window.parent.postMessage({ type: 'shopyeah:cms-preview-ready' }, window.location.origin);
    } catch {
      /* ignore */
    }
  }
}

function ensureDefaultAnnouncementMarquee(): void {
  applyAnnouncementSpeed();
  document.querySelectorAll<HTMLElement>('[data-cms-key="promo_text"]').forEach((el) => {
    if (!el.classList.contains('announcement-track')) {
      const text = (el.textContent || '').trim() || 'Flash Sale! Free nationwide shipping on orders over ₱1,500 | Use code SHOPYEAH100 for ₱100 OFF';
      applyAnnouncementMarquee(el, text);
    }
  });
}

export async function initCms(): Promise<LandingContentMap> {
  bindLivePreviewListener();
  ensureDefaultAnnouncementMarquee();
  const stored = getCached<LandingContentMap>(CACHE_KEYS.CMS, 5 * 60 * 1000, 'session');
  if (stored) {
    cachedContent = stored;
    applyLandingContent(stored);
    // Revalidate in background and re-apply only if changed
    void fetchLandingContent(true).then((fresh) => {
      if (JSON.stringify(fresh) !== JSON.stringify(stored)) {
        applyLandingContent(fresh);
      }
    });
    return stored;
  }

  const content = await fetchLandingContent();
  applyLandingContent(content);
  return content;
}
