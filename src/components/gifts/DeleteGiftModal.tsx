import { AlertCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { GiftIdea } from '@/types';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

interface Props {
  gift: GiftIdea | null;
  onClose(): void;
  onConfirm(gift: GiftIdea): Promise<void>;
}

/** Confirms deleting a gift. Given gifts are part of the history, so the wording says so. */
export function DeleteGiftModal({ gift, onClose, onConfirm }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setBusy(false);
    setError(null);
  }, [gift]);
  if (!gift) return null;

  return (
    <Modal open onClose={() => !busy && onClose()} title={`Delete “${gift.name}”?`}>
      <p className="text-ink-700">
        {gift.status === 'given'
          ? 'This removes it from your gift history. It cannot be undone.'
          : 'This permanently deletes the gift idea. It cannot be undone.'}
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
              await onConfirm(gift);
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
