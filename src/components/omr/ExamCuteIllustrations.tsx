import { useState } from 'react';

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

const MINI_OMR_CHOICES = ['ก', 'ข', 'ค', 'ง'] as const;

/**
 * Playful interactive mini teacher desk widget for the Exam Bank hero:
 * teachers can tap any OMR bubble (ก ข ค ง) and watch the 2B pencil & 10/10 stamp respond!
 */
export function CuteInteractiveExamDesk({ className = '' }: { className?: string }) {
  const [selectedBubbles, setSelectedBubbles] = useState<Record<number, number>>({
    0: 0,
    1: 1,
    2: 2,
  });
  const [lastTappedRow, setLastTappedRow] = useState<number | null>(null);
  const [tapCount, setTapCount] = useState(0);

  const handleTapBubble = (rowIdx: number, colIdx: number) => {
    setSelectedBubbles((prev) => ({ ...prev, [rowIdx]: colIdx }));
    setLastTappedRow(rowIdx);
    setTapCount((c) => c + 1);
  };

  const pencilTiltDeg = lastTappedRow === 0 ? 18 : lastTappedRow === 1 ? 26 : 33;
  const pencilShiftY = lastTappedRow === null ? 0 : lastTappedRow * 6 - 4;

  return (
    <div className={`exam-bank-desk-widget ${className}`}>
      {/* Soft tilted pastel ruled note behind */}
      <div className="exam-desk-back-note" aria-hidden="true" />
      <div className="exam-desk-washi-tape" aria-hidden="true" />

      {/* Floating honey stars & sage botanical accent */}
      <svg
        width="34"
        height="34"
        viewBox="0 0 34 34"
        fill="none"
        className="exam-desk-sparkle pointer-events-none"
        aria-hidden="true"
      >
        <path
          d="M17 3 L19.5 11.5 L28 14 L19.5 16.5 L17 25 L14.5 16.5 L6 14 L14.5 11.5 Z"
          fill="#f6c48a"
        />
        <circle cx="27" cy="27" r="3" fill="#cfe6d6" />
      </svg>

      {/* Cute little classroom sprout pot (bottom left) */}
      <svg
        width="44"
        height="52"
        viewBox="0 0 44 52"
        fill="none"
        className="exam-desk-sprout pointer-events-none"
        aria-hidden="true"
      >
        <ellipse cx="22" cy="47" rx="14" ry="3.5" fill="#e9ded0" />
        <path
          d="M22 28 C22 20 12 18 11 11 C18 11 22 16 22 24 Z"
          fill="#70b38d"
        />
        <path
          d="M22 27 C22 18 32 16 33 9 C26 9 22 15 22 23 Z"
          fill="#2f7d5b"
        />
        <rect x="21" y="22" width="2" height="10" rx="1" fill="#2f7d5b" />
        <path d="M12 31 H32 L29 45 C28.7 46.2 27.6 47 26.4 47 H17.6 C16.4 47 15.3 46.2 15 45 Z" fill="#f1a672" />
        <rect x="10.5" y="29" width="23" height="4.5" rx="2.2" fill="#e6925c" />
      </svg>

      {/* Main cream OMR card with apricot binder clip & interactive bubbles */}
      <div className="exam-desk-card">
        <div className="exam-desk-clip" aria-hidden="true">
          <span className="exam-desk-clip-dot" />
        </div>

        <div className="flex items-center justify-between gap-2 pb-1.5">
          <div className="space-y-1">
            <span className="block h-1.5 w-14 rounded-full bg-[#2d3a33]/75" />
            <span className="block h-1 w-20 rounded-full bg-[#dce4da]" />
          </div>
          <span
            key={tapCount}
            className={`exam-desk-stamp ${tapCount > 0 ? 'is-popping' : ''}`}
          >
            10/10
          </span>
        </div>

        <div className="space-y-1.5 pt-0.5" role="group" aria-label="ทดลองแตะฝนกระดาษคำตอบจำลอง">
          {[0, 1, 2].map((rowIdx) => (
            <div key={rowIdx} className="flex items-center justify-between gap-1.5">
              <span className="w-3 text-[10px] font-extrabold tabular-nums text-[#7b8980]">
                {rowIdx + 1}
              </span>
              <div className="flex items-center gap-1.5">
                {MINI_OMR_CHOICES.map((label, colIdx) => {
                  const isFilled = selectedBubbles[rowIdx] === colIdx;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => handleTapBubble(rowIdx, colIdx)}
                      aria-label={`ตัวอย่างข้อ ${rowIdx + 1} ตัวเลือก ${label}`}
                      aria-pressed={isFilled}
                      className={`exam-desk-bubble ${isFilled ? 'is-filled' : ''}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <p className="mt-2 truncate text-center text-[10px] font-bold text-[#4a6a58]">
          {lastTappedRow !== null
            ? `ฝนข้อ ${lastTappedRow + 1} (${MINI_OMR_CHOICES[selectedBubbles[lastTappedRow]]}) · พร้อมสแกน OMR`
            : 'ลองแตะฝนวงกลมเล่นได้'}
        </p>
      </div>

      {/* Leaning apricot 2B pencil reacting smoothly to taps */}
      <svg
        width="54"
        height="72"
        viewBox="0 0 54 72"
        fill="none"
        className="exam-desk-pencil pointer-events-none"
        style={{
          transform: `translateY(${pencilShiftY}px) rotate(${pencilTiltDeg}deg)`,
        }}
        aria-hidden="true"
      >
        <rect x="20" y="6" width="13" height="46" rx="4" fill="#f1a672" />
        <rect x="20" y="6" width="13" height="9" rx="3" fill="#f4b6c2" />
        <rect x="20" y="14" width="13" height="4" fill="#e2e8e2" />
        <path d="M20 50 L26.5 63 L33 50 Z" fill="#fce7cf" />
        <path d="M24.2 58.5 L26.5 63 L28.8 58.5 Z" fill="#2d3a33" />
      </svg>
    </div>
  );
}

/**
 * Cute friendly empty shelf illustration when no exam template is saved yet.
 */
export function CuteEmptyExamShelfIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      width="156"
      height="108"
      viewBox="0 0 180 124"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Cozy shelf & soft ground shadow */}
      <ellipse cx="90" cy="108" rx="68" ry="8" fill="#efe6d8" />
      <rect x="28" y="96" width="124" height="8" rx="4" fill="#d9e7dc" />

      {/* Floating honey stars */}
      <path
        d="M142 20 L144.5 26.5 L151 29 L144.5 31.5 L142 38 L139.5 31.5 L133 29 L139.5 26.5 Z"
        fill="#f6c48a"
      />
      <circle cx="38" cy="30" r="4.5" fill="#d7ebdd" />
      <circle cx="152" cy="64" r="3.5" fill="#f5dfc0" />

      {/* Tiny sprout pot on the left */}
      <path d="M44 74 C44 66 36 65 35 59 C41 59 44 63 44 70 Z" fill="#70b38d" />
      <path d="M44 73 C44 65 52 64 53 58 C47 58 44 63 44 69 Z" fill="#2f7d5b" />
      <path d="M36 76 H52 L50 96 H38 Z" fill="#f1a672" />
      <rect x="34.5" y="74" width="19" height="4" rx="2" fill="#e6925c" />

      {/* Smiling cream exam folder in center */}
      <path
        d="M62 34 H86 L92 42 H122 C126.4 42 130 45.6 130 50 V92 C130 94.2 128.2 96 126 96 H62 C59.8 96 58 94.2 58 92 V38 C58 35.8 59.8 34 62 34 Z"
        fill="#fffaf3"
        stroke="#dfcfb9"
        strokeWidth="2.5"
      />
      <path
        d="M62 34 H86 L92 42 H122 C126.4 42 130 45.6 130 50 V55 H58 V38 C58 35.8 59.8 34 62 34 Z"
        fill="#f6e3c7"
      />

      {/* Cute friendly face on folder */}
      <circle cx="84" cy="70" r="2.6" fill="#2d3a33" />
      <circle cx="104" cy="70" r="2.6" fill="#2d3a33" />
      <circle cx="78" cy="74" r="3" fill="#f4b6c2" opacity="0.7" />
      <circle cx="110" cy="74" r="3" fill="#f4b6c2" opacity="0.7" />
      <path
        d="M89 75 C91.5 78 96.5 78 99 75"
        stroke="#2d3a33"
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      {/* Resting 2B pencil on the right */}
      <g transform="translate(132 54) rotate(16)">
        <rect x="0" y="0" width="9" height="34" rx="3" fill="#f1a672" />
        <rect x="0" y="0" width="9" height="7" rx="2.5" fill="#f4b6c2" />
        <path d="M0 32 L4.5 41 L9 32 Z" fill="#fce7cf" />
      </g>
    </svg>
  );
}
