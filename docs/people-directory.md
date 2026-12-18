# People directory

Phase 3. Covers spec section 4C: add, view, edit and delete contacts, every contact field, search and filtering.

## Where the code lives

| Piece | File |
|---|---|
| Validation, normalisation, search, filters, sorting (pure, unit-tested) | `src/utils/contacts.ts`, `src/utils/contacts.test.ts` |
| Directory page (search, filters, empty states) | `src/pages/PeoplePage.tsx` |
| Add / edit form | `src/pages/ContactFormPage.tsx`, `src/components/contacts/ContactForm.tsx` |
| Interests chip input | `src/components/ui/TagInput.tsx` |
| Delete confirmation | `src/components/contacts/DeleteContactModal.tsx` |
| Supabase reads and writes, readable database errors | `src/services/supabaseStore.ts` |
| Database rules | `supabase/migrations/20261217100000_people_directory.sql`, `supabase/tests/database/contacts.test.sql` |

## Fields and rules

| Field | Rule (form, demo store and database agree) |
|---|---|
| Full name | Required, up to 120 characters; spaces trimmed and collapsed |
| Relationship | Family, Close friend, Friend, Colleague, Acquaintance. Changing it on a new contact sets the default check-in interval from Settings until the interval is edited by hand |
| Closeness | 1 to 5 hearts (Distant → Inner circle) |
| Email | Optional, must look like `name@example.com`, stored lower-case |
| Phone | Optional, digits, spaces and `+ ( ) - . /`, at least 3 digits, up to 40 characters |
| Birthday | Month and day together, must be a real date; 29 Feb allowed |
| Birth year | Optional (unknown years supported); needs the birthday, 1900 to this year, not in the future, and a leap year for 29 Feb |
| Last contacted | Optional date, not in the future |
| Check-in interval | Whole days, 1 to 730 |
| Interests | Up to 20, each up to 40 characters; duplicates ignoring case are dropped |
| Notes | Up to 5,000 characters |

The database repeats every rule as a CHECK constraint and normalises text in the
`contacts_normalize` trigger, so data stays clean even if another client writes it. Constraint
violations come back to the form as plain-English messages (`friendlyDbError` in `supabaseStore.ts`).

## Search and filters

- **Search** matches every word of the query against name, email, phone, interests and notes,
  ignoring case and accents ("zoe" finds "Zoë"). Number queries also match phone digits, so
  `5550102030` finds `+1 (555) 010-2030`.
- **Filters**: relationship, check-in status (chips with live counts), minimum closeness, birthday
  (next 30 days, this month, not saved) and interest (chips with how many people share each).
- **Sort**: needs attention (most overdue first), name, closest first, recently contacted, next
  birthday, recently added.
- Filters are kept in the URL query string (`?rel=family&status=overdue&min=4&bday=next_30&interest=Jazz&sort=name&q=…`), so the
  browser back button, bookmarks and shared links keep the view. Unknown values are ignored.

Search runs in the browser over the already-loaded contacts, which is instant for a personal
circle. `listContacts` pages through PostgREST's 1,000-row limit so large lists load completely.

## States

- **Loading**: a splash while the account's data loads; a "Try again" screen with the error if it fails.
- **Empty**: a first-run prompt to add the first person; a "Nobody matches" card with Clear filters.
- **Saving**: the submit button shows "Saving…" and is disabled; server errors appear above it and the form keeps its values.
- **Validation**: every field error at once, focus moves to the first one.
- **Unsaved changes**: Cancel asks before discarding, and closing the tab warns.
- **Possible duplicate**: a non-blocking note with a link when another contact has the same name.
- **Delete**: says how many interactions and gift ideas go with the person, shows "Deleting…", reports failures, then returns to the directory with a confirmation banner.

## Testing

```powershell
npm test                     # unit tests incl. src/utils/contacts.test.ts
npx supabase start           # needs Docker Desktop
npm run db:test              # pgTAP: rls.test.sql + contacts.test.sql
$env:SUPABASE_TEST_URL="http://127.0.0.1:54321"; $env:SUPABASE_TEST_KEY="<publishable key from supabase start>"; npm run test:integration
```

## Phone numbers and calling

- **Required.** A new contact cannot be saved without a phone number, and editing a contact applies the same check. The form has a country calling code picker (default: the region of the browser language) next to the number; a number typed with `+` or `00` wins over the picker and moves it.
- **Validated per country** with libphonenumber (`src/utils/phone.ts`, full metadata), and **stored in E.164** (`+919876543210`). The database accepts only E.164 (`contacts_phone_rules` trigger).
- **Older contacts** saved before numbers were required keep working (interactions, edits of other fields) until their number is changed. Their profile shows "Add their phone number", or asks to update an old-format number.
- **Profile → Call card:** the number, the country and its calling code, a **Call** link (`<a href="tel:+…">`, built only from a strict E.164 value) and **Copy number** (Clipboard API with a fallback; shows "Number copied"). Phones open the dialler with the number filled in; nothing dials automatically. Desktops open a calling app if one is configured, otherwise Copy number covers it. After pressing Call, "Log this call" opens the interaction form.
- Phone numbers are private to their owner through the existing Row Level Security on `contacts`.
