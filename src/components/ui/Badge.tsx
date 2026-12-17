import { clsx } from 'clsx';
import type { ReactNode } from 'react';
import type { CheckInStatus, GiftStatus, RelationshipType } from '@/types';
import { GIFT_STATUS_LABELS, RELATIONSHIP_LABELS, STATUS_LABELS } from '@/utils/labels';

type Tone = 'lavender' | 'sage' | 'peach' | 'rose' | 'neutral';
const tones: Record<Tone, string> = {
  lavender: 'bg-lavender-50 text-lavender-700 ring-lavender-100',
  sage: 'bg-sage-50 text-sage-700 ring-sage-100',
  peach: 'bg-peach-50 text-peach-700 ring-peach-100',
  rose: 'bg-rose-50 text-rose-700 ring-rose-100',
  neutral: 'bg-cream-200/60 text-ink-700 ring-cream-300/70',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  );
}

const statusTone: Record<CheckInStatus, Tone> = { on_track: 'sage', due_soon: 'peach', overdue: 'rose' };
export function StatusBadge({ status }: { status: CheckInStatus }) {
  return (
    <Badge tone={statusTone[status]}>
      <span className={clsx('h-1.5 w-1.5 rounded-full', { on_track: 'bg-sage-500', due_soon: 'bg-peach-500', overdue: 'bg-rose-500' }[status])} />
      {STATUS_LABELS[status]}
    </Badge>
  );
}

const relTone: Record<RelationshipType, Tone> = {
  family: 'peach', close_friend: 'lavender', friend: 'sage', colleague: 'neutral', acquaintance: 'neutral',
};
export function RelationshipBadge({ type }: { type: RelationshipType }) {
  return <Badge tone={relTone[type]}>{RELATIONSHIP_LABELS[type]}</Badge>;
}

const giftTone: Record<GiftStatus, Tone> = { idea: 'neutral', planned: 'lavender', purchased: 'peach', given: 'sage' };
export function GiftStatusBadge({ status }: { status: GiftStatus }) {
  return <Badge tone={giftTone[status]}>{GIFT_STATUS_LABELS[status]}</Badge>;
}
