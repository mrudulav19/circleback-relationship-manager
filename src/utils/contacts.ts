import type { CheckInStatus, ClosenessLevel, Contact, ContactInput, ISODate, RelationshipType } from '@/types';
import { CLOSENESS_LEVELS, RELATIONSHIP_TYPES } from '@/types';
import type { CheckInInfo } from './checkins';
import { getUpcomingBirthday } from './birthdays';
import { isLeapYear, isValidMonthDay, parseISODate } from './dates';
import { toE164 } from './phone';

/**
 * People Directory rules: validation, normalisation, search, filtering and sorting.
 * Pure functions, shared by the contact form, both data stores and the tests.
 * The limits mirror the CHECK constraints in supabase/migrations, so a value the
 * form accepts is never rejected by the database.
 */

export const CONTACT_LIMITS = {
  nameMax: 120,
  emailMax: 254,
  phoneMax: 40,
  notesMax: 5000,
  interestsMax: 20,
  interestMax: 40,
  intervalMin: 1,
  intervalMax: 730,
  birthYearMin: 1900,
} as const;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const PHONE_ERRORS = {
  required: 'Add a phone number',
  invalid: 'Enter a valid phone number with its country code, like +91 98765 43210',
} as const;

export type ContactErrors = Partial<Record<keyof ContactInput, string>>;

/** Trims, drops blanks and case-insensitive duplicates, keeps the first spelling. */
export function normalizeInterests(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = raw.replace(/\s+/g, ' ').trim();
    const k = v.toLowerCase();
    if (!v || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

/** Splits pasted text such as "pottery, jazz; hiking" into interests. */
export function splitInterests(text: string): string[] {
  return text.split(/[,;\n]/);
}

/** Collapses internal whitespace and trims a contact's free-text fields; lower-cases the email. */
export function normalizeContactInput(input: ContactInput): ContactInput {
  return { ...input, ...normalizeContactPatch(input) };
}

/** Normalises only the fields present in a partial update. */
export function normalizeContactPatch(patch: Partial<ContactInput>): Partial<ContactInput> {
  const out: Partial<ContactInput> = { ...patch };
  if (patch.full_name !== undefined) out.full_name = patch.full_name.replace(/\s+/g, ' ').trim();
  if (patch.email !== undefined) out.email = patch.email?.trim().toLowerCase() || null;
  if (patch.phone !== undefined) {
    // Valid international numbers are stored in E.164; anything else is kept (trimmed) so validation can explain it.
    const p = patch.phone?.replace(/\s+/g, ' ').trim() || null;
    out.phone = p && (toE164(p) ?? p);
  }
  if (patch.interests !== undefined) out.interests = normalizeInterests(patch.interests);
  if (patch.notes !== undefined) out.notes = patch.notes.trim();
  return out;
}

/**
 * Returns field errors for a contact; an empty object means it is valid.
 *
 * The phone number is required and must be a valid international number in E.164
 * (normalizeContactPatch converts typed numbers). `previous` is the saved contact when
 * updating: a number saved before phone numbers became required is left alone until it is
 * changed, exactly like the contacts_phone_rules trigger. The contact form never passes
 * `previous`, so editing a person always asks for a valid number.
 */
export function validateContact(input: ContactInput, today: ISODate, previous?: Pick<Contact, 'phone'>): ContactErrors {
  const e: ContactErrors = {};
  const L = CONTACT_LIMITS;
  const currentYear = parseISODate(today).year;

  if (!input.full_name.trim()) e.full_name = 'Name is required';
  else if (input.full_name.trim().length > L.nameMax) e.full_name = `Keep it under ${L.nameMax} characters`;

  if (!RELATIONSHIP_TYPES.includes(input.relationship_type)) e.relationship_type = 'Choose a relationship';
  if (!CLOSENESS_LEVELS.includes(input.closeness_level)) e.closeness_level = 'Choose 1 to 5 hearts';

  if (input.email) {
    if (input.email.length > L.emailMax || !EMAIL_RE.test(input.email.trim())) e.email = 'Enter a valid email, like name@example.com';
  }
  const phoneUnchanged = previous !== undefined && (input.phone ?? null) === (previous.phone ?? null);
  if (!phoneUnchanged) {
    const p = input.phone?.trim() ?? '';
    if (!p) e.phone = PHONE_ERRORS.required;
    else if (p.length > L.phoneMax) e.phone = `Keep it under ${L.phoneMax} characters`;
    else if (toE164(p) !== p) e.phone = PHONE_ERRORS.invalid;
  }

  const { birthday_month: m, birthday_day: d, birth_year: y } = input;
  if ((m === null) !== (d === null)) e.birthday_day = 'Choose both month and day';
  else if (m !== null && d !== null && !isValidMonthDay(m, d)) e.birthday_day = 'That date does not exist';
  if (y !== null) {
    if (m === null) e.birth_year = 'Add the month and day first';
    else if (!Number.isInteger(y) || y < L.birthYearMin || y > currentYear) e.birth_year = `Use a year between ${L.birthYearMin} and ${currentYear}`;
    else if (m === 2 && d === 29 && !isLeapYear(y)) e.birth_year = `${y} was not a leap year`;
    else if (m !== null && d !== null && `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` > today)
      e.birth_year = 'That birthday is in the future';
  }

  if (input.last_contacted_at) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.last_contacted_at)) e.last_contacted_at = 'Enter a valid date';
    else if (input.last_contacted_at > today) e.last_contacted_at = 'Cannot be in the future';
  }

  const iv = input.checkin_interval_days;
  if (!Number.isInteger(iv) || iv < L.intervalMin || iv > L.intervalMax) e.checkin_interval_days = `Between ${L.intervalMin} and ${L.intervalMax} days`;

  if (input.interests.length > L.interestsMax) e.interests = `Up to ${L.interestsMax} interests`;
  else if (input.interests.some((t) => t.trim().length > L.interestMax)) e.interests = `Each interest must be under ${L.interestMax} characters`;

  if (input.notes.length > L.notesMax) e.notes = `Notes are limited to ${L.notesMax.toLocaleString()} characters`;
  return e;
}

/** Throws a readable error if the contact is invalid. Used by the stores as a last line of defence. */
export function assertValidContact(input: ContactInput, today: ISODate, previous?: Pick<Contact, 'phone'>): void {
  const errors = validateContact(input, today, previous);
  const first = Object.values(errors)[0];
  if (first) throw new Error(first);
}

/** Other contacts whose name matches ignoring case, spacing and accents: shown as a gentle warning. */
export function findPossibleDuplicates(name: string, contacts: Contact[], excludeId?: string): Contact[] {
  const key = nameKey(name);
  if (!key) return [];
  return contacts.filter((c) => c.id !== excludeId && nameKey(c.full_name) === key);
}

function nameKey(name: string): string {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// ── Search, filter and sort

export type BirthdayFilter = '' | 'this_month' | 'next_30' | 'missing';
export type ContactSort = 'attention' | 'name' | 'closeness' | 'recent' | 'birthday' | 'added';

export interface ContactFilters {
  q: string;
  relationship: RelationshipType | '';
  status: CheckInStatus | '';
  closeness: ClosenessLevel | 0; // minimum hearts, 0 = any
  birthday: BirthdayFilter;
  interest: string;
  sort: ContactSort;
}

export const EMPTY_FILTERS: ContactFilters = { q: '', relationship: '', status: '', closeness: 0, birthday: '', interest: '', sort: 'attention' };

export interface DirectoryItem {
  contact: Contact;
  checkIn: CheckInInfo;
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Every word in the query must match somewhere: name, email, phone (digits), interests or notes. */
export function matchesQuery(c: Contact, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([c.full_name, c.email ?? '', c.phone ?? '', c.notes, ...c.interests].join(' \u0000 '));
  const phoneDigits = (c.phone ?? '').replace(/\D/g, '');
  return words.every((w) => {
    if (hay.includes(w)) return true;
    const wd = w.replace(/\D/g, '');
    return wd.length >= 3 && wd.length === w.replace(/[\s+().\-/]/g, '').length && phoneDigits.includes(wd);
  });
}

export function filterContacts(items: DirectoryItem[], f: ContactFilters, today: ISODate): DirectoryItem[] {
  const interest = f.interest.trim().toLowerCase();
  const month = parseISODate(today).month;
  const list = items.filter(({ contact: c, checkIn }) => {
    if (f.relationship && c.relationship_type !== f.relationship) return false;
    if (f.status && checkIn.status !== f.status) return false;
    if (f.closeness && c.closeness_level < f.closeness) return false;
    if (interest && !c.interests.some((t) => t.toLowerCase() === interest)) return false;
    if (f.birthday === 'missing' && c.birthday_month !== null) return false;
    if (f.birthday === 'this_month' && c.birthday_month !== month) return false;
    if (f.birthday === 'next_30') {
      const b = getUpcomingBirthday(c, today);
      if (!b || b.daysUntil > 30) return false;
    }
    return matchesQuery(c, f.q);
  });
  return sortContacts(list, f.sort, today);
}

export function sortContacts(items: DirectoryItem[], sort: ContactSort, today: ISODate): DirectoryItem[] {
  const byName = (a: DirectoryItem, b: DirectoryItem) => a.contact.full_name.localeCompare(b.contact.full_name);
  const bdays = new Map(items.map((i) => [i.contact.id, getUpcomingBirthday(i.contact, today)?.daysUntil ?? Infinity]));
  const cmp: Record<ContactSort, (a: DirectoryItem, b: DirectoryItem) => number> = {
    attention: (a, b) => a.checkIn.daysUntil - b.checkIn.daysUntil || byName(a, b),
    name: byName,
    closeness: (a, b) => b.contact.closeness_level - a.contact.closeness_level || byName(a, b),
    recent: (a, b) => (b.contact.last_contacted_at ?? '').localeCompare(a.contact.last_contacted_at ?? '') || byName(a, b),
    birthday: (a, b) => bdays.get(a.contact.id)! - bdays.get(b.contact.id)! || byName(a, b),
    added: (a, b) => b.contact.created_at.localeCompare(a.contact.created_at) || byName(a, b),
  };
  return [...items].sort(cmp[sort] ?? cmp.attention);
}

/** All interests across contacts with how many people share each, most common first. */
export function interestCounts(contacts: Contact[]): { name: string; count: number }[] {
  const m = new Map<string, { name: string; count: number }>();
  for (const c of contacts) for (const t of c.interests) {
    const k = t.toLowerCase();
    const cur = m.get(k);
    if (cur) cur.count++;
    else m.set(k, { name: t, count: 1 });
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Parses filters from the URL so a filtered view can be bookmarked or shared. */
export function filtersFromParams(p: URLSearchParams): ContactFilters {
  const pick = <T extends string>(v: string | null, allowed: readonly T[], dflt: T): T => (v && allowed.includes(v as T) ? (v as T) : dflt);
  const closeness = Number(p.get('min') ?? 0);
  return {
    q: p.get('q') ?? '',
    relationship: pick(p.get('rel'), RELATIONSHIP_TYPES, '' as RelationshipType | '') as RelationshipType | '',
    status: pick(p.get('status'), ['on_track', 'due_soon', 'overdue'] as const, '' as never) as CheckInStatus | '',
    closeness: (CLOSENESS_LEVELS as readonly number[]).includes(closeness) ? (closeness as ClosenessLevel) : 0,
    birthday: pick(p.get('bday'), ['this_month', 'next_30', 'missing'] as const, '' as never) as BirthdayFilter,
    interest: p.get('interest') ?? '',
    sort: pick(p.get('sort'), ['attention', 'name', 'closeness', 'recent', 'birthday', 'added'] as const, 'attention'),
  };
}

export const FILTER_PARAM: Record<Exclude<keyof ContactFilters, never>, string> = {
  q: 'q', relationship: 'rel', status: 'status', closeness: 'min', birthday: 'bday', interest: 'interest', sort: 'sort',
};

export function activeFilterCount(f: ContactFilters): number {
  return [f.q.trim(), f.relationship, f.status, f.closeness, f.birthday, f.interest].filter(Boolean).length;
}
