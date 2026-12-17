/** Runtime configuration read from Vite env vars (see .env.example). */

export type DataMode = 'local' | 'supabase';

export interface AppConfig {
  dataMode: DataMode;
  supabaseUrl: string;
  /** Publishable key (sb_publishable_…) or the legacy anon key. Safe to expose to the browser. */
  supabaseKey: string;
}

export function readConfig(env: Record<string, string | undefined> = import.meta.env): AppConfig {
  const rawMode = (env.VITE_DATA_MODE ?? 'local').trim().toLowerCase();
  if (rawMode !== 'local' && rawMode !== 'supabase') {
    throw new Error(`VITE_DATA_MODE must be "local" or "supabase" (got "${rawMode}").`);
  }
  const supabaseUrl = (env.VITE_SUPABASE_URL ?? '').trim();
  const supabaseKey = (env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();

  if (rawMode === 'supabase') {
    if (!/^https?:\/\//.test(supabaseUrl) || supabaseUrl.includes('your-project-ref')) {
      throw new Error('VITE_DATA_MODE=supabase needs VITE_SUPABASE_URL set to your project URL in .env.');
    }
    if (!supabaseKey || supabaseKey.startsWith('your-')) {
      throw new Error('VITE_DATA_MODE=supabase needs VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in .env.');
    }
    if (supabaseKey.startsWith('sb_secret_') || /service_role/.test(decodeJwtRole(supabaseKey))) {
      throw new Error('That is a secret/service-role key. Use the publishable (anon) key in the browser.');
    }
  }
  return { dataMode: rawMode, supabaseUrl, supabaseKey };
}

function decodeJwtRole(key: string): string {
  const part = key.split('.')[1];
  if (!part) return '';
  try {
    return String(JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).role ?? '');
  } catch {
    return '';
  }
}
