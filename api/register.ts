import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getSupabaseAdmin, HttpError } from './_auth';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const fullName = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').replace(/[\s-]/g, '');
    const password = String(body.password || '');

    if (fullName.length < 2) {
      throw new HttpError(400, 'Please enter your full name.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      throw new HttpError(400, 'Please enter a valid email address.');
    }
    if (!phone) {
      throw new HttpError(400, 'Please enter your mobile number.');
    }
    if (password.length < 8) {
      throw new HttpError(400, 'Password must be at least 8 characters.');
    }

    const admin = getSupabaseAdmin();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        phone,
      },
    });

    if (error) {
      const msg = error.message || 'Unable to create account.';
      if (/already|registered|exists/i.test(msg)) {
        throw new HttpError(409, 'An account with this email already exists. Try signing in instead.');
      }
      throw new HttpError(400, msg);
    }

    return res.status(200).json({
      user: {
        id: data.user.id,
        email: data.user.email,
      },
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Register endpoint error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
