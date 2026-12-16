import {
  supabase,
  getAccessToken,
  getCachedProfileSync,
  setCachedProfile,
  uploadSiteAsset,
  saveUserAvatar,
  formatProductCode,
  formatCustomerCode,
  formatPaymentCode,
  formatPeso,
  getProductTotalStock,
  parsePositiveIntLimit,
  escapeHtml,
  showToast,
  type ProductRow,
  type OrderRow,
  type LandingContentRow,
  type LandingContentMap,
  type HeroFeaturedItem,
  type ProductOptionsConfig,
  type ProductOptionGroup,
  type ProductOptionValue,
  type ProductVariantCombination,
  type Profile,
  type AdminUserSummary,
  type ContactMessageRow,
  type ContactMessageStatus,
} from '../src/supabase';
import { initMobileRedirect, requireAdmin, signOutUser, getAuthPageUrl, isMobilePath } from '../src/auth';
import { initPageCacheRouter, getPageShell, type PageActivationContext } from '../src/page-cache';
import { parseHeroFeaturedItems, parseHeroCarouselInterval, parseCmsFieldStyle, applyElementTextStyle } from '../src/cms';
import { CACHE_KEYS, getCached, setCached, invalidateCache, initLinkPrefetch } from '../src/cache';
import { openAvatarCropModal } from '../src/avatar-editor';
import { stripLightBackground } from '../src/image-bg';

let currentAdminProfile: Profile | null = null;
let adminProducts: ProductRow[] = [];
let adminOrders: OrderRow[] = [];
let adminUsers: AdminUserSummary[] = [];
let cmsRows: LandingContentRow[] = [];
let activeOrderStage = 'all';
let activeLedgerMethod = 'all';
let activeLedgerStatus = 'all';
let activeLedgerDateFrom = '';
let activeLedgerDateTo = '';
let activeProductQuery = '';
let activeProductCategory = 'all';
let activeProductStockFilter = 'all';
let activeProductSort = 'id-asc';
let activeUserQuery = '';
let activeUserRoleFilter = 'all';
let adminSupportMessages: ContactMessageRow[] = [];
let activeSupportQuery = '';
let activeSupportStatusFilter = 'all';

type CmsPageKey = 'home' | 'products' | 'about' | 'contact' | 'auth';

const CMS_BG_PAGE_META: Array<{ key: CmsPageKey; section: string; label: string }> = [
  { key: 'home', section: 'home_bg', label: 'Home' },
  { key: 'products', section: 'products_bg', label: 'Products' },
  { key: 'about', section: 'about_bg', label: 'About Us' },
  { key: 'contact', section: 'contact_bg', label: 'Contact Us' },
  { key: 'auth', section: 'auth_bg', label: 'Sign/Sign out' },
];

interface DefaultCmsField {
  key: string;
  section: string;
  label: string;
  content_type: 'text' | 'textarea' | 'image' | 'json';
  value: string;
}

const CMS_SECTION_LABELS: Record<string, string> = {
  home_bg: 'Page Background Picture',
  products_bg: 'Page Background Picture',
  about_bg: 'Page Background Picture',
  contact_bg: 'Page Background Picture',
  auth_bg: 'Page Background Picture',
  announcement: 'Announcement Bar',
  hero: 'Hero Banner Copy & Buttons',
  hero_card: 'Hero Featured Product Card',
  featured: 'Best Sellers Heading',
  discovery: 'Brand Discovery & About CTA',
  footer: 'Footer Copy',
  products_header: 'Products Catalog Header',
  about_hero: 'About Hero Introduction',
  about_mv: 'Mission & Vision Cards',
  about_stats: 'Store Impact & Milestones',
  about_why: 'Why Shop With SHOPYEAH',
  about_cta: 'About Page Call-to-Action',
  contact_header: 'Contact Page Header',
  contact_channels: 'Contact Channels & Operating Hours',
  contact_form: 'Contact Form Heading & Copy',
  auth_copy: 'Sign/Sign out Page Copy',
};

const SECTION_PAGE_MAP: Record<string, CmsPageKey> = {
  home_bg: 'home',
  announcement: 'home',
  hero: 'home',
  hero_card: 'home',
  featured: 'home',
  discovery: 'home',
  footer: 'home',
  products_bg: 'products',
  products_header: 'products',
  about_bg: 'about',
  about_hero: 'about',
  about_mv: 'about',
  about_stats: 'about',
  about_why: 'about',
  about_cta: 'about',
  contact_bg: 'contact',
  contact_header: 'contact',
  contact_channels: 'contact',
  contact_form: 'contact',
  auth_bg: 'auth',
  auth_copy: 'auth',
};

const DEFAULT_CMS_FIELDS: DefaultCmsField[] = [
  { key: 'promo_text', section: 'announcement', label: 'Announcement Bar Text', content_type: 'text', value: 'Flash Sale! Free nationwide shipping on orders over ₱1,500 | Use code SHOPYEAH100 for ₱100 OFF' },
  { key: 'promo_speed', section: 'announcement', label: 'Announcement Carousel Speed (seconds, lower = faster)', content_type: 'text', value: '18' },
  { key: 'hero_title', section: 'hero', label: 'Hero Heading', content_type: 'text', value: 'Upgrade Your Tech Life with SHOPYEAH' },
  { key: 'hero_subtitle', section: 'hero', label: 'Hero Description', content_type: 'textarea', value: 'Discover famous gadgets in the Philippines—from Apple, Samsung, Xiaomi, and ASUS to Sony, Nintendo, and Logitech—at genuine prices with nationwide warranty.' },
  { key: 'hero_cta_primary', section: 'hero', label: 'Primary Hero Button', content_type: 'text', value: 'Shop Famous Gadgets' },
  { key: 'hero_cta_secondary', section: 'hero', label: 'Secondary Hero Button', content_type: 'text', value: 'Explore Categories' },
  { key: 'hero_badge_label', section: 'hero_card', label: 'Featured Card Label', content_type: 'text', value: 'PH Best Seller' },
  { key: 'hero_card_title', section: 'hero_card', label: 'Featured Card Title', content_type: 'text', value: 'iPhone 15 Pro Max' },
  { key: 'hero_card_price', section: 'hero_card', label: 'Featured Card Price', content_type: 'text', value: '₱74,990' },
  { key: 'hero_product_id', section: 'hero_card', label: 'Featured Product (P-XXXX)', content_type: 'text', value: '1' },
  {
    key: 'hero_featured_items',
    section: 'hero_card',
    label: 'Hero Featured Products',
    content_type: 'json',
    value: '[{"id":"slide-1","product_id":"1","badge_label":"PH Best Seller","title":"iPhone 15 Pro Max","price":"₱74,990"}]',
  },
  { key: 'hero_carousel_interval', section: 'hero_card', label: 'Hero Auto-Swipe Interval (seconds)', content_type: 'text', value: '5' },
  { key: 'featured_heading', section: 'featured', label: 'Best Sellers Section Heading', content_type: 'text', value: 'PH Best Sellers & Flash Deals' },
  { key: 'featured_subheading', section: 'featured', label: 'Best Sellers Section Subtitle', content_type: 'text', value: 'Top-rated items loved by thousands of Filipino gadget enthusiasts.' },
  { key: 'discovery_title', section: 'discovery', label: 'Bottom CTA Heading', content_type: 'text', value: 'Looking for a Specific Brand or Gadget?' },
  { key: 'about_blurb', section: 'discovery', label: 'Bottom CTA / About Blurb', content_type: 'textarea', value: 'Looking for the latest iPhone, Samsung flagship, or Nintendo Switch console? Our customer care specialists are happy to help!' },
  { key: 'footer_text', section: 'footer', label: 'Footer Store Description', content_type: 'textarea', value: 'Your premier online gadget and electronics storefront in the Philippines. Providing authentic smartphones, laptops, audio gear, and gaming tech with dependable nationwide support.' },
  { key: 'about_hero_tag', section: 'about_hero', label: 'About Hero Tag', content_type: 'text', value: 'The SHOPYEAH Story' },
  { key: 'about_hero_title', section: 'about_hero', label: 'About Hero Heading', content_type: 'text', value: 'Welcome to SHOPYEAH' },
  { key: 'about_hero_description', section: 'about_hero', label: 'About Hero Description', content_type: 'textarea', value: 'Welcome to our website! We are a dedicated team committed to providing quality products and services to our customers across the Philippines. SHOPYEAH makes famous tech brands—including Apple, Samsung, Xiaomi, ASUS, Sony, and Nintendo—accessible, affordable, and dependable for every Filipino.' },
  { key: 'about_mission_title', section: 'about_mv', label: 'Mission Card Title', content_type: 'text', value: 'Our Mission' },
  { key: 'about_mission_text', section: 'about_mv', label: 'Mission Description', content_type: 'textarea', value: 'To provide excellent service and satisfy our customers. We achieve this by sourcing rigorously tested, genuine electronics, providing transparent pricing with zero surprise markups, and delivering prompt, attentive after-sales support.' },
  { key: 'about_vision_title', section: 'about_mv', label: 'Vision Card Title', content_type: 'text', value: 'Our Vision' },
  { key: 'about_vision_text', section: 'about_mv', label: 'Vision Description', content_type: 'textarea', value: 'To become a trusted and successful organization. We envision SHOPYEAH as the go-to online destination where tech enthusiasts, students, work-from-home professionals, and modern households discover lifestyle tech with absolute peace of mind.' },
  { key: 'about_stat_1_value', section: 'about_stats', label: 'Stat 1 Value', content_type: 'text', value: '25,000+' },
  { key: 'about_stat_1_label', section: 'about_stats', label: 'Stat 1 Label', content_type: 'text', value: 'Happy Filipino Shoppers' },
  { key: 'about_stat_2_value', section: 'about_stats', label: 'Stat 2 Value', content_type: 'text', value: '100%' },
  { key: 'about_stat_2_label', section: 'about_stats', label: 'Stat 2 Label', content_type: 'text', value: 'Authentic Quality Gear' },
  { key: 'about_stat_3_value', section: 'about_stats', label: 'Stat 3 Value', content_type: 'text', value: '99.4%' },
  { key: 'about_stat_3_label', section: 'about_stats', label: 'Stat 3 Label', content_type: 'text', value: 'On-Time Nationwide Dispatch' },
  { key: 'about_stat_4_value', section: 'about_stats', label: 'Stat 4 Value', content_type: 'text', value: '4.8 / 5.0' },
  { key: 'about_stat_4_label', section: 'about_stats', label: 'Stat 4 Label', content_type: 'text', value: 'Average Customer Satisfaction' },
  { key: 'about_why_title', section: 'about_why', label: 'Why Shop Section Title', content_type: 'text', value: 'Why Shop With SHOPYEAH?' },
  { key: 'about_why_subtitle', section: 'about_why', label: 'Why Shop Section Subtitle', content_type: 'text', value: 'The four cornerstones behind our trusted e-commerce service.' },
  { key: 'about_why_1_title', section: 'about_why', label: 'Cornerstone 1 Title', content_type: 'text', value: 'Curated Selection' },
  { key: 'about_why_1_desc', section: 'about_why', label: 'Cornerstone 1 Description', content_type: 'textarea', value: 'Every product is handpicked and verified for authentic serial numbers, battery safety, and durability.' },
  { key: 'about_why_2_title', section: 'about_why', label: 'Cornerstone 2 Title', content_type: 'text', value: 'Pocket-Friendly Prices' },
  { key: 'about_why_2_desc', section: 'about_why', label: 'Cornerstone 2 Description', content_type: 'textarea', value: 'Competitive Philippine Peso pricing without middlemen markups or hidden service fees.' },
  { key: 'about_why_3_title', section: 'about_why', label: 'Cornerstone 3 Title', content_type: 'text', value: 'Nationwide Express Delivery' },
  { key: 'about_why_3_desc', section: 'about_why', label: 'Cornerstone 3 Description', content_type: 'textarea', value: 'Partnered with trusted couriers for dependable door-to-door delivery with live tracking.' },
  { key: 'about_why_4_title', section: 'about_why', label: 'Cornerstone 4 Title', content_type: 'text', value: 'Worry-Free After-Sales' },
  { key: 'about_why_4_desc', section: 'about_why', label: 'Cornerstone 4 Description', content_type: 'textarea', value: '7-day replacement warranty on manufacturing defects with responsive customer care.' },
  { key: 'about_cta_title', section: 'about_cta', label: 'About CTA Heading', content_type: 'text', value: 'Ready to Upgrade Your Daily Tech?' },
  { key: 'about_cta_desc', section: 'about_cta', label: 'About CTA Description', content_type: 'textarea', value: 'Browse through all 25 top-rated smartphones, laptops, headphones, and gaming consoles today.' },
  { key: 'about_cta_btn', section: 'about_cta', label: 'About CTA Button Label', content_type: 'text', value: 'Explore Products Catalog' },
  { key: 'contact_page_title', section: 'contact_header', label: 'Contact Page Heading', content_type: 'text', value: 'Contact Customer Care' },
  { key: 'contact_page_subtitle', section: 'contact_header', label: 'Contact Page Subtitle', content_type: 'textarea', value: 'Have questions about your order, gadget warranties, or product compatibility? We\'re here to help you every step of the way.' },
  { key: 'contact_email_title', section: 'contact_channels', label: 'Email Card Title', content_type: 'text', value: 'Customer Support Email' },
  { key: 'contact_email_desc', section: 'contact_channels', label: 'Email Card Description', content_type: 'text', value: 'For order queries, tracking, or support:' },
  { key: 'contact_email', section: 'contact_channels', label: 'Support Email Address', content_type: 'text', value: 'shopyeah@gmail.com' },
  { key: 'contact_mobile_title', section: 'contact_channels', label: 'Mobile Card Title', content_type: 'text', value: 'Mobile Contact Number' },
  { key: 'contact_mobile_desc', section: 'contact_channels', label: 'Mobile Card Description', content_type: 'text', value: 'Call or SMS for immediate inquiries:' },
  { key: 'contact_mobile', section: 'contact_channels', label: 'Mobile Contact Number', content_type: 'text', value: '09123456789' },
  { key: 'contact_telephone_title', section: 'contact_channels', label: 'Telephone Card Title', content_type: 'text', value: 'Telephone Landline' },
  { key: 'contact_telephone_desc', section: 'contact_channels', label: 'Telephone Card Description', content_type: 'text', value: 'Customer hotline:' },
  { key: 'contact_telephone', section: 'contact_channels', label: 'Telephone Number', content_type: 'text', value: '+2123456' },
  { key: 'contact_hours_title', section: 'contact_channels', label: 'Operating Hours Title', content_type: 'text', value: 'Operating Hours & Dispatch' },
  { key: 'contact_hours', section: 'contact_channels', label: 'Operating Hours Schedule', content_type: 'text', value: 'Monday to Saturday: 9:00 AM – 6:00 PM PHT' },
  { key: 'contact_hours_note', section: 'contact_channels', label: 'Operating Hours Note', content_type: 'textarea', value: 'Orders placed on Sundays are processed early Monday morning.' },
  { key: 'contact_form_title', section: 'contact_form', label: 'Contact Form Heading', content_type: 'text', value: 'Send Us a Message' },
  { key: 'contact_form_subtitle', section: 'contact_form', label: 'Contact Form Subtitle', content_type: 'textarea', value: 'Fill out the form below and our dedicated support team will reach back out within 24 hours.' },
  { key: 'products_page_title', section: 'products_header', label: 'Products Page Heading', content_type: 'text', value: 'Famous Gadgets in the Philippines' },
  { key: 'products_page_subtitle', section: 'products_header', label: 'Products Page Subtitle', content_type: 'textarea', value: 'Explore top gadgets across smartphones, laptops, audio, tablets, wearables, accessories, and gaming with official warranty and nationwide delivery.' },
  { key: 'auth_aside_kicker', section: 'auth_copy', label: 'Left Banner Kicker', content_type: 'text', value: 'SHOPYEAH account' },
  { key: 'auth_aside_title', section: 'auth_copy', label: 'Left Banner Heading', content_type: 'text', value: 'Gadgets delivered nationwide, checkout in seconds.' },
  { key: 'auth_benefit_1', section: 'auth_copy', label: 'Benefit Bullet 1', content_type: 'text', value: 'Your name and mobile number are filled in at checkout' },
  { key: 'auth_benefit_2', section: 'auth_copy', label: 'Benefit Bullet 2', content_type: 'text', value: 'Pay by Cash on Delivery, GCash, Maya or card' },
  { key: 'auth_benefit_3', section: 'auth_copy', label: 'Benefit Bullet 3', content_type: 'text', value: 'Free shipping on orders over ₱1,500' },
  { key: 'auth_login_title', section: 'auth_copy', label: 'Sign In Heading', content_type: 'text', value: 'Welcome back' },
  { key: 'auth_login_subtitle', section: 'auth_copy', label: 'Sign In Subtitle', content_type: 'textarea', value: 'Sign in to check out faster and keep track of your orders.' },
  { key: 'auth_register_title', section: 'auth_copy', label: 'Create Account Heading', content_type: 'text', value: 'Create your account' },
  { key: 'auth_register_subtitle', section: 'auth_copy', label: 'Create Account Subtitle', content_type: 'textarea', value: 'Register in seconds—no email confirmation required.' },
  ...CMS_BG_PAGE_META.flatMap((pg): DefaultCmsField[] => [
    { key: `bg_image_${pg.key}`, section: pg.section, label: `${pg.label} Background Photo`, content_type: 'image', value: '' },
    { key: `bg_pos_${pg.key}`, section: pg.section, label: `${pg.label} Background Position`, content_type: 'text', value: '50% 50%' },
    { key: `bg_zoom_${pg.key}`, section: pg.section, label: `${pg.label} Background Zoom`, content_type: 'text', value: '1' },
    { key: `bg_opacity_${pg.key}`, section: pg.section, label: `${pg.label} Background Opacity`, content_type: 'text', value: '1' },
  ]),
  { key: 'hero_bg_image', section: 'hero', label: 'Hero Banner Background Photo', content_type: 'image', value: '' },
  { key: 'hero_bg_pos', section: 'hero', label: 'Hero Banner Background Position', content_type: 'text', value: '50% 50%' },
  { key: 'hero_bg_zoom', section: 'hero', label: 'Hero Banner Background Zoom', content_type: 'text', value: '1' },
  { key: 'hero_bg_opacity', section: 'hero', label: 'Hero Banner Background Opacity', content_type: 'text', value: '1' },
  { key: 'auth_aside_bg_image', section: 'auth_copy', label: 'Sign/Sign out Banner Background Photo', content_type: 'image', value: '' },
  { key: 'auth_aside_bg_pos', section: 'auth_copy', label: 'Sign/Sign out Banner Background Position', content_type: 'text', value: '50% 50%' },
  { key: 'auth_aside_bg_zoom', section: 'auth_copy', label: 'Sign/Sign out Banner Background Zoom', content_type: 'text', value: '1' },
  { key: 'auth_aside_bg_opacity', section: 'auth_copy', label: 'Sign/Sign out Banner Background Opacity', content_type: 'text', value: '1' },
];

function renderAdminIdentity(profile: Profile): void {
  const nameEl = document.getElementById('admin-sidebar-name');
  const emailEl = document.getElementById('admin-sidebar-email');
  const avatarEl = document.getElementById('admin-sidebar-avatar');
  const display = profile.full_name || profile.email.split('@')[0];
  const initials = display
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (nameEl) nameEl.textContent = display;
  if (emailEl) emailEl.textContent = profile.email;
  if (avatarEl) {
    avatarEl.innerHTML = profile.avatar_url
      ? `<img src="${escapeHtml(profile.avatar_url)}" alt="${escapeHtml(display)}">`
      : escapeHtml(initials || 'AD');
  }
}

/* ==========================================================================
   Admin Dashboard: Overview Stats, Products CRUD & Orders Management
   ========================================================================== */

interface AdminDashboardCache {
  products: ProductRow[];
  orders: OrderRow[];
  stats: { totalProducts: number; totalOrders: number; paidRevenue: number; pendingOrders: number };
}

let activeDashboardFetch: Promise<void> | null = null;
let lastDashboardFetchAt = 0;

function computeAdminStatsFromMemory() {
  const paidRevenue = adminOrders
    .filter((o) => o.order_status !== 'cancelled' && (o.payment_status === 'paid' || o.order_status === 'delivered'))
    .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  return {
    totalProducts: adminProducts.length,
    totalOrders: adminOrders.length,
    paidRevenue,
    pendingOrders: adminOrders.filter((o) => o.order_status === 'processing').length,
  };
}

function renderAllDashboardViews(stats: {
  totalProducts: number;
  totalOrders: number;
  paidRevenue: number;
  pendingOrders: number;
}): void {
  updateStatsUI(stats);
  renderDashboardAnalytics();
  renderProductsList();
  renderOrdersList();
  renderLedgerList();
}

async function loadDashboardData(forceRefresh = false): Promise<void> {
  if (!forceRefresh) {
    const cached = getCached<AdminDashboardCache>(CACHE_KEYS.ADMIN_DASHBOARD, 2 * 60 * 1000, 'session');
    if (cached) {
      adminProducts = cached.products || [];
      adminOrders = cached.orders || [];
      renderAllDashboardViews(cached.stats);
    }
    if (adminProducts.length > 0 && Date.now() - lastDashboardFetchAt < 20_000) {
      renderAllDashboardViews(computeAdminStatsFromMemory());
      return;
    }
  }

  if (activeDashboardFetch && !forceRefresh) {
    return activeDashboardFetch;
  }

  const runFetch = async () => {
    const token = await getAccessToken();

    const [productsRes, apiRes] = await Promise.all([
      supabase.from('products').select('*').order('id', { ascending: true }),
      token
        ? fetch('/api/admin-actions', { headers: { Authorization: `Bearer ${token}` } }).catch(() => null)
        : Promise.resolve(null),
    ]);

    adminProducts = (productsRes.data || []) as ProductRow[];
    let stats = {
      totalProducts: adminProducts.length,
      totalOrders: 0,
      paidRevenue: 0,
      pendingOrders: 0,
    };

    if (apiRes && apiRes.ok) {
      const json = (await apiRes.json()) as {
        stats: { totalProducts: number; totalOrders: number; paidRevenue: number; pendingOrders: number };
        orders: OrderRow[];
      };
      adminOrders = json.orders || [];
      stats = json.stats;
    } else {
      const { data: ordersData } = await supabase
        .from('orders')
        .select('*, order_items(*)')
        .order('created_at', { ascending: false });
      adminOrders = (ordersData || []) as OrderRow[];
      stats = computeAdminStatsFromMemory();
    }

    lastDashboardFetchAt = Date.now();
    setCached(CACHE_KEYS.ADMIN_DASHBOARD, { products: adminProducts, orders: adminOrders, stats }, 'session');
    renderAllDashboardViews(stats);
  };

  const promise = runFetch().finally(() => {
    if (activeDashboardFetch === promise) {
      activeDashboardFetch = null;
    }
  });
  activeDashboardFetch = promise;
  return promise;
}

function renderDashboardAnalytics(): void {
  const stagesEl = document.getElementById('dash-order-stages');
  const paymentEl = document.getElementById('dash-payment-split');
  const stockEl = document.getElementById('dash-stock-health');
  if (!stagesEl && !paymentEl && !stockEl) return;

  const totalOrders = adminOrders.length;

  if (stagesEl) {
    const stageRows = [
      { label: 'Processing', count: adminOrders.filter((o) => o.order_status === 'processing').length, tone: 'amber' },
      { label: 'Shipped', count: adminOrders.filter((o) => o.order_status === 'shipped').length, tone: 'blue' },
      { label: 'Delivered', count: adminOrders.filter((o) => o.order_status === 'delivered').length, tone: 'green' },
      { label: 'Cancelled', count: adminOrders.filter((o) => o.order_status === 'cancelled').length, tone: 'slate' },
    ];
    stagesEl.innerHTML =
      totalOrders === 0
        ? `<p class="admin-analytics-empty">No orders recorded yet.</p>`
        : stageRows
            .map((row) => {
              const pct = Math.round((row.count / totalOrders) * 100);
              return `
                <div class="admin-metric-row">
                  <div class="admin-metric-head">
                    <span>${escapeHtml(row.label)}</span>
                    <strong>${row.count} <span class="admin-metric-pct">(${pct}%)</span></strong>
                  </div>
                  <div class="admin-metric-track">
                    <div class="admin-metric-fill is-${row.tone}" style="width:${pct}%"></div>
                  </div>
                </div>`;
            })
            .join('');
  }

  if (paymentEl) {
    const nonCancelled = adminOrders.filter((o) => o.order_status !== 'cancelled');
    const onlineOrders = nonCancelled.filter((o) => (o.payment_method || '').toLowerCase() !== 'cod');
    const codOrders = nonCancelled.filter((o) => (o.payment_method || '').toLowerCase() === 'cod');
    const onlineRev = onlineOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const codRev = codOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const totalActive = nonCancelled.length || 1;
    const onlinePct = Math.round((onlineOrders.length / totalActive) * 100);
    const codPct = Math.round((codOrders.length / totalActive) * 100);

    paymentEl.innerHTML =
      nonCancelled.length === 0
        ? `<p class="admin-analytics-empty">No active payments yet.</p>`
        : `
          <div class="admin-metric-row">
            <div class="admin-metric-head">
              <span>Online Payment (PayMongo)</span>
              <strong>${onlineOrders.length} (${onlinePct}%)</strong>
            </div>
            <div class="admin-metric-track">
              <div class="admin-metric-fill is-blue" style="width:${onlinePct}%"></div>
            </div>
            <div class="admin-metric-sub">Volume: ${formatPeso(onlineRev)}</div>
          </div>
          <div class="admin-metric-row">
            <div class="admin-metric-head">
              <span>Cash on Delivery (COD)</span>
              <strong>${codOrders.length} (${codPct}%)</strong>
            </div>
            <div class="admin-metric-track">
              <div class="admin-metric-fill is-green" style="width:${codPct}%"></div>
            </div>
            <div class="admin-metric-sub">Volume: ${formatPeso(codRev)}</div>
          </div>
        `;
  }

  if (stockEl) {
    const totalProds = adminProducts.length;
    const lowStock = adminProducts.filter((p) => {
      const s = getProductTotalStock(p);
      return s > 0 && s <= 5;
    }).length;
    const outOfStock = adminProducts.filter((p) => getProductTotalStock(p) <= 0).length;
    const inStock = Math.max(0, totalProds - lowStock - outOfStock);

    const catCounts = new Map<string, number>();
    for (const p of adminProducts) {
      const cat = (p.category || 'Uncategorized').trim();
      catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
    }
    const topCats = Array.from(catCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);

    stockEl.innerHTML =
      totalProds === 0
        ? `<p class="admin-analytics-empty">No products in catalog.</p>`
        : `
          <div class="admin-health-pills">
            <span class="admin-health-pill is-ok">${inStock} Healthy</span>
            <span class="admin-health-pill is-warn">${lowStock} Low (&le;5)</span>
            <span class="admin-health-pill is-danger">${outOfStock} Out</span>
          </div>
          <div class="admin-cat-bars">
            ${topCats
              .map(([cat, count]) => {
                const pct = Math.round((count / totalProds) * 100);
                return `
                  <div class="admin-metric-row">
                    <div class="admin-metric-head">
                      <span>${escapeHtml(cat)}</span>
                      <strong>${count}</strong>
                    </div>
                    <div class="admin-metric-track">
                      <div class="admin-metric-fill is-indigo" style="width:${pct}%"></div>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        `;
  }
}

function updateStatsUI(stats: {
  totalProducts: number;
  totalOrders: number;
  paidRevenue: number;
  pendingOrders: number;
}): void {
  const setText = (id: string, text: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('stat-total-products', String(stats.totalProducts));
  setText('stat-total-orders', String(stats.totalOrders));
  setText('stat-paid-revenue', formatPeso(stats.paidRevenue));
  setText('stat-pending-orders', String(stats.pendingOrders));
}

function renderProductsList(query = activeProductQuery): void {
  activeProductQuery = query;
  const tbody = document.getElementById('admin-products-tbody');
  const mobileList = document.getElementById('admin-products-cards');
  const q = query.trim().toLowerCase();

  let filtered = adminProducts.filter((p) => {
    if (q) {
      const matchQuery =
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        formatProductCode(p.id, p.product_code).toLowerCase().includes(q) ||
        String(p.id) === q;
      if (!matchQuery) return false;
    }
    if (activeProductCategory !== 'all' && p.category.toLowerCase() !== activeProductCategory.toLowerCase()) {
      return false;
    }
    const stock = getProductTotalStock(p);
    if (activeProductStockFilter === 'in' && stock <= 5) return false;
    if (activeProductStockFilter === 'low' && (stock <= 0 || stock > 5)) return false;
    if (activeProductStockFilter === 'out' && stock > 0) return false;
    return true;
  });

  if (activeProductSort === 'name-az') {
    filtered = [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  } else if (activeProductSort === 'price-asc') {
    filtered = [...filtered].sort((a, b) => Number(a.price) - Number(b.price));
  } else if (activeProductSort === 'price-desc') {
    filtered = [...filtered].sort((a, b) => Number(b.price) - Number(a.price));
  } else if (activeProductSort === 'stock-asc') {
    filtered = [...filtered].sort((a, b) => getProductTotalStock(a) - getProductTotalStock(b));
  }

  const filterBadge = document.getElementById('admin-product-filter-badge');
  const activeFilterCount =
    (activeProductCategory !== 'all' ? 1 : 0) +
    (activeProductStockFilter !== 'all' ? 1 : 0) +
    (activeProductSort !== 'id-asc' ? 1 : 0);
  if (filterBadge) {
    filterBadge.textContent = String(activeFilterCount);
    filterBadge.hidden = activeFilterCount === 0;
  }

  if (tbody) {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--color-text-muted);padding:2rem;">No products found.</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map(
          (p) => `
          <tr>
            <td>${
              p.image_url
                ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="admin-thumb" style="object-position:${escapeHtml(p.metadata?.image_position || '50% 50%')};transform:scale(${Number(p.metadata?.image_zoom) || 1});" />`
                : `<div class="admin-thumb admin-thumb-placeholder" aria-label="No image"></div>`
            }</td>
            <td>
              <strong>${escapeHtml(p.name)}</strong>
              <div style="font-size:0.75rem;color:var(--color-text-muted);font-family:monospace;">${escapeHtml(formatProductCode(p.id, p.product_code))}${p.metadata?.badge ? ` • ${escapeHtml(p.metadata.badge)}` : ''}</div>
            </td>
            <td>${escapeHtml(p.category)}</td>
            <td><strong>${formatPeso(p.price)}</strong></td>
            <td>
              <div>${getProductTotalStock(p)}</div>
              ${
                p.metadata?.max_cart_qty || p.metadata?.max_buy_qty
                  ? `<div style="font-size:0.72rem;color:var(--color-text-muted);">${[
                      p.metadata?.max_cart_qty ? `Cart max ${p.metadata.max_cart_qty}` : '',
                      p.metadata?.max_buy_qty ? `Buy max ${p.metadata.max_buy_qty}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}</div>`
                  : ''
              }
            </td>
            <td>
              <div class="admin-row-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-product="${p.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger-outline" data-delete-product="${p.id}">Delete</button>
              </div>
            </td>
          </tr>`
        )
        .join('');
    }
  }

  if (mobileList) {
    if (!filtered.length) {
      mobileList.innerHTML = `<p style="text-align:center;color:var(--color-text-muted);padding:1.5rem;">No products found.</p>`;
    } else {
      mobileList.innerHTML = filtered
        .map(
          (p) => `
          <article class="admin-mobile-card">
            <div class="admin-mobile-card-top">
              ${
                p.image_url
                  ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="admin-thumb" style="object-position:${escapeHtml(p.metadata?.image_position || '50% 50%')};transform:scale(${Number(p.metadata?.image_zoom) || 1});" />`
                  : `<div class="admin-thumb admin-thumb-placeholder" aria-label="No image"></div>`
              }
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;font-size:0.9375rem;">${escapeHtml(p.name)}</div>
                <div style="font-size:0.78rem;color:var(--color-text-muted);"><span style="font-family:monospace;">${escapeHtml(formatProductCode(p.id, p.product_code))}</span> • ${escapeHtml(p.category)} • Stock: ${getProductTotalStock(p)}</div>
                <div style="font-weight:800;color:var(--color-primary);margin-top:0.2rem;">${formatPeso(p.price)}</div>
              </div>
            </div>
            <div class="admin-mobile-card-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-product="${p.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger-outline" data-delete-product="${p.id}">Delete</button>
            </div>
          </article>`
        )
        .join('');
    }
  }

  document.querySelectorAll<HTMLButtonElement>('[data-edit-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = parseInt(btn.getAttribute('data-edit-product') || '', 10);
      const prod = adminProducts.find((p) => p.id === id);
      if (prod) openProductModal(prod);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-delete-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = parseInt(btn.getAttribute('data-delete-product') || '', 10);
      const prod = adminProducts.find((p) => p.id === id);
      if (!prod || !window.confirm(`Delete "${prod.name}"?`)) return;
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      showToast('Product deleted', 'success');
      invalidateCache(CACHE_KEYS.PRODUCTS, 'session');
      invalidateCache(CACHE_KEYS.ADMIN_DASHBOARD, 'session');
      try { localStorage.setItem('shopyeah_products_dirty_at', String(Date.now())); } catch { /* ignore */ }
      await loadDashboardData(true);
    });
  });
}

function renderOrdersList(): void {
  const tbody = document.getElementById('admin-orders-tbody');
  const mobileList = document.getElementById('admin-orders-cards');
  if (!tbody && !mobileList) return;

  const filteredOrders =
    activeOrderStage === 'all'
      ? adminOrders
      : adminOrders.filter((o) => o.order_status === activeOrderStage);

  const statusOptions = (current: string) =>
    ['processing', 'shipped', 'delivered', 'cancelled']
      .map(
        (st) =>
          `<option value="${st}" ${st === current ? 'selected' : ''}>${st.charAt(0).toUpperCase() + st.slice(1)}</option>`
      )
      .join('');

  if (tbody) {
    if (!filteredOrders.length) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--color-text-muted);padding:2rem;">No orders match this stage.</td></tr>`;
    } else {
      tbody.innerHTML = filteredOrders
        .map((o) => {
          const itemsSummary = (o.order_items || [])
            .map((i) => `${escapeHtml(i.product_name)} ×${i.quantity}`)
            .join(', ');
          return `
            <tr>
              <td>
                <strong>${escapeHtml(o.tracking_id)}</strong>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${new Date(o.created_at).toLocaleDateString('en-PH')}</div>
              </td>
              <td>
                <div><strong>${escapeHtml(o.customer_name)}</strong></div>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(o.customer_phone)}</div>
              </td>
              <td style="max-width:260px;font-size:0.8rem;">${itemsSummary}</td>
              <td>
                <strong>${formatPeso(o.total_amount)}</strong>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(o.payment_method.toUpperCase())} (${escapeHtml(o.payment_status)})</div>
              </td>
              <td>
                <select class="form-select" data-order-status="${o.id}" style="min-width:130px;padding:0.4rem 0.6rem;">
                  ${statusOptions(o.order_status)}
                </select>
              </td>
            </tr>`;
        })
        .join('');
    }
  }

  if (mobileList) {
    if (!filteredOrders.length) {
      mobileList.innerHTML = `<p style="text-align:center;color:var(--color-text-muted);padding:1.5rem;">No orders match this stage.</p>`;
    } else {
      mobileList.innerHTML = filteredOrders
        .map(
          (o) => `
          <article class="admin-mobile-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;">
              <strong>${escapeHtml(o.tracking_id)}</strong>
              <span style="font-weight:800;color:var(--color-primary);">${formatPeso(o.total_amount)}</span>
            </div>
            <div style="font-size:0.82rem;margin-bottom:0.35rem;">${escapeHtml(o.customer_name)} • ${escapeHtml(o.payment_method.toUpperCase())} (${escapeHtml(o.payment_status)})</div>
            <div style="display:flex;gap:0.5rem;align-items:center;margin-top:0.5rem;">
              <select class="form-select" data-order-status="${o.id}" style="flex:1;padding:0.45rem 0.6rem;">
                ${statusOptions(o.order_status)}
              </select>
            </div>
          </article>`
        )
        .join('');
    }
  }

  document.querySelectorAll<HTMLSelectElement>('[data-order-status]').forEach((select) => {
    select.addEventListener('change', async () => {
      const orderId = select.getAttribute('data-order-status') || '';
      const orderStatus = select.value;
      const token = await getAccessToken();
      if (!token) return;

      const res = await fetch('/api/admin-actions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'update-order-status', orderId, orderStatus }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(err.error || 'Failed to update order status', 'error');
        return;
      }
      showToast('Order status updated!', 'success');
      invalidateCache(CACHE_KEYS.ADMIN_DASHBOARD, 'session');
      await loadDashboardData(true);
    });
  });
}

function parseManilaDateBound(dateStr: string, endOfDay: boolean): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const suffix = endOfDay ? 'T23:59:59.999+08:00' : 'T00:00:00.000+08:00';
  const ts = Date.parse(`${dateStr}${suffix}`);
  return Number.isFinite(ts) ? ts : null;
}

function renderLedgerList(): void {
  const tbody = document.getElementById('admin-ledger-tbody');
  const mobileList = document.getElementById('admin-ledger-cards');
  const confirmedEl = document.getElementById('ledger-confirmed-total');
  const pendingEl = document.getElementById('ledger-pending-total');

  const fromMs = activeLedgerDateFrom ? parseManilaDateBound(activeLedgerDateFrom, false) : null;
  const toMs = activeLedgerDateTo ? parseManilaDateBound(activeLedgerDateTo, true) : null;

  const filtered = adminOrders.filter((o) => {
    const methodMatch =
      activeLedgerMethod === 'all' ||
      (activeLedgerMethod === 'online' ? o.payment_method !== 'cod' : o.payment_method === 'cod');
    const statusMatch = activeLedgerStatus === 'all' || o.payment_status === activeLedgerStatus;
    if (!methodMatch || !statusMatch) return false;
    if (fromMs !== null || toMs !== null) {
      const createdMs = Date.parse(o.created_at);
      if (!Number.isFinite(createdMs)) return false;
      if (fromMs !== null && createdMs < fromMs) return false;
      if (toMs !== null && createdMs > toMs) return false;
    }
    return true;
  });

  const confirmedTotal = filtered
    .filter((o) => o.order_status !== 'cancelled' && (o.payment_status === 'paid' || o.order_status === 'delivered'))
    .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const pendingTotal = filtered
    .filter((o) => o.order_status !== 'cancelled' && o.payment_status !== 'paid' && o.order_status !== 'delivered')
    .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

  if (confirmedEl) confirmedEl.textContent = formatPeso(confirmedTotal);
  if (pendingEl) pendingEl.textContent = formatPeso(pendingTotal);

  if (!tbody && !mobileList) return;

  if (tbody) {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--color-text-muted);padding:2rem;">No ledger entries match these filters.</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map(
          (o) => `
          <tr>
            <td>
              <strong>${escapeHtml(formatPaymentCode(o))}</strong>
              <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(o.tracking_id)} • ${new Date(o.created_at).toLocaleDateString('en-PH')}</div>
            </td>
            <td>
              <div><strong>${escapeHtml(o.customer_name)}</strong></div>
              <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(o.customer_phone)}</div>
            </td>
            <td>${o.payment_method === 'cod' ? 'Cash on Delivery' : 'Online Payment'}</td>
            <td><span class="ledger-status-pill ledger-status-${escapeHtml(o.payment_status)}">${escapeHtml(o.payment_status)}</span></td>
            <td style="text-transform:capitalize;">${escapeHtml(o.order_status)}</td>
            <td><strong>${formatPeso(o.total_amount)}</strong></td>
            <td>
              ${
                o.paymongo_checkout_id && o.payment_status !== 'paid'
                  ? `<button type="button" class="btn btn-secondary btn-sm" data-sync-paymongo="${o.id}">Sync PayMongo</button>`
                  : `<span style="font-size:0.75rem;color:var(--color-text-muted);">${o.paymongo_checkout_id ? 'Verified' : '—'}</span>`
              }
            </td>
          </tr>`
        )
        .join('');
    }
  }

  if (mobileList) {
    if (!filtered.length) {
      mobileList.innerHTML = `<p style="text-align:center;color:var(--color-text-muted);padding:1.5rem;">No ledger entries found.</p>`;
    } else {
      mobileList.innerHTML = filtered
        .map(
          (o) => `
          <article class="admin-mobile-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.35rem;">
              <strong>${escapeHtml(formatPaymentCode(o))}</strong>
              <span style="font-weight:800;color:var(--color-primary);">${formatPeso(o.total_amount)}</span>
            </div>
            <div style="font-size:0.75rem;color:var(--color-text-muted);margin-bottom:0.2rem;">Order: ${escapeHtml(o.tracking_id)}</div>
            <div style="font-size:0.82rem;margin-bottom:0.35rem;">${escapeHtml(o.customer_name)} • ${o.payment_method === 'cod' ? 'COD' : 'Online'} • <strong>${escapeHtml(o.payment_status.toUpperCase())}</strong></div>
            ${
              o.paymongo_checkout_id && o.payment_status !== 'paid'
                ? `<button type="button" class="btn btn-secondary btn-sm btn-block" data-sync-paymongo="${o.id}">Sync PayMongo</button>`
                : ''
            }
          </article>`
        )
        .join('');
    }
  }

  document.querySelectorAll<HTMLButtonElement>('[data-sync-paymongo]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = btn.getAttribute('data-sync-paymongo') || '';
      const token = await getAccessToken();
      if (!token) return;
      btn.disabled = true;
      const res = await fetch('/api/admin-actions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'sync-paymongo', orderId }),
      });
      const json = (await res.json().catch(() => ({}))) as { isPaid?: boolean; error?: string };
      btn.disabled = false;
      if (!res.ok) {
        showToast(json.error || 'Unable to sync PayMongo', 'error');
        return;
      }
      showToast(json.isPaid ? 'PayMongo confirmed PAID!' : 'Still pending on PayMongo.', 'info');
      invalidateCache(CACHE_KEYS.ADMIN_DASHBOARD, 'session');
      await loadDashboardData(true);
    });
  });
}

function parsePosition(pos?: string): { x: number; y: number } {
  const parts = String(pos || '50% 50%')
    .trim()
    .split(/\s+/);
  const parsePct = (s?: string) => {
    const n = parseInt((s || '50').replace('%', ''), 10);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 50;
  };
  return { x: parsePct(parts[0]), y: parsePct(parts[1]) };
}

interface PhotoEditorState {
  editing: boolean;
  url: string;
  x: number;
  y: number;
  zoom: number;
  savedUrl: string;
  savedX: number;
  savedY: number;
  savedZoom: number;
}

const photoState: PhotoEditorState = {
  editing: false,
  url: '',
  x: 50,
  y: 50,
  zoom: 1,
  savedUrl: '',
  savedX: 50,
  savedY: 50,
  savedZoom: 1,
};

interface UnifiedProductState {
  activeVariantIdx: number;
  baseItem: {
    price: number;
    originalPrice?: number;
    stock: number;
    badge: string;
    image_url: string;
    description: string;
  };
  groups: ProductOptionGroup[];
  variants: ProductVariantCombination[];
}

const unifiedState: UnifiedProductState = {
  activeVariantIdx: 0,
  baseItem: { price: 0, stock: 0, badge: '', image_url: '', description: '' },
  groups: [],
  variants: [],
};

function getActiveItemTarget(): {
  price?: number;
  originalPrice?: number;
  stock?: number;
  badge?: string;
  image_url?: string;
  description?: string;
} {
  if (unifiedState.variants.length > 0) {
    const idx = Math.min(Math.max(0, unifiedState.activeVariantIdx), unifiedState.variants.length - 1);
    unifiedState.activeVariantIdx = idx;
    return unifiedState.variants[idx];
  }
  return unifiedState.baseItem;
}

function getMainProductStockTotal(): number {
  if (!unifiedState.variants.length) {
    return Math.max(0, Math.floor(Number(unifiedState.baseItem.stock || 0)));
  }
  return unifiedState.variants.reduce(
    (sum, v) => sum + Math.max(0, Math.floor(Number(v.stock ?? 0))),
    0
  );
}

function syncProductMediaPreview(): void {
  const active = getActiveItemTarget();
  const isMainItem = unifiedState.variants.length === 0 || unifiedState.activeVariantIdx === 0;
  const imgUrl = (active.image_url || '').trim();

  if (isMainItem) {
    photoState.url = imgUrl;
    if (!imgUrl) photoState.editing = false;
  } else {
    photoState.editing = false;
  }

  const box = document.getElementById('prod-image-preview');
  const zoomVal = document.getElementById('prod-zoom-val');
  const adjustBtn = document.getElementById('prod-photo-adjust-toggle') as HTMLButtonElement | null;
  const clearBtn = document.getElementById('prod-image-clear') as HTMLButtonElement | null;
  const editBar = document.getElementById('prod-photo-edit-bar');
  const hasImage = Boolean(imgUrl);

  if (zoomVal) zoomVal.textContent = `${Math.round(photoState.zoom * 100)}%`;
  if (adjustBtn) {
    adjustBtn.hidden = !hasImage || !isMainItem;
    adjustBtn.textContent = photoState.editing ? 'Done' : 'Crop / Zoom';
  }
  if (clearBtn) clearBtn.hidden = !hasImage;
  if (editBar) editBar.hidden = !photoState.editing || !hasImage || !isMainItem;

  if (!box) return;
  box.classList.toggle('is-editing', photoState.editing && hasImage && isMainItem);
  if (hasImage) {
    const posStr = isMainItem ? `${photoState.x}% ${photoState.y}%` : '50% 50%';
    const scaleStr = isMainItem ? photoState.zoom : 1;
    box.innerHTML = `<img src="${escapeHtml(imgUrl)}" alt="Product preview" draggable="false" style="width:100%;height:100%;object-fit:contain;object-position:${posStr};transform:scale(${scaleStr});pointer-events:none;" />`;
  } else {
    box.innerHTML = `<div class="media-placeholder" aria-hidden="true"></div>`;
  }
}

function commitPhotoEditorState(): void {
  const mainUrl =
    unifiedState.variants.length > 0
      ? unifiedState.variants[0].image_url || ''
      : unifiedState.baseItem.image_url || '';
  photoState.url = mainUrl;
  photoState.savedUrl = mainUrl;
  photoState.savedX = photoState.x;
  photoState.savedY = photoState.y;
  photoState.savedZoom = photoState.zoom;
  const setVal = (id: string, v: string) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = v;
  };
  setVal('prod-pos-x', String(Math.round(photoState.savedX)));
  setVal('prod-pos-y', String(Math.round(photoState.savedY)));
  setVal('prod-zoom', photoState.savedZoom.toFixed(2));
}

function syncUnifiedVariantsFromGroups(seedFromBase = false): void {
  const activeGroups = unifiedState.groups.filter(
    (g) => g.name.trim() && g.values.some((v) => v.label.trim())
  );
  if (!activeGroups.length) {
    if (unifiedState.variants.length > 0) {
      const carry = unifiedState.variants[unifiedState.activeVariantIdx] || unifiedState.variants[0];
      unifiedState.baseItem = {
        price: Number(carry.price ?? unifiedState.baseItem.price ?? 0),
        originalPrice: carry.originalPrice ?? unifiedState.baseItem.originalPrice,
        stock: getMainProductStockTotal(),
        badge: carry.badge ?? unifiedState.baseItem.badge ?? '',
        image_url: carry.image_url ?? unifiedState.baseItem.image_url ?? '',
        description: carry.description ?? unifiedState.baseItem.description ?? '',
      };
    }
    unifiedState.variants = [];
    unifiedState.activeVariantIdx = 0;
    return;
  }

  let combos: Array<Record<string, string>> = [{}];
  for (const group of activeGroups) {
    const gName = group.name.trim();
    const vals = group.values.map((v) => v.label.trim()).filter(Boolean);
    const next: Array<Record<string, string>> = [];
    for (const prefix of combos) {
      for (const label of vals) {
        next.push({ ...prefix, [gName]: label });
      }
    }
    combos = next;
  }

  const existing = unifiedState.variants || [];
  unifiedState.variants = combos.map((options, idx) => {
    const match = existing.find((c) => {
      const entries = Object.entries(options);
      return (
        entries.length === Object.keys(c.options || {}).length &&
        entries.every(([k, v]) => c.options?.[k] === v)
      );
    });
    if (match) return { ...match, options };

    // Migrate legacy option-level delta/stock/image/description when opening older DB rows
    let deltaSum = 0;
    let hasDelta = false;
    let legacyStock: number | undefined;
    let legacyImg = '';
    const legacyDescParts: string[] = [];
    for (const g of activeGroups) {
      const val = g.values.find((v) => v.label.trim() === options[g.name.trim()]);
      if (!val) continue;
      if (typeof val.delta === 'number' && Number.isFinite(val.delta) && val.delta !== 0) {
        deltaSum += val.delta;
        hasDelta = true;
      }
      if (typeof val.stock === 'number' && Number.isFinite(val.stock)) {
        legacyStock = legacyStock === undefined ? val.stock : Math.min(legacyStock, val.stock);
      }
      if (val.image_url?.trim() && (!legacyImg || g.kind === 'color')) {
        legacyImg = val.image_url.trim();
      }
      if (val.description?.trim()) {
        legacyDescParts.push(val.description.trim());
      }
    }

    const base = unifiedState.baseItem;
    const isInitialFirst = idx === 0 && (seedFromBase || existing.length === 0);
    return {
      options,
      price: hasDelta ? Math.max(0, base.price + deltaSum) : base.price,
      ...(typeof base.originalPrice === 'number'
        ? { originalPrice: hasDelta ? Math.max(0, base.originalPrice + deltaSum) : base.originalPrice }
        : {}),
      stock:
        legacyStock !== undefined
          ? Math.max(0, Math.floor(legacyStock))
          : isInitialFirst
            ? Math.max(0, Math.floor(base.stock))
            : 0,
      ...(legacyImg ? { image_url: legacyImg } : base.image_url ? { image_url: base.image_url } : {}),
      ...(legacyDescParts.length
        ? { description: legacyDescParts.join(' · ') }
        : base.description
          ? { description: base.description }
          : {}),
      ...(base.badge ? { badge: base.badge } : {}),
    };
  });

  if (unifiedState.activeVariantIdx >= unifiedState.variants.length) {
    unifiedState.activeVariantIdx = 0;
  }
}

function buildUnifiedOptionsConfig(): ProductOptionsConfig | undefined {
  const cleanGroups: ProductOptionGroup[] = unifiedState.groups
    .map((g) => {
      const name = g.name.trim();
      const values: ProductOptionValue[] = g.values
        .map((v) => {
          const label = v.label.trim();
          if (!label) return null;
          const out: ProductOptionValue = { label };
          if (g.kind === 'color' && v.hex) out.hex = v.hex;
          if (v.default) out.default = true;
          return out;
        })
        .filter((v): v is ProductOptionValue => v !== null);
      if (!name || !values.length) return null;
      return { name, kind: g.kind, values };
    })
    .filter((g): g is ProductOptionGroup => g !== null);

  if (!cleanGroups.length || !unifiedState.variants.length) return undefined;

  const cleanVariants: ProductVariantCombination[] = unifiedState.variants.map((c) => {
    const out: ProductVariantCombination = {
      options: { ...c.options },
      price: Math.max(0, Number(c.price ?? unifiedState.baseItem.price ?? 0)),
      stock: Math.max(0, Math.floor(Number(c.stock ?? 0))),
    };
    if (typeof c.originalPrice === 'number' && Number.isFinite(c.originalPrice) && c.originalPrice >= 0) {
      out.originalPrice = c.originalPrice;
    }
    if (c.image_url?.trim()) out.image_url = c.image_url.trim();
    if (c.description?.trim()) out.description = c.description.trim();
    if (c.badge?.trim()) out.badge = c.badge.trim();
    return out;
  });

  return { groups: cleanGroups, variants: cleanVariants };
}

function getColorOptionForCombo(combo?: ProductVariantCombination): { groupName: string; label: string } | null {
  if (!combo) return null;
  const colorGroup = unifiedState.groups.find((g) => g.kind === 'color');
  if (!colorGroup) return null;
  const label = combo.options?.[colorGroup.name.trim()];
  return label ? { groupName: colorGroup.name.trim(), label } : null;
}

function refreshUnifiedSummaryOnly(): void {
  const metaEl = document.getElementById('admin-ue-summary-meta');
  const totalStock = getMainProductStockTotal();
  if (metaEl) {
    if (unifiedState.variants.length) {
      const mainPrice = Number(unifiedState.variants[0].price ?? unifiedState.baseItem.price ?? 0);
      metaEl.textContent = `${unifiedState.variants.length} Variant${unifiedState.variants.length > 1 ? 's' : ''} · Total Stock: ${totalStock} · Main Price: ${formatPeso(mainPrice)}`;
    } else {
      metaEl.textContent = `Standard Listing · Stock: ${totalStock} · Price: ${formatPeso(unifiedState.baseItem.price || 0)}`;
    }
  }
  const activeTabMeta = document.querySelector<HTMLElement>(
    `.admin-ue-tab[data-v-idx="${unifiedState.activeVariantIdx}"] .admin-ue-tab-meta`
  );
  if (activeTabMeta && unifiedState.variants[unifiedState.activeVariantIdx]) {
    const v = unifiedState.variants[unifiedState.activeVariantIdx];
    activeTabMeta.textContent = `${formatPeso(Number(v.price ?? 0))} · ${Math.max(0, Math.floor(Number(v.stock ?? 0)))} pcs`;
  }
}

function renderUnifiedProductEditor(): void {
  const container = document.getElementById('prod-unified-editor');
  if (!container) return;

  const hasColorGroup = unifiedState.groups.some((g) => g.kind === 'color');
  const hasChipGroup = unifiedState.groups.some((g) => g.kind === 'chip');

  const groupsHtml = unifiedState.groups
    .map((group, gIdx) => {
      const isColor = group.kind === 'color';
      const pillsHtml = group.values
        .map((val, vIdx) => {
          const dot = isColor
            ? `<span class="admin-ue-pill-dot" style="background:${escapeHtml(val.hex || '#111827')}"></span>`
            : '';
          return `
            <span class="admin-ue-pill">
              ${dot}
              <span>${escapeHtml(val.label)}</span>
              <button type="button" class="admin-ue-pill-rm" data-ue-action="remove-val" data-g="${gIdx}" data-v="${vIdx}" aria-label="Remove ${escapeHtml(val.label)}">&times;</button>
            </span>
          `;
        })
        .join('');

      return `
        <div class="admin-ue-group-row" data-g="${gIdx}">
          <span class="admin-ue-group-name">
            ${escapeHtml(group.name)}:
            <button type="button" class="admin-ue-pill-rm" data-ue-action="remove-group" data-g="${gIdx}" title="Remove group">&times;</button>
          </span>
          ${pillsHtml}
          <span class="admin-ue-add-inline">
            <input type="text" class="form-input" placeholder="${isColor ? 'e.g. Titanium' : 'e.g. 512GB'}" data-ue-new-val="${gIdx}" />
            ${isColor ? `<input type="color" class="admin-vm-color-input" value="#1e293b" data-ue-new-hex="${gIdx}" title="Color swatch" />` : ''}
            <button type="button" class="btn btn-sm btn-outline" data-ue-action="add-val" data-g="${gIdx}">+ Add</button>
          </span>
        </div>
      `;
    })
    .join('');

  const variants = unifiedState.variants;
  const activeCombo = variants.length ? variants[unifiedState.activeVariantIdx] || variants[0] : undefined;
  const active = getActiveItemTarget();
  const isMainItem = variants.length === 0 || unifiedState.activeVariantIdx === 0;
  const activeTitle = activeCombo
    ? Object.values(activeCombo.options || {}).join(' · ')
    : 'Product Details, Media, Pricing & Stock';

  const tabsHtml =
    variants.length > 1
      ? `<div class="admin-ue-tabs" role="tablist" aria-label="Variants">
          ${variants
            .map((combo, idx) => {
              const label = Object.values(combo.options || {}).join(' · ');
              const colorMeta = getColorOptionForCombo(combo);
              const colorVal = colorMeta
                ? unifiedState.groups
                    .find((g) => g.kind === 'color')
                    ?.values.find((v) => v.label.trim() === colorMeta.label)
                : undefined;
              const dot = colorVal?.hex
                ? `<span class="admin-ue-pill-dot" style="background:${escapeHtml(colorVal.hex)}"></span>`
                : '';
              const priceText = formatPeso(Number(combo.price ?? unifiedState.baseItem.price ?? 0));
              const qtyText = `${Math.max(0, Math.floor(Number(combo.stock ?? 0)))} pcs`;
              return `
                <button type="button" class="admin-ue-tab ${idx === unifiedState.activeVariantIdx ? 'is-active' : ''}" data-ue-action="select-variant" data-v-idx="${idx}">
                  ${dot}
                  <span>${escapeHtml(label)}</span>
                  <span class="admin-ue-tab-meta">${priceText} · ${qtyText}</span>
                </button>
              `;
            })
            .join('')}
        </div>`
      : '';

  const colorTarget = getColorOptionForCombo(activeCombo);
  const copyColorBtn =
    variants.length > 1 && colorTarget && active.image_url?.trim()
      ? `<button type="button" class="btn btn-sm btn-outline" data-ue-action="apply-color-photo">Copy Photo to All ${escapeHtml(colorTarget.label)}</button>`
      : '';
  const copyDetailsBtn =
    variants.length > 1
      ? `<button type="button" class="btn btn-sm btn-outline" data-ue-action="apply-details-all">Copy Details to All</button>`
      : '';

  container.innerHTML = `
    <div class="admin-ue-bar">
      <div class="admin-ue-summary">
        <span class="admin-ue-summary-meta" id="admin-ue-summary-meta"></span>
        <div class="admin-vm-toolbar-actions">
          ${!hasColorGroup ? `<button type="button" class="btn btn-sm btn-outline" data-ue-action="add-color-group">+ Color Variants</button>` : ''}
          ${!hasChipGroup ? `<button type="button" class="btn btn-sm btn-outline" data-ue-action="add-chip-group">+ Storage / Size</button>` : ''}
        </div>
      </div>
      ${groupsHtml ? `<div class="admin-ue-groups">${groupsHtml}</div>` : '<p class="admin-vm-hint">Optional: add Color swatches or Storage/Size options above to configure per-variant pricing, stock, photos, badges &amp; details.</p>'}
    </div>

    ${tabsHtml}

    <div class="admin-ue-card">
      <div class="admin-ue-card-head">
        <div class="admin-ue-card-title">
          <span>${escapeHtml(activeTitle)}</span>
          ${variants.length > 0 && isMainItem ? '<span class="admin-ue-main-badge">Main Card</span>' : ''}
        </div>
        <div class="admin-vm-toolbar-actions">
          ${copyColorBtn}
          ${copyDetailsBtn}
        </div>
      </div>

      <div class="admin-form-grid-4">
        <div class="form-group">
          <label class="form-label" for="ue-price">Sale Price (₱) *</label>
          <input type="number" id="ue-price" class="form-input" min="0" step="1" value="${Number.isFinite(Number(active.price)) ? Number(active.price) : ''}" data-ue-field="price" required>
        </div>
        <div class="form-group">
          <label class="form-label" for="ue-original-price">Original Price (₱)</label>
          <input type="number" id="ue-original-price" class="form-input" min="0" step="1" placeholder="Optional" value="${typeof active.originalPrice === 'number' && Number.isFinite(active.originalPrice) ? active.originalPrice : ''}" data-ue-field="originalPrice">
        </div>
        <div class="form-group">
          <label class="form-label" for="ue-stock">Quantity *</label>
          <input type="number" id="ue-stock" class="form-input" min="0" step="1" value="${typeof active.stock === 'number' && Number.isFinite(active.stock) ? active.stock : 0}" data-ue-field="stock" required>
        </div>
        <div class="form-group">
          <label class="form-label" for="ue-badge">Promo Badge</label>
          <input type="text" id="ue-badge" class="form-input" placeholder="e.g. Flash Deal" value="${escapeHtml(active.badge || '')}" data-ue-field="badge">
        </div>
      </div>

      <div class="admin-media-desc-row">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Product Photo</label>
          <div class="admin-media-editor admin-media-editor-compact">
            <div class="admin-media-preview-box" id="prod-image-preview">
              <div class="media-placeholder" aria-hidden="true"></div>
            </div>
            <div class="admin-media-controls">
              <div class="admin-media-btn-row">
                <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                  Upload
                  <input type="file" id="prod-image-file" accept="image/*" hidden>
                </label>
                <button type="button" class="btn btn-outline btn-sm" id="prod-photo-adjust-toggle">Crop / Zoom</button>
                <button type="button" class="btn btn-sm btn-danger-outline" id="prod-image-clear">Remove</button>
              </div>
              <label style="display:inline-flex;align-items:center;gap:0.4rem;font-size:0.75rem;color:var(--color-text-muted);cursor:pointer;margin-top:0.25rem;">
                <input type="checkbox" id="prod-remove-bg-toggle" checked>
                <span>Auto-remove white background</span>
              </label>
              <div class="admin-photo-edit-bar" id="prod-photo-edit-bar" hidden>
                <p class="admin-photo-drag-hint" id="prod-photo-drag-hint">Drag photo to reposition.</p>
                <div class="admin-media-btn-row">
                  <button type="button" class="btn btn-outline btn-sm" id="prod-zoom-out" aria-label="Zoom out">−</button>
                  <span class="admin-zoom-readout" id="prod-zoom-val">100%</span>
                  <button type="button" class="btn btn-outline btn-sm" id="prod-zoom-in" aria-label="Zoom in">+</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="ue-description">Details / Description</label>
          <textarea id="ue-description" class="form-textarea" rows="4" placeholder="Key specs, box contents &amp; details..." data-ue-field="description">${escapeHtml(active.description || '')}</textarea>
        </div>
      </div>
    </div>
  `;

  refreshUnifiedSummaryOnly();
  syncProductMediaPreview();
}

function openProductModal(product: ProductRow | null): void {
  const modal = document.getElementById('admin-product-modal');
  const titleEl = document.getElementById('admin-product-modal-title');
  const form = document.getElementById('admin-product-form') as HTMLFormElement | null;
  if (!modal || !form) return;

  if (titleEl) titleEl.textContent = product ? `Edit Product: ${product.name}` : 'Add New Product';

  const setVal = (id: string, value: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
    if (el) el.value = value;
  };

  setVal('prod-id', product ? String(product.id) : '');
  setVal('prod-name', product?.name || '');
  setVal('prod-category', product?.category || 'Smartphones');
  const maxCart = parsePositiveIntLimit(product?.metadata?.max_cart_qty);
  const maxBuy = parsePositiveIntLimit(product?.metadata?.max_buy_qty);
  setVal('prod-max-cart-qty', maxCart !== null ? String(maxCart) : '');
  setVal('prod-max-buy-qty', maxBuy !== null ? String(maxBuy) : '');

  const pos = parsePosition(product?.metadata?.image_position);
  const rawZoom = Number(product?.metadata?.image_zoom);
  photoState.editing = false;
  photoState.x = pos.x;
  photoState.y = pos.y;
  photoState.zoom = Number.isFinite(rawZoom) ? Math.min(2.5, Math.max(1, rawZoom)) : 1;

  unifiedState.activeVariantIdx = 0;
  unifiedState.baseItem = {
    price: product ? Number(product.price) : 0,
    ...(product?.metadata?.originalPrice ? { originalPrice: Number(product.metadata.originalPrice) } : {}),
    stock: product ? getProductTotalStock(product) : 0,
    badge: product?.metadata?.badge || '',
    image_url: product?.image_url || '',
    description: product?.description || '',
  };

  const optCfg = product?.metadata?.options_config;
  unifiedState.groups = Array.isArray(optCfg?.groups)
    ? optCfg.groups.map((g) => ({
        name: String(g.name || ''),
        kind: g.kind === 'color' ? 'color' : 'chip',
        values: Array.isArray(g.values) ? g.values.map((v) => ({ ...v })) : [],
      }))
    : [];
  unifiedState.variants = Array.isArray(optCfg?.variants)
    ? optCfg.variants.map((c) => ({ ...c, options: { ...(c.options || {}) } }))
    : [];

  if (unifiedState.groups.length > 0) {
    syncUnifiedVariantsFromGroups(true);
  }

  commitPhotoEditorState();
  renderUnifiedProductEditor();
  modal.classList.add('is-active');
}

function initAdminDashboard(): void {
  if (!document.getElementById('stat-total-products')) return;
  void loadDashboardData();
}

function initAdminProductsPage(): void {
  const form = document.getElementById('admin-product-form') as HTMLFormElement | null;
  if (!form) return;

  const modal = document.getElementById('admin-product-modal');
  const ueContainer = document.getElementById('prod-unified-editor');

  document.getElementById('admin-btn-new-product')?.addEventListener('click', () => openProductModal(null));
  document.getElementById('admin-modal-close')?.addEventListener('click', () => modal?.classList.remove('is-active'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('is-active');
  });

  document.getElementById('admin-product-search')?.addEventListener('input', (e) => {
    renderProductsList((e.target as HTMLInputElement).value);
  });

  const filterWrap = document.getElementById('admin-product-filter-wrap');
  const filterBtn = document.getElementById('admin-product-filter-btn') as HTMLButtonElement | null;
  const filterMenu = document.getElementById('admin-product-filter-menu');
  const catFilter = document.getElementById('admin-product-cat-filter') as HTMLSelectElement | null;
  const stockFilter = document.getElementById('admin-product-stock-filter') as HTMLSelectElement | null;
  const sortFilter = document.getElementById('admin-product-sort-filter') as HTMLSelectElement | null;
  const resetFilterBtn = document.getElementById('admin-product-filter-reset') as HTMLButtonElement | null;

  const closeFilterMenu = () => {
    if (!filterMenu || !filterBtn) return;
    filterMenu.hidden = true;
    filterBtn.setAttribute('aria-expanded', 'false');
  };

  filterBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!filterMenu) return;
    const willOpen = filterMenu.hidden;
    filterMenu.hidden = !willOpen;
    filterBtn.setAttribute('aria-expanded', String(willOpen));
  });

  document.addEventListener('click', (e) => {
    if (filterMenu && !filterMenu.hidden && filterWrap && !filterWrap.contains(e.target as Node)) {
      closeFilterMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && filterMenu && !filterMenu.hidden) {
      closeFilterMenu();
      filterBtn?.focus();
    }
  });

  catFilter?.addEventListener('change', () => {
    activeProductCategory = catFilter.value;
    renderProductsList(activeProductQuery);
  });
  stockFilter?.addEventListener('change', () => {
    activeProductStockFilter = stockFilter.value;
    renderProductsList(activeProductQuery);
  });
  sortFilter?.addEventListener('change', () => {
    activeProductSort = sortFilter.value;
    renderProductsList(activeProductQuery);
  });
  resetFilterBtn?.addEventListener('click', () => {
    activeProductCategory = 'all';
    activeProductStockFilter = 'all';
    activeProductSort = 'id-asc';
    activeProductQuery = '';
    if (catFilter) catFilter.value = 'all';
    if (stockFilter) stockFilter.value = 'all';
    if (sortFilter) sortFilter.value = 'id-asc';
    const searchEl = document.getElementById('admin-product-search') as HTMLInputElement | null;
    if (searchEl) searchEl.value = '';
    renderProductsList('');
    closeFilterMenu();
  });

  if (ueContainer && !ueContainer.dataset.ueBound) {
    ueContainer.dataset.ueBound = 'true';

    let dragging = false;
    let startClientX = 0;
    let startClientY = 0;
    let startPosX = 50;
    let startPosY = 50;

    ueContainer.addEventListener('pointerdown', (e) => {
      const box = (e.target as HTMLElement).closest<HTMLElement>('#prod-image-preview');
      if (!box || !photoState.editing || !photoState.url.trim()) return;
      dragging = true;
      startClientX = e.clientX;
      startClientY = e.clientY;
      startPosX = photoState.x;
      startPosY = photoState.y;
      box.classList.add('is-dragging');
      box.setPointerCapture(e.pointerId);
    });

    ueContainer.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const box = document.getElementById('prod-image-preview');
      if (!box) return;
      const rect = box.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dxPct = ((e.clientX - startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - startClientY) / rect.height) * 100;
      photoState.x = Math.min(100, Math.max(0, Math.round(startPosX - dxPct)));
      photoState.y = Math.min(100, Math.max(0, Math.round(startPosY - dyPct)));
      const img = box.querySelector<HTMLImageElement>('img');
      if (img) img.style.objectPosition = `${photoState.x}% ${photoState.y}%`;
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      document.getElementById('prod-image-preview')?.classList.remove('is-dragging');
    };
    ueContainer.addEventListener('pointerup', endDrag);
    ueContainer.addEventListener('pointercancel', endDrag);

    ueContainer.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;

      if (target.closest('#prod-photo-adjust-toggle')) {
        if (!photoState.url.trim()) return;
        photoState.editing = !photoState.editing;
        syncProductMediaPreview();
        return;
      }
      if (target.closest('#prod-zoom-in')) {
        photoState.zoom = Math.min(2.5, Number((photoState.zoom + 0.15).toFixed(2)));
        syncProductMediaPreview();
        return;
      }
      if (target.closest('#prod-zoom-out')) {
        photoState.zoom = Math.max(1, Number((photoState.zoom - 0.15).toFixed(2)));
        syncProductMediaPreview();
        return;
      }
      if (target.closest('#prod-image-clear')) {
        const active = getActiveItemTarget();
        active.image_url = '';
        if (unifiedState.variants.length === 0 || unifiedState.activeVariantIdx === 0) {
          photoState.url = '';
          photoState.x = 50;
          photoState.y = 50;
          photoState.zoom = 1;
        }
        syncProductMediaPreview();
        return;
      }

      const actionEl = target.closest<HTMLElement>('[data-ue-action]');
      if (!actionEl) return;
      const action = actionEl.dataset.ueAction;
      const gIdx = Number(actionEl.dataset.g);
      const vIdx = Number(actionEl.dataset.v);

      if (action === 'add-color-group') {
        const wasEmpty = unifiedState.variants.length === 0;
        unifiedState.groups.unshift({
          name: 'Color',
          kind: 'color',
          values: [{ label: 'Black', hex: '#111827', default: true }],
        });
        syncUnifiedVariantsFromGroups(wasEmpty);
      } else if (action === 'add-chip-group') {
        const wasEmpty = unifiedState.variants.length === 0;
        unifiedState.groups.push({
          name: 'Storage',
          kind: 'chip',
          values: [{ label: '128GB', default: true }],
        });
        syncUnifiedVariantsFromGroups(wasEmpty);
      } else if (action === 'remove-group' && Number.isInteger(gIdx)) {
        unifiedState.groups.splice(gIdx, 1);
        syncUnifiedVariantsFromGroups(false);
      } else if (action === 'add-val' && Number.isInteger(gIdx)) {
        const g = unifiedState.groups[gIdx];
        const labelInput = ueContainer.querySelector<HTMLInputElement>(`[data-ue-new-val="${gIdx}"]`);
        const hexInput = ueContainer.querySelector<HTMLInputElement>(`[data-ue-new-hex="${gIdx}"]`);
        const label = (labelInput?.value || '').trim();
        if (!label) {
          showToast(`Enter a ${g?.kind === 'color' ? 'color' : 'option'} name first.`, 'info');
          labelInput?.focus();
          return;
        }
        if (g && !g.values.some((v) => v.label.toLowerCase() === label.toLowerCase())) {
          g.values.push(
            g.kind === 'color'
              ? { label, hex: hexInput?.value || '#1e293b' }
              : { label }
          );
          syncUnifiedVariantsFromGroups(false);
        }
      } else if (action === 'remove-val' && Number.isInteger(gIdx) && Number.isInteger(vIdx)) {
        const g = unifiedState.groups[gIdx];
        if (g) {
          g.values.splice(vIdx, 1);
          if (!g.values.length) {
            unifiedState.groups.splice(gIdx, 1);
          }
          syncUnifiedVariantsFromGroups(false);
        }
      } else if (action === 'select-variant') {
        const idx = Number(actionEl.dataset.vIdx);
        if (Number.isInteger(idx) && idx >= 0 && idx < unifiedState.variants.length) {
          unifiedState.activeVariantIdx = idx;
          photoState.editing = false;
        }
      } else if (action === 'apply-color-photo') {
        const activeCombo = unifiedState.variants[unifiedState.activeVariantIdx];
        const colorTarget = getColorOptionForCombo(activeCombo);
        const imgUrl = (activeCombo?.image_url || '').trim();
        if (colorTarget && imgUrl) {
          unifiedState.variants.forEach((v) => {
            if (v.options?.[colorTarget.groupName] === colorTarget.label) {
              v.image_url = imgUrl;
            }
          });
          showToast(`Copied photo to all ${colorTarget.label} variants.`, 'success');
        }
        return;
      } else if (action === 'apply-details-all') {
        const active = getActiveItemTarget();
        const desc = (active.description || '').trim();
        unifiedState.variants.forEach((v) => {
          v.description = desc;
        });
        showToast('Copied details to all variants.', 'success');
        return;
      } else {
        return;
      }

      renderUnifiedProductEditor();
    });

    ueContainer.addEventListener('keydown', (e) => {
      const target = e.target as HTMLInputElement | null;
      if (e.key === 'Enter' && target && target.dataset.ueNewVal !== undefined) {
        e.preventDefault();
        const gIdx = Number(target.dataset.ueNewVal);
        ueContainer.querySelector<HTMLButtonElement>(`[data-ue-action="add-val"][data-g="${gIdx}"]`)?.click();
      }
    });

    ueContainer.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement | HTMLTextAreaElement | null;
      if (!target || !target.dataset.ueField) return;
      const field = target.dataset.ueField;
      const active = getActiveItemTarget();

      if (field === 'price') {
        const num = Number(target.value);
        active.price = Number.isFinite(num) && num >= 0 ? num : 0;
      } else if (field === 'originalPrice') {
        const num = Number(target.value);
        if (target.value.trim() === '' || !Number.isFinite(num)) delete active.originalPrice;
        else active.originalPrice = Math.max(0, num);
      } else if (field === 'stock') {
        const num = parseInt(target.value, 10);
        active.stock = isNaN(num) || num < 0 ? 0 : num;
      } else if (field === 'badge') {
        active.badge = target.value;
      } else if (field === 'description') {
        active.description = target.value;
      }

      refreshUnifiedSummaryOnly();
    });

    ueContainer.addEventListener('change', async (e) => {
      const target = e.target as HTMLInputElement | null;
      if (!target || target.id !== 'prod-image-file') return;
      const file = target.files?.[0];
      if (!file) return;
      try {
        const autoRemoveBg = (document.getElementById('prod-remove-bg-toggle') as HTMLInputElement | null)?.checked !== false;
        showToast(autoRemoveBg ? 'Preparing transparent photo…' : 'Uploading image to site-assets…', 'info');
        const processedFile = autoRemoveBg ? await stripLightBackground(file) : file;
        const url = await uploadSiteAsset(processedFile, 'products');
        const active = getActiveItemTarget();
        active.image_url = url;
        if (unifiedState.variants.length === 0 || unifiedState.activeVariantIdx === 0) {
          photoState.url = url;
          photoState.x = 50;
          photoState.y = 50;
          photoState.zoom = 1;
        }
        renderUnifiedProductEditor();
        showToast('Photo uploaded!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Image upload failed', 'error');
      }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    commitPhotoEditorState();
    photoState.editing = false;

    const idStr = (document.getElementById('prod-id') as HTMLInputElement).value.trim();
    const name = (document.getElementById('prod-name') as HTMLInputElement).value.trim();
    const category = (document.getElementById('prod-category') as HTMLSelectElement).value;

    const hasVariants = unifiedState.variants.length > 0;
    const mainItem = hasVariants ? unifiedState.variants[0] : unifiedState.baseItem;
    const price = Number(mainItem.price ?? unifiedState.baseItem.price ?? 0);
    const originalPriceVal = mainItem.originalPrice;
    const badge = (mainItem.badge || '').trim();
    const stock = getMainProductStockTotal();
    const imageUrl = (mainItem.image_url || '').trim();
    const posX = Math.round(photoState.savedX);
    const posY = Math.round(photoState.savedY);
    const zoom = Number(photoState.savedZoom.toFixed(2));
    const description = (mainItem.description || '').trim();
    const optionsConfig = buildUnifiedOptionsConfig();

    const existing = idStr ? adminProducts.find((p) => p.id === parseInt(idStr, 10)) : null;
    const rawMaxCart = (document.getElementById('prod-max-cart-qty') as HTMLInputElement | null)?.value;
    const rawMaxBuy = (document.getElementById('prod-max-buy-qty') as HTMLInputElement | null)?.value;
    const maxCartQty = parsePositiveIntLimit(rawMaxCart);
    const maxBuyQty = parsePositiveIntLimit(rawMaxBuy);

    const metadata: Record<string, unknown> = {
      ...(existing?.metadata || {}),
      originalPrice: typeof originalPriceVal === 'number' && Number.isFinite(originalPriceVal) ? originalPriceVal : price,
      badge: badge || undefined,
      image_position: `${posX}% ${posY}%`,
      image_zoom: zoom,
      rating: existing?.metadata?.rating ?? 4.8,
      reviews: existing?.metadata?.reviews ?? 0,
    };
    if (maxCartQty !== null) metadata.max_cart_qty = maxCartQty;
    else delete metadata.max_cart_qty;
    if (maxBuyQty !== null) metadata.max_buy_qty = maxBuyQty;
    else delete metadata.max_buy_qty;
    if (optionsConfig) metadata.options_config = optionsConfig;
    else delete metadata.options_config;

    const payload = {
      name,
      category,
      price,
      stock: isNaN(stock) ? 0 : stock,
      image_url: imageUrl,
      description,
      metadata,
    };

    const { error } = idStr
      ? await supabase.from('products').update(payload).eq('id', parseInt(idStr, 10))
      : await supabase.from('products').insert(payload);

    if (error) {
      showToast(error.message, 'error');
      return;
    }

    modal?.classList.remove('is-active');
    showToast(idStr ? 'Product updated!' : 'Product created!', 'success');
    invalidateCache(CACHE_KEYS.PRODUCTS, 'session');
    invalidateCache(CACHE_KEYS.ADMIN_DASHBOARD, 'session');
    try { localStorage.setItem('shopyeah_products_dirty_at', String(Date.now())); } catch { /* ignore */ }
    await loadDashboardData(true);
  });

  void loadDashboardData();
}

function initAdminOrdersPage(): void {
  const hasOrdersView = Boolean(
    document.getElementById('admin-orders-tbody') || document.getElementById('admin-orders-cards')
  );
  if (!hasOrdersView) return;

  const statusParam = new URLSearchParams(window.location.search).get('status');
  const stageSelect = document.getElementById('admin-order-stage-filter') as HTMLSelectElement | null;
  if (statusParam && ['all', 'processing', 'shipped', 'delivered', 'cancelled'].includes(statusParam)) {
    activeOrderStage = statusParam;
    if (stageSelect) stageSelect.value = statusParam;
  }

  stageSelect?.addEventListener('change', () => {
    activeOrderStage = stageSelect.value;
    renderOrdersList();
  });

  void loadDashboardData();
}

function formatManilaDateISO(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function initAdminLedgerPage(): void {
  const hasLedgerView = Boolean(
    document.getElementById('admin-ledger-tbody') || document.getElementById('admin-ledger-cards')
  );
  if (!hasLedgerView) return;

  const methodSelect = document.getElementById('ledger-method-filter') as HTMLSelectElement | null;
  const statusSelect = document.getElementById('ledger-status-filter') as HTMLSelectElement | null;
  const fromInput = document.getElementById('ledger-date-from') as HTMLInputElement | null;
  const toInput = document.getElementById('ledger-date-to') as HTMLInputElement | null;
  const presetBtns = document.querySelectorAll<HTMLButtonElement>('[data-ledger-preset]');

  const syncPresetButtons = (activePreset: string) => {
    presetBtns.forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-ledger-preset') === activePreset);
    });
  };

  methodSelect?.addEventListener('change', () => {
    activeLedgerMethod = methodSelect.value;
    renderLedgerList();
  });

  statusSelect?.addEventListener('change', () => {
    activeLedgerStatus = statusSelect.value;
    renderLedgerList();
  });

  const onCustomDateChange = () => {
    activeLedgerDateFrom = fromInput?.value || '';
    activeLedgerDateTo = toInput?.value || '';
    if (!activeLedgerDateFrom && !activeLedgerDateTo) {
      syncPresetButtons('all');
    } else {
      syncPresetButtons('');
    }
    renderLedgerList();
  };

  fromInput?.addEventListener('change', onCustomDateChange);
  toInput?.addEventListener('change', onCustomDateChange);

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.getAttribute('data-ledger-preset') || 'all';
      const now = new Date();
      const todayStr = formatManilaDateISO(now);
      if (preset === 'today') {
        activeLedgerDateFrom = todayStr;
        activeLedgerDateTo = todayStr;
      } else if (preset === '7d') {
        const start = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
        activeLedgerDateFrom = formatManilaDateISO(start);
        activeLedgerDateTo = todayStr;
      } else if (preset === 'month') {
        activeLedgerDateFrom = `${todayStr.slice(0, 8)}01`;
        activeLedgerDateTo = todayStr;
      } else {
        activeLedgerDateFrom = '';
        activeLedgerDateTo = '';
      }
      if (fromInput) fromInput.value = activeLedgerDateFrom;
      if (toInput) toInput.value = activeLedgerDateTo;
      syncPresetButtons(preset);
      renderLedgerList();
    });
  });

  void loadDashboardData();
}

/* ==========================================================================
   WordPress-Style Visual Storefront CMS Editor (edit-page.html)
   ========================================================================== */

function pushLivePreviewPatch(key: string, value: string, contentType: string): void {
  const frame = document.getElementById('cms-preview-frame') as HTMLIFrameElement | null;
  const doc = frame?.contentDocument;
  if (!doc) return;

  if (contentType === 'image') {
    const clean = value.trim();
    doc.querySelectorAll<HTMLImageElement>(`[data-cms-img="${key}"]`).forEach((img) => {
      const wrap = img.closest('.hero-card-media');
      const placeholder = wrap?.querySelector<HTMLElement>('.media-placeholder');
      if (clean) {
        img.src = clean;
        img.hidden = false;
        if (placeholder) placeholder.hidden = true;
      } else {
        img.removeAttribute('src');
        img.hidden = true;
        if (placeholder) placeholder.hidden = false;
      }
    });
    return;
  }

  if (key === 'promo_speed') {
    const parsed = Number(value);
    const seconds = Number.isFinite(parsed) ? Math.min(60, Math.max(5, parsed)) : 18;
    doc.querySelectorAll<HTMLElement>('.announcement-bar').forEach((bar) => {
      bar.style.setProperty('--announcement-speed', `${seconds}s`);
    });
    return;
  }

  if (key === 'hero_product_id') {
    const clean = value.trim();
    const product =
      adminProducts.find(
        (p) =>
          String(p.id) === clean ||
          formatProductCode(p.id, p.product_code).toUpperCase() === clean.toUpperCase(),
      ) || adminProducts[0];
    const heroBtn = doc.getElementById('hero-view-deal-btn');
    if (heroBtn && (product || clean)) {
      heroBtn.setAttribute('data-open-product', product ? String(product.id) : clean);
    }
    doc.querySelectorAll<HTMLImageElement>('[data-cms-img="hero_banner_url"]').forEach((img) => {
      const wrap = img.closest('.hero-card-media');
      const placeholder = wrap?.querySelector<HTMLElement>('.media-placeholder');
      const imgUrl = (product?.image_url || '').trim();
      const pos = (product?.metadata?.image_position || '50% 50%').trim();
      const zoom = Number(product?.metadata?.image_zoom) || 1;
      if (imgUrl) {
        img.src = imgUrl;
        img.alt = product?.name || 'Featured Product';
        img.style.objectPosition = pos;
        img.style.transform = zoom !== 1 ? `scale(${zoom})` : '';
        img.hidden = false;
        if (placeholder) placeholder.hidden = true;
      } else {
        img.removeAttribute('src');
        img.style.transform = '';
        img.hidden = true;
        if (placeholder) placeholder.hidden = false;
      }
    });
    return;
  }

  if (key === 'contact_email' || key === 'contact_mobile' || key === 'contact_telephone') {
    doc.querySelectorAll<HTMLAnchorElement>(`[data-cms-href="${key}"]`).forEach((link) => {
      if (key === 'contact_email') {
        link.href = `mailto:${value.trim()}`;
      } else {
        link.href = `tel:${value.trim().replace(/\s+/g, '')}`;
      }
    });
  }

  if (key.endsWith('_style')) {
    const targetKey = key.replace(/_style$/, '');
    doc.querySelectorAll<HTMLElement>(`[data-cms-key="${targetKey}"]`).forEach((el) => {
      applyElementTextStyle(el, value);
    });
    return;
  }

  doc.querySelectorAll<HTMLElement>(`[data-cms-key="${key}"]`).forEach((el) => {
    if (key === 'promo_text') {
      const seg = `<span class="announcement-item"><svg class="announcement-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L3 14h8l-1 8 11-12h-8l1-8z" /></svg>${escapeHtml(value).replace(/SHOPYEAH100/g, '<strong>SHOPYEAH100</strong>')}</span>`;
      const group = `${seg}${seg}${seg}`;
      el.classList.add('announcement-track');
      el.innerHTML = `<span class="announcement-group">${group}</span><span class="announcement-group" aria-hidden="true">${group}</span>`;
    } else if (key === 'hero_title') {
      el.innerHTML = escapeHtml(value).replace(/SHOPYEAH/g, '<span>SHOPYEAH</span>');
    } else {
      el.textContent = value;
    }
  });
}

function getPreviewUrlForPage(page: CmsPageKey): string {
  const mobile = isMobilePath();
  if (page === 'products') {
    return mobile ? '/mobile/product.html?view=mobile' : '/product.html?view=desktop';
  }
  if (page === 'about') {
    return mobile ? '/mobile/aboutus.html?view=mobile' : '/aboutus.html?view=desktop';
  }
  if (page === 'contact') {
    return mobile ? '/mobile/contact.html?view=mobile' : '/contact.html?view=desktop';
  }
  if (page === 'auth') {
    return mobile ? '/mobile/auth.html?view=mobile&cms_preview=1' : '/auth.html?view=desktop&cms_preview=1';
  }
  return mobile ? '/mobile/index.html?view=mobile' : '/index.html?view=desktop';
}

async function initCmsEditorPage(): Promise<void> {
  const container = document.getElementById('cms-sections-container');
  if (!container) return;

  if (adminProducts.length === 0) {
    const { data: prodData } = await supabase
      .from('products')
      .select('*')
      .order('id', { ascending: true });
    if (prodData) {
      adminProducts = prodData as ProductRow[];
    }
  }

  const { data, error } = await supabase
    .from('landing_page_content')
    .select('*')
    .order('section', { ascending: true });

  if (error) {
    showToast('Failed to load storefront content: ' + error.message, 'error');
    return;
  }

  const dbRows = (data || []) as LandingContentRow[];
  const byKey = new Map<string, LandingContentRow>();
  for (const row of dbRows) {
    byKey.set(row.key, row);
  }
  for (const def of DEFAULT_CMS_FIELDS) {
    if (!byKey.has(def.key)) {
      byKey.set(def.key, def);
    }
  }

  // Preserve predictable section order from DEFAULT_CMS_FIELDS, then append any extra custom keys
  const orderedRows: LandingContentRow[] = [];
  const seenKeys = new Set<string>();
  for (const def of DEFAULT_CMS_FIELDS) {
    const row = byKey.get(def.key);
    if (row) {
      orderedRows.push(row);
      seenKeys.add(def.key);
    }
  }
  for (const row of dbRows) {
    if (
      !seenKeys.has(row.key) &&
      row.key !== 'hero_banner_url' &&
      row.key !== 'hero_banner_position' &&
      !row.key.startsWith('theme_')
    ) {
      orderedRows.push(row);
    }
  }

  cmsRows = orderedRows;
  const initialMap: LandingContentMap = {};
  for (const r of orderedRows) {
    initialMap[r.key] = r.value;
  }

  let heroSlides: HeroFeaturedItem[] = parseHeroFeaturedItems(initialMap);
  let heroIntervalSec = parseHeroCarouselInterval(initialMap.hero_carousel_interval);

  const grouped = new Map<string, LandingContentRow[]>();
  for (const row of cmsRows) {
    const list = grouped.get(row.section) || [];
    list.push(row);
    grouped.set(row.section, list);
  }

  let activePage: CmsPageKey = 'home';

  const buildSlideStyleBar = (
    idx: number,
    styleField: 'badge_style' | 'title_style' | 'price_style',
    rawStyle: string | undefined,
    label: string
  ): string => {
    const parsed = parseCmsFieldStyle(rawStyle || '');
    const fontVal = parsed.font || 'default';
    const sizeVal = parsed.size ? String(parsed.size) : '';
    const colorVal = parsed.color || '';
    const fontOptions = [
      { id: 'default', label: 'Font: Default' },
      { id: 'inter', label: 'Inter' },
      { id: 'poppins', label: 'Poppins' },
      { id: 'montserrat', label: 'Montserrat' },
      { id: 'playfair', label: 'Playfair Display' },
      { id: 'lora', label: 'Lora' },
      { id: 'jetbrains', label: 'JetBrains Mono' },
    ];
    return `
      <div class="cms-field-style-bar" data-hero-style-bar="${idx}:${styleField}">
        <select class="form-select cms-style-select" data-hero-style-font="${idx}:${styleField}" aria-label="Font style for ${escapeHtml(label)}">
          ${fontOptions.map((o) => `<option value="${o.id}" ${o.id === fontVal ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
        </select>
        <label class="cms-style-size-wrap" title="Font size in pixels">
          <input type="number" class="form-input cms-style-size-input" min="10" max="96" step="1" placeholder="Auto" value="${escapeHtml(sizeVal)}" data-hero-style-size="${idx}:${styleField}" aria-label="Font size (px) for ${escapeHtml(label)}" />
          <span>px</span>
        </label>
        <input type="color" class="cms-style-color-picker" value="${escapeHtml(colorVal || '#1e293b')}" data-hero-style-color="${idx}:${styleField}" data-color-active="${colorVal ? '1' : '0'}" title="Font color" aria-label="Font color for ${escapeHtml(label)}" />
        <button type="button" class="btn btn-outline btn-xs" data-hero-style-reset="${idx}:${styleField}" title="Reset font style, size, and color">Reset</button>
      </div>`;
  };

  const renderHeroSlidesHTML = (): string => {
    return heroSlides
      .map((slide, idx) => {
        const cleanVal = (slide.product_id || '').trim();
        const selectedProduct =
          adminProducts.find(
            (p) =>
              String(p.id) === cleanVal ||
              formatProductCode(p.id, p.product_code).toUpperCase() === cleanVal.toUpperCase(),
          ) || adminProducts[0];
        const selectedId = selectedProduct ? String(selectedProduct.id) : cleanVal || '1';
        const optionsHtml =
          adminProducts.length > 0
            ? adminProducts
                .map((p) => {
                  const isSel = String(p.id) === selectedId;
                  return `<option value="${p.id}" ${isSel ? 'selected' : ''}>${escapeHtml(formatProductCode(p.id, p.product_code))} — ${escapeHtml(p.name)}</option>`;
                })
                .join('')
            : `<option value="${escapeHtml(cleanVal || '1')}">${escapeHtml(cleanVal || 'P-0001')}</option>`;

        return `
          <div class="cms-hero-slide-card" data-hero-slide-idx="${idx}">
            <div class="cms-hero-slide-head">
              <span class="cms-hero-slide-badge">Product #${idx + 1}</span>
              <div class="cms-hero-slide-actions">
                <button type="button" class="btn btn-secondary btn-xs" data-hero-move="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} aria-label="Move product ${idx + 1} up">↑</button>
                <button type="button" class="btn btn-secondary btn-xs" data-hero-move="${idx}" data-dir="1" ${idx === heroSlides.length - 1 ? 'disabled' : ''} aria-label="Move product ${idx + 1} down">↓</button>
                <button type="button" class="btn btn-danger-outline btn-xs" data-hero-remove="${idx}" ${heroSlides.length <= 1 ? 'disabled' : ''}>Remove</button>
              </div>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="cms-hero-prod-${idx}">Product (P-XXXX)</label>
              <select id="cms-hero-prod-${idx}" class="form-select" data-hero-slide-field="product_id" data-hero-slide-idx="${idx}">
                ${optionsHtml}
              </select>
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="cms-hero-badge-${idx}">Featured Card Label</label>
              <input type="text" id="cms-hero-badge-${idx}" class="form-input" value="${escapeHtml(slide.badge_label)}" data-hero-slide-field="badge_label" data-hero-slide-idx="${idx}" placeholder="e.g. PH Best Seller" />
              ${buildSlideStyleBar(idx, 'badge_style', slide.badge_style, `Featured Card Label #${idx + 1}`)}
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="cms-hero-title-${idx}">Featured Card Title</label>
              <input type="text" id="cms-hero-title-${idx}" class="form-input" value="${escapeHtml(slide.title)}" data-hero-slide-field="title" data-hero-slide-idx="${idx}" />
              ${buildSlideStyleBar(idx, 'title_style', slide.title_style, `Featured Card Title #${idx + 1}`)}
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="cms-hero-price-${idx}">Featured Card Deal Price</label>
              <input type="text" id="cms-hero-price-${idx}" class="form-input" value="${escapeHtml(slide.price)}" data-hero-slide-field="price" data-hero-slide-idx="${idx}" placeholder="e.g. ₱69,990" />
              ${buildSlideStyleBar(idx, 'price_style', slide.price_style, `Featured Card Deal Price #${idx + 1}`)}
              <span class="form-hint" style="margin-top:0.2rem;display:block;font-size:0.73rem;color:var(--color-text-muted);">Manual price overrides the product price when customers click View Deal.</span>
            </div>
          </div>`;
      })
      .join('');
  };

  const renderBgEditorMarkup = (
    targetId: string,
    imageKey: string,
    posKey: string,
    zoomKey: string,
    opacityKey: string,
    rows: LandingContentRow[],
    fieldLabel?: string
  ): string => {
    const bgUrl = (rows.find((r) => r.key === imageKey)?.value || '').trim();
    const rawPos = (rows.find((r) => r.key === posKey)?.value || '50% 50%').trim();
    const bgPos = /^\d+%\s+\d+%$/.test(rawPos) ? rawPos : '50% 50%';
    const rawZoom = Number(rows.find((r) => r.key === zoomKey)?.value);
    const bgZoom = Number.isFinite(rawZoom) ? Math.min(2.5, Math.max(1, rawZoom)) : 1;
    const rawOp = Number(rows.find((r) => r.key === opacityKey)?.value);
    const bgOpacity = Number.isFinite(rawOp) ? Math.min(1, Math.max(0.05, rawOp)) : 1;
    const hasImg = Boolean(bgUrl);
    return `
      <div class="form-group" style="margin-bottom:0;">
        ${fieldLabel ? `<label class="form-label">${escapeHtml(fieldLabel)}</label>` : ''}
        <input type="hidden" id="cms-${escapeHtml(imageKey)}" value="${escapeHtml(bgUrl)}" data-cms-input="${escapeHtml(imageKey)}" data-cms-type="image" />
        <input type="hidden" id="cms-${escapeHtml(posKey)}" value="${escapeHtml(bgPos)}" data-cms-input="${escapeHtml(posKey)}" data-cms-type="text" />
        <input type="hidden" id="cms-${escapeHtml(zoomKey)}" value="${bgZoom.toFixed(2)}" data-cms-input="${escapeHtml(zoomKey)}" data-cms-type="text" />
        <input type="hidden" id="cms-${escapeHtml(opacityKey)}" value="${bgOpacity.toFixed(2)}" data-cms-input="${escapeHtml(opacityKey)}" data-cms-type="text" />
        <div class="cms-bg-editor" data-bg-editor="${escapeHtml(targetId)}" data-bg-img-key="${escapeHtml(imageKey)}" data-bg-pos-key="${escapeHtml(posKey)}" data-bg-zoom-key="${escapeHtml(zoomKey)}" data-bg-opacity-key="${escapeHtml(opacityKey)}">
          <div class="cms-bg-preview-box${hasImg ? ' has-image' : ''}" id="cms-bg-preview-${escapeHtml(targetId)}" data-bg-preview="${escapeHtml(targetId)}">
            ${
              hasImg
                ? `<img src="${escapeHtml(bgUrl)}" alt="${escapeHtml(targetId)} background" style="object-position:${escapeHtml(bgPos)};transform-origin:${escapeHtml(bgPos)};transform:scale(${bgZoom});opacity:${bgOpacity};" draggable="false" />`
                : `<span class="cms-bg-empty-label">No background picture set. Upload one below to customize.</span>`
            }
          </div>
          <div class="cms-bg-toolbar">
            <div class="admin-media-btn-row">
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                Upload Photo
                <input type="file" accept="image/*" hidden data-bg-upload="${escapeHtml(targetId)}" />
              </label>
              <button type="button" class="btn btn-sm btn-danger-outline" data-bg-clear="${escapeHtml(targetId)}" ${hasImg ? '' : 'hidden'}>Remove</button>
            </div>
            <div class="cms-bg-zoom-controls" id="cms-bg-controls-${escapeHtml(targetId)}" ${hasImg ? '' : 'hidden'}>
              <button type="button" class="btn btn-sm btn-outline" data-bg-zoom-step="-0.15" data-bg-target="${escapeHtml(targetId)}" title="Zoom out" aria-label="Zoom out background">−</button>
              <span class="admin-zoom-readout" id="cms-bg-zoom-readout-${escapeHtml(targetId)}">${Math.round(bgZoom * 100)}%</span>
              <button type="button" class="btn btn-sm btn-outline" data-bg-zoom-step="0.15" data-bg-target="${escapeHtml(targetId)}" title="Zoom in" aria-label="Zoom in background">+</button>
              <button type="button" class="btn btn-sm btn-outline" data-bg-reset="${escapeHtml(targetId)}" title="Center position, reset zoom and opacity">Reset</button>
            </div>
          </div>
          <div class="cms-bg-opacity-row" id="cms-bg-opacity-row-${escapeHtml(targetId)}" ${hasImg ? '' : 'hidden'}>
            <label class="cms-opacity-label" for="cms-bg-opacity-range-${escapeHtml(targetId)}">Image Opacity</label>
            <input type="range" class="cms-opacity-range" id="cms-bg-opacity-range-${escapeHtml(targetId)}" data-bg-opacity-range="${escapeHtml(targetId)}" min="0.05" max="1" step="0.05" value="${bgOpacity.toFixed(2)}" />
            <span class="admin-zoom-readout" id="cms-bg-opacity-readout-${escapeHtml(targetId)}">${Math.round(bgOpacity * 100)}%</span>
          </div>
          <p class="admin-photo-drag-hint" id="cms-bg-hint-${escapeHtml(targetId)}" ${hasImg ? '' : 'hidden'}>Drag the picture to adjust its position · Use − / + to zoom · Adjust opacity above</p>
        </div>
      </div>`;
  };

  const SECTION_BG_KEYS: Record<string, { targetId: string; label: string; imageKey: string; posKey: string; zoomKey: string; opacityKey: string }> = {
    hero: { targetId: 'hero_bg', label: 'Hero Banner Background Picture', imageKey: 'hero_bg_image', posKey: 'hero_bg_pos', zoomKey: 'hero_bg_zoom', opacityKey: 'hero_bg_opacity' },
    auth_copy: { targetId: 'auth_aside_bg', label: 'Left Banner Background Picture', imageKey: 'auth_aside_bg_image', posKey: 'auth_aside_bg_pos', zoomKey: 'auth_aside_bg_zoom', opacityKey: 'auth_aside_bg_opacity' },
  };

  const renderTextStyleToolbar = (key: string, rawStyle: string): string => {
    const parsed = parseCmsFieldStyle(rawStyle);
    const fontVal = parsed.font || 'default';
    const sizeVal = parsed.size ? String(parsed.size) : '';
    const colorVal = parsed.color || '';
    const fontOptions = [
      { id: 'default', label: 'Font: Default' },
      { id: 'inter', label: 'Inter' },
      { id: 'poppins', label: 'Poppins' },
      { id: 'montserrat', label: 'Montserrat' },
      { id: 'playfair', label: 'Playfair Display' },
      { id: 'lora', label: 'Lora' },
      { id: 'jetbrains', label: 'JetBrains Mono' },
    ];
    return `
      <input type="hidden" id="cms-${escapeHtml(key)}_style" value="${escapeHtml(rawStyle)}" data-cms-input="${escapeHtml(key)}_style" data-cms-type="json" />
      <div class="cms-field-style-bar" data-style-bar="${escapeHtml(key)}">
        <select class="form-select cms-style-select" data-style-font="${escapeHtml(key)}" aria-label="Font style for ${escapeHtml(key)}">
          ${fontOptions.map((o) => `<option value="${o.id}" ${o.id === fontVal ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
        </select>
        <label class="cms-style-size-wrap" title="Font size in pixels">
          <input type="number" class="form-input cms-style-size-input" min="10" max="96" step="1" placeholder="Auto" value="${escapeHtml(sizeVal)}" data-style-size="${escapeHtml(key)}" aria-label="Font size (px) for ${escapeHtml(key)}" />
          <span>px</span>
        </label>
        <input type="color" class="cms-style-color-picker" value="${escapeHtml(colorVal || '#1e293b')}" data-style-color="${escapeHtml(key)}" data-color-active="${colorVal ? '1' : '0'}" title="Font color" aria-label="Font color for ${escapeHtml(key)}" />
        <button type="button" class="btn btn-outline btn-xs" data-style-reset="${escapeHtml(key)}" title="Reset font style, size, and color">Reset</button>
      </div>`;
  };

  container.innerHTML = Array.from(grouped.entries())
    .map(([section, rows]) => {
      const page = SECTION_PAGE_MAP[section] || 'home';
      if (section.endsWith('_bg')) {
        return `
          <section class="cms-section-group" data-cms-page="${page}" ${page !== activePage ? 'hidden' : ''}>
            <h3 class="cms-section-heading">${escapeHtml(CMS_SECTION_LABELS[section] || 'Page Background Picture')}</h3>
            ${renderBgEditorMarkup(page, `bg_image_${page}`, `bg_pos_${page}`, `bg_zoom_${page}`, `bg_opacity_${page}`, rows)}
          </section>`;
      }
      if (section === 'hero_card') {
        return `
          <section class="cms-section-group" data-cms-page="${page}" ${page !== activePage ? 'hidden' : ''}>
            <h3 class="cms-section-heading">${escapeHtml(CMS_SECTION_LABELS[section] || section)}</h3>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="cms-hero_carousel_interval">Auto-Swipe Interval (seconds, 0 = manual)</label>
              <div class="cms-speed-control">
                <button type="button" class="btn btn-secondary btn-sm" data-hero-interval-step="-1" title="Faster (decrease seconds)">Faster (−)</button>
                <input type="number" id="cms-hero_carousel_interval" class="form-input cms-speed-input" min="0" max="60" step="1" value="${heroIntervalSec}" />
                <span class="cms-speed-unit">sec</span>
                <button type="button" class="btn btn-secondary btn-sm" data-hero-interval-step="1" title="Slower (increase seconds)">Slower (+)</button>
              </div>
              <span class="form-hint" style="margin-top:0.25rem;display:block;font-size:0.75rem;color:var(--color-text-muted);">Automatically swipes left every N seconds when 2 or more products are added.</span>
            </div>
            <div id="cms-hero-slides-list" class="cms-hero-slides-list">
              ${renderHeroSlidesHTML()}
            </div>
            <button type="button" class="btn btn-secondary btn-sm btn-block" id="cms-add-hero-slide-btn">+ Add Featured Product</button>
          </section>`;
      }

      const sectionBg = SECTION_BG_KEYS[section];
      const bgKeysSet = sectionBg ? new Set([sectionBg.imageKey, sectionBg.posKey, sectionBg.zoomKey, sectionBg.opacityKey]) : null;
      const fieldsHtml = rows
        .filter(
          (row) =>
            (!bgKeysSet || !bgKeysSet.has(row.key)) &&
            !row.key.endsWith('_style') &&
            !row.key.endsWith('_opacity')
        )
        .map((row) => {
          if (row.content_type === 'textarea') {
            return `
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="cms-${escapeHtml(row.key)}">${escapeHtml(row.label || row.key)}</label>
                <textarea id="cms-${escapeHtml(row.key)}" class="form-textarea" rows="3" data-cms-input="${escapeHtml(row.key)}" data-cms-type="textarea">${escapeHtml(row.value)}</textarea>
                ${renderTextStyleToolbar(row.key, initialMap[`${row.key}_style`] || '')}
              </div>`;
          }
          if (row.content_type === 'image') {
            const cleanVal = (row.value || '').trim();
            const opacityKey = `${row.key}_opacity`;
            const rawImgOp = Number(initialMap[opacityKey]);
            const imgOp = Number.isFinite(rawImgOp) ? Math.min(1, Math.max(0.05, rawImgOp)) : 1;
            return `
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label">${escapeHtml(row.label || row.key)}</label>
                <input type="hidden" id="cms-${escapeHtml(row.key)}" value="${escapeHtml(cleanVal)}" data-cms-input="${escapeHtml(row.key)}" data-cms-type="image" />
                <div class="cms-upload-card">
                  <div class="cms-upload-thumb" id="cms-thumb-${escapeHtml(row.key)}">
                    ${
                      cleanVal
                        ? `<img src="${escapeHtml(cleanVal)}" alt="${escapeHtml(row.label || row.key)}" style="width:100%;height:100%;object-fit:cover;opacity:${imgOp};" />`
                        : `<div class="media-placeholder" aria-hidden="true"></div>`
                    }
                  </div>
                  <div class="cms-upload-actions">
                    <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                      Upload Photo
                      <input type="file" accept="image/*" hidden data-cms-upload="${escapeHtml(row.key)}" />
                    </label>
                    <button type="button" class="btn btn-sm btn-danger-outline" data-cms-clear="${escapeHtml(row.key)}">Remove</button>
                  </div>
                </div>
                <div class="cms-img-opacity-row">
                  <label class="cms-opacity-label" for="cms-${escapeHtml(opacityKey)}">Image Opacity</label>
                  <input type="range" id="cms-${escapeHtml(opacityKey)}" class="cms-opacity-range" min="0.05" max="1" step="0.05" value="${imgOp.toFixed(2)}" data-img-opacity-for="${escapeHtml(row.key)}" data-cms-input="${escapeHtml(opacityKey)}" data-cms-type="text" />
                  <span class="admin-zoom-readout" id="cms-opacity-readout-${escapeHtml(row.key)}">${Math.round(imgOp * 100)}%</span>
                </div>
              </div>`;
          }
          if (row.key === 'promo_speed') {
            const spd = Math.min(60, Math.max(5, Number(row.value) || 18));
            return `
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="cms-${escapeHtml(row.key)}">${escapeHtml(row.label || row.key)}</label>
                <div class="cms-speed-control">
                  <button type="button" class="btn btn-secondary btn-sm" data-speed-step="-2" title="Faster (decrease seconds)">Faster (−)</button>
                  <input type="number" id="cms-${escapeHtml(row.key)}" class="form-input cms-speed-input" min="5" max="60" step="1" value="${spd}" data-cms-input="${escapeHtml(row.key)}" data-cms-type="text" />
                  <span class="cms-speed-unit">sec</span>
                  <button type="button" class="btn btn-secondary btn-sm" data-speed-step="2" title="Slower (increase seconds)">Slower (+)</button>
                </div>
              </div>`;
          }
          return `
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="cms-${escapeHtml(row.key)}">${escapeHtml(row.label || row.key)}</label>
              <input type="text" id="cms-${escapeHtml(row.key)}" class="form-input" value="${escapeHtml(row.value)}" data-cms-input="${escapeHtml(row.key)}" data-cms-type="text" />
              ${renderTextStyleToolbar(row.key, initialMap[`${row.key}_style`] || '')}
            </div>`;
        })
        .join('');

      return `
        <section class="cms-section-group" data-cms-page="${page}" ${page !== activePage ? 'hidden' : ''}>
          <h3 class="cms-section-heading">${escapeHtml(CMS_SECTION_LABELS[section] || section)}</h3>
          ${fieldsHtml}
          ${sectionBg ? renderBgEditorMarkup(sectionBg.targetId, sectionBg.imageKey, sectionBg.posKey, sectionBg.zoomKey, sectionBg.opacityKey, rows, sectionBg.label) : ''}
        </section>`;
    })
    .join('');

  const buildCurrentCmsMap = (): LandingContentMap => {
    const map: LandingContentMap = { ...initialMap };
    container
      .querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-cms-input]')
      .forEach((input) => {
        const key = input.getAttribute('data-cms-input') || '';
        if (key) map[key] = input.value;
      });
    const first = heroSlides[0];
    map.hero_featured_items = JSON.stringify(heroSlides);
    map.hero_carousel_interval = String(heroIntervalSec);
    if (first) {
      map.hero_product_id = first.product_id;
      map.hero_badge_label = first.badge_label;
      map.hero_card_title = first.title;
      map.hero_card_price = first.price;
    }
    return map;
  };

  const previewFrame = document.getElementById('cms-preview-frame') as HTMLIFrameElement | null;

  const pushFullPreviewToFrame = () => {
    const win = previewFrame?.contentWindow;
    if (!win) return;
    win.postMessage({ type: 'shopyeah:cms-preview', content: buildCurrentCmsMap() }, window.location.origin);
  };

  const syncAllPreviewInputs = () => {
    container
      .querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-cms-input]')
      .forEach((input) => {
        const key = input.getAttribute('data-cms-input') || '';
        const type = input.getAttribute('data-cms-type') || 'text';
        pushLivePreviewPatch(key, input.value, type);
      });
    pushFullPreviewToFrame();
  };

  const slidesListEl = document.getElementById('cms-hero-slides-list');
  const rerenderHeroSlidesAndSync = () => {
    if (slidesListEl) {
      slidesListEl.innerHTML = renderHeroSlidesHTML();
    }
    pushFullPreviewToFrame();
  };

  const syncHeroSlideStyle = (tokenStr: string) => {
    const [idxRaw, fieldRaw] = tokenStr.split(':');
    const idx = parseInt(idxRaw || '-1', 10);
    const styleField = fieldRaw as 'badge_style' | 'title_style' | 'price_style';
    if (idx < 0 || !heroSlides[idx] || !['badge_style', 'title_style', 'price_style'].includes(styleField)) return;

    const bar = slidesListEl?.querySelector<HTMLElement>(`[data-hero-style-bar="${tokenStr}"]`);
    if (!bar) return;
    const fontEl = bar.querySelector<HTMLSelectElement>('[data-hero-style-font]');
    const sizeEl = bar.querySelector<HTMLInputElement>('[data-hero-style-size]');
    const colorEl = bar.querySelector<HTMLInputElement>('[data-hero-style-color]');

    const payload: Record<string, string | number> = {};
    if (fontEl && fontEl.value && fontEl.value !== 'default') {
      payload.font = fontEl.value;
    }
    const sz = Number(sizeEl?.value);
    if (sizeEl?.value && Number.isFinite(sz) && sz >= 10 && sz <= 96) {
      payload.size = Math.round(sz);
    }
    if (colorEl && colorEl.dataset.colorActive === '1' && /^#[0-9a-fA-F]{6}$/.test(colorEl.value)) {
      payload.color = colorEl.value.toLowerCase();
    }

    if (Object.keys(payload).length) {
      heroSlides[idx][styleField] = JSON.stringify(payload);
    } else {
      delete heroSlides[idx][styleField];
    }
    pushFullPreviewToFrame();
  };

  slidesListEl?.addEventListener('change', (e) => {
    const target = e.target as HTMLElement;
    const styleToken = target.getAttribute('data-hero-style-font');
    if (styleToken) {
      syncHeroSlideStyle(styleToken);
      return;
    }
    if (!target.matches('select[data-hero-slide-field="product_id"]')) return;
    const select = target as HTMLSelectElement;
    const idx = parseInt(select.getAttribute('data-hero-slide-idx') || '-1', 10);
    if (idx < 0 || !heroSlides[idx]) return;
    heroSlides[idx].product_id = select.value.trim();

    const selected = adminProducts.find((p) => String(p.id) === select.value.trim());
    if (selected) {
      heroSlides[idx].title = selected.name;
      heroSlides[idx].price = `₱${Number(selected.price).toLocaleString('en-PH')}`;
      if (selected.metadata?.badge) {
        heroSlides[idx].badge_label = selected.metadata.badge;
      }
      const titleEl = document.getElementById(`cms-hero-title-${idx}`) as HTMLInputElement | null;
      const priceEl = document.getElementById(`cms-hero-price-${idx}`) as HTMLInputElement | null;
      const badgeEl = document.getElementById(`cms-hero-badge-${idx}`) as HTMLInputElement | null;
      if (titleEl) titleEl.value = heroSlides[idx].title;
      if (priceEl) priceEl.value = heroSlides[idx].price;
      if (badgeEl) badgeEl.value = heroSlides[idx].badge_label;
    }
    pushFullPreviewToFrame();
  });

  slidesListEl?.addEventListener('input', (e) => {
    const target = e.target as HTMLInputElement;
    const sizeToken = target.getAttribute('data-hero-style-size');
    if (sizeToken) {
      syncHeroSlideStyle(sizeToken);
      return;
    }
    const colorToken = target.getAttribute('data-hero-style-color');
    if (colorToken) {
      target.dataset.colorActive = '1';
      syncHeroSlideStyle(colorToken);
      return;
    }
    const field = target.getAttribute('data-hero-slide-field') as keyof HeroFeaturedItem | null;
    const idx = parseInt(target.getAttribute('data-hero-slide-idx') || '-1', 10);
    if (!field || field === 'product_id' || idx < 0 || !heroSlides[idx]) return;
    heroSlides[idx][field] = target.value;
    pushFullPreviewToFrame();
  });

  slidesListEl?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const styleResetBtn = target.closest<HTMLButtonElement>('[data-hero-style-reset]');
    if (styleResetBtn) {
      const tokenStr = styleResetBtn.getAttribute('data-hero-style-reset') || '';
      const bar = slidesListEl.querySelector<HTMLElement>(`[data-hero-style-bar="${tokenStr}"]`);
      if (bar) {
        const fontEl = bar.querySelector<HTMLSelectElement>('[data-hero-style-font]');
        const sizeEl = bar.querySelector<HTMLInputElement>('[data-hero-style-size]');
        const colorEl = bar.querySelector<HTMLInputElement>('[data-hero-style-color]');
        if (fontEl) fontEl.value = 'default';
        if (sizeEl) sizeEl.value = '';
        if (colorEl) {
          colorEl.value = '#1e293b';
          colorEl.dataset.colorActive = '0';
        }
        syncHeroSlideStyle(tokenStr);
      }
      return;
    }
    const moveBtn = target.closest<HTMLButtonElement>('[data-hero-move]');
    if (moveBtn) {
      const idx = parseInt(moveBtn.getAttribute('data-hero-move') || '-1', 10);
      const dir = parseInt(moveBtn.getAttribute('data-dir') || '0', 10);
      const nextIdx = idx + dir;
      if (idx >= 0 && nextIdx >= 0 && nextIdx < heroSlides.length) {
        const [moved] = heroSlides.splice(idx, 1);
        heroSlides.splice(nextIdx, 0, moved);
        rerenderHeroSlidesAndSync();
      }
      return;
    }

    const removeBtn = target.closest<HTMLButtonElement>('[data-hero-remove]');
    if (removeBtn) {
      if (heroSlides.length <= 1) return;
      const idx = parseInt(removeBtn.getAttribute('data-hero-remove') || '-1', 10);
      if (idx >= 0 && idx < heroSlides.length) {
        heroSlides.splice(idx, 1);
        rerenderHeroSlidesAndSync();
      }
    }
  });

  document.getElementById('cms-add-hero-slide-btn')?.addEventListener('click', () => {
    const usedIds = new Set(heroSlides.map((s) => s.product_id));
    const nextProd =
      adminProducts.find((p) => !usedIds.has(String(p.id))) || adminProducts[0];
    const newId = `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    heroSlides.push({
      id: newId,
      product_id: nextProd ? String(nextProd.id) : '1',
      badge_label: nextProd?.metadata?.badge || 'Featured Deal',
      title: nextProd?.name || 'Featured Gadget',
      price: nextProd ? `₱${Number(nextProd.price).toLocaleString('en-PH')}` : '₱0',
    });
    rerenderHeroSlidesAndSync();
  });

  const intervalInput = document.getElementById('cms-hero_carousel_interval') as HTMLInputElement | null;
  intervalInput?.addEventListener('input', () => {
    heroIntervalSec = parseHeroCarouselInterval(intervalInput.value);
    pushFullPreviewToFrame();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-hero-interval-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = Number(btn.getAttribute('data-hero-interval-step') || '0');
      const cur = intervalInput ? Number(intervalInput.value) || 0 : heroIntervalSec;
      const next = Math.min(60, Math.max(0, cur + delta));
      heroIntervalSec = next;
      if (intervalInput) intervalInput.value = String(next);
      pushFullPreviewToFrame();
    });
  });

  previewFrame?.addEventListener('load', () => {
    syncAllPreviewInputs();
    // Re-apply after async initCms() and fetchProducts() complete inside iframe
    setTimeout(syncAllPreviewInputs, 450);
    setTimeout(pushFullPreviewToFrame, 900);
  });

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    if ((event.data as { type?: string } | null)?.type === 'shopyeah:cms-preview-ready') {
      syncAllPreviewInputs();
    }
  });

  const pageLabels: Record<CmsPageKey, string> = {
    home: 'Home',
    products: 'Products',
    about: 'About Us',
    contact: 'Contact Us',
    auth: 'Sign/Sign out',
  };

  const switchStorefrontPage = (page: CmsPageKey) => {
    activePage = page;
    document.querySelectorAll<HTMLButtonElement>('[data-cms-page-tab]').forEach((tab) => {
      const isSelected = tab.getAttribute('data-cms-page-tab') === page;
      tab.classList.toggle('active', isSelected);
      tab.setAttribute('aria-selected', String(isSelected));
    });

    container.querySelectorAll<HTMLElement>('[data-cms-page]').forEach((sectionEl) => {
      sectionEl.hidden = sectionEl.getAttribute('data-cms-page') !== page;
    });

    const targetUrl = getPreviewUrlForPage(page);
    if (previewFrame && previewFrame.getAttribute('src') !== targetUrl) {
      previewFrame.src = targetUrl;
    }
    const previewLabel = document.getElementById('cms-preview-label');
    if (previewLabel) {
      previewLabel.textContent = `${isMobilePath() ? 'Mobile Storefront Preview' : 'Live Storefront Preview'} — ${pageLabels[page]}`;
    }
    const openLink = document.getElementById('cms-preview-open-link') as HTMLAnchorElement | null;
    if (openLink) {
      openLink.href = targetUrl;
    }
  };

  document.querySelectorAll<HTMLButtonElement>('[data-cms-page-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const pageAttr = tab.getAttribute('data-cms-page-tab');
      if (
        pageAttr === 'home' ||
        pageAttr === 'products' ||
        pageAttr === 'about' ||
        pageAttr === 'contact' ||
        pageAttr === 'auth'
      ) {
        switchStorefrontPage(pageAttr);
      }
    });
  });

  // Unified background image editor (Pages, Hero Banner & Sign/Sign out Banner)
  const parsePosPair = (raw: string): [number, number] => {
    const m = (raw || '').trim().match(/^(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/);
    if (!m) return [50, 50];
    return [
      Math.min(100, Math.max(0, Math.round(Number(m[1])))),
      Math.min(100, Math.max(0, Math.round(Number(m[2])))),
    ];
  };

  const getBgInputs = (targetId: string) => {
    const editor = container.querySelector<HTMLElement>(`[data-bg-editor="${targetId}"]`);
    const imgKey = editor?.dataset.bgImgKey || `bg_image_${targetId}`;
    const posKey = editor?.dataset.bgPosKey || `bg_pos_${targetId}`;
    const zoomKey = editor?.dataset.bgZoomKey || `bg_zoom_${targetId}`;
    const opacityKey = editor?.dataset.bgOpacityKey || `bg_opacity_${targetId}`;
    return {
      imgInput: document.getElementById(`cms-${imgKey}`) as HTMLInputElement | null,
      posInput: document.getElementById(`cms-${posKey}`) as HTMLInputElement | null,
      zoomInput: document.getElementById(`cms-${zoomKey}`) as HTMLInputElement | null,
      opacityInput: document.getElementById(`cms-${opacityKey}`) as HTMLInputElement | null,
    };
  };

  const syncBgEditorUI = (targetId: string) => {
    const { imgInput, posInput, zoomInput, opacityInput } = getBgInputs(targetId);
    const box = document.getElementById(`cms-bg-preview-${targetId}`);
    const controls = document.getElementById(`cms-bg-controls-${targetId}`);
    const opacityRow = document.getElementById(`cms-bg-opacity-row-${targetId}`);
    const opacityRange = document.getElementById(`cms-bg-opacity-range-${targetId}`) as HTMLInputElement | null;
    const opacityReadout = document.getElementById(`cms-bg-opacity-readout-${targetId}`);
    const hint = document.getElementById(`cms-bg-hint-${targetId}`);
    const clearBtn = container.querySelector<HTMLButtonElement>(`[data-bg-clear="${targetId}"]`);
    const readout = document.getElementById(`cms-bg-zoom-readout-${targetId}`);

    const url = (imgInput?.value || '').trim();
    const pos = (posInput?.value || '50% 50%').trim();
    const rawZoom = Number(zoomInput?.value);
    const zoom = Number.isFinite(rawZoom) ? Math.min(2.5, Math.max(1, rawZoom)) : 1;
    const rawOp = Number(opacityInput?.value);
    const opacity = Number.isFinite(rawOp) ? Math.min(1, Math.max(0.05, rawOp)) : 1;
    const hasImg = Boolean(url);

    if (box) {
      box.classList.toggle('has-image', hasImg);
      if (hasImg) {
        let img = box.querySelector<HTMLImageElement>('img');
        if (!img) {
          box.innerHTML = `<img src="${escapeHtml(url)}" alt="${escapeHtml(targetId)} background" draggable="false" />`;
          img = box.querySelector<HTMLImageElement>('img');
        } else if (img.getAttribute('src') !== url) {
          img.src = url;
        }
        if (img) {
          img.style.objectPosition = pos;
          img.style.transformOrigin = pos;
          img.style.transform = zoom !== 1 ? `scale(${zoom})` : 'none';
          img.style.opacity = String(opacity);
        }
      } else {
        box.innerHTML = `<span class="cms-bg-empty-label">No background picture set. Upload one below to customize.</span>`;
      }
    }
    if (controls) controls.hidden = !hasImg;
    if (opacityRow) opacityRow.hidden = !hasImg;
    if (opacityRange) opacityRange.value = opacity.toFixed(2);
    if (opacityReadout) opacityReadout.textContent = `${Math.round(opacity * 100)}%`;
    if (hint) hint.hidden = !hasImg;
    if (clearBtn) clearBtn.hidden = !hasImg;
    if (readout) readout.textContent = `${Math.round(zoom * 100)}%`;

    pushFullPreviewToFrame();
  };

  container.querySelectorAll<HTMLInputElement>('[data-bg-upload]').forEach((fileInput) => {
    fileInput.addEventListener('change', async () => {
      const targetId = fileInput.getAttribute('data-bg-upload');
      const file = fileInput.files?.[0];
      if (!file || !targetId) return;
      try {
        showToast('Uploading background picture…', 'info');
        const url = await uploadSiteAsset(file, 'cms-bg');
        const { imgInput, posInput, zoomInput, opacityInput } = getBgInputs(targetId);
        if (imgInput) imgInput.value = url;
        if (posInput && !posInput.value) posInput.value = '50% 50%';
        if (zoomInput && !zoomInput.value) zoomInput.value = '1.00';
        if (opacityInput && !opacityInput.value) opacityInput.value = '1.00';
        syncBgEditorUI(targetId);
        showToast('Background picture uploaded! Click Publish to save.', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
      } finally {
        fileInput.value = '';
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bg-clear]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-bg-clear');
      if (!targetId) return;
      const { imgInput, posInput, zoomInput, opacityInput } = getBgInputs(targetId);
      if (imgInput) imgInput.value = '';
      if (posInput) posInput.value = '50% 50%';
      if (zoomInput) zoomInput.value = '1.00';
      if (opacityInput) opacityInput.value = '1.00';
      syncBgEditorUI(targetId);
      showToast('Background picture removed. Click Publish to save.', 'info');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bg-zoom-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-bg-target');
      const step = Number(btn.getAttribute('data-bg-zoom-step') || '0');
      if (!targetId || !step) return;
      const { zoomInput } = getBgInputs(targetId);
      const cur = Number(zoomInput?.value) || 1;
      const next = Math.min(2.5, Math.max(1, Number((cur + step).toFixed(2))));
      if (zoomInput) zoomInput.value = next.toFixed(2);
      syncBgEditorUI(targetId);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bg-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-bg-reset');
      if (!targetId) return;
      const { posInput, zoomInput, opacityInput } = getBgInputs(targetId);
      if (posInput) posInput.value = '50% 50%';
      if (zoomInput) zoomInput.value = '1.00';
      if (opacityInput) opacityInput.value = '1.00';
      syncBgEditorUI(targetId);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-bg-opacity-range]').forEach((range) => {
    range.addEventListener('input', () => {
      const targetId = range.getAttribute('data-bg-opacity-range');
      if (!targetId) return;
      const { opacityInput } = getBgInputs(targetId);
      const val = Math.min(1, Math.max(0.05, Number(range.value) || 1));
      if (opacityInput) opacityInput.value = val.toFixed(2);
      syncBgEditorUI(targetId);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-img-opacity-for]').forEach((range) => {
    range.addEventListener('input', () => {
      const imgKey = range.getAttribute('data-img-opacity-for') || '';
      const val = Math.min(1, Math.max(0.05, Number(range.value) || 1));
      const readout = document.getElementById(`cms-opacity-readout-${imgKey}`);
      if (readout) readout.textContent = `${Math.round(val * 100)}%`;
      const thumbImg = document.querySelector<HTMLImageElement>(`#cms-thumb-${imgKey} img`);
      if (thumbImg) thumbImg.style.opacity = String(val);
      pushFullPreviewToFrame();
    });
  });

  const syncFieldStyle = (key: string) => {
    const hiddenEl = document.getElementById(`cms-${key}_style`) as HTMLInputElement | null;
    const fontEl = container.querySelector<HTMLSelectElement>(`[data-style-font="${key}"]`);
    const sizeEl = container.querySelector<HTMLInputElement>(`[data-style-size="${key}"]`);
    const colorEl = container.querySelector<HTMLInputElement>(`[data-style-color="${key}"]`);
    if (!hiddenEl) return;

    const payload: Record<string, string | number> = {};
    if (fontEl && fontEl.value && fontEl.value !== 'default') {
      payload.font = fontEl.value;
    }
    const sz = Number(sizeEl?.value);
    if (sizeEl?.value && Number.isFinite(sz) && sz >= 10 && sz <= 96) {
      payload.size = Math.round(sz);
    }
    if (colorEl && colorEl.dataset.colorActive === '1' && /^#[0-9a-fA-F]{6}$/.test(colorEl.value)) {
      payload.color = colorEl.value.toLowerCase();
    }

    const nextJson = Object.keys(payload).length ? JSON.stringify(payload) : '';
    hiddenEl.value = nextJson;
    pushLivePreviewPatch(`${key}_style`, nextJson, 'json');
    pushFullPreviewToFrame();
  };

  container.querySelectorAll<HTMLSelectElement>('[data-style-font]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const key = sel.getAttribute('data-style-font');
      if (key) syncFieldStyle(key);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-style-size]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const key = inp.getAttribute('data-style-size');
      if (key) syncFieldStyle(key);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-style-color]').forEach((inp) => {
    inp.addEventListener('input', () => {
      inp.dataset.colorActive = '1';
      const key = inp.getAttribute('data-style-color');
      if (key) syncFieldStyle(key);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-style-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-style-reset');
      if (!key) return;
      const fontEl = container.querySelector<HTMLSelectElement>(`[data-style-font="${key}"]`);
      const sizeEl = container.querySelector<HTMLInputElement>(`[data-style-size="${key}"]`);
      const colorEl = container.querySelector<HTMLInputElement>(`[data-style-color="${key}"]`);
      if (fontEl) fontEl.value = 'default';
      if (sizeEl) sizeEl.value = '';
      if (colorEl) {
        colorEl.value = '#1e293b';
        colorEl.dataset.colorActive = '0';
      }
      syncFieldStyle(key);
    });
  });

  if (!container.dataset.bgDragBound) {
    container.dataset.bgDragBound = 'true';
    let bgDraggingTarget: string | null = null;
    let bgStartX = 0;
    let bgStartY = 0;
    let bgOriginX = 50;
    let bgOriginY = 50;

    container.addEventListener('pointerdown', (e) => {
      const box = (e.target as HTMLElement).closest<HTMLElement>('[data-bg-preview]');
      if (!box || !box.classList.contains('has-image')) return;
      const targetId = box.getAttribute('data-bg-preview');
      if (!targetId) return;
      const { posInput } = getBgInputs(targetId);
      const [ox, oy] = parsePosPair(posInput?.value || '50% 50%');
      bgDraggingTarget = targetId;
      bgStartX = e.clientX;
      bgStartY = e.clientY;
      bgOriginX = ox;
      bgOriginY = oy;
      box.classList.add('is-dragging');
      try {
        box.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    });

    container.addEventListener('pointermove', (e) => {
      if (!bgDraggingTarget) return;
      const box = document.getElementById(`cms-bg-preview-${bgDraggingTarget}`);
      if (!box) return;
      const rect = box.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dxPct = ((e.clientX - bgStartX) / rect.width) * 100;
      const dyPct = ((e.clientY - bgStartY) / rect.height) * 100;
      const nextX = Math.min(100, Math.max(0, Math.round(bgOriginX - dxPct)));
      const nextY = Math.min(100, Math.max(0, Math.round(bgOriginY - dyPct)));
      const { posInput } = getBgInputs(bgDraggingTarget);
      if (posInput) posInput.value = `${nextX}% ${nextY}%`;
      syncBgEditorUI(bgDraggingTarget);
    });

    const stopBgDrag = (e: PointerEvent) => {
      if (!bgDraggingTarget) return;
      const box = document.getElementById(`cms-bg-preview-${bgDraggingTarget}`);
      box?.classList.remove('is-dragging');
      try {
        if (box?.hasPointerCapture(e.pointerId)) {
          box.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }
      bgDraggingTarget = null;
    };

    container.addEventListener('pointerup', stopBgDrag);
    container.addEventListener('pointercancel', stopBgDrag);
  }

  container.querySelectorAll<HTMLButtonElement>('[data-speed-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = Number(btn.getAttribute('data-speed-step') || '0');
      const speedInput = document.getElementById('cms-promo_speed') as HTMLInputElement | null;
      if (!speedInput) return;
      const next = Math.min(60, Math.max(5, (Number(speedInput.value) || 18) + delta));
      speedInput.value = String(next);
      pushLivePreviewPatch('promo_speed', String(next), 'text');
    });
  });

  container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-cms-input]').forEach((input) => {
    const onFieldChange = () => {
      const key = input.getAttribute('data-cms-input') || '';
      const type = input.getAttribute('data-cms-type') || 'text';
      pushLivePreviewPatch(key, input.value, type);
    };
    input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', onFieldChange);
  });

  const syncHeroPosFromSliders = () => {
    const px = parseInt((document.getElementById('cms-pos-x') as HTMLInputElement | null)?.value || '50', 10);
    const py = parseInt((document.getElementById('cms-pos-y') as HTMLInputElement | null)?.value || '50', 10);
    const val = `${px}% ${py}%`;
    const hiddenInput = document.getElementById('cms-hero_banner_position') as HTMLInputElement | null;
    if (hiddenInput) hiddenInput.value = val;
    const xv = document.getElementById('cms-pos-x-val');
    const yv = document.getElementById('cms-pos-y-val');
    if (xv) xv.textContent = `${px}%`;
    if (yv) yv.textContent = `${py}%`;
    const thumbImg = document.querySelector<HTMLImageElement>('#cms-thumb-hero_banner_url img');
    if (thumbImg) thumbImg.style.objectPosition = val;
    pushLivePreviewPatch('hero_banner_position', val, 'text');
  };

  document.getElementById('cms-pos-x')?.addEventListener('input', syncHeroPosFromSliders);
  document.getElementById('cms-pos-y')?.addEventListener('input', syncHeroPosFromSliders);
  container.querySelectorAll<HTMLButtonElement>('[data-cms-pos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [px, py] = (btn.getAttribute('data-cms-pos') || '50,50').split(',');
      const xEl = document.getElementById('cms-pos-x') as HTMLInputElement | null;
      const yEl = document.getElementById('cms-pos-y') as HTMLInputElement | null;
      if (xEl) xEl.value = px;
      if (yEl) yEl.value = py;
      syncHeroPosFromSliders();
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cms-clear]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-cms-clear') || '';
      const hiddenInput = document.getElementById(`cms-${key}`) as HTMLInputElement | null;
      const thumb = document.getElementById(`cms-thumb-${key}`);
      if (hiddenInput) hiddenInput.value = '';
      if (thumb) thumb.innerHTML = `<div class="media-placeholder" aria-hidden="true"></div>`;
      pushLivePreviewPatch(key, '', 'image');
      showToast('Image cleared. Click Publish to save.', 'info');
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-cms-upload]').forEach((fileInput) => {
    fileInput.addEventListener('change', async () => {
      const key = fileInput.getAttribute('data-cms-upload') || '';
      const file = fileInput.files?.[0];
      if (!file || !key) return;
      try {
        showToast('Uploading banner image…', 'info');
        const url = await uploadSiteAsset(file, 'cms');
        const hiddenInput = document.getElementById(`cms-${key}`) as HTMLInputElement | null;
        const thumb = document.getElementById(`cms-thumb-${key}`);
        if (hiddenInput) hiddenInput.value = url;
        if (thumb) {
          thumb.innerHTML = `<img src="${escapeHtml(url)}" alt="${escapeHtml(key)}" style="width:100%;height:100%;object-fit:cover;" />`;
        }
        pushLivePreviewPatch(key, url, 'image');
        showToast('Image uploaded! Click Publish to save.', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
      }
    });
  });

  // Mobile CMS Edit / Preview toggle
  const setMobileCmsView = (mode: 'edit' | 'preview') => {
    const controls = document.querySelector<HTMLElement>('.cms-controls-pane');
    const preview = document.querySelector<HTMLElement>('.cms-preview-pane');
    const pageTabs = document.querySelector<HTMLElement>('.cms-page-tabs-mobile');
    document.querySelectorAll<HTMLButtonElement>('[data-cms-view-toggle]').forEach((b) => {
      const isActive = b.getAttribute('data-cms-view-toggle') === mode;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-pressed', String(isActive));
    });
    if (controls && preview) {
      controls.hidden = mode === 'preview';
      preview.hidden = mode !== 'preview';
      if (mode === 'preview') {
        syncAllPreviewInputs();
      }
    }
    if (pageTabs) {
      pageTabs.hidden = false;
    }
  };

  if (document.querySelector('[data-cms-view-toggle]')) {
    setMobileCmsView('edit');
  }

  document.querySelectorAll<HTMLButtonElement>('[data-cms-view-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-cms-view-toggle') === 'preview' ? 'preview' : 'edit';
      setMobileCmsView(mode);
    });
  });

  const publishBtn = document.getElementById('cms-publish-btn') as HTMLButtonElement | null;
  publishBtn?.addEventListener('click', async () => {
    const updates: Array<{ key: string; section: string; label: string; content_type: string; value: string }> = [];
    const seenUpdateKeys = new Set<string>();

    container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-cms-input]').forEach((input) => {
      const key = input.getAttribute('data-cms-input') || '';
      if (!key || seenUpdateKeys.has(key)) return;
      const existing = cmsRows.find((r) => r.key === key);
      if (existing) {
        seenUpdateKeys.add(key);
        updates.push({
          key,
          section: existing.section,
          label: existing.label,
          content_type: existing.content_type,
          value: input.value,
        });
      } else if (key.endsWith('_opacity')) {
        const parentKey = key.replace(/_opacity$/, '');
        const parentRow = cmsRows.find((r) => r.key === parentKey);
        seenUpdateKeys.add(key);
        updates.push({
          key,
          section: parentRow?.section || 'general',
          label: `${parentRow?.label || parentKey} Opacity`,
          content_type: 'text',
          value: input.value,
        });
      } else if (key.endsWith('_style')) {
        if (!input.value.trim()) return;
        const parentKey = key.replace(/_style$/, '');
        const parentRow = cmsRows.find((r) => r.key === parentKey);
        seenUpdateKeys.add(key);
        updates.push({
          key,
          section: parentRow?.section || 'general',
          label: `${parentRow?.label || parentKey} Style`,
          content_type: 'json',
          value: input.value,
        });
      }
    });

    const currentMap = buildCurrentCmsMap();
    const heroKeys = [
      'hero_featured_items',
      'hero_carousel_interval',
      'hero_product_id',
      'hero_badge_label',
      'hero_card_title',
      'hero_card_price',
    ];
    for (const hKey of heroKeys) {
      const def = cmsRows.find((r) => r.key === hKey) || DEFAULT_CMS_FIELDS.find((d) => d.key === hKey);
      if (def && !seenUpdateKeys.has(hKey)) {
        seenUpdateKeys.add(hKey);
        updates.push({
          key: hKey,
          section: def.section,
          label: def.label,
          content_type: def.content_type,
          value: currentMap[hKey] ?? def.value,
        });
      }
    }

    if (!publishBtn) return;
    const prevLabel = publishBtn.textContent || 'Publish / Save Changes';
    publishBtn.disabled = true;
    publishBtn.textContent = 'Publishing…';

    const { error: upsertErr } = await supabase
      .from('landing_page_content')
      .upsert(updates, { onConflict: 'key' });

    publishBtn.disabled = false;
    publishBtn.textContent = prevLabel;

    if (upsertErr) {
      showToast(upsertErr.message, 'error');
      return;
    }

    invalidateCache(CACHE_KEYS.CMS, 'session');
    if (previewFrame?.contentWindow) previewFrame.contentWindow.location.reload();
    showToast('Storefront changes published live!', 'success');
  });
}

/* ==========================================================================
   Admin Profile & Settings (admin/profile.html & admin/mobile/profile.html)
   ========================================================================== */

function formatAdminDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

function initAdminProfilePage(profile: Profile): void {
  const form = document.getElementById('admin-profile-form') as HTMLFormElement | null;
  if (!form) return;

  const nameInput = document.getElementById('admin-prof-name') as HTMLInputElement;
  const phoneInput = document.getElementById('admin-prof-phone') as HTMLInputElement;
  const emailInput = document.getElementById('admin-prof-email') as HTMLInputElement;
  const avatarInput = document.getElementById('admin-prof-avatar-url') as HTMLInputElement;
  const avatarPreview = document.getElementById('admin-prof-avatar-preview');
  const heroNameEl = document.getElementById('admin-prof-hero-name');
  const heroEmailEl = document.getElementById('admin-prof-hero-email');
  const memberSinceEl = document.getElementById('admin-prof-member-since');
  const updatedAtEl = document.getElementById('admin-prof-updated-at');
  const accountIdEl = document.getElementById('admin-prof-account-id');

  const syncHeroMeta = (p: Profile) => {
    const display = p.full_name?.trim() || p.email.split('@')[0];
    if (heroNameEl) heroNameEl.textContent = display;
    if (heroEmailEl) heroEmailEl.textContent = p.email;
    if (memberSinceEl) memberSinceEl.textContent = formatAdminDate(p.created_at);
    if (updatedAtEl) updatedAtEl.textContent = formatAdminDate(p.updated_at);
    if (accountIdEl) accountIdEl.textContent = p.id ? `${p.id.slice(0, 8)}…${p.id.slice(-4)}` : '—';
  };

  nameInput.value = profile.full_name || '';
  phoneInput.value = profile.phone || '';
  emailInput.value = profile.email || '';
  avatarInput.value = profile.avatar_url || '';
  syncHeroMeta(profile);

  const renderPreview = (url: string, name: string) => {
    const editBtn = document.getElementById('admin-prof-avatar-edit') as HTMLButtonElement | null;
    if (editBtn) editBtn.hidden = !url;
    if (!avatarPreview) return;
    const initials = (name || 'AD')
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    avatarPreview.innerHTML = url
      ? `<img src="${escapeHtml(url)}" alt="Admin Avatar">`
      : escapeHtml(initials || 'AD');
  };
  renderPreview(profile.avatar_url, profile.full_name);

  const persistAdminAvatar = async (url: string) => {
    const { data: updated, error } = await supabase
      .from('profiles')
      .update({ avatar_url: url })
      .eq('id', profile.id)
      .select('*')
      .single();
    if (error) {
      throw new Error(error.message);
    }
    avatarInput.value = url;
    if (updated) {
      currentAdminProfile = updated as Profile;
      setCachedProfile(currentAdminProfile);
      renderAdminIdentity(currentAdminProfile);
      syncHeroMeta(currentAdminProfile);
      renderPreview(currentAdminProfile.avatar_url, currentAdminProfile.full_name);
    } else {
      renderPreview(url, nameInput.value.trim());
    }
  };

  avatarInput.addEventListener('input', () => {
    renderPreview(avatarInput.value.trim(), nameInput.value.trim());
  });

  nameInput.addEventListener('input', () => {
    const display = nameInput.value.trim() || profile.email.split('@')[0];
    if (heroNameEl) heroNameEl.textContent = display;
    if (!avatarInput.value.trim()) {
      renderPreview('', display);
    }
  });

  document.getElementById('admin-prof-avatar-clear')?.addEventListener('click', async () => {
    try {
      await persistAdminAvatar('');
      showToast('Profile photo removed.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove photo.', 'error');
    }
  });

  document.getElementById('admin-prof-avatar-edit')?.addEventListener('click', () => {
    const currentUrl = avatarInput.value.trim();
    if (!currentUrl) return;
    openAvatarCropModal(currentUrl, {
      title: 'Edit Admin Profile Picture',
      onSave: async (croppedFile) => {
        const url = await saveUserAvatar(croppedFile);
        await persistAdminAvatar(url);
        showToast('Profile picture updated!', 'success');
      },
    });
  });

  document.getElementById('admin-prof-avatar-file')?.addEventListener('change', (e) => {
    const inputEl = e.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    if (!file) return;
    inputEl.value = '';
    openAvatarCropModal(file, {
      title: 'Edit Admin Profile Picture',
      onSave: async (croppedFile) => {
        const url = await saveUserAvatar(croppedFile);
        await persistAdminAvatar(url);
        showToast('Profile picture updated!', 'success');
      },
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById('admin-prof-save-btn') as HTMLButtonElement | null;
    const prevText = saveBtn?.textContent || 'Save Profile Changes';
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
    }

    const { data: updated, error } = await supabase
      .from('profiles')
      .update({
        full_name: nameInput.value.trim(),
        phone: phoneInput.value.trim(),
        avatar_url: avatarInput.value.trim(),
      })
      .eq('id', profile.id)
      .select('*')
      .single();

    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = prevText;
    }

    if (error) {
      showToast(error.message, 'error');
      return;
    }
    if (updated) {
      currentAdminProfile = updated as Profile;
      setCachedProfile(currentAdminProfile);
      renderAdminIdentity(currentAdminProfile);
      syncHeroMeta(currentAdminProfile);
      renderPreview(currentAdminProfile.avatar_url, currentAdminProfile.full_name);
    }
    showToast('Admin profile updated!', 'success');
  });

  document.querySelectorAll<HTMLButtonElement>('[data-admin-pwd-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-admin-pwd-toggle') || '';
      const input = document.getElementById(targetId) as HTMLInputElement | null;
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', String(show));
    });
  });

  document.getElementById('admin-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPwdInput = document.getElementById('admin-pwd-current') as HTMLInputElement;
    const newPwdInput = document.getElementById('admin-pwd-new') as HTMLInputElement;
    const confirmPwdInput = document.getElementById('admin-pwd-confirm') as HTMLInputElement | null;
    const currentPwd = currentPwdInput.value;
    const newPwd = newPwdInput.value;
    const confirmPwd = confirmPwdInput ? confirmPwdInput.value : newPwd;

    if (!currentPwd || newPwd.length < 8) {
      showToast('Enter current password and a new password (8+ chars).', 'error');
      return;
    }

    if (confirmPwd !== newPwd) {
      showToast('New password and confirmation do not match.', 'error');
      confirmPwdInput?.focus();
      return;
    }

    const pwdBtn = document.getElementById('admin-pwd-save-btn') as HTMLButtonElement | null;
    const prevText = pwdBtn?.textContent || 'Update Password';
    if (pwdBtn) {
      pwdBtn.disabled = true;
      pwdBtn.textContent = 'Updating…';
    }

    const { error: verifyErr } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password: currentPwd,
    });
    if (verifyErr) {
      if (pwdBtn) {
        pwdBtn.disabled = false;
        pwdBtn.textContent = prevText;
      }
      showToast('Current password is incorrect.', 'error');
      return;
    }

    const { error: updateErr } = await supabase.auth.updateUser({ password: newPwd });
    if (pwdBtn) {
      pwdBtn.disabled = false;
      pwdBtn.textContent = prevText;
    }
    if (updateErr) {
      showToast(updateErr.message, 'error');
      return;
    }
    currentPwdInput.value = '';
    newPwdInput.value = '';
    if (confirmPwdInput) confirmPwdInput.value = '';
    showToast('Password updated!', 'success');
  });
}

/* ==========================================================================
   Admin Bootstrapper
   ========================================================================== */

async function initCurrentAdminPage(profile: Profile): Promise<void> {
  initAdminDashboard();
  initAdminProductsPage();
  initAdminOrdersPage();
  initAdminLedgerPage();
  initAdminUsersPage(profile.id);
  initAdminSupportPage();
  await initCmsEditorPage();
  initAdminProfilePage(profile);
}

function refreshCachedAdminPage(search: string, searchChanged: boolean): void {
  if (document.getElementById('stat-total-products')) {
    renderAllDashboardViews(computeAdminStatsFromMemory());
    void loadDashboardData(false);
  }
  if (document.getElementById('admin-product-form')) {
    if (adminProducts.length > 0) renderProductsList();
    void loadDashboardData(false);
  }
  if (document.getElementById('admin-orders-tbody') || document.getElementById('admin-orders-cards')) {
    const statusParam = new URLSearchParams(search).get('status');
    const stageSelect = document.getElementById('admin-order-stage-filter') as HTMLSelectElement | null;
    if (statusParam && ['all', 'processing', 'shipped', 'delivered', 'cancelled'].includes(statusParam)) {
      activeOrderStage = statusParam;
      if (stageSelect) stageSelect.value = statusParam;
    } else if (searchChanged) {
      activeOrderStage = 'all';
      if (stageSelect) stageSelect.value = 'all';
    }
    renderOrdersList();
    void loadDashboardData(false);
  }
  if (document.getElementById('admin-ledger-tbody') || document.getElementById('admin-ledger-cards')) {
    renderLedgerList();
    void loadDashboardData(false);
  }
  if (document.getElementById('admin-users-tbody') || document.getElementById('admin-users-cards')) {
    if (adminUsers.length > 0) renderUsersList();
    else void loadAdminUsers();
  }
  if (document.getElementById('admin-support-tbody') || document.getElementById('admin-support-cards')) {
    if (adminSupportMessages.length > 0) renderSupportList();
    else void loadAdminSupportMessages();
  }
}

async function initAdminApp(): Promise<void> {
  if (initMobileRedirect()) return;
  initLinkPrefetch();

  const cachedProfile = getCachedProfileSync();
  if (cachedProfile && cachedProfile.role === 'admin') {
    currentAdminProfile = cachedProfile;
    document.body.classList.remove('admin-loading');
    renderAdminIdentity(cachedProfile);
  }

  const profile = await requireAdmin();
  if (!profile) return;

  currentAdminProfile = profile;
  setCachedProfile(profile);
  document.body.classList.remove('admin-loading');
  renderAdminIdentity(profile);

  const handleLogout = async () => {
    await signOutUser();
    window.location.href = getAuthPageUrl();
  };

  document.getElementById('admin-logout-btn')?.addEventListener('click', handleLogout);
  document.querySelectorAll<HTMLButtonElement>('[data-admin-logout]').forEach((btn) => {
    btn.addEventListener('click', handleLogout);
  });

  // Mobile bottom tabs or store view link adaptation
  const storeLink = document.getElementById('admin-view-store-link') as HTMLAnchorElement | null;
  if (storeLink && isMobilePath()) {
    storeLink.href = '/mobile/index.html';
  }

  const shell = getPageShell(window.location.pathname);
  if (shell === 'admin-desktop' || shell === 'admin-mobile') {
    await initPageCacheRouter({
      shell,
      onPageActivate: async (ctx: PageActivationContext) => {
        if (!ctx.isCachedHit) {
          await initCurrentAdminPage(profile);
        } else {
          refreshCachedAdminPage(ctx.search, ctx.searchChanged);
        }
      },
    });
  } else {
    await initCurrentAdminPage(profile);
  }
}

/* ==========================================================================
   Active Users Directory & Details Modal (users.html & mobile/users.html)
   ========================================================================== */

function formatUserAddress(addr?: Profile['default_address']): string {
  if (!addr) return 'No address saved';
  const parts = [addr.street, addr.barangay, addr.city, addr.province, addr.zip]
    .map((s) => (s || '').trim())
    .filter(Boolean);
  return parts.length ? parts.join(', ') : 'No address saved';
}

function formatDateTimePH(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getUserInitials(u: Pick<AdminUserSummary, 'full_name' | 'email'>): string {
  const src = (u.full_name || u.email || 'U').trim();
  const parts = src.split(/[\s@]+/).filter(Boolean);
  return (parts[0]?.[0] || 'U').concat(parts[1]?.[0] || '').toUpperCase();
}

function openUserDetailModal(user: AdminUserSummary): void {
  const modal = document.getElementById('admin-user-detail-modal');
  const body = document.getElementById('admin-user-detail-body');
  if (!modal || !body) return;

  const display = user.full_name?.trim() || user.email.split('@')[0] || 'User';
  const code = formatCustomerCode(user);
  const fullAddr = formatUserAddress(user.default_address);
  const avatarHtml = user.avatar_url
    ? `<img src="${escapeHtml(user.avatar_url)}" alt="${escapeHtml(display)}" style="width:100%;height:100%;object-fit:cover;">`
    : escapeHtml(getUserInitials(user));

  const recentOrdersHtml =
    user.recent_orders && user.recent_orders.length > 0
      ? `<div class="admin-user-orders-list">
          ${user.recent_orders
            .map(
              (o) => `
            <div class="admin-user-order-row">
              <div>
                <strong>${escapeHtml(o.tracking_id)}</strong>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(new Date(o.created_at).toLocaleDateString('en-PH'))} • ${escapeHtml(o.order_status)}</div>
              </div>
              <div style="text-align:right;">
                <strong>${formatPeso(o.total_amount)}</strong>
                <div><span class="ledger-status-pill ledger-status-${escapeHtml(o.payment_status)}">${escapeHtml(o.payment_status)}</span></div>
              </div>
            </div>`
            )
            .join('')}
        </div>`
      : `<p style="font-size:0.85rem;color:var(--color-text-muted);margin:0;">No orders placed yet.</p>`;

  body.innerHTML = `
    <div class="admin-user-detail-head">
      <div class="admin-profile-avatar-preview" style="width:64px;height:64px;font-size:1.3rem;">${avatarHtml}</div>
      <div style="min-width:0;flex:1;">
        <h2 class="modal-title" id="admin-user-detail-title" style="margin-bottom:0.2rem;text-align:left;">${escapeHtml(display)}</h2>
        <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
          <span class="admin-mono-id">${escapeHtml(code)}</span>
          <span class="admin-role-pill is-${escapeHtml(user.role)}">${escapeHtml(user.role)}</span>
          <span class="admin-health-pill is-ok">Active</span>
        </div>
      </div>
    </div>

    <dl class="admin-meta-list" style="margin-top:0.85rem;">
      <div class="admin-meta-row"><dt>Email</dt><dd>${escapeHtml(user.email || '—')}</dd></div>
      <div class="admin-meta-row"><dt>Phone</dt><dd>${escapeHtml(user.phone || 'Not provided')}</dd></div>
      <div class="admin-meta-row"><dt>Delivery Address</dt><dd style="max-width:65%;">${escapeHtml(fullAddr)}</dd></div>
      <div class="admin-meta-row"><dt>Joined</dt><dd>${escapeHtml(formatDateTimePH(user.created_at))}</dd></div>
      <div class="admin-meta-row"><dt>Last Sign-In</dt><dd>${escapeHtml(formatDateTimePH(user.last_sign_in_at))}</dd></div>
      <div class="admin-meta-row"><dt>Total Orders</dt><dd>${user.orders_count}</dd></div>
      <div class="admin-meta-row"><dt>Total Spent</dt><dd>${formatPeso(user.total_spent)}</dd></div>
    </dl>

    <div style="margin-top:1rem;">
      <h3 style="font-size:0.86rem;font-weight:700;color:var(--color-primary-dark);margin-bottom:0.5rem;">Recent Orders</h3>
      ${recentOrdersHtml}
    </div>

    <div style="margin-top:1.15rem;padding-top:0.9rem;border-top:1px solid var(--color-border);display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;">
      ${
        user.id === currentAdminUserId
          ? `<span style="font-size:0.8rem;color:var(--color-text-muted);">Signed in as this admin account</span>`
          : `<button type="button" class="btn btn-sm" id="admin-deactivate-user-btn" style="background:#dc2626;color:#fff;border-color:#dc2626;">Deactivate Account</button>`
      }
      <button type="button" class="btn btn-secondary btn-sm" id="admin-user-detail-done">Close</button>
    </div>
  `;

  document.getElementById('admin-user-detail-done')?.addEventListener('click', () => {
    modal.classList.remove('is-active');
  });

  const deactivateBtn = document.getElementById('admin-deactivate-user-btn') as HTMLButtonElement | null;
  deactivateBtn?.addEventListener('click', async () => {
    if (!window.confirm(`Deactivate "${display}" (${user.email})? They will no longer be able to sign in.`)) {
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      showToast('Session expired. Please sign in again.', 'error');
      return;
    }
    deactivateBtn.disabled = true;
    deactivateBtn.textContent = 'Deactivating…';
    try {
      const res = await fetch('/api/admin-actions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'deactivate-user', userId: user.id }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Could not deactivate account.');
      }
      adminUsers = adminUsers.filter((u) => u.id !== user.id);
      setCached(CACHE_KEYS.ADMIN_USERS, adminUsers, 'session');
      modal.classList.remove('is-active');
      renderUsersList(activeUserQuery);
      showToast(`Account "${display}" deactivated.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to deactivate account.', 'error');
      deactivateBtn.disabled = false;
      deactivateBtn.textContent = 'Deactivate Account';
    }
  });

  modal.classList.add('is-active');
}

function renderUsersList(query = activeUserQuery): void {
  activeUserQuery = query;
  const tbody = document.getElementById('admin-users-tbody');
  const mobileList = document.getElementById('admin-users-cards');
  const totalEl = document.getElementById('users-total-count');
  const custEl = document.getElementById('users-customer-count');

  if (totalEl) totalEl.textContent = String(adminUsers.length);
  if (custEl) custEl.textContent = String(adminUsers.filter((u) => u.role === 'customer').length);

  if (!tbody && !mobileList) return;

  const q = query.trim().toLowerCase();
  const filtered = adminUsers.filter((u) => {
    if (activeUserRoleFilter !== 'all' && u.role !== activeUserRoleFilter) return false;
    if (!q) return true;
    const code = formatCustomerCode(u).toLowerCase();
    const addr = formatUserAddress(u.default_address).toLowerCase();
    return (
      (u.full_name || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.phone || '').toLowerCase().includes(q) ||
      code.includes(q) ||
      addr.includes(q)
    );
  });

  if (tbody) {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--color-text-muted);padding:2rem;">No active users match your search.</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map((u) => {
          const display = u.full_name?.trim() || u.email.split('@')[0] || 'User';
          const code = formatCustomerCode(u);
          const avatar = u.avatar_url
            ? `<img src="${escapeHtml(u.avatar_url)}" alt="${escapeHtml(display)}" style="width:100%;height:100%;object-fit:cover;">`
            : escapeHtml(getUserInitials(u));
          return `
            <tr>
              <td>
                <div style="display:flex;align-items:center;gap:0.65rem;">
                  <div class="admin-avatar-sm" style="flex-shrink:0;">${avatar}</div>
                  <div>
                    <strong>${escapeHtml(display)}</strong>
                    <div class="admin-mono-id" style="color:var(--color-text-muted);">${escapeHtml(code)}</div>
                  </div>
                </div>
              </td>
              <td>
                <div>${escapeHtml(u.email)}</div>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(u.phone || 'No phone')}</div>
              </td>
              <td><span class="admin-role-pill is-${escapeHtml(u.role)}">${escapeHtml(u.role)}</span></td>
              <td>
                <strong>${u.orders_count} order${u.orders_count === 1 ? '' : 's'}</strong>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${formatPeso(u.total_spent)}</div>
              </td>
              <td style="font-size:0.82rem;color:var(--color-text-muted);">${escapeHtml(formatDateTimePH(u.last_sign_in_at || u.created_at))}</td>
              <td>
                <button type="button" class="btn btn-secondary btn-sm" data-view-user="${escapeHtml(u.id)}">View Details</button>
              </td>
            </tr>`;
        })
        .join('');
    }
  }

  if (mobileList) {
    if (!filtered.length) {
      mobileList.innerHTML = `<p style="text-align:center;color:var(--color-text-muted);padding:1.5rem;">No active users match your search.</p>`;
    } else {
      mobileList.innerHTML = filtered
        .map((u) => {
          const display = u.full_name?.trim() || u.email.split('@')[0] || 'User';
          const code = formatCustomerCode(u);
          return `
            <article class="admin-mobile-card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;margin-bottom:0.35rem;">
                <div style="min-width:0;">
                  <strong style="font-size:0.95rem;">${escapeHtml(display)}</strong>
                  <div style="font-size:0.75rem;color:var(--color-text-muted);overflow-wrap:anywhere;">${escapeHtml(code)} • ${escapeHtml(u.email)}</div>
                </div>
                <span class="admin-role-pill is-${escapeHtml(u.role)}">${escapeHtml(u.role)}</span>
              </div>
              <div style="font-size:0.8rem;color:var(--color-text-muted);margin-bottom:0.55rem;">
                ${u.orders_count} order${u.orders_count === 1 ? '' : 's'} • ${formatPeso(u.total_spent)} • Active: ${escapeHtml(formatDateTimePH(u.last_sign_in_at || u.created_at))}
              </div>
              <button type="button" class="btn btn-secondary btn-sm btn-block" data-view-user="${escapeHtml(u.id)}">View Details</button>
            </article>`;
        })
        .join('');
    }
  }

  document.querySelectorAll<HTMLButtonElement>('[data-view-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = btn.getAttribute('data-view-user') || '';
      const user = adminUsers.find((u) => u.id === uid);
      if (user) openUserDetailModal(user);
    });
  });
}

async function loadAdminUsers(forceRefresh = false): Promise<void> {
  if (!forceRefresh) {
    const cached = getCached<AdminUserSummary[]>(CACHE_KEYS.ADMIN_USERS, 2 * 60 * 1000, 'session');
    if (cached) {
      adminUsers = cached;
      renderUsersList();
    }
  }

  const token = await getAccessToken();
  if (!token) return;

  const res = await fetch('/api/admin-actions?view=users', {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);

  if (res && res.ok) {
    const json = (await res.json()) as { users?: AdminUserSummary[] };
    adminUsers = json.users || [];
    setCached(CACHE_KEYS.ADMIN_USERS, adminUsers, 'session');
    renderUsersList();
    return;
  }

  // Fallback to direct profiles query via admin RLS if API is unavailable
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false });
  if (!error && data) {
    adminUsers = (data as Profile[]).map((p) => ({
      ...p,
      last_sign_in_at: null,
      email_confirmed_at: null,
      orders_count: 0,
      total_spent: 0,
      last_order_at: null,
      recent_orders: [],
    }));
    renderUsersList();
  }
}

let currentAdminUserId = '';

function initAdminUsersPage(adminUserId = ''): void {
  currentAdminUserId = adminUserId;
  const hasUsersView = Boolean(
    document.getElementById('admin-users-tbody') || document.getElementById('admin-users-cards')
  );
  if (!hasUsersView) return;

  const modal = document.getElementById('admin-user-detail-modal');
  document.getElementById('admin-user-modal-close')?.addEventListener('click', () => modal?.classList.remove('is-active'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('is-active');
  });

  const addModal = document.getElementById('admin-add-user-modal');
  const addForm = document.getElementById('admin-add-user-form') as HTMLFormElement | null;
  const addErr = document.getElementById('admin-add-user-error');
  const addSubmit = document.getElementById('admin-create-user-submit') as HTMLButtonElement | null;
  const closeAddModal = () => {
    addModal?.classList.remove('is-active');
    if (addErr) {
      addErr.hidden = true;
      addErr.textContent = '';
    }
  };

  document.getElementById('admin-add-user-btn')?.addEventListener('click', () => {
    addForm?.reset();
    if (addErr) {
      addErr.hidden = true;
      addErr.textContent = '';
    }
    addModal?.classList.add('is-active');
    window.setTimeout(() => (document.getElementById('new-user-name') as HTMLInputElement | null)?.focus(), 50);
  });
  document.getElementById('admin-add-user-close')?.addEventListener('click', closeAddModal);
  document.getElementById('admin-add-user-cancel')?.addEventListener('click', closeAddModal);
  addModal?.addEventListener('click', (e) => {
    if (e.target === addModal) closeAddModal();
  });

  addForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (addErr) {
      addErr.hidden = true;
      addErr.textContent = '';
    }

    const fullName = (document.getElementById('new-user-name') as HTMLInputElement | null)?.value.trim() || '';
    const email = (document.getElementById('new-user-email') as HTMLInputElement | null)?.value.trim() || '';
    const roleVal = (document.getElementById('new-user-role') as HTMLSelectElement | null)?.value === 'admin' ? 'admin' : 'customer';
    const phone = (document.getElementById('new-user-phone') as HTMLInputElement | null)?.value.trim() || '';
    const password = (document.getElementById('new-user-password') as HTMLInputElement | null)?.value || '';

    const showFormError = (msg: string) => {
      if (addErr) {
        addErr.textContent = msg;
        addErr.hidden = false;
      }
    };

    if (fullName.length < 2) {
      showFormError('Full name must be at least 2 characters.');
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showFormError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      showFormError('Password must be at least 8 characters.');
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      showFormError('Session expired. Please sign in again.');
      return;
    }

    if (addSubmit) {
      addSubmit.disabled = true;
      addSubmit.textContent = 'Creating…';
    }
    try {
      const res = await fetch('/api/admin-actions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'create-user',
          fullName,
          email,
          phone,
          role: roleVal,
          password,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { user?: AdminUserSummary; error?: string };
      if (!res.ok || !json.user) {
        throw new Error(json.error || 'Could not create user.');
      }
      adminUsers = [json.user, ...adminUsers];
      setCached(CACHE_KEYS.ADMIN_USERS, adminUsers, 'session');
      closeAddModal();
      renderUsersList(activeUserQuery);
      showToast(`Created ${roleVal} account for "${fullName}".`, 'success');
    } catch (err) {
      showFormError(err instanceof Error ? err.message : 'Could not create user.');
    } finally {
      if (addSubmit) {
        addSubmit.disabled = false;
        addSubmit.textContent = 'Create User';
      }
    }
  });

  document.getElementById('admin-user-search')?.addEventListener('input', (e) => {
    renderUsersList((e.target as HTMLInputElement).value);
  });

  document.getElementById('admin-user-role-filter')?.addEventListener('change', (e) => {
    activeUserRoleFilter = (e.target as HTMLSelectElement).value;
    renderUsersList(activeUserQuery);
  });

  void loadAdminUsers();
}

/* ==========================================================================
   Contact Support Inbox & Detail Modal (support.html & mobile/support.html)
   ========================================================================== */

function formatSupportStatusLabel(status: ContactMessageStatus | string): string {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'resolved') return 'Resolved';
  return 'Open';
}

function formatSupportStatusClass(status: ContactMessageStatus | string): string {
  if (status === 'resolved') return 'is-ok';
  if (status === 'in_progress') return 'ledger-status-pending';
  return 'ledger-status-paid';
}

function openSupportDetailModal(msg: ContactMessageRow): void {
  const modal = document.getElementById('admin-support-detail-modal');
  const body = document.getElementById('admin-support-detail-body');
  if (!modal || !body) return;

  const mailtoSubject = encodeURIComponent(
    `Re: SHOPYEAH Support${msg.order_number ? ` (${msg.order_number})` : ''}`
  );
  const mailtoHref = `mailto:${encodeURIComponent(msg.customer_email)}?subject=${mailtoSubject}`;

  body.innerHTML = `
    <div style="margin-bottom:0.85rem;">
      <h2 class="modal-title" id="admin-support-detail-title" style="text-align:left;margin-bottom:0.25rem;">${escapeHtml(msg.customer_name)}</h2>
      <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
        <a href="${mailtoHref}" style="font-size:0.85rem;color:var(--color-primary);font-weight:600;">${escapeHtml(msg.customer_email)}</a>
        ${msg.order_number ? `<span class="admin-mono-id">Order: ${escapeHtml(msg.order_number)}</span>` : ''}
        <span class="ledger-status-pill ${formatSupportStatusClass(msg.status)}">${escapeHtml(formatSupportStatusLabel(msg.status))}</span>
      </div>
    </div>

    <div style="font-size:0.78rem;color:var(--color-text-muted);margin-bottom:0.75rem;">
      Received: ${escapeHtml(formatDateTimePH(msg.created_at))}
    </div>

    <div style="padding:0.85rem 1rem;border-radius:var(--radius-sm);background:var(--color-bg);border:1px solid var(--color-border);margin-bottom:1rem;white-space:pre-wrap;font-size:0.9rem;line-height:1.55;color:var(--color-text);">${escapeHtml(msg.message)}</div>

    <form id="admin-support-update-form" novalidate>
      <div class="form-group">
        <label class="form-label" for="support-modal-status">Ticket Status</label>
        <select id="support-modal-status" class="form-select">
          <option value="open" ${msg.status === 'open' ? 'selected' : ''}>Open</option>
          <option value="in_progress" ${msg.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
          <option value="resolved" ${msg.status === 'resolved' ? 'selected' : ''}>Resolved</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="support-modal-note">Admin Notes (Internal)</label>
        <textarea id="support-modal-note" class="form-textarea" rows="2" placeholder="Record reply or resolution notes...">${escapeHtml(msg.admin_note || '')}</textarea>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.65rem;flex-wrap:wrap;margin-top:1rem;">
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <a href="${mailtoHref}" class="btn btn-secondary btn-sm">Reply via Email</a>
          <button type="button" class="btn btn-sm btn-danger-outline" id="support-modal-delete">Delete</button>
        </div>
        <button type="submit" class="btn btn-primary btn-sm" id="support-modal-save">Save Update</button>
      </div>
    </form>
  `;

  document.getElementById('admin-support-update-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const statusSel = document.getElementById('support-modal-status') as HTMLSelectElement | null;
    const noteEl = document.getElementById('support-modal-note') as HTMLTextAreaElement | null;
    const saveBtn = document.getElementById('support-modal-save') as HTMLButtonElement | null;
    const nextStatus = (statusSel?.value || 'open') as ContactMessageStatus;
    const nextNote = noteEl?.value.trim() || '';

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
    }
    try {
      const token = await getAccessToken();
      let updatedMsg: ContactMessageRow | null = null;
      if (token) {
        const res = await fetch('/api/admin-actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            action: 'update-support-status',
            messageId: msg.id,
            supportStatus: nextStatus,
            adminNote: nextNote,
          }),
        }).catch(() => null);
        if (res && res.ok) {
          const json = (await res.json()) as { message?: ContactMessageRow };
          updatedMsg = json.message || null;
        }
      }
      if (!updatedMsg) {
        const { data, error } = await supabase
          .from('contact_messages')
          .update({ status: nextStatus, admin_note: nextNote })
          .eq('id', msg.id)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        updatedMsg = data as ContactMessageRow;
      }

      adminSupportMessages = adminSupportMessages.map((m) => (m.id === msg.id ? updatedMsg! : m));
      setCached(CACHE_KEYS.ADMIN_SUPPORT, adminSupportMessages, 'session');
      modal.classList.remove('is-active');
      renderSupportList(activeSupportQuery);
      showToast('Support inquiry updated!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update inquiry.', 'error');
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Update';
      }
    }
  });

  document.getElementById('support-modal-delete')?.addEventListener('click', async () => {
    if (!window.confirm(`Delete support message from "${msg.customer_name}"?`)) return;
    try {
      const token = await getAccessToken();
      let deletedViaApi = false;
      if (token) {
        const res = await fetch('/api/admin-actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ action: 'delete-support-message', messageId: msg.id }),
        }).catch(() => null);
        if (res && res.ok) deletedViaApi = true;
      }
      if (!deletedViaApi) {
        const { error } = await supabase.from('contact_messages').delete().eq('id', msg.id);
        if (error) throw new Error(error.message);
      }
      adminSupportMessages = adminSupportMessages.filter((m) => m.id !== msg.id);
      setCached(CACHE_KEYS.ADMIN_SUPPORT, adminSupportMessages, 'session');
      modal.classList.remove('is-active');
      renderSupportList(activeSupportQuery);
      showToast('Message deleted.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete message.', 'error');
    }
  });

  modal.classList.add('is-active');
}

function renderSupportList(query = activeSupportQuery): void {
  activeSupportQuery = query;
  const tbody = document.getElementById('admin-support-tbody');
  const mobileList = document.getElementById('admin-support-cards');
  const openEl = document.getElementById('support-open-count');
  const totalEl = document.getElementById('support-total-count');

  if (totalEl) totalEl.textContent = String(adminSupportMessages.length);
  if (openEl) openEl.textContent = String(adminSupportMessages.filter((m) => m.status !== 'resolved').length);

  if (!tbody && !mobileList) return;

  const q = query.trim().toLowerCase();
  const filtered = adminSupportMessages.filter((m) => {
    if (activeSupportStatusFilter !== 'all' && m.status !== activeSupportStatusFilter) return false;
    if (!q) return true;
    return (
      (m.customer_name || '').toLowerCase().includes(q) ||
      (m.customer_email || '').toLowerCase().includes(q) ||
      (m.order_number || '').toLowerCase().includes(q) ||
      (m.message || '').toLowerCase().includes(q)
    );
  });

  if (tbody) {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--color-text-muted);padding:2rem;">No contact support messages found.</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map((m) => {
          const preview = m.message.length > 72 ? `${m.message.slice(0, 72)}…` : m.message;
          return `
            <tr>
              <td>
                <strong>${escapeHtml(m.customer_name)}</strong>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(m.customer_email)}</div>
              </td>
              <td><span class="admin-mono-id">${escapeHtml(m.order_number || '—')}</span></td>
              <td style="max-width:300px;font-size:0.85rem;color:var(--color-text);">${escapeHtml(preview)}</td>
              <td><span class="ledger-status-pill ${formatSupportStatusClass(m.status)}">${escapeHtml(formatSupportStatusLabel(m.status))}</span></td>
              <td style="font-size:0.82rem;color:var(--color-text-muted);white-space:nowrap;">${escapeHtml(formatDateTimePH(m.created_at))}</td>
              <td>
                <button type="button" class="btn btn-secondary btn-sm" data-view-support="${escapeHtml(m.id)}">View</button>
              </td>
            </tr>`;
        })
        .join('');
    }
  }

  if (mobileList) {
    if (!filtered.length) {
      mobileList.innerHTML = `<p style="text-align:center;color:var(--color-text-muted);padding:1.5rem;">No contact support messages found.</p>`;
    } else {
      mobileList.innerHTML = filtered
        .map((m) => {
          const preview = m.message.length > 95 ? `${m.message.slice(0, 95)}…` : m.message;
          return `
            <article class="admin-mobile-card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;margin-bottom:0.35rem;">
                <div style="min-width:0;">
                  <strong style="font-size:0.95rem;">${escapeHtml(m.customer_name)}</strong>
                  <div style="font-size:0.75rem;color:var(--color-text-muted);overflow-wrap:anywhere;">${escapeHtml(m.customer_email)}</div>
                </div>
                <span class="ledger-status-pill ${formatSupportStatusClass(m.status)}">${escapeHtml(formatSupportStatusLabel(m.status))}</span>
              </div>
              <p style="font-size:0.82rem;color:var(--color-text);margin:0.35rem 0 0.5rem;">${escapeHtml(preview)}</p>
              <div style="font-size:0.75rem;color:var(--color-text-muted);margin-bottom:0.55rem;">
                ${m.order_number ? `Order: ${escapeHtml(m.order_number)} • ` : ''}${escapeHtml(formatDateTimePH(m.created_at))}
              </div>
              <button type="button" class="btn btn-secondary btn-sm btn-block" data-view-support="${escapeHtml(m.id)}">View &amp; Manage</button>
            </article>`;
        })
        .join('');
    }
  }

  document.querySelectorAll<HTMLButtonElement>('[data-view-support]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-view-support') || '';
      const msg = adminSupportMessages.find((m) => m.id === id);
      if (msg) openSupportDetailModal(msg);
    });
  });
}

async function loadAdminSupportMessages(forceRefresh = false): Promise<void> {
  if (!forceRefresh) {
    const cached = getCached<ContactMessageRow[]>(CACHE_KEYS.ADMIN_SUPPORT, 60 * 1000, 'session');
    if (cached) {
      adminSupportMessages = cached;
      renderSupportList();
    }
  }

  let apiError = '';
  const token = await getAccessToken();
  if (token) {
    const res = await fetch('/api/admin-actions?view=support', {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (res && res.ok) {
      const json = (await res.json()) as { messages?: ContactMessageRow[] };
      adminSupportMessages = json.messages || [];
      setCached(CACHE_KEYS.ADMIN_SUPPORT, adminSupportMessages, 'session');
      renderSupportList();
      return;
    }
    if (res && !res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      apiError = errJson.error || `HTTP ${res.status}`;
    }
  }

  const { data, error } = await supabase
    .from('contact_messages')
    .select('*')
    .order('created_at', { ascending: false });
  if (!error && data) {
    adminSupportMessages = data as ContactMessageRow[];
    setCached(CACHE_KEYS.ADMIN_SUPPORT, adminSupportMessages, 'session');
    renderSupportList();
    return;
  }

  const msg = error?.message || apiError || 'Could not load support messages.';
  const tbody = document.getElementById('admin-support-tbody');
  const mobileList = document.getElementById('admin-support-cards');
  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--color-sale-text);padding:2rem;">${escapeHtml(msg)}</td></tr>`;
  }
  if (mobileList) {
    mobileList.innerHTML = `<p style="text-align:center;color:var(--color-sale-text);padding:1.5rem;">${escapeHtml(msg)}</p>`;
  }
  showToast(msg, 'error');
}

function initAdminSupportPage(): void {
  const hasSupportView = Boolean(
    document.getElementById('admin-support-tbody') || document.getElementById('admin-support-cards')
  );
  if (!hasSupportView) return;

  const modal = document.getElementById('admin-support-detail-modal');
  document.getElementById('admin-support-modal-close')?.addEventListener('click', () => modal?.classList.remove('is-active'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('is-active');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal?.classList.contains('is-active')) {
      modal.classList.remove('is-active');
    }
  });

  document.getElementById('admin-support-search')?.addEventListener('input', (e) => {
    renderSupportList((e.target as HTMLInputElement).value);
  });

  document.getElementById('admin-support-status-filter')?.addEventListener('change', (e) => {
    activeSupportStatusFilter = (e.target as HTMLSelectElement).value;
    renderSupportList(activeSupportQuery);
  });

  document.getElementById('admin-support-refresh-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('admin-support-refresh-btn') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
    }
    try {
      await loadAdminSupportMessages(true);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Refresh';
      }
    }
  });

  void loadAdminSupportMessages();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void initAdminApp());
  } else {
    void initAdminApp();
  }
}
