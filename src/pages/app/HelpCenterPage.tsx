import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  DatabaseZap,
  FileSpreadsheet,
  GraduationCap,
  HeartPulse,
  KeyRound,
  LifeBuoy,
  Link as LinkIcon,
  LockKeyhole,
  Route,
  ScanLine,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import { ContextLink } from '../../components/navigation/ContextLink';
import { canUseModule } from '../../lib/entitlements';
import { canManageWorkspace, roleLabels } from '../../lib/roles';
import type { AppSessionContext, ModuleKey, WorkspaceRole } from '../../types/core';

interface HelpCenterPageProps {
  session: AppSessionContext;
}

interface HelpLinkAccess {
  allowedRoles: WorkspaceRole[];
  moduleKey: ModuleKey;
}

export type GuideCategory =
  | 'all'
  | 'exam_omr'
  | 'ai_tools'
  | 'daily_care'
  | 'scores_academic'
  | 'students_portal'
  | 'admin_safety';

export interface GuideCard extends HelpLinkAccess {
  id: string;
  title: string;
  category: GuideCategory;
  categoryLabel: string;
  body: string;
  steps?: string[];
  cta: string;
  href: string;
  tags: string[];
  isNew?: boolean;
}

const teacherRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner', 'teacher_member'];
const ownerRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner'];
const reportRoles: WorkspaceRole[] = [...teacherRoles, 'viewer'];

const CHECKLIST_STORAGE_KEY = 'classcare_help_readiness_checklist_v2';

const startSteps: Array<HelpLinkAccess & { title: string; body: string; href: string }> = [
  {
    title: '1. ตั้งค่าโรงเรียน & ผู้ลงนาม 4 ฝ่าย',
    body: 'กรอกชื่อโรงเรียน สังกัด ปีการศึกษา โลโก้ และผู้ลงนาม 4 ฝ่าย (ผอ., วิชาการ, ทะเบียน, ครูประจำชั้น) เพื่อให้ ปพ.5/ปพ.6 ประทับหัวเอกสารอัตโนมัติ',
    href: '/app/dashboard?view=workspace-settings#workspace-profile',
    allowedRoles: ownerRoles,
    moduleKey: 'support',
  },
  {
    title: '2. สร้างห้องเรียน & นำเข้านักเรียน DMC',
    body: 'เพิ่มห้องเรียนตามระดับชั้น แล้วนำเข้ารายชื่อจากไฟล์ DMC Excel หรือ CSV พร้อมตรวจแถวซ้ำและเลขประจำตัวก่อนยืนยัน',
    href: '/app/dashboard?view=import-export',
    allowedRoles: ownerRoles,
    moduleKey: 'import_export',
  },
  {
    title: '3. ตรวจคุณภาพข้อมูล (Data Quality)',
    body: 'คัดกรองนักเรียนไม่มีห้อง ชื่อซ้ำ หรือผิดปีการศึกษา เพื่อให้รายชื่อครบ 100% ในทุกโมดูลเช็กชื่อ สมุดคะแนน และรายงาน',
    href: '/app/dashboard?view=students&studentView=quality',
    allowedRoles: teacherRoles,
    moduleKey: 'students',
  },
  {
    title: '4. จัดตารางสอน & ปฏิทินโรงเรียน',
    body: 'สแกนตารางสอนด้วย AI OCR หรือกรอกคาบเรียน พักเที่ยง รายวิชา และกำหนดวันเปิด-ปิดเทอม วันหยุด วันสอบบนปฏิทินกลาง',
    href: '/app/dashboard?view=schedule&scheduleView=settings',
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
  },
  {
    title: '5. เริ่มสอน ออกข้อสอบ OMR/AI & ปิดเทอม',
    body: 'เช็กชื่อ บันทึกสุขภาพ/เงินออม/พฤติกรรม สแกนข้อสอบ OMR Vision 3.0 กรอกคะแนน พิมพ์ ปพ.5/ปพ.6 และเลื่อนชั้นอัตโนมัติ',
    href: '/app/dashboard?view=omr-scanner',
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
  },
];

const guideCards: GuideCard[] = [
  // ===================== 1. EXAM, OMR & LIVE QUIZ =====================
  {
    id: 'omr-vision-3',
    title: 'ตรวจข้อสอบกระดาษ OMR Vision 3.0 (แก้เอียง · กระดาษยับ · นิ้วบังมุม)',
    category: 'exam_omr',
    categoryLabel: 'ข้อสอบ & OMR',
    body: 'ส่องกล้องมือถือหรืออัปโหลดภาพกระดาษคำตอบ OMR ระบบ Computer Vision จับเป้าวงกลมซ้อน 4 มุมอัตโนมัติ แก้ภาพเอียงสูงสุด ~45°, กู้คืนมุมที่ 4 เมื่อนิ้วหรือเงาบัง, ปรับตำแหน่งรายแถวสำหรับกระดาษยับเป็นคลื่น และรองรับทั้งดินสอ 2B, ปากกากากบาท X และโหมด Gemini AI ช่วยอ่านซ้ำ',
    steps: [
      'เข้าเมนู ตรวจข้อสอบ (OMR) แล้วเลือกชุดข้อสอบหรือตั้งเฉลยด่วน (รองรับ Quick Paste เช่น "1ก 2ข 3ฟรี")',
      'สแกนผ่านกล้องคอมพ์ ส่งต่อกล้องมือถือด้วย QR Handoff หรืออัปโหลดภาพเป็นชุดพร้อมกันได้',
      'ตรวจทานข้อที่ไม่มั่นใจ/ฝนซ้ำ แล้วกดส่งคะแนนลงสมุดคะแนน ปพ.5 จริงในคลิกเดียว',
    ],
    cta: 'เปิดตรวจข้อสอบ OMR',
    href: '/app/dashboard?view=omr-scanner',
    tags: ['omr', 'vision', 'ตรวจข้อสอบ', 'สแกน', 'กระดาษยับ', 'นิ้วบังมุม', 'ข้อฟรี', 'qr handoff', 'กล้องมือถือ'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'exam-studio-3way',
    title: 'สตูดิโอข้อสอบ 3 ทาง: OMR กระดาษ · สอบมือถือ · ควิซสด PIN 6 หลัก',
    category: 'exam_omr',
    categoryLabel: 'ข้อสอบ & OMR',
    body: 'พิมพ์โจทย์หรือให้ AI ช่วยร่างข้อสอบครั้งเดียว ใช้งานได้ครบ 3 รูปแบบ ทั้งพิมพ์ชุดข้อสอบ A4 + กระดาษ OMR, เปิดสอบออนไลน์บนมือถือนักเรียน (/exam/:pin) แบบปักธงทวนข้อและกันส่งตกหล่น หรือเปิดเล่นควิซสดหน้าชั้นเรียนพร้อมลีดเดอร์บอร์ด',
    steps: [
      'เลือกโหมด "ตั้งเฉลยด่วน OMR" หากมีโจทย์กระดาษอยู่แล้ว หรือ "พิมพ์โจทย์เต็ม" เพื่อออกข้อสอบครบชุด',
      'รองรับปรนัย 4/5 ตัวเลือก, ข้อแจกฟรี (ทุกคำตอบได้คะแนน), เฉลยได้หลายข้อ และคำตอบสั้น 3 ระดับ',
      'คลิก "เปิดสอบมือถือ / ควิซสด" เพื่อรับรหัส PIN 6 หลัก + QR ให้นักเรียนสแกนเข้าสอบทันทีโดยไม่ต้องล็อกอิน',
    ],
    cta: 'เปิดสตูดิโอข้อสอบ',
    href: '/app/dashboard?view=omr-scanner&omrTab=studio',
    tags: ['studio', 'hybrid exam', 'live quiz', 'ควิซสด', 'สอบออนไลน์', 'pin', 'exam', 'พิมพ์โจทย์'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'omr-sheet-print',
    title: 'พิมพ์กระดาษคำตอบ OMR รายคน & พิมพ์ชุดข้อสอบ A4 พร้อมเฉลยครู',
    category: 'exam_omr',
    categoryLabel: 'ข้อสอบ & OMR',
    body: 'ออกแบบและสั่งพิมพ์กระดาษคำตอบ OMR ได้ตั้งแต่ 1–100 ข้อ ทั้งแบบครึ่งแผ่น A4 ประหยัดกระดาษและเต็มแผ่น A4 รองรับรหัสชุดข้อสอบ 01–04 พร้อมพิมพ์ชื่อ-เลขที่ และ QR Code รายคนทั้งห้อง นอกจากนี้ยังสั่งพิมพ์เล่มข้อสอบ A4 (ชุดนักเรียน / เฉลยครู) ได้จากหน้าเดียวกัน',
    steps: [
      'แท็บ "พิมพ์กระดาษ" เลือกจำนวนข้อ (1–100), จำนวนตัวเลือก (4 หรือ 5) และรหัสชุดข้อสอบ',
      'เปิดโหมด "พิมพ์ชื่อ + QR รายคนทั้งห้อง" เพื่อลดปัญหานักเรียนฝนเลขที่ผิด',
      'หากมีโจทย์ในสตูดิโอ สามารถกด "พิมพ์ชุดข้อสอบ A4" หรือ "พิมพ์เฉลยครู" ได้ทันที',
    ],
    cta: 'ออกแบบกระดาษ OMR',
    href: '/app/dashboard?view=omr-scanner&omrTab=sheet',
    tags: ['พิมพ์กระดาษ', 'กระดาษคำตอบ', 'a4', 'เฉลยครู', 'ชุดข้อสอบ', 'qr', '100 ข้อ'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'omr-item-analysis',
    title: 'ตารางคะแนนรายคน, วิเคราะห์ความยากง่ายรายข้อ (p-Value) & ส่งออก CSV',
    category: 'exam_omr',
    categoryLabel: 'ข้อสอบ & OMR',
    body: 'สรุปคะแนนนักเรียนทุกคนแบบเรียงเลขที่และอันดับ ดูค่าเฉลี่ย สูงสุด ต่ำสุด พร้อมวิเคราะห์รายข้อว่าข้อใดง่าย/ยากเกินไปและเด็กตอบตัวลวงไหนบ่อยที่สุด ส่งออกเป็นไฟล์ CSV หรือซิงก์คะแนนเข้าสมุดคะแนน ปพ.5 ได้ทันที',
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
    title: 'AI ออกข้อสอบกลางภาค / ปลายภาค สพฐ. & ผัง Test Blueprint',
    category: 'ai_tools',
    categoryLabel: 'AI & Smart OCR',
    body: 'ระบุรายวิชาและหน่วยการเรียนรู้ได้หลายหน่วยพร้อมกัน ให้ AI วิเคราะห์รหัสตัวชี้วัด สพฐ. อัตโนมัติ จัดสรรโควตาข้อสอบแบบสมดุลหรือกำหนดเอง บังคับกำกับตัวชี้วัดท้ายข้อ และสร้างตารางผังวิเคราะห์ข้อสอบ (Test Blueprint) ตามระดับ Bloom ส่งฝ่ายวิชาการได้ทันที',
    cta: 'เปิดศูนย์ข้อสอบ สพฐ.',
    href: '/app/dashboard?view=scores',
    tags: ['blueprint', 'สพฐ', 'ตัวชี้วัด', 'กลางภาค', 'ปลายภาค', 'bloom', 'ai', 'ออกข้อสอบ'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
  },
  {
    id: 'ai-rubric-remedial',
    title: 'AI สร้างเกณฑ์รูบริก 4 ระดับ & ข้อสอบซ่อมเสริมเฉพาะจุด',
    category: 'ai_tools',
    categoryLabel: 'AI & Smart OCR',
    body: 'สร้างเกณฑ์ประเมินรูบริก 4 ระดับ (ดีเยี่ยม / ดี / พอใช้ / ปรับปรุง) ตามตัวชี้วัด สพฐ. เพื่อแนบ ปพ.5 และสร้างข้อสอบซ่อมเสริม 1–30 ข้อที่ดักจุดที่นักเรียนมักเข้าใจผิด พร้อมเฉลยอธิบายตัวลวงละเอียด',
    cta: 'เปิดเครื่องมือรูบริก & ซ่อมเสริม',
    href: '/app/dashboard?view=scores',
    tags: ['rubric', 'รูบริก', '4 ระดับ', 'remedial', 'ซ่อมเสริม', 'ai'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
  },
  {
    id: 'ai-smart-ocr-3',
    title: 'AI Smart OCR 3 แบบ: สแกนตารางสอน · ใบเช็กชื่อ · ใบคะแนนกระดาษ',
    category: 'ai_tools',
    categoryLabel: 'AI & Smart OCR',
    body: 'ลดงานคีย์มือด้วยกล้องถ่ายรูปเอกสาร 3 จุดหลัก: (1) ถ่ายรูปตารางสอนกระดาษลงระบบใน 5 วิ พร้อมปุ่มหมุนภาพ 90°, (2) ถ่ายใบเช็กชื่อแถวเทียบเลขที่นักเรียน, และ (3) ถ่ายสมุดจดคะแนนให้ AI หยอดลงตาราง ปพ.5 พร้อมแถบเตือนรายการที่ไม่มั่นใจให้ครูตรวจก่อนบันทึก',
    steps: [
      'สแกนตารางสอน: ไปที่ ตารางสอน -> ปุ่มสแกนตารางสอน AI',
      'สแกนใบเช็กชื่อ: ไปที่ เช็กชื่อ -> ปุ่มสแกนใบเช็กชื่อ AI',
      'สแกนใบคะแนน: ไปที่ คะแนน & ตัดเกรด -> เลือกวิชา -> ปุ่มสแกนใบคะแนน AI',
    ],
    cta: 'ลองสแกนตารางสอน AI',
    href: '/app/dashboard?view=schedule',
    tags: ['ocr', 'สแกนตารางสอน', 'สแกนใบเช็กชื่อ', 'สแกนคะแนน', 'ถ่ายรูป', 'ai'],
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
    isNew: true,
  },
  {
    id: 'ai-nong-care-gemini',
    title: 'น้องแคร์ AI (ผู้ช่วย 7 มิติ) & ตั้งค่า Gemini API ฟรี 1,500 ครั้ง/วัน',
    category: 'ai_tools',
    categoryLabel: 'AI & Smart OCR',
    body: 'กดปุ่ม "น้องแคร์ AI" เพื่อถามตารางสอนวันนี้ สรุปสถิติมาเรียน วิเคราะห์พฤติกรรมหรือนักเรียนกลุ่มเสี่ยง โดยทำงานผ่าน Edge Proxy ฝั่งเซิร์ฟเวอร์พร้อมแคชบริบท 90 วินาที และรองรับการใส่คีย์ Google Gemini ฟรี 1,500 ครั้ง/วัน ในหน้าตั้งค่าโรงเรียน',
    cta: 'ตั้งค่า Gemini API Key',
    href: '/app/dashboard?view=workspace-settings',
    tags: ['น้องแคร์', 'chatbot', 'gemini', 'api key', 'proxy', 'ai', 'ผู้ช่วยครู'],
    allowedRoles: teacherRoles,
    moduleKey: 'support',
  },

  // ===================== 3. DAILY CARE & CLASSROOM =====================
  {
    id: 'today-overview-brief',
    title: 'หน้า "วันนี้" (Soft Bento), ภาพรวมทั้งระบบ & สรุปประจำวัน',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'เริ่มวันใหม่ที่หน้า "วันนี้" เพื่อเห็นคาบสอนถัดไป งานด่วน และสถานะเช็กชื่อทันที ใช้หน้า "ภาพรวม" ดูกราฟสถิติทั้งโรงเรียน/รายห้องตลอดเทอม และใช้ "สรุปประจำวัน" เพื่อส่งสรุปรายวันให้ผู้บริหารหรือกลุ่มครูในคลิกเดียว',
    cta: 'เปิดภาพรวมทั้งระบบ',
    href: '/app/dashboard?view=system-overview',
    tags: ['dashboard', 'วันนี้', 'ภาพรวม', 'สรุปประจำวัน', 'daily brief', 'soft bento'],
    allowedRoles: reportRoles,
    moduleKey: 'dashboard',
  },
  {
    id: 'mobile-super-app',
    title: 'ใช้งานบนมือถือ (Mobile Super-App Dock & แผงเมนูด่วน)',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'แถบเมนูล่าง 5 ช่องสมมาตรออกแบบให้กดด้วยมือเดียวได้สะดวก โดยมีปุ่ม "น้องแคร์ AI" ยกเด่นตรงกลาง และปุ่ม "เมนู" ด้านขวาสุดสำหรับเปิดศูนย์รวมทุกโมดูลพร้อมช่องค้นหาด่วน (Live Search) เข้าถึงทุกหน้าใน 1 วินาที',
    cta: 'ไปหน้าหลัก',
    href: '/app/dashboard',
    tags: ['mobile', 'มือถือ', 'dock', 'quick launcher', 'สมาร์ทโฟน', 'pwa'],
    allowedRoles: teacherRoles,
    moduleKey: 'dashboard',
  },
  {
    id: 'attendance-homeroom-subject',
    title: 'เช็กชื่อโฮมรูมตอนเช้า & เช็กชื่อรายวิชาตามคาบสอน',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'บันทึกสถานะ มา / ขาด / สาย / ลา / ป่วย / กิจกรรม พร้อมปุ่มเช็กมาทั้งหมดในคลิกเดียวแล้วค่อยเปลี่ยนเฉพาะคนที่ขาด รองรับทั้งรอบโฮมรูมประจำวันและรอบรายวิชาตามตารางสอน เพื่อนำชั่วโมงเรียนไปคำนวณสิทธิ์สอบ 80% ใน ปพ.5 อัตโนมัติ',
    cta: 'เปิดหน้าเช็กชื่อ',
    href: '/app/dashboard?view=teacher-work',
    tags: ['attendance', 'เช็กชื่อ', 'โฮมรูม', 'รายวิชา', 'เวลาเรียน', '80%'],
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
  },
  {
    id: 'schedule-calendar',
    title: 'ตารางสอนรายคาบ & ปฏิทินโรงเรียน (School Calendar)',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'ตั้งค่าคาบเรียน พักเที่ยง รายวิชา และห้องเรียนบนตารางสอน พร้อมบันทึกวันเปิด-ปิดภาคเรียน วันหยุดราชการ สัปดาห์สอบ และกิจกรรมโรงเรียนบนปฏิทินกลาง (แสดงจุดสีแยกหมวดหมู่) เพื่อให้รายงานและระบบเช็กชื่อนับวันเปิดเรียนตรงกันทั้งโรงเรียน',
    cta: 'เปิดปฏิทินโรงเรียน',
    href: '/app/dashboard?view=school-calendar',
    tags: ['calendar', 'school-calendar', 'ปฏิทินโรงเรียน', 'ตารางสอน', 'วันหยุด', 'วันสอบ'],
    allowedRoles: reportRoles,
    moduleKey: 'attendance',
  },
  {
    id: 'student-health-routine',
    title: 'สุขภาพและกิจวัตรประจำวัน (แปรงฟัน · นม · อาหารกลางวัน · BMI ไทย)',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'บันทึกกิจวัตรสุขภาพทั้งห้องได้อย่างรวดเร็ว ทั้งการแปรงฟันหลังอาหาร ดื่มนมโรงเรียน รับประทานอาหารกลางวัน ตรวจสุขอนามัย และบันทึกน้ำหนัก-ส่วนสูง พร้อมคำนวณเกณฑ์การเจริญเติบโตและ BMI ตามมาตรฐานเด็กไทยอัตโนมัติ',
    cta: 'เปิดสุขภาพและกิจวัตร',
    href: '/app/dashboard?view=student-health',
    tags: ['health', 'สุขภาพ', 'แปรงฟัน', 'ดื่มนม', 'อาหารกลางวัน', 'น้ำหนัก', 'ส่วนสูง', 'bmi'],
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
    isNew: true,
  },
  {
    id: 'savings-classroom',
    title: 'สมุดเงินออมนักเรียน (ฝาก-ถอนรายคน & สรุปยอดประจำห้อง)',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'บันทึกรายการฝากและถอนเงินออมประจำวันของนักเรียนแต่ละคน แสดงยอดคงเหลือสะสมรายบุคคลและยอดรวมทั้งห้อง ตรวจสอบประวัติย้อนหลัง และส่งออกรายงานสรุปเงินออมประจำเดือนหรือปลายเทอมได้ทันที',
    cta: 'เปิดเงินออมนักเรียน',
    href: '/app/dashboard?view=savings',
    tags: ['savings', 'เงินออม', 'ฝากเงิน', 'ถอนเงิน', 'สมุดออมทรัพย์'],
    allowedRoles: teacherRoles,
    moduleKey: 'savings',
  },
  {
    id: 'behavior-care-cases',
    title: 'บันทึกพฤติกรรม, คะแนนความประพฤติ & เคสดูแลช่วยเหลือ',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'บันทึกพฤติกรรมเชิงบวก (บวกคะแนนความดี) และข้อห่วงใย/ปรับพฤติกรรม พร้อมเปิดเคสดูแลช่วยเหลือ (Care Case) แยกระดับความเร่งด่วน ติดตามสถานะตั้งแต่เปิดเคสจนปิดเคสสำเร็จ และเชื่อมข้อมูลไปยัง Student 360',
    cta: 'เปิดพฤติกรรม & ดูแลช่วยเหลือ',
    href: '/app/dashboard?view=behavior',
    tags: ['behavior', 'พฤติกรรม', 'คะแนนความประพฤติ', 'care case', 'เคสดูแล'],
    allowedRoles: teacherRoles,
    moduleKey: 'behavior',
  },
  {
    id: 'classroom-duty-roster',
    title: 'ตารางเวรห้องเรียน (Classroom Operations)',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'จัดแบ่งกลุ่มเวรทำความสะอาดประจำวัน จันทร์–ศุกร์ จากรายชื่อนักเรียนจริงในห้อง สลับหมุนเวียนหรือกำหนดหน้าที่เฉพาะได้ยืดหยุ่น พร้อมพิมพ์ติดบอร์ดหน้าห้องเรียนและเช็กการปฏิบัติหน้าที่รายวัน',
    cta: 'เปิดตารางเวรห้องเรียน',
    href: '/app/dashboard?view=classroom-operations',
    tags: ['duty', 'เวร', 'ตารางเวร', 'ทำความสะอาด', 'ห้องเรียน'],
    allowedRoles: teacherRoles,
    moduleKey: 'behavior',
    isNew: true,
  },
  {
    id: 'desirable-characteristics-8',
    title: 'คุณลักษณะอันพึงประสงค์ 8 ประการ & การอ่าน คิดวิเคราะห์ เขียน',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'ประเมินคุณลักษณะอันพึงประสงค์ 8 ประการ และสมรรถนะการอ่าน คิดวิเคราะห์ และเขียน ตามมาตรฐานหลักสูตรแกนกลาง สพฐ. ระดับคุณภาพ 3 (ดีเยี่ยม), 2 (ดี), 1 (ผ่าน), 0 (ไม่ผ่าน) สรุปผลรายห้องและดึงเข้า ปพ.5/ปพ.6 อัตโนมัติ',
    cta: 'เปิดประเมินคุณลักษณะ 8 ประการ',
    href: '/app/dashboard?view=desirable-characteristics',
    tags: ['คุณลักษณะ', '8 ประการ', 'อ่าน คิดวิเคราะห์ เขียน', 'สพฐ', 'ปพ.5', 'ปพ.6'],
    allowedRoles: teacherRoles,
    moduleKey: 'behavior',
    isNew: true,
  },
  {
    id: 'randomizer-math-games',
    title: 'สุ่มชื่อ & แบ่งกลุ่มนักเรียน + คลังเกมคณิตศาสตร์ในชั้นเรียน',
    category: 'daily_care',
    categoryLabel: 'งานประจำวัน & ดูแลห้อง',
    body: 'ใช้วงล้อสุ่มชื่อตอบคำถามและจัดแบ่งกลุ่มกิจกรรมจากรายชื่อนักเรียนจริงในห้อง (ไม่ซ้ำคนเดิม/บันทึกประวัติได้) และสามารถเปิดคลังเกมคณิตศาสตร์จากเมนูหลักเพื่อจัดกิจกรรมเสริมบรรยากาศการเรียนรู้ได้ทันที',
    cta: 'เปิดสุ่มชื่อ & แบ่งกลุ่ม',
    href: '/app/dashboard?view=randomizer',
    tags: ['randomizer', 'สุ่มชื่อ', 'แบ่งกลุ่ม', 'วงล้อ', 'เกมคณิตศาสตร์'],
    allowedRoles: teacherRoles,
    moduleKey: 'classroom_randomizer',
  },

  // ===================== 4. SCORES, POR POR & ACADEMIC HUB =====================
  {
    id: 'subject-cards-scorebook',
    title: 'ระบบการ์ดรายวิชา (1 การ์ด = 1 รหัสวิชา), หมวดวิชาซ่อมเสริม & สมุดคะแนน',
    category: 'scores_academic',
    categoryLabel: 'คะแนน & ปิดเทอม',
    body: 'จัดระเบียบรายวิชาชัดเจนแบบ 1 การ์ดต่อ 1 รหัสวิชาและระดับชั้น พร้อมหมวด "วิชาซ่อมเสริม" แยกเฉพาะ กรอกคะแนนแบบตาราง Excel-grid (คัดลอก-วางได้), รับคะแนนจากสแกน OMR หรือ Score OCR, คำนวณสัดส่วน 70:30 และตัดเกรด 8 ระดับ (0–4) อัตโนมัติ',
    cta: 'เปิดคะแนน & ตัดเกรด',
    href: '/app/dashboard?view=scores',
    tags: ['scores', 'การ์ดรายวิชา', 'รหัสวิชา', 'ซ่อมเสริม', 'ตัดเกรด', 'สมุดคะแนน', 'excel'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'academic-hub-promotion',
    title: 'ศูนย์วิชาการ สพฐ., ปิดภาคเรียน & เลื่อนชั้นอัตโนมัติ (Undo ได้ 7 วัน)',
    category: 'scores_academic',
    categoryLabel: 'คะแนน & ปิดเทอม',
    body: 'ศูนย์กลางโครงสร้าง 8 กลุ่มสาระการเรียนรู้ ตรวจสอบความพร้อมเลื่อนชั้นและจบการศึกษา (ป.6 / ม.3 / ม.6) ครบ 4 มิติ สพฐ. (เวลาเรียน ≥80%, ผลการเรียน, คุณลักษณะ, กิจกรรมพัฒนาผู้เรียน) พร้อมสั่ง Rollover ย้ายห้องเรียนปีการศึกษาใหม่อัตโนมัติ และย้อนกลับ (Undo) ได้ภายใน 7 วัน',
    cta: 'เปิดศูนย์วิชาการ & ปิดเทอม',
    href: '/app/dashboard?view=academic-hub',
    tags: ['academic hub', 'ปิดเทอม', 'เลื่อนชั้น', 'จบการศึกษา', 'rollover', 'undo', '8 กลุ่มสาระ'],
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
    isNew: true,
  },
  {
    id: 'official-reports-porpor',
    title: 'ศูนย์พิมพ์รายงาน & เอกสารราชการ ปพ.5 / ปพ.6 / สถิติเวลาเรียน',
    category: 'scores_academic',
    categoryLabel: 'คะแนน & ปิดเทอม',
    body: 'พิมพ์สมุดบันทึกผลการพัฒนาคุณภาพผู้เรียน (ปพ.5), แบบรายงานผลการเรียนรายบุคคล (ปพ.6), รายงานสถิติเวลาเรียน เงินออม พฤติกรรม และสรุปรายบุคคล พร้อมหัวตราโรงเรียนและผู้ลงนาม 4 ฝ่ายอัตโนมัติ รองรับทั้ง PDF A4, Excel (.xlsx) และ CSV',
    cta: 'เปิดศูนย์รายงาน & ปพ.',
    href: '/app/dashboard?view=reports&reportView=attendance',
    tags: ['report', 'ปพ.5', 'ปพ.6', 'pdf', 'excel', 'รายงานราชการ', 'ผู้ลงนาม'],
    allowedRoles: reportRoles,
    moduleKey: 'reports',
  },

  // ===================== 5. STUDENTS 360, DMC & PARENT PORTAL =====================
  {
    id: 'dmc-import-quality',
    title: 'นำเข้ารายชื่อนักเรียน DMC / CSV & ศูนย์ตรวจ Data Quality',
    category: 'students_portal',
    categoryLabel: 'นักเรียน & ผู้ปกครอง',
    body: 'นำเข้าข้อมูลนักเรียนจากไฟล์ Excel ของระบบ DMC กระทรวงฯ หรือ CSV พร้อมพรีวิวตรวจแถวผิดพลาดและจับคู่คอลัมน์อัตโนมัติ จากนั้นใช้แท็บ Data Quality ตรวจชื่อซ้ำ เลขประจำตัวซ้ำ นักเรียนไม่มีห้อง หรือผิดปีการศึกษาได้ครบในที่เดียว',
    cta: 'เปิดนำเข้า / ส่งออก',
    href: '/app/dashboard?view=import-export',
    tags: ['dmc', 'import', 'csv', 'excel', 'data quality', 'นำเข้านักเรียน', 'รายชื่อซ้ำ'],
    allowedRoles: ownerRoles,
    moduleKey: 'import_export',
  },
  {
    id: 'student-360-home-visit',
    title: 'ทะเบียน Student 360 & บันทึกเยี่ยมบ้าน กสศ.01 (แนบภาพ + พิมพ์ PDF)',
    category: 'students_portal',
    categoryLabel: 'นักเรียน & ผู้ปกครอง',
    body: 'ดูข้อมูลนักเรียนรายคนครบทุกมิติในหน้าเดียว (ประวัติ เวลาเรียน คะแนน เงินออม สุขภาพ พฤติกรรม เคสดูแล และผู้ปกครอง) พร้อมแบบฟอร์มเยี่ยมบ้าน กสศ.01 แนบพิกัด GPS และรูปถ่ายนอก/ในบ้าน 2 ภาพ (บีบอัดเป็น .webp อัตโนมัติ) แล้วพิมพ์เป็น PDF มาตรฐาน A4',
    cta: 'เปิดทะเบียน Student 360',
    href: '/app/dashboard?view=students',
    tags: ['student 360', 'เยี่ยมบ้าน', 'กสศ.01', 'pdf', 'รูปถ่าย', 'gps', 'ประวัตินักเรียน'],
    allowedRoles: teacherRoles,
    moduleKey: 'students',
  },
  {
    id: 'parent-qr-portal-leave',
    title: 'QR เชื่อมต่อผู้ปกครอง, Parent Portal & ตรวจผลเรียนสาธารณะ',
    category: 'students_portal',
    categoryLabel: 'นักเรียน & ผู้ปกครอง',
    body: 'สร้าง QR Code และรหัสเชื่อมต่อเฉพาะนักเรียนรายคนให้ผู้ปกครองสแกนเข้าดูเวลาเรียน คะแนน ใบลาออนไลน์ และแจ้งเตือนผ่าน Parent Portal (/portal/parent) หรือตรวจสอบผลแบบสาธารณะตามนโยบายโรงเรียน (/public/report)',
    steps: [
      'ตั้งค่านโยบายการเปิดเผยข้อมูลใน ตั้งค่าโรงเรียน -> Public Report Policy',
      'ไปที่เมนู QR เชื่อมต่อผู้ปกครอง เพื่อพิมพ์บัตร QR แจกผู้ปกครองทั้งห้อง',
      'ผู้ปกครองสแกนเพื่อผูกบัญชีและติดตามบุตรหลานได้แบบเรียลไทม์',
    ],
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
    title: 'ตั้งเวลาเตือนเด็กเสี่ยง (Automation) & กล่องแจ้งเตือน Telegram',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    body: 'ตั้งกฎ Early Warning ตรวจจับนักเรียนขาดเรียนต่อเนื่อง เวลาเรียนใกล้ต่ำกว่า 80% หรือคะแนนต่ำกว่าเกณฑ์ พร้อมส่งแจ้งเตือนเข้า "กล่องแจ้งเตือน" ในระบบและเชื่อมต่อบอท Telegram เพื่อส่งสรุปแจ้งเตือนเข้ามือถือครูอัตโนมัติ',
    cta: 'เปิดตั้งเวลาเตือนเด็กเสี่ยง',
    href: '/app/dashboard?view=automation',
    tags: ['automation', 'early warning', 'เด็กเสี่ยง', 'telegram', 'แจ้งเตือน', 'notifications'],
    allowedRoles: teacherRoles,
    moduleKey: 'student_care',
    isNew: true,
  },
  {
    id: 'school-profile-members',
    title: 'ตั้งค่าโรงเรียน, ผู้ลงนาม 4 ฝ่าย, เชิญครู & จำกัดสิทธิ์รายห้อง',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    body: 'อัปโหลดโลโก้โรงเรียน ตั้งชื่อ-ตำแหน่งผู้ลงนาม 4 ฝ่าย เชิญครูเข้าร่วมผ่านอีเมล กำหนดบทบาท (Admin / ครูผู้สอน / ผู้บริหาร Viewer) และจำกัดสิทธิ์เฉพาะห้องเรียนที่รับผิดชอบโดยยึด Row Level Security (RLS) แยกข้อมูลโรงเรียน 100%',
    cta: 'เปิดตั้งค่าโรงเรียน & สมาชิก',
    href: '/app/dashboard?view=workspace-settings#workspace-members',
    tags: ['workspace', 'members', 'roles', 'เชิญครู', 'ผู้ลงนาม', 'โลโก้', 'rls', 'สิทธิ์'],
    allowedRoles: ownerRoles,
    moduleKey: 'support',
  },
  {
    id: 'google-drive-byos',
    title: 'คลังหลักฐาน Google Drive ของโรงเรียน (BYOS) & บีบอัดภาพ .webp',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    body: 'เชื่อมบัญชี Google Drive ของโรงเรียนหรือครู (Bring Your Own Storage) เพื่อเก็บรูปหลักฐานเยี่ยมบ้าน กสศ.01 และภาพเอกสารอย่างเป็นระเบียบใน Drive ของท่านเอง โดยระบบช่วยย่อและแปลงภาพเป็น .webp ให้ประหยัดพื้นที่และโหลดเร็ว',
    cta: 'ตั้งค่าคลังหลักฐาน Drive',
    href: '/app/dashboard?view=workspace-settings',
    tags: ['google drive', 'byos', 'หลักฐาน', 'webp', 'รูปเยี่ยมบ้าน', 'storage'],
    allowedRoles: ownerRoles,
    moduleKey: 'support',
    isNew: true,
  },
  {
    id: 'period-locks-academic-year',
    title: 'ล็อกงวดข้อมูล (Period Locks) & บริหารปีการศึกษา',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    body: 'เมื่อส่งคะแนนหรือปิดงวดเช็กชื่อเรียบร้อยแล้ว ผู้ดูแลสามารถสั่งล็อกงวดข้อมูล (Period Lock) เพื่อป้องกันการแก้ไขคะแนนหรือเวลาเรียนย้อนหลังโดยไม่ได้รับอนุญาต และจัดการสลับปีการศึกษา/ภาคเรียนจากศูนย์กลาง',
    cta: 'เปิดล็อกงวดข้อมูล',
    href: '/app/dashboard?view=period-locks',
    tags: ['period lock', 'ล็อกงวด', 'ปีการศึกษา', 'ป้องกันแก้ไขคะแนน', 'วิชาการ'],
    allowedRoles: ownerRoles,
    moduleKey: 'support',
    isNew: true,
  },
  {
    id: 'data-safety-audit-package',
    title: 'สำรองข้อมูล, ถังขยะกู้คืน (Data Safety), ประวัติระบบ (Audit) & แพ็กเกจ VIP',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    body: 'สำรองข้อมูลทั้งโรงเรียนเป็นไฟล์ JSON, กู้คืนนักเรียนหรือรายการที่เผลอลบจากถังขยะ, ตรวจสอบประวัติการแก้ไขย้อนหลัง (Audit Logs) ทุกโมดูล รวมถึงจัดการสิทธิ์แพ็กเกจ ClassCare 360 VIP หรือสลับหลายโรงเรียน (Multi-Workspace)',
    cta: 'เปิดสำรองข้อมูล & ถังขยะ',
    href: '/app/dashboard?view=data-safety',
    tags: ['backup', 'restore', 'trash', 'audit', 'ถังขยะ', 'กู้คืน', 'สำรองข้อมูล', 'vip', 'แพ็กเกจ'],
    allowedRoles: ownerRoles,
    moduleKey: 'support',
  },
  {
    id: 'troubleshooting-common',
    title: 'แก้ปัญหาที่พบบ่อย: นักเรียนไม่ขึ้น · สแกน OMR ไม่ชัด · แก้คะแนนไม่ได้',
    category: 'admin_safety',
    categoryLabel: 'ตั้งค่า & ความปลอดภัย',
    body: '1) นักเรียนไม่แสดง: ตรวจตัวกรองห้อง/ปีการศึกษาด้านบนและเปิดหน้า Data Quality | 2) สแกน OMR พลาด: วางกระดาษให้เห็นเป้า 4 มุมอย่างน้อย 3 มุม หลีกเลี่ยงแสงสะท้อนจัด หรือกด "ให้ Gemini AI ช่วยตรวจซ้ำ" | 3) แก้คะแนนไม่ได้: ตรวจว่าติด Period Lock หรือบัญชีเป็นสิทธิ์ Viewer หรือไม่',
    cta: 'ตรวจ Data Quality',
    href: '/app/dashboard?view=students&studentView=quality',
    tags: ['faq', 'ปัญหา', 'นักเรียนไม่ขึ้น', 'omr ไม่ชัด', 'แก้ไม่ได้', 'ลบไม่ได้', 'troubleshooting'],
    allowedRoles: teacherRoles,
    moduleKey: 'students',
  },
];

const roleWorkflows = [
  {
    icon: Users,
    title: 'ครูผู้สอน / ครูประจำชั้น',
    items: [
      'เช็กชื่อโฮมรูม & รายวิชา + บันทึกสุขภาพ/เงินออม/เวรห้องเรียน',
      'ออกข้อสอบ 3 ทาง (OMR Vision 3.0 / สอบมือถือ / ควิซสด PIN)',
      'ใช้ AI Smart OCR สแกนตารางสอน ใบเช็กชื่อ และใบคะแนน',
      'กรอกคะแนนในการ์ดรายวิชา, ประเมินคุณลักษณะ 8 ประการ & พฤติกรรม',
      'บันทึกเยี่ยมบ้าน กสศ.01, แจก QR ผู้ปกครอง & ออกเล่ม ปพ.5/ปพ.6',
    ],
    roles: ['teacher_owner', 'teacher_member'] as WorkspaceRole[],
  },
  {
    icon: ShieldCheck,
    title: 'เจ้าของโรงเรียน / Admin สถานศึกษา',
    items: [
      'ตั้งค่าสถานศึกษา โลโก้ ผู้ลงนาม 4 ฝ่าย & เชื่อม Google Drive BYOS',
      'สร้างห้องเรียน นำเข้านักเรียน DMC ตรวจ Data Quality & อนุมัติครู',
      'จัดการปฏิทินโรงเรียน ปิดภาคเรียน เลื่อนชั้นอัตโนมัติ (Undo 7 วัน)',
      'ตั้งกฎ Automation เตือนเด็กเสี่ยง เชื่อม Telegram & ล็อกงวดข้อมูล',
      'สำรองข้อมูลโรงเรียน ตรวจ Audit Logs & กู้คืนข้อมูลจากถังขยะ',
    ],
    roles: ['teacher_owner'] as WorkspaceRole[],
  },
  {
    icon: Wrench,
    title: 'Superadmin',
    items: [
      'ตรวจสุขภาพระบบทั้งหมดผ่าน Superadmin Center & Setup Readiness',
      'ดูแล Workspace, แพ็กเกจ ClassCare 360 VIP และสิทธิ์ผู้ใช้งาน',
      'ตรวจสอบความปลอดภัย Multi-Tenant RLS, Migrations และ Audit Logs',
      'สนับสนุนการกู้คืนข้อมูลและแก้ไขปัญหาเชิงเทคนิคระดับแพลตฟอร์ม',
    ],
    roles: ['superadmin'] as WorkspaceRole[],
  },
  {
    icon: FileSpreadsheet,
    title: 'ผู้บริหาร / ผู้ดูรายงาน (Viewer)',
    items: [
      'ติดตามภาพรวมทั้งโรงเรียนและสรุปประจำวัน (Daily Brief)',
      'ดูปฏิทินโรงเรียนและส่งออกรายงานสถิติเวลาเรียน/ผลการเรียน ปพ.',
      'สิทธิ์อ่านอย่างเดียว เพื่อความปลอดภัยของข้อมูลคะแนนและนักเรียน',
    ],
    roles: ['viewer'] as WorkspaceRole[],
  },
];

const quickLinks: Array<HelpLinkAccess & { label: string; href: string; icon: typeof DatabaseZap; tone: string }> = [
  {
    label: 'ตรวจข้อสอบ OMR & ควิซสด',
    href: '/app/dashboard?view=omr-scanner',
    icon: ScanLine,
    tone: 'bg-cyan-600 text-white',
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
  },
  {
    label: 'คะแนน, รายวิชา & AI สพฐ.',
    href: '/app/dashboard?view=scores',
    icon: GraduationCap,
    tone: 'bg-violet-600 text-white',
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
  },
  {
    label: 'เช็กชื่อ & สุขภาพประจำวัน',
    href: '/app/dashboard?view=teacher-work',
    icon: HeartPulse,
    tone: 'bg-emerald-600 text-white',
    allowedRoles: teacherRoles,
    moduleKey: 'attendance',
  },
  {
    label: 'ศูนย์วิชาการ & ปิดเทอม',
    href: '/app/dashboard?view=academic-hub',
    icon: BookOpen,
    tone: 'bg-indigo-600 text-white',
    allowedRoles: teacherRoles,
    moduleKey: 'scores',
  },
  {
    label: 'ปฏิทินโรงเรียน',
    href: '/app/dashboard?view=school-calendar',
    icon: Calendar,
    tone: 'bg-amber-600 text-white',
    allowedRoles: reportRoles,
    moduleKey: 'attendance',
  },
  {
    label: 'QR เชื่อมต่อผู้ปกครอง',
    href: '/app/dashboard?view=parent-access',
    icon: KeyRound,
    tone: 'bg-sky-600 text-white',
    allowedRoles: teacherRoles,
    moduleKey: 'students',
  },
  {
    label: 'พิมพ์รายงาน & ปพ.',
    href: '/app/dashboard?view=reports&reportView=attendance',
    icon: FileSpreadsheet,
    tone: 'bg-slate-900 text-white',
    allowedRoles: reportRoles,
    moduleKey: 'reports',
  },
  {
    label: 'เตือนเด็กเสี่ยง & Telegram',
    href: '/app/dashboard?view=automation',
    icon: Bell,
    tone: 'bg-rose-600 text-white',
    allowedRoles: teacherRoles,
    moduleKey: 'student_care',
  },
];

const readinessItems = [
  'เลือกโรงเรียน (Workspace) และปีการศึกษา/ภาคเรียนปัจจุบันถูกต้อง',
  'ตั้งค่าโลโก้โรงเรียนและผู้มีอำนาจลงนามครบ 4 ฝ่าย',
  'สร้างห้องเรียนและนำเข้านักเรียนผ่าน DMC / CSV พร้อมตรวจ Data Quality',
  'ตั้งตารางสอน (หรือสแกนด้วย AI OCR) และกำหนดวันหยุดบนปฏิทินโรงเรียน',
  'ตั้งค่า Gemini API Key (ฟรี 1,500 ครั้ง/วัน) เพื่อเปิดใช้ AI OCR & ออกข้อสอบ',
  'ทดลองสร้างชุดข้อสอบหรือพิมพ์กระดาษ OMR Vision 3.0 และเชื่อมสมุดคะแนน',
  'แจก QR เชื่อมต่อผู้ปกครอง และเชื่อม Telegram/Google Drive BYOS (ถ้าต้องการ)',
];

export function HelpCenterPage({ session }: HelpCenterPageProps) {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<GuideCategory>('all');
  const [checkedItems, setCheckedItems] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checkedItems));
    } catch {
      // ignore storage errors
    }
  }, [checkedItems]);

  const toggleChecklistItem = (item: string) => {
    setCheckedItems((prev) => (prev.includes(item) ? prev.filter((entry) => entry !== item) : [...prev, item]));
  };

  const normalizedQuery = query.trim().toLowerCase();

  const canOpenHelpLink = (item: HelpLinkAccess) =>
    item.allowedRoles.includes(session.profile.role) && canUseModule(session.subscription, item.moduleKey);

  const accessibleLinks = quickLinks.filter(canOpenHelpLink);
  const roleQuickLinks = (() => {
    if (session.profile.role === 'superadmin') {
      return [
        ...accessibleLinks.slice(0, 7),
        {
          label: 'ตรวจระบบ & Setup',
          href: '/app/dashboard?view=setup',
          icon: Settings2,
          tone: 'bg-slate-900 text-white',
          allowedRoles: ['superadmin'] as WorkspaceRole[],
          moduleKey: 'support' as ModuleKey,
        },
      ];
    }
    if (canManageWorkspace(session.profile.role)) {
      return [
        ...accessibleLinks.slice(0, 7),
        {
          label: 'ตั้งค่าโรงเรียน & Drive',
          href: '/app/dashboard?view=workspace-settings',
          icon: Settings2,
          tone: 'bg-slate-900 text-white',
          allowedRoles: ownerRoles,
          moduleKey: 'support' as ModuleKey,
        },
      ];
    }
    return accessibleLinks;
  })();

  const accessibleStartSteps = startSteps.filter(canOpenHelpLink);
  const accessibleGuides = guideCards.filter(canOpenHelpLink);

  const filteredGuides = accessibleGuides.filter((guide) => {
    const matchesCategory = selectedCategory === 'all' || guide.category === selectedCategory;
    if (!matchesCategory) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      guide.title,
      guide.body,
      guide.cta,
      guide.categoryLabel,
      ...(guide.steps ?? []),
      ...guide.tags,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const categories: { id: GuideCategory; label: string; icon: typeof BookOpen }[] = [
    { id: 'all', label: 'ทั้งหมด', icon: BookOpen },
    { id: 'exam_omr', label: 'ข้อสอบ, OMR & ควิซสด', icon: ScanLine },
    { id: 'ai_tools', label: 'AI & Smart OCR', icon: Sparkles },
    { id: 'daily_care', label: 'เช็กชื่อ, สุขภาพ & ห้องเรียน', icon: HeartPulse },
    { id: 'scores_academic', label: 'คะแนน, ปพ. & ปิดเทอม', icon: GraduationCap },
    { id: 'students_portal', label: 'นักเรียน 360 & ผู้ปกครอง', icon: Users },
    { id: 'admin_safety', label: 'ตั้งค่า, แจ้งเตือน & ความปลอดภัย', icon: LockKeyhole },
  ];

  const completedCount = readinessItems.filter((item) => checkedItems.includes(item)).length;

  return (
    <main className="app-page space-y-6">
      {/* Header Banner */}
      <div className="app-page-header">
        <div>
          <span className="nexus-kicker">
            <LifeBuoy size={16} aria-hidden="true" />
            ClassCare 360 Complete Knowledge Base
          </span>
          <h1 className="app-page-title">คู่มือใช้งานครบทั้งระบบ & ทางลัดแก้ปัญหา</h1>
          <p className="app-page-description">
            ครอบคลุมทุกโมดูลใน ClassCare 360 ตั้งแต่ OMR Vision 3.0, สตูดิโอข้อสอบ &amp; ควิซสด, AI Smart OCR,
            งานประจำวัน/สุขภาพ/เงินออม, การ์ดรายวิชา, ศูนย์วิชาการปิดเทอม, ปพ.5/ปพ.6 ไปจนถึง QR ผู้ปกครอง, Telegram และ Google Drive BYOS สำหรับบทบาท{' '}
            <span className="font-black text-slate-900">{roleLabels[session.profile.role]}</span>
          </p>
        </div>

        <div className="nexus-card min-w-[230px] p-4 text-sm font-black text-slate-700">
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">บทบาทปัจจุบัน</p>
          <p className="mt-1 text-xl text-slate-950">{roleLabels[session.profile.role]}</p>
          <p className="mt-2 text-xs leading-5 text-slate-500">{session.workspace?.schoolName || 'ยังไม่ได้เลือกโรงเรียน'}</p>
          <p className="mt-1 text-[11px] font-bold text-emerald-700">
            คู่มือที่เข้าถึงได้ {accessibleGuides.length} หัวข้อครบทุกโมดูล
          </p>
        </div>
      </div>

      {/* Quick Access Grid */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {roleQuickLinks.map((item) => {
          const Icon = item.icon;

          return (
            <ContextLink
              className="nexus-card flex min-h-20 items-center gap-3 p-3.5 text-sm font-black text-slate-700 transition hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-white shadow-xs"
              key={`${item.label}-${item.href}`}
              to={item.href}
            >
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl shadow-sm ${item.tone}`}>
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="leading-snug">{item.label}</span>
            </ContextLink>
          );
        })}
      </section>

      {/* First Setup Stepper */}
      {accessibleStartSteps.length > 0 ? (
        <section className="nexus-card p-5 sm:p-6 shadow-sm border border-slate-200">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-slate-100 pb-4">
            <div>
              <span className="nexus-kicker">
                <Route size={16} aria-hidden="true" />
                First Setup Roadmap
              </span>
              <h2 className="mt-2 text-2xl font-black text-slate-950">
                เริ่มต้นใช้งานให้ไม่หลงขั้นตอน (5 ขั้นตอนครบวงจร)
              </h2>
              <p className="mt-1 max-w-3xl text-xs sm:text-sm font-medium leading-relaxed text-slate-600">
                หากเปิดใช้งานโรงเรียนใหม่หรือข้อมูลไม่แสดง ให้ไล่ตาม 5 ขั้นตอนนี้ เพราะทุกโมดูลจะดึงข้อมูลโรงเรียน ห้องเรียน
                นักเรียน ตารางสอน และปฏิทินกลางจากฐานเดียวกันทั้งระบบ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('open-setup-guide'))}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 text-xs sm:text-sm font-black text-white shadow-sm transition hover:-translate-y-0.5"
              >
                <BookOpen size={16} aria-hidden="true" />
                เปิดไกด์พาทำ 5 ขั้นตอน
              </button>
              {canManageWorkspace(session.profile.role) ? (
                <ContextLink
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs sm:text-sm font-black text-white shadow-sm transition hover:-translate-y-0.5"
                  to="/app/dashboard?view=workspace-settings"
                >
                  เปิดศูนย์จัดการโรงเรียน
                  <LinkIcon size={15} aria-hidden="true" />
                </ContextLink>
              ) : null}
            </div>
          </div>

          <div className="mt-5 grid gap-3 lg:grid-cols-5">
            {accessibleStartSteps.map((step) => (
              <ContextLink
                className="rounded-2xl border border-slate-200 bg-white/90 p-4 transition hover:-translate-y-0.5 hover:border-emerald-500 hover:shadow-md"
                key={step.title}
                to={step.href}
              >
                <p className="text-xs sm:text-sm font-black text-slate-950">{step.title}</p>
                <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600">{step.body}</p>
              </ContextLink>
            ))}
          </div>
        </section>
      ) : null}

      {/* Main Manuals & Guides Section */}
      <section className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,0.6fr)]">
        <div className="nexus-card p-5 sm:p-6 shadow-sm border border-slate-200 space-y-5">
          {/* Search and Title */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between border-b border-slate-100 pb-4">
            <div>
              <span className="nexus-kicker">
                <BookOpen size={16} aria-hidden="true" />
                Knowledge Base &amp; Guides
              </span>
              <h2 className="mt-2 text-2xl font-black text-slate-950">
                คู่มือการใช้งานทุกโมดูล &amp; แนวทางแก้ปัญหา
              </h2>
            </div>
            <label className="relative block w-full md:max-w-xs">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                className="nexus-field h-10 pl-10 pr-3 text-xs"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="ค้นหา เช่น OMR, กระดาษยับ, ควิซสด, ปพ.5, กสศ, Telegram..."
                type="search"
                value={query}
              />
            </label>
          </div>

          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5 pb-1">
            {categories.map((cat) => {
              const Icon = cat.icon;
              const isActive = selectedCategory === cat.id;
              const count =
                cat.id === 'all'
                  ? accessibleGuides.length
                  : accessibleGuides.filter((g) => g.category === cat.id).length;

              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition shrink-0 ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Icon size={13} aria-hidden="true" />
                  <span>{cat.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                      isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Guide Cards Grid */}
          <div className="grid gap-3.5 md:grid-cols-2">
            {filteredGuides.map((guide) => (
              <article
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4.5 shadow-xs hover:border-emerald-300 hover:shadow-md transition"
                key={guide.id}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600">
                      {guide.categoryLabel}
                    </span>
                    {guide.isNew ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white shadow-xs">
                        <Sparkles size={10} aria-hidden="true" />
                        อัปเดตล่าสุด
                      </span>
                    ) : null}
                  </div>
                  <h3 className="text-sm font-black text-slate-900 leading-snug">{guide.title}</h3>
                  <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600">{guide.body}</p>
                  {guide.steps && guide.steps.length > 0 ? (
                    <ol className="mt-3 space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-[11px] font-semibold leading-relaxed text-slate-700">
                      {guide.steps.map((step, index) => (
                        <li className="flex items-start gap-2" key={step}>
                          <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[10px] font-black text-white">
                            {index + 1}
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <ContextLink
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 text-xs font-black text-emerald-900 border border-emerald-200 shadow-xs hover:bg-emerald-100 transition"
                    to={guide.href}
                  >
                    <span>{guide.cta}</span>
                    <LinkIcon size={13} aria-hidden="true" />
                  </ContextLink>
                </div>
              </article>
            ))}

            {filteredGuides.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center text-xs font-bold text-slate-600 md:col-span-2">
                ไม่พบคู่มือที่ตรงกับคำค้น "{query}" ลองค้นด้วยคำอื่น เช่น OMR, ควิซสด, สแกนตารางสอน, สุขภาพ, เงินออม, ปิดเทอม, กสศ หรือ Telegram
              </div>
            ) : null}
          </div>
        </div>

        {/* Sidebar: Role Workflow, Public Links & Checklist */}
        <aside className="space-y-6">
          <section className="nexus-card p-5 sm:p-6 shadow-sm border border-slate-200">
            <span className="nexus-kicker">
              <Users size={16} aria-hidden="true" />
              Role Workflow Guide
            </span>
            <h3 className="mt-2 text-lg font-black text-slate-950">บทบาทและหน้าที่ในระบบ</h3>
            <div className="mt-4 grid gap-3">
              {roleWorkflows
                .filter((workflow) => workflow.roles.includes(session.profile.role))
                .map((workflow) => {
                  const Icon = workflow.icon;

                  return (
                    <article className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4" key={workflow.title}>
                      <div className="flex items-start gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-slate-950 text-white shadow-sm">
                          <Icon size={18} aria-hidden="true" />
                        </span>
                        <div>
                          <h4 className="font-black text-slate-950 text-sm">{workflow.title}</h4>
                          <ul className="mt-2 grid gap-1.5 text-xs font-medium leading-relaxed text-slate-600">
                            {workflow.items.map((item) => (
                              <li className="flex items-start gap-2" key={item}>
                                <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={14} aria-hidden="true" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </article>
                  );
                })}
            </div>
          </section>

          <section className="nexus-card p-5 sm:p-6 shadow-sm border border-slate-200">
            <span className="nexus-kicker">
              <Award size={16} aria-hidden="true" />
              Public &amp; Portal URLs
            </span>
            <h3 className="mt-2 text-lg font-black text-slate-950">ช่องทางสำหรับนักเรียนและผู้ปกครอง</h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-600">
              <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="font-black text-slate-900">ห้องสอบมือถือ &amp; ควิซสด: <code className="rounded bg-white px-1.5 py-0.5 text-emerald-700">/exam</code></p>
                <p className="mt-1">นักเรียนสแกน QR หรือกรอกรหัส PIN 6 หลักเพื่อเข้าสอบและดูคะแนนทันที</p>
              </li>
              <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="font-black text-slate-900">ตรวจสอบรายงานสาธารณะ: <code className="rounded bg-white px-1.5 py-0.5 text-emerald-700">/public/report</code></p>
                <p className="mt-1">ตรวจสอบผลการเรียนและเวลาเรียนตามนโยบายที่โรงเรียนเปิดใช้งาน</p>
              </li>
              <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="font-black text-slate-900">พอร์ทัลผู้ปกครอง / นักเรียน: <code className="rounded bg-white px-1.5 py-0.5 text-emerald-700">/portal/parent</code></p>
                <p className="mt-1">ดูเวลาเรียน คะแนน เคสดูแล และส่งใบลาออนไลน์ผ่าน QR เชื่อมต่อ</p>
              </li>
            </ul>
          </section>

          {session.profile.role !== 'viewer' ? (
            <section className="nexus-card p-5 sm:p-6 shadow-sm border border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <span className="nexus-kicker">
                  <ClipboardList size={16} aria-hidden="true" />
                  Readiness Checklist
                </span>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-black text-emerald-800">
                  {completedCount}/{readinessItems.length}
                </span>
              </div>
              <h3 className="mt-2 text-lg font-black text-slate-950">เช็กลิสต์ความพร้อมก่อนใช้งานจริง</h3>
              <div className="mt-4 grid gap-2">
                {readinessItems.map((item) => {
                  const checked = checkedItems.includes(item);
                  return (
                    <label
                      className={`flex min-h-10 items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                        checked
                          ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900 line-through decoration-emerald-400'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                      key={item}
                    >
                      <input
                        checked={checked}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-400"
                        onChange={() => toggleChecklistItem(item)}
                        type="checkbox"
                      />
                      <span>{item}</span>
                    </label>
                  );
                })}
              </div>
            </section>
          ) : null}
        </aside>
      </section>
    </main>
  );
}
