import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from './_lib/auth.js';
import { getSupabaseAdmin, sendJson } from './_lib/supabaseAdmin.js';

interface AdminActionBody {
  action?: string;
  userId?: string;
  role?: string;
  orderId?: string;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const admin = await requireAdmin(req, res);
  if (!admin) {
    return;
  }

  const supabaseAdmin = getSupabaseAdmin();

  if (req.method === 'GET') {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, phone, avatar_url, role, created_at, updated_at')
      .order('created_at', { ascending: false });

    if (error) {
      sendJson(res, 500, { error: 'Failed to load user directory.' });
      return;
    }

    sendJson(res, 200, { users: data ?? [] });
    return;
  }

  if (req.method === 'POST') {
    const body = (req.body || {}) as AdminActionBody;

    if (body.action === 'update-role') {
      const targetUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
      const nextRole = body.role === 'admin' || body.role === 'customer' ? body.role : null;

      if (!targetUserId || !nextRole) {
        sendJson(res, 400, { error: 'Valid userId and role (admin | customer) are required.' });
        return;
      }

      if (targetUserId === admin.id && nextRole !== 'admin') {
        sendJson(res, 400, { error: 'You cannot demote your own active administrator account.' });
        return;
      }

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .update({ role: nextRole })
        .eq('id', targetUserId)
        .select('id, email, full_name, phone, avatar_url, role, created_at, updated_at')
        .maybeSingle();

      if (error || !data) {
        sendJson(res, 404, { error: 'User profile not found or role update failed.' });
        return;
      }

      sendJson(res, 200, { user: data });
      return;
    }

    if (body.action === 'delete-order') {
      const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
      if (!orderId) {
        sendJson(res, 400, { error: 'orderId is required.' });
        return;
      }

      const { error } = await supabaseAdmin.from('orders').delete().eq('id', orderId);
      if (error) {
        sendJson(res, 500, { error: 'Failed to delete order.' });
        return;
      }

      sendJson(res, 200, { deletedId: orderId });
      return;
    }

    sendJson(res, 400, { error: 'Unsupported admin action.' });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' });
}
