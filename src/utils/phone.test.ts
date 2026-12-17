import { describe, expect, it } from 'vitest';
import { defaultPhoneCountry, describePhone, E164_RE, parsePhone, phoneFormFields, telHref, toE164 } from './phone';

describe('parsePhone', () => {
  it('reads international numbers whatever country is selected', () => {
    expect(parsePhone('+91 98765 43210', 'US')).toMatchObject({ e164: '+919876543210', country: 'IN', callingCode: '91', international: '+91 98765 43210' });
    expect(parsePhone('+44 20 7946 0958')).toMatchObject({ e164: '+442079460958', country: 'GB', callingCode: '44' });
    expect(parsePhone('+1 (415) 555-2671')).toMatchObject({ e164: '+14155552671', country: 'US' });
    expect(parsePhone('+61 4 1234 5678')).toMatchObject({ e164: '+61412345678', country: 'AU' });
    expect(parsePhone('+971 50 123 4567')).toMatchObject({ e164: '+971501234567', country: 'AE' });
  });

  it('treats a leading 00 as +', () => {
    expect(parsePhone('0044 7400 123456')?.e164).toBe('+447400123456');
  });

  it('reads national numbers with the selected country', () => {
    expect(parsePhone('98765 43210', 'IN')?.e164).toBe('+919876543210');
    expect(parsePhone('098765 43210', 'IN')?.e164).toBe('+919876543210');
    expect(parsePhone('(201) 555-0123', 'US')?.e164).toBe('+12015550123');
    expect(parsePhone('07400 123456', 'GB')?.e164).toBe('+447400123456');
  });

  it('rejects missing, malformed and impossible numbers', () => {
    for (const bad of ['', '   ', 'call me', '12345', '+1 555 0100', '+12', '98765 43210', '+91 98765 43210 ext 5', '+91<script>']) {
      expect({ bad, parsed: parsePhone(bad) }).toEqual({ bad, parsed: null });
    }
    expect(parsePhone('12345', 'IN')).toBeNull();
    expect(parsePhone('+9198765432101234567')).toBeNull();
  });

  it('always produces E.164', () => {
    for (const raw of ['+91 98765 43210', '+1 201 555 0123', '+49 1512 3456789', '+234 802 123 4567']) {
      expect(toE164(raw)).toMatch(E164_RE);
    }
  });
});

describe('telHref', () => {
  it('builds a tel: link from a stored E.164 number', () => {
    expect(telHref('+919876543210')).toBe('tel:+919876543210');
  });
  it('refuses anything that is not strict E.164, so nothing else reaches the href', () => {
    const scriptUrl = ['java', 'script:alert(1)'].join('');
    for (const bad of [null, '', '+91 98765 43210', scriptUrl, '+91987654321x', '919876543210', '+0123456789']) {
      expect({ bad, href: telHref(bad) }).toEqual({ bad, href: null });
    }
  });
});

describe('describePhone and phoneFormFields', () => {
  it('describes a saved number for the profile', () => {
    expect(describePhone('+919876543210')).toMatchObject({ valid: true, country: 'IN', callingCode: '91', international: '+91 98765 43210' });
    expect(describePhone('+1 555 0100')).toEqual({ valid: false, raw: '+1 555 0100' });
    expect(describePhone(null)).toBeNull();
  });

  it('splits a saved number into the country picker and number field', () => {
    expect(phoneFormFields('+442079460958', 'IN')).toEqual({ country: 'GB', number: '020 7946 0958' });
    expect(phoneFormFields(null, 'IN')).toEqual({ country: 'IN', number: '' });
    // An older number that is not valid is shown as typed, so it can be fixed.
    expect(phoneFormFields('+1 555 0100', 'IN')).toEqual({ country: 'IN', number: '+1 555 0100' });
  });

  it('picks the default country from the browser language', () => {
    expect(defaultPhoneCountry(['en-IN'])).toBe('IN');
    expect(defaultPhoneCountry(['en-GB', 'en'])).toBe('GB');
    expect(defaultPhoneCountry(['not a tag'])).toBe('IN');
    expect(defaultPhoneCountry([])).toBe('IN');
  });
});
