import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

type PickerMode = 'date' | 'month';
type PickerVariant = 'calendar' | 'birthdate';

interface ThaiDatePickerProps {
  align?: 'left' | 'right' | 'auto';
  appearance?: 'adaptive' | 'light';
  className?: string;
  disabled?: boolean;
  id?: string;
  max?: string;
  min?: string;
  mode?: PickerMode;
  onValueChange: (value: string) => void;
  value: string;
  variant?: PickerVariant;
}

const thaiMonths = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];
const thaiShortMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thaiWeekdays = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function parseValue(value: string, mode: PickerMode) {
  const match = value.match(mode === 'month' ? /^(\d{4})-(\d{2})$/ : /^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = mode === 'date' ? Number(match[3]) : 1;
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { day, month, year };
}

function formatDisplay(value: string, mode: PickerMode) {
  const parsed = parseValue(value, mode);
  if (!parsed) return mode === 'month' ? 'เลือกเดือน' : 'เลือกวันที่';
  const buddhistYear = parsed.year + 543;
  return mode === 'month'
    ? `${thaiMonths[parsed.month]} ${buddhistYear}`
    : `${parsed.day} ${thaiMonths[parsed.month]} ${buddhistYear}`;
}

function isAllowed(value: string, min?: string, max?: string) {
  return (!min || value >= min) && (!max || value <= max);
}

function getDaysInMonth(ceYear: number, oneBasedMonth: number): number {
  return new Date(ceYear, oneBasedMonth, 0).getDate();
}

function parseQuickThaiDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let day = 0;
  let month = 0;
  let year = 0;

  const sepMatch = trimmed.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (sepMatch) {
    day = Number(sepMatch[1]);
    month = Number(sepMatch[2]);
    year = Number(sepMatch[3]);
  } else {
    const compact = trimmed.replace(/\D/g, '');
    if (compact.length !== 8) return null;
    day = Number(compact.slice(0, 2));
    month = Number(compact.slice(2, 4));
    year = Number(compact.slice(4, 8));
  }

  if (year >= 2400) {
    year -= 543;
  }
  if (year < 1900 || year > 2150 || month < 1 || month > 12) return null;
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) return null;

  return `${year}-${pad(month)}-${pad(day)}`;
}

export function ThaiDatePicker({
  align = 'auto',
  appearance = 'adaptive',
  className = '',
  disabled = false,
  id,
  max,
  min,
  mode = 'date',
  onValueChange,
  value,
  variant = 'calendar',
}: ThaiDatePickerProps) {
  const generatedId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = parseValue(value, mode);
  const today = new Date();
  const currentYear = today.getFullYear();

  const [isOpen, setIsOpen] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const [openRight, setOpenRight] = useState(false);
  const [viewMonth, setViewMonth] = useState(selected?.month ?? today.getMonth());
  const [viewYear, setViewYear] = useState(selected?.year ?? currentYear);
  const [quickInput, setQuickInput] = useState('');
  const [quickError, setQuickError] = useState('');
  const [partialDraft, setPartialDraft] = useState<{
    day: string;
    month: string;
    sourceValue: string;
    year: string;
  } | null>(null);

  const adaptiveSurface = appearance === 'adaptive';

  useEffect(() => {
    if (!isOpen) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [isOpen]);

  const yearOptions = useMemo(() => {
    const startYear = variant === 'birthdate' ? currentYear : currentYear + 5;
    const minYear = currentYear - 100;
    const list: number[] = [];
    for (let y = startYear; y >= minYear; y -= 1) {
      list.push(y);
    }
    if (selected && !list.includes(selected.year)) {
      list.push(selected.year);
      list.sort((a, b) => b - a);
    }
    if (!list.includes(viewYear)) {
      list.push(viewYear);
      list.sort((a, b) => b - a);
    }
    return list;
  }, [currentYear, selected, variant, viewYear]);

  const days = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const count = new Date(viewYear, viewMonth + 1, 0).getDate();
    return [...Array(firstWeekday).fill(null), ...Array.from({ length: count }, (_, index) => index + 1)];
  }, [viewMonth, viewYear]);

  function openPicker() {
    if (disabled) return;
    if (!isOpen && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      const estimatedPickerHeight = mode === 'month' ? 250 : 410;
      const estimatedPickerWidth = 336;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setOpenAbove(spaceBelow < estimatedPickerHeight && spaceAbove > spaceBelow);

      if (align === 'right') {
        setOpenRight(true);
      } else if (align === 'left') {
        setOpenRight(false);
      } else {
        const spaceRight = window.innerWidth - rect.left;
        setOpenRight(spaceRight < estimatedPickerWidth || rect.right > window.innerWidth - 120);
      }
    }
    if (selected) {
      setViewMonth(selected.month);
      setViewYear(selected.year);
    } else if (variant === 'birthdate' && !value) {
      setViewYear(currentYear - 10);
    }
    setQuickError('');
    setIsOpen((current) => !current);
  }

  function moveMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewMonth(next.getMonth());
    setViewYear(next.getFullYear());
  }

  function chooseMonth(month: number) {
    const nextValue = `${viewYear}-${pad(month + 1)}`;
    if (!isAllowed(nextValue, min, max)) return;
    onValueChange(nextValue);
    setViewMonth(month);
    setIsOpen(false);
  }

  function chooseDay(day: number) {
    const nextValue = `${viewYear}-${pad(viewMonth + 1)}-${pad(day)}`;
    if (!isAllowed(nextValue, min, max)) return;
    setPartialDraft(null);
    onValueChange(nextValue);
    setIsOpen(false);
  }

  function applyQuickInput() {
    const iso = parseQuickThaiDate(quickInput);
    if (!iso) {
      setQuickError('รูปแบบวันที่ไม่ถูกต้อง (ตัวอย่าง: 15/05/2558)');
      return;
    }
    if (!isAllowed(iso, min, max)) {
      setQuickError('วันที่อยู่นอกช่วงที่อนุญาต');
      return;
    }
    const parsed = parseValue(iso, 'date');
    if (parsed) {
      setViewMonth(parsed.month);
      setViewYear(parsed.year);
    }
    setPartialDraft(null);
    setQuickError('');
    setQuickInput('');
    onValueChange(iso);
    setIsOpen(false);
  }

  function pickToday() {
    const iso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    if (!isAllowed(iso, min, max)) return;
    setPartialDraft(null);
    setViewMonth(today.getMonth());
    setViewYear(today.getFullYear());
    onValueChange(iso);
    setIsOpen(false);
  }

  // Birthdate 3-dropdown state (resets automatically whenever `value` changes externally)
  const activeDraft = partialDraft && partialDraft.sourceValue === value ? partialDraft : null;
  const draftDay = activeDraft ? activeDraft.day : selected ? String(selected.day) : '';
  const draftMonth = activeDraft ? activeDraft.month : selected ? String(selected.month + 1) : '';
  const draftYear = activeDraft ? activeDraft.year : selected ? String(selected.year) : '';

  const maxDayForBirthdate = useMemo(() => {
    const m = Number(draftMonth);
    if (!m || m < 1 || m > 12) return 31;
    const y = Number(draftYear) || 2024; // default leap year when year not chosen yet so Feb 29 remains selectable
    return getDaysInMonth(y, m);
  }, [draftMonth, draftYear]);

  function handleBirthdatePartChange(part: 'day' | 'month' | 'year', nextPartValue: string) {
    const base = {
      day: draftDay,
      month: draftMonth,
      sourceValue: value,
      year: draftYear,
      [part]: nextPartValue,
    };

    if (!nextPartValue) {
      setPartialDraft(value ? { ...base, sourceValue: '' } : base);
      if (value) onValueChange('');
      return;
    }

    const mNum = Number(base.month);
    const yNum = Number(base.year);
    if (base.day && mNum >= 1 && mNum <= 12) {
      const cap = getDaysInMonth(yNum || 2024, mNum);
      if (Number(base.day) > cap) {
        base.day = String(cap);
      }
    }

    if (base.day && base.month && base.year) {
      const iso = `${base.year}-${pad(Number(base.month))}-${pad(Number(base.day))}`;
      if (isAllowed(iso, min, max)) {
        setPartialDraft(null);
        setViewYear(Number(base.year));
        setViewMonth(Number(base.month) - 1);
        onValueChange(iso);
        return;
      }
    }

    setPartialDraft(base);
  }

  const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const todayAllowed = isAllowed(todayIso, min, max);

  const selectClassName =
    appearance === 'light'
      ? 'h-full w-full rounded-xl border-2 border-[#DCE3D7] bg-[#FAFBF8] px-2.5 text-sm font-semibold text-[#1C342B] outline-none transition focus:border-[#2F7D5B] focus:bg-white focus:ring-4 focus:ring-[#2F7D5B]/15 disabled:cursor-not-allowed disabled:opacity-60'
      : 'nexus-field h-full w-full px-2.5 text-sm font-bold bg-white dark:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60';

  const calendarButtonClassName =
    appearance === 'light'
      ? 'inline-flex h-full shrink-0 items-center justify-center rounded-xl border-2 border-[#DCE3D7] bg-[#FAFBF8] px-3 text-[#2F7D5B] outline-none transition hover:border-[#2F7D5B] hover:bg-white disabled:cursor-not-allowed disabled:opacity-60'
      : 'nexus-field inline-flex h-full shrink-0 items-center justify-center px-2.5 text-cyan-700 dark:text-cyan-400 disabled:cursor-not-allowed disabled:opacity-60';

  const popupSelectClassName = `rounded-lg border px-1.5 py-1 text-xs font-black outline-none ${
    adaptiveSurface
      ? 'border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
      : 'border-slate-200 bg-slate-50 text-slate-900'
  }`;

  return (
    <div className="relative" ref={rootRef}>
      {variant === 'birthdate' && mode === 'date' ? (
        <div className={`grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.45fr)_minmax(0,1.15fr)_auto] items-center gap-1.5 ${className || 'h-11'}`}>
          <select
            aria-label="วันเกิด"
            className={selectClassName}
            disabled={disabled}
            id={id || generatedId}
            onChange={(e) => handleBirthdatePartChange('day', e.target.value)}
            value={draftDay}
          >
            <option value="">วัน</option>
            {Array.from({ length: maxDayForBirthdate }, (_, idx) => idx + 1).map((d) => (
              <option key={d} value={String(d)}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="เดือนเกิด"
            className={selectClassName}
            disabled={disabled}
            onChange={(e) => handleBirthdatePartChange('month', e.target.value)}
            value={draftMonth}
          >
            <option value="">เดือน</option>
            {thaiMonths.map((label, idx) => (
              <option key={label} value={String(idx + 1)}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="ปีเกิด พ.ศ."
            className={selectClassName}
            disabled={disabled}
            onChange={(e) => handleBirthdatePartChange('year', e.target.value)}
            value={draftYear}
          >
            <option value="">พ.ศ.</option>
            {yearOptions.map((y) => (
              <option key={y} value={String(y)}>
                พ.ศ. {y + 543}
              </option>
            ))}
          </select>

          <button
            aria-expanded={isOpen}
            aria-haspopup="dialog"
            aria-label="เปิดปฏิทินหรือพิมพ์วันที่เร็ว"
            className={calendarButtonClassName}
            disabled={disabled}
            onClick={openPicker}
            title="เปิดปฏิทิน / พิมพ์วันที่เร็ว"
            type="button"
          >
            <CalendarDays size={17} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <button
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          className={`nexus-field inline-flex w-full items-center justify-between gap-3 text-left font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
          disabled={disabled}
          id={id || generatedId}
          onClick={openPicker}
          type="button"
        >
          <span className={value ? 'font-black text-slate-900 dark:text-slate-100' : 'text-slate-400'}>
            {formatDisplay(value, mode)}
          </span>
          <CalendarDays className="shrink-0 text-cyan-700 dark:text-cyan-400" size={18} aria-hidden="true" />
        </button>
      )}

      {isOpen ? (
        <div
          aria-label={mode === 'month' ? 'เลือกเดือนแบบไทย' : 'เลือกวันที่แบบไทย'}
          className={`absolute z-[100] w-[min(21.5rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-[0_24px_70px_rgba(2,8,23,0.22)] ${openAbove ? 'bottom-full mb-2' : 'top-full mt-2'} ${openRight ? 'right-0' : 'left-0'} ${adaptiveSurface ? 'dark:border-slate-700 dark:bg-slate-900 dark:text-white' : ''}`}
          role="dialog"
        >
          <div className="flex items-center justify-between gap-1.5">
            {mode === 'date' ? (
              <button
                aria-label="เดือนก่อนหน้า"
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl hover:bg-slate-100 ${adaptiveSurface ? 'dark:hover:bg-slate-800' : ''}`}
                onClick={() => moveMonth(-1)}
                type="button"
              >
                <ChevronLeft size={18} />
              </button>
            ) : (
              <button
                aria-label="ปีก่อนหน้า"
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl hover:bg-slate-100 ${adaptiveSurface ? 'dark:hover:bg-slate-800' : ''}`}
                onClick={() => setViewYear((year) => year - 1)}
                type="button"
              >
                <ChevronLeft size={18} />
              </button>
            )}

            {mode === 'date' ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <select
                  aria-label="เลือกเดือน"
                  className={popupSelectClassName}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  value={viewMonth}
                >
                  {thaiMonths.map((label, idx) => (
                    <option key={label} value={idx}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="เลือกปี พ.ศ."
                  className={popupSelectClassName}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  value={viewYear}
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y + 543}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <select
                aria-label="เลือกปี พ.ศ."
                className={popupSelectClassName}
                onChange={(e) => setViewYear(Number(e.target.value))}
                value={viewYear}
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    พ.ศ. {y + 543}
                  </option>
                ))}
              </select>
            )}

            {mode === 'date' ? (
              <button
                aria-label="เดือนถัดไป"
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl hover:bg-slate-100 ${adaptiveSurface ? 'dark:hover:bg-slate-800' : ''}`}
                onClick={() => moveMonth(1)}
                type="button"
              >
                <ChevronRight size={18} />
              </button>
            ) : (
              <button
                aria-label="ปีถัดไป"
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl hover:bg-slate-100 ${adaptiveSurface ? 'dark:hover:bg-slate-800' : ''}`}
                onClick={() => setViewYear((year) => year + 1)}
                type="button"
              >
                <ChevronRight size={18} />
              </button>
            )}
          </div>

          {mode === 'month' ? (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {thaiShortMonths.map((label, month) => {
                const optionValue = `${viewYear}-${pad(month + 1)}`;
                const active = selected?.year === viewYear && selected.month === month;
                return (
                  <button
                    className={`rounded-xl px-2 py-3 text-sm font-bold transition ${active ? 'bg-cyan-700 text-white' : `bg-slate-50 hover:bg-cyan-50 hover:text-cyan-800 ${adaptiveSurface ? 'dark:bg-slate-800 dark:hover:bg-slate-700' : ''}`} disabled:opacity-30`}
                    disabled={!isAllowed(optionValue, min, max)}
                    key={label}
                    onClick={() => chooseMonth(month)}
                    type="button"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-7 text-center text-[11px] font-bold text-slate-500">
                {thaiWeekdays.map((weekday) => (
                  <span className="py-2" key={weekday}>
                    {weekday}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {days.map((day, index) => {
                  if (!day) return <span key={`blank-${index}`} />;
                  const optionValue = `${viewYear}-${pad(viewMonth + 1)}-${pad(day)}`;
                  const active = value === optionValue;
                  const isToday =
                    today.getFullYear() === viewYear && today.getMonth() === viewMonth && today.getDate() === day;
                  return (
                    <button
                      aria-label={`${day} ${thaiMonths[viewMonth]} ${viewYear + 543}`}
                      className={`grid aspect-square place-items-center rounded-lg text-sm font-bold transition ${active ? 'bg-cyan-700 text-white' : isToday ? 'bg-cyan-50 text-cyan-800 ring-1 ring-cyan-200' : `hover:bg-slate-100 ${adaptiveSurface ? 'dark:hover:bg-slate-800' : ''}`} disabled:opacity-25`}
                      disabled={!isAllowed(optionValue, min, max)}
                      key={day}
                      onClick={() => chooseDay(day)}
                      type="button"
                    >
                      {day}
                    </button>
                  );
                })}
              </div>

              <div className={`mt-3 border-t pt-2.5 ${adaptiveSurface ? 'border-slate-200 dark:border-slate-700' : 'border-slate-200'}`}>
                <div className="flex items-center gap-1.5">
                  <input
                    aria-label="พิมพ์วันที่เร็ว รูปแบบ วัน/เดือน/พ.ศ."
                    className={`h-8 min-w-0 flex-1 rounded-lg border px-2.5 text-xs font-semibold outline-none ${
                      adaptiveSurface
                        ? 'border-slate-200 bg-slate-50 text-slate-900 focus:border-cyan-600 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-cyan-600'
                    }`}
                    onChange={(e) => {
                      setQuickInput(e.target.value);
                      if (quickError) setQuickError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        applyQuickInput();
                      }
                    }}
                    placeholder="พิมพ์เร็ว เช่น 15/05/2558"
                    type="text"
                    value={quickInput}
                  />
                  <button
                    className="h-8 shrink-0 rounded-lg bg-slate-900 px-2.5 text-[11px] font-black text-white hover:bg-slate-800"
                    onClick={applyQuickInput}
                    type="button"
                  >
                    ตกลง
                  </button>
                  {todayAllowed && variant !== 'birthdate' ? (
                    <button
                      className="h-8 shrink-0 rounded-lg border border-cyan-200 bg-cyan-50 px-2.5 text-[11px] font-black text-cyan-800 hover:bg-cyan-100"
                      onClick={pickToday}
                      type="button"
                    >
                      วันนี้
                    </button>
                  ) : null}
                </div>
                {quickError ? <p className="mt-1 text-[11px] font-bold text-rose-600">{quickError}</p> : null}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
