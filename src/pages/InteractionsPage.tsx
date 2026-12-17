import type { ReactNode } from 'react';
import { CalendarDays, MessageSquarePlus, Search, Sparkles, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { InteractionType } from '@/types';
import { INTERACTION_TYPES } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Field';
import { EditableTimeline } from '@/components/interactions/EditableTimeline';
import { INTERACTION_ICONS, LogInteractionModal } from '@/components/interactions/LogInteractionModal';
import {
  filterInteractions, groupByMonth, summarizeInteractions, type HistoryPeriod, type InteractionFilters,
} from '@/utils/interactions';
import { INTERACTION_LABELS } from '@/utils/labels';

const PERIODS: { value: HistoryPeriod; label: string }[] = [
  { value: '', label: 'All time' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 3 months' },
  { value: '365', label: 'Last 12 months' },
];

const monthLabel = (ym: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`));

function MiniStat({ icon, value, label }: { icon: ReactNode; value: ReactNode; label: string }) {
  return (
    <div className="card flex items-center gap-3 p-3 sm:p-4">
      <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sage-50 text-sage-600 sm:flex">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate font-display text-xl leading-none text-ink-900 sm:text-2xl">{value}</span>
        <span className="mt-1 block text-xs text-ink-500 sm:text-sm">{label}</span>
      </span>
    </div>
  );
}

export function InteractionsPage() {
  const { interactions, contacts, contactById, today, logInteraction } = useAppData();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  // Person, type and period live in the URL so a profile can link to "?person=<id>".
  const filters: InteractionFilters = {
    q,
    contactId: params.get('person') ?? '',
    type: (INTERACTION_TYPES as readonly string[]).includes(params.get('type') ?? '') ? (params.get('type') as InteractionType) : '',
    period: (['30', '90', '365'] as const).find((p) => p === params.get('period')) ?? '',
  };
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const nameOf = (id: string) => contactById(id)?.full_name ?? '';
  const filtered = useMemo(
    () => filterInteractions(interactions, filters, today, nameOf),
    [interactions, filters.q, filters.contactId, filters.type, filters.period, today, contacts],
  );
  const groups = useMemo(() => groupByMonth(filtered), [filtered]);
  const summary = useMemo(() => summarizeInteractions(interactions, today), [interactions, today]);
  const filtering = Boolean(filters.q.trim() || filters.contactId || filters.type || filters.period);
  const FavIcon = summary.favouriteType ? INTERACTION_ICONS[summary.favouriteType] : Sparkles;

  return (
    <>
      <PageHeader
        title="Interaction history"
        subtitle="Every call, message and meet-up, in one place."
        actions={<Button variant="sage" icon={<MessageSquarePlus size={16} />} onClick={() => setOpen(true)} disabled={!contacts.length}>Log interaction</Button>}
      />

      {interactions.length > 0 && (
        <div className="mb-6 grid grid-cols-3 gap-2 sm:gap-3">
          <MiniStat icon={<CalendarDays size={18} />} value={summary.last30Days} label="in the last 30 days" />
          <MiniStat icon={<Users size={18} />} value={summary.peopleReached30Days} label={`${summary.peopleReached30Days === 1 ? 'person' : 'people'} reached in 30 days`} />
          <MiniStat icon={<FavIcon size={18} />} value={summary.favouriteType ? INTERACTION_LABELS[summary.favouriteType] : '–'} label="most common way to connect" />
        </div>
      )}

      <div className="mb-6 grid gap-3 md:grid-cols-[1fr_12rem_11rem_11rem]">
        <label className="relative">
          <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-400" />
          <input
            type="search"
            className="field pl-10"
            placeholder="Search notes or names…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQ('')}
            aria-label="Search interactions"
          />
        </label>
        <div className="grid grid-cols-2 gap-3 md:contents">
          <div className="col-span-2 md:col-span-1">
            <Select aria-label="Filter by person" value={filters.contactId} onChange={(e) => setParam('person', e.target.value)}>
              <option value="">Everyone</option>
              {[...contacts].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
            </Select>
          </div>
          <Select aria-label="Filter by type" value={filters.type} onChange={(e) => setParam('type', e.target.value)}>
            <option value="">All types</option>
            {INTERACTION_TYPES.map((t) => <option key={t} value={t}>{INTERACTION_LABELS[t]}</option>)}
          </Select>
          <Select aria-label="Filter by period" value={filters.period} onChange={(e) => setParam('period', e.target.value)}>
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </div>
      </div>

      {filtering && (
        <p className="mb-4 text-sm text-ink-500" aria-live="polite">
          {filtered.length} of {interactions.length} interaction{interactions.length === 1 ? '' : 's'}
          {' · '}
          <button className="text-lavender-600 hover:underline" onClick={() => { setQ(''); setParams(new URLSearchParams(), { replace: true }); }}>Clear filters</button>
        </p>
      )}

      {groups.length ? (
        <div className="space-y-6">
          {groups.map(([ym, items]) => (
            <Card key={ym}>
              <h2 className="mb-4 text-lg font-medium">{monthLabel(ym)} <span className="text-sm font-normal text-ink-400">· {items.length}</span></h2>
              <EditableTimeline items={items} showPerson />
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          {filtering ? (
            <EmptyState icon={<Search size={22} />} title="Nothing matches those filters">Try another person, type or period.</EmptyState>
          ) : (
            <EmptyState icon={<MessageSquarePlus size={22} />} title="No interactions yet">
              {contacts.length ? 'Log a call, message or meet-up to start the timeline.' : 'Add someone to your people first, then log your conversations here.'}
            </EmptyState>
          )}
        </Card>
      )}
      <LogInteractionModal open={open} onClose={() => setOpen(false)} contacts={contacts} today={today} onSubmit={logInteraction}
        defaultContactId={filters.contactId || undefined} />
    </>
  );
}
