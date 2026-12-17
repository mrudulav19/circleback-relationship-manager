import type { AuthChangeEvent, PostgrestError, Session as SbSession, SupabaseClient } from '@supabase/supabase-js';
import type {
  AppNotification, Contact, ContactInput, GiftIdea, GiftInput, Interaction, InteractionInput, Profile, ReminderPreferences,
} from '@/types';
import { createSupabaseClient } from '@/lib/supabase';
import type { AuthEvent, DataStore, Session } from './dataStore';

/**
 * Supabase implementation of DataStore.
 *
 * Security model: the browser holds only the publishable/anon key and the user's JWT.
 * Row Level Security policies (supabase/migrations) restrict every table to
 * `user_id = auth.uid()`, so the `userId` arguments here are a convenience for
 * inserts and query planning, never the security boundary.
 *
 * Side effects that must be atomic live in Postgres triggers:
 *  - signup creates the profile and default reminder preferences;
 *  - logging an interaction moves last_contacted_at forward and completes open overdue reminders;
 *  - deleting an interaction recomputes last_contacted_at.
 */

const toSession = (s: SbSession | null): Session | null =>
  s?.user ? { user_id: s.user.id, email: s.user.email ?? '' } : null;

function fail(error: PostgrestError | { message: string } | null, fallback = 'Something went wrong'): never {
  const message = error?.message ?? fallback;
  // Friendlier wording for the errors people actually hit.
  if (/Invalid login credentials/i.test(message)) throw new Error('Incorrect email or password.');
  if (/Email not confirmed/i.test(message)) throw new Error('Please confirm your email address first. Check your inbox for the link.');
  if (/User already registered/i.test(message)) throw new Error('An account with this email already exists.');
  if (/rate limit/i.test(message)) throw new Error('Too many attempts. Please wait a minute and try again.');
  if (/JWT expired|invalid JWT/i.test(message)) throw new Error('Your session has expired. Please sign in again.');
  throw new Error(message);
}

/** Unwraps a Supabase response, throwing a readable Error on failure. */
function must<T>(res: { data: T | null; error: PostgrestError | null }, what: string): T {
  if (res.error) fail(res.error);
  if (res.data === null) throw new Error(`${what} not found`);
  return res.data;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const asGift = (row: GiftIdea): GiftIdea => ({ ...row, estimated_price: num(row.estimated_price) });

const EVENT_MAP: Partial<Record<AuthChangeEvent, AuthEvent>> = {
  INITIAL_SESSION: 'SIGNED_IN',
  SIGNED_IN: 'SIGNED_IN',
  SIGNED_OUT: 'SIGNED_OUT',
  PASSWORD_RECOVERY: 'PASSWORD_RECOVERY',
  TOKEN_REFRESHED: 'UPDATED',
  USER_UPDATED: 'UPDATED',
};

const PREF_COLUMNS = [
  'in_app_enabled', 'email_enabled', 'notify_checkins', 'notify_birthdays', 'notify_gifts',
  'due_soon_window_days', 'checkin_defaults', 'birthday_schedules',
] as const;

export function createSupabaseStore(url: string, key: string, client?: SupabaseClient): DataStore {
  const sb = client ?? createSupabaseClient(url, key);
  const ensureProfile = async () => {
    const { error } = await sb.rpc('ensure_my_profile');
    if (error) {
      if (/ensure_my_profile|schema cache|does not exist/i.test(error.message)) {
        throw new Error('The CircleBack database schema is missing. Run `npx supabase db push --remote`, then reload.');
      }
      fail(error);
    }
  };
  const origin = () => (typeof window !== 'undefined' ? window.location.origin : '');

  const store: DataStore = {
    mode: 'supabase',

    // ── Auth
    async getSession() {
      const { data, error } = await sb.auth.getSession();
      if (error) fail(error);
      return toSession(data.session);
    },

    onAuthStateChange(listener) {
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        const mapped = EVENT_MAP[event];
        // Never call Supabase from inside this callback (it can deadlock the auth lock); just report.
        if (mapped) listener(mapped, toSession(session));
      });
      return () => data.subscription.unsubscribe();
    },

    async signUp(email, password, displayName, timezone) {
      const { data, error } = await sb.auth.signUp({
        email: email.trim(),
        password,
        options: {
          // Read by the handle_new_user() trigger to create the profile.
          data: { display_name: displayName, timezone },
          emailRedirectTo: `${origin()}/`,
        },
      });
      if (error) fail(error);
      return { session: toSession(data.session) };
    },

    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) fail(error);
      const session = toSession(data.session);
      if (!session) throw new Error('Sign-in did not return a session.');
      return session;
    },

    async signOut() {
      const { error } = await sb.auth.signOut();
      if (error) fail(error);
    },

    async requestPasswordReset(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${origin()}/reset-password`,
      });
      if (error) fail(error);
    },

    async updatePassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) fail(error);
    },

    // ── Profile & preferences
    async getProfile(userId) {
      const first = await sb.from('profiles').select('*').eq('id', userId).maybeSingle<Profile>();
      if (first.error) fail(first.error);
      if (first.data) return first.data;
      // Account created before the schema existed: let the database create the missing rows.
      await ensureProfile();
      return must(await sb.from('profiles').select('*').eq('id', userId).single<Profile>(), 'Profile');
    },
    async updateProfile(userId, patch) {
      const { display_name, timezone } = patch;
      return must(
        await sb.from('profiles').update({ display_name, timezone }).eq('id', userId).select('*').single<Profile>(),
        'Profile',
      );
    },
    async getPreferences(userId) {
      const first = await sb.from('reminder_preferences').select('*').eq('user_id', userId).maybeSingle<ReminderPreferences>();
      if (first.error) fail(first.error);
      if (first.data) return first.data;
      await ensureProfile();
      return must(
        await sb.from('reminder_preferences').select('*').eq('user_id', userId).single<ReminderPreferences>(),
        'Preferences',
      );
    },
    async updatePreferences(userId, patch) {
      const row: Record<string, unknown> = {};
      for (const k of PREF_COLUMNS) if (patch[k] !== undefined) row[k] = patch[k];
      return must(
        await sb.from('reminder_preferences').update(row).eq('user_id', userId).select('*').single<ReminderPreferences>(),
        'Preferences',
      );
    },

    // ── Contacts
    async listContacts(userId) {
      return must(await sb.from('contacts').select('*').eq('user_id', userId).order('full_name').returns<Contact[]>(), 'Contacts');
    },
    async createContact(userId, input: ContactInput) {
      return must(await sb.from('contacts').insert({ ...input, user_id: userId }).select('*').single<Contact>(), 'Contact');
    },
    async updateContact(userId, id, patch) {
      return must(
        await sb.from('contacts').update(patch).eq('id', id).eq('user_id', userId).select('*').single<Contact>(),
        'Contact',
      );
    },
    async deleteContact(userId, id) {
      // Interactions, gifts and notifications go with it (ON DELETE CASCADE).
      const { error } = await sb.from('contacts').delete().eq('id', id).eq('user_id', userId);
      if (error) fail(error);
    },

    // ── Interactions
    async listInteractions(userId) {
      return must(
        await sb.from('interactions').select('*').eq('user_id', userId).order('occurred_on', { ascending: false }).returns<Interaction[]>(),
        'Interactions',
      );
    },
    async logInteraction(userId, input: InteractionInput) {
      const interaction = must(
        await sb.from('interactions').insert({ ...input, user_id: userId }).select('*').single<Interaction>(),
        'Interaction',
      );
      // The insert trigger has already moved last_contacted_at; read the contact back.
      const contact = must(
        await sb.from('contacts').select('*').eq('id', input.contact_id).single<Contact>(),
        'Contact',
      );
      return { interaction, contact };
    },
    async deleteInteraction(userId, id) {
      const { error } = await sb.from('interactions').delete().eq('id', id).eq('user_id', userId);
      if (error) fail(error);
    },

    // ── Gifts
    async listGifts(userId) {
      const rows = must(
        await sb.from('gift_ideas').select('*').eq('user_id', userId).order('created_at', { ascending: false }).returns<GiftIdea[]>(),
        'Gifts',
      );
      return rows.map(asGift);
    },
    async createGift(userId, input) {
      return asGift(must(await sb.from('gift_ideas').insert({ ...input, user_id: userId }).select('*').single<GiftIdea>(), 'Gift'));
    },
    async updateGift(userId, id, patch: Partial<GiftInput>) {
      return asGift(must(
        await sb.from('gift_ideas').update(patch).eq('id', id).eq('user_id', userId).select('*').single<GiftIdea>(),
        'Gift',
      ));
    },
    async deleteGift(userId, id) {
      const { error } = await sb.from('gift_ideas').delete().eq('id', id).eq('user_id', userId);
      if (error) fail(error);
    },

    // ── Notifications
    async listNotifications(userId) {
      return must(
        await sb.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(500)
          .returns<AppNotification[]>(),
        'Notifications',
      );
    },
    async syncReminders(userId, candidates, emailEnabled) {
      if (candidates.length) {
        const rows = candidates.map((c) => ({
          ...c,
          user_id: userId,
          // Real delivery is done by the scheduled Edge Function (Phase 8).
          email_status: emailEnabled ? 'pending' : 'skipped',
        }));
        // ON CONFLICT (user_id, dedupe_key) DO NOTHING: duplicate prevention lives in the database.
        const { error } = await sb.from('notifications').upsert(rows, { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true });
        if (error) fail(error);
      }
      return store.listNotifications(userId);
    },
    async markNotificationRead(userId, id, isRead) {
      const { error } = await sb.from('notifications')
        .update({ read_at: isRead ? new Date().toISOString() : null })
        .eq('id', id).eq('user_id', userId);
      if (error) fail(error);
    },
    async markNotificationCompleted(userId, id, completed) {
      const now = new Date().toISOString();
      const { error } = await sb.from('notifications')
        .update({ completed_at: completed ? now : null })
        .eq('id', id).eq('user_id', userId);
      if (error) fail(error);
      if (completed) {
        const res = await sb.from('notifications').update({ read_at: now }).eq('id', id).eq('user_id', userId).is('read_at', null);
        if (res.error) fail(res.error);
      }
    },
    async markAllNotificationsRead(userId) {
      const { error } = await sb.from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('user_id', userId).is('read_at', null);
      if (error) fail(error);
    },
  };
  return store;
}
