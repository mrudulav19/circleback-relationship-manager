/**
 * The demo store must follow the same relationship-tracking rules as the database triggers
 * (supabase/tests/database/interactions.test.sql), so both modes behave identically.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ContactInput, GiftInput } from '@/types';
import { generateReminders } from '@/utils/reminders';
import { addDays, todayInTimeZone } from '@/utils/dates';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });

const { localStore } = await import('./localStore');

const TODAY = todayInTimeZone('UTC');
const person = (over: Partial<ContactInput> = {}): ContactInput => ({
  full_name: 'Noor Example', relationship_type: 'friend', closeness_level: 3, email: null, phone: '+919876543210',
  birthday_month: null, birthday_day: null, birth_year: null, last_contacted_at: null, checkin_interval_days: 30,
  interests: [], notes: '', ...over,
});

describe('localStore relationship tracking', () => {
  let uid = '';
  beforeEach(async () => {
    (globalThis.localStorage as unknown as MemoryStorage).clear();
    const { session } = await localStore.signUp(`t${Math.random()}@example.com`, 'password-123', 'T', 'UTC');
    uid = session!.user_id;
  });

  it('scenario 1 + 5: overdue contact, then a logged call moves last contact and next check-in', async () => {
    const c = await localStore.createContact(uid, person({ last_contacted_at: addDays(TODAY, -35) }));
    expect(c.next_checkin_on).toBe(addDays(TODAY, -5));
    const { contact } = await localStore.logInteraction(uid, { contact_id: c.id, type: 'call', occurred_on: TODAY, notes: ' hi ' });
    expect(contact.last_contacted_at).toBe(TODAY);
    expect(contact.next_checkin_on).toBe(addDays(TODAY, 30));
  });

  it('editing and deleting interactions recompute the date without losing the typed one', async () => {
    const c = await localStore.createContact(uid, person({ last_contacted_at: addDays(TODAY, -35) }));
    const { interaction } = await localStore.logInteraction(uid, { contact_id: c.id, type: 'call', occurred_on: TODAY, notes: '' });

    let res = await localStore.updateInteraction(uid, interaction.id, { occurred_on: addDays(TODAY, -10) });
    expect(res.contacts[0].last_contacted_at).toBe(addDays(TODAY, -10));
    res = await localStore.updateInteraction(uid, interaction.id, { occurred_on: addDays(TODAY, -50), type: 'meeting' });
    expect(res.interaction.type).toBe('meeting');
    expect(res.contacts[0].last_contacted_at).toBe(addDays(TODAY, -35));

    const other = await localStore.createContact(uid, person({ full_name: 'Omar' }));
    res = await localStore.updateInteraction(uid, interaction.id, { contact_id: other.id, occurred_on: addDays(TODAY, -2) });
    expect(res.contacts.map((x) => [x.full_name, x.last_contacted_at])).toEqual([
      ['Noor Example', addDays(TODAY, -35)],
      ['Omar', addDays(TODAY, -2)],
    ]);

    const del = await localStore.deleteInteraction(uid, interaction.id);
    expect(del.contact?.last_contacted_at).toBeNull();
  });

  it('a typed date older than the latest interaction does not hide it', async () => {
    const c = await localStore.createContact(uid, person());
    await localStore.logInteraction(uid, { contact_id: c.id, type: 'message', occurred_on: addDays(TODAY, -3), notes: '' });
    const updated = await localStore.updateContact(uid, c.id, { last_contacted_at: addDays(TODAY, -60) });
    expect(updated.last_contacted_at).toBe(addDays(TODAY, -3));
    expect(updated.last_contacted_manual).toBe(addDays(TODAY, -60));
  });

  it('keeps an email hour (default 8:00), also for demo data saved before it existed', async () => {
    expect((await localStore.getPreferences(uid)).email_hour).toBe(8);
    expect((await localStore.updatePreferences(uid, { email_hour: 18 })).email_hour).toBe(18);
    const key = Object.keys(Object.fromEntries((globalThis.localStorage as unknown as { m: Map<string, string> }).m)).find((k) => k.includes(uid))!;
    const saved = JSON.parse(localStorage.getItem(key)!);
    delete saved.prefs.email_hour;
    localStorage.setItem(key, JSON.stringify(saved));
    expect((await localStore.getPreferences(uid)).email_hour).toBe(8);
  });

  it('rejects future interactions', async () => {
    const c = await localStore.createContact(uid, person());
    await expect(localStore.logInteraction(uid, { contact_id: c.id, type: 'call', occurred_on: addDays(TODAY, 5), notes: '' }))
      .rejects.toThrow(/future/);
  });

  it('applyCheckinInterval only moves people still on the old default', async () => {
    const a = await localStore.createContact(uid, person({ full_name: 'A' }));
    const b = await localStore.createContact(uid, person({ full_name: 'B', checkin_interval_days: 21 }));
    const changed = await localStore.applyCheckinInterval(uid, 'friend', 30, 45);
    const ids = changed.map((x) => x.id);
    expect(ids).toContain(a.id);
    expect(ids).not.toContain(b.id);
    expect(changed.every((x) => x.checkin_interval_days === 45)).toBe(true);
  });
});

/** Same gift rules as supabase/tests/database/gifts.test.sql. */
describe('localStore gift planner', () => {
  let uid = '';
  beforeEach(async () => {
    (globalThis.localStorage as unknown as MemoryStorage).clear();
    const { session } = await localStore.signUp(`g${Math.random()}@example.com`, 'password-123', 'G', 'UTC');
    uid = session!.user_id;
  });
  const md = (offset: number) => {
    const [, m, d] = addDays(TODAY, offset).split('-').map(Number);
    return { birthday_month: m, birthday_day: d };
  };
  const giftFor = (contact_id: string, over: Partial<GiftInput> = {}): GiftInput => ({
    contact_id, name: '  Glaze   sampler ', description: '', estimated_price: 45, status: 'idea', notes: ' ', occasion_date: null, priority_rating: 4, ...over,
  });

  it('trims text and keeps purchase/given dates in step with the status', async () => {
    const c = await localStore.createContact(uid, person());
    const g = await localStore.createGift(uid, giftFor(c.id));
    expect(g).toMatchObject({ name: 'Glaze sampler', notes: '', purchased_on: null, given_on: null });
    const bought = await localStore.updateGift(uid, g.id, { status: 'purchased' });
    expect(bought).toMatchObject({ purchased_on: TODAY, given_on: null });
    const given = await localStore.updateGift(uid, g.id, { status: 'given' });
    expect(given).toMatchObject({ purchased_on: TODAY, given_on: TODAY });
    const back = await localStore.updateGift(uid, g.id, { status: 'idea' });
    expect(back).toMatchObject({ purchased_on: null, given_on: null });
  });

  it('rejects invalid gifts', async () => {
    const c = await localStore.createContact(uid, person());
    await expect(localStore.createGift(uid, giftFor(c.id, { name: ' ' }))).rejects.toThrow(/name/);
    await expect(localStore.createGift(uid, giftFor(c.id, { estimated_price: -5 }))).rejects.toThrow(/Price/);
    await expect(localStore.createGift(uid, giftFor(c.id, { status: 'given', given_on: addDays(TODAY, 3) }))).rejects.toThrow(/future/);
    await expect(localStore.createGift(uid, giftFor('missing'))).rejects.toThrow(/no longer exists/);
  });

  it('scenario 3: buying the gift completes the open gift preparation reminder', async () => {
    const c = await localStore.createContact(uid, person({ relationship_type: 'close_friend', ...md(1) }));
    const g = await localStore.createGift(uid, giftFor(c.id));
    const prefs = await localStore.getPreferences(uid);
    const candidates = generateReminders([c], [g], prefs, TODAY);
    expect(candidates.map((x) => x.type)).toEqual(['gift_preparation']);
    let list = await localStore.refreshNotifications(uid);
    expect(list.find((x) => x.contact_id === c.id && x.type === 'gift_preparation')?.completed_at).toBeNull();

    await localStore.updateGift(uid, g.id, { status: 'purchased' });
    list = await localStore.listNotifications(uid);
    const n = list.find((x) => x.contact_id === c.id && x.type === 'gift_preparation')!;
    expect(n.completed_at).not.toBeNull();
    expect(n.read_at).not.toBeNull();
  });

  it('a gift for another occasion does not complete the birthday reminder', async () => {
    const c = await localStore.createContact(uid, person({ relationship_type: 'close_friend', ...md(1) }));
    const prefs = await localStore.getPreferences(uid);
    expect(generateReminders([c], [], prefs, TODAY)).toHaveLength(1);
    await localStore.refreshNotifications(uid);
    await localStore.createGift(uid, giftFor(c.id, { status: 'purchased', occasion_date: addDays(TODAY, 40) }));
    expect((await localStore.listNotifications(uid)).find((n) => n.contact_id === c.id)?.completed_at).toBeNull();
    await localStore.createGift(uid, giftFor(c.id, { status: 'purchased', occasion_date: addDays(TODAY, 1) }));
    expect((await localStore.listNotifications(uid)).find((n) => n.contact_id === c.id)?.completed_at).not.toBeNull();
  });
});

describe('localStore in-app notifications (mirrors generate_notifications)', () => {
  let uid = '';
  beforeEach(async () => {
    (globalThis.localStorage as unknown as MemoryStorage).clear();
    const { session } = await localStore.signUp(`n${Math.random()}@example.com`, 'password-123', 'N', 'UTC');
    uid = session!.user_id;
    // Start from an empty address book (demo accounts are seeded with sample people).
    for (const c of await localStore.listContacts(uid)) await localStore.deleteContact(uid, c.id);
  });

  it('creates each reminder once, however often it refreshes', async () => {
    await localStore.createContact(uid, person({ last_contacted_at: addDays(TODAY, -35) }));
    const first = await localStore.refreshNotifications(uid);
    const second = await localStore.refreshNotifications(uid);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ type: 'checkin_overdue', in_app: true, email_status: 'pending', due_on: TODAY });
    expect(second[0].body).toMatch(/\(5 days ago\)\.$/);
  });

  it('scenario 6: email off keeps in-app reminders, email skipped', async () => {
    await localStore.updatePreferences(uid, { email_enabled: false });
    await localStore.createContact(uid, person({ last_contacted_at: addDays(TODAY, -35) }));
    const [n] = await localStore.refreshNotifications(uid);
    expect(n).toMatchObject({ in_app: true, email_status: 'skipped' });
  });

  it('in-app off: kept for email but not listed; both off: nothing created', async () => {
    await localStore.updatePreferences(uid, { in_app_enabled: false });
    await localStore.createContact(uid, person({ last_contacted_at: addDays(TODAY, -35) }));
    expect(await localStore.refreshNotifications(uid)).toEqual([]);
    await localStore.updatePreferences(uid, { in_app_enabled: true });
    expect(await localStore.refreshNotifications(uid)).toEqual([]); // same reminder: not created twice
    await localStore.updatePreferences(uid, { in_app_enabled: false, email_enabled: false });
    await localStore.createContact(uid, person({ full_name: 'Other', last_contacted_at: addDays(TODAY, -40) }));
    await localStore.updatePreferences(uid, { in_app_enabled: true });
    const list = await localStore.refreshNotifications(uid);
    expect(list.map((n) => n.body)).toEqual([expect.stringMatching(/10 days ago/)]); // caught up once turned back on
  });

  it('completes a check-in reminder that no longer applies', async () => {
    const c = await localStore.createContact(uid, person({ last_contacted_at: addDays(TODAY, -31) }));
    const [n] = await localStore.refreshNotifications(uid);
    expect(n.body).toMatch(/\(1 day ago\)/);
    await localStore.updateContact(uid, c.id, { checkin_interval_days: 20 });
    const list = await localStore.refreshNotifications(uid);
    expect(list.find((x) => x.id === n.id)?.completed_at).toBeTruthy();
    expect(list.find((x) => x.id !== n.id)).toMatchObject({ completed_at: null, dedupe_key: `checkin_overdue:${c.id}:${addDays(TODAY, -11)}` });
  });
});


describe('localStore demo sign-in', () => {
  beforeEach(() => (globalThis.localStorage as unknown as MemoryStorage).clear());

  it('creates a seeded demo account on first use and returns to it for the same name', async () => {
    const first = await localStore.signInDemo('  Robin  Tester ', 'Asia/Kolkata');
    expect(first.email).toBe('robin-tester@demo.circleback.local');
    expect((await localStore.getProfile(first.user_id)).display_name).toBe('Robin Tester');
    expect((await localStore.getProfile(first.user_id)).timezone).toBe('Asia/Kolkata');
    expect((await localStore.listContacts(first.user_id)).length).toBeGreaterThan(0);

    await localStore.signOut();
    const again = await localStore.signInDemo('robin tester', 'UTC');
    expect(again.user_id).toBe(first.user_id);
    expect(await localStore.getSession()).toEqual(again);

    const other = await localStore.signInDemo('', 'UTC');
    expect(other.user_id).not.toBe(first.user_id);
    expect((await localStore.getProfile(other.user_id)).display_name).toBe('Demo user');
  });

  it('has no Google sign-in', async () => {
    await expect(localStore.signInWithGoogle('UTC')).rejects.toThrow(/VITE_DATA_MODE=supabase/);
  });
});
