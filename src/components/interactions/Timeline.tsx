import { Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Contact, Interaction } from '@/types';
import { formatDate, formatWeekday } from '@/utils/dates';
import { sortInteractions } from '@/utils/interactions';
import { INTERACTION_LABELS } from '@/utils/labels';
import { INTERACTION_ICONS } from './LogInteractionModal';

interface Props {
  items: Interaction[];
  contactById?(id: string): Contact | undefined;
  onEdit?(interaction: Interaction): void;
  onDelete?(interaction: Interaction): void;
  compact?: boolean;
}

export function Timeline({ items, contactById, onEdit, onDelete, compact }: Props) {
  const sorted = sortInteractions(items);
  // Always visible on touch screens; revealed on hover or focus with a mouse.
  const action = 'rounded-lg p-1.5 text-ink-400 transition sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100';
  return (
    <ol className="relative space-y-1">
      {sorted.map((i, idx) => {
        const Icon = INTERACTION_ICONS[i.type];
        const contact = contactById?.(i.contact_id);
        const label = INTERACTION_LABELS[i.type].toLowerCase();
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
                <time dateTime={i.occurred_on} className="text-xs text-ink-400">
                  {compact ? formatDate(i.occurred_on) : `${formatWeekday(i.occurred_on)}, ${formatDate(i.occurred_on, true)}`}
                </time>
              </div>
              {i.notes && <p className="mt-0.5 text-sm break-words whitespace-pre-line text-ink-700">{i.notes}</p>}
            </div>
            {(onEdit || onDelete) && (
              <div className="flex shrink-0 gap-0.5 self-start">
                {onEdit && (
                  <button onClick={() => onEdit(i)} className={`${action} hover:bg-lavender-50 hover:text-lavender-700`}
                    aria-label={`Edit ${label} on ${formatDate(i.occurred_on, true)}`}>
                    <Pencil size={15} />
                  </button>
                )}
                {onDelete && (
                  <button onClick={() => onDelete(i)} className={`${action} hover:bg-rose-50 hover:text-rose-700`}
                    aria-label={`Delete ${label} on ${formatDate(i.occurred_on, true)}`}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
