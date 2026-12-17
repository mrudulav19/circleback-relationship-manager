import { clsx } from 'clsx';
import { CakeSlice, ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAppData } from '@/hooks/useAppData';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, RelationshipBadge } from '@/components/ui/Badge';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { birthdayInYear, birthdayPurpose, upcomingBirthdays } from '@/utils/birthdays';
import { formatDate, parseISODate, relativeDays, toISODate } from '@/utils/dates';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function BirthdaysPage() {
  const { contacts, today, prefs } = useAppData();
  const t = parseISODate(today);
  const [cursor, setCursor] = useState({ year: t.year, month: t.month });

  const upcoming = useMemo(() => upcomingBirthdays(contacts, today, 365), [contacts, today]);

  const cells = useMemo(() => {
    const { year, month } = cursor;
    const first = new Date(Date.UTC(year, month - 1, 1));
    const lead = (first.getUTCDay() + 6) % 7; // Monday-first
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const byDate = new Map<string, typeof contacts>();
    for (const c of contacts) {
      if (!c.birthday_month || !c.birthday_day || c.birthday_month !== month) continue;
      const d = birthdayInYear(c.birthday_month, c.birthday_day, year);
      if (parseISODate(d).month !== month) continue;
      byDate.set(d, [...(byDate.get(d) ?? []), c]);
    }
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: days }, (_, i) => {
        const date = toISODate(year, month, i + 1);
        return { date, day: i + 1, people: byDate.get(date) ?? [] };
      }),
    ];
  }, [cursor, contacts]);

  const shift = (delta: number) =>
    setCursor(({ year, month }) => {
      const m = month + delta;
      return m < 1 ? { year: year - 1, month: 12 } : m > 12 ? { year: year + 1, month: 1 } : { year, month: m };
    });

  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(cursor.year, cursor.month - 1, 1)));
  const withoutBirthday = contacts.filter((c) => !c.birthday_month).length;

  return (
    <>
      <PageHeader title="Birthdays" subtitle="Every year, right on time." />
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-medium">{monthName}</h2>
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
                  className={clsx(
                    'flex min-h-16 flex-col items-center rounded-xl p-1 text-sm sm:min-h-20',
                    cell.people.length ? 'bg-peach-50' : 'bg-cream-50',
                    cell.date === today && 'ring-2 ring-lavender-400',
                  )}
                >
                  <span className={clsx('text-xs', cell.date === today ? 'font-semibold text-lavender-700' : 'text-ink-500')}>{cell.day}</span>
                  <div className="mt-1 flex flex-wrap justify-center gap-0.5">
                    {cell.people.map((p) => (
                      <Link key={p.id} to={`/people/${p.id}`} title={p.full_name} className="transition hover:scale-110">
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
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Coming up" subtitle="Next 12 months" />
          {upcoming.length ? (
            <ul className="space-y-1">
              {upcoming.slice(0, 12).map((b) => (
                <li key={b.contact.id}>
                  <Link to={`/people/${b.contact.id}`} className="flex items-center gap-3 rounded-2xl p-2.5 transition hover:bg-cream-50">
                    <div className={clsx('flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl', b.daysUntil <= 7 ? 'bg-peach-100 text-peach-700' : 'bg-cream-200/70 text-ink-700')}>
                      <span className="font-display text-lg leading-none">{b.daysUntil}</span>
                      <span className="text-[10px]">{b.daysUntil === 1 ? 'day' : 'days'}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate font-medium">{b.contact.full_name}</p>
                        {b.daysUntil === 0 && <Badge tone="peach">Today</Badge>}
                      </div>
                      <p className="text-sm text-ink-500">{formatDate(b.date)} · {relativeDays(b.daysUntil)}{b.turning ? ` · turning ${b.turning}` : ''}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <RelationshipBadge type={b.contact.relationship_type} />
                        {prefs && <span className="text-xs text-ink-400">{birthdayPurpose(b.daysUntil, prefs.birthday_schedules[b.contact.relationship_type])}</span>}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<CakeSlice size={20} />} title="No birthdays saved">Add a birthday to someone's profile to see it here.</EmptyState>
          )}
          {withoutBirthday > 0 && <p className="mt-4 text-xs text-ink-400">{withoutBirthday} {withoutBirthday === 1 ? 'person has' : 'people have'} no birthday saved.</p>}
        </Card>
      </div>
    </>
  );
}
