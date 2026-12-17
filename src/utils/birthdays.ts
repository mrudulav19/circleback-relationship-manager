import type { BirthdayRule, Contact, ISODate, RelationshipType } from '@/types';
import { RELATIONSHIP_TYPES } from '@/types';
import { addDays, diffDays, isLeapYear, parseISODate, toISODate } from './dates';

/**
 * Birthday rules. The same rules run in Postgres (supabase/migrations/
 * 20261217300000_birthday_reminders.sql: birthday_on, next_birthday,
 * birthday_reminders_due) so the Phase 8 scheduler and the browser agree.
 */

export type BirthdayKind = BirthdayRule['kind'];

/** Largest "days before" a reminder can be set to. Mirrors the database check. */
export const MAX_BIRTHDAY_DAYS_BEFORE = 60;
/** Most reminders per relationship type. Mirrors the database check. */
export const MAX_BIRTHDAY_RULES = 6;

export const DEFAULT_BIRTHDAY_SCHEDULES: Record<RelationshipType, BirthdayRule[]> = {
  close_friend: [
    { days_before: 7, kind: 'upcoming_birthday' },
    { days_before: 1, kind: 'gift_preparation' },
    { days_before: 0, kind: 'birthday_today' },
  ],
  family: [
    { days_before: 7, kind: 'upcoming_birthday' },
    { days_before: 1, kind: 'gift_preparation' },
    { days_before: 0, kind: 'birthday_today' },
  ],
  friend: [
    { days_before: 1, kind: 'upcoming_birthday' },
    { days_before: 0, kind: 'birthday_today' },
  ],
  colleague: [{ days_before: 0, kind: 'birthday_today' }],
  acquaintance: [{ days_before: 0, kind: 'birthday_today' }],
};

/** What each reminder is for, as shown on the Birthday Calendar. */
export const BIRTHDAY_PURPOSES: Record<BirthdayKind, string> = {
  upcoming_birthday: 'Plan a gift or a call',
  gift_preparation: 'Get the gift ready',
  birthday_today: 'Send your wishes',
};

/**
 * Date a birthday is observed in a given year.
 * 29 Feb birthdays are observed on 28 Feb in non-leap years.
 */
export function birthdayInYear(month: number, day: number, year: number): ISODate {
  if (month === 2 && day === 29 && !isLeapYear(year)) return toISODate(year, 2, 28);
  return toISODate(year, month, day);
}

/** Next occurrence on or after `today` (annual recurrence). */
export function nextBirthday(month: number, day: number, today: ISODate): ISODate {
  const { year } = parseISODate(today);
  const thisYear = birthdayInYear(month, day, year);
  return thisYear >= today ? thisYear : birthdayInYear(month, day, year + 1);
}

export interface UpcomingBirthday {
  contact: Contact;
  date: ISODate;
  daysUntil: number;
  /** Age they are turning, if birth year is known. */
  turning: number | null;
}

export function getUpcomingBirthday(contact: Contact, today: ISODate): UpcomingBirthday | null {
  if (!contact.birthday_month || !contact.birthday_day) return null;
  const date = nextBirthday(contact.birthday_month, contact.birthday_day, today);
  const age = contact.birth_year ? parseISODate(date).year - contact.birth_year : null;
  return { contact, date, daysUntil: diffDays(today, date), turning: age !== null && age > 0 ? age : null };
}

export function upcomingBirthdays(contacts: Contact[], today: ISODate, withinDays = 365): UpcomingBirthday[] {
  return contacts
    .map((c) => getUpcomingBirthday(c, today))
    .filter((b): b is UpcomingBirthday => b !== null && b.daysUntil <= withinDays)
    .sort((a, b) => a.daysUntil - b.daysUntil || a.contact.full_name.localeCompare(b.contact.full_name));
}

/** Rules sorted furthest-first, as stored. */
export function sortRules(rules: BirthdayRule[]): BirthdayRule[] {
  return [...rules].sort((a, b) => b.days_before - a.days_before);
}

/**
 * The rule that is due when a birthday is `daysUntil` days away: the closest rule
 * at or before today (smallest `days_before` ≥ `daysUntil`).
 *
 * This "catch-up" means a reminder is never lost because nobody opened the app, or
 * the scheduled job did not run, on the exact day: a missed 7-day reminder still
 * shows on day 5. Only the closest rule fires, so a late run never sends a burst,
 * and the dedupe key (birthday date + rule) keeps it to once per rule per year.
 */
export function dueBirthdayRule(daysUntil: number, rules: BirthdayRule[]): BirthdayRule | null {
  return (
    rules
      .filter((r) => r.days_before >= daysUntil)
      .sort((a, b) => a.days_before - b.days_before)[0] ?? null
  );
}

export interface BirthdayPlan {
  /** Reminder due today (or caught up), if any. */
  current: BirthdayRule | null;
  /** The next reminder still to come, with the date it fires. */
  next: (BirthdayRule & { on: ISODate }) | null;
  /** Short purpose shown next to the birthday. */
  purpose: string;
}

/** What the reminder schedule means for one upcoming birthday. */
export function birthdayPlan(date: ISODate, daysUntil: number, rules: BirthdayRule[]): BirthdayPlan {
  const current = dueBirthdayRule(daysUntil, rules);
  const later = rules
    .filter((r) => r.days_before < daysUntil && r !== current)
    .sort((a, b) => b.days_before - a.days_before)[0];
  const next = later ? { ...later, on: addDays(date, -later.days_before) } : null;

  let purpose: string;
  if (daysUntil === 0) purpose = BIRTHDAY_PURPOSES.birthday_today + ' today';
  else if (current) purpose = BIRTHDAY_PURPOSES[current.kind];
  else if (next) purpose = BIRTHDAY_PURPOSES[next.kind];
  else purpose = 'No reminder set';
  return { current, next, purpose };
}

/** "7 days before", "the day before", "on the day" */
export function describeDaysBefore(days: number): string {
  if (days === 0) return 'on the day';
  if (days === 1) return 'the day before';
  return `${days} days before`;
}

// ── Schedule validation (mirrors public.valid_birthday_schedules)

/** Kind a rule must have: on-the-day reminders are always "Birthday today". */
export function ruleKindFor(daysBefore: number, kind: BirthdayKind): BirthdayKind {
  if (daysBefore === 0) return 'birthday_today';
  return kind === 'birthday_today' ? 'upcoming_birthday' : kind;
}

/** Returns an error message, or null when the schedules can be saved. */
export function validateBirthdaySchedules(s: Record<RelationshipType, BirthdayRule[]>): string | null {
  for (const r of RELATIONSHIP_TYPES) {
    const rules = s[r];
    if (!Array.isArray(rules)) return 'Every relationship type needs a schedule.';
    if (rules.length > MAX_BIRTHDAY_RULES) return `Up to ${MAX_BIRTHDAY_RULES} birthday reminders per relationship type.`;
    const seen = new Set<number>();
    for (const rule of rules) {
      const d = rule.days_before;
      if (!Number.isInteger(d) || d < 0 || d > MAX_BIRTHDAY_DAYS_BEFORE) {
        return `Reminders can be set from 0 to ${MAX_BIRTHDAY_DAYS_BEFORE} days before a birthday.`;
      }
      if (seen.has(d)) return 'Each relationship type can have only one reminder per day.';
      seen.add(d);
      if (rule.kind !== ruleKindFor(d, rule.kind)) {
        return 'The on-the-day reminder is "Birthday today"; earlier ones are "Upcoming birthday" or "Gift preparation".';
      }
    }
  }
  return null;
}
