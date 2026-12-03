import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { VercelResponse } from '@vercel/node';

let cachedAdminClient: SupabaseClient | null = null;

/** Return a singleton Supabase client authenticated with SUPABASE_SECRET_KEY. */
export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdminClient) {
    return cachedAdminClient;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

  if (!supabaseUrl || !supabaseSecretKey) {
    throw new Error('Server misconfiguration: missing SUPABASE_URL or SUPABASE_SECRET_KEY.');
  }

  cachedAdminClient = createClient(supabaseUrl, supabaseSecretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return cachedAdminClient;
}

/** Send a JSON response with consistent status code handling. */
export function sendJson(res: VercelResponse, statusCode: number, body: unknown): void {
  res.status(statusCode).json(body);
}
