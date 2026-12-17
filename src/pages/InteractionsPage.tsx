import { MessageSquarePlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { InteractionType } from '@/types';
import { INTERACTION_TYPES } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Field';
import { LogInteractionModal } from '@/components/interactions/LogInteractionModal';
import { Timeline } from '@/components/interactions/Timeline';
import { INTERACTION_LABELS } from '@/utils/labels';

export function InteractionsPage() {
  const { interactions, contacts, contactById, today, logInteraction, deleteInteraction } = useAppData();
  const [type, setType] = useState<InteractionType | ''>('');
  const [who, setWho] = useState('');
  const [open, setOpen] = useState(false);

  const filtered = useMemo(
    () => interactions.filter((i) => (!type || i.type === type) && (!who || i.contact_id === who)),
    [interactions, type, who],
  );

  // Group by month for a calm, readable history.
  const groups = useMemo(() => {
    const m = new Map<string, typeof filtered>();
    for (const i of [...filtered].sort((a, b) => b.occurred_on.localeCompare(a.occurred_on))) {
      const key = i.occurred_on.slice(0, 7);
      m.set(key, [...(m.get(key) ?? []), i]);
    }
    return [...m.entries()];
  }, [filtered]);

  const monthLabel = (ym: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`));

  return (
    <>
      <PageHeader title="Interaction history" subtitle="Every call, message and meet-up, in one place." actions={<Button variant="sage" icon={<MessageSquarePlus size={16} />} onClick={() => setOpen(true)}>Log interaction</Button>} />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 md:max-w-xl">
        <Select aria-label="Filter by person" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Everyone</option>
          {[...contacts].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
        </Select>
        <Select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value as InteractionType | '')}>
          <option value="">All types</option>
          {INTERACTION_TYPES.map((t) => <option key={t} value={t}>{INTERACTION_LABELS[t]}</option>)}
        </Select>
      </div>
      {groups.length ? (
        <div className="space-y-6">
          {groups.map(([ym, items]) => (
            <Card key={ym}>
              <h2 className="mb-4 text-lg font-medium">{monthLabel(ym)} <span className="text-sm font-normal text-ink-400">· {items.length}</span></h2>
              <Timeline items={items} contactById={contactById} onDelete={deleteInteraction} />
            </Card>
          ))}
        </div>
      ) : (
        <Card><EmptyState icon={<MessageSquarePlus size={22} />} title="No interactions found">Log a call, message or meet-up to start the timeline.</EmptyState></Card>
      )}
      <LogInteractionModal open={open} onClose={() => setOpen(false)} contacts={contacts} contactId={who || undefined} today={today} onSubmit={logInteraction} />
    </>
  );
}
