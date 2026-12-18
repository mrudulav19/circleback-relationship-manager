# Gift planner (Phase 6)

Save gift ideas for the people you care about, move them from idea to given, get reminded
before birthdays and keep a history of what you gave.

Code: [`src/utils/gifts.ts`](../src/utils/gifts.ts) (rules, tests in `gifts.test.ts`),
[`src/pages/GiftsPage.tsx`](../src/pages/GiftsPage.tsx), [`src/components/gifts/`](../src/components/gifts/),
migration [`20261217400000_gift_planner.sql`](../supabase/migrations/20261217400000_gift_planner.sql),
database tests [`gifts.test.sql`](../supabase/tests/database/gifts.test.sql).

## Fields

| Field | Rules |
|---|---|
| Contact | Required. Must be one of your own people (composite foreign key `(contact_id, user_id)`). |
| Gift name | 1–160 characters, trimmed, repeated spaces collapsed. |
| Description, notes | Optional, up to 2,000 characters each, trimmed. |
| Estimated price | Optional, 0 to 1,000,000, stored to the cent (`numeric(10,2)`). Shown in USD. |
| Status | `idea` → `planned` → `purchased` → `given`. Any status can be chosen in the form; the card button moves one step forward. |
| For occasion | Optional date the gift is meant for. The form offers the person's next birthday with one click. |
| Purchased on / Given on | Set by the database from the status (see below). Editable in the form; never in the future. |
| Date added | `created_at`. Set by the database; clients cannot change it. |

## Status dates

The `gift_ideas_normalize` trigger (mirrored by `applyStatusDates()` in the demo store):

| Status | `purchased_on` | `given_on` |
|---|---|---|
| idea, planned | cleared | cleared |
| purchased | kept, or the owner's **local** today | cleared |
| given | kept (never later than `given_on`), or `given_on` | kept, or the owner's local today |

"Today" is the owner's timezone from `profiles.timezone`, so a gift marked given at 11 pm in Kolkata
is dated that day. The `gift_ideas_status_dates` CHECK makes an inconsistent row impossible.

## Which gifts count for a birthday

For a person's **next** birthday `B` (29 Feb observed on 28 Feb in non-leap years):

- a gift whose occasion is `B` counts, whatever its status;
- a gift with another occasion date does not (e.g. a Christmas present);
- a gift without an occasion counts if it is still open (idea, planned, purchased) or was **given since the previous birthday**.
  Older given gifts are history.

Readiness: **Gift ready** if any counted gift is purchased or given, **N ideas** if only ideas or plans count,
**No gift yet** otherwise.

## Gift preparation

Shown on the Gift Planner (next 30 days), the Dashboard (next 14 days, not-ready only) and each contact profile.
A birthday is listed when the person's birthday schedule has a **Gift preparation** reminder, or when a gift counts for it.
Each entry shows days remaining, readiness, the gift names and the date of the next gift reminder.

`public.gift_preparation(p_within_days int default 30, p_on date default null)` returns the same list from the
database (`SECURITY INVOKER`: users see only their own people, the service role sees everyone, `anon` cannot call it).
The integration test checks that it agrees with `giftPreparationList()` row for row.

## Gift preparation reminders

The reminders come from the birthday schedules (Phase 5, [birthday-reminders.md](birthday-reminders.md)). By default best
friends and close family get a **Gift preparation** reminder 1 day before the birthday (spec scenario 3); any schedule can add
one 1–60 days before. Phase 6 adds:

- **Gift-aware text.** "Birthday tomorrow. 2 gift ideas not yet purchased: Glaze sampler and Socks." /
  "Seeds is ready to give." / "No gift saved yet – a card or a call counts too." Upcoming-birthday and birthday-today
  reminders mention saved or bought gifts too. The text is fixed when the reminder is created.
- **Completing.** Marking a gift purchased or given (or saving it as purchased/given) completes and marks read the person's
  open gift preparation reminders (`gift_ideas_after_change` trigger, mirrored by the demo store). A gift for a specific
  occasion only completes the reminder for that birthday.
- **Missed days still show once.** The Phase 5 catch-up applies: if nobody opens the app (or the Phase 8 job does not run)
  on the gift reminder day, the reminder still appears on a later day before the birthday, once, with the same dedupe key
  `gift_preparation:<contact>:<birthday>-d<days>`. On the birthday itself the "Birthday today" reminder takes over.
- `notify_gifts = false` stops gift preparation reminders; the planner and dashboard lists still show.

## Gift history

Given gifts, newest first, grouped by year on the Gift Planner with count and total, and listed on each contact's profile
with the date given. Gifts move back out of history if their status is changed.

## Privileges

Clients may insert `user_id, contact_id, name, description, estimated_price, status, notes, occasion_date, purchased_on, given_on`
and update the same columns except `user_id`. `id`, `created_at` and `updated_at` are server-only. RLS limits every row to its owner.

## Star ratings

Every gift idea has a **priority rating** of 1 to 5 stars, picked by the user when adding or editing it (there is no default):

| Stars | Meaning |
| --- | --- |
| 1 | Last choice. Not particularly suitable. |
| 2 | Low priority. There are better options. |
| 3 | Decent option. A reasonable gift. |
| 4 | Great option. Likely to be appreciated. |
| 5 | Top choice. You know they don't own it and believe they'd genuinely love it. |

- Stars on every gift card are clickable to change the rating later (keyboard: arrow keys).
- The Gift Planner sorts by **highest rated** by default (also newest first, or price), and filters by **star rating**, **purchase status**, person and search text. Filters live in the URL (`?rating=5&status=idea&sort=rating&person=…`).
- **Approaching birthday** (within 30 days): the contact profile groups the ideas for that birthday as Top recommendations (5★), Strong alternatives (4★), Other options (3★) and, further down, 1–2★ and unrated ideas. Gift preparation lists, reminders and emails name the highest-rated ideas first. Nothing is ever marked purchased automatically.
- Gifts saved before ratings existed show "Not rated yet" until rated.

## Shopping links

Each gift card has **Search on Amazon** (`https://www.amazon.in/s?k=…`) and **Search on Flipkart** (`https://www.flipkart.com/search?q=…`), built from the saved gift name with `encodeURIComponent` (`src/utils/shopping.ts`). They open in a new tab with `rel="noopener noreferrer"`. They are plain search links: no affiliate tags, no scraping, no prices or availability shown, and no URLs stored in the database.
