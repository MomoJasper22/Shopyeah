export type UserRole = 'admin' | 'customer';

export type PaymentStatus = 'pending' | 'paid' | 'failed';
export type FulfillmentStatus = 'processing' | 'shipped' | 'delivered' | 'cancelled';

export interface DeliveryAddress {
  street?: string;
  barangay?: string;
  city?: string;
  province?: string;
  zip?: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  avatar_url: string | null;
  role: UserRole;
  default_address: DeliveryAddress;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  price: number;
  original_price: number | null;
  badge: string | null;
  image_url: string | null;
  stock: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CartItem {
  productId: string;
  slug: string;
  name: string;
  price: number;
  image_url: string | null;
  quantity: number;
  stock: number;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  image_url: string | null;
}

export interface Order {
  id: string;
  order_number: string;
  user_id: string;
  customer_name: string;
  customer_phone: string;
  shipping_address: string;
  payment_method: string;
  promo_code: string | null;
  discount_amount: number;
  shipping_fee: number;
  total_amount: number;
  paymongo_checkout_id: string | null;
  paymongo_payment_id: string | null;
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  created_at: string;
  updated_at: string;
  order_items?: OrderItem[];
}

export interface SiteContentBlock<T = Record<string, unknown>> {
  key: string;
  section_label: string;
  content: T;
  is_visible: boolean;
  sort_order: number;
  updated_by?: string | null;
  updated_at?: string;
}

export interface AnnouncementContent {
  text: string;
  promo_code: string;
}

export interface HeroContent {
  headline: string;
  highlight: string;
  description: string;
  primary_cta_label: string;
  primary_cta_href: string;
  secondary_cta_label: string;
  secondary_cta_href: string;
  featured_eyebrow: string;
  featured_title: string;
  featured_price_label: string;
  featured_cta_label: string;
  featured_image_url: string;
}

export interface TrustBadgeItem {
  title: string;
  description: string;
}

export interface TrustBadgesContent {
  items: TrustBadgeItem[];
}

export interface CategoryDisplayItem {
  name: string;
  subtitle: string;
}

export interface CategoriesContent {
  title: string;
  subtitle: string;
  cta_label: string;
  items: CategoryDisplayItem[];
}

export interface FeaturedSectionContent {
  title: string;
  subtitle: string;
  cta_label: string;
}

export interface BrandDiscoveryContent {
  title: string;
  description: string;
  primary_cta_label: string;
  secondary_cta_label: string;
}

export interface AboutStoryContent {
  tag: string;
  title: string;
  description: string;
  mission_title: string;
  mission_text: string;
  vision_title: string;
  vision_text: string;
}

export interface FooterContactContent {
  brand_description: string;
  email: string;
  mobile: string;
  telephone: string;
  hours: string;
  copyright: string;
}

export interface StoreSettings {
  store_name: string;
  currency_symbol: string;
  free_shipping_threshold: number;
  standard_shipping_fee: number;
  promo_code: string;
  promo_discount_amount: number;
}
