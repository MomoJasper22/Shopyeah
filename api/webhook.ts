import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSupabaseAdmin, HttpError } from './_auth';
import { decrementStockOnce, fetchPaymongoSession } from './checkout';

export const config = {
  api: {
    bodyParser: false,
  },
};

async function readRawBody(req: VercelRequest): Promise<string> {
  if (typeof req.body === 'string') return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function verifyPaymongoSignature(rawBody: string, headerValue: string, secret: string): boolean {
  const parts: Record<string, string> = {};
  for (const segment of headerValue.split(',')) {
    const [k, v] = segment.split('=');
    if (k && v) parts[k.trim()] = v.trim();
  }
  const timestamp = parts.t;
  const signature = parts.li || parts.te;
  if (!timestamp || !signature) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const rawBody = await readRawBody(req);
    const webhookSecret = process.env.PAYMONGO_WEBHOOK_SECRET || '';
    const sigHeader = String(req.headers['paymongo-signature'] || '');

    if (webhookSecret && !verifyPaymongoSignature(rawBody, sigHeader, webhookSecret)) {
      return res.status(401).json({ error: 'Invalid PayMongo webhook signature' });
    }

    const payload = JSON.parse(rawBody) as {
      data?: {
        attributes?: {
          type?: string;
          data?: {
            id?: string;
            attributes?: {
              metadata?: { order_id?: string };
            };
          };
        };
      };
    };

    const eventAttrs = payload.data?.attributes;
    const eventType = eventAttrs?.type || '';
    const resource = eventAttrs?.data;
    const checkoutSessionId = resource?.id || '';
    const metadataOrderId = resource?.attributes?.metadata?.order_id || '';

    if (!checkoutSessionId && !metadataOrderId) {
      return res.status(200).json({ received: true, ignored: true });
    }

    // Defense-in-depth: re-query PayMongo Checkout Session with secret key before changing order status
    if (checkoutSessionId.startsWith('cs_')) {
      const session = await fetchPaymongoSession(checkoutSessionId);
      const attrs = (session?.attributes || {}) as Record<string, unknown>;
      const payments = Array.isArray(attrs.payments)
        ? (attrs.payments as Array<Record<string, unknown>>)
        : [];
      const intent = (attrs.payment_intent || {}) as Record<string, unknown>;
      const intentAttrs = (intent.attributes || {}) as Record<string, unknown>;
      const meta = (attrs.metadata || {}) as Record<string, unknown>;
      const orderId = String(meta.order_id || metadataOrderId || '');

      const admin = getSupabaseAdmin();
      const targetQuery = orderId
        ? admin.from('orders').select('id, payment_status').eq('id', orderId).maybeSingle()
        : admin
            .from('orders')
            .select('id, payment_status')
            .eq('paymongo_checkout_id', checkoutSessionId)
            .maybeSingle();

      const { data: order } = await targetQuery;
      if (!order) {
        return res.status(404).json({ error: 'Order not found for checkout session' });
      }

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
      } else if (eventType.includes('failed') || eventType.includes('expired')) {
        if (order.payment_status === 'pending') {
          await admin
            .from('orders')
            .update({ payment_status: 'failed' })
            .eq('id', order.id);
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Webhook error:', err);
    return res.status(400).json({ error: 'Invalid webhook payload' });
  }
}
