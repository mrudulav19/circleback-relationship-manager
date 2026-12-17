import { clsx } from 'clsx';
import { AlarmClock, Bell, CakeSlice, Check, CheckCheck, Gift, Mail, PartyPopper } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { EmailStatus, NotificationType } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { formatDate } from '@/utils/dates';
import { NOTIFICATION_LABELS } from '@/utils/labels';

const ICONS: Record<NotificationType, { icon: typeof Bell; cls: string }> = {
  checkin_overdue: { icon: AlarmClock, cls: 'bg-rose-50 text-rose-700' },
  upcoming_birthday: { icon: CakeSlice, cls: 'bg-peach-50 text-peach-700' },
  gift_preparation: { icon: Gift, cls: 'bg-lavender-50 text-lavender-600' },
  birthday_today: { icon: PartyPopper, cls: 'bg-sage-50 text-sage-600' },
};

const EMAIL_LABEL: Record<EmailStatus, string> = {
  not_requested: 'In-app only',
  pending: 'Email queued',
  sent: 'Email sent',
  failed: 'Email failed',
  skipped: 'Email off',
};

type Tab = 'open' | 'unread' | 'completed';

export function NotificationsPage() {
  const { notifications, prefs, markNotificationRead, markNotificationCompleted, markAllNotificationsRead } = useAppData();
  const [tab, setTab] = useState<Tab>('open');

  const sorted = useMemo(() => [...notifications].sort((a, b) => b.due_on.localeCompare(a.due_on) || b.created_at.localeCompare(a.created_at)), [notifications]);
  const list = sorted.filter((n) => (tab === 'completed' ? n.completed_at : !n.completed_at && (tab === 'open' || !n.read_at)));
  const unread = notifications.filter((n) => !n.read_at).length;

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} unread` : 'You are all caught up.'}
        actions={unread > 0 && <Button variant="secondary" icon={<CheckCheck size={16} />} onClick={markAllNotificationsRead}>Mark all read</Button>}
      />
      {prefs && !prefs.in_app_enabled && (
        <p className="mb-4 rounded-2xl bg-peach-50 px-4 py-3 text-sm text-peach-700">In-app reminders are turned off. <Link to="/settings" className="underline">Change in Settings</Link></p>
      )}
      <div className="mb-5 inline-flex rounded-full bg-cream-200/70 p-1">
        {(['open', 'unread', 'completed'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={clsx('rounded-full px-4 py-1.5 text-sm font-medium capitalize transition', tab === t ? 'bg-white text-ink-900 shadow-soft' : 'text-ink-500')}>
            {t}
          </button>
        ))}
      </div>
      {list.length ? (
        <Card className="p-2 sm:p-2">
          <ul className="divide-y divide-cream-200">
            {list.map((n) => {
              const { icon: Icon, cls } = ICONS[n.type];
              return (
                <li key={n.id} className={clsx('flex gap-4 rounded-2xl p-4', !n.read_at && 'bg-lavender-50/40')}>
                  <span className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', cls)}><Icon size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className={clsx('text-ink-900', !n.read_at && 'font-semibold')}>{n.title}</p>
                      {!n.read_at && <span className="h-2 w-2 rounded-full bg-lavender-500" aria-label="Unread" />}
                    </div>
                    <p className="text-sm text-ink-500">{n.body}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-400">
                      <Badge>{NOTIFICATION_LABELS[n.type]}</Badge>
                      <span>{formatDate(n.due_on, true)}</span>
                      <span className="inline-flex items-center gap-1"><Mail size={12} /> {EMAIL_LABEL[n.email_status]}</span>
                      {n.contact_id && <Link to={`/people/${n.contact_id}`} className="text-lavender-600 hover:underline">View person</Link>}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <Button size="sm" variant={n.completed_at ? 'ghost' : 'sage'} icon={<Check size={14} />} onClick={() => markNotificationCompleted(n.id, !n.completed_at)}>
                      {n.completed_at ? 'Reopen' : 'Done'}
                    </Button>
                    {!n.completed_at && (
                      <button className="text-xs text-ink-400 hover:text-ink-900" onClick={() => markNotificationRead(n.id, !n.read_at)}>
                        Mark {n.read_at ? 'unread' : 'read'}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : (
        <Card><EmptyState icon={<Bell size={22} />} title={tab === 'completed' ? 'Nothing completed yet' : 'No reminders right now'}>Check-in, birthday and gift reminders will appear here.</EmptyState></Card>
      )}
    </>
  );
}
