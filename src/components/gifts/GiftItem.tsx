import { ArrowRight, CakeSlice, Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Contact, GiftIdea, GiftStatus } from '@/types';
import { GiftStatusBadge } from '@/components/ui/Badge';
import { birthdayInYear } from '@/utils/birthdays';
import { formatDate, parseISODate } from '@/utils/dates';
import { NEXT_GIFT_STATUS } from '@/utils/gifts';
import { formatPrice, GIFT_STATUS_LABELS } from '@/utils/labels';

interface Props {
  gift: GiftIdea;
  /** Shown as "for <name>" when the list mixes people. */
  contact?: Contact;
  /** Used to say "for their birthday" when the occasion is one. */
  birthdayOf?: Contact;
  onAdvance?(status: GiftStatus): void;
  onEdit(): void;
  onDelete(): void;
}

function occasionLabel(date: string, person?: Contact): string {
  if (person?.birthday_month && person.birthday_day) {
    const { year } = parseISODate(date);
    if (birthdayInYear(person.birthday_month, person.birthday_day, year) === date) return `For birthday · ${formatDate(date, true)}`;
  }
  return `For ${formatDate(date, true)}`;
}

export function GiftItem({ gift, contact, birthdayOf, onAdvance, onEdit, onDelete }: Props) {
  const next = NEXT_GIFT_STATUS[gift.status];
  const person = birthdayOf ?? contact;
  const dates = [
    `Added ${formatDate(gift.created_at.slice(0, 10), true)}`,
    gift.purchased_on && `bought ${formatDate(gift.purchased_on, true)}`,
    gift.given_on && `given ${formatDate(gift.given_on, true)}`,
  ].filter(Boolean).join(' · ');

  return (
    <div className="group rounded-2xl bg-white p-4 ring-1 ring-cream-300/70 transition hover:ring-lavender-200" data-testid="gift-item">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium break-words text-ink-900">{gift.name}</p>
          {contact && (
            <Link to={`/people/${contact.id}`} className="text-sm text-lavender-600 hover:underline">
              for {contact.full_name}
            </Link>
          )}
        </div>
        <span className="shrink-0 font-display text-ink-700">{formatPrice(gift.estimated_price)}</span>
      </div>
      {gift.description && <p className="mt-1.5 text-sm break-words whitespace-pre-line text-ink-500">{gift.description}</p>}
      {gift.notes && <p className="mt-1 text-xs break-words whitespace-pre-line text-ink-400 italic">{gift.notes}</p>}
      {gift.occasion_date && (
        <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-peach-700"><CakeSlice size={12} /> {occasionLabel(gift.occasion_date, person)}</p>
      )}
      <p className="mt-1 text-xs text-ink-400">{dates}</p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <GiftStatusBadge status={gift.status} />
        <div className="flex items-center gap-0.5">
          <button onClick={onEdit} className="rounded-lg p-1.5 text-ink-400 hover:bg-cream-200 hover:text-ink-900" aria-label={`Edit ${gift.name}`}>
            <Pencil size={14} />
          </button>
          <button onClick={onDelete} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-700" aria-label={`Delete ${gift.name}`}>
            <Trash2 size={14} />
          </button>
          {next && onAdvance && (
            <button onClick={() => onAdvance(next)} title={`Mark as ${GIFT_STATUS_LABELS[next].toLowerCase()}`}
              className="ml-1 inline-flex items-center gap-1 rounded-full bg-lavender-50 px-2.5 py-1 text-xs font-medium text-lavender-700 hover:bg-lavender-100">
              {GIFT_STATUS_LABELS[next]} <ArrowRight size={12} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
