import { describe, expect, it } from 'vitest';
import type { Contact, ContactInput } from '@/types';
import { getCheckInInfo } from './checkins';
import {
  activeFilterCount, EMPTY_FILTERS, filterContacts, filtersFromParams, findPossibleDuplicates, interestCounts,
  matchesQuery, normalizeContactInput, normalizeContactPatch, normalizeInterests, PHONE_ERRORS, validateContact, type ContactFilters,
} from './contacts';

const TODAY = '2026-03-10';

const input = (over: Partial<ContactInput> = {}): ContactInput => ({
  full_name: 'Ava Thompson', relationship_type: 'friend', closeness_level: 3, email: null, phone: '+919876543210',
  birthday_month: null, birthday_day: null, birth_year: null, last_contacted_at: null, checkin_interval_days: 30,
  interests: [], notes: '', ...over,
});

let n = 0;
const contact = (over: Partial<Contact> = {}): Contact => ({
  ...input(), id: `c${++n}`, user_id: 'u1', created_at: `2026-01-0${(n % 9) + 1}T00:00:00Z`, updated_at: '', ...over,
});
const item = (c: Contact) => ({ contact: c, checkIn: getCheckInInfo(c, TODAY) });
const f = (over: Partial<ContactFilters> = {}): ContactFilters => ({ ...EMPTY_FILTERS, ...over });
const names = (xs: { contact: Contact }[]) => xs.map((x) => x.contact.full_name);

describe('validateContact', () => {
  it('accepts a minimal contact', () => {
    expect(validateContact(input(), TODAY)).toEqual({});
  });

  it('requires a name and limits its length', () => {
    expect(validateContact(input({ full_name: '   ' }), TODAY).full_name).toBe('Name is required');
    expect(validateContact(input({ full_name: 'x'.repeat(121) }), TODAY).full_name).toMatch(/120/);
  });

  it('checks email and phone formats', () => {
    expect(validateContact(input({ email: 'not-an-email' }), TODAY).email).toBeTruthy();
    expect(validateContact(input({ email: 'ava@example.com' }), TODAY).email).toBeUndefined();
    expect(validateContact(input({ phone: '+12015550123' }), TODAY).phone).toBeUndefined();
    expect(validateContact(input({ phone: 'call me' }), TODAY).phone).toBe(PHONE_ERRORS.invalid);
    expect(validateContact(input({ phone: '12' }), TODAY).phone).toBe(PHONE_ERRORS.invalid);
  });

  it('requires a phone number in E.164 (scenario: a contact cannot be saved without one)', () => {
    expect(validateContact(input({ phone: null }), TODAY).phone).toBe(PHONE_ERRORS.required);
    expect(validateContact(input({ phone: '   ' }), TODAY).phone).toBe(PHONE_ERRORS.required);
    // Formatted numbers are converted by normalizeContactInput before validation.
    expect(validateContact(normalizeContactInput(input({ phone: '+1 (201) 555-0123' })), TODAY)).toEqual({});
    expect(validateContact(normalizeContactInput(input({ phone: '+91 98765 43210' })), TODAY)).toEqual({});
    // A national number without its country code is not enough on its own.
    expect(validateContact(normalizeContactInput(input({ phone: '98765 43210' })), TODAY).phone).toBe(PHONE_ERRORS.invalid);
    // Right length, impossible number (no US area code starts with 0).
    expect(validateContact(input({ phone: '+10015550123' }), TODAY).phone).toBe(PHONE_ERRORS.invalid);
  });

  it('leaves a number saved before phone numbers were required alone until it is changed', () => {
    expect(validateContact(input({ phone: null }), TODAY, { phone: null })).toEqual({});
    expect(validateContact(input({ phone: '+1 555 0100' }), TODAY, { phone: '+1 555 0100' })).toEqual({});
    expect(validateContact(input({ phone: null }), TODAY, { phone: '+12015550123' }).phone).toBe(PHONE_ERRORS.required);
    expect(validateContact(input({ phone: '+1 555 0101' }), TODAY, { phone: '+1 555 0100' }).phone).toBe(PHONE_ERRORS.invalid);
  });

  it('needs both birthday parts and a real date', () => {
    expect(validateContact(input({ birthday_month: 4 }), TODAY).birthday_day).toBe('Choose both month and day');
    expect(validateContact(input({ birthday_month: 4, birthday_day: 31 }), TODAY).birthday_day).toBe('That date does not exist');
    expect(validateContact(input({ birthday_month: 2, birthday_day: 29 }), TODAY)).toEqual({});
  });

  it('supports an unknown birth year and validates a known one', () => {
    expect(validateContact(input({ birthday_month: 6, birthday_day: 1, birth_year: null }), TODAY)).toEqual({});
    expect(validateContact(input({ birth_year: 1990 }), TODAY).birth_year).toBe('Add the month and day first');
    expect(validateContact(input({ birthday_month: 6, birthday_day: 1, birth_year: 1899 }), TODAY).birth_year).toMatch(/1900/);
    expect(validateContact(input({ birthday_month: 2, birthday_day: 29, birth_year: 1991 }), TODAY).birth_year).toBe('1991 was not a leap year');
    expect(validateContact(input({ birthday_month: 2, birthday_day: 29, birth_year: 1992 }), TODAY)).toEqual({});
    expect(validateContact(input({ birthday_month: 12, birthday_day: 1, birth_year: 2026 }), TODAY).birth_year).toMatch(/future/);
  });

  it('rejects a future last-contact date and out-of-range intervals', () => {
    expect(validateContact(input({ last_contacted_at: '2026-03-11' }), TODAY).last_contacted_at).toBeTruthy();
    expect(validateContact(input({ last_contacted_at: TODAY }), TODAY)).toEqual({});
    expect(validateContact(input({ checkin_interval_days: 0 }), TODAY).checkin_interval_days).toBeTruthy();
    expect(validateContact(input({ checkin_interval_days: 731 }), TODAY).checkin_interval_days).toBeTruthy();
    expect(validateContact(input({ checkin_interval_days: Number.NaN }), TODAY).checkin_interval_days).toBeTruthy();
    expect(validateContact(input({ checkin_interval_days: 14.5 }), TODAY).checkin_interval_days).toBeTruthy();
  });

  it('limits interests and notes', () => {
    const many = Array.from({ length: 21 }, (_, i) => `t${i}`);
    expect(validateContact(input({ interests: many }), TODAY).interests).toMatch(/20/);
    expect(validateContact(input({ interests: ['x'.repeat(41)] }), TODAY).interests).toMatch(/40/);
    expect(validateContact(input({ notes: 'x'.repeat(5001) }), TODAY).notes).toBeTruthy();
  });
});

describe('normalisation', () => {
  it('trims, collapses whitespace and lower-cases email', () => {
    const out = normalizeContactInput(input({ full_name: '  Ava   Thompson ', email: ' Ava@Example.COM ', phone: '  ', notes: ' hi \n' }));
    expect(out.full_name).toBe('Ava Thompson');
    expect(out.email).toBe('ava@example.com');
    expect(out.phone).toBeNull();
    expect(normalizeContactInput(input({ phone: ' +44 (20) 7946-0958 ' })).phone).toBe('+442079460958');
    expect(normalizeContactInput(input({ phone: '0091 98765 43210' })).phone).toBe('+919876543210');
    expect(normalizeContactInput(input({ phone: 'call  me' })).phone).toBe('call me');
    expect(out.notes).toBe('hi');
  });

  it('removes blank and duplicate interests, keeping the first spelling', () => {
    expect(normalizeInterests([' Jazz', 'jazz ', '', 'Trail  running', 'JAZZ'])).toEqual(['Jazz', 'Trail running']);
  });

  it('patches only the fields given', () => {
    expect(normalizeContactPatch({ email: '' })).toEqual({ email: null });
    expect(normalizeContactPatch({ closeness_level: 4 })).toEqual({ closeness_level: 4 });
  });
});

describe('findPossibleDuplicates', () => {
  const people = [contact({ id: 'a', full_name: 'José Álvarez' }), contact({ id: 'b', full_name: 'Maya Lin' })];
  it('matches names ignoring case, spacing and accents', () => {
    expect(findPossibleDuplicates('  jose   alvarez ', people).map((c) => c.id)).toEqual(['a']);
    expect(findPossibleDuplicates('Maya', people)).toEqual([]);
  });
  it('ignores the contact being edited', () => {
    expect(findPossibleDuplicates('Maya Lin', people, 'b')).toEqual([]);
  });
});

describe('search and filters', () => {
  const maya = contact({ full_name: 'Maya Lin', relationship_type: 'close_friend', closeness_level: 5, interests: ['Pottery', 'Jazz'], phone: '+1 (555) 010-2030', birthday_month: 3, birthday_day: 15, last_contacted_at: '2026-02-01', checkin_interval_days: 14 });
  const omar = contact({ full_name: 'Omar Haddad', relationship_type: 'colleague', closeness_level: 2, email: 'omar@work.example', notes: 'Loves cricket', last_contacted_at: '2026-03-01', checkin_interval_days: 60 });
  const zoe = contact({ full_name: 'Zoë Brooks', relationship_type: 'family', closeness_level: 4, interests: ['jazz'], birthday_month: 11, birthday_day: 2, last_contacted_at: null });
  const all = [maya, omar, zoe].map(item);

  it('searches name, email, notes, interests and phone digits, accent-insensitively', () => {
    expect(matchesQuery(maya, 'pottery')).toBe(true);
    expect(matchesQuery(omar, 'cricket')).toBe(true);
    expect(matchesQuery(omar, 'work.example')).toBe(true);
    expect(matchesQuery(zoe, 'zoe')).toBe(true);
    expect(matchesQuery(maya, '5550102030')).toBe(true);
    expect(matchesQuery(maya, '010-2030')).toBe(true);
    expect(matchesQuery(maya, 'maya jazz')).toBe(true);
    expect(matchesQuery(maya, 'maya cricket')).toBe(false);
  });

  it('filters by relationship, status, closeness, interest and birthday', () => {
    expect(names(filterContacts(all, f({ relationship: 'colleague' }), TODAY))).toEqual(['Omar Haddad']);
    expect(names(filterContacts(all, f({ status: 'overdue', sort: 'name' }), TODAY))).toEqual(['Maya Lin']);
    expect(names(filterContacts(all, f({ closeness: 4, sort: 'name' }), TODAY))).toEqual(['Maya Lin', 'Zoë Brooks']);
    expect(names(filterContacts(all, f({ interest: 'JAZZ', sort: 'name' }), TODAY))).toEqual(['Maya Lin', 'Zoë Brooks']);
    expect(names(filterContacts(all, f({ birthday: 'this_month' }), TODAY))).toEqual(['Maya Lin']);
    expect(names(filterContacts(all, f({ birthday: 'next_30' }), TODAY))).toEqual(['Maya Lin']);
    expect(names(filterContacts(all, f({ birthday: 'missing' }), TODAY))).toEqual(['Omar Haddad']);
  });

  it('sorts', () => {
    expect(names(filterContacts(all, f({ sort: 'name' }), TODAY))).toEqual(['Maya Lin', 'Omar Haddad', 'Zoë Brooks']);
    expect(names(filterContacts(all, f({ sort: 'closeness' }), TODAY))).toEqual(['Maya Lin', 'Zoë Brooks', 'Omar Haddad']);
    expect(names(filterContacts(all, f({ sort: 'birthday' }), TODAY))).toEqual(['Maya Lin', 'Zoë Brooks', 'Omar Haddad']);
    expect(names(filterContacts(all, f({ sort: 'recent' }), TODAY))[0]).toBe('Omar Haddad');
    // Needs attention: most overdue first (Maya is 23 days past her 14-day rhythm).
    expect(names(filterContacts(all, f(), TODAY))[0]).toBe('Maya Lin');
  });

  it('reads filters from the URL and ignores bad values', () => {
    const parsed = filtersFromParams(new URLSearchParams('rel=family&status=overdue&min=4&bday=next_30&sort=name&q=jo'));
    expect(parsed).toEqual({ ...EMPTY_FILTERS, relationship: 'family', status: 'overdue', closeness: 4, birthday: 'next_30', sort: 'name', q: 'jo' });
    expect(filtersFromParams(new URLSearchParams('rel=boss&status=meh&min=9&sort=random'))).toEqual(EMPTY_FILTERS);
    expect(activeFilterCount(parsed)).toBe(5);
  });

  it('counts interests across contacts', () => {
    expect(interestCounts([maya, omar, zoe])[0]).toEqual({ name: 'Jazz', count: 2 });
  });
});
