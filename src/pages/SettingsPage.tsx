import { Plus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { BirthdayRule, RelationshipType, ReminderPreferences } from '@/types';
import { RELATIONSHIP_TYPES } from '@/types';
import { useAppData } from '@/hooks/useAppData';
import { useAuth } from '@/hooks/useAuth';
import { Button, ButtonLink } from '@/components/ui/Button';
import { dataStore } from '@/services';
import { Card, CardHeader } from '@/components/ui/Card';
import { Select, TextInput, Toggle } from '@/components/ui/Field';
import { PageHeader } from '@/components/ui/PageHeader';
import { contactsOnDefault, DEFAULT_CHECKIN_INTERVALS, DEFAULT_EMAIL_HOUR } from '@/utils/checkins';
import {
  DEFAULT_BIRTHDAY_SCHEDULES,
  MAX_BIRTHDAY_DAYS_BEFORE,
  MAX_BIRTHDAY_RULES,
  ruleKindFor,
  sortRules,
  validateBirthdaySchedules,
} from '@/utils/birthdays';
import { NOTIFICATION_LABELS, RELATIONSHIP_LABELS } from '@/utils/labels';
import { todayInTimeZone, formatDate } from '@/utils/dates';

function timezones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
  } catch {
    return ['UTC'];
  }
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** "8:00 AM" (or "08:00" where the locale uses a 24-hour clock). */
function hourLabel(h: number): string {
  return new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function SavedNote({ show }: { show: boolean }) {
  return <span className={`text-sm text-sage-600 transition ${show ? 'opacity-100' : 'opacity-0'}`}>Saved</span>;
}

function useFlash() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setOn(false), 2000);
    return () => clearTimeout(t);
  }, [on]);
  return [on, () => setOn(true)] as const;
}

export function SettingsPage() {
  const { profile, prefs, contacts, updateProfile, updatePreferences, applyCheckinInterval } = useAppData();
  const { session, signOut } = useAuth();
  const zones = useMemo(() => timezones(), []);
  const { hash } = useLocation();
  const ready = !!profile && !!prefs;
  useEffect(() => {
    // Links such as /settings#birthday-schedules jump to that section.
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
  }, [ready, hash]);

  const [name, setName] = useState(profile?.display_name ?? '');
  const [tz, setTz] = useState(profile?.timezone ?? 'UTC');
  const [profileSaved, flashProfile] = useFlash();

  const [intervals, setIntervals] = useState<Record<RelationshipType, number>>(prefs?.checkin_defaults ?? DEFAULT_CHECKIN_INTERVALS);
  const [window_, setWindow] = useState(prefs?.due_soon_window_days ?? 3);
  const [schedules, setSchedules] = useState<Record<RelationshipType, BirthdayRule[]>>(prefs?.birthday_schedules ?? DEFAULT_BIRTHDAY_SCHEDULES);
  const [rhythmSaved, flashRhythm] = useFlash();
  const [applyExisting, setApplyExisting] = useState(true);
  const [rhythmNote, setRhythmNote] = useState<string | null>(null);
  const [rhythmError, setRhythmError] = useState<string | null>(null);
  const [savingRhythm, setSavingRhythm] = useState(false);

  if (!profile || !prefs) return null;

  // People whose interval still equals the saved default for their type follow a changed default.
  const changedTypes = RELATIONSHIP_TYPES.filter((r) => intervals[r] !== prefs.checkin_defaults[r]);
  const affected = changedTypes.reduce((n, r) => n + contactsOnDefault(contacts, r, prefs.checkin_defaults[r]).length, 0);

  const toggle = (key: keyof Pick<ReminderPreferences, 'in_app_enabled' | 'email_enabled' | 'notify_checkins' | 'notify_birthdays' | 'notify_gifts'>) =>
    (v: boolean) => updatePreferences({ [key]: v });

  const setRule = (rel: RelationshipType, idx: number, patch: Partial<BirthdayRule>) =>
    setSchedules((s) => ({
      ...s,
      [rel]: s[rel].map((r, i) => {
        if (i !== idx) return r;
        const next = { ...r, ...patch };
        return { ...next, kind: ruleKindFor(next.days_before, next.kind) };
      }),
    }));
  const addRule = (rel: RelationshipType) =>
    setSchedules((s) => {
      const used = new Set(s[rel].map((r) => r.days_before));
      const day = [7, 3, 1, 14, 0, 2, 5, 10, 21, 30].find((d) => !used.has(d)) ?? 0;
      return { ...s, [rel]: [...s[rel], { days_before: day, kind: ruleKindFor(day, 'upcoming_birthday') }] };
    });
  const scheduleError = validateBirthdaySchedules(schedules);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" />

      <Card>
        <CardHeader title="Profile" subtitle={session?.email} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextInput label="Display name" name="display_name" value={name} onChange={(e) => setName(e.target.value)} />
          <Select label="Timezone" name="timezone" hint={`Today: ${formatDate(todayInTimeZone(tz))}`} value={tz} onChange={(e) => setTz(e.target.value)}>
            {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
          </Select>
        </div>
        <p className="mt-3 text-sm text-ink-500">Reminders are calculated and sent according to your local date in this timezone.</p>
        <div className="mt-5 flex items-center justify-end gap-3">
          <SavedNote show={profileSaved} />
          <Button disabled={!name.trim()} onClick={async () => { await updateProfile({ display_name: name.trim(), timezone: tz }); flashProfile(); }}>Save profile</Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Notifications" subtitle="Choose how CircleBack nudges you." />
        <div className="divide-y divide-cream-200">
          <Toggle label="In-app notifications" description="Reminders in your notification centre." checked={prefs.in_app_enabled} onChange={toggle('in_app_enabled')} />
          <Toggle label="Email reminders" description="A daily email when something needs your attention. In-app reminders continue either way." checked={prefs.email_enabled} onChange={toggle('email_enabled')} />
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <label htmlFor="email_hour" className={`block font-medium ${prefs.email_enabled ? 'text-ink-900' : 'text-ink-400'}`}>Email time</label>
              <span className="block text-sm text-ink-500">Your daily email goes out from this hour, in {profile.timezone.replace(/_/g, ' ')}.</span>
            </span>
            <select id="email_hour" name="email_hour" disabled={!prefs.email_enabled} value={prefs.email_hour ?? DEFAULT_EMAIL_HOUR}
              onChange={(e) => updatePreferences({ email_hour: Number(e.target.value) })}
              className="field w-auto min-w-36 appearance-none bg-[length:16px] bg-[right_0.9rem_center] bg-no-repeat pr-10 disabled:opacity-50"
              style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2377708a' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}>
              {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          </div>
        </div>
        <p className="mt-4 mb-1 text-xs font-medium tracking-wide text-ink-400 uppercase">Remind me about</p>
        <div className="divide-y divide-cream-200">
          <Toggle label={NOTIFICATION_LABELS.checkin_overdue} checked={prefs.notify_checkins} onChange={toggle('notify_checkins')} />
          <Toggle label="Birthdays" description="Upcoming birthdays and birthday-today reminders." checked={prefs.notify_birthdays} onChange={toggle('notify_birthdays')} />
          <Toggle label={NOTIFICATION_LABELS.gift_preparation} checked={prefs.notify_gifts} onChange={toggle('notify_gifts')} />
        </div>
        <p className="mt-4 rounded-xl bg-cream-200/60 px-3 py-2 text-xs text-ink-500">
          {dataStore.mode === 'supabase'
            ? 'Reminders are checked every hour on the server, so they arrive even when CircleBack is closed. Each reminder shows whether its email was queued, sent or skipped.'
            : 'Demo mode keeps everything in this browser and never sends email. Emails need VITE_DATA_MODE=supabase and the send-reminders function.'}
        </p>
      </Card>

      <Card>
        <CardHeader title="Relationship rhythm" subtitle="Default check-in intervals for new people. You can still change them per person." />
        <div className="grid gap-4 sm:grid-cols-2">
          {RELATIONSHIP_TYPES.map((r) => (
            <TextInput key={r} label={RELATIONSHIP_LABELS[r]} hint="days" type="number" min={1} max={730} name={`interval_${r}`} value={intervals[r]}
              onChange={(e) => setIntervals((s) => ({ ...s, [r]: Math.min(730, Math.max(1, Math.round(Number(e.target.value)) || 1)) }))} />
          ))}
          <TextInput label="'Due soon' window" hint="days before" type="number" min={0} max={30} name="due_soon" value={window_} onChange={(e) => setWindow(Math.min(30, Math.max(0, Number(e.target.value) || 0)))} />
        </div>
        {changedTypes.length > 0 && affected > 0 && (
          <label className="mt-4 flex items-start gap-2.5 rounded-xl bg-lavender-50/70 px-3 py-2.5 text-sm text-ink-700">
            <input type="checkbox" className="mt-0.5 accent-lavender-600" checked={applyExisting} onChange={(e) => setApplyExisting(e.target.checked)} />
            <span>
              Also update {affected} {affected === 1 ? 'person' : 'people'} still on the old default.
              <span className="block text-xs text-ink-500">People you gave a custom rhythm keep it.</span>
            </span>
          </label>
        )}

        <h3 id="birthday-schedules" className="mt-8 mb-1 scroll-mt-24 font-sans text-sm font-semibold text-ink-700">Birthday reminder schedules</h3>
        <p className="mb-4 text-sm text-ink-500">
          When to be reminded before each birthday, by relationship. Up to {MAX_BIRTHDAY_RULES} reminders each, from 0 to {MAX_BIRTHDAY_DAYS_BEFORE} days before.
          If a reminder day is missed, it shows on the next day you open CircleBack.
        </p>
        <div className="space-y-4">
          {RELATIONSHIP_TYPES.map((r) => (
            <div key={r} className="rounded-2xl bg-cream-50 p-4 ring-1 ring-cream-300/60" data-testid={`schedule-${r}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-medium">{RELATIONSHIP_LABELS[r]}</p>
                <button type="button" className="text-xs text-ink-400 hover:text-lavender-600 hover:underline"
                  onClick={() => setSchedules((s) => ({ ...s, [r]: structuredClone(DEFAULT_BIRTHDAY_SCHEDULES[r]) }))}>
                  Use default
                </button>
              </div>
              <div className="space-y-2">
                {schedules[r].length === 0 && <p className="text-sm text-ink-400">No birthday reminders for this group.</p>}
                {schedules[r].map((rule, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input type="number" min={0} max={MAX_BIRTHDAY_DAYS_BEFORE} aria-label={`${RELATIONSHIP_LABELS[r]} reminder ${idx + 1}: days before`} className="field w-20 py-1.5" value={rule.days_before}
                      onChange={(e) => setRule(r, idx, { days_before: Math.min(MAX_BIRTHDAY_DAYS_BEFORE, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} />
                    <span className="text-sm whitespace-nowrap text-ink-500">{rule.days_before === 0 ? 'on the day' : rule.days_before === 1 ? 'day before' : 'days before'} →</span>
                    {rule.days_before === 0 ? (
                      <span className="field flex-1 bg-cream-100 py-1.5 text-ink-500">{NOTIFICATION_LABELS.birthday_today}</span>
                    ) : (
                      <select aria-label={`${RELATIONSHIP_LABELS[r]} reminder ${idx + 1}: type`} className="field flex-1 py-1.5" value={rule.kind} onChange={(e) => setRule(r, idx, { kind: e.target.value as BirthdayRule['kind'] })}>
                        <option value="upcoming_birthday">{NOTIFICATION_LABELS.upcoming_birthday}</option>
                        <option value="gift_preparation">{NOTIFICATION_LABELS.gift_preparation}</option>
                      </select>
                    )}
                    <button type="button" className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-700" aria-label="Remove reminder"
                      onClick={() => setSchedules((s) => ({ ...s, [r]: s[r].filter((_, i) => i !== idx) }))}><X size={15} /></button>
                  </div>
                ))}
              </div>
              {schedules[r].length < MAX_BIRTHDAY_RULES && (
                <button type="button" className="mt-2 inline-flex items-center gap-1 text-sm text-lavender-600 hover:underline" onClick={() => addRule(r)}>
                  <Plus size={14} /> Add reminder
                </button>
              )}
            </div>
          ))}
        </div>
        {scheduleError && <p className="mt-3 text-sm text-rose-700" role="alert">{scheduleError}</p>}
        {rhythmError && <p className="mt-4 text-sm text-rose-700" role="alert">{rhythmError}</p>}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          {rhythmNote && rhythmSaved ? <span className="text-sm text-sage-600">{rhythmNote}</span> : <SavedNote show={rhythmSaved} />}
          <Button variant="ghost" onClick={() => { setIntervals(DEFAULT_CHECKIN_INTERVALS); setSchedules(structuredClone(DEFAULT_BIRTHDAY_SCHEDULES)); setWindow(3); }}>Reset to defaults</Button>
          <Button disabled={savingRhythm || !!scheduleError} onClick={async () => {
            const cleaned = Object.fromEntries(RELATIONSHIP_TYPES.map((r) => [r, sortRules(schedules[r])])) as Record<RelationshipType, BirthdayRule[]>;
            setSchedules(cleaned);
            setSavingRhythm(true);
            setRhythmError(null);
            try {
              const previous = prefs.checkin_defaults;
              await updatePreferences({ checkin_defaults: intervals, birthday_schedules: cleaned, due_soon_window_days: window_ });
              let moved = 0;
              if (applyExisting) {
                for (const r of changedTypes) moved += await applyCheckinInterval(r, previous[r], intervals[r]);
              }
              setRhythmNote(moved ? `Saved · ${moved} ${moved === 1 ? 'person' : 'people'} updated` : null);
              flashRhythm();
            } catch (e) {
              setRhythmError(e instanceof Error ? e.message : 'Could not save. Please try again.');
            } finally {
              setSavingRhythm(false);
            }
          }}>{savingRhythm ? 'Saving…' : 'Save rhythm'}</Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Account" subtitle={dataStore.mode === 'supabase' ? 'Secured by Supabase Auth.' : 'Demo mode: stored in this browser only.'} />
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/reset-password" variant="secondary">Change password</ButtonLink>
          <Button variant="secondary" onClick={signOut}>Sign out</Button>
        </div>
      </Card>
    </div>
  );
}
