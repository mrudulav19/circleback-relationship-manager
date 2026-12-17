import { clsx } from 'clsx';
import { Heart } from 'lucide-react';
import type { ClosenessLevel } from '@/types';
import { CLOSENESS_LABELS } from '@/utils/labels';

export function ClosenessPicker({ value, onChange }: { value: ClosenessLevel; onChange(v: ClosenessLevel): void }) {
  return (
    <div className="flex h-[46px] items-center gap-1" role="radiogroup" aria-label="Closeness level">
      {([1, 2, 3, 4, 5] as ClosenessLevel[]).map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={CLOSENESS_LABELS[n]}
          title={CLOSENESS_LABELS[n]}
          onClick={() => onChange(n)}
          className="rounded-lg p-1.5 transition hover:bg-lavender-50"
        >
          <Heart size={22} className={clsx(n <= value ? 'fill-lavender-400 text-lavender-500' : 'text-cream-300')} />
        </button>
      ))}
    </div>
  );
}

export function ClosenessHearts({ value }: { value: number }) {
  return (
    <span className="inline-flex gap-0.5" title={CLOSENESS_LABELS[value]} aria-label={`Closeness: ${CLOSENESS_LABELS[value]}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Heart key={n} size={12} className={n <= value ? 'fill-lavender-400 text-lavender-400' : 'text-cream-300'} />
      ))}
    </span>
  );
}
