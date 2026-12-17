import type {
  AppNotification,
  Contact,
  ContactInput,
  GiftIdea,
  GiftInput,
  Interaction,
  InteractionInput,
  Profile,
  ReminderPreferences,
} from '@/types';
import type { ReminderCandidate } from '@/utils/reminders';

export interface Session {
  user_id: string;
  email: string;
}

/** Auth events the UI reacts to. PASSWORD_RECOVERY = user arrived from a reset-password email. */
export type AuthEvent = 'SIGNED_IN' | 'SIGNED_OUT' | 'PASSWORD_RECOVERY' | 'UPDATED';

export interface SignUpResult {
  /** null when the project requires email confirmation before the first sign-in. */
  session: Session | null;
}

/**
 * Every data access in the app goes through this interface.
 * `localStore`: browser storage with demo data (VITE_DATA_MODE=local).
 * `supabaseStore`: Supabase Auth + Postgres with Row Level Security (VITE_DATA_MODE=supabase).
 */
export interface DataStore {
  readonly mode: 'local' | 'supabase';

  // Auth
  getSession(): Promise<Session | null>;
  /** Subscribe to sign-in/out from other tabs, token refresh and recovery links. Returns an unsubscribe fn. */
  onAuthStateChange(listener: (event: AuthEvent, session: Session | null) => void): () => void;
  signUp(email: string, password: string, displayName: string, timezone: string): Promise<SignUpResult>;
  signIn(email: string, password: string): Promise<Session>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  /** Sets a new password for the signed-in (or recovering) user. */
  updatePassword(password: string): Promise<void>;

  // Profile & preferences
  getProfile(userId: string): Promise<Profile>;
  updateProfile(userId: string, patch: Partial<Pick<Profile, 'display_name' | 'timezone'>>): Promise<Profile>;
  getPreferences(userId: string): Promise<ReminderPreferences>;
  updatePreferences(userId: string, patch: Partial<ReminderPreferences>): Promise<ReminderPreferences>;

  // Contacts
  listContacts(userId: string): Promise<Contact[]>;
  createContact(userId: string, input: ContactInput): Promise<Contact>;
  updateContact(userId: string, id: string, patch: Partial<ContactInput>): Promise<Contact>;
  deleteContact(userId: string, id: string): Promise<void>;

  // Interactions (creating one also updates the contact's last-contact date)
  listInteractions(userId: string): Promise<Interaction[]>;
  logInteraction(userId: string, input: InteractionInput): Promise<{ interaction: Interaction; contact: Contact }>;
  deleteInteraction(userId: string, id: string): Promise<void>;

  // Gifts
  listGifts(userId: string): Promise<GiftIdea[]>;
  createGift(userId: string, input: GiftInput): Promise<GiftIdea>;
  updateGift(userId: string, id: string, patch: Partial<GiftInput>): Promise<GiftIdea>;
  deleteGift(userId: string, id: string): Promise<void>;

  // Notifications
  listNotifications(userId: string): Promise<AppNotification[]>;
  /** Inserts candidates whose dedupe_key is new; returns the full list. */
  syncReminders(userId: string, candidates: ReminderCandidate[], emailEnabled: boolean): Promise<AppNotification[]>;
  markNotificationRead(userId: string, id: string, read: boolean): Promise<void>;
  markNotificationCompleted(userId: string, id: string, completed: boolean): Promise<void>;
  markAllNotificationsRead(userId: string): Promise<void>;
}
