import { clsx } from 'clsx';
import { Check, Mail, RotateCcw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { AppNotification } from '@/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { NOTIFICATION_LABELS } from '@/utils/labels';
import { isUnread, shortWhen } from '@/utils/notifications';
import { EMAIL_LABELS, NOTIFICATION_ICONS } from './meta';

interface Props {
  n: AppNotification;
  today: string;
  onRead(id: string, read: boolean): void;
  onComplete(id: string, completed: boolean): void;
  /** Compact layout for the bell menu: no badges, no read toggle. */
  compact?: boolean;
  onNavigate?(): void;
}

/** Hover text for the email status: when it was sent, or why it was not. */
function emailTitle(n: AppNotification): string | undefined {
  if (n.email_status === 'sent' && n.email_sent_at) return `Sent ${new Date(n.email_sent_at).toLocaleString()}`;
  if (n.email_status === 'skipped' && !n.email_error) return 'Email reminders were off when this was created.';
  if (n.email_status === 'pending') return n.email_error ? `Will retry: ${n.email_error}` : 'Goes out with your next daily email.';
  return n.email_error ?? undefined;
}

/** One reminder. Opening it marks it read and goes to the person. */
export function NotificationRow({ n, today, onRead, onComplete, compact, onNavigate }: Props) {
  const navigate = useNavigate();
  const { icon: Icon, cls } = NOTIFICATION_ICONS[n.type];
  const unread = isUnread(n);

  const open = () => {
    if (!n.read_at) onRead(n.id, true);
    if (n.contact_id) {
      onNavigate?.();
      navigate(`/people/${n.contact_id}`);
    }
  };

  return (
    <li className={clsx('group flex gap-3 rounded-2xl sm:gap-4', compact ? 'p-3' : 'flex-wrap p-4 sm:flex-nowrap', unread && 'bg-lavender-50/50', n.completed_at && 'opacity-75')}>
      <span className={clsx('flex shrink-0 items-center justify-center rounded-xl', compact ? 'h-9 w-9' : 'h-10 w-10', cls)}>
        <Icon size={compact ? 16 : 18} />
      </span>
      <button type="button" onClick={open} className="min-w-0 flex-1 basis-[calc(100%-3.25rem)] text-left sm:basis-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-lavender-200 rounded-lg">
        <span className="flex items-start gap-2">
          <span className={clsx('min-w-0 flex-1 text-ink-900', unread && 'font-semibold', compact && 'text-sm', n.completed_at && 'line-through decoration-ink-400/60')}>
            {n.title}
          </span>
          {unread && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-lavender-500" aria-label="Unread" />}
        </span>
        <span className={clsx('block text-ink-500', compact ? 'line-clamp-2 text-xs' : 'text-sm')}>{n.body}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-400">
          {!compact && <Badge>{NOTIFICATION_LABELS[n.type]}</Badge>}
          <span>{shortWhen(n.due_on, today)}</span>
          {!compact && (
            <span className={clsx('inline-flex items-center gap-1', n.email_status === 'failed' && 'text-rose-700')} title={emailTitle(n)}>
              <Mail size={12} /> {EMAIL_LABELS[n.email_status]}
            </span>
          )}
        </span>
      </button>
      <div className={clsx('flex shrink-0 gap-1.5', compact ? 'flex-col items-end' : 'ml-[3.25rem] w-full items-center gap-4 sm:ml-0 sm:w-auto sm:flex-col sm:items-end sm:gap-1.5')}>
        {compact ? (
          !n.completed_at && (
            <button
              type="button"
              onClick={() => onComplete(n.id, true)}
              className="rounded-lg p-1.5 text-ink-400 hover:bg-sage-50 hover:text-sage-700"
              aria-label={`Mark "${n.title}" done`}
              title="Done"
            >
              <Check size={16} />
            </button>
          )
        ) : (
          <>
            <Button
              size="sm"
              variant={n.completed_at ? 'ghost' : 'sage'}
              icon={n.completed_at ? <RotateCcw size={14} /> : <Check size={14} />}
              onClick={() => onComplete(n.id, !n.completed_at)}
            >
              {n.completed_at ? 'Reopen' : 'Done'}
            </Button>
            {!n.completed_at && (
              <button type="button" className="text-xs text-ink-400 hover:text-ink-900" onClick={() => onRead(n.id, !n.read_at)}>
                Mark {n.read_at ? 'unread' : 'read'}
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
