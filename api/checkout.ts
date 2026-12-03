import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  PRICING_CONSTANTS,
  type CheckoutRequestPayload,
  type Product,
  type ProductOptionGroup,
} from '../shared/types';
import { getSupabaseAdmin, HttpError, requireApiAuth } from './_auth';

const PAYMONGO_API = 'https://api.paymongo.com/v1';

interface VerifiedLineItem {
  product_id: number;
  product_name: string;
  variant_label: string;
  quantity: number;
  unit_price: number;
  image_url: string;
}

function paymongoAuthHeader(): string {
  const secretKey = process.env.PAYMONGO_SECRET_KEY || '';
  if (!secretKey) {
    throw new HttpError(500, 'PAYMONGO_SECRET_KEY is not configured');
  }
  return 'Basic ' + Buffer.from(`${secretKey}:`).toString('base64');
}

function resolveOrigin(req: VercelRequest): string {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function safeReturnPath(rawPath?: string): string {
  if (rawPath && /^\/customer\/(mobile\/)?cart\.html$/i.test(rawPath)) {
    return rawPath;
  }
  return '/customer/cart.html';
}

function computeServerVariant(
  product: Product,
  selections: Record<string, number> = {}
): { unitPrice: number; variantLabel: string } {
  const groups: ProductOptionGroup[] = Array.isArray(product.options) ? product.options : [];
  if (groups.length === 0) {
    return { unitPrice: Number(product.price), variantLabel: '' };
  }

  const parts: string[] = [];
  let delta = 0;
  groups.forEach((group, idx) => {
    const pickedIdx = Number(selections[String(idx)] ?? 0);
    const picked = group.values[pickedIdx] || group.values[0];
    if (picked) {
      parts.push(picked.label);
      delta += Number(picked.delta || 0);
    }
  });

  return {
    unitPrice: Math.max(0, Number(product.price) + delta),
    variantLabel: parts.join(' • '),
  };
}

export async function decrementStockOnce(orderId: string): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data: claimedOrder } = await admin
    .from('orders')
    .update({ stock_decremented: true })
    .eq('id', orderId)
    .eq('stock_decremented', false)
    .select('id')
    .maybeSingle();

  if (!claimedOrder) return;

  const { data: items } = await admin
    .from('order_items')
    .select('product_id, quantity')
    .eq('order_id', orderId);

  for (const item of items || []) {
    if (!item.product_id) continue;
    const { data: prod } = await admin
      .from('products')
      .select('stock')
      .eq('id', item.product_id)
      .maybeSingle();

    if (prod) {
      const nextStock = Math.max(0, Number(prod.stock) - Number(item.quantity));
      await admin.from('products').update({ stock: nextStock }).eq('id', item.product_id);
    }
  }
}

export async function fetchPaymongoSession(sessionId: string) {
  const res = await fetch(`${PAYMONGO_API}/checkout_sessions/${encodeURIComponent(sessionId)}`, {
    method: 'GET',
    headers: {
      Authorization: paymongoAuthHeader(),
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new HttpError(502, 'Unable to verify PayMongo checkout session');
  }
  const json = (await res.json()) as { data?: { id: string; attributes?: Record<string, unknown> } };
  return json.data;
}

function buildPaymongoLineItems(
  items: VerifiedLineItem[],
  shippingFee: number,
  discountAmount: number
) {
  // Convert to integer centavos so PayMongo totals match server grandTotal exactly
  const centavoLines = items.map((item) => ({
    name: item.variant_label ? `${item.product_name} (${item.variant_label})` : item.product_name,
    quantity: item.quantity,
    unitCentavos: Math.round(item.unit_price * 100),
    images: /^https:\/\//i.test(item.image_url) ? [item.image_url] : undefined,
  }));

  if (shippingFee > 0) {
    centavoLines.push({
      name: 'Nationwide Shipping Fee',
      quantity: 1,
      unitCentavos: Math.round(shippingFee * 100),
      images: undefined,
    });
  }

  let remainingDiscount = Math.round(discountAmount * 100);
  if (remainingDiscount > 0) {
    // Expand items if needed or apply discount cleanly to unit prices when qty=1, else convert to single net bundle if uneven
    const totalBeforeDiscount = centavoLines.reduce(
      (sum, l) => sum + l.unitCentavos * l.quantity,
      0
    );
    const netCentavos = Math.max(0, totalBeforeDiscount - remainingDiscount);
    const singleIdx = centavoLines.findIndex(
      (l) => l.quantity === 1 && l.unitCentavos >= remainingDiscount
    );
    if (singleIdx >= 0) {
      centavoLines[singleIdx].unitCentavos -= remainingDiscount;
      remainingDiscount = 0;
    } else {
      return [
        {
          currency: 'PHP',
          amount: netCentavos,
          name: `SHOPYEAH Order (${items.length} item${items.length > 1 ? 's' : ''}, Promo ${PRICING_CONSTANTS.VALID_PROMO_CODE} applied)`,
          quantity: 1,
        },
      ];
    }
  }

  return centavoLines.map((line) => ({
    currency: 'PHP',
    amount: line.unitCentavos,
    name: line.name.slice(0, 120),
    quantity: line.quantity,
    ...(line.images ? { images: line.images } : {}),
  }));
}

async function handleVerifyOrder(req: VercelRequest, res: VercelResponse) {
  const user = await requireApiAuth(req);
  const orderId = String(req.query.verify_order_id || '').trim();
  if (!orderId) {
    throw new HttpError(400, 'Missing verify_order_id parameter');
  }

  const admin = getSupabaseAdmin();
  const { data: order, error } = await admin
    .from('orders')
    .select('*, order_items(*)')
    .eq('id', orderId)
    .maybeSingle();

  if (error || !order) {
    throw new HttpError(404, 'Order not found');
  }

  if (order.user_id !== user.userId && user.role !== 'admin') {
    throw new HttpError(403, 'Not authorized to access this order');
  }

  if (order.paymongo_checkout_id && order.payment_status === 'pending') {
    const session = await fetchPaymongoSession(String(order.paymongo_checkout_id));
    const attrs = (session?.attributes || {}) as Record<string, unknown>;
    const payments = Array.isArray(attrs.payments) ? (attrs.payments as Array<Record<string, unknown>>) : [];
    const intent = (attrs.payment_intent || {}) as Record<string, unknown>;
    const intentAttrs = (intent.attributes || {}) as Record<string, unknown>;

    const isPaid =
      intentAttrs.status === 'succeeded' ||
      payments.some((p) => {
        const pAttrs = (p.attributes || {}) as Record<string, unknown>;
        return pAttrs.status === 'paid';
      });

    if (isPaid) {
      const firstPayment = payments[0]?.attributes as Record<string, unknown> | undefined;
      const source = firstPayment?.source as Record<string, unknown> | undefined;
      const methodLabel = source?.type ? `paymongo:${String(source.type)}` : 'paymongo';

      await admin
        .from('orders')
        .update({ payment_status: 'paid', payment_method: methodLabel })
        .eq('id', order.id);

      await decrementStockOnce(order.id);
      order.payment_status = 'paid';
      order.payment_method = methodLabel;
    }
  }

  return res.status(200).json({ order });
}

async function handleCreateCheckout(req: VercelRequest, res: VercelResponse) {
  const user = await requireApiAuth(req);
  const body = (req.body || {}) as Partial<CheckoutRequestPayload>;

  const itemsInput = Array.isArray(body.items) ? body.items : [];
  const recipientName = String(body.recipient_name || '').trim();
  const phone = String(body.phone || '').trim();
  const shippingAddress = String(body.shipping_address || '').trim();
  const promoCode = String(body.promo_code || '').trim().toUpperCase();
  const paymentMethod = body.payment_method === 'cod' ? 'cod' : 'paymongo';

  if (!itemsInput.length) {
    throw new HttpError(400, 'Cart is empty');
  }
  if (!recipientName || !phone || !shippingAddress) {
    throw new HttpError(400, 'Recipient name, phone, and shipping address are required');
  }

  const productIds = Array.from(new Set(itemsInput.map((i) => Number(i.product_id)).filter(Boolean)));
  if (!productIds.length) {
    throw new HttpError(400, 'Invalid product selection');
  }

  const admin = getSupabaseAdmin();
  const { data: dbProducts, error: prodErr } = await admin
    .from('products')
    .select('*')
    .in('id', productIds)
    .eq('is_active', true);

  if (prodErr || !dbProducts?.length) {
    throw new HttpError(400, 'Selected products are no longer available');
  }

  const productMap = new Map<number, Product>();
  for (const row of dbProducts as Product[]) {
    productMap.set(Number(row.id), row);
  }

  const requestedTotals = new Map<number, number>();
  const verifiedItems: VerifiedLineItem[] = [];

  for (const item of itemsInput) {
    const product = productMap.get(Number(item.product_id));
    if (!product) {
      throw new HttpError(400, `Product #${item.product_id} is unavailable`);
    }
    const qty = Math.floor(Number(item.quantity || 0));
    if (qty < 1 || qty > PRICING_CONSTANTS.MAX_QTY_PER_ITEM) {
      throw new HttpError(400, `Quantity for ${product.name} must be between 1 and ${PRICING_CONSTANTS.MAX_QTY_PER_ITEM}`);
    }
    const cumulativeQty = (requestedTotals.get(product.id) || 0) + qty;
    if (cumulativeQty > product.stock) {
      throw new HttpError(400, `Insufficient stock for ${product.name} (${product.stock} left)`);
    }
    requestedTotals.set(product.id, cumulativeQty);

    const { unitPrice, variantLabel } = computeServerVariant(product, item.selections || {});
    verifiedItems.push({
      product_id: product.id,
      product_name: product.name,
      variant_label: variantLabel,
      quantity: qty,
      unit_price: unitPrice,
      image_url: product.image_url,
    });
  }

  const subtotal = verifiedItems.reduce((sum, item) => sum + item.unit_price * item.quantity, 0);
  const shippingFee = subtotal >= PRICING_CONSTANTS.FREE_SHIPPING_THRESHOLD ? 0 : PRICING_CONSTANTS.STANDARD_SHIPPING_FEE;
  const discountAmount =
    promoCode === PRICING_CONSTANTS.VALID_PROMO_CODE
      ? Math.min(subtotal, PRICING_CONSTANTS.PROMO_DISCOUNT_AMOUNT)
      : 0;
  const totalAmount = Math.max(0, subtotal - discountAmount + shippingFee);

  if (paymentMethod === 'cod' && totalAmount > PRICING_CONSTANTS.COD_MAX_AMOUNT) {
    throw new HttpError(
      400,
      `Cash on Delivery is limited to orders up to ₱${PRICING_CONSTANTS.COD_MAX_AMOUNT.toLocaleString('en-PH')}. Please choose PayMongo (GCash, Maya, or Card).`
    );
  }

  const orderNumber = `#SY-${Math.floor(100000 + Math.random() * 900000)}`;
  const { data: order, error: orderErr } = await admin
    .from('orders')
    .insert({
      order_number: orderNumber,
      user_id: user.userId,
      recipient_name: recipientName,
      phone,
      shipping_address: shippingAddress,
      promo_code: discountAmount > 0 ? promoCode : null,
      discount_amount: discountAmount,
      shipping_fee: shippingFee,
      total_amount: totalAmount,
      payment_method: paymentMethod,
      payment_status: 'pending',
      order_status: 'processing',
    })
    .select()
    .single();

  if (orderErr || !order) {
    throw new HttpError(500, 'Failed to create order record');
  }

  const { error: itemsErr } = await admin.from('order_items').insert(
    verifiedItems.map((vi) => ({
      order_id: order.id,
      product_id: vi.product_id,
      product_name: vi.product_name,
      variant_label: vi.variant_label,
      quantity: vi.quantity,
      unit_price: vi.unit_price,
    }))
  );

  if (itemsErr) {
    await admin.from('orders').delete().eq('id', order.id);
    throw new HttpError(500, 'Failed to save order line items');
  }

  if (paymentMethod === 'cod') {
    await decrementStockOnce(order.id);
    return res.status(200).json({
      order_id: order.id,
      order_number: order.order_number,
      payment_method: 'cod',
      payment_status: 'pending',
      total_amount: totalAmount,
    });
  }

  const origin = resolveOrigin(req);
  const returnPath = safeReturnPath(body.return_base_path);
  const lineItems = buildPaymongoLineItems(verifiedItems, shippingFee, discountAmount);

  const pmRes = await fetch(`${PAYMONGO_API}/checkout_sessions`, {
    method: 'POST',
    headers: {
      Authorization: paymongoAuthHeader(),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      data: {
        attributes: {
          send_email_receipt: false,
          show_description: true,
          show_line_items: true,
          description: `SHOPYEAH Order ${orderNumber}`,
          reference_number: orderNumber,
          line_items: lineItems,
          payment_method_types: ['gcash', 'paymaya', 'card'],
          success_url: `${origin}${returnPath}?checkout=success&order_id=${order.id}`,
          cancel_url: `${origin}${returnPath}?checkout=cancelled&order_id=${order.id}`,
          metadata: {
            order_id: order.id,
            order_number: orderNumber,
            user_id: user.userId,
          },
        },
      },
    }),
  });

  if (!pmRes.ok) {
    const errText = await pmRes.text();
    console.error('PayMongo checkout error:', errText);
    await admin.from('orders').update({ payment_status: 'failed' }).eq('id', order.id);
    throw new HttpError(502, 'Payment gateway error while creating checkout session');
  }

  const pmJson = (await pmRes.json()) as {
    data?: { id?: string; attributes?: { checkout_url?: string } };
  };
  const checkoutId = pmJson.data?.id || '';
  const checkoutUrl = pmJson.data?.attributes?.checkout_url || '';

  if (!checkoutId || !checkoutUrl) {
    await admin.from('orders').update({ payment_status: 'failed' }).eq('id', order.id);
    throw new HttpError(502, 'Incomplete checkout session returned by PayMongo');
  }

  await admin
    .from('orders')
    .update({ paymongo_checkout_id: checkoutId })
    .eq('id', order.id);

  return res.status(200).json({
    order_id: order.id,
    order_number: order.order_number,
    payment_method: 'paymongo',
    payment_status: 'pending',
    total_amount: totalAmount,
    checkout_url: checkoutUrl,
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method === 'GET') {
      return await handleVerifyOrder(req, res);
    }
    if (req.method === 'POST') {
      return await handleCreateCheckout(req, res);
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Checkout endpoint error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
