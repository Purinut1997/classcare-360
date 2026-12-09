import { useEffect, useState, useMemo, type CSSProperties } from 'react';
import { AppLogo } from '../brand/AppLogo';
import { CuteCareyAvatar, MascotAvatarType } from '../support/CuteCareyAvatar';
import { Sparkles, ShieldCheck, Cpu, Zap, CheckCircle2, X } from 'lucide-react';
import {
  DEFAULT_LOADER_THEME,
  USER_LOADER_THEME_OPTIONS,
  useActiveLoaderTheme,
  type UserSelectableLoaderTheme,
} from '../../lib/loaderThemePrefs';

export type LoaderTheme =
  | UserSelectableLoaderTheme
  | 'quantum'
  | 'aurora'
  | 'titanium'
  | 'magic';

export interface LoaderThemeOption {
  id: LoaderTheme;
  name: string;
  badge: string;
  tagline: string;
  icon: string;
}

export const LOADER_THEMES: LoaderThemeOption[] = USER_LOADER_THEME_OPTIONS.map((item) => ({
  id: item.id,
  name: item.label,
  badge: item.badge,
  tagline: item.description,
  icon: item.id === 'santa' ? 'S' : item.id === 'school' ? 'R' : item.id === 'paper-plane' ? 'P' : item.id === 'botanical' ? 'B' : 'L',
}));

interface NexusAuroraLoaderProps {
  message?: string;
  title: string;
  variant?: 'page' | 'panel';
  theme?: LoaderTheme;
  isPreview?: boolean;
  onDismissPreview?: () => void;
}

export const SYSTEM_LOADER_THEME: LoaderTheme = DEFAULT_LOADER_THEME;

const SANTA_LOADER_FLAKES = [
  { cx: 58, r: 2.3, dur: '6.8s', delay: '-1.2s' },
  { cx: 132, r: 1.8, dur: '8.1s', delay: '-4.5s' },
  { cx: 215, r: 2.5, dur: '7.2s', delay: '-2.6s' },
  { cx: 298, r: 1.9, dur: '8.6s', delay: '-5.8s' },
  { cx: 376, r: 2.4, dur: '6.9s', delay: '-0.9s' },
  { cx: 448, r: 1.8, dur: '7.9s', delay: '-3.4s' },
  { cx: 515, r: 2.2, dur: '8.3s', delay: '-2.1s' },
];

function SantaSleighScene({ percent }: { percent: number }) {
  const clamped = Math.min(100, Math.max(0, percent));
  const t = clamped / 100;
  // Glide across M 44 128 Q 250 58 430 88 from left sky toward snowy school
  const x = (1 - t) * (1 - t) * 44 + 2 * (1 - t) * t * 250 + t * t * 430;
  const y = (1 - t) * (1 - t) * 128 + 2 * (1 - t) * t * 58 + t * t * 88;
  const trailLen = 420;
  const trailOffset = Math.max(0, trailLen - t * trailLen);

  return (
    <div className="relative w-full overflow-hidden rounded-3xl border border-[#cfe0ec] bg-[#edf6fc] shadow-inner">
      <svg
        viewBox="0 0 560 218"
        className="block h-auto w-full"
        role="img"
        aria-label="ภาพประกอบซานต้าขี่เลื่อนกวางเรนเดียร์ผ่านหมู่บ้านหิมะ"
      >
        <defs>
          <linearGradient id="ccSantaSkyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d9ecfa" />
            <stop offset="58%" stopColor="#eff7fd" />
            <stop offset="100%" stopColor="#fdf8ec" />
          </linearGradient>
          <linearGradient id="ccSantaHillFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d1e5f4" />
            <stop offset="100%" stopColor="#bcd6eb" />
          </linearGradient>
          <linearGradient id="ccSantaHillNear" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#e5f1fa" />
          </linearGradient>
          <linearGradient id="ccSantaTrailGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.18" />
            <stop offset="65%" stopColor="#f59e0b" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#fde68a" stopOpacity="0.95" />
          </linearGradient>
        </defs>

        {/* Soft Winter Sky */}
        <rect width="560" height="218" fill="url(#ccSantaSkyGrad)" />

        {/* Winter Crescent Moon */}
        <circle cx="88" cy="44" r="22" fill="#fef3c7" opacity="0.6" />
        <circle cx="86" cy="44" r="14" fill="#fde68a" />
        <circle cx="92" cy="41" r="11.5" fill="#d9ecfa" />

        {/* Subtle Twinkling Stars */}
        <circle cx="164" cy="34" r="2.1" fill="#f59e0b" className="cc-loader-star-twinkle" style={{ '--star-delay': '0s' } as CSSProperties} />
        <circle cx="242" cy="28" r="1.7" fill="#38bdf8" className="cc-loader-star-twinkle" style={{ '--star-delay': '-0.9s' } as CSSProperties} />
        <circle cx="348" cy="38" r="2.2" fill="#f59e0b" className="cc-loader-star-twinkle" style={{ '--star-delay': '-1.6s' } as CSSProperties} />
        <circle cx="436" cy="26" r="1.6" fill="#0ea5e9" className="cc-loader-star-twinkle" style={{ '--star-delay': '-0.5s' } as CSSProperties} />

        {/* Soft Winter Clouds */}
        <g fill="#ffffff" opacity="0.78">
          <ellipse cx="145" cy="58" rx="34" ry="11" />
          <ellipse cx="165" cy="54" rx="22" ry="9" />
          <ellipse cx="388" cy="52" rx="38" ry="11" />
          <ellipse cx="410" cy="48" rx="24" ry="9" />
        </g>

        {/* Distant Snowy Hills */}
        <path d="M 0 164 Q 115 126 245 154 T 470 144 T 560 156 L 560 218 L 0 218 Z" fill="url(#ccSantaHillFar)" />

        {/* Pine Trees Silhouette */}
        <g fill="#7fa8c4" opacity="0.55">
          <polygon points="44,162 56,132 68,162" />
          <polygon points="62,164 76,128 90,164" />
          <polygon points="188,160 198,136 208,160" />
          <polygon points="312,158 325,126 338,158" />
        </g>

        {/* Foreground Snowy Ground */}
        <path d="M 0 176 Q 150 154 300 170 T 560 162 L 560 218 L 0 218 Z" fill="url(#ccSantaHillNear)" />

        {/* Cozy Snowy Schoolhouse on the Right */}
        <g transform="translate(454, 108)">
          {/* Building Body */}
          <rect x="8" y="24" width="76" height="44" rx="5" fill="#fffaf0" stroke="#cbd5e1" strokeWidth="1.5" />
          {/* Snow-capped Pitched Roof */}
          <polygon points="2,26 46,2 90,26" fill="#c83e4d" />
          <path d="M 2 26 Q 24 14 46 2 Q 68 14 90 26 Q 76 31 62 27 Q 46 31 30 27 Q 16 31 2 26 Z" fill="#ffffff" opacity="0.92" />
          {/* Warm Windows */}
          <rect x="17" y="34" width="14" height="14" rx="2.5" fill="#fde68a" stroke="#f59e0b" strokeWidth="1.2" />
          <rect x="61" y="34" width="14" height="14" rx="2.5" fill="#fde68a" stroke="#f59e0b" strokeWidth="1.2" />
          {/* Door */}
          <rect x="39" y="42" width="14" height="26" rx="3" fill="#2f7d5b" />
          <circle cx="50" cy="55" r="1.5" fill="#fde68a" />
          {/* Mini Evergreen Tree beside School */}
          <polygon points="-14,68 -4,44 6,68" fill="#2f7d5b" />
          <polygon points="-11,54 -4,38 3,54" fill="#3fa176" />
          <circle cx="-4" cy="36" r="2.2" fill="#f59e0b" />
        </g>

        {/* Golden Stardust Flight Trail */}
        <path
          d="M 44 128 Q 250 58 430 88"
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="2"
          strokeDasharray="4 6"
          opacity="0.55"
        />
        <path
          d="M 44 128 Q 250 58 430 88"
          fill="none"
          stroke="url(#ccSantaTrailGrad)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={trailLen}
          strokeDashoffset={trailOffset}
          style={{ transition: 'stroke-dashoffset 260ms ease-out' }}
        />

        {/* 7 Gentle Falling Snowflakes (CSS Transform Only) */}
        <g aria-hidden="true">
          {SANTA_LOADER_FLAKES.map((flake, idx) => (
            <circle
              key={idx}
              cx={flake.cx}
              cy={0}
              r={flake.r}
              fill="#ffffff"
              className="cc-loader-snow-fall"
              style={
                {
                  '--flake-dur': flake.dur,
                  '--flake-delay': flake.delay,
                } as CSSProperties
              }
            />
          ))}
        </g>

        {/* Santa & Reindeer Sleigh Gliding Left -> Right */}
        <g
          transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`}
          style={{ transition: 'transform 260ms ease-out' }}
        >
          <g transform="translate(-88, -32)" className="cc-loader-sleigh-bob">
            {/* Sparkle dots behind sleigh */}
            <circle cx="-6" cy="24" r="2.4" fill="#fbbf24" opacity="0.85" />
            <circle cx="-14" cy="29" r="1.7" fill="#fde68a" opacity="0.7" />
            <circle cx="-22" cy="25" r="1.2" fill="#f59e0b" opacity="0.6" />

            {/* Golden Reins */}
            <path d="M 52 24 Q 72 28 92 22" fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeLinecap="round" />

            {/* Golden Sleigh Runner */}
            <path
              d="M 4 36 L 44 36 Q 53 36 55 29"
              fill="none"
              stroke="#d97706"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <line x1="14" y1="36" x2="14" y2="30" stroke="#d97706" strokeWidth="2.2" />
            <line x1="36" y1="36" x2="36" y2="30" stroke="#d97706" strokeWidth="2.2" />

            {/* Gift Sack & Box inside Sleigh */}
            <ellipse cx="16" cy="18" rx="9" ry="8" fill="#b45309" />
            <rect x="21" y="13" width="9" height="9" rx="1.5" fill="#2f7d5b" />
            <line x1="25.5" y1="13" x2="25.5" y2="22" stroke="#fde68a" strokeWidth="1.5" />

            {/* Red Sleigh Body */}
            <path
              d="M 6 19 L 12 31 L 46 31 Q 52 24 48 16 Q 42 22 32 22 L 16 22 Z"
              fill="#dc2626"
              stroke="#991b1b"
              strokeWidth="1.2"
            />
            <path d="M 10 25 L 47 25" stroke="#fbbf24" strokeWidth="1.5" opacity="0.9" />

            {/* Santa */}
            <circle cx="34" cy="15" r="6.5" fill="#dc2626" />
            <circle cx="35" cy="9" r="5" fill="#fde2c8" />
            {/* Santa White Beard */}
            <path d="M 31 11 Q 36 17 40 11 Q 37 14 31 11 Z" fill="#ffffff" />
            {/* Santa Hat */}
            <path d="M 29.5 7 Q 35 0 41 7 Z" fill="#dc2626" />
            <rect x="29" y="6.5" width="12.5" height="2.4" rx="1.2" fill="#ffffff" />
            <circle cx="28.5" cy="3.5" r="2.2" fill="#ffffff" />
            {/* Waving Arm */}
            <path d="M 38 14 L 46 9" stroke="#dc2626" strokeWidth="2.8" strokeLinecap="round" />
            <circle cx="46.5" cy="8.5" r="2" fill="#ffffff" />

            {/* Reindeer (Rudolph) */}
            <g transform="translate(76, 8)">
              {/* Legs */}
              <line x1="8" y1="19" x2="3" y2="27" stroke="#92400e" strokeWidth="2.4" strokeLinecap="round" />
              <line x1="13" y1="19" x2="10" y2="27" stroke="#b45309" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="25" y1="19" x2="31" y2="26" stroke="#92400e" strokeWidth="2.4" strokeLinecap="round" />
              <line x1="28" y1="18" x2="35" y2="23" stroke="#b45309" strokeWidth="2.2" strokeLinecap="round" />
              {/* Fluffy Tail */}
              <circle cx="5" cy="14" r="2.4" fill="#fef3c7" />
              {/* Reindeer Body & Neck */}
              <ellipse cx="18" cy="16" rx="11.5" ry="6.2" fill="#b45309" />
              <path d="M 24 14 L 31 6 L 35 8 L 28 17 Z" fill="#b45309" />
              {/* Red Harness & Gold Bell */}
              <path d="M 22 11 Q 24 16 21 21" fill="none" stroke="#dc2626" strokeWidth="2.2" />
              <circle cx="25" cy="14" r="2" fill="#fbbf24" />
              {/* Head */}
              <ellipse cx="34.5" cy="7.5" rx="5.5" ry="4" fill="#b45309" />
              {/* Eye */}
              <circle cx="35.2" cy="6.6" r="1" fill="#1e293b" />
              {/* Antlers */}
              <path d="M 31 4 L 28 -3 M 29 0 L 25 -1 M 34 3.5 L 36 -3 M 35 -0.5 L 38 -1" stroke="#78350f" strokeWidth="1.5" strokeLinecap="round" />
              {/* Glowing Rudolph Red Nose */}
              <circle cx="40.2" cy="7.8" r="3.4" fill="#fecaca" opacity="0.65" />
              <circle cx="40.2" cy="7.8" r="2.1" fill="#ef4444" />
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}

function PaperPlaneScene({ percent }: { percent: number }) {
  const clamped = Math.min(100, Math.max(0, percent));
  const t = clamped / 100;
  // Quadratic Bezier M 48 134 Q 280 28 512 96
  const x = (1 - t) * (1 - t) * 48 + 2 * (1 - t) * t * 280 + t * t * 512;
  const y = (1 - t) * (1 - t) * 134 + 2 * (1 - t) * t * 28 + t * t * 96;
  const dx = 2 * (1 - t) * (280 - 48) + 2 * t * (512 - 280);
  const dy = 2 * (1 - t) * (28 - 134) + 2 * t * (96 - 28);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const pathLen = 485;
  const dashOffset = Math.max(0, pathLen - t * pathLen);

  return (
    <div className="relative w-full overflow-hidden rounded-3xl border border-[#cce4dd] bg-[#eef8f5] shadow-inner">
      <svg
        viewBox="0 0 560 184"
        className="block h-auto w-full"
        role="img"
        aria-label="ภาพประกอบเครื่องบินกระดาษกำลังร่อน"
      >
        <defs>
          <linearGradient id="ccPlaneSkyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#dff4ef" />
            <stop offset="100%" stopColor="#f9fcfa" />
          </linearGradient>
        </defs>
        <rect width="560" height="184" fill="url(#ccPlaneSkyGrad)" />

        {/* Calm Clouds */}
        <g fill="#ffffff" opacity="0.88">
          <ellipse cx="118" cy="52" rx="34" ry="12" />
          <ellipse cx="140" cy="48" rx="22" ry="9" />
          <ellipse cx="412" cy="46" rx="38" ry="13" />
          <ellipse cx="436" cy="42" rx="22" ry="9" />
        </g>

        {/* Soft Rolling Meadow */}
        <path d="M 0 156 Q 180 132 360 150 T 560 144 L 560 184 L 0 184 Z" fill="#d9efe6" />

        {/* Dashed & Active Flight Path */}
        <path
          d="M 48 134 Q 280 28 512 96"
          fill="none"
          stroke="#99c9b8"
          strokeWidth="2.5"
          strokeDasharray="6 6"
        />
        <path
          d="M 48 134 Q 280 28 512 96"
          fill="none"
          stroke="#2f7d5b"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeDasharray={pathLen}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 260ms ease-out' }}
        />

        {/* Paper Plane */}
        <g
          transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${angle.toFixed(1)})`}
          style={{ transition: 'transform 260ms ease-out' }}
        >
          <polygon points="-18,-8 20,0 -18,10 -11,1" fill="#ffffff" stroke="#1f5c42" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="-11,1 20,0 -18,10" fill="#a7e3cb" />
          <line x1="-11" y1="1" x2="20" y2="0" stroke="#1f5c42" strokeWidth="1.2" />
        </g>
      </svg>
    </div>
  );
}

function SchoolRunningScene({ percent }: { percent: number }) {
  const clamped = Math.min(100, Math.max(0, percent));
  // Smoothly move the cute student + buddy from left meadow path toward the school gate
  const runnerX = 56 + (clamped / 100) * 238;

  return (
    <div className="relative w-full overflow-hidden rounded-3xl border border-[#d6e5da] bg-[#eef7f1] shadow-inner">
      <svg
        viewBox="0 0 560 218"
        className="block h-auto w-full"
        role="img"
        aria-label="ภาพประกอบนักเรียนน้อยวิ่งไปโรงเรียน"
      >
        <defs>
          <linearGradient id="ccSkyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d9f0e3" />
            <stop offset="62%" stopColor="#f0f8f2" />
            <stop offset="100%" stopColor="#fdf8eb" />
          </linearGradient>
          <linearGradient id="ccHillFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#cbe5d5" />
            <stop offset="100%" stopColor="#b5d8c4" />
          </linearGradient>
          <linearGradient id="ccHillNear" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#9ed0b4" />
            <stop offset="100%" stopColor="#7eb998" />
          </linearGradient>
          <linearGradient id="ccPathGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f7efde" />
            <stop offset="100%" stopColor="#eadec5" />
          </linearGradient>
          <linearGradient id="ccRoofGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#358c67" />
            <stop offset="100%" stopColor="#1f5c42" />
          </linearGradient>
          <linearGradient id="ccSunHalo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fde68a" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#fef3c7" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Warm Morning Sky */}
        <rect x="0" y="0" width="560" height="218" fill="url(#ccSkyGrad)" />

        {/* Soft Sun Halo + Gentle Rotating Sun */}
        <circle cx="82" cy="48" r="42" fill="url(#ccSunHalo)" />
        <g className="cc-loader-sun">
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <rect
              key={deg}
              x="80"
              y="22"
              width="4"
              height="9"
              rx="2"
              fill="#f3b749"
              opacity="0.85"
              transform={`rotate(${deg} 82 48)`}
            />
          ))}
        </g>
        <circle cx="82" cy="48" r="15" fill="#f7c456" />
        <circle cx="77" cy="44" r="4" fill="#fff5cc" opacity="0.7" />

        {/* Drifting Fluffy Clouds */}
        <g className="cc-loader-cloud-a" opacity="0.92">
          <path
            d="M168 54h46a10 10 0 0 0 0-20 14 14 0 0 0-26-5 11 11 0 0 0-20 7 9 9 0 0 0 0 18Z"
            fill="#ffffff"
          />
        </g>
        <g className="cc-loader-cloud-b" opacity="0.85">
          <path
            d="M276 42h38a8 8 0 0 0 0-16 11 11 0 0 0-21-4 9 9 0 0 0-17 6 7 7 0 0 0 0 14Z"
            fill="#ffffff"
          />
        </g>

        {/* Distant Rolling Sage Hills */}
        <path
          d="M0 154 Q95 116 215 144 T430 138 T560 148 L560 176 L0 176 Z"
          fill="url(#ccHillFar)"
        />
        <path
          d="M0 162 Q130 134 270 156 T560 154 L560 178 L0 178 Z"
          fill="url(#ccHillNear)"
          opacity="0.72"
        />

        {/* Neat White School Picket Fence (Left to Flagpole) */}
        <g stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" opacity="0.9">
          <line x1="8" y1="154" x2="322" y2="154" />
          <line x1="8" y1="162" x2="322" y2="162" />
          {[22, 46, 70, 94, 118, 142, 166, 190, 214, 238, 262, 286, 310].map((fx) => (
            <line key={fx} x1={fx} y1="147" x2={fx} y2="168" strokeWidth="3.5" />
          ))}
        </g>

        {/* Left Park Tree */}
        <g>
          <rect x="28" y="138" width="8" height="30" rx="3" fill="#8b6546" />
          <circle cx="32" cy="126" r="20" fill="#3a8f6a" />
          <circle cx="20" cy="134" r="13" fill="#52a881" />
          <circle cx="44" cy="133" r="13" fill="#2f7d5b" />
          <circle cx="26" cy="120" r="2.5" fill="#fde68a" />
          <circle cx="38" cy="127" r="2" fill="#fbcfe8" />
        </g>

        {/* Small Mid-Path Bush with Tiny Flowers */}
        <g>
          <circle cx="152" cy="166" r="10" fill="#4aa07a" />
          <circle cx="164" cy="164" r="12" fill="#358863" />
          <circle cx="176" cy="167" r="9" fill="#58b089" />
          <circle cx="158" cy="162" r="2" fill="#fde68a" />
          <circle cx="169" cy="160" r="2" fill="#fda4af" />
        </g>

        {/* School Flagpole with Waving Emerald & Gold Flag */}
        <g>
          <rect x="330" y="76" width="3.5" height="92" rx="1.75" fill="#d9e4dd" />
          <circle cx="331.75" cy="75" r="3.5" fill="#d98b26" />
          <rect x="323" y="162" width="17.5" height="6" rx="2" fill="#cbd8cf" />
          <g className="cc-loader-flag">
            <path d="M333.5 80 L361 86 L333.5 93 Z" fill="#2f7d5b" />
            <path d="M333.5 85 L354 86.5 L333.5 88.5 Z" fill="#f5c04f" />
          </g>
        </g>

        {/* Cozy School Building (Right Destination) */}
        <g>
          {/* Building Main Walls */}
          <rect x="364" y="106" width="154" height="62" rx="6" fill="#fffdf7" stroke="#d5e2d8" strokeWidth="1.5" />
          {/* Roof */}
          <path d="M356 108 L441 64 L526 108 Z" fill="url(#ccRoofGrad)" />
          <path d="M356 108 L441 64 L526 108" fill="none" stroke="#d98b26" strokeWidth="3" strokeLinejoin="round" />

          {/* Center Gable + Cute School Clock */}
          <path d="M412 108 L441 74 L470 108 Z" fill="#fffaf0" stroke="#2f7d5b" strokeWidth="2" />
          <circle cx="441" cy="94" r="10.5" fill="#ffffff" stroke="#2f7d5b" strokeWidth="2" />
          <line x1="441" y1="94" x2="441" y2="88" stroke="#1c342b" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="441" y1="94" x2="446" y2="96.5" stroke="#d98b26" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="441" cy="94" r="1.4" fill="#1c342b" />

          {/* School Name Plaque */}
          <rect x="415" y="114" width="52" height="14" rx="4" fill="#1c342b" />
          <text
            x="441"
            y="124"
            textAnchor="middle"
            fontSize="7.5"
            fontWeight="700"
            fill="#fef3c7"
            fontFamily="sans-serif"
          >
            โรงเรียน
          </text>

          {/* Arched Entrance Door */}
          <path d="M427 168 V142 a14 14 0 0 1 28 0 V168 Z" fill="#d98b26" />
          <path d="M430 168 V143 a11 11 0 0 1 22 0 V168 Z" fill="#c0771a" />
          <line x1="441" y1="133" x2="441" y2="168" stroke="#f6d59c" strokeWidth="1.2" />
          <circle cx="437.5" cy="152" r="1.6" fill="#fef3c7" />
          <circle cx="444.5" cy="152" r="1.6" fill="#fef3c7" />
          {/* Entrance Step */}
          <rect x="421" y="166" width="40" height="5" rx="2" fill="#e5dcc8" />

          {/* Classroom Windows (Left & Right) */}
          {[376, 396, 466, 486].map((wx) => (
            <g key={wx}>
              <rect x={wx} y="122" width="15" height="20" rx="3" fill="#d9f1e5" stroke="#2f7d5b" strokeWidth="1.5" />
              <line x1={wx + 7.5} y1="122" x2={wx + 7.5} y2="142" stroke="#ffffff" strokeWidth="1.2" />
              <line x1={wx} y1="132" x2={wx + 15} y2="132" stroke="#ffffff" strokeWidth="1.2" />
              <rect x={wx - 1.5} y="142" width="18" height="2.6" rx="1" fill="#d98b26" opacity="0.85" />
            </g>
          ))}
        </g>

        {/* Right Side Cozy Tree */}
        <g>
          <rect x="530" y="140" width="8" height="28" rx="3" fill="#8b6546" />
          <circle cx="534" cy="127" r="19" fill="#2f7d5b" />
          <circle cx="523" cy="136" r="12" fill="#46a078" />
          <circle cx="545" cy="135" r="12" fill="#3a8f6a" />
          <circle cx="536" cy="121" r="2.2" fill="#fde68a" />
        </g>

        {/* Meadow Strip + Warm School Walkway */}
        <rect x="0" y="166" width="560" height="12" fill="#7ec29d" />
        <rect x="0" y="176" width="560" height="28" fill="url(#ccPathGrad)" />
        <line x1="0" y1="176" x2="560" y2="176" stroke="#d8cbb0" strokeWidth="1.5" />
        <line x1="0" y1="204" x2="560" y2="204" stroke="#d8cbb0" strokeWidth="1.5" />

        {/* Subtle Stepping Stone Dots on Walkway */}
        {[35, 88, 146, 206, 268, 326, 392, 464, 518].map((px, idx) => (
          <ellipse
            key={px}
            cx={px}
            cy={idx % 2 === 0 ? 189 : 194}
            rx="8"
            ry="2.2"
            fill="#dfd1b4"
            opacity="0.7"
          />
        ))}

        {/* Foreground Soft Meadow Edge + Little Wildflowers */}
        <rect x="0" y="204" width="560" height="14" fill="#8bc9a7" />
        {[64, 184, 296, 412, 504].map((fx, idx) => (
          <g key={fx}>
            <circle cx={fx} cy="211" r="2.5" fill={idx % 2 === 0 ? '#fef08a' : '#ffffff'} />
            <circle cx={fx} cy="211" r="1" fill="#d98b26" />
          </g>
        ))}

        {/* ============================================================
            RUNNING CHARACTER GROUP (Progresses smoothly toward school!)
            ============================================================ */}
        <g
          style={{
            transform: `translateX(${runnerX}px)`,
            transition: 'transform 320ms linear',
          }}
        >
          {/* ---- Cute Little Shiba Buddy Trotting Right Behind ---- */}
          <g transform="translate(-44, 188)">
            <ellipse cx="0" cy="4" rx="11" ry="3" fill="#1c342b" className="cc-loader-runner-shadow" />
            <g className="cc-loader-buddy">
              {/* Curled Wagging Tail */}
              <path
                d="M-11 -9 Q-18 -14 -14 -19 Q-9 -20 -9 -14"
                fill="#eba749"
                stroke="#c98021"
                strokeWidth="1"
                className="cc-loader-tail"
              />
              {/* Little Paws */}
              <rect x="-8" y="-4" width="4" height="7" rx="2" fill="#fff7ea" className="cc-loader-leg-b" />
              <rect x="4" y="-4" width="4" height="7" rx="2" fill="#fff7ea" className="cc-loader-leg-a" />
              {/* Plump Body */}
              <ellipse cx="-1" cy="-9" rx="11" ry="7.5" fill="#f0b054" />
              <ellipse cx="1" cy="-7" rx="8" ry="4.5" fill="#fff7ea" />
              {/* Cute Head */}
              <circle cx="9" cy="-16" r="8.5" fill="#f0b054" />
              {/* Pointy Ears */}
              <path d="M3 -22 L5 -29 L9 -23 Z" fill="#e59a32" />
              <path d="M10 -23 L14 -29 L16 -22 Z" fill="#e59a32" />
              <path d="M4.5 -23 L5.6 -26.8 L7.8 -23.5 Z" fill="#fde6c4" />
              <path d="M11.3 -23.5 L13.5 -26.8 L14.8 -23 Z" fill="#fde6c4" />
              {/* Cream Cheeks + Face */}
              <ellipse cx="11" cy="-13.5" rx="6" ry="4.2" fill="#fff7ea" />
              <circle cx="7.5" cy="-17" r="1.4" fill="#2d201a" />
              <circle cx="13.2" cy="-17" r="1.4" fill="#2d201a" />
              <circle cx="7.9" cy="-17.4" r="0.45" fill="#ffffff" />
              <circle cx="13.6" cy="-17.4" r="0.45" fill="#ffffff" />
              {/* Nose + Happy Smile + Blush */}
              <ellipse cx="11" cy="-15.2" rx="1.4" ry="1" fill="#2d201a" />
              <path d="M9.6 -13.6 Q11 -12.2 12.6 -13.6" fill="none" stroke="#2d201a" strokeWidth="1" strokeLinecap="round" />
              <ellipse cx="6.2" cy="-14.8" rx="1.6" ry="0.9" fill="#fca5a5" opacity="0.7" />
              <ellipse cx="15" cy="-14.8" rx="1.6" ry="0.9" fill="#fca5a5" opacity="0.7" />
              {/* Cute Green Collar */}
              <path d="M3 -11 Q7 -8.5 11 -10.5" fill="none" stroke="#2f7d5b" strokeWidth="2.2" strokeLinecap="round" />
            </g>
          </g>

          {/* ---- Cute Chibi Thai Student Running Joyfully ---- */}
          <g transform="translate(0, 190)">
            {/* Running Dust Puffs Behind Shoes */}
            <circle cx="-18" cy="0" r="4.5" fill="#ffffff" opacity="0.7" className="cc-loader-dust-1" />
            <circle cx="-14" cy="2" r="3.2" fill="#f3ebd8" opacity="0.75" className="cc-loader-dust-2" />

            {/* Dynamic Ground Shadow */}
            <ellipse cx="0" cy="5" rx="15" ry="3.8" fill="#1c342b" className="cc-loader-runner-shadow" />

            <g className="cc-loader-runner-body">
              {/* Back Arm */}
              <g className="cc-loader-arm-b">
                <rect x="2" y="-33" width="6.5" height="15" rx="3.2" fill="#ffe1c6" />
                <rect x="1.5" y="-34" width="7.5" height="7" rx="3" fill="#ffffff" stroke="#d4e0d9" strokeWidth="1" />
              </g>

              {/* Back Leg */}
              <g className="cc-loader-leg-b">
                <rect x="-4" y="-17" width="6.5" height="14" rx="3" fill="#ffe1c6" />
                <rect x="-4" y="-9" width="6.5" height="6" rx="1.5" fill="#ffffff" />
                {/* Cute Sneaker */}
                <path d="M-5 -4 H5.5 a3 3 0 0 1 3 3 V1 H-5 Z" fill="#1c342b" />
                <rect x="-5" y="0" width="13.5" height="1.8" rx="0.9" fill="#ffffff" />
              </g>

              {/* Cute Amber School Backpack */}
              <rect x="-17" y="-38" width="12.5" height="18" rx="4.5" fill="#e59a32" stroke="#b97214" strokeWidth="1.2" />
              <path d="M-17 -33 H-4.5 V-28.5 a3 3 0 0 1-3 3 H-14 a3 3 0 0 1-3-3 Z" fill="#f3b651" />
              <rect x="-12.5" y="-29" width="3.5" height="3.5" rx="1" fill="#fffbeb" />

              {/* Torso: Crisp White Thai School Shirt & Navy Shorts */}
              <rect x="-8.5" y="-36" width="17.5" height="17" rx="5" fill="#ffffff" stroke="#cfdcd5" strokeWidth="1.2" />
              {/* School Collar + Emerald Tie/Bow */}
              <path d="M-3 -35 L1 -30 L5 -35" fill="none" stroke="#2f7d5b" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="1" cy="-29.5" r="2" fill="#2f7d5b" />
              {/* Shorts */}
              <rect x="-8.5" y="-21.5" width="17.5" height="9" rx="3" fill="#1e3a52" />

              {/* Front Leg */}
              <g className="cc-loader-leg-a">
                <rect x="-1" y="-16.5" width="6.5" height="14" rx="3" fill="#ffe1c6" />
                <rect x="-1" y="-8.5" width="6.5" height="6" rx="1.5" fill="#ffffff" />
                {/* Cute Sneaker */}
                <path d="M-2 -3.5 H8.5 a3 3 0 0 1 3 3 V1.5 H-2 Z" fill="#2f7d5b" />
                <rect x="-2" y="0.5" width="13.5" height="1.8" rx="0.9" fill="#ffffff" />
              </g>

              {/* Front Arm */}
              <g className="cc-loader-arm-a">
                <rect x="-6" y="-33" width="6.5" height="15" rx="3.2" fill="#ffe1c6" />
                <rect x="-6.5" y="-34" width="7.5" height="7" rx="3" fill="#ffffff" stroke="#d4e0d9" strokeWidth="1" />
              </g>

              {/* Cute Chibi Head */}
              <g>
                {/* Bouncy Ponytail / Hair Tuft */}
                <path
                  d="M-13 -54 Q-25 -59 -22 -47 Q-17 -45 -13 -49 Z"
                  fill="#3b2820"
                  className="cc-loader-hair"
                />
                {/* Little Hair Ribbon */}
                <circle cx="-13.5" cy="-52" r="2.6" fill="#d98b26" />

                {/* Head Shape */}
                <circle cx="1" cy="-52" r="17.5" fill="#ffe1c6" stroke="#f0c7a4" strokeWidth="1" />

                {/* Cute Hair Cap & Soft Bangs */}
                <path
                  d="M-16.5 -52 C-16.5 -65 -7 -71 2 -70 C12 -70 18.5 -63 18.5 -52 C15 -56 12 -59 7 -58 C4 -61 -2 -60 -5 -57 C-10 -59 -13.5 -56 -16.5 -52 Z"
                  fill="#3b2820"
                />
                {/* Hair Shine Highlight */}
                <path d="M-6 -64 Q1 -66.5 7 -63.5" fill="none" stroke="#6b4c3e" strokeWidth="2" strokeLinecap="round" opacity="0.65" />

                {/* Sparkling Happy Eyes */}
                <ellipse cx="-3.5" cy="-50.5" rx="2.3" ry="2.8" fill="#2b1e19" />
                <ellipse cx="7.5" cy="-50.5" rx="2.3" ry="2.8" fill="#2b1e19" />
                <circle cx="-2.7" cy="-51.5" r="0.9" fill="#ffffff" />
                <circle cx="8.3" cy="-51.5" r="0.9" fill="#ffffff" />

                {/* Rosy Cheeks */}
                <ellipse cx="-8.2" cy="-46.8" rx="3.1" ry="1.8" fill="#fda4af" opacity="0.65" />
                <ellipse cx="11.5" cy="-46.8" rx="3.1" ry="1.8" fill="#fda4af" opacity="0.65" />

                {/* Cheerful Smile */}
                <path
                  d="M-0.5 -46.2 Q2.2 -43 5.2 -46.2"
                  fill="none"
                  stroke="#5b3429"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </g>
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}

export function NexusAuroraVisual({
  message,
  title,
  theme: explicitTheme,
  isPreview = false,
}: Omit<NexusAuroraLoaderProps, 'variant' | 'onDismissPreview'>) {
  const activePreferredTheme = useActiveLoaderTheme();
  const currentTheme: LoaderTheme = explicitTheme || activePreferredTheme || SYSTEM_LOADER_THEME;

  const [mascotType] = useState<MascotAvatarType>(() => {
    try {
      const saved = window.localStorage.getItem('classcare_ai_mascot_avatar') as MascotAvatarType;
      if (saved && ['bear', 'cat', 'bunny', 'girl', 'shiba'].includes(saved)) {
        return saved;
      }
    } catch {}
    return 'bear';
  });

  const [percent, setPercent] = useState(isPreview ? 8 : 22);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    setPercent(isPreview ? 8 : 22);
    setStepIndex(0);
  }, [isPreview, currentTheme]);

  // Smooth continuous progression animation (runs 8->100 over ~2.6s in preview mode)
  useEffect(() => {
    const intervalMs = isPreview ? 150 : 280;
    const timer = setInterval(() => {
      setPercent((prev) => {
        if (isPreview) {
          const next = Math.min(100, prev + 6);
          if (next > 72) setStepIndex(2);
          else if (next > 38) setStepIndex(1);
          return next;
        }
        if (prev >= 96) return 96;
        const jump = Math.floor(Math.random() * 6) + 3;
        const next = Math.min(96, prev + jump);
        if (next > 72) setStepIndex(2);
        else if (next > 38) setStepIndex(1);
        return next;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isPreview, currentTheme]);

  const statusHint = useMemo(() => {
    if (percent < 38) return 'กำลังตรวจสอบสิทธิ์และเปิดประตูโรงเรียน...';
    if (percent < 72) return 'กำลังจัดเตรียมห้องเรียนและรายชื่อนักเรียน...';
    if (percent < 95) return 'กำลังจัดโต๊ะและข้อมูลประจำวันให้พร้อมใช้...';
    return 'พร้อมเข้าห้องเรียนแล้ว กำลังเปิดหน้าจอ...';
  }, [percent]);

  const botanicalRadius = 46;
  const botanicalCircumference = 2 * Math.PI * botanicalRadius;
  const botanicalOffset = botanicalCircumference - (Math.min(100, Math.max(0, percent)) / 100) * botanicalCircumference;

  return (
    <div className="relative flex flex-col items-center justify-center p-4 w-full max-w-xl mx-auto select-none">
      {/* ========================================================
          THEME 0 (DEFAULT): SANTA SLEIGH EXPRESS (ซานต้าขี่เลื่อนกวางเรนเดียร์)
          ======================================================== */}
      {currentTheme === 'santa' && (
        <div className="relative w-full overflow-hidden rounded-[2rem] border border-[#cfe0ec] bg-white p-5 sm:p-7 text-center shadow-[0_22px_54px_rgba(30,58,84,0.10)]">
          {/* Top Brand Row */}
          <div className="relative z-10 mb-4 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#d6e4da] bg-[#edf7f1] px-3 py-1">
              <AppLogo className="h-5 w-5 rounded-md object-contain" />
              <span className="font-display text-xs font-extrabold tracking-tight text-[#1c342b]">
                ClassCare 360
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[#f5d0d4] bg-[#fff5f6] px-2.5 py-1 text-[11px] font-bold text-[#9f1239]">
                ธีมปลายปี
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cfe0ec] bg-[#eef7fc] px-3 py-1 text-xs font-black font-mono text-[#1e40af]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#dc2626]" />
                {percent}%
              </span>
            </div>
          </div>

          {/* Santa & Reindeer Sleigh Scene (Zero blur, pure SVG + transform) */}
          <div className="relative z-10">
            <SantaSleighScene percent={percent} />
          </div>

          {/* Title & Friendly Subtitle */}
          <div className="relative z-10 mt-5">
            <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#1c342b]">
              {title}
            </h2>
            <p className="mt-1 text-xs sm:text-[13px] font-semibold text-[#52655a]">
              {message || statusHint}
            </p>
          </div>

          {/* Festive Progress Bar */}
          <div className="relative z-10 mt-4">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#e8f1f8] p-0.5 ring-1 ring-[#d4e3ee]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2f7d5b] via-[#d97706] to-[#dc2626] transition-all duration-300 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>

          {/* Clean 3-Step Status Pills */}
          <div className="relative z-10 mt-4 flex flex-wrap items-center justify-center gap-2">
            {[
              { label: 'ตรวจสอบสิทธิ์', step: 0 },
              { label: 'เตรียมห้องเรียน', step: 1 },
              { label: 'พร้อมใช้งาน', step: 2 },
            ].map((item) => {
              const isCompleted = stepIndex > item.step;
              const isActive = stepIndex === item.step;
              return (
                <div
                  key={item.step}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition-colors duration-300 ${
                    isActive
                      ? 'border-[#9ad0b4] bg-[#e6f4ec] font-extrabold text-[#1c573d]'
                      : isCompleted
                        ? 'border-[#cfe5d8] bg-[#f4faf6] font-bold text-[#2f7d5b]'
                        : 'border-[#e4ebe6] bg-[#f8faf8] font-medium text-[#7b8d82]'
                  }`}
                >
                  {isCompleted ? (
                    <CheckCircle2 size={12} className="shrink-0 text-[#2f7d5b]" />
                  ) : (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isActive ? 'bg-[#2f7d5b]' : 'bg-[#bfd0c5]'
                      }`}
                    />
                  )}
                  <span>{item.label}</span>
                </div>
              );
            })}
          </div>

          {/* Warm Trust Footer */}
          <div className="relative z-10 mt-4 flex items-center justify-center gap-2 text-[11px] font-semibold text-[#6c7e73]">
            <ShieldCheck size={13} className="text-[#2f7d5b]" aria-hidden="true" />
            <span>ซานต้ากำลังนำส่งข้อมูลห้องเรียน · ClassCare 360</span>
          </div>
        </div>
      )}

      {/* ========================================================
          THEME 1: MORNING SCHOOL RUN (นักเรียนวิ่งไปโรงเรียน)
          ======================================================== */}
      {currentTheme === 'school' && (
        <div className="relative w-full overflow-hidden rounded-[2rem] border border-[#d6e4da] bg-white p-5 sm:p-7 text-center shadow-[0_22px_54px_rgba(28,52,43,0.10)]">
          {/* Top Brand Row */}
          <div className="relative z-10 mb-4 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#cce0d3] bg-[#edf7f1] px-3 py-1">
              <AppLogo className="h-5 w-5 rounded-md object-contain" />
              <span className="font-display text-xs font-extrabold tracking-tight text-[#1c342b]">
                ClassCare 360
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-black font-mono text-[#92580e]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2f7d5b]" />
              {percent}%
            </span>
          </div>

          {/* Animated Illustrated School Yard Scene */}
          <div className="relative z-10">
            <SchoolRunningScene percent={percent} />
          </div>

          {/* Title & Friendly Subtitle */}
          <div className="relative z-10 mt-5">
            <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#1c342b]">
              {title}
            </h2>
            <p className="mt-1 text-xs sm:text-[13px] font-semibold text-[#52655a]">
              {message || statusHint}
            </p>
          </div>

          {/* Warm Sage-to-Amber Progress Bar */}
          <div className="relative z-10 mt-4">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#e6efe9] p-0.5 ring-1 ring-[#d4e3d9]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2f7d5b] via-[#46a078] to-[#d98b26] transition-all duration-300 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>

          {/* Clean 3-Step Status Pills */}
          <div className="relative z-10 mt-4 flex flex-wrap items-center justify-center gap-2">
            {[
              { label: 'ตรวจสอบสิทธิ์', step: 0 },
              { label: 'เตรียมห้องเรียน', step: 1 },
              { label: 'พร้อมใช้งาน', step: 2 },
            ].map((item) => {
              const isCompleted = stepIndex > item.step;
              const isActive = stepIndex === item.step;
              return (
                <div
                  key={item.step}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition-all duration-300 ${
                    isActive
                      ? 'border-[#9ad0b4] bg-[#e6f4ec] font-extrabold text-[#1c573d] shadow-2xs'
                      : isCompleted
                        ? 'border-[#cfe5d8] bg-[#f4faf6] font-bold text-[#2f7d5b]'
                        : 'border-[#e4ebe6] bg-[#f8faf8] font-medium text-[#7b8d82]'
                  }`}
                >
                  {isCompleted ? (
                    <CheckCircle2 size={12} className="shrink-0 text-[#2f7d5b]" />
                  ) : (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isActive ? 'bg-[#2f7d5b] animate-pulse' : 'bg-[#bfd0c5]'
                      }`}
                    />
                  )}
                  <span>{item.label}</span>
                </div>
              );
            })}
          </div>

          {/* Warm Trust Footer */}
          <div className="relative z-10 mt-4 flex items-center justify-center gap-2 text-[11px] font-semibold text-[#6c7e73]">
            <ShieldCheck size={13} className="text-[#2f7d5b]" aria-hidden="true" />
            <span>เชื่อมต่อระบบโรงเรียนอย่างปลอดภัย · ClassCare 360</span>
          </div>
        </div>
      )}
      {/* ========================================================
          THEME 1: QUANTUM HOLO-MATRIX (ล้ำยุค Cybernetic Quantum)
          ======================================================== */}
      {currentTheme === 'quantum' && (
        <div className="relative w-full rounded-[2.5rem] border border-cyan-500/30 bg-slate-950/80 p-8 sm:p-10 text-center shadow-[0_0_80px_rgba(6,182,212,0.25)] backdrop-blur-2xl overflow-hidden">
          {/* Cyber Grid Background */}
          <div
            className="absolute inset-0 opacity-[0.07] pointer-events-none"
            style={{
              backgroundImage: `linear-gradient(#06b6d4 1px, transparent 1px), linear-gradient(90deg, #06b6d4 1px, transparent 1px)`,
              backgroundSize: '24px 24px',
            }}
          />

          {/* Ambient Glows */}
          <div className="absolute -top-24 -left-24 h-56 w-56 rounded-full bg-cyan-500/20 blur-3xl pointer-events-none animate-pulse" />
          <div className="absolute -bottom-24 -right-24 h-56 w-56 rounded-full bg-indigo-600/25 blur-3xl pointer-events-none" />

          {/* Holographic Laser Scan Line */}
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-cyan-400 to-transparent opacity-75 blur-xs animate-[scan_3s_ease-in-out_infinite]" />

          {/* Central Reactor / Quantum Ring */}
          <div className="relative z-10 mx-auto grid h-32 w-32 place-items-center mb-6">
            {/* Outer Cyber Ring (Counter-clockwise) */}
            <div
              className="absolute inset-0 rounded-full border-2 border-dashed border-cyan-400/40 animate-[spin_12s_linear_infinite_reverse]"
              style={{ boxShadow: '0 0 25px rgba(6,182,212,0.35)' }}
            />

            {/* Inner High-Speed Ring (Clockwise) */}
            <div className="absolute inset-2.5 rounded-full border-2 border-t-cyan-300 border-r-indigo-400 border-b-transparent border-l-transparent animate-[spin_1.8s_cubic-bezier(0.4,0,0.2,1)_infinite]" />

            {/* Quantum Energy Nodes */}
            <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 h-3 w-3 rounded-full bg-cyan-300 shadow-[0_0_12px_#22d3ee] animate-ping" />
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 h-2.5 w-2.5 rounded-full bg-indigo-400 shadow-[0_0_10px_#818cf8]" />

            {/* Central 3D Levitation App Logo */}
            <div className="relative z-10 grid h-18 w-18 place-items-center rounded-2xl bg-gradient-to-br from-slate-900 via-slate-950 to-cyan-950 p-2 border border-cyan-400/50 shadow-2xl shadow-cyan-900/60">
              <AppLogo className="h-14 w-14 rounded-xl object-contain drop-shadow-[0_4px_12px_rgba(34,211,238,0.5)]" />
            </div>
          </div>

          {/* System Status Eyebrow */}
          <div className="relative z-10 inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-950/60 px-3.5 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-cyan-300 shadow-inner mb-3">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse shadow-[0_0_8px_#22d3ee]" />
            <span>QUANTUM PROTOCOL ACTIVE</span>
          </div>

          {/* Title & Message */}
          <h2 className="relative z-10 text-2xl sm:text-3xl font-black tracking-tight text-white drop-shadow">
            {title}
          </h2>
          <p className="relative z-10 mt-2 text-xs sm:text-sm font-medium text-cyan-100/70 max-w-md mx-auto leading-relaxed">
            {message || 'ระบบกำลังตรวจสอบความปลอดภัยและจัดเตรียมสภาพแวดล้อมการทำงาน'}
          </p>

          {/* Dynamic 3-Step Process */}
          <div className="relative z-10 mt-7 grid grid-cols-3 gap-2 text-[11px] font-bold">
            {[
              { label: 'ยืนยันสิทธิ์ระบบ', step: 0 },
              { label: 'เชื่อมต่อฐานข้อมูล', step: 1 },
              { label: 'จัดเตรียมพร้อมใช้', step: 2 },
            ].map((item) => {
              const active = stepIndex >= item.step;
              return (
                <div key={item.step} className="flex flex-col items-center gap-1.5">
                  <div
                    className={`h-2 w-full rounded-full transition-all duration-500 ${
                      active
                        ? 'bg-gradient-to-r from-cyan-400 to-indigo-500 shadow-[0_0_12px_rgba(6,182,212,0.8)]'
                        : 'bg-slate-800/80'
                    }`}
                  />
                  <span
                    className={`text-[10px] sm:text-[11px] transition-colors ${
                      active ? 'text-cyan-300 font-black' : 'text-slate-500'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* High-Tech Progress & Live Telemetry */}
          <div className="relative z-10 mt-6 pt-5 border-t border-cyan-500/20 flex flex-wrap items-center justify-between text-[11px] text-cyan-400/80 font-mono">
            <div className="flex items-center gap-2">
              <ShieldCheck size={14} className="text-cyan-400" />
              <span>TLS 1.3 • AES-256 GCM</span>
            </div>
            <div className="flex items-center gap-2 font-black text-white">
              <Cpu size={14} className="text-indigo-400 animate-spin" />
              <span>{percent}% SYNCHRONIZED</span>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          THEME 2: AURORA CIRCULAR ORB PRO (ทรงกลมเรืองแสง พรีเมียมมินิมอล)
          ======================================================== */}
      {currentTheme === 'aurora' && (
        <div className="relative flex flex-col items-center justify-center">
          {/* Main Circular Portal / Orb */}
          <div className="relative flex h-80 w-80 sm:h-96 sm:w-96 flex-col items-center justify-center rounded-full border border-white/10 bg-slate-950/90 p-6 sm:p-8 text-center shadow-[0_0_100px_rgba(14,165,233,0.18),inset_0_0_40px_rgba(255,255,255,0.03)] backdrop-blur-md">
            {/* Outer Rotating Dashed Planetary Ring (GPU Accelerated) */}
            <div className="absolute -inset-4 sm:-inset-5 rounded-full border border-dashed border-teal-400/20 animate-[spin_35s_linear_infinite] transform-gpu pointer-events-none" />

            {/* Outer Subtle Orbit Ring (GPU Accelerated) */}
            <div className="absolute -inset-2 rounded-full border border-cyan-400/15 animate-[spin_20s_linear_infinite_reverse] transform-gpu pointer-events-none" />

            {/* Ambient Radial Core Glow - Zero Filter Overhead */}
            <div
              className="absolute inset-4 rounded-full pointer-events-none opacity-60"
              style={{
                background:
                  'radial-gradient(circle, rgba(45, 212, 191, 0.18) 0%, rgba(56, 189, 248, 0.08) 50%, transparent 75%)',
              }}
            />

            {/* SVG Radial Progress Ring (0% -> 100% Sweep) */}
            <svg
              className="absolute inset-0 h-full w-full -rotate-90 pointer-events-none transform-gpu"
              viewBox="0 0 100 100"
            >
              <defs>
                <linearGradient id="auroraCircleGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#2dd4bf" />
                  <stop offset="50%" stopColor="#38bdf8" />
                  <stop offset="100%" stopColor="#818cf8" />
                </linearGradient>
              </defs>
              {/* Background Track */}
              <circle
                cx="50"
                cy="50"
                r="47.5"
                fill="none"
                stroke="rgba(255, 255, 255, 0.08)"
                strokeWidth="2.5"
              />
              {/* Glow Underlayer (Zero GPU Filter Overhead) */}
              <circle
                cx="50"
                cy="50"
                r="47.5"
                fill="none"
                stroke="#2dd4bf"
                strokeWidth="5"
                strokeOpacity="0.25"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 47.5}
                strokeDashoffset={2 * Math.PI * 47.5 * (1 - percent / 100)}
                className="transition-all duration-300 ease-out"
              />
              {/* Dynamic Crisp Arc */}
              <circle
                cx="50"
                cy="50"
                r="47.5"
                fill="none"
                stroke="url(#auroraCircleGrad)"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 47.5}
                strokeDashoffset={2 * Math.PI * 47.5 * (1 - percent / 100)}
                className="transition-all duration-300 ease-out"
              />
            </svg>

            {/* Inner Content - Symmetrically Arranged Inside the Circle */}
            {/* 1. Brand Eyebrow */}
            <div className="relative z-10 inline-flex items-center gap-1.5 rounded-full border border-teal-400/25 bg-teal-500/10 px-3 py-0.5 text-[9.5px] font-black tracking-widest text-teal-200 shadow-xs mb-2 backdrop-blur-xs">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-teal-400" />
              </span>
              <span>CLASSCARE 360</span>
            </div>

            {/* 2. Central Logo Pedestal */}
            <div className="relative z-10 grid h-16 w-16 sm:h-18 sm:w-18 place-items-center rounded-2xl bg-gradient-to-b from-slate-900 to-slate-950 p-2.5 border border-white/15 shadow-[0_0_20px_rgba(45,212,191,0.25)] backdrop-blur-xs mb-1.5 animate-pulse">
              <AppLogo className="h-11 w-11 sm:h-12 sm:w-12 rounded-xl object-contain drop-shadow-[0_4px_16px_rgba(45,212,191,0.4)]" />
            </div>

            {/* 3. Percentage Counter */}
            <div className="relative z-10 text-3xl sm:text-4xl font-black font-mono tracking-tight text-white drop-shadow-md">
              {percent}%
            </div>

            {/* 4. Title */}
            <h2 className="relative z-10 text-sm sm:text-base font-black tracking-tight text-slate-100 drop-shadow-sm mt-0.5 max-w-[200px] sm:max-w-[240px] truncate">
              {title}
            </h2>

            {/* 5. Dynamic Status Hint */}
            <p className="relative z-10 mt-1 text-[10.5px] sm:text-[11.5px] text-teal-200/90 font-bold max-w-[210px] sm:max-w-[240px] leading-tight flex items-center justify-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-400 animate-ping shrink-0" />
              <span className="truncate">{statusHint}</span>
            </p>
          </div>

          {/* Connected 3-Step Circular Pills Below the Orb */}
          <div className="relative z-10 mt-6 flex flex-wrap items-center justify-center gap-2">
            {[
              { label: 'ตรวจสอบสิทธิ์', step: 0 },
              { label: 'ซิงค์ข้อมูลระบบ', step: 1 },
              { label: 'พร้อมใช้งาน', step: 2 },
            ].map((item) => {
              const isCompleted = stepIndex > item.step;
              const isActive = stepIndex === item.step;
              return (
                <div
                  key={item.step}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] border transition-all duration-300 ${
                    isActive
                      ? 'border-teal-400/40 bg-teal-500/15 text-teal-200 shadow-[0_0_15px_rgba(45,212,191,0.2)] font-black'
                      : isCompleted
                      ? 'border-teal-500/20 bg-slate-900/60 text-teal-300/90 font-bold'
                      : 'border-white/5 bg-slate-900/30 text-slate-500 font-medium'
                  }`}
                >
                  {isCompleted ? (
                    <CheckCircle2 size={12} className="text-teal-300 shrink-0" />
                  ) : (
                    <span
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                        isActive ? 'bg-teal-300 animate-pulse shadow-[0_0_8px_#2dd4bf]' : 'bg-slate-600'
                      }`}
                    />
                  )}
                  <span className="truncate text-[10.5px]">{item.label}</span>
                </div>
              );
            })}
          </div>

          {/* Security & System Trust Footnote */}
          <div className="relative z-10 mt-3.5 flex items-center justify-center gap-3 text-[10.5px] text-slate-400/80 font-medium">
            <div className="flex items-center gap-1.5 text-slate-400">
              <ShieldCheck size={13} className="text-teal-400/90" />
              <span>TLS 1.3 / AES-256 GCM</span>
            </div>
            <span>•</span>
            <div className="flex items-center gap-1 text-slate-400 font-mono">
              <Zap size={11} className="text-amber-400/80" />
              <span>Cloud Sync Active</span>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          THEME 3: TITANIUM PRO MINIMAL (มินิมอลโมเดิร์น สไตล์ Apple Pro)
          ======================================================== */}
      {currentTheme === 'titanium' && (
        <div className="relative w-full rounded-[2.2rem] border border-slate-700/60 bg-gradient-to-b from-slate-900 via-slate-950 to-black p-8 sm:p-10 text-center shadow-2xl overflow-hidden">
          {/* Subtle Metallic Brushed Glow */}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(148,163,184,0.12),transparent_70%)] pointer-events-none" />

          {/* Precision Laser Arc Spinner */}
          <div className="relative z-10 mx-auto grid h-28 w-28 place-items-center mb-6">
            <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full animate-spin">
              <circle
                cx="50"
                cy="50"
                r="44"
                fill="none"
                stroke="#334155"
                strokeWidth="2.5"
              />
              <circle
                cx="50"
                cy="50"
                r="44"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray="90 190"
              />
            </svg>
            <div className="relative z-10 grid h-16 w-16 place-items-center rounded-2xl bg-black border border-slate-800 shadow-xl">
              <AppLogo className="h-11 w-11 object-contain" />
            </div>
          </div>

          <div className="relative z-10 inline-flex items-center gap-1.5 rounded-full bg-slate-800/80 px-3 py-0.5 text-[10px] font-bold text-slate-300 border border-slate-700 mb-3 font-mono">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            <span>PRO WORKSPACE ARCHITECTURE</span>
          </div>

          <h2 className="relative z-10 text-xl sm:text-2xl font-black text-slate-100 tracking-tight">
            {title}
          </h2>
          <p className="relative z-10 mt-1.5 text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
            {message || 'กำลังโหลดคอมโพเนนต์และข้อมูลล่าสุดอย่างปลอดภัย'}
          </p>

          <div className="relative z-10 mt-7 flex items-center justify-center gap-4 text-[11px] font-mono text-slate-400">
            <span className="flex items-center gap-1">
              <Zap size={13} className="text-sky-400" /> 120 FPS UI
            </span>
            <span>•</span>
            <span className="text-slate-300 font-bold">{percent}% LOADED</span>
            <span>•</span>
            <span className="text-emerald-400 font-bold">READY</span>
          </div>
        </div>
      )}

      {/* ========================================================
          THEME 4: CAREY MAGIC STAR (มาสคอตน่ารัก & ประกายดวงดาว)
          ======================================================== */}
      {currentTheme === 'magic' && (
        <div className="relative w-full rounded-[2.5rem] border border-amber-300/40 bg-gradient-to-b from-indigo-950/90 via-slate-950/95 to-slate-950 p-8 sm:p-10 text-center shadow-[0_0_80px_rgba(245,158,11,0.2)] backdrop-blur-2xl overflow-hidden">
          {/* Warm Starlight Aura */}
          <div className="absolute -top-20 -left-20 h-60 w-60 rounded-full bg-amber-400/20 blur-3xl pointer-events-none" />
          <div className="absolute -bottom-20 -right-20 h-60 w-60 rounded-full bg-sky-400/20 blur-3xl pointer-events-none" />

          {/* Floating Starlight Particles */}
          <div className="pointer-events-none absolute top-6 left-10 text-amber-300/70 animate-bounce">
            <Sparkles size={14} aria-hidden="true" />
          </div>
          <div className="pointer-events-none absolute top-12 right-12 text-emerald-300/70 animate-pulse">
            <Sparkles size={12} aria-hidden="true" />
          </div>

          {/* Mascot in Glowing Starlight Pedestal */}
          <div className="relative z-10 mx-auto grid h-32 w-32 place-items-center mb-5">
            <div className="absolute inset-0 rounded-full border-2 border-dashed border-amber-300/40 animate-[spin_10s_linear_infinite]" />
            <div className="relative z-10 grid h-24 w-24 place-items-center rounded-3xl bg-gradient-to-br from-amber-200 via-sky-400 to-indigo-600 p-1 shadow-2xl shadow-amber-500/25">
              <div className="grid h-full w-full place-items-center rounded-[1.3rem] bg-slate-950/90">
                <CuteCareyAvatar type={mascotType} size={54} className="drop-shadow-md" />
              </div>
            </div>
            <Sparkles size={16} className="absolute -top-1 -right-1 text-amber-300 animate-bounce" />
          </div>

          <div className="relative z-10 inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/10 px-3.5 py-1 text-[11px] font-black text-amber-300 mb-3">
            <Sparkles size={12} aria-hidden="true" />
            <span>น้องแคร์พร้อมดูแลคุณครูค่ะ</span>
          </div>

          <h2 className="relative z-10 text-2xl sm:text-3xl font-black text-white">
            {title}
          </h2>
          <p className="relative z-10 mt-2 text-xs sm:text-sm text-amber-100/80 max-w-md mx-auto leading-relaxed">
            {message || 'รอสักครู่นะคะ น้องแคร์กำลังเตรียมห้องเรียนและข้อมูลให้พร้อมใช้งานค่ะ'}
          </p>

          <div className="relative z-10 mt-7">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800/80 p-0.5 border border-amber-400/20">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 via-pink-400 to-sky-400 shadow-[0_0_15px_rgba(251,191,36,0.8)] transition-all duration-300"
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="mt-3 flex items-center justify-between text-xs font-bold text-amber-200/90">
              <span>กำลังเตรียมห้องเรียนของคุณ...</span>
              <span className="font-mono text-white">{percent}%</span>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          THEME 2: CLASSROOM PAPER PLANE (เครื่องบินกระดาษห้องเรียน)
          ======================================================== */}
      {currentTheme === 'paper-plane' && (
        <div className="relative w-full overflow-hidden rounded-[2rem] border border-[#cce4dd] bg-white p-5 sm:p-7 text-center shadow-[0_22px_54px_rgba(28,52,43,0.09)]">
          <div className="relative z-10 mb-4 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#cce4dd] bg-[#eef8f5] px-3 py-1">
              <AppLogo className="h-5 w-5 rounded-md object-contain" />
              <span className="font-display text-xs font-extrabold tracking-tight text-[#1c342b]">
                ClassCare 360
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cce4dd] bg-[#eef8f5] px-3 py-1 text-xs font-black font-mono text-[#1f5c42]">
              {percent}%
            </span>
          </div>

          <PaperPlaneScene percent={percent} />

          <div className="relative z-10 mt-5">
            <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#1c342b]">
              {title}
            </h2>
            <p className="mt-1 text-xs sm:text-[13px] font-semibold text-[#52655a]">
              {message || statusHint}
            </p>
          </div>

          <div className="relative z-10 mt-4">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#e6f3ef]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2f7d5b] to-[#38bdf8] transition-all duration-300 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          THEME 3: BOTANICAL MINIMAL RING (วงแหวนใบไม้เซจมินิมอล)
          ======================================================== */}
      {currentTheme === 'botanical' && (
        <div className="relative w-full max-w-md overflow-hidden rounded-[2rem] border border-[#d6e4da] bg-white p-6 sm:p-8 text-center shadow-[0_20px_50px_rgba(28,52,43,0.09)]">
          <div className="relative mx-auto grid h-28 w-28 place-items-center">
            <svg viewBox="0 0 116 116" className="h-28 w-28 -rotate-90" aria-hidden="true">
              <circle cx="58" cy="58" r={botanicalRadius} fill="none" stroke="#e6efe9" strokeWidth="7" />
              <circle
                cx="58"
                cy="58"
                r={botanicalRadius}
                fill="none"
                stroke="#2f7d5b"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={botanicalCircumference}
                strokeDashoffset={botanicalOffset}
                style={{ transition: 'stroke-dashoffset 260ms ease-out' }}
              />
            </svg>
            <div className="absolute inset-0 grid place-items-center">
              <AppLogo className="h-12 w-12 rounded-xl object-contain" />
            </div>
          </div>

          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#d6e4da] bg-[#f4faf6] px-3 py-1 text-xs font-black font-mono text-[#1f5c42]">
            {percent}%
          </div>
          <h2 className="mt-3 font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#1c342b]">
            {title}
          </h2>
          <p className="mt-1 text-xs sm:text-[13px] font-medium text-[#52655a]">
            {message || statusHint}
          </p>
        </div>
      )}

      {/* ========================================================
          THEME 4: ULTRA-LITE INSTANT (แถบโหลดไวพิเศษ ประหยัดพลังงานสูงสุด)
          ======================================================== */}
      {currentTheme === 'ultra-lite' && (
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-left shadow-lg">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <AppLogo className="h-7 w-7 shrink-0 rounded-lg object-contain" />
              <div className="min-w-0">
                <div className="truncate font-display text-sm font-extrabold text-slate-900">{title}</div>
                <div className="truncate text-xs text-slate-500">{message || statusHint}</div>
              </div>
            </div>
            <span className="shrink-0 font-mono text-xs font-bold text-emerald-700">{percent}%</span>
          </div>
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-200"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      )}

    </div>
  );
}

export function NexusAuroraLoader({
  message,
  title,
  variant = 'panel',
  theme,
  isPreview = false,
  onDismissPreview,
}: NexusAuroraLoaderProps) {
  const activePreferredTheme = useActiveLoaderTheme();
  const resolvedTheme: LoaderTheme = theme || activePreferredTheme || SYSTEM_LOADER_THEME;

  useEffect(() => {
    if (!isPreview || !onDismissPreview) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDismissPreview();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPreview, onDismissPreview]);

  if (variant === 'page') {
    const isLightSystemTheme =
      resolvedTheme === 'santa' ||
      resolvedTheme === 'school' ||
      resolvedTheme === 'paper-plane' ||
      resolvedTheme === 'botanical' ||
      resolvedTheme === 'ultra-lite';

    if (isLightSystemTheme) {
      const pageBgClass =
        resolvedTheme === 'santa'
          ? 'bg-gradient-to-b from-[#e8f2fa] via-[#f5f8fc] to-[#f3f0e8]'
          : resolvedTheme === 'paper-plane'
            ? 'bg-gradient-to-b from-[#e8f5f1] via-[#f6faf8] to-[#f2f1eb]'
            : 'bg-gradient-to-b from-[#edf6f0] via-[#f6f7f3] to-[#f1eee5]';

      return (
        <main
          className={`fixed inset-0 z-[100] flex min-h-screen items-center justify-center overflow-hidden ${pageBgClass} px-4 py-8 select-none`}
          onClick={isPreview && onDismissPreview ? onDismissPreview : undefined}
        >
          {/* Soft Pure-Gradient Ambient Atmosphere (Zero blur filters) */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                resolvedTheme === 'santa'
                  ? `
                    radial-gradient(circle at 18% 16%, rgba(125, 211, 252, 0.24), transparent 45%),
                    radial-gradient(circle at 84% 82%, rgba(251, 191, 36, 0.16), transparent 48%)
                  `
                  : `
                    radial-gradient(circle at 18% 16%, rgba(246, 196, 86, 0.20), transparent 44%),
                    radial-gradient(circle at 84% 82%, rgba(47, 125, 91, 0.13), transparent 48%)
                  `,
            }}
          />

          <div onClick={(event) => event.stopPropagation()} className="relative z-10 w-full">
            <NexusAuroraVisual message={message} title={title} theme={resolvedTheme} isPreview={isPreview} />
          </div>

          {isPreview && onDismissPreview ? (
            <button
              type="button"
              onClick={onDismissPreview}
              className="fixed top-4 right-4 z-[110] inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white/95 px-4 py-2 text-xs font-bold text-slate-700 shadow-md hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              ปิดตัวอย่าง (Esc)
            </button>
          ) : null}
        </main>
      );
    }

    return (
      <main
        className="fixed inset-0 z-[100] flex min-h-screen items-center justify-center bg-[#070b14] overflow-hidden px-4 py-8 select-none"
        onClick={isPreview && onDismissPreview ? onDismissPreview : undefined}
      >
        {/* Ambient Cosmic Atmosphere - Zero GPU Overhead */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `
              radial-gradient(circle at 18% 18%, rgba(6, 182, 212, 0.12), transparent 45%),
              radial-gradient(circle at 82% 82%, rgba(99, 102, 241, 0.14), transparent 50%),
              radial-gradient(circle at 50% 50%, rgba(20, 184, 166, 0.08), transparent 55%)
            `,
          }}
        />

        {/* Subtle Architectural Grid with Radial Mask */}
        <div
          className="absolute inset-0 opacity-[0.035] pointer-events-none [mask-image:radial-gradient(ellipse_65%_55%_at_50%_50%,#000_65%,transparent_100%)]"
          style={{
            backgroundImage: `linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)`,
            backgroundSize: '40px 40px',
          }}
        />

        <div onClick={(event) => event.stopPropagation()} className="relative z-10 w-full">
          <NexusAuroraVisual message={message} title={title} theme={resolvedTheme} isPreview={isPreview} />
        </div>

        {isPreview && onDismissPreview ? (
          <button
            type="button"
            onClick={onDismissPreview}
            className="fixed top-4 right-4 z-[110] inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-slate-900/90 px-4 py-2 text-xs font-bold text-white shadow-md hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            ปิดตัวอย่าง (Esc)
          </button>
        ) : null}
      </main>
    );
  }

  return (
    <div aria-live="polite" className="nexus-aurora-panel-loader" role="status">
      <span aria-hidden="true" className="nexus-aurora-mini-orbit">
        <i />
      </span>
      <span className="min-w-0">
        <strong>{title}</strong>
        {message ? <small>{message}</small> : null}
      </span>
      <span aria-hidden="true" className="nexus-aurora-dots">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

export function NexusAuroraInline({ label = 'กำลังโหลด' }: { label?: string }) {
  return (
    <span aria-live="polite" className="nexus-aurora-inline" role="status">
      <i aria-hidden="true" />
      {label}
    </span>
  );
}
