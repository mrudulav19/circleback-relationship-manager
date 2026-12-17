import { AlertCircle } from 'lucide-react';
import { useState } from 'react';
import type { Contact } from '@/types';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

interface Props {
  contact: Contact;
  open: boolean;
  interactionCount: number;
  giftCount: number;
  onClose(): void;
  onConfirm(): Promise<void>;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Confirms a permanent delete and says exactly what goes with it (ON DELETE CASCADE). */
export function DeleteContactModal({ contact, open, interactionCount, giftCount, onClose, onConfirm }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linked = [interactionCount && plural(interactionCount, 'interaction'), giftCount && plural(giftCount, 'gift idea')].filter(Boolean);

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={`Remove ${contact.full_name}?`}>
      <p className="text-ink-700">
        This permanently deletes their profile{linked.length ? <>, <strong>{linked.join(' and ')}</strong></> : ''} and any reminders about them.
        It cannot be undone.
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
              await onConfirm();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not delete. Please try again.');
              setBusy(false);
            }
          }}
        >
          {busy ? 'Deleting…' : 'Delete permanently'}
        </Button>
      </div>
    </Modal>
  );
}
