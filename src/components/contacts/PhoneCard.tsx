import { Check, Copy, Phone, PhoneCall, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Contact } from '@/types';
import { Card, CardHeader } from '@/components/ui/Card';
import { countryName, describePhone, flagEmoji, telHref } from '@/utils/phone';

/** Copies text with the Clipboard API, falling back to a hidden textarea for older or non-secure browsers. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission denied or not allowed here: try the fallback.
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

interface Props {
  contact: Contact;
  /** Offered after Call is pressed, so the call can be logged. */
  onLogCall(): void;
}

/**
 * Phone number with its country calling code, a Call link and Copy Number.
 * Call is a plain `tel:` link: phones open the dialler with the number filled in and the user
 * starts the call; desktops open whatever calling app is set up, if any. Nothing dials by itself.
 */
export function PhoneCard({ contact, onLogCall }: Props) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [called, setCalled] = useState(false);
  const numberRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // A different person: reset the per-person state.
  useEffect(() => { setCopy('idle'); setCalled(false); }, [contact.id]);

  const info = describePhone(contact.phone);
  const href = telHref(contact.phone);

  const onCopy = async (value: string) => {
    window.clearTimeout(timer.current);
    const ok = await copyText(value);
    setCopy(ok ? 'copied' : 'failed');
    if (!ok && numberRef.current) {
      // Select the number so it can be copied by hand.
      const range = document.createRange();
      range.selectNodeContents(numberRef.current);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    }
    timer.current = window.setTimeout(() => setCopy('idle'), 3000);
  };

  return (
    <Card>
      <CardHeader title="Call" />
      {!info ? (
        <div className="text-sm">
          <p className="flex items-center gap-2 text-ink-400"><Phone size={16} /> No phone number saved yet.</p>
          <Link to={`/people/${contact.id}/edit`} className="mt-2 inline-block text-lavender-600 hover:underline">Add their phone number</Link>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-1 ring-sage-100" aria-hidden>
              <Phone size={18} />
            </span>
            <div className="min-w-0">
              <p className="font-display text-lg break-all text-ink-900" data-testid="phone-number">
                <span ref={numberRef}>{info.valid ? info.international : info.raw}</span>
              </p>
              {info.valid ? (
                <p className="text-sm text-ink-500" data-testid="phone-country">
                  {info.country ? <><span aria-hidden>{flagEmoji(info.country)} </span>{countryName(info.country)} · </> : null}
                  Country code +{info.callingCode}
                </p>
              ) : (
                <p className="mt-0.5 flex items-start gap-1.5 text-xs text-peach-700">
                  <TriangleAlert size={13} className="mt-px shrink-0" />
                  <span>Saved before numbers were checked. <Link to={`/people/${contact.id}/edit`} className="underline">Update it</Link> to call from here.</span>
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            {href ? (
              <a
                href={href}
                onClick={() => setCalled(true)}
                aria-label={`Call ${contact.full_name} on ${info.valid ? info.international : ''}`}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-sage-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-sage-600 focus-visible:ring-2 focus-visible:ring-sage-400"
              >
                <PhoneCall size={16} /> Call
              </a>
            ) : (
              <span className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-full bg-cream-200 px-4 py-2.5 text-sm font-medium text-ink-400" aria-disabled="true">
                <PhoneCall size={16} /> Call
              </span>
            )}
            <button
              type="button"
              onClick={() => onCopy(info.valid ? info.e164 : info.raw)}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-3 py-2.5 text-sm font-medium whitespace-nowrap text-ink-700 ring-1 ring-cream-300 transition hover:bg-cream-100"
            >
              {copy === 'copied' ? <Check size={16} className="text-sage-600" /> : <Copy size={16} />}
              {copy === 'copied' ? 'Copied' : 'Copy number'}
            </button>
          </div>

          <p className="mt-2 min-h-4 text-xs" role="status" aria-live="polite">
            {copy === 'copied' && <span className="text-sage-700">Number copied to the clipboard.</span>}
            {copy === 'failed' && <span className="text-rose-700">Couldn't copy automatically. The number is selected: press Ctrl+C (⌘C on a Mac).</span>}
          </p>
          {called ? (
            <p className="text-xs text-ink-500">
              Spoke to them?{' '}
              <button type="button" onClick={onLogCall} className="font-medium text-lavender-600 hover:underline">Log this call</button>
            </p>
          ) : (
            <p className="text-xs text-ink-400">
              On a phone, Call opens the dialler with the number ready. On a computer it opens your calling app if one is set up; otherwise copy the number.
            </p>
          )}
        </>
      )}
    </Card>
  );
}
