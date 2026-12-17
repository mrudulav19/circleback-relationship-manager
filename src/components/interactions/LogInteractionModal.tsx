import { clsx } from 'clsx';
import { MessageCircle, MoreHorizontal, Phone, Users, Video } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Contact, Interaction, InteractionInput, InteractionType } from '@/types';
import { INTERACTION_TYPES } from '@/types';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select, TextArea, TextInput } from '@/components/ui/Field';
import { INTERACTION_LIMITS, validateInteraction, type InteractionErrors } from '@/utils/interactions';
import { INTERACTION_LABELS } from '@/utils/labels';

export const INTERACTION_ICONS: Record<InteractionType, typeof Phone> = {
  call: Phone, message: MessageCircle, video_call: Video, meeting: Users, other: MoreHorizontal,
};

interface Props {
  open: boolean;
  onClose(): void;
  contacts: Contact[];
  /** Fixes the person (hides the picker) when logging from a contact profile. */
  contactId?: string;
  /** Pre-selects a person but keeps the picker (history page filtered to one person). */
  defaultContactId?: string;
  /** Pre-selects how they connected (quick-log buttons). */
  initialType?: InteractionType;
  /** When set the modal edits this interaction instead of logging a new one. */
  initial?: Interaction;
  today: string;
  onSubmit(input: InteractionInput): Promise<void>;
}

export function LogInteractionModal({ open, onClose, contacts, contactId, defaultContactId, initialType, initial, today, onSubmit }: Props) {
  const [type, setType] = useState<InteractionType>('call');
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [who, setWho] = useState(contactId ?? '');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<InteractionErrors>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setType(initial?.type ?? initialType ?? 'call');
    setDate(initial?.occurred_on ?? today);
    setNotes(initial?.notes ?? '');
    setWho(initial?.contact_id ?? contactId ?? defaultContactId ?? '');
    setErrors({}); setError(null); setSaving(false);
  }, [open, today, contactId, defaultContactId, initial, initialType]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input: InteractionInput = { contact_id: who, type, occurred_on: date, notes: notes.trim() };
    const found = validateInteraction(input, today);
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

  const editing = Boolean(initial);
  // Editing can move an interaction to someone else, so the picker is shown even on a profile.
  const showPicker = editing || !contactId;
  const sorted = [...contacts].sort((a, b) => a.full_name.localeCompare(b.full_name));

  return (
    <Modal open={open} onClose={() => !saving && onClose()} title={editing ? 'Edit interaction' : 'Log an interaction'}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        {showPicker && (
          <Select label="Who" value={who} onChange={(e) => setWho(e.target.value)} name="contact" error={errors.contact_id}>
            <option value="">Choose a person…</option>
            {sorted.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
          </Select>
        )}
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-ink-700">How did you connect?</legend>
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
        </fieldset>
        <TextInput label="Date" type="date" name="occurred_on" min={INTERACTION_LIMITS.minDate} max={today} value={date}
          onChange={(e) => setDate(e.target.value)} error={errors.occurred_on} />
        <TextArea label="Notes" hint={`optional · ${notes.length.toLocaleString('en-US')}/${INTERACTION_LIMITS.notes.toLocaleString('en-US')}`}
          name="notes" value={notes} maxLength={INTERACTION_LIMITS.notes} onChange={(e) => setNotes(e.target.value)} error={errors.notes}
          placeholder="What did you talk about? Anything to follow up on?" />
        <p className="text-xs text-ink-400">
          Saving updates their last-contact date and next check-in automatically.
        </p>
        {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" variant="sage" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save interaction'}</Button>
        </div>
      </form>
    </Modal>
  );
}
