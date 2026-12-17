import { Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Contact, Interaction } from '@/types';
import { formatDate, formatWeekday } from '@/utils/dates';
import { INTERACTION_LABELS } from '@/utils/labels';
import { INTERACTION_ICONS } from './LogInteractionModal';

interface Props {
  items: Interaction[];
  contactById?(id: string): Contact | undefined;
  onDelete?(id: string): void;
  compact?: boolean;
}

export function Timeline({ items, contactById, onDelete, compact }: Props) {
  const sorted = [...items].sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at));
  return (
    <ol className="relative space-y-1">
      {sorted.map((i, idx) => {
        const Icon = INTERACTION_ICONS[i.type];
        const contact = contactById?.(i.contact_id);
        return (
          <li key={i.id} className="group relative flex gap-4 pb-4">
            {idx < sorted.length - 1 && <span className="absolute top-10 bottom-0 left-[19px] w-px bg-cream-300" aria-hidden />}
            <span className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-4 ring-cream-50">
              <Icon size={17} />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                {contact && (
                  <Link to={`/people/${contact.id}`} className="font-medium text-ink-900 hover:text-lavender-700">
                    {contact.full_name}
                  </Link>
                )}
                <span className={contact ? 'text-sm text-ink-500' : 'font-medium text-ink-900'}>{INTERACTION_LABELS[i.type]}</span>
                <span className="text-xs text-ink-400">
                  {compact ? formatDate(i.occurred_on) : `${formatWeekday(i.occurred_on)}, ${formatDate(i.occurred_on, true)}`}
                </span>
              </div>
              {i.notes && <p className="mt-0.5 text-sm text-ink-700">{i.notes}</p>}
            </div>
            {onDelete && (
              <button
                onClick={() => onDelete(i.id)}
                className="self-start rounded-lg p-1.5 text-ink-400 opacity-0 transition group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-700 focus:opacity-100"
                aria-label="Delete interaction"
              >
                <Trash2 size={15} />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
