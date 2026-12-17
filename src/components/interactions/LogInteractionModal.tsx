import { clsx } from 'clsx';
import { MessageCircle, MoreHorizontal, Phone, Users, Video } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Contact, InteractionInput, InteractionType } from '@/types';
import { INTERACTION_TYPES } from '@/types';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select, TextArea, TextInput } from '@/components/ui/Field';
import { INTERACTION_LABELS } from '@/utils/labels';

export const INTERACTION_ICONS: Record<InteractionType, typeof Phone> = {
  call: Phone, message: MessageCircle, video_call: Video, meeting: Users, other: MoreHorizontal,
};

interface Props {
  open: boolean;
  onClose(): void;
  contacts: Contact[];
  contactId?: string;
  today: string;
  onSubmit(input: InteractionInput): Promise<void>;
}

export function LogInteractionModal({ open, onClose, contacts, contactId, today, onSubmit }: Props) {
  const [type, setType] = useState<InteractionType>('call');
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [who, setWho] = useState(contactId ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setType('call'); setDate(today); setNotes(''); setWho(contactId ?? ''); setError(null); setSaving(false);
    }
  }, [open, today, contactId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!who) return setError('Choose who you connected with');
    if (!date || date > today) return setError('Choose a date that is not in the future');
    setSaving(true);
    try {
      await onSubmit({ contact_id: who, type, occurred_on: date, notes: notes.trim() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Log an interaction">
      <form onSubmit={submit} className="space-y-5">
        {!contactId && (
          <Select label="Who" value={who} onChange={(e) => setWho(e.target.value)} name="contact">
            <option value="">Choose a person…</option>
            {[...contacts].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((c) => (
              <option key={c.id} value={c.id}>{c.full_name}</option>
            ))}
          </Select>
        )}
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink-700">How did you connect?</p>
          <div className="grid grid-cols-5 gap-2">
            {INTERACTION_TYPES.map((t) => {
              const Icon = INTERACTION_ICONS[t];
              return (
                <button
                  type="button"
                  key={t}
                  onClick={() => setType(t)}
                  aria-pressed={type === t}
                  className={clsx(
                    'flex flex-col items-center gap-1 rounded-2xl px-1 py-3 text-[11px] font-medium ring-1 transition sm:text-xs',
                    type === t ? 'bg-lavender-50 text-lavender-700 ring-lavender-200' : 'bg-white text-ink-500 ring-cream-300 hover:ring-lavender-200',
                  )}
                >
                  <Icon size={18} />
                  {INTERACTION_LABELS[t]}
                </button>
              );
            })}
          </div>
        </div>
        <TextInput label="Date" type="date" name="occurred_on" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextArea label="Notes" hint="optional" name="notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did you talk about? Anything to follow up on?" />
        {error && <p className="text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="sage" disabled={saving}>{saving ? 'Saving…' : 'Save interaction'}</Button>
        </div>
      </form>
    </Modal>
  );
}
