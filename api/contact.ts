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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const body = (req.body || {}) as {
      name?: string;
      email?: string;
      orderNumber?: string;
      message?: string;
    };

    const customerName = String(body.name || '').trim();
    const customerEmail = String(body.email || '').trim().toLowerCase();
    const orderNumber = String(body.orderNumber || '').trim();
    const message = String(body.message || '').trim();

    if (customerName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (message.length < 3) {
      return res.status(400).json({ error: 'Please enter your message.' });
    }

    const supabaseAdmin = getSupabaseAdmin();
    let userId: string | null = null;
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) {
      const { data: userRes } = await supabaseAdmin.auth.getUser(token);
      if (userRes?.user?.id) {
        userId = userRes.user.id;
      }
    }

    const { data, error } = await supabaseAdmin
      .from('contact_messages')
      .insert({
        user_id: userId,
        customer_name: customerName,
        customer_email: customerEmail,
        order_number: orderNumber,
        message,
        status: 'open',
      })
      .select('*')
      .single();

    if (error) {
      return res.status(500).json({ error: error.message || 'Could not save your message.' });
    }

    return res.status(201).json({ message: data });
  } catch (err) {
    console.error('Contact message error:', err);
    return res.status(500).json({ error: 'Unexpected server error.' });
  }
}
