import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lightbulb,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import { ContextLink } from '../navigation/ContextLink';
import { HelpGuideIllustration } from './HelpGuideIllustration';
import type { HelpGuideItem } from './helpGuideData';

interface HelpGuideModalProps {
  guide: HelpGuideItem;
  currentIndex: number;
  totalCount: number;
  hasPrev: boolean;
  hasNext: boolean;
  onNavigateGuide: (direction: 'prev' | 'next') => void;
  onClose: () => void;
  showAllGuidesLink?: boolean;
  isCurrentPageGuide?: boolean;
}

export function HelpGuideModal({
  guide,
  currentIndex,
  totalCount,
  hasPrev,
  hasNext,
  onNavigateGuide,
  onClose,
  showAllGuidesLink = false,
  isCurrentPageGuide = false,
}: HelpGuideModalProps) {
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    setActiveStep(0);
  }, [guide.id]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key === 'ArrowRight') {
        setActiveStep((prev) => Math.min(guide.steps.length - 1, prev + 1));
      } else if (event.key === 'ArrowLeft') {
        setActiveStep((prev) => Math.max(0, prev - 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [guide.steps.length, onClose]);

  const Icon = guide.icon;
  const currentStep = guide.steps[activeStep] ?? guide.steps[0];

  return (
    <div
      aria-labelledby="help-guide-modal-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3.5 min-w-0">
            <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl shadow-sm ${guide.iconTone}`}>
              <Icon size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-slate-200/80 px-2 py-0.5 text-[10px] font-black text-slate-700">
                  {guide.categoryLabel}
                </span>
                {guide.isNew ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white">
                    <Sparkles size={10} aria-hidden="true" />
                    อัปเดตล่าสุด
                  </span>
                ) : null}
                <span className="text-[11px] font-bold text-slate-400">
                  วิธีใช้งาน 4 ขั้นตอน · มีภาพประกอบ
                </span>
              </div>
              <h2 className="mt-1 text-base font-black leading-snug text-slate-950 sm:text-lg" id="help-guide-modal-title">
                {guide.title}
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-600">{guide.shortDesc}</p>
            </div>
          </div>

          <button
            aria-label="ปิดหน้าต่างคู่มือ"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            onClick={onClose}
            type="button"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="grid flex-1 gap-5 overflow-y-auto p-5 sm:p-6 lg:grid-cols-[1.08fr_1fr]">
          {/* Left Column: Visual Illustration + Step Controls + Pro Tip */}
          <div className="space-y-3.5">
            <HelpGuideIllustration
              activeStep={activeStep}
              highlightLabel={currentStep.highlightLabel}
              illustration={guide.illustration}
              stepTitle={currentStep.title}
            />

            {/* Step Stepper Bar */}
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2">
              <button
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-black text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                disabled={activeStep === 0}
                onClick={() => setActiveStep((prev) => Math.max(0, prev - 1))}
                type="button"
              >
                <ChevronLeft size={14} aria-hidden="true" />
                <span>ก่อนหน้า</span>
              </button>

              <div className="flex items-center gap-1.5" role="tablist" aria-label="เลือกขั้นตอน">
                {guide.steps.map((step, index) => {
                  const isActive = index === activeStep;
                  return (
                    <button
                      aria-label={`ขั้นตอนที่ ${index + 1}: ${step.title}`}
                      aria-selected={isActive}
                      className={`h-8 w-8 rounded-xl text-xs font-black transition ${
                        isActive
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                      key={step.title}
                      onClick={() => setActiveStep(index)}
                      role="tab"
                      type="button"
                    >
                      {index + 1}
                    </button>
                  );
                })}
              </div>

              <button
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-black text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                disabled={activeStep === guide.steps.length - 1}
                onClick={() => setActiveStep((prev) => Math.min(guide.steps.length - 1, prev + 1))}
                type="button"
              >
                <span>ถัดไป</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>

            {/* Pro Tip */}
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs">
              <Lightbulb className="mt-0.5 shrink-0 text-amber-600" size={16} aria-hidden="true" />
              <div>
                <p className="font-black text-amber-900">เคล็ดลับแนะนำ</p>
                <p className="mt-0.5 font-medium leading-relaxed text-amber-950/90">{guide.proTip}</p>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Steps 1-4 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                ลำดับขั้นตอนการใช้งาน (1 → 4)
              </p>
              <span className="text-[11px] font-bold text-slate-400">คลิกแต่ละข้อเพื่อดูภาพประกอบ</span>
            </div>

            <div className="space-y-2.5">
              {guide.steps.map((step, index) => {
                const isActive = index === activeStep;
                return (
                  <button
                    className={`w-full rounded-2xl border p-3.5 text-left transition ${
                      isActive
                        ? 'border-emerald-500 bg-emerald-50/60 shadow-sm ring-1 ring-emerald-400/30'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/80'
                    }`}
                    key={step.title}
                    onClick={() => setActiveStep(index)}
                    type="button"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black transition ${
                          isActive ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-white'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-slate-950 sm:text-sm">{step.title}</p>
                        <p className="mt-1 text-xs font-medium leading-relaxed text-slate-600">{step.detail}</p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5 sm:px-6">
          <div className="flex items-center gap-2">
            <button
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!hasPrev}
              onClick={() => onNavigateGuide('prev')}
              type="button"
            >
              <ChevronLeft size={14} aria-hidden="true" />
              <span>หัวข้อก่อนหน้า</span>
            </button>
            <span className="text-xs font-bold text-slate-500">
              {currentIndex + 1} / {totalCount}
            </span>
            <button
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!hasNext}
              onClick={() => onNavigateGuide('next')}
              type="button"
            >
              <span>หัวข้อถัดไป</span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showAllGuidesLink ? (
              <ContextLink
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 transition hover:bg-slate-100"
                onClick={onClose}
                to="/app/dashboard?view=help-center"
              >
                <BookOpen size={13} aria-hidden="true" />
                <span>ดูคู่มือทั้งหมด</span>
              </ContextLink>
            ) : null}
            {isCurrentPageGuide ? (
              <button
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-black text-white shadow-xs transition hover:bg-emerald-700"
                onClick={onClose}
                type="button"
              >
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>เริ่มใช้งานหน้านี้</span>
              </button>
            ) : (
              <ContextLink
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-black text-white shadow-xs transition hover:bg-emerald-700"
                onClick={onClose}
                to={guide.href}
              >
                <span>{guide.cta}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </ContextLink>
            )}
            <button
              className="inline-flex h-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-black text-slate-700 transition hover:bg-slate-100"
              onClick={onClose}
              type="button"
            >
              ปิด
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
