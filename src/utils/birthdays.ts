import type { BirthdayRule, Contact, ISODate, RelationshipType } from '@/types';
import { diffDays, isLeapYear, parseISODate, toISODate } from './dates';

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
  const turning = contact.birth_year ? parseISODate(date).year - contact.birth_year : null;
  return { contact, date, daysUntil: diffDays(today, date), turning };
}

export function upcomingBirthdays(contacts: Contact[], today: ISODate, withinDays = 365): UpcomingBirthday[] {
  return contacts
    .map((c) => getUpcomingBirthday(c, today))
    .filter((b): b is UpcomingBirthday => b !== null && b.daysUntil <= withinDays)
    .sort((a, b) => a.daysUntil - b.daysUntil || a.contact.full_name.localeCompare(b.contact.full_name));
}

/** Human-readable purpose shown next to a birthday. */
export function birthdayPurpose(daysUntil: number, rules: BirthdayRule[]): string {
  if (daysUntil === 0) return 'Send your wishes today';
  const exact = rules.find((r) => r.days_before === daysUntil);
  if (exact?.kind === 'gift_preparation') return 'Get your gift ready';
  if (exact?.kind === 'upcoming_birthday') return 'Plan a gift or a call';
  const next = rules
    .filter((r) => r.days_before > 0 && r.days_before < daysUntil)
    .sort((a, b) => b.days_before - a.days_before)[0];
  if (next) return `Reminder ${next.days_before === 1 ? 'the day before' : `${next.days_before} days before`}`;
  return 'Reminder on the day';
}
