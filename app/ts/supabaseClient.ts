import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type { Profile } from './types';

const supabaseUrl = import.meta.env.SUPABASE_URL;
const supabasePublishableKey = import.meta.env.SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    'Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY environment configuration.',
  );
}

export const supabase: SupabaseClient = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

/** Return the active Supabase Auth session, or null when signed out. */
export async function getSession(): Promise<Session | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    return null;
  }
  return data.session;
}

/** Fetch the currently authenticated user's profile row from public.profiles. */
export async function getCurrentUserProfile(): Promise<Profile | null> {
  const session = await getSession();
  if (!session?.user) {
    return null;
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return data as Profile;
}

/** Build Authorization headers for authenticated /api calls. */
export async function getAuthHeaders(): Promise<Record<string, string>> {
  const session = await getSession();
  if (!session?.access_token) {
    throw new Error('Authentication required. Please sign in first.');
  }

  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${session.access_token}`,
  };
}

/** Sign out the current user across the browser session. */
export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}
