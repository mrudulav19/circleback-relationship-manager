import type { Contact, GiftIdea, ISODate, NotificationType, ReminderPreferences } from '@/types';
import { dueBirthdayRule, getUpcomingBirthday } from './birthdays';
import { getCheckInInfo } from './checkins';
import { formatDate } from './dates';
import { countLabel, giftPreparation, nameList } from './gifts';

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
