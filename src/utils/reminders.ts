import type { AppNotification, Contact, GiftIdea, ISODate, NotificationType, ReminderPreferences } from '@/types';
import { dueBirthdayRule, getUpcomingBirthday } from './birthdays';
import { getCheckInInfo, nextCheckInDate } from './checkins';
import { formatDate } from './dates';
import { countLabel, giftPreparation, nameList } from './gifts';

/**
 * Pure reminder engine, used by the demo store (VITE_DATA_MODE=local).
 * In Supabase mode the database runs the same rules: notification_candidates() and
 * generate_notifications() in supabase/migrations/20261217500000_in_app_notifications.sql
 * produce the same types, text and dedupe keys (checked by the integration tests).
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
          body: `Your check-in was due ${formatDate(info.nextCheckIn)} (${countLabel(Math.abs(info.daysUntil), 'day')} ago).`,
          due_on: today,
          // One reminder per missed check-in cycle, not one per day.
          dedupe_key: dedupeKey('checkin_overdue', c.id, info.nextCheckIn),
        });
      }
    }

    const bday = getUpcomingBirthday(c, today);
    if (!bday) continue;
    const rule = dueBirthdayRule(bday.daysUntil, prefs.birthday_schedules[c.relationship_type] ?? []);
    if (rule) {
      if (rule.kind === 'gift_preparation' ? !prefs.notify_gifts : !prefs.notify_birthdays) continue;
      const turning = bday.turning ? ` (turning ${bday.turning})` : '';
      const when = bday.daysUntil === 0 ? 'today' : bday.daysUntil === 1 ? 'tomorrow' : `in ${bday.daysUntil} days`;
      // Gifts that count for this birthday (see utils/gifts.ts).
      const prep = giftPreparation(c, gifts, [], today)!;
      let title = '';
      let body = '';
      if (rule.kind === 'birthday_today') {
        title = `It's ${first}'s birthday today 🎉`;
        body = `Send ${first} your wishes${turning}.`;
        if (prep.ready.some((g) => g.status === 'purchased')) body += ` Don't forget the gift: ${nameList(prep.ready.filter((g) => g.status === 'purchased'))}.`;
      } else if (rule.kind === 'gift_preparation') {
        title = `Get ${first}'s gift ready`;
        const bought = prep.ready.filter((g) => g.status === 'purchased');
        if (bought.length) body = `Birthday ${when}. ${nameList(bought)} ${bought.length > 1 ? 'are' : 'is'} ready to give.`;
        else if (prep.ready.length) body = `Birthday ${when}. Already given: ${nameList(prep.ready)}.`;
        else if (prep.ideas.length) body = `Birthday ${when}. ${countLabel(prep.ideas.length, 'gift idea')} not yet purchased: ${nameList(prep.ideas)}.`;
        else body = `Birthday ${when}. No gift saved yet – a card or a call counts too.`;
      } else {
        title = `${first}'s birthday is ${when}`;
        body = `${formatDate(bday.date)}${turning}. `;
        body += prep.ready.length
          ? `Gift ready: ${nameList(prep.ready)}.`
          : prep.ideas.length
            ? `You have ${countLabel(prep.ideas.length, 'gift idea')} saved: ${nameList(prep.ideas)}.`
            : 'A good moment to plan a gift or a call.';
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

/**
 * An open check-in reminder that no longer applies: the person is not overdue any more, or is
 * overdue for a different missed date (last contact or interval changed). Such reminders are
 * completed automatically. Mirrors the first step of generate_notifications().
 */
export function isStaleCheckinReminder(
  n: Pick<AppNotification, 'type' | 'completed_at' | 'dedupe_key'>,
  contact: Pick<Contact, 'id' | 'last_contacted_at' | 'checkin_interval_days'> | undefined,
  today: ISODate,
): boolean {
  if (n.type !== 'checkin_overdue' || n.completed_at || !contact) return false;
  const next = nextCheckInDate(contact.last_contacted_at, contact.checkin_interval_days);
  return !(next && next < today && n.dedupe_key === dedupeKey('checkin_overdue', contact.id, next));
}
