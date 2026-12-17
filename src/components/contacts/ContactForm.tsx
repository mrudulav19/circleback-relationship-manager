import { AlertCircle, Info } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { ClosenessLevel, Contact, ContactInput, RelationshipType } from '@/types';
import { RELATIONSHIP_TYPES } from '@/types';
import { Button } from '@/components/ui/Button';
import { Select, TextArea, TextInput } from '@/components/ui/Field';
import { TagInput } from '@/components/ui/TagInput';
import { CLOSENESS_LABELS, RELATIONSHIP_LABELS } from '@/utils/labels';
import { DEFAULT_CHECKIN_INTERVALS, nextCheckInDate } from '@/utils/checkins';
import { diffDays, formatDate, relativeDays } from '@/utils/dates';
import {
  CONTACT_LIMITS, findPossibleDuplicates, interestCounts, normalizeContactInput, validateContact, type ContactErrors,
} from '@/utils/contacts';
import { countryName, defaultPhoneCountry, phoneFormFields, toE164 } from '@/utils/phone';
import { PHONE_ERRORS } from '@/utils/contacts';
import { ClosenessPicker } from './ClosenessPicker';
import { PhoneField } from './PhoneField';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface Props {
  initial?: Contact;
  defaults?: Record<RelationshipType, number>;
  /** All of the user's contacts: for duplicate warnings and interest suggestions. */
  contacts?: Contact[];
  today: string;
  submitLabel: string;
  onSubmit(input: ContactInput): Promise<void>;
  onCancel(): void;
}

const FIELD_ORDER: (keyof ContactInput)[] = [
  'full_name', 'relationship_type', 'closeness_level', 'phone', 'email', 'birthday_month', 'birthday_day', 'birth_year',
  'last_contacted_at', 'checkin_interval_days', 'interests', 'notes',
];

export function ContactForm({ initial, defaults = DEFAULT_CHECKIN_INTERVALS, contacts = [], today, submitLabel, onSubmit, onCancel }: Props) {
  const initialForm = useMemo(() => {
    const phone = phoneFormFields(initial?.phone, defaultPhoneCountry());
    return {
    full_name: initial?.full_name ?? '',
    relationship_type: (initial?.relationship_type ?? 'friend') as RelationshipType,
    closeness_level: (initial?.closeness_level ?? 3) as ClosenessLevel,
    email: initial?.email ?? '',
    phone: phone.number,
    phone_country: phone.country,
    birthday_month: initial?.birthday_month ? String(initial.birthday_month) : '',
    birthday_day: initial?.birthday_day ? String(initial.birthday_day) : '',
    birth_year: initial?.birth_year ? String(initial.birth_year) : '',
    last_contacted_at: initial?.last_contacted_at ?? '',
    checkin_interval_days: String(initial?.checkin_interval_days ?? defaults.friend),
    interests: initial?.interests ?? ([] as string[]),
    notes: initial?.notes ?? '',
    };
    // Reset only when a different person is loaded, never while the same one is being edited.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [initial?.id]);
  const [form, setForm] = useState(initialForm);
  const [intervalTouched, setIntervalTouched] = useState(Boolean(initial));
  const [errors, setErrors] = useState<ContactErrors>({});
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    // Clear a field's error as soon as the person edits it.
    setErrors((e) => (e[key as keyof ContactErrors] ? { ...e, [key]: undefined } : e));
  };

  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  useEffect(() => {
    if (!dirty || saving) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saving]);

  const dayOptions = useMemo(() => Array.from({ length: 31 }, (_, i) => i + 1), []);
  const duplicates = useMemo(() => findPossibleDuplicates(form.full_name, contacts, initial?.id), [form.full_name, contacts, initial?.id]);
  const suggestions = useMemo(() => interestCounts(contacts).map((t) => t.name), [contacts]);

  const toInput = (): ContactInput => ({
    full_name: form.full_name,
    relationship_type: form.relationship_type,
    closeness_level: form.closeness_level,
    email: form.email.trim() || null,
    // Stored as E.164. An invalid number is passed on as typed, so validation can explain it.
    phone: toE164(form.phone, form.phone_country) ?? (form.phone.trim() || null),
    birthday_month: form.birthday_month ? Number(form.birthday_month) : null,
    birthday_day: form.birthday_day ? Number(form.birthday_day) : null,
    birth_year: form.birth_year ? Number(form.birth_year) : null,
    last_contacted_at: form.last_contacted_at || null,
    checkin_interval_days: form.checkin_interval_days === '' ? Number.NaN : Number(form.checkin_interval_days),
    interests: form.interests,
    notes: form.notes,
  });

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    const input = normalizeContactInput(toInput());
    const found = validateContact(input, today);
    if (found.phone === PHONE_ERRORS.invalid && !/^\s*(\+|00)/.test(form.phone)) {
      const country = countryName(form.phone_country);
      found.phone = `That doesn't look like a valid ${country} number. Check the digits, or start with + and the country code.`;
    }
    setErrors(found);
    const firstBad = FIELD_ORDER.find((k) => found[k]);
    if (firstBad) {
      const el = formRef.current?.querySelector<HTMLElement>(`[name="${firstBad}"]`);
      el?.focus();
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    setSaving(true);
    setSubmitError(null);
    try {
      await onSubmit(input);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not save. Please try again.');
      setSaving(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-8" noValidate aria-busy={saving}>
      <section className="card space-y-5 p-5 sm:p-7">
        <h2 className="text-lg font-medium">About them</h2>
        <TextInput label="Full name" name="full_name" value={form.full_name} onChange={(e) => set('full_name', e.target.value)} error={errors.full_name} autoFocus={!initial} maxLength={CONTACT_LIMITS.nameMax} autoComplete="off" placeholder="e.g. Ava Thompson" />
        {duplicates.length > 0 && (
          <p className="-mt-3 flex items-start gap-2 rounded-xl bg-peach-50 px-3 py-2 text-sm text-ink-700">
            <Info size={16} className="mt-0.5 shrink-0 text-peach-500" />
            <span>
              You already have {duplicates.length === 1 ? 'someone' : `${duplicates.length} people`} called{' '}
              <Link to={`/people/${duplicates[0].id}`} className="font-medium text-lavender-700 hover:underline">{duplicates[0].full_name}</Link>.
              You can still save if this is a different person.
            </span>
          </p>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          <Select
            label="Relationship"
            name="relationship_type"
            value={form.relationship_type}
            onChange={(e) => {
              const rel = e.target.value as RelationshipType;
              set('relationship_type', rel);
              if (!intervalTouched) set('checkin_interval_days', String(defaults[rel]));
            }}
          >
            {RELATIONSHIP_TYPES.map((r) => (
              <option key={r} value={r}>{RELATIONSHIP_LABELS[r]}</option>
            ))}
          </Select>
          <div>
            <p className="mb-1.5 flex justify-between text-sm font-medium text-ink-700">
              Closeness <span className="text-xs font-normal text-ink-400">{CLOSENESS_LABELS[form.closeness_level]}</span>
            </p>
            <ClosenessPicker value={form.closeness_level} onChange={(v) => set('closeness_level', v)} />
          </div>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <PhoneField
            country={form.phone_country}
            number={form.phone}
            error={errors.phone}
            onCountryChange={(v) => set('phone_country', v)}
            onNumberChange={(v) => set('phone', v)}
          />
          <TextInput label="Email" hint="optional" name="email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} error={errors.email} maxLength={CONTACT_LIMITS.emailMax} autoComplete="off" placeholder="name@example.com" />
        </div>
      </section>

      <section className="card space-y-5 p-5 sm:p-7">
        <h2 className="text-lg font-medium">Birthday</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Select label="Month" name="birthday_month" value={form.birthday_month} onChange={(e) => { set('birthday_month', e.target.value); setErrors((x) => ({ ...x, birthday_day: undefined })); }}>
            <option value="">—</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </Select>
          <Select label="Day" name="birthday_day" value={form.birthday_day} onChange={(e) => set('birthday_day', e.target.value)} error={errors.birthday_day}>
            <option value="">—</option>
            {dayOptions.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </Select>
          <TextInput label="Birth year" hint="if known" name="birth_year" inputMode="numeric" value={form.birth_year} onChange={(e) => set('birth_year', e.target.value.replace(/\D/g, '').slice(0, 4))} error={errors.birth_year} className="col-span-2 sm:col-span-1" />
        </div>
        {form.birthday_month === '2' && form.birthday_day === '29' && (
          <p className="text-sm text-ink-500">Leap-day birthday: reminders use 28 February in non-leap years.</p>
        )}
      </section>

      <section className="card space-y-5 p-5 sm:p-7">
        <h2 className="text-lg font-medium">Staying in touch</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextInput label="Last contacted" hint="optional" name="last_contacted_at" type="date" max={today} value={form.last_contacted_at} onChange={(e) => set('last_contacted_at', e.target.value)} error={errors.last_contacted_at} />
          <TextInput
            label="Check in every"
            hint="days"
            name="checkin_interval_days"
            type="number"
            min={1}
            max={730}
            value={form.checkin_interval_days}
            onChange={(e) => {
              setIntervalTouched(true);
              set('checkin_interval_days', e.target.value);
            }}
            error={errors.checkin_interval_days}
          />
        </div>
        <CheckInPreview last={form.last_contacted_at} interval={form.checkin_interval_days} today={today} />
        <TagInput
          label="Interests & hobbies"
          name="interests"
          value={form.interests}
          onChange={(v) => set('interests', v)}
          suggestions={suggestions}
          max={CONTACT_LIMITS.interestsMax}
          maxLength={CONTACT_LIMITS.interestMax}
          error={errors.interests}
          placeholder="Pottery, jazz, trail running"
        />
        <TextArea
          label="Personal notes"
          hint={`${form.notes.length.toLocaleString()}/${CONTACT_LIMITS.notesMax.toLocaleString()}`}
          name="notes"
          rows={5}
          maxLength={CONTACT_LIMITS.notesMax}
          value={form.notes}
          onChange={(e) => set('notes', e.target.value)}
          error={errors.notes}
          placeholder="Things to remember, ask about, or celebrate…"
        />
      </section>

      {Object.values(errors).some(Boolean) && !submitError && (
        <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          <AlertCircle size={16} /> Please fix the highlighted fields.
        </p>
      )}
      {submitError && <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert"><AlertCircle size={16} /> {submitError}</p>}
      <div className="sticky bottom-0 -mx-1 flex justify-end gap-3 bg-gradient-to-t from-cream-50 via-cream-50 to-transparent px-1 pt-6 pb-4 md:static md:bg-none md:p-0">
        <Button type="button" variant="ghost" onClick={() => { if (!dirty || window.confirm('Discard your changes?')) onCancel(); }}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : submitLabel}</Button>
      </div>
    </form>
  );
}

/** Live "next check-in" line under the rhythm fields, so the effect of an interval is visible before saving. */
function CheckInPreview({ last, interval, today }: { last: string; interval: string; today: string }) {
  const days = Number(interval);
  if (!Number.isInteger(days) || days < 1 || days > 730) return null;
  const next = nextCheckInDate(last || null, days);
  const text = next
    ? `Next check-in ${formatDate(next, true)} (${relativeDays(diffDays(today, next))}).`
    : 'No contact yet, so a check-in is due now.';
  return (
    <p className="-mt-2 flex items-start gap-2 text-xs text-ink-500">
      <Info size={14} className="mt-px shrink-0 text-lavender-500" />
      <span>{text} Logging an interaction moves the last-contact date forward automatically.</span>
    </p>
  );
}
