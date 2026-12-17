/**
 * The demo store must follow the same relationship-tracking rules as the database triggers
 * (supabase/tests/database/interactions.test.sql), so both modes behave identically.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ContactInput } from '@/types';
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
  full_name: 'Noor Example', relationship_type: 'friend', closeness_level: 3, email: null, phone: null,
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
