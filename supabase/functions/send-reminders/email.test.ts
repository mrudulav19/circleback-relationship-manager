import { describe, expect, it } from 'vitest';
import { dayLabel, digestSubject, escapeHtml, groupItems, renderDigest, sampleDigest } from './email.ts';
import type { Digest, DigestItem } from './types.ts';

const item = (over: Partial<DigestItem>): DigestItem => ({
  id: over.id ?? Math.random().toString(36).slice(2),
  type: 'checkin_overdue',
  title: 'Time to reach out to Ava',
  body: 'Your check-in was due Dec 10 (7 days ago).',
  due_on: '2026-12-17',
  contact_id: null,
  ...over,
});

const digest = (items: DigestItem[], over: Partial<Digest> = {}): Digest => ({
  user_id: 'u1',
  email: 'sam@example.com',
  display_name: 'Sam Rivera',
  timezone: 'Europe/London',
  local_date: '2026-12-17',
  attempt: 1,
  items,
  ...over,
});

describe('digest email', () => {
  it('uses the reminder title as the subject for a single reminder', () => {
    expect(digestSubject(digest([item({ title: "Get Eli's gift ready", type: 'gift_preparation' })]))).toBe("Get Eli's gift ready");
  });

  it('leads with a birthday today when there is exactly one', () => {
    const d = digest([
      item({ type: 'birthday_today', title: "It's Fay's birthday today 🎉" }),
      item({}),
      item({ title: 'Time to reach out to Bo' }),
    ]);
    expect(digestSubject(d)).toBe("It's Fay's birthday today 🎉 + 2 more reminders");
  });

  it('counts reminders otherwise', () => {
    expect(digestSubject(digest([item({}), item({ title: 'Time to reach out to Bo' })]))).toBe(
      '2 CircleBack reminders for Thursday, Dec 17',
    );
  });

  it('labels days relative to the digest date', () => {
    expect(dayLabel('2026-12-17', '2026-12-17')).toBe('Today');
    expect(dayLabel('2026-12-16', '2026-12-17')).toBe('Yesterday');
    expect(dayLabel('2026-12-15', '2026-12-17')).toBe('Tuesday, Dec 15');
  });

  it('groups newest day first and orders birthdays, gifts, upcoming, check-ins', () => {
    const groups = groupItems(
      [
        item({ id: 'c', type: 'checkin_overdue', due_on: '2026-12-17' }),
        item({ id: 'old', type: 'birthday_today', due_on: '2026-12-16' }),
        item({ id: 'u', type: 'upcoming_birthday', due_on: '2026-12-17' }),
        item({ id: 'b', type: 'birthday_today', due_on: '2026-12-17' }),
        item({ id: 'g', type: 'gift_preparation', due_on: '2026-12-17' }),
      ],
      '2026-12-17',
    );
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday']);
    expect(groups[0].items.map((i) => i.id)).toEqual(['b', 'g', 'u', 'c']);
    expect(groups[1].items.map((i) => i.id)).toEqual(['old']);
  });

  it('escapes names and notes so a contact cannot inject HTML', () => {
    const d = digest([item({ title: 'Time to reach out to <script>alert(1)</script>', body: 'Tom & "Jerry"' })]);
    const { html, text } = renderDigest(d, null);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Tom &amp; &quot;Jerry&quot;');
    expect(text).toContain('Tom & "Jerry"');
    expect(escapeHtml(`<a href="x">'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&lt;/a&gt;');
  });

  it('greets by first name and lists every reminder in both parts', () => {
    const d = digest([item({ title: 'Time to reach out to Ava' }), item({ title: "Dee's birthday is in 7 days", type: 'upcoming_birthday' })]);
    const { html, text } = renderDigest(d, null);
    expect(html).toContain('Hi Sam,');
    expect(text.startsWith('Hi Sam,')).toBe(true);
    for (const t of ['Time to reach out to Ava', "Dee&#39;s birthday is in 7 days"]) expect(html).toContain(t);
    expect(text).toContain("Dee's birthday is in 7 days");
    expect(text).toContain('Your check-in was due Dec 10 (7 days ago).');
  });

  it('adds app links only when APP_URL is known', () => {
    const d = digest([item({})]);
    const without = renderDigest(d, null);
    expect(without.html).not.toContain('href="http');
    expect(without.html).toContain('your CircleBack settings');
    const withUrl = renderDigest(d, 'https://circleback.example.app/');
    expect(withUrl.html).toContain('href="https://circleback.example.app/notifications"');
    expect(withUrl.html).toContain('href="https://circleback.example.app/settings"');
    expect(withUrl.text).toContain('Open CircleBack: https://circleback.example.app/notifications');
  });

  it('has a fictional sample for credential tests', () => {
    const s = sampleDigest('me@example.com', '2026-12-17');
    expect(s.items).toHaveLength(3);
    expect(renderDigest(s, null).subject).toBe("It's Maya's birthday today 🎉 + 2 more reminders");
  });
});
