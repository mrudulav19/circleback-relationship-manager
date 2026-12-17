import type { DataStore } from './dataStore';
import { localStore } from './localStore';

/**
 * Data-source switch. Phase 1 only ships the local demo store.
 * Phase 2 adds `supabaseStore` and selects it when VITE_DATA_MODE=supabase.
 */
export const dataStore: DataStore = localStore;
export type { DataStore, Session } from './dataStore';
