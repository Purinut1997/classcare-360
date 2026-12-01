import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CalendarDays,
  Camera,
  ClipboardCheck,
  ClipboardList,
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
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  PiggyBank,
  Printer,
  ScanLine,
  School,
  Smartphone,
  Sparkles,
  Users,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

import { canUseModule } from '../../lib/entitlements';
import type { AppSessionContext, ModuleKey, WorkspaceRole } from '../../types/core';

export type GuideCategory =
  | 'all'
  | 'exam_omr'
  | 'ai_tools'
  | 'daily_care'
  | 'scores_academic'
  | 'students_portal'
  | 'admin_safety';

export type GuideIllustrationKey =
  | 'omr-scanner'
  | 'exam-studio'
  | 'omr-sheet'
  | 'item-analysis'
  | 'ai-exam-blueprint'
  | 'ai-rubric-remedial'
  | 'ai-smart-ocr'
  | 'ai-nong-care'
  | 'dashboard-overview'
  | 'mobile-dock'
  | 'attendance-session'
  | 'schedule-calendar'
  | 'health-routine'
  | 'savings-book'
  | 'behavior-care'
  | 'duty-roster'
  | 'desirable-8'
  | 'randomizer-games'
  | 'scores-cards'
  | 'academic-hub'
  | 'reports-porpor'
  | 'dmc-quality'
  | 'student-360-visit'
  | 'parent-qr-portal'
  | 'automation-telegram'
  | 'school-settings'
  | 'drive-byos'
  | 'period-locks'
  | 'data-safety'
  | 'troubleshooting';

export interface GuideStep {
  title: string;
  detail: string;
  highlightLabel: string;
}

export interface HelpLinkAccess {
  allowedRoles: WorkspaceRole[];
  moduleKey: ModuleKey;
}

export interface HelpGuideItem extends HelpLinkAccess {
  id: string;
  title: string;
  shortDesc: string;
  category: Exclude<GuideCategory, 'all'>;
  categoryLabel: string;
  icon: LucideIcon;
  iconTone: string;
  illustration: GuideIllustrationKey;
  steps: [GuideStep, GuideStep, GuideStep, GuideStep];
  proTip: string;
  cta: string;
  href: string;
  tags: string[];
  isNew?: boolean;
}

const teacherRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner', 'teacher_member'];
const ownerRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner'];
const reportRoles: WorkspaceRole[] = [...teacherRoles, 'viewer'];

export const HELP_GUIDES: HelpGuideItem[] = [
  // ===================== 1. EXAM, OMR & LIVE QUIZ =====================
  {
    id: 'omr-vision-3',
    title: 'ตรวจข้อสอบกระดาษ OMR Vision 3.0',
    shortDesc: 'สแกนกล้องหรืออัปโหลดภาพ รองรับลดทอนคะแนน ทศนิยม 2 ตำแหน่ง กระดาษยับ และนิ้วบังมุม',
    category: 'exam_omr',
    categoryLabel: 'ข้อสอบ & OMR',
    icon: ScanLine,
    iconTone: 'bg-cyan-600 text-white',
    illustration: 'omr-scanner',
    steps: [
      {
        title: 'เลือกชุดข้อสอบจากคลังหรือตั้งเฉลยด่วน',
        detail: 'เข้าเมนู "ตรวจข้อสอบ (OMR)" สลับชุดข้อสอบในคลัง หรือวางเฉลยแบบ Quick Paste เช่น "1.ก 2.ข 3.ค" (กดปุ่ม "ฟรี" ที่ข้อนั้นหากเป็นข้อแจกฟรี)',
        highlightLabel: 'แถบเลือกชุดข้อสอบ & เฉลย',
      },
      {
        title: 'ส่องกล้อง ส่งต่อมือถือ หรืออัปโหลดเป็นชุด',
        detail: 'ใช้กล้องคอมพ์ สแกน QR Handoff เพื่อถ่ายจากกล้องมือถือเข้าจอ หรืออัปโหลดภาพหลายสิบแผ่นพร้อมกันในครั้งเดียว',
        highlightLabel: 'กรอบเล็ง 4 มุม & ช่องนำเข้าภาพ',
      },
      {
        title: 'ระบบแก้เอียง กู้คืนมุมบัง และคำนวณคะแนนลดทอน',
        detail: 'Vision 3.0 จับเป้า 4 มุม แก้เอียง ~45° ปรับแนวกระดาษยับ และคำนวณคะแนนลดทอนอัตโนมัติ (ปัดทศนิยมครึ่งขึ้นไม่เกิน 2 ตำแหน่ง เช่น 25/30 ข้อ → 4.17/5 คะแนน)',
        highlightLabel: 'OMR Vision 3.0 Engine',
      },
      {
        title: 'ทวนข้อสงสัย & กดบันทึกลงสมุดคะแนน ปพ.5 อัตโนมัติ',
        detail: 'ตรวจเฉพาะข้อที่ระบบไฮไลต์สีเหลือง (หรือกดให้ Gemini AI ช่วยตรวจซ้ำ) แล้วกดยืนยัน คะแนนจะซิงก์เข้าช่อง ปพ.5 ที่เชื่อมไว้ทันที',
        highlightLabel: 'แผงทวนผล & ส่งคะแนนเข้า ปพ.5',
      },
    ],
    proTip: 'หากกระดาษคำตอบยับมากหรือแสงเงาจัด ให้วางบนพื้นเรียบและให้เห็นเป้ามุมอย่างน้อย 3 จาก 4 มุม ระบบจะกู้คืนมุมที่ 4 ให้อัตโนมัติ',
    cta: 'เปิดตรวจข้อสอบ OMR',
    href: '/app/dashboard?view=omr-scanner&omrTab=scanner',
    tags: ['omr', 'vision', 'ตรวจข้อสอบ', 'สแกน', 'กระดาษยับ', 'นิ้วบังมุม', 'ข้อฟรี', 'ลดทอนคะแนน', 'ทศนิยม', 'qr handoff'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'exam-studio-3way',
    title: 'คลังหลายชุด + สตูดิโอ 3 ทาง & ลดทอนคะแนนเข้า ปพ.5',
    shortDesc: 'สร้าง/ทำสำเนา/ลบได้หลายชุด เลือกวิชาจากตารางสอน เชื่อม ปพ.5 และกำหนดคะแนนลดทอนรายข้อ',
    category: 'exam_omr',
    categoryLabel: 'ข้อสอบ & OMR',
    icon: Sparkles,
    iconTone: 'bg-emerald-600 text-white',
    illustration: 'exam-studio',
    steps: [
      {
        title: 'สร้างหลายชุด ทำสำเนา หรือลบถาวรจากคลัง',
        detail: 'กด "+ สร้างชุดใหม่" เลือกรายวิชาจากตารางสอน (เชื่อมช่องคะแนน ปพ.5 อัตโนมัติตามช่วง ระหว่างเรียน/กลางภาค/ปลายภาค) หรือเลือกสร้างวิชาเองเป็นข้อสอบอิสระ',
        highlightLabel: 'คลังข้อสอบหลายชุด & เลือกวิชา',
      },
      {
        title: 'กำหนดคะแนนรายข้อ (0.25/0.5) & ลดทอนคะแนนเต็ม',
        detail: 'ตั้งคะแนนทศนิยมรายข้อ หรือกำหนดเป้าหมายคะแนนเต็มหลังลดทอน (เช่น ข้อสอบ 30 ข้อ ลดเหลือ 5 คะแนน) รองรับปรนัย 3–5 ตัวเลือก คำตอบสั้น และข้อแจกฟรี',
        highlightLabel: 'กำหนดคะแนนรายข้อ & ลดทอนคะแนน',
      },
      {
        title: 'บันทึกอัตโนมัติ (Auto-Save) พร้อมใช้ข้ามอุปกรณ์',
        detail: 'ทุกการแก้เฉลย คะแนนรายข้อ และค่าลดทอนจะบันทึกอัตโนมัติลงคลังข้อสอบและซิงก์เข้าคลาวด์ทันที',
        highlightLabel: 'สถานะ Auto-Save & คลาวด์',
      },
      {
        title: 'เลือกปล่อย 3 ทางในคลิกเดียว',
        detail: 'สั่งพิมพ์กระดาษ OMR/ชุดข้อสอบ, เปิดสอบออนไลน์บนมือถือ (/exam/:pin) หรือเปิดควิซสด PIN 6 หลักหน้าชั้นเรียน',
        highlightLabel: 'ช่องทางปล่อยข้อสอบ 3 ทาง',
      },
    ],
    proTip: 'เปิดควิซสดหรือสอบมือถือให้นักเรียนเข้าผ่าน /exam โดยไม่ต้องสมัครสมาชิก เพียงกรอก PIN 6 หลักและเลือกชื่อ/เลขที่ตนเอง',
    cta: 'เปิดสตูดิโอข้อสอบ',
    href: '/app/dashboard?view=omr-scanner&omrTab=studio',
    tags: ['studio', 'hybrid exam', 'live quiz', 'ควิซสด', 'สอบออนไลน์', 'pin', 'exam bank', 'ลดทอนคะแนน', 'ตารางสอน'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'omr-sheet-print',
    title: 'พิมพ์กระดาษ OMR รายคน & ชุดข้อสอบ A4 / เฉลยครู',
    shortDesc: 'ออกแบบกระดาษคำตอบ 1–100 ข้อ พิมพ์ชื่อ+QR ทั้งห้อง และพิมพ์ชุดข้อสอบ A4',
    category: 'exam_omr',
    categoryLabel: 'ข้อสอบ & OMR',
    icon: Printer,
    iconTone: 'bg-sky-600 text-white',
    illustration: 'omr-sheet',
    steps: [
      {
        title: 'กำหนดจำนวนข้อ ตัวเลือก และชุดข้อสอบ',
        detail: 'ไปที่แท็บ "พิมพ์กระดาษ" เลือกจำนวนข้อ 1–100 ข้อ, 3–5 ตัวเลือก และรหัสชุดข้อสอบ 01–04 กันลอก',
        highlightLabel: 'แผงตั้งค่าโครงสร้าง OMR',
      },
      {
        title: 'เลือกขนาดครึ่งแผ่นหรือเต็มแผ่น A4',
        detail: 'ข้อสอบ 1–40 ข้อสามารถเลือกพิมพ์แบบครึ่งแผ่น (2 ใบต่อ A4) ช่วยประหยัดกระดาษได้ถึง 50%',
        highlightLabel: 'ตัวเลือกขนาดหน้ากระดาษ A4',
      },
      {
        title: 'เปิดพิมพ์ชื่อ + QR Code รายคนทั้งห้อง',
        detail: 'ติ๊กเลือกพิมพ์รายชื่อนักเรียนทั้งห้องบนหัวกระดาษพร้อม QR Code เพื่อให้เครื่องสแกนรู้จักเลขที่อัตโนมัติ',
        highlightLabel: 'โหมดพิมพ์ชื่อ & QR รายคน',
      },
      {
        title: 'สั่งพิมพ์กระดาษคำตอบ / ชุดโจทย์ / เฉลยครู',
        detail: 'กดสั่งพิมพ์กระดาษ OMR หรือพิมพ์ "เล่มข้อสอบ A4" และ "ชุดเฉลยครู" (หากสร้างโจทย์เต็มไว้) ได้จากหน้าเดียว',
        highlightLabel: 'พรีวิว & ปุ่มสั่งพิมพ์ PDF/A4',
      },
    ],
    proTip: 'แนะนำให้พิมพ์ชื่อ + QR รายคนทั้งห้องเสมอ เพื่อลดปัญหาเด็กฝนรหัสประจำตัวผิดหรือสลับเลขที่ระหว่างสอบ',
    cta: 'ออกแบบกระดาษ OMR',
    href: '/app/dashboard?view=omr-scanner&omrTab=designer',
    tags: ['พิมพ์กระดาษ', 'กระดาษคำตอบ', 'a4', 'เฉลยครู', 'ชุดข้อสอบ', 'qr', '100 ข้อ'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'omr-item-analysis',
    title: 'ตารางคะแนน, วิเคราะห์รายข้อ (p-Value) & ส่งลง ปพ.5',
    shortDesc: 'สรุปอันดับคะแนน วิเคราะห์ความยากง่าย/ตัวลวงรายข้อ และส่งออก CSV หรือ ปพ.5',
    category: 'exam_omr',
    categoryLabel: 'ข้อสอบ & OMR',
    icon: BarChart3,
    iconTone: 'bg-indigo-600 text-white',
    illustration: 'item-analysis',
    steps: [
      {
        title: 'เปิดแท็บ "ผล & วิเคราะห์" ของชุดข้อสอบ',
        detail: 'รวมผลคะแนนจากทั้งกระดาษ OMR สอบออนไลน์ และควิซสดของชุดข้อสอบเดียวกันมาไว้ในหน้าเดียว',
        highlightLabel: 'ตัวกรองชุดข้อสอบ & รอบสอบ',
      },
      {
        title: 'ตรวจดูตารางคะแนนรายคนและอันดับ',
        detail: 'ดูคะแนนรวม ร้อยละคะแนน คะแนนสูงสุด ต่ำสุด ค่าเฉลี่ยห้อง และอันดับเรียงตามเลขที่หรืออันดับคะแนน',
        highlightLabel: 'ตาราง Student Scoreboard',
      },
      {
        title: 'วิเคราะห์ค่า p-Value และตัวลวงรายข้อ',
        detail: 'ดูสัดส่วนเด็กตอบถูกแต่ละข้อและตัวลวงที่มีคนเลือกมาก เพื่อนำหัวข้อที่เด็กพลาดบ่อยไปสอนซ่อมเสริมทันที',
        highlightLabel: 'กราฟวิเคราะห์ความยากง่ายรายข้อ',
      },
      {
        title: 'ส่งออก CSV หรือซิงก์เข้าสมุดคะแนน ปพ.5',
        detail: 'กดดาวน์โหลดไฟล์ CSV (ปลอดภัยจากการแทรกสูตร) หรือเลือกช่องคะแนนในแท็บ "2. จัดสอบ & ตรวจ" เพื่อโอนคะแนนเข้าสมุดเกรดจริงได้ทันที',
        highlightLabel: 'ปุ่ม Export CSV & ส่งเข้า ปพ.5',
      },
    ],
    proTip: 'ข้อที่ค่า p ต่ำกว่า 0.25 (ตอบถูกน้อย) คือจุดที่นักเรียนทั้งห้องเข้าใจคลาดเคลื่อน เหมาะนำไปสร้างข้อสอบซ่อมเสริมต่อได้ทันที',
    cta: 'ดูผล & วิเคราะห์ข้อสอบ',
    href: '/app/dashboard?view=omr-scanner&omrTab=analysis',
    tags: ['analysis', 'item analysis', 'วิเคราะห์ข้อสอบ', 'ความยากง่าย', 'scoreboard', 'csv', 'ปพ.5'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },

  // ===================== 2. AI & SMART OCR =====================
  {
    id: 'ai-semester-exam',
    title: 'AI ออกข้อสอบ สพฐ. & ผัง Test Blueprint',
    shortDesc: 'วิเคราะห์ตัวชี้วัด สพฐ. จากหลายหน่วย จัดโควตา และสร้างผัง Bloom อัตโนมัติ',
    category: 'ai_tools',
    categoryLabel: 'AI & Smart OCR',
    icon: BookOpen,
    iconTone: 'bg-blue-600 text-white',
    illustration: 'ai-exam-blueprint',
    steps: [
      {
        title: 'ระบุวิชา ระดับชั้น และหลายหน่วยการเรียนรู้',
        detail: 'เข้าเมนู คะแนน & ตัดเกรด → ศูนย์ออกข้อสอบ สพฐ. เลือกรายวิชาและเพิ่มหน่วยการเรียนรู้ที่ต้องการออกสอบได้หลายหน่วย',
        highlightLabel: 'ฟอร์มวิชา & หน่วยการเรียนรู้',
      },
      {
        title: 'วิเคราะห์ตัวชี้วัดและจัดสรรโควตาข้อสอบ',
        detail: 'กดวิเคราะห์ตัวชี้วัด สพฐ. อัตโนมัติ แล้วเลือกโหมดจัดสรรข้อสอบแบบเฉลี่ยสมดุลหรือกำหนดจำนวนข้อเองรายตัวชี้วัด',
        highlightLabel: 'รายการตัวชี้วัด & โควตาข้อสอบ',
      },
      {
        title: 'สร้างชุดข้อสอบ + Test Blueprint อัตโนมัติ',
        detail: 'AI สร้างข้อสอบปรนัย/อัตนัยพร้อมรหัสตัวชี้วัดท้ายข้อทุกข้อ และตาราง Test Blueprint แยกตามระดับพฤติกรรมบลูม',
        highlightLabel: 'ผัง Test Blueprint & Bloom',
      },
      {
        title: 'พิมพ์แยกชุดนักเรียนและชุดเฉลยครู',
        detail: 'สั่งพิมพ์ข้อสอบ A4 หัวกระดาษราชการสำหรับแจกสอบ พร้อมชุดเฉลยอธิบายละเอียดส่งฝ่ายวิชาการ',
        highlightLabel: 'เอกสารนักเรียน A4 & เฉลยครู',
      },
    ],
    proTip: 'สามารถปรับแก้ข้อความโจทย์หรือสลับลำดับตัวเลือกหลัง AI สร้างเสร็จได้ทุกข้อก่อนสั่งพิมพ์หรือส่งเข้าคลังข้อสอบ',
    cta: 'เปิดศูนย์ข้อสอบ สพฐ.',
    href: '/app/dashboard?view=scores',
    tags: ['blueprint', 'สพฐ', 'ตัวชี้วัด', 'กลางภาค', 'ปลายภาค', 'bloom', 'ai', 'ออกข้อสอบ'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
  },
  {
    id: 'ai-rubric-remedial',
    title: 'AI สร้างรูบริก 4 ระดับ & ข้อสอบซ่อมเสริม',
    shortDesc: 'ออกแบบเกณฑ์ประเมินชิ้นงาน 4 ระดับ สพฐ. และแบบทดสอบซ่อมเสริม 1–30 ข้อ',
    category: 'ai_tools',
    categoryLabel: 'AI & Smart OCR',
    icon: FileCheck2,
    iconTone: 'bg-violet-600 text-white',
    illustration: 'ai-rubric-remedial',
    steps: [
      {
        title: 'เลือกเครื่องมือ: รูบริก 4 ระดับ หรือ ข้อสอบซ่อมเสริม',
        detail: 'เปิดแผงเครื่องมือ AI ในหน้าคะแนน เลือกระหว่างสร้างเกณฑ์รูบริกประเมินชิ้นงาน หรือสร้างควิซซ่อมเสริมเฉพาะจุด',
        highlightLabel: 'สลับโหมดรูบริก / ซ่อมเสริม',
      },
      {
        title: 'ระบุภาระงานหรือมโนทัศน์ที่เด็กพลาดบ่อย',
        detail: 'พิมพ์ชื่อชิ้นงาน/ตัวชี้วัด (สำหรับรูบริก) หรือหัวข้อที่เด็กทำผิดบ่อยพร้อมจำนวนข้อ 1–30 ข้อ (สำหรับซ่อมเสริม)',
        highlightLabel: 'ช่องระบุหัวข้อและระดับตัวเลือก',
      },
      {
        title: 'ให้ AI ประมวลผลเกณฑ์ 4 ระดับ / โจทย์ดักตัวลวง',
        detail: 'ได้ตารางรูบริก ดีเยี่ยม(4)–ปรับปรุง(1) หรือโจทย์ซ่อมเสริม 3–5 ตัวเลือก/ถูก-ผิด ที่เน้นแก้ความเข้าใจผิดเฉพาะจุด',
        highlightLabel: 'ตารางรูบริก 4 ระดับ / ตัวอย่างโจทย์',
      },
      {
        title: 'คัดลอกแนบ ปพ.5 หรือสั่งพิมพ์ใบซ่อมเสริม',
        detail: 'คัดลอกข้อความเกณฑ์รูบริกไปวางในเอกสารประกอบ ปพ.5 หรือพิมพ์ใบงานซ่อมเสริมพร้อมเฉลยอธิบายตัวลวงทันที',
        highlightLabel: 'ปุ่มคัดลอก & พิมพ์ใบงาน',
      },
    ],
    proTip: 'การนำผลวิเคราะห์ข้อสอบ p-Value ต่ำจาก OMR มากรอกในเครื่องมือซ่อมเสริม จะช่วยให้ AI ออกโจทย์แก้จุดอ่อนได้ตรงประเด็นที่สุด',
    cta: 'เปิดรูบริก & ซ่อมเสริม',
    href: '/app/dashboard?view=scores',
    tags: ['rubric', 'รูบริก', '4 ระดับ', 'remedial', 'ซ่อมเสริม', 'ai'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
  },
  {
    id: 'ai-smart-ocr-3',
    title: 'AI Smart OCR: สแกนตารางสอน · ใบเช็กชื่อ · ใบคะแนน',
    shortDesc: 'ถ่ายรูปเอกสารกระดาษ 3 ประเภทให้ AI อ่านลงตารางในระบบ พร้อมตรวจยืนยันก่อนบันทึก',
    category: 'ai_tools',
    categoryLabel: 'AI & Smart OCR',
    icon: Camera,
    iconTone: 'bg-amber-600 text-white',
    illustration: 'ai-smart-ocr',
    steps: [
      {
        title: 'เลือกจุดสแกนตามประเภทเอกสาร',
        detail: '1) สแกนตารางสอนในหน้าตารางสอน 2) สแกนใบเช็กชื่อในหน้าเช็กชื่อ 3) สแกนใบคะแนนในหน้าสมุดคะแนนรายวิชา',
        highlightLabel: 'ปุ่มสแกน OCR 3 โมดูลหลัก',
      },
      {
        title: 'ถ่ายรูปหรืออัปโหลดภาพ & หมุนภาพ 90°',
        detail: 'เลือกรูปกระดาษตารางสอน/ใบเช็กชื่อ/สมุดคะแนน ใช้ปุ่มหมุนภาพ 90° หากถ่ายเอียงหรือกลับหัวให้ตัวหนังสือตั้งตรง',
        highlightLabel: 'หน้าต่างภาพ & ปุ่มหมุน 90°',
      },
      {
        title: 'ให้ AI อ่านและเทียบรายชื่อนักเรียนอัตโนมัติ',
        detail: 'AI จับคู่เลขที่/ชื่อนักเรียน หรือคาบเรียน/รหัสวิชา พร้อมไฮไลต์เตือนจุดที่ลายมือไม่ชัดให้เห็นเด่นชัด',
        highlightLabel: 'รายการเทียบคู่ & แจ้งเตือนจุดสงสัย',
      },
      {
        title: 'ตรวจสอบรายการที่เตือนแล้วกดยืนยันบันทึก',
        detail: 'ครูเป็นผู้ตรวจทานจุดสีเหลืองและปรับแก้ไขให้ถูกต้อง 100% ก่อนกดยืนยันนำเข้าลงฐานข้อมูลจริง',
        highlightLabel: 'ปุ่มยืนยันนำเข้าลงตาราง',
      },
    ],
    proTip: 'ถ่ายภาพในที่สว่างและกางหน้ากระดาษให้เรียบตรง ระบบจะจับคู่เลขที่และตัวเลขคะแนนได้แม่นยำกว่า 95% ช่วยลดงานคีย์ได้กว่า 85%',
    cta: 'ลองสแกนตารางสอน AI',
    href: '/app/dashboard?view=schedule',
    tags: ['ocr', 'สแกนตารางสอน', 'สแกนใบเช็กชื่อ', 'สแกนคะแนน', 'ถ่ายรูป', 'ai'],
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
    isNew: true,
  },
  {
    id: 'ai-nong-care-gemini',
    title: 'น้องแคร์ AI & ตั้งค่า Gemini API ฟรี 1,500 ครั้ง/วัน',
    shortDesc: 'แชทถามตารางสอน สถิติ และแนวทางดูแลเด็ก 7 มิติ ผ่าน Proxy พร้อมคีย์ Gemini ฟรี',
    category: 'ai_tools',
    categoryLabel: 'AI & Smart OCR',
    icon: Bot,
    iconTone: 'bg-indigo-600 text-white',
    illustration: 'ai-nong-care',
    steps: [
      {
        title: 'ตั้งค่า Google Gemini API Key (ครั้งเดียว)',
        detail: 'ไปที่ "ตั้งค่าโรงเรียน & บัญชี" กรอก Gemini API Key ของโรงเรียน (รับฟรี 1,500 ครั้ง/วัน) เพื่อเปิดใช้ AI ทั้งระบบ',
        highlightLabel: 'ช่องตั้งค่า Gemini API Key',
      },
      {
        title: 'เปิดแชทน้องแคร์ AI ได้จากทุกหน้าจอ',
        detail: 'บนมือถือแตะปุ่มยกเด่น "น้องแคร์ AI" ตรงกลางเมนูล่าง หรือบนคอมพ์เปิดจากแถบผู้ช่วยมุมจอได้ทันที',
        highlightLabel: 'ปุ่มเรียกใช้น้องแคร์ AI',
      },
      {
        title: 'ถามภาษาธรรมชาติหรือเลือก Prompt ด่วน',
        detail: 'เช่น "วันนี้สอนคาบไหนบ้าง?", "สรุปนักเรียนขาดเรียนบ่อย", "ร่างความเห็นครูประจำชั้น" ระบบดึงข้อมูล 7 มิติมาตอบทันที',
        highlightLabel: 'แชท 7 มิติ & คลังคำถามด่วน',
      },
      {
        title: 'ประมวลผลผ่าน Edge Proxy & แคช 90 วินาที',
        detail: 'ส่งคำขอผ่าน Supabase Edge Proxy อย่างปลอดภัย พร้อมระบบแคชบริบท 90 วินาที ทำให้ตอบต่อเนื่องเร็วทันใจ',
        highlightLabel: 'สถานะ Secure Edge Proxy',
      },
    ],
    proTip: 'ทุกคำตอบของน้องแคร์ AI ยึดตามสิทธิ์ห้องเรียนของผู้ใช้ (RLS) ครูประจำวิชาจะเห็นเฉพาะห้องและวิชาที่ตนเองรับผิดชอบ',
    cta: 'ตั้งค่า Gemini API Key',
    href: '/app/dashboard?view=workspace-settings&tab=ai',
    tags: ['น้องแคร์', 'chatbot', 'gemini', 'api key', 'proxy', 'ai', 'ผู้ช่วยครู'],
    allowedRoles: teacherRoles,
    moduleKey: 'support',
  },

  // ===================== 3. DAILY CARE & CLASSROOM =====================
  {
    id: 'today-overview-brief',
    title: 'หน้า "วันนี้", ภาพรวมทั้งระบบ & สรุปประจำวัน',
    shortDesc: 'เห็นงานเร่งด่วน คาบสอนถัดไป สถิติทั้งโรงเรียน และออก Daily Brief รายวัน',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: LayoutDashboard,
    iconTone: 'bg-emerald-600 text-white',
    illustration: 'dashboard-overview',
    steps: [
      {
        title: 'เริ่มเช้าวันใหม่ที่หน้า "วันนี้"',
        detail: 'ดูคาบสอนปัจจุบัน/คาบถัดไป การ์ดงานที่ยังไม่เช็กชื่อ และปุ่มลัด Soft Bento สำหรับเปิดงานประจำวันทันที',
        highlightLabel: 'การ์ดวันนี้ & คาบสอนถัดไป',
      },
      {
        title: 'เจาะลึกทั้งโรงเรียนที่หน้า "ภาพรวม"',
        detail: 'เข้าเมนู "ภาพรวม" เพื่อดูสถิติอัตราการมาเรียนตลอดเทอม ผลการเรียน เงินออม สุขภาพ พฤติกรรม และเด็กที่ควรติดตาม',
        highlightLabel: 'กราฟสถิติภาพรวม 360°',
      },
      {
        title: 'เลือกกรองดูรวมทั้งโรงเรียนหรือแยกห้อง',
        detail: 'สลับดูข้อมูลภาพรวมผู้บริหารหรือเจาะทีละห้องเรียนตามปีการศึกษาและช่วงเวลาที่ต้องการ',
        highlightLabel: 'ตัวกรองห้องเรียน & ช่วงเวลา',
      },
      {
        title: 'ส่งรายงาน "สรุปประจำวัน" (Daily Brief)',
        detail: 'เข้าเมนู "สรุปประจำวัน" เพื่อดูสรุปยอดมาเรียน/ขาด/ลา และส่งสรุปรายวันให้ผู้บริหารหรือกลุ่มครูได้ทันที',
        highlightLabel: 'หน้าสรุปประจำวัน Daily Brief',
      },
    ],
    proTip: 'หน้า "วันนี้" แสดงแถบ AI Feature Showcase ด้วย สามารถย่อเก็บหรือเปิดดูเครื่องมือ AI ทั้ง 11 ตัวได้ตามต้องการ',
    cta: 'เปิดภาพรวมทั้งระบบ',
    href: '/app/dashboard?view=system-overview',
    tags: ['dashboard', 'วันนี้', 'ภาพรวม', 'สรุปประจำวัน', 'daily brief', 'soft bento'],
    allowedRoles: reportRoles,
    moduleKey: 'dashboard',
  },
  {
    id: 'mobile-super-app',
    title: 'ใช้งานบนมือถือ (Super-App Dock & แผงเมนูด่วน)',
    shortDesc: 'สลับทุกเมนูด้วยนิ้วโป้ง 5 ช่องล่าง พร้อมปุ่มน้องแคร์ AI และค้นหาเมนู 1 วินาที',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: Smartphone,
    iconTone: 'bg-slate-800 text-white',
    illustration: 'mobile-dock',
    steps: [
      {
        title: 'ใช้ 5 ปุ่มหลักบนแถบล่าง (Bottom Dock)',
        detail: 'กดได้ถนัดมือ: หน้าหลัก · งานครู · ปุ่มกลม "น้องแคร์ AI" ตรงกลาง · ตารางสอน · และปุ่ม "เมนู" ขวาสุด',
        highlightLabel: 'แถบ Bottom Dock 5 ช่อง',
      },
      {
        title: 'แตะ "เมนู" เพื่อเปิด Quick Launcher',
        detail: 'รวมโมดูลทั้งหมดของระบบเป็นไอคอนหมวดหมู่ชัดเจน ไม่ต้องเลื่อนหาเมนูข้างให้ยุ่งยากบนจอมือถือ',
        highlightLabel: 'แผง Quick Launcher รวมโมดูล',
      },
      {
        title: 'พิมพ์ค้นหาด่วน (Live Search)',
        detail: 'พิมพ์คำสั้นๆ เช่น "OMR", "สุขภาพ", "ปพ.5" เพื่อกระโดดไปยังหน้านั้นได้ทันทีภายใน 1 วินาที',
        highlightLabel: 'ช่องค้นหาด่วนในเมนู',
      },
      {
        title: 'เพิ่มลงหน้าจอมือถือเป็นแอป (PWA)',
        detail: 'กด "Add to Home Screen" บนเบราว์เซอร์ เพื่อเปิดใช้งานแบบเต็มจอพร้อมระบบแคชเมื่อสัญญาณเน็ตอ่อน',
        highlightLabel: 'PWA เต็มจอ & Safe Area',
      },
    ],
    proTip: 'การเช็กชื่อแถว เยี่ยมบ้าน กสศ.01 และสแกนข้อสอบ OMR ออกแบบให้ใช้งานบนหน้าจอมือถือแนวตั้งได้ครบทุกปุ่ม',
    cta: 'ไปหน้าหลัก',
    href: '/app/dashboard',
    tags: ['mobile', 'มือถือ', 'dock', 'quick launcher', 'สมาร์ทโฟน', 'pwa'],
    allowedRoles: teacherRoles,
    moduleKey: 'dashboard',
  },
  {
    id: 'attendance-homeroom-subject',
    title: 'เช็กชื่อโฮมรูม & เช็กชื่อรายวิชาตามคาบสอน',
    shortDesc: 'กดมาทั้งหมดใน 1 คลิก แยกรอบเช้า/รายคาบ ส่งชั่วโมงเรียนเข้า ปพ.5 อัตโนมัติ',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: ClipboardList,
    iconTone: 'bg-emerald-600 text-white',
    illustration: 'attendance-session',
    steps: [
      {
        title: 'เลือกโหมดเช็กชื่อ ห้องเรียน และวันที่',
        detail: 'เข้าเมนู "เช็กชื่อ" เลือกว่าเป็นเช็กชื่อโฮมรูมตอนเช้า หรือเช็กชื่อรายวิชาตามคาบสอนของตารางเรียน',
        highlightLabel: 'แถบโหมดโฮมรูม / รายวิชา',
      },
      {
        title: 'กด "มาทั้งหมด" เพื่อเช็กทั้งห้องในคลิกเดียว',
        detail: 'ตั้งค่าเริ่มต้นให้ทุกคนสถานะ "มา" แล้วแตะเปลี่ยนเฉพาะคนที่ ขาด / สาย / ลา / ป่วย / กิจกรรม',
        highlightLabel: 'ปุ่มมาทั้งหมด & ปุ่มสถานะ 6 แบบ',
      },
      {
        title: 'หรือใช้สแกนใบเช็กชื่อกระดาษ (OCR)',
        detail: 'หากจดลงสมุดไว้ สามารถกดถ่ายภาพกระดาษให้ AI เทียบรายชื่อและเสนอสถานะก่อนยืนยันได้',
        highlightLabel: 'ตัวเลือก AI Scan ใบเช็กชื่อ',
      },
      {
        title: 'บันทึก & เชื่อมสิทธิ์สอบ 80% อัตโนมัติ',
        detail: 'ข้อมูลชั่วโมงเรียนจะไหลเข้าสรุปร้อยละเวลาเรียน ปพ.5 และตรวจจับเด็กเสี่ยงขาดเรียนต่อเนื่องให้อัตโนมัติ',
        highlightLabel: 'สรุปยอดวัน & ซิงก์เข้า ปพ.5',
      },
    ],
    proTip: 'หากวันนั้นเป็นวันหยุดราชการหรือกิจกรรมพิเศษบน "ปฏิทินโรงเรียน" ระบบจะไม่นับเป็นวันขาดเรียนโดยไม่ตั้งใจ',
    cta: 'เปิดหน้าเช็กชื่อ',
    href: '/app/dashboard?view=teacher-work',
    tags: ['attendance', 'เช็กชื่อ', 'โฮมรูม', 'รายวิชา', 'เวลาเรียน', '80%'],
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
  },
  {
    id: 'schedule-calendar',
    title: 'ตารางสอนรายคาบ & ปฏิทินโรงเรียนกลาง',
    shortDesc: 'ตั้งคาบเรียน สแกนตารางสอน OCR และปักหมุดวันหยุด-วันสอบบนปฏิทินกลาง',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: CalendarDays,
    iconTone: 'bg-amber-600 text-white',
    illustration: 'schedule-calendar',
    steps: [
      {
        title: 'ตั้งค่าช่วงเวลาคาบเรียน & พักเที่ยง',
        detail: 'เข้าเมนู "ตารางสอน" กำหนดจำนวนคาบต่อวัน เวลาเริ่ม-สิ้นสุดของแต่ละคาบ และช่วงพักกลางวันให้ตรงกับโรงเรียน',
        highlightLabel: 'ตั้งค่าโครงสร้างคาบเรียน',
      },
      {
        title: 'กรอกวิชาลงตารางหรือสแกนด้วย Smart OCR',
        detail: 'ใส่รหัสวิชา ชื่อวิชา และห้องเรียนในแต่ละวัน จันทร์–ศุกร์ หรือถ่ายรูปตารางสอนกระดาษให้ AI หยอดลงให้',
        highlightLabel: 'ตารางสอนรายวัน & OCR',
      },
      {
        title: 'เปิด "ปฏิทินโรงเรียน" ปักหมุดวันสำคัญ',
        detail: 'บันทึกวันเปิด-ปิดเทอม วันหยุดราชการ (สีแดง) สัปดาห์สอบ (สีส้ม) และกิจกรรมพัฒนาผู้เรียน (สีเขียว)',
        highlightLabel: 'ปฏิทินพร้อมจุดสีแยกหมวดหมู่',
      },
      {
        title: 'ใช้งานร่วมกันทั้งระบบอัตโนมัติ',
        detail: 'ทุกหน้า ทั้งหน้า "วันนี้", เช็กชื่อ, น้องแคร์ AI และรายงานเวลาเรียนจะอ่านวันเปิดเรียนและคาบสอนจากฐานนี้ตรงกัน',
        highlightLabel: 'เชื่อมโยงหน้าวันนี้ & AI',
      },
    ],
    proTip: 'การตั้งตารางสอนพร้อมห้องเรียนจริง (เช่น ค21101 ห้อง ม.1/2) จะทำให้ปุ่มเปิดเช็กชื่อรายวิชาทำงานทันทีจากคาบสอน',
    cta: 'เปิดปฏิทินโรงเรียน',
    href: '/app/dashboard?view=school-calendar',
    tags: ['calendar', 'school-calendar', 'ปฏิทินโรงเรียน', 'ตารางสอน', 'วันหยุด', 'วันสอบ'],
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
  },
  {
    id: 'student-health-routine',
    title: 'สุขภาพและกิจวัตรประจำวัน + BMI เกณฑ์ไทย',
    shortDesc: 'บันทึกแปรงฟัน ดื่มนม อาหารกลางวัน และชั่งน้ำหนักวัดส่วนสูงคำนวณ BMI',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: HeartPulse,
    iconTone: 'bg-rose-600 text-white',
    illustration: 'health-routine',
    steps: [
      {
        title: 'เลือกห้องเรียนและวันที่ในหน้าสุขภาพ',
        detail: 'เข้าเมนู "สุขภาพและกิจวัตร" ระบบแสดงรายชื่อนักเรียนทั้งห้องพร้อมสลับแท็บกิจวัตรประจำวันและการเติบโต',
        highlightLabel: 'เลือกห้องเรียน & แท็บสุขภาพ',
      },
      {
        title: 'ติ๊กกิจวัตรประจำวันทั้งห้องได้ไว',
        detail: 'บันทึกการแปรงฟันหลังอาหาร ดื่มนมโรงเรียน รับประทานอาหารกลางวัน และตรวจความสะอาด/สุขอนามัยรายวัน',
        highlightLabel: 'เช็กกิจวัตร แปรงฟัน · นม · อาหาร',
      },
      {
        title: 'กรอกน้ำหนัก-ส่วนสูงเพื่อคำนวณ BMI เด็กไทย',
        detail: 'บันทึกน้ำหนัก (กก.) และส่วนสูง (ซม.) ระบบคำนวณค่า BMI และแปลผลเทียบเกณฑ์กรมอนามัยเด็กไทยให้อัตโนมัติ',
        highlightLabel: 'ตารางน้ำหนัก-ส่วนสูง & กราฟเกณฑ์ไทย',
      },
      {
        title: 'ติดตามกลุ่มผอม/ท้วม/อ้วน และส่งต่อดูแล',
        detail: 'ดูสรุปสถิติสุขภาพประจำห้องและเชื่อมข้อมูลการเติบโตเข้าบัตร Student 360 ของนักเรียนแต่ละคน',
        highlightLabel: 'สรุปภาวะโภชนาการเข้า Student 360',
      },
    ],
    proTip: 'สามารถกดตั้งค่าเริ่มต้นให้ทั้งห้องเป็นปกติก่อน แล้วแตะปรับเฉพาะนักเรียนที่ไม่ได้ดื่มนมหรือไม่ได้แปรงฟันในวันนั้น',
    cta: 'เปิดสุขภาพและกิจวัตร',
    href: '/app/dashboard?view=student-health',
    tags: ['health', 'สุขภาพ', 'แปรงฟัน', 'ดื่มนม', 'อาหารกลางวัน', 'น้ำหนัก', 'ส่วนสูง', 'bmi'],
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
    isNew: true,
  },
  {
    id: 'savings-classroom',
    title: 'สมุดเงินออมนักเรียน (ฝาก-ถอน & สรุปยอด)',
    shortDesc: 'บันทึกรายการฝาก-ถอนรายคน คำนวณยอดคงเหลืออัตโนมัติ และพิมพ์สรุปห้อง',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: PiggyBank,
    iconTone: 'bg-teal-600 text-white',
    illustration: 'savings-book',
    steps: [
      {
        title: 'เลือกห้องเรียนและวันที่ทำรายการออมทรัพย์',
        detail: 'เข้าเมนู "เงินออมนักเรียน" เลือกห้องที่รับผิดชอบเพื่อดูรายชื่อนักเรียนพร้อมยอดเงินออมสะสมปัจจุบัน',
        highlightLabel: 'ยอดรวมเงินออมทั้งห้อง',
      },
      {
        title: 'บันทึกรายการฝากหรือถอนรายบุคคล',
        detail: 'กรอกจำนวนเงินฝาก/ถอนของนักเรียนที่ทำรายการในวันนั้น พร้อมหมายเหตุหากเป็นการเบิกค่าใช้จ่ายจำเป็น',
        highlightLabel: 'ช่องบันทึกฝาก / ถอนรายคน',
      },
      {
        title: 'ดูประวัติธุรกรรมและสมุดบัญชีรายคน',
        detail: 'คลิกดูรายการเดินบัญชีย้อนหลังของนักเรียนแต่ละคน พร้อมตรวจวัน-เวลาและผู้ทำรายการอย่างโปร่งใส',
        highlightLabel: 'ประวัติธุรกรรมย้อนหลัง',
      },
      {
        title: 'สรุปยอดและส่งออกรายงานเงินออม',
        detail: 'พิมพ์รายงานยอดเงินออมประจำเดือนหรือปลายภาคเรียนเพื่อแจ้งผู้ปกครองและส่งฝ่ายบริหารโรงเรียน',
        highlightLabel: 'ปุ่มพิมพ์ & ส่งออกสรุปเงินออม',
      },
    ],
    proTip: 'ยอดเงินออมของนักเรียนแต่ละคนจะแสดงในหน้า Student 360 และพอร์ทัลผู้ปกครอง (หากโรงเรียนเปิดสิทธิ์ให้ดู)',
    cta: 'เปิดเงินออมนักเรียน',
    href: '/app/dashboard?view=savings',
    tags: ['savings', 'เงินออม', 'ฝากเงิน', 'ถอนเงิน', 'สมุดออมทรัพย์'],
    allowedRoles: teacherRoles,
    moduleKey: 'savings',
  },
  {
    id: 'behavior-care-cases',
    title: 'บันทึกพฤติกรรม, ความประพฤติ & เคสดูแลช่วยเหลือ',
    shortDesc: 'บันทึกความดี ข้อห่วงใย คะแนนพฤติกรรม และติดตามวงจร Care Case จนปิดเคส',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: Heart,
    iconTone: 'bg-pink-600 text-white',
    illustration: 'behavior-care',
    steps: [
      {
        title: 'บันทึกพฤติกรรมเชิงบวกหรือข้อห่วงใย',
        detail: 'เข้าเมนู "พฤติกรรม & ดูแลช่วยเหลือ" เลือกนักเรียน ระบุหมวดพฤติกรรม (ทำความดี / มาสาย / ระเบียบวินัย) และคะแนน',
        highlightLabel: 'ฟอร์มบันทึกพฤติกรรม + / -',
      },
      {
        title: 'ดูคะแนนความประพฤติสะสมรายห้อง',
        detail: 'ระบบคำนวณคะแนนความประพฤติล่าสุดของนักเรียนทุกคน ช่วยให้เห็นแนวโน้มพฤติกรรมก่อนเกิดปัญหา',
        highlightLabel: 'คะแนนความประพฤติสะสม',
      },
      {
        title: 'เปิดเคสดูแลช่วยเหลือ (Care Case)',
        detail: 'กรณีต้องการดูแลใกล้ชิด ให้เปิดเคสแยกระดับความเร่งด่วน (ปกติ / เฝ้าระวัง / ด่วนมาก) พร้อมแนวทางช่วยเหลือ',
        highlightLabel: 'แถบความเร่งด่วน & เปิด Care Case',
      },
      {
        title: 'อัปเดตความคืบหน้าจนปิดเคสสำเร็จ',
        detail: 'บันทึกการติดตามผลเป็นระยะตั้งแต่ เปิดเคส → ดำเนินการ → เฝ้าติดตาม → ปิดเคส เก็บหลักฐานใน Student 360',
        highlightLabel: 'ไทม์ไลน์ติดตามสถานะเคส',
      },
    ],
    proTip: 'ประวัติการเปิด-ปิดเคสดูแลและพฤติกรรมทุกครั้งถูกบันทึกเวลาและผู้ดำเนินการอย่างครบถ้วน เหมาะใช้ประกอบการส่งต่อครูแนะแนว',
    cta: 'เปิดพฤติกรรม & ดูแลช่วยเหลือ',
    href: '/app/dashboard?view=behavior',
    tags: ['behavior', 'พฤติกรรม', 'คะแนนความประพฤติ', 'care case', 'เคสดูแล'],
    allowedRoles: teacherRoles,
    moduleKey: 'behavior',
  },
  {
    id: 'classroom-duty-roster',
    title: 'ตารางเวรห้องเรียน (Classroom Operations)',
    shortDesc: 'จัดแบ่งเวรทำความสะอาด จันทร์–ศุกร์ จากรายชื่อจริง พร้อมพิมพ์ติดบอร์ดหน้าห้อง',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: ClipboardCheck,
    iconTone: 'bg-lime-600 text-white',
    illustration: 'duty-roster',
    steps: [
      {
        title: 'เลือกห้องเรียนที่ต้องการจัดเวร',
        detail: 'เข้าเมนู "ตารางเวรห้องเรียน" ระบบดึงรายชื่อนักเรียนที่ active ในห้องนั้นขึ้นมาให้พร้อมจัดสรรทันที',
        highlightLabel: 'เลือกห้อง & รายชื่อนักเรียน',
      },
      {
        title: 'แบ่งกลุ่มเวรประจำวัน จันทร์–ศุกร์',
        detail: 'จัดแบ่งนักเรียนลงเวรแต่ละวันหรือสุ่มแบ่งกลุ่มเวรอัตโนมัติ พร้อมกำหนดหัวหน้าเวรประจำวันได้',
        highlightLabel: 'ตารางเวร 5 วัน (จ–ศ)',
      },
      {
        title: 'ระบุหน้าที่ย่อยและเช็กความเรียบร้อยรายวัน',
        detail: 'กำหนดจุดรับผิดชอบ เช่น กวาดห้อง ลบกระดาน จัดโต๊ะ ปิดไฟ-พัดลม และติ๊กตรวจเวรประจำวัน',
        highlightLabel: 'รายการหน้าที่ & เช็กตรวจเวร',
      },
      {
        title: 'พิมพ์ตารางเวรติดป้ายนิเทศหน้าห้องเรียน',
        detail: 'สั่งพิมพ์ตารางเวรขนาด A4 สะอาดตา ให้นักเรียนทุกคนเห็นหน้าที่ตนเองชัดเจนหน้าชั้นเรียน',
        highlightLabel: 'ปุ่มพิมพ์ตารางเวร A4',
      },
    ],
    proTip: 'สามารถปรับสลับคนหรือเพิ่มหน้าที่พิเศษในสัปดาห์สอบ/กิจกรรมบิ๊กคลีนนิ่งเดย์ได้ตลอดเวลาโดยไม่กระทบข้อมูลนักเรียน',
    cta: 'เปิดตารางเวรห้องเรียน',
    href: '/app/dashboard?view=classroom-operations',
    tags: ['duty', 'เวร', 'ตารางเวร', 'ทำความสะอาด', 'ห้องเรียน'],
    allowedRoles: teacherRoles,
    moduleKey: 'behavior',
    isNew: true,
  },
  {
    id: 'desirable-characteristics-8',
    title: 'คุณลักษณะอันพึงประสงค์ 8 ประการ & อ่าน คิดวิเคราะห์ เขียน',
    shortDesc: 'ประเมินระดับ 3–0 ตามเกณฑ์ สพฐ. 2551 แล้วซิงก์ลง ปพ.5 / ปพ.6 อัตโนมัติ',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: Award,
    iconTone: 'bg-orange-600 text-white',
    illustration: 'desirable-8',
    steps: [
      {
        title: 'เลือกห้องเรียนและภาคเรียนที่จะประเมิน',
        detail: 'เข้าเมนู "คุณลักษณะ 8 ประการ" เลือกห้องและสลับระหว่างแท็บคุณลักษณะ 8 ประการ กับ อ่าน คิดวิเคราะห์ เขียน',
        highlightLabel: 'เลือกห้อง & สลับแท็บเกณฑ์ สพฐ.',
      },
      {
        title: 'ประเมินระดับคุณภาพ 3 / 2 / 1 / 0 รายข้อ',
        detail: 'ให้ระดับดีเยี่ยม(3), ดี(2), ผ่าน(1) หรือไม่ผ่าน(0) ครบทั้ง 8 ข้อ (รักชาติ, ซื่อสัตย์, มีวินัย, ใฝ่เรียนรู้ ฯลฯ)',
        highlightLabel: 'ตารางให้ระดับคุณภาพ 3–0',
      },
      {
        title: 'ใช้ปุ่มกำหนดทั้งห้องแล้วค่อยปรับรายบุคคล',
        detail: 'สามารถตั้งค่าระดับมาตรฐานทั้งห้องได้เร็ว แล้วค่อยปรับลดหรือเพิ่มเฉพาะข้อสำหรับนักเรียนรายบุคคล',
        highlightLabel: 'ปุ่มตั้งค่ากลุ่ม & สรุปผลรวม',
      },
      {
        title: 'สรุปผลเข้าเอกสาร ปพ.5 และ ปพ.6 อัตโนมัติ',
        detail: 'ผลการตัดสินผ่านเกณฑ์จะถูกนำไปแสดงในสมุด ปพ.5 และใบรายงานผลการเรียน ปพ.6 โดยไม่ต้องกรอกซ้ำ',
        highlightLabel: 'ส่งผลเข้า ปพ.5 / ปพ.6 & ปิดเทอม',
      },
    ],
    proTip: 'เกณฑ์คุณลักษณะ 8 ประการและการอ่าน คิดวิเคราะห์ เขียน เป็น 1 ใน 4 มิติหลักที่ใช้ตรวจสอบความพร้อมเลื่อนชั้นใน "ศูนย์วิชาการ & ปิดเทอม"',
    cta: 'เปิดคุณลักษณะ 8 ประการ',
    href: '/app/dashboard?view=desirable-characteristics',
    tags: ['คุณลักษณะ', '8 ประการ', 'อ่าน คิดวิเคราะห์ เขียน', 'สพฐ', 'ปพ.5', 'ปพ.6'],
    allowedRoles: teacherRoles,
    moduleKey: 'behavior',
    isNew: true,
  },
  {
    id: 'randomizer-math-games',
    title: 'สุ่มชื่อ-แบ่งกลุ่มนักเรียน & คลังเกมคณิตศาสตร์',
    shortDesc: 'วงล้อสุ่มตอบคำถาม แบ่งกลุ่มกิจกรรมคละคน และเปิดเกมคณิตศาสตร์ในชั้นเรียน',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    icon: Dice5,
    iconTone: 'bg-fuchsia-600 text-white',
    illustration: 'randomizer-games',
    steps: [
      {
        title: 'เลือกห้องเรียนในหน้า "สุ่มชื่อ & แบ่งกลุ่ม"',
        detail: 'ดึงรายชื่อนักเรียนจริงของห้องมาแสดงอัตโนมัติ พร้อมตัวเลือกละเว้นคนที่เพิ่งตอบคำถามไปแล้ว',
        highlightLabel: 'เลือกห้อง & ตั้งค่าไม่ซ้ำคนเดิม',
      },
      {
        title: 'หมุนวงล้อสุ่มชื่อตอบคำถามหน้าชั้น',
        detail: 'กดหมุนวงล้อแบบภาพเคลื่อนไหวตื่นเต้น พร้อมบันทึกประวัติผู้ที่ถูกสุ่มแล้วในคาบเรียนนั้น',
        highlightLabel: 'วงล้อสุ่มชื่อเรียลไทม์',
      },
      {
        title: 'แบ่งกลุ่มกิจกรรมอัตโนมัติตามจำนวนคน/กลุ่ม',
        detail: 'ระบุจำนวนกลุ่มที่ต้องการ ให้ระบบจัดกลุ่มแบบสุ่มหรือคละเพศ/ความสามารถ แล้วคัดลอกหรือบันทึกผลได้ทันที',
        highlightLabel: 'แผงจัดแบ่งกลุ่มกิจกรรม',
      },
      {
        title: 'เปิดคลัง "เกมคณิตศาสตร์" เสริมการเรียนรู้',
        detail: 'คลิกเมนู "เกมคณิตศาสตร์" เพื่อเข้าคลังเกมประกอบการสอนบนโปรเจกเตอร์ เพิ่มความสนุกในชั่วโมงเรียน',
        highlightLabel: 'ลิงก์คลังเกมคณิตศาสตร์',
      },
    ],
    proTip: 'เมื่อเปิดขึ้นจอใหญ่หน้าห้องเรียน สามารถกดซ่อนคนที่ขาดเรียนในวันนั้นออกจากการสุ่มได้ทันที',
    cta: 'เปิดสุ่มชื่อ & แบ่งกลุ่ม',
    href: '/app/dashboard?view=randomizer',
    tags: ['randomizer', 'สุ่มชื่อ', 'แบ่งกลุ่ม', 'วงล้อ', 'เกมคณิตศาสตร์'],
    allowedRoles: teacherRoles,
    moduleKey: 'classroom_randomizer',
  },

  // ===================== 4. SCORES, POR POR & ACADEMIC HUB =====================
  {
    id: 'subject-cards-scorebook',
    title: 'การ์ดรายวิชา (1 การ์ด = 1 รหัสวิชา) & สมุดคะแนน',
    shortDesc: 'แยกรายวิชาและหมวดซ่อมเสริมชัดเจน กรอกคะแนนแบบ Excel รับผลจาก OMR ตัดเกรด 8 ระดับ',
    category: 'scores_academic',
    categoryLabel: 'คะแนน & ปิดเทอม',
    icon: GraduationCap,
    iconTone: 'bg-violet-600 text-white',
    illustration: 'scores-cards',
    steps: [
      {
        title: 'สร้างหรือเลือก "การ์ดรายวิชา" (1 การ์ด = 1 รหัสวิชา)',
        detail: 'เข้าเมนู "คะแนน & ตัดเกรด" รายวิชาแยกการ์ดตามรหัสวิชาและระดับชั้น พร้อมหมวด "วิชาซ่อมเสริม" แยกเป็นสัดส่วน',
        highlightLabel: 'การ์ดรายวิชา & หมวดซ่อมเสริม',
      },
      {
        title: 'กำหนดโครงสร้างช่องคะแนนและสัดส่วน (เช่น 70:30)',
        detail: 'ตั้งค่าช่องคะแนนเก็บก่อนกลางภาค สอบกลางภาค หลังกลางภาค และสอบปลายภาค รวมเต็ม 100 คะแนน',
        highlightLabel: 'โครงสร้างคะแนนเก็บ/สอบ 70:30',
      },
      {
        title: 'กรอกคะแนนหลายช่องทาง (พิมพ์ · วาง Excel · OMR · OCR)',
        detail: 'กรอกในตารางแบบ Excel-Grid, คัดลอกวางรวดเดียว, ดึงคะแนนจาก OMR/ควิซสด หรือสแกนใบคะแนนกระดาษ OCR',
        highlightLabel: 'ตารางสมุดคะแนน & ปุ่มซิงก์คะแนน',
      },
      {
        title: 'ตัดเกรด 8 ระดับ (4.0–0) & ตรวจสอบเด็กติด ร/0',
        detail: 'ระบบตัดเกรดตามเกณฑ์กระทรวง (80+=4.0, 50–54=1.0, <50=0) และไฮไลต์นักเรียนที่เสี่ยงไม่ผ่านทันที',
        highlightLabel: 'เกรด 8 ระดับ & สถานะติดตาม',
      },
    ],
    proTip: 'หมวดวิชาซ่อมเสริมช่วยแยกวิชาซ่อมหรือสอนเสริมออกจากวิชาปกติ ทำให้สมุดคะแนนไม่ปะปนและสรุปรายงานส่งวิชาการได้สะอาดตา',
    cta: 'เปิดคะแนน & ตัดเกรด',
    href: '/app/dashboard?view=scores',
    tags: ['scores', 'การ์ดรายวิชา', 'รหัสวิชา', 'ซ่อมเสริม', 'ตัดเกรด', 'สมุดคะแนน', 'excel'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'academic-hub-promotion',
    title: 'ศูนย์วิชาการ สพฐ., ปิดเทอม & เลื่อนชั้นอัตโนมัติ',
    shortDesc: 'ตรวจความพร้อม 4 มิติ สพฐ. คัดกรอง ป.6/ม.3/ม.6 ย้ายห้องอัตโนมัติ และ Undo ได้ 7 วัน',
    category: 'scores_academic',
    categoryLabel: 'คะแนน & ปิดเทอม',
    icon: FolderKanban,
    iconTone: 'bg-indigo-600 text-white',
    illustration: 'academic-hub',
    steps: [
      {
        title: 'ตรวจโครงสร้าง 8 กลุ่มสาระใน "ศูนย์วิชาการ & ปิดเทอม"',
        detail: 'เปิดดูวิชาที่เปิดสอนในแต่ละกลุ่มสาระและระดับชั้น พร้อมตรวจสอบความครบถ้วนของคะแนนก่อนปิดภาคเรียน',
        highlightLabel: 'โครงสร้าง 8 กลุ่มสาระ สพฐ.',
      },
      {
        title: 'สแกนความพร้อมนักเรียน 4 มิติ สพฐ. อัตโนมัติ',
        detail: 'ระบบตรวจครบ 4 ด้าน: เวลาเรียน ≥80%, ผลการเรียนรายวิชา (0/ร), คุณลักษณะ 8 ประการ และกิจกรรมพัฒนาผู้เรียน',
        highlightLabel: 'แผงตรวจความพร้อม 4 มิติ',
      },
      {
        title: 'ตรวจสอบผู้พร้อมเลื่อนชั้น / รอซ่อม / จบ ป.6·ม.3·ม.6',
        detail: 'แยกนักเรียนแต่ละคนชัดเจนว่าพร้อมเลื่อนชั้น ต้องซ่อมเสริมวิชาใด หรือครบเกณฑ์จบการศึกษา',
        highlightLabel: 'สถานะเลื่อนชั้น & จบการศึกษา',
      },
      {
        title: 'กด Rollover ย้ายห้องอัตโนมัติ (Undo ได้ 7 วัน)',
        detail: 'สั่งย้ายชั้นเรียนไปปีการศึกษาใหม่ทั้งห้องในคลิกเดียว หากพบข้อผิดพลาดสามารถกดย้อนกลับ (Undo) ได้ภายใน 7 วัน',
        highlightLabel: 'ปุ่ม Rollover & Undo 7 วัน',
      },
    ],
    proTip: 'ควรล็อกงวดคะแนน (Period Lock) หรือสำรองข้อมูล JSON ไว้ก่อนกดปิดภาคเรียนทุกครั้งเพื่อความอุ่นใจสูงสุด',
    cta: 'เปิดศูนย์วิชาการ & ปิดเทอม',
    href: '/app/dashboard?view=academic-hub',
    tags: ['academic hub', 'ปิดเทอม', 'เลื่อนชั้น', 'จบการศึกษา', 'rollover', 'undo', '8 กลุ่มสาระ'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'official-reports-porpor',
    title: 'ศูนย์พิมพ์รายงาน & เอกสารราชการ ปพ.5 / ปพ.6',
    shortDesc: 'ออก ปพ.5, ปพ.6, รายงานเวลาเรียน/เงินออม พร้อมตราโรงเรียนและผู้ลงนาม 4 ฝ่าย',
    category: 'scores_academic',
    categoryLabel: 'คะแนน & ปิดเทอม',
    icon: FileSpreadsheet,
    iconTone: 'bg-slate-900 text-white',
    illustration: 'reports-porpor',
    steps: [
      {
        title: 'เลือกประเภทรายงานในเมนู "พิมพ์รายงาน & ปพ."',
        detail: 'เลือกหมวดรายงานที่ต้องการ เช่น ปพ.5, ปพ.6 รายบุคคล, สถิติเวลาเรียน, เงินออม, พฤติกรรม หรือเคสดูแล',
        highlightLabel: 'แถบเลือกหมวดรายงาน & ปพ.',
      },
      {
        title: 'เลือกห้องเรียน ช่วงเวลา/เทอม และรายวิชา',
        detail: 'กรองตามห้องเรียน ปีการศึกษา ภาคเรียนที่ 1/2 หรือกำหนดช่วงวันที่เองได้อิสระ',
        highlightLabel: 'ตัวกรองห้อง เทอม และวันที่',
      },
      {
        title: 'ตรวจสอบหัวเอกสาร โลโก้ และผู้ลงนาม 4 ฝ่าย',
        detail: 'ระบบประทับตราโรงเรียนและรายชื่อ ผอ., วิชาการ, นายทะเบียน และครูประจำชั้นให้อัตโนมัติตามที่ตั้งค่าไว้',
        highlightLabel: 'พรีวิวหัวเอกสาร & ผู้ลงนาม 4 ฝ่าย',
      },
      {
        title: 'สั่งพิมพ์ A4 หรือส่งออก PDF / Excel (.xlsx) / CSV',
        detail: 'พิมพ์ลงกระดาษ A4 ส่งฝ่ายวิชาการ หรือส่งออกเป็นไฟล์ Excel/CSV เพื่อนำไปวิเคราะห์ต่อระดับเขตพื้นที่',
        highlightLabel: 'ปุ่มพิมพ์ A4 & Export PDF/XLSX',
      },
    ],
    proTip: 'หากชื่อผู้บริหารหรือตราโรงเรียนไม่ขึ้นบนหัวเอกสาร ให้ไปเติมข้อมูลใน ตั้งค่าโรงเรียน & บัญชี ก่อนแล้วกลับมาพรีวิวใหม่',
    cta: 'เปิดศูนย์รายงาน & ปพ.',
    href: '/app/dashboard?view=reports&reportView=attendance',
    tags: ['report', 'ปพ.5', 'ปพ.6', 'pdf', 'excel', 'รายงานราชการ', 'ผู้ลงนาม'],
    allowedRoles: reportRoles,
    moduleKey: 'reports',
  },

  // ===================== 5. STUDENTS 360, DMC & PARENT PORTAL =====================
  {
    id: 'dmc-import-quality',
    title: 'นำเข้านักเรียน DMC / CSV & ศูนย์ตรวจ Data Quality',
    shortDesc: 'นำเข้าไฟล์ DMC กระทรวงฯ จับคู่คอลัมน์อัตโนมัติ และสแกนหาข้อมูลซ้ำ/ตกหล่น',
    category: 'students_portal',
    categoryLabel: 'นักเรียน & ผู้ปกครอง',
    icon: DatabaseZap,
    iconTone: 'bg-sky-600 text-white',
    illustration: 'dmc-quality',
    steps: [
      {
        title: 'เตรียมไฟล์ DMC Excel หรือดาวน์โหลดเทมเพลต CSV',
        detail: 'เข้าเมนู "นำเข้า / ส่งออก" รองรับไฟล์ส่งออกจากระบบ DMC ของ สพฐ. โดยตรง หรือใช้ไฟล์ CSV/Excel มาตรฐานของโรงเรียน',
        highlightLabel: 'จุดอัปโหลด DMC / CSV',
      },
      {
        title: 'จับคู่คอลัมน์และตรวจหน้าพรีวิวก่อนบันทึก',
        detail: 'ระบบ Auto-mapping หัวตารางให้ พร้อมแสดงแถวที่มีข้อมูลไม่ครบหรือเลขบัตรประชาชนผิดพลาดให้แก้ก่อนนำเข้า',
        highlightLabel: 'พรีวิวแถว & Auto-mapping',
      },
      {
        title: 'ยืนยันนำเข้า & ระบบกันข้อมูลซ้ำซ้อน',
        detail: 'ตรวจสอบรหัสนักเรียนซ้ำเพื่อป้องกันการสร้างชื่อซ้อน เลือกอัปเดตข้อมูลเดิมหรือกู้คืนรายชื่อที่เคยเก็บถาวรได้',
        highlightLabel: 'ตัวกันซ้ำ & ยืนยันนำเข้า',
      },
      {
        title: 'ตรวจซ้ำที่ศูนย์ Data Quality',
        detail: 'เปิดแท็บ Data Quality เพื่อเช็กเด็กไม่มีห้อง เด็กผิดปีการศึกษา หรือชื่อซ้ำให้สะอาด 100% ก่อนเริ่มเช็กชื่อ',
        highlightLabel: 'ศูนย์สแกน Data Quality',
      },
    ],
    proTip: 'ก่อนกดนำเข้าทุกครั้ง แนะนำให้สร้างชื่อห้องเรียนปลายทาง (เช่น ป.1/1, ม.2/1) ไว้ให้ตรงกันก่อน หรือให้ระบบจับคู่ห้องอัตโนมัติ',
    cta: 'เปิดนำเข้า / ส่งออก',
    href: '/app/dashboard?view=import-export',
    tags: ['dmc', 'import', 'csv', 'excel', 'data quality', 'นำเข้านักเรียน', 'รายชื่อซ้ำ'],
    allowedRoles: ownerRoles,
    moduleKey: 'import_export',
  },
  {
    id: 'student-360-home-visit',
    title: 'ทะเบียน Student 360 & เยี่ยมบ้าน กสศ.01 (PDF)',
    shortDesc: 'ข้อมูลเด็กรายคนครบทุกมิติในหน้าเดียว พร้อมแบบเยี่ยมบ้าน กสศ.01 แนบภาพ 2 มุมพิมพ์ A4',
    category: 'students_portal',
    categoryLabel: 'นักเรียน & ผู้ปกครอง',
    icon: Users,
    iconTone: 'bg-emerald-600 text-white',
    illustration: 'student-360-visit',
    steps: [
      {
        title: 'ค้นหาและเปิดแฟ้ม Student 360 ของนักเรียน',
        detail: 'เข้าเมนู "นักเรียน" คลิกชื่อนักเรียนที่ต้องการ เพื่อดูสรุปเวลาเรียน คะแนน เงินออม สุขภาพ พฤติกรรม และข้อมูลผู้ปกครอง',
        highlightLabel: 'บัตรข้อมูล Student 360°',
      },
      {
        title: 'เปิดแท็บ "เยี่ยมบ้าน กสศ.01" และกรอกสภาพครอบครัว',
        detail: 'บันทึกข้อมูลรายได้ อาชีพผู้ปกครอง สภาพบ้าน การเดินทาง และความต้องการช่วยเหลือตามแบบฟอร์ม กสศ.01',
        highlightLabel: 'แบบฟอร์ม กสศ.01 & พิกัด GPS',
      },
      {
        title: 'แนบภาพถ่ายบ้าน 2 ภาพ (ระบบย่อเป็น .webp อัตโนมัติ)',
        detail: 'ถ่ายหรือเลือกภาพภายนอกบ้านและภาพภายในร่วมกับครอบครัว ระบบช่วยบีบอัดเป็น .webp เพื่อความเร็วในการโหลด',
        highlightLabel: 'อัปโหลดภาพเยี่ยมบ้าน 2 มุม',
      },
      {
        title: 'พิมพ์แบบฟอร์ม กสศ.01 เป็น PDF มาตรฐาน A4',
        detail: 'กดปุ่มพิมพ์ PDF พร้อมช่องลงนามครูที่ปรึกษาและผู้ปกครอง เก็บเป็นหลักฐานโครงการ กสศ. ได้ทันที',
        highlightLabel: 'ปุ่มพิมพ์ กสศ.01 PDF A4',
      },
    ],
    proTip: 'หากเชื่อมต่อ Google Drive BYOS ในตั้งค่าโรงเรียน ภาพถ่ายเยี่ยมบ้านทั้งหมดจะถูกจัดเก็บอย่างเป็นระเบียบใน Drive ของโรงเรียน/ครูเอง',
    cta: 'เปิดทะเบียน Student 360',
    href: '/app/dashboard?view=students',
    tags: ['student 360', 'เยี่ยมบ้าน', 'กสศ.01', 'pdf', 'รูปถ่าย', 'gps', 'ประวัตินักเรียน'],
    allowedRoles: teacherRoles,
    moduleKey: 'students',
  },
  {
    id: 'parent-qr-portal-leave',
    title: 'QR เชื่อมต่อผู้ปกครอง, Parent Portal & ใบลาออนไลน์',
    shortDesc: 'พิมพ์บัตร QR แจกผู้ปกครองสแกนดูเวลาเรียน ผลการเรียน ส่งใบลา และตรวจผลสาธารณะ',
    category: 'students_portal',
    categoryLabel: 'นักเรียน & ผู้ปกครอง',
    icon: KeyRound,
    iconTone: 'bg-cyan-600 text-white',
    illustration: 'parent-qr-portal',
    steps: [
      {
        title: 'ตั้งค่านโยบายการเปิดเผยข้อมูล (Public Report Policy)',
        detail: 'ในหน้า ตั้งค่าโรงเรียน กำหนดว่าอนุญาตให้ผู้ปกครอง/สาธารณะดูข้อมูลส่วนใดได้บ้าง เช่น เวลาเรียน เกรด หรือเงินออม',
        highlightLabel: 'ตั้งค่านโยบาย Public Report',
      },
      {
        title: 'สร้างและพิมพ์บัตร QR เชื่อมต่อผู้ปกครองทั้งห้อง',
        detail: 'เข้าเมนู "QR เชื่อมต่อผู้ปกครอง" สร้างรหัสเชื่อมต่อเฉพาะบุคคลและพิมพ์เป็นบัตรแจกผู้ปกครองในวันประชุมผู้ปกครอง',
        highlightLabel: 'พิมพ์บัตร QR เชื่อมต่อรายคน',
      },
      {
        title: 'ผู้ปกครองสแกนเข้า Parent Portal / Public Report',
        detail: 'เข้าดูข้อมูลบุตรหลานแบบเรียลไทม์ผ่าน /portal/parent หรือตรวจสอบผลการเรียนที่ /public/report',
        highlightLabel: 'หน้าจอมือถือ Parent Portal',
      },
      {
        title: 'ส่งคำขอใบลาออนไลน์ & แจ้งเตือนตรงถึงครู',
        detail: 'ผู้ปกครองสามารถยื่นใบลาป่วย/ลากิจจากมือถือ เพื่อให้ครูรับทราบและอัปเดตสถานะในหน้าเช็กชื่อได้รวดเร็ว',
        highlightLabel: 'ระบบส่งใบลาออนไลน์',
      },
    ],
    proTip: 'สามารถกด "สร้างรหัส QR ใหม่ (Regenerate)" รายคนได้ทันทีหากบัตรเชื่อมต่อเดิมสูญหาย เพื่อความปลอดภัยของข้อมูลนักเรียน',
    cta: 'เปิด QR เชื่อมต่อผู้ปกครอง',
    href: '/app/dashboard?view=parent-access',
    tags: ['parent', 'qr', 'ผู้ปกครอง', 'portal', 'ใบลา', 'public report', 'เชื่อมต่อผู้ปกครอง'],
    allowedRoles: teacherRoles,
    moduleKey: 'students',
    isNew: true,
  },

  // ===================== 6. ADMIN, AUTOMATION, DRIVE & SAFETY =====================
  {
    id: 'automation-telegram-alerts',
    title: 'ตั้งเวลาเตือนเด็กเสี่ยง (Automation) & Telegram',
    shortDesc: 'ตั้งกฎ Early Warning แจ้งเตือนขาดเรียน/เวลาเรียน <80% เข้ากล่องระบบและบอท Telegram',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    icon: Workflow,
    iconTone: 'bg-rose-600 text-white',
    illustration: 'automation-telegram',
    steps: [
      {
        title: 'กำหนดกฎ Early Warning ใน "ตั้งเวลาเตือนเด็กเสี่ยง"',
        detail: 'ตั้งเงื่อนไขแจ้งเตือนอัตโนมัติ เช่น ขาดเรียนติดต่อกัน ≥3 วัน, เวลาเรียนใกล้ต่ำกว่า 80% หรือคะแนนต่ำกว่าเกณฑ์',
        highlightLabel: 'กฎเกณฑ์ Early Warning',
      },
      {
        title: 'ตั้งเวลาสแกนอัตโนมัติประจำวัน/สัปดาห์',
        detail: 'เลือกช่วงเวลาที่ระบบจะตรวจสอบข้อมูลห้องเรียนและสรุปรายชื่อนักเรียนกลุ่มเสี่ยงให้อัตโนมัติ',
        highlightLabel: 'ตารางเวลาทำงาน Automation',
      },
      {
        title: 'เชื่อมต่อ Telegram Bot ของครูหรือกลุ่มงาน',
        detail: 'ใส่ Chat ID / Token เพื่อเชื่อมต่อช่องทาง Telegram รับข้อความแจ้งเตือนด่วนเข้ามือถือทันทีที่มีเด็กเข้าเกณฑ์เสี่ยง',
        highlightLabel: 'ตั้งค่าเชื่อม Telegram Bot',
      },
      {
        title: 'ติดตามและจัดการใน "กล่องแจ้งเตือน"',
        detail: 'เปิดเมนู "กล่องแจ้งเตือน" เพื่อดูรายการที่ยังไม่อ่านและกดเปิด Student 360 / เคสดูแลเพื่อเข้าไปช่วยเหลือได้ทันที',
        highlightLabel: 'กล่องแจ้งเตือน In-App & Telegram',
      },
    ],
    proTip: 'การเปิดเตือนเวลาเรียนต่ำกว่า 85% ล่วงหน้าช่วยให้ครูโทรติดตามผู้ปกครองได้ทันก่อนเด็กหมดสิทธิ์สอบ (ต่ำกว่า 80%)',
    cta: 'เปิดตั้งเวลาเตือนเด็กเสี่ยง',
    href: '/app/dashboard?view=automation',
    tags: ['automation', 'early warning', 'เด็กเสี่ยง', 'telegram', 'แจ้งเตือน', 'notifications'],
    allowedRoles: teacherRoles,
    moduleKey: 'student_care',
    isNew: true,
  },
  {
    id: 'school-profile-members',
    title: 'ตั้งค่าโรงเรียน, ผู้ลงนาม 4 ฝ่าย & เชิญครูจัดสิทธิ์',
    shortDesc: 'ตั้งโปรไฟล์สถานศึกษา โลโก้ ผู้ลงนาม เชิญครูทางอีเมล และจำกัดสิทธิ์รายห้อง (RLS)',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    icon: School,
    iconTone: 'bg-slate-800 text-white',
    illustration: 'school-settings',
    steps: [
      {
        title: 'กรอกข้อมูลโรงเรียน & อัปโหลดโลโก้สถานศึกษา',
        detail: 'เข้า "ตั้งค่าโรงเรียน & บัญชี" ระบุชื่อโรงเรียน เขตพื้นที่ ปีการศึกษาปัจจุบัน และอัปโหลดตราโรงเรียน PNG/JPG',
        highlightLabel: 'โปรไฟล์โรงเรียน & โลโก้',
      },
      {
        title: 'ตั้งชื่อ-ตำแหน่งผู้มีอำนาจลงนามครบ 4 ฝ่าย',
        detail: 'กรอกข้อมูล ผู้อำนวยการ, หัวหน้าฝ่ายวิชาการ, นายทะเบียน และครูประจำชั้น เพื่อให้รายงาน ปพ. ทั้งหมดลงชื่อตรงกัน',
        highlightLabel: 'ช่องผู้ลงนาม 4 ฝ่าย',
      },
      {
        title: 'เชิญครูและบุคลากรเข้าโรงเรียนผ่านอีเมล',
        detail: 'ส่งคำเชิญในส่วนจัดการสมาชิก หรืออนุมัติครูที่ขอเข้าร่วม Workspace พร้อมกำหนดบทบาท (Admin / ครู / Viewer)',
        highlightLabel: 'จัดการสมาชิก & คำเชิญครู',
      },
      {
        title: 'จำกัดสิทธิ์เฉพาะห้องเรียน/วิชาที่รับผิดชอบ',
        detail: 'มอบหมายห้องเรียนให้ครูที่ปรึกษา/ครูประจำวิชา โดยระบบบังคับสิทธิ์ด้วย Row Level Security (RLS) แยกโรงเรียน 100%',
        highlightLabel: 'ตั้งค่าสิทธิ์รายห้อง & RLS',
      },
    ],
    proTip: 'หากท่านดูแลมากกว่า 1 โรงเรียน หรือมีโรงเรียนทดลอง สามารถสลับได้ตลอดเวลาที่เมนู "เปลี่ยนโรงเรียน" (/app/select-workspace)',
    cta: 'เปิดตั้งค่าโรงเรียน & สมาชิก',
    href: '/app/dashboard?view=workspace-settings&tab=members#workspace-members',
    tags: ['workspace', 'members', 'roles', 'เชิญครู', 'ผู้ลงนาม', 'โลโก้', 'rls', 'สิทธิ์'],
    allowedRoles: ownerRoles,
    moduleKey: 'support',
  },
  {
    id: 'google-drive-byos',
    title: 'คลังหลักฐาน Google Drive (BYOS) & ภาพ .webp',
    shortDesc: 'เชื่อม Google Drive ของโรงเรียนหรือครูเพื่อเก็บภาพเยี่ยมบ้านและหลักฐานแบบ .webp',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    icon: HardDrive,
    iconTone: 'bg-blue-600 text-white',
    illustration: 'drive-byos',
    steps: [
      {
        title: 'เปิดส่วนคลังหลักฐาน Google Drive (BYOS)',
        detail: 'เข้าไปที่ "ตั้งค่าโรงเรียน & บัญชี" เลื่อนไปยังส่วนเชื่อมต่อพื้นที่จัดเก็บ Google Drive ของสถานศึกษา',
        highlightLabel: 'การ์ดตั้งค่า Google Drive BYOS',
      },
      {
        title: 'ลงชื่อเข้าใช้และอนุญาตสิทธิ์โฟลเดอร์ Drive',
        detail: 'เชื่อมบัญชี Google Workspace / Gmail เพื่อสร้างโฟลเดอร์จัดเก็บหลักฐานแยกตามโรงเรียนและปีการศึกษาของท่านเอง',
        highlightLabel: 'เชื่อมบัญชี & โฟลเดอร์ปลายทาง',
      },
      {
        title: 'ระบบบีบอัดรูปถ่ายเป็น .webp อัตโนมัติก่อนอัปโหลด',
        detail: 'เมื่อถ่ายภาพเยี่ยมบ้าน กสศ.01 หรือแนบหลักฐาน ระบบจะแปลงและย่อเป็น .webp ให้ประหยัดพื้นที่ Drive สูงสุด',
        highlightLabel: 'บีบอัดภาพ .webp อัตโนมัติ',
      },
      {
        title: 'เปิดดูและตรวจสอบความสมบูรณ์ของลิงก์หลักฐาน',
        detail: 'รูปภาพและไฟล์เชื่อมกับ Student 360 โดยเจ้าของโรงเรียน/ครูยังคงเป็นเจ้าของไฟล์บน Google Drive เต็มรูปแบบ',
        highlightLabel: 'สถานะจัดเก็บ & เปิดดูหลักฐาน',
      },
    ],
    proTip: 'การใช้ BYOS (Bring Your Own Storage) ช่วยให้โรงเรียนควบคุมความเป็นส่วนตัวและโควตาพื้นที่เก็บภาพถ่ายระยะยาวได้เอง 100%',
    cta: 'ตั้งค่าคลังหลักฐาน Drive',
    href: '/app/dashboard?view=workspace-settings&tab=storage',
    tags: ['google drive', 'byos', 'หลักฐาน', 'webp', 'รูปเยี่ยมบ้าน', 'storage'],
    allowedRoles: ownerRoles,
    moduleKey: 'support',
    isNew: true,
  },
  {
    id: 'period-locks-academic-year',
    title: 'ล็อกงวดข้อมูล (Period Locks) & บริหารปีการศึกษา',
    shortDesc: 'ป้องกันการแก้คะแนนและเวลาเรียนย้อนหลังหลังส่งวิชาการ พร้อมจัดการภาคเรียน',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    icon: LockKeyhole,
    iconTone: 'bg-amber-600 text-white',
    illustration: 'period-locks',
    steps: [
      {
        title: 'เปิดหน้า "ล็อกงวดข้อมูล" หรือ "ปีการศึกษา"',
        detail: 'เข้าเมนู "ล็อกงวดข้อมูล" (สำหรับผู้ดูแล) เพื่อดูสถานะแต่ละภาคเรียนหรืองวดคะแนนที่กำลังเปิดอยู่',
        highlightLabel: 'รายการงวดคะแนน & เวลาเรียน',
      },
      {
        title: 'เลือกโมดูลและช่วงวันที่/ภาคเรียนที่ต้องการล็อก',
        detail: 'เลือกล็อกเฉพาะงวดบันทึกคะแนนกลางภาค/ปลายภาค หรืองวดเช็กชื่อประจำเดือนหลังตรวจสอบยอดเรียบร้อยแล้ว',
        highlightLabel: 'ตัวเลือกขอบเขตการล็อกงวด',
      },
      {
        title: 'เปิดสถานะล็อก — ป้องกันแก้ไขย้อนหลังทันที',
        detail: 'เมื่อเปิดล็อก ครูผู้สอนจะเห็นข้อมูลแบบอ่านอย่างเดียว ป้องกันการแก้ตัวเลขหลังออก ปพ.5/ปพ.6 ไปแล้ว',
        highlightLabel: 'สวิตช์ Locked / Unlocked',
      },
      {
        title: 'ปลดล็อกชั่วคราวเมื่อต้องแก้ไขกรณีพิเศษ',
        detail: 'ผู้ดูแลโรงเรียนสามารถปลดล็อกเฉพาะงวดเพื่อให้ครูแก้คะแนนตกหล่น แล้วค่อยกดล็อกกลับ พร้อมบันทึกใน Audit Log',
        highlightLabel: 'บันทึกการปลดล็อกใน Audit Log',
      },
    ],
    proTip: 'ทุกครั้งที่เกิดข้อผิดพลาด "ไม่สามารถแก้ไขคะแนนได้" ให้ตรวจสอบเมนูล็อกงวดข้อมูลเป็นอันดับแรก',
    cta: 'เปิดล็อกงวดข้อมูล',
    href: '/app/dashboard?view=period-locks',
    tags: ['period lock', 'ล็อกงวด', 'ปีการศึกษา', 'ป้องกันแก้ไขคะแนน', 'วิชาการ'],
    allowedRoles: ownerRoles,
    moduleKey: 'support',
    isNew: true,
  },
  {
    id: 'data-safety-audit-package',
    title: 'สำรองข้อมูล, ถังขยะกู้คืน, Audit Logs & แพ็กเกจ VIP',
    shortDesc: 'สำรองไฟล์ JSON ทั้งโรงเรียน กู้คืนข้อมูลจากถังขยะ และตรวจประวัติการใช้งานย้อนหลัง',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    icon: Bell,
    iconTone: 'bg-slate-900 text-white',
    illustration: 'data-safety',
    steps: [
      {
        title: 'ส่งออกไฟล์สำรองข้อมูลทั้งโรงเรียน (Backup JSON)',
        detail: 'เข้าเมนู "สำรองข้อมูล & ถังขยะ" เพื่อดาวน์โหลดชุดสำรองข้อมูลนักเรียน คะแนน และกิจกรรมเก็บไว้ก่อนปิดเทอม',
        highlightLabel: 'สำรองข้อมูล Workspace JSON',
      },
      {
        title: 'กู้คืนนักเรียนหรือห้องเรียนที่เผลอลบจากถังขยะ',
        detail: 'เปิดแท็บ "ถังขยะ & กู้คืน" เมื่อลบแบบเก็บถาวร สามารถกดปุ่มกู้คืนกลับมาใช้งานต่อได้โดยไม่เสียประวัติเก่า',
        highlightLabel: 'ถังขยะกู้คืน (Trash Restore)',
      },
      {
        title: 'ตรวจสอบประวัติแก้ไขใน "ประวัติระบบ (Audit)"',
        detail: 'เข้าเมนู "ประวัติระบบ" เพื่อค้นหาว่าบัญชีใด สร้าง แก้ไข หรือลบข้อมูลคะแนน/นักเรียน/เคสดูแล เมื่อวันที่เท่าใด',
        highlightLabel: 'Cross-Module Audit Logs',
      },
      {
        title: 'ตรวจสอบสิทธิ์แพ็กเกจ ClassCare 360 VIP',
        detail: 'เข้าเมนู "แพ็กเกจ" (/app/package) เพื่อดูวันหมดอายุ ต่ออายุ หรือแนบสลิปเปิดใช้งานสิทธิ์ครบทุกโมดูล',
        highlightLabel: 'หน้าแพ็กเกจ ClassCare 360 VIP',
      },
    ],
    proTip: 'แนะนำให้สำรองข้อมูล JSON อย่างน้อยเดือนละ 1 ครั้ง และก่อนดำเนินการปิดภาคเรียน/เลื่อนชั้นเสมอ',
    cta: 'เปิดสำรองข้อมูล & ถังขยะ',
    href: '/app/dashboard?view=data-safety',
    tags: ['backup', 'restore', 'trash', 'audit', 'ถังขยะ', 'กู้คืน', 'สำรองข้อมูล', 'vip', 'แพ็กเกจ'],
    allowedRoles: ownerRoles,
    moduleKey: 'support',
  },
  {
    id: 'troubleshooting-common',
    title: 'แก้ปัญหาที่พบบ่อย (นักเรียนไม่ขึ้น · OMR · แก้คะแนนไม่ได้)',
    shortDesc: 'เช็กลิสต์แก้ปัญหาเฉพาะหน้า 4 จุดสำคัญที่พบบ่อยที่สุดในการใช้งานจริง',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    icon: HelpCircle,
    iconTone: 'bg-amber-600 text-white',
    illustration: 'troubleshooting',
    steps: [
      {
        title: 'นักเรียนนำเข้าแล้วไม่ขึ้น: เช็กตัวกรอง & Data Quality',
        detail: 'ดูตัวกรองห้องเรียน/ปีการศึกษาด้านบน แล้วเปิด "นักเรียน → Data Quality" เพื่อตรวจเด็กไม่มีห้องหรือถูกเก็บถาวร',
        highlightLabel: '1. เช็ก Data Quality & ตัวกรอง',
      },
      {
        title: 'สแกน OMR พลาด: วางให้เห็น ≥3 มุม หรือใช้ Gemini AI',
        detail: 'ตรวจสอบว่ามุมเป้าอย่างน้อย 3 จาก 4 มุมไม่ถูกบัง ลดแสงสะท้อนจัด หรือกด "ให้ Gemini AI ช่วยตรวจซ้ำ" สำหรับใบที่ยับหนัก',
        highlightLabel: '2. แก้ปัญหาสแกน OMR Vision',
      },
      {
        title: 'แก้คะแนน/เช็กชื่อไม่ได้: ตรวจ Period Lock & สิทธิ์ Viewer',
        detail: 'ตรวจว่าติด "ล็อกงวดข้อมูล" อยู่หรือไม่ หรือบัญชีได้รับสิทธิ์เป็น Viewer (ดูอย่างเดียว) ให้แจ้ง Admin ปลดล็อก/ปรับสิทธิ์',
        highlightLabel: '3. ตรวจ Period Lock & บทบาท',
      },
      {
        title: 'AI ใช้งานไม่ได้: ตรวจ Gemini API Key ในตั้งค่าโรงเรียน',
        detail: 'เข้าไปตรวจว่ากรอก Gemini API Key ครบถ้วนและยังไม่เกินโควตาฟรี 1,500 ครั้ง/วัน ในเมนูตั้งค่าโรงเรียน',
        highlightLabel: '4. ตรวจ Gemini API Key',
      },
    ],
    proTip: 'สามารถเปิดดูรหัสข้อผิดพลาดหรือประวัติการแก้ข้อมูลย้อนหลังได้ที่ "ประวัติระบบ (Audit)" และ "ศูนย์ดูแลข้อมูล (Data Safety)"',
    cta: 'เปิดศูนย์ Data Quality',
    href: '/app/dashboard?view=students&studentView=quality',
    tags: ['faq', 'ปัญหา', 'นักเรียนไม่ขึ้น', 'omr ไม่ชัด', 'แก้ไม่ได้', 'ลบไม่ได้', 'troubleshooting'],
    allowedRoles: reportRoles,
    moduleKey: 'students',
  },
];

export const VIEW_GUIDE_IDS: Record<string, string[]> = {
  overview: ['today-overview-brief', 'mobile-super-app', 'ai-nong-care-gemini'],
  'system-overview': ['today-overview-brief', 'official-reports-porpor', 'academic-hub-promotion'],
  students: ['student-360-home-visit', 'dmc-import-quality', 'parent-qr-portal-leave', 'troubleshooting-common'],
  'teacher-work': ['attendance-homeroom-subject', 'ai-smart-ocr-3', 'schedule-calendar'],
  'student-health': ['student-health-routine', 'student-360-home-visit'],
  schedule: ['schedule-calendar', 'ai-smart-ocr-3', 'ai-nong-care-gemini'],
  scores: ['subject-cards-scorebook', 'ai-semester-exam', 'ai-rubric-remedial', 'ai-smart-ocr-3'],
  'omr-scanner': ['omr-vision-3', 'exam-studio-3way', 'omr-sheet-print', 'omr-item-analysis'],
  'academic-hub': ['academic-hub-promotion', 'official-reports-porpor', 'period-locks-academic-year'],
  savings: ['savings-classroom', 'official-reports-porpor', 'student-360-home-visit'],
  behavior: ['behavior-care-cases', 'desirable-characteristics-8', 'automation-telegram-alerts'],
  'classroom-operations': ['classroom-duty-roster', 'behavior-care-cases'],
  'desirable-characteristics': ['desirable-characteristics-8', 'academic-hub-promotion', 'official-reports-porpor'],
  'parent-access': ['parent-qr-portal-leave', 'student-360-home-visit', 'school-profile-members'],
  automation: ['automation-telegram-alerts', 'attendance-homeroom-subject'],
  randomizer: ['randomizer-math-games'],
  reports: ['official-reports-porpor', 'school-profile-members', 'academic-hub-promotion'],
  'daily-brief': ['today-overview-brief', 'official-reports-porpor', 'attendance-homeroom-subject'],
  'school-calendar': ['schedule-calendar', 'attendance-homeroom-subject'],
  'import-export': ['dmc-import-quality', 'data-safety-audit-package', 'troubleshooting-common'],
  'data-safety': ['data-safety-audit-package', 'dmc-import-quality', 'period-locks-academic-year', 'troubleshooting-common'],
  notifications: ['automation-telegram-alerts', 'parent-qr-portal-leave'],
  'workspace-settings': ['school-profile-members', 'google-drive-byos', 'ai-nong-care-gemini', 'parent-qr-portal-leave', 'troubleshooting-common'],
  'period-locks': ['period-locks-academic-year', 'academic-hub-promotion', 'data-safety-audit-package', 'troubleshooting-common'],
  'academic-year': ['period-locks-academic-year', 'academic-hub-promotion', 'school-profile-members'],
  setup: ['school-profile-members', 'data-safety-audit-package', 'troubleshooting-common'],
  audit: ['data-safety-audit-package', 'period-locks-academic-year', 'school-profile-members'],
  package: ['data-safety-audit-package', 'school-profile-members', 'troubleshooting-common'],
  'superadmin-dashboard': ['data-safety-audit-package', 'school-profile-members', 'troubleshooting-common'],
};

const guideById = new Map<string, HelpGuideItem>(HELP_GUIDES.map((guide) => [guide.id, guide]));

export function getContextualGuidesForView(
  activeView: string,
  search: string,
  session?: AppSessionContext,
): HelpGuideItem[] {
  if (!activeView || activeView === 'help-center') return [];
  const rawIds = VIEW_GUIDE_IDS[activeView];
  if (!rawIds || rawIds.length === 0) return [];

  const params = new URLSearchParams(search);
  const prioritizedIds = [...rawIds];

  const promoteId = (id: string) => {
    const idx = prioritizedIds.indexOf(id);
    if (idx > 0) {
      prioritizedIds.splice(idx, 1);
      prioritizedIds.unshift(id);
    }
  };

  if (activeView === 'omr-scanner') {
    const omrTab = params.get('omrTab');
    if (omrTab === 'studio' || omrTab === 'live') promoteId('exam-studio-3way');
    else if (omrTab === 'designer') promoteId('omr-sheet-print');
    else if (omrTab === 'analysis') promoteId('omr-item-analysis');
  } else if (activeView === 'students') {
    const studentView = params.get('studentView');
    if (studentView === 'quality') promoteId('dmc-import-quality');
    else if (studentView === 'portal') promoteId('parent-qr-portal-leave');
  }

  return prioritizedIds
    .map((id) => guideById.get(id))
    .filter((guide): guide is HelpGuideItem => Boolean(guide))
    .filter((guide) => {
      if (!session) return true;
      return (
        guide.allowedRoles.includes(session.profile.role) &&
        canUseModule(session.subscription, guide.moduleKey)
      );
    });
}

