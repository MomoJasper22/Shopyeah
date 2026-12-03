import { getSupabaseAdmin } from './supabaseAdmin.js';

export interface PayMongoCheckoutSession {
  id: string;
  attributes: {
    checkout_url?: string;
    payment_intent?: {
      id?: string;
      attributes?: {
        status?: string;
      };
    };
    payments?: Array<{
      id?: string;
      attributes?: {
        status?: string;
      };
    }>;
    metadata?: {
      order_id?: string;
      order_number?: string;
      user_id?: string;
    };
  };
}

export function getPayMongoAuthHeader(): string {
  const secretKey = process.env.PAYMONGO_SECRET_KEY;
  if (!secretKey) {
    throw new Error('Server misconfiguration: missing PAYMONGO_SECRET_KEY.');
  }
  const encoded = Buffer.from(`${secretKey}:`).toString('base64');
  return `Basic ${encoded}`;
}

export async function fetchPayMongoCheckoutSession(
  checkoutSessionId: string,
): Promise<PayMongoCheckoutSession | null> {
  const response = await fetch(
    `https://api.paymongo.com/v1/checkout_sessions/${encodeURIComponent(checkoutSessionId)}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: getPayMongoAuthHeader(),
      },
    },
  );

  if (!response.ok) {
    return null;
  }

  const json = (await response.json()) as { data?: PayMongoCheckoutSession };
  return json.data ?? null;
}

/** Determine whether a retrieved PayMongo checkout session has succeeded payment. */
export function extractPaidStatus(session: PayMongoCheckoutSession): {
  isPaid: boolean;
  paymentId: string | null;
} {
  const payments = session.attributes.payments ?? [];
  const paidPayment = payments.find((p) => p.attributes?.status === 'paid');
  const intentStatus = session.attributes.payment_intent?.attributes?.status;

  if (paidPayment || intentStatus === 'succeeded') {
    return {
      isPaid: true,
      paymentId: paidPayment?.id ?? session.attributes.payment_intent?.id ?? null,
    };
  }

  return { isPaid: false, paymentId: null };
}

/**
 * Atomically mark a pending order as paid and decrement purchased product stock
 * only once (guarded by .eq('payment_status', 'pending')).
 */
export async function markOrderPaidIdempotently(
  orderId: string,
  paymentId: string | null,
): Promise<boolean> {
  const supabaseAdmin = getSupabaseAdmin();

  const { data: updatedRows, error } = await supabaseAdmin
    .from('orders')
    .update({
      payment_status: 'paid',
      ...(paymentId ? { paymongo_payment_id: paymentId } : {}),
    })
    .eq('id', orderId)
    .eq('payment_status', 'pending')
    .select('id');

  if (error || !updatedRows || updatedRows.length === 0) {
    return false;
  }

  const { data: items } = await supabaseAdmin
    .from('order_items')
    .select('product_id, quantity')
    .eq('order_id', orderId);

  for (const item of items ?? []) {
    if (!item.product_id || typeof item.quantity !== 'number') continue;
    const { data: prod } = await supabaseAdmin
      .from('products')
      .select('stock')
      .eq('id', item.product_id)
      .maybeSingle();

    if (prod && typeof prod.stock === 'number') {
      const nextStock = Math.max(0, prod.stock - item.quantity);
      await supabaseAdmin
        .from('products')
        .update({ stock: nextStock })
        .eq('id', item.product_id);
    }
  }

  return true;
}
