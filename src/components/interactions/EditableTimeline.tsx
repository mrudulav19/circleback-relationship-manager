import { useState } from 'react';
import type { Interaction } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { DeleteInteractionModal } from './DeleteInteractionModal';
import { LogInteractionModal } from './LogInteractionModal';
import { Timeline } from './Timeline';

interface Props {
  items: Interaction[];
  /** Show the person's name on each entry (the history page); a profile leaves it out. */
  showPerson?: boolean;
  compact?: boolean;
}

/** A timeline with edit and delete wired to the data store. */
export function EditableTimeline({ items, showPerson, compact }: Props) {
  const { contacts, contactById, today, updateInteraction, deleteInteraction } = useAppData();
  const [editing, setEditing] = useState<Interaction | undefined>();
  const [removing, setRemoving] = useState<Interaction | null>(null);

  return (
    <>
      <Timeline
        items={items}
        compact={compact}
        contactById={showPerson ? contactById : undefined}
        onEdit={setEditing}
        onDelete={setRemoving}
      />
      <LogInteractionModal
        open={Boolean(editing)}
        initial={editing}
        onClose={() => setEditing(undefined)}
        contacts={contacts}
        today={today}
        onSubmit={(input) => updateInteraction(editing!.id, input)}
      />
      <DeleteInteractionModal
        interaction={removing}
        contact={removing ? contactById(removing.contact_id) : undefined}
        onClose={() => setRemoving(null)}
        onConfirm={deleteInteraction}
      />
    </>
  );
}
