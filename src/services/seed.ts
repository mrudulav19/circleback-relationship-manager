import type { Contact, GiftIdea, Interaction, ISODate } from '@/types';
import { addDays, parseISODate } from '@/utils/dates';
import { uid } from '@/lib/id';
import { applyStatusDates } from '@/utils/gifts';

/** Fictional demo people, positioned relative to "today" so every feature has something to show. */
export function buildSeed(userId: string, today: ISODate) {
  const now = new Date().toISOString();
  const md = (offset: number) => {
    const { month, day } = parseISODate(addDays(today, offset));
    return { birthday_month: month, birthday_day: day };
  };
  const base = { user_id: userId, email: null, phone: null, birth_year: null, created_at: now, updated_at: now };

  const contacts: Contact[] = [
    { ...base, id: uid(), full_name: 'Ava Thompson', relationship_type: 'close_friend', closeness_level: 5, ...md(7), birth_year: 1994, last_contacted_at: addDays(today, -9), checkin_interval_days: 14, interests: ['Pottery', 'Trail running', 'Jazz'], notes: 'Just started a ceramics class on Thursdays. Ask how the first vase turned out.', email: 'ava@example.com' },
    { ...base, id: uid(), full_name: 'Leo Martinez', relationship_type: 'close_friend', closeness_level: 5, ...md(1), last_contacted_at: addDays(today, -16), checkin_interval_days: 14, interests: ['Board games', 'Cooking', 'Football'], notes: 'Moving apartments next month. Offer to help on the weekend.' },
    { ...base, id: uid(), full_name: 'Grandma Rose', relationship_type: 'family', closeness_level: 5, ...md(0), birth_year: 1941, last_contacted_at: addDays(today, -12), checkin_interval_days: 30, interests: ['Gardening', 'Crosswords', 'Old films'], notes: 'Prefers phone calls in the morning. Loves hearing about the garden.', phone: '+1 555 0100' },
    { ...base, id: uid(), full_name: 'Daniel Okafor', relationship_type: 'friend', closeness_level: 3, ...md(42), last_contacted_at: addDays(today, -35), checkin_interval_days: 30, interests: ['Photography', 'Cycling'], notes: 'Training for a 100km charity ride in spring.' },
    { ...base, id: uid(), full_name: 'Priya Sharma', relationship_type: 'colleague', closeness_level: 3, ...md(19), last_contacted_at: addDays(today, -60), checkin_interval_days: 60, interests: ['Product design', 'Bouldering'], notes: 'Mentored me through my first launch. Coffee catch-up every couple of months.', email: 'priya@example.com' },
    { ...base, id: uid(), full_name: 'Sam Rivera', relationship_type: 'friend', closeness_level: 4, ...md(88), last_contacted_at: addDays(today, -27), checkin_interval_days: 30, interests: ['Film photography', 'Vinyl'], notes: '' },
    { ...base, id: uid(), full_name: 'Hannah Becker', relationship_type: 'family', closeness_level: 4, birthday_month: 2, birthday_day: 29, birth_year: 1996, last_contacted_at: addDays(today, -4), checkin_interval_days: 30, interests: ['Yoga', 'Travel'], notes: 'Leap-day birthday – celebrates on 28 Feb in non-leap years.' },
    { ...base, id: uid(), full_name: 'Tom Nguyen', relationship_type: 'acquaintance', closeness_level: 2, ...md(150), last_contacted_at: addDays(today, -40), checkin_interval_days: 90, interests: ['Running club'], notes: 'Met at the Sunday running club.' },
  ];

  const [ava, leo, rose, daniel, priya, sam, hannah] = contacts;
  const ix = (contact: Contact, type: Interaction['type'], daysAgo: number, notes: string): Interaction => ({
    id: uid(), user_id: userId, contact_id: contact.id, type, occurred_on: addDays(today, -daysAgo), notes, created_at: now, updated_at: now,
  });
  const interactions: Interaction[] = [
    ix(hannah, 'video_call', 4, 'Planned a weekend visit for next month.'),
    ix(ava, 'meeting', 9, 'Coffee at the corner café. She is loving the pottery class.'),
    ix(rose, 'call', 12, 'Tomatoes are finally ripening. Wants the lasagne recipe.'),
    ix(leo, 'message', 16, 'Shared moving-day playlist ideas.'),
    ix(sam, 'message', 27, 'Sent him the record shop list from Lisbon.'),
    ix(daniel, 'meeting', 35, 'Group ride, 60km. Talked about his charity ride.'),
    ix(priya, 'video_call', 60, 'Quarterly mentoring catch-up.'),
    ix(ava, 'call', 24, 'Long catch-up call about her new job.'),
  ];

  const gift = (
    contact: Contact, name: string, status: GiftIdea['status'], price: number | null, description: string,
    daysAgo = 3, extra: Partial<GiftIdea> = {},
  ): GiftIdea => ({
    id: uid(), user_id: userId, contact_id: contact.id, name, description, estimated_price: price, notes: '', occasion_date: null,
    created_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), updated_at: now,
    ...applyStatusDates({ status, purchased_on: extra.purchased_on ?? null, given_on: extra.given_on ?? null }, today),
    ...extra,
  });
  const gifts: GiftIdea[] = [
    gift(ava, 'Handmade glaze sampler', 'planned', 45, 'Set of stoneware glazes for her pottery class.', 3, { notes: 'The studio shop on 4th St. sells the small jars.' }),
    gift(ava, 'Trail running socks', 'idea', 18, 'Merino, size M.'),
    gift(leo, 'Cast-iron skillet', 'idea', 60, 'His old pan did not survive the move.'),
    gift(rose, 'Heirloom seed collection', 'purchased', 25, 'Tomato and basil varieties for spring.', 10, { purchased_on: addDays(today, -6) }),
    gift(sam, 'Rare jazz pressing', 'idea', 80, ''),
    gift(hannah, 'Travel journal', 'given', 30, 'Linen cover, dotted pages.', 320, { purchased_on: addDays(today, -300), given_on: addDays(today, -293), notes: 'She took it to Lisbon.' }),
    gift(rose, 'Crossword annual', 'given', 15, '', 380, { purchased_on: addDays(today, -366), given_on: addDays(today, -365) }),
  ];

  return { contacts, interactions, gifts };
}
