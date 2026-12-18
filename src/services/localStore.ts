import type {
  AppNotification, Contact, ContactInput, GiftIdea, GiftInput, Interaction, InteractionInput, Profile, ReminderPreferences,
} from '@/types';
import { uid } from '@/lib/id';
import { DEFAULT_CHECKIN_INTERVALS, DEFAULT_DUE_SOON_WINDOW, DEFAULT_EMAIL_HOUR, deriveLastContacted, nextCheckInDate } from '@/utils/checkins';
import { normalizeInteractionInput, validateInteraction } from '@/utils/interactions';
import { DEFAULT_BIRTHDAY_SCHEDULES, validateBirthdaySchedules } from '@/utils/birthdays';
import { assertValidContact, normalizeContactInput, normalizeContactPatch } from '@/utils/contacts';
import { applyStatusDates, normalizeGiftPatch, validateGift } from '@/utils/gifts';
import { addDays, todayInTimeZone } from '@/utils/dates';
import { generateReminders, isStaleCheckinReminder } from '@/utils/reminders';
import type { DataStore, Session } from './dataStore';
import { buildSeed } from './seed';

/**
 * DEMO STORE (VITE_DATA_MODE=local) – browser localStorage, no network.
 * Every record is namespaced by user id so separate accounts stay separate on one device.
 * Passwords are NOT stored securely here; this is a UI demo only. Use VITE_DATA_MODE=supabase for real auth.
 */

/** UTC today + 1 day: accepts any date that is already "today" somewhere in the world. */
const validationToday = () => addDays(new Date().toISOString().slice(0, 10), 1);

interface UserDB {
  profile: Profile;
  prefs: ReminderPreferences;
  contacts: Contact[];
  interactions: Interaction[];
  gifts: GiftIdea[];
  notifications: AppNotification[];
}

const KEY_ACCOUNTS = 'circleback:accounts';
const KEY_SESSION = 'circleback:session';
const userKey = (id: string) => `circleback:db:${id}`;

const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 60));

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

function defaultPrefs(userId: string): ReminderPreferences {
  return {
    user_id: userId,
    in_app_enabled: true,
    email_enabled: true,
    notify_checkins: true,
    notify_birthdays: true,
    notify_gifts: true,
    due_soon_window_days: DEFAULT_DUE_SOON_WINDOW,
    email_hour: DEFAULT_EMAIL_HOUR,
    checkin_defaults: { ...DEFAULT_CHECKIN_INTERVALS },
    birthday_schedules: structuredClone(DEFAULT_BIRTHDAY_SCHEDULES),
    updated_at: new Date().toISOString(),
  };
}

function guessTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function createUserDB(userId: string, email: string, displayName: string, tz: string, seed: boolean): UserDB {
  const now = new Date().toISOString();
  const timezone = tz || guessTimezone();
  const data = seed ? buildSeed(userId, todayInTimeZone(timezone)) : { contacts: [], interactions: [], gifts: [] };
  return {
    profile: { id: userId, email, display_name: displayName, timezone, created_at: now, updated_at: now },
    prefs: defaultPrefs(userId),
    ...data,
    notifications: [],
  };
}

function load(userId: string): UserDB {
  const db = read<UserDB | null>(userKey(userId), null);
  if (!db) throw new Error('Account data not found. Please sign in again.');
  for (const c of db.contacts) migrateContact(db, c);
  for (const i of db.interactions) i.updated_at ??= i.created_at;
  // Demo data saved before Phase 6 has no purchase/gift dates.
  for (const g of db.gifts) {
    if (g.purchased_on === undefined || g.given_on === undefined) Object.assign(g, applyStatusDates(g, g.updated_at.slice(0, 10)));
  }
  // Gifts saved before star ratings existed stay unrated until the user rates them.
  for (const g of db.gifts) g.priority_rating ??= null;
  // Demo data saved before Phase 8 has no email hour.
  db.prefs.email_hour ??= DEFAULT_EMAIL_HOUR;
  return db;
}
function save(userId: string, db: UserDB) {
  write(userKey(userId), db);
}
function mutate<T>(userId: string, fn: (db: UserDB) => T): Promise<T> {
  try {
    const db = load(userId);
    const result = fn(db);
    save(userId, db);
    return delay(result);
  } catch (e) {
    // Always fail as a rejected promise, like a network store would.
    return Promise.reject(e);
  }
}
/** Mirrors the database triggers: last contact = later of typed date and latest interaction. */
function refreshContactDates(db: UserDB, contact: Contact) {
  const dates = db.interactions.filter((i) => i.contact_id === contact.id).map((i) => i.occurred_on);
  const last = deriveLastContacted(contact.last_contacted_manual, dates);
  if (last !== contact.last_contacted_at) {
    contact.last_contacted_at = last;
    contact.updated_at = new Date().toISOString();
  }
  contact.next_checkin_on = nextCheckInDate(contact.last_contacted_at, contact.checkin_interval_days);
}

/** Older demo data has no manual date: anything later than the history must have been typed. */
function migrateContact(db: UserDB, c: Contact) {
  if (c.last_contacted_manual !== undefined) return;
  const latest = deriveLastContacted(null, db.interactions.filter((i) => i.contact_id === c.id).map((i) => i.occurred_on));
  c.last_contacted_manual = c.last_contacted_at && (!latest || c.last_contacted_at > latest) ? c.last_contacted_at : null;
  refreshContactDates(db, c);
}

function assertValidInteraction(input: InteractionInput) {
  const errors = Object.values(validateInteraction(input, validationToday()));
  if (errors.length) throw new Error(errors[0]);
}

/** Mirrors the database: validation, trimming and status dates (normalize_gift trigger). */
function prepareGift(db: UserDB, input: GiftInput, previous?: GiftIdea): GiftInput & Pick<GiftIdea, 'purchased_on' | 'given_on'> {
  const today = todayInTimeZone(db.profile.timezone);
  const clean = normalizeGiftPatch(input);
  const errors = Object.values(validateGift(clean, validationToday(), previous));
  if (errors.length) throw new Error(errors[0]);
  if (!db.contacts.some((c) => c.id === clean.contact_id)) throw new Error('That person no longer exists. Refresh the page and try again.');
  return applyStatusDates(clean, today);
}

/** Mirrors handle_gift_change: a purchased or given gift completes open gift preparation reminders. */
function completeGiftReminders(db: UserDB, gift: GiftIdea, before?: GiftIdea) {
  if (gift.status !== 'purchased' && gift.status !== 'given') return;
  const changed = !before || (before.status !== 'purchased' && before.status !== 'given')
    || before.contact_id !== gift.contact_id || before.occasion_date !== gift.occasion_date;
  if (!changed) return;
  for (const n of db.notifications) {
    if (n.contact_id !== gift.contact_id || n.type !== 'gift_preparation' || n.completed_at) continue;
    if (gift.occasion_date && n.dedupe_key.split(':')[2]?.slice(0, 10) !== gift.occasion_date) continue;
    n.completed_at = gift.updated_at;
    n.read_at ??= gift.updated_at;
  }
}

/** Rows created only for email are not listed (demo data saved before Phase 7 has no flag: shown). */
const inAppOnly = (list: AppNotification[]) =>
  list.filter((n) => n.in_app !== false).sort((a, b) => b.due_on.localeCompare(a.due_on) || b.created_at.localeCompare(a.created_at));

function mustFind<T extends { id: string }>(list: T[], id: string, what: string): T {
  const item = list.find((x) => x.id === id);
  if (!item) throw new Error(`${what} not found`);
  return item;
}

type Accounts = Record<string, { user_id: string; password: string }>;

export const localStore: DataStore = {
  mode: 'local',

  async getSession() {
    return delay(read<Session | null>(KEY_SESSION, null));
  },

  onAuthStateChange(listener) {
    // Mirror sign-in/out made in another tab.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY_SESSION) return;
      const s = read<Session | null>(KEY_SESSION, null);
      listener(s ? 'SIGNED_IN' : 'SIGNED_OUT', s);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  },

  async signInWithGoogle() {
    throw new Error('Google sign-in needs Supabase. Set VITE_DATA_MODE=supabase (see docs/supabase-setup.md).');
  },

  async signInDemo(displayName, timezone) {
    const name = displayName.trim().replace(/\s+/g, ' ').slice(0, 80) || 'Demo user';
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'demo';
    const key = `${slug}@demo.circleback.local`;
    const accounts = read<Accounts>(KEY_ACCOUNTS, {});
    const acct = accounts[key];
    if (!acct) return (await localStore.signUp(key, uid(), name, timezone)).session!;
    const session = { user_id: acct.user_id, email: key };
    write(KEY_SESSION, session);
    return delay(session);
  },

  async signUp(email, password, displayName, timezone) {
    const accounts = read<Accounts>(KEY_ACCOUNTS, {});
    const key = email.trim().toLowerCase();
    if (accounts[key]) throw new Error('An account with this email already exists.');
    if (password.length < 8) throw new Error('Password must be at least 8 characters.');
    const user_id = uid();
    accounts[key] = { user_id, password };
    write(KEY_ACCOUNTS, accounts);
    // Seed demo people so a fresh account can explore every screen.
    save(user_id, createUserDB(user_id, key, displayName || key.split('@')[0], timezone, true));
    const session = { user_id, email: key };
    write(KEY_SESSION, session);
    return delay({ session });
  },

  async signIn(email, password) {
    const accounts = read<Accounts>(KEY_ACCOUNTS, {});
    const key = email.trim().toLowerCase();
    const acct = accounts[key];
    if (!acct || acct.password !== password) throw new Error('Incorrect email or password.');
    const session = { user_id: acct.user_id, email: key };
    write(KEY_SESSION, session);
    return delay(session);
  },

  async signOut() {
    localStorage.removeItem(KEY_SESSION);
    return delay(undefined);
  },

  async getProfile(userId) {
    return delay(load(userId).profile);
  },
  updateProfile(userId, patch) {
    return mutate(userId, (db) => {
      db.profile = { ...db.profile, ...patch, updated_at: new Date().toISOString() };
      return db.profile;
    });
  },
  async getPreferences(userId) {
    return delay(load(userId).prefs);
  },
  updatePreferences(userId, patch) {
    if (patch.birthday_schedules) {
      // Same rule as the database CHECK constraint.
      const error = validateBirthdaySchedules(patch.birthday_schedules);
      if (error) return Promise.reject(new Error(error));
    }
    return mutate(userId, (db) => {
      db.prefs = { ...db.prefs, ...patch, user_id: userId, updated_at: new Date().toISOString() };
      return db.prefs;
    });
  },

  async listContacts(userId) {
    return delay(load(userId).contacts);
  },
  createContact(userId, input: ContactInput) {
    return mutate(userId, (db) => {
      const now = new Date().toISOString();
      const clean = normalizeContactInput(input);
      assertValidContact(clean, validationToday());
      const contact: Contact = {
        ...clean, id: uid(), user_id: userId, created_at: now, updated_at: now,
        last_contacted_manual: clean.last_contacted_at,
      };
      refreshContactDates(db, contact);
      db.contacts.push(contact);
      return contact;
    });
  },
  updateContact(userId, id, patch) {
    return mutate(userId, (db) => {
      const c = mustFind(db.contacts, id, 'Contact');
      const clean = normalizeContactPatch(patch);
      const next = { ...c, ...clean };
      assertValidContact(next, validationToday(), c);
      if (clean.last_contacted_at !== undefined && clean.last_contacted_at !== c.last_contacted_at) {
        next.last_contacted_manual = clean.last_contacted_at;
      }
      Object.assign(c, next, { updated_at: new Date().toISOString() });
      refreshContactDates(db, c);
      return c;
    });
  },
  applyCheckinInterval(userId, relationship, fromDays, toDays) {
    return mutate(userId, (db) => {
      const changed = db.contacts.filter((c) => c.relationship_type === relationship && c.checkin_interval_days === fromDays);
      for (const c of changed) {
        c.checkin_interval_days = toDays;
        refreshContactDates(db, c);
        c.updated_at = new Date().toISOString();
      }
      return changed;
    });
  },
  deleteContact(userId, id) {
    return mutate(userId, (db) => {
      // Mirrors ON DELETE CASCADE in the database schema.
      db.contacts = db.contacts.filter((c) => c.id !== id);
      db.interactions = db.interactions.filter((i) => i.contact_id !== id);
      db.gifts = db.gifts.filter((g) => g.contact_id !== id);
      db.notifications = db.notifications.filter((n) => n.contact_id !== id);
    });
  },

  async listInteractions(userId) {
    return delay(load(userId).interactions);
  },
  logInteraction(userId, input: InteractionInput) {
    return mutate(userId, (db) => {
      const contact = mustFind(db.contacts, input.contact_id, 'Contact');
      const clean = normalizeInteractionInput(input);
      assertValidInteraction(clean);
      const now = new Date().toISOString();
      const interaction: Interaction = { ...clean, id: uid(), user_id: userId, created_at: now, updated_at: now };
      db.interactions.push(interaction);
      refreshContactDates(db, contact);
      // Reaching out resolves any open "check-in overdue" reminder for this person.
      for (const n of db.notifications) {
        if (n.contact_id === contact.id && n.type === 'checkin_overdue' && !n.completed_at) {
          n.completed_at = now;
          n.read_at ??= now;
        }
      }
      return { interaction, contact };
    });
  },
  updateInteraction(userId, id, patch) {
    return mutate(userId, (db) => {
      const interaction = mustFind(db.interactions, id, 'Interaction');
      const clean = normalizeInteractionInput(patch);
      const next = { ...interaction, ...clean };
      assertValidInteraction(next);
      const oldContact = mustFind(db.contacts, interaction.contact_id, 'Contact');
      const newContact = mustFind(db.contacts, next.contact_id, 'Contact');
      Object.assign(interaction, next, { updated_at: new Date().toISOString() });
      refreshContactDates(db, oldContact);
      if (newContact !== oldContact) {
        refreshContactDates(db, newContact);
        for (const n of db.notifications) {
          if (n.contact_id === newContact.id && n.type === 'checkin_overdue' && !n.completed_at) {
            n.completed_at = interaction.updated_at;
            n.read_at ??= interaction.updated_at;
          }
        }
      }
      return { interaction, contacts: newContact === oldContact ? [oldContact] : [oldContact, newContact] };
    });
  },
  deleteInteraction(userId, id) {
    return mutate(userId, (db) => {
      const removed = mustFind(db.interactions, id, 'Interaction');
      db.interactions = db.interactions.filter((i) => i.id !== id);
      const contact = db.contacts.find((c) => c.id === removed.contact_id) ?? null;
      if (contact) refreshContactDates(db, contact);
      return { contact };
    });
  },

  async listGifts(userId) {
    return delay(load(userId).gifts);
  },
  createGift(userId, input) {
    return mutate(userId, (db) => {
      const now = new Date().toISOString();
      const gift: GiftIdea = { ...prepareGift(db, input), id: uid(), user_id: userId, created_at: now, updated_at: now };
      db.gifts.push(gift);
      completeGiftReminders(db, gift);
      return gift;
    });
  },
  updateGift(userId, id, patch: Partial<GiftInput>) {
    return mutate(userId, (db) => {
      const g = mustFind(db.gifts, id, 'Gift');
      const before = { ...g };
      Object.assign(g, prepareGift(db, { ...g, ...patch }, before), { updated_at: new Date().toISOString() });
      completeGiftReminders(db, g, before);
      return g;
    });
  },
  deleteGift(userId, id) {
    return mutate(userId, (db) => {
      db.gifts = db.gifts.filter((g) => g.id !== id);
    });
  },

  async listNotifications(userId) {
    return delay(inAppOnly(load(userId).notifications));
  },
  /** Mirrors generate_notifications(): stale check-ins complete, new reminders are added once per dedupe key. */
  refreshNotifications(userId) {
    return mutate(userId, (db) => {
      const today = todayInTimeZone(db.profile.timezone);
      const now = new Date().toISOString();
      const contacts = new Map(db.contacts.map((c) => [c.id, c]));
      for (const n of db.notifications) {
        if (isStaleCheckinReminder(n, contacts.get(n.contact_id ?? ''), today)) {
          n.completed_at = now;
          n.read_at ??= now;
        }
      }
      const { in_app_enabled, email_enabled } = db.prefs;
      if (in_app_enabled || email_enabled) {
        const seen = new Set(db.notifications.map((n) => n.dedupe_key));
        for (const c of generateReminders(db.contacts, db.gifts, db.prefs, today)) {
          if (seen.has(c.dedupe_key)) continue; // duplicate prevention
          seen.add(c.dedupe_key);
          db.notifications.push({
            ...c,
            id: uid(),
            user_id: userId,
            read_at: null,
            completed_at: null,
            in_app: in_app_enabled,
            // The demo never sends email; in Supabase mode the Phase 8 worker delivers 'pending' ones.
            email_status: email_enabled ? 'pending' : 'skipped',
            created_at: now,
          });
        }
      }
      return inAppOnly(db.notifications);
    });
  },
  subscribeNotifications(userId, onChange) {
    // Another tab of the demo changed this user's data.
    const onStorage = (e: StorageEvent) => {
      if (e.key?.includes(userId)) onChange();
    };
    if (typeof window === 'undefined') return () => {};
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  },
  markNotificationRead(userId, id, isRead) {
    return mutate(userId, (db) => {
      mustFind(db.notifications, id, 'Notification').read_at = isRead ? new Date().toISOString() : null;
    });
  },
  markNotificationCompleted(userId, id, completed) {
    return mutate(userId, (db) => {
      const n = mustFind(db.notifications, id, 'Notification');
      n.completed_at = completed ? new Date().toISOString() : null;
      if (completed && !n.read_at) n.read_at = n.completed_at;
    });
  },
  markAllNotificationsRead(userId) {
    return mutate(userId, (db) => {
      const now = new Date().toISOString();
      db.notifications.forEach((n) => (n.read_at ??= now));
    });
  },
};
