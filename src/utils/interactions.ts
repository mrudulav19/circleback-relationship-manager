import type { Interaction, InteractionInput, InteractionType, ISODate } from '@/types';
import { INTERACTION_TYPES } from '@/types';
import { addDays } from './dates';

/**
 * Interaction history rules: validation, filtering, grouping and summaries.
 * Validation limits match the database (supabase/migrations/*relationship_tracking.sql).
 */

export const INTERACTION_LIMITS = { notes: 5000, minDate: '1900-01-01' } as const;

export type InteractionErrors = Partial<Record<'contact_id' | 'type' | 'occurred_on' | 'notes', string>>;

/** `today` is the user's calendar date; returns an empty object when valid. */
export function validateInteraction(input: InteractionInput, today: ISODate): InteractionErrors {
  const e: InteractionErrors = {};
  if (!input.contact_id) e.contact_id = 'Choose who you connected with.';
  if (!INTERACTION_TYPES.includes(input.type)) e.type = 'Choose how you connected.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.occurred_on ?? '')) e.occurred_on = 'Choose a date.';
  else if (input.occurred_on > today) e.occurred_on = 'The date cannot be in the future.';
  else if (input.occurred_on < INTERACTION_LIMITS.minDate) e.occurred_on = 'The date must be in 1900 or later.';
  if ((input.notes ?? '').trim().length > INTERACTION_LIMITS.notes) e.notes = `Notes are limited to ${INTERACTION_LIMITS.notes.toLocaleString('en-US')} characters.`;
  return e;
}

export function normalizeInteractionInput<T extends Partial<InteractionInput>>(input: T): T {
  return input.notes === undefined ? input : { ...input, notes: input.notes.trim() };
}

/** Newest first; same-day entries by when they were logged. */
export function sortInteractions(items: Interaction[]): Interaction[] {
  return [...items].sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at));
}

export type HistoryPeriod = '' | '30' | '90' | '365';

export interface InteractionFilters {
  q: string;
  contactId: string;
  type: InteractionType | '';
  period: HistoryPeriod;
}

export const EMPTY_INTERACTION_FILTERS: InteractionFilters = { q: '', contactId: '', type: '', period: '' };

/** `nameOf` lets the text search match the person's name as well as the notes. */
export function filterInteractions(
  items: Interaction[], f: InteractionFilters, today: ISODate, nameOf: (contactId: string) => string = () => '',
): Interaction[] {
  const q = f.q.trim().toLowerCase();
  const since = f.period ? addDays(today, -Number(f.period)) : null;
  return sortInteractions(items.filter((i) =>
    (!f.contactId || i.contact_id === f.contactId)
    && (!f.type || i.type === f.type)
    && (!since || i.occurred_on >= since)
    && (!q || i.notes.toLowerCase().includes(q) || nameOf(i.contact_id).toLowerCase().includes(q))));
}

/** [["2026-12", [...]], ["2026-11", [...]]] newest month first. */
export function groupByMonth(items: Interaction[]): [string, Interaction[]][] {
  const m = new Map<string, Interaction[]>();
  for (const i of sortInteractions(items)) {
    const key = i.occurred_on.slice(0, 7);
    const list = m.get(key);
    if (list) list.push(i);
    else m.set(key, [i]);
  }
  return [...m.entries()];
}

export interface InteractionSummary {
  total: number;
  last30Days: number;
  peopleReached30Days: number;
  /** Most used type, or null when there is no history. */
  favouriteType: InteractionType | null;
  byType: Record<InteractionType, number>;
}

export function summarizeInteractions(items: Interaction[], today: ISODate): InteractionSummary {
  const since = addDays(today, -30);
  const byType = Object.fromEntries(INTERACTION_TYPES.map((t) => [t, 0])) as Record<InteractionType, number>;
  const people = new Set<string>();
  let last30Days = 0;
  for (const i of items) {
    byType[i.type] += 1;
    if (i.occurred_on >= since && i.occurred_on <= today) {
      last30Days += 1;
      people.add(i.contact_id);
    }
  }
  const favouriteType = items.length
    ? INTERACTION_TYPES.reduce((best, t) => (byType[t] > byType[best] ? t : best), INTERACTION_TYPES[0])
    : null;
  return { total: items.length, last30Days, peopleReached30Days: people.size, favouriteType, byType };
}
