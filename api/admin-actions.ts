import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { OrderStatus, PaymentStatus, UserRole } from '../shared/types';
import { getSupabaseAdmin, HttpError, requireApiAdmin } from './_auth';

const VALID_ORDER_STATUSES: OrderStatus[] = ['processing', 'shipped', 'delivered', 'cancelled'];
const VALID_PAYMENT_STATUSES: PaymentStatus[] = ['pending', 'paid', 'failed'];

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const caller = await requireApiAdmin(req);
    const admin = getSupabaseAdmin();
    const body = (req.body || {}) as Record<string, unknown>;
    const action = String(body.action || '');

    switch (action) {
      case 'list_users': {
        const { data, error } = await admin
          .from('profiles')
          .select('*')
          .order('created_at', { ascending: false });

        if (error) throw new HttpError(500, 'Failed to fetch users');
        return res.status(200).json({ users: data || [] });
      }

      case 'update_user_role': {
        const userId = String(body.user_id || '').trim();
        const role = String(body.role || '') as UserRole;
        if (!userId || (role !== 'admin' && role !== 'customer')) {
          throw new HttpError(400, 'Invalid user_id or role');
        }
        if (userId === caller.userId && role !== 'admin') {
          throw new HttpError(400, 'You cannot remove your own admin role');
        }

        const { data, error } = await admin
          .from('profiles')
          .update({ role })
          .eq('id', userId)
          .select()
          .single();

        if (error) throw new HttpError(500, 'Failed to update user role');
        return res.status(200).json({ user: data });
      }

      case 'delete_user': {
        const userId = String(body.user_id || '').trim();
        if (!userId) {
          throw new HttpError(400, 'Missing user_id');
        }
        if (userId === caller.userId) {
          throw new HttpError(400, 'You cannot delete your own active admin account');
        }

        const { error } = await admin.auth.admin.deleteUser(userId);
        if (error) {
          throw new HttpError(
            409,
            'Cannot delete user with existing orders or dependencies'
          );
        }
        return res.status(200).json({ deleted: true, user_id: userId });
      }

      case 'list_orders': {
        const { data, error } = await admin
          .from('orders')
          .select('*, order_items(*)')
          .order('created_at', { ascending: false });

        if (error) throw new HttpError(500, 'Failed to fetch orders');
        return res.status(200).json({ orders: data || [] });
      }

      case 'update_order_status': {
        const orderId = String(body.order_id || '').trim();
        const orderStatus = String(body.order_status || '') as OrderStatus;
        const paymentStatus = body.payment_status
          ? (String(body.payment_status) as PaymentStatus)
          : undefined;

        if (!orderId || !VALID_ORDER_STATUSES.includes(orderStatus)) {
          throw new HttpError(400, 'Invalid order_id or order_status');
        }
        if (paymentStatus && !VALID_PAYMENT_STATUSES.includes(paymentStatus)) {
          throw new HttpError(400, 'Invalid payment_status');
        }

        const updates: Record<string, string> = { order_status: orderStatus };
        if (paymentStatus) updates.payment_status = paymentStatus;

        const { data, error } = await admin
          .from('orders')
          .update(updates)
          .eq('id', orderId)
          .select('*, order_items(*)')
          .single();

        if (error) throw new HttpError(500, 'Failed to update order');
        return res.status(200).json({ order: data });
      }

      default:
        throw new HttpError(400, 'Unsupported admin action');
    }
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Admin actions error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
