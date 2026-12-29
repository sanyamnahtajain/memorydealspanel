/**
 * Hand-drawn SVG for a city site's "pride" panels (owner request, 29 Dec
 * 2026). Original drawings — generic silhouettes, no logos, no real people.
 * Inline SVG (a few KB), crisp on every screen. Colours: theme tokens where
 * the site's accent should show (sky, metro track), fixed warm tones for
 * stone, water and greenery so the scene reads the same in light and dark.
 *
 * Motion is a handful of slow CSS loops (globals.css, "City pride") that
 * reduced motion switches off. CSS transforms replace an SVG `transform`
 * attribute, so every animated group sits INSIDE a positioned group.
 *
 * `idPrefix` keeps gradient ids unique when a page shows the art twice.
 */

import type { PrideIcon } from "@/lib/gateway/city-pride";

const P = "var(--color-primary)";
const STONE = "#d9a96b";
const STONE_DARK = "#b98446";
const STONE_LIGHT = "#efc993";
const WATER = "#5aa9d6";
const WATER_DARK = "#3b86b5";
const HILL_FAR = "#8fb37f";
const HILL_NEAR = "#5f8f55";
const LEAF = "#4f8a3f";
const LEAF_DARK = "#3c6f30";
const METRO = "#7c4dbd";
const STEEL = "#7b8794";
const STEEL_DARK = "#56606b";

const LABEL = {
  textAnchor: "middle" as const,
  fontSize: 13,
  fontWeight: 600,
  fill: "var(--color-foreground)",
  stroke: "var(--color-background)",
  strokeWidth: 4,
  paintOrder: "stroke" as const,
  strokeLinejoin: "round" as const,
  className: "hidden sm:inline",
};

const BUNTING = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ef4444", "#f59e0b", "#22c55e"];

/**
 * Panorama (800×290): Aravalli ridges, Raja Nahar Singh Palace, the stepped Surajkund
 * with mela bunting, Badkhal Lake, the industrial belt with a tractor, Town
 * Park and the Violet Line metro running across the front.
 *
 * Place labels show from `sm` up (too small to read on a phone, where the
 * cards below carry the names).
 */
export function PridePanorama({ className, idPrefix = "pride", label }: { className?: string; idPrefix?: string; label: string }) {
  const sky = `${idPrefix}-sky`;
  const sun = `${idPrefix}-sun`;
  const lake = `${idPrefix}-lake`;
  const glow = `${idPrefix}-glow`;
  const train = `${idPrefix}-train`;
  return (
    <svg viewBox="0 0 800 290" role="img" aria-label={label} className={className} preserveAspectRatio="xMidYMax meet">
      <title>{label}</title>
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={P} stopOpacity="0.22" />
          <stop offset="0.65" stopColor="#fbbf24" stopOpacity="0.12" />
          <stop offset="1" stopColor="#fb923c" stopOpacity="0.06" />
        </linearGradient>
        <radialGradient id={glow} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fde68a" stopOpacity="0.95" />
          <stop offset="1" stopColor="#fde68a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={sun} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fcd34d" />
          <stop offset="1" stopColor="#f97316" />
        </linearGradient>
        <linearGradient id={lake} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={WATER} />
          <stop offset="1" stopColor={WATER_DARK} />
        </linearGradient>
        <linearGradient id={train} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#6d3fb0" />
          <stop offset="1" stopColor="#9b6ddb" />
        </linearGradient>
      </defs>

      <g aria-hidden>
        {/* sky, sun, clouds, birds */}
        <rect x="0" y="0" width="800" height="290" rx="22" fill={`url(#${sky})`} />
        <circle cx="612" cy="74" r="72" fill={`url(#${glow})`} className="md-pride-glow" />
        <circle cx="612" cy="74" r="30" fill={`url(#${sun})`} />
        <g fill="#ffffff" opacity="0.6" className="md-pride-cloud">
          <path d="M120 58c0-10 9-17 19-15 4-9 17-11 24-4 9-3 19 3 19 13 7 1 11 6 11 11h-84c-2-2 3-5 11-5z" />
          <path d="M430 40c0-8 7-13 15-12 3-7 13-9 19-3 7-2 15 2 15 10 5 1 9 5 9 9h-67c-1-2 3-4 9-4z" />
        </g>
        <g fill="none" stroke="var(--color-muted-foreground)" strokeWidth="1.8" strokeLinecap="round" opacity="0.55">
          <path d="M258 52q6-6 12 0q6-6 12 0" />
          <path d="M290 38q5-5 10 0q5-5 10 0" />
          <path d="M520 62q4-4 8 0q4-4 8 0" />
        </g>

        {/* Aravalli ridges */}
        <path d="M0 150 L60 118 L110 132 L170 96 L230 124 L300 104 L360 128 L430 92 L500 120 L560 100 L640 126 L710 98 L800 122 V200 H0Z" fill={HILL_FAR} opacity="0.45" />
        <path d="M0 168 L70 140 L140 156 L210 128 L290 152 L370 134 L450 158 L530 138 L620 160 L700 136 L800 156 V210 H0Z" fill={HILL_NEAR} opacity="0.5" />

        {/* ——— Raja Nahar Singh Palace (Ballabgarh) ——— */}
        <g>
          <rect x="22" y="128" width="150" height="70" rx="2" fill={STONE} />
          <rect x="22" y="128" width="150" height="8" fill={STONE_DARK} />
          <g fill={STONE_LIGHT}>
            {Array.from({ length: 10 }, (_, i) => (
              <rect key={i} x={24 + i * 15} y="122" width="9" height="7" rx="1" />
            ))}
          </g>
          {[32, 150].map((x) => (
            <g key={x}>
              <rect x={x - 2} y="104" width="16" height="18" fill={STONE} />
              <path d={`M${x - 5} 106 h22 l-3 -4 h-16z`} fill={STONE_DARK} />
              <path d={`M${x - 3} 102 a11 11 0 0 1 22 0z`} fill={STONE_LIGHT} />
              <rect x={x + 7} y="86" width="2" height="6" fill={STONE_DARK} />
              <rect x={x + 2} y="108" width="4" height="10" rx="2" fill={STONE_DARK} opacity="0.7" />
              <rect x={x + 8} y="108" width="4" height="10" rx="2" fill={STONE_DARK} opacity="0.7" />
            </g>
          ))}
          <rect x="80" y="104" width="34" height="24" fill={STONE} />
          <path d="M76 106 h42 l-4 -5 h-34z" fill={STONE_DARK} />
          <path d="M82 101 a15 15 0 0 1 30 0z" fill={STONE_LIGHT} />
          <rect x="96" y="76" width="2" height="12" fill={STONE_DARK} />
          <g transform="translate(98 76)">
            <path d="M0 0 l14 4 l-14 4z" fill="#f97316" className="md-pride-sway" />
          </g>
          <g fill={STONE_DARK} opacity="0.75">
            {[30, 54, 78, 102, 126, 150].map((x) => (
              <path key={x} d={`M${x} 198 v-28 a8 8 0 0 1 16 0 v28z`} />
            ))}
          </g>
          <g fill={STONE_DARK} opacity="0.5">
            {[34, 58, 82, 106, 130, 154].map((x) => (
              <rect key={x} x={x} y="142" width="8" height="12" rx="4" />
            ))}
          </g>
          <text x="97" y="216" {...LABEL}>Nahar Singh Palace</text>
        </g>

        {/* ——— Surajkund: stepped stone tank + crafts mela ——— */}
        <g>
          <path d="M188 112 Q244 130 300 112" fill="none" stroke={STEEL_DARK} strokeWidth="1.2" />
          {BUNTING.map((c, i) => {
            const x = 196 + i * 14;
            const y = 112 + 16 * (1 - Math.pow((x - 244) / 56, 2)) * 0.9;
            return (
              <g key={i} transform={`translate(${x} ${y.toFixed(1)})`}>
                <path d="M-5 0 h10 l-5 9z" fill={c} className="md-pride-sway" style={{ animationDelay: `${i * 0.25}s` }} />
              </g>
            );
          })}
          <path d="M190 160 l14 -16 l14 16z" fill="#f59e0b" />
          <rect x="192" y="160" width="24" height="14" fill={STONE_LIGHT} />
          <path d="M272 160 l14 -16 l14 16z" fill="#ef4444" />
          <rect x="274" y="160" width="24" height="14" fill={STONE_LIGHT} />
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              d={`M${200 + i * 6} ${176 + i * 5} Q245 ${214 - i} ${290 - i * 6} ${176 + i * 5}`}
              fill="none"
              stroke={i % 2 ? STONE_DARK : STONE}
              strokeWidth="5"
              strokeLinecap="round"
            />
          ))}
          <ellipse cx="245" cy="203" rx="22" ry="5" fill={`url(#${lake})`} />
          <text x="245" y="232" {...LABEL}>Surajkund Mela</text>
        </g>

        {/* ——— Badkhal Lake ——— */}
        <g>
          <ellipse cx="390" cy="196" rx="72" ry="16" fill={`url(#${lake})`} />
          <g stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" opacity="0.7">
            <path d="M352 192 h16" />
            <path d="M384 199 h22" />
            <path d="M414 190 h12" />
          </g>
          <g className="md-pride-bob">
            <path d="M392 186 h26 l-5 7 h-16z" fill={STONE_DARK} />
            <path d="M404 186 v-20 l12 18z" fill="#ffffff" />
            <path d="M403 186 v-16 l-9 14z" fill="#fde68a" />
          </g>
          <g stroke={LEAF} strokeWidth="2" strokeLinecap="round" fill="none">
            <path d="M326 200 q-2 -10 2 -16" />
            <path d="M332 202 q1 -12 -2 -18" />
            <path d="M452 200 q2 -10 -2 -16" />
          </g>
          <text x="390" y="230" {...LABEL}>Badkhal Lake</text>
        </g>

        {/* ——— Industry: sawtooth works, chimneys, gear, tractor ——— */}
        <g>
          <rect x="488" y="88" width="10" height="64" rx="2" fill={STEEL_DARK} />
          <rect x="506" y="74" width="10" height="78" rx="2" fill={STEEL} />
          <g fill="var(--color-muted-foreground)" opacity="0.3" className="md-pride-bob">
            <circle cx="494" cy="80" r="7" />
            <circle cx="500" cy="68" r="9" />
            <circle cx="512" cy="62" r="7" />
            <circle cx="520" cy="50" r="10" />
          </g>
          <path d="M470 196 V146 l24 -14 v14 l24 -14 v14 l24 -14 v14 l24 -14 v64z" fill={STEEL} />
          <g fill="#fde68a" opacity="0.9">
            {[480, 500, 520, 540].map((x) => (
              <rect key={x} x={x} y="160" width="12" height="10" rx="1.5" />
            ))}
          </g>
          <g transform="translate(578 118)">
            <circle r="17" fill={STEEL_DARK} />
            {Array.from({ length: 8 }, (_, i) => (
              <rect key={i} x="-4" y="-23" width="8" height="9" rx="1.5" fill={STEEL_DARK} transform={`rotate(${i * 45})`} />
            ))}
            <circle r="6" fill={STONE_LIGHT} />
          </g>
          <g transform="translate(560 168)">
            <rect x="8" y="4" width="30" height="14" rx="3" fill="#dc2626" />
            <rect x="22" y="-12" width="16" height="16" rx="2" fill="#b91c1c" />
            <rect x="25" y="-9" width="10" height="9" rx="1" fill="#bfdbfe" />
            <rect x="12" y="-4" width="3" height="9" fill={STEEL_DARK} />
            <circle cx="34" cy="22" r="11" fill="#1f2937" />
            <circle cx="34" cy="22" r="4" fill="#fbbf24" />
            <circle cx="10" cy="26" r="7" fill="#1f2937" />
            <circle cx="10" cy="26" r="2.5" fill="#fbbf24" />
          </g>
          <text x="530" y="232" {...LABEL}>Industry hub</text>
        </g>

        {/* ——— City blocks + Town Park ——— */}
        <g>
          <g fill={P} opacity="0.28">
            <rect x="640" y="108" width="30" height="90" rx="2" />
            <rect x="676" y="92" width="26" height="106" rx="2" />
            <rect x="740" y="116" width="34" height="82" rx="2" />
          </g>
          <g fill="#ffffff" opacity="0.6">
            {[0, 1, 2, 3].map((r) => (
              <g key={r}>
                <rect x="646" y={118 + r * 18} width="6" height="8" rx="1" />
                <rect x="658" y={118 + r * 18} width="6" height="8" rx="1" />
                <rect x="682" y={102 + r * 20} width="6" height="8" rx="1" />
                <rect x="692" y={102 + r * 20} width="6" height="8" rx="1" />
              </g>
            ))}
          </g>
          {[
            [712, 170, 20],
            [736, 178, 16],
            [770, 172, 19],
            [628, 178, 15],
          ].map(([x, y, r], i) => (
            <g key={i}>
              <rect x={x - 2} y={y} width="4" height="22" fill={LEAF_DARK} />
              <circle cx={x} cy={y - 4} r={r} fill={i % 2 ? LEAF : LEAF_DARK} />
              <circle cx={x - r / 2} cy={y - r / 3} r={r * 0.55} fill={LEAF} />
            </g>
          ))}
          <ellipse cx="752" cy="204" rx="18" ry="4" fill={`url(#${lake})`} />
          <path d="M752 204 v-14 M752 190 q-8 4 -10 12 M752 190 q8 4 10 12" fill="none" stroke={WATER} strokeWidth="2" strokeLinecap="round" />
          <text x="720" y="232" {...LABEL}>Town Park</text>
        </g>

        <rect x="0" y="208" width="800" height="82" fill={HILL_NEAR} opacity="0.16" />

        {/* ——— Violet Line metro on its viaduct ——— */}
        <g>
          <rect x="0" y="268" width="800" height="7" fill={STEEL} opacity="0.85" />
          <rect x="0" y="266" width="800" height="3" fill={P} opacity="0.7" />
          {[40, 160, 280, 400, 520, 640, 760].map((x) => (
            <rect key={x} x={x - 5} y="275" width="10" height="15" fill={STEEL_DARK} opacity="0.85" />
          ))}
          <g transform="translate(305 246)">
            <g className="md-pride-train">
              <rect x="0" y="0" width="190" height="20" rx="8" fill={`url(#${train})`} />
              <rect x="0" y="13" width="190" height="3" fill="#ffffff" opacity="0.6" />
              <path d="M190 4 q12 2 14 16 h-14z" fill={METRO} />
              <g fill="#e9d5ff">
                {[10, 34, 58, 82, 106, 130, 154].map((x) => (
                  <rect key={x} x={x} y="4" width="16" height="7" rx="2" />
                ))}
              </g>
              <rect x="195" y="8" width="6" height="5" rx="1" fill="#e9d5ff" />
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}

/** Small illustration for one "proud of" card (64×64, decorative). */
export function PrideIconArt({ icon, className }: { icon: PrideIcon; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      {ICONS[icon]}
    </svg>
  );
}

const ICONS: Record<PrideIcon, React.ReactNode> = {
  crafts: (
    <g>
      <path d="M8 16 Q32 28 56 16" fill="none" stroke={STEEL_DARK} strokeWidth="1.2" />
      <path d="M12 18 h7 l-3.5 6z" fill="#ef4444" />
      <path d="M23 21.5 h7 l-3.5 6z" fill="#f59e0b" />
      <path d="M34 21.5 h7 l-3.5 6z" fill="#22c55e" />
      <path d="M45 18 h7 l-3.5 6z" fill="#3b82f6" />
      <path d="M22 56 q-7 -9 0 -18 h20 q7 9 0 18z" fill={STONE_DARK} />
      <rect x="24" y="34" width="16" height="5" rx="2" fill={STONE} />
      <path d="M21 46 h22" stroke={STONE_LIGHT} strokeWidth="2.2" />
      <path d="M23 51 h18" stroke="#ef4444" strokeWidth="1.6" />
    </g>
  ),
  lake: (
    <g>
      <path d="M4 40 L20 22 L30 32 L42 18 L60 40z" fill={HILL_NEAR} opacity="0.7" />
      <ellipse cx="32" cy="46" rx="26" ry="10" fill={WATER} />
      <path d="M16 46 h8 M34 49 h12" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M27 40 h16 l-3 4 h-10z" fill={STONE_DARK} />
      <path d="M35 40 v-13 l8 11z" fill="#fff" />
    </g>
  ),
  palace: (
    <g>
      <rect x="10" y="30" width="44" height="26" fill={STONE} />
      <path d="M22 30 a10 10 0 0 1 20 0z" fill={STONE_LIGHT} />
      <rect x="31" y="12" width="2" height="9" fill={STONE_DARK} />
      <path d="M33 12 l8 3 l-8 3z" fill="#f97316" />
      <path d="M10 30 a6 6 0 0 1 12 0z M42 30 a6 6 0 0 1 12 0z" fill={STONE_LIGHT} />
      <g fill={STONE_DARK} opacity="0.8">
        <path d="M15 56 v-11 a4.5 4.5 0 0 1 9 0 v11z" />
        <path d="M27.5 56 v-13 a4.5 4.5 0 0 1 9 0 v13z" />
        <path d="M40 56 v-11 a4.5 4.5 0 0 1 9 0 v11z" />
      </g>
    </g>
  ),
  hills: (
    <g>
      <circle cx="47" cy="18" r="7" fill="#f59e0b" />
      <path d="M2 52 L20 24 L30 38 L42 22 L62 52z" fill={HILL_FAR} />
      <path d="M2 56 L18 38 L30 48 L46 34 L62 56z" fill={HILL_NEAR} />
      <path d="M17 28.5 l3 -4.5 3 4.5z M39 26.5 l3 -4.5 3 4.5z" fill="#fff" opacity="0.6" />
    </g>
  ),
  metro: (
    <g>
      <rect x="8" y="18" width="48" height="26" rx="9" fill={METRO} />
      <rect x="14" y="23" width="10" height="9" rx="2" fill="#e9d5ff" />
      <rect x="27" y="23" width="10" height="9" rx="2" fill="#e9d5ff" />
      <rect x="40" y="23" width="10" height="9" rx="2" fill="#e9d5ff" />
      <rect x="8" y="37" width="48" height="2.5" fill="#fff" opacity="0.6" />
      <rect x="4" y="48" width="56" height="4" rx="1" fill={STEEL} />
      <rect x="13" y="52" width="5" height="9" fill={STEEL_DARK} />
      <rect x="46" y="52" width="5" height="9" fill={STEEL_DARK} />
    </g>
  ),
  park: (
    <g>
      <rect x="21" y="34" width="4" height="20" fill={LEAF_DARK} />
      <circle cx="23" cy="27" r="14" fill={LEAF} />
      <circle cx="16" cy="32" r="7" fill={LEAF_DARK} />
      <rect x="41" y="38" width="3" height="16" fill={LEAF_DARK} />
      <circle cx="42.5" cy="33" r="10" fill={LEAF_DARK} />
      <rect x="30" y="47" width="24" height="3" rx="1" fill={STONE_DARK} />
      <rect x="32" y="50" width="2" height="6" fill={STONE_DARK} />
      <rect x="50" y="50" width="2" height="6" fill={STONE_DARK} />
      <rect x="4" y="56" width="56" height="3" rx="1.5" fill={HILL_NEAR} opacity="0.5" />
    </g>
  ),
  industry: (
    <g>
      <rect x="13" y="12" width="7" height="24" rx="1" fill={STEEL_DARK} />
      <circle cx="17" cy="8" r="4" fill="var(--color-muted-foreground)" opacity="0.35" />
      <path d="M6 56 V34 l13 -7 v7 l13 -7 v7 l13 -7 v29z" fill={STEEL} />
      <rect x="11" y="41" width="6" height="5" rx="1" fill="#fde68a" />
      <rect x="22" y="41" width="6" height="5" rx="1" fill="#fde68a" />
      <g transform="translate(50 42)">
        <circle r="8.5" fill={STEEL_DARK} />
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x="-2" y="-11.5" width="4" height="4.5" rx="1" fill={STEEL_DARK} transform={`rotate(${i * 45})`} />
        ))}
        <circle r="3" fill={STONE_LIGHT} />
      </g>
    </g>
  ),
  market: (
    <g>
      <rect x="8" y="24" width="48" height="32" fill={STONE_LIGHT} />
      <path d="M6 24 h52 l-4 -11 h-44z" fill="#ef4444" />
      <g fill="#fff" opacity="0.85">
        <path d="M13 13 h6 l-2 11 h-6z" />
        <path d="M29 13 h6 v11 h-6z" />
        <path d="M45 13 h6 l2 11 h-6z" />
      </g>
      <path d="M14 56 q-3 -11 4.5 -15 q7.5 4 4.5 15z" fill={STONE_DARK} />
      <path d="M27 56 q-3 -13 5 -17 q8 4 5 17z" fill={STONE} />
      <path d="M41 56 q-3 -11 4.5 -15 q7.5 4 4.5 15z" fill={STONE_DARK} />
      <circle cx="32" cy="38" r="2" fill="#fbbf24" />
    </g>
  ),
};
