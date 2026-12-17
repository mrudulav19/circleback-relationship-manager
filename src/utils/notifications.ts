import type { AppNotification, ISODate, NotificationType } from '@/types';
import { diffDays, formatDate } from './dates';

/** Notification centre views. */
export type NotificationTab = 'open' | 'unread' | 'completed';
export type NotificationCategory = 'all' | 'checkins' | 'birthdays' | 'gifts';

export const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  all: 'All',
  checkins: 'Check-ins',
  birthdays: 'Birthdays',
  gifts: 'Gifts',
};

const CATEGORY_TYPES: Record<Exclude<NotificationCategory, 'all'>, NotificationType[]> = {
  checkins: ['checkin_overdue'],
  birthdays: ['upcoming_birthday', 'birthday_today'],
  gifts: ['gift_preparation'],
};

/** Unread and not yet completed: what the badge counts. */
export const isUnread = (n: Pick<AppNotification, 'read_at' | 'completed_at'>) => !n.read_at && !n.completed_at;

export function inTab(n: AppNotification, tab: NotificationTab): boolean {
  if (tab === 'completed') return !!n.completed_at;
  if (tab === 'unread') return isUnread(n);
  return !n.completed_at;
}

export function inCategory(n: AppNotification, category: NotificationCategory): boolean {
  return category === 'all' || CATEGORY_TYPES[category].includes(n.type);
}

/** Newest first: by the day the reminder is for, then by creation time. */
export function sortNotifications(list: AppNotification[]): AppNotification[] {
  return [...list].sort((a, b) => b.due_on.localeCompare(a.due_on) || b.created_at.localeCompare(a.created_at));
}

export function filterNotifications(list: AppNotification[], tab: NotificationTab, category: NotificationCategory = 'all'): AppNotification[] {
  return sortNotifications(list.filter((n) => inTab(n, tab) && inCategory(n, category)));
}

export function countByTab(list: AppNotification[]): Record<NotificationTab, number> {
  return {
    open: list.filter((n) => inTab(n, 'open')).length,
    unread: list.filter((n) => inTab(n, 'unread')).length,
    completed: list.filter((n) => inTab(n, 'completed')).length,
  };
}

/** Group heading for a reminder's day, in the user's calendar: Today, Yesterday, Earlier this week, Earlier. */
export function dayLabel(dueOn: ISODate, today: ISODate): string {
  const ago = diffDays(dueOn, today);
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return 'Earlier this week';
  return dueOn.slice(0, 4) === today.slice(0, 4) ? 'Earlier' : `Earlier (${dueOn.slice(0, 4)})`;
}

export interface NotificationGroup {
  label: string;
  items: AppNotification[];
}

/** Groups an already sorted list by day label, keeping order. */
export function groupByDay(sorted: AppNotification[], today: ISODate): NotificationGroup[] {
  const groups: NotificationGroup[] = [];
  for (const n of sorted) {
    const label = dayLabel(n.due_on, today);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(n);
    else groups.push({ label, items: [n] });
  }
  return groups;
}

/** Short time stamp next to a reminder: "Today", "Yesterday" or the date. */
export function shortWhen(dueOn: ISODate, today: ISODate): string {
  const ago = diffDays(dueOn, today);
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return formatDate(dueOn, dueOn.slice(0, 4) !== today.slice(0, 4));
}
