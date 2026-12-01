import {
  Award,
  BarChart3,
  Bell,
  Bot,
  CalendarDays,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  DatabaseZap,
  Dice5,
  FileCheck2,
  FileSpreadsheet,
  FolderKanban,
  GraduationCap,
  HardDrive,
  Heart,
  HeartPulse,
  HelpCircle,
  Home,
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  PiggyBank,
  Printer,
  QrCode,
  RotateCcw,
  School,
  Send,
  Smartphone,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';

import type { GuideIllustrationKey } from './helpGuideData';

interface HelpGuideIllustrationProps {
  illustration: GuideIllustrationKey;
  activeStep: number;
  stepTitle: string;
  highlightLabel: string;
}

function StepPin({ step, active }: { step: number; active: boolean }) {
  return (
    <span
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black transition ${
        active ? 'bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-200' : 'bg-slate-200 text-slate-600'
      }`}
    >
      {step + 1}
    </span>
  );
}

function zoneClass(activeStep: number, targetStep: number, extra = '') {
  const isActive = activeStep === targetStep;
  return `rounded-xl border p-2.5 transition-all duration-200 ${
    isActive
      ? 'border-emerald-500 bg-white shadow-md ring-2 ring-emerald-400/35 scale-[1.01]'
      : 'border-slate-200/80 bg-white/65 opacity-75'
  } ${extra}`;
}

function WindowMock({
  title,
  activeStep,
  children,
}: {
  title: string;
  activeStep: number;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 via-white to-emerald-50/40 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200/80 bg-white/90 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-400" />
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
          </div>
          <span className="text-[11px] font-black text-slate-700">{title}</span>
        </div>
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800">
          ขั้นตอนที่ {activeStep + 1} / 4
        </span>
      </div>
      <div className="p-3.5">{children}</div>
    </div>
  );
}

export function HelpGuideIllustration({
  illustration,
  activeStep,
  stepTitle,
  highlightLabel,
}: HelpGuideIllustrationProps) {
  const renderCanvas = () => {
    switch (illustration) {
      case 'omr-scanner':
        return (
          <WindowMock activeStep={activeStep} title="OMR Vision 3.0 Scanner">
            <div className="space-y-2.5">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between gap-2')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[11px] font-black text-slate-800">ชุดข้อสอบ ป.5 · ลดทอนเต็ม 5 คะแนน (40 ข้อ)</span>
                </div>
                <span className="rounded-md bg-cyan-100 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800">
                  40 ข้อ
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className={zoneClass(activeStep, 1)}>
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <StepPin active={activeStep === 1} step={1} />
                    <span className="text-[10px] font-black text-slate-700">ช่องทางสแกน 3 แบบ</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-center text-[9px] font-bold text-slate-600">
                    <div className="rounded-lg bg-slate-100 p-1.5">
                      <Camera className="mx-auto mb-0.5 text-cyan-700" size={13} />
                      กล้อง
                    </div>
                    <div className="rounded-lg bg-slate-100 p-1.5">
                      <QrCode className="mx-auto mb-0.5 text-emerald-700" size={13} />
                      มือถือ QR
                    </div>
                    <div className="rounded-lg bg-slate-100 p-1.5">
                      <Upload className="mx-auto mb-0.5 text-indigo-700" size={13} />
                      ชุดภาพ
                    </div>
                  </div>
                </div>

                <div className={zoneClass(activeStep, 2)}>
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <StepPin active={activeStep === 2} step={2} />
                    <span className="text-[10px] font-black text-slate-700">แก้เอียง · มุมบัง · รอยยับ</span>
                  </div>
                  <div className="relative flex h-12 items-center justify-center rounded-lg border border-dashed border-cyan-300 bg-slate-900/90 px-2">
                    <span className="absolute left-1.5 top-1.5 h-2 w-2 rounded-full border border-emerald-400" />
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full border border-emerald-400" />
                    <span className="absolute bottom-1.5 left-1.5 h-2 w-2 rounded-full border border-emerald-400" />
                    <span className="absolute bottom-1.5 right-1.5 h-2 w-2 rounded-full border border-amber-400 bg-amber-400/40" />
                    <span className="text-[9px] font-bold text-emerald-300">Vision 3.0 ล็อกพิกัด 4 มุม ✓</span>
                  </div>
                </div>
              </div>

              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between gap-2')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <div>
                    <p className="text-[11px] font-black text-slate-800">ได้ 34 / 40 คะแนน (85%)</p>
                    <p className="text-[9px] text-slate-500">ไฮไลต์ทวนข้อสงสัย &amp; มีปุ่ม Gemini AI ช่วยอ่าน</p>
                  </div>
                </div>
                <span className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-black text-white">
                  ส่งเข้า ปพ.5
                </span>
              </div>
            </div>
          </WindowMock>
        );

      case 'exam-studio':
        return (
          <WindowMock activeStep={activeStep} title="สตูดิโอข้อสอบ 3 ทาง">
            <div className="space-y-2.5">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[11px] font-black text-slate-800">เลือกโหมด: เฉลยด่วน OMR · พิมพ์โจทย์เต็ม</span>
                </div>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">
                  Quick Paste
                </span>
              </div>

              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[11px] font-black text-slate-800">ข้อ 1–40 · AI ร่างโจทย์ · ข้อแจกฟรี (ฟรี)</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1 text-[9px] font-bold">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">ปรนัย ก–ง / ก–จ</span>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">ข้อฟรี + เฉลยหลายข้อ</span>
                  <span className="rounded bg-sky-100 px-1.5 py-0.5 text-sky-800">คำตอบสั้น 3 ระดับ</span>
                </div>
              </div>

              <div className={zoneClass(activeStep, 2, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[11px] font-black text-slate-800">ตรวจโครงสร้างข้อสอบ &amp; บันทึกลง Exam Bank</span>
                </div>
                <CheckCircle2 className="text-emerald-600" size={15} />
              </div>

              <div className={zoneClass(activeStep, 3)}>
                <div className="mb-1.5 flex items-center gap-1.5">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-700">ปล่อยใช้งานพร้อมกัน 3 ช่องทาง</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center text-[10px] font-black">
                  <div className="rounded-lg bg-cyan-50 p-1.5 text-cyan-800">กระดาษ OMR</div>
                  <div className="rounded-lg bg-emerald-50 p-1.5 text-emerald-800">สอบมือถือ /exam</div>
                  <div className="rounded-lg bg-violet-50 p-1.5 text-violet-800">ควิซสด PIN 6 หลัก</div>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'omr-sheet':
        return (
          <WindowMock activeStep={activeStep} title="ออกแบบ & พิมพ์กระดาษคำตอบ OMR">
            <div className="grid grid-cols-[1.05fr_1fr] gap-2.5">
              <div className="space-y-2">
                <div className={zoneClass(activeStep, 0)}>
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 0} step={0} />
                    <span className="text-[10px] font-black text-slate-800">1–100 ข้อ · 4/5 ชอยส์</span>
                  </div>
                  <p className="mt-1 text-[9px] text-slate-500">กำหนดรหัสชุดข้อสอบ 01–04 กันลอก</p>
                </div>
                <div className={zoneClass(activeStep, 1)}>
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 1} step={1} />
                    <span className="text-[10px] font-black text-slate-800">ครึ่งแผ่น A4 / เต็มแผ่น</span>
                  </div>
                  <p className="mt-1 text-[9px] text-slate-500">พิมพ์ 2 ใบต่อแผ่นสำหรับ 1–40 ข้อ</p>
                </div>
                <div className={zoneClass(activeStep, 2)}>
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 2} step={2} />
                    <span className="text-[10px] font-black text-slate-800">พิมพ์ชื่อ + QR รายคน</span>
                  </div>
                  <p className="mt-1 text-[9px] text-slate-500">ลดปัญหาฝนเลขที่ผิดทั้งห้อง</p>
                </div>
              </div>

              <div className={zoneClass(activeStep, 3, 'flex flex-col justify-between')}>
                <div className="flex items-center justify-between">
                  <StepPin active={activeStep === 3} step={3} />
                  <QrCode className="text-slate-700" size={22} />
                </div>
                <div className="my-2 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-2 text-[9px]">
                  <div className="font-black text-slate-800">ด.ช. ภูมิใจ ใจดี · เลขที่ 12</div>
                  <div className="grid grid-cols-5 gap-1 pt-1 text-center font-bold text-slate-500">
                    <span>1.</span>
                    <span className="rounded-full border border-slate-400">ก</span>
                    <span className="rounded-full bg-slate-800 text-white">ข</span>
                    <span className="rounded-full border border-slate-400">ค</span>
                    <span className="rounded-full border border-slate-400">ง</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 text-center font-bold text-slate-500">
                    <span>2.</span>
                    <span className="rounded-full bg-slate-800 text-white">ก</span>
                    <span className="rounded-full border border-slate-400">ข</span>
                    <span className="rounded-full border border-slate-400">ค</span>
                    <span className="rounded-full border border-slate-400">ง</span>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-1 rounded-lg bg-sky-600 py-1 text-[10px] font-black text-white">
                  <Printer size={12} />
                  <span>พิมพ์ OMR / โจทย์ / เฉลยครู</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'item-analysis':
        return (
          <WindowMock activeStep={activeStep} title="ผลคะแนน & วิเคราะห์รายข้อ (Item Analysis)">
            <div className="space-y-2.5">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[11px] font-black text-slate-800">รวมผล OMR + สอบมือถือ + ควิซสด</span>
                </div>
                <span className="text-[10px] font-bold text-indigo-700">ส่งแล้ว 36/36 คน</span>
              </div>

              <div className={zoneClass(activeStep, 1)}>
                <div className="mb-1 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 1} step={1} />
                    <span className="text-[10px] font-black text-slate-800">Student Scoreboard</span>
                  </div>
                  <span className="text-[9px] font-bold text-emerald-700">เฉลี่ย 78.4%</span>
                </div>
                <div className="space-y-1 text-[9px] text-slate-600">
                  <div className="flex justify-between rounded bg-slate-50 px-2 py-0.5">
                    <span>#1 เลขที่ 4 ด.ญ. กนกวรรณ</span>
                    <strong className="text-emerald-700">39/40 (97.5%)</strong>
                  </div>
                  <div className="flex justify-between rounded bg-slate-50 px-2 py-0.5">
                    <span>#2 เลขที่ 11 ด.ช. ธนกร</span>
                    <strong className="text-slate-800">36/40 (90.0%)</strong>
                  </div>
                </div>
              </div>

              <div className={zoneClass(activeStep, 2)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">ค่าความยากง่ายรายข้อ (p-Value) &amp; ตัวลวง</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[9px] font-bold">
                  <div className="rounded bg-emerald-50 p-1 text-emerald-800">ข้อ 1: p=0.92 (ง่าย)</div>
                  <div className="rounded bg-amber-50 p-1 text-amber-800">ข้อ 8: p=0.55 (พอดี)</div>
                  <div className="rounded bg-rose-50 p-1 text-rose-800">ข้อ 14: p=0.18 (ทวน!)</div>
                </div>
              </div>

              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">Export CSV ปลอดภัย &amp; ซิงก์สมุดเกรด</span>
                </div>
                <span className="rounded-lg bg-emerald-600 px-2 py-1 text-[9px] font-black text-white">
                  ส่งเข้า ปพ.5 ทันที
                </span>
              </div>
            </div>
          </WindowMock>
        );

      case 'ai-exam-blueprint':
        return (
          <WindowMock activeStep={activeStep} title="AI ออกข้อสอบ สพฐ. & Test Blueprint">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">วิชา วิทยาศาสตร์ ป.5 · หน่วยที่ 1–3</span>
                </div>
                <Sparkles className="text-blue-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ตัวชี้วัด ว 1.1 ป.5/1 · ว 1.2 ป.5/2 (เฉลี่ย/กำหนดเอง)</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">ผัง Test Blueprint จำแนกระดับ Bloom</span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center text-[9px] font-bold">
                  <span className="rounded bg-blue-50 py-1 text-blue-800">จำ 20%</span>
                  <span className="rounded bg-sky-50 py-1 text-sky-800">เข้าใจ 30%</span>
                  <span className="rounded bg-emerald-50 py-1 text-emerald-800">ประยุกต์ 30%</span>
                  <span className="rounded bg-violet-50 py-1 text-violet-800">วิเคราะห์ 20%</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">พิมพ์ชุดข้อสอบนักเรียน A4 + เฉลยครู</span>
                </div>
                <Printer className="text-slate-700" size={14} />
              </div>
            </div>
          </WindowMock>
        );

      case 'ai-rubric-remedial':
        return (
          <WindowMock activeStep={activeStep} title="AI รูบริก 4 ระดับ & ข้อสอบซ่อมเสริม">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">แท็บ: เกณฑ์รูบริก 4 ระดับ | ข้อสอบซ่อมเสริม</span>
                </div>
                <FileCheck2 className="text-violet-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ภาระงาน/หัวข้อที่เด็กพลาดบ่อย (1–30 ข้อ)</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">เกณฑ์ 4 ระดับ สพฐ. / โจทย์ดักตัวลวง</span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center text-[9px] font-bold">
                  <span className="rounded bg-emerald-100 py-1 text-emerald-900">4 ดีเยี่ยม</span>
                  <span className="rounded bg-sky-100 py-1 text-sky-900">3 ดี</span>
                  <span className="rounded bg-amber-100 py-1 text-amber-900">2 พอใช้</span>
                  <span className="rounded bg-rose-100 py-1 text-rose-900">1 ปรับปรุง</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">คัดลอกแนบ ปพ.5 หรือพิมพ์ใบงานซ่อมเสริม</span>
                </div>
                <span className="rounded bg-violet-600 px-2 py-0.5 text-[9px] font-black text-white">พร้อมใช้</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'ai-smart-ocr':
        return (
          <WindowMock activeStep={activeStep} title="AI Smart OCR 3 เอกสาร">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">เลือกประเภทเอกสารกระดาษ</span>
                </div>
                <div className="grid grid-cols-3 gap-1 text-center text-[9px] font-bold text-slate-700">
                  <span className="rounded bg-amber-50 p-1">ตารางสอน</span>
                  <span className="rounded bg-emerald-50 p-1">ใบเช็กชื่อ</span>
                  <span className="rounded bg-sky-50 p-1">ใบคะแนน</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 1, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ถ่ายภาพจากสมุด + ปุ่มหมุนภาพ 90°</span>
                </div>
                <RotateCcw className="text-amber-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center justify-between text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 2} step={2} />
                    <span className="font-black text-slate-800">เทียบเลขที่ &amp; เตือนจุดไม่ชัด</span>
                  </div>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-800">ทวน 2 จุด</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ครูตรวจครบแล้วกดยืนยันนำเข้า</span>
                </div>
                <span className="rounded bg-emerald-600 px-2 py-0.5 text-[9px] font-black text-white">บันทึก</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'ai-nong-care':
        return (
          <WindowMock activeStep={activeStep} title="น้องแคร์ AI · Gemini Multimodal">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">Gemini API Key (ฟรี 1,500 ครั้ง/วัน)</span>
                </div>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">Connected</span>
              </div>
              <div className={zoneClass(activeStep, 1, 'flex items-center gap-2')}>
                <StepPin active={activeStep === 1} step={1} />
                <Bot className="text-indigo-600" size={15} />
                <span className="text-[10px] font-black text-slate-800">กดปุ่มกลม "น้องแคร์ AI" จากทุกหน้าจอ</span>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">ถาม: "วันนี้สอนคาบไหนบ้าง?" / "เด็กเสี่ยงขาดเรียน?"</span>
                </div>
                <p className="mt-1 rounded-lg bg-indigo-50 px-2 py-1 text-[9px] font-semibold text-indigo-900">
                  ตอบด้วยข้อมูลจริง 7 มิติของโรงเรียนทันที
                </p>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">Secure Edge Proxy + Context Cache 90 วิ</span>
                </div>
                <span className="text-[9px] font-black text-emerald-700">RLS Safe</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'dashboard-overview':
        return (
          <WindowMock activeStep={activeStep} title="วันนี้ · ภาพรวม · สรุปประจำวัน">
            <div className="grid grid-cols-2 gap-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 0} step={0} />
                  <LayoutDashboard className="text-emerald-600" size={13} />
                  <span className="text-[10px] font-black text-slate-800">หน้าวันนี้</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">คาบสอนถัดไป + งานด่วนเช้านี้</p>
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <BarChart3 className="text-sky-600" size={13} />
                  <span className="text-[10px] font-black text-slate-800">ภาพรวมทั้งระบบ</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">สถิติมาเรียน คะแนน สุขภาพทั้งเทอม</p>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">ตัวกรองโรงเรียน / ห้อง</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">สลับดูภาพรวมผู้บริหารหรือรายห้อง</p>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">สรุปประจำวัน (Brief)</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">ส่งสรุปประจำวันใน 1 คลิก</p>
              </div>
            </div>
          </WindowMock>
        );

      case 'mobile-dock':
        return (
          <WindowMock activeStep={activeStep} title="Mobile Super-App UX">
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div className={zoneClass(activeStep, 1)}>
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 1} step={1} />
                    <Smartphone className="text-slate-700" size={13} />
                    <span className="text-[10px] font-black text-slate-800">Quick Launcher</span>
                  </div>
                  <p className="mt-1 text-[9px] text-slate-500">รวมทุกโมดูลเป็นตารางไอคอน</p>
                </div>
                <div className={zoneClass(activeStep, 2)}>
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 2} step={2} />
                    <span className="text-[10px] font-black text-slate-800">ค้นหาเมนู 1 วิ</span>
                  </div>
                  <div className="mt-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] text-slate-500">
                    ค้นหา: OMR, ปพ.5...
                  </div>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ติดตั้ง PWA บนหน้าจอมือถือ (Full Screen)</span>
                </div>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">iOS / Android</span>
              </div>
              <div className={zoneClass(activeStep, 0)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">Bottom Dock 5 ช่องสมมาตร</span>
                </div>
                <div className="grid grid-cols-5 items-center gap-1 rounded-xl bg-slate-900 p-1.5 text-center text-[8px] font-bold text-slate-200">
                  <div>
                    <Home className="mx-auto mb-0.5" size={11} />
                    วันนี้
                  </div>
                  <div>งานครู</div>
                  <div className="-mt-2 rounded-full bg-emerald-500 py-1 font-black text-white">AI</div>
                  <div>ตาราง</div>
                  <div>เมนู</div>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'attendance-session':
        return (
          <WindowMock activeStep={activeStep} title="เช็กชื่อโฮมรูม & รายวิชา">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">โหมด: โฮมรูมเช้า | รายวิชา (คาบ 2)</span>
                </div>
                <span className="text-[9px] font-bold text-slate-500">ป.5/1</span>
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 1} step={1} />
                    <span className="text-[10px] font-black text-slate-800">มาทั้งหมด 1 คลิก</span>
                  </div>
                  <div className="flex gap-1 text-[9px] font-black">
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800">มา</span>
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-800">ขาด</span>
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">สาย</span>
                    <span className="rounded bg-sky-100 px-1.5 py-0.5 text-sky-800">ลา/ป่วย</span>
                  </div>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">หรือถ่ายภาพใบเช็กชื่อด้วย Smart OCR</span>
                </div>
                <Camera className="text-emerald-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">คำนวณสิทธิ์สอบ ≥80% เข้า ปพ.5 อัตโนมัติ</span>
                </div>
                <span className="rounded bg-emerald-600 px-2 py-0.5 text-[9px] font-black text-white">บันทึก</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'schedule-calendar':
        return (
          <WindowMock activeStep={activeStep} title="ตารางสอน & ปฏิทินโรงเรียน">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">ตั้งเวลาคาบ 1–8 &amp; พักเที่ยง 11:30–12:30</span>
                </div>
                <CalendarDays className="text-amber-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">กรอกวิชา จ–ศ หรือสแกนด้วย Smart OCR</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">ปฏิทินโรงเรียน (จุดสีแยกประเภทวัน)</span>
                </div>
                <div className="flex flex-wrap gap-2 text-[9px] font-bold">
                  <span className="text-rose-700">● วันหยุด</span>
                  <span className="text-amber-700">● สอบกลาง/ปลายภาค</span>
                  <span className="text-blue-700">● วิชาการ</span>
                  <span className="text-emerald-700">● กิจกรรม</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">เชื่อมตรงหน้า "วันนี้", เช็กชื่อ และน้องแคร์ AI</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'health-routine':
        return (
          <WindowMock activeStep={activeStep} title="สุขภาพและกิจวัตร + BMI เด็กไทย">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">เลือกห้อง ป.4/1 · กิจวัตร | น้ำหนัก-ส่วนสูง</span>
                </div>
                <HeartPulse className="text-rose-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ติ๊กกิจวัตรประจำวันทั้งห้อง</span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center text-[9px] font-bold">
                  <span className="rounded bg-emerald-50 p-1 text-emerald-800">แปรงฟัน ✓</span>
                  <span className="rounded bg-sky-50 p-1 text-sky-800">ดื่มนม ✓</span>
                  <span className="rounded bg-amber-50 p-1 text-amber-800">อาหาร ✓</span>
                  <span className="rounded bg-rose-50 p-1 text-rose-800">สุขอนามัย ✓</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">กรอก กก./ซม. → คำนวณ BMI เกณฑ์กรมอนามัย</span>
                </div>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">สมส่วน</span>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">สรุปกลุ่มผอม/ท้วม/อ้วน เชื่อมบัตร Student 360</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'savings-book':
        return (
          <WindowMock activeStep={activeStep} title="สมุดเงินออมนักเรียน">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">ยอดออมสะสมทั้งห้อง ป.3/2</span>
                </div>
                <span className="text-xs font-black text-teal-700">18,450 ฿</span>
              </div>
              <div className={zoneClass(activeStep, 1, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">เลขที่ 7 ออมวันนี้: +50 ฿ (ฝาก / ถอน)</span>
                </div>
                <PiggyBank className="text-teal-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">ประวัติเดินบัญชีรายคนพร้อมเวลาและผู้บันทึก</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">พิมพ์รายงานสรุปยอดเงินออมประจำเดือน/เทอม</span>
                </div>
                <span className="rounded bg-teal-600 px-2 py-0.5 text-[9px] font-black text-white">สรุปยอด</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'behavior-care':
        return (
          <WindowMock activeStep={activeStep} title="พฤติกรรม & เคสดูแลช่วยเหลือ">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">บันทึกความดี (+5) / ข้อห่วงใย (-2)</span>
                </div>
                <Heart className="text-pink-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 1} step={1} />
                    <span className="text-[10px] font-black text-slate-800">คะแนนความประพฤติสะสม</span>
                  </div>
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">98 คะแนน</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 2} step={2} />
                    <span className="text-[10px] font-black text-slate-800">เปิด Care Case ตามระดับเร่งด่วน</span>
                  </div>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-800">เฝ้าระวัง</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">วงจรติดตามจนปิดเคสสำเร็จ</span>
                </div>
                <div className="flex items-center justify-between text-[9px] font-bold text-slate-600">
                  <span>เปิดเคส</span>→<span>ดำเนินการ</span>→<span>ติดตาม</span>→<span className="text-emerald-700">ปิดเคส ✓</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'duty-roster':
        return (
          <WindowMock activeStep={activeStep} title="ตารางเวรห้องเรียน">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">ดึงรายชื่อนักเรียนห้อง ม.1/1</span>
                </div>
                <ClipboardCheck className="text-lime-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">แบ่งกลุ่มเวร จันทร์ – ศุกร์</span>
                </div>
                <div className="grid grid-cols-5 gap-1 text-center text-[9px] font-bold">
                  <span className="rounded bg-amber-100 py-0.5">จ. 6 คน</span>
                  <span className="rounded bg-pink-100 py-0.5">อ. 6 คน</span>
                  <span className="rounded bg-emerald-100 py-0.5">พ. 6 คน</span>
                  <span className="rounded bg-orange-100 py-0.5">พฤ. 6 คน</span>
                  <span className="rounded bg-sky-100 py-0.5">ศ. 6 คน</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">กำหนดจุดรับผิดชอบ &amp; ติ๊กตรวจเวรรายวัน</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">สั่งพิมพ์ตารางเวร A4 ติดบอร์ดหน้าห้อง</span>
                </div>
                <Printer className="text-slate-700" size={14} />
              </div>
            </div>
          </WindowMock>
        );

      case 'desirable-8':
        return (
          <WindowMock activeStep={activeStep} title="คุณลักษณะ 8 ประการ & อ่าน คิดวิเคราะห์ เขียน">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">คุณลักษณะ 8 ข้อ | อ่าน คิดวิเคราะห์ เขียน</span>
                </div>
                <Award className="text-orange-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ให้ระดับคุณภาพ สพฐ. 2551</span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center text-[9px] font-black">
                  <span className="rounded bg-emerald-100 py-0.5 text-emerald-900">3 ดีเยี่ยม</span>
                  <span className="rounded bg-sky-100 py-0.5 text-sky-900">2 ดี</span>
                  <span className="rounded bg-amber-100 py-0.5 text-amber-900">1 ผ่าน</span>
                  <span className="rounded bg-rose-100 py-0.5 text-rose-900">0 ไม่ผ่าน</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">ตั้งค่ามาตรฐานทั้งห้องแล้วปรับแก้รายบุคคล</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ซิงก์ผลตัดสินเข้า ปพ.5 / ปพ.6 และเลื่อนชั้น</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'randomizer-games':
        return (
          <WindowMock activeStep={activeStep} title="สุ่มชื่อ แบ่งกลุ่ม & เกมคณิตศาสตร์">
            <div className="grid grid-cols-2 gap-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">รายชื่อห้อง &amp; ไม่ซ้ำคน</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">เลือกเฉพาะนักเรียนที่มาเรียนวันนี้</p>
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <Dice5 className="text-fuchsia-600" size={13} />
                  <span className="text-[10px] font-black text-slate-800">วงล้อสุ่มตอบคำถาม</span>
                </div>
                <p className="mt-1 text-[9px] font-bold text-fuchsia-700">สุ่มได้: เลขที่ 18 กิตติพงษ์!</p>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">แบ่ง 4 กลุ่มอัตโนมัติ</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">คละชาย/หญิงและระดับคะแนน</p>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 3} step={3} />
                  <Sparkles className="text-amber-500" size={13} />
                  <span className="text-[10px] font-black text-slate-800">คลังเกมคณิตศาสตร์</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">เปิดเล่นร่วมกันหน้าชั้นเรียน</p>
              </div>
            </div>
          </WindowMock>
        );

      case 'scores-cards':
        return (
          <WindowMock activeStep={activeStep} title="การ์ดรายวิชา & สมุดคะแนน">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="mb-1 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 0} step={0} />
                    <span className="text-[10px] font-black text-slate-800">1 การ์ด = 1 รหัสวิชา</span>
                  </div>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-800">
                    หมวดวิชาซ่อมเสริม
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[9px] font-bold">
                  <div className="rounded bg-violet-50 p-1.5 text-violet-900">ท15101 ภาษาไทย ป.5</div>
                  <div className="rounded bg-slate-100 p-1.5 text-slate-700">ค15101 คณิตศาสตร์ ป.5</div>
                </div>
              </div>
              <div className={zoneClass(activeStep, 1, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">โครงสร้างสัดส่วน 70 : 30 (เต็ม 100)</span>
                </div>
                <GraduationCap className="text-violet-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">วางจาก Excel · ดึงจาก OMR/ควิซสด · Score OCR</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ตัดเกรด 8 ระดับ (4.0 ถึง 0) อัตโนมัติ</span>
                </div>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">80+ = 4.0</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'academic-hub':
        return (
          <WindowMock activeStep={activeStep} title="ศูนย์วิชาการ & ปิดภาคเรียน">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">8 กลุ่มสาระการเรียนรู้ สพฐ.</span>
                </div>
                <FolderKanban className="text-indigo-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ตรวจความพร้อม 4 มิติอัตโนมัติ</span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center text-[9px] font-bold">
                  <span className="rounded bg-emerald-50 py-0.5 text-emerald-800">เวลา ≥80%</span>
                  <span className="rounded bg-emerald-50 py-0.5 text-emerald-800">เกรดผ่าน</span>
                  <span className="rounded bg-emerald-50 py-0.5 text-emerald-800">คุณลักษณะ</span>
                  <span className="rounded bg-emerald-50 py-0.5 text-emerald-800">กิจกรรมฯ</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center justify-between text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 2} step={2} />
                    <span className="font-black text-slate-800">คัดกรองเลื่อนชั้น / รอซ่อม / จบ ป.6·ม.3·ม.6</span>
                  </div>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ย้ายห้องปีใหม่ (Rollover)</span>
                </div>
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[9px] font-black text-amber-800">Undo ได้ 7 วัน</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'reports-porpor':
        return (
          <WindowMock activeStep={activeStep} title="ศูนย์รายงาน & เอกสาร ปพ.5 / ปพ.6">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 0} step={0} />
                    <span className="text-[10px] font-black text-slate-800">เลือก ปพ.5 · ปพ.6 · เวลาเรียน · เงินออม</span>
                  </div>
                  <FileSpreadsheet className="text-slate-700" size={14} />
                </div>
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">กรองห้องเรียน · เทอม 1/2 · ช่วงวันที่</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center justify-between text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <StepPin active={activeStep === 2} step={2} />
                    <span className="font-black text-slate-800">ตราโรงเรียน + ลงนาม 4 ฝ่าย</span>
                  </div>
                  <span className="text-[9px] text-slate-500">ผอ. · วิชาการ · ทะเบียน · ครู</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ส่งออกรูปแบบทางการ</span>
                </div>
                <div className="flex gap-1 text-[9px] font-black text-white">
                  <span className="rounded bg-rose-600 px-1.5 py-0.5">PDF A4</span>
                  <span className="rounded bg-emerald-600 px-1.5 py-0.5">XLSX</span>
                  <span className="rounded bg-slate-700 px-1.5 py-0.5">CSV</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'dmc-quality':
        return (
          <WindowMock activeStep={activeStep} title="นำเข้า DMC & Data Quality">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">อัปโหลดไฟล์ DMC Excel หรือ CSV</span>
                </div>
                <DatabaseZap className="text-sky-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">Auto-mapping คอลัมน์ &amp; พรีวิวแถวผิดพลาด</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">ตรวจสอบเลขประจำตัวซ้ำ &amp; ยืนยันนำเข้า</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ศูนย์ Data Quality ตรวจเด็กไม่มีห้อง/ผิดปี</span>
                </div>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">100% Clean</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'student-360-visit':
        return (
          <WindowMock activeStep={activeStep} title="Student 360 & เยี่ยมบ้าน กสศ.01">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">แฟ้มเด็กรายคน (เวลา · เกรด · ออม · สุขภาพ)</span>
                </div>
                <Users className="text-emerald-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">แบบฟอร์ม กสศ.01 + พิกัด GPS แผนที่</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="mb-1 flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">แนบภาพ 2 มุม (บีบอัด .webp อัตโนมัติ)</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-center text-[9px] font-bold text-slate-600">
                  <span className="rounded bg-slate-100 py-1">1. ภาพนอกบ้าน .webp</span>
                  <span className="rounded bg-slate-100 py-1">2. ภาพในบ้าน+ครอบครัว</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">พิมพ์แบบเยี่ยมบ้าน กสศ.01 PDF A4</span>
                </div>
                <span className="rounded bg-emerald-600 px-2 py-0.5 text-[9px] font-black text-white">Save PDF</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'parent-qr-portal':
        return (
          <WindowMock activeStep={activeStep} title="QR เชื่อมต่อผู้ปกครอง & Portal">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">ตั้งค่า Public Report Policy ในหน้าโรงเรียน</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 1, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">สร้างและพิมพ์บัตร QR แจกผู้ปกครองทั้งห้อง</span>
                </div>
                <KeyRound className="text-cyan-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">สแกนเข้า /portal/parent หรือ /public/report</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ผู้ปกครองส่งใบลาออนไลน์ถึงหน้าเช็กชื่อครู</span>
                </div>
                <span className="rounded bg-cyan-600 px-2 py-0.5 text-[9px] font-black text-white">Real-time</span>
              </div>
            </div>
          </WindowMock>
        );

      case 'automation-telegram':
        return (
          <WindowMock activeStep={activeStep} title="Automation เตือนเด็กเสี่ยง & Telegram">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">ตั้งกฎ: ขาดติดต่อกัน ≥3 วัน · เวลาเรียน &lt;85%</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ตั้งเวลาสแกนอัตโนมัติประจำวัน/สัปดาห์</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">เชื่อมบอท Telegram แจ้งเตือนเข้ามือถือครู</span>
                </div>
                <Send className="text-sky-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 3, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">เปิดเคสช่วยเหลือจาก "กล่องแจ้งเตือน"</span>
                </div>
                <Bell className="text-rose-600" size={14} />
              </div>
            </div>
          </WindowMock>
        );

      case 'school-settings':
        return (
          <WindowMock activeStep={activeStep} title="ตั้งค่าโรงเรียน · ผู้ลงนาม · สิทธิ์ครู">
            <div className="grid grid-cols-2 gap-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 0} step={0} />
                  <School className="text-slate-700" size={13} />
                  <span className="text-[10px] font-black text-slate-800">ชื่อ &amp; โลโก้โรงเรียน</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">ระบุปีการศึกษา 2568/2569</p>
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ผู้ลงนาม 4 ฝ่าย</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">ผอ., วิชาการ, ทะเบียน, ครู</p>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">เชิญครูทางอีเมล</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">Admin / ครูผู้สอน / Viewer</p>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">จำกัดห้อง &amp; RLS</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">แยกสิทธิ์ระหว่างโรงเรียน 100%</p>
              </div>
            </div>
          </WindowMock>
        );

      case 'drive-byos':
        return (
          <WindowMock activeStep={activeStep} title="คลังหลักฐาน Google Drive (BYOS)">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">เมนูคลังหลักฐาน Google Drive BYOS</span>
                </div>
                <HardDrive className="text-blue-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">เชื่อมบัญชี Google Drive ของโรงเรียน/ครู</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">แปลงและย่อภาพถ่ายเป็น .webp อัตโนมัติ</span>
                </div>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">.webp</span>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">เปิดดูรูปเยี่ยมบ้าน กสศ.01 จาก Drive ได้ทันที</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'period-locks':
        return (
          <WindowMock activeStep={activeStep} title="ล็อกงวดข้อมูล (Period Locks)">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">เลือกภาคเรียนและงวดคะแนน/เวลาเรียน</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">กำหนดขอบเขตวันที่หรือโมดูลที่ส่งวิชาการแล้ว</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">สถานะ: ล็อกงวดป้องกันแก้ไขย้อนหลัง</span>
                </div>
                <LockKeyhole className="text-amber-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">ปลดล็อกเฉพาะกิจได้ พร้อมบันทึก Audit Log</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );

      case 'data-safety':
        return (
          <WindowMock activeStep={activeStep} title="สำรองข้อมูล · ถังขยะ · Audit & VIP">
            <div className="grid grid-cols-2 gap-2">
              <div className={zoneClass(activeStep, 0)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">Backup JSON</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">สำรองข้อมูลทั้งโรงเรียน</p>
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">ถังขยะกู้คืน</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">Restore ข้อมูลที่เผลอลบ</p>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">Audit Logs</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">เช็กผู้สร้าง/แก้/ลบย้อนหลัง</p>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-1.5">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">แพ็กเกจ VIP</span>
                </div>
                <p className="mt-1 text-[9px] text-slate-500">ตรวจวันหมดอายุ &amp; สิทธิ์</p>
              </div>
            </div>
          </WindowMock>
        );

      case 'troubleshooting':
        return (
          <WindowMock activeStep={activeStep} title="เช็กลิสต์แก้ปัญหา 4 จุดสำคัญ">
            <div className="space-y-2">
              <div className={zoneClass(activeStep, 0, 'flex items-center justify-between')}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 0} step={0} />
                  <span className="text-[10px] font-black text-slate-800">1. นักเรียนไม่ขึ้น → ตรวจห้อง &amp; Data Quality</span>
                </div>
                <HelpCircle className="text-amber-600" size={14} />
              </div>
              <div className={zoneClass(activeStep, 1)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 1} step={1} />
                  <span className="text-[10px] font-black text-slate-800">2. OMR พลาด → เห็น ≥3 มุม หรือใช้ Gemini AI</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 2)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 2} step={2} />
                  <span className="text-[10px] font-black text-slate-800">3. แก้คะแนนไม่ได้ → ตรวจ Period Lock / Viewer</span>
                </div>
              </div>
              <div className={zoneClass(activeStep, 3)}>
                <div className="flex items-center gap-2">
                  <StepPin active={activeStep === 3} step={3} />
                  <span className="text-[10px] font-black text-slate-800">4. AI ไม่ตอบ → ตรวจ Gemini API Key (1,500/วัน)</span>
                </div>
              </div>
            </div>
          </WindowMock>
        );
    }
  };

  return (
    <div className="space-y-2.5">
      {renderCanvas()}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-wide text-emerald-700">
            จุดที่ต้องดูในหน้าจอ · ขั้นตอนที่ {activeStep + 1}
          </p>
          <p className="truncate font-black text-slate-900">{highlightLabel}</p>
          <p className="truncate text-[11px] font-medium text-slate-600">{stepTitle}</p>
        </div>
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-black text-white shadow-xs">
          {activeStep + 1}
        </span>
      </div>
    </div>
  );
}
