import { AlertCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Contact, Interaction } from '@/types';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatDate } from '@/utils/dates';
import { INTERACTION_LABELS } from '@/utils/labels';

interface Props {
  interaction: Interaction | null;
  contact?: Contact;
  onClose(): void;
  onConfirm(id: string): Promise<void>;
}

/** Confirms deleting one entry from the history; the last-contact date is recalculated afterwards. */
export function DeleteInteractionModal({ interaction, contact, onClose, onConfirm }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (interaction) { setBusy(false); setError(null); }
  }, [interaction]);

  if (!interaction) return null;
  const what = `${INTERACTION_LABELS[interaction.type].toLowerCase()} on ${formatDate(interaction.occurred_on, true)}`;

  return (
    <Modal open onClose={() => !busy && onClose()} title="Delete this interaction?">
      <p className="text-ink-700">
        This removes the {what}{contact ? ` with ${contact.full_name}` : ''} from the timeline.
        Their last-contact date and next check-in are recalculated from what is left.
      </p>
      {error && <p className="mt-4 flex items-center gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert"><AlertCircle size={16} /> {error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={busy}>Keep</Button>
        <Button
          variant="danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onConfirm(interaction.id);
              onClose();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not delete. Please try again.');
              setBusy(false);
            }
          }}
        >
          {busy ? 'Deleting…' : 'Delete'}
        </Button>
      </div>
    </Modal>
  );
}
