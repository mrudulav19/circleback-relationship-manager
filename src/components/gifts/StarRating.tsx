import { clsx } from 'clsx';
import { Star } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import type { GiftRating } from '@/types';
import { GIFT_RATINGS } from '@/types';
import { GIFT_RATING_INFO } from '@/utils/gifts';

interface Props {
  value: GiftRating | null;
  /** Without onChange the stars are display-only. */
  onChange?(rating: GiftRating): void;
  size?: number;
  /** Accessible name of the group, e.g. "Rating for Kindle Paperwhite". */
  label?: string;
  disabled?: boolean;
  /** Show the meaning of the (hovered or selected) rating next to the stars. */
  showLabel?: boolean;
  /** Ties the group to an error message. */
  describedBy?: string;
  className?: string;
}

const describe = (r: GiftRating | null) => (r ? `${r} of 5 stars: ${GIFT_RATING_INFO[r].label}` : 'Not rated');

/**
 * Five stars: filled up to the rating, empty after it. Interactive stars are a radio group
 * (arrow keys move and select, like any radio group); hovering previews a rating.
 */
export function StarRating({ value, onChange, size = 16, label = 'Star rating', disabled, showLabel, describedBy, className }: Props) {
  const [hover, setHover] = useState<GiftRating | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const shown = hover ?? value;

  if (!onChange) {
    return (
      <span className={clsx('inline-flex items-center gap-0.5', className)} role="img" aria-label={describe(value)} title={value ? GIFT_RATING_INFO[value].label : 'Not rated yet'}>
        {GIFT_RATINGS.map((n) => (
          <Star key={n} size={size} aria-hidden className={n <= (value ?? 0) ? 'fill-peach-500 text-peach-500' : 'text-cream-300'} />
        ))}
      </span>
    );
  }

  const select = (r: GiftRating) => {
    onChange(r);
    refs.current[r - 1]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent, n: GiftRating) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (step) {
      e.preventDefault();
      select(Math.min(5, Math.max(1, n + step)) as GiftRating);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      select(e.key === 'Home' ? 1 : 5);
    }
  };

  return (
    <span className={clsx('inline-flex flex-wrap items-center gap-x-2 gap-y-1', className)}>
      <span role="radiogroup" aria-label={label} aria-describedby={describedBy} className="inline-flex items-center" onMouseLeave={() => setHover(null)}>
        {GIFT_RATINGS.map((n) => {
          const info = GIFT_RATING_INFO[n];
          // Roving tab stop: the selected star, or the first one when there is no rating yet.
          const tabbable = value ? value === n : n === 1;
          return (
            <button
              key={n}
              ref={(el) => { refs.current[n - 1] = el; }}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={`${n} star${n === 1 ? '' : 's'}: ${info.label}`}
              title={`${info.label}: ${info.description}`}
              tabIndex={tabbable ? 0 : -1}
              disabled={disabled}
              onClick={() => select(n)}
              onMouseEnter={() => setHover(n)}
              onFocus={() => setHover(null)}
              onKeyDown={(e) => onKeyDown(e, n)}
              className="rounded-md p-0.5 transition hover:scale-110 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Star size={size} aria-hidden className={clsx('transition-colors', n <= (shown ?? 0) ? 'fill-peach-500 text-peach-500' : 'text-cream-300')} />
            </button>
          );
        })}
      </span>
      {showLabel && (
        <span className="text-xs text-ink-500" aria-live="polite">
          {shown ? <><span className="font-medium text-ink-700">{GIFT_RATING_INFO[shown].label}</span> · {GIFT_RATING_INFO[shown].description}</> : 'Not rated yet'}
        </span>
      )}
    </span>
  );
}
