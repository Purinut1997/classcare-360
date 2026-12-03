import type { CSSProperties } from 'react';
import { CuteCareyAvatar, type MascotAvatarType } from '../support/CuteCareyAvatar';

export type QuizCareyMood = 'idle' | 'excited' | 'urgent' | 'celebrating' | 'encourage';

const MOOD_ANIMATION_CLASS: Record<QuizCareyMood, string> = {
  idle: 'quiz-mascot-float',
  excited: 'quiz-mascot-bounce',
  urgent: 'quiz-mascot-urgent',
  celebrating: 'quiz-mascot-jump',
  encourage: 'quiz-mascot-nod',
};

const CONFETTI_COLORS = ['#fbbf24', '#34d399', '#f472b6', '#60a5fa', '#a78bfa', '#ffffff'] as const;

const COMPACT_CONFETTI = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2 + (i % 2) * 0.2;
  const dist = 42 + (i % 3) * 16;
  return {
    cx: `${Math.round(Math.cos(angle) * dist)}px`,
    cy: `${Math.round(Math.sin(angle) * dist - 10)}px`,
    cr: `${(i % 2 === 0 ? 1 : -1) * (120 + i * 25)}deg`,
    cd: `${640 + (i % 4) * 90}ms`,
    cdelay: `${(i % 3) * 45}ms`,
    cc: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    pill: i % 3 === 0,
  };
});

const STAGE_CONFETTI = Array.from({ length: 20 }, (_, i) => {
  const angle = (i / 20) * Math.PI * 2;
  const dist = 68 + (i % 4) * 26;
  return {
    cx: `${Math.round(Math.cos(angle) * dist)}px`,
    cy: `${Math.round(Math.sin(angle) * dist - 22)}px`,
    cr: `${(i % 2 === 0 ? 1 : -1) * (160 + i * 32)}deg`,
    cd: `${900 + (i % 5) * 120}ms`,
    cdelay: `${(i % 4) * 60}ms`,
    cc: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    pill: i % 2 === 0,
  };
});

/** Decorative floating confetti burst anchored to its parent container center. */
export function QuizConfettiBurst({ variant = 'compact' }: { variant?: 'compact' | 'stage' }) {
  const pieces = variant === 'stage' ? STAGE_CONFETTI : COMPACT_CONFETTI;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible">
      {pieces.map((p, idx) => {
        const style = {
          '--cx': p.cx,
          '--cy': p.cy,
          '--cr': p.cr,
          '--cd': p.cd,
          '--cdelay': p.cdelay,
          '--cc': p.cc,
        } as CSSProperties;
        return (
          <span
            key={idx}
            style={style}
            className={`quiz-confetti-piece absolute left-1/2 top-1/2 ${
              p.pill ? 'h-3 w-1.5 rounded-full' : 'h-2 w-2 rounded-xs'
            }`}
          />
        );
      })}
    </div>
  );
}

/** Lightweight decorative star and ring backdrop for the Live Quiz stage. */
export function QuizStageBackdrop() {
  const stars = [
    { top: '8%', left: '7%', size: 14, delay: '0s' },
    { top: '16%', left: '88%', size: 18, delay: '0.9s' },
    { top: '42%', left: '4%', size: 11, delay: '1.6s' },
    { top: '58%', left: '93%', size: 15, delay: '0.4s' },
    { top: '82%', left: '12%', size: 16, delay: '1.2s' },
    { top: '84%', left: '84%', size: 12, delay: '2.1s' },
  ];

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -left-20 -top-20 h-64 w-64 rounded-full bg-fuchsia-400/10 blur-3xl" />
      <div className="absolute -bottom-24 -right-16 h-72 w-72 rounded-full bg-amber-300/10 blur-3xl" />
      {stars.map((st, idx) => (
        <svg
          key={idx}
          viewBox="0 0 24 24"
          width={st.size}
          height={st.size}
          style={{ top: st.top, left: st.left, animationDelay: st.delay }}
          className="quiz-bg-sparkle absolute text-amber-200"
          fill="currentColor"
        >
          <path d="M12 2L14.4 9.2L22 12L14.4 14.8L12 22L9.6 14.8L2 12L9.6 9.2L12 2Z" />
        </svg>
      ))}
    </div>
  );
}

interface QuizCareyProps {
  mascot?: MascotAvatarType;
  mood?: QuizCareyMood;
  celebrating?: boolean;
  size?: number;
  speechBubble?: string;
  showCrown?: boolean;
  confettiVariant?: 'compact' | 'stage';
}

/** Mood-reactive Live Quiz mascot with optional crown, confetti burst, and speech bubble. */
export function QuizCarey({
  mascot = 'shiba',
  mood,
  celebrating = false,
  size = 72,
  speechBubble,
  showCrown = false,
  confettiVariant = 'compact',
}: QuizCareyProps) {
  const effectiveMood: QuizCareyMood = mood ?? (celebrating ? 'celebrating' : 'idle');
  const isCelebrating = celebrating || effectiveMood === 'celebrating';

  return (
    <div aria-hidden="true" className="quiz-carey relative mx-auto flex w-max flex-col items-center">
      {speechBubble ? (
        <div className="quiz-speech-pop relative mb-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-black text-[#261a66] shadow-md">
          <span>{speechBubble}</span>
          <span className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-white" />
        </div>
      ) : null}

      <div className="relative grid place-items-center">
        {isCelebrating ? <QuizConfettiBurst variant={confettiVariant} /> : null}

        {showCrown ? (
          <svg
            viewBox="0 0 36 24"
            width={Math.max(24, Math.round(size * 0.44))}
            height={Math.max(16, Math.round(size * 0.3))}
            className="quiz-crown-bob relative z-10 -mb-2 drop-shadow"
          >
            <path
              d="M3 20L6 6L13 13L18 3L23 13L30 6L33 20H3Z"
              fill="#fbbf24"
              stroke="#fef08a"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <circle cx="18" cy="3" r="2" fill="#fef08a" />
            <circle cx="6" cy="6" r="1.8" fill="#fef08a" />
            <circle cx="30" cy="6" r="1.8" fill="#fef08a" />
          </svg>
        ) : null}

        <div className={`quiz-carey-pop relative z-10 ${MOOD_ANIMATION_CLASS[effectiveMood]}`}>
          <CuteCareyAvatar type={mascot} size={size} animate={false} />
        </div>
      </div>
    </div>
  );
}

export interface QuizPodiumEntry {
  id: string;
  displayName: string;
  mascot: MascotAvatarType;
  livePoints: number;
  score: number;
  maxScore: number;
}

/** Stepped 3-tier Championship Podium (#2 - #1 - #3) plus #4-#5 runner-ups. */
export function QuizPodiumStage({ entries }: { entries: QuizPodiumEntry[] }) {
  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-white/15 bg-white/10 p-6 text-center text-sm text-indigo-100">
        ยังไม่มีผู้เข้าแข่งขันในรอบนี้
      </div>
    );
  }

  const first = entries[0];
  const second = entries[1];
  const third = entries[2];
  const podiumSlots: Array<{ rank: 1 | 2 | 3; entry: QuizPodiumEntry }> = [];
  if (second) podiumSlots.push({ rank: 2, entry: second });
  if (first) podiumSlots.push({ rank: 1, entry: first });
  if (third) podiumSlots.push({ rank: 3, entry: third });

  const runners = entries.slice(3, 5);

  const slotTheme: Record<
    1 | 2 | 3,
    {
      animClass: string;
      pedestalHeight: string;
      pedestalBg: string;
      badgeBg: string;
      avatarSize: number;
      mood: QuizCareyMood;
      label: string;
    }
  > = {
    1: {
      animClass: 'quiz-podium-1',
      pedestalHeight: 'h-32 sm:h-36',
      pedestalBg: 'bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 text-slate-950 border-amber-200',
      badgeBg: 'bg-amber-950 text-amber-200',
      avatarSize: 78,
      mood: 'celebrating',
      label: 'แชมป์ #1',
    },
    2: {
      animClass: 'quiz-podium-2',
      pedestalHeight: 'h-24 sm:h-28',
      pedestalBg: 'bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 text-slate-950 border-white',
      badgeBg: 'bg-slate-800 text-white',
      avatarSize: 64,
      mood: 'excited',
      label: 'อันดับ 2',
    },
    3: {
      animClass: 'quiz-podium-3',
      pedestalHeight: 'h-20 sm:h-24',
      pedestalBg: 'bg-gradient-to-b from-orange-200 via-orange-300 to-amber-600 text-slate-950 border-orange-100',
      badgeBg: 'bg-orange-950 text-orange-100',
      avatarSize: 60,
      mood: 'idle',
      label: 'อันดับ 3',
    },
  };

  return (
    <div className="space-y-4">
      <div className="mx-auto flex max-w-2xl items-end justify-center gap-3 pt-4 sm:gap-5">
        {podiumSlots.map(({ rank, entry }) => {
          const theme = slotTheme[rank];
          return (
            <div
              key={entry.id}
              className={`${theme.animClass} flex min-w-0 flex-1 max-w-[200px] flex-col items-center`}
            >
              <QuizCarey
                mascot={entry.mascot}
                mood={theme.mood}
                showCrown={rank === 1}
                confettiVariant={rank === 1 ? 'stage' : 'compact'}
                size={theme.avatarSize}
              />
              <div
                className={`mt-2 flex w-full flex-col items-center justify-between rounded-t-2xl border-t-2 px-2.5 py-2.5 text-center shadow-lg ${theme.pedestalHeight} ${theme.pedestalBg}`}
              >
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-black ${theme.badgeBg}`}>
                  {theme.label}
                </span>
                <p className="w-full truncate text-sm font-black">{entry.displayName}</p>
                <div>
                  <p className="font-mono text-base font-black leading-none">{entry.livePoints} แต้ม</p>
                  <p className="mt-0.5 text-[10px] font-bold opacity-80">
                    ถูก {entry.score}/{entry.maxScore}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {runners.length > 0 ? (
        <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-2 pt-1">
          {runners.map((entry, idx) => (
            <div
              key={entry.id}
              className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white"
            >
              <span className="font-mono text-amber-300">#{idx + 4}</span>
              <CuteCareyAvatar type={entry.mascot} size={22} animate={false} />
              <span className="max-w-[140px] truncate">{entry.displayName}</span>
              <span className="font-mono text-emerald-300">{entry.livePoints}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
