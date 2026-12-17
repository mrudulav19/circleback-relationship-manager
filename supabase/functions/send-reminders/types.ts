// Shared types for the send-reminders Edge Function. Plain TypeScript (no Deno or npm imports),
// so the same files run in the Edge Runtime and in Vitest.

export type NotificationType = 'checkin_overdue' | 'upcoming_birthday' | 'gift_preparation' | 'birthday_today';

export interface DigestItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  /** Local calendar date the reminder is for (YYYY-MM-DD). */
  due_on: string;
  contact_id: string | null;
}

/** One user's daily email, as returned by public.email_digests(). */
export interface Digest {
  user_id: string;
  email: string;
  display_name: string;
  timezone: string;
  /** The user's local date when the digest was built (YYYY-MM-DD). */
  local_date: string;
  /** 1 for the first try, 2 and 3 for retries. */
  attempt: number;
  items: DigestItem[];
}

export type EmailOutcome = 'sent' | 'failed' | 'rejected' | 'skipped';

export interface EmailResult {
  user_id: string;
  ids: string[];
  outcome: EmailOutcome;
  local_date: string;
  message_id?: string | null;
  error?: string | null;
}

/** Database calls the scheduler needs (implemented with supabase-js in db.ts). */
export interface SchedulerDb {
  generateNotifications(): Promise<number>;
  expirePendingEmails(now: Date): Promise<number>;
  emailDigests(now: Date, maxUsers: number, claim: boolean): Promise<Digest[]>;
  recordEmailResult(result: EmailResult): Promise<number>;
}

export interface OutgoingEmail {
  to: string;
  from: string;
  subject: string;
  html: string;
  text: string;
  /** Resend keeps it 24 hours: a retry with the same key never sends twice. */
  idempotencyKey: string;
}

export type SendResult =
  | { ok: true; id: string }
  | { ok: false; error: string; /** true when retrying cannot help (bad address, unverified sender…) */ permanent: boolean };

export interface Mailer {
  send(email: OutgoingEmail): Promise<SendResult>;
}

export interface SchedulerConfig {
  /** EMAIL_SENDING_ENABLED=true. Anything else is a dry run: nothing is sent or claimed. */
  sendingEnabled: boolean;
  /** RESEND_API_KEY is set. */
  hasApiKey: boolean;
  from: string;
  /** EMAIL_ALLOWED_RECIPIENTS: when set, only these addresses are emailed (Resend test mode). */
  allowedRecipients: Set<string> | null;
  /** APP_URL: public address of the app for links in the email. */
  appUrl: string | null;
  /** Digests claimed per batch. */
  batchSize: number;
  /** Stop starting new batches after this many milliseconds. */
  timeBudgetMs: number;
  /** Pause between two sends (Resend's default limit is 10 requests a second per team). */
  sendIntervalMs: number;
}

export interface RunSummary {
  ok: boolean;
  mode: 'send' | 'dry_run';
  /** Why this was a dry run, when it was. */
  reason?: string;
  generated: number;
  expired: number;
  digests: number;
  sent: number;
  retrying: number;
  failed: number;
  skipped: number;
  /** Dry runs: what would be sent (addresses masked). */
  preview?: Array<{ to: string; subject: string; reminders: number }>;
  errors: string[];
}
