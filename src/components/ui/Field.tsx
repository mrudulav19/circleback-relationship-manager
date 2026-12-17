import { clsx } from 'clsx';
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

export function Label({ children, hint, htmlFor }: { children: ReactNode; hint?: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between text-sm font-medium text-ink-700">
      <span>{children}</span>
      {hint && <span className="text-xs font-normal text-ink-400">{hint}</span>}
    </label>
  );
}

interface Wrap {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
}

function FieldShell({ label, hint, error, id, children }: Wrap & { id?: string; children: ReactNode }) {
  return (
    <div>
      {label && (
        <Label htmlFor={id} hint={hint}>
          {label}
        </Label>
      )}
      {children}
      {error && <p className="mt-1 text-xs text-rose-700">{error}</p>}
    </div>
  );
}

export function TextInput({ label, hint, error, className, id, ...rest }: Wrap & InputHTMLAttributes<HTMLInputElement>) {
  const fid = id ?? rest.name;
  return (
    <FieldShell label={label} hint={hint} error={error} id={fid}>
      <input id={fid} className={clsx('field', error && 'border-rose-500', className)} {...rest} />
    </FieldShell>
  );
}

export function TextArea({ label, hint, error, className, id, ...rest }: Wrap & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const fid = id ?? rest.name;
  return (
    <FieldShell label={label} hint={hint} error={error} id={fid}>
      <textarea id={fid} rows={3} className={clsx('field resize-y', className)} {...rest} />
    </FieldShell>
  );
}

export function Select({ label, hint, error, className, id, children, ...rest }: Wrap & SelectHTMLAttributes<HTMLSelectElement>) {
  const fid = id ?? rest.name;
  return (
    <FieldShell label={label} hint={hint} error={error} id={fid}>
      <select id={fid} className={clsx('field appearance-none bg-[length:16px] bg-[right_0.9rem_center] bg-no-repeat pr-10', className)}
        style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2377708a' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
        {...rest}>
        {children}
      </select>
    </FieldShell>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: {
  checked: boolean;
  onChange(v: boolean): void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label className={clsx('flex cursor-pointer items-start justify-between gap-4 py-3', disabled && 'cursor-not-allowed opacity-50')}>
      <span>
        <span id={`${id}-label`} className="block font-medium text-ink-900">{label}</span>
        {description && <span id={`${id}-desc`} className="block text-sm text-ink-500">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-desc` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx('relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-sage-500' : 'bg-cream-300')}
      >
        <span className={clsx('absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition', checked && 'translate-x-5')} />
      </button>
    </label>
  );
}
