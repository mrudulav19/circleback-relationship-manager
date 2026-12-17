import { Gift, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { GiftIdea } from '@/types';
import { GIFT_STATUSES } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Field';
import { GiftFormModal } from '@/components/gifts/GiftFormModal';
import { GiftItem } from '@/components/gifts/GiftItem';
import { upcomingBirthdays } from '@/utils/birthdays';
import { formatPrice, GIFT_STATUS_LABELS } from '@/utils/labels';
import { relativeDays } from '@/utils/dates';
import { Link } from 'react-router-dom';

export function GiftsPage() {
  const { gifts, contacts, contactById, today, createGift, updateGift, deleteGift } = useAppData();
  const [who, setWho] = useState('');
  const [modal, setModal] = useState<{ open: boolean; gift?: GiftIdea }>({ open: false });

  const visible = useMemo(() => gifts.filter((g) => !who || g.contact_id === who), [gifts, who]);
  const active = GIFT_STATUSES.filter((s) => s !== 'given');
  const history = visible.filter((g) => g.status === 'given').sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const budget = visible.filter((g) => g.status === 'planned' || g.status === 'purchased').reduce((s, g) => s + (g.estimated_price ?? 0), 0);

  const soon = upcomingBirthdays(contacts, today, 30)
    .map((b) => ({ ...b, gifts: gifts.filter((g) => g.contact_id === b.contact.id && g.status !== 'given') }))
    .filter((b) => !b.gifts.some((g) => g.status === 'purchased'));

  return (
    <>
      <PageHeader
        title="Gift planner"
        subtitle={budget ? `${formatPrice(budget)} planned or purchased` : 'Thoughtful ideas, saved for the right moment.'}
        actions={<Button icon={<Plus size={16} />} onClick={() => setModal({ open: true })}>New gift idea</Button>}
      />

      {soon.length > 0 && (
        <Card className="mb-6 bg-lavender-50/70">
          <CardHeader title="Gift preparation" subtitle="Birthdays in the next 30 days without a purchased gift" />
          <div className="flex gap-3 overflow-x-auto pb-1">
            {soon.map((b) => (
              <Link key={b.contact.id} to={`/people/${b.contact.id}`} className="min-w-52 rounded-2xl bg-white p-4 ring-1 ring-lavender-100 hover:ring-lavender-200">
                <p className="font-medium">{b.contact.full_name}</p>
                <p className="text-sm text-lavender-700">Birthday {relativeDays(b.daysUntil)}</p>
                <p className="mt-1 text-xs text-ink-500">{b.gifts.length ? b.gifts.map((g) => g.name).join(', ') : 'No idea saved yet'}</p>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <div className="mb-5 md:max-w-xs">
        <Select aria-label="Filter by person" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Everyone</option>
          {[...contacts].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
        </Select>
      </div>

      {visible.length === 0 ? (
        <Card><EmptyState icon={<Gift size={22} />} title="No gift ideas yet" action={<Button icon={<Plus size={16} />} onClick={() => setModal({ open: true })}>Add an idea</Button>}>When someone mentions something they love, save it here.</EmptyState></Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          {active.map((status) => {
            const list = visible.filter((g) => g.status === status);
            return (
              <section key={status} className="rounded-[var(--radius-card)] bg-cream-200/40 p-3">
                <h2 className="mb-3 px-1 font-sans text-sm font-semibold text-ink-700">{GIFT_STATUS_LABELS[status]} <span className="font-normal text-ink-400">{list.length}</span></h2>
                <div className="space-y-3">
                  {list.map((g) => (
                    <GiftItem key={g.id} gift={g} contact={contactById(g.contact_id)} onAdvance={(s) => updateGift(g.id, { status: s })} onEdit={() => setModal({ open: true, gift: g })} onDelete={() => deleteGift(g.id)} />
                  ))}
                  {list.length === 0 && <p className="px-1 py-4 text-center text-sm text-ink-400">Nothing here</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {history.length > 0 && (
        <Card className="mt-6">
          <CardHeader title="Gift history" subtitle="Gifts you've given" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {history.map((g) => (
              <GiftItem key={g.id} gift={g} contact={contactById(g.contact_id)} onAdvance={() => {}} onEdit={() => setModal({ open: true, gift: g })} onDelete={() => deleteGift(g.id)} />
            ))}
          </div>
        </Card>
      )}

      <GiftFormModal
        open={modal.open}
        initial={modal.gift}
        onClose={() => setModal({ open: false })}
        contacts={contacts}
        contactId={who || undefined}
        onSubmit={(input) => (modal.gift ? updateGift(modal.gift.id, input) : createGift(input))}
      />
    </>
  );
}
