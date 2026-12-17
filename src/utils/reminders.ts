import type { Contact, GiftIdea, ISODate, NotificationType, ReminderPreferences } from '@/types';
import { getUpcomingBirthday } from './birthdays';
import { getCheckInInfo } from './checkins';
import { formatDate } from './dates';

/**
 * Pure reminder engine. The browser uses it for previews; the scheduled Supabase
 * Edge Function (Phase 8) runs the same rules server-side, so reminders fire even
 * when nobody has the app open.
 */
export interface ReminderCandidate {
  type: NotificationType;
  contact_id: string;
  title: string;
  body: string;
  due_on: ISODate;
  dedupe_key: string;
}

export function dedupeKey(type: NotificationType, contactId: string, anchor: ISODate): string {
  return `${type}:${contactId}:${anchor}`;
}

export function generateReminders(
  contacts: Contact[],
  gifts: GiftIdea[],
  prefs: ReminderPreferences,
  today: ISODate,
): ReminderCandidate[] {
  const out: ReminderCandidate[] = [];

  for (const c of contacts) {
    const first = c.full_name.split(' ')[0];

    if (prefs.notify_checkins) {
      const info = getCheckInInfo(c, today, prefs.due_soon_window_days);
      if (info.status === 'overdue' && info.nextCheckIn) {
        out.push({
          type: 'checkin_overdue',
          contact_id: c.id,
          title: `Time to reach out to ${first}`,
          body: `Your check-in was due ${formatDate(info.nextCheckIn)} (${Math.abs(info.daysUntil)} days ago).`,
          due_on: today,
          // One reminder per missed check-in cycle, not one per day.
          dedupe_key: dedupeKey('checkin_overdue', c.id, info.nextCheckIn),
        });
      }
    }

    const bday = getUpcomingBirthday(c, today);
    if (!bday) continue;
    const rules = prefs.birthday_schedules[c.relationship_type] ?? [];
    for (const rule of rules.filter((r) => r.days_before === bday.daysUntil)) {
      if (rule.kind === 'gift_preparation' && !prefs.notify_gifts) continue;
      if (rule.kind !== 'gift_preparation' && !prefs.notify_birthdays) continue;
      const pending = gifts.filter((g) => g.contact_id === c.id && (g.status === 'idea' || g.status === 'planned'));
      const turning = bday.turning ? ` (turning ${bday.turning})` : '';
      let title = '';
      let body = '';
      if (rule.kind === 'birthday_today') {
        title = `It's ${first}'s birthday today 🎉`;
        body = `Send ${first} your wishes${turning}.`;
      } else if (rule.kind === 'gift_preparation') {
        title = `Get ${first}'s gift ready`;
        body = pending.length
          ? `Birthday ${bday.daysUntil === 1 ? 'tomorrow' : `in ${bday.daysUntil} days`}. You have ${pending.length} gift idea${pending.length > 1 ? 's' : ''} not yet purchased.`
          : `Birthday ${bday.daysUntil === 1 ? 'tomorrow' : `in ${bday.daysUntil} days`}. No gift saved yet – a card or a call counts too.`;
      } else {
        title = `${first}'s birthday is in ${bday.daysUntil} day${bday.daysUntil > 1 ? 's' : ''}`;
        body = `${formatDate(bday.date)}${turning}. A good moment to plan a gift or a call.`;
      }
      out.push({
        type: rule.kind,
        contact_id: c.id,
        title,
        body,
        due_on: today,
        dedupe_key: dedupeKey(rule.kind, c.id, `${bday.date}-d${rule.days_before}`),
      });
    }
  }
  return out;
}
