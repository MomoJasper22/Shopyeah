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

export interface CmsFieldStyle {
  font?: string;
  size?: number;
  color?: string;
}

export function parseCmsFieldStyle(raw?: string): CmsFieldStyle {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: CmsFieldStyle = {};
    if (typeof parsed.font === 'string' && parsed.font.trim() && parsed.font !== 'default') {
      out.font = parsed.font.trim();
    }
    const sz = Number(parsed.size);
    if (Number.isFinite(sz) && sz >= 10 && sz <= 96) {
      out.size = Math.round(sz);
    }
    if (typeof parsed.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.color.trim())) {
      out.color = parsed.color.trim();
    }
    return out;
  } catch {
    return {};
  }
}

function ensureCmsGoogleFont(fontKey: string): void {
  if (typeof document === 'undefined') return;
  const cfg = CMS_FONT_MAP[fontKey];
  if (!cfg?.google) return;
  const id = `cms-google-font-${fontKey}`;
  if (document.getElementById(id)) return;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${cfg.google}&display=swap`;
  document.head.appendChild(link);
}

export function applyElementTextStyle(el: HTMLElement, rawStyle?: string): void {
  const style = parseCmsFieldStyle(rawStyle);
  if (style.font && CMS_FONT_MAP[style.font]) {
    ensureCmsGoogleFont(style.font);
    el.style.fontFamily = CMS_FONT_MAP[style.font].stack;
  } else {
    el.style.fontFamily = '';
  }
  el.style.fontSize = style.size ? `${style.size}px` : '';
  el.style.color = style.color || '';
}

export function buildInlineTextStyleAttr(rawStyle?: string): string {
  const style = parseCmsFieldStyle(rawStyle);
  const decls: string[] = [];
  if (style.font && CMS_FONT_MAP[style.font]) {
    ensureCmsGoogleFont(style.font);
    decls.push(`font-family:${CMS_FONT_MAP[style.font].stack}`);
  }
  if (style.size) {
    decls.push(`font-size:${style.size}px`);
  }
  if (style.color) {
    decls.push(`color:${style.color}`);
  }
  return decls.length ? ` style="${escapeHtml(decls.join(';'))}"` : '';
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
            ...(typeof rec.badge_style === 'string' && rec.badge_style.trim() ? { badge_style: rec.badge_style.trim() } : {}),
            ...(typeof rec.title_style === 'string' && rec.title_style.trim() ? { title_style: rec.title_style.trim() } : {}),
            ...(typeof rec.price_style === 'string' && rec.price_style.trim() ? { price_style: rec.price_style.trim() } : {}),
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
      ...(content.hero_badge_label_style ? { badge_style: content.hero_badge_label_style } : {}),
      ...(content.hero_card_title_style ? { title_style: content.hero_card_title_style } : {}),
      ...(content.hero_card_price_style ? { price_style: content.hero_card_price_style } : {}),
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

  const fullMap = cachedContent || content;
  document.querySelectorAll<HTMLElement>('[data-cms-key]').forEach((el) => {
    const key = el.getAttribute('data-cms-key');
    if (!key) return;
    applyElementTextStyle(el, fullMap[`${key}_style`]);

    if (!(key in content) || !content[key]) return;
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
