/**
 * Illustrations for the shop-code page. Pure SVG drawn with theme tokens
 * (CSS vars), so they stay crisp on any screen and follow dark mode. They are
 * decorative: the words beside them carry the meaning (aria-hidden).
 */

/** A local city at sunrise — workshops, homes, a dome, the metro line. Used on a site's own page (e.g. Faridabad). */
export function CitySkylineArt({ className }: { className?: string }) {
  const p = "var(--color-primary)";
  return (
    <svg viewBox="0 0 360 170" aria-hidden className={className} preserveAspectRatio="xMidYMax meet">
      <defs>
        <linearGradient id="gate-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p} stopOpacity="0.16" />
          <stop offset="1" stopColor={p} stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id="gate-sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbbf24" />
          <stop offset="1" stopColor="#f97316" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="360" height="170" rx="18" fill="url(#gate-sky)" />
      {/* sun + birds */}
      <circle cx="272" cy="58" r="26" fill="url(#gate-sun)" opacity="0.9" />
      <g fill="none" stroke="var(--color-muted-foreground)" strokeWidth="1.6" strokeLinecap="round" opacity="0.6">
        <path d="M72 40q5-5 10 0q5-5 10 0" />
        <path d="M100 28q4-4 8 0q4-4 8 0" />
      </g>
      {/* far skyline */}
      <g fill={p} opacity="0.18">
        <rect x="18" y="88" width="34" height="62" rx="2" />
        <rect x="58" y="70" width="26" height="80" rx="2" />
        <rect x="150" y="78" width="30" height="72" rx="2" />
        <rect x="300" y="84" width="40" height="66" rx="2" />
      </g>
      {/* workshops with chimneys (industry) */}
      <g fill={p} opacity="0.42">
        <rect x="92" y="62" width="9" height="40" rx="1.5" />
        <rect x="108" y="54" width="9" height="48" rx="1.5" />
        <path d="M84 150V102l20-12v12l20-12v12l20-12v60z" />
      </g>
      <g fill="var(--color-muted-foreground)" opacity="0.28">
        <circle cx="97" cy="54" r="5" />
        <circle cx="103" cy="45" r="6.5" />
        <circle cx="113" cy="44" r="5" />
        <circle cx="120" cy="34" r="7" />
      </g>
      {/* dome */}
      <g fill={p} opacity="0.55">
        <path d="M196 150v-40h44v40z" />
        <path d="M200 110a18 18 0 0 1 36 0z" />
        <rect x="216.5" y="78" width="3" height="14" />
        <circle cx="218" cy="76" r="3" />
      </g>
      {/* homes */}
      <g fill={p} opacity="0.7">
        <path d="M250 150v-34l18-13 18 13v34z" />
        <path d="M286 150v-26l13-10 13 10v26z" />
        <rect x="20" y="112" width="44" height="38" rx="3" />
      </g>
      <g fill="#fff" opacity="0.85">
        <rect x="28" y="120" width="8" height="8" rx="1" />
        <rect x="44" y="120" width="8" height="8" rx="1" />
        <rect x="28" y="134" width="8" height="8" rx="1" />
        <rect x="263" y="124" width="10" height="10" rx="1.5" />
        <rect x="294" y="130" width="9" height="9" rx="1.5" />
        <rect x="212" y="124" width="12" height="16" rx="6" />
      </g>
      {/* metro line */}
      <g stroke={p} strokeWidth="3" opacity="0.6">
        <line x1="0" y1="138" x2="360" y2="138" />
        <line x1="70" y1="138" x2="70" y2="150" />
        <line x1="180" y1="138" x2="180" y2="150" />
        <line x1="330" y1="138" x2="330" y2="150" />
      </g>
      <g>
        <rect x="128" y="124" width="74" height="13" rx="6.5" fill={p} />
        <g fill="#fff" opacity="0.9">
          <rect x="136" y="127.5" width="8" height="5" rx="1" />
          <rect x="149" y="127.5" width="8" height="5" rx="1" />
          <rect x="162" y="127.5" width="8" height="5" rx="1" />
          <rect x="175" y="127.5" width="8" height="5" rx="1" />
          <rect x="188" y="127.5" width="8" height="5" rx="1" />
        </g>
      </g>
      {/* ground */}
      <rect x="0" y="150" width="360" height="20" rx="0" fill={p} opacity="0.12" />
      <rect x="0" y="150" width="360" height="2" fill={p} opacity="0.35" />
    </svg>
  );
}

/** Boxes on a hand trolley in front of a shop counter. Used on the main site's code page. */
export function WholesaleArt({ className }: { className?: string }) {
  const p = "var(--color-primary)";
  return (
    <svg viewBox="0 0 360 170" aria-hidden className={className} preserveAspectRatio="xMidYMax meet">
      <defs>
        <linearGradient id="gate-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p} stopOpacity="0.14" />
          <stop offset="1" stopColor={p} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="360" height="170" rx="18" fill="url(#gate-bg)" />
      {/* shop front with awning */}
      <rect x="196" y="58" width="140" height="92" rx="6" fill={p} opacity="0.14" />
      <path d="M190 58h152l-8-22H198z" fill={p} opacity="0.55" />
      <g fill="#fff" opacity="0.7">
        <path d="M206 36h16l-3 22h-16zM238 36h16l-1 22h-16zM270 36h16l1 22h-16zM302 36h16l3 22h-16z" />
      </g>
      <rect x="212" y="78" width="46" height="38" rx="4" fill={p} opacity="0.3" />
      <rect x="270" y="78" width="50" height="72" rx="4" fill={p} opacity="0.4" />
      <circle cx="312" cy="114" r="2.6" fill="#fff" />
      {/* trolley with boxes */}
      <g>
        <rect x="58" y="96" width="46" height="40" rx="4" fill={p} opacity="0.75" />
        <rect x="66" y="62" width="38" height="34" rx="4" fill={p} opacity="0.55" />
        <rect x="108" y="104" width="38" height="32" rx="4" fill={p} opacity="0.45" />
        <g stroke="#fff" strokeWidth="2.4" opacity="0.8">
          <line x1="81" y1="96" x2="81" y2="136" />
          <line x1="85" y1="62" x2="85" y2="96" />
          <line x1="127" y1="104" x2="127" y2="136" />
        </g>
        <path d="M44 56l8 0 6 84h96" fill="none" stroke="var(--color-muted-foreground)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="70" cy="148" r="7" fill="var(--color-muted-foreground)" />
        <circle cx="140" cy="148" r="7" fill="var(--color-muted-foreground)" />
      </g>
      {/* price tag */}
      <g transform="translate(150 40) rotate(12)">
        <path d="M0 0h34l10 12-10 12H0z" fill="#f59e0b" />
        <circle cx="8" cy="12" r="3" fill="#fff" />
        <rect x="16" y="9" width="16" height="6" rx="3" fill="#fff" opacity="0.9" />
      </g>
      <rect x="0" y="150" width="360" height="20" fill={p} opacity="0.1" />
    </svg>
  );
}
