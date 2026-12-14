import { type CSSProperties, useEffect, useState } from 'react';
import {
  Crown,
  PartyPopper,
  Play,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';

import { getStudentInitials, type RankedStudent } from '../../lib/behaviorLeaderboard';
import { ContextLink as Link } from '../navigation/ContextLink';

interface OlympicPodiumStageProps {
  animationKey: string;
  autoCelebrate?: boolean;
  hasPrevData: boolean;
  linkTo?: string;
  onSelectStudent?: (ranked: RankedStudent) => void;
  periodLabel?: string;
  scopeTitle?: string;
  topThree: RankedStudent[];
  variant?: 'full' | 'compact';
}

interface ConfettiSpec {
  color: string;
  delay: string;
  dx: string;
  height: string;
  left: string;
  rot: string;
  width: string;
}

const CONFETTI_COLORS = ['#F59E0B', '#2F7D5B', '#F97316', '#3B82F6', '#EC4899', '#FACC15'];

function pseudoUnit(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

const DETERMINISTIC_CONFETTI: ConfettiSpec[] = Array.from({ length: 32 }, (_, idx) => {
  const u1 = pseudoUnit(idx + 1);
  const u2 = pseudoUnit(idx + 101);
  const u3 = pseudoUnit(idx + 201);
  const u4 = pseudoUnit(idx + 301);
  return {
    color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
    delay: `${(u2 * 0.35).toFixed(2)}s`,
    dx: `${Math.round((u3 - 0.5) * 140)}px`,
    height: `${Math.round(8 + u4 * 7)}px`,
    left: `${Math.round(8 + u1 * 84)}%`,
    rot: `${Math.round(180 + u4 * 420)}deg`,
    width: `${Math.round(6 + u2 * 6)}px`,
  };
});

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.getAttribute('data-cc-reduced-motion') === 'true') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function AnimatedStarCount({ triggerKey, value }: { triggerKey: string; value: number }) {
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    let frameId = 0;
    if (prefersReducedMotion()) {
      frameId = window.requestAnimationFrame(() => setDisplayValue(value));
      return () => window.cancelAnimationFrame(frameId);
    }

    const duration = 780;
    const startTime = performance.now();

    function step(now: number) {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(value * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      }
    }

    frameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frameId);
  }, [triggerKey, value]);

  return <>{displayValue}</>;
}

function PodiumTrendBadge({
  compact,
  delta,
  hasPrev,
}: {
  compact: boolean;
  delta: number | null;
  hasPrev: boolean;
}) {
  const sizeClass = compact ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-2 py-0.5 text-[11px]';
  if (!hasPrev || delta === null) {
    return (
      <span className={`inline-flex items-center rounded-full border border-[#DCE3D7] bg-[#FAFBF8] font-bold text-[#5B6A5F] ${sizeClass}`}>
        • ใหม่
      </span>
    );
  }
  if (delta > 0) {
    return (
      <span className={`inline-flex items-center gap-0.5 rounded-full bg-[#E6F4EC] font-bold text-[#1C573D] tabular-nums ${sizeClass}`}>
        <TrendingUp size={10} aria-hidden="true" />
        <span>+{delta}</span>
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className={`inline-flex items-center gap-0.5 rounded-full bg-[#FBEFF2] font-bold text-[#8E354A] tabular-nums ${sizeClass}`}>
        <TrendingDown size={10} aria-hidden="true" />
        <span>-{Math.abs(delta)}</span>
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center rounded-full bg-[#F1F3EF] font-bold text-[#5B6A5F] ${sizeClass}`}>
      • คงที่
    </span>
  );
}

export function OlympicPodiumStage({
  animationKey,
  autoCelebrate = false,
  hasPrevData,
  linkTo,
  onSelectStudent,
  periodLabel,
  scopeTitle,
  topThree,
  variant = 'full',
}: OlympicPodiumStageProps) {
  const [replayNonce, setReplayNonce] = useState(0);
  const [confettiBurstId, setConfettiBurstId] = useState(0);
  const [showConfetti, setShowConfetti] = useState(false);

  const isCompact = variant === 'compact';
  const combinedAnimKey = `${animationKey}-r${replayNonce}`;

  useEffect(() => {
    if (!autoCelebrate || prefersReducedMotion()) return;
    const startTimer = window.setTimeout(() => {
      setConfettiBurstId((prev) => prev + 1);
      setShowConfetti(true);
    }, 260);
    return () => window.clearTimeout(startTimer);
  }, [autoCelebrate]);

  useEffect(() => {
    if (!showConfetti) return;
    const clearTimer = window.setTimeout(() => {
      setShowConfetti(false);
    }, 2300);
    return () => window.clearTimeout(clearTimer);
  }, [confettiBurstId, showConfetti]);

  function triggerReplay() {
    setReplayNonce((prev) => prev + 1);
  }

  function triggerConfetti() {
    if (prefersReducedMotion()) return;
    setConfettiBurstId((prev) => prev + 1);
    setShowConfetti(true);
  }

  const podiumSlots = [
    { item: topThree[1], rank: 2 },
    { item: topThree[0], rank: 1 },
    { item: topThree[2], rank: 3 },
  ].filter((slot): slot is { item: RankedStudent; rank: number } => Boolean(slot.item));

  return (
    <div
      className={`relative overflow-hidden border border-[#DCE3D7] bg-gradient-to-b from-[#FFFDF5] via-[#FAFBF8] to-[#EFF4EC] ${
        isCompact ? 'rounded-2xl p-3 sm:p-4' : 'rounded-3xl p-4 sm:p-6'
      }`}
    >
      {/* Decorative Ambient Sparkles */}
      <span
        aria-hidden="true"
        className="cc-twinkle pointer-events-none absolute left-4 top-3 text-xs text-[#EAB308]"
      >
        ✦
      </span>
      <span
        aria-hidden="true"
        className="cc-twinkle pointer-events-none absolute right-5 top-4 text-sm text-[#2F7D5B]"
        style={{ animationDelay: '1.1s' }}
      >
        ✦
      </span>

      {/* Confetti Overlay */}
      {showConfetti ? (
        <div
          key={`burst-${confettiBurstId}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
        >
          {DETERMINISTIC_CONFETTI.map((piece, idx) => (
            <span
              key={idx}
              className="cc-confetti-piece rounded-xs"
              style={
                {
                  '--cc-dx': piece.dx,
                  '--cc-rot': piece.rot,
                  animationDelay: piece.delay,
                  background: piece.color,
                  height: piece.height,
                  left: piece.left,
                  width: piece.width,
                } as CSSProperties
              }
            />
          ))}
        </div>
      ) : null}

      {/* Header Bar (Full Stage Variant) */}
      {!isCompact ? (
        <div className="relative z-10 mb-5 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                <Trophy size={12} aria-hidden="true" />
                <span>โพเดียมเกียรติยศ 3 มิติ</span>
              </span>
              {scopeTitle ? (
                <span className="text-xs font-semibold text-[#5B6A5F]">{scopeTitle}</span>
              ) : null}
            </div>
            <h2 className="mt-1 font-display text-lg font-bold text-[#1C342B] sm:text-xl">
              {periodLabel || 'อันดับดาวความดีประจำช่วง'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={triggerReplay}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#2F7D5B] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:brightness-105 active:scale-95"
            >
              <Play size={12} className="fill-current" aria-hidden="true" />
              <span>เล่นเปิดตัวอีกครั้ง</span>
            </button>
            <button
              type="button"
              onClick={triggerConfetti}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-400/70 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 active:scale-95"
            >
              <PartyPopper size={13} aria-hidden="true" />
              <span>ฉลองแชมป์</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* 3-Tier Olympic Podium Columns */}
      <div
        key={combinedAnimKey}
        className={`relative z-10 grid grid-cols-1 items-end sm:grid-cols-3 ${
          isCompact ? 'gap-2.5 pt-1' : 'gap-3.5 pt-2'
        }`}
      >
        {podiumSlots.map(({ item, rank }) => {
          const isFirst = rank === 1;
          const isSecond = rank === 2;

          const orderClass = isFirst
            ? 'order-1 sm:order-2'
            : isSecond
              ? 'order-2 sm:order-1'
              : 'order-3 sm:order-3';

          const animDelay = isFirst ? '390ms' : isSecond ? '220ms' : '70ms';

          const cardBorder = isFirst
            ? 'border-amber-400 bg-white shadow-md'
            : isSecond
              ? 'border-[#8CC6A7] bg-white shadow-xs'
              : 'border-[#E6C59C] bg-white shadow-xs';

          const avatarSkin = isFirst
            ? 'bg-gradient-to-br from-amber-400 to-amber-600 text-white ring-4 ring-amber-200/80'
            : isSecond
              ? 'bg-gradient-to-br from-[#349168] to-[#1C573D] text-white ring-4 ring-[#D4EDE0]'
              : 'bg-gradient-to-br from-[#D98B26] to-[#9C5214] text-white ring-4 ring-[#F7DFC2]';

          const pillarSkin = isFirst
            ? 'cc-pillar-gold cc-shimmer-band'
            : isSecond
              ? 'cc-pillar-silver'
              : 'cc-pillar-bronze';

          const pillarHeight = isCompact
            ? isFirst
              ? 'h-14 sm:h-16'
              : isSecond
                ? 'h-11 sm:h-12'
                : 'h-9 sm:h-10'
            : isFirst
              ? 'h-24 sm:h-28'
              : isSecond
                ? 'h-18 sm:h-22'
                : 'h-14 sm:h-16';

          const numeralColor = isFirst
            ? 'text-amber-950/75'
            : isSecond
              ? 'text-emerald-950/70'
              : 'text-amber-950/70';

          const columnContent = (
            <>
              {/* Floating Winner Card */}
              <div
                className={`mb-2 w-full rounded-2xl border-2 text-center transition group-hover:-translate-y-0.5 ${cardBorder} ${
                  isCompact ? 'p-2.5' : 'p-3.5'
                }`}
              >
                {isFirst ? (
                  <div className="mb-1 flex justify-center">
                    <Crown
                      size={isCompact ? 16 : 20}
                      className="cc-crown-bob fill-amber-400 text-amber-600"
                      aria-hidden="true"
                    />
                  </div>
                ) : (
                  <div className="mb-1 flex justify-center">
                    <Sparkles
                      size={isCompact ? 12 : 14}
                      className={isSecond ? 'text-[#2F7D5B]' : 'text-[#B46927]'}
                      aria-hidden="true"
                    />
                  </div>
                )}

                <div
                  className={`mx-auto grid place-items-center rounded-2xl font-bold ${avatarSkin} ${
                    isCompact ? 'h-9 w-9 text-xs' : 'h-11 w-11 text-sm'
                  }`}
                >
                  {getStudentInitials(item.student.first_name, item.student.nickname)}
                </div>

                <p className={`mt-2 truncate font-bold text-[#1C342B] ${isCompact ? 'text-[13px]' : 'text-sm'}`}>
                  {item.student.first_name} {item.student.last_name}
                </p>

                {!isCompact && item.student.nickname ? (
                  <p className="truncate text-[11px] font-medium text-[#5B6A5F]">
                    น้อง{item.student.nickname} · {item.classroomName}
                  </p>
                ) : null}

                {item.badge ? (
                  <span className="mt-1 inline-block max-w-full truncate rounded-full bg-[#E6F4EC] px-2 py-0.5 text-[11px] font-bold text-[#1C573D]">
                    {item.badge}
                  </span>
                ) : null}

                <div className={`flex items-baseline justify-center gap-1 ${isCompact ? 'mt-1.5' : 'mt-2'}`}>
                  <Star size={isCompact ? 13 : 15} className="fill-[#D98B26] text-[#D98B26] self-center" aria-hidden="true" />
                  <span
                    className={`font-display font-extrabold text-[#1C342B] tabular-nums ${
                      isCompact ? 'text-xl' : 'text-2xl sm:text-3xl'
                    }`}
                  >
                    <AnimatedStarCount triggerKey={combinedAnimKey} value={item.displayScore} />
                  </span>
                  <span className="text-[11px] font-semibold text-[#5B6A5F]">ดาว</span>
                </div>

                <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5">
                  <PodiumTrendBadge compact={isCompact} delta={item.rankDelta} hasPrev={hasPrevData} />
                  <span className="text-[11px] font-semibold text-[#5B6A5F] tabular-nums">
                    {item.entryCount} ครั้ง
                  </span>
                </div>
              </div>

              {/* 3D Bevelled Pillar Base */}
              <div
                className={`flex w-full flex-col items-center justify-center rounded-t-2xl px-2 ${pillarHeight} ${pillarSkin}`}
              >
                <span
                  className={`font-display font-black leading-none tabular-nums ${numeralColor} ${
                    isCompact ? 'text-2xl' : 'text-3xl sm:text-4xl'
                  }`}
                >
                  {rank}
                </span>
                <span className={`mt-0.5 font-bold ${numeralColor} ${isCompact ? 'text-[10.5px]' : 'text-xs'}`}>
                  {isFirst ? 'แชมป์ประจำช่วง' : `อันดับที่ ${rank}`}
                </span>
              </div>
            </>
          );

          if (onSelectStudent) {
            return (
              <button
                key={item.student.id}
                type="button"
                onClick={() => onSelectStudent(item)}
                style={{ animationDelay: animDelay }}
                className={`cc-podium-rise group flex w-full cursor-pointer flex-col items-center text-left focus:outline-none ${orderClass}`}
              >
                {columnContent}
              </button>
            );
          }

          if (linkTo) {
            return (
              <Link
                key={item.student.id}
                to={linkTo}
                style={{ animationDelay: animDelay }}
                className={`cc-podium-rise group flex w-full flex-col items-center text-left ${orderClass}`}
              >
                {columnContent}
              </Link>
            );
          }

          return (
            <div
              key={item.student.id}
              style={{ animationDelay: animDelay }}
              className={`cc-podium-rise flex w-full flex-col items-center ${orderClass}`}
            >
              {columnContent}
            </div>
          );
        })}
      </div>
    </div>
  );
}
