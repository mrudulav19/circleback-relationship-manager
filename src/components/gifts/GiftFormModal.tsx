import { CakeSlice, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Contact, GiftIdea, GiftInput, GiftRating, GiftStatus } from '@/types';
import { GIFT_STATUSES } from '@/types';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select, TextArea, TextInput } from '@/components/ui/Field';
import { getUpcomingBirthday } from '@/utils/birthdays';
import { formatDate } from '@/utils/dates';
import { GIFT_LIMITS, normalizeGiftPatch, validateGift, type GiftErrors } from '@/utils/gifts';
import { GIFT_STATUS_LABELS } from '@/utils/labels';
import { ShoppingLinks } from './ShoppingLinks';
import { StarRating } from './StarRating';

interface Props {
  open: boolean;
  onClose(): void;
  contacts: Contact[];
  /** Fixes the person (contact profile). */
  contactId?: string;
  /** Pre-selects a person but still lets the user choose (Gift Planner filtered by person). */
  defaultContactId?: string;
  initial?: GiftIdea;
  /** The user's local date. */
  today: string;
  onSubmit(input: GiftInput): Promise<void>;
}

interface FormState {
  contact_id: string;
  name: string;
  description: string;
  estimated_price: string;
  status: GiftStatus;
  notes: string;
  occasion_date: string;
  purchased_on: string;
  given_on: string;
  /** No default: the user picks the rating. */
  priority_rating: GiftRating | null;
}

const empty = (contactId = ''): FormState => ({
  contact_id: contactId, name: '', description: '', estimated_price: '', status: 'idea', notes: '',
  occasion_date: '', purchased_on: '', given_on: '', priority_rating: null,
});

export function GiftFormModal({ open, onClose, contacts, contactId, defaultContactId, initial, today, onSubmit }: Props) {
  const [form, setForm] = useState<FormState>(empty(contactId));
  const [errors, setErrors] = useState<GiftErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setErrors({});
    setSaving(false);
    setForm(
      initial
        ? {
            contact_id: initial.contact_id, name: initial.name, description: initial.description,
            estimated_price: initial.estimated_price?.toString() ?? '', status: initial.status, notes: initial.notes,
            occasion_date: initial.occasion_date ?? '', purchased_on: initial.purchased_on ?? '', given_on: initial.given_on ?? '',
            priority_rating: initial.priority_rating,
          }
        : empty(contactId ?? defaultContactId),
    );
  }, [open, initial, contactId, defaultContactId]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  const person = contacts.find((c) => c.id === form.contact_id);
  const nextBirthday = useMemo(() => (person ? getUpcomingBirthday(person, today)?.date ?? null : null), [person, today]);
  const showPurchased = form.status === 'purchased' || form.status === 'given';
  const showGiven = form.status === 'given';

  async function submit(e: FormEvent) {
    e.preventDefault();
    const price = form.estimated_price.trim() === '' ? null : Number(form.estimated_price);
    const input: GiftInput = normalizeGiftPatch({
      contact_id: form.contact_id, name: form.name, description: form.description,
      estimated_price: price,
      status: form.status, notes: form.notes, occasion_date: form.occasion_date || null,
      priority_rating: form.priority_rating,
      // Left blank: the data store uses today. Not sent for statuses that have no such date.
      purchased_on: showPurchased ? form.purchased_on || null : null,
      given_on: showGiven ? form.given_on || null : null,
    });
    const found = validateGift(input, today);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(input);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Edit gift' : 'New gift idea'}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {!contactId && (
          <Select label="For" name="gift_contact" value={form.contact_id} error={errors.contact_id} onChange={(e) => set('contact_id', e.target.value)}>
            <option value="">Choose a person…</option>
            {[...contacts].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((c) => (
              <option key={c.id} value={c.id}>{c.full_name}</option>
            ))}
          </Select>
        )}
        <TextInput label="Gift" name="gift_name" value={form.name} error={errors.name} maxLength={GIFT_LIMITS.nameMax}
          onChange={(e) => set('name', e.target.value)} placeholder="e.g. Handmade glaze sampler" autoFocus />
        {form.name.trim() && (
          <div className="-mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-400">
            <span>Look it up:</span>
            <ShoppingLinks giftName={form.name} />
          </div>
        )}
        <div>
          <p className="mb-1.5 flex items-baseline justify-between text-sm font-medium text-ink-700" id="gift_rating_label">
            Priority <span className="text-xs font-normal text-ink-400">required</span>
          </p>
          <StarRating
            value={form.priority_rating}
            onChange={(r) => { set('priority_rating', r); setErrors((x) => ({ ...x, priority_rating: undefined })); }}
            label="Priority rating"
            describedBy={errors.priority_rating ? 'gift_rating_error' : undefined}
            size={26}
            showLabel
          />
          {errors.priority_rating && <p id="gift_rating_error" className="mt-1 text-xs text-rose-700">{errors.priority_rating}</p>}
        </div>
        <TextArea label="Description" hint="optional" name="gift_description" rows={2} value={form.description} error={errors.description}
          maxLength={GIFT_LIMITS.descriptionMax} onChange={(e) => set('description', e.target.value)} />
        <div className="grid grid-cols-2 gap-4">
          <TextInput label="Estimated price" hint="USD" name="gift_price" type="number" inputMode="decimal" min={0} max={GIFT_LIMITS.priceMax} step="0.01"
            value={form.estimated_price} error={errors.estimated_price} onChange={(e) => set('estimated_price', e.target.value)} />
          <Select label="Status" name="gift_status" value={form.status} error={errors.status} onChange={(e) => set('status', e.target.value as GiftStatus)}>
            {GIFT_STATUSES.map((s) => (
              <option key={s} value={s}>{GIFT_STATUS_LABELS[s]}</option>
            ))}
          </Select>
        </div>
        {showPurchased && (
          <div className="grid grid-cols-2 gap-4">
            <TextInput label="Purchased on" hint="blank = today" name="gift_purchased_on" type="date" max={today} value={form.purchased_on}
              error={errors.purchased_on} onChange={(e) => set('purchased_on', e.target.value)} />
            {showGiven && (
              <TextInput label="Given on" hint="blank = today" name="gift_given_on" type="date" max={today} value={form.given_on}
                error={errors.given_on} onChange={(e) => set('given_on', e.target.value)} />
            )}
          </div>
        )}
        <div>
          <TextInput label="For occasion" hint="optional" name="gift_occasion" type="date" value={form.occasion_date} error={errors.occasion_date}
            onChange={(e) => set('occasion_date', e.target.value)} />
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-500">
            {nextBirthday && form.occasion_date !== nextBirthday && (
              <button type="button" onClick={() => set('occasion_date', nextBirthday)}
                className="inline-flex items-center gap-1 rounded-full bg-peach-50 px-2.5 py-1 font-medium text-peach-700 ring-1 ring-peach-100 hover:bg-peach-100">
                <CakeSlice size={12} /> Next birthday · {formatDate(nextBirthday, true)}
              </button>
            )}
            {form.occasion_date && (
              <button type="button" onClick={() => set('occasion_date', '')} className="inline-flex items-center gap-1 rounded-full px-2 py-1 hover:bg-cream-200">
                <X size={12} /> Clear
              </button>
            )}
            {!form.occasion_date && <span>Without a date, open ideas count toward their next birthday.</span>}
          </div>
        </div>
        <TextArea label="Notes" hint="optional" name="gift_notes" rows={2} value={form.notes} error={errors.notes} maxLength={GIFT_LIMITS.notesMax}
          onChange={(e) => set('notes', e.target.value)} placeholder="Size, where to buy, wrapping ideas…" />
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : initial ? 'Save changes' : 'Add gift'}</Button>
        </div>
      </form>
    </Modal>
  );
}
