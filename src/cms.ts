import { supabase, escapeHtml, type LandingContentMap, type LandingContentRow } from './supabase';
import { CACHE_KEYS, getCached, setCached } from './cache';

let cachedContent: LandingContentMap | null = null;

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
    if (!key) return;
    const val = (content[key] || '').trim();
    const wrap = img.closest('.hero-card-media');
    const placeholder = wrap?.querySelector<HTMLElement>('.media-placeholder');
    if (val) {
      img.src = val;
      img.style.objectPosition = (content.hero_banner_position || '50% 50%').trim();
      img.hidden = false;
      if (placeholder) placeholder.hidden = true;
    } else {
      img.removeAttribute('src');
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
    const parsedId = parseInt(content.hero_product_id, 10);
    if (heroBtn && Number.isInteger(parsedId) && parsedId > 0) {
      heroBtn.setAttribute('data-open-product', String(parsedId));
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
