import { clsx } from 'clsx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'sage';
type Size = 'sm' | 'md';

const base =
  'inline-flex items-center justify-center gap-2 rounded-full font-medium transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 whitespace-nowrap';
const variants: Record<Variant, string> = {
  primary: 'bg-lavender-600 text-white shadow-soft hover:bg-lavender-700',
  sage: 'bg-sage-600 text-white shadow-soft hover:bg-sage-700',
  secondary: 'bg-white text-ink-900 ring-1 ring-cream-300 hover:bg-cream-50 hover:ring-lavender-200',
  ghost: 'text-ink-700 hover:bg-cream-200/70',
  danger: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100 hover:bg-rose-100',
};
const sizes: Record<Size, string> = { sm: 'h-8 px-3.5 text-sm', md: 'h-10 px-5 text-[15px]' };

interface Common {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
}

export function Button({ variant = 'primary', size = 'md', icon, className, children, ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={clsx(base, variants[variant], sizes[size], className)} {...rest}>
      {icon}
      {children}
    </button>
  );
}

export function ButtonLink({ variant = 'primary', size = 'md', icon, className, children, ...rest }: Common & LinkProps) {
  return (
    <Link className={clsx(base, variants[variant], sizes[size], className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}
