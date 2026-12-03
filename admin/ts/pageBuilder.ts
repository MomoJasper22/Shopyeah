import {
  cloneDefaultCmsBlocks,
  mergeCmsBlocks,
  type CmsBlockMap,
} from '../../app/ts/cmsRenderer';
import { escapeHtml } from '../../app/ts/layout';
import { supabase } from '../../app/ts/supabaseClient';
import type { Profile, SiteContentBlock } from '../../app/ts/types';
import { requireAdminPage, showAdminToast, uploadSiteAsset } from './rbacGuard';

let currentAdmin: Profile | null = null;
let draftCms: CmsBlockMap = cloneDefaultCmsBlocks();

function pushDraftToPreview(): void {
  const iframe = document.getElementById('cms-preview-iframe') as HTMLIFrameElement | null;
  iframe?.contentWindow?.postMessage(
    { type: 'cms-preview', payload: draftCms },
    window.location.origin,
  );
}

function setValue(id: string, value: string): void {
  const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
  if (el) el.value = value;
}

function setChecked(id: string, checked: boolean): void {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (el) el.checked = checked;
}

function renderTrustFields(): void {
  const container = document.getElementById('cms-trust-fields');
  if (!container) return;

  container.innerHTML = draftCms.trust_badges.content.items
    .map(
      (item, idx) => `
      <div style="margin-bottom: 0.75rem; padding-bottom: 0.65rem; border-bottom: 1px solid var(--admin-border);">
        <div class="form-group">
          <label class="form-label" for="inp-trust-title-${idx}">Badge ${idx + 1} Title</label>
          <input type="text" id="inp-trust-title-${idx}" class="form-input" value="${escapeHtml(item.title)}" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="inp-trust-desc-${idx}">Badge ${idx + 1} Description</label>
          <input type="text" id="inp-trust-desc-${idx}" class="form-input" value="${escapeHtml(item.description)}" />
        </div>
      </div>
    `,
    )
    .join('');

  draftCms.trust_badges.content.items.forEach((_, idx) => {
    document.getElementById(`inp-trust-title-${idx}`)?.addEventListener('input', (e) => {
      draftCms.trust_badges.content.items[idx].title = (e.target as HTMLInputElement).value;
      pushDraftToPreview();
    });
    document.getElementById(`inp-trust-desc-${idx}`)?.addEventListener('input', (e) => {
      draftCms.trust_badges.content.items[idx].description = (e.target as HTMLInputElement).value;
      pushDraftToPreview();
    });
  });
}

function populateInspector(): void {
  setChecked('vis-announcement', draftCms.announcement.is_visible);
  setValue('inp-ann-text', draftCms.announcement.content.text);
  setValue('inp-ann-code', draftCms.announcement.content.promo_code);

  setChecked('vis-hero', draftCms.hero.is_visible);
  setValue('inp-hero-headline', draftCms.hero.content.headline);
  setValue('inp-hero-highlight', draftCms.hero.content.highlight);
  setValue('inp-hero-desc', draftCms.hero.content.description);
  setValue('inp-hero-cta1', draftCms.hero.content.primary_cta_label);
  setValue('inp-hero-cta2', draftCms.hero.content.secondary_cta_label);
  setValue('inp-hero-card-title', draftCms.hero.content.featured_title);
  setValue('inp-hero-card-price', draftCms.hero.content.featured_price_label);
  setValue('inp-hero-image-url', draftCms.hero.content.featured_image_url);

  setChecked('vis-trust', draftCms.trust_badges.is_visible);
  renderTrustFields();

  setChecked('vis-categories', draftCms.categories.is_visible);
  setValue('inp-cat-title', draftCms.categories.content.title);
  setValue('inp-cat-sub', draftCms.categories.content.subtitle);

  setChecked('vis-featured', draftCms.featured_section.is_visible);
  setValue('inp-feat-title', draftCms.featured_section.content.title);
  setValue('inp-feat-sub', draftCms.featured_section.content.subtitle);

  setChecked('vis-discovery', draftCms.brand_discovery.is_visible);
  setValue('inp-disc-title', draftCms.brand_discovery.content.title);
  setValue('inp-disc-desc', draftCms.brand_discovery.content.description);

  setChecked('vis-about', draftCms.about_story.is_visible);
  setValue('inp-about-title', draftCms.about_story.content.title);
  setValue('inp-about-mission', draftCms.about_story.content.mission_text);
  setValue('inp-about-vision', draftCms.about_story.content.vision_text);

  setValue('inp-foot-desc', draftCms.footer_contact.content.brand_description);
  setValue('inp-foot-email', draftCms.footer_contact.content.email);
  setValue('inp-foot-mobile', draftCms.footer_contact.content.mobile);
  setValue('inp-foot-tel', draftCms.footer_contact.content.telephone);
  setValue('inp-foot-hours', draftCms.footer_contact.content.hours);

  pushDraftToPreview();
}

function bindInput(id: string, apply: (val: string) => void): void {
  document.getElementById(id)?.addEventListener('input', (e) => {
    apply((e.target as HTMLInputElement | HTMLTextAreaElement).value);
    pushDraftToPreview();
  });
}

function bindCheckbox(id: string, apply: (checked: boolean) => void): void {
  document.getElementById(id)?.addEventListener('change', (e) => {
    apply((e.target as HTMLInputElement).checked);
    pushDraftToPreview();
  });
}

async function loadSavedCms(): Promise<void> {
  const { data, error } = await supabase
    .from('site_content')
    .select('*')
    .order('sort_order', { ascending: true });

  if (error) {
    showAdminToast(`Could not load saved CMS content: ${error.message}`, 'error');
    return;
  }

  draftCms = mergeCmsBlocks((data as SiteContentBlock[] | null) ?? []);
  populateInspector();
}

async function publishCmsChanges(): Promise<void> {
  const publishBtn = document.getElementById('btn-cms-publish') as HTMLButtonElement | null;
  if (publishBtn) {
    publishBtn.disabled = true;
    publishBtn.textContent = 'Publishing...';
  }

  const keysToSave: Array<keyof CmsBlockMap> = [
    'announcement',
    'hero',
    'trust_badges',
    'categories',
    'featured_section',
    'brand_discovery',
    'about_story',
    'footer_contact',
  ];

  const rows = keysToSave.map((key) => ({
    key: draftCms[key].key,
    section_label: draftCms[key].section_label,
    content: draftCms[key].content,
    is_visible: draftCms[key].is_visible,
    sort_order: draftCms[key].sort_order,
    updated_by: currentAdmin?.id ?? null,
  }));

  const { error } = await supabase.from('site_content').upsert(rows, { onConflict: 'key' });

  if (publishBtn) {
    publishBtn.disabled = false;
    publishBtn.textContent = 'Publish / Save Changes';
  }

  if (error) {
    showAdminToast(`Publish failed: ${error.message}`, 'error');
    return;
  }

  showAdminToast('Landing page changes published live!', 'success');
}

async function initPageBuilder(): Promise<void> {
  if (!document.getElementById('admin-cms-root')) return;

  currentAdmin = await requireAdminPage();
  if (!currentAdmin) return;

  bindCheckbox('vis-announcement', (v) => (draftCms.announcement.is_visible = v));
  bindInput('inp-ann-text', (v) => (draftCms.announcement.content.text = v));
  bindInput('inp-ann-code', (v) => (draftCms.announcement.content.promo_code = v));

  bindCheckbox('vis-hero', (v) => (draftCms.hero.is_visible = v));
  bindInput('inp-hero-headline', (v) => (draftCms.hero.content.headline = v));
  bindInput('inp-hero-highlight', (v) => (draftCms.hero.content.highlight = v));
  bindInput('inp-hero-desc', (v) => (draftCms.hero.content.description = v));
  bindInput('inp-hero-cta1', (v) => (draftCms.hero.content.primary_cta_label = v));
  bindInput('inp-hero-cta2', (v) => (draftCms.hero.content.secondary_cta_label = v));
  bindInput('inp-hero-card-title', (v) => (draftCms.hero.content.featured_title = v));
  bindInput('inp-hero-card-price', (v) => (draftCms.hero.content.featured_price_label = v));
  bindInput('inp-hero-image-url', (v) => (draftCms.hero.content.featured_image_url = v));

  bindCheckbox('vis-trust', (v) => (draftCms.trust_badges.is_visible = v));
  bindCheckbox('vis-categories', (v) => (draftCms.categories.is_visible = v));
  bindInput('inp-cat-title', (v) => (draftCms.categories.content.title = v));
  bindInput('inp-cat-sub', (v) => (draftCms.categories.content.subtitle = v));

  bindCheckbox('vis-featured', (v) => (draftCms.featured_section.is_visible = v));
  bindInput('inp-feat-title', (v) => (draftCms.featured_section.content.title = v));
  bindInput('inp-feat-sub', (v) => (draftCms.featured_section.content.subtitle = v));

  bindCheckbox('vis-discovery', (v) => (draftCms.brand_discovery.is_visible = v));
  bindInput('inp-disc-title', (v) => (draftCms.brand_discovery.content.title = v));
  bindInput('inp-disc-desc', (v) => (draftCms.brand_discovery.content.description = v));

  bindCheckbox('vis-about', (v) => (draftCms.about_story.is_visible = v));
  bindInput('inp-about-title', (v) => (draftCms.about_story.content.title = v));
  bindInput('inp-about-mission', (v) => (draftCms.about_story.content.mission_text = v));
  bindInput('inp-about-vision', (v) => (draftCms.about_story.content.vision_text = v));

  bindInput('inp-foot-desc', (v) => (draftCms.footer_contact.content.brand_description = v));
  bindInput('inp-foot-email', (v) => (draftCms.footer_contact.content.email = v));
  bindInput('inp-foot-mobile', (v) => (draftCms.footer_contact.content.mobile = v));
  bindInput('inp-foot-tel', (v) => (draftCms.footer_contact.content.telephone = v));
  bindInput('inp-foot-hours', (v) => (draftCms.footer_contact.content.hours = v));

  document.getElementById('inp-hero-image-file')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      showAdminToast('Uploading hero image...', 'info');
      const publicUrl = await uploadSiteAsset(file, 'cms');
      draftCms.hero.content.featured_image_url = publicUrl;
      setValue('inp-hero-image-url', publicUrl);
      pushDraftToPreview();
      showAdminToast('Hero image uploaded and preview updated!', 'success');
    } catch (err) {
      showAdminToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    }
  });

  document.getElementById('cms-preview-iframe')?.addEventListener('load', () => {
    pushDraftToPreview();
  });

  document.getElementById('btn-cms-reload')?.addEventListener('click', () => {
    void loadSavedCms();
    showAdminToast('Reloaded saved CMS blocks.', 'info');
  });

  document.getElementById('btn-cms-publish')?.addEventListener('click', () => {
    void publishCmsChanges();
  });

  await loadSavedCms();
}

void initPageBuilder();
