import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getSupabaseAdmin, sendJson } from './supabaseAdmin.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
}

export interface AuthenticatedAdmin extends AuthenticatedUser {
  role: 'admin';
}

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks(): ReturnType<typeof createRemoteJWKSet> {
  if (cachedJwks) {
    return cachedJwks;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const jwksUrl =
    process.env.SUPABASE_JWKS_URL ||
    (supabaseUrl ? `${supabaseUrl.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json` : '');

  if (!jwksUrl) {
    throw new Error('Server misconfiguration: missing SUPABASE_JWKS_URL or SUPABASE_URL.');
  }

  cachedJwks = createRemoteJWKSet(new URL(jwksUrl));
  return cachedJwks;
}

function extractBearerToken(req: VercelRequest): string | null {
  const rawHeader = req.headers.authorization;
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

/** Verify the caller's Supabase Bearer JWT via JWKS; sends 401 and returns null on failure. */
export async function requireUser(
  req: VercelRequest,
  res: VercelResponse,
): Promise<AuthenticatedUser | null> {
  const token = extractBearerToken(req);
  if (!token) {
    sendJson(res, 401, { error: 'Missing Authorization Bearer token.' });
    return null;
  }

  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
  if (!supabaseUrl) {
    sendJson(res, 500, { error: 'Server configuration error.' });
    return null;
  }

  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: `${supabaseUrl}/auth/v1`,
      audience: 'authenticated',
    });

    if (!payload.sub) {
      sendJson(res, 401, { error: 'Invalid token subject.' });
      return null;
    }

    return {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : '',
    };
  } catch {
    sendJson(res, 401, { error: 'Invalid or expired authentication token.' });
    return null;
  }
}

/** Verify both the caller's JWT and that public.profiles.role === 'admin'. */
export async function requireAdmin(
  req: VercelRequest,
  res: VercelResponse,
): Promise<AuthenticatedAdmin | null> {
  const user = await requireUser(req, res);
  if (!user) {
    return null;
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, email, role')
    .eq('id', user.id)
    .maybeSingle();

  if (error || !data || data.role !== 'admin') {
    sendJson(res, 403, { error: 'Forbidden: Administrator access required.' });
    return null;
  }

  return {
    id: data.id as string,
    email: (data.email as string) || user.email,
    role: 'admin',
  };
}
