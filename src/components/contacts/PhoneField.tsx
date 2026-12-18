import { CircleCheck } from 'lucide-react';
import { clsx } from 'clsx';
import { useMemo } from 'react';
import type { CountryCode } from 'libphonenumber-js';
import { Label } from '@/components/ui/Field';
import { CONTACT_LIMITS } from '@/utils/contacts';
import { callingCodeOf, countryOptions, examplePhone, flagEmoji, parsePhone } from '@/utils/phone';

interface Props {
  country: CountryCode;
  number: string;
  error?: string;
  onCountryChange(country: CountryCode): void;
  onNumberChange(number: string): void;
}

/**
 * Country calling code + number. A number typed with + (or 00) wins over the picker, so pasting
 * "+44 20 7946 0958" works whatever country is selected; the picker then follows the number.
 */
export function PhoneField({ country, number, error, onCountryChange, onNumberChange }: Props) {
  const options = useMemo(() => countryOptions(), []);
  const parsed = parsePhone(number, country);
  const placeholder = examplePhone(country);

  return (
    <div>
      <Label htmlFor="phone" hint="required">Phone</Label>
      <div className="grid grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)] gap-2">
        <select
          name="phone_country"
          aria-label="Country calling code"
          value={country}
          onChange={(e) => onCountryChange(e.target.value as CountryCode)}
          className={clsx('field appearance-none truncate pr-3', error && 'border-rose-500')}
        >
          {options.map((o) => (
            <option key={o.code} value={o.code}>{flagEmoji(o.code)} {o.name} (+{o.callingCode})</option>
          ))}
        </select>
        <input
          id="phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          required
          aria-required="true"
          aria-invalid={error ? true : undefined}
          aria-describedby="phone-help"
          maxLength={CONTACT_LIMITS.phoneMax}
          value={number}
          placeholder={placeholder ? `${placeholder}` : `+${callingCodeOf(country)} …`}
          onChange={(e) => {
            const v = e.target.value;
            onNumberChange(v);
            // Follow an international number's country, so the picker never disagrees with it.
            const p = v.trim().startsWith('+') || v.trim().startsWith('00') ? parsePhone(v) : null;
            if (p?.country && p.country !== country) onCountryChange(p.country);
          }}
          className={clsx('field', error && 'border-rose-500')}
        />
      </div>
      <p id="phone-help" className={clsx('mt-1 text-xs', error ? 'text-rose-700' : 'text-ink-400')} aria-live="polite">
        {error ? (
          error
        ) : parsed ? (
          <span className="inline-flex items-center gap-1 text-sage-700">
            <CircleCheck size={12} /> Saved as {parsed.international}
          </span>
        ) : (
          `Choose the country, then type the number. Numbers starting with + work too.`
        )}
      </p>
    </div>
  );
}
