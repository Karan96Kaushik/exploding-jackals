export function JackalMark({ className = "size-12" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M12 34 L18 8 L32 26 Z" fill="#f0c27a" stroke="#24180f" strokeWidth="3" strokeLinejoin="round" />
      <path d="M52 34 L46 8 L32 26 Z" fill="#e39b3a" stroke="#24180f" strokeWidth="3" strokeLinejoin="round" />
      <path d="M18 16 L24 10 L22 22 Z" fill="#24180f" />
      <path d="M46 16 L40 10 L42 22 Z" fill="#24180f" />
      <ellipse cx="32" cy="40" rx="20" ry="16" fill="#f6d7a4" stroke="#24180f" strokeWidth="3" />
      <ellipse cx="24" cy="40" rx="3" ry="3.4" fill="#24180f" />
      <ellipse cx="40" cy="40" rx="3" ry="3.4" fill="#24180f" />
      <ellipse cx="32" cy="47" rx="3" ry="2.2" fill="#d4532b" />
      <path d="M27 50 Q32 54 37 50" fill="none" stroke="#24180f" strokeWidth="2" strokeLinecap="round" />
      <circle cx="20" cy="46" r="2.2" fill="#ff8f7a" />
      <circle cx="44" cy="46" r="2.2" fill="#ff8f7a" />
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <JackalMark className={compact ? "size-9" : "size-12"} />
      <span className="display text-2xl leading-none md:text-3xl">
        Exploding <span className="text-rust">Jackals</span>
      </span>
    </span>
  );
}
