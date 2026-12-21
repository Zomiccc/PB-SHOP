/**
 * Homepage category icons (Dec 2026 — client asked for one cohesive, premium set for the dark theme).
 * Every icon is the same object: a dark glass tile with a fine gold rim, lit from the top, holding a gold
 * line-art glyph drawn on one 2.6px stroke grid with a soft glow. Only the glyph changes between categories,
 * so the six tiles read as a family. Pure SVG: sharp at any size, no image downloads.
 */

type P = { className?: string };

function Tile({
  id,
  children,
  accent = "#d9a62e",
  className = "h-full w-full",
}: {
  id: string;
  children: React.ReactNode;
  accent?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 200 160" className={className} aria-hidden>
      <defs>
        <clipPath id={`${id}-clip`}>
          <rect x="44" y="18" width="112" height="120" rx="30" />
        </clipPath>
        <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d222c" />
          <stop offset="1" stopColor="#0a0c11" />
        </linearGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6d77c" stopOpacity=".95" />
          <stop offset=".45" stopColor={accent} stopOpacity=".35" />
          <stop offset="1" stopColor={accent} stopOpacity=".8" />
        </linearGradient>
        <linearGradient id={`${id}-ink`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe9a8" />
          <stop offset=".5" stopColor="#e4b647" />
          <stop offset="1" stopColor="#a8761a" />
        </linearGradient>
        <radialGradient id={`${id}-halo`} cx="50%" cy="38%" r="60%">
          <stop offset="0" stopColor={accent} stopOpacity=".28" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".14" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <radialGradient id={`${id}-floor`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#000" stopOpacity=".7" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="148" rx="58" ry="7" fill={`url(#${id}-floor)`} />
      {/* glass tile */}
      <rect
        x="44"
        y="18"
        width="112"
        height="120"
        rx="30"
        fill={`url(#${id}-glass)`}
      />
      <rect
        x="44"
        y="18"
        width="112"
        height="120"
        rx="30"
        fill={`url(#${id}-halo)`}
      />
      <path
        d="M44 18 H156 V58 Q100 44 44 62 Z"
        clipPath={`url(#${id}-clip)`}
        fill={`url(#${id}-sheen)`}
      />
      <rect
        x="44.75"
        y="18.75"
        width="110.5"
        height="118.5"
        rx="29.25"
        fill="none"
        stroke={`url(#${id}-rim)`}
        strokeWidth="1.5"
      />
      {/* glyph: 64×64 box centred in the tile */}
      <g
        transform="translate(68 46)"
        fill="none"
        stroke={`url(#${id}-ink)`}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter={`url(#${id}-glow)`}
      >
        {children}
      </g>
    </svg>
  );
}

export function RepairIcon({ className }: P) {
  return (
    <Tile className={className} id="ci-repair" accent="#3b8ee8">
      {/* phone with a wrench across it */}
      <rect x="14" y="2" width="30" height="56" rx="7" />
      <path d="M25 8 h8" />
      <path d="M20 50 h18" opacity=".55" />
      <path d="M58 14 a9 9 0 0 1-11.5 11.2 L30 41.7 a4 4 0 0 1-5.7-5.7 L40.8 19.5 A9 9 0 0 1 52 8 l-5.2 5.2 1.6 4.4 4.4 1.6 Z" />
    </Tile>
  );
}

export function NewPhoneIcon({ className }: P) {
  return (
    <Tile className={className} id="ci-new" accent="#e0453f">
      {/* phone with a sparkle */}
      <rect x="16" y="2" width="32" height="60" rx="8" />
      <path d="M27 8 h10" />
      <circle cx="32" cy="55" r="1.6" />
      <path d="M32 22 v14 M25 29 h14" />
      <path d="M55 4 v8 M51 8 h8" opacity=".8" />
      <path d="M8 44 v6 M5 47 h6" opacity=".6" />
    </Tile>
  );
}

export function UsedPhoneIcon({ className }: P) {
  return (
    <Tile className={className} id="ci-used" accent="#d9a62e">
      {/* phone with a checked shield (lab-checked) */}
      <rect x="8" y="2" width="32" height="60" rx="8" />
      <path d="M19 8 h10" />
      <path d="M46 24 l12 4.5 v9 c0 8-5.4 13.4-12 16-6.6-2.6-12-8-12-16 v-9 Z" />
      <path d="M40.5 38.5 l4 4 7.5-8" />
    </Tile>
  );
}

export function TabletIcon({ className }: P) {
  return (
    <Tile className={className} id="ci-tablet" accent="#3b8ee8">
      {/* tablet with a pencil */}
      <rect x="2" y="6" width="50" height="52" rx="7" />
      <circle cx="27" cy="52" r="1.4" />
      <path d="M10 14 h34" opacity=".55" />
      <path d="M60 12 l-14 30 -4 6 0.6-7.2 14-30 Z" />
      <path d="M54.5 10.5 l5 2.5" />
    </Tile>
  );
}

export function AccessoriesIcon({ className }: P) {
  return (
    <Tile className={className} id="ci-acc" accent="#d9a62e">
      {/* earbuds case + cable */}
      <rect x="4" y="22" width="36" height="28" rx="12" />
      <path d="M4 33 h36" opacity=".55" />
      <circle cx="22" cy="41" r="1.6" />
      <path d="M48 6 v12 M56 6 v12" />
      <rect x="44" y="18" width="16" height="12" rx="3" />
      <path d="M52 30 v8 c0 10-6 16-16 18 H18" />
    </Tile>
  );
}

export function InstallmentsIcon({ className }: P) {
  return (
    <Tile className={className} id="ci-inst" accent="#e0453f">
      {/* calendar with ticked payments */}
      <rect x="4" y="8" width="56" height="50" rx="9" />
      <path d="M4 22 h56" />
      <path d="M18 3 v10 M46 3 v10" />
      <path d="M14 33 l3 3 5-5" />
      <path d="M29 33 l3 3 5-5" />
      <path d="M44 33 l3 3 5-5" opacity=".45" />
      <path d="M14 47 h8 M29 47 h8 M44 47 h8" opacity=".45" />
    </Tile>
  );
}
