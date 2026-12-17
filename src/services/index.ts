import { readConfig } from '@/lib/config';
import type { DataStore } from './dataStore';
import { localStore } from './localStore';
import { createSupabaseStore } from './supabaseStore';

/**
 * Data-source switch, driven by VITE_DATA_MODE:
 *   local    – browser-only demo store (no backend needed)
 *   supabase – Supabase Auth + Postgres with Row Level Security
 * A misconfiguration is surfaced on screen instead of silently falling back to demo mode.
 */
function pickStore(): { store: DataStore; configError: string | null } {
  try {
    const cfg = readConfig();
    if (cfg.dataMode === 'supabase') return { store: createSupabaseStore(cfg.supabaseUrl, cfg.supabaseKey), configError: null };
    return { store: localStore, configError: null };
  } catch (e) {
    return { store: localStore, configError: e instanceof Error ? e.message : String(e) };
  }
}

const picked = pickStore();
export const dataStore: DataStore = picked.store;
export const configError: string | null = picked.configError;
export type { AuthEvent, DataStore, Session, SignUpResult } from './dataStore';
