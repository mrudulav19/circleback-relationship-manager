/**
 * Acceptance tests: the seven test scenarios from the CircleBack spec, end to end through the
 * DataStore interface the pages use (demo store, so they run without a backend).
 *
 * The same scenarios run against the real database in:
 *   - supabase/tests/database/*.test.sql            (pgTAP, `npm run db:test`)
 *   - src/services/supabaseStore.integration.test.ts (`npm run test:integration`)
 * docs/testing.md maps each scenario to every test that covers it.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { AppNotification, ContactInput, RelationshipType } from '@/types';
import { getCheckInInfo } from '@/utils/checkins';
import { addDays, parseISODate, todayInTimeZone } from '@/utils/dates';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });

const { localStore: store } = await import('./services/localStore');

const TZ = 'UTC';
const TODAY = todayInTimeZone(TZ);

/** A contact whose birthday is `daysAway` days from today (month/day only, so it recurs). */
function birthdayIn(daysAway: number): Pick<ContactInput, 'birthday_month' | 'birthday_day'> {
  const { month, day } = parseISODate(addDays(TODAY, daysAway));
  return { birthday_month: month, birthday_day: day };
}

const person = (over: Partial<ContactInput> = {}): ContactInput => ({
  full_name: 'Sam Example', relationship_type: 'friend', closeness_level: 3, email: null, phone: '+919876543210',
  birthday_month: null, birthday_day: null, birth_year: null, last_contacted_at: null, checkin_interval_days: 30,
  interests: [], notes: '', ...over,
});

const ofType = (list: AppNotification[], contactId: string, type: AppNotification['type']) =>
  list.filter((n) => n.contact_id === contactId && n.type === type);

async function newUser(name = 'Tester') {
  const { session } = await store.signUp(`${name.toLowerCase()}-${Math.random()}@example.com`, 'password-123', name, TZ);
  return session!.user_id;
}

describe('spec test scenarios (demo store)', () => {
  let uid = '';
  beforeEach(async () => {
    (globalThis.localStorage as unknown as MemoryStorage).clear();
    uid = await newUser();
  });

  it('1. last contacted 35 days ago with a 30-day interval: overdue, with one reminder', async () => {
    const c = await store.createContact(uid, person({ last_contacted_at: addDays(TODAY, -35), checkin_interval_days: 30 }));
    const prefs = await store.getPreferences(uid);
    const info = getCheckInInfo(c, TODAY, prefs.due_soon_window_days);
    expect(info.status).toBe('overdue');
    expect(info.daysUntil).toBe(-5);

    const list = await store.refreshNotifications(uid);
    expect(ofType(list, c.id, 'checkin_overdue')).toHaveLength(1);
    // Refreshing again (next page load, next hourly run) never duplicates it.
    expect(ofType(await store.refreshNotifications(uid), c.id, 'checkin_overdue')).toHaveLength(1);
  });

  it.each<RelationshipType>(['close_friend', 'family'])(
    '2. a %s birthday 7 days away brings a birthday preparation reminder',
    async (relationship_type) => {
      const c = await store.createContact(uid, person({ full_name: 'Bea Bestie', relationship_type, ...birthdayIn(7) }));
      const [n] = ofType(await store.refreshNotifications(uid), c.id, 'upcoming_birthday');
      expect(n.title).toBe("Bea's birthday is in 7 days");
      expect(n.body).toMatch(/plan a gift or a call/i);
    },
  );

  it('3. a best friend\'s birthday tomorrow brings a gift preparation reminder that names the idea', async () => {
    const c = await store.createContact(uid, person({ full_name: 'Gil Bestie', relationship_type: 'close_friend', ...birthdayIn(1) }));
    await store.createGift(uid, {
      contact_id: c.id, name: 'Pottery class', description: '', estimated_price: 40, status: 'idea', notes: '', occasion_date: null, priority_rating: 5,
    });
    const [n] = ofType(await store.refreshNotifications(uid), c.id, 'gift_preparation');
    expect(n.title).toBe("Get Gil's gift ready");
    expect(n.body).toBe('Birthday tomorrow. 1 gift idea not yet purchased: Pottery class.');
  });

  it('4. a birthday today brings a birthday notification, for every relationship type', async () => {
    const types: RelationshipType[] = ['close_friend', 'family', 'friend', 'colleague', 'acquaintance'];
    const people = await Promise.all(
      types.map((relationship_type, i) => store.createContact(uid, person({ full_name: `P${i} Today`, relationship_type, ...birthdayIn(0) }))),
    );
    const list = await store.refreshNotifications(uid);
    for (const c of people) expect(ofType(list, c.id, 'birthday_today').map((n) => c.relationship_type + ':' + n.type)).toEqual([c.relationship_type + ':birthday_today']);
  });

  it('5. logging a phone call updates the last-contact date and the next check-in date', async () => {
    const c = await store.createContact(uid, person({ last_contacted_at: addDays(TODAY, -35), checkin_interval_days: 30 }));
    await store.refreshNotifications(uid);

    const { contact } = await store.logInteraction(uid, { contact_id: c.id, type: 'call', occurred_on: TODAY, notes: 'Caught up' });
    expect(contact.last_contacted_at).toBe(TODAY);
    expect(contact.next_checkin_on).toBe(addDays(TODAY, 30));
    expect(getCheckInInfo(contact, TODAY, 3).status).toBe('on_track');

    // The overdue reminder completes itself.
    const [n] = ofType(await store.listNotifications(uid), c.id, 'checkin_overdue');
    expect(n.completed_at).not.toBeNull();
  });

  it('6. email off: in-app notifications continue, but nothing is queued for email', async () => {
    await store.updatePreferences(uid, { email_enabled: false });
    const c = await store.createContact(uid, person({ last_contacted_at: addDays(TODAY, -60) }));
    const [n] = ofType(await store.refreshNotifications(uid), c.id, 'checkin_overdue');
    expect(n.in_app).toBe(true);
    expect(n.email_status).toBe('skipped');

    // And the opposite: email on, in-app off keeps rows for email but hides them from the app.
    await store.updatePreferences(uid, { email_enabled: true, in_app_enabled: false });
    const d = await store.createContact(uid, person({ full_name: 'Email Only', last_contacted_at: addDays(TODAY, -60) }));
    expect(ofType(await store.refreshNotifications(uid), d.id, 'checkin_overdue')).toHaveLength(0);
  });

  it('7. two users: neither can see or change the other\'s data', async () => {
    const alice = uid;
    const aliceContact = await store.createContact(alice, person({ full_name: 'Alice Friend' }));
    await store.logInteraction(alice, { contact_id: aliceContact.id, type: 'message', occurred_on: TODAY, notes: '' });
    await store.createGift(alice, {
      contact_id: aliceContact.id, name: 'Book', description: '', estimated_price: null, status: 'idea', notes: '', occasion_date: null, priority_rating: 5,
    });

    // Demo accounts start with fictional example people, so compare by owner and id.
    const bob = await newUser('Bob');
    const bobSees = [
      ...(await store.listContacts(bob)), ...(await store.listInteractions(bob)),
      ...(await store.listGifts(bob)), ...(await store.listNotifications(bob)),
    ];
    expect(bobSees.length).toBeGreaterThan(0);
    expect(bobSees.every((row) => row.user_id === bob)).toBe(true);
    expect(bobSees.some((row) => row.id === aliceContact.id || ('contact_id' in row && row.contact_id === aliceContact.id))).toBe(false);
    await expect(store.updateContact(bob, aliceContact.id, { full_name: 'Hijacked' })).rejects.toThrow();
    await expect(store.logInteraction(bob, { contact_id: aliceContact.id, type: 'call', occurred_on: TODAY, notes: '' })).rejects.toThrow();

    expect((await store.listContacts(alice)).find((c) => c.id === aliceContact.id)?.full_name).toBe('Alice Friend');
  });
});
