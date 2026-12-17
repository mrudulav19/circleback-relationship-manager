import { CakeSlice } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ContactWithStatus } from '@/hooks/useContactInsights';
import { Avatar } from '@/components/ui/Avatar';
import { RelationshipBadge, StatusBadge } from '@/components/ui/Badge';
import { formatDate, formatMonthDay, relativeDays } from '@/utils/dates';
import { ClosenessHearts } from './ClosenessPicker';

export function ContactCard({ item }: { item: ContactWithStatus }) {
  const { contact: c, checkIn } = item;
  return (
    <Link to={`/people/${c.id}`} className="card group flex flex-col gap-4 p-5 transition hover:-translate-y-0.5 hover:shadow-lift">
      <div className="flex items-start gap-3">
        <Avatar name={c.full_name} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-lg leading-tight text-ink-900 group-hover:text-lavender-700">{c.full_name}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <RelationshipBadge type={c.relationship_type} />
            <ClosenessHearts value={c.closeness_level} />
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-cream-200 pt-3 text-sm">
        <span className="text-ink-500">
          {checkIn.nextCheckIn ? (
            <>
              {checkIn.daysUntil < 0 ? `Check-in was due ${relativeDays(checkIn.daysUntil)}` : checkIn.daysUntil === 0 ? 'Check in today' : `Next check-in ${relativeDays(checkIn.daysUntil)}`}
              <span className="hidden sm:inline"> · {formatDate(checkIn.nextCheckIn)}</span>
            </>
          ) : (
            'No contact logged yet'
          )}
        </span>
        <StatusBadge status={checkIn.status} />
      </div>
      {c.birthday_month && c.birthday_day && (
        <p className="-mt-2 flex items-center gap-1.5 text-xs text-ink-400">
          <CakeSlice size={13} /> {formatMonthDay(c.birthday_month, c.birthday_day)}
        </p>
      )}
    </Link>
  );
}
