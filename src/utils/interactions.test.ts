import { describe, expect, it } from 'vitest';
import type { Interaction, InteractionInput } from '@/types';
import { contactsOnDefault, checkInProgress, deriveLastContacted, getCheckInInfo, nextCheckInDate } from './checkins';
import { addDays } from './dates';
import {
  EMPTY_INTERACTION_FILTERS, filterInteractions, groupByMonth, normalizeInteractionInput, sortInteractions,
  summarizeInteractions, validateInteraction,
} from './interactions';

const TODAY = '2026-12-17';
let n = 0;
const ix = (over: Partial<Interaction> = {}): Interaction => ({
  id: `i${++n}`, user_id: 'u', contact_id: 'c1', type: 'call', occurred_on: TODAY, notes: '',
  created_at: `2026-12-17T10:00:0${n % 10}Z`, updated_at: '2026-12-17T10:00:00Z', ...over,
});
const input = (over: Partial<InteractionInput> = {}): InteractionInput => ({
  contact_id: 'c1', type: 'call', occurred_on: TODAY, notes: '', ...over,
});

describe('deriveLastContacted (mirrors the database triggers)', () => {
  it('uses the latest interaction when it is later than the typed date', () => {
    expect(deriveLastContacted('2026-11-01', ['2026-10-01', '2026-12-10'])).toBe('2026-12-10');
  });
  it('keeps the typed date when every interaction is older', () => {
    expect(deriveLastContacted('2026-11-01', ['2026-10-01'])).toBe('2026-11-01');
  });
  it('falls back to null when there is neither', () => {
    expect(deriveLastContacted(null, [])).toBeNull();
  });
  it('deleting the only interaction drops back to the typed date', () => {
    expect(deriveLastContacted('2026-09-01', [])).toBe('2026-09-01');
  });
});

describe('check-in maths', () => {
  it('scenario 1: 35 days since contact with a 30-day interval is overdue by 5 days', () => {
    const info = getCheckInInfo({ last_contacted_at: addDays(TODAY, -35), checkin_interval_days: 30 }, TODAY);
    expect(info).toEqual({ nextCheckIn: addDays(TODAY, -5), daysUntil: -5, status: 'overdue' });
  });
  it('scenario 5: logging a call today recalculates the next check-in', () => {
    const before = { last_contacted_at: addDays(TODAY, -35), checkin_interval_days: 30 };
    const after = { ...before, last_contacted_at: deriveLastContacted(before.last_contacted_at, [TODAY]) };
    expect(after.last_contacted_at).toBe(TODAY);
    expect(nextCheckInDate(after.last_contacted_at, after.checkin_interval_days)).toBe(addDays(TODAY, 30));
    expect(getCheckInInfo(after, TODAY).status).toBe('on_track');
  });
  it('default intervals: best friends 14, family 30, friends 30, colleagues 60, acquaintances 90', async () => {
    const { DEFAULT_CHECKIN_INTERVALS } = await import('./checkins');
    expect(DEFAULT_CHECKIN_INTERVALS).toEqual({ close_friend: 14, family: 30, friend: 30, colleague: 60, acquaintance: 90 });
  });
  it('due soon inside the window, on track outside it, overdue the day after', () => {
    const at = (daysAgo: number, window = 3) => getCheckInInfo({ last_contacted_at: addDays(TODAY, -daysAgo), checkin_interval_days: 14 }, TODAY, window).status;
    expect(at(10)).toBe('on_track');
    expect(at(11)).toBe('due_soon');
    expect(at(14)).toBe('due_soon');
    expect(at(15)).toBe('overdue');
    expect(at(11, 0)).toBe('on_track');
  });
  it('progress through the interval is capped at 100%', () => {
    expect(checkInProgress({ last_contacted_at: addDays(TODAY, -15), checkin_interval_days: 30 }, TODAY)).toEqual({ daysSince: 15, fraction: 0.5 });
    expect(checkInProgress({ last_contacted_at: addDays(TODAY, -45), checkin_interval_days: 30 }, TODAY).fraction).toBe(1);
    expect(checkInProgress({ last_contacted_at: null, checkin_interval_days: 30 }, TODAY)).toEqual({ daysSince: null, fraction: 1 });
  });
  it('contactsOnDefault picks people of that type still on the old default', () => {
    const people = [
      { id: 'a', relationship_type: 'friend' as const, checkin_interval_days: 30 },
      { id: 'b', relationship_type: 'friend' as const, checkin_interval_days: 21 },
      { id: 'c', relationship_type: 'family' as const, checkin_interval_days: 30 },
    ];
    expect(contactsOnDefault(people, 'friend', 30).map((p) => p.id)).toEqual(['a']);
  });
});

describe('validateInteraction', () => {
  it('accepts a valid interaction', () => {
    expect(validateInteraction(input(), TODAY)).toEqual({});
  });
  it('rejects a missing person, future dates, very old dates and long notes', () => {
    expect(validateInteraction(input({ contact_id: '' }), TODAY).contact_id).toBeTruthy();
    expect(validateInteraction(input({ occurred_on: addDays(TODAY, 1) }), TODAY).occurred_on).toMatch(/future/);
    expect(validateInteraction(input({ occurred_on: '1899-12-31' }), TODAY).occurred_on).toMatch(/1900/);
    expect(validateInteraction(input({ occurred_on: '' }), TODAY).occurred_on).toBeTruthy();
    expect(validateInteraction(input({ notes: 'x'.repeat(5001) }), TODAY).notes).toBeTruthy();
    expect(validateInteraction(input({ type: 'smoke_signal' as never }), TODAY).type).toBeTruthy();
  });
  it('trims notes', () => {
    expect(normalizeInteractionInput(input({ notes: '  hi  ' })).notes).toBe('hi');
  });
});

describe('history views', () => {
  const items = [
    ix({ id: 'old', occurred_on: '2026-10-02', type: 'meeting', notes: 'Coffee at the market', contact_id: 'c2' }),
    ix({ id: 'new', occurred_on: '2026-12-15', type: 'call', notes: 'Talked about the move' }),
    ix({ id: 'mid', occurred_on: '2026-12-01', type: 'message', notes: '' }),
    ix({ id: 'year', occurred_on: '2025-06-01', type: 'call', notes: '' }),
  ];
  const nameOf = (id: string) => (id === 'c2' ? 'Leo Martin' : 'Ava Chen');

  it('sorts newest first', () => {
    expect(sortInteractions(items).map((i) => i.id)).toEqual(['new', 'mid', 'old', 'year']);
  });
  it('filters by person, type, period and text in notes or names', () => {
    const f = EMPTY_INTERACTION_FILTERS;
    expect(filterInteractions(items, { ...f, contactId: 'c2' }, TODAY).map((i) => i.id)).toEqual(['old']);
    expect(filterInteractions(items, { ...f, type: 'call' }, TODAY).map((i) => i.id)).toEqual(['new', 'year']);
    expect(filterInteractions(items, { ...f, period: '30' }, TODAY).map((i) => i.id)).toEqual(['new', 'mid']);
    expect(filterInteractions(items, { ...f, period: '365' }, TODAY).map((i) => i.id)).toEqual(['new', 'mid', 'old']);
    expect(filterInteractions(items, { ...f, q: 'MOVE' }, TODAY, nameOf).map((i) => i.id)).toEqual(['new']);
    expect(filterInteractions(items, { ...f, q: 'leo' }, TODAY, nameOf).map((i) => i.id)).toEqual(['old']);
  });
  it('groups by month, newest month first', () => {
    expect(groupByMonth(items).map(([m, xs]) => [m, xs.length])).toEqual([['2026-12', 2], ['2026-10', 1], ['2025-06', 1]]);
  });
  it('summarises the last 30 days and the most common type', () => {
    const s = summarizeInteractions(items, TODAY);
    expect(s).toMatchObject({ total: 4, last30Days: 2, peopleReached30Days: 1, favouriteType: 'call' });
    expect(summarizeInteractions([], TODAY).favouriteType).toBeNull();
  });
});
