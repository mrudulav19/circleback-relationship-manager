import { useEffect, useState, type FormEvent } from 'react';
import type { Contact, GiftIdea, GiftInput, GiftStatus } from '@/types';
import { GIFT_STATUSES } from '@/types';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select, TextArea, TextInput } from '@/components/ui/Field';
import { GIFT_STATUS_LABELS } from '@/utils/labels';

interface Props {
  open: boolean;
  onClose(): void;
  contacts: Contact[];
  contactId?: string;
  initial?: GiftIdea;
  onSubmit(input: GiftInput): Promise<void>;
}

export function GiftFormModal({ open, onClose, contacts, contactId, initial, onSubmit }: Props) {
  const empty = { contact_id: contactId ?? '', name: '', description: '', estimated_price: '', status: 'idea' as GiftStatus, notes: '' };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    setForm(
      initial
        ? { contact_id: initial.contact_id, name: initial.name, description: initial.description, estimated_price: initial.estimated_price?.toString() ?? '', status: initial.status, notes: initial.notes }
        : { ...empty, contact_id: contactId ?? '' },
    );
  }, [open, initial, contactId]);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.contact_id) return setError('Choose who the gift is for');
    if (!form.name.trim()) return setError('Give the gift a name');
    const price = form.estimated_price === '' ? null : Number(form.estimated_price);
    if (price !== null && (Number.isNaN(price) || price < 0)) return setError('Price must be a positive number');
    setSaving(true);
    try {
      await onSubmit({
        contact_id: form.contact_id, name: form.name.trim(), description: form.description.trim(), estimated_price: price,
        status: form.status, notes: form.notes.trim(), occasion_date: initial?.occasion_date ?? null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Edit gift' : 'New gift idea'}>
      <form onSubmit={submit} className="space-y-4">
        {!contactId && (
          <Select label="For" name="gift_contact" value={form.contact_id} onChange={(e) => set('contact_id', e.target.value)}>
            <option value="">Choose a person…</option>
            {[...contacts].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((c) => (
              <option key={c.id} value={c.id}>{c.full_name}</option>
            ))}
          </Select>
        )}
        <TextInput label="Gift" name="gift_name" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Handmade glaze sampler" autoFocus />
        <TextArea label="Description" hint="optional" name="gift_description" rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} />
        <div className="grid grid-cols-2 gap-4">
          <TextInput label="Estimated price" hint="USD" name="gift_price" type="number" min={0} step="0.01" value={form.estimated_price} onChange={(e) => set('estimated_price', e.target.value)} />
          <Select label="Status" name="gift_status" value={form.status} onChange={(e) => set('status', e.target.value as GiftStatus)}>
            {GIFT_STATUSES.map((s) => (
              <option key={s} value={s}>{GIFT_STATUS_LABELS[s]}</option>
            ))}
          </Select>
        </div>
        <TextArea label="Notes" hint="optional" name="gift_notes" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Size, where to buy, wrapping ideas…" />
        {error && <p className="text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : initial ? 'Save changes' : 'Add gift'}</Button>
        </div>
      </form>
    </Modal>
  );
}
