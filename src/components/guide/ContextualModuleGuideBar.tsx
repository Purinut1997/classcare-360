import { BookOpen, ChevronRight, CircleHelp, X } from 'lucide-react';

import { ContextLink } from '../navigation/ContextLink';
import type { HelpGuideItem } from './helpGuideData';

interface ContextualModuleGuideBarProps {
  activeLabel: string;
  guides: HelpGuideItem[];
  onSelectGuide: (guideId: string) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

export function ContextualModuleGuideBar({
  activeLabel,
  guides,
  onSelectGuide,
  isCollapsed,
  onToggleCollapse,
}: ContextualModuleGuideBarProps) {
  if (guides.length === 0 || isCollapsed) {
    return null;
  }

  return (
    <section
      aria-label={`คู่มือการใช้งาน${activeLabel}`}
      className="no-print print:hidden mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/65 px-3.5 py-2 text-xs shadow-2xs lg:mx-6"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-2.5 py-1 text-[11px] font-black text-white shadow-2xs">
          <CircleHelp size={13} aria-hidden="true" />
          <span>คู่มือหน้านี้</span>
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {guides.map((guide) => {
            const Icon = guide.icon;
            return (
              <button
                className="group inline-flex items-center gap-1.5 rounded-xl border border-emerald-200/90 bg-white px-2.5 py-1 text-left text-[11px] font-black text-slate-800 shadow-2xs transition hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-emerald-50/40"
                key={guide.id}
                onClick={() => onSelectGuide(guide.id)}
                type="button"
              >
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md ${guide.iconTone}`}>
                  <Icon size={11} aria-hidden="true" />
                </span>
                <span className="max-w-[230px] truncate">{guide.title}</span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">
                  1–4
                </span>
                <ChevronRight className="text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-emerald-700" size={12} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <ContextLink
          className="hidden items-center gap-1 rounded-xl border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-black text-emerald-800 transition hover:bg-emerald-100/70 sm:inline-flex"
          to="/app/dashboard?view=help-center"
        >
          <BookOpen size={12} aria-hidden="true" />
          <span>คู่มือทั้งหมด</span>
        </ContextLink>
        <button
          aria-label="ซ่อนแถบคู่มือหน้านี้"
          className="inline-flex h-7 items-center gap-1 rounded-xl border border-transparent px-2 text-[11px] font-bold text-slate-500 transition hover:border-slate-200 hover:bg-white hover:text-slate-800"
          onClick={onToggleCollapse}
          title="ซ่อนแถบคู่มือหน้านี้ (เปิดใหม่ได้จากปุ่ม คู่มือหน้านี้ ด้านบน)"
          type="button"
        >
          <X size={13} aria-hidden="true" />
          <span className="hidden md:inline">ซ่อนแถบ</span>
        </button>
      </div>
    </section>
  );
}
