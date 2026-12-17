import { describe, expect, it } from 'vitest';
import type { BirthdayRule, Contact, ReminderPreferences } from '@/types';
import {
  birthdayPlan,
  DEFAULT_BIRTHDAY_SCHEDULES,
  dueBirthdayRule,
  getUpcomingBirthday,
  nextBirthday,
  ruleKindFor,
  upcomingBirthdays,
  validateBirthdaySchedules,
} from './birthdays';
import { addDays, diffDays } from './dates';
import { generateReminders } from './reminders';

const contact = (over: Partial<Contact> = {}): Contact => ({
  id: over.id ?? 'c1',
  user_id: 'u1',
  full_name: 'Sam Example',
  relationship_type: 'close_friend',
  closeness_level: 5,
  email: null,
  phone: null,
  birthday_month: null,
  birthday_day: null,
  birth_year: null,
  last_contacted_at: '2026-03-01',
  checkin_interval_days: 365,
  interests: [],
  notes: '',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...over,
});

const prefs: ReminderPreferences = {
  user_id: 'u1',
  in_app_enabled: true,
  email_enabled: true,
  notify_checkins: false,
  notify_birthdays: true,
  notify_gifts: true,
  due_soon_window_days: 3,
  email_hour: 8,
  checkin_defaults: { family: 30, close_friend: 14, friend: 30, colleague: 60, acquaintance: 90 },
  birthday_schedules: DEFAULT_BIRTHDAY_SCHEDULES,
  updated_at: '2026-01-01T00:00:00Z',
};

const BF = DEFAULT_BIRTHDAY_SCHEDULES.close_friend;

describe('dueBirthdayRule (catch-up)', () => {
  it('fires the rule whose day it is', () => {
    expect(dueBirthdayRule(7, BF)?.kind).toBe('upcoming_birthday');
    expect(dueBirthdayRule(1, BF)?.kind).toBe('gift_preparation');
    expect(dueBirthdayRule(0, BF)?.kind).toBe('birthday_today');
  });

  it('catches up a missed reminder with the closest earlier rule', () => {
    expect(dueBirthdayRule(5, BF)).toEqual({ days_before: 7, kind: 'upcoming_birthday' });
    expect(dueBirthdayRule(2, BF)?.days_before).toBe(7);
  });

  it('fires nothing before the first reminder', () => {
    expect(dueBirthdayRule(8, BF)).toBeNull();
    expect(dueBirthdayRule(3, [])).toBeNull();
  });

  it('a caught-up reminder keeps the same dedupe key, so it is created once', () => {
    const today = '2026-03-03';
    const c = contact({ birthday_month: 3, birthday_day: 8 }); // 5 days away; 7-day reminder missed
    const day5 = generateReminders([c], [], prefs, today);
    const day4 = generateReminders([c], [], prefs, addDays(today, 1));
    expect(day5.map((r) => r.type)).toEqual(['upcoming_birthday']);
    expect(day5[0].dedupe_key).toBe('upcoming_birthday:c1:2026-03-08-d7');
    expect(day4[0].dedupe_key).toBe(day5[0].dedupe_key);
    expect(day5[0].title).toBe("Sam's birthday is in 5 days");
  });
});

describe('birthdayPlan (reminder purpose)', () => {
  it('shows what the reminder is for and when the next one comes', () => {
    const p = birthdayPlan('2026-03-10', 7, BF);
    expect(p.current?.kind).toBe('upcoming_birthday');
    expect(p.purpose).toBe('Plan a gift or a call');
    expect(p.next).toEqual({ days_before: 1, kind: 'gift_preparation', on: '2026-03-09' });
  });

  it('before any reminder: purpose of the first one to come', () => {
    const p = birthdayPlan('2026-04-30', 40, BF);
    expect(p.current).toBeNull();
    expect(p.next?.on).toBe('2026-04-23');
    expect(p.purpose).toBe('Plan a gift or a call');
  });

  it('on the day', () => {
    const p = birthdayPlan('2026-03-03', 0, BF);
    expect(p.purpose).toBe('Send your wishes today');
    expect(p.next).toBeNull();
  });

  it('with no reminders set', () => {
    expect(birthdayPlan('2026-04-30', 40, []).purpose).toBe('No reminder set');
  });
});

describe('29 February', () => {
  it('7-day reminder counts back from 28 Feb in non-leap years', () => {
    const c = contact({ relationship_type: 'family', birthday_month: 2, birthday_day: 29, birth_year: 1996 });
    expect(generateReminders([c], [], prefs, '2027-02-21').map((r) => r.dedupe_key)).toEqual(['upcoming_birthday:c1:2027-02-28-d7']);
    expect(generateReminders([c], [], prefs, '2027-02-28').map((r) => r.type)).toEqual(['birthday_today']);
    expect(generateReminders([c], [], prefs, '2028-02-28').map((r) => r.type)).toEqual(['gift_preparation']);
    expect(generateReminders([c], [], prefs, '2028-02-29').map((r) => r.type)).toEqual(['birthday_today']);
  });

  it('age counts the real years', () => {
    const c = contact({ birthday_month: 2, birthday_day: 29, birth_year: 1996 });
    expect(getUpcomingBirthday(c, '2027-01-01')?.turning).toBe(31);
    expect(getUpcomingBirthday(c, '2028-01-01')).toMatchObject({ date: '2028-02-29', turning: 32 });
  });

  it('is a full year away on 1 March', () => {
    expect(nextBirthday(2, 29, '2027-03-01')).toBe('2028-02-29');
    expect(diffDays('2027-03-01', nextBirthday(2, 29, '2027-03-01'))).toBe(365);
  });
});

describe('unknown birth year', () => {
  it('still recurs and reminds, without an age', () => {
    const c = contact({ birthday_month: 3, birthday_day: 4 });
    expect(getUpcomingBirthday(c, '2026-03-03')).toMatchObject({ date: '2026-03-04', daysUntil: 1, turning: null });
    const [r] = generateReminders([c], [], prefs, '2026-03-03');
    expect(r.type).toBe('gift_preparation');
    expect(r.body).not.toContain('turning');
  });

  it('a birth year after the birthday never shows a zero or negative age', () => {
    expect(getUpcomingBirthday(contact({ birthday_month: 1, birthday_day: 1, birth_year: 2027 }), '2026-03-03')?.turning).toBeNull();
  });
});

describe('upcomingBirthdays', () => {
  it('sorts by days remaining and respects the window', () => {
    const list = upcomingBirthdays(
      [
        contact({ id: 'a', full_name: 'Late', birthday_month: 12, birthday_day: 1 }),
        contact({ id: 'b', full_name: 'Soon', birthday_month: 3, birthday_day: 5 }),
        contact({ id: 'c', full_name: 'Nobody' }),
      ],
      '2026-03-03',
      30,
    );
    expect(list.map((b) => b.contact.id)).toEqual(['b']);
  });
});

describe('schedule validation', () => {
  const s = (rules: BirthdayRule[]) => ({ ...DEFAULT_BIRTHDAY_SCHEDULES, friend: rules });

  it('accepts the defaults and empty schedules', () => {
    expect(validateBirthdaySchedules(DEFAULT_BIRTHDAY_SCHEDULES)).toBeNull();
    expect(validateBirthdaySchedules(s([]))).toBeNull();
  });

  it('rejects what the database rejects', () => {
    expect(validateBirthdaySchedules(s([{ days_before: 3, kind: 'birthday_today' }]))).toMatch(/Birthday today/);
    expect(validateBirthdaySchedules(s([{ days_before: 0, kind: 'upcoming_birthday' }]))).toMatch(/Birthday today/);
    expect(validateBirthdaySchedules(s([{ days_before: 61, kind: 'upcoming_birthday' }]))).toMatch(/0 to 60/);
    expect(validateBirthdaySchedules(s([{ days_before: 2.5, kind: 'upcoming_birthday' }]))).toMatch(/0 to 60/);
    expect(validateBirthdaySchedules(s([
      { days_before: 7, kind: 'upcoming_birthday' },
      { days_before: 7, kind: 'gift_preparation' },
    ]))).toMatch(/one reminder per day/);
    expect(validateBirthdaySchedules(s(Array.from({ length: 7 }, (_, i) => ({ days_before: i + 1, kind: 'upcoming_birthday' as const }))))).toMatch(/Up to 6/);
  });

  it('ruleKindFor keeps on-the-day reminders as "Birthday today"', () => {
    expect(ruleKindFor(0, 'gift_preparation')).toBe('birthday_today');
    expect(ruleKindFor(3, 'birthday_today')).toBe('upcoming_birthday');
    expect(ruleKindFor(3, 'gift_preparation')).toBe('gift_preparation');
  });
});
