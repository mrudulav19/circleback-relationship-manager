/** Domain types. Field names mirror the Supabase schema in supabase/migrations (snake_case). */

export type ISODate = string; // calendar date, "YYYY-MM-DD"
export type ISODateTime = string; // full timestamp, ISO 8601

export const RELATIONSHIP_TYPES = ['family', 'close_friend', 'friend', 'colleague', 'acquaintance'] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const INTERACTION_TYPES = ['call', 'message', 'video_call', 'meeting', 'other'] as const;
export type InteractionType = (typeof INTERACTION_TYPES)[number];

export const GIFT_STATUSES = ['idea', 'planned', 'purchased', 'given'] as const;
export type GiftStatus = (typeof GIFT_STATUSES)[number];

/** Gift priority: 1 = last choice … 5 = top choice. Chosen by the user. */
export const GIFT_RATINGS = [1, 2, 3, 4, 5] as const;
export type GiftRating = (typeof GIFT_RATINGS)[number];

export const NOTIFICATION_TYPES = ['checkin_overdue', 'upcoming_birthday', 'gift_preparation', 'birthday_today'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CLOSENESS_LEVELS = [1, 2, 3, 4, 5] as const;
/** 1 = distant … 5 = inner circle */
export type ClosenessLevel = (typeof CLOSENESS_LEVELS)[number];

export type CheckInStatus = 'on_track' | 'due_soon' | 'overdue';

export type EmailStatus = 'not_requested' | 'pending' | 'sent' | 'failed' | 'skipped';

export interface Profile {
  id: string;
  email: string;
  display_name: string;
  timezone: string;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Contact {
  id: string;
  user_id: string;
  full_name: string;
  relationship_type: RelationshipType;
  closeness_level: ClosenessLevel;
  email: string | null;
  phone: string | null;
  birthday_month: number | null; // 1-12
  birthday_day: number | null; // 1-31
  birth_year: number | null; // optional, unknown years supported
  /**
   * Derived by the database: the later of the date typed on the contact form
   * (`last_contacted_manual`) and the latest logged interaction.
   */
  last_contacted_at: ISODate | null;
  checkin_interval_days: number;
  interests: string[];
  notes: string;
  /** Date typed on the contact form. Maintained by the data store, read-only for the UI. */
  last_contacted_manual?: ISODate | null;
  /** last_contacted_at + checkin_interval_days (stored generated column in Supabase). */
  next_checkin_on?: ISODate | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type ContactInput = Omit<
  Contact,
  'id' | 'user_id' | 'created_at' | 'updated_at' | 'last_contacted_manual' | 'next_checkin_on'
>;

export interface Interaction {
  id: string;
  user_id: string;
  contact_id: string;
  type: InteractionType;
  occurred_on: ISODate;
  notes: string;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type InteractionInput = Pick<Interaction, 'contact_id' | 'type' | 'occurred_on' | 'notes'>;

export interface GiftIdea {
  id: string;
  user_id: string;
  contact_id: string;
  name: string;
  description: string;
  estimated_price: number | null;
  status: GiftStatus;
  notes: string;
  /** The birthday or other occasion the gift is for (optional). */
  occasion_date: ISODate | null;
  /**
   * Star rating chosen by the user (1–5). Required for new gifts; null only for gifts saved
   * before ratings existed, until they are rated.
   */
  priority_rating: GiftRating | null;
  /** Set when the gift is purchased (defaults to the owner's today). Null for ideas and plans. */
  purchased_on: ISODate | null;
  /** Set when the gift is given (defaults to the owner's today). Null until then. */
  given_on: ISODate | null;
  /** Date added. */
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

/** purchased_on / given_on may be left out: the data store fills them from the status. */
export type GiftInput = Pick<
  GiftIdea,
  'contact_id' | 'name' | 'description' | 'estimated_price' | 'status' | 'notes' | 'occasion_date' | 'priority_rating'
> &
  Partial<Pick<GiftIdea, 'purchased_on' | 'given_on'>>;

export interface AppNotification {
  id: string;
  user_id: string;
  contact_id: string | null;
  type: NotificationType;
  title: string;
  body: string;
  /** Calendar date (user's timezone) the reminder is for. */
  due_on: ISODate;
  /** Unique per user: prevents duplicate reminders. */
  dedupe_key: string;
  read_at: ISODateTime | null;
  completed_at: ISODateTime | null;
  email_status: EmailStatus;
  /** Shown in the app. False when created only for email (in-app notifications were off). */
  in_app: boolean;
  /** Set by the scheduled send-reminders function only. */
  email_sent_at?: ISODateTime | null;
  /** Why an email failed or was not sent (server-only). */
  email_error?: string | null;
  email_attempts?: number;
  /** Resend id of the digest that carried this reminder. */
  email_message_id?: string | null;
  created_at: ISODateTime;
}

export interface BirthdayRule {
  /** Days before the birthday (0 = on the day). */
  days_before: number;
  kind: Extract<NotificationType, 'upcoming_birthday' | 'gift_preparation' | 'birthday_today'>;
}

export interface ReminderPreferences {
  user_id: string;
  in_app_enabled: boolean;
  email_enabled: boolean;
  notify_checkins: boolean;
  notify_birthdays: boolean;
  notify_gifts: boolean;
  /** Days before a next check-in date when a contact counts as "due soon". */
  due_soon_window_days: number;
  /** Local hour (0–23, profile timezone) from which the daily reminder email may be sent. */
  email_hour: number;
  /** Local date of the last daily email (server-only). */
  email_last_sent_on?: ISODate | null;
  checkin_defaults: Record<RelationshipType, number>;
  birthday_schedules: Record<RelationshipType, BirthdayRule[]>;
  updated_at: ISODateTime;
}
