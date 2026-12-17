import { clsx } from 'clsx';
import { Bell, CheckCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAppData } from '@/hooks/useAppData';
import { NotificationRow } from '@/components/notifications/NotificationRow';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import {
  CATEGORY_LABELS, countByTab, filterNotifications, groupByDay, inCategory,
  type NotificationCategory, type NotificationTab,
} from '@/utils/notifications';

const TABS: NotificationTab[] = ['open', 'unread', 'completed'];
const CATEGORIES: NotificationCategory[] = ['all', 'checkins', 'birthdays', 'gifts'];

const EMPTY: Record<NotificationTab, { title: string; text: string }> = {
  open: { title: 'No reminders right now', text: 'Check-in, birthday and gift reminders appear here on the day they are due.' },
  unread: { title: 'Nothing unread', text: 'You have seen every reminder.' },
  completed: { title: 'Nothing completed yet', text: 'Reminders you mark done, or that resolve themselves when you reach out or buy the gift, land here.' },
};

export function NotificationsPage() {
  const { notifications, prefs, today, unreadCount, markNotificationRead, markNotificationCompleted, markAllNotificationsRead } = useAppData();
  const [tab, setTab] = useState<NotificationTab>('open');
  const [category, setCategory] = useState<NotificationCategory>('all');

  const counts = useMemo(() => countByTab(notifications.filter((n) => inCategory(n, category))), [notifications, category]);
  const groups = useMemo(() => groupByDay(filterNotifications(notifications, tab, category), today), [notifications, tab, category, today]);

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unreadCount ? `${unreadCount} unread` : 'You are all caught up.'}
        actions={
          unreadCount > 0 && (
            <Button variant="secondary" icon={<CheckCheck size={16} />} onClick={markAllNotificationsRead}>
              Mark all read
            </Button>
          )
        }
      />
      {prefs && !prefs.in_app_enabled && (
        <p className="mb-4 rounded-2xl bg-peach-50 px-4 py-3 text-sm text-peach-700">
          In-app reminders are turned off, so new ones will not appear here{prefs.email_enabled ? ' (email reminders continue)' : ''}.{' '}
          <Link to="/settings" className="underline">Change in Settings</Link>
        </p>
      )}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-cream-200/70 p-1" role="tablist" aria-label="Show">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={clsx('rounded-full px-4 py-1.5 text-sm font-medium capitalize transition', tab === t ? 'bg-white text-ink-900 shadow-soft' : 'text-ink-500 hover:text-ink-900')}
            >
              {t}
              <span className={clsx('ml-1.5 text-xs', tab === t ? 'text-ink-500' : 'text-ink-400')}>{counts[t]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="Filter by kind">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              aria-pressed={category === c}
              className={clsx(
                'rounded-full px-3 py-1 text-xs font-medium ring-1 transition',
                category === c ? 'bg-lavender-600 text-white ring-lavender-600' : 'bg-white text-ink-700 ring-cream-300 hover:ring-lavender-200',
              )}
            >
              {CATEGORY_LABELS[c]}
            </button>
          ))}
        </div>
      </div>

      {groups.length ? (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.label}>
              <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-ink-400 uppercase">{g.label}</h2>
              <Card className="p-2 sm:p-2">
                <ul className="divide-y divide-cream-200">
                  {g.items.map((n) => (
                    <NotificationRow key={n.id} n={n} today={today} onRead={markNotificationRead} onComplete={markNotificationCompleted} />
                  ))}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState icon={<Bell size={22} />} title={EMPTY[tab].title}>{EMPTY[tab].text}</EmptyState>
        </Card>
      )}
    </>
  );
}
