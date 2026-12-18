import type { AuthChangeEvent, PostgrestError, Session as SbSession, SupabaseClient } from '@supabase/supabase-js';
import type {
  AppNotification, Contact, ContactInput, GiftIdea, GiftInput, Interaction, InteractionInput, Profile, ReminderPreferences,
} from '@/types';
import { createSupabaseClient } from '@/lib/supabase';
import { normalizeContactInput, normalizeContactPatch } from '@/utils/contacts';
import { normalizeGiftPatch } from '@/utils/gifts';
import { normalizeInteractionInput } from '@/utils/interactions';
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
 *  - last_contacted_at = later of the date typed on the contact form and the latest interaction,
 *    recomputed on every interaction insert, edit and delete; next_checkin_on is a generated column;
 *  - logging an interaction completes open overdue reminders for that person;
 *  - notifications are created only by the database (refresh_my_notifications / the Phase 8 scheduler);
 *  - gift purchase/given dates follow the status, and a purchased or given gift completes
 *    open gift preparation reminders for that person.
 */

const toSession = (s: SbSession | null): Session | null =>
  s?.user ? { user_id: s.user.id, email: s.user.email ?? '' } : null;

/** Readable messages for the database CHECK constraints a person can trip from the contact form. */
const CONSTRAINT_MESSAGES: Record<string, string> = {
  contacts_full_name_check: 'Name must be 1 to 120 characters.',
  contacts_email_check: 'That email address does not look valid.',
  contacts_email_length: 'That email address is too long.',
  contacts_phone_check: 'Phone numbers are limited to 40 characters.',
  contacts_phone_format: 'Phone numbers can use digits, spaces and + ( ) - . / only.',
  contacts_phone_required: 'Add a phone number.',
  contacts_phone_e164: 'Enter a valid phone number with its country code, like +91 98765 43210.',
  contacts_birthday_pair: 'Choose both a birthday month and day.',
  contacts_birthday_valid: 'That birthday date does not exist.',
  contacts_birth_year_check: 'Birth year must be between 1900 and this year.',
  contacts_birth_year_needs_birthday: 'Add the birthday month and day before the birth year.',
  contacts_checkin_interval_days_check: 'Check-in interval must be between 1 and 730 days.',
  contacts_closeness_level_check: 'Closeness must be between 1 and 5.',
  contacts_interests_valid: 'Use up to 20 interests of at most 40 characters each.',
  contacts_notes_check: 'Notes are limited to 5,000 characters.',
  interactions_occurred_on_not_future: 'The date cannot be in the future.',
  interactions_occurred_on_range: 'The date must be in 1900 or later.',
  interactions_notes_check: 'Notes are limited to 5,000 characters.',
  gift_ideas_name_check: 'Gift names must be 1 to 160 characters.',
  gift_ideas_description_check: 'Descriptions are limited to 2,000 characters.',
  gift_ideas_notes_check: 'Gift notes are limited to 2,000 characters.',
  gift_ideas_estimated_price_check: 'Price must be zero or more.',
  gift_ideas_price_max: 'Price must be at most 1,000,000.',
  gift_ideas_dates_range: 'Gift dates must be in 1900 or later.',
  gift_ideas_dates_not_future: 'Purchase and gift dates cannot be in the future.',
  gift_ideas_status_dates: 'A gift cannot be given before it was bought.',
  gift_ideas_priority_rating_range: 'Choose between 1 and 5 stars.',
  gift_ideas_priority_rating_required: 'Choose a star rating.',
  reminder_preferences_checkin_defaults_valid: 'Check-in intervals must be whole numbers from 1 to 730 days.',
  reminder_preferences_birthday_schedules_valid:
    'Birthday reminders: 0 to 60 days before, one per day, up to 6 per relationship type. The on-the-day reminder is "Birthday today".',
};

export function friendlyDbError(error: Pick<PostgrestError, 'message'> & Partial<Pick<PostgrestError, 'code'>>): string | null {
  if (error.code === '23514') {
    const name = /check constraint "([^"]+)"/.exec(error.message)?.[1];
    return (name && CONSTRAINT_MESSAGES[name]) ?? 'Some of those details are not valid. Please check the form.';
  }
  // .single() on zero rows: the record was deleted (maybe in another tab) or belongs to someone else.
  if (error.code === 'PGRST116') return 'That record no longer exists. It may have been deleted in another tab.';
  if (error.code === '42501') return 'You do not have permission to change that.';
  if (error.code === '23503') return 'That person no longer exists. Refresh the page and try again.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(error.message)) return 'Could not reach the server. Check your connection and try again.';
  return null;
}

function fail(error: PostgrestError | { message: string; code?: string } | null, fallback = 'Something went wrong'): never {
  const message = error?.message ?? fallback;
  const friendly = error ? friendlyDbError(error) : null;
  if (friendly) throw new Error(friendly);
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
const asGift = (row: GiftIdea): GiftIdea => ({
  ...row,
  estimated_price: num(row.estimated_price),
  priority_rating: (num(row.priority_rating) as GiftIdea['priority_rating']) ?? null,
});

/**
 * Asks Supabase Auth whether the Google provider is on, so a misconfigured project shows a clear
 * message here instead of a raw error page after the redirect. null = could not tell (go ahead).
 */
async function googleEnabled(url: string, key: string): Promise<boolean | null> {
  if (!url) return null;
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/auth/v1/settings`, { headers: { apikey: key } });
    if (!res.ok) return null;
    const settings = (await res.json()) as { external?: Record<string, boolean> };
    return typeof settings.external?.google === 'boolean' ? settings.external.google : null;
  } catch {
    return null;
  }
}

const SIGNUP_TZ_KEY = 'circleback.signup_timezone';

/** Kept across the Google redirect in this tab only. */
function rememberSignupTimezone(timezone: string) {
  try { sessionStorage.setItem(SIGNUP_TZ_KEY, timezone); } catch { /* storage blocked: account keeps UTC */ }
}

function takeSignupTimezone(): string | null {
  try {
    const tz = sessionStorage.getItem(SIGNUP_TZ_KEY);
    sessionStorage.removeItem(SIGNUP_TZ_KEY);
    return tz;
  } catch {
    return null;
  }
}

/**
 * True for an account created in the last 15 minutes that still has the database's UTC default:
 * it was just made by a Google sign-in. Older accounts keep the timezone their owner chose.
 */
export function isNewDefaultProfile(profile: Pick<Profile, 'timezone' | 'created_at'>, timezone: string, now = Date.now()): boolean {
  return profile.timezone === 'UTC' && timezone !== 'UTC'
    && now - new Date(profile.created_at).getTime() < 15 * 60_000;
}

const EVENT_MAP: Partial<Record<AuthChangeEvent, AuthEvent>> = {
  INITIAL_SESSION: 'SIGNED_IN',
  SIGNED_IN: 'SIGNED_IN',
  SIGNED_OUT: 'SIGNED_OUT',
  TOKEN_REFRESHED: 'UPDATED',
  USER_UPDATED: 'UPDATED',
};

const PREF_COLUMNS = [
  'in_app_enabled', 'email_enabled', 'notify_checkins', 'notify_birthdays', 'notify_gifts',
  'due_soon_window_days', 'checkin_defaults', 'birthday_schedules', 'email_hour',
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

    async signInWithGoogle(timezone) {
      if ((await googleEnabled(url, key)) === false) {
        throw new Error('Google sign-in is not turned on for this Supabase project yet. '
          + 'Enable it under Authentication → Sign In / Providers → Google (see docs/supabase-setup.md).');
      }
      rememberSignupTimezone(timezone);
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: {
          // Google sends the browser back here; the client then finishes the sign-in from the URL.
          redirectTo: `${origin()}/`,
          // Always show Google's account chooser, so a shared computer does not pick the wrong account.
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) fail(error);
    },

    async signInDemo() {
      throw new Error('The demo account exists only in demo mode (VITE_DATA_MODE=local).');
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

    // ── Profile & preferences
    async getProfile(userId) {
      const first = await sb.from('profiles').select('*').eq('id', userId).maybeSingle<Profile>();
      if (first.error) fail(first.error);
      let profile = first.data;
      if (!profile) {
        // Account created before the schema existed: let the database create the missing rows.
        await ensureProfile();
        profile = must(await sb.from('profiles').select('*').eq('id', userId).single<Profile>(), 'Profile');
      }
      const timezone = takeSignupTimezone();
      if (timezone && isNewDefaultProfile(profile, timezone)) {
        // Google cannot carry the browser's timezone into the new account, so set it on first load.
        const updated = await sb.from('profiles').update({ timezone }).eq('id', userId).select('*').single<Profile>();
        if (!updated.error && updated.data) profile = updated.data;
      }
      return profile;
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
      // PostgREST caps a response at 1,000 rows by default, so read in pages.
      const PAGE = 1000;
      const all: Contact[] = [];
      for (let from = 0; ; from += PAGE) {
        const page = must(
          await sb.from('contacts').select('*').eq('user_id', userId).order('full_name').order('id')
            .range(from, from + PAGE - 1).returns<Contact[]>(),
          'Contacts',
        );
        all.push(...page);
        if (page.length < PAGE) return all;
      }
    },
    async createContact(userId, input: ContactInput) {
      // The contacts_normalize trigger trims and de-duplicates server-side too.
      return must(
        await sb.from('contacts').insert({ ...normalizeContactInput(input), user_id: userId }).select('*').single<Contact>(),
        'Contact',
      );
    },
    async updateContact(userId, id, patch) {
      return must(
        await sb.from('contacts').update(normalizeContactPatch(patch)).eq('id', id).eq('user_id', userId).select('*').single<Contact>(),
        'Contact',
      );
    },
    async deleteContact(userId, id) {
      // Interactions, gifts and notifications go with it (ON DELETE CASCADE).
      const { error } = await sb.from('contacts').delete().eq('id', id).eq('user_id', userId);
      if (error) fail(error);
    },
    async applyCheckinInterval(userId, relationship, fromDays, toDays) {
      return must(
        await sb.from('contacts').update({ checkin_interval_days: toDays })
          .eq('user_id', userId).eq('relationship_type', relationship).eq('checkin_interval_days', fromDays)
          .select('*').returns<Contact[]>(),
        'Contacts',
      );
    },

    // ── Interactions
    async listInteractions(userId) {
      const PAGE = 1000;
      const all: Interaction[] = [];
      for (let from = 0; ; from += PAGE) {
        const page = must(
          await sb.from('interactions').select('*').eq('user_id', userId)
            .order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).order('id')
            .range(from, from + PAGE - 1).returns<Interaction[]>(),
          'Interactions',
        );
        all.push(...page);
        if (page.length < PAGE) return all;
      }
    },
    async logInteraction(userId, input: InteractionInput) {
      const { contact_id, type, occurred_on, notes } = normalizeInteractionInput(input);
      const interaction = must(
        await sb.from('interactions').insert({ contact_id, type, occurred_on, notes, user_id: userId }).select('*').single<Interaction>(),
        'Interaction',
      );
      // The trigger has already recomputed last_contacted_at; read the contact back.
      const contact = must(
        await sb.from('contacts').select('*').eq('id', input.contact_id).eq('user_id', userId).single<Contact>(),
        'Contact',
      );
      return { interaction, contact };
    },
    async updateInteraction(userId, id, patch) {
      const before = must(
        await sb.from('interactions').select('contact_id').eq('id', id).eq('user_id', userId).single<Pick<Interaction, 'contact_id'>>(),
        'Interaction',
      );
      const { contact_id, type, occurred_on, notes } = normalizeInteractionInput(patch);
      const row = Object.fromEntries(
        Object.entries({ contact_id, type, occurred_on, notes }).filter(([, v]) => v !== undefined),
      );
      const interaction = must(
        await sb.from('interactions').update(row).eq('id', id).eq('user_id', userId).select('*').single<Interaction>(),
        'Interaction',
      );
      const ids = [...new Set([before.contact_id, interaction.contact_id])];
      const contacts = must(
        await sb.from('contacts').select('*').eq('user_id', userId).in('id', ids).returns<Contact[]>(),
        'Contacts',
      );
      return { interaction, contacts };
    },
    async deleteInteraction(userId, id) {
      const res = await sb.from('interactions').delete().eq('id', id).eq('user_id', userId).select('contact_id')
        .returns<Pick<Interaction, 'contact_id'>[]>();
      if (res.error) fail(res.error);
      const contactId = res.data?.[0]?.contact_id;
      if (!contactId) return { contact: null };
      const contact = await sb.from('contacts').select('*').eq('id', contactId).eq('user_id', userId).maybeSingle<Contact>();
      if (contact.error) fail(contact.error);
      return { contact: contact.data };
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
      return asGift(must(await sb.from('gift_ideas').insert({ ...normalizeGiftPatch(input), user_id: userId }).select('*').single<GiftIdea>(), 'Gift'));
    },
    async updateGift(userId, id, patch: Partial<GiftInput>) {
      return asGift(must(
        await sb.from('gift_ideas').update(normalizeGiftPatch(patch)).eq('id', id).eq('user_id', userId).select('*').single<GiftIdea>(),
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
        await sb.from('notifications').select('*').eq('user_id', userId).eq('in_app', true)
          .order('due_on', { ascending: false }).order('created_at', { ascending: false }).limit(300)
          .returns<AppNotification[]>(),
        'Notifications',
      );
    },
    async refreshNotifications(userId) {
      // Generation runs in Postgres on the user's own data and local date; clients cannot insert rows.
      const { error } = await sb.rpc('refresh_my_notifications');
      if (error) fail(error);
      return store.listNotifications(userId);
    },
    subscribeNotifications(userId, onChange) {
      // Realtime applies the table's RLS policies, so only this user's rows are delivered.
      const channel = sb
        .channel(`notifications:${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => onChange())
        .subscribe();
      return () => {
        void sb.removeChannel(channel);
      };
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
