export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="18" fill="#EBE5F6" />
      <circle cx="32" cy="32" r="17" fill="none" stroke="#8C7BB8" strokeWidth="6" strokeLinecap="round" strokeDasharray="86 24" transform="rotate(-40 32 32)" />
      <circle cx="32" cy="32" r="6" fill="#7E9C83" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="font-display text-xl font-medium tracking-tight text-ink-900">CircleBack</span>
    </span>
  );
}
