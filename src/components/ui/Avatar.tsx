import { clsx } from 'clsx';
import { initials } from '@/utils/labels';

const palettes = [
  'bg-lavender-100 text-lavender-700',
  'bg-sage-100 text-sage-700',
  'bg-peach-100 text-peach-700',
  'bg-rose-100 text-rose-700',
  'bg-cream-200 text-ink-700',
];

function hash(s: string) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-display font-medium',
        palettes[hash(name) % palettes.length],
        { sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-14 w-14 text-lg', xl: 'h-20 w-20 text-2xl' }[size],
      )}
    >
      {initials(name)}
    </span>
  );
}
