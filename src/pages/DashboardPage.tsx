import { AlarmClock, CakeSlice, CalendarClock, Gift, MessageSquarePlus, Plus, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GiftPrepList } from '@/components/gifts/GiftPrepList';
import { giftPreparationList } from '@/utils/gifts';
import { useAppData } from '@/hooks/useAppData';
import { useContactInsights } from '@/hooks/useContactInsights';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatCard } from '@/components/ui/StatCard';
import { LogInteractionModal } from '@/components/interactions/LogInteractionModal';
import { Timeline } from '@/components/interactions/Timeline';
import { upcomingBirthdays } from '@/utils/birthdays';
import { formatDate, relativeDays } from '@/utils/dates';
import { isDueToday } from '@/utils/checkins';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function DashboardPage() {
  const { profile, contacts, interactions, gifts, today, contactById, logInteraction, prefs } = useAppData();
  const insights = useContactInsights();
  const [logFor, setLogFor] = useState<string | null>(null);

  const overdue = insights.filter((i) => i.checkIn.status === 'overdue').sort((a, b) => a.checkIn.daysUntil - b.checkIn.daysUntil);
  const dueToday = insights.filter((i) => isDueToday(i.checkIn));
  const needsAttention = [...overdue, ...insights.filter((i) => i.checkIn.status === 'due_soon').sort((a, b) => a.checkIn.daysUntil - b.checkIn.daysUntil)];
  const birthdays = useMemo(() => upcomingBirthdays(contacts, today, 30), [contacts, today]);

  // Gift prep: birthdays in the next 2 weeks that need a gift (schedule has a gift reminder,
  // or ideas are saved) and have nothing purchased or given yet. Same rules as the planner.
  const giftReminders = useMemo(
    () => giftPreparationList(contacts, gifts, prefs?.birthday_schedules ?? {}, today, 14).filter((p) => p.state !== 'ready'),
    [contacts, gifts, prefs, today],
  );

  const recent = [...interactions].sort((a, b) => b.occurred_on.localeCompare(a.occurred_on)).slice(0, 5);
  const first = profile?.display_name.split(' ')[0] ?? '';

  if (contacts.length === 0) {
    return (
      <Card className="mt-10">
        <EmptyState icon={<Users size={22} />} title={`Welcome${first ? `, ${first}` : ''}`} action={<ButtonLink to="/people/new" icon={<Plus size={16} />}>Add your first person</ButtonLink>}>
          Start with a few people you would love to stay closer to. CircleBack will gently remind you when it is time to reach out.
        </EmptyState>
      </Card>
    );
  }

  return (
    <>
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-sage-600">{formatDate(today, true)}</p>
          <h1 className="text-3xl font-medium sm:text-4xl">{greeting()}{first && `, ${first}`}</h1>
          <p className="mt-1 text-ink-500">
            {needsAttention.length ? `${needsAttention.length} ${needsAttention.length === 1 ? 'person' : 'people'} would love to hear from you.` : 'Everyone is in touch. Lovely work.'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={<MessageSquarePlus size={16} />} onClick={() => setLogFor('')}>Log interaction</Button>
          <ButtonLink to="/people/new" icon={<Plus size={16} />}>Add person</ButtonLink>
        </div>
      </header>

      <section className="mb-8 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-5 [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1">
        <StatCard label="People" value={contacts.length} icon={<Users size={18} />} tone="lavender" to="/people" />
        <StatCard label="Check-ins due today" value={dueToday.length} icon={<CalendarClock size={18} />} tone="sage" to="/people?status=due_soon" />
        <StatCard label="Overdue" value={overdue.length} icon={<AlarmClock size={18} />} tone="rose" to="/people?status=overdue" />
        <StatCard label="Birthdays" hint="next 30 days" value={birthdays.length} icon={<CakeSlice size={18} />} tone="peach" to="/birthdays" />
        <StatCard label="Gifts to prepare" value={giftReminders.length} icon={<Gift size={18} />} tone="lavender" to="/gifts" />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Reach out" subtitle="Overdue and coming up soon" action={<Link to="/people" className="text-sm text-lavender-600 hover:underline">All people</Link>} />
          {needsAttention.length === 0 ? (
            <EmptyState icon={<CalendarClock size={20} />} title="You're all caught up">No check-ins due in the next {prefs?.due_soon_window_days ?? 3} days.</EmptyState>
          ) : (
            <ul className="divide-y divide-cream-200">
              {needsAttention.slice(0, 6).map(({ contact: c, checkIn }) => (
                <li key={c.id} className="flex items-center gap-3 py-3">
                  <Avatar name={c.full_name} />
                  <Link to={`/people/${c.id}`} className="min-w-0 flex-1">
                    <p className="truncate font-medium hover:text-lavender-700">{c.full_name}</p>
                    <p className="text-sm text-ink-500">
                      {checkIn.nextCheckIn
                        ? checkIn.daysUntil < 0 ? `${Math.abs(checkIn.daysUntil)} days overdue` : `Check in ${relativeDays(checkIn.daysUntil)}`
                        : 'No contact logged yet'}
                    </p>
                  </Link>
                  <span className="hidden sm:block"><StatusBadge status={checkIn.status} /></span>
                  <Button size="sm" variant="secondary" onClick={() => setLogFor(c.id)}>Log</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Upcoming birthdays" subtitle="Next 30 days" action={<Link to="/birthdays" className="text-sm text-lavender-600 hover:underline">Calendar</Link>} />
          {birthdays.length === 0 ? (
            <EmptyState icon={<CakeSlice size={20} />} title="No birthdays soon" />
          ) : (
            <ul className="space-y-3">
              {birthdays.slice(0, 5).map((b) => (
                <li key={b.contact.id} className="flex items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-peach-50 text-peach-700">
                    <span className="text-[10px] font-semibold uppercase">{formatDate(b.date).split(' ')[0]}</span>
                    <span className="font-display text-lg leading-none">{formatDate(b.date).split(' ')[1]}</span>
                  </div>
                  <Link to={`/people/${b.contact.id}`} className="min-w-0 flex-1">
                    <p className="truncate font-medium hover:text-lavender-700">{b.contact.full_name}</p>
                    <p className="text-sm text-ink-500">{b.turning ? `Turning ${b.turning} · ` : ''}{relativeDays(b.daysUntil)}</p>
                  </Link>
                  {b.daysUntil === 0 && <Badge tone="peach">Today 🎉</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Gift preparation" subtitle="Birthdays in the next 2 weeks" action={<Link to="/gifts" className="text-sm text-lavender-600 hover:underline">Planner</Link>} />
          {giftReminders.length === 0 ? (
            <EmptyState icon={<Gift size={20} />} title="Nothing to prepare">Gifts for upcoming birthdays are sorted.</EmptyState>
          ) : (
            <GiftPrepList items={giftReminders} layout="list" />
          )}
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader title="Recent interactions" action={<Link to="/interactions" className="text-sm text-lavender-600 hover:underline">History</Link>} />
          {recent.length ? <Timeline items={recent} contactById={contactById} compact /> : <EmptyState icon={<MessageSquarePlus size={20} />} title="No interactions yet" />}
        </Card>
      </div>

      <LogInteractionModal
        open={logFor !== null}
        onClose={() => setLogFor(null)}
        contacts={contacts}
        contactId={logFor || undefined}
        today={today}
        onSubmit={logInteraction}
      />
    </>
  );
}
