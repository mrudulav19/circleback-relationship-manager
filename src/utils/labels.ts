import type { CheckInStatus, GiftStatus, InteractionType, NotificationType, RelationshipType } from '@/types';

export const RELATIONSHIP_LABELS: Record<RelationshipType, string> = {
  family: 'Family',
  close_friend: 'Close friend',
  friend: 'Friend',
  colleague: 'Colleague',
  acquaintance: 'Acquaintance',
};

export const INTERACTION_LABELS: Record<InteractionType, string> = {
  call: 'Phone call',
  message: 'Message',
  video_call: 'Video call',
  meeting: 'Meeting',
  other: 'Other',
};

export const GIFT_STATUS_LABELS: Record<GiftStatus, string> = {
  idea: 'Idea',
  planned: 'Planned',
  purchased: 'Purchased',
  given: 'Given',
};

export const STATUS_LABELS: Record<CheckInStatus, string> = {
  on_track: 'On track',
  due_soon: 'Due soon',
  overdue: 'Overdue',
};

export const NOTIFICATION_LABELS: Record<NotificationType, string> = {
  checkin_overdue: 'Check-in overdue',
  upcoming_birthday: 'Upcoming birthday',
  gift_preparation: 'Gift preparation',
  birthday_today: 'Birthday today',
};

export const CLOSENESS_LABELS: Record<number, string> = {
  1: 'Distant',
  2: 'Casual',
  3: 'Regular',
  4: 'Close',
  5: 'Inner circle',
};

export function formatPrice(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}
