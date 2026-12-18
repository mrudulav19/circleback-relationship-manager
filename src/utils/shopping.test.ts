import { describe, expect, it } from 'vitest';
import { amazonSearchUrl, flipkartSearchUrl, shoppingLinks, shoppingQuery } from './shopping';

describe('shopping search links', () => {
  it('builds Amazon India and Flipkart search URLs from the gift name', () => {
    expect(amazonSearchUrl('Kindle Paperwhite')).toBe('https://www.amazon.in/s?k=Kindle%20Paperwhite');
    expect(flipkartSearchUrl('Kindle Paperwhite')).toBe('https://www.flipkart.com/search?q=Kindle%20Paperwhite');
  });

  it('encodes spaces and collapses extra whitespace', () => {
    expect(shoppingQuery('  Wireless   headphones ')).toBe('Wireless headphones');
    expect(amazonSearchUrl('  Wireless   headphones ')).toBe('https://www.amazon.in/s?k=Wireless%20headphones');
  });

  it('handles special characters safely', () => {
    const name = 'Rock & Roll "Best of" 50% off #1 / vinyl?';
    const amazon = new URL(amazonSearchUrl(name));
    const flipkart = new URL(flipkartSearchUrl(name));
    // The whole name survives as one query value: & # ? / cannot add parameters or change the path.
    expect(amazon.origin + amazon.pathname).toBe('https://www.amazon.in/s');
    expect([...amazon.searchParams.keys()]).toEqual(['k']);
    expect(amazon.searchParams.get('k')).toBe(name);
    expect(amazon.hash).toBe('');
    expect(flipkart.origin + flipkart.pathname).toBe('https://www.flipkart.com/search');
    expect([...flipkart.searchParams.keys()]).toEqual(['q']);
    expect(flipkart.searchParams.get('q')).toBe(name);
    expect(amazonSearchUrl('Café crème mug')).toBe('https://www.amazon.in/s?k=Caf%C3%A9%20cr%C3%A8me%20mug');
    expect(flipkartSearchUrl('<script>alert(1)</script>')).toBe('https://www.flipkart.com/search?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
  });

  it('gives both links for a name and none for a blank one', () => {
    expect(shoppingLinks('Silver bracelet').map((l) => [l.name, l.href])).toEqual([
      ['Amazon', 'https://www.amazon.in/s?k=Silver%20bracelet'],
      ['Flipkart', 'https://www.flipkart.com/search?q=Silver%20bracelet'],
    ]);
    expect(shoppingLinks('   ')).toEqual([]);
  });
});
