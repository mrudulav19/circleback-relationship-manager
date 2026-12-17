import { clsx } from 'clsx';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

const tones = {
  lavender: 'bg-lavender-50 text-lavender-600',
  sage: 'bg-sage-50 text-sage-600',
  peach: 'bg-peach-50 text-peach-700',
  rose: 'bg-rose-50 text-rose-700',
};

export function StatCard({ label, value, icon, tone, to, hint }: {
  label: string; value: ReactNode; icon: ReactNode; tone: keyof typeof tones; to: string; hint?: string;
}) {
  return (
    <Link to={to} className="card group flex items-center gap-3 p-4 transition hover:-translate-y-0.5 hover:shadow-lift sm:flex-col sm:items-start sm:p-5">
      <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', tones[tone])}>{icon}</span>
      <span>
        <span className="block font-display text-2xl leading-none sm:text-3xl text-ink-900">{value}</span>
        <span className="mt-1.5 block text-sm text-ink-500">{label}</span>
        {hint && <span className="block text-xs text-ink-400">{hint}</span>}
      </span>
    </Link>
  );
}
