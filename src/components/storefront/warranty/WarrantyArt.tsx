/**
 * Warranty page illustration: a shield with a check, ringed by two
 * "swap" arrows (old piece out, new piece in). Pure SVG with theme tokens via
 * currentColor / CSS vars, so it is crisp at any size and right in dark mode.
 */
export function WarrantyArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="" aria-hidden className={className}>
      <defs>
        <linearGradient id="wa-shield" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-primary)" stopOpacity="0.95" />
          <stop offset="1" stopColor="var(--color-primary)" stopOpacity="0.7" />
        </linearGradient>
      </defs>
      {/* soft halo */}
      <circle cx="100" cy="100" r="92" fill="var(--color-primary)" opacity="0.08" />
      <circle cx="100" cy="100" r="70" fill="var(--color-primary)" opacity="0.08" />
      {/* swap arrows */}
      <g fill="none" stroke="var(--color-primary)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" opacity="0.55">
        <path d="M38 88a64 64 0 0 1 104-44" />
        <path d="M134 30l10 14-17 3" />
        <path d="M162 112a64 64 0 0 1-104 44" />
        <path d="M66 170l-10-14 17-3" />
      </g>
      {/* shield */}
      <path
        d="M100 46l40 14v30c0 27-17 47-40 58-23-11-40-31-40-58V60z"
        fill="url(#wa-shield)"
      />
      <path
        d="M100 46l40 14v30c0 27-17 47-40 58"
        fill="none"
        stroke="white"
        strokeOpacity="0.25"
        strokeWidth="3"
      />
      <path d="M83 98l12 12 23-25" fill="none" stroke="white" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
