import { describe, expect, it } from 'vitest';
import type { AppNotification, NotificationType } from '@/types';
import { countByTab, dayLabel, filterNotifications, groupByDay, isUnread, shortWhen } from './notifications';
import { isStaleCheckinReminder } from './reminders';

const TODAY = '2026-06-15';
let seq = 0;
const note = (over: Partial<AppNotification> & { type?: NotificationType } = {}): AppNotification => ({
  id: `n${++seq}`, user_id: 'u', contact_id: 'c', type: 'checkin_overdue', title: 't', body: 'b', due_on: TODAY,
  dedupe_key: `k${seq}`, read_at: null, completed_at: null, email_status: 'pending', in_app: true,
  created_at: `2026-06-15T10:00:0${seq % 10}Z`, ...over,
});

describe('notification centre helpers', () => {
  const list = [
    note({ id: 'a', due_on: '2026-06-15' }),
    note({ id: 'b', due_on: '2026-06-14', read_at: 'x', type: 'birthday_today' }),
    note({ id: 'c', due_on: '2026-06-10', type: 'gift_preparation' }),
    note({ id: 'd', due_on: '2026-05-01', completed_at: 'x', read_at: 'x', type: 'upcoming_birthday' }),
    note({ id: 'e', due_on: '2025-12-20' }),
  ];

  it('unread means not read and not completed', () => {
    expect(isUnread(note())).toBe(true);
    expect(isUnread(note({ read_at: 'x' }))).toBe(false);
    expect(isUnread(note({ completed_at: 'x' }))).toBe(false);
  });

  it('filters by tab and kind, newest first', () => {
    expect(filterNotifications(list, 'open').map((n) => n.id)).toEqual(['a', 'b', 'c', 'e']);
    expect(filterNotifications(list, 'unread').map((n) => n.id)).toEqual(['a', 'c', 'e']);
    expect(filterNotifications(list, 'completed').map((n) => n.id)).toEqual(['d']);
    expect(filterNotifications(list, 'open', 'birthdays').map((n) => n.id)).toEqual(['b']);
    expect(filterNotifications(list, 'completed', 'birthdays').map((n) => n.id)).toEqual(['d']);
    expect(filterNotifications(list, 'open', 'gifts').map((n) => n.id)).toEqual(['c']);
    expect(filterNotifications(list, 'open', 'checkins').map((n) => n.id)).toEqual(['a', 'e']);
    expect(countByTab(list)).toEqual({ open: 4, unread: 3, completed: 1 });
  });

  it('groups by the user\'s calendar day', () => {
    expect(groupByDay(filterNotifications(list, 'open'), TODAY).map((g) => [g.label, g.items.map((n) => n.id)])).toEqual([
      ['Today', ['a']],
      ['Yesterday', ['b']],
      ['Earlier this week', ['c']],
      ['Earlier (2025)', ['e']],
    ]);
    expect(dayLabel('2026-05-01', TODAY)).toBe('Earlier');
    expect(shortWhen('2026-06-15', TODAY)).toBe('Today');
    expect(shortWhen('2026-06-14', TODAY)).toBe('Yesterday');
    expect(shortWhen('2026-06-01', TODAY)).toBe('Jun 1');
    expect(shortWhen('2025-12-20', TODAY)).toBe('Dec 20, 2025');
  });
});

describe('stale check-in reminders (mirrors generate_notifications)', () => {
  const contact = { id: 'c', last_contacted_at: '2026-05-11', checkin_interval_days: 30 }; // next 2026-06-10
  const open = note({ dedupe_key: 'checkin_overdue:c:2026-06-10' });

  it('keeps the reminder while that date is the one missed', () => {
    expect(isStaleCheckinReminder(open, contact, TODAY)).toBe(false);
  });
  it('resolves it once the person is no longer overdue', () => {
    expect(isStaleCheckinReminder(open, { ...contact, last_contacted_at: '2026-06-14' }, TODAY)).toBe(true);
  });
  it('resolves it when the missed date changes (new interval)', () => {
    expect(isStaleCheckinReminder(open, { ...contact, checkin_interval_days: 20 }, TODAY)).toBe(true);
  });
  it('leaves completed reminders, other kinds and deleted people alone', () => {
    expect(isStaleCheckinReminder({ ...open, completed_at: 'x' }, { ...contact, last_contacted_at: '2026-06-14' }, TODAY)).toBe(false);
    expect(isStaleCheckinReminder({ ...open, type: 'birthday_today' }, { ...contact, last_contacted_at: '2026-06-14' }, TODAY)).toBe(false);
    expect(isStaleCheckinReminder(open, undefined, TODAY)).toBe(false);
  });
});
