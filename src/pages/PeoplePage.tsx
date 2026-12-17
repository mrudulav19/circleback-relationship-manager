import { Plus, Search, Users } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CheckInStatus, RelationshipType } from '@/types';
import { RELATIONSHIP_TYPES } from '@/types';
import { useContactInsights } from '@/hooks/useContactInsights';
import { ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Field';
import { ContactCard } from '@/components/contacts/ContactCard';
import { RELATIONSHIP_LABELS, STATUS_LABELS } from '@/utils/labels';
import { clsx } from 'clsx';

type Sort = 'attention' | 'name' | 'closeness' | 'recent';

export function PeoplePage() {
  const insights = useContactInsights();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const rel = (params.get('rel') ?? '') as RelationshipType | '';
  const status = (params.get('status') ?? '') as CheckInStatus | '';
  const sort = (params.get('sort') ?? 'attention') as Sort;

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = insights.filter(({ contact: c, checkIn }) => {
      if (rel && c.relationship_type !== rel) return false;
      if (status && checkIn.status !== status) return false;
      if (!term) return true;
      return [c.full_name, c.email ?? '', c.notes, ...c.interests].some((f) => f.toLowerCase().includes(term));
    });
    return list.sort((a, b) => {
      if (sort === 'name') return a.contact.full_name.localeCompare(b.contact.full_name);
      if (sort === 'closeness') return b.contact.closeness_level - a.contact.closeness_level || a.contact.full_name.localeCompare(b.contact.full_name);
      if (sort === 'recent') return (b.contact.last_contacted_at ?? '').localeCompare(a.contact.last_contacted_at ?? '');
      return a.checkIn.daysUntil - b.checkIn.daysUntil;
    });
  }, [insights, q, rel, status, sort]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { '': insights.length };
    for (const s of ['on_track', 'due_soon', 'overdue']) c[s] = insights.filter((i) => i.checkIn.status === s).length;
    return c;
  }, [insights]);

  return (
    <>
      <PageHeader title="People" subtitle={`${insights.length} ${insights.length === 1 ? 'person' : 'people'} in your circle`} actions={<ButtonLink to="/people/new" icon={<Plus size={16} />}>Add person</ButtonLink>} />

      <div className="mb-6 space-y-4">
        <div className="flex flex-col gap-3 md:flex-row">
          <label className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-400" />
            <input className="field pl-10" placeholder="Search by name, interest or note…" value={q} onChange={(e) => update('q', e.target.value)} aria-label="Search people" />
          </label>
          <div className="grid grid-cols-2 gap-3 md:w-96">
            <Select aria-label="Relationship" value={rel} onChange={(e) => update('rel', e.target.value)}>
              <option value="">All relationships</option>
              {RELATIONSHIP_TYPES.map((r) => <option key={r} value={r}>{RELATIONSHIP_LABELS[r]}</option>)}
            </Select>
            <Select aria-label="Sort" value={sort} onChange={(e) => update('sort', e.target.value === 'attention' ? '' : e.target.value)}>
              <option value="attention">Needs attention</option>
              <option value="name">Name</option>
              <option value="closeness">Closeness</option>
              <option value="recent">Recently contacted</option>
            </Select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['', 'overdue', 'due_soon', 'on_track'] as const).map((s) => (
            <button
              key={s || 'all'}
              onClick={() => update('status', s)}
              className={clsx(
                'rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition',
                status === s ? 'bg-ink-900 text-white ring-ink-900' : 'bg-white text-ink-700 ring-cream-300 hover:ring-lavender-200',
              )}
            >
              {s ? STATUS_LABELS[s] : 'Everyone'} <span className="ml-1 opacity-60">{counts[s]}</span>
            </button>
          ))}
        </div>
      </div>

      {filtered.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => <ContactCard key={item.contact.id} item={item} />)}
        </div>
      ) : (
        <Card>
          <EmptyState icon={<Users size={22} />} title={insights.length ? 'Nobody matches those filters' : 'Your circle is empty'} action={!insights.length && <ButtonLink to="/people/new" icon={<Plus size={16} />}>Add your first person</ButtonLink>}>
            {insights.length ? 'Try a different search or clear the filters.' : 'Add the people you want to stay close to.'}
          </EmptyState>
        </Card>
      )}
    </>
  );
}
