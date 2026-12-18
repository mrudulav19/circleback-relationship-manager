/**
 * Shopping search links for a gift idea. Built from the saved gift name every time they are
 * shown, so no URL is ever stored. These are plain search pages (not affiliate links, no
 * scraping): CircleBack never shows prices or availability from the stores.
 */

export type ShopId = 'amazon' | 'flipkart';

export interface ShopLink {
  id: ShopId;
  /** "Amazon", "Flipkart" */
  name: string;
  href: string;
}

/** The text sent to the store: the gift name with whitespace collapsed. */
export const shoppingQuery = (giftName: string): string => giftName.replace(/\s+/g, ' ').trim();

/** https://www.amazon.in/s?k=… (Amazon India search). */
export const amazonSearchUrl = (giftName: string): string =>
  `https://www.amazon.in/s?k=${encodeURIComponent(shoppingQuery(giftName))}`;

/** https://www.flipkart.com/search?q=… */
export const flipkartSearchUrl = (giftName: string): string =>
  `https://www.flipkart.com/search?q=${encodeURIComponent(shoppingQuery(giftName))}`;

/** Both search links, or none for a blank name. */
export function shoppingLinks(giftName: string): ShopLink[] {
  if (!shoppingQuery(giftName)) return [];
  return [
    { id: 'amazon', name: 'Amazon', href: amazonSearchUrl(giftName) },
    { id: 'flipkart', name: 'Flipkart', href: flipkartSearchUrl(giftName) },
  ];
}
