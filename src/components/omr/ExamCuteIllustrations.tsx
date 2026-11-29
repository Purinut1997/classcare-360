/**
 * Soft flat-pastel SVG illustrations matching TodayBentoDashboard's warm, friendly visual language
 * (apricot/peach #f1a672, honey #f6c48a, mint #2f7d5b/#eaf5ef, warm cream #fffaf5, charcoal #2d3a33).
 */

export function CuteExamNotebookIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      width="124"
      height="98"
      viewBox="0 0 160 126"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Warm soft ground shadow */}
      <ellipse cx="80" cy="112" rx="58" ry="9" fill="#f3e9df" />

      {/* Floating sparkle star (top right) */}
      <path
        d="M128 18 L131 25 L138 28 L131 31 L128 38 L125 31 L118 28 L125 25 Z"
        fill="#f6c48a"
      />
      <circle cx="32" cy="30" r="5" fill="#d7ebdd" />
      <circle cx="138" cy="64" r="4" fill="#f5dfc0" />

      {/* Back sheet (mint tint) */}
      <rect
        x="48"
        y="20"
        width="68"
        height="84"
        rx="14"
        transform="rotate(6 82 62)"
        fill="#d7ebdd"
      />

      {/* Main cream exam paper */}
      <rect
        x="42"
        y="22"
        width="70"
        height="86"
        rx="14"
        fill="#fffaf5"
        stroke="#e6dfd3"
        strokeWidth="2.5"
      />

      {/* Cute top binder clip */}
      <rect x="64" y="15" width="26" height="12" rx="6" fill="#f1a672" />
      <circle cx="77" cy="21" r="2.5" fill="#fffaf5" />

      {/* Header lines */}
      <rect x="54" y="38" width="32" height="5" rx="2.5" fill="#2d3a33" opacity="0.75" />
      <rect x="54" y="47" width="46" height="4" rx="2" fill="#d8e0d8" />

      {/* Cute OMR bubble rows */}
      <circle cx="58" cy="62" r="4.5" fill="#2f7d5b" />
      <circle cx="70" cy="62" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />
      <circle cx="82" cy="62" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />
      <circle cx="94" cy="62" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />

      <circle cx="58" cy="76" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />
      <circle cx="70" cy="76" r="4.5" fill="#f1a672" />
      <circle cx="82" cy="76" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />
      <circle cx="94" cy="76" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />

      <circle cx="58" cy="90" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />
      <circle cx="70" cy="90" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />
      <circle cx="82" cy="90" r="4.5" fill="#2f7d5b" />
      <circle cx="94" cy="90" r="4.5" fill="#edf1eb" stroke="#d5ddd3" strokeWidth="1.5" />

      {/* Cute 2B Pencil leaning on the right */}
      <g transform="translate(106 46) rotate(28)">
        <rect x="0" y="0" width="12" height="46" rx="4" fill="#f1a672" />
        <rect x="0" y="0" width="12" height="9" rx="3" fill="#f4b6c2" />
        <rect x="0" y="8" width="12" height="4" fill="#e2e8e2" />
        <path d="M0 44 L6 56 L12 44 Z" fill="#fce7cf" />
        <path d="M4 52 L6 56 L8 52 Z" fill="#2d3a33" />
      </g>
    </svg>
  );
}

export function CuteAllGradedIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      width="84"
      height="72"
      viewBox="0 0 112 96"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="56" cy="84" rx="38" ry="7" fill="#eaf5ef" />
      <circle cx="56" cy="46" r="28" fill="#eaf5ef" />
      <circle cx="56" cy="46" r="20" fill="#2f7d5b" />
      <path
        d="M47 46.5 L53.5 53 L66 39.5"
        stroke="#ffffff"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="88" cy="24" r="5" fill="#f6c48a" />
      <circle cx="24" cy="28" r="4" fill="#f1a672" />
    </svg>
  );
}
