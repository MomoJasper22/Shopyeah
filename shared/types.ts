export type UserRole = 'admin' | 'customer';

export type PaymentMethod = 'paymongo' | 'cod';
export type PaymentStatus = 'pending' | 'paid' | 'failed';
export type OrderStatus = 'processing' | 'shipped' | 'delivered' | 'cancelled';

export interface SavedAddress {
  street?: string;
  barangay?: string;
  city?: string;
  province?: string;
  zip?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  avatar_url: string | null;
  default_address: SavedAddress;
  role: UserRole;
  created_at: string;
  updated_at?: string;
}

export interface ProductOptionValue {
  label: string;
  hex?: string;
  delta?: number;
  default?: boolean;
}

export interface ProductOptionGroup {
  name: string;
  kind: 'color' | 'chip';
  values: ProductOptionValue[];
}

export interface Product {
  id: number;
  name: string;
  description: string;
  price: number;
  original_price: number | null;
  stock: number;
  category: string;
  badge: string | null;
  rating: number;
  reviews_count: number;
  options: ProductOptionGroup[];
  image_url: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ComputedVariant {
  key: string;
  title: string;
  price: number;
  original_price: number | null;
  variant_label: string;
}

export interface CartItem {
  product_id: number;
  key: string;
  name: string;
  category: string;
  price: number;
  original_price: number | null;
  image_url: string;
  quantity: number;
  variant_label: string;
  selections: Record<string, number>;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: number | null;
  product_name: string;
  variant_label: string;
  quantity: number;
  unit_price: number;
}

export interface Order {
  id: string;
  order_number: string;
  user_id: string;
  recipient_name: string;
  phone: string;
  shipping_address: string;
  promo_code: string | null;
  discount_amount: number;
  shipping_fee: number;
  total_amount: number;
  paymongo_checkout_id: string | null;
  payment_method: string;
  payment_status: PaymentStatus;
  order_status: OrderStatus;
  created_at: string;
  order_items?: OrderItem[];
}

export interface SiteContentSection {
  section_key: string;
  title: string;
  subtitle: string;
  body_text: string;
  button_text: string;
  button_link: string;
  image_url: string;
  extra_json: Record<string, unknown>;
  updated_at?: string;
}

export interface CheckoutItemPayload {
  product_id: number;
  quantity: number;
  selections?: Record<string, number>;
}

export interface CheckoutRequestPayload {
  items: CheckoutItemPayload[];
  recipient_name: string;
  phone: string;
  shipping_address: string;
  promo_code?: string;
  payment_method: PaymentMethod;
  return_base_path?: string;
}

export interface CheckoutResponsePayload {
  order_id: string;
  order_number: string;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  total_amount: number;
  checkout_url?: string;
}

export const PRICING_CONSTANTS = {
  FREE_SHIPPING_THRESHOLD: 1500,
  STANDARD_SHIPPING_FEE: 120,
  VALID_PROMO_CODE: 'SHOPYEAH100',
  PROMO_DISCOUNT_AMOUNT: 100,
  COD_MAX_AMOUNT: 15000,
  MAX_QTY_PER_ITEM: 10,
} as const;

export const CATEGORIES = [
  'Smartphones',
  'Laptops',
  'Audio',
  'Tablets',
  'Wearables',
  'Accessories',
  'Gaming',
] as const;
