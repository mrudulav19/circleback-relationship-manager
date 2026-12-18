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
import type { ContactInput, GiftInput, ReminderPreferences } from '@/types';
import { DEFAULT_BIRTHDAY_SCHEDULES, upcomingBirthdays } from '@/utils/birthdays';
import { addDays, parseISODate, todayInTimeZone } from '@/utils/dates';
import { giftPreparationList } from '@/utils/gifts';
import { generateReminders } from '@/utils/reminders';
import type { DataStore, Session } from './dataStore';
import { createSupabaseStore } from './supabaseStore';

// Node global; the app tsconfig only includes browser types.
declare const process: { env: Record<string, string | undefined> };

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_KEY ?? '';

function newClient() {
  return createClient(url!, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

function newStore(client = newClient()): DataStore {
  return createSupabaseStore(url!, key, client);
}

const today = new Date().toISOString().slice(0, 10);
const contact = (over: Partial<ContactInput> = {}): ContactInput => ({
  full_name: 'Test Person', relationship_type: 'friend', closeness_level: 3, email: null, phone: '+919876543210',
  birthday_month: null, birthday_day: null, birth_year: null, last_contacted_at: null, checkin_interval_days: 30,
  interests: ['Testing'], notes: '', ...over,
});

describe.skipIf(!url)('supabaseStore (integration)', () => {
  const aliceClient = newClient();
  const bobClient = newClient();
  const alice = newStore(aliceClient);
  const bob = newStore(bobClient);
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
    // The server uses Alice's own local date (Asia/Kolkata).
    const candidates = generateReminders([c], [], prefs, todayInTimeZone('Asia/Kolkata'));
    expect(candidates.map((x) => x.type)).toContain('checkin_overdue');

    await alice.refreshNotifications(a.user_id);
    const again = await alice.refreshNotifications(a.user_id);
    expect(again.filter((n) => n.contact_id === c.id)).toHaveLength(1); // no duplicates
    expect(again.find((n) => n.contact_id === c.id)).toMatchObject({ title: candidates[0].title, body: candidates[0].body, dedupe_key: candidates[0].dedupe_key });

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
    const list = await alice.refreshNotifications(a.user_id);
    expect(list.find((n) => n.contact_id === c.id)).toMatchObject({ in_app: true, email_status: 'skipped' });
    await alice.updatePreferences(a.user_id, { email_enabled: true } as Partial<ReminderPreferences>);
  });

  it('clients cannot create, forge or delete notifications; they can mark them read and done', async () => {
    const sb = aliceClient;
    const ins = await sb.from('notifications').insert({ type: 'birthday_today', title: 'Fake', due_on: today, dedupe_key: `fake-${stamp}` });
    expect(ins.error?.code).toBe('42501');
    const [n] = await alice.listNotifications(a.user_id);
    const del = await sb.from('notifications').delete().eq('id', n.id);
    expect(del.error?.code).toBe('42501');
    const forge = await sb.from('notifications').update({ title: 'Changed' }).eq('id', n.id);
    expect(forge.error?.code).toBe('42501');
    await alice.markNotificationRead(a.user_id, n.id, true);
    await alice.markNotificationCompleted(a.user_id, n.id, true);
    const after = (await alice.listNotifications(a.user_id)).find((x) => x.id === n.id)!;
    expect(after.read_at).toBeTruthy();
    expect(after.completed_at).toBeTruthy();
    await alice.markNotificationCompleted(a.user_id, n.id, false);
    expect((await alice.listNotifications(a.user_id)).find((x) => x.id === n.id)?.completed_at).toBeNull();
  });

  it('pushes new notifications to a subscribed client (live unread badge)', async () => {
    let calls = 0;
    const unsubscribe = alice.subscribeNotifications(a.user_id, () => { calls += 1; });
    try {
      await new Promise((r) => setTimeout(r, 3000)); // let the channel join
      await alice.createContact(a.user_id, contact({ full_name: 'Live Lina', last_contacted_at: addDays(today, -90) }));
      await alice.refreshNotifications(a.user_id);
      for (let i = 0; i < 50 && calls === 0; i++) await new Promise((r) => setTimeout(r, 100));
      expect(calls).toBeGreaterThan(0);
    } finally {
      unsubscribe();
    }
  }, 20_000);

  it('gifts round-trip with numeric prices', async () => {
    const c = await alice.createContact(a.user_id, contact({ full_name: 'Gifted Grace' }));
    const g = await alice.createGift(a.user_id, { contact_id: c.id, name: 'Book', description: '', estimated_price: 24.5, status: 'idea', notes: '', occasion_date: null, priority_rating: 2 });
    expect(g.estimated_price).toBe(24.5);
    expect(g.priority_rating).toBe(2);
    const rerated = await alice.updateGift(a.user_id, g.id, { priority_rating: 5 });
    expect(rerated.priority_rating).toBe(5);
    expect((await alice.listGifts(a.user_id)).find((x) => x.id === g.id)?.priority_rating).toBe(5);
    await expect(alice.updateGift(a.user_id, g.id, { priority_rating: null })).rejects.toThrow('Choose a star rating.');
    await expect(alice.updateGift(a.user_id, g.id, { priority_rating: 6 as never })).rejects.toThrow('Choose between 1 and 5 stars.');
    await expect(alice.createGift(a.user_id, { contact_id: c.id, name: 'Unrated', description: '', estimated_price: null, status: 'idea', notes: '', occasion_date: null, priority_rating: null }))
      .rejects.toThrow('Choose a star rating.');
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
      phone: '+1 (201) 555-0123', birthday_month: 2, birthday_day: 29, birth_year: null, last_contacted_at: addDays(today, -3),
      checkin_interval_days: 14, interests: ['Pottery', 'pottery', ' Jazz '], notes: 'Prefers tea',
    });
    const created = await alice.createContact(a.user_id, full);
    expect(created).toMatchObject({
      full_name: 'Maya Lin', email: 'maya@example.com', phone: '+12015550123', birthday_month: 2, birthday_day: 29, birth_year: null,
      interests: ['Pottery', 'Jazz'], checkin_interval_days: 14, closeness_level: 5, relationship_type: 'close_friend',
    });
    expect((await alice.listContacts(a.user_id)).some((c) => c.id === created.id)).toBe(true);

    await expect(alice.updateContact(a.user_id, created.id, { phone: null })).rejects.toThrow('Add a phone number.');
    const edited = await alice.updateContact(a.user_id, created.id, { phone: '+44 20 7946 0958', birth_year: 1992, notes: 'Prefers green tea' });
    expect(edited).toMatchObject({ phone: '+442079460958', birth_year: 1992, notes: 'Prefers green tea', full_name: 'Maya Lin' });
    expect(edited.updated_at >= created.updated_at).toBe(true);

    await alice.deleteContact(a.user_id, created.id);
    expect((await alice.listContacts(a.user_id)).some((c) => c.id === created.id)).toBe(false);
    await expect(alice.updateContact(a.user_id, created.id, { notes: 'gone' })).rejects.toThrow(/no longer exists/);
  });

  it('people directory: database constraints come back as readable messages', async () => {
    await expect(alice.createContact(a.user_id, contact({ phone: 'call me' }))).rejects.toThrow('Enter a valid phone number');
    await expect(alice.createContact(a.user_id, contact({ phone: null }))).rejects.toThrow('Add a phone number.');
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

  it('birthdays: custom schedules are stored in reminder_preferences and validated', async () => {
    const custom = structuredClone(DEFAULT_BIRTHDAY_SCHEDULES);
    custom.friend = [{ days_before: 3, kind: 'gift_preparation' }, { days_before: 0, kind: 'birthday_today' }];
    const saved = await alice.updatePreferences(a.user_id, { birthday_schedules: custom });
    expect(saved.birthday_schedules.friend).toEqual(custom.friend);
    expect((await alice.getPreferences(a.user_id)).birthday_schedules.friend).toEqual(custom.friend);
    await expect(alice.updatePreferences(a.user_id, {
      birthday_schedules: { ...custom, friend: [{ days_before: 2, kind: 'birthday_today' }] },
    })).rejects.toThrow('The on-the-day reminder is "Birthday today".');
  });

  it('birthdays: the database and the app agree on dates, days remaining and due reminders (Asia/Kolkata)', async () => {
    const local = todayInTimeZone('Asia/Kolkata');
    const md = (days: number) => {
      const { month, day } = parseISODate(addDays(local, days));
      return { birthday_month: month, birthday_day: day };
    };
    await alice.createContact(a.user_id, contact({ full_name: 'Bday Today', relationship_type: 'acquaintance', ...md(0) }));
    await alice.createContact(a.user_id, contact({ full_name: 'Bday Tomorrow', relationship_type: 'close_friend', ...md(1), birth_year: 1990 }));
    await alice.createContact(a.user_id, contact({ full_name: 'Bday In Five', relationship_type: 'family', ...md(5) }));
    await alice.createContact(a.user_id, contact({ full_name: 'Bday In Seven', relationship_type: 'close_friend', ...md(7) }));
    await alice.createContact(a.user_id, contact({ full_name: 'Bday Leap', relationship_type: 'friend', birthday_month: 2, birthday_day: 29 }));

    const [contacts, prefs] = await Promise.all([alice.listContacts(a.user_id), alice.getPreferences(a.user_id)]);

    const { data: rows, error } = await aliceClient.rpc('upcoming_birthdays', { p_within_days: 365 });
    expect(error).toBeNull();
    const fromDb = (rows as { contact_id: string; next_birthday: string; days_until: number; turning: number | null }[])
      .map((r) => [r.contact_id, r.next_birthday, r.days_until, r.turning]).sort();
    const fromApp = upcomingBirthdays(contacts, local, 365)
      .map((u) => [u.contact.id, u.date, u.daysUntil, u.turning]).sort();
    expect(fromDb).toEqual(fromApp);

    const { data: due, error: dueError } = await aliceClient.rpc('birthday_reminders_due');
    expect(dueError).toBeNull();
    const dbKeys = (due as { dedupe_key: string }[]).map((r) => r.dedupe_key).sort();
    const appKeys = generateReminders(contacts, [], prefs, local)
      .filter((r) => r.type !== 'checkin_overdue').map((r) => r.dedupe_key).sort();
    expect(dbKeys).toEqual(appKeys);
    expect(dbKeys.some((k) => k.startsWith('birthday_today:'))).toBe(true); // scenario 4
    expect(dbKeys.some((k) => k.startsWith('gift_preparation:'))).toBe(true); // scenario 3
    expect(dbKeys.filter((k) => k.startsWith('upcoming_birthday:')).length).toBeGreaterThanOrEqual(2); // scenario 2 + caught-up 5-day
  });

  it('birthdays: Bob gets none of Alice\'s birthdays or reminders', async () => {
    const { data: rows } = await bobClient.rpc('upcoming_birthdays', { p_within_days: 365 });
    const { data: due } = await bobClient.rpc('birthday_reminders_due');
    const aliceIds = new Set((await alice.listContacts(a.user_id)).map((c) => c.id));
    expect(aliceIds.size).toBeGreaterThan(0);
    expect((rows as { contact_id: string }[]).filter((r) => aliceIds.has(r.contact_id))).toEqual([]);
    expect((due as { contact_id: string; user_id: string }[]).filter((r) => aliceIds.has(r.contact_id) || r.user_id === a.user_id)).toEqual([]);
  });

  describe('gift planner', () => {
    const carolClient = newClient();
    const carol = newStore(carolClient);
    let cs: Session;
    const tz = 'America/Los_Angeles';
    const local = todayInTimeZone(tz);
    const md = (days: number) => {
      const { month, day } = parseISODate(addDays(local, days));
      return { birthday_month: month, birthday_day: day };
    };
    const gift = (contact_id: string, over: Partial<GiftInput> = {}): GiftInput => ({
      contact_id, name: 'Gift', description: '', estimated_price: null, status: 'idea', notes: '', occasion_date: null, priority_rating: 3, ...over,
    });

    beforeAll(async () => {
      const r = await carol.signUp(`carol+${stamp}@example.com`, 'correct-horse-3', 'Carol', tz);
      if (!r.session) throw new Error('Disable email confirmations for the local test stack');
      cs = r.session;
    });

    it('saves every field, trims text and dates the status in the user timezone', async () => {
      const c = await carol.createContact(cs.user_id, contact({ full_name: 'Gift Gwen' }));
      const g = await carol.createGift(cs.user_id, gift(c.id, {
        name: '  Glaze   sampler ', description: ' Six jars ', estimated_price: 45.5, notes: ' 4th St. ', occasion_date: addDays(local, 40),
      }));
      expect(g).toMatchObject({
        name: 'Glaze sampler', description: 'Six jars', estimated_price: 45.5, notes: '4th St.', status: 'idea',
        occasion_date: addDays(local, 40), purchased_on: null, given_on: null,
      });
      expect(g.created_at).toBeTruthy();
      const bought = await carol.updateGift(cs.user_id, g.id, { status: 'purchased' });
      expect(bought).toMatchObject({ purchased_on: local, given_on: null });
      const given = await carol.updateGift(cs.user_id, g.id, { status: 'given', given_on: local });
      expect(given).toMatchObject({ purchased_on: local, given_on: local });
      expect((await carol.listGifts(cs.user_id)).find((x) => x.id === g.id)?.status).toBe('given');
      await carol.deleteGift(cs.user_id, g.id);
      expect((await carol.listGifts(cs.user_id)).some((x) => x.id === g.id)).toBe(false);
    });

    it('database constraints come back as readable messages', async () => {
      const c = await carol.createContact(cs.user_id, contact({ full_name: 'Strict Stu' }));
      await expect(carol.createGift(cs.user_id, gift(c.id, { estimated_price: -1 }))).rejects.toThrow('Price must be zero or more.');
      await expect(carol.createGift(cs.user_id, gift(c.id, { estimated_price: 2_000_000 }))).rejects.toThrow('Price must be at most 1,000,000.');
      await expect(carol.createGift(cs.user_id, gift(c.id, { status: 'purchased', purchased_on: addDays(local, 5) })))
        .rejects.toThrow('Purchase and gift dates cannot be in the future.');
      await expect(carol.createGift(cs.user_id, gift(c.id, { name: '   ' }))).rejects.toThrow('Gift names must be 1 to 160 characters.');
    });

    it('scenario 3: a best friend\'s birthday tomorrow brings a gift reminder, and buying the gift completes it', async () => {
      const c = await carol.createContact(cs.user_id, contact({ full_name: 'Tomorrow Tess', relationship_type: 'close_friend', ...md(1) }));
      const idea = await carol.createGift(cs.user_id, gift(c.id, { name: 'Pottery class' }));
      const prefs = await carol.getPreferences(cs.user_id);
      const candidates = generateReminders([c], [idea], prefs, local);
      expect(candidates.map((x) => x.type)).toEqual(['gift_preparation']);
      expect(candidates[0].body).toBe('Birthday tomorrow. 1 gift idea not yet purchased: Pottery class.');
      const list = await carol.refreshNotifications(cs.user_id);
      expect(list.find((n) => n.contact_id === c.id)).toMatchObject({ completed_at: null, body: candidates[0].body, due_on: local });

      await carol.updateGift(cs.user_id, idea.id, { status: 'purchased' });
      const after = (await carol.listNotifications(cs.user_id)).find((n) => n.contact_id === c.id);
      expect(after?.completed_at).toBeTruthy();
      expect(after?.read_at).toBeTruthy();
    });

    it('gift_preparation() and the app agree on readiness for every upcoming birthday', async () => {
      const ready = await carol.createContact(cs.user_id, contact({ full_name: 'Ready Rae', relationship_type: 'family', ...md(4) }));
      await carol.createGift(cs.user_id, gift(ready.id, { name: 'Seeds', status: 'purchased' }));
      const other = await carol.createContact(cs.user_id, contact({ full_name: 'Other Occasion Oz', relationship_type: 'close_friend', ...md(9) }));
      await carol.createGift(cs.user_id, gift(other.id, { name: 'Scarf', occasion_date: addDays(local, 60) }));
      const colleague = await carol.createContact(cs.user_id, contact({ full_name: 'Colleague Cai', relationship_type: 'colleague', ...md(2) }));
      await carol.createGift(cs.user_id, gift(colleague.id, { name: 'Mug' }));
      await carol.createContact(cs.user_id, contact({ full_name: 'No Gift Rule Nia', relationship_type: 'acquaintance', ...md(3) }));

      const [contacts, gifts, prefs] = await Promise.all([carol.listContacts(cs.user_id), carol.listGifts(cs.user_id), carol.getPreferences(cs.user_id)]);
      const fromApp = giftPreparationList(contacts, gifts, prefs.birthday_schedules, local, 30)
        .map((p) => [p.birthday.contact.id, p.birthday.date, p.birthday.daysUntil, p.state, p.ideas.length, p.ready.length, p.reminderOn, p.hasGiftRule]);
      const { data, error } = await carolClient.rpc('gift_preparation', { p_within_days: 30 });
      expect(error).toBeNull();
      const fromDb = (data as { contact_id: string; birthday: string; days_until: number; state: string; idea_count: number; ready_count: number; gift_reminder_on: string | null; has_gift_rule: boolean }[])
        .map((r) => [r.contact_id, r.birthday, r.days_until, r.state, r.idea_count, r.ready_count, r.gift_reminder_on, r.has_gift_rule]);
      expect(fromDb).toEqual(fromApp);
      const states = Object.fromEntries(fromApp.map((r) => [contacts.find((c) => c.id === r[0])!.full_name, r[3]]));
      expect(states).toMatchObject({ 'Ready Rae': 'ready', 'Other Occasion Oz': 'none', 'Colleague Cai': 'ideas' });
      expect(states['No Gift Rule Nia']).toBeUndefined();
    });

    it('Bob cannot read, change, delete or attach gifts to Carol\'s people', async () => {
      const c = await carol.createContact(cs.user_id, contact({ full_name: 'Secret Sal' }));
      const g = await carol.createGift(cs.user_id, gift(c.id, { name: 'Surprise' }));
      expect((await bob.listGifts(cs.user_id)).length).toBe(0);
      await expect(bob.updateGift(b.user_id, g.id, { name: 'Hacked' })).rejects.toThrow();
      await bob.deleteGift(b.user_id, g.id);
      await expect(bob.createGift(b.user_id, gift(c.id, { name: 'Planted' }))).rejects.toThrow();
      const { data } = await bobClient.rpc('gift_preparation', { p_within_days: 365 });
      expect((data as { user_id: string }[]).filter((r) => r.user_id === cs.user_id)).toEqual([]);
      expect((await carol.listGifts(cs.user_id)).find((x) => x.id === g.id)?.name).toBe('Surprise');
    });
  });

  describe('in-app notifications', () => {
    const tz = 'Pacific/Auckland';
    const dana = newStore();
    let ds: Session;
    const local = todayInTimeZone(tz);
    const md = (days: number) => {
      const { month, day } = parseISODate(addDays(local, days));
      return { birthday_month: month, birthday_day: day };
    };

    beforeAll(async () => {
      const r = await dana.signUp(`dana+${stamp}@example.com`, 'correct-horse-4', 'Dana', tz);
      if (!r.session) throw new Error('Disable email confirmations for the local test stack');
      ds = r.session;
    });

    it('the database creates exactly what the app\'s reminder engine predicts (types, text, keys)', async () => {
      const gift = (contact_id: string, name: string, status: GiftInput['status']): GiftInput =>
        ({ contact_id, name, description: '', estimated_price: null, status, notes: '', occasion_date: null, priority_rating: 3 });
      await dana.createContact(ds.user_id, contact({ full_name: 'Overdue Oli', last_contacted_at: addDays(local, -35) }));
      await dana.createContact(ds.user_id, contact({ full_name: 'Yesterday Yan', last_contacted_at: addDays(local, -31) }));
      await dana.createContact(ds.user_id, contact({ full_name: 'Never Ned' }));
      await dana.createContact(ds.user_id, contact({ full_name: 'Week Wren', relationship_type: 'close_friend', last_contacted_at: local, birth_year: 1990, ...md(7) }));
      await dana.createContact(ds.user_id, contact({ full_name: 'Catch Cleo', relationship_type: 'family', last_contacted_at: local, ...md(4) }));
      const tess = await dana.createContact(ds.user_id, contact({ full_name: 'Tomorrow Tess', relationship_type: 'close_friend', last_contacted_at: local, ...md(1) }));
      for (const n of ['Book', 'Mug', 'Tea']) await dana.createGift(ds.user_id, gift(tess.id, n, 'idea'));
      const fay = await dana.createContact(ds.user_id, contact({ full_name: 'Today Fay', relationship_type: 'friend', last_contacted_at: local, birth_year: 2000, ...md(0) }));
      await dana.createGift(ds.user_id, gift(fay.id, 'Scarf', 'purchased'));
      const gus = await dana.createContact(ds.user_id, contact({ full_name: 'Gift Gus', relationship_type: 'family', last_contacted_at: local, ...md(1) }));
      await dana.createGift(ds.user_id, gift(gus.id, 'Kite', 'purchased'));
      await dana.createGift(ds.user_id, gift(gus.id, 'Card', 'purchased'));

      const [contacts, gifts, prefs] = await Promise.all([dana.listContacts(ds.user_id), dana.listGifts(ds.user_id), dana.getPreferences(ds.user_id)]);
      const pick = (x: { type: string; dedupe_key: string; title: string; body: string }) => [x.dedupe_key, x.type, x.title, x.body];
      const expected = generateReminders(contacts, gifts, prefs, local).map(pick).sort();
      const fromDb = (await dana.refreshNotifications(ds.user_id)).map(pick).sort();
      expect(expected).toHaveLength(7);
      expect(fromDb).toEqual(expected);
      expect(await dana.refreshNotifications(ds.user_id)).toHaveLength(7); // no duplicates
    });

    it('stale check-in reminders complete themselves when the last-contact date changes', async () => {
      const oli = (await dana.listContacts(ds.user_id)).find((c) => c.full_name === 'Overdue Oli')!;
      await dana.updateContact(ds.user_id, oli.id, { last_contacted_at: local });
      const n = (await dana.refreshNotifications(ds.user_id)).find((x) => x.contact_id === oli.id)!;
      expect(n.completed_at).toBeTruthy();
      expect(n.read_at).toBeTruthy();
    });

    it('in-app off keeps new reminders out of the list (they are kept for email only)', async () => {
      await dana.updatePreferences(ds.user_id, { in_app_enabled: false } as Partial<ReminderPreferences>);
      await dana.createContact(ds.user_id, contact({ full_name: 'Hidden Hal', last_contacted_at: addDays(local, -50) }));
      const list = await dana.refreshNotifications(ds.user_id);
      expect(list.some((x) => x.title.includes('Hidden'))).toBe(false);
      await dana.updatePreferences(ds.user_id, { in_app_enabled: true } as Partial<ReminderPreferences>);
    });
  });
});

