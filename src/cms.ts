import { supabase, escapeHtml, type LandingContentMap, type LandingContentRow } from './supabase';

let cachedContent: LandingContentMap | null = null;

export async function fetchLandingContent(forceRefresh = false): Promise<LandingContentMap> {
  if (cachedContent && !forceRefresh) {
    return cachedContent;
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
    return map;
  } catch (err) {
    console.warn('Could not load landing_page_content from Supabase:', err);
    return cachedContent || {};
  }
}

export function applyLandingContent(content: LandingContentMap): void {
  if (!content || !Object.keys(content).length) return;

  document.querySelectorAll<HTMLElement>('[data-cms-key]').forEach((el) => {
    const key = el.getAttribute('data-cms-key');
    if (!key || !(key in content) || !content[key]) return;
    const value = content[key];

    if (key === 'promo_text') {
      const escaped = escapeHtml(value).replace(
        /SHOPYEAH100/g,
        '<strong>SHOPYEAH100</strong>'
      );
      el.innerHTML = `<svg class="announcement-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L3 14h8l-1 8 11-12h-8l1-8z" /></svg>${escaped}`;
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
    if (!key || !(key in content) || !content[key]) return;
    img.src = content[key];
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

export async function initCms(): Promise<LandingContentMap> {
  const content = await fetchLandingContent();
  applyLandingContent(content);
  return content;
}
