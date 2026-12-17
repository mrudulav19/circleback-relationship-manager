import { describe, expect, it } from 'vitest';
import type { Contact, GiftIdea, ReminderPreferences } from '@/types';
import { addDays, diffDays, todayInTimeZone } from './dates';
import { applyInteractionDate, DEFAULT_CHECKIN_INTERVALS, getCheckInInfo } from './checkins';
import { birthdayInYear, DEFAULT_BIRTHDAY_SCHEDULES, getUpcomingBirthday, nextBirthday } from './birthdays';
import { generateReminders } from './reminders';

const TODAY = '2026-03-10';

function contact(over: Partial<Contact> = {}): Contact {
  return {
    id: 'c1',
    user_id: 'u1',
    full_name: 'Maya Lin',
    relationship_type: 'close_friend',
    closeness_level: 5,
    email: null,
    phone: null,
    birthday_month: null,
    birthday_day: null,
    birth_year: null,
    last_contacted_at: TODAY,
    checkin_interval_days: 14,
    interests: [],
    notes: '',
    created_at: '',
    updated_at: '',
    ...over,
  };
}

const prefs: ReminderPreferences = {
  user_id: 'u1',
  in_app_enabled: true,
  email_enabled: true,
  notify_checkins: true,
  notify_birthdays: true,
  notify_gifts: true,
  due_soon_window_days: 3,
  email_hour: 8,
  checkin_defaults: DEFAULT_CHECKIN_INTERVALS,
  birthday_schedules: DEFAULT_BIRTHDAY_SCHEDULES,
  updated_at: '',
};

function bdayIn(days: number) {
  const [, m, d] = addDays(TODAY, days).split('-').map(Number);
  return { birthday_month: m, birthday_day: d };
}

describe('check-in tracking', () => {
  it('scenario 1: 35 days since last contact with a 30-day interval is overdue', () => {
    const info = getCheckInInfo(contact({ last_contacted_at: addDays(TODAY, -35), checkin_interval_days: 30 }), TODAY);
    expect(info.status).toBe('overdue');
    expect(info.daysUntil).toBe(-5);
    expect(info.nextCheckIn).toBe(addDays(TODAY, -5));
  });

  it('is due soon inside the window and on track outside it', () => {
    expect(getCheckInInfo(contact({ last_contacted_at: addDays(TODAY, -28), checkin_interval_days: 30 }), TODAY).status).toBe('due_soon');
    expect(getCheckInInfo(contact({ last_contacted_at: addDays(TODAY, -10), checkin_interval_days: 30 }), TODAY).status).toBe('on_track');
  });

  it('scenario 5: logging a call moves last contact and next check-in forward', () => {
    const before = contact({ last_contacted_at: addDays(TODAY, -40), checkin_interval_days: 30 });
    const updated = { ...before, last_contacted_at: applyInteractionDate(before.last_contacted_at, TODAY) };
    const info = getCheckInInfo(updated, TODAY);
    expect(updated.last_contacted_at).toBe(TODAY);
    expect(info.nextCheckIn).toBe(addDays(TODAY, 30));
    expect(info.status).toBe('on_track');
  });

  it('back-filled older interactions never move last contact backwards', () => {
    expect(applyInteractionDate(TODAY, addDays(TODAY, -3))).toBe(TODAY);
  });

  it('uses the documented default intervals', () => {
    expect(DEFAULT_CHECKIN_INTERVALS).toEqual({ close_friend: 14, family: 30, friend: 30, colleague: 60, acquaintance: 90 });
  });
});

describe('birthdays', () => {
  it('recur annually and roll over to next year once passed', () => {
    expect(nextBirthday(3, 10, TODAY)).toBe('2026-03-10');
    expect(nextBirthday(3, 9, TODAY)).toBe('2027-03-09');
  });

  it('observe 29 Feb on 28 Feb in non-leap years and 29 Feb in leap years', () => {
    expect(birthdayInYear(2, 29, 2026)).toBe('2026-02-28');
    expect(birthdayInYear(2, 29, 2028)).toBe('2028-02-29');
    expect(nextBirthday(2, 29, '2027-03-01')).toBe('2028-02-29');
  });

  it('works without a birth year and computes age when it is known', () => {
    const c = contact({ ...bdayIn(4) });
    expect(getUpcomingBirthday(c, TODAY)?.turning).toBeNull();
    expect(getUpcomingBirthday({ ...c, birth_year: 1990 }, TODAY)?.turning).toBe(36);
  });

  it('crosses year boundaries correctly', () => {
    expect(diffDays('2026-12-30', nextBirthday(1, 2, '2026-12-30'))).toBe(3);
  });
});

describe('reminder engine', () => {
  const types = (c: Contact, gifts: GiftIdea[] = [], p = prefs) => generateReminders([c], gifts, p, TODAY).map((r) => r.type);

  it('scenario 2: best friend birthday in 7 days creates a preparation reminder', () => {
    expect(types(contact(bdayIn(7)))).toEqual(['upcoming_birthday']);
  });

  it('scenario 3: best friend birthday tomorrow creates a gift preparation reminder', () => {
    expect(types(contact(bdayIn(1)))).toEqual(['gift_preparation']);
  });

  it('scenario 4: birthday today creates a birthday notification', () => {
    expect(types(contact({ ...bdayIn(0), relationship_type: 'acquaintance' }))).toEqual(['birthday_today']);
  });

  it('acquaintances are not reminded 7 days ahead; friends get 1 day + on the day', () => {
    expect(types(contact({ ...bdayIn(7), relationship_type: 'acquaintance' }))).toEqual([]);
    expect(types(contact({ ...bdayIn(1), relationship_type: 'friend' }))).toEqual(['upcoming_birthday']);
  });

  it('creates an overdue check-in reminder with a stable dedupe key per missed cycle', () => {
    const c = contact({ last_contacted_at: addDays(TODAY, -35), checkin_interval_days: 30 });
    const a = generateReminders([c], [], prefs, TODAY)[0];
    const b = generateReminders([c], [], prefs, addDays(TODAY, 1))[0];
    expect(a.type).toBe('checkin_overdue');
    expect(a.dedupe_key).toBe(b.dedupe_key);
  });

  it('respects per-type notification preferences', () => {
    expect(types(contact(bdayIn(1)), [], { ...prefs, notify_gifts: false })).toEqual([]);
    expect(types(contact(bdayIn(0)), [], { ...prefs, notify_birthdays: false })).toEqual([]);
  });
});

describe('timezones', () => {
  it('resolves "today" in the user timezone, not the machine timezone', () => {
    const instant = new Date('2026-03-10T23:30:00Z');
    expect(todayInTimeZone('UTC', instant)).toBe('2026-03-10');
    expect(todayInTimeZone('Asia/Kolkata', instant)).toBe('2026-03-11');
    expect(todayInTimeZone('America/Los_Angeles', instant)).toBe('2026-03-10');
  });
});
