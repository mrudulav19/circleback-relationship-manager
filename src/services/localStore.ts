import type {
  AppNotification, Contact, ContactInput, GiftIdea, GiftInput, Interaction, InteractionInput, Profile, ReminderPreferences,
} from '@/types';
import { uid } from '@/lib/id';
import { applyInteractionDate, DEFAULT_CHECKIN_INTERVALS, DEFAULT_DUE_SOON_WINDOW } from '@/utils/checkins';
import { DEFAULT_BIRTHDAY_SCHEDULES } from '@/utils/birthdays';
import { assertValidContact, normalizeContactInput, normalizeContactPatch } from '@/utils/contacts';
import { addDays, todayInTimeZone } from '@/utils/dates';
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
  return db;
}
function save(userId: string, db: UserDB) {
  write(userKey(userId), db);
}
function mutate<T>(userId: string, fn: (db: UserDB) => T): Promise<T> {
  const db = load(userId);
  const result = fn(db);
  save(userId, db);
  return delay(result);
}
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

  async requestPasswordReset() {
    // Demo mode cannot send email. Use VITE_DATA_MODE=supabase for real reset emails.
    return delay(undefined);
  },

  async updatePassword(password) {
    const session = read<Session | null>(KEY_SESSION, null);
    if (!session) throw new Error('Sign in first.');
    if (password.length < 8) throw new Error('Password must be at least 8 characters.');
    const accounts = read<Accounts>(KEY_ACCOUNTS, {});
    accounts[session.email] = { user_id: session.user_id, password };
    write(KEY_ACCOUNTS, accounts);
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
      const contact: Contact = { ...clean, id: uid(), user_id: userId, created_at: now, updated_at: now };
      db.contacts.push(contact);
      return contact;
    });
  },
  updateContact(userId, id, patch) {
    return mutate(userId, (db) => {
      const c = mustFind(db.contacts, id, 'Contact');
      const next = { ...c, ...normalizeContactPatch(patch) };
      assertValidContact(next, validationToday());
      Object.assign(c, next, { updated_at: new Date().toISOString() });
      return c;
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
      const interaction: Interaction = { ...input, id: uid(), user_id: userId, created_at: new Date().toISOString() };
      db.interactions.push(interaction);
      contact.last_contacted_at = applyInteractionDate(contact.last_contacted_at, input.occurred_on);
      contact.updated_at = new Date().toISOString();
      // Reaching out resolves any open "check-in overdue" reminder for this person.
      for (const n of db.notifications) {
        if (n.contact_id === contact.id && n.type === 'checkin_overdue' && !n.completed_at) {
          n.completed_at = contact.updated_at;
          n.read_at ??= contact.updated_at;
        }
      }
      return { interaction, contact };
    });
  },
  deleteInteraction(userId, id) {
    return mutate(userId, (db) => {
      const removed = mustFind(db.interactions, id, 'Interaction');
      db.interactions = db.interactions.filter((i) => i.id !== id);
      // Recompute last contact from the remaining history.
      const contact = db.contacts.find((c) => c.id === removed.contact_id);
      if (contact) {
        const dates = db.interactions.filter((i) => i.contact_id === contact.id).map((i) => i.occurred_on).sort();
        contact.last_contacted_at = dates.at(-1) ?? contact.last_contacted_at;
      }
    });
  },

  async listGifts(userId) {
    return delay(load(userId).gifts);
  },
  createGift(userId, input) {
    return mutate(userId, (db) => {
      const now = new Date().toISOString();
      const gift: GiftIdea = { ...input, id: uid(), user_id: userId, created_at: now, updated_at: now };
      db.gifts.push(gift);
      return gift;
    });
  },
  updateGift(userId, id, patch: Partial<GiftInput>) {
    return mutate(userId, (db) => {
      const g = mustFind(db.gifts, id, 'Gift');
      Object.assign(g, patch, { updated_at: new Date().toISOString() });
      return g;
    });
  },
  deleteGift(userId, id) {
    return mutate(userId, (db) => {
      db.gifts = db.gifts.filter((g) => g.id !== id);
    });
  },

  async listNotifications(userId) {
    return delay(load(userId).notifications);
  },
  syncReminders(userId, candidates, emailEnabled) {
    return mutate(userId, (db) => {
      const seen = new Set(db.notifications.map((n) => n.dedupe_key));
      for (const c of candidates) {
        if (seen.has(c.dedupe_key)) continue; // duplicate prevention
        seen.add(c.dedupe_key);
        db.notifications.push({
          ...c,
          id: uid(),
          user_id: userId,
          read_at: null,
          completed_at: null,
          // Real delivery happens in the scheduled Edge Function (Phase 8).
          email_status: emailEnabled ? 'pending' : 'skipped',
          created_at: new Date().toISOString(),
        });
      }
      return db.notifications;
    });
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
