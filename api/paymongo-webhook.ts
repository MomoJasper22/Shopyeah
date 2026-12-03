import { createHmac, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  extractPaidStatus,
  fetchPayMongoCheckoutSession,
  markOrderPaidIdempotently,
} from './_lib/paymongo.js';
import { getSupabaseAdmin, sendJson } from './_lib/supabaseAdmin.js';

interface PayMongoWebhookPayload {
  data?: {
    attributes?: {
      type?: string;
      data?: {
        id?: string;
        attributes?: {
          metadata?: {
            order_id?: string;
          };
        };
      };
    };
  };
}

function verifyWebhookSignature(rawBody: string, headerValue: string, secret: string): boolean {
  const parts = Object.fromEntries(
    headerValue.split(',').map((segment) => {
      const [key, value] = segment.split('=');
      return [key?.trim(), value?.trim()];
    }),
  ) as Record<string, string | undefined>;

  const timestamp = parts.t;
  const candidateSig = parts.li || parts.te;
  if (!timestamp || !candidateSig) {
    return false;
  }

  const expectedHex = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = Buffer.from(candidateSig, 'hex');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, actualBuf);
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  let payload: PayMongoWebhookPayload;
  let rawBody: string;
  try {
    payload = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as PayMongoWebhookPayload;
    rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON payload.' });
    return;
  }

  const webhookSecret = process.env.PAYMONGO_WEBHOOK_SECRET;
  if (webhookSecret) {
    const sigHeader = req.headers['paymongo-signature'];
    const signature = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
    if (!signature || !verifyWebhookSignature(rawBody, signature, webhookSecret)) {
      sendJson(res, 401, { error: 'Invalid PayMongo webhook signature.' });
      return;
    }
  }

  const eventType = payload?.data?.attributes?.type;
  const eventResource = payload?.data?.attributes?.data;
  const resourceId = eventResource?.id;

  if (!eventType || !resourceId) {
    sendJson(res, 400, { error: 'Malformed PayMongo webhook payload.' });
    return;
  }

  const supabaseAdmin = getSupabaseAdmin();

  if (eventType === 'checkout_session.payment.paid' || eventType === 'payment.paid') {
    // Re-verify directly against PayMongo Checkout Session API so unauthenticated spoofed payloads cannot mark orders paid.
    if (eventType === 'checkout_session.payment.paid') {
      const verifiedSession = await fetchPayMongoCheckoutSession(resourceId);
      if (!verifiedSession) {
        sendJson(res, 400, { error: 'Unable to verify PayMongo checkout session.' });
        return;
      }

      const { isPaid, paymentId } = extractPaidStatus(verifiedSession);
      const orderId = verifiedSession.attributes.metadata?.order_id;

      if (isPaid && orderId) {
        await markOrderPaidIdempotently(orderId, paymentId);
      } else if (isPaid) {
        const { data: matched } = await supabaseAdmin
          .from('orders')
          .select('id')
          .eq('paymongo_checkout_id', resourceId)
          .maybeSingle();
        if (matched?.id) {
          await markOrderPaidIdempotently(matched.id as string, paymentId);
        }
      }
    } else {
      const orderId = eventResource?.attributes?.metadata?.order_id;
      if (orderId) {
        const { data: order } = await supabaseAdmin
          .from('orders')
          .select('id, paymongo_checkout_id')
          .eq('id', orderId)
          .maybeSingle();

        if (order?.paymongo_checkout_id) {
          const verifiedSession = await fetchPayMongoCheckoutSession(
            order.paymongo_checkout_id as string,
          );
          if (verifiedSession) {
            const { isPaid, paymentId } = extractPaidStatus(verifiedSession);
            if (isPaid) {
              await markOrderPaidIdempotently(order.id as string, paymentId);
            }
          }
        }
      }
    }

    sendJson(res, 200, { received: true });
    return;
  }

  if (eventType === 'payment.failed') {
    const orderId = eventResource?.attributes?.metadata?.order_id;
    if (orderId) {
      await supabaseAdmin
        .from('orders')
        .update({ payment_status: 'failed' })
        .eq('id', orderId)
        .eq('payment_status', 'pending');
    }
    sendJson(res, 200, { received: true });
    return;
  }

  sendJson(res, 200, { received: true, ignored: eventType });
}
