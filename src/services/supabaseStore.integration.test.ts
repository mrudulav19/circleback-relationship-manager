/**
 * End-to-end tests for supabaseStore against a real Supabase stack (Auth + PostgREST + RLS).
 *
 *   npx supabase start
 *   SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_KEY=<publishable key> npm run test:integration
 *
 * Skipped when SUPABASE_TEST_URL is not set, so `npm test` needs no backend.
 * Never point this at a production project: it creates throwaway accounts.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ContactInput, ReminderPreferences } from '@/types';
import { addDays } from '@/utils/dates';
import { generateReminders } from '@/utils/reminders';
import type { DataStore, Session } from './dataStore';
import { createSupabaseStore } from './supabaseStore';

// Node global; the app tsconfig only includes browser types.
declare const process: { env: Record<string, string | undefined> };

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_KEY ?? '';

function newStore(): DataStore {
  const client = createClient(url!, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return createSupabaseStore(url!, key, client);
}

const today = new Date().toISOString().slice(0, 10);
const contact = (over: Partial<ContactInput> = {}): ContactInput => ({
  full_name: 'Test Person', relationship_type: 'friend', closeness_level: 3, email: null, phone: null,
  birthday_month: null, birthday_day: null, birth_year: null, last_contacted_at: null, checkin_interval_days: 30,
  interests: ['Testing'], notes: '', ...over,
});

describe.skipIf(!url)('supabaseStore (integration)', () => {
  const alice = newStore();
  const bob = newStore();
  let a: Session;
  let b: Session;
  const stamp = Date.now();

  beforeAll(async () => {
    const ra = await alice.signUp(`alice+${stamp}@example.com`, 'correct-horse-1', 'Alice', 'Asia/Kolkata');
    const rb = await bob.signUp(`bob+${stamp}@example.com`, 'correct-horse-2', 'Bob', 'Europe/Berlin');
    if (!ra.session || !rb.session) throw new Error('Disable email confirmations for the local test stack');
    a = ra.session;
    b = rb.session;
  });

  it('creates a profile and default preferences on signup', async () => {
    const profile = await alice.getProfile(a.user_id);
    expect(profile.display_name).toBe('Alice');
    expect(profile.timezone).toBe('Asia/Kolkata');
    const prefs = await alice.getPreferences(a.user_id);
    expect(prefs.checkin_defaults.close_friend).toBe(14);
    expect(prefs.birthday_schedules.close_friend).toHaveLength(3);
  });

  it('signs in with the right password and rejects the wrong one', async () => {
    const s = newStore();
    await expect(s.signIn(`alice+${stamp}@example.com`, 'wrong-password')).rejects.toThrow('Incorrect email or password.');
    const session = await s.signIn(`alice+${stamp}@example.com`, 'correct-horse-1');
    expect(session.user_id).toBe(a.user_id);
    await s.signOut();
    expect(await s.getSession()).toBeNull();
  });

  it('scenario 1 + 5: overdue contact, then logging a call updates last contact and completes the reminder', async () => {
    const c = await alice.createContact(a.user_id, contact({ full_name: 'Overdue Olivia', last_contacted_at: addDays(today, -35) }));
    const prefs = await alice.getPreferences(a.user_id);
    const candidates = generateReminders([c], [], prefs, today);
    expect(candidates.map((x) => x.type)).toContain('checkin_overdue');

    await alice.syncReminders(a.user_id, candidates, prefs.email_enabled);
    const again = await alice.syncReminders(a.user_id, candidates, prefs.email_enabled);
    expect(again.filter((n) => n.contact_id === c.id)).toHaveLength(1); // no duplicates

    const { contact: updated } = await alice.logInteraction(a.user_id, { contact_id: c.id, type: 'call', occurred_on: today, notes: 'Caught up' });
    expect(updated.last_contacted_at).toBe(today);
    const after = await alice.listNotifications(a.user_id);
    expect(after.find((n) => n.contact_id === c.id)?.completed_at).toBeTruthy();
  });

  it('scenario 6: email off still creates in-app notifications, marked as skipped', async () => {
    await alice.updatePreferences(a.user_id, { email_enabled: false } as Partial<ReminderPreferences>);
    const prefs = await alice.getPreferences(a.user_id);
    expect(prefs.email_enabled).toBe(false);
    const c = await alice.createContact(a.user_id, contact({ full_name: 'Quiet Quinn', last_contacted_at: addDays(today, -60) }));
    const list = await alice.syncReminders(a.user_id, generateReminders([c], [], prefs, today), prefs.email_enabled);
    expect(list.find((n) => n.contact_id === c.id)?.email_status).toBe('skipped');
  });

  it('gifts round-trip with numeric prices', async () => {
    const c = await alice.createContact(a.user_id, contact({ full_name: 'Gifted Grace' }));
    const g = await alice.createGift(a.user_id, { contact_id: c.id, name: 'Book', description: '', estimated_price: 24.5, status: 'idea', notes: '', occasion_date: null });
    expect(g.estimated_price).toBe(24.5);
    const moved = await alice.updateGift(a.user_id, g.id, { status: 'purchased' });
    expect(moved.status).toBe('purchased');
  });

  it('scenario 7: Bob cannot see or change any of Alice\'s data', async () => {
    const aliceContacts = await alice.listContacts(a.user_id);
    expect(aliceContacts.length).toBeGreaterThan(0);
    const target = aliceContacts[0];

    // Even when Bob passes Alice's user id, RLS returns nothing.
    expect(await bob.listContacts(a.user_id)).toHaveLength(0);
    expect(await bob.listInteractions(a.user_id)).toHaveLength(0);
    expect(await bob.listGifts(a.user_id)).toHaveLength(0);
    expect(await bob.listNotifications(a.user_id)).toHaveLength(0);
    await expect(bob.getProfile(a.user_id)).rejects.toThrow();

    await expect(bob.updateContact(a.user_id, target.id, { full_name: 'Hacked' })).rejects.toThrow();
    await bob.deleteContact(a.user_id, target.id); // silently affects 0 rows
    await expect(bob.createContact(a.user_id, contact({ full_name: 'Planted' }))).rejects.toThrow();
    await expect(bob.logInteraction(b.user_id, { contact_id: target.id, type: 'call', occurred_on: today, notes: '' })).rejects.toThrow();

    const still = await alice.listContacts(a.user_id);
    expect(still.find((c) => c.id === target.id)?.full_name).toBe(target.full_name);
  });

  it('people directory: create, read, update and delete with every field', async () => {
    const full = contact({
      full_name: '  Maya   Lin ', relationship_type: 'close_friend', closeness_level: 5, email: ' Maya@Example.com ',
      phone: '+1 (555) 010-2030', birthday_month: 2, birthday_day: 29, birth_year: null, last_contacted_at: addDays(today, -3),
      checkin_interval_days: 14, interests: ['Pottery', 'pottery', ' Jazz '], notes: 'Prefers tea',
    });
    const created = await alice.createContact(a.user_id, full);
    expect(created).toMatchObject({
      full_name: 'Maya Lin', email: 'maya@example.com', birthday_month: 2, birthday_day: 29, birth_year: null,
      interests: ['Pottery', 'Jazz'], checkin_interval_days: 14, closeness_level: 5, relationship_type: 'close_friend',
    });
    expect((await alice.listContacts(a.user_id)).some((c) => c.id === created.id)).toBe(true);

    const edited = await alice.updateContact(a.user_id, created.id, { phone: null, birth_year: 1992, notes: 'Prefers green tea' });
    expect(edited).toMatchObject({ phone: null, birth_year: 1992, notes: 'Prefers green tea', full_name: 'Maya Lin' });
    expect(edited.updated_at >= created.updated_at).toBe(true);

    await alice.deleteContact(a.user_id, created.id);
    expect((await alice.listContacts(a.user_id)).some((c) => c.id === created.id)).toBe(false);
    await expect(alice.updateContact(a.user_id, created.id, { notes: 'gone' })).rejects.toThrow(/no longer exists/);
  });

  it('people directory: database constraints come back as readable messages', async () => {
    await expect(alice.createContact(a.user_id, contact({ phone: 'call me' }))).rejects.toThrow('Phone numbers can use digits');
    await expect(alice.createContact(a.user_id, contact({ birthday_month: 4, birthday_day: 31 }))).rejects.toThrow('That birthday date does not exist.');
    await expect(alice.createContact(a.user_id, contact({ checkin_interval_days: 0 }))).rejects.toThrow('between 1 and 730');
  });

  it('deleting a contact cascades to its interactions', async () => {
    const c = await alice.createContact(a.user_id, contact({ full_name: 'Temporary Tom' }));
    await alice.logInteraction(a.user_id, { contact_id: c.id, type: 'message', occurred_on: today, notes: '' });
    await alice.deleteContact(a.user_id, c.id);
    const left = await alice.listInteractions(a.user_id);
    expect(left.some((i) => i.contact_id === c.id)).toBe(false);
  });

  it('relationship tracking: next check-in, edit, move and delete interactions', async () => {
    const c = await alice.createContact(a.user_id, contact({ full_name: 'Tracking Tara', last_contacted_at: addDays(today, -35) }));
    expect(c.next_checkin_on).toBe(addDays(today, -5));

    const { interaction, contact: logged } = await alice.logInteraction(a.user_id, { contact_id: c.id, type: 'call', occurred_on: today, notes: '  hello  ' });
    expect(interaction.notes).toBe('hello');
    expect(logged.next_checkin_on).toBe(addDays(today, 30));

    let res = await alice.updateInteraction(a.user_id, interaction.id, { occurred_on: addDays(today, -50), type: 'video_call', notes: 'edited' });
    expect(res.interaction).toMatchObject({ type: 'video_call', notes: 'edited', occurred_on: addDays(today, -50) });
    expect(res.contacts[0].last_contacted_at).toBe(addDays(today, -35));

    const other = await alice.createContact(a.user_id, contact({ full_name: 'Moved-to Mo' }));
    res = await alice.updateInteraction(a.user_id, interaction.id, { contact_id: other.id, occurred_on: addDays(today, -1) });
    const byName = Object.fromEntries(res.contacts.map((x) => [x.full_name, x.last_contacted_at]));
    expect(byName).toEqual({ 'Tracking Tara': addDays(today, -35), 'Moved-to Mo': addDays(today, -1) });

    const del = await alice.deleteInteraction(a.user_id, interaction.id);
    expect(del.contact?.id).toBe(other.id);
    expect(del.contact?.last_contacted_at).toBeNull();
  });

  it('relationship tracking: future dates are rejected with a readable message', async () => {
    const c = await alice.createContact(a.user_id, contact({ full_name: 'Future Fay' }));
    await expect(alice.logInteraction(a.user_id, { contact_id: c.id, type: 'call', occurred_on: addDays(today, 5), notes: '' }))
      .rejects.toThrow('The date cannot be in the future.');
  });

  it('relationship tracking: Bob cannot edit or delete Alice\'s interactions', async () => {
    const c = await alice.createContact(a.user_id, contact({ full_name: 'Private Pia' }));
    const { interaction } = await alice.logInteraction(a.user_id, { contact_id: c.id, type: 'meeting', occurred_on: today, notes: 'secret' });
    await expect(bob.updateInteraction(b.user_id, interaction.id, { notes: 'hacked' })).rejects.toThrow();
    await bob.deleteInteraction(b.user_id, interaction.id);
    const still = (await alice.listInteractions(a.user_id)).find((i) => i.id === interaction.id);
    expect(still?.notes).toBe('secret');
  });

  it('relationship tracking: a new default moves only people still on the old one', async () => {
    const onDefault = await alice.createContact(a.user_id, contact({ full_name: 'Default Dev', relationship_type: 'colleague', checkin_interval_days: 60 }));
    const custom = await alice.createContact(a.user_id, contact({ full_name: 'Custom Cy', relationship_type: 'colleague', checkin_interval_days: 45 }));
    const changed = await alice.applyCheckinInterval(a.user_id, 'colleague', 60, 75);
    expect(changed.map((x) => x.id)).toContain(onDefault.id);
    expect(changed.map((x) => x.id)).not.toContain(custom.id);
    await expect(alice.updatePreferences(a.user_id, {
      checkin_defaults: { family: 0, close_friend: 14, friend: 30, colleague: 60, acquaintance: 90 },
    })).rejects.toThrow('Check-in intervals must be whole numbers from 1 to 730 days.');
  });
});
