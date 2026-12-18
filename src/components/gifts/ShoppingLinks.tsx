import { clsx } from 'clsx';
import { ExternalLink } from 'lucide-react';
import { shoppingLinks, type ShopId } from '@/utils/shopping';

/** Small brand-coloured marks (not the stores' logo artwork) so each button is recognisable at a glance. */
const MARK: Record<ShopId, { className: string; letter: string; store: string }> = {
  amazon: { className: 'bg-[#131921] text-[#ff9900]', letter: 'a', store: 'Amazon India' },
  flipkart: { className: 'bg-[#2874f0] text-[#ffe11b]', letter: 'F', store: 'Flipkart' },
};

/**
 * "Search on Amazon" and "Search on Flipkart" for a gift, generated from its saved name.
 * Opens the store's search results in a new tab; no prices or stock are shown here.
 */
export function ShoppingLinks({ giftName, className }: { giftName: string; className?: string }) {
  const links = shoppingLinks(giftName);
  if (!links.length) return null;
  return (
    <div className={clsx('flex flex-wrap gap-1.5', className)}>
      {links.map((l) => {
        const mark = MARK[l.id];
        return (
          <a
            key={l.id}
            href={l.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Search ${mark.store} for “${giftName.trim()}” (opens in a new tab)`}
            data-shop={l.id}
            className="inline-flex items-center gap-1.5 rounded-full bg-cream-100 py-1 pr-2.5 pl-1 text-xs font-medium text-ink-700 ring-1 ring-cream-300 transition hover:bg-white hover:text-ink-900 hover:ring-lavender-200"
          >
            <span aria-hidden className={clsx('flex h-5 w-5 items-center justify-center rounded-full font-display text-[13px] leading-none font-semibold', mark.className)}>
              {mark.letter}
            </span>
            Search on {l.name}
            <ExternalLink size={11} aria-hidden className="text-ink-400" />
          </a>
        );
      })}
    </div>
  );
}
