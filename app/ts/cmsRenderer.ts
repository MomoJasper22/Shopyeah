import { addToCart, escapeHtml, formatPeso, initSharedLayout, showToast } from './layout';
import { supabase } from './supabaseClient';
import type {
  AboutStoryContent,
  AnnouncementContent,
  BrandDiscoveryContent,
  CategoriesContent,
  FeaturedSectionContent,
  FooterContactContent,
  HeroContent,
  Product,
  SiteContentBlock,
  StoreSettings,
  TrustBadgesContent,
} from './types';

export interface CmsBlockMap {
  announcement: SiteContentBlock<AnnouncementContent>;
  hero: SiteContentBlock<HeroContent>;
  trust_badges: SiteContentBlock<TrustBadgesContent>;
  categories: SiteContentBlock<CategoriesContent>;
  featured_section: SiteContentBlock<FeaturedSectionContent>;
  brand_discovery: SiteContentBlock<BrandDiscoveryContent>;
  about_story: SiteContentBlock<AboutStoryContent>;
  footer_contact: SiteContentBlock<FooterContactContent>;
  store_settings: SiteContentBlock<StoreSettings>;
}

export const DEFAULT_CMS_BLOCKS: CmsBlockMap = {
  announcement: {
    key: 'announcement',
    section_label: 'Announcement Bar',
    is_visible: true,
    sort_order: 1,
    content: {
      text: 'Flash Sale! Free nationwide shipping on orders over ₱1,500 | Use code',
      promo_code: 'SHOPYEAH100',
    },
  },
  hero: {
    key: 'hero',
    section_label: 'Hero Banner',
    is_visible: true,
    sort_order: 2,
    content: {
      headline: 'Upgrade Your Tech Life with',
      highlight: 'SHOPYEAH',
      description:
        'Discover famous gadgets in the Philippines—from Apple, Samsung, Xiaomi, and ASUS to Sony, Nintendo, and Logitech—at genuine prices with nationwide warranty.',
      primary_cta_label: 'Shop Famous Gadgets',
      primary_cta_href: '/app/store.html',
      secondary_cta_label: 'Explore Categories',
      secondary_cta_href: '#categories',
      featured_eyebrow: 'PH Best Seller',
      featured_title: 'iPhone 15 Pro Max',
      featured_price_label: '₱74,990',
      featured_cta_label: 'View Deal in Store',
      featured_image_url:
        'https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=600&q=80',
    },
  },
  trust_badges: {
    key: 'trust_badges',
    section_label: 'Trust Guarantees',
    is_visible: true,
    sort_order: 3,
    content: {
      items: [
        { title: '100% Authentic Tech', description: 'Guaranteed authentic gadgets with warranty.' },
        { title: 'Fast Nationwide Shipping', description: 'Swift dispatch across Luzon, Visayas & Mindanao.' },
        { title: 'Secure PayMongo Checkout', description: 'GCash, Maya & Visa/Mastercard protection.' },
        { title: 'Dedicated Pinoy Care', description: 'Friendly customer care ready to assist your orders.' },
      ],
    },
  },
  categories: {
    key: 'categories',
    section_label: 'Shop by Category',
    is_visible: true,
    sort_order: 4,
    content: {
      title: 'Shop by Category',
      subtitle: 'Browse through our 7 curated gadget & lifestyle departments.',
      cta_label: 'View Full Store →',
      items: [
        { name: 'Smartphones', subtitle: 'Flagships & 5G' },
        { name: 'Laptops', subtitle: 'Work & Gaming' },
        { name: 'Audio', subtitle: 'ANC & Speakers' },
        { name: 'Tablets', subtitle: 'Study & Creative' },
        { name: 'Wearables', subtitle: 'Smartwatches' },
        { name: 'Accessories', subtitle: 'GaN & Peripherals' },
        { name: 'Gaming', subtitle: 'Consoles & Gear' },
      ],
    },
  },
  featured_section: {
    key: 'featured_section',
    section_label: 'Featured Products Header',
    is_visible: true,
    sort_order: 5,
    content: {
      title: 'PH Best Sellers & Flash Deals',
      subtitle: 'Top-rated items loved by thousands of Filipino gadget enthusiasts.',
      cta_label: 'Browse Full Catalog →',
    },
  },
  brand_discovery: {
    key: 'brand_discovery',
    section_label: 'Brand Discovery CTA',
    is_visible: true,
    sort_order: 6,
    content: {
      title: 'Looking for a Specific Brand or Gadget?',
      description:
        'Looking for the latest iPhone, Samsung flagship, or Nintendo Switch console? Explore our live catalog or reach out to our specialists.',
      primary_cta_label: 'SHOP NOW!',
      secondary_cta_label: 'Reach Us Here',
    },
  },
  about_story: {
    key: 'about_story',
    section_label: 'About & Mission',
    is_visible: true,
    sort_order: 7,
    content: {
      tag: 'The SHOPYEAH Story',
      title: 'Welcome to SHOPYEAH',
      description:
        'Dedicated to making famous tech brands accessible, affordable, and dependable for every Filipino.',
      mission_title: 'Our Mission',
      mission_text:
        'To provide excellent service and satisfy our customers by sourcing rigorously tested, genuine electronics with transparent pricing and attentive after-sales support.',
      vision_title: 'Our Vision',
      vision_text:
        'To become the most trusted online tech destination for students, professionals, gamers, and modern households across the Philippines.',
    },
  },
  footer_contact: {
    key: 'footer_contact',
    section_label: 'Footer & Contact Info',
    is_visible: true,
    sort_order: 8,
    content: {
      brand_description:
        'Your premier online gadget and electronics storefront in the Philippines. Providing authentic smartphones, laptops, audio gear, and gaming tech with dependable nationwide support.',
      email: 'shopyeah@gmail.com',
      mobile: '09123456789',
      telephone: '+2123456',
      hours: 'Mon–Sat: 9:00 AM – 6:00 PM PHT',
      copyright: '© 2026 SHOPYEAH Philippines. All rights reserved.',
    },
  },
  store_settings: {
    key: 'store_settings',
    section_label: 'Store Settings',
    is_visible: true,
    sort_order: 9,
    content: {
      store_name: 'SHOPYEAH',
      currency_symbol: '₱',
      free_shipping_threshold: 1500,
      standard_shipping_fee: 120,
      promo_code: 'SHOPYEAH100',
      promo_discount_amount: 100,
    },
  },
};

export function cloneDefaultCmsBlocks(): CmsBlockMap {
  return JSON.parse(JSON.stringify(DEFAULT_CMS_BLOCKS)) as CmsBlockMap;
}

function assignBlock<K extends keyof CmsBlockMap>(
  target: CmsBlockMap,
  key: K,
  row: SiteContentBlock,
): void {
  const base = target[key];
  target[key] = {
    ...base,
    ...row,
    content: {
      ...(base.content as object),
      ...(row.content as object),
    },
  } as CmsBlockMap[K];
}

export function mergeCmsBlocks(rows: SiteContentBlock[]): CmsBlockMap {
  const merged = cloneDefaultCmsBlocks();
  for (const row of rows) {
    if (row.key in merged) {
      assignBlock(merged, row.key as keyof CmsBlockMap, row);
    }
  }
  return merged;
}

function setText(root: ParentNode, selector: string, value: string): void {
  const el = root.querySelector(selector);
  if (el) el.textContent = value;
}

function setVisible(root: ParentNode, selector: string, visible: boolean): void {
  const el = root.querySelector(selector) as HTMLElement | null;
  if (el) el.hidden = !visible;
}

/** Apply CMS block state onto either the live landing page or the Admin Visual Editor preview. */
export function applyCmsBlocksToDocument(root: ParentNode, cms: CmsBlockMap): void {
  // Announcement
  setVisible(root, '#cms-section-announcement', cms.announcement.is_visible);
  setText(root, '#cms-announcement-text', cms.announcement.content.text);
  setText(root, '#cms-announcement-code', cms.announcement.content.promo_code);

  // Hero
  setVisible(root, '#cms-section-hero', cms.hero.is_visible);
  setText(root, '#cms-hero-headline', cms.hero.content.headline);
  setText(root, '#cms-hero-highlight', cms.hero.content.highlight);
  setText(root, '#cms-hero-description', cms.hero.content.description);
  setText(root, '#cms-hero-primary-cta', cms.hero.content.primary_cta_label);
  setText(root, '#cms-hero-secondary-cta', cms.hero.content.secondary_cta_label);
  setText(root, '#cms-hero-featured-eyebrow', cms.hero.content.featured_eyebrow);
  setText(root, '#cms-hero-featured-title', cms.hero.content.featured_title);
  setText(root, '#cms-hero-featured-price', cms.hero.content.featured_price_label);
  setText(root, '#cms-hero-featured-cta', cms.hero.content.featured_cta_label);

  const heroPrimaryLink = root.querySelector('#cms-hero-primary-cta') as HTMLAnchorElement | null;
  if (heroPrimaryLink && cms.hero.content.primary_cta_href) {
    heroPrimaryLink.href = cms.hero.content.primary_cta_href;
  }
  const heroSecondaryLink = root.querySelector('#cms-hero-secondary-cta') as HTMLAnchorElement | null;
  if (heroSecondaryLink && cms.hero.content.secondary_cta_href) {
    heroSecondaryLink.href = cms.hero.content.secondary_cta_href;
  }
  const heroImg = root.querySelector('#cms-hero-image') as HTMLImageElement | null;
  if (heroImg && cms.hero.content.featured_image_url) {
    heroImg.src = cms.hero.content.featured_image_url;
  }

  // Trust Badges
  setVisible(root, '#cms-section-trust_badges', cms.trust_badges.is_visible);
  cms.trust_badges.content.items.forEach((item, idx) => {
    setText(root, `#cms-trust-title-${idx}`, item.title);
    setText(root, `#cms-trust-desc-${idx}`, item.description);
  });

  // Categories
  setVisible(root, '#categories', cms.categories.is_visible);
  setText(root, '#cms-categories-title', cms.categories.content.title);
  setText(root, '#cms-categories-subtitle', cms.categories.content.subtitle);
  setText(root, '#cms-categories-cta', cms.categories.content.cta_label);
  const categoriesGrid = root.querySelector('#cms-categories-grid');
  if (categoriesGrid) {
    categoriesGrid.innerHTML = cms.categories.content.items
      .map(
        (cat) => `
        <a href="/app/store.html?category=${encodeURIComponent(cat.name)}" class="category-card">
          <div class="category-icon-wrapper">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="4" width="16" height="16" rx="4"></rect>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
          </div>
          <h3>${escapeHtml(cat.name)}</h3>
          <span>${escapeHtml(cat.subtitle)}</span>
        </a>`,
      )
      .join('');
  }

  // Featured Header
  setVisible(root, '#cms-section-featured_section', cms.featured_section.is_visible);
  setText(root, '#cms-featured-title', cms.featured_section.content.title);
  setText(root, '#cms-featured-subtitle', cms.featured_section.content.subtitle);
  setText(root, '#cms-featured-cta', cms.featured_section.content.cta_label);

  // Brand Discovery
  setVisible(root, '#cms-section-brand_discovery', cms.brand_discovery.is_visible);
  setText(root, '#cms-discovery-title', cms.brand_discovery.content.title);
  setText(root, '#cms-discovery-description', cms.brand_discovery.content.description);
  setText(root, '#cms-discovery-primary-cta', cms.brand_discovery.content.primary_cta_label);
  setText(root, '#cms-discovery-secondary-cta', cms.brand_discovery.content.secondary_cta_label);

  // About Story
  setVisible(root, '#about', cms.about_story.is_visible);
  setText(root, '#cms-about-title', cms.about_story.content.title);
  setText(root, '#cms-about-description', cms.about_story.content.description);
  setText(root, '#cms-about-mission-title', cms.about_story.content.mission_title);
  setText(root, '#cms-about-mission-text', cms.about_story.content.mission_text);
  setText(root, '#cms-about-vision-title', cms.about_story.content.vision_title);
  setText(root, '#cms-about-vision-text', cms.about_story.content.vision_text);

  // Footer
  setText(root, '#cms-footer-brand-desc', cms.footer_contact.content.brand_description);
  setText(root, '#cms-footer-email', cms.footer_contact.content.email);
  setText(root, '#cms-footer-mobile', cms.footer_contact.content.mobile);
  setText(root, '#cms-footer-telephone', cms.footer_contact.content.telephone);
  setText(root, '#cms-footer-hours', cms.footer_contact.content.hours);
  setText(root, '#cms-footer-copyright', cms.footer_contact.content.copyright);
}

async function renderFeaturedProducts(): Promise<void> {
  const grid = document.getElementById('landing-featured-grid');
  if (!grid) return;

  const { data, error } = await supabase
    .from('products')
    .select('*')
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(8);

  if (error || !data || data.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <h3>Catalog loading or empty</h3>
        <p>Visit the <a href="/app/store.html" class="link-btn">Storefront</a> to browse available products.</p>
      </div>
    `;
    return;
  }

  const products = data as Product[];
  grid.innerHTML = products
    .map(
      (p) => `
      <article class="product-card">
        <div class="product-image-wrap">
          <img src="${escapeHtml(p.image_url || 'https://images.unsplash.com/photo-1511707171634-5f897ff02560?auto=format&fit=crop&w=600&q=80')}" alt="${escapeHtml(p.name)}" loading="lazy" />
          ${p.badge ? `<span class="product-badge ${p.badge.toLowerCase().includes('sale') || p.badge.toLowerCase().includes('deal') ? 'is-sale' : ''}">${escapeHtml(p.badge)}</span>` : ''}
        </div>
        <div class="product-body">
          <span class="product-category">${escapeHtml(p.category)}</span>
          <h3 class="product-title">${escapeHtml(p.name)}</h3>
          <p class="product-desc">${escapeHtml(p.description)}</p>
          <div class="product-price-row">
            <span class="product-price">${formatPeso(Number(p.price))}</span>
            ${p.original_price ? `<span class="product-original-price">${formatPeso(Number(p.original_price))}</span>` : ''}
          </div>
          <div class="product-card-actions">
            <button type="button" class="btn btn-sm" data-quick-add="${escapeHtml(p.id)}" ${p.stock < 1 ? 'disabled' : ''}>
              ${p.stock < 1 ? 'Out of Stock' : 'Add to Cart'}
            </button>
            <a href="/app/store.html?category=${encodeURIComponent(p.category)}" class="btn btn-secondary btn-sm">View Store</a>
          </div>
        </div>
      </article>
    `,
    )
    .join('');

  grid.querySelectorAll<HTMLButtonElement>('[data-quick-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-quick-add');
      const product = products.find((item) => item.id === id);
      if (!product) return;
      addToCart({
        productId: product.id,
        slug: product.slug,
        name: product.name,
        price: Number(product.price),
        image_url: product.image_url,
        quantity: 1,
        stock: product.stock,
      });
      showToast(`Added ${product.name} to cart.`, 'success');
    });
  });
}

async function initLandingPage(): Promise<void> {
  if (!document.getElementById('landing-page-root')) {
    return;
  }

  await initSharedLayout();

  const isPreview = new URLSearchParams(window.location.search).get('preview') === '1';
  if (isPreview) {
    window.addEventListener('message', (event) => {
      if (event.origin === window.location.origin && event.data?.type === 'cms-preview') {
        applyCmsBlocksToDocument(document, event.data.payload as CmsBlockMap);
      }
    });
  } else {
    const { data } = await supabase
      .from('site_content')
      .select('*')
      .order('sort_order', { ascending: true });

    const cms = mergeCmsBlocks((data as SiteContentBlock[] | null) ?? []);
    applyCmsBlocksToDocument(document, cms);
  }

  await renderFeaturedProducts();
}

void initLandingPage();
