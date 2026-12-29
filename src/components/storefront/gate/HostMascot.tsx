/**
 * HostMascot — DEMO illustration of Raghav (The Memory Deals, Faridabad)
 * waving in his shop, for the Faridabad shop-code page.
 *
 * NOT wired in anywhere yet: the team approves the drawing first (29 Dec 2026).
 * Hand-made inline SVG (no images): shop shelves, the TMD ring-light sign,
 * a "Welcome to TMD Faridabad!" bubble, Raghav in his plaid shirt holding a
 * phone. `animated` adds a gentle wave, blink, bubble pop and sign glow; all
 * motion stops under prefers-reduced-motion.
 */

import { cn } from "@/lib/utils";

const MASCOT_CSS = `.hm-anim .hm-arm { transform-box: fill-box; transform-origin: 85% 92%; animation: hm-wave 2.6s ease-in-out infinite; }
    .hm-anim .hm-eye { transform-box: fill-box; transform-origin: 50% 50%; animation: hm-blink 5s infinite; }
    .hm-anim .hm-bubble { transform-box: fill-box; transform-origin: 10% 100%; animation: hm-pop 0.7s cubic-bezier(.2,1.4,.4,1) both; }
    .hm-anim .hm-ring { animation: hm-glow 3s ease-in-out infinite; }
    @keyframes hm-wave { 0%, 60%, 100% { transform: rotate(0deg); } 10% { transform: rotate(-14deg); } 20% { transform: rotate(8deg); } 30% { transform: rotate(-12deg); } 40% { transform: rotate(6deg); } }
    @keyframes hm-blink { 0%, 46%, 50%, 100% { transform: scaleY(1); } 48% { transform: scaleY(0.1); } }
    @keyframes hm-pop { 0% { transform: scale(0.2); opacity: 0; } 100% { transform: scale(1); opacity: 1; } }
    @keyframes hm-glow { 0%, 100% { opacity: 0.85; } 50% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .hm-anim * { animation: none !important; } }`;

export function HostMascot({ className, animated = true }: { className?: string; animated?: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 420 460"
      role="img"
      aria-label="Raghav, The Memory Deals, Faridabad"
      className={cn("h-auto w-full", animated && "hm-anim", className)}
    >
      <style>{MASCOT_CSS}</style>
      <defs>
          <linearGradient id="hm-wall" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FFF4E6"/>
            <stop offset="1" stopColor="#FBE3CB"/>
          </linearGradient>
          <linearGradient id="hm-shelf" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4A3426"/>
            <stop offset="1" stopColor="#2E2018"/>
          </linearGradient>
          <radialGradient id="hm-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95"/>
            <stop offset="0.6" stopColor="#FFE7C2" stopOpacity="0.55"/>
            <stop offset="1" stopColor="#FFE7C2" stopOpacity="0"/>
          </radialGradient>
          <linearGradient id="hm-skin" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#D9A274"/>
            <stop offset="1" stopColor="#B97E52"/>
          </linearGradient>
          <linearGradient id="hm-skin-shade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#A86C43" stopOpacity="0"/>
            <stop offset="1" stopColor="#A86C43" stopOpacity="0.55"/>
          </linearGradient>
          <linearGradient id="hm-hair" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2B201C"/>
            <stop offset="1" stopColor="#120D0B"/>
          </linearGradient>
          <linearGradient id="hm-beard" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#241A16"/>
            <stop offset="1" stopColor="#110C0A"/>
          </linearGradient>
          <pattern id="hm-plaid" width="34" height="34" patternUnits="userSpaceOnUse">
            <rect width="34" height="34" fill="#6B4A31"/>
            <rect x="0" y="12" width="34" height="9" fill="#4E3523" opacity="0.85"/>
            <rect x="12" y="0" width="9" height="34" fill="#4E3523" opacity="0.7"/>
            <rect x="0" y="26" width="34" height="2.5" fill="#A57E55" opacity="0.7"/>
            <rect x="26" y="0" width="2.5" height="34" fill="#A57E55" opacity="0.6"/>
            <rect x="15" y="15" width="3" height="3" fill="#2E1F15"/>
          </pattern>
          <linearGradient id="hm-shirt-shade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#000" stopOpacity="0.28"/>
            <stop offset="0.35" stopColor="#000" stopOpacity="0"/>
            <stop offset="0.7" stopColor="#000" stopOpacity="0"/>
            <stop offset="1" stopColor="#000" stopOpacity="0.3"/>
          </linearGradient>
          <linearGradient id="hm-phone" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3B82F6"/>
            <stop offset="1" stopColor="#7C3AED"/>
          </linearGradient>
          <linearGradient id="hm-bubble" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#E11D48"/>
            <stop offset="1" stopColor="#F97316"/>
          </linearGradient>
          <radialGradient id="hm-beard-hl" cx="0.5" cy="0.35" r="0.6">
            <stop offset="0" stopColor="#4A3830" stopOpacity="0.75"/>
            <stop offset="1" stopColor="#4A3830" stopOpacity="0"/>
          </radialGradient>
          <linearGradient id="hm-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#B97E52" stopOpacity="0"/>
            <stop offset="1" stopColor="#B97E52" stopOpacity="0.65"/>
          </linearGradient>
          <clipPath id="hm-card"><rect x="10" y="10" width="400" height="440" rx="36"/></clipPath>
        </defs>

        <g clipPath="url(#hm-card)">
          {/* shop wall */}
          <rect x="10" y="10" width="400" height="440" fill="url(#hm-wall)"/>
          {/* ring light + TMD sign (top-left) */}
          <circle className="hm-ring" cx="78" cy="74" r="52" fill="url(#hm-glow)"/>
          <circle cx="78" cy="74" r="31" fill="none" stroke="#FFFFFF" strokeWidth="7"/>
          <circle cx="78" cy="74" r="23" fill="#1F2937"/>
          <text x="78" y="80" textAnchor="middle" fontFamily="Arial Black, Arial, sans-serif" fontWeight="900" fontSize="16" fill="#E11D48">TMD</text>

          {/* shelves */}
          <g>
            <rect x="10" y="150" width="400" height="9" fill="url(#hm-shelf)"/>
            <rect x="10" y="250" width="400" height="9" fill="url(#hm-shelf)"/>
            <rect x="10" y="350" width="400" height="9" fill="url(#hm-shelf)"/>
            {/* top row boxes */}
            <g>
              <rect x="22" y="104" width="38" height="46" rx="4" fill="#FFFFFF" stroke="#E5D3C2"/>
              <circle cx="41" cy="122" r="8" fill="#1F2937"/><circle cx="41" cy="122" r="3" fill="#9CA3AF"/>
              <rect x="64" y="112" width="34" height="38" rx="4" fill="#DBEAFE"/>
              <rect x="72" y="120" width="18" height="22" rx="3" fill="#2563EB"/>
              <rect x="102" y="98" width="30" height="52" rx="4" fill="#FFFFFF" stroke="#E5D3C2"/>
              <rect x="109" y="106" width="16" height="28" rx="3" fill="#111827"/>
              <rect x="232" y="108" width="40" height="42" rx="4" fill="#FEF3C7"/>
              <path d="M244 122 l8 -6 l8 6 v14 h-16 z" fill="#F59E0B"/>
            </g>
            {/* middle row boxes (left) */}
            <g>
              <rect x="18" y="200" width="44" height="50" rx="5" fill="#FFFFFF" stroke="#E5D3C2"/>
              <path d="M32 214 q8 -8 16 0 v14 q-8 6 -16 0 z" fill="#111827"/>
              <rect x="66" y="210" width="36" height="40" rx="5" fill="#FCE7F3"/>
              <circle cx="84" cy="230" r="9" fill="#DB2777"/>
              <rect x="318" y="196" width="40" height="54" rx="5" fill="#FFFFFF" stroke="#E5D3C2"/>
              <rect x="327" y="206" width="22" height="30" rx="4" fill="#0F172A"/>
              <rect x="333" y="210" width="10" height="3" rx="1.5" fill="#22C55E"/>
              <rect x="362" y="206" width="40" height="44" rx="5" fill="#DCFCE7"/>
              <path d="M374 216 h16 v20 h-16 z M379 212 h6 v4 h-6 z" fill="#16A34A"/>
            </g>
            {/* bottom row boxes (left/right) */}
            <g>
              <rect x="20" y="300" width="50" height="50" rx="5" fill="#FDE68A"/>
              <rect x="30" y="312" width="30" height="16" rx="4" fill="#B45309"/>
              <rect x="350" y="296" width="52" height="54" rx="5" fill="#FFFFFF" stroke="#E5D3C2"/>
              <circle cx="376" cy="322" r="13" fill="none" stroke="#1F2937" strokeWidth="4"/>
            </g>
          </g>

          {/* speech bubble */}
          <g className="hm-bubble">
            <path d="M262 22 h122 a18 18 0 0 1 18 18 v38 a18 18 0 0 1 -18 18 h-84 l-26 20 l6 -20 h-18 a18 18 0 0 1 -18 -18 v-38 a18 18 0 0 1 18 -18 z" fill="url(#hm-bubble)"/>
            <path d="M262 22 h122 a18 18 0 0 1 18 18 v10 c-40 -14 -110 -14 -158 4 v-14 a18 18 0 0 1 18 -18 z" fill="#FFFFFF" opacity="0.16"/>
            <text x="322" y="52" textAnchor="middle" fontFamily="Inter, Arial, sans-serif" fontWeight="800" fontSize="15" fill="#FFFFFF">Welcome to</text>
            <text x="322" y="76" textAnchor="middle" fontFamily="Inter, Arial, sans-serif" fontWeight="800" fontSize="15.5" fill="#FFFFFF">TMD Faridabad!</text>
          </g>

          {/* ===== Raghav ===== */}
          <g id="hm-person">
            {/* torso / shirt */}
            <path d="M86 460 C90 372 128 340 170 330 L210 344 L250 330 C292 340 330 372 334 460 Z" fill="url(#hm-plaid)"/>
            <path d="M86 460 C90 372 128 340 170 330 L210 344 L250 330 C292 340 330 372 334 460 Z" fill="url(#hm-shirt-shade)"/>
            {/* placket + buttons */}
            <path d="M206 350 L214 350 L214 460 L206 460 Z" fill="#4E3523" opacity="0.7"/>
            <circle cx="210" cy="378" r="3.2" fill="#1A120D"/>
            <circle cx="210" cy="410" r="3.2" fill="#1A120D"/>
            <circle cx="210" cy="442" r="3.2" fill="#1A120D"/>

            {/* neck (short, mostly under the beard) */}
            <path d="M180 284 C182 304 180 322 176 334 Q210 352 244 334 C240 322 238 304 240 284 Z" fill="#B07448"/>
            <path d="M180 292 C196 306 224 306 240 292 L241 312 C224 322 196 322 179 312 Z" fill="#8A5530" opacity="0.55"/>
            {/* collar */}
            <path d="M168 332 L184 318 L210 348 L196 368 Z" fill="#7A5539"/>
            <path d="M252 332 L236 318 L210 348 L224 368 Z" fill="#7A5539"/>
            <path d="M168 332 L184 318 L210 348 L196 368 Z" fill="url(#hm-plaid)" opacity="0.55"/>
            <path d="M252 332 L236 318 L210 348 L224 368 Z" fill="url(#hm-plaid)" opacity="0.55"/>

            {/* waving arm (his right = viewer's left) */}
            <g className="hm-arm">
              <path d="M118 372 C96 340 84 300 86 262 L112 258 C116 290 128 322 146 346 Z" fill="url(#hm-plaid)"/>
              <path d="M118 372 C96 340 84 300 86 262 L112 258 C116 290 128 322 146 346 Z" fill="#000" opacity="0.18"/>
              {/* cuff */}
              <path d="M84 266 L114 262 L112 248 L84 252 Z" fill="#4E3523"/>
              {/* hand */}
              <path d="M84 252 C76 236 76 214 82 200 C84 194 92 194 93 201 L95 222 L96 196 C97 188 106 188 107 196 L108 222 L110 194 C111 186 120 187 120 195 L119 224 L123 206 C125 199 133 200 132 208 L126 240 C124 252 116 258 112 254 Z" fill="url(#hm-skin)"/>
              <path d="M86 236 Q100 246 120 238" fill="none" stroke="#A86C43" strokeWidth="2" opacity="0.6"/>
            </g>

            {/* other arm holding phone */}
            <path d="M302 372 C318 360 326 340 322 318 L296 312 C294 330 290 344 278 356 Z" fill="url(#hm-plaid)"/>
            <path d="M302 372 C318 360 326 340 322 318 L296 312 C294 330 290 344 278 356 Z" fill="#000" opacity="0.2"/>
            <g transform="rotate(-12 300 300)">
              <rect x="282" y="252" width="40" height="70" rx="8" fill="#0F172A"/>
              <rect x="286" y="258" width="32" height="56" rx="5" fill="url(#hm-phone)"/>
              <text x="302" y="290" textAnchor="middle" fontFamily="Arial Black, Arial, sans-serif" fontWeight="900" fontSize="10" fill="#FFFFFF">TMD</text>
              <rect x="295" y="300" width="14" height="6" rx="3" fill="#FFFFFF" opacity="0.85"/>
            </g>
            <path d="M290 310 C284 302 286 292 294 290 L318 296 C326 300 326 312 318 318 L300 322 C294 322 290 318 290 310 Z" fill="url(#hm-skin)"/>
            <path d="M296 300 h18 M296 308 h18" stroke="#A86C43" strokeWidth="1.6" opacity="0.6"/>

            {/* ears */}
            <ellipse cx="143" cy="190" rx="12" ry="19" fill="#B97E52"/>
            <ellipse cx="277" cy="190" rx="12" ry="19" fill="#B97E52"/>
            <path d="M141 181 q6 9 0 18" fill="none" stroke="#8E5A35" strokeWidth="2.4" strokeLinecap="round"/>
            <path d="M279 181 q-6 9 0 18" fill="none" stroke="#8E5A35" strokeWidth="2.4" strokeLinecap="round"/>

            {/* head (broad, full face) */}
            <path d="M146 168 C146 120 174 98 210 98 C246 98 274 120 274 168 L274 208 C274 250 250 282 210 285 C170 282 146 250 146 208 Z" fill="url(#hm-skin)"/>
            <path d="M146 168 C146 120 174 98 210 98 C246 98 274 120 274 168 L274 208 C274 250 250 282 210 285 C170 282 146 250 146 208 Z" fill="url(#hm-skin-shade)"/>
            {/* soft cheek light */}
            <ellipse cx="176" cy="190" rx="13" ry="8" fill="#E8B48A" opacity="0.18"/>
            <ellipse cx="244" cy="190" rx="13" ry="8" fill="#E8B48A" opacity="0.15"/>
            {/* forehead light */}
            <ellipse cx="206" cy="128" rx="30" ry="10" fill="#E8B48A" opacity="0.35"/>

            {/* beard: full, groomed, follows the jaw, rounded chin */}
            <path d="M146 180 C146 238 160 280 186 294 C198 300 222 300 234 294 C260 280 274 238 274 180 L267 180 C266 200 260 214 250 220 C238 226 228 219 210 219 C192 219 182 226 170 220 C160 214 154 200 153 180 Z" fill="url(#hm-beard)"/>
            {/* cheek line of the beard (neat edge) */}
            <path d="M153 182 C160 200 166 208 172 212" fill="none" stroke="#2E221C" strokeWidth="1.5" opacity="0.6"/>
            <path d="M267 182 C260 200 254 208 248 212" fill="none" stroke="#2E221C" strokeWidth="1.5" opacity="0.6"/>
            {/* beard texture */}
            <g stroke="#3D2F27" strokeWidth="1.4" opacity="0.5" fill="none" strokeLinecap="round">
              <path d="M164 236 q3 7 2 13"/><path d="M176 252 q2 7 1 13"/><path d="M190 264 q2 7 1 12"/><path d="M203 270 q1 7 0 12"/>
              <path d="M217 270 q-1 7 0 12"/><path d="M230 264 q-2 7 -1 12"/><path d="M244 252 q-2 7 -1 13"/><path d="M256 236 q-3 7 -2 13"/>
            </g>
            <ellipse cx="210" cy="256" rx="46" ry="34" fill="url(#hm-beard-hl)"/>
            {/* moustache */}
            <path d="M178 224 C188 212 202 210 210 216 C218 210 232 212 242 224 C234 228 222 226 210 224 C198 226 186 228 178 224 Z" fill="#100B09"/>
            {/* mouth: friendly, talking smile */}
            <path d="M192 233 C198 249 222 249 228 233 C222 237 198 237 192 233 Z" fill="#5B1E1E"/>
            <path d="M195 234 C202 239 218 239 225 234 L224 237 C216 241 204 241 196 237 Z" fill="#FFFFFF"/>
            <path d="M200 247 Q210 252 220 247" fill="none" stroke="#7A3B2E" strokeWidth="2" opacity="0.55" strokeLinecap="round"/>

            {/* nose */}
            <path d="M206 160 C204 175 199 187 197 195 C201 201 206 199 210 201 C214 199 219 201 223 195 C221 187 216 175 214 160" fill="none" stroke="#99613A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="M201 197 q4 3 8 1 M212 198 q4 2 8 -1" fill="none" stroke="#7E4F2D" strokeWidth="2" strokeLinecap="round"/>
            <path d="M210 172 C209 180 208 186 209 190" fill="none" stroke="#E8B48A" strokeWidth="3" strokeLinecap="round" opacity="0.5"/>

            {/* eyes */}
            <g className="hm-eye">
              <path d="M168 160 C174 152 192 152 198 160 C192 168 174 168 168 160 Z" fill="#FFFFFF"/>
              <circle cx="183" cy="160" r="6.5" fill="#2A1B14"/>
              <circle cx="185" cy="158" r="2" fill="#FFFFFF"/>
              <path d="M222 160 C228 152 246 152 252 160 C246 168 228 168 222 160 Z" fill="#FFFFFF"/>
              <circle cx="237" cy="160" r="6.5" fill="#2A1B14"/>
              <circle cx="239" cy="158" r="2" fill="#FFFFFF"/>
            </g>
            <path d="M166 159 C174 150 192 150 200 158" fill="none" stroke="#2A1B14" strokeWidth="2.6" strokeLinecap="round"/>
            <path d="M220 158 C228 150 246 150 254 159" fill="none" stroke="#2A1B14" strokeWidth="2.6" strokeLinecap="round"/>
            <path d="M172 168 Q183 172 195 168" fill="none" stroke="#9A633C" strokeWidth="1.5" opacity="0.6"/>
            <path d="M225 168 Q237 172 248 168" fill="none" stroke="#9A633C" strokeWidth="1.5" opacity="0.6"/>

            {/* eyebrows: thick, straight-ish */}
            <path d="M161 145 C171 133 189 131 202 137 L200 145 C189 140 175 141 165 149 Z" fill="#17110E"/>
            <path d="M259 145 C249 133 231 131 218 137 L220 145 C231 140 245 141 255 149 Z" fill="#17110E"/>

            {/* mole: his left cheek (viewer's right), just below the eye */}
            <circle cx="247" cy="180" r="2.7" fill="#3B2418"/>

            {/* hair: short neat sides, natural hairline, volume on top */}
            <path d="M147 184 C138 130 152 86 200 72 C232 63 263 75 274 102 C282 124 281 152 273 184 L267 184 C267 160 265 142 261 132 C247 121 228 117 208 116 C190 116 171 121 160 132 C155 142 153 160 153 184 Z" fill="url(#hm-hair)"/>
            <path d="M166 110 C170 82 196 64 226 64 C248 65 266 77 271 97 C256 88 238 89 224 94 C206 87 184 92 174 108 Z" fill="#2E231F"/>
            <g stroke="#55443B" strokeWidth="2" fill="none" opacity="0.55" strokeLinecap="round">
              <path d="M182 94 q20 -15 46 -13"/><path d="M196 106 q20 -11 42 -9"/><path d="M232 76 q18 3 28 13"/>
            </g>
            {/* faded short sides above the ears */}
            <path d="M147 140 C146 154 147 166 148 178 L153 178 C153 164 154 150 157 140 Z" fill="url(#hm-fade)"/>
            <path d="M273 140 C274 154 273 166 272 178 L267 178 C267 164 266 150 263 140 Z" fill="url(#hm-fade)"/>
            {/* swept front: soft locks rising from the hairline */}
            <g fill="url(#hm-hair)">
              <path d="M164 134 C164 118 172 108 186 102 C180 112 178 122 178 130 C174 128 168 130 164 134 Z"/>
              <path d="M180 124 C184 108 196 98 214 95 C204 104 200 112 198 120 C192 118 186 120 180 124 Z"/>
              <path d="M200 118 C208 102 222 94 240 95 C228 102 222 110 220 116 C214 114 206 115 200 118 Z"/>
              <path d="M222 118 C232 106 246 101 260 106 C248 110 242 118 240 124 C234 120 228 118 222 118 Z"/>
            </g>
            <g stroke="#5E4A40" strokeWidth="1.6" fill="none" opacity="0.6" strokeLinecap="round">
              <path d="M172 124 C176 114 182 108 190 104"/><path d="M190 114 C196 104 204 99 214 97"/><path d="M212 110 C220 101 230 97 240 97"/>
            </g>
            {/* shine on the top */}
            <path d="M182 84 C198 72 230 70 252 82" fill="none" stroke="#7A6256" strokeWidth="5" strokeLinecap="round" opacity="0.45"/>
            <path d="M196 92 C210 84 232 84 246 90" fill="none" stroke="#7A6256" strokeWidth="3" strokeLinecap="round" opacity="0.35"/>
            {/* short sideburns into the beard */}
          </g>
        </g>
        <rect x="10" y="10" width="400" height="440" rx="36" fill="none" stroke="#000" strokeOpacity="0.06" strokeWidth="2"/>
    </svg>
  );
}
