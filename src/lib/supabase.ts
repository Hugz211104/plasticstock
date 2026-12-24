import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { envResult } from '@/lib/env';

let cachedClient: SupabaseClient<Database> | null = null;

/**
 * Returns the typed Supabase client initialized strictly with the public anon/publishable key.
 * Returns null when client environment variables are missing or invalid so the UI can show
 * a safe configuration screen instead of throwing an unhandled crash.
 */
export function getSupabaseClient(): SupabaseClient<Database> | null {
  if (!envResult.ok) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient<Database>(
      envResult.env.VITE_SUPABASE_URL,
      envResult.env.VITE_SUPABASE_ANON_KEY,
      {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
        },
      },
    );
  }

  return cachedClient;
}
