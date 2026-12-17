import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { Label } from './Field';

interface Props {
  label: string;
  hint?: string;
  name: string;
  value: string[];
  onChange(next: string[]): void;
  /** Existing tags offered as autocomplete suggestions. */
  suggestions?: string[];
  placeholder?: string;
  max?: number;
  maxLength?: number;
  error?: string | null;
}

/** Chip-style list input: Enter or comma adds, Backspace on an empty field removes the last chip. */
export function TagInput({ label, hint, name, value, onChange, suggestions = [], placeholder, max = 20, maxLength = 40, error }: Props) {
  const [draft, setDraft] = useState('');
  const listId = useId();
  const has = (t: string) => value.some((v) => v.toLowerCase() === t.toLowerCase());

  const add = (raw: string) => {
    const parts = raw.split(/[,;\n]/).map((p) => p.replace(/\s+/g, ' ').trim().slice(0, maxLength)).filter(Boolean);
    const next = [...value];
    for (const p of parts) if (next.length < max && !next.some((v) => v.toLowerCase() === p.toLowerCase())) next.push(p);
    if (next.length !== value.length) onChange(next);
    setDraft('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && draft.trim()) {
      e.preventDefault();
      add(draft);
    } else if (e.key === 'Enter') {
      e.preventDefault(); // never submit the whole form from this field
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const full = value.length >= max;
  return (
    <div>
      <Label htmlFor={name} hint={hint ?? `${value.length}/${max}`}>{label}</Label>
      <div className={clsx('field flex min-h-[46px] flex-wrap items-center gap-1.5 py-1.5', error && 'border-rose-500')}>
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-lavender-50 py-0.5 pr-1 pl-2.5 text-sm text-lavender-700 ring-1 ring-lavender-100">
            {t}
            <button type="button" onClick={() => onChange(value.filter((v) => v !== t))} className="rounded-full p-0.5 hover:bg-lavender-100" aria-label={`Remove ${t}`}>
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          id={name}
          name={name}
          list={listId}
          className="min-w-[8rem] flex-1 bg-transparent py-1 outline-none placeholder:text-ink-400"
          value={draft}
          maxLength={maxLength}
          disabled={full}
          placeholder={full ? 'Limit reached' : value.length ? 'Add another…' : placeholder}
          onChange={(e) => {
            const v = e.target.value;
            // A picked datalist suggestion or a pasted list is added immediately.
            const inputType = (e.nativeEvent as InputEvent).inputType;
            const pickedSuggestion = (!inputType || inputType === 'insertReplacementText') && suggestions.includes(v);
            if (/[,;\n]/.test(v) || pickedSuggestion) add(v);
            else setDraft(v);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => draft.trim() && add(draft)}
        />
        <datalist id={listId}>
          {suggestions.filter((s) => !has(s)).map((s) => <option key={s} value={s} />)}
        </datalist>
      </div>
      {error ? <p className="mt-1 text-xs text-rose-700">{error}</p> : <p className="mt-1 text-xs text-ink-400">Press Enter or comma to add.</p>}
    </div>
  );
}
