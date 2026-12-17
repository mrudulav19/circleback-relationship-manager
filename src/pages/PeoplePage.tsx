import { CheckCircle2, Plus, Search, SlidersHorizontal, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { clsx } from 'clsx';
import { RELATIONSHIP_TYPES } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { useContactInsights } from '@/hooks/useContactInsights';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Field';
import { ContactCard } from '@/components/contacts/ContactCard';
import { CLOSENESS_LABELS, RELATIONSHIP_LABELS, STATUS_LABELS } from '@/utils/labels';
import {
  activeFilterCount, EMPTY_FILTERS, FILTER_PARAM, filterContacts, filtersFromParams, interestCounts, type ContactFilters,
} from '@/utils/contacts';

const SORT_LABELS: Record<ContactFilters['sort'], string> = {
  attention: 'Needs attention',
  name: 'Name (A–Z)',
  closeness: 'Closest first',
  recent: 'Recently contacted',
  birthday: 'Next birthday',
  added: 'Recently added',
};

export function PeoplePage() {
  const insights = useContactInsights();
  const { today, contacts } = useAppData();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const [moreOpen, setMoreOpen] = useState(Boolean(filters.closeness || filters.birthday || filters.interest));
  const location = useLocation();
  const navigate = useNavigate();
  const deleted = (location.state as { deleted?: string } | null)?.deleted;

  // Debounced search box, so typing does not rewrite the URL on every key.
  const [q, setQ] = useState(filters.q);
  useEffect(() => setQ(filters.q), [filters.q]);
  useEffect(() => {
    if (q === filters.q) return;
    const t = setTimeout(() => update('q', q), 200);
    return () => clearTimeout(t);
    // Debounce runs on keystrokes only; a URL change already resets `q` above.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  function update<K extends keyof ContactFilters>(key: K, value: ContactFilters[K]) {
    const next = new URLSearchParams(params);
    const v = String(value ?? '');
    if (v && v !== String(EMPTY_FILTERS[key])) next.set(FILTER_PARAM[key], v);
    else next.delete(FILTER_PARAM[key]);
    setParams(next, { replace: true });
  }
  const clearAll = () => {
    setQ('');
    setParams(filters.sort === 'attention' ? {} : { sort: filters.sort }, { replace: true });
  };

  const filtered = useMemo(() => filterContacts(insights, filters, today), [insights, filters, today]);
  const interests = useMemo(() => interestCounts(contacts).slice(0, 12), [contacts]);
  const active = activeFilterCount(filters);

  const statusCounts = useMemo(() => {
    const base = filterContacts(insights, { ...filters, status: '' }, today);
    const c: Record<string, number> = { '': base.length };
    for (const s of ['on_track', 'due_soon', 'overdue']) c[s] = base.filter((i) => i.checkIn.status === s).length;
    return c;
  }, [insights, filters, today]);

  return (
    <>
      <PageHeader
        title="People"
        subtitle={`${insights.length} ${insights.length === 1 ? 'person' : 'people'} in your circle`}
        actions={<ButtonLink to="/people/new" icon={<Plus size={16} />}>Add person</ButtonLink>}
      />

      {deleted && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl bg-sage-50 px-4 py-3 text-sm text-sage-700 ring-1 ring-sage-100" role="status">
          <span className="flex items-center gap-2"><CheckCircle2 size={16} className="text-sage-600" /> {deleted} was removed from your circle.</span>
          <button className="rounded-full p-1 hover:bg-sage-100" aria-label="Dismiss" onClick={() => navigate(location.pathname + location.search, { replace: true, state: null })}>
            <X size={15} />
          </button>
        </div>
      )}

      {insights.length > 0 && (
        <div className="mb-6 space-y-4">
          <div className="grid grid-cols-[1fr_auto] gap-3 md:grid-cols-[1fr_12.5rem_12.5rem_auto]">
            <label className="relative">
              <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-400" />
              <input
                type="search"
                className="field pr-10 pl-10"
                placeholder="Search name, email, phone, interest or note…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setQ('')}
                aria-label="Search people"
              />
            </label>
            {/* On phones the selects wrap onto their own row; from md up they sit in the same row. */}
            <div className="order-last col-span-2 grid grid-cols-2 gap-3 md:order-none md:col-span-1 md:contents">
              <Select aria-label="Relationship" className="text-sm md:text-[15px]" value={filters.relationship} onChange={(e) => update('relationship', e.target.value as ContactFilters['relationship'])}>
                <option value="">All relationships</option>
                {RELATIONSHIP_TYPES.map((r) => <option key={r} value={r}>{RELATIONSHIP_LABELS[r]}</option>)}
              </Select>
              <Select aria-label="Sort by" className="text-sm md:text-[15px]" value={filters.sort} onChange={(e) => update('sort', e.target.value as ContactFilters['sort'])}>
                {Object.entries(SORT_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </Select>
            </div>
            <Button
              variant={moreOpen ? 'secondary' : 'ghost'}
              aria-expanded={moreOpen}
              aria-label="More filters"
              className="h-[46px] px-3.5 sm:px-5"
              onClick={() => setMoreOpen((o) => !o)}
              icon={<SlidersHorizontal size={16} />}
            >
              <span className="hidden sm:inline">Filters</span>
              {(filters.closeness || filters.birthday || filters.interest) && !moreOpen ? <span className="h-2 w-2 rounded-full bg-lavender-500" aria-hidden /> : null}
            </Button>
          </div>

          {moreOpen && (
            <div className="card grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
              <Select label="Closeness" name="min" value={String(filters.closeness)} onChange={(e) => update('closeness', Number(e.target.value) as ContactFilters['closeness'])}>
                <option value="0">Any closeness</option>
                {[5, 4, 3, 2].map((n) => <option key={n} value={n}>{CLOSENESS_LABELS[n]}{n < 5 ? ' or closer' : ''}</option>)}
              </Select>
              <Select label="Birthday" name="bday" value={filters.birthday} onChange={(e) => update('birthday', e.target.value as ContactFilters['birthday'])}>
                <option value="">Any</option>
                <option value="next_30">In the next 30 days</option>
                <option value="this_month">This month</option>
                <option value="missing">Birthday not saved</option>
              </Select>
              <div className="sm:col-span-2 lg:col-span-1">
                <p className="mb-1.5 text-sm font-medium text-ink-700">Interest</p>
                {interests.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {interests.map((t) => {
                      const on = filters.interest.toLowerCase() === t.name.toLowerCase();
                      return (
                        <button
                          key={t.name}
                          type="button"
                          aria-pressed={on}
                          onClick={() => update('interest', on ? '' : t.name)}
                          className={clsx('rounded-full px-2.5 py-1 text-xs ring-1 transition', on ? 'bg-lavender-600 text-white ring-lavender-600' : 'bg-white text-ink-700 ring-cream-300 hover:ring-lavender-200')}
                        >
                          {t.name} <span className="opacity-60">{t.count}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-ink-400">Add interests to people to filter by them.</p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {(['', 'overdue', 'due_soon', 'on_track'] as const).map((s) => (
              <button
                key={s || 'all'}
                type="button"
                aria-pressed={filters.status === s}
                onClick={() => update('status', s)}
                className={clsx(
                  'rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition',
                  filters.status === s ? 'bg-ink-900 text-white ring-ink-900' : 'bg-white text-ink-700 ring-cream-300 hover:ring-lavender-200',
                )}
              >
                {s ? STATUS_LABELS[s] : 'Everyone'} <span className="ml-1 opacity-60">{statusCounts[s]}</span>
              </button>
            ))}
            {active > 0 && (
              <button type="button" onClick={clearAll} className="ml-auto inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-900">
                <X size={14} /> Clear {active === 1 ? 'filter' : `${active} filters`}
              </button>
            )}
          </div>
          {active > 0 && (
            <p className="text-sm text-ink-500" aria-live="polite">
              Showing {filtered.length} of {insights.length}
            </p>
          )}
        </div>
      )}

      {filtered.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => <ContactCard key={item.contact.id} item={item} />)}
        </div>
      ) : (
        <Card>
          {insights.length ? (
            <EmptyState icon={<Search size={22} />} title="Nobody matches those filters" action={<Button variant="secondary" onClick={clearAll}>Clear filters</Button>}>
              Try a different search, or clear the filters to see everyone.
            </EmptyState>
          ) : (
            <EmptyState icon={<Users size={22} />} title="Your circle is empty" action={<ButtonLink to="/people/new" icon={<Plus size={16} />}>Add your first person</ButtonLink>}>
              Add the people you want to stay close to. CircleBack will remind you when it's time to reach out.
            </EmptyState>
          )}
        </Card>
      )}
    </>
  );
}
