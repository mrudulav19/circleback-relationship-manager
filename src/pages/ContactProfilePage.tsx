import { ArrowLeft, CakeSlice, Gift, Mail, MessageSquarePlus, Pencil, Phone, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { GiftIdea, InteractionType } from '@/types';
import { INTERACTION_TYPES } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, RelationshipBadge, StatusBadge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { DeleteContactModal } from '@/components/contacts/DeleteContactModal';
import { ClosenessHearts } from '@/components/contacts/ClosenessPicker';
import { INTERACTION_ICONS, LogInteractionModal } from '@/components/interactions/LogInteractionModal';
import { EditableTimeline } from '@/components/interactions/EditableTimeline';
import { CheckInProgress } from '@/components/interactions/CheckInProgress';
import { GiftFormModal } from '@/components/gifts/GiftFormModal';
import { GiftItem } from '@/components/gifts/GiftItem';
import { getCheckInInfo } from '@/utils/checkins';
import { birthdayPlan, getUpcomingBirthday } from '@/utils/birthdays';
import { formatDate, formatMonthDay, relativeDays } from '@/utils/dates';
import { CLOSENESS_LABELS, INTERACTION_LABELS } from '@/utils/labels';
import { NotFoundPage } from './NotFoundPage';

export function ContactProfilePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const data = useAppData();
  const { contactById, interactions, gifts, today, prefs, contacts } = data;
  const [logOpen, setLogOpen] = useState(false);
  const [logType, setLogType] = useState<InteractionType | undefined>();
  const openLog = (t?: InteractionType) => { setLogType(t); setLogOpen(true); };
  const [giftModal, setGiftModal] = useState<{ open: boolean; gift?: GiftIdea }>({ open: false });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removing, setRemoving] = useState(false);

  const c = contactById(id);
  // While a delete is finishing the contact is already gone from state: render nothing, not a 404.
  if (!c) return removing ? null : <NotFoundPage />;

  const checkIn = getCheckInInfo(c, today, prefs?.due_soon_window_days);
  const bday = getUpcomingBirthday(c, today);
  const history = interactions.filter((i) => i.contact_id === c.id);
  const theirGifts = gifts.filter((g) => g.contact_id === c.id).sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <>
      <Link to="/people" className="mb-5 inline-flex items-center gap-1.5 text-sm text-ink-500 hover:text-ink-900">
        <ArrowLeft size={15} /> People
      </Link>

      <div className="card mb-6 overflow-hidden">
        <div className="h-20 bg-gradient-to-r from-lavender-100 via-cream-200 to-sage-100" />
        <div className="flex flex-col gap-5 px-5 pb-6 sm:flex-row sm:items-end sm:px-7">
          <div className="-mt-10 rounded-full ring-4 ring-cream-50"><Avatar name={c.full_name} size="xl" /></div>
          <div className="flex-1">
            <h1 className="text-3xl font-medium">{c.full_name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
              <RelationshipBadge type={c.relationship_type} />
              <span className="inline-flex items-center gap-1.5"><ClosenessHearts value={c.closeness_level} /> {CLOSENESS_LABELS[c.closeness_level]}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="sage" icon={<MessageSquarePlus size={16} />} onClick={() => openLog()}>Log interaction</Button>
            <ButtonLink to={`/people/${c.id}/edit`} variant="secondary" icon={<Pencil size={15} />}>Edit</ButtonLink>
            <Button variant="ghost" aria-label="Delete person" onClick={() => setConfirmDelete(true)}><Trash2 size={16} /></Button>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Staying in touch" />
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-2"><dt className="text-ink-500">Status</dt><dd><StatusBadge status={checkIn.status} /></dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-500">Last contacted</dt><dd className="font-medium">{c.last_contacted_at ? formatDate(c.last_contacted_at, true) : 'Not yet'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-500">Next check-in</dt><dd className="text-right font-medium">{checkIn.nextCheckIn ? <>{formatDate(checkIn.nextCheckIn, true)}<span className="block text-xs font-normal text-ink-400">{relativeDays(checkIn.daysUntil)}</span></> : 'Now'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-500">Rhythm</dt><dd className="text-right font-medium">Every {c.checkin_interval_days} days<Link to={`/people/${c.id}/edit`} className="block text-xs font-normal text-lavender-600 hover:underline">Change</Link></dd></div>
            </dl>
            <CheckInProgress className="mt-4" contact={c} info={checkIn} />
            <div className="mt-5">
              <p className="mb-2 text-xs font-medium tracking-wide text-ink-400 uppercase">Quick log</p>
              <div className="grid grid-cols-5 gap-1.5">
                {INTERACTION_TYPES.map((t) => {
                  const Icon = INTERACTION_ICONS[t];
                  return (
                    <button key={t} onClick={() => openLog(t)} title={`Log a ${INTERACTION_LABELS[t].toLowerCase()}`}
                      aria-label={`Log a ${INTERACTION_LABELS[t].toLowerCase()}`}
                      className="flex h-10 items-center justify-center rounded-xl bg-cream-100 text-ink-500 ring-1 ring-cream-300 transition hover:bg-sage-50 hover:text-sage-700 hover:ring-sage-200">
                      <Icon size={16} />
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Details" />
            <dl className="space-y-3 text-sm">
              <div className="flex items-center gap-2.5"><CakeSlice size={16} className="text-peach-500" />
                {bday ? <span>{formatMonthDay(c.birthday_month!, c.birthday_day!)}{c.birth_year ? `, ${c.birth_year}` : ''} <span className="text-ink-400">· {bday.daysUntil === 0 ? 'today!' : relativeDays(bday.daysUntil)}{bday.turning ? ` · turning ${bday.turning}` : ''}</span></span> : <span className="text-ink-400">No birthday saved</span>}
              </div>
              {bday && prefs && (() => {
                const plan = birthdayPlan(bday.date, bday.daysUntil, prefs.birthday_schedules[c.relationship_type] ?? []);
                return <p className="pl-6 text-xs text-ink-400">{plan.purpose}{plan.next ? ` · next reminder ${formatDate(plan.next.on)}` : ''}</p>;
              })()}
              <div className="flex items-center gap-2.5"><Mail size={16} className="text-lavender-500" />{c.email ? <a className="hover:underline" href={`mailto:${c.email}`}>{c.email}</a> : <span className="text-ink-400">No email</span>}</div>
              <div className="flex items-center gap-2.5"><Phone size={16} className="text-sage-500" />{c.phone ? <a className="hover:underline" href={`tel:${c.phone}`}>{c.phone}</a> : <span className="text-ink-400">No phone</span>}</div>
            </dl>
            {c.interests.length > 0 && (
              <div className="mt-5">
                <p className="mb-2 text-xs font-medium tracking-wide text-ink-400 uppercase">Interests</p>
                <div className="flex flex-wrap gap-1.5">{c.interests.map((t) => <Badge key={t} tone="lavender">{t}</Badge>)}</div>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Notes" />
            {c.notes ? <p className="text-sm whitespace-pre-line text-ink-700">{c.notes}</p> : <p className="text-sm text-ink-400">Nothing yet. <Link to={`/people/${c.id}/edit`} className="text-lavender-600 hover:underline">Add a note</Link></p>}
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Gift ideas" subtitle={theirGifts.length ? `${theirGifts.length} saved` : undefined} action={<Button size="sm" variant="secondary" icon={<Gift size={14} />} onClick={() => setGiftModal({ open: true })}>Add idea</Button>} />
            {theirGifts.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {theirGifts.map((g) => (
                  <GiftItem key={g.id} gift={g} onAdvance={(s) => data.updateGift(g.id, { status: s })} onEdit={() => setGiftModal({ open: true, gift: g })} onDelete={() => data.deleteGift(g.id)} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-ink-400">Notice something they'd love? Save it here for their next birthday.</p>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Timeline"
              subtitle={`${history.length} interaction${history.length === 1 ? '' : 's'}`}
              action={history.length ? <Link to={`/interactions?person=${c.id}`} className="text-sm text-lavender-600 hover:underline">Full history</Link> : undefined}
            />
            {history.length ? (
              <EditableTimeline items={history} />
            ) : (
              <EmptyState icon={<MessageSquarePlus size={20} />} title="No interactions yet" action={<Button size="sm" variant="sage" onClick={() => openLog()}>Log the first one</Button>} />
            )}
          </Card>
        </div>
      </div>

      <LogInteractionModal open={logOpen} onClose={() => setLogOpen(false)} contacts={contacts} contactId={c.id} initialType={logType} today={today} onSubmit={data.logInteraction} />
      <GiftFormModal
        open={giftModal.open}
        initial={giftModal.gift}
        onClose={() => setGiftModal({ open: false })}
        contacts={contacts}
        contactId={c.id}
        onSubmit={(input) => (giftModal.gift ? data.updateGift(giftModal.gift.id, input) : data.createGift(input))}
      />
      <DeleteContactModal
        contact={c}
        open={confirmDelete}
        interactionCount={history.length}
        giftCount={theirGifts.length}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setRemoving(true);
          try {
            await data.deleteContact(c.id);
          } catch (e) {
            setRemoving(false);
            throw e;
          }
          navigate('/people', { replace: true, state: { deleted: c.full_name } });
        }}
      />
    </>
  );
}
