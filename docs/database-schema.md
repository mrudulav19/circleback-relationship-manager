# Database schema (planned for Phase 2)

The TypeScript types in `src/types/index.ts` already match these tables. The SQL
migration lands in `supabase/migrations/` in Phase 2.

```
auth.users ─1:1─ profiles
     │
     ├─1:1─ reminder_preferences
     ├─1:n─ contacts ─1:n─ interactions
     │          ├────1:n─ gift_ideas
     │          └────1:n─ notifications
```

| Table | Key columns |
|---|---|
| `profiles` | `id` (= auth.users.id), `display_name`, `timezone`, timestamps |
| `reminder_preferences` | `user_id` PK, `in_app_enabled`, `email_enabled`, `notify_*`, `due_soon_window_days`, `checkin_defaults jsonb`, `birthday_schedules jsonb` |
| `contacts` | `id`, `user_id`, `full_name`, `relationship_type` enum, `closeness_level 1–5`, `email`, `phone`, `birthday_month`, `birthday_day`, `birth_year`, `last_contacted_at date`, `checkin_interval_days`, `interests text[]`, `notes` |
| `interactions` | `id`, `user_id`, `contact_id` → contacts (cascade), `type` enum, `occurred_on date`, `notes` |
| `gift_ideas` | `id`, `user_id`, `contact_id` → contacts (cascade), `name`, `description`, `estimated_price numeric`, `status` enum, `notes`, `occasion_date` |
| `notifications` | `id`, `user_id`, `contact_id`, `type` enum, `title`, `body`, `due_on date`, `dedupe_key`, `read_at`, `completed_at`, `email_status` enum, `email_sent_at`, `email_error` |

Constraints and indexes planned:

- Check constraints: valid month/day, `closeness_level between 1 and 5`, `checkin_interval_days between 1 and 730`, `estimated_price >= 0`.
- Unique `(user_id, dedupe_key)` on notifications.
- Indexes on every `user_id`, `(contact_id, occurred_on desc)`, `(user_id, read_at)`, `(birthday_month, birthday_day)`.
- Trigger: after insert on interactions → move `contacts.last_contacted_at` forward.
- Trigger: on new auth user → create profile + default preferences.

Row Level Security: enabled on every table, with `user_id = auth.uid()` for select,
insert, update and delete. Child rows also check that the referenced contact belongs
to the same user.
