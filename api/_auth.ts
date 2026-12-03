import type { VercelRequest } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { UserRole } from '../shared/types';

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface AuthenticatedUser {
  userId: string;
  email: string;
  role: UserRole;
}

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || '';
const SUPABASE_JWKS_URL =
  process.env.SUPABASE_JWKS_URL ||
  (SUPABASE_URL ? `${SUPABASE_URL.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json` : '');

let jwksResolver: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwksResolver && SUPABASE_JWKS_URL) {
    jwksResolver = createRemoteJWKSet(new URL(SUPABASE_JWKS_URL));
  }
  return jwksResolver;
}

export function getSupabaseAdmin(): SupabaseClient {
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new HttpError(500, 'Server Supabase credentials are not configured');
  }
  return createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function verifyTokenSubject(token: string, admin: SupabaseClient): Promise<string> {
  const jwks = getJwks();
  if (jwks && SUPABASE_URL) {
    try {
      const { payload } = await jwtVerify(token, jwks, {
        issuer: `${SUPABASE_URL.replace(/\/$/, '')}/auth/v1`,
      });
      if (payload.sub) return payload.sub;
    } catch {
      // Fallback to Supabase Auth getUser if project signs with legacy HS256 secret
    }
  }

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    throw new HttpError(401, 'Invalid or expired authentication token');
  }
  return data.user.id;
}

export async function requireApiAuth(req: VercelRequest): Promise<AuthenticatedUser> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new HttpError(401, 'Missing Bearer authorization token');
  }

  const token = match[1].trim();
  const admin = getSupabaseAdmin();
  const userId = await verifyTokenSubject(token, admin);

  const { data: profile, error } = await admin
    .from('profiles')
    .select('id, email, role')
    .eq('id', userId)
    .maybeSingle();

  if (error || !profile) {
    throw new HttpError(401, 'Authenticated profile not found');
  }

  return {
    userId: String(profile.id),
    email: String(profile.email || ''),
    role: profile.role === 'admin' ? 'admin' : 'customer',
  };
}

export async function requireApiAdmin(req: VercelRequest): Promise<AuthenticatedUser> {
  const user = await requireApiAuth(req);
  if (user.role !== 'admin') {
    throw new HttpError(403, 'Admin privileges required');
  }
  return user;
}
