import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSupabaseAdmin, decrementOrderStock } from './_server';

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
      if (req.query?.view === 'users') {
        const [usersListRes, profilesRes, ordersRes] = await Promise.all([
          supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
          supabaseAdmin.from('profiles').select('*').order('created_at', { ascending: false }),
          supabaseAdmin
            .from('orders')
            .select('id, user_id, tracking_id, total_amount, order_status, payment_status, created_at')
            .order('created_at', { ascending: false }),
        ]);

        if (profilesRes.error) {
          return res.status(500).json({ error: profilesRes.error.message });
        }

        const authMap = new Map<
          string,
          {
            last_sign_in_at: string | null;
            email_confirmed_at: string | null;
            banned_until: string | null;
          }
        >();
        for (const u of usersListRes.data?.users || []) {
          authMap.set(u.id, {
            last_sign_in_at: u.last_sign_in_at || null,
            email_confirmed_at: u.email_confirmed_at || null,
            banned_until: (u as { banned_until?: string | null }).banned_until || null,
          });
        }

        const orderStats = new Map<
          string,
          {
            ordersCount: number;
            totalSpent: number;
            lastOrderAt: string | null;
            recentOrders: Array<{
              id: string;
              tracking_id: string;
              total_amount: number;
              order_status: string;
              payment_status: string;
              created_at: string;
            }>;
          }
        >();

        for (const o of (ordersRes.data || []) as Array<{
          id: string;
          user_id: string;
          tracking_id: string;
          total_amount: number;
          order_status: string;
          payment_status: string;
          created_at: string;
        }>) {
          const cur = orderStats.get(o.user_id) || {
            ordersCount: 0,
            totalSpent: 0,
            lastOrderAt: null,
            recentOrders: [],
          };
          cur.ordersCount += 1;
          if (o.order_status !== 'cancelled') {
            cur.totalSpent += Number(o.total_amount || 0);
          }
          if (!cur.lastOrderAt) {
            cur.lastOrderAt = o.created_at;
          }
          if (cur.recentOrders.length < 5) {
            cur.recentOrders.push(o);
          }
          orderStats.set(o.user_id, cur);
        }

        const nowMs = Date.now();
        const users = (profilesRes.data || [])
          .map((p: Record<string, unknown>) => {
            const id = String(p.id || '');
            const authMeta = authMap.get(id);
            const bannedUntil = authMeta?.banned_until ? Date.parse(authMeta.banned_until) : 0;
            const isBanned = Number.isFinite(bannedUntil) && bannedUntil > nowMs;
            if (isBanned) return null;
            const stats = orderStats.get(id) || {
              ordersCount: 0,
              totalSpent: 0,
              lastOrderAt: null,
              recentOrders: [],
            };
            return {
              id,
              customer_code: p.customer_code || null,
              email: String(p.email || ''),
              full_name: String(p.full_name || ''),
              phone: String(p.phone || ''),
              avatar_url: String(p.avatar_url || ''),
              default_address: (p.default_address && typeof p.default_address === 'object' ? p.default_address : {}) as Record<string, string>,
              role: p.role === 'admin' ? 'admin' : 'customer',
              created_at: String(p.created_at || ''),
              updated_at: String(p.updated_at || ''),
              last_sign_in_at: authMeta?.last_sign_in_at || null,
              email_confirmed_at: authMeta?.email_confirmed_at || null,
              orders_count: stats.ordersCount,
              total_spent: stats.totalSpent,
              last_order_at: stats.lastOrderAt,
              recent_orders: stats.recentOrders,
            };
          })
          .filter((u): u is NonNullable<typeof u> => u !== null);

        return res.status(200).json({ users });
      }

      if (req.query?.view === 'support') {
        const { data: messages, error: msgErr } = await supabaseAdmin
          .from('contact_messages')
          .select('*')
          .order('created_at', { ascending: false });
        if (msgErr) {
          return res.status(500).json({ error: msgErr.message });
        }
        return res.status(200).json({ messages: messages || [] });
      }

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
      userId?: string;
      fullName?: string;
      email?: string;
      password?: string;
      phone?: string;
      role?: 'admin' | 'customer';
      messageId?: string;
      supportStatus?: 'open' | 'in_progress' | 'resolved';
      adminNote?: string;
    };

    if (body.action === 'update-support-status') {
      const messageId = String(body.messageId || '').trim();
      if (!messageId) {
        return res.status(400).json({ error: 'messageId is required.' });
      }
      const updates: Record<string, string> = {};
      if (body.supportStatus && ['open', 'in_progress', 'resolved'].includes(body.supportStatus)) {
        updates.status = body.supportStatus;
      }
      if (typeof body.adminNote === 'string') {
        updates.admin_note = body.adminNote.trim();
      }
      if (!Object.keys(updates).length) {
        return res.status(400).json({ error: 'No support updates provided.' });
      }

      const { data: updatedMsg, error: updErr } = await supabaseAdmin
        .from('contact_messages')
        .update(updates)
        .eq('id', messageId)
        .select('*')
        .single();
      if (updErr) {
        return res.status(500).json({ error: updErr.message });
      }
      return res.status(200).json({ message: updatedMsg });
    }

    if (body.action === 'delete-support-message') {
      const messageId = String(body.messageId || '').trim();
      if (!messageId) {
        return res.status(400).json({ error: 'messageId is required.' });
      }
      const { error: delErr } = await supabaseAdmin
        .from('contact_messages')
        .delete()
        .eq('id', messageId);
      if (delErr) {
        return res.status(500).json({ error: delErr.message });
      }
      return res.status(200).json({ ok: true, messageId });
    }

    if (body.action === 'create-user') {
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const fullName = String(body.fullName || '').trim();
      const phone = String(body.phone || '').trim();
      const role: 'admin' | 'customer' = body.role === 'admin' ? 'admin' : 'customer';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Valid email address is required.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters.' });
      }
      if (fullName.length < 2) {
        return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      }

      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          phone: phone || null,
          role,
        },
      });

      if (createErr || !created.user) {
        return res.status(400).json({ error: createErr?.message || 'Could not create user.' });
      }

      const { data: profileRow, error: profErr } = await supabaseAdmin
        .from('profiles')
        .upsert(
          {
            id: created.user.id,
            email,
            full_name: fullName,
            phone: phone || null,
            role,
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();

      if (profErr) {
        return res.status(500).json({ error: profErr.message });
      }

      return res.status(201).json({
        user: {
          ...profileRow,
          last_sign_in_at: null,
          email_confirmed_at: created.user.email_confirmed_at || null,
          orders_count: 0,
          total_spent: 0,
          last_order_at: null,
          recent_orders: [],
        },
      });
    }

    if (body.action === 'deactivate-user') {
      const targetUserId = String(body.userId || '').trim();
      if (!targetUserId) {
        return res.status(400).json({ error: 'userId is required.' });
      }
      if (targetUserId === auth.adminUserId) {
        return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
      }

      const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
        ban_duration: '876000h',
      });
      if (banErr) {
        return res.status(400).json({ error: banErr.message });
      }

      return res.status(200).json({ ok: true, userId: targetUserId });
    }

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
          await decrementOrderStock(
            supabaseAdmin,
            (updated.order_items || []) as Array<{
              product_id: number | null;
              quantity: number;
              variant_label?: string | null;
            }>
          );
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
