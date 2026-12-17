// Renders a user's daily digest as HTML and plain text, in the same cream / lavender / sage style
// as the auth emails in supabase/templates. Pure functions: tested in email.test.ts.

import type { Digest, DigestItem, NotificationType } from './types.ts';

const COLORS = {
  cream: '#fbf8f2',
  border: '#e9e0d0',
  ink: '#2f2a3a',
  body: '#4b4558',
  muted: '#77708a',
  lavender: '#74639f',
  lavenderSoft: '#ebe5f6',
  sage: '#637f68',
  sageSoft: '#e6eee6',
  rose: '#b0646f',
  roseSoft: '#f6e7e8',
  amber: '#a0742f',
  amberSoft: '#f7eedc',
};

const TYPE_STYLE: Record<NotificationType, { label: string; color: string; bg: string; icon: string }> = {
  birthday_today: { label: 'Birthday today', color: COLORS.rose, bg: COLORS.roseSoft, icon: '&#127874;' },
  gift_preparation: { label: 'Gift', color: COLORS.amber, bg: COLORS.amberSoft, icon: '&#127873;' },
  upcoming_birthday: { label: 'Upcoming birthday', color: COLORS.lavender, bg: COLORS.lavenderSoft, icon: '&#127880;' },
  checkin_overdue: { label: 'Check-in', color: COLORS.sage, bg: COLORS.sageSoft, icon: '&#128172;' },
};

const TYPE_ORDER: NotificationType[] = ['birthday_today', 'gift_preparation', 'upcoming_birthday', 'checkin_overdue'];

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "Thursday, Dec 17" for a YYYY-MM-DD date (no timezone shift: the date is already local). */
export function longDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

/** Section label for a reminder relative to the digest date. */
export function dayLabel(dueOn: string, localDate: string): string {
  const diff = dayDiff(localDate, dueOn);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return longDate(dueOn);
}

/** Reminders grouped by day (newest first), each day ordered birthdays → gifts → check-ins. */
export function groupItems(items: DigestItem[], localDate: string): Array<{ label: string; items: DigestItem[] }> {
  const sorted = [...items].sort(
    (a, b) =>
      b.due_on.localeCompare(a.due_on) ||
      TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
      a.title.localeCompare(b.title),
  );
  const groups: Array<{ label: string; items: DigestItem[] }> = [];
  for (const item of sorted) {
    const label = dayLabel(item.due_on, localDate);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

export function digestSubject(digest: Digest): string {
  const n = digest.items.length;
  if (n === 1) return digest.items[0].title;
  const birthdays = digest.items.filter((i) => i.type === 'birthday_today');
  if (birthdays.length === 1) return `${birthdays[0].title} + ${n - 1} more ${n - 1 === 1 ? 'reminder' : 'reminders'}`;
  return `${n} CircleBack reminders for ${longDate(digest.local_date)}`;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'there';
}

function appLink(appUrl: string | null, path: string): string | null {
  if (!appUrl) return null;
  return appUrl.replace(/\/+$/, '') + path;
}

export function renderDigest(digest: Digest, appUrl: string | null): { subject: string; html: string; text: string } {
  const subject = digestSubject(digest);
  const groups = groupItems(digest.items, digest.local_date);
  const n = digest.items.length;
  const intro =
    n === 1
      ? 'One person could use a little attention today.'
      : `${n} gentle nudges to help you stay close to the people who matter.`;
  const openUrl = appLink(appUrl, '/notifications');
  const settingsUrl = appLink(appUrl, '/settings');
  const greeting = `Hi ${firstName(digest.display_name)},`;

  // ── Plain text
  const textLines: string[] = [greeting, '', intro, ''];
  for (const g of groups) {
    textLines.push(g.label.toUpperCase());
    for (const item of g.items) textLines.push(`- ${item.title}`, `  ${item.body}`);
    textLines.push('');
  }
  if (openUrl) textLines.push(`Open CircleBack: ${openUrl}`, '');
  textLines.push(
    'Remember people. Celebrate moments. Stay connected.',
    '',
    `You get this email because email reminders are on in your CircleBack settings${settingsUrl ? ` (${settingsUrl})` : ''}. Turn them off there at any time; in-app reminders continue either way.`,
  );
  const text = textLines.join('\n');

  // ── HTML
  const font = 'font-family:Arial,Helvetica,sans-serif;';
  const serif = "font-family:Georgia,'Times New Roman',serif;";
  const rows = groups
    .map((g) => {
      const header = `<tr><td style="${font}font-size:12px;letter-spacing:1px;text-transform:uppercase;color:${COLORS.muted};padding:18px 0 8px 0;">${escapeHtml(g.label)}</td></tr>`;
      const cards = g.items
        .map((item) => {
          const s = TYPE_STYLE[item.type];
          return `<tr><td style="padding:0 0 10px 0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid ${COLORS.border};border-radius:16px;">
    <tr>
      <td width="44" valign="top" style="padding:16px 0 16px 16px;">
        <div style="width:36px;height:36px;border-radius:12px;background-color:${s.bg};text-align:center;line-height:36px;font-size:18px;">${s.icon}</div>
      </td>
      <td valign="top" style="padding:14px 16px 14px 12px;">
        <div style="${font}font-size:11px;font-weight:bold;letter-spacing:0.5px;text-transform:uppercase;color:${s.color};padding-bottom:4px;">${s.label}</div>
        <div style="${font}font-size:15px;font-weight:bold;line-height:22px;color:${COLORS.ink};">${escapeHtml(item.title)}</div>
        <div style="${font}font-size:14px;line-height:21px;color:${COLORS.body};padding-top:2px;">${escapeHtml(item.body)}</div>
      </td>
    </tr>
  </table>
</td></tr>`;
        })
        .join('\n');
      return header + '\n' + cards;
    })
    .join('\n');

  const button = openUrl
    ? `<tr><td align="left" style="padding:14px 0 28px 0;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
    <td align="center" bgcolor="${COLORS.lavender}" style="border-radius:999px;">
      <a href="${escapeHtml(openUrl)}" target="_blank" style="display:inline-block;padding:13px 28px;${font}font-size:15px;font-weight:bold;line-height:20px;color:#ffffff;text-decoration:none;border-radius:999px;">Open CircleBack</a>
    </td>
  </tr></table>
</td></tr>`
    : '<tr><td style="padding-bottom:20px;"></td></tr>';

  const settingsText = settingsUrl
    ? `<a href="${escapeHtml(settingsUrl)}" style="color:${COLORS.lavender};">your settings</a>`
    : 'your CircleBack settings';

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${COLORS.cream};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${COLORS.cream};">${escapeHtml(digest.items.map((i) => i.title).join(' · '))}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${COLORS.cream}" style="background-color:${COLORS.cream};">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;">
          <tr>
            <td align="left" style="padding:0 8px 20px 8px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
                <td width="36" height="36" align="center" valign="middle" bgcolor="${COLORS.lavenderSoft}" style="width:36px;height:36px;border-radius:12px;${serif}font-size:20px;line-height:36px;color:${COLORS.lavender};">&#9711;</td>
                <td style="padding-left:10px;${serif}font-size:20px;color:${COLORS.ink};">CircleBack</td>
              </tr></table>
            </td>
          </tr>
          <tr>
            <td bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid ${COLORS.border};border-radius:24px;padding:32px 32px 4px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr><td style="${serif}font-size:24px;line-height:32px;color:${COLORS.ink};padding-bottom:6px;">${escapeHtml(greeting)}</td></tr>
                <tr><td style="${font}font-size:15px;line-height:24px;color:${COLORS.body};padding-bottom:4px;">${escapeHtml(intro)}</td></tr>
${rows}
${button}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 12px 0 12px;${font}font-size:12px;line-height:19px;color:${COLORS.muted};">
              <span style="${serif}font-size:13px;color:${COLORS.body};">Remember people. Celebrate moments. Stay connected.</span><br>
              You get this email because email reminders are on in ${settingsText}. Turn them off there at any time; in-app reminders continue either way.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

/** A fictional digest for the "test" action, so credentials can be checked without real data. */
export function sampleDigest(email: string, localDate: string): Digest {
  return {
    user_id: '00000000-0000-0000-0000-000000000000',
    email,
    display_name: '',
    timezone: 'UTC',
    local_date: localDate,
    attempt: 1,
    items: [
      { id: 's1', type: 'birthday_today', title: "It's Maya's birthday today 🎉", body: 'Send Maya your wishes (turning 30). Don\'t forget the gift: Pottery class voucher.', due_on: localDate, contact_id: null },
      { id: 's2', type: 'gift_preparation', title: "Get Jonah's gift ready", body: 'Birthday tomorrow. 1 gift idea not yet purchased: Trail running socks.', due_on: localDate, contact_id: null },
      { id: 's3', type: 'checkin_overdue', title: 'Time to reach out to Priya', body: 'Your check-in was due Dec 10 (7 days ago).', due_on: localDate, contact_id: null },
    ],
  };
}
