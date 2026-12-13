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
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
    if (authErr || !authData.user) {
      return res.status(401).json({ error: 'Invalid or expired session.' });
    }

    const userId = authData.user.id;
    const body = (req.body || {}) as {
      remove?: boolean;
      imageDataUrl?: string;
    };

    if (body.remove) {
      const { error: updateErr } = await supabaseAdmin
        .from('profiles')
        .update({ avatar_url: '' })
        .eq('id', userId);
      if (updateErr) {
        return res.status(500).json({ error: updateErr.message });
      }
      return res.status(200).json({ avatarUrl: '' });
    }

    const dataUrl = String(body.imageDataUrl || '');
    const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      return res.status(400).json({ error: 'Valid JPEG, PNG, or WebP image data is required.' });
    }

    const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const buffer = Buffer.from(match[2], 'base64');
    if (!buffer.length || buffer.length > 2 * 1024 * 1024) {
      return res.status(400).json({ error: 'Avatar image must be under 2 MB.' });
    }

    const filePath = `avatars/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error: uploadErr } = await supabaseAdmin.storage
      .from('site-assets')
      .upload(filePath, buffer, {
        cacheControl: '3600',
        upsert: false,
        contentType: mimeType,
      });

    if (uploadErr) {
      return res.status(500).json({ error: uploadErr.message || 'Failed to upload avatar.' });
    }

    const { data: urlData } = supabaseAdmin.storage.from('site-assets').getPublicUrl(filePath);
    const avatarUrl = urlData.publicUrl;

    const { error: profErr } = await supabaseAdmin
      .from('profiles')
      .update({ avatar_url: avatarUrl })
      .eq('id', userId);

    if (profErr) {
      return res.status(500).json({ error: profErr.message });
    }

    return res.status(200).json({ avatarUrl });
  } catch (err) {
    console.error('Avatar upload error:', err);
    return res.status(500).json({ error: 'Unexpected server error.' });
  }
}
