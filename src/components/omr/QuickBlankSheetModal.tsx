import { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type {
  AnswerSheetConfig,
  AnswerSheetLayout,
  AnswerSheetThemeColor,
  ChoiceLabelType,
  StudentIdFormat,
} from '../../types/omr';
import { PrintableAnswerSheet } from './PrintableAnswerSheet';

interface QuickBlankSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  schoolName?: string;
}

const QUESTION_PRESETS = [10, 15, 20, 30, 40, 50, 60, 100] as const;

const THEME_OPTIONS: Array<{
  value: AnswerSheetThemeColor;
  label: string;
  swatch: string;
}> = [
  { value: 'slate', label: 'ขาว-ดำ', swatch: 'bg-slate-900' },
  { value: 'navy', label: 'น้ำเงิน', swatch: 'bg-blue-900' },
  { value: 'emerald', label: 'เขียวมิ้นต์', swatch: 'bg-emerald-800' },
  { value: 'burgundy', label: 'เลือดหมู', swatch: 'bg-[#701a2b]' },
];

export function QuickBlankSheetModal({
  isOpen,
  onClose,
  schoolName,
}: QuickBlankSheetModalProps) {
  const [totalQuestions, setTotalQuestions] = useState<number>(20);
  const [customCountDraft, setCustomCountDraft] = useState<string | null>(null);
  const [layout, setLayout] = useState<AnswerSheetLayout>('eco_half');
  const [choicesCount, setChoicesCount] = useState<3 | 4 | 5>(4);
  const [choiceLabelType, setChoiceLabelType] = useState<ChoiceLabelType>('THAI');
  const [studentIdFormat, setStudentIdFormat] = useState<StudentIdFormat>('roll_number');
  const [themeColor, setThemeColor] = useState<AnswerSheetThemeColor>('slate');
  const [includeSchoolName, setIncludeSchoolName] = useState<boolean>(false);
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const previewRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPrintNotice(null);
    const prevFocus = document.activeElement;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (prevFocus instanceof HTMLElement && prevFocus.isConnected) {
        prevFocus.focus();
      }
    };
  }, [isOpen, onClose]);

  const effectiveLayout: AnswerSheetLayout = totalQuestions > 60 ? 'single_full' : layout;

  const blankConfig = useMemo<AnswerSheetConfig>(() => {
    const answerKeys: Record<number, string> = {};
    const pointsPerQuestion: Record<number, number> = {};
    for (let q = 1; q <= totalQuestions; q += 1) {
      answerKeys[q] = 'A';
      pointsPerQuestion[q] = 1;
    }

    return {
      id: `quick-blank-${totalQuestions}-${effectiveLayout}`,
      title: 'กระดาษคำตอบ (Answer Sheet)',
      subjectName: '',
      examDate: '',
      academicYear: '',
      term: '',
      roomName: '',
      schoolName: includeSchoolName && schoolName ? schoolName : '',
      isUniversalRoom: true,
      blankHeader: true,
      showQrCode: false,
      instructions: 'ใช้ดินสอ 2B หรือปากกาดำระบายให้เต็มวงกลม',
      totalQuestions,
      choicesCount,
      choiceLabelType,
      layout: effectiveLayout,
      studentIdFormat,
      answerKeys,
      pointsPerQuestion,
      totalScore: totalQuestions,
      themeColor,
      examSet: '01',
    };
  }, [
    totalQuestions,
    effectiveLayout,
    choicesCount,
    choiceLabelType,
    studentIdFormat,
    themeColor,
    includeSchoolName,
    schoolName,
  ]);

  if (!isOpen) return null;

  const handleQuestionCountSelect = (nextCount: number) => {
    const safe = Math.max(1, Math.min(100, Math.round(nextCount)));
    setTotalQuestions(safe);
    if (safe > 60) {
      setLayout('single_full');
    }
  };

  const handlePrint = () => {
    setPrintNotice(null);
    const pages = previewRef.current?.querySelectorAll('.omr-a4-page');
    if (!pages || pages.length === 0) {
      window.print();
      return;
    }

    const printWin = window.open('', '_blank', 'width=920,height=1080');
    if (!printWin) {
      setPrintNotice('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up เพื่อพิมพ์กระดาษคำตอบ');
      return;
    }

    const pagesHtml = Array.from(pages)
      .map((el) => el.outerHTML)
      .join('\n');
    const fontOrigin =
      window.location?.origin && window.location.origin !== 'null'
        ? window.location.origin
        : '';

    const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>กระดาษคำตอบกลาง OMR (${totalQuestions} ข้อ)</title>
  <style>
    @font-face { font-family: 'TH Sarabun New'; font-style: normal; font-weight: 400; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun.ttf') format('truetype'); }
    @font-face { font-family: 'TH Sarabun New'; font-style: normal; font-weight: 700; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-Bold.ttf') format('truetype'); }
    @font-face { font-family: 'TH Sarabun New'; font-style: italic; font-weight: 400; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-Italic.ttf') format('truetype'); }
    @font-face { font-family: 'TH Sarabun New'; font-style: italic; font-weight: 700; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-BoldItalic.ttf') format('truetype'); }
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #f1f5f9;
      font-family: 'TH Sarabun New', 'TH SarabunPSK', 'Sarabun', Tahoma, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .no-print {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 20px;
      background: #1f2924;
      color: #ffffff;
      font-family: system-ui, -apple-system, 'Anuphan', sans-serif;
      font-size: 13px;
      font-weight: 700;
    }
    .no-print button {
      border: 0;
      border-radius: 9999px;
      background: #2f7d5b;
      color: #ffffff;
      padding: 8px 18px;
      font-size: 13px;
      font-weight: 800;
      cursor: pointer;
      font-family: inherit;
    }
    .sheet-stack {
      padding: 16px 0 28px;
    }
    .omr-a4-page {
      width: 210mm;
      height: 297mm;
      margin: 0 auto;
      background: #ffffff;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      box-shadow: 0 12px 30px -12px rgba(15, 23, 42, 0.25);
    }
    .omr-a4-page svg {
      display: block;
      width: 100%;
      height: auto;
    }
    .omr-eco-cut-line {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 8.5mm;
      border-top: 1px dashed #cbd5e1;
      border-bottom: 1px dashed #cbd5e1;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #94a3b8;
    }
    @media print {
      html, body { background: #ffffff; }
      .no-print { display: none !important; }
      .sheet-stack { padding: 0; }
      .omr-a4-page {
        width: 210mm;
        height: 296.5mm;
        box-shadow: none;
        break-inside: avoid;
        page-break-inside: avoid;
        page-break-after: always;
        break-after: page;
      }
      .omr-a4-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <span>กระดาษคำตอบแบบกลาง OMR (${totalQuestions} ข้อ · ${effectiveLayout === 'eco_half' ? 'ครึ่ง A4 ได้ 2 ใบ/แผ่น' : 'เต็มแผ่น A4'})</span>
    <button onclick="window.print()">สั่งพิมพ์ / บันทึก PDF</button>
  </div>
  <div class="sheet-stack">${pagesHtml}</div>
  <script>
    window.addEventListener('load', () => {
      const waitFonts = document.fonts && document.fonts.ready
        ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))])
        : Promise.resolve();
      waitFonts.then(() => {
        setTimeout(() => {
          try { window.print(); } catch (e) {}
        }, 120);
      });
    });
  </script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-blank-sheet-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[#e5dfd2] bg-[#fffcf7] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#ebe3d4] bg-[#fffaf0] px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#bfe0cd] bg-[#eaf5ef] text-[#1c573d]">
              <Printer size={18} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="quick-blank-sheet-title"
                className="truncate text-base font-extrabold text-[#1f2924]"
              >
                พิมพ์กระดาษคำตอบด่วน (แบบกลาง)
              </h2>
              <p className="truncate text-xs font-medium text-[#5c6f64]">
                ไม่ระบุวิชา วันที่ ภาคเรียน หรือห้องเรียน — ใช้ได้กับทุกวิชาและสแกนตรวจ OMR ได้ทันที
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างพิมพ์กระดาษคำตอบด่วน"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#5c6861] transition hover:bg-[#f2ece0]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12 lg:p-5">
          {/* Controls Column */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-[#e7e1d5] bg-white p-4 space-y-4">
              {/* Total Questions */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#1f2924]">จำนวนข้อสอบ</span>
                  <span className="rounded-full bg-[#eaf5ef] px-2.5 py-0.5 text-[11px] font-extrabold text-[#1c573d]">
                    {totalQuestions} ข้อ
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {QUESTION_PRESETS.map((presetCount) => (
                    <button
                      key={presetCount}
                      type="button"
                      onClick={() => handleQuestionCountSelect(presetCount)}
                      className={`h-8 rounded-full border text-xs font-extrabold transition ${
                        totalQuestions === presetCount
                          ? 'border-[#2f7d5b] bg-[#2f7d5b] text-white'
                          : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861] hover:bg-[#eaf5ef]'
                      }`}
                    >
                      {presetCount} ข้อ
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] font-bold text-[#6e7b73]">หรือระบุจำนวนข้อเอง:</span>
                  <input
                    aria-label="จำนวนข้อสอบกำหนดเองสำหรับกระดาษคำตอบด่วน"
                    type="number"
                    min={1}
                    max={100}
                    value={customCountDraft ?? String(totalQuestions)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCustomCountDraft(raw);
                      const num = Number(raw);
                      if (raw.trim() && Number.isFinite(num) && num >= 1) {
                        handleQuestionCountSelect(num);
                      }
                    }}
                    onBlur={() => setCustomCountDraft(null)}
                    className="h-8 w-20 rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-2 text-center text-xs font-extrabold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                  />
                  <span className="text-[11px] font-semibold text-[#75827a]">(1–100 ข้อ)</span>
                </div>
              </div>

              {/* Paper Layout */}
              <div className="border-t border-[#f0ece3] pt-3.5">
                <span className="block text-xs font-extrabold text-[#1f2924]">ขนาดกระดาษ A4</span>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={totalQuestions > 60}
                    onClick={() => setLayout('eco_half')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition disabled:cursor-not-allowed disabled:opacity-45 ${
                      effectiveLayout === 'eco_half'
                        ? 'border-[#2f7d5b] bg-[#eaf5ef] text-[#1c573d]'
                        : 'border-[#e5e8e1] bg-[#fafbf9] text-[#4c5751]'
                    }`}
                  >
                    <span className="block font-extrabold">ครึ่งแผ่น A4</span>
                    <span className="block text-[10.5px] font-medium opacity-80">ประหยัด 2 ใบ/แผ่น</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayout('single_full')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                      effectiveLayout === 'single_full'
                        ? 'border-[#2f7d5b] bg-[#eaf5ef] text-[#1c573d]'
                        : 'border-[#e5e8e1] bg-[#fafbf9] text-[#4c5751]'
                    }`}
                  >
                    <span className="block font-extrabold">เต็มแผ่น A4</span>
                    <span className="block text-[10.5px] font-medium opacity-80">1 ใบ/แผ่น วงกลมใหญ่</span>
                  </button>
                </div>
              </div>

              {/* Choices Count & Labels */}
              <div className="grid grid-cols-2 gap-3 border-t border-[#f0ece3] pt-3.5">
                <div>
                  <span className="block text-xs font-extrabold text-[#1f2924]">จำนวนตัวเลือก</span>
                  <div className="mt-2 flex gap-1.5">
                    {([4, 5] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setChoicesCount(cnt)}
                        className={`h-8 flex-1 rounded-full border text-xs font-extrabold transition ${
                          choicesCount === cnt
                            ? 'border-[#2f7d5b] bg-[#2f7d5b] text-white'
                            : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861]'
                        }`}
                      >
                        {cnt} ข้อ
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-extrabold text-[#1f2924]">อักษรตัวเลือก</span>
                  <div className="mt-2 flex gap-1">
                    {(
                      [
                        { value: 'THAI', label: 'ก ข ค' },
                        { value: 'ABCD', label: 'A B C' },
                        { value: 'NUMERIC', label: '1 2 3' },
                      ] as Array<{ value: ChoiceLabelType; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setChoiceLabelType(opt.value)}
                        className={`h-8 flex-1 rounded-full border text-[11px] font-extrabold transition ${
                          choiceLabelType === opt.value
                            ? 'border-[#2f7d5b] bg-[#eaf5ef] text-[#1c573d]'
                            : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Student ID Format */}
              <div className="border-t border-[#f0ece3] pt-3.5">
                <span className="block text-xs font-extrabold text-[#1f2924]">ช่องฝนรหัสนักเรียน</span>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { value: 'roll_number', label: 'เลขที่ (2 หลัก)' },
                      { value: 'student_code', label: 'รหัส (5 หลัก)' },
                      { value: 'none', label: 'ไม่ระบุรหัส' },
                    ] as Array<{ value: StudentIdFormat; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setStudentIdFormat(opt.value)}
                      className={`h-8 rounded-full border px-2 text-[11px] font-extrabold transition ${
                        studentIdFormat === opt.value
                          ? 'border-[#2f7d5b] bg-[#eaf5ef] text-[#1c573d]'
                          : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Theme Color & Optional School Name */}
              <div className="space-y-3 border-t border-[#f0ece3] pt-3.5">
                <div>
                  <span className="block text-xs font-extrabold text-[#1f2924]">โทนสีหมึกพิมพ์</span>
                  <div className="mt-2 grid grid-cols-4 gap-1.5">
                    {THEME_OPTIONS.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => setThemeColor(t.value)}
                        className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-2 text-[11px] font-bold transition ${
                          themeColor === t.value
                            ? 'border-[#2f7d5b] bg-[#eaf5ef] text-[#1c573d]'
                            : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861]'
                        }`}
                      >
                        <span className={`h-2.5 w-2.5 rounded-full ${t.swatch}`} />
                        <span>{t.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {schoolName ? (
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#ece7dc] bg-[#faf8f3] px-3 py-2">
                    <span className="text-xs font-bold text-[#4c5751]">
                      แสดงชื่อโรงเรียนบนหัวกระดาษ
                    </span>
                    <input
                      type="checkbox"
                      checked={includeSchoolName}
                      onChange={(e) => setIncludeSchoolName(e.target.checked)}
                      className="h-4 w-4 accent-[#2f7d5b]"
                    />
                  </label>
                ) : null}
              </div>
            </div>

            {printNotice ? (
              <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                {printNotice}
              </p>
            ) : null}

            <button
              type="button"
              onClick={handlePrint}
              className="exam-bank-cta-primary w-full"
            >
              <Printer size={16} aria-hidden="true" />
              <span>สั่งพิมพ์กระดาษคำตอบ (Print A4)</span>
            </button>
          </div>

          {/* Live A4 Preview Column */}
          <div className="flex flex-col rounded-2xl border border-[#e3ded3] bg-[#f3efe7] p-3 lg:col-span-7">
            <div className="mb-2 flex items-center justify-between px-1 text-[11px] font-bold text-[#5c6b62]">
              <span>ตัวอย่างหน้ากระดาษจริง (A4)</span>
              <span>
                {totalQuestions} ข้อ · {effectiveLayout === 'eco_half' ? 'ครึ่งแผ่น A4 (2 ใบ/แผ่น)' : 'เต็มแผ่น A4'}
              </span>
            </div>
            <div className="flex-1 overflow-auto rounded-xl bg-slate-200/70 p-3">
              <div
                ref={previewRef}
                className="mx-auto w-full max-w-[520px] [&_.omr-a4-page]:!w-full [&_.omr-a4-page]:!h-auto [&_.omr-a4-page]:aspect-[210/297]"
              >
                <PrintableAnswerSheet config={blankConfig} isMiniPreview />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
