import { describe, expect, it } from 'vitest';
import type { Contact, GiftIdea, GiftInput, ReminderPreferences } from '@/types';
import { DEFAULT_CHECKIN_INTERVALS } from './checkins';
import { DEFAULT_BIRTHDAY_SCHEDULES } from './birthdays';
import { addDays } from './dates';
import {
  applyStatusDates, giftCountsForBirthday, giftHistory, giftPreparation, giftPreparationList, nameList,
  normalizeGiftPatch, previousBirthday, searchGifts, sumPrices, validateGift,
  filterGifts, recommendationTiers, sortGifts,
} from './gifts';
import { generateReminders } from './reminders';

const TODAY = '2026-03-10';

function contact(over: Partial<Contact> = {}): Contact {
  return {
    id: 'c1', user_id: 'u1', full_name: 'Maya Lin', relationship_type: 'close_friend', closeness_level: 5,
    email: null, phone: null, birthday_month: null, birthday_day: null, birth_year: null,
    last_contacted_at: TODAY, checkin_interval_days: 14, interests: [], notes: '', created_at: '', updated_at: '', ...over,
  };
}

let n = 0;
function gift(over: Partial<GiftIdea> = {}): GiftIdea {
  n += 1;
  return {
    id: `g${n}`, user_id: 'u1', contact_id: 'c1', name: `Gift ${n}`, description: '', estimated_price: null, status: 'idea',
    notes: '', occasion_date: null, purchased_on: null, given_on: null, priority_rating: 3,
    created_at: `2026-01-${String(n % 28 + 1).padStart(2, '0')}T10:00:00Z`, updated_at: '2026-01-01T10:00:00Z', ...over,
  };
}

const input = (over: Partial<GiftInput> = {}): GiftInput => ({
  contact_id: 'c1', name: 'Glaze sampler', description: '', estimated_price: 45, status: 'idea', notes: '', occasion_date: null, priority_rating: 4, ...over,
});

const prefs: ReminderPreferences = {
  user_id: 'u1', in_app_enabled: true, email_enabled: true, notify_checkins: true, notify_birthdays: true, notify_gifts: true,
  due_soon_window_days: 3, email_hour: 8, checkin_defaults: DEFAULT_CHECKIN_INTERVALS, birthday_schedules: DEFAULT_BIRTHDAY_SCHEDULES, updated_at: '',
};

const bdayIn = (days: number) => {
  const [, m, d] = addDays(TODAY, days).split('-').map(Number);
  return { birthday_month: m, birthday_day: d };
};

describe('gift validation', () => {
  it('accepts a complete gift and an idea with no price', () => {
    expect(validateGift(input(), TODAY)).toEqual({});
    expect(validateGift(input({ estimated_price: null }), TODAY)).toEqual({});
  });

  it('requires a person and a name, and limits text', () => {
    const e = validateGift(input({ contact_id: '', name: '   ', notes: 'x'.repeat(2001), description: 'x'.repeat(2001) }), TODAY);
    expect(Object.keys(e).sort()).toEqual(['contact_id', 'description', 'name', 'notes']);
    expect(validateGift(input({ name: 'x'.repeat(161) }), TODAY).name).toBeDefined();
    expect(validateGift(input({ name: 'x'.repeat(160) }), TODAY)).toEqual({});
  });

  it('rejects negative, non-numeric and huge prices', () => {
    expect(validateGift(input({ estimated_price: -1 }), TODAY).estimated_price).toBeDefined();
    expect(validateGift(input({ estimated_price: Number.NaN }), TODAY).estimated_price).toBeDefined();
    expect(validateGift(input({ estimated_price: 1_000_001 }), TODAY).estimated_price).toBeDefined();
    expect(validateGift(input({ estimated_price: 0 }), TODAY)).toEqual({});
  });

  it('rejects future purchase/gift dates, impossible dates and giving before buying', () => {
    expect(validateGift(input({ status: 'purchased', purchased_on: addDays(TODAY, 1) }), TODAY).purchased_on).toMatch(/future/);
    expect(validateGift(input({ status: 'given', given_on: '2026-02-30' }), TODAY).given_on).toBeDefined();
    expect(validateGift(input({ status: 'given', purchased_on: TODAY, given_on: addDays(TODAY, -1) }), TODAY).purchased_on).toMatch(/before/);
    expect(validateGift(input({ occasion_date: '1899-12-31' }), TODAY).occasion_date).toBeDefined();
    // Occasions may be in the future: that is the point.
    expect(validateGift(input({ occasion_date: '2027-03-10' }), TODAY)).toEqual({});
  });

  it('normalises text, price and blank dates', () => {
    expect(normalizeGiftPatch({ name: '  Rare   jazz  pressing ', notes: ' x ', estimated_price: 12.345, occasion_date: '' as unknown as null }))
      .toEqual({ name: 'Rare jazz pressing', notes: 'x', estimated_price: 12.35, occasion_date: null });
  });
});

describe('status dates (mirror of the normalize_gift trigger)', () => {
  it('ideas and plans have no dates', () => {
    expect(applyStatusDates({ status: 'planned', purchased_on: TODAY, given_on: TODAY }, TODAY)).toMatchObject({ purchased_on: null, given_on: null });
  });
  it('purchased defaults to today and clears given_on', () => {
    expect(applyStatusDates({ status: 'purchased', given_on: TODAY }, TODAY)).toMatchObject({ purchased_on: TODAY, given_on: null });
    expect(applyStatusDates({ status: 'purchased', purchased_on: '2026-03-01' }, TODAY).purchased_on).toBe('2026-03-01');
  });
  it('given defaults to today and keeps purchased_on no later than given_on', () => {
    expect(applyStatusDates({ status: 'given' }, TODAY)).toMatchObject({ purchased_on: TODAY, given_on: TODAY });
    expect(applyStatusDates({ status: 'given', purchased_on: '2026-03-01' }, TODAY)).toMatchObject({ purchased_on: '2026-03-01', given_on: TODAY });
    expect(applyStatusDates({ status: 'given', purchased_on: TODAY, given_on: '2026-03-05' }, TODAY).purchased_on).toBe('2026-03-05');
  });
});

describe('which gifts count for a birthday', () => {
  const B = '2026-03-11';
  const prev = '2025-03-11';
  it('open gifts without an occasion count toward the next birthday', () => {
    for (const status of ['idea', 'planned', 'purchased'] as const) expect(giftCountsForBirthday(gift({ status }), B, prev)).toBe(true);
  });
  it('a gift for another occasion does not count; one for this birthday does', () => {
    expect(giftCountsForBirthday(gift({ occasion_date: '2026-12-25' }), B, prev)).toBe(false);
    expect(giftCountsForBirthday(gift({ occasion_date: B, status: 'given', given_on: '2026-03-01', purchased_on: '2026-03-01' }), B, prev)).toBe(true);
  });
  it('given gifts count only if given since the previous birthday', () => {
    expect(giftCountsForBirthday(gift({ status: 'given', given_on: '2026-03-09' }), B, prev)).toBe(true);
    expect(giftCountsForBirthday(gift({ status: 'given', given_on: B }), B, prev)).toBe(true);
    expect(giftCountsForBirthday(gift({ status: 'given', given_on: prev }), B, prev)).toBe(false);
  });
  it('previous birthday handles 29 February', () => {
    expect(previousBirthday({ birthday_month: 2, birthday_day: 29 }, '2028-02-29')).toBe('2027-02-28');
    expect(previousBirthday({ birthday_month: 2, birthday_day: 29 }, '2029-02-28')).toBe('2028-02-29');
  });
});

describe('gift preparation', () => {
  const rules = DEFAULT_BIRTHDAY_SCHEDULES.close_friend;

  it('no birthday saved: nothing to prepare', () => {
    expect(giftPreparation(contact(), [], rules, TODAY)).toBeNull();
  });

  it('a best friend with no ideas: state none, gift reminder the day before', () => {
    const p = giftPreparation(contact(bdayIn(7)), [], rules, TODAY)!;
    expect(p.state).toBe('none');
    expect(p.hasGiftRule).toBe(true);
    expect(p.reminderOn).toBe(addDays(TODAY, 6));
  });

  it('ideas → ideas; anything purchased → ready', () => {
    const c = contact(bdayIn(7));
    expect(giftPreparation(c, [gift(), gift({ status: 'planned' })], rules, TODAY)!.state).toBe('ideas');
    const p = giftPreparation(c, [gift(), gift({ status: 'purchased', purchased_on: TODAY })], rules, TODAY)!;
    expect(p.state).toBe('ready');
    expect(p.ideas).toHaveLength(1);
    expect(p.ready).toHaveLength(1);
  });

  it('the reminder date is null once the gift reminder has passed', () => {
    expect(giftPreparation(contact(bdayIn(0)), [], rules, TODAY)!.reminderOn).toBeNull();
  });

  it('lists birthdays with a gift rule or saved gifts, within the window, soonest first', () => {
    const contacts = [
      contact({ id: 'bf', full_name: 'Best Friend', ...bdayIn(10) }),
      contact({ id: 'fam', full_name: 'Family', relationship_type: 'family', ...bdayIn(3) }),
      contact({ id: 'col', full_name: 'Colleague', relationship_type: 'colleague', ...bdayIn(5) }),
      contact({ id: 'col2', full_name: 'Colleague With Idea', relationship_type: 'colleague', ...bdayIn(6) }),
      contact({ id: 'far', full_name: 'Far Away', ...bdayIn(45) }),
    ];
    const list = giftPreparationList(contacts, [gift({ contact_id: 'col2' })], prefs.birthday_schedules, TODAY, 30);
    expect(list.map((p) => p.birthday.contact.id)).toEqual(['fam', 'col2', 'bf']);
  });
});

describe('gift reminders (scenario 3)', () => {
  const run = (c: Contact, gifts: GiftIdea[] = []) => generateReminders([c], gifts, prefs, TODAY);

  it('best friend birthday tomorrow: gift preparation reminder that lists the open ideas', () => {
    const [r] = run(contact(bdayIn(1)), [gift({ name: 'Glaze sampler' }), gift({ name: 'Socks', status: 'planned' })]);
    expect(r.type).toBe('gift_preparation');
    expect(r.title).toBe("Get Maya's gift ready");
    expect(r.body).toBe('Birthday tomorrow. 2 gift ideas not yet purchased: Glaze sampler and Socks.');
    expect(r.dedupe_key).toBe(`gift_preparation:c1:${addDays(TODAY, 1)}-d1`);
  });

  it('says when the gift is already bought, and suggests a card when nothing is saved', () => {
    expect(run(contact(bdayIn(1)), [gift({ name: 'Seeds', status: 'purchased', purchased_on: TODAY })])[0].body)
      .toBe('Birthday tomorrow. Seeds is ready to give.');
    expect(run(contact(bdayIn(1)))[0].body).toMatch(/No gift saved yet/);
  });

  it('ignores gifts for other occasions and last year’s given gifts', () => {
    const gifts = [
      gift({ name: 'Christmas scarf', occasion_date: '2026-12-25' }),
      gift({ name: 'Old book', status: 'given', given_on: '2025-03-11', purchased_on: '2025-03-01' }),
    ];
    expect(run(contact(bdayIn(1)), gifts)[0].body).toMatch(/No gift saved yet/);
  });

  it('a missed gift reminder still shows once later (catch-up), with the same dedupe key', () => {
    // Birthday today: the gift reminder (1 day before) was missed, but the on-the-day rule is closer.
    expect(run(contact(bdayIn(0))).map((r) => r.type)).toEqual(['birthday_today']);
    // Gift reminder 3 days before, nobody opened the app until 2 days before: it still fires.
    const custom = { ...prefs, birthday_schedules: { ...prefs.birthday_schedules, close_friend: [{ days_before: 3, kind: 'gift_preparation' as const }] } };
    const [r] = generateReminders([contact(bdayIn(2))], [], custom, TODAY);
    expect(r.type).toBe('gift_preparation');
    expect(r.dedupe_key).toBe(`gift_preparation:c1:${addDays(TODAY, 2)}-d3`);
  });

  it('upcoming birthday and birthday-today reminders mention saved gifts', () => {
    expect(run(contact(bdayIn(7)), [gift({ name: 'Glaze sampler' })])[0].body).toMatch(/1 gift idea saved: Glaze sampler/);
    expect(run(contact(bdayIn(0)), [gift({ name: 'Seeds', status: 'purchased', purchased_on: TODAY })])[0].body).toMatch(/Don't forget the gift: Seeds/);
  });

  it('gift reminders stop when gift notifications are off', () => {
    expect(generateReminders([contact(bdayIn(1))], [], { ...prefs, notify_gifts: false }, TODAY)).toEqual([]);
  });
});

describe('history, totals and search', () => {
  const gifts = [
    gift({ name: 'Scarf', status: 'given', given_on: '2025-12-25', purchased_on: '2025-12-01', estimated_price: 30 }),
    gift({ name: 'Book', status: 'given', given_on: '2026-03-01', purchased_on: '2026-02-01', estimated_price: 12.5 }),
    gift({ name: 'Pottery wheel', description: 'For the studio', estimated_price: null }),
  ];
  it('history is given gifts, most recent first', () => {
    expect(giftHistory(gifts).map((g) => g.name)).toEqual(['Book', 'Scarf']);
  });
  it('sums prices, treating unknown as zero', () => {
    expect(sumPrices(gifts)).toBe(42.5);
  });
  it('searches name, description, notes and person', () => {
    expect(searchGifts(gifts, 'studio', () => 'Maya').map((g) => g.name)).toEqual(['Pottery wheel']);
    expect(searchGifts(gifts, 'maya', () => 'Maya')).toHaveLength(3);
    expect(searchGifts(gifts, '  ', () => undefined)).toHaveLength(3);
  });
  it('formats short name lists', () => {
    expect(nameList([{ name: 'A' }])).toBe('A');
    expect(nameList([{ name: 'A' }, { name: 'B' }])).toBe('A and B');
    expect(nameList([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }])).toBe('A, B and 2 more');
  });
});

describe('star ratings', () => {
  it('requires a rating between 1 and 5 for a new gift', () => {
    expect(validateGift(input({ priority_rating: 5 }), TODAY)).toEqual({});
    expect(validateGift(input({ priority_rating: null }), TODAY).priority_rating).toBe('Choose a star rating.');
    expect(validateGift(input({ priority_rating: 0 as never }), TODAY).priority_rating).toBe('Choose between 1 and 5 stars.');
    expect(validateGift(input({ priority_rating: 6 as never }), TODAY).priority_rating).toBe('Choose between 1 and 5 stars.');
    expect(validateGift(input({ priority_rating: 2.5 as never }), TODAY).priority_rating).toBe('Choose between 1 and 5 stars.');
  });

  it('lets a gift saved before ratings existed stay unrated until it is rated', () => {
    expect(validateGift(input({ priority_rating: null }), TODAY, { priority_rating: null })).toEqual({});
    expect(validateGift(input({ priority_rating: null }), TODAY, { priority_rating: 4 }).priority_rating).toBe('Choose a star rating.');
  });

  const rated = [
    gift({ name: 'Two', priority_rating: 2, estimated_price: 10, created_at: '2026-01-05T00:00:00Z' }),
    gift({ name: 'Five', priority_rating: 5, estimated_price: 90, created_at: '2026-01-01T00:00:00Z' }),
    gift({ name: 'Unrated', priority_rating: null, estimated_price: null, created_at: '2026-01-09T00:00:00Z' }),
    gift({ name: 'Four', priority_rating: 4, status: 'purchased', estimated_price: 40, created_at: '2026-01-03T00:00:00Z' }),
    gift({ name: 'Five newer', priority_rating: 5, estimated_price: 20, created_at: '2026-01-07T00:00:00Z' }),
  ];
  const names = (xs: GiftIdea[]) => xs.map((g) => g.name);

  it('sorts highest rated first, newest first among equals, unrated last', () => {
    expect(names(sortGifts(rated, 'rating'))).toEqual(['Five newer', 'Five', 'Four', 'Two', 'Unrated']);
    expect(names(sortGifts(rated, 'newest'))).toEqual(['Unrated', 'Five newer', 'Two', 'Four', 'Five']);
    expect(names(sortGifts(rated, 'price'))).toEqual(['Two', 'Five newer', 'Four', 'Five', 'Unrated']);
  });

  it('filters by star rating and purchase status', () => {
    expect(names(filterGifts(rated, { rating: '5', status: '' }))).toEqual(['Five', 'Five newer']);
    expect(names(filterGifts(rated, { rating: 'unrated', status: '' }))).toEqual(['Unrated']);
    expect(names(filterGifts(rated, { rating: '', status: 'purchased' }))).toEqual(['Four']);
    expect(names(filterGifts(rated, { rating: '4', status: 'idea' }))).toEqual([]);
    expect(filterGifts(rated, { rating: '', status: '' })).toHaveLength(5);
  });

  it('groups birthday recommendations: 5 stars top, 4 strong, 3 other, 1-2 and unrated last', () => {
    const tiers = recommendationTiers([...rated, gift({ name: 'Three', priority_rating: 3 })]);
    expect(tiers.map((t) => [t.key, names(t.gifts)])).toEqual([
      ['top', ['Five newer', 'Five']],
      ['strong', ['Four']],
      ['other', ['Three']],
      ['lower', ['Two', 'Unrated']],
    ]);
    expect(recommendationTiers([gift({ priority_rating: 3 })]).map((t) => t.key)).toEqual(['other']);
  });

  it('never changes a gift while ranking it', () => {
    const before = JSON.stringify(rated);
    sortGifts(rated, 'rating');
    recommendationTiers(rated);
    expect(JSON.stringify(rated)).toBe(before);
  });

  it('gift preparation lists the highest-rated ideas first', () => {
    const c = contact({ ...bdayIn(5) });
    const prep = giftPreparation(c, [
      gift({ name: 'Low', priority_rating: 1, created_at: '2026-01-01T00:00:00Z' }),
      gift({ name: 'Top', priority_rating: 5, created_at: '2026-01-02T00:00:00Z' }),
      gift({ name: 'Mid', priority_rating: 3, created_at: '2026-01-03T00:00:00Z' }),
    ], [], TODAY)!;
    expect(names(prep.ideas)).toEqual(['Top', 'Mid', 'Low']);
  });
});
