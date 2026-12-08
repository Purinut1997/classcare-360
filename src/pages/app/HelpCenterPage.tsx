import {
  ArrowRight,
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
  Image as ImageIcon,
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

import {
  HELP_GUIDES,
  type GuideCategory,
  type HelpGuideItem,
  type HelpLinkAccess,
} from '../../components/guide/helpGuideData';
import { HelpGuideModal } from '../../components/guide/HelpGuideModal';
import { ContextLink } from '../../components/navigation/ContextLink';
import { canUseModule } from '../../lib/entitlements';
import { canManageWorkspace, roleLabels } from '../../lib/roles';
import type { AppSessionContext, ModuleKey, WorkspaceRole } from '../../types/core';

export type { GuideCategory };

interface HelpCenterPageProps {
  session: AppSessionContext;
}

const teacherRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner', 'teacher_member'];
const ownerRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner'];
const reportRoles: WorkspaceRole[] = [...teacherRoles, 'viewer'];

const CHECKLIST_STORAGE_KEY = 'classcare_help_readiness_checklist_v2';

const startSteps: Array<HelpLinkAccess & { title: string; body: string; href: string }> = [
  {
    title: '1. ตั้งค่าโรงเรียน & ผู้ลงนาม 4 ฝ่าย',
    body: 'กรอกชื่อโรงเรียน สังกัด ปีการศึกษา โลโก้ และผู้ลงนาม 4 ฝ่าย (ผอ., วิชาการ, ทะเบียน, ครูประจำชั้น) เพื่อให้ ปพ.5/ปพ.6 ประทับหัวเอกสารอัตโนมัติ',
    href: '/app/dashboard?view=workspace-settings&tab=school#workspace-profile',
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
    allowedRoles: teacherRoles,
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
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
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
  const accessibleGuides: HelpGuideItem[] = HELP_GUIDES.filter(canOpenHelpLink);

  const filteredGuides = accessibleGuides.filter((guide) => {
    const matchesCategory = selectedCategory === 'all' || guide.category === selectedCategory;
    if (!matchesCategory) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      guide.title,
      guide.shortDesc,
      guide.cta,
      guide.categoryLabel,
      guide.proTip,
      ...guide.steps.flatMap((step) => [step.title, step.detail, step.highlightLabel]),
      ...guide.tags,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const modalGuides = filteredGuides.length > 0 ? filteredGuides : accessibleGuides;
  const selectedGuideIndex = selectedGuideId
    ? modalGuides.findIndex((guide) => guide.id === selectedGuideId)
    : -1;
  const activeGuide = selectedGuideIndex >= 0 ? modalGuides[selectedGuideIndex] : null;

  const handleNavigateGuide = (direction: 'prev' | 'next') => {
    if (selectedGuideIndex < 0) return;
    const nextIndex = direction === 'prev' ? selectedGuideIndex - 1 : selectedGuideIndex + 1;
    if (nextIndex >= 0 && nextIndex < modalGuides.length) {
      setSelectedGuideId(modalGuides[nextIndex].id);
    }
  };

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
          <h1 className="app-page-title">คู่มือใช้งานครบทั้งระบบ &amp; ทางลัดแก้ปัญหา</h1>
          <p className="app-page-description">
            เลือกหัวข้อที่ต้องการด้านล่างเพื่อเปิดคู่มือแบบป๊อปอัป อธิบายทีละขั้นตอน 1 → 2 → 3 → 4 พร้อมภาพประกอบหน้าจอจริง
            ครอบคลุมทุกโมดูลสำหรับบทบาท <span className="font-black text-slate-900">{roleLabels[session.profile.role]}</span>
          </p>
        </div>

        <div className="nexus-card min-w-[230px] p-4 text-sm font-black text-slate-700">
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">บทบาทปัจจุบัน</p>
          <p className="mt-1 text-xl text-slate-950">{roleLabels[session.profile.role]}</p>
          <p className="mt-2 text-xs leading-5 text-slate-500">{session.workspace?.schoolName || 'ยังไม่ได้เลือกโรงเรียน'}</p>
          <p className="mt-1 text-[11px] font-bold text-emerald-700">
            คลิกดูวิธีใช้ได้ {accessibleGuides.length} หัวข้อ (4 ขั้นตอน + ภาพประกอบ)
          </p>
        </div>
      </div>

      {/* Quick Access Grid */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {roleQuickLinks.map((item) => {
          const Icon = item.icon;

          return (
            <ContextLink
              className="nexus-card flex min-h-20 items-center gap-3 p-3.5 text-sm font-black text-slate-700 shadow-xs transition hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-white"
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
        <section className="nexus-card border border-slate-200 p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <span className="nexus-kicker">
                <Route size={16} aria-hidden="true" />
                First Setup Roadmap
              </span>
              <h2 className="mt-2 text-2xl font-black text-slate-950">
                เริ่มต้นใช้งานให้ไม่หลงขั้นตอน (5 ขั้นตอนครบวงจร)
              </h2>
              <p className="mt-1 max-w-3xl text-xs font-medium leading-relaxed text-slate-600 sm:text-sm">
                หากเปิดใช้งานโรงเรียนใหม่หรือข้อมูลไม่แสดง ให้ไล่ตาม 5 ขั้นตอนนี้ เพราะทุกโมดูลจะดึงข้อมูลโรงเรียน ห้องเรียน
                นักเรียน ตารางสอน และปฏิทินกลางจากฐานเดียวกันทั้งระบบ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 text-xs font-black text-white shadow-sm transition hover:-translate-y-0.5 sm:text-sm"
                onClick={() => window.dispatchEvent(new CustomEvent('open-setup-guide'))}
                type="button"
              >
                <BookOpen size={16} aria-hidden="true" />
                เปิดไกด์พาทำ 5 ขั้นตอน
              </button>
              {canManageWorkspace(session.profile.role) ? (
                <ContextLink
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-black text-white shadow-sm transition hover:-translate-y-0.5 sm:text-sm"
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
                <p className="text-xs font-black text-slate-950 sm:text-sm">{step.title}</p>
                <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600">{step.body}</p>
              </ContextLink>
            ))}
          </div>
        </section>
      ) : null}

      {/* Main Topic Directory & Sidebar */}
      <section className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,0.6fr)]">
        <div className="nexus-card space-y-5 border border-slate-200 p-5 shadow-sm sm:p-6">
          {/* Search and Title */}
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 md:flex-row md:items-center md:justify-between">
            <div>
              <span className="nexus-kicker">
                <BookOpen size={16} aria-hidden="true" />
                Interactive Step-by-Step Topics
              </span>
              <h2 className="mt-2 text-2xl font-black text-slate-950">
                หัวข้อคู่มือการใช้งานทั้งหมด (กดเพื่อดูขั้นตอน 1–4 + ภาพประกอบ)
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
          <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {categories.map((cat) => {
              const Icon = cat.icon;
              const isActive = selectedCategory === cat.id;
              const count =
                cat.id === 'all'
                  ? accessibleGuides.length
                  : accessibleGuides.filter((g) => g.category === cat.id).length;

              return (
                <button
                  className={`inline-flex min-h-10 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  type="button"
                >
                  <Icon size={13} aria-hidden="true" />
                  <span>{cat.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] ${
                      isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Scannable Topic Directory Grid */}
          <div className="grid gap-3 md:grid-cols-2">
            {filteredGuides.map((guide) => {
              const Icon = guide.icon;
              return (
                <button
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  key={guide.id}
                  onClick={() => setSelectedGuideId(guide.id)}
                  type="button"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl shadow-xs ${guide.iconTone}`}>
                          <Icon size={16} aria-hidden="true" />
                        </span>
                        <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-black text-slate-600">
                          {guide.categoryLabel}
                        </span>
                      </div>
                      {guide.isNew ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-black text-white shadow-xs">
                          <Sparkles size={11} aria-hidden="true" />
                          อัปเดตล่าสุด
                        </span>
                      ) : null}
                    </div>

                    <h3 className="mt-3 text-sm font-black leading-snug text-slate-950 transition group-hover:text-emerald-700">
                      {guide.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs font-medium leading-relaxed text-slate-600">
                      {guide.shortDesc}
                    </p>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-bold text-slate-500">
                      <ImageIcon className="text-emerald-600" size={13} aria-hidden="true" />
                      <span>{guide.steps.length} ขั้นตอน · มีภาพประกอบ</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-black text-emerald-700 transition group-hover:translate-x-0.5">
                      <span>ดูวิธีทำ</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </span>
                  </div>
                </button>
              );
            })}

            {filteredGuides.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center text-xs font-bold text-slate-600 md:col-span-2">
                ไม่พบคู่มือที่ตรงกับคำค้น "{query}" ลองค้นด้วยคำอื่น เช่น OMR, ควิซสด, สแกนตารางสอน, สุขภาพ, เงินออม, ปิดเทอม, กสศ หรือ Telegram
              </div>
            ) : null}
          </div>
        </div>

        {/* Sidebar: Role Workflow, Public Links & Checklist */}
        <aside className="space-y-6">
          <section className="nexus-card border border-slate-200 p-5 shadow-sm sm:p-6">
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
                          <h4 className="text-sm font-black text-slate-950">{workflow.title}</h4>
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

          <section className="nexus-card border border-slate-200 p-5 shadow-sm sm:p-6">
            <span className="nexus-kicker">
              <Award size={16} aria-hidden="true" />
              Public &amp; Portal URLs
            </span>
            <h3 className="mt-2 text-lg font-black text-slate-950">ช่องทางสำหรับนักเรียนและผู้ปกครอง</h3>
            <ul className="mt-3 space-y-2 text-xs text-slate-600">
              <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="font-black text-slate-900">
                  ห้องสอบมือถือ &amp; ควิซสด: <code className="rounded bg-white px-1.5 py-0.5 text-emerald-700">/exam</code>
                </p>
                <p className="mt-1">นักเรียนสแกน QR หรือกรอกรหัส PIN 6 หลักเพื่อเข้าสอบและดูคะแนนทันที</p>
              </li>
              <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="font-black text-slate-900">
                  ตรวจสอบรายงานสาธารณะ: <code className="rounded bg-white px-1.5 py-0.5 text-emerald-700">/public/report</code>
                </p>
                <p className="mt-1">ตรวจสอบผลการเรียนและเวลาเรียนตามนโยบายที่โรงเรียนเปิดใช้งาน</p>
              </li>
              <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="font-black text-slate-900">
                  พอร์ทัลผู้ปกครอง / นักเรียน: <code className="rounded bg-white px-1.5 py-0.5 text-emerald-700">/portal/parent</code>
                </p>
                <p className="mt-1">ดูเวลาเรียน คะแนน เคสดูแล และส่งใบลาออนไลน์ผ่าน QR เชื่อมต่อ</p>
              </li>
            </ul>
          </section>

          {session.profile.role !== 'viewer' ? (
            <section className="nexus-card border border-slate-200 p-5 shadow-sm sm:p-6">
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
                      className={`flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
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

      {/* Interactive 4-Step Guide Popup Modal */}
      {activeGuide ? (
        <HelpGuideModal
          currentIndex={selectedGuideIndex}
          guide={activeGuide}
          hasNext={selectedGuideIndex < modalGuides.length - 1}
          hasPrev={selectedGuideIndex > 0}
          onClose={() => setSelectedGuideId(null)}
          onNavigateGuide={handleNavigateGuide}
          totalCount={modalGuides.length}
        />
      ) : null}
    </main>
  );
}
