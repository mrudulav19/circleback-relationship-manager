import { Gift, History, Plus, Search } from 'lucide-react';
import { clsx } from 'clsx';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { GiftIdea, GiftStatus } from '@/types';
import { GIFT_RATINGS, GIFT_STATUSES } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Field';
import { DeleteGiftModal } from '@/components/gifts/DeleteGiftModal';
import { GiftFormModal } from '@/components/gifts/GiftFormModal';
import { GiftItem } from '@/components/gifts/GiftItem';
import { GiftPrepList } from '@/components/gifts/GiftPrepList';
import {
  countLabel, filterGifts, GIFT_PREP_DAYS, GIFT_RATING_INFO, GIFT_SORT_LABELS, giftHistory, giftPreparationList, searchGifts, sortGifts, sumPrices,
  type GiftRatingFilter, type GiftSort,
} from '@/utils/gifts';
import { formatPrice, GIFT_STATUS_LABELS } from '@/utils/labels';

const BOARD: GiftStatus[] = ['idea', 'planned', 'purchased'];
const RATING_FILTERS: GiftRatingFilter[] = ['', '5', '4', '3', '2', '1', 'unrated'];
const SORTS = Object.keys(GIFT_SORT_LABELS) as GiftSort[];
const pick = <T extends string>(v: string | null, allowed: readonly T[], fallback: T): T => (v !== null && allowed.includes(v as T) ? (v as T) : fallback);

export function GiftsPage() {
  const { gifts, contacts, contactById, today, prefs, createGift, updateGift, deleteGift } = useAppData();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [modal, setModal] = useState<{ open: boolean; gift?: GiftIdea }>({ open: false });
  const [toDelete, setToDelete] = useState<GiftIdea | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // ?person=<id> so a contact profile can link straight to their gifts.
  const who = contactById(params.get('person') ?? '') ? params.get('person')! : '';
  // Rating, status and sort live in the URL too, so a filtered view can be bookmarked.
  const rating = pick<GiftRatingFilter>(params.get('rating'), RATING_FILTERS, '');
  const status = pick<GiftStatus | ''>(params.get('status'), ['', ...GIFT_STATUSES], '');
  const sort = pick<GiftSort>(params.get('sort'), SORTS, 'rating');
  const setParam = (key: string, value: string, dflt = '') => {
    const next = new URLSearchParams(params);
    if (value && value !== dflt) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const setWho = (id: string) => setParam('person', id);

  const visible = useMemo(
    () => sortGifts(
      filterGifts(searchGifts(gifts.filter((g) => !who || g.contact_id === who), q, (id) => contactById(id)?.full_name), { rating, status }),
      sort,
    ),
    [gifts, who, q, contactById, rating, status, sort],
  );
  const history = useMemo(() => giftHistory(visible), [visible]);
  const historyByYear = useMemo(() => {
    const m = new Map<string, GiftIdea[]>();
    for (const g of history) {
      const y = (g.given_on ?? g.updated_at).slice(0, 4);
      m.set(y, [...(m.get(y) ?? []), g]);
    }
    return [...m.entries()];
  }, [history]);
  const prep = useMemo(
    () => giftPreparationList(who ? contacts.filter((c) => c.id === who) : contacts, gifts, prefs?.birthday_schedules ?? {}, today, GIFT_PREP_DAYS),
    [contacts, gifts, prefs, today, who],
  );
  const committed = gifts.filter((g) => g.status === 'planned' || g.status === 'purchased');
  const filtering = Boolean(q.trim() || who || rating || status);
  const columns = BOARD.filter((s) => !status || s === status);

  const rate = async (g: GiftIdea, r: GiftIdea['priority_rating']) => {
    await updateGift(g.id, { priority_rating: r });
  };
  const advance = async (g: GiftIdea, next: GiftStatus) => {
    setActionError(null);
    try {
      await updateGift(g.id, { status: next });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not update the gift');
    }
  };

  return (
    <>
      <PageHeader
        title="Gift planner"
        subtitle={committed.length ? `${formatPrice(sumPrices(committed))} planned or purchased` : 'Thoughtful ideas, saved for the right moment.'}
        actions={<Button icon={<Plus size={16} />} onClick={() => setModal({ open: true })} disabled={!contacts.length}>New gift idea</Button>}
      />

      {prep.length > 0 && (
        <Card className="mb-6 bg-lavender-50/70">
          <CardHeader title="Gift preparation" subtitle={`Birthdays in the next ${GIFT_PREP_DAYS} days`} />
          <GiftPrepList items={prep} />
        </Card>
      )}

      <div className="mb-3 grid gap-3 md:grid-cols-[1fr_14rem]">
        <label className="relative">
          <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-400" />
          <input type="search" className="field pl-10" placeholder="Search gifts, notes or names…" value={q}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ('')} aria-label="Search gifts" />
        </label>
        <Select aria-label="Filter by person" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Everyone</option>
          {[...contacts].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
        </Select>
      </div>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Select aria-label="Filter by star rating" value={rating} onChange={(e) => setParam('rating', e.target.value)}>
          <option value="">Any rating</option>
          {[...GIFT_RATINGS].reverse().map((r) => (
            <option key={r} value={r}>{'★'.repeat(r)}{'☆'.repeat(5 - r)} {GIFT_RATING_INFO[r].label}</option>
          ))}
          <option value="unrated">Not rated yet</option>
        </Select>
        <Select aria-label="Filter by purchase status" value={status} onChange={(e) => setParam('status', e.target.value)}>
          <option value="">Any status</option>
          {GIFT_STATUSES.map((s) => <option key={s} value={s}>{GIFT_STATUS_LABELS[s]}</option>)}
        </Select>
        <Select aria-label="Sort gifts" value={sort} onChange={(e) => setParam('sort', e.target.value, 'rating')}>
          {SORTS.map((s) => <option key={s} value={s}>Sort: {GIFT_SORT_LABELS[s]}</option>)}
        </Select>
      </div>

      {filtering && (
        <p className="mb-4 text-sm text-ink-500" aria-live="polite">
          {countLabel(visible.length, 'gift')} of {gifts.length}
          {' · '}
          <button className="text-lavender-600 hover:underline" onClick={() => { setQ(''); setParams(sort === 'rating' ? {} : { sort }, { replace: true }); }}>Clear filters</button>
        </p>
      )}
      {actionError && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{actionError}</p>}

      {visible.length === 0 ? (
        <Card>
          {filtering ? (
            <EmptyState icon={<Search size={22} />} title="No gifts match">Try another search or clear the filters.</EmptyState>
          ) : (
            <EmptyState icon={<Gift size={22} />} title="No gift ideas yet" action={contacts.length ? <Button icon={<Plus size={16} />} onClick={() => setModal({ open: true })}>Add an idea</Button> : undefined}>
              {contacts.length ? 'When someone mentions something they love, save it here.' : 'Add a person first, then save gift ideas for them.'}
            </EmptyState>
          )}
        </Card>
      ) : columns.length > 0 && (
        <div className={clsx('grid grid-cols-1 gap-5', columns.length > 1 && 'md:grid-cols-3')}>
          {columns.map((col) => {
            // Already sorted (highest rated first by default).
            const list = visible.filter((g) => g.status === col);
            return (
              <section key={col} className="rounded-[var(--radius-card)] bg-cream-200/40 p-3" aria-label={GIFT_STATUS_LABELS[col]}>
                <h2 className="mb-3 flex items-baseline justify-between px-1 font-sans text-sm font-semibold text-ink-700">
                  <span>{GIFT_STATUS_LABELS[col]} <span className="font-normal text-ink-400">{list.length}</span></span>
                  {list.some((g) => g.estimated_price !== null) && <span className="font-normal text-ink-400">{formatPrice(sumPrices(list))}</span>}
                </h2>
                <div className={clsx(columns.length > 1 ? 'space-y-3' : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3')}>
                  {list.map((g) => (
                    <GiftItem key={g.id} gift={g} contact={contactById(g.contact_id)} onAdvance={(s) => advance(g, s)} onRate={(r) => rate(g, r)}
                      onEdit={() => setModal({ open: true, gift: g })} onDelete={() => setToDelete(g)} />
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
          <CardHeader title="Gift history" subtitle={`${countLabel(history.length, 'gift')} given · ${formatPrice(sumPrices(history))}`} />
          <div className="space-y-5">
            {historyByYear.map(([year, items]) => (
              <section key={year}>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink-700"><History size={14} /> {year} <span className="font-normal text-ink-400">· {items.length}</span></h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((g) => (
                    <GiftItem key={g.id} gift={g} contact={contactById(g.contact_id)} onRate={(r) => rate(g, r)} onEdit={() => setModal({ open: true, gift: g })} onDelete={() => setToDelete(g)} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Card>
      )}

      <GiftFormModal
        open={modal.open}
        initial={modal.gift}
        onClose={() => setModal({ open: false })}
        contacts={contacts}
        defaultContactId={who || undefined}
        today={today}
        onSubmit={(input) => (modal.gift ? updateGift(modal.gift.id, input) : createGift(input))}
      />
      <DeleteGiftModal gift={toDelete} onClose={() => setToDelete(null)} onConfirm={(g) => deleteGift(g.id)} />
    </>
  );
}
