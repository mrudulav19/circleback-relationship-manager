import { AlarmClock, CakeSlice, Gift, PartyPopper, type LucideIcon } from 'lucide-react';
import type { EmailStatus, NotificationType } from '@/types';

export const NOTIFICATION_ICONS: Record<NotificationType, { icon: LucideIcon; cls: string }> = {
  checkin_overdue: { icon: AlarmClock, cls: 'bg-rose-50 text-rose-700' },
  upcoming_birthday: { icon: CakeSlice, cls: 'bg-peach-50 text-peach-700' },
  gift_preparation: { icon: Gift, cls: 'bg-lavender-50 text-lavender-600' },
  birthday_today: { icon: PartyPopper, cls: 'bg-sage-50 text-sage-600' },
};

/** Email delivery as recorded on the reminder by the scheduled send-reminders function. */
export const EMAIL_LABELS: Record<EmailStatus, string> = {
  not_requested: 'In-app only',
  pending: 'Email queued',
  sent: 'Email sent',
  failed: 'Email failed',
  skipped: 'Not emailed',
};
