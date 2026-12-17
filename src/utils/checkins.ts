import type { CheckInStatus, Contact, ISODate, RelationshipType } from '@/types';
import { addDays, diffDays } from './dates';

export const DEFAULT_CHECKIN_INTERVALS: Record<RelationshipType, number> = {
  close_friend: 14, // best friends
  family: 30,
  friend: 30,
  colleague: 60,
  acquaintance: 90,
};

export const DEFAULT_DUE_SOON_WINDOW = 3;
/** Local hour from which the daily reminder email may go out (reminder_preferences.email_hour). */
export const DEFAULT_EMAIL_HOUR = 8;

export interface CheckInInfo {
  /** null when the contact has never been contacted – they are due now. */
  nextCheckIn: ISODate | null;
  /** Negative = overdue by N days. */
  daysUntil: number;
  status: CheckInStatus;
}

/** next check-in = last interaction + preferred interval */
export function nextCheckInDate(lastContacted: ISODate | null, intervalDays: number): ISODate | null {
  if (!lastContacted) return null;
  return addDays(lastContacted, Math.max(1, intervalDays));
}

export function getCheckInInfo(
  contact: Pick<Contact, 'last_contacted_at' | 'checkin_interval_days'>,
  today: ISODate,
  dueSoonWindow = DEFAULT_DUE_SOON_WINDOW,
): CheckInInfo {
  const nextCheckIn = nextCheckInDate(contact.last_contacted_at, contact.checkin_interval_days);
  const daysUntil = nextCheckIn ? diffDays(today, nextCheckIn) : 0;
  let status: CheckInStatus;
  if (daysUntil < 0) status = 'overdue';
  else if (daysUntil <= dueSoonWindow) status = 'due_soon';
  else status = 'on_track';
  return { nextCheckIn, daysUntil, status };
}

/** A check-in is "due today" when its next date is today (or never contacted). */
export function isDueToday(info: CheckInInfo): boolean {
  return info.daysUntil === 0;
}

/**
 * Logging an interaction only moves last-contacted forward: back-filling an old
 * call must not make a contact look more overdue than they are.
 */
export function applyInteractionDate(current: ISODate | null, occurredOn: ISODate): ISODate {
  if (!current) return occurredOn;
  return occurredOn > current ? occurredOn : current;
}

/**
 * The stored last-contact date: the later of the date typed on the contact form
 * and the latest logged interaction. Mirrors the database triggers in
 * supabase/migrations/20261217200000_relationship_tracking.sql, so editing or
 * deleting history never loses the typed date and never leaves a stale one.
 */
export function deriveLastContacted(manual: ISODate | null | undefined, interactionDates: ISODate[]): ISODate | null {
  let latest: ISODate | null = manual ?? null;
  for (const d of interactionDates) if (!latest || d > latest) latest = d;
  return latest;
}

/** Contacts whose interval still equals `fromDays` for this relationship type: the ones a new default applies to. */
export function contactsOnDefault<T extends Pick<Contact, 'relationship_type' | 'checkin_interval_days'>>(
  contacts: T[], relationship: RelationshipType, fromDays: number,
): T[] {
  return contacts.filter((c) => c.relationship_type === relationship && c.checkin_interval_days === fromDays);
}

/** Days since the last contact and how far through the interval that is (0–1, capped). */
export function checkInProgress(
  contact: Pick<Contact, 'last_contacted_at' | 'checkin_interval_days'>, today: ISODate,
): { daysSince: number | null; fraction: number } {
  if (!contact.last_contacted_at) return { daysSince: null, fraction: 1 };
  const daysSince = Math.max(0, diffDays(contact.last_contacted_at, today));
  return { daysSince, fraction: Math.min(1, daysSince / Math.max(1, contact.checkin_interval_days)) };
}
