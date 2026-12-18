import { AlarmClock, CircleCheck, Lightbulb, Sparkles } from 'lucide-react';
import { clsx } from 'clsx';
import { Link } from 'react-router-dom';
import type { GiftPrep } from '@/utils/gifts';
import { countLabel, nameList } from '@/utils/gifts';
import { formatDate, relativeDays } from '@/utils/dates';
import { Badge } from '@/components/ui/Badge';

export function GiftPrepBadge({ prep }: { prep: GiftPrep }) {
  if (prep.state === 'ready') return <Badge tone="sage"><CircleCheck size={12} /> Gift ready</Badge>;
  if (prep.state === 'ideas') return <Badge tone="lavender"><Lightbulb size={12} /> {countLabel(prep.ideas.length, 'idea')}</Badge>;
  return <Badge tone="peach"><Sparkles size={12} /> No gift yet</Badge>;
}

/** One line on what is saved for the birthday. */
export function giftPrepSummary(prep: GiftPrep): string {
  if (prep.state === 'ready') {
    const bought = prep.ready.filter((g) => g.status === 'purchased');
    return bought.length ? `Ready to give: ${nameList(bought)}` : `Given: ${nameList(prep.ready)}`;
  }
  if (prep.state === 'ideas') {
    // Ideas come highest rated first; call out a five-star idea as the top pick.
    const top = prep.ideas[0];
    if (top?.priority_rating === 5) return `Top pick: ${top.name} (5★)${prep.ideas.length > 1 ? ` · ${countLabel(prep.ideas.length - 1, 'more idea')}` : ''}`;
    return `Not bought yet: ${nameList(prep.ideas)}`;
  }
  return 'No idea saved yet – a card or a call counts too';
}

/** Upcoming birthdays with their gift readiness (Gift Planner and Dashboard). */
export function GiftPrepList({ items, layout = 'row' }: { items: GiftPrep[]; layout?: 'row' | 'list' }) {
  return (
    <div className={clsx(layout === 'row' ? 'flex gap-3 overflow-x-auto pb-1' : 'space-y-3')}>
      {items.map((p) => (
        <Link
          key={p.birthday.contact.id}
          to={`/people/${p.birthday.contact.id}`}
          className={clsx(
            'block rounded-2xl p-3.5 ring-1 transition hover:ring-lavender-200',
            layout === 'row' ? 'min-w-60 bg-white ring-lavender-100' : 'bg-lavender-50/70 ring-transparent',
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium text-ink-900">{p.birthday.contact.full_name}</span>
            <GiftPrepBadge prep={p} />
          </div>
          <p className="text-sm text-lavender-700">
            Birthday {p.birthday.daysUntil === 0 ? 'today' : relativeDays(p.birthday.daysUntil)} · {formatDate(p.birthday.date)}
          </p>
          <p className="mt-1 text-xs break-words text-ink-500">{giftPrepSummary(p)}</p>
          {p.reminderOn && p.state !== 'ready' && (
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-ink-400">
              <AlarmClock size={12} /> Gift reminder {p.reminderOn === p.birthday.date ? 'on the day' : formatDate(p.reminderOn)}
            </p>
          )}
        </Link>
      ))}
    </div>
  );
}
