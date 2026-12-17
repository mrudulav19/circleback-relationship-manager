import { ArrowRight, Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Contact, GiftIdea, GiftStatus } from '@/types';
import { GiftStatusBadge } from '@/components/ui/Badge';
import { formatDate } from '@/utils/dates';
import { formatPrice, GIFT_STATUS_LABELS } from '@/utils/labels';

const NEXT: Partial<Record<GiftStatus, GiftStatus>> = { idea: 'planned', planned: 'purchased', purchased: 'given' };

interface Props {
  gift: GiftIdea;
  contact?: Contact;
  onAdvance(status: GiftStatus): void;
  onEdit(): void;
  onDelete(): void;
}

export function GiftItem({ gift, contact, onAdvance, onEdit, onDelete }: Props) {
  const next = NEXT[gift.status];
  return (
    <div className="group rounded-2xl bg-white p-4 ring-1 ring-cream-300/70 transition hover:ring-lavender-200">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-ink-900">{gift.name}</p>
          {contact && (
            <Link to={`/people/${contact.id}`} className="text-sm text-lavender-600 hover:underline">
              for {contact.full_name}
            </Link>
          )}
        </div>
        <span className="shrink-0 font-display text-ink-700">{formatPrice(gift.estimated_price)}</span>
      </div>
      {gift.description && <p className="mt-1.5 text-sm text-ink-500">{gift.description}</p>}
      {gift.notes && <p className="mt-1 text-xs text-ink-400 italic">{gift.notes}</p>}
      <p className="mt-2 text-xs text-ink-400">Added {formatDate(gift.created_at.slice(0, 10), true)}</p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <GiftStatusBadge status={gift.status} />
        <div className="flex items-center gap-0.5">
          <button onClick={onEdit} className="rounded-lg p-1.5 text-ink-400 hover:bg-cream-200 hover:text-ink-900" aria-label="Edit gift">
            <Pencil size={14} />
          </button>
          <button onClick={onDelete} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-700" aria-label="Delete gift">
            <Trash2 size={14} />
          </button>
          {next && (
            <button onClick={() => onAdvance(next)} className="ml-1 inline-flex items-center gap-1 rounded-full bg-lavender-50 px-2.5 py-1 text-xs font-medium text-lavender-700 hover:bg-lavender-100">
              {GIFT_STATUS_LABELS[next]} <ArrowRight size={12} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
