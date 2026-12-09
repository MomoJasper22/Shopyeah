import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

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

async function authenticateAdmin(req: VercelRequest) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { status: 401 as const, error: 'Authentication required.' };
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData.user) {
    return { status: 401 as const, error: 'Invalid or expired session.' };
  }

  const { data: profile, error: profErr } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', authData.user.id)
    .single();

  if (profErr || !profile || profile.role !== 'admin') {
    return { status: 403 as const, error: 'Admin privileges required.' };
  }

  return { status: 200 as const, supabaseAdmin, adminUserId: authData.user.id };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const auth = await authenticateAdmin(req);
    if (auth.status !== 200) {
      return res.status(auth.status).json({ error: auth.error });
    }
    const { supabaseAdmin } = auth;

    if (req.method === 'GET') {
      const [{ count: totalProducts }, { data: ordersData, error: ordersErr }] = await Promise.all([
        supabaseAdmin.from('products').select('id', { count: 'exact', head: true }),
        supabaseAdmin
          .from('orders')
          .select('*, order_items(*)')
          .order('created_at', { ascending: false }),
      ]);

      if (ordersErr) {
        return res.status(500).json({ error: ordersErr.message });
      }

      const orders = ordersData || [];
      const paidRevenue = orders
        .filter((o) => o.order_status !== 'cancelled' && (o.payment_status === 'paid' || o.order_status === 'delivered'))
        .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

      const pendingOrders = orders.filter((o) => o.order_status === 'processing').length;

      return res.status(200).json({
        stats: {
          totalProducts: totalProducts || 0,
          totalOrders: orders.length,
          paidRevenue,
          pendingOrders,
        },
        orders,
      });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }

    const body = (req.body || {}) as {
      action?: string;
      orderId?: string;
      orderStatus?: 'processing' | 'shipped' | 'delivered' | 'cancelled';
      paymentStatus?: 'pending' | 'paid' | 'failed' | 'unpaid';
    };

    if (body.action === 'update-order-status') {
      if (!body.orderId) {
        return res.status(400).json({ error: 'orderId is required.' });
      }
      const updates: Record<string, string> = {};
      if (body.orderStatus && ['processing', 'shipped', 'delivered', 'cancelled'].includes(body.orderStatus)) {
        updates.order_status = body.orderStatus;
      }
      if (body.paymentStatus && ['pending', 'paid', 'failed', 'unpaid'].includes(body.paymentStatus)) {
        updates.payment_status = body.paymentStatus;
      }
      if (!Object.keys(updates).length) {
        return res.status(400).json({ error: 'No valid status updates provided.' });
      }

      const { data, error } = await supabaseAdmin
        .from('orders')
        .update(updates)
        .eq('id', body.orderId)
        .select('*, order_items(*)')
        .single();

      if (error) {
        return res.status(500).json({ error: error.message });
      }
      return res.status(200).json({ order: data });
    }

    if (body.action === 'sync-paymongo') {
      if (!body.orderId) {
        return res.status(400).json({ error: 'orderId is required.' });
      }
      const { data: order } = await supabaseAdmin
        .from('orders')
        .select('id, paymongo_checkout_id, payment_status')
        .eq('id', body.orderId)
        .single();

      if (!order?.paymongo_checkout_id) {
        return res.status(400).json({ error: 'Order does not have a PayMongo checkout ID.' });
      }

      const paymongoSecret = (process.env.PAYMONGO_SECRET_KEY || '').trim().replace(/^['"]|['"]$/g, '');
      if (!paymongoSecret || !paymongoSecret.startsWith('sk_')) {
        return res.status(500).json({ error: 'Valid PAYMONGO_SECRET_KEY (sk_...) is not configured.' });
      }

      const basicAuth = Buffer.from(`${paymongoSecret}:`).toString('base64');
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
        const errJson = (await pmRes.json().catch(() => ({}))) as { errors?: Array<{ detail?: string }> };
        const detail = errJson.errors?.[0]?.detail || `HTTP ${pmRes.status}`;
        return res.status(502).json({
          error:
            pmRes.status === 401
              ? `PayMongo rejected PAYMONGO_SECRET_KEY (401: ${detail}).`
              : `Failed to query PayMongo checkout session (${detail}).`,
        });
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
      const isPaid =
        attrs?.payment_intent?.attributes?.status === 'succeeded' ||
        Boolean(attrs?.payments?.some((p) => p.attributes?.status === 'paid'));

      if (isPaid && order.payment_status === 'pending') {
        const { data: updated, error } = await supabaseAdmin
          .from('orders')
          .update({ payment_status: 'paid' })
          .eq('id', order.id)
          .eq('payment_status', 'pending')
          .select('*, order_items(*)')
          .single();

        if (error) {
          return res.status(500).json({ error: error.message });
        }

        if (updated) {
          for (const item of (updated.order_items || []) as Array<{ product_id: number | null; quantity: number }>) {
            if (!item.product_id) continue;
            const { data: prod } = await supabaseAdmin
              .from('products')
              .select('stock')
              .eq('id', item.product_id)
              .single();
            if (prod && typeof prod.stock === 'number') {
              await supabaseAdmin
                .from('products')
                .update({ stock: Math.max(0, prod.stock - item.quantity) })
                .eq('id', item.product_id);
            }
          }
        }
        return res.status(200).json({ order: updated, isPaid });
      }

      const { data: currentOrder, error } = await supabaseAdmin
        .from('orders')
        .select('*, order_items(*)')
        .eq('id', order.id)
        .single();

      if (error) {
        return res.status(500).json({ error: error.message });
      }
      return res.status(200).json({ order: currentOrder, isPaid });
    }

    return res.status(400).json({ error: 'Unsupported admin action.' });
  } catch (err) {
    console.error('Admin API error:', err);
    return res.status(500).json({ error: 'Unexpected server error.' });
  }
}
