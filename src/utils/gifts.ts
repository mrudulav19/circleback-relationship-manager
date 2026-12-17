import type { BirthdayRule, Contact, GiftIdea, GiftInput, GiftStatus, ISODate } from '@/types';
import { GIFT_STATUSES } from '@/types';
import { birthdayInYear, getUpcomingBirthday, type UpcomingBirthday } from './birthdays';
import { addDays, parseISODate } from './dates';

/**
 * Gift planner rules: validation, status dates, which gifts count for a birthday,
 * gift preparation and history. Pure functions shared by the gift form, both data
 * stores, the reminder engine and the tests. They mirror the database
 * (supabase/migrations/20261217400000_gift_planner.sql: normalize_gift,
 * gift_ideas constraints and gift_preparation()).
 */

export const GIFT_LIMITS = {
  nameMax: 160,
  descriptionMax: 2000,
  notesMax: 2000,
  priceMax: 1_000_000,
  minDate: '1900-01-01',
  maxOccasion: '2999-12-31',
} as const;

/** Next step for the quick "advance" button. */
export const NEXT_GIFT_STATUS: Partial<Record<GiftStatus, GiftStatus>> = { idea: 'planned', planned: 'purchased', purchased: 'given' };

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const isISODate = (v: string) => ISO_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

export const isOpenGift = (g: Pick<GiftIdea, 'status'>) => g.status === 'idea' || g.status === 'planned';
export const isReadyGift = (g: Pick<GiftIdea, 'status'>) => g.status === 'purchased' || g.status === 'given';

export type GiftErrors = Partial<Record<keyof GiftInput, string>>;

/** Trims text, collapses spaces in the name, rounds the price to cents, turns blank dates into null. */
export function normalizeGiftPatch<T extends Partial<GiftInput>>(patch: T): T {
  const out = { ...patch };
  if (patch.name !== undefined) out.name = patch.name.replace(/\s+/g, ' ').trim();
  if (patch.description !== undefined) out.description = (patch.description ?? '').trim();
  if (patch.notes !== undefined) out.notes = (patch.notes ?? '').trim();
  if (patch.estimated_price !== undefined && patch.estimated_price !== null) {
    out.estimated_price = Math.round(patch.estimated_price * 100) / 100;
  }
  for (const k of ['occasion_date', 'purchased_on', 'given_on'] as const) {
    if (patch[k] !== undefined) out[k] = patch[k] || null;
  }
  return out;
}

/**
 * Field errors for a gift (empty object = valid). `today` is the user's local date;
 * purchase and gift dates may not be later than it.
 */
export function validateGift(input: GiftInput, today: ISODate): GiftErrors {
  const e: GiftErrors = {};
  if (!input.contact_id) e.contact_id = 'Choose who the gift is for.';
  if (!GIFT_STATUSES.includes(input.status)) e.status = 'Choose a status.';
  const name = input.name.trim();
  if (!name) e.name = 'Give the gift a name.';
  else if (name.length > GIFT_LIMITS.nameMax) e.name = `Keep the name under ${GIFT_LIMITS.nameMax} characters.`;
  if ((input.description ?? '').length > GIFT_LIMITS.descriptionMax) e.description = `Description is limited to ${GIFT_LIMITS.descriptionMax.toLocaleString('en-US')} characters.`;
  if ((input.notes ?? '').length > GIFT_LIMITS.notesMax) e.notes = `Notes are limited to ${GIFT_LIMITS.notesMax.toLocaleString('en-US')} characters.`;

  const p = input.estimated_price;
  if (p !== null && (typeof p !== 'number' || !Number.isFinite(p) || p < 0)) e.estimated_price = 'Price must be zero or more.';
  else if (p !== null && p > GIFT_LIMITS.priceMax) e.estimated_price = `Price must be at most ${GIFT_LIMITS.priceMax.toLocaleString('en-US')}.`;

  const occ = input.occasion_date;
  if (occ && (!isISODate(occ) || occ < GIFT_LIMITS.minDate || occ > GIFT_LIMITS.maxOccasion)) e.occasion_date = 'Enter a valid occasion date.';

  for (const k of ['purchased_on', 'given_on'] as const) {
    const d = input[k];
    if (!d) continue;
    if (!isISODate(d) || d < GIFT_LIMITS.minDate) e[k] = 'Enter a valid date.';
    else if (d > today) e[k] = 'The date cannot be in the future.';
  }
  if (input.status === 'given' && input.purchased_on && input.given_on && input.purchased_on > input.given_on && !e.purchased_on) {
    e.purchased_on = 'A gift cannot be given before it was bought.';
  }
  return e;
}

/**
 * Status dates, exactly as the database trigger sets them:
 * idea/planned have none; purchased gets purchased_on (default today) and no given_on;
 * given gets given_on (default today) and purchased_on no later than it.
 */
export function applyStatusDates<T extends Pick<GiftIdea, 'status'> & Partial<Pick<GiftIdea, 'purchased_on' | 'given_on'>>>(
  gift: T,
  today: ISODate,
): T & Pick<GiftIdea, 'purchased_on' | 'given_on'> {
  const out = { ...gift, purchased_on: gift.purchased_on ?? null, given_on: gift.given_on ?? null };
  switch (gift.status) {
    case 'idea':
    case 'planned':
      out.purchased_on = null;
      out.given_on = null;
      break;
    case 'purchased':
      out.given_on = null;
      out.purchased_on ??= today;
      break;
    case 'given':
      out.given_on ??= today;
      out.purchased_on = out.purchased_on && out.purchased_on < out.given_on ? out.purchased_on : out.given_on;
      break;
  }
  return out;
}

/** The observance of this birthday one year earlier (29 Feb aware). */
export function previousBirthday(contact: Pick<Contact, 'birthday_month' | 'birthday_day'>, birthday: ISODate): ISODate {
  return birthdayInYear(contact.birthday_month!, contact.birthday_day!, parseISODate(birthday).year - 1);
}

/**
 * Does this gift count for the contact's birthday on `birthday`?
 * Yes when its occasion is that birthday, or it has no occasion and is still open
 * (idea, planned, purchased) or was given since the previous birthday.
 */
export function giftCountsForBirthday(gift: GiftIdea, birthday: ISODate, previous: ISODate): boolean {
  if (gift.occasion_date) return gift.occasion_date === birthday;
  if (gift.status !== 'given') return true;
  return !!gift.given_on && gift.given_on > previous && gift.given_on <= birthday;
}

export type GiftPrepState = 'ready' | 'ideas' | 'none';

export interface GiftPrep {
  birthday: UpcomingBirthday;
  /** Ideas and plans that count for this birthday. */
  ideas: GiftIdea[];
  /** Purchased or given gifts for this birthday. */
  ready: GiftIdea[];
  state: GiftPrepState;
  /** The schedule has a "gift preparation" reminder for this relationship type. */
  hasGiftRule: boolean;
  /** Date of the next gift preparation reminder (today or later), if any. */
  reminderOn: ISODate | null;
}

const byAdded = (a: GiftIdea, b: GiftIdea) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

/** Gift readiness for a contact's next birthday, or null when no birthday is saved. */
export function giftPreparation(contact: Contact, gifts: GiftIdea[], rules: BirthdayRule[], today: ISODate): GiftPrep | null {
  const birthday = getUpcomingBirthday(contact, today);
  if (!birthday) return null;
  const prev = previousBirthday(contact, birthday.date);
  const counted = gifts.filter((g) => g.contact_id === contact.id && giftCountsForBirthday(g, birthday.date, prev)).sort(byAdded);
  const ideas = counted.filter(isOpenGift);
  const ready = counted.filter(isReadyGift);
  const giftRules = rules.filter((r) => r.kind === 'gift_preparation');
  const reminderOn =
    giftRules
      .map((r) => addDays(birthday.date, -r.days_before))
      .filter((d) => d >= today)
      .sort()[0] ?? null;
  return {
    birthday,
    ideas,
    ready,
    state: ready.length ? 'ready' : ideas.length ? 'ideas' : 'none',
    hasGiftRule: giftRules.length > 0,
    reminderOn,
  };
}

/**
 * Birthdays within `withinDays` that need a gift: the schedule has a gift preparation
 * reminder, or a gift counts for that birthday. Soonest first. Mirrors gift_preparation().
 */
export function giftPreparationList(
  contacts: Contact[],
  gifts: GiftIdea[],
  schedules: Partial<Record<Contact['relationship_type'], BirthdayRule[]>>,
  today: ISODate,
  withinDays = 30,
): GiftPrep[] {
  return contacts
    .map((c) => giftPreparation(c, gifts, schedules[c.relationship_type] ?? [], today))
    .filter((p): p is GiftPrep => !!p && p.birthday.daysUntil <= withinDays && (p.hasGiftRule || p.ideas.length > 0 || p.ready.length > 0))
    .sort((a, b) => a.birthday.daysUntil - b.birthday.daysUntil || a.birthday.contact.full_name.localeCompare(b.birthday.contact.full_name));
}

/** Given gifts, most recent first. */
export function giftHistory(gifts: GiftIdea[]): GiftIdea[] {
  return gifts
    .filter((g) => g.status === 'given')
    .sort((a, b) => (b.given_on ?? '').localeCompare(a.given_on ?? '') || b.updated_at.localeCompare(a.updated_at));
}

/** Sum of estimated prices (unknown prices count as 0). */
export const sumPrices = (gifts: GiftIdea[]) => gifts.reduce((s, g) => s + (g.estimated_price ?? 0), 0);

/** Case-insensitive search over gift name, description, notes and the person's name. */
export function searchGifts(gifts: GiftIdea[], query: string, contactName: (id: string) => string | undefined): GiftIdea[] {
  const q = query.trim().toLowerCase();
  if (!q) return gifts;
  return gifts.filter((g) =>
    [g.name, g.description, g.notes, contactName(g.contact_id) ?? ''].some((t) => t.toLowerCase().includes(q)),
  );
}

/** "3 gift ideas", "1 gift idea" */
export const countLabel = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Short list of names: "A", "A and B", "A, B and 2 more". */
export function nameList(gifts: Pick<GiftIdea, 'name'>[], max = 2): string {
  const names = gifts.map((g) => g.name);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= max) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}
