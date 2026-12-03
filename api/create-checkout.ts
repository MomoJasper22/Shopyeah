import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser } from './_lib/auth.js';
import {
  extractPaidStatus,
  fetchPayMongoCheckoutSession,
  getPayMongoAuthHeader,
  markOrderPaidIdempotently,
  type PayMongoCheckoutSession,
} from './_lib/paymongo.js';
import { getSupabaseAdmin, sendJson } from './_lib/supabaseAdmin.js';

interface CheckoutCartItemInput {
  productId: string;
  quantity: number;
}

interface CheckoutRequestBody {
  items?: CheckoutCartItemInput[];
  customerName?: string;
  customerPhone?: string;
  shippingAddress?: string;
  promoCode?: string;
}

interface StoreSettingsRow {
  free_shipping_threshold?: number;
  standard_shipping_fee?: number;
  promo_code?: string;
  promo_discount_amount?: number;
}

function getRequestOrigin(req: VercelRequest): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  const rawProto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader || 'https';
  const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  const proto = rawProto.split(',')[0].trim() || 'https';
  const host = rawHost ? rawHost.split(',')[0].trim() : '';
  if (host) {
    return `${proto}://${host}`;
  }
  return 'http://localhost:5173';
}

async function handleGetStatus(req: VercelRequest, res: VercelResponse): Promise<void> {
  const user = await requireUser(req, res);
  if (!user) return;

  const rawOrderId = req.query.order_id;
  const orderId = Array.isArray(rawOrderId) ? rawOrderId[0] : rawOrderId;
  if (!orderId) {
    sendJson(res, 400, { error: 'Missing order_id query parameter.' });
    return;
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, user_id, payment_status, paymongo_checkout_id')
    .eq('id', orderId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (error || !order) {
    sendJson(res, 404, { error: 'Order not found.' });
    return;
  }

  if (order.payment_status === 'pending' && order.paymongo_checkout_id) {
    const session = await fetchPayMongoCheckoutSession(order.paymongo_checkout_id as string);
    if (session) {
      const { isPaid, paymentId } = extractPaidStatus(session);
      if (isPaid) {
        await markOrderPaidIdempotently(order.id as string, paymentId);
        sendJson(res, 200, { orderId: order.id, paymentStatus: 'paid' });
        return;
      }
    }
  }

  sendJson(res, 200, { orderId: order.id, paymentStatus: order.payment_status });
}

async function handlePostCreate(req: VercelRequest, res: VercelResponse): Promise<void> {
  const user = await requireUser(req, res);
  if (!user) return;

  const body = (req.body || {}) as CheckoutRequestBody;
  const rawItems = Array.isArray(body.items) ? body.items : [];
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
  const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
  const shippingAddress =
    typeof body.shippingAddress === 'string' ? body.shippingAddress.trim() : '';
  const submittedPromo =
    typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';

  if (rawItems.length === 0) {
    sendJson(res, 400, { error: 'Your cart is empty.' });
    return;
  }
  if (!customerName || !customerPhone || !shippingAddress) {
    sendJson(res, 400, { error: 'Please provide full name, mobile phone, and shipping address.' });
    return;
  }

  // Merge duplicate productIds and validate integer quantities.
  const qtyByProductId = new Map<string, number>();
  for (const item of rawItems) {
    if (!item || typeof item.productId !== 'string' || !Number.isInteger(item.quantity) || item.quantity < 1) {
      sendJson(res, 400, { error: 'Invalid cart item quantity.' });
      return;
    }
    qtyByProductId.set(item.productId, (qtyByProductId.get(item.productId) ?? 0) + item.quantity);
  }

  const supabaseAdmin = getSupabaseAdmin();
  const productIds = Array.from(qtyByProductId.keys());

  const [{ data: dbProducts, error: productsError }, { data: settingsRow }] = await Promise.all([
    supabaseAdmin
      .from('products')
      .select('id, name, price, stock, is_active, image_url')
      .in('id', productIds),
    supabaseAdmin
      .from('site_content')
      .select('content')
      .eq('key', 'store_settings')
      .maybeSingle(),
  ]);

  if (productsError || !dbProducts || dbProducts.length !== productIds.length) {
    sendJson(res, 400, { error: 'One or more selected products are unavailable.' });
    return;
  }

  const settings = (settingsRow?.content ?? {}) as StoreSettingsRow;
  const freeShippingThreshold = Number(settings.free_shipping_threshold ?? 1500);
  const standardShippingFee = Number(settings.standard_shipping_fee ?? 120);
  const validPromoCode = String(settings.promo_code ?? 'SHOPYEAH100').toUpperCase();
  const promoDiscountValue = Number(settings.promo_discount_amount ?? 100);

  let subtotal = 0;
  let totalUnits = 0;
  const orderItemsToInsert: Array<{
    product_id: string;
    product_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
    image_url: string | null;
  }> = [];

  for (const product of dbProducts) {
    const qty = qtyByProductId.get(product.id as string) ?? 0;
    if (!product.is_active) {
      sendJson(res, 400, { error: `${product.name} is currently unavailable.` });
      return;
    }
    if (Number(product.stock) < qty) {
      sendJson(res, 400, { error: `Insufficient stock for ${product.name}.` });
      return;
    }

    const unitPrice = Number(product.price);
    const lineTotal = Number((unitPrice * qty).toFixed(2));
    subtotal += lineTotal;
    totalUnits += qty;

    orderItemsToInsert.push({
      product_id: product.id as string,
      product_name: product.name as string,
      unit_price: unitPrice,
      quantity: qty,
      line_total: lineTotal,
      image_url: (product.image_url as string | null) ?? null,
    });
  }

  const shippingFee = subtotal >= freeShippingThreshold ? 0 : standardShippingFee;
  const promoApplied = submittedPromo && submittedPromo === validPromoCode;
  const discountAmount = promoApplied ? Math.min(subtotal, promoDiscountValue) : 0;
  const totalAmount = Number(Math.max(0, subtotal - discountAmount + shippingFee).toFixed(2));

  if (totalAmount < 20) {
    sendJson(res, 400, { error: 'Minimum PayMongo checkout total is ₱20.00.' });
    return;
  }

  const orderNumber = `SY-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

  const { data: createdOrder, error: orderError } = await supabaseAdmin
    .from('orders')
    .insert({
      order_number: orderNumber,
      user_id: user.id,
      customer_name: customerName,
      customer_phone: customerPhone,
      shipping_address: shippingAddress,
      payment_method: 'paymongo',
      promo_code: promoApplied ? validPromoCode : null,
      discount_amount: discountAmount,
      shipping_fee: shippingFee,
      total_amount: totalAmount,
      payment_status: 'pending',
      fulfillment_status: 'processing',
    })
    .select('id, order_number')
    .single();

  if (orderError || !createdOrder) {
    sendJson(res, 500, { error: 'Failed to initialize order record.' });
    return;
  }

  const orderId = createdOrder.id as string;

  const { error: itemsError } = await supabaseAdmin.from('order_items').insert(
    orderItemsToInsert.map((item) => ({
      order_id: orderId,
      ...item,
    })),
  );

  if (itemsError) {
    await supabaseAdmin.from('orders').delete().eq('id', orderId);
    sendJson(res, 500, { error: 'Failed to store order items.' });
    return;
  }

  // PayMongo Checkout Sessions sum line_items directly and disallow negative amounts.
  const paymongoLineItems =
    discountAmount > 0
      ? [
          {
            currency: 'PHP',
            amount: Math.round(totalAmount * 100),
            name: `SHOPYEAH Order ${orderNumber} (${totalUnits} item${totalUnits > 1 ? 's' : ''}, promo ${validPromoCode})`,
            quantity: 1,
          },
        ]
      : [
          ...orderItemsToInsert.map((item) => ({
            currency: 'PHP',
            amount: Math.round(item.unit_price * 100),
            name: item.product_name,
            quantity: item.quantity,
          })),
          ...(shippingFee > 0
            ? [
                {
                  currency: 'PHP',
                  amount: Math.round(shippingFee * 100),
                  name: 'Standard Nationwide Shipping',
                  quantity: 1,
                },
              ]
            : []),
        ];

  const origin = getRequestOrigin(req);
  const paymongoPayload = {
    data: {
      attributes: {
        send_email_receipt: false,
        show_description: true,
        show_line_items: true,
        description: `SHOPYEAH Philippines Order ${orderNumber}`,
        payment_method_types: ['gcash', 'paymaya', 'card'],
        line_items: paymongoLineItems,
        billing: {
          name: customerName,
          email: user.email,
          phone: customerPhone,
        },
        metadata: {
          order_id: orderId,
          order_number: orderNumber,
          user_id: user.id,
        },
        success_url: `${origin}/app/profile.html?tab=orders&checkout=success&order_id=${encodeURIComponent(orderId)}`,
        cancel_url: `${origin}/app/store.html?checkout=cancelled&order_id=${encodeURIComponent(orderId)}`,
      },
    },
  };

  try {
    const pmResponse = await fetch('https://api.paymongo.com/v1/checkout_sessions', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: getPayMongoAuthHeader(),
      },
      body: JSON.stringify(paymongoPayload),
    });

    const pmJson = (await pmResponse.json()) as {
      data?: PayMongoCheckoutSession;
      errors?: Array<{ detail?: string }>;
    };

    if (!pmResponse.ok || !pmJson.data?.attributes?.checkout_url) {
      await supabaseAdmin.from('orders').update({ payment_status: 'failed' }).eq('id', orderId);
      const detail = pmJson.errors?.[0]?.detail || 'PayMongo rejected checkout session creation.';
      sendJson(res, 502, { error: detail });
      return;
    }

    await supabaseAdmin
      .from('orders')
      .update({ paymongo_checkout_id: pmJson.data.id })
      .eq('id', orderId);

    sendJson(res, 200, {
      orderId,
      orderNumber,
      checkoutUrl: pmJson.data.attributes.checkout_url,
    });
  } catch (err) {
    await supabaseAdmin.from('orders').update({ payment_status: 'failed' }).eq('id', orderId);
    const message = err instanceof Error ? err.message : 'Unable to reach PayMongo API.';
    sendJson(res, 502, { error: message });
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method === 'GET') {
    await handleGetStatus(req, res);
    return;
  }
  if (req.method === 'POST') {
    await handlePostCreate(req, res);
    return;
  }
  sendJson(res, 405, { error: 'Method not allowed.' });
}
