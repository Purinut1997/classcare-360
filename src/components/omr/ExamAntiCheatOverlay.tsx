import { useEffect, useMemo, useState } from 'react';
import { Maximize2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { buildExamWatermarkText } from '../../lib/hybridExamService';

const DRIFT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [18, 12],
  [-14, 22],
  [24, -10],
  [-20, -16],
  [10, 26],
];

const WATERMARK_CELL_COUNT = 18;

/** Repeating, gently drifting forensic student watermark stamped over exam content. */
export function ExamDynamicWatermark({
  studentName,
  studentCode,
  pinCode,
  theme,
  zIndexClass = 'z-30',
}: {
  studentName: string;
  studentCode?: string | null;
  pinCode: string;
  theme: 'light' | 'dark';
  zIndexClass?: string;
}) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTick((prev) => prev + 1);
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const watermarkLabel = useMemo(
    () =>
      buildExamWatermarkText({
        studentName,
        studentCode,
        pinCode,
        nowDate: new Date(),
      }),
    // Refresh timestamp cleanly every 5s tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [studentName, studentCode, pinCode, tick],
  );

  const [offsetX, offsetY] = DRIFT_OFFSETS[tick % DRIFT_OFFSETS.length];
  const textClass =
    theme === 'dark' ? 'text-white/[0.085]' : 'text-slate-900/[0.065]';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 ${zIndexClass} select-none overflow-hidden`}
    >
      <div
        className="grid h-[120vh] w-[120vw] -translate-x-[10vw] -translate-y-[10vh] grid-cols-2 place-items-center gap-8 sm:grid-cols-3"
        style={{
          transform: `translate3d(${offsetX}px, ${offsetY}px, 0)`,
          transition: 'transform 1.2s ease-in-out',
        }}
      >
        {Array.from({ length: WATERMARK_CELL_COUNT }).map((_, idx) => (
          <span
            key={idx}
            className={`-rotate-[24deg] whitespace-nowrap font-mono text-[11px] font-black tracking-wide sm:text-xs ${textClass}`}
          >
            {watermarkLabel}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Immediate opaque privacy curtain hiding exam questions on focus loss or capture attempt. */
export function ExamPrivacyCurtain({
  reason,
  studentLabel,
  pinCode,
  requireFullscreenAction = false,
  onResume,
  onRequestFullscreen,
}: {
  reason: string;
  studentLabel: string;
  pinCode: string;
  requireFullscreenAction?: boolean;
  onResume?: () => void;
  onRequestFullscreen?: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="ซ่อนหน้าจอข้อสอบชั่วคราว"
      className="fixed inset-0 z-[70] flex select-none items-center justify-center bg-slate-950/95 p-6 text-white backdrop-blur-xl"
    >
      <div className="w-full max-w-sm space-y-4 rounded-3xl border border-amber-400/30 bg-slate-900 p-7 text-center shadow-2xl">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-amber-500/20 text-amber-300">
          <ShieldAlert size={34} aria-hidden="true" />
        </span>
        <div className="space-y-1.5">
          <h2 className="font-display text-xl font-black text-white">
            ซ่อนหน้าจอข้อสอบชั่วคราว
          </h2>
          <p className="text-xs font-semibold leading-relaxed text-slate-300">
            {reason}
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-[11px] font-bold text-slate-300">
          {studentLabel} · ห้องสอบ PIN {pinCode}
        </div>

        {requireFullscreenAction && onRequestFullscreen ? (
          <button
            type="button"
            onClick={onRequestFullscreen}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#2f7d5b] text-xs font-black text-white shadow-lg transition hover:brightness-110"
          >
            <Maximize2 size={15} aria-hidden="true" />
            <span>กลับสู่โหมดเต็มหน้าจอ</span>
          </button>
        ) : onResume ? (
          <button
            type="button"
            onClick={onResume}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white text-xs font-black text-slate-950 shadow-lg transition hover:bg-slate-100"
          >
            <ShieldCheck size={15} aria-hidden="true" />
            <span>กลับเข้าทำข้อสอบ</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Floating security warning toast displayed when copy/right-click/capture actions are blocked. */
export function ExamGuardToast({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed left-1/2 top-4 z-[65] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2"
    >
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-rose-300/60 bg-slate-950/92 px-4 py-2.5 text-center text-xs font-extrabold text-amber-200 shadow-2xl backdrop-blur-md">
        <ShieldAlert size={15} className="shrink-0 text-rose-400" aria-hidden="true" />
        <span>{message}</span>
      </div>
    </div>
  );
}
