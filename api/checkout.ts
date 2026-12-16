import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { randomInt } from 'node:crypto';

function generateAlnumCode(prefix: string, length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars[randomInt(0, chars.length)];
  }
  return `${prefix}-${code}`;
}

const FREE_SHIPPING_THRESHOLD = 1500;
const STANDARD_SHIPPING_FEE = 120;
const VALID_PROMO_CODE = 'SHOPYEAH100';
const PROMO_DISCOUNT_AMOUNT = 100;
const COD_MAX_AMOUNT = 5000;

interface CheckoutRequestItem {
  productId: number;
  quantity: number;
  options?: Record<string, string>;
  heroDeal?: boolean;
  heroSlideId?: string;
}

interface HeroFeaturedItemRow {
  id: string;
  product_id: string;
  price: string;
}

interface OptionValue {
  label: string;
  delta?: number;
  default?: boolean;
  image_url?: string;
  description?: string;
  stock?: number;
}

interface OptionGroup {
  name: string;
  kind: 'color' | 'chip';
  values: OptionValue[];
}

interface VariantCombination {
  options: Record<string, string>;
  price?: number;
  stock?: number;
  image_url?: string;
  description?: string;
}

interface ProductRow {
  id: number;
  product_code?: string | null;
  name: string;
  price: number;
  image_url: string;
  stock: number;
  metadata: {
    max_cart_qty?: number | null;
    max_buy_qty?: number | null;
    options_config?: {
      title?: string;
      groups?: OptionGroup[];
      variants?: VariantCombination[];
    };
  } | null;
}

function parsePositiveIntLimit(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.floor(n);
}

function parsePesoPrice(raw?: string | number | null): number | null {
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

function parseHeroSlides(contentMap: Record<string, string>): HeroFeaturedItemRow[] {
  const rawJson = (contentMap.hero_featured_items || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const slides: HeroFeaturedItemRow[] = [];
        parsed.forEach((entry, idx) => {
          if (!entry || typeof entry !== 'object') return;
          const rec = entry as Record<string, unknown>;
          const productId = String(rec.product_id ?? '').trim();
          if (!productId) return;
          slides.push({
            id: String(rec.id || `slide-${idx + 1}`).trim() || `slide-${idx + 1}`,
            product_id: productId,
            price: String(rec.price ?? '').trim(),
          });
        });
        if (slides.length > 0) return slides;
      }
    } catch {
      /* fallback to legacy keys */
    }
  }

  if (contentMap.hero_product_id || contentMap.hero_card_price) {
    return [
      {
        id: 'slide-1',
        product_id: (contentMap.hero_product_id || '1').trim() || '1',
        price: (contentMap.hero_card_price || '').trim(),
      },
    ];
  }
  return [];
}

function slideMatchesProduct(slideProductId: string, product: ProductRow): boolean {
  const clean = slideProductId.trim().toUpperCase();
  if (!clean) return false;
  if (clean === String(product.id)) return true;
  const canonicalCode = (product.product_code || `P-${String(product.id).padStart(4, '0')}`).toUpperCase();
  return clean === canonicalCode;
}

function resolveHeroDealBasePrice(
  product: ProductRow,
  reqItem: CheckoutRequestItem,
  heroSlides: HeroFeaturedItemRow[]
): number | null {
  if (!reqItem.heroDeal || !heroSlides.length) return null;
  const slideId = (reqItem.heroSlideId || '').trim();
  const matched =
    (slideId
      ? heroSlides.find((s) => s.id === slideId && slideMatchesProduct(s.product_id, product))
      : undefined) ||
    heroSlides.find((s) => slideMatchesProduct(s.product_id, product));
  if (!matched) return null;
  return parsePesoPrice(matched.price);
}

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || '';
  const secretKey = process.env.SUPABASE_SECRET_KEY || '';
  if (!url || !secretKey) {
    throw new Error('Server Supabase configuration is missing.');
  }
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getPaymongoSecret(): { key: string; error?: string } {
  const key = (process.env.PAYMONGO_SECRET_KEY || '').trim().replace(/^['"]|['"]$/g, '');
  if (!key) {
    return { key: '', error: 'PAYMONGO_SECRET_KEY is not configured on the server.' };
  }
  if (!key.startsWith('sk_')) {
    return {
      key: '',
      error:
        'PAYMONGO_SECRET_KEY must be a PayMongo secret key (sk_test_... or sk_live_...), not a public key.',
    };
  }
  return { key };
}

function getOrigin(req: VercelRequest): string {
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && /^https?:\/\/[^/\s]+$/i.test(originHeader)) {
    return originHeader;
  }
  const proto =
    (typeof req.headers['x-forwarded-proto'] === 'string' && req.headers['x-forwarded-proto']) ||
    'https';
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) ||
    (typeof req.headers.host === 'string' && req.headers.host) ||
    'localhost:3000';
  return `${proto}://${host}`;
}

function findMatchingVariantCombination(
  variants: VariantCombination[] | undefined,
  selectedOptions: Record<string, string>
): VariantCombination | undefined {
  if (!Array.isArray(variants) || !variants.length) return undefined;
  return variants.find((combo) => {
    const entries = Object.entries(combo.options || {});
    if (!entries.length) return false;
    return entries.every(
      ([k, v]) => (selectedOptions[k] ?? selectedOptions[k.trim()] ?? '').trim() === String(v ?? '').trim()
    );
  });
}

function resolveCanonicalItem(
  product: ProductRow,
  requestedOptions: Record<string, string> = {},
  overrideBasePrice: number | null = null
) {
  const config = product.metadata?.options_config;
  const groups = config?.groups || [];
  const selectedOptions: Record<string, string> = {};
  const labels: string[] = [];
  let delta = 0;
  let optionImage = '';
  let optionStock: number | null = null;

  for (const group of groups) {
    const pickedLabel = requestedOptions[group.name];
    const match =
      group.values.find((v) => v.label === pickedLabel) ||
      group.values.find((v) => v.default) ||
      group.values[0];
    if (match) {
      selectedOptions[group.name] = match.label;
      labels.push(match.label);
      delta += Number(match.delta || 0);
      if (match.image_url && match.image_url.trim()) {
        if (!optionImage || group.kind === 'color') {
          optionImage = match.image_url.trim();
        }
      }
      if (typeof match.stock === 'number' && Number.isFinite(match.stock)) {
        optionStock = optionStock === null ? match.stock : Math.min(optionStock, match.stock);
      }
    }
  }

  const combo = findMatchingVariantCombination(config?.variants, selectedOptions);
  const productBase = Number(product.price);
  const normalUnitPrice =
    combo && typeof combo.price === 'number' && Number.isFinite(combo.price) && combo.price >= 0
      ? combo.price
      : Math.max(0, productBase + delta);

  const unitPrice =
    overrideBasePrice !== null
      ? Math.max(0, overrideBasePrice + (normalUnitPrice - productBase))
      : normalUnitPrice;

  const imageUrl = (combo?.image_url && combo.image_url.trim()) || optionImage || product.image_url || '';

  let availableStock = Math.max(0, Number(product.stock || 0));
  if (Array.isArray(config?.variants) && config!.variants!.length > 0) {
    availableStock =
      combo && typeof combo.stock === 'number' && Number.isFinite(combo.stock)
        ? Math.max(0, Math.floor(combo.stock))
        : 0;
  } else if (optionStock !== null) {
    availableStock = Math.max(0, Math.floor(optionStock));
  } else if (groups.length > 0) {
    // Mirrors Storefront & Admin Editor fallback when legacy groups exist without a persisted variants matrix:
    // only the first combination inherits product stock; unconfigured combinations have 0 stock.
    const isInitialFirstCombo = groups.every((g) => {
      const firstLabel = g.values[0]?.label?.trim() || '';
      return (selectedOptions[g.name] || '').trim() === firstLabel;
    });
    availableStock = isInitialFirstCombo ? Math.max(0, Number(product.stock || 0)) : 0;
  }

  const title = config?.title || product.name;
  return {
    productId: product.id,
    title,
    variantLabel: labels.join(', '),
    unitPrice,
    imageUrl,
    availableStock,
  };
}

function buildPaymongoLineItems(
  resolvedItems: Array<{ title: string; variantLabel: string; unitPrice: number; quantity: number }>,
  discountAmount: number,
  shippingFee: number
) {
  const lineItems: Array<{ currency: 'PHP'; amount: number; name: string; quantity: number }> = [];
  let remainingDiscount = Math.round(discountAmount);

  for (const item of resolvedItems) {
    const itemName = item.variantLabel ? `${item.title} (${item.variantLabel})` : item.title;
    const baseUnitPesos = Math.round(item.unitPrice);

    if (remainingDiscount > 0 && baseUnitPesos > 0) {
      if (item.quantity === 1) {
        const applied = Math.min(baseUnitPesos - 1, remainingDiscount);
        const netUnit = baseUnitPesos - applied;
        remainingDiscount -= applied;
        lineItems.push({
          currency: 'PHP',
          amount: netUnit * 100,
          name: itemName,
          quantity: 1,
        });
      } else {
        const applied = Math.min(baseUnitPesos - 1, remainingDiscount);
        remainingDiscount -= applied;
        lineItems.push({
          currency: 'PHP',
          amount: baseUnitPesos * 100,
          name: itemName,
          quantity: item.quantity - 1,
        });
        lineItems.push({
          currency: 'PHP',
          amount: (baseUnitPesos - applied) * 100,
          name: `${itemName} (Promo Applied)`,
          quantity: 1,
        });
      }
    } else {
      lineItems.push({
        currency: 'PHP',
        amount: baseUnitPesos * 100,
        name: itemName,
        quantity: item.quantity,
      });
    }
  }

  if (shippingFee > 0) {
    lineItems.push({
      currency: 'PHP',
      amount: Math.round(shippingFee) * 100,
      name: 'Nationwide Shipping Fee',
      quantity: 1,
    });
  }

  return lineItems;
}

async function decrementOrderStock(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  items: Array<{ product_id: number | null; quantity: number; variant_label?: string | null }>
) {
  for (const item of items) {
    if (!item.product_id) continue;
    const { data: prod } = await supabaseAdmin
      .from('products')
      .select('stock, metadata')
      .eq('id', item.product_id)
      .single();
    if (!prod || typeof prod.stock !== 'number') continue;

    let nextStock = Math.max(0, prod.stock - item.quantity);
    let metadataChanged = false;
    const metadata = (prod.metadata && typeof prod.metadata === 'object' ? structuredClone(prod.metadata) : null) as ProductRow['metadata'];
    const config = metadata?.options_config;
    const labels = (item.variant_label || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (config && labels.length) {
      const groups = config.groups || [];
      const selectedOptions: Record<string, string> = {};
      groups.forEach((group, idx) => {
        const byOrder = labels[idx];
        const match =
          group.values.find((v) => v.label === byOrder) ||
          group.values.find((v) => labels.includes(v.label));
        if (match) {
          selectedOptions[group.name] = match.label;
          if (typeof match.stock === 'number' && Number.isFinite(match.stock)) {
            match.stock = Math.max(0, match.stock - item.quantity);
            metadataChanged = true;
          }
        }
      });

      const combo = findMatchingVariantCombination(config.variants, selectedOptions);
      if (combo && typeof combo.stock === 'number' && Number.isFinite(combo.stock)) {
        combo.stock = Math.max(0, combo.stock - item.quantity);
        metadataChanged = true;
        const allComboStocks = (config.variants || []).filter(
          (v) => typeof v.stock === 'number' && Number.isFinite(v.stock)
        );
        if (allComboStocks.length === (config.variants || []).length && allComboStocks.length > 0) {
          nextStock = allComboStocks.reduce((sum, v) => sum + Math.max(0, Number(v.stock || 0)), 0);
        }
      }
    }

    const updatePayload: { stock: number; metadata?: ProductRow['metadata'] } = { stock: nextStock };
    if (metadataChanged && metadata) {
      updatePayload.metadata = metadata;
    }
    await supabaseAdmin.from('products').update(updatePayload).eq('id', item.product_id);
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !authData.user) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }
    const user = authData.user;

    if (req.method === 'GET') {
      const orderId = typeof req.query.order_id === 'string' ? req.query.order_id.trim() : '';
      if (!orderId) {
        return res.status(400).json({ error: 'Missing order_id.' });
      }

      const { data: order, error: orderErr } = await supabaseAdmin
        .from('orders')
        .select('*, order_items(*)')
        .eq('id', orderId)
        .eq('user_id', user.id)
        .single();

      if (orderErr || !order) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      if (order.payment_status === 'paid') {
        return res.status(200).json({ verified: true, order });
      }

      if (!order.paymongo_checkout_id) {
        return res.status(200).json({ verified: false, order });
      }

      const pmAuth = getPaymongoSecret();
      if (!pmAuth.key) {
        return res.status(500).json({ error: pmAuth.error });
      }

      const basicAuth = Buffer.from(`${pmAuth.key}:`).toString('base64');
      const pmRes = await fetch(
        `https://api.paymongo.com/v1/checkout_sessions/${encodeURIComponent(order.paymongo_checkout_id)}`,
        {
          headers: {
            Authorization: `Basic ${basicAuth}`,
            Accept: 'application/json',
          },
        }
      );

      if (!pmRes.ok) {
        return res.status(200).json({ verified: false, order });
      }

      const pmJson = (await pmRes.json()) as {
        data?: {
          attributes?: {
            payment_intent?: { attributes?: { status?: string } };
            payments?: Array<{ attributes?: { status?: string } }>;
          };
        };
      };

      const attrs = pmJson.data?.attributes;
      const intentStatus = attrs?.payment_intent?.attributes?.status;
      const hasPaidPayment = Boolean(
        attrs?.payments?.some((p) => p.attributes?.status === 'paid')
      );

      if (intentStatus === 'succeeded' || hasPaidPayment) {
        const { data: updatedOrder } = await supabaseAdmin
          .from('orders')
          .update({ payment_status: 'paid' })
          .eq('id', order.id)
          .eq('payment_status', 'pending')
          .select('*, order_items(*)')
          .single();

        if (updatedOrder) {
          await decrementOrderStock(
            supabaseAdmin,
            (updatedOrder.order_items || []) as Array<{ product_id: number | null; quantity: number }>
          );
          return res.status(200).json({ verified: true, order: updatedOrder });
        }

        const { data: latestOrder } = await supabaseAdmin
          .from('orders')
          .select('*, order_items(*)')
          .eq('id', order.id)
          .single();
        if (latestOrder?.payment_status === 'paid') {
          return res.status(200).json({ verified: true, order: latestOrder });
        }
      }

      return res.status(200).json({ verified: false, order });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    const body = (req.body || {}) as {
      items?: CheckoutRequestItem[];
      customerName?: string;
      customerPhone?: string;
      shippingAddress?: string;
      paymentMethod?: 'cod' | 'online';
      promoCode?: string;
      isMobile?: boolean;
      isBuyNow?: boolean;
    };

    const items = Array.isArray(body.items) ? body.items : [];
    const customerName = (body.customerName || '').trim();
    const customerPhone = (body.customerPhone || '').trim();
    const shippingAddress = (body.shippingAddress || '').trim();
    const paymentMethod = body.paymentMethod;
    const promoCode = (body.promoCode || '').trim().toUpperCase();
    const isMobile = Boolean(body.isMobile);
    const isBuyNow = Boolean(body.isBuyNow);

    if (!items.length || items.length > 50) {
      return res.status(400).json({ error: 'Cart items are required.' });
    }
    if (!customerName || !customerPhone || !shippingAddress) {
      return res.status(400).json({ error: 'Name, phone, and shipping address are required.' });
    }
    if (!paymentMethod || !['cod', 'online'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Invalid payment method. Choose COD or Online Payment.' });
    }

    const pmAuth = paymentMethod === 'cod' ? { key: '' } : getPaymongoSecret();
    if (paymentMethod !== 'cod' && !pmAuth.key) {
      return res.status(500).json({ error: pmAuth.error });
    }

    const productIds = [...new Set(items.map((i) => Number(i.productId)).filter((id) => Number.isInteger(id) && id > 0))];
    if (!productIds.length) {
      return res.status(400).json({ error: 'Invalid product IDs.' });
    }

    const { data: productsData, error: productsError } = await supabaseAdmin
      .from('products')
      .select('id, product_code, name, price, image_url, stock, metadata')
      .in('id', productIds);

    if (productsError || !productsData?.length) {
      return res.status(400).json({ error: 'Unable to load products for checkout.' });
    }

    let heroSlides: HeroFeaturedItemRow[] = [];
    if (items.some((i) => Boolean(i.heroDeal))) {
      const { data: cmsData } = await supabaseAdmin
        .from('landing_page_content')
        .select('key, value')
        .in('key', ['hero_featured_items', 'hero_product_id', 'hero_card_price']);
      const cmsMap: Record<string, string> = {};
      for (const row of (cmsData || []) as Array<{ key: string; value: string }>) {
        cmsMap[row.key] = row.value;
      }
      heroSlides = parseHeroSlides(cmsMap);
    }

    const productMap = new Map<number, ProductRow>();
    for (const p of productsData as ProductRow[]) {
      productMap.set(p.id, p);
    }

    const resolvedItems: Array<{
      productId: number;
      title: string;
      variantLabel: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
      imageUrl: string;
    }> = [];

    for (const reqItem of items) {
      const product = productMap.get(Number(reqItem.productId));
      const qty = Math.floor(Number(reqItem.quantity));
      if (!product || !Number.isFinite(qty) || qty < 1) {
        return res.status(400).json({ error: 'Invalid item or quantity in checkout.' });
      }
      const orderQtyLimit = isBuyNow
        ? parsePositiveIntLimit(product.metadata?.max_buy_qty)
        : parsePositiveIntLimit(product.metadata?.max_cart_qty);
      if (orderQtyLimit !== null && qty > orderQtyLimit) {
        const modeLabel = isBuyNow ? 'Buy Now' : 'cart';
        return res.status(400).json({
          error: `Maximum ${modeLabel} quantity for ${product.name} is ${orderQtyLimit}.`,
        });
      }
      const dealOverridePrice = resolveHeroDealBasePrice(product, reqItem, heroSlides);
      const canonical = resolveCanonicalItem(product, reqItem.options || {}, dealOverridePrice);
      if (canonical.availableStock < qty) {
        const labelSuffix = canonical.variantLabel ? ` (${canonical.variantLabel})` : '';
        return res.status(400).json({ error: `Insufficient stock for ${product.name}${labelSuffix}.` });
      }
      resolvedItems.push({
        productId: canonical.productId,
        title: canonical.title,
        variantLabel: canonical.variantLabel,
        unitPrice: canonical.unitPrice,
        imageUrl: canonical.imageUrl,
        quantity: qty,
        lineTotal: canonical.unitPrice * qty,
      });
    }

    const subtotal = resolvedItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const discountAmount = promoCode === VALID_PROMO_CODE ? Math.min(subtotal, PROMO_DISCOUNT_AMOUNT) : 0;
    const shippingFee = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
    const totalAmount = Math.max(0, subtotal - discountAmount + shippingFee);

    if (paymentMethod === 'cod' && totalAmount > COD_MAX_AMOUNT) {
      return res.status(400).json({
        error: `Cash on Delivery is capped at ₱${COD_MAX_AMOUNT.toLocaleString('en-PH')}. Please select Online Payment.`,
      });
    }

    const trackingId = generateAlnumCode('O', 9);
    const paymentCode = generateAlnumCode('S', 8);

    const { data: createdOrder, error: createOrderErr } = await supabaseAdmin
      .from('orders')
      .insert({
        tracking_id: trackingId,
        payment_code: paymentCode,
        user_id: user.id,
        customer_name: customerName,
        customer_phone: customerPhone,
        shipping_address: shippingAddress,
        payment_method: paymentMethod,
        payment_status: paymentMethod === 'cod' ? 'unpaid' : 'pending',
        order_status: 'processing',
        subtotal,
        shipping_fee: shippingFee,
        discount_amount: discountAmount,
        total_amount: totalAmount,
        promo_code: discountAmount > 0 ? VALID_PROMO_CODE : null,
      })
      .select('*')
      .single();

    if (createOrderErr || !createdOrder) {
      return res.status(500).json({ error: createOrderErr?.message || 'Failed to create order.' });
    }

    const orderItemsPayload = resolvedItems.map((item) => ({
      order_id: createdOrder.id,
      product_id: item.productId,
      product_name: item.variantLabel ? `${item.title} (${item.variantLabel})` : item.title,
      variant_label: item.variantLabel,
      image_url: item.imageUrl,
      unit_price: item.unitPrice,
      quantity: item.quantity,
      line_total: item.lineTotal,
    }));

    const { error: itemsInsertErr } = await supabaseAdmin.from('order_items').insert(orderItemsPayload);
    if (itemsInsertErr) {
      await supabaseAdmin.from('orders').delete().eq('id', createdOrder.id);
      return res.status(500).json({ error: 'Failed to save order items.' });
    }

    if (paymentMethod === 'cod') {
      await decrementOrderStock(
        supabaseAdmin,
        resolvedItems.map((i) => ({ product_id: i.productId, quantity: i.quantity, variant_label: i.variantLabel }))
      );
      if (!isBuyNow) {
        try {
          await supabaseAdmin.from('cart_items').delete().eq('user_id', user.id);
        } catch {
          /* ignore if cart_items table is not yet migrated */
        }
      }
      return res.status(200).json({
        mode: 'cod',
        orderId: createdOrder.id,
        trackingId: createdOrder.tracking_id,
        paymentCode: createdOrder.payment_code,
        totalAmount,
        paymentMethod: 'cod',
      });
    }

    const origin = getOrigin(req);
    const mobilePrefix = isMobile ? '/mobile' : '';
    const successUrl = `${origin}${mobilePrefix}/profile.html?tab=orders&checkout=success&order_id=${createdOrder.id}`;
    const cancelUrl = `${origin}${mobilePrefix}/cart.html?checkout=cancelled&order_id=${createdOrder.id}${isBuyNow ? '&buynow=1' : ''}`;

    const lineItems = buildPaymongoLineItems(resolvedItems, discountAmount, shippingFee);

    const basicAuth = Buffer.from(`${pmAuth.key}:`).toString('base64');

    // PayMongo requires payment_method_types on checkout_sessions.
    // Query enabled online methods for this merchant first, with a safe online-only fallback.
    const ALLOWED_ONLINE_METHODS = ['card', 'gcash', 'paymaya', 'grab_pay', 'qrph', 'billease', 'dob', 'dob_ubp'];
    let paymentMethodTypes: string[] = [];
    try {
      const capRes = await fetch('https://api.paymongo.com/v1/merchants/capabilities/payment_methods', {
        method: 'GET',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          Accept: 'application/json',
        },
      });
      if (capRes.ok) {
        const capJson = (await capRes.json().catch(() => null)) as {
          data?: Array<{ id?: string; attributes?: { type?: string; enabled?: boolean } }>;
        } | null;
        if (Array.isArray(capJson?.data)) {
          paymentMethodTypes = capJson.data
            .filter((m) => m?.attributes?.enabled !== false)
            .map((m) => (m?.attributes?.type || m?.id || '').trim().toLowerCase())
            .filter((t) => Boolean(t) && ALLOWED_ONLINE_METHODS.includes(t));
        }
      }
    } catch {
      // Fall back to default online methods below.
    }
    if (paymentMethodTypes.length === 0) {
      paymentMethodTypes = ['card', 'gcash', 'paymaya'];
    }

    const pmRes = await fetch('https://api.paymongo.com/v1/checkout_sessions', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        data: {
          attributes: {
            billing: {
              name: customerName,
              email: user.email || undefined,
              phone: customerPhone,
            },
            send_email_receipt: false,
            show_description: true,
            show_line_items: true,
            description: `SHOPYEAH Order ${trackingId}`,
            reference_number: trackingId,
            payment_method_types: paymentMethodTypes,
            line_items: lineItems,
            success_url: successUrl,
            cancel_url: cancelUrl,
            metadata: {
              order_id: createdOrder.id,
              tracking_id: trackingId,
              user_id: user.id,
            },
          },
        },
      }),
    });

    const pmData = (await pmRes.json().catch(() => ({}))) as {
      data?: { id?: string; attributes?: { checkout_url?: string } };
      errors?: Array<{ code?: string; detail?: string }>;
    };

    if (!pmRes.ok || !pmData.data?.attributes?.checkout_url) {
      // Remove unstarted order so failed PayMongo attempts do not pollute order history
      await supabaseAdmin.from('orders').delete().eq('id', createdOrder.id);
      const errDetail = pmData.errors?.[0]?.detail || `PayMongo checkout session failed (HTTP ${pmRes.status}).`;
      if (pmRes.status === 401) {
        return res.status(502).json({
          error: `PayMongo rejected PAYMONGO_SECRET_KEY (HTTP 401: ${errDetail}). Verify your active Secret Key (sk_test_... or sk_live_...) in Vercel Production Environment Variables and redeploy.`,
        });
      }
      return res.status(502).json({ error: errDetail });
    }

    const checkoutId = pmData.data.id || null;
    const checkoutUrl = pmData.data.attributes.checkout_url;

    await supabaseAdmin
      .from('orders')
      .update({
        paymongo_checkout_id: checkoutId,
        paymongo_checkout_url: checkoutUrl,
      })
      .eq('id', createdOrder.id);

    return res.status(200).json({
      mode: 'paymongo',
      checkoutUrl,
      orderId: createdOrder.id,
      trackingId: createdOrder.tracking_id,
      paymentCode: createdOrder.payment_code,
      totalAmount,
    });
  } catch (err) {
    console.error('Checkout API error:', err);
    return res.status(500).json({ error: 'Unexpected checkout error.' });
  }
}
