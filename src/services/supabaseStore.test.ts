import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseStore, isNewDefaultProfile } from './supabaseStore';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
}
Object.defineProperty(globalThis, 'sessionStorage', { value: new MemoryStorage(), configurable: true });
Object.defineProperty(globalThis, 'window', { value: { location: { origin: 'https://circleback.example' } }, configurable: true });

const MINUTE = 60_000;

/** A fake client with just the calls these tests make. */
function fakeClient(profile: { timezone: string; created_at: string }) {
  const signInWithOAuth = vi.fn().mockResolvedValue({ data: {}, error: null });
  const updates: unknown[] = [];
  const row = { id: 'u1', email: 'gia@gmail.com', display_name: 'Gia', updated_at: profile.created_at, ...profile };
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: row, error: null }),
    single: async () => ({ data: row, error: null }),
    update: (patch: Record<string, unknown>) => { updates.push(patch); Object.assign(row, patch); return query; },
  };
  const client = { auth: { signInWithOAuth }, from: () => query } as unknown as SupabaseClient;
  return { client, signInWithOAuth, updates };
}

describe('supabaseStore Google sign-in', () => {
  it('sends the browser to Google and back to the app, with the account chooser', async () => {
    const { client, signInWithOAuth } = fakeClient({ timezone: 'UTC', created_at: new Date().toISOString() });
    await createSupabaseStore('', '', client).signInWithGoogle('Asia/Kolkata');
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'https://circleback.example/', queryParams: { prompt: 'select_account' } },
    });
  });

  it('reports an error from Supabase (e.g. the Google provider is not enabled)', async () => {
    const { client, signInWithOAuth } = fakeClient({ timezone: 'UTC', created_at: new Date().toISOString() });
    signInWithOAuth.mockResolvedValue({ data: {}, error: { message: 'Unsupported provider: provider is not enabled' } });
    await expect(createSupabaseStore('', '', client).signInWithGoogle('UTC')).rejects.toThrow(/provider is not enabled/);
  });

  it('gives a brand-new Google account the browser timezone, once', async () => {
    const { client, updates } = fakeClient({ timezone: 'UTC', created_at: new Date().toISOString() });
    const store = createSupabaseStore('', '', client);
    await store.signInWithGoogle('Asia/Kolkata');
    expect((await store.getProfile('u1')).timezone).toBe('Asia/Kolkata');
    expect(updates).toEqual([{ timezone: 'Asia/Kolkata' }]);
    await store.getProfile('u1');
    expect(updates).toHaveLength(1);
  });

  it('never changes the timezone of an existing account', async () => {
    const { client, updates } = fakeClient({ timezone: 'UTC', created_at: new Date(Date.now() - 60 * MINUTE).toISOString() });
    const store = createSupabaseStore('', '', client);
    await store.signInWithGoogle('Asia/Kolkata');
    expect((await store.getProfile('u1')).timezone).toBe('UTC');
    expect(updates).toEqual([]);
  });

  it('isNewDefaultProfile: only fresh accounts still on the UTC default', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    const at = (minAgo: number) => new Date(now - minAgo * MINUTE).toISOString();
    expect(isNewDefaultProfile({ timezone: 'UTC', created_at: at(1) }, 'Europe/Berlin', now)).toBe(true);
    expect(isNewDefaultProfile({ timezone: 'UTC', created_at: at(20) }, 'Europe/Berlin', now)).toBe(false);
    expect(isNewDefaultProfile({ timezone: 'Asia/Tokyo', created_at: at(1) }, 'Europe/Berlin', now)).toBe(false);
    expect(isNewDefaultProfile({ timezone: 'UTC', created_at: at(1) }, 'UTC', now)).toBe(false);
  });

  it('explains a project where the Google provider is still off, without leaving the app', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ external: { google: false, email: true } }) });
    vi.stubGlobal('fetch', fetchMock);
    const { client, signInWithOAuth } = fakeClient({ timezone: 'UTC', created_at: new Date().toISOString() });
    await expect(createSupabaseStore('https://ref.supabase.co', 'pk', client).signInWithGoogle('UTC'))
      .rejects.toThrow(/not turned on/);
    expect(fetchMock).toHaveBeenCalledWith('https://ref.supabase.co/auth/v1/settings', { headers: { apikey: 'pk' } });
    expect(signInWithOAuth).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ external: { google: true } }) });
    await createSupabaseStore('https://ref.supabase.co', 'pk', client).signInWithGoogle('UTC');
    fetchMock.mockRejectedValue(new Error('offline'));
    await createSupabaseStore('https://ref.supabase.co', 'pk', client).signInWithGoogle('UTC');
    expect(signInWithOAuth).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('the demo account is not available', async () => {
    const { client } = fakeClient({ timezone: 'UTC', created_at: new Date().toISOString() });
    await expect(createSupabaseStore('', '', client).signInDemo('x', 'UTC')).rejects.toThrow(/demo mode/);
  });
});
