import {
  getCountries,
  getCountryCallingCode,
  getExampleNumber,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js/max';
import examples from 'libphonenumber-js/mobile/examples';

/**
 * Phone numbers: parsing, validation, E.164 storage and display.
 *
 * Numbers are stored in E.164 (`+919876543210`): one `+`, the country calling code and the
 * national number, digits only, at most 15 digits. The database enforces the same shape
 * (contacts_phone_rules trigger in supabase/migrations/20261217800000_phone_and_gift_priority.sql).
 * Parsing and per-country validation come from libphonenumber-js (Google's libphonenumber rules).
 */

export const E164_RE = /^\+[1-9][0-9]{6,14}$/;

/** Used when the browser locale has no region (for example plain "en"). */
export const FALLBACK_COUNTRY: CountryCode = 'IN';

const ALL_COUNTRIES = new Set<string>(getCountries());
export const isCountryCode = (v: string | null | undefined): v is CountryCode => !!v && ALL_COUNTRIES.has(v);

/** The region of the browser's language ("en-IN" → IN), or the fallback. */
export function defaultPhoneCountry(languages: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]): CountryCode {
  for (const lang of languages) {
    try {
      const region = new Intl.Locale(lang).maximize().region;
      if (isCountryCode(region)) return region;
    } catch {
      // Ignore malformed language tags.
    }
  }
  return FALLBACK_COUNTRY;
}

export interface PhoneInfo {
  /** "+919876543210" */
  e164: string;
  /** "IN", or undefined for numbers that are not tied to one country (e.g. +800). */
  country: CountryCode | undefined;
  /** "91" */
  callingCode: string;
  /** "+91 98765 43210" */
  international: string;
  /** "098765 43210" style, as dialled inside the country. */
  national: string;
}

/**
 * Parses what a person typed. A number starting with + (or 00) is read as international and
 * the country is ignored; anything else is read as a number of `country`.
 * Returns null when the text is not a valid phone number.
 */
export function parsePhone(raw: string | null | undefined, country?: CountryCode): PhoneInfo | null {
  const text = (raw ?? '').trim();
  if (!text || text.length > 40) return null;
  // Only phone characters: digits, spaces, + ( ) - . /
  if (!/^\+?[0-9 ().\-/]+$/.test(text)) return null;
  const intl = text.startsWith('00') ? `+${text.slice(2)}` : text;
  const parsed = parsePhoneNumberFromString(intl, intl.startsWith('+') ? undefined : country);
  if (!parsed || !parsed.isValid()) return null;
  const e164 = parsed.number;
  if (!E164_RE.test(e164)) return null;
  return {
    e164,
    country: parsed.country,
    callingCode: parsed.countryCallingCode,
    international: parsed.formatInternational(),
    national: parsed.formatNational(),
  };
}

/** E.164 for a valid number, otherwise null. */
export const toE164 = (raw: string | null | undefined, country?: CountryCode): string | null => parsePhone(raw, country)?.e164 ?? null;

/**
 * A `tel:` URL for a stored number, or null when the value is not strict E.164.
 * Only `+` and digits ever reach the href, so nothing else can be injected into it.
 */
export function telHref(phone: string | null | undefined): string | null {
  const v = (phone ?? '').trim();
  return E164_RE.test(v) ? `tel:${v}` : null;
}

/** Display information for a saved number: parsed when possible, the raw text otherwise. */
export function describePhone(phone: string | null | undefined): (PhoneInfo & { valid: true }) | { valid: false; raw: string } | null {
  const v = (phone ?? '').trim();
  if (!v) return null;
  const info = parsePhone(v);
  return info ? { ...info, valid: true } : { valid: false, raw: v };
}

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

export const countryName = (code: CountryCode): string => regionNames?.of(code) ?? code;

/** Regional-indicator flag emoji, e.g. IN → 🇮🇳. */
export const flagEmoji = (code: CountryCode): string =>
  String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));

export interface CountryOption {
  code: CountryCode;
  name: string;
  callingCode: string;
}

let cachedOptions: CountryOption[] | null = null;
/** Every country libphonenumber knows, sorted by English name. */
export function countryOptions(): CountryOption[] {
  cachedOptions ??= getCountries()
    .map((code) => ({ code, name: countryName(code), callingCode: getCountryCallingCode(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return cachedOptions;
}

/** "98765 43210": an example mobile number for the placeholder. */
export function examplePhone(country: CountryCode): string {
  return getExampleNumber(country, examples)?.formatNational() ?? '';
}

export const callingCodeOf = (country: CountryCode): string => getCountryCallingCode(country);

/**
 * Splits a stored number into the country picker and the number field for the edit form.
 * Valid numbers show in national format; anything else is left as typed so it can be fixed.
 */
export function phoneFormFields(phone: string | null | undefined, fallback: CountryCode): { country: CountryCode; number: string } {
  const info = phone ? parsePhone(phone, fallback) : null;
  if (info?.country) return { country: info.country, number: info.national };
  if (info) return { country: fallback, number: info.international };
  return { country: fallback, number: phone ?? '' };
}
