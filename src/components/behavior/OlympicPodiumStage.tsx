import { type CSSProperties, useEffect, useState } from 'react';
import {
  PartyPopper,
  Play,
  Star,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';

import {
  getStudentAvatarFileId,
  getStudentInitials,
  type LeaderboardStudent,
  type RankedStudent,
} from '../../lib/behaviorLeaderboard';
import { getCachedAppFileUrl, preloadAppFileUrls, resolveAppFileUrl } from '../../lib/storageGateway';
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
  workspaceId?: string | null;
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
const PENNANT_COLORS = [
  '#F59E0B',
  '#10B981',
  '#F97316',
  '#3B82F6',
  '#EC4899',
  '#10B981',
  '#F59E0B',
  '#3B82F6',
  '#F97316',
  '#EC4899',
  '#10B981',
  '#F59E0B',
];

function pseudoUnit(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

const DETERMINISTIC_CONFETTI: ConfettiSpec[] = Array.from({ length: 34 }, (_, idx) => {
  const u1 = pseudoUnit(idx + 1);
  const u2 = pseudoUnit(idx + 101);
  const u3 = pseudoUnit(idx + 201);
  const u4 = pseudoUnit(idx + 301);
  return {
    color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
    delay: `${(u2 * 0.35).toFixed(2)}s`,
    dx: `${Math.round((u3 - 0.5) * 150)}px`,
    height: `${Math.round(8 + u4 * 7)}px`,
    left: `${Math.round(6 + u1 * 88)}%`,
    rot: `${Math.round(180 + u4 * 440)}deg`,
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

    const duration = 760;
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

function PodiumPortraitAvatar({
  fallbackGradient,
  preloadTick,
  sizePx,
  student,
  workspaceId,
}: {
  fallbackGradient: string;
  preloadTick: number;
  sizePx: number;
  student: LeaderboardStudent;
  workspaceId?: string | null;
}) {
  const avatarFileId = getStudentAvatarFileId(student);
  const syncUrl = getCachedAppFileUrl(workspaceId, avatarFileId);
  const [resolved, setResolved] = useState<{ fileId: string; url: string | null } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!workspaceId || !avatarFileId || getCachedAppFileUrl(workspaceId, avatarFileId)) return;

    void resolveAppFileUrl(workspaceId, avatarFileId).then((url) => {
      if (active) setResolved({ fileId: avatarFileId, url });
    });

    return () => {
      active = false;
    };
  }, [avatarFileId, preloadTick, workspaceId]);

  const candidateUrl =
    syncUrl || (avatarFileId && resolved?.fileId === avatarFileId ? resolved.url : null);
  const imageUrl = candidateUrl && candidateUrl !== failedUrl ? candidateUrl : null;

  const fullName = `${student.first_name} ${student.last_name}`.trim();

  return (
    <div
      className="relative grid place-items-center overflow-hidden rounded-full border-4 border-white bg-white shadow-md"
      style={{ height: `${sizePx}px`, width: `${sizePx}px` }}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={fullName}
          className="h-full w-full object-cover object-top"
          decoding="async"
          loading="eager"
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        <div
          className={`grid h-full w-full place-items-center font-black text-white ${fallbackGradient} ${
            sizePx >= 80 ? 'text-xl' : sizePx >= 64 ? 'text-base' : 'text-sm'
          }`}
        >
          {getStudentInitials(student.first_name, student.nickname)}
        </div>
      )}
    </div>
  );
}

function CrownSvg({ size }: { size: number }) {
  return (
    <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 36 28" fill="none" aria-hidden="true">
      <path
        d="M4 22L2 8L11 14L18 3L25 14L34 8L32 22H4Z"
        fill="#FBBF24"
        stroke="#B45309"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <rect x="5" y="23" width="26" height="4" rx="2" fill="#D97706" />
      <circle cx="18" cy="3" r="2.5" fill="#FEF08A" />
      <circle cx="2" cy="8" r="2" fill="#FEF08A" />
      <circle cx="34" cy="8" r="2" fill="#FEF08A" />
    </svg>
  );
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
  if (!hasPrev || delta === null) return null;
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
  workspaceId,
}: OlympicPodiumStageProps) {
  const [replayNonce, setReplayNonce] = useState(0);
  const [confettiBurstId, setConfettiBurstId] = useState(0);
  const [showConfetti, setShowConfetti] = useState(false);
  const [preloadTick, setPreloadTick] = useState(0);

  const isCompact = variant === 'compact';
  const combinedAnimKey = `${animationKey}-r${replayNonce}`;
  const topThreeAvatarKey = topThree.map((item) => getStudentAvatarFileId(item.student) || '').join('|');

  useEffect(() => {
    let active = true;
    if (!workspaceId || !topThreeAvatarKey) return;
    const ids = topThreeAvatarKey.split('|').filter(Boolean);
    if (ids.length === 0) return;

    void preloadAppFileUrls(workspaceId, ids).then(() => {
      if (active) setPreloadTick((n) => n + 1);
    });

    return () => {
      active = false;
    };
  }, [topThreeAvatarKey, workspaceId]);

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

  const pennantCount = isCompact ? 8 : 12;

  return (
    <div
      className={`relative overflow-hidden border-2 border-[#FDE68A] bg-gradient-to-b from-[#FFFDF2] via-[#FAFBF8] to-[#EFF7F1] ${
        isCompact ? 'rounded-2xl p-3 sm:p-4' : 'rounded-3xl p-4 sm:p-6'
      }`}
    >
      {/* Festive Classroom Pennant Flags */}
      <div
        aria-hidden="true"
        className={`flex items-center justify-between gap-1 overflow-hidden opacity-90 ${
          isCompact ? 'mb-2' : 'mb-3'
        }`}
      >
        {PENNANT_COLORS.slice(0, pennantCount).map((color, idx) => (
          <span
            key={idx}
            className="cc-flag-wave inline-block shrink-0"
            style={{
              animationDelay: `${(idx % 4) * 0.22}s`,
              background: color,
              clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
              height: isCompact ? '11px' : '15px',
              width: isCompact ? '16px' : '22px',
            }}
          />
        ))}
      </div>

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
        <div className="relative z-10 mb-4 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-bold text-[#92400E]">
                <Trophy size={12} aria-hidden="true" />
                <span>เวทีดาวความดีเกียรติยศ</span>
              </span>
              {scopeTitle ? (
                <span className="text-xs font-semibold text-[#5B6A5F]">{scopeTitle}</span>
              ) : null}
            </div>
            <h2 className="mt-1 font-display text-lg font-bold text-[#1F2A22] sm:text-xl">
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

      {/* 3-Tier Playful Classroom Arcade Podium */}
      <div
        key={combinedAnimKey}
        className={`relative z-10 mx-auto grid max-w-3xl grid-cols-1 items-end sm:grid-cols-3 ${
          isCompact ? 'gap-3 pt-1 sm:gap-2' : 'gap-4 pt-2 sm:gap-2.5'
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

          const animDelay = isFirst ? '380ms' : isSecond ? '210ms' : '60ms';

          const avatarSizePx = isCompact
            ? isFirst
              ? 64
              : 54
            : isFirst
              ? 88
              : 72;

          const fallbackGradient = isFirst
            ? 'bg-gradient-to-br from-amber-400 to-amber-600'
            : isSecond
              ? 'bg-gradient-to-br from-[#34D399] to-[#059669]'
              : 'bg-gradient-to-br from-[#FB923C] to-[#EA580C]';

          const ribbonStyle = isFirst
            ? 'bg-[#D97706] text-white'
            : isSecond
              ? 'bg-[#059669] text-white'
              : 'bg-[#EA580C] text-white';

          const deckBg = isFirst ? 'bg-[#FEF08A]' : isSecond ? 'bg-[#A7F3D0]' : 'bg-[#FED7AA]';

          const blockFront = isFirst
            ? 'bg-gradient-to-b from-[#FBBF24] to-[#D97706] border-b-4 border-[#92400E] cc-shimmer-band'
            : isSecond
              ? 'bg-gradient-to-b from-[#34D399] to-[#059669] border-b-4 border-[#065F46]'
              : 'bg-gradient-to-b from-[#FB923C] to-[#EA580C] border-b-4 border-[#9A3412]';

          const pedHeightPx = isCompact
            ? isFirst
              ? 88
              : isSecond
                ? 60
                : 42
            : isFirst
              ? 146
              : isSecond
                ? 100
                : 68;

          const columnContent = (
            <>
              {/* Character Stack above Podium Block (NO giant box) */}
              <div className="mb-2.5 flex w-full flex-col items-center px-1 text-center">
                {isFirst ? (
                  <div className="cc-crown-bob mb-1">
                    <CrownSvg size={isCompact ? 26 : 34} />
                  </div>
                ) : (
                  <div className={`font-bold text-amber-500 ${isCompact ? 'h-4 text-xs' : 'h-5 text-sm'}`} aria-hidden="true">
                    ✦
                  </div>
                )}

                <div className="relative flex flex-col items-center transition group-hover:scale-105">
                  <PodiumPortraitAvatar
                    fallbackGradient={fallbackGradient}
                    preloadTick={preloadTick}
                    sizePx={avatarSizePx}
                    student={item.student}
                    workspaceId={workspaceId}
                  />
                  {item.badge ? (
                    <span
                      className={`relative z-10 -mt-2.5 max-w-[155px] truncate rounded-full px-2.5 py-0.5 text-[11px] font-extrabold shadow-xs ${ribbonStyle}`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </div>

                <p className={`mt-1.5 max-w-full truncate font-extrabold text-[#1F2A22] ${isCompact ? 'text-xs' : 'text-sm sm:text-base'}`}>
                  {item.student.first_name} {item.student.last_name}
                </p>

                {!isCompact && (item.student.nickname || item.classroomName) ? (
                  <p className="max-w-full truncate text-[11px] font-medium text-[#5B6A5F]">
                    {item.student.nickname ? `น้อง${item.student.nickname} · ` : ''}
                    {item.classroomName}
                  </p>
                ) : null}

                {/* Chunky Game-Style Star Score Pill */}
                <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5">
                  <div
                    className={`inline-flex items-center gap-1 rounded-2xl border-2 border-[#FCD34D] bg-white shadow-2xs ${
                      isCompact ? 'px-2.5 py-0.5' : 'px-3 py-0.5'
                    }`}
                  >
                    <Star size={isCompact ? 12 : 14} className="fill-[#F59E0B] text-[#F59E0B]" aria-hidden="true" />
                    <span
                      className={`font-display font-black text-[#1C342B] tabular-nums ${
                        isCompact ? 'text-base' : 'text-lg sm:text-xl'
                      }`}
                    >
                      <AnimatedStarCount triggerKey={combinedAnimKey} value={item.displayScore} />
                    </span>
                    <span className="text-[11px] font-bold text-[#5B6A5F]">ดาว</span>
                  </div>
                  <PodiumTrendBadge compact={isCompact} delta={item.rankDelta} hasPrev={hasPrevData} />
                </div>
              </div>

              {/* Joined 3D Stepped Podium Block */}
              <div className="flex w-full flex-col items-center">
                <div className={`${isCompact ? 'cc-podium-deck-compact' : 'cc-podium-deck'} ${deckBg}`} />
                <div
                  className={`flex w-full flex-col items-center justify-center rounded-b-2xl text-white shadow-md ${blockFront}`}
                  style={{ height: `${pedHeightPx}px` }}
                >
                  <span
                    className={`font-display font-black leading-none drop-shadow-xs tabular-nums ${
                      isCompact ? 'text-2xl sm:text-3xl' : 'text-4xl sm:text-5xl'
                    }`}
                  >
                    {rank}
                  </span>
                  {!isCompact ? (
                    <span className="mt-0.5 text-xs font-extrabold text-white/95">
                      {isFirst ? 'เก่งที่สุด!' : `อันดับ ${rank}`}
                    </span>
                  ) : null}
                </div>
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
                className={`cc-podium-elastic group flex w-full cursor-pointer flex-col items-center text-left focus:outline-none ${orderClass}`}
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
                className={`cc-podium-elastic group flex w-full flex-col items-center text-left ${orderClass}`}
              >
                {columnContent}
              </Link>
            );
          }

          return (
            <div
              key={item.student.id}
              style={{ animationDelay: animDelay }}
              className={`cc-podium-elastic flex w-full flex-col items-center ${orderClass}`}
            >
              {columnContent}
            </div>
          );
        })}
      </div>
    </div>
  );
}
