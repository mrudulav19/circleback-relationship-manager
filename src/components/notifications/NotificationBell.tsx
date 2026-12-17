import { clsx } from 'clsx';
import { Bell, CheckCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAppData } from '@/hooks/useAppData';
import { filterNotifications } from '@/utils/notifications';
import { NotificationRow } from './NotificationRow';

/** Bell with the unread count; opens a short list of the newest open reminders. */
export function NotificationBell({ align = 'right', className }: { align?: 'left' | 'right'; className?: string }) {
  const { notifications, unreadCount, today, markNotificationRead, markNotificationCompleted, markAllNotificationsRead } = useAppData();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const latest = filterNotifications(notifications, 'open').slice(0, 5);
  const label = unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications';

  return (
    <div ref={ref} className={clsx('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-xl p-2 text-ink-700 hover:bg-cream-200"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
      >
        <Bell size={20} strokeWidth={1.8} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white ring-2 ring-cream-50">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Latest reminders"
          className={clsx(
            'z-50 overflow-hidden rounded-3xl bg-white shadow-lift ring-1 ring-cream-300/70',
            // Sidebar: drops down beside the bell. Mobile header (sticky at the top): full width under it.
            align === 'left' ? 'absolute top-full left-0 mt-2 w-[22rem]' : 'fixed inset-x-3 top-16 sm:left-auto sm:w-[22rem]',
          )}
        >
          <div className="flex items-center justify-between border-b border-cream-200 px-4 py-3">
            <p className="font-medium text-ink-900">Reminders</p>
            {unreadCount > 0 && (
              <button type="button" onClick={markAllNotificationsRead} className="inline-flex items-center gap-1 text-xs text-lavender-600 hover:underline">
                <CheckCheck size={14} /> Mark all read
              </button>
            )}
          </div>
          {latest.length ? (
            <ul className="max-h-96 divide-y divide-cream-200 overflow-y-auto p-1.5">
              {latest.map((n) => (
                <NotificationRow
                  key={n.id}
                  n={n}
                  today={today}
                  compact
                  onRead={markNotificationRead}
                  onComplete={markNotificationCompleted}
                  onNavigate={() => setOpen(false)}
                />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-8 text-center text-sm text-ink-500">You are all caught up.</p>
          )}
          <Link to="/notifications" onClick={() => setOpen(false)} className="block border-t border-cream-200 px-4 py-3 text-center text-sm font-medium text-lavender-600 hover:bg-cream-50">
            View all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
