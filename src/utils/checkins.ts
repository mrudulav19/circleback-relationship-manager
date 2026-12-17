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
