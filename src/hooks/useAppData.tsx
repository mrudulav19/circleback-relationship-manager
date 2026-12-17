import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dataStore } from '@/services';
import type {
  AppNotification, Contact, ContactInput, GiftIdea, GiftInput, Interaction, InteractionInput, Profile, RelationshipType,
  ReminderPreferences,
} from '@/types';
import { todayInTimeZone } from '@/utils/dates';
import { generateReminders } from '@/utils/reminders';
import { useAuth } from './useAuth';

interface AppData {
  ready: boolean;
  error: string | null;
  today: string;
  profile: Profile | null;
  prefs: ReminderPreferences | null;
  contacts: Contact[];
  interactions: Interaction[];
  gifts: GiftIdea[];
  notifications: AppNotification[];
  unreadCount: number;
  contactById(id: string): Contact | undefined;
  /** Re-reads everything from the data store (used by the "Try again" button after a load error). */
  reload(): void;

  updateProfile(patch: Partial<Pick<Profile, 'display_name' | 'timezone'>>): Promise<void>;
  updatePreferences(patch: Partial<ReminderPreferences>): Promise<void>;
  createContact(input: ContactInput): Promise<Contact>;
  updateContact(id: string, patch: Partial<ContactInput>): Promise<void>;
  deleteContact(id: string): Promise<void>;
  /** Moves people still on the old default for this type to the new one; returns how many changed. */
  applyCheckinInterval(relationship: RelationshipType, fromDays: number, toDays: number): Promise<number>;
  logInteraction(input: InteractionInput): Promise<void>;
  updateInteraction(id: string, patch: Partial<InteractionInput>): Promise<void>;
  deleteInteraction(id: string): Promise<void>;
  createGift(input: GiftInput): Promise<void>;
  updateGift(id: string, patch: Partial<GiftInput>): Promise<void>;
  deleteGift(id: string): Promise<void>;
  markNotificationRead(id: string, read: boolean): Promise<void>;
  markNotificationCompleted(id: string, completed: boolean): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
}

const AppDataContext = createContext<AppData | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user_id ?? null;

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [prefs, setPrefs] = useState<ReminderPreferences | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [gifts, setGifts] = useState<GiftIdea[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const today = useMemo(() => todayInTimeZone(profile?.timezone ?? 'UTC'), [profile?.timezone]);

  useEffect(() => {
    if (!userId) {
      setReady(false);
      return;
    }
    let cancelled = false;
    setError(null);
    (async () => {
      try {
        const [p, pr, c, i, g, n] = await Promise.all([
          dataStore.getProfile(userId),
          dataStore.getPreferences(userId),
          dataStore.listContacts(userId),
          dataStore.listInteractions(userId),
          dataStore.listGifts(userId),
          dataStore.listNotifications(userId),
        ]);
        if (cancelled) return;
        setProfile(p); setPrefs(pr); setContacts(c); setInteractions(i); setGifts(g); setNotifications(n);
        setReady(true);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load your data');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, loadAttempt]);

  // In-app reminder generation. In Phase 8 the scheduled Edge Function does this server-side;
  // the client pass stays as an instant refresh after edits. Dedupe keys make it idempotent.
  useEffect(() => {
    if (!ready || !userId || !prefs || !prefs.in_app_enabled) return;
    const candidates = generateReminders(contacts, gifts, prefs, today);
    dataStore
      .syncReminders(userId, candidates, prefs.email_enabled)
      .then((list) => setNotifications([...list]))
      // A failed background refresh must not break the page; the next edit retries.
      .catch((e) => console.warn('Reminder sync failed', e));
  }, [ready, userId, contacts, gifts, prefs, today]);

  const requireUser = useCallback(() => {
    if (!userId) throw new Error('Not signed in');
    return userId;
  }, [userId]);

  const reloadNotifications = useCallback(async () => {
    setNotifications([...(await dataStore.listNotifications(requireUser()))]);
  }, [requireUser]);

  /** Replaces the given contacts in state with fresh copies (new objects so memoised views update). */
  const mergeContacts = useCallback((changed: Contact[]) => {
    const byId = new Map(changed.map((c) => [c.id, c]));
    setContacts((xs) => xs.map((x) => { const c = byId.get(x.id); return c ? { ...c } : x; }));
  }, []);

  const value: AppData = useMemo(() => {
    const uidv = () => requireUser();
    return {
      ready, error, today, profile, prefs, contacts, interactions, gifts, notifications,
      unreadCount: notifications.filter((n) => !n.read_at).length,
      contactById: (id) => contacts.find((c) => c.id === id),
      reload: () => setLoadAttempt((n) => n + 1),

      async updateProfile(patch) {
        setProfile({ ...(await dataStore.updateProfile(uidv(), patch)) });
      },
      async updatePreferences(patch) {
        setPrefs({ ...(await dataStore.updatePreferences(uidv(), patch)) });
      },
      async createContact(input) {
        const c = await dataStore.createContact(uidv(), input);
        setContacts((xs) => [...xs, c]);
        return c;
      },
      async updateContact(id, patch) {
        const c = await dataStore.updateContact(uidv(), id, patch);
        setContacts((xs) => xs.map((x) => (x.id === id ? { ...c } : x)));
      },
      async deleteContact(id) {
        await dataStore.deleteContact(uidv(), id);
        setContacts((xs) => xs.filter((x) => x.id !== id));
        setInteractions((xs) => xs.filter((x) => x.contact_id !== id));
        setGifts((xs) => xs.filter((x) => x.contact_id !== id));
        await reloadNotifications();
      },
      async applyCheckinInterval(relationship, fromDays, toDays) {
        const changed = await dataStore.applyCheckinInterval(uidv(), relationship, fromDays, toDays);
        mergeContacts(changed);
        return changed.length;
      },
      async logInteraction(input) {
        const { interaction, contact } = await dataStore.logInteraction(uidv(), input);
        setInteractions((xs) => [...xs, { ...interaction }]);
        mergeContacts([contact]);
        await reloadNotifications();
      },
      async updateInteraction(id, patch) {
        const { interaction, contacts: changed } = await dataStore.updateInteraction(uidv(), id, patch);
        setInteractions((xs) => xs.map((x) => (x.id === id ? { ...interaction } : x)));
        mergeContacts(changed);
        await reloadNotifications();
      },
      async deleteInteraction(id) {
        const { contact } = await dataStore.deleteInteraction(uidv(), id);
        setInteractions((xs) => xs.filter((x) => x.id !== id));
        if (contact) mergeContacts([contact]);
      },
      async createGift(input) {
        const g = await dataStore.createGift(uidv(), input);
        setGifts((xs) => [...xs, g]);
        // A purchased or given gift completes open gift preparation reminders.
        if (g.status === 'purchased' || g.status === 'given') await reloadNotifications();
      },
      async updateGift(id, patch) {
        const g = await dataStore.updateGift(uidv(), id, patch);
        setGifts((xs) => xs.map((x) => (x.id === id ? { ...g } : x)));
        if (g.status === 'purchased' || g.status === 'given') await reloadNotifications();
      },
      async deleteGift(id) {
        await dataStore.deleteGift(uidv(), id);
        setGifts((xs) => xs.filter((x) => x.id !== id));
      },
      async markNotificationRead(id, read) {
        await dataStore.markNotificationRead(uidv(), id, read);
        await reloadNotifications();
      },
      async markNotificationCompleted(id, completed) {
        await dataStore.markNotificationCompleted(uidv(), id, completed);
        await reloadNotifications();
      },
      async markAllNotificationsRead() {
        await dataStore.markAllNotificationsRead(uidv());
        await reloadNotifications();
      },
    };
  }, [ready, error, today, profile, prefs, contacts, interactions, gifts, notifications, requireUser, reloadNotifications, mergeContacts]);

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppData {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside <AppDataProvider>');
  return ctx;
}
