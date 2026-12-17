import { clsx } from 'clsx';
import { BellRing, CakeSlice, ChevronLeft, ChevronRight, Settings2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { RelationshipType } from '@/types';
import { RELATIONSHIP_TYPES } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, RelationshipBadge } from '@/components/ui/Badge';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { birthdayInYear, birthdayPlan, describeDaysBefore, upcomingBirthdays } from '@/utils/birthdays';
import { formatDate, formatWeekday, parseISODate, relativeDays, toISODate } from '@/utils/dates';
import { NOTIFICATION_LABELS, RELATIONSHIP_LABELS } from '@/utils/labels';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WINDOWS = [
  { days: 30, label: '30 days' },
  { days: 90, label: '3 months' },
  { days: 365, label: '12 months' },
] as const;

export function BirthdaysPage() {
  const { contacts, today, prefs, profile } = useAppData();
  const t = parseISODate(today);
  const [cursor, setCursor] = useState({ year: t.year, month: t.month });
  const [windowDays, setWindowDays] = useState<number>(365);
  const [relFilter, setRelFilter] = useState<RelationshipType | 'all'>('all');

  const visible = useMemo(
    () => (relFilter === 'all' ? contacts : contacts.filter((c) => c.relationship_type === relFilter)),
    [contacts, relFilter],
  );
  const upcoming = useMemo(() => upcomingBirthdays(visible, today, windowDays), [visible, today, windowDays]);

  const cells = useMemo(() => {
    const { year, month } = cursor;
    const first = new Date(Date.UTC(year, month - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7; // Monday-first
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const byDate = new Map<string, typeof contacts>();
    for (const c of visible) {
      if (!c.birthday_month || !c.birthday_day || c.birthday_month !== month) continue;
      // 29 Feb lands on 28 Feb in non-leap years.
      const d = birthdayInYear(c.birthday_month, c.birthday_day, year);
      byDate.set(d, [...(byDate.get(d) ?? []), c]);
    }
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: days }, (_, i) => {
        const date = toISODate(year, month, i + 1);
        return { date, day: i + 1, people: byDate.get(date) ?? [] };
      }),
    ];
  }, [cursor, visible]);

  const shift = (delta: number) =>
    setCursor(({ year, month }) => {
      const m = month + delta;
      return m < 1 ? { year: year - 1, month: 12 } : m > 12 ? { year: year + 1, month: 1 } : { year, month: m };
    });

  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(cursor.year, cursor.month - 1, 1)),
  );
  const withoutBirthday = visible.filter((c) => !c.birthday_month).length;
  const thisMonthCount = cells.reduce((n, c) => n + (c?.people.length ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Birthdays"
        subtitle={`Every year, right on time. Dates follow your timezone${profile ? ` (${profile.timezone.replace(/_/g, ' ')})` : ''}.`}
      />

      <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by relationship">
        {(['all', ...RELATIONSHIP_TYPES] as const).map((r) => (
          <button
            key={r}
            onClick={() => setRelFilter(r)}
            aria-pressed={relFilter === r}
            className={clsx(
              'rounded-full px-3 py-1 text-sm ring-1 transition',
              relFilter === r ? 'bg-lavender-600 text-white ring-lavender-600' : 'bg-white/70 text-ink-700 ring-cream-300 hover:bg-cream-200/60',
            )}
          >
            {r === 'all' ? 'Everyone' : RELATIONSHIP_LABELS[r]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-medium">{monthName}</h2>
              <p className="text-xs text-ink-400">{thisMonthCount ? `${thisMonthCount} birthday${thisMonthCount > 1 ? 's' : ''}` : 'No birthdays this month'}</p>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setCursor({ year: t.year, month: t.month })} className="rounded-full px-3 py-1 text-sm text-ink-500 hover:bg-cream-200">Today</button>
              <button onClick={() => shift(-1)} className="rounded-full p-1.5 hover:bg-cream-200" aria-label="Previous month"><ChevronLeft size={18} /></button>
              <button onClick={() => shift(1)} className="rounded-full p-1.5 hover:bg-cream-200" aria-label="Next month"><ChevronRight size={18} /></button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-ink-400">
            {WEEKDAYS.map((d) => <div key={d} className="py-1">{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell, i) =>
              cell ? (
                <div
                  key={cell.date}
                  data-testid={`day-${cell.date}`}
                  className={clsx(
                    'flex min-h-16 flex-col items-center rounded-xl p-1 text-sm sm:min-h-20',
                    cell.people.length ? 'bg-peach-50' : 'bg-cream-50',
                    cell.date === today && 'ring-2 ring-lavender-400',
                  )}
                >
                  <span className={clsx('text-xs', cell.date === today ? 'font-semibold text-lavender-700' : 'text-ink-500')}>{cell.day}</span>
                  <div className="mt-1 flex flex-wrap justify-center gap-0.5">
                    {cell.people.map((p) => (
                      <Link
                        key={p.id}
                        to={`/people/${p.id}`}
                        title={`${p.full_name}${p.birthday_month === 2 && p.birthday_day === 29 && cell.day === 28 ? ' (born 29 Feb)' : ''}`}
                        className="transition hover:scale-110"
                      >
                        <Avatar name={p.full_name} size="sm" />
                      </Link>
                    ))}
                  </div>
                </div>
              ) : (
                <div key={`pad-${i}`} />
              ),
            )}
          </div>
          <p className="mt-3 text-xs text-ink-400">29 February birthdays are celebrated on 28 February in non-leap years.</p>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title="Coming up"
            action={
              <select
                aria-label="Show birthdays within"
                className="field w-auto py-1 text-sm"
                value={windowDays}
                onChange={(e) => setWindowDays(Number(e.target.value))}
              >
                {WINDOWS.map((w) => <option key={w.days} value={w.days}>Next {w.label}</option>)}
              </select>
            }
          />
          {upcoming.length ? (
            <ul className="space-y-1" aria-label="Upcoming birthdays">
              {upcoming.map((b) => {
                const plan = prefs ? birthdayPlan(b.date, b.daysUntil, prefs.birthday_schedules[b.contact.relationship_type] ?? []) : null;
                return (
                  <li key={b.contact.id}>
                    <Link to={`/people/${b.contact.id}`} className="flex items-start gap-3 rounded-2xl p-2.5 transition hover:bg-cream-50">
                      <div
                        className={clsx(
                          'flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl',
                          b.daysUntil <= 7 ? 'bg-peach-100 text-peach-700' : 'bg-cream-200/70 text-ink-700',
                        )}
                        aria-label={`${b.daysUntil} days remaining`}
                      >
                        <span className="font-display text-lg leading-none">{b.daysUntil}</span>
                        <span className="text-[10px]">{b.daysUntil === 1 ? 'day' : 'days'}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-medium">{b.contact.full_name}</p>
                          {b.daysUntil === 0 && <Badge tone="peach">Today</Badge>}
                        </div>
                        <p className="text-sm text-ink-500">
                          {formatWeekday(b.date).slice(0, 3)}, {formatDate(b.date)} · {relativeDays(b.daysUntil)}
                          {b.turning ? ` · turning ${b.turning}` : ''}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <RelationshipBadge type={b.contact.relationship_type} />
                          {plan && (
                            <span className={clsx('text-xs', plan.current ? 'font-medium text-lavender-700' : 'text-ink-500')}>
                              {plan.purpose}
                            </span>
                          )}
                        </div>
                        {plan?.next && (
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-400">
                            <BellRing size={12} /> Next: {NOTIFICATION_LABELS[plan.next.kind].toLowerCase()} on {formatDate(plan.next.on)}
                          </p>
                        )}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={<CakeSlice size={20} />} title={contacts.some((c) => c.birthday_month) ? 'Nothing in this window' : 'No birthdays saved'}>
              {contacts.some((c) => c.birthday_month) ? 'Try a longer window or another relationship type.' : "Add a birthday to someone's profile to see it here."}
            </EmptyState>
          )}
          {withoutBirthday > 0 && (
            <p className="mt-4 text-xs text-ink-400">
              {withoutBirthday} {withoutBirthday === 1 ? 'person has' : 'people have'} no birthday saved.
            </p>
          )}
        </Card>
      </div>

      {prefs && (
        <Card className="mt-6">
          <CardHeader
            title="Your reminder schedule"
            subtitle={prefs.notify_birthdays ? 'When CircleBack reminds you, by relationship.' : 'Birthday reminders are turned off in Settings.'}
            action={
              <Link to="/settings#birthday-schedules" className="inline-flex items-center gap-1 text-sm text-lavender-600 hover:underline">
                <Settings2 size={14} /> Customise
              </Link>
            }
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {RELATIONSHIP_TYPES.map((r) => {
              const rules = [...(prefs.birthday_schedules[r] ?? [])].sort((a, b) => b.days_before - a.days_before);
              return (
                <div key={r} className="rounded-2xl bg-cream-50 p-3 ring-1 ring-cream-300/60">
                  <p className="mb-1.5 text-sm font-medium">{RELATIONSHIP_LABELS[r]}</p>
                  {rules.length ? (
                    <ul className="space-y-1 text-xs text-ink-500">
                      {rules.map((rule) => (
                        <li key={rule.days_before}>
                          <span className="text-ink-700">{describeDaysBefore(rule.days_before)}</span> · {NOTIFICATION_LABELS[rule.kind].toLowerCase()}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-ink-400">No reminders</p>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </>
  );
}
