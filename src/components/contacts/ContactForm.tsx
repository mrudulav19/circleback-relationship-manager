import { useMemo, useState, type FormEvent } from 'react';
import type { ClosenessLevel, Contact, ContactInput, RelationshipType } from '@/types';
import { RELATIONSHIP_TYPES } from '@/types';
import { Button } from '@/components/ui/Button';
import { Select, TextArea, TextInput } from '@/components/ui/Field';
import { CLOSENESS_LABELS, RELATIONSHIP_LABELS } from '@/utils/labels';
import { isValidMonthDay } from '@/utils/dates';
import { DEFAULT_CHECKIN_INTERVALS } from '@/utils/checkins';
import { ClosenessPicker } from './ClosenessPicker';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface Props {
  initial?: Contact;
  defaults?: Record<RelationshipType, number>;
  today: string;
  submitLabel: string;
  onSubmit(input: ContactInput): Promise<void>;
  onCancel(): void;
}

export function ContactForm({ initial, defaults = DEFAULT_CHECKIN_INTERVALS, today, submitLabel, onSubmit, onCancel }: Props) {
  const [form, setForm] = useState({
    full_name: initial?.full_name ?? '',
    relationship_type: (initial?.relationship_type ?? 'friend') as RelationshipType,
    closeness_level: (initial?.closeness_level ?? 3) as ClosenessLevel,
    email: initial?.email ?? '',
    phone: initial?.phone ?? '',
    birthday_month: initial?.birthday_month ? String(initial.birthday_month) : '',
    birthday_day: initial?.birthday_day ? String(initial.birthday_day) : '',
    birth_year: initial?.birth_year ? String(initial.birth_year) : '',
    last_contacted_at: initial?.last_contacted_at ?? '',
    checkin_interval_days: String(initial?.checkin_interval_days ?? defaults.friend),
    interests: initial?.interests.join(', ') ?? '',
    notes: initial?.notes ?? '',
  });
  const [intervalTouched, setIntervalTouched] = useState(Boolean(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const currentYear = Number(today.slice(0, 4));
  const dayOptions = useMemo(() => Array.from({ length: 31 }, (_, i) => i + 1), []);

  function validate() {
    const e: Record<string, string> = {};
    if (!form.full_name.trim()) e.full_name = 'Name is required';
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Enter a valid email';
    const hasM = Boolean(form.birthday_month);
    const hasD = Boolean(form.birthday_day);
    if (hasM !== hasD) e.birthday_day = 'Choose both month and day';
    if (hasM && hasD && !isValidMonthDay(Number(form.birthday_month), Number(form.birthday_day))) e.birthday_day = 'That date does not exist';
    if (form.birth_year) {
      const y = Number(form.birth_year);
      if (!Number.isInteger(y) || y < 1900 || y > currentYear) e.birth_year = `Use a year between 1900 and ${currentYear}`;
      if (form.birthday_month === '2' && form.birthday_day === '29' && y && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)))
        e.birth_year = `${y} was not a leap year`;
    }
    const iv = Number(form.checkin_interval_days);
    if (!Number.isInteger(iv) || iv < 1 || iv > 730) e.checkin_interval_days = '1 – 730 days';
    if (form.last_contacted_at && form.last_contacted_at > today) e.last_contacted_at = 'Cannot be in the future';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (!validate()) return;
    setSaving(true);
    setSubmitError(null);
    try {
      await onSubmit({
        full_name: form.full_name.trim(),
        relationship_type: form.relationship_type,
        closeness_level: form.closeness_level,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        birthday_month: form.birthday_month ? Number(form.birthday_month) : null,
        birthday_day: form.birthday_day ? Number(form.birthday_day) : null,
        birth_year: form.birth_year ? Number(form.birth_year) : null,
        last_contacted_at: form.last_contacted_at || null,
        checkin_interval_days: Number(form.checkin_interval_days),
        interests: form.interests.split(',').map((s) => s.trim()).filter(Boolean),
        notes: form.notes.trim(),
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not save');
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8" noValidate>
      <section className="card space-y-5 p-5 sm:p-7">
        <h2 className="text-lg font-medium">About them</h2>
        <TextInput label="Full name" name="full_name" value={form.full_name} onChange={(e) => set('full_name', e.target.value)} error={errors.full_name} autoFocus placeholder="e.g. Ava Thompson" />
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
          <TextInput label="Email" hint="optional" name="email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} error={errors.email} />
          <TextInput label="Phone" hint="optional" name="phone" type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} />
        </div>
      </section>

      <section className="card space-y-5 p-5 sm:p-7">
        <h2 className="text-lg font-medium">Birthday</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Select label="Month" name="birthday_month" value={form.birthday_month} onChange={(e) => set('birthday_month', e.target.value)}>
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
        <TextInput label="Interests & hobbies" hint="comma separated" name="interests" value={form.interests} onChange={(e) => set('interests', e.target.value)} placeholder="Pottery, jazz, trail running" />
        <TextArea label="Personal notes" name="notes" rows={4} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Things to remember, ask about, or celebrate…" />
      </section>

      {submitError && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{submitError}</p>}
      <div className="flex justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : submitLabel}</Button>
      </div>
    </form>
  );
}
