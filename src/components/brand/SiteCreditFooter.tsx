import { Link } from 'react-router-dom';

interface SiteCreditFooterProps {
  className?: string;
  variant?: 'light' | 'dark';
}

export function SiteCreditFooter({
  className = '',
  variant = 'light',
}: SiteCreditFooterProps) {
  const isDark = variant === 'dark';

  return (
    <footer
      className={`no-print print:hidden w-full border-t py-3 text-center text-xs font-semibold tracking-wide ${
        isDark
          ? 'border-white/10 bg-[#152821] text-slate-300/80'
          : 'border-[#DCE3D7]/70 bg-transparent text-[#5A6F64]'
      } ${className}`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-4">
        <span>© {new Date().getFullYear()} ClassCare 360</span>
        <span className={isDark ? 'text-white/25' : 'text-[#5A6F64]/40'} aria-hidden="true">
          ·
        </span>
        <span>
          Crafted with care by{' '}
          <strong className={isDark ? 'font-black text-emerald-200' : 'font-black text-[#1C342B]'}>
            MIKPURINUT
          </strong>
        </span>
        <span className={isDark ? 'text-white/25' : 'text-[#5A6F64]/40'} aria-hidden="true">
          ·
        </span>
        <Link
          to="/privacy"
          className={`inline-flex min-h-10 items-center px-1.5 py-2 ${isDark ? 'hover:text-white hover:underline' : 'hover:text-[#1C342B] hover:underline'}`}
        >
          นโยบายความเป็นส่วนตัว
        </Link>
        <span className={isDark ? 'text-white/25' : 'text-[#5A6F64]/40'} aria-hidden="true">
          ·
        </span>
        <Link
          to="/terms"
          className={`inline-flex min-h-10 items-center px-1.5 py-2 ${isDark ? 'hover:text-white hover:underline' : 'hover:text-[#1C342B] hover:underline'}`}
        >
          ข้อกำหนดการใช้งาน
        </Link>
      </div>
    </footer>
  );
}
