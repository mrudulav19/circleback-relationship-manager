import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Browser Supabase client. Uses only the publishable/anon key: every query runs as the
 * signed-in user and Row Level Security decides what that user may read or change.
 */
export function createSupabaseClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // Google sends the browser back with a one-time code; the client exchanges it for a session.
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  });
}
