import { clsx } from 'clsx';
import type { Contact } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { checkInProgress, type CheckInInfo } from '@/utils/checkins';

const barTone = { on_track: 'bg-sage-400', due_soon: 'bg-peach-500', overdue: 'bg-rose-500' } as const;

/** A calm progress bar through the check-in interval, with a one-line explanation. */
export function CheckInProgress({ contact, info, className }: { contact: Contact; info: CheckInInfo; className?: string }) {
  const { today } = useAppData();
  const { daysSince, fraction } = checkInProgress(contact, today);
  const text = daysSince === null
    ? 'Not contacted yet. Log a first interaction to start the rhythm.'
    : info.status === 'overdue'
      ? `${daysSince} days since you last connected: ${Math.abs(info.daysUntil)} ${Math.abs(info.daysUntil) === 1 ? 'day' : 'days'} past the ${contact.checkin_interval_days}-day rhythm.`
      : `${daysSince} of ${contact.checkin_interval_days} days since you last connected.`;
  return (
    <div className={className}>
      <div
        className="h-2 overflow-hidden rounded-full bg-cream-200"
        role="progressbar"
        aria-label="Time since last contact"
        aria-valuemin={0}
        aria-valuemax={contact.checkin_interval_days}
        aria-valuenow={Math.min(daysSince ?? contact.checkin_interval_days, contact.checkin_interval_days)}
      >
        <div className={clsx('h-full rounded-full transition-all', barTone[info.status])} style={{ width: `${Math.max(4, fraction * 100)}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-ink-500">{text}</p>
    </div>
  );
}
