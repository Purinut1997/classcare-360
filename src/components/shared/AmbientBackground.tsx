import { useEffect, useState, type CSSProperties } from 'react';
import {
  useAmbientBackgroundSettings,
  type AmbientShapeDensity,
} from '../../lib/ambientBackgroundPrefs';

type ShapeVariant = 'leaf' | 'ring' | 'circle' | 'petal' | 'diamond' | 'sparkle';
type ShapeDriftTrack = 'a' | 'b' | 'c';
type ShapeTone = 'c1' | 'c2' | 'c3' | 'leaf';

interface FloatingShapeSpec {
  id: string;
  variant: ShapeVariant;
  track: ShapeDriftTrack;
  tone: ShapeTone;
  left: string;
  top: string;
  size: number;
  durationSec: number;
  delaySec: number;
  rotationDeg: number;
}

interface SnowflakeSpec {
  id: string;
  kind: 'crystal' | 'dot';
  track: 'a' | 'b';
  left: string;
  size: number;
  durationSec: number;
  delaySec: number;
  swayPx: number;
}

const FLOATING_SHAPES: ReadonlyArray<FloatingShapeSpec> = [
  { id: 'leaf-top-right', variant: 'leaf', track: 'a', tone: 'leaf', left: '86%', top: '11%', size: 56, durationSec: 28, delaySec: -9, rotationDeg: 18 },
  { id: 'ring-left-upper', variant: 'ring', track: 'b', tone: 'c1', left: '7%', top: '22%', size: 68, durationSec: 34, delaySec: -14, rotationDeg: -8 },
  { id: 'petal-right-mid', variant: 'petal', track: 'c', tone: 'c2', left: '91%', top: '56%', size: 46, durationSec: 26, delaySec: -5, rotationDeg: -24 },
  { id: 'circle-bottom-left', variant: 'circle', track: 'a', tone: 'c3', left: '14%', top: '78%', size: 54, durationSec: 38, delaySec: -19, rotationDeg: 0 },
  { id: 'leaf-bottom-right', variant: 'leaf', track: 'b', tone: 'c1', left: '79%', top: '83%', size: 64, durationSec: 32, delaySec: -12, rotationDeg: -34 },
  { id: 'sparkle-top-center', variant: 'sparkle', track: 'c', tone: 'c2', left: '58%', top: '8%', size: 32, durationSec: 24, delaySec: -7, rotationDeg: 12 },
  { id: 'diamond-left-mid', variant: 'diamond', track: 'a', tone: 'c3', left: '21%', top: '46%', size: 38, durationSec: 30, delaySec: -21, rotationDeg: 15 },
  { id: 'ring-right-upper', variant: 'ring', track: 'b', tone: 'c2', left: '72%', top: '29%', size: 44, durationSec: 36, delaySec: -16, rotationDeg: 22 },
  { id: 'petal-top-left', variant: 'petal', track: 'c', tone: 'leaf', left: '33%', top: '14%', size: 40, durationSec: 25, delaySec: -11, rotationDeg: 38 },
  { id: 'leaf-mid-center', variant: 'leaf', track: 'a', tone: 'c3', left: '47%', top: '68%', size: 48, durationSec: 40, delaySec: -26, rotationDeg: -16 },
  { id: 'sparkle-bottom-mid', variant: 'sparkle', track: 'b', tone: 'c1', left: '62%', top: '89%', size: 30, durationSec: 22, delaySec: -4, rotationDeg: -10 },
];

const SNOWFLAKES: ReadonlyArray<SnowflakeSpec> = [
  // First 14: light density
  { id: 'sn-1', kind: 'crystal', track: 'a', left: '4%', size: 17, durationSec: 15, delaySec: -3, swayPx: 22 },
  { id: 'sn-2', kind: 'dot', track: 'b', left: '11%', size: 9, durationSec: 12, delaySec: -8, swayPx: -16 },
  { id: 'sn-3', kind: 'crystal', track: 'a', left: '19%', size: 14, durationSec: 18, delaySec: -12, swayPx: 18 },
  { id: 'sn-4', kind: 'dot', track: 'b', left: '26%', size: 11, durationSec: 14, delaySec: -5, swayPx: -20 },
  { id: 'sn-5', kind: 'crystal', track: 'a', left: '34%', size: 19, durationSec: 21, delaySec: -16, swayPx: 24 },
  { id: 'sn-6', kind: 'dot', track: 'b', left: '42%', size: 8, durationSec: 13, delaySec: -2, swayPx: -14 },
  { id: 'sn-7', kind: 'crystal', track: 'a', left: '51%', size: 15, durationSec: 17, delaySec: -9, swayPx: 16 },
  { id: 'sn-8', kind: 'dot', track: 'b', left: '59%', size: 10, durationSec: 16, delaySec: -14, swayPx: -22 },
  { id: 'sn-9', kind: 'crystal', track: 'a', left: '67%', size: 18, durationSec: 20, delaySec: -7, swayPx: 20 },
  { id: 'sn-10', kind: 'dot', track: 'b', left: '74%', size: 7, durationSec: 11, delaySec: -10, swayPx: -15 },
  { id: 'sn-11', kind: 'crystal', track: 'a', left: '82%', size: 16, durationSec: 19, delaySec: -15, swayPx: 18 },
  { id: 'sn-12', kind: 'dot', track: 'b', left: '88%', size: 11, durationSec: 15, delaySec: -4, swayPx: -18 },
  { id: 'sn-13', kind: 'crystal', track: 'a', left: '94%', size: 14, durationSec: 17, delaySec: -11, swayPx: 14 },
  { id: 'sn-14', kind: 'dot', track: 'b', left: '47%', size: 12, durationSec: 22, delaySec: -19, swayPx: -19 },
  // Items 15–22: medium density (default)
  { id: 'sn-15', kind: 'crystal', track: 'b', left: '8%', size: 13, durationSec: 16, delaySec: -13, swayPx: -17 },
  { id: 'sn-16', kind: 'dot', track: 'a', left: '15%', size: 7, durationSec: 12, delaySec: -6, swayPx: 15 },
  { id: 'sn-17', kind: 'crystal', track: 'b', left: '30%', size: 16, durationSec: 23, delaySec: -18, swayPx: -21 },
  { id: 'sn-18', kind: 'dot', track: 'a', left: '38%', size: 10, durationSec: 14, delaySec: -9, swayPx: 19 },
  { id: 'sn-19', kind: 'crystal', track: 'b', left: '55%', size: 20, durationSec: 24, delaySec: -21, swayPx: -24 },
  { id: 'sn-20', kind: 'dot', track: 'a', left: '63%', size: 8, durationSec: 13, delaySec: -4, swayPx: 14 },
  { id: 'sn-21', kind: 'crystal', track: 'b', left: '78%', size: 15, durationSec: 18, delaySec: -17, swayPx: -18 },
  { id: 'sn-22', kind: 'dot', track: 'a', left: '91%', size: 9, durationSec: 14, delaySec: -8, swayPx: 16 },
  // Items 23–34: rich density
  { id: 'sn-23', kind: 'dot', track: 'a', left: '6%', size: 6, durationSec: 11, delaySec: -1, swayPx: 12 },
  { id: 'sn-24', kind: 'crystal', track: 'b', left: '23%', size: 13, durationSec: 19, delaySec: -20, swayPx: -16 },
  { id: 'sn-25', kind: 'dot', track: 'a', left: '29%', size: 8, durationSec: 13, delaySec: -7, swayPx: 14 },
  { id: 'sn-26', kind: 'crystal', track: 'b', left: '45%', size: 15, durationSec: 17, delaySec: -10, swayPx: -19 },
  { id: 'sn-27', kind: 'dot', track: 'a', left: '53%', size: 7, durationSec: 12, delaySec: -5, swayPx: 13 },
  { id: 'sn-28', kind: 'crystal', track: 'b', left: '70%', size: 18, durationSec: 22, delaySec: -16, swayPx: -22 },
  { id: 'sn-29', kind: 'dot', track: 'a', left: '76%', size: 9, durationSec: 15, delaySec: -12, swayPx: 17 },
  { id: 'sn-30', kind: 'crystal', track: 'b', left: '85%', size: 14, durationSec: 18, delaySec: -6, swayPx: -15 },
  { id: 'sn-31', kind: 'dot', track: 'a', left: '96%', size: 8, durationSec: 14, delaySec: -9, swayPx: 12 },
  { id: 'sn-32', kind: 'crystal', track: 'b', left: '13%', size: 19, durationSec: 23, delaySec: -14, swayPx: -20 },
  { id: 'sn-33', kind: 'dot', track: 'a', left: '40%', size: 6, durationSec: 11, delaySec: -3, swayPx: 11 },
  { id: 'sn-34', kind: 'crystal', track: 'b', left: '61%', size: 13, durationSec: 16, delaySec: -22, swayPx: -16 },
];

const FOREGROUND_SNOWFLAKES: ReadonlyArray<SnowflakeSpec> = [
  { id: 'fg-1', kind: 'crystal', track: 'a', left: '9%', size: 13, durationSec: 14, delaySec: -5, swayPx: 18 },
  { id: 'fg-2', kind: 'dot', track: 'b', left: '22%', size: 7, durationSec: 12, delaySec: -9, swayPx: -14 },
  { id: 'fg-3', kind: 'crystal', track: 'a', left: '39%', size: 14, durationSec: 16, delaySec: -2, swayPx: 16 },
  { id: 'fg-4', kind: 'dot', track: 'b', left: '57%', size: 8, durationSec: 13, delaySec: -11, swayPx: -16 },
  { id: 'fg-5', kind: 'crystal', track: 'a', left: '79%', size: 12, durationSec: 15, delaySec: -7, swayPx: 14 },
  // Medium (8)
  { id: 'fg-6', kind: 'dot', track: 'b', left: '16%', size: 6, durationSec: 11, delaySec: -4, swayPx: -12 },
  { id: 'fg-7', kind: 'crystal', track: 'a', left: '66%', size: 13, durationSec: 17, delaySec: -13, swayPx: 15 },
  { id: 'fg-8', kind: 'dot', track: 'b', left: '90%', size: 7, durationSec: 12, delaySec: -6, swayPx: -14 },
  // Rich (10)
  { id: 'fg-9', kind: 'crystal', track: 'a', left: '48%', size: 11, durationSec: 15, delaySec: -10, swayPx: 13 },
  { id: 'fg-10', kind: 'dot', track: 'b', left: '72%', size: 6, durationSec: 11, delaySec: -1, swayPx: -11 },
];

const DENSITY_COUNT: Record<AmbientShapeDensity, number> = {
  light: 5,
  medium: 8,
  rich: 11,
};

const SNOW_DENSITY_COUNT: Record<AmbientShapeDensity, number> = {
  light: 14,
  medium: 22,
  rich: 34,
};

const FG_SNOW_COUNT: Record<AmbientShapeDensity, number> = {
  light: 5,
  medium: 8,
  rich: 10,
};

type CssVarStyle = CSSProperties & Record<`--${string}`, string>;

function renderShapeGraphic(variant: ShapeVariant) {
  switch (variant) {
    case 'leaf':
      return (
        <svg viewBox="0 0 64 64" fill="none" className="app-ambient-shape-svg" aria-hidden="true">
          <path
            d="M52 12C33 12 16 24 12 46c22-4 34-21 40-34Z"
            fill="currentColor"
            fillOpacity="0.48"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M12 46C24 36 35 26 46 17"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeOpacity="0.72"
          />
        </svg>
      );
    case 'petal':
      return (
        <svg viewBox="0 0 48 48" fill="none" className="app-ambient-shape-svg" aria-hidden="true">
          <path
            d="M24 5c10 8 14 18 10 28-2.8 6.8-10 10-10 10s-7.2-3.2-10-10C10 23 14 13 24 5Z"
            fill="currentColor"
            fillOpacity="0.42"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'diamond':
      return (
        <svg viewBox="0 0 48 48" fill="none" className="app-ambient-shape-svg" aria-hidden="true">
          <rect
            x="11"
            y="11"
            width="26"
            height="26"
            rx="8"
            transform="rotate(45 24 24)"
            fill="currentColor"
            fillOpacity="0.34"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      );
    case 'sparkle':
      return (
        <svg viewBox="0 0 40 40" fill="none" className="app-ambient-shape-svg" aria-hidden="true">
          <path
            d="M20 4c1.6 9.8 6.2 14.4 16 16-9.8 1.6-14.4 6.2-16 16-1.6-9.8-6.2-14.4-16-16 9.8-1.6 14.4-6.2 16-16Z"
            fill="currentColor"
            fillOpacity="0.46"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'ring':
      return <span className="app-ambient-shape-ring" />;
    case 'circle':
      return <span className="app-ambient-shape-circle" />;
  }
}

function renderSnowflake(flake: SnowflakeSpec) {
  const flakeStyle: CssVarStyle = {
    left: flake.left,
    width: `${flake.size}px`,
    height: `${flake.size}px`,
    '--snow-dur': `${flake.durationSec}s`,
    '--snow-delay': `${flake.delaySec}s`,
    '--snow-sway': `${flake.swayPx}px`,
  };

  return (
    <span
      key={flake.id}
      className={`app-ambient-flake app-ambient-flake-${flake.track}`}
      style={flakeStyle}
    >
      {flake.kind === 'crystal' ? (
        <svg viewBox="0 0 24 24" fill="none" className="app-ambient-shape-svg" aria-hidden="true">
          <path
            d="M12 2v20M3.34 7l17.32 10M20.66 7L3.34 17"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5M4.5 10.5L7.5 10l-.8-3M19.5 13.5L16.5 14l.8 3M19.5 10.5L16.5 10l.8-3M4.5 13.5L7.5 14l-.8 3"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2" fill="#ffffff" fillOpacity="0.85" stroke="currentColor" strokeWidth="1" />
        </svg>
      ) : (
        <span className="app-ambient-flake-dot" />
      )}
    </span>
  );
}

function FestiveDecorLayer() {
  return (
    <>
      {/* Flying Santa Sleigh & Reindeer across upper sky */}
      <div className="app-ambient-sleigh" aria-hidden="true">
        <svg viewBox="0 0 240 82" fill="none" className="w-full h-auto">
          {/* Magic stardust trail */}
          <circle cx="14" cy="52" r="2.2" fill="#f59e0b" fillOpacity="0.6" />
          <circle cx="24" cy="48" r="1.5" fill="#38bdf8" fillOpacity="0.65" />
          <circle cx="32" cy="54" r="1.8" fill="#f59e0b" fillOpacity="0.55" />

          {/* Gift bag inside sleigh */}
          <circle cx="52" cy="42" r="10" fill="#15803d" />
          <rect x="44" y="34" width="8" height="8" rx="1.5" fill="#f59e0b" />

          {/* Santa in sleigh */}
          <circle cx="68" cy="36" r="7.5" fill="#dc2626" />
          <circle cx="69" cy="27" r="5" fill="#fde6d2" />
          <path d="M64 25c0-4 9-5 11 0h-11Z" fill="#dc2626" />
          <circle cx="75.5" cy="24.5" r="2" fill="#ffffff" />
          <path d="M64 29c2.5 4.5 7.5 4.5 10 0" fill="#ffffff" />

          {/* Sleigh body & runners */}
          <path
            d="M38 44c0 9 7 15 18 15h24c8 0 13-5 13-11 0-3-2.5-4.5-5-3-3 2-6 4-13 4H56c-5 0-9-3-12-7-2.5-2-6-1-6 2Z"
            fill="#c83e4d"
          />
          <path d="M35 64h58c6 0 10-3 11-7" stroke="#d97706" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M48 59v5M78 59v5" stroke="#d97706" strokeWidth="2" strokeLinecap="round" />

          {/* Reins */}
          <path d="M88 42 C110 47, 132 45, 152 38" stroke="#d97706" strokeWidth="1.2" strokeDasharray="3 2" />

          {/* Lead Reindeer (Rudolph) */}
          <g transform="translate(150, 22)">
            {/* Back & front legs */}
            <path d="M12 24l-5 14M28 24l9 12M18 24l-2 13M31 23l5-9" stroke="#854d0e" strokeWidth="2.4" strokeLinecap="round" />
            {/* Body */}
            <ellipse cx="22" cy="21" rx="13" ry="7.5" fill="#a16207" />
            {/* Neck & head */}
            <path d="M31 18l9-9c2.5-2.5 7-1 8 2 .8 2.4-1.5 4.5-4.5 5l-7.5 3.5" fill="#a16207" />
            {/* Tail */}
            <ellipse cx="9" cy="18" rx="3" ry="2" fill="#fef3c7" />
            {/* Antlers */}
            <path d="M38 8l-2-7M37 4l-4-2M39 5l3-4" stroke="#713f12" strokeWidth="1.7" strokeLinecap="round" />
            {/* Glowing red nose */}
            <circle cx="48.5" cy="12" r="3.2" fill="#ef4444" />
            <circle cx="48.5" cy="12" r="5" fill="#ef4444" fillOpacity="0.22" />
            {/* Collar bell */}
            <circle cx="34" cy="18" r="2" fill="#f59e0b" />
          </g>
        </svg>
      </div>

      {/* Top-right swaying hanging Christmas ornaments */}
      <div className="app-ambient-garland" aria-hidden="true">
        <svg viewBox="0 0 180 120" fill="none" className="w-full h-auto">
          {/* Pine branch arch */}
          <path
            d="M10 4 C65 20, 120 22, 176 8"
            stroke="#2f7d5b"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <path
            d="M28 9l-8 8M44 13l-6 9M68 16l-5 9M92 18l-3 9M118 18l3 9M144 14l5 9"
            stroke="#3a916a"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Left bauble (Red) */}
          <line x1="48" y1="14" x2="48" y2="54" stroke="#94a3b8" strokeWidth="1.3" />
          <rect x="44" y="52" width="8" height="4" rx="1" fill="#d97706" />
          <circle cx="48" cy="68" r="13" fill="#dc2626" />
          <path d="M40 66c4-3 12-3 16 0" stroke="#fca5a5" strokeWidth="1.6" strokeLinecap="round" />
          {/* Middle star */}
          <line x1="96" y1="18" x2="96" y2="42" stroke="#94a3b8" strokeWidth="1.3" />
          <path
            d="M96 42l3.8 7.7 8.5 1.2-6.1 6 1.4 8.5-7.6-4-7.6 4 1.4-8.5-6.1-6 8.5-1.2L96 42Z"
            fill="#f59e0b"
            stroke="#d97706"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Right bauble (Sage/Emerald) */}
          <line x1="142" y1="15" x2="142" y2="66" stroke="#94a3b8" strokeWidth="1.3" />
          <rect x="138" y="64" width="8" height="4" rx="1" fill="#d97706" />
          <circle cx="142" cy="81" r="14" fill="#2f7d5b" />
          <circle cx="137" cy="76" r="2.5" fill="#ffffff" fillOpacity="0.45" />
        </svg>
      </div>

      {/* Bottom snow drift floor + Santa corner + Snowman corner */}
      <div className="app-ambient-festive-floor" aria-hidden="true">
        <svg viewBox="0 0 1440 110" preserveAspectRatio="none" className="app-ambient-snow-hills">
          <path
            d="M0,62 C210,18 420,86 680,48 C930,14 1190,82 1440,38 L1440,110 L0,110 Z"
            fill="#e2eff8"
            fillOpacity="0.65"
          />
          <path
            d="M0,78 C290,46 560,96 860,64 C1120,38 1290,82 1440,58 L1440,110 L0,110 Z"
            fill="#ffffff"
            fillOpacity="0.88"
          />
        </svg>

        {/* Bottom-left: Waving Santa Claus + Pine Trees + Gift Boxes */}
        <div className="app-ambient-santa-corner">
          <svg viewBox="0 0 240 170" fill="none" className="w-full h-auto">
            {/* Background pine tree */}
            <rect x="40" y="132" width="10" height="24" rx="2" fill="#78350f" />
            <path d="M45 34 L12 88 H78 Z" fill="#2f7d5b" />
            <path d="M45 60 L6 114 H84 Z" fill="#26694c" />
            <path d="M45 88 L2 138 H88 Z" fill="#1e563e" />
            {/* Tree ornaments & star */}
            <path
              d="M45 20l2.8 5.6 6.2.9-4.5 4.4 1.1 6.1-5.6-2.9-5.6 2.9 1.1-6.1-4.5-4.4 6.2-.9L45 20Z"
              fill="#f59e0b"
            />
            <circle cx="38" cy="78" r="3.2" fill="#ef4444" />
            <circle cx="56" cy="96" r="3.2" fill="#fbbf24" />
            <circle cx="30" cy="116" r="3.2" fill="#38bdf8" />
            <circle cx="62" cy="122" r="3.2" fill="#ef4444" />

            {/* Gift boxes near tree */}
            <rect x="16" y="140" width="24" height="20" rx="3" fill="#dc2626" />
            <rect x="26" y="140" width="4" height="20" fill="#fbbf24" />
            <rect x="16" y="148" width="24" height="4" fill="#fbbf24" />
            <rect x="44" y="146" width="18" height="14" rx="2.5" fill="#0284c7" />
            <rect x="51.5" y="146" width="3" height="14" fill="#fef08a" />

            {/* Waving Santa Claus */}
            {/* Boots */}
            <rect x="112" y="144" width="14" height="11" rx="4" fill="#1e293b" />
            <rect x="134" y="144" width="14" height="11" rx="4" fill="#1e293b" />
            {/* Coat */}
            <rect x="104" y="96" width="52" height="52" rx="20" fill="#dc2626" />
            {/* Fur trim & Belt */}
            <rect x="102" y="139" width="56" height="9" rx="4.5" fill="#ffffff" />
            <rect x="104" y="119" width="52" height="7" fill="#1e293b" />
            <rect x="124" y="117" width="12" height="11" rx="2" fill="#f59e0b" stroke="#fbbf24" strokeWidth="1" />
            <rect x="127" y="120" width="6" height="5" rx="1" fill="#1e293b" />

            {/* Left resting arm */}
            <path d="M107 104c-11 6-15 16-11 23" stroke="#b91c1c" strokeWidth="12" strokeLinecap="round" />
            <circle cx="96" cy="127" r="6" fill="#ffffff" />

            {/* Right waving arm (animated) */}
            <g className="app-ambient-santa-arm">
              <path d="M153 105c13-6 21-16 20-26" stroke="#dc2626" strokeWidth="12" strokeLinecap="round" />
              <circle cx="173" cy="77" r="6.5" fill="#ffffff" />
              <circle cx="173" cy="72" r="5" fill="#dc2626" />
            </g>

            {/* Santa head */}
            <circle cx="130" cy="78" r="18" fill="#fde6d2" />
            {/* Rosy cheeks & eyes */}
            <circle cx="121" cy="81" r="3.2" fill="#fca5a5" />
            <circle cx="139" cy="81" r="3.2" fill="#fca5a5" />
            <circle cx="124" cy="75" r="2" fill="#1e293b" />
            <circle cx="136" cy="75" r="2" fill="#1e293b" />
            {/* Nose */}
            <circle cx="130" cy="79" r="3.2" fill="#ef4444" />
            {/* Fluffy beard */}
            <path
              d="M112 81c0 17 8 27 18 27s18-10 18-27c-5 4-11 5-18 5s-13-1-18-5Z"
              fill="#ffffff"
            />
            <path d="M121 84c3 3 15 3 18 0" stroke="#e2e8f0" strokeWidth="1.5" strokeLinecap="round" />
            {/* Santa hat */}
            <path d="M111 67c3-16 18-24 34-15l7 11c-9-1-13-3-16-2l-25 6Z" fill="#dc2626" />
            <rect x="110" y="63" width="40" height="8" rx="4" fill="#ffffff" />
            <circle cx="154" cy="64" r="5.5" fill="#ffffff" />
          </svg>
        </div>

        {/* Bottom-right: Friendly Snowman & Pine Tree (clear of bottom-right AI button) */}
        <div className="app-ambient-snowman-corner">
          <svg viewBox="0 0 190 145" fill="none" className="w-full h-auto">
            {/* Pine tree behind snowman */}
            <rect x="136" y="114" width="8" height="22" rx="2" fill="#78350f" />
            <path d="M140 38 L114 82 H166 Z" fill="#2f7d5b" />
            <path d="M140 64 L108 116 H172 Z" fill="#26694c" />
            <circle cx="132" cy="78" r="2.8" fill="#fbbf24" />
            <circle cx="148" cy="98" r="2.8" fill="#ef4444" />

            {/* Snowman */}
            <circle cx="72" cy="112" r="24" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.5" />
            <circle cx="72" cy="78" r="17" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.5" />
            {/* Scarf */}
            <rect x="57" y="90" width="30" height="7" rx="3.5" fill="#dc2626" />
            <path d="M80 94l6 15" stroke="#dc2626" strokeWidth="6" strokeLinecap="round" />
            {/* Hat */}
            <rect x="56" y="60" width="32" height="4" rx="2" fill="#1e293b" />
            <rect x="61" y="46" width="22" height="15" rx="2" fill="#1e293b" />
            <rect x="61" y="56" width="22" height="3.5" fill="#dc2626" />
            {/* Face & buttons */}
            <circle cx="67" cy="75" r="1.8" fill="#1e293b" />
            <circle cx="77" cy="75" r="1.8" fill="#1e293b" />
            <path d="M72 78l10 2-10 2.5V78Z" fill="#f97316" />
            <circle cx="72" cy="107" r="2" fill="#334155" />
            <circle cx="72" cy="116" r="2" fill="#334155" />
            {/* Stick arms */}
            <path d="M55 104l-14-8M89 104l14-9" stroke="#78350f" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    </>
  );
}

export function AmbientBackground({ accountKey }: { accountKey: string }) {
  const { settings } = useAmbientBackgroundSettings(accountKey);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false,
  );

  const shouldTrackVisibility =
    settings.ecoAutoPause && settings.style !== 'off' && settings.speed !== 'static';

  useEffect(() => {
    if (!shouldTrackVisibility) {
      setIsTabHidden(false);
      return;
    }

    const syncVisibility = () => setIsTabHidden(document.hidden);
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => document.removeEventListener('visibilitychange', syncVisibility);
  }, [shouldTrackVisibility]);

  const isPaused = shouldTrackVisibility && isTabHidden;

  if (settings.style === 'off') {
    return (
      <div
        className="app-ambient-background no-print print:hidden"
        aria-hidden="true"
        data-style="off"
        data-palette={settings.palette}
        data-intensity={settings.intensity}
        data-speed={settings.speed}
        data-paused="true"
      />
    );
  }

  const visibleShapes =
    settings.style === 'shapes'
      ? FLOATING_SHAPES.slice(0, DENSITY_COUNT[settings.density])
      : [];

  const visibleFlakes =
    settings.style === 'festive'
      ? SNOWFLAKES.slice(0, SNOW_DENSITY_COUNT[settings.density])
      : [];

  const foregroundFlakes =
    settings.style === 'festive' && settings.snowOverlay
      ? FOREGROUND_SNOWFLAKES.slice(0, FG_SNOW_COUNT[settings.density])
      : [];

  return (
    <>
      <div
        className="app-ambient-background no-print print:hidden"
        aria-hidden="true"
        data-style={settings.style}
        data-palette={settings.palette}
        data-intensity={settings.intensity}
        data-speed={settings.speed}
        data-paused={isPaused ? 'true' : 'false'}
      >
        <div className="app-ambient-stage">
          <span className="app-ambient-wash" />

          {settings.style === 'festive' ? (
            <>
              {settings.showFestiveDecor ? <FestiveDecorLayer /> : null}
              {visibleFlakes.map(renderSnowflake)}
            </>
          ) : null}

          {settings.style === 'shapes'
            ? visibleShapes.map((shape) => {
                const shapeStyle: CssVarStyle = {
                  left: shape.left,
                  top: shape.top,
                  width: `${shape.size}px`,
                  height: `${shape.size}px`,
                  '--shape-dur': `${shape.durationSec}s`,
                  '--shape-delay': `${shape.delaySec}s`,
                  '--shape-rot': `${shape.rotationDeg}deg`,
                };
                return (
                  <span
                    key={shape.id}
                    className={`app-ambient-shape app-ambient-shape-drift-${shape.track} app-ambient-shape-tone-${shape.tone} app-ambient-shape-kind-${shape.variant}`}
                    style={shapeStyle}
                  >
                    {renderShapeGraphic(shape.variant)}
                  </span>
                );
              })
            : null}

          {settings.style === 'aurora' ? (
            <>
              <span className="app-ambient-orb app-ambient-orb-one" />
              <span className="app-ambient-orb app-ambient-orb-two" />
              <span className="app-ambient-orb app-ambient-orb-three" />
            </>
          ) : null}

          {settings.style === 'waves' ? (
            <>
              <div className="app-ambient-wave-layer app-ambient-wave-top">
                <svg
                  viewBox="0 0 1440 220"
                  preserveAspectRatio="none"
                  className="app-ambient-wave-track app-ambient-wave-track-reverse"
                >
                  <path
                    d="M0,115 C120,45 240,45 360,115 C480,185 600,185 720,115 C840,45 960,45 1080,115 C1200,185 1320,185 1440,115 L1440,0 L0,0 Z"
                    fill="currentColor"
                  />
                </svg>
              </div>
              <div className="app-ambient-wave-layer app-ambient-wave-bottom">
                <svg
                  viewBox="0 0 1440 260"
                  preserveAspectRatio="none"
                  className="app-ambient-wave-track"
                >
                  <path
                    d="M0,125 C120,195 240,195 360,125 C480,55 600,55 720,125 C840,195 960,195 1080,125 C1200,55 1320,55 1440,125 L1440,260 L0,260 Z"
                    fill="currentColor"
                  />
                </svg>
              </div>
            </>
          ) : null}

          {settings.style === 'grid' ? (
            <>
              <span className="app-ambient-mesh" />
              <span className="app-ambient-sheen" />
            </>
          ) : null}
        </div>
      </div>

      {foregroundFlakes.length > 0 ? (
        <div
          className="app-ambient-snow-overlay no-print print:hidden"
          aria-hidden="true"
          data-palette={settings.palette}
          data-intensity={settings.intensity}
          data-speed={settings.speed}
          data-paused={isPaused ? 'true' : 'false'}
        >
          <div className="app-ambient-stage">
            {foregroundFlakes.map(renderSnowflake)}
          </div>
        </div>
      ) : null}
    </>
  );
}
