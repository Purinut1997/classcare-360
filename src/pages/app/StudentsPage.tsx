import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ContextLink as Link } from '../../components/navigation/ContextLink';
import { ThaiDatePicker } from '../../components/shared/ThaiDatePicker';
import {
  AlertTriangle,
  Archive,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Eye,
  FileSpreadsheet,
  HeartPulse,
  History,
  Home,
  Info,
  Link2,
  Lock,
  Mail,
  MapPin,
  Phone,
  PhoneCall,
  Printer,
  Save,
  School,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  RefreshCw,
  UserPlus,
  UserRound,
  Users,
} from 'lucide-react';

import { getBangkokDate } from '../../lib/date';
import { getEffectivePlanCode, getWorkspaceLimitErrorMessage, planLabels, planLimits } from '../../lib/entitlements';
import { formatFileBytes, IMAGE_WEBP_PRESETS } from '../../lib/imageOptimizer';
import {
  buildOfficialDocumentCode,
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  buildOfficialReportCss,
  buildOfficialSignaturesHtml,
  formatThaiOfficialDate,
} from '../../lib/officialReport';
import { loadSchoolReportIdentity } from '../../lib/scheduleSettings';
import { canManageWorkspace, canWriteStudentRoster } from '../../lib/roles';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';
import { translateDatabaseError } from '../../lib/errorTranslator';
import { purgeStudentsPermanently } from '../../lib/studentOperations';
import {
  cleanupReplacedWorkspaceFile,
  resolveAppFileUrl,
  uploadWorkspaceFile,
} from '../../lib/storageGateway';
import { getHiddenClassroomIds, getTeacherClassroomScope } from '../../lib/teacherClassrooms';
import { EvidenceVaultSection } from '../../components/shared/EvidenceVaultSection';
import { StudentAvatar } from '../../components/shared/StudentAvatar';
import { Student360SummaryPanel } from '../../components/students/Student360SummaryPanel';
import type { AppSessionContext } from '../../types/core';
import {
  DEMO_PRIMARY_CLASSROOMS,
  DEMO_PRIMARY_STUDENTS,
  autoRealignAllStudentsToCorrectRooms,
  getPrimaryMasterData,
  P4_MASTER_DATA,
  P5_MASTER_DATA,
  P6_MASTER_DATA,
} from '../../data/p5MasterTemplate';

interface StudentsPageProps {
  session: AppSessionContext;
}

const isDevelopmentDemo =
  import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('demo');

type StudentStatus = 'active' | 'transferred' | 'graduated' | 'inactive' | 'archived';
type ConsentStatus = 'pending' | 'granted' | 'revoked';
type StudentLinkStatus = 'invited' | 'active' | 'suspended' | 'removed';
type PortalInviteRole = 'parent' | 'student';
type PortalInviteStatus = 'invited' | 'accepted' | 'revoked' | 'expired';
type CarePriority = 'normal' | 'watch' | 'urgent';
type CareCaseStatus = 'open' | 'monitoring' | 'closed' | 'archived';
type HomeVisitStatus = 'draft' | 'ready' | 'submitted' | 'certified' | 'archived';
type AuditRiskLevel = 'low' | 'normal' | 'high' | 'critical';

interface AuditLogRow {
  action: string;
  actor_profile_id: string | null;
  actor_role: string | null;
  created_at: string;
  entity_id: string | null;
  entity_table: string | null;
  id: string;
  metadata: Record<string, unknown>;
  risk_level: AuditRiskLevel;
}

interface ClassroomRow {
  academic_year: string | null;
  grade_level: string | null;
  id: string;
  name: string;
  status: 'active' | 'archived';
}

interface StudentRow {
  avatar_file_id?: string | null;
  birth_date?: string | null;
  care_flags: Record<string, unknown>;
  classroom_id: string | null;
  first_name: string;
  gender?: 'male' | 'female' | 'other' | 'unspecified';
  health_flags?: Record<string, unknown>;
  id: string;
  last_name: string;
  metadata?: Record<string, unknown>;
  nickname: string | null;
  status: StudentStatus;
  student_code: string | null;
}

function getStudentAvatarFileId(student: StudentRow | null | undefined): string | null {
  if (!student) return null;
  if (student.avatar_file_id) return student.avatar_file_id;
  const metaId = student.metadata?.avatar_file_id;
  return typeof metaId === 'string' && metaId.trim() ? metaId : null;
}

interface GuardianRow {
  consent_status: ConsentStatus;
  display_name: string;
  id: string;
  is_primary: boolean;
  phone: string | null;
  relation: string;
  student_id: string;
}

interface StudentProfileLinkRow {
  id: string;
  linked_at: string | null;
  profile_id: string;
  status: StudentLinkStatus;
  student_id: string;
}

interface PortalInvitationRow {
  created_at: string | null;
  id: string;
  invite_email: string;
  portal_role: PortalInviteRole;
  relation: string | null;
  status: PortalInviteStatus;
  student_id: string;
}

interface StudentCareCaseRow {
  case_type: string;
  closed_at: string | null;
  id: string;
  next_action: string | null;
  opened_at: string | null;
  risk_level: CarePriority;
  status: CareCaseStatus;
  student_id: string;
  summary: string;
}

interface HomeVisitFormState {
  address: string;
  appliances: string;
  consentAccepted: boolean;
  dailyAllowance: string;
  dependencyNotes: string;
  distanceKm: string;
  drinkingWater: string;
  electricity: string;
  farmingLand: string;
  familyStatus: string;
  floorMaterial: string;
  googleMapUrl: string;
  guardianCitizenId: string;
  guardianEducation: string;
  guardianName: string;
  guardianOccupation: string;
  guardianPhone: string;
  householdIncome: string;
  householdMembers: string;
  housePhotoNote: string;
  housingType: string;
  indoorPhotoFileId: string | null;
  indoorPhotoLabel: string;
  latitude: string;
  livingWith: string;
  longitude: string;
  mapPlaceName: string;
  outdoorPhotoFileId: string | null;
  outdoorPhotoLabel: string;
  photoSource: string;
  photoType: string;
  rentPerMonth: string;
  relationship: string;
  roofMaterial: string;
  status: HomeVisitStatus;
  toilet: string;
  travelCost: string;
  travelMethod: string;
  travelMinutes: string;
  vehicles: string;
  visitDate: string;
  wallMaterial: string;
  welfareSupport: string;
}

interface StudentHomeVisitRow {
  academic_year: string | null;
  address_text: string | null;
  completion_percent: number;
  consent_accepted: boolean;
  distance_km: number | null;
  form_data: Partial<HomeVisitFormState>;
  household_income_monthly: number | null;
  household_member_count: number | null;
  id: string;
  photo_status: 'pending' | 'partial' | 'complete' | 'exempted';
  status: HomeVisitStatus;
  student_id: string;
  term: string | null;
  travel_method: string | null;
  visited_at: string | null;
}

const defaultHomeVisitForm: HomeVisitFormState = {
  address: '',
  appliances: 'ตู้เย็น, ทีวีจอแบน',
  consentAccepted: false,
  dailyAllowance: '',
  dependencyNotes: 'ไม่มีภาระพึ่งพิงเพิ่มเติม',
  distanceKm: '',
  drinkingWater: 'น้ำประปา',
  electricity: 'ไฟบ้านหรือมิเตอร์',
  farmingLand: 'ไม่ทำเกษตร',
  familyStatus: 'พ่อแม่อยู่ด้วยกัน',
  floorMaterial: 'ซีเมนต์เปลือย',
  googleMapUrl: '',
  guardianCitizenId: '',
  guardianEducation: 'ประถมศึกษา',
  guardianName: '',
  guardianOccupation: '',
  guardianPhone: '',
  householdIncome: '',
  householdMembers: '',
  housePhotoNote: '',
  housingType: 'อยู่บ้านตนเอง/เจ้าของบ้าน',
  indoorPhotoFileId: null,
  indoorPhotoLabel: '',
  latitude: '',
  livingWith: 'พ่อ/แม่',
  longitude: '',
  mapPlaceName: '',
  outdoorPhotoFileId: null,
  outdoorPhotoLabel: '',
  photoSource: 'คุณครูลงเยี่ยมบ้านด้วยตนเอง',
  photoType: 'ภาพถ่ายที่พักอาศัย/หอพักของนักเรียน',
  rentPerMonth: '',
  relationship: '',
  roofMaterial: 'โลหะ',
  status: 'draft',
  toilet: 'มี',
  travelCost: '',
  travelMethod: 'เดิน',
  travelMinutes: '',
  vehicles: 'รถมอเตอร์ไซต์/เรือประมงพื้นบ้าน',
  visitDate: getBangkokDate(),
  wallMaterial: 'ไม้กระดาน',
  welfareSupport: 'ไม่ได้รับสวัสดิการแห่งรัฐ',
};

const demoClassrooms: ClassroomRow[] = DEMO_PRIMARY_CLASSROOMS;

const demoStudents: StudentRow[] = DEMO_PRIMARY_STUDENTS.map((st, idx) => ({
  ...st,
  care_flags: idx === 0 ? {
    urgent: true,
    missingWorks: 2,
    homeVisit: {
      ...defaultHomeVisitForm,
      address: st.metadata?.address ? String(st.metadata.address) : 'บ้านเลขที่ 12 หมู่ 4 ต.กันทรารมย์ อ.ขุขันธ์ จ.ศรีสะเกษ',
      consentAccepted: true,
      dailyAllowance: '40',
      dependencyNotes: 'ผู้ปกครองรับจ้างรายวัน รายได้ไม่แน่นอน',
      distanceKm: '2.5',
      familyStatus: 'พ่อแม่อยู่ด้วยกัน',
      guardianName: st.metadata?.parent_name ? String(st.metadata.parent_name) : 'ผู้ปกครอง',
      relationship: st.metadata?.parent_relation ? String(st.metadata.parent_relation) : 'มารดา',
      status: 'ready',
    },
  } : idx === 1 ? { improved: true } : idx === 2 ? { parentAppointment: true } : {},
  health_flags: {},
}));

const demoGuardians: GuardianRow[] = [
  {
    consent_status: 'granted',
    display_name: 'คุณแม่ณัฐวุฒิ',
    id: 'demo-guardian-1',
    is_primary: true,
    phone: '08x-xxx-1122',
    relation: 'มารดา',
    student_id: 'demo-student-1',
  },
  {
    consent_status: 'pending',
    display_name: 'คุณพ่อกิตติพงศ์',
    id: 'demo-guardian-2',
    is_primary: true,
    phone: '08x-xxx-3344',
    relation: 'บิดา',
    student_id: 'demo-student-3',
  },
];

const demoStudentLinks: StudentProfileLinkRow[] = [
  {
    id: 'demo-student-link-1',
    linked_at: '2026-06-25T09:00:00.000Z',
    profile_id: 'demo-student-profile-001',
    status: 'active',
    student_id: 'demo-student-1',
  },
];

const demoPortalInvitations: PortalInvitationRow[] = [
  {
    created_at: '2026-06-28T09:30:00.000Z',
    id: 'demo-portal-invite-1',
    invite_email: 'student001@example.com',
    portal_role: 'student',
    relation: 'บัญชีนักเรียน',
    status: 'invited',
    student_id: 'demo-student-1',
  },
  {
    created_at: '2026-06-28T10:00:00.000Z',
    id: 'demo-portal-invite-2',
    invite_email: 'parent001@example.com',
    portal_role: 'parent',
    relation: 'มารดา',
    status: 'invited',
    student_id: 'demo-student-1',
  },
];

const demoCareCases: StudentCareCaseRow[] = [
  {
    case_type: 'ติดตามเวลาเรียน',
    closed_at: null,
    id: 'demo-care-case-1',
    next_action: 'โทรผู้ปกครองและนัดคุยหลังเลิกเรียน',
    opened_at: '2026-06-28T08:30:00.000Z',
    risk_level: 'urgent',
    status: 'open',
    student_id: 'demo-student-1',
    summary: 'ขาดเรียนช่วงเช้าต่อเนื่อง ครูประจำชั้นพูดคุยเบื้องต้นแล้ว',
  },
  {
    case_type: 'งานค้าง',
    closed_at: null,
    id: 'demo-care-case-2',
    next_action: 'ตรวจงานซ่อมในคาบ homeroom',
    opened_at: '2026-06-27T10:00:00.000Z',
    risk_level: 'watch',
    status: 'monitoring',
    student_id: 'demo-student-1',
    summary: 'มีงานค้าง 2 ชิ้นและเริ่มส่งงานช้ากว่ากำหนด',
  },
];

const demoHomeVisits: StudentHomeVisitRow[] = [
  {
    academic_year: '2569',
    address_text: 'บ้านเลขที่ 12 หมู่ 4 ต.ตัวอย่าง อ.เมือง จ.เชียงใหม่ 50000',
    completion_percent: 100,
    consent_accepted: true,
    distance_km: 3.5,
    form_data: {
      ...defaultHomeVisitForm,
      address: 'บ้านเลขที่ 12 หมู่ 4 ต.ตัวอย่าง อ.เมือง จ.เชียงใหม่ 50000',
      consentAccepted: true,
      dailyAllowance: '30',
      dependencyNotes: 'ผู้ปกครองรับจ้างรายวัน รายได้ไม่แน่นอน',
      distanceKm: '3.5',
      familyStatus: 'พ่อแม่อยู่ด้วยกัน',
      googleMapUrl: 'https://www.google.com/maps?q=18.788343,98.985300',
      guardianEducation: 'มัธยมศึกษาตอนต้น',
      guardianName: 'คุณแม่ณัฐวุฒิ',
      guardianOccupation: 'รับจ้างรายวัน',
      guardianPhone: '08x-xxx-1122',
      householdIncome: '9200',
      householdMembers: '4',
      housePhotoNote: 'ต้องแนบภาพภายนอกและภายในที่พักอาศัยก่อนส่งรับรอง',
      indoorPhotoFileId: 'demo-home-visit-photo-indoor',
      indoorPhotoLabel: 'inside-home-demo.jpg',
      latitude: '18.788343',
      livingWith: 'พ่อ/แม่',
      longitude: '98.985300',
      mapPlaceName: 'บ้านนักเรียนตัวอย่าง',
      outdoorPhotoFileId: 'demo-home-visit-photo-outdoor',
      outdoorPhotoLabel: 'outside-home-demo.jpg',
      relationship: 'มารดา',
      status: 'ready',
      travelCost: '300',
      travelMethod: 'จักรยานยนต์ส่วนตัว',
      travelMinutes: '25',
    },
    household_income_monthly: 9200,
    household_member_count: 4,
    id: 'demo-home-visit-1',
    photo_status: 'partial',
    status: 'ready',
    student_id: 'demo-student-1',
    term: '1',
    travel_method: 'จักรยานยนต์ส่วนตัว',
    visited_at: defaultHomeVisitForm.visitDate,
  },
];

const demoAuditLogs: AuditLogRow[] = [
  {
    action: 'student_home_visit.saved',
    actor_profile_id: 'demo-teacher-profile',
    actor_role: 'teacher_owner',
    created_at: '2026-07-02T09:15:00.000Z',
    entity_id: 'demo-home-visit-1',
    entity_table: 'student_home_visits',
    id: 'demo-audit-home-visit-1',
    metadata: {
      completion_percent: 100,
      photo_status: 'partial',
      status: 'ready',
      student_id: 'demo-student-1',
    },
    risk_level: 'normal',
  },
  {
    action: 'student_care_case.created',
    actor_profile_id: 'demo-teacher-profile',
    actor_role: 'teacher_owner',
    created_at: '2026-06-28T08:30:00.000Z',
    entity_id: 'demo-care-case-1',
    entity_table: 'student_care_cases',
    id: 'demo-audit-care-case-1',
    metadata: {
      risk_level: 'urgent',
      status: 'open',
      student_id: 'demo-student-1',
    },
    risk_level: 'high',
  },
  {
    action: 'student.status_changed',
    actor_profile_id: 'demo-teacher-profile',
    actor_role: 'teacher_owner',
    created_at: '2026-06-27T14:10:00.000Z',
    entity_id: 'demo-student-1',
    entity_table: 'students',
    id: 'demo-audit-student-status-1',
    metadata: {
      from_status: 'inactive',
      to_status: 'active',
    },
    risk_level: 'low',
  },
];

const studentTaskLinks = [
  {
    description: 'เพิ่ม แก้ไข ค้นหา และจัดสรรห้องเรียน พร้อมติดตามสถานะการเรียนและการดูแลรายบุคคล',
    label: 'รายชื่อและห้องเรียน',
    title: 'จัดการรายชื่อนักเรียน',
    value: 'roster',
  },
  {
    description: 'ตรวจรายชื่อซ้ำ นักเรียนไม่มีห้อง ชื่อหรือรหัสว่าง และตัวกรองที่ทำให้รายชื่อไม่โผล่หลัง import',
    label: 'Data Quality',
    title: 'ตรวจคุณภาพข้อมูลนักเรียน',
    value: 'quality',
  },
  {
    description: 'บันทึกแบบเยี่ยมบ้าน กสศ.01 แยกจากงานรายชื่อเพื่อลดหน้าจอยาว',
    label: 'แบบเยี่ยมบ้าน กสศ.',
    title: 'แบบเยี่ยมบ้านนักเรียน',
    value: 'home-visit',
  },
  {
    description: 'ดูข้อมูลพื้นฐาน ผู้ปกครอง บัญชี portal และสถานะดูแลของนักเรียนรายคน',
    label: 'โปรไฟล์รายคน',
    title: 'โปรไฟล์นักเรียนรายคน',
    value: 'profile',
  },
  {
    description: 'บันทึกเคสดูแล ระดับติดตาม ประเภทเคส บันทึกครู และสิ่งที่ต้องทำต่อ',
    label: 'เคสดูแล',
    title: 'เคสดูแลนักเรียน',
    value: 'care',
  },
  {
    description: 'จัดการคำเชิญ Portal ผู้ปกครอง บัญชีนักเรียน และ consent ในจุดเดียว',
    label: 'Portal และผู้ปกครอง',
    title: 'Portal และผู้ปกครอง',
    value: 'portal',
  },
  {
    description: 'ดูร่องรอยการทำงานจาก Student 360 เคสดูแล และแบบเยี่ยมบ้านย้อนหลัง',
    label: 'ประวัติการทำงาน',
    title: 'ประวัติการทำงานนักเรียน',
    value: 'timeline',
  },
];

const statusLabels: Record<StudentStatus, string> = {
  active: 'กำลังเรียน',
  transferred: 'ย้ายออก',
  graduated: 'จบการศึกษา',
  inactive: 'พักสถานะ',
  archived: 'เก็บถาวร',
};

const consentLabels: Record<ConsentStatus, string> = {
  pending: 'รอยืนยัน',
  granted: 'ยินยอมแล้ว',
  revoked: 'ถอนยินยอม',
};

const studentLinkStatusLabels: Record<StudentLinkStatus, string> = {
  active: 'ใช้งานได้',
  invited: 'เชิญแล้ว',
  removed: 'ยกเลิก',
  suspended: 'พักสิทธิ์',
};

const portalInviteRoleLabels: Record<PortalInviteRole, string> = {
  parent: 'ผู้ปกครอง',
  student: 'นักเรียน',
};

const portalInviteStatusLabels: Record<PortalInviteStatus, string> = {
  accepted: 'รับสิทธิ์แล้ว',
  expired: 'หมดอายุ',
  invited: 'ส่งคำเชิญแล้ว',
  revoked: 'ยกเลิกแล้ว',
};

const carePriorityLabels: Record<CarePriority, string> = {
  normal: 'เฝ้าดูทั่วไป',
  urgent: 'ติดตามด่วน',
  watch: 'ต้องติดตาม',
};

const careCaseStatusLabels: Record<CareCaseStatus, string> = {
  archived: 'เก็บประวัติ',
  closed: 'ปิดเคส',
  monitoring: 'เฝ้าติดตาม',
  open: 'เปิดเคส',
};

const homeVisitStatusLabels: Record<HomeVisitStatus, string> = {
  archived: 'เก็บประวัติ',
  certified: 'รับรองแล้ว',
  draft: 'ฉบับร่าง',
  ready: 'พร้อมตรวจ',
  submitted: 'ส่งรับรองแล้ว',
};

const auditActionLabels: Record<string, string> = {
  'student.created': 'เพิ่มข้อมูลนักเรียน',
  'student.updated': 'แก้ไขข้อมูลนักเรียน',
  'student.status_changed': 'เปลี่ยนสถานะนักเรียน',
  'student_care_case.created': 'สร้างเคสดูแล',
  'student_care_case.updated': 'แก้ไขเคสดูแล',
  'student_care_case.status_changed': 'เปลี่ยนสถานะเคสดูแล',
  'student_home_visit.fallback_saved': 'บันทึกแบบเยี่ยมบ้านแบบสำรอง',
  'student_home_visit.saved': 'บันทึกแบบเยี่ยมบ้าน กสศ.01',
};

const auditRiskLabels: Record<AuditRiskLevel, string> = {
  critical: 'สำคัญมาก',
  high: 'ต้องติดตาม',
  low: 'ทั่วไป',
  normal: 'ปกติ',
};

function getAuditRiskTone(riskLevel: AuditRiskLevel) {
  if (riskLevel === 'critical') return 'bg-rose-100 text-rose-800 ring-rose-200';
  if (riskLevel === 'high') return 'bg-amber-100 text-amber-800 ring-amber-200';
  if (riskLevel === 'low') return 'bg-slate-100 text-slate-600 ring-slate-200';
  return 'bg-cyan-50 text-cyan-700 ring-cyan-100';
}

function QualityList({
  allowArchive,
  allowDelete,
  classrooms,
  emptyLabel,
  onArchive,
  onDelete,
  onSelect,
  students,
  title,
}: {
  allowArchive: boolean;
  allowDelete: boolean;
  classrooms: ClassroomRow[];
  emptyLabel: string;
  onArchive: (student: StudentRow) => void;
  onDelete: (student: StudentRow) => void;
  onSelect: (studentId: string) => void;
  students: StudentRow[];
  title: string;
}) {
  return (
    <div className="nexus-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-black text-slate-950">{title}</h3>
        <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-slate-500 ring-1 ring-slate-100">
          {students.length} รายการ
        </span>
      </div>

      <div className="mt-4 grid gap-2">
        {students.map((student) => {
          const classroom = classrooms.find((item) => item.id === student.classroom_id);

          return (
            <div className="rounded-[20px] border border-slate-200 bg-white/86 p-3" key={student.id}>
              <button
                className="block text-left text-sm font-black text-slate-950"
                onClick={() => onSelect(student.id)}
                type="button"
              >
                {student.student_code || 'ไม่มีรหัส'} | {student.first_name || '-'} {student.last_name || '-'}
              </button>
              <p className="mt-1 text-xs font-bold leading-5 text-slate-500">
                {classroom?.name || 'ยังไม่ผูกห้อง'} | {statusLabels[student.status]} | {student.nickname || 'ไม่มีชื่อเล่น'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  className="inline-flex h-9 items-center justify-center rounded-2xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 shadow-sm transition hover:-translate-y-0.5"
                  onClick={() => onSelect(student.id)}
                  type="button"
                >
                  เลือกคนนี้
                </button>
                <button
                  className="inline-flex h-9 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 px-3 text-xs font-black text-amber-800 shadow-sm transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={!allowArchive}
                  onClick={() => onArchive(student)}
                  type="button"
                >
                  {student.status === 'archived' ? 'กู้คืน' : 'เก็บถาวร'}
                </button>
                <button
                  className="inline-flex h-9 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 px-3 text-xs font-black text-rose-700 shadow-sm transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={!allowDelete}
                  onClick={() => onDelete(student)}
                  type="button"
                >
                  ลบถาวร
                </button>
              </div>
            </div>
          );
        })}

        {students.length === 0 ? (
          <div className="nexus-muted-box p-4 text-sm font-bold text-slate-600">{emptyLabel}</div>
        ) : null}
      </div>
    </div>
  );
}

function getAuditSummary(log: AuditLogRow) {
  const parts = [
    typeof log.metadata.status === 'string' ? `status: ${log.metadata.status}` : null,
    typeof log.metadata.to_status === 'string' ? `to: ${log.metadata.to_status}` : null,
    typeof log.metadata.risk_level === 'string' ? `risk: ${log.metadata.risk_level}` : null,
    typeof log.metadata.completion_percent === 'number' ? `complete: ${log.metadata.completion_percent}%` : null,
    typeof log.metadata.photo_status === 'string' ? `photo: ${log.metadata.photo_status}` : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(' | ') : log.entity_table || 'student_360';
}

function getCareCaseStatusActions(status: CareCaseStatus): Array<{ label: string; status: CareCaseStatus }> {
  if (status === 'closed' || status === 'archived') {
    return [{ label: 'เปิดใหม่', status: 'open' }];
  }

  if (status === 'monitoring') {
    return [
      { label: 'เปิดเคส', status: 'open' },
      { label: 'ปิดเคส', status: 'closed' },
    ];
  }

  return [
    { label: 'เฝ้าติดตาม', status: 'monitoring' },
    { label: 'ปิดเคส', status: 'closed' },
  ];
}

function getCareLabel(flags: Record<string, unknown>) {
  if (flags.carePriority === 'urgent') return 'ติดตามด่วน';
  if (flags.carePriority === 'watch') return 'ต้องติดตาม';
  if (flags.urgent) return 'ติดตามด่วน';
  if (flags.missingWorks) return `งานค้าง ${flags.missingWorks} ชิ้น`;
  if (flags.parentAppointment) return 'นัดผู้ปกครอง';
  if (flags.improved) return 'แนวโน้มดีขึ้น';
  return 'ปกติ';
}

function getHomeVisitForm(flags?: Record<string, unknown>): HomeVisitFormState {
  const rawForm = flags?.homeVisit;
  if (!rawForm || typeof rawForm !== 'object') return defaultHomeVisitForm;
  return {
    ...defaultHomeVisitForm,
    ...(rawForm as Partial<HomeVisitFormState>),
  };
}

function getHomeVisitCompletion(form: HomeVisitFormState) {
  const requiredValues = [
    form.guardianName,
    form.relationship,
    form.guardianPhone,
    form.familyStatus,
    form.livingWith,
    form.householdMembers,
    form.householdIncome,
    form.housingType,
    form.floorMaterial,
    form.wallMaterial,
    form.roofMaterial,
    form.travelMethod,
    form.distanceKm,
    form.travelMinutes,
    form.address,
    form.googleMapUrl || (form.latitude && form.longitude ? `${form.latitude},${form.longitude}` : ''),
    form.photoSource,
    form.photoType,
    form.outdoorPhotoFileId || form.outdoorPhotoLabel,
    form.indoorPhotoFileId || form.indoorPhotoLabel,
  ];
  const filled = requiredValues.filter((value) => value.trim().length > 0).length + (form.consentAccepted ? 1 : 0);
  const total = requiredValues.length + 1;
  return Math.round((filled / total) * 100);
}

function extractGoogleMapCoordinates(value: string) {
  let decodedValue = value;
  try {
    decodedValue = decodeURIComponent(value);
  } catch {
    decodedValue = value;
  }
  const patterns = [
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&]q=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&]ll=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /(-?\d{1,2}\.\d{4,}),\s*(-?\d{1,3}\.\d{4,})/,
  ];

  for (const pattern of patterns) {
    const match = decodedValue.match(pattern);
    if (match) {
      return { latitude: match[1], longitude: match[2] };
    }
  }

  return null;
}

/**
 * สร้าง Google Maps URL จากข้อมูลแบบเยี่ยมบ้าน
 * mode 'navigate' (default) — เปิดหมุดหรือนำทาง
 * mode 'pin'              — เปิด Maps เพื่อปักหมุดหรือเลือกตำแหน่งใหม่
 */
function getGoogleMapsHref(form: HomeVisitFormState, mode: 'navigate' | 'pin' = 'navigate') {
  const hasCoords = form.latitude.trim() && form.longitude.trim();
  const coordsQuery = hasCoords ? `${form.latitude},${form.longitude}` : null;

  if (mode === 'pin') {
    // ใช้ search เสมอ เพื่อให้ Maps เปิดแล้วให้ผู้ใช้ยืนยัน/เลื่อนหมุดได้
    const pinLabel = form.mapPlaceName.trim() || form.address.trim() || 'ตำแหน่งที่พักอาศัยนักเรียน';
    const query = coordsQuery ?? (form.address.trim() ? pinLabel : null);
    return query
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
      : 'https://www.google.com/maps';
  }

  // navigate mode — ลำดับความสำคัญ: googleMapUrl > พิกัด > ที่อยู่
  if (form.googleMapUrl.trim()) return form.googleMapUrl.trim();
  if (coordsQuery) return `https://www.google.com/maps?q=${encodeURIComponent(coordsQuery)}`;
  if (form.address.trim()) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(form.address)}`;
  return 'https://www.google.com/maps';
}

function getHomeVisitPhotoStatus(form: HomeVisitFormState): StudentHomeVisitRow['photo_status'] {
  const hasOutdoorPhoto = Boolean(form.outdoorPhotoFileId || form.outdoorPhotoLabel.trim());
  const hasIndoorPhoto = Boolean(form.indoorPhotoFileId || form.indoorPhotoLabel.trim());
  if (form.photoType === 'ภาพถ่ายนักเรียนคู่กับป้ายโรงเรียน' && (hasOutdoorPhoto || hasIndoorPhoto)) return 'exempted';
  if (hasOutdoorPhoto && hasIndoorPhoto) return 'complete';
  if (hasOutdoorPhoto || hasIndoorPhoto) return 'partial';
  return 'pending';
}

const HOME_VISIT_PHOTO_MAX_EDGE = IMAGE_WEBP_PRESETS.photo.maxEdge;

function getHomeVisitStoragePath(workspaceId: string, studentId: string, photoKind: 'indoor' | 'outdoor') {
  return `${workspaceId}/home-visits/${studentId}/${photoKind}-${Date.now()}.webp`;
}

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderHomeVisitPrintHtml({
  classroom,
  completion,
  form,
  guardian,
  schoolName,
  student,
  workspaceId,
}: {
  classroom: ClassroomRow | null;
  completion: number;
  form: HomeVisitFormState;
  guardian: GuardianRow | null;
  schoolName: string;
  student: StudentRow;
  workspaceId?: string | null;
}) {
  const studentName = `${student.first_name} ${student.last_name}`;
  const classroomLabel = classroom ? `${classroom.name} ${classroom.academic_year ? `ปีการศึกษา ${classroom.academic_year}` : ''}` : '-';
  const identity = loadSchoolReportIdentity(workspaceId);
  const reportDate = form.visitDate || getBangkokDate();
  const documentCode = buildOfficialDocumentCode('CC-HOV', reportDate, student.student_code);
  const rows = [
    ['ผู้ปกครอง', form.guardianName || guardian?.display_name || '-'],
    ['ความสัมพันธ์', form.relationship || guardian?.relation || '-'],
    ['เบอร์ติดต่อผู้ปกครอง', form.guardianPhone || guardian?.phone || '-'],
    ['เลขประจำตัวประชาชนผู้ปกครอง', form.guardianCitizenId || '-'],
    ['การศึกษาสูงสุดผู้ปกครอง', form.guardianEducation || '-'],
    ['อาชีพผู้ปกครอง', form.guardianOccupation || '-'],
    ['สถานภาพครอบครัว', form.familyStatus || '-'],
    ['นักเรียนอาศัยอยู่กับ', form.livingWith || '-'],
    ['สวัสดิการแห่งรัฐ', form.welfareSupport || '-'],
    ['สมาชิกในครัวเรือน', form.householdMembers ? `${form.householdMembers} คน` : '-'],
    ['รายได้รวมครัวเรือน', form.householdIncome ? `${form.householdIncome} บาท/เดือน` : '-'],
    ['ภาระพึ่งพิง', form.dependencyNotes || '-'],
    ['การอยู่อาศัย', form.housingType || '-'],
    ['ค่าเช่า', form.rentPerMonth ? `${form.rentPerMonth} บาท/เดือน` : '-'],
    ['ที่อยู่ปัจจุบัน', form.address || '-'],
    ['ชื่อหมุดแผนที่', form.mapPlaceName || '-'],
    ['Google Map', form.googleMapUrl || '-'],
    ['พิกัด', form.latitude && form.longitude ? `${form.latitude}, ${form.longitude}` : '-'],
    ['พื้นบ้าน', form.floorMaterial || '-'],
    ['ฝาบ้าน', form.wallMaterial || '-'],
    ['หลังคา', form.roofMaterial || '-'],
    ['ห้องส้วม', form.toilet || '-'],
    ['แหล่งน้ำดื่ม', form.drinkingWater || '-'],
    ['แหล่งไฟฟ้า', form.electricity || '-'],
    ['ที่ดินทำเกษตร', form.farmingLand || '-'],
    ['วิธีเดินทางหลัก', form.travelMethod || '-'],
    ['ระยะทาง', form.distanceKm ? `${form.distanceKm} กิโลเมตร` : '-'],
    ['เวลาเดินทาง', form.travelMinutes ? `${form.travelMinutes} นาที` : '-'],
    ['ค่าเดินทาง', form.travelCost ? `${form.travelCost} บาท/เดือน` : '-'],
    ['เงินมาโรงเรียน', form.dailyAllowance ? `${form.dailyAllowance} บาท/วัน` : '-'],
  ];
  const photoRows = [
    ['รูปที่ 1 ภายนอกที่พักอาศัย', form.outdoorPhotoLabel || (form.outdoorPhotoFileId ? 'แนบไฟล์แล้ว' : 'ยังไม่ได้แนบ')],
    ['รูปที่ 2 ภายในที่พักอาศัย', form.indoorPhotoLabel || (form.indoorPhotoFileId ? 'แนบไฟล์แล้ว' : 'ยังไม่ได้แนบ')],
    ['แหล่งที่มาภาพถ่าย', form.photoSource || '-'],
    ['ประเภทภาพถ่าย', form.photoType || '-'],
    ['หมายเหตุภาพถ่าย', form.housePhotoNote || '-'],
  ];

  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>กสศ.01 - ${escapeHtml(studentName)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { color: #0f172a; font-family: "Tahoma", "Sarabun", sans-serif; font-size: 12px; line-height: 1.55; margin: 0; }
    h1, h2, h3, p { margin: 0; }
    .page { min-height: 267mm; padding: 0; }
    .header { align-items: flex-start; border-bottom: 2px solid #0f172a; display: flex; justify-content: space-between; gap: 16px; padding-bottom: 12px; }
    .brand { color: #0e7490; font-size: 13px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
    .title { font-size: 22px; font-weight: 900; margin-top: 4px; }
    .subtitle { color: #475569; font-size: 12px; font-weight: 700; margin-top: 4px; }
    .badge { border: 1px solid #0f172a; border-radius: 10px; min-width: 110px; padding: 8px 10px; text-align: center; }
    .badge strong { display: block; font-size: 20px; }
    .section { break-inside: avoid; margin-top: 14px; }
    .section h2 { background: #e0f2fe; border: 1px solid #bae6fd; border-radius: 10px; color: #075985; font-size: 14px; font-weight: 900; padding: 7px 10px; }
    .grid { display: grid; gap: 8px; grid-template-columns: repeat(2, 1fr); margin-top: 8px; }
    .field { border: 1px solid #cbd5e1; border-radius: 10px; min-height: 43px; padding: 7px 9px; }
    .field span { color: #64748b; display: block; font-size: 10px; font-weight: 900; letter-spacing: .05em; text-transform: uppercase; }
    .field strong { display: block; font-size: 12px; margin-top: 2px; }
    table { border-collapse: collapse; margin-top: 8px; width: 100%; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 7px; text-align: left; vertical-align: top; }
    th { background: #f8fafc; font-size: 11px; font-weight: 900; width: 32%; }
    .photo-grid { display: grid; gap: 10px; grid-template-columns: repeat(2, 1fr); margin-top: 8px; }
    .photo-box { align-items: center; border: 2px dashed #94a3b8; border-radius: 12px; color: #475569; display: flex; flex-direction: column; height: 120px; justify-content: center; padding: 12px; text-align: center; }
    .photo-box strong { color: #0f172a; display: block; font-size: 13px; margin-bottom: 5px; }
    .cert { border: 1px solid #cbd5e1; border-radius: 12px; margin-top: 8px; padding: 10px; }
    .signatures { display: grid; gap: 12px; grid-template-columns: repeat(3, 1fr); margin-top: 28px; }
    .signature { border-top: 1px solid #0f172a; padding-top: 6px; text-align: center; }
    .muted { color: #64748b; font-size: 11px; }
    ${buildOfficialReportCss({ dense: false, marginMm: 14, orientation: 'portrait' })}
    .page { min-height: 270mm; }
    .section h2 { background: #e6f7fb; border: 1px solid #a5d8e6; border-left: 1.4mm solid #0891b2; border-radius: 2mm; color: #0f2742; }
    .field, .photo-box, .cert { border-color: #cbd5e1; border-radius: 2.5mm; }
    th { background: #e6f7fb; color: #0f2742; }
    thead th { border-top: .8mm solid #0f2742; }
    @media print {
      button { display: none !important; }
      .page { min-height: 0 !important; page-break-after: always; break-after: page; }
      .page:last-child { page-break-after: auto; break-after: auto; }
    }
  </style>
</head>
<body>
	  <main class="page official-sheet">
      ${buildOfficialHeaderHtml({ classroomName: classroom?.name || '-', dateFrom: reportDate, dateTo: reportDate, documentCode, identity, schoolName, subtitle: `แบบบันทึกการเยี่ยมบ้าน · ความครบถ้วน ${completion}%`, title: 'แบบขอรับเงินอุดหนุนนักเรียนยากจน กสศ.01' })}

    <section class="section">
      <h2>1. ข้อมูลนักเรียน</h2>
      <div class="grid">
        <div class="field"><span>โรงเรียน</span><strong>${escapeHtml(schoolName || '-')}</strong></div>
        <div class="field"><span>ชั้น/ห้อง</span><strong>${escapeHtml(classroomLabel)}</strong></div>
        <div class="field"><span>ชื่อนักเรียน</span><strong>${escapeHtml(studentName)}</strong></div>
        <div class="field"><span>รหัสนักเรียน</span><strong>${escapeHtml(student.student_code || '-')}</strong></div>
        <div class="field"><span>วันที่เยี่ยมบ้าน</span><strong>${escapeHtml(formatThaiOfficialDate(form.visitDate))}</strong></div>
        <div class="field"><span>สถานะเอกสาร</span><strong>${escapeHtml(homeVisitStatusLabels[form.status])}</strong></div>
      </div>
    </section>

    <section class="section">
      <h2>2-6. ข้อมูลครัวเรือน ที่อยู่อาศัย และการเดินทาง</h2>
      <table>
        <tbody>
          ${rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join('')}
          <tr><th>ที่อยู่ปัจจุบัน</th><td>${escapeHtml(form.address || '-')}</td></tr>
        </tbody>
      </table>
    </section>

    <section class="section">
      <h2>7. รูปถ่ายที่พักอาศัย</h2>
      <div class="photo-grid">
        <div class="photo-box"><strong>รูปที่ 1 ภายนอกที่พักอาศัย</strong>${escapeHtml(form.outdoorPhotoLabel || 'ยังไม่ได้แนบไฟล์')}</div>
        <div class="photo-box"><strong>รูปที่ 2 ภายในที่พักอาศัย</strong>${escapeHtml(form.indoorPhotoLabel || 'ยังไม่ได้แนบไฟล์')}</div>
      </div>
      <table>
        <tbody>
          ${photoRows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join('')}
        </tbody>
      </table>
    </section>

    <section class="section">
      <h2>8-10. การรับรองข้อมูล</h2>
      <div class="cert">
        <p>${form.consentAccepted ? 'รับรองว่าได้แจ้งวัตถุประสงค์การเก็บข้อมูลและข้อมูลส่วนบุคคลแล้ว' : 'ยังไม่ได้ยืนยันการรับรองข้อมูลส่วนบุคคล'}</p>
        <p class="muted">หมายเหตุ: ครูผู้สำรวจ/เยี่ยมบ้านเก็บข้อมูล ไม่มีส่วนเกี่ยวข้องกับการพิจารณาคัดกรองความยากจน</p>
      </div>
        ${buildOfficialSignaturesHtml([
          { name: studentName, role: 'นักเรียนผู้ให้ข้อมูล' },
          { name: form.guardianName || guardian?.display_name, role: 'ผู้ปกครองผู้รับรองข้อมูล' },
          { name: identity.teacherName, role: 'ครูผู้เยี่ยมบ้าน / ผู้สำรวจข้อมูล' },
        ])}
	    </section>
      ${buildOfficialFooterHtml({ confidential: true, documentCode })}
	  </main>
  <script>
    window.addEventListener('load', () => {
      const waitFonts = document.fonts && document.fonts.ready
        ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))])
        : Promise.resolve();
      waitFonts.then(() => {
        window.focus();
        window.print();
      });
    });
  </script>
</body>
</html>`;
}

function emptyStudentForm(classroomId: string) {
  return {
    bloodType: '',
    birthDate: '',
    cannotDisposeStatus: '',
    citizenId: '',
    classroomId,
    disadvantage: '',
    district: '',
    ethnicity: '',
    fatherFirstName: '',
    fatherLastName: '',
    fatherOccupation: '',
    fatherPrefix: '',
    firstName: '',
    gender: 'unspecified' as NonNullable<StudentRow['gender']>,
    guardianFirstName: '',
    guardianLastName: '',
    guardianOccupation: '',
    guardianPhone: '',
    guardianPrefix: '',
    guardianRelation: '',
    heightCm: '',
    houseNo: '',
    lastName: '',
    motherFirstName: '',
    motherLastName: '',
    motherOccupation: '',
    motherPrefix: '',
    nationality: '',
    nickname: '',
    prefix: '',
    province: '',
    religion: '',
    roadOrSoi: '',
    schoolCode: '',
    schoolName: '',
    studentCode: '',
    studentPhone: '',
    subdistrict: '',
    villageNo: '',
    weightKg: '',
  };
}

function objectValue(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function textValue(value: unknown) {
  return value === null || value === undefined ? '' : String(value);
}

function nullableValue(value: string) {
  const trimmed = value.trim();
  return trimmed || null;
}

function calculateAge(birthDateStr?: string | null) {
  if (!birthDateStr) return '-';
  try {
    const birth = new Date(birthDateStr);
    if (isNaN(birth.getTime())) return '-';
    const now = new Date();
    let years = now.getFullYear() - birth.getFullYear();
    let months = now.getMonth() - birth.getMonth();
    if (months < 0 || (months === 0 && now.getDate() < birth.getDate())) {
      years--;
      months = (months + 12) % 12;
    }
    return `${years} ปี ${months} เดือน`;
  } catch {
    return '-';
  }
}

function calculateBmi(weightKgStr?: string | null, heightCmStr?: string | null) {
  const weight = parseFloat(weightKgStr || '');
  const height = parseFloat(heightCmStr || '');
  if (!weight || !height || height <= 0) return null;
  const heightM = height / 100;
  const bmi = weight / (heightM * heightM);
  let label = 'สมส่วน';
  let tone = 'text-emerald-700 bg-emerald-50 border-emerald-200';
  if (bmi < 18.5) {
    label = 'น้ำหนักน้อยกว่าเกณฑ์';
    tone = 'text-amber-700 bg-amber-50 border-amber-200';
  } else if (bmi >= 23 && bmi < 25) {
    label = 'ท้วม / น้ำหนักเกิน';
    tone = 'text-amber-700 bg-amber-50 border-amber-200';
  } else if (bmi >= 25) {
    label = 'เริ่มอ้วน / อ้วน';
    tone = 'text-rose-700 bg-rose-50 border-rose-200';
  }
  return { value: bmi.toFixed(1), label, tone };
}

function getStudentGender(student: StudentRow): 'male' | 'female' | 'other' {
  if (student.gender === 'male' || student.gender === 'female') return student.gender;
  const prefix = String(student.metadata?.dmc_prefix || '').trim();
  if (prefix.includes('ชาย') || prefix === 'ด.ช.' || prefix === 'นาย') {
    return 'male';
  }
  if (prefix.includes('หญิง') || prefix === 'ด.ญ.' || prefix === 'นางสาว' || prefix === 'น.ส.' || prefix === 'นาง') {
    return 'female';
  }
  const name = (student.first_name || '').trim();
  if (name.startsWith('เด็กชาย') || name.startsWith('ด.ช.') || name.startsWith('นาย')) {
    return 'male';
  }
  if (
    name.startsWith('เด็กหญิง') ||
    name.startsWith('ด.ญ.') ||
    name.startsWith('นางสาว') ||
    name.startsWith('น.ส.') ||
    name.startsWith('นาง')
  ) {
    return 'female';
  }
  return 'other';
}

export function StudentsPage({ session }: StudentsPageProps) {
  const navigate = useNavigate();
  const useRealBackend = Boolean(supabase) && !isDevelopmentDemo;
  const [searchParams] = useSearchParams();
  const [classrooms, setClassrooms] = useState<ClassroomRow[]>(useRealBackend ? [] : demoClassrooms);
  const [students, setStudents] = useState<StudentRow[]>(useRealBackend ? [] : demoStudents);
  const [guardians, setGuardians] = useState<GuardianRow[]>(useRealBackend ? [] : demoGuardians);
  const [studentLinks, setStudentLinks] = useState<StudentProfileLinkRow[]>(useRealBackend ? [] : demoStudentLinks);
  const [portalInvitations, setPortalInvitations] = useState<PortalInvitationRow[]>(useRealBackend ? [] : demoPortalInvitations);
  const [careCases, setCareCases] = useState<StudentCareCaseRow[]>(useRealBackend ? [] : demoCareCases);
  const [homeVisits, setHomeVisits] = useState<StudentHomeVisitRow[]>(useRealBackend ? [] : demoHomeVisits);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>(useRealBackend ? [] : demoAuditLogs);
  const [query, setQuery] = useState('');
  // เริ่มต้นที่ห้องที่ปรึกษาของครู (demo) — จะถูก override ด้วย homeroom จาก Supabase หลัง loadRoster
  const [rosterClassroomFilter, setRosterClassroomFilter] = useState(() => {
    const scope = getTeacherClassroomScope(session, demoClassrooms);
    return scope.defaultClassroomId || 'all';
  });
  const [rosterStatusFilter, setRosterStatusFilter] = useState<StudentStatus | 'all'>('active');
  const [selectedStudentId, setSelectedStudentId] = useState(useRealBackend ? '' : demoStudents[0].id);
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [isManageMode, setIsManageMode] = useState(false);
  const [viewingStudent, setViewingStudent] = useState<StudentRow | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [showParentsForm, setShowParentsForm] = useState(false);
  const [isClassroomModalOpen, setIsClassroomModalOpen] = useState(false);
  const [studentForm, setStudentForm] = useState(() => emptyStudentForm(useRealBackend ? '' : demoClassrooms[0].id));
  const [classroomName, setClassroomName] = useState(session.workspace?.classroomName || 'ป.5/2');
  const [gradeLevel, setGradeLevel] = useState('ป.5');
  const [academicYear, setAcademicYear] = useState(session.workspace?.academicYear || '2569');
  const [guardianName, setGuardianName] = useState('');
  const [guardianRelation, setGuardianRelation] = useState('มารดา');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianConsent, setGuardianConsent] = useState<ConsentStatus>('pending');
  const [studentProfileId, setStudentProfileId] = useState('');
  const [studentLinkStatus, setStudentLinkStatus] = useState<StudentLinkStatus>('active');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<PortalInviteRole>('student');
  const [inviteRelation, setInviteRelation] = useState('บัญชีนักเรียน');
  const [carePriority, setCarePriority] = useState<CarePriority>('watch');
  const [careType, setCareType] = useState('ติดตามเวลาเรียน');
  const [careNote, setCareNote] = useState('');
  const [careNextAction, setCareNextAction] = useState('');
  const [selectedCareCaseId, setSelectedCareCaseId] = useState<string | null>(demoCareCases[0]?.id || null);
  const [editingCareCaseId, setEditingCareCaseId] = useState<string | null>(null);
  const [careCaseEditPriority, setCareCaseEditPriority] = useState<CarePriority>('watch');
  const [careCaseEditType, setCareCaseEditType] = useState('');
  const [careCaseEditSummary, setCareCaseEditSummary] = useState('');
  const [careCaseEditNextAction, setCareCaseEditNextAction] = useState('');
  const [homeVisitForm, setHomeVisitForm] = useState<HomeVisitFormState>(() =>
    getHomeVisitForm(demoStudents[0]?.care_flags),
  );
  const [homeVisitOutdoorFile, setHomeVisitOutdoorFile] = useState<File | null>(null);
  const [homeVisitIndoorFile, setHomeVisitIndoorFile] = useState<File | null>(null);
  const [homeVisitPreviewUrls, setHomeVisitPreviewUrls] = useState<{ indoor: string | null; outdoor: string | null }>({
    indoor: null,
    outdoor: null,
  });
  const [isLoading, setIsLoading] = useState(Boolean(useRealBackend && session.workspace));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(
    isSupabaseReady ? null : 'โหมดตัวอย่าง: ตั้งค่า .env.local เพื่อบันทึกนักเรียนลง Supabase จริง',
  );
  const requestedStudentView = searchParams.get('studentView') || 'roster';
  const requestedStudentId = searchParams.get('studentId');
  const requestedClassroomId = searchParams.get('classroomId');
  const activeStudentView = studentTaskLinks.some((item) => item.value === requestedStudentView)
    ? requestedStudentView
    : 'roster';
  const activeStudentTask =
    studentTaskLinks.find((item) => item.value === activeStudentView) || studentTaskLinks[0];

  const selectedStudent = useMemo(
    () => students.find((student) => student.id === selectedStudentId) || students[0] || null,
    [selectedStudentId, students],
  );

  const selectedGuardians = useMemo(
    () => guardians.filter((guardian) => guardian.student_id === selectedStudent?.id),
    [guardians, selectedStudent?.id],
  );

  const selectedStudentLinks = useMemo(
    () => studentLinks.filter((link) => link.student_id === selectedStudent?.id),
    [selectedStudent?.id, studentLinks],
  );

  const selectedPortalInvitations = useMemo(
    () => portalInvitations.filter((invite) => invite.student_id === selectedStudent?.id),
    [portalInvitations, selectedStudent?.id],
  );

  const selectedCareCases = useMemo(
    () => careCases.filter((careCase) => careCase.student_id === selectedStudent?.id),
    [careCases, selectedStudent?.id],
  );

  const selectedCareCase = useMemo(
    () => selectedCareCases.find((careCase) => careCase.id === selectedCareCaseId) || selectedCareCases[0] || null,
    [selectedCareCaseId, selectedCareCases],
  );

  const selectedClassroom = useMemo(
    () => classrooms.find((classroom) => classroom.id === selectedStudent?.classroom_id) || null,
    [classrooms, selectedStudent?.classroom_id],
  );

  const openCareCases = useMemo(
    () => selectedCareCases.filter((careCase) => !['closed', 'archived'].includes(careCase.status)),
    [selectedCareCases],
  );

  const grantedGuardians = useMemo(
    () => selectedGuardians.filter((guardian) => guardian.consent_status === 'granted'),
    [selectedGuardians],
  );

  const primaryGuardian = useMemo(
    () => selectedGuardians.find((guardian) => guardian.is_primary) || selectedGuardians[0] || null,
    [selectedGuardians],
  );

  const selectedHomeVisitRow = useMemo(
    () => homeVisits.find((homeVisit) => homeVisit.student_id === selectedStudent?.id) || null,
    [homeVisits, selectedStudent?.id],
  );

  const selectedHomeVisit = useMemo(
    () => (selectedHomeVisitRow ? getHomeVisitForm({ homeVisit: selectedHomeVisitRow.form_data }) : getHomeVisitForm(selectedStudent?.care_flags)),
    [selectedHomeVisitRow, selectedStudent?.care_flags],
  );

  const homeVisitCompletion = useMemo(
    () => getHomeVisitCompletion(selectedHomeVisit),
    [selectedHomeVisit],
  );

  const selectedAuditLogs = useMemo(() => {
    if (!selectedStudent) return [];

    const selectedCareCaseIds = new Set(selectedCareCases.map((careCase) => careCase.id));
    const selectedHomeVisitIds = new Set(
      homeVisits.filter((homeVisit) => homeVisit.student_id === selectedStudent.id).map((homeVisit) => homeVisit.id),
    );

    return auditLogs
      .filter((log) => {
        const metadataStudentId = typeof log.metadata.student_id === 'string' ? log.metadata.student_id : null;
        return (
          log.entity_id === selectedStudent.id ||
          metadataStudentId === selectedStudent.id ||
          (log.entity_table === 'student_care_cases' && log.entity_id ? selectedCareCaseIds.has(log.entity_id) : false) ||
          (log.entity_table === 'student_home_visits' && log.entity_id ? selectedHomeVisitIds.has(log.entity_id) : false)
        );
      })
      .slice(0, 8);
  }, [auditLogs, homeVisits, selectedCareCases, selectedStudent]);

  const activeStudents = useMemo(
    () => students.filter((student) => student.status === 'active'),
    [students],
  );
  const activeClassrooms = useMemo(
    () => classrooms.filter((classroom) => classroom.status === 'active'),
    [classrooms],
  );
  const effectivePlanCode = getEffectivePlanCode(session.subscription);
  const workspaceLimits = planLimits[effectivePlanCode];
  const studentLimitReached = activeStudents.length >= workspaceLimits.activeStudents;
  const classroomLimitReached = activeClassrooms.length >= workspaceLimits.activeClassrooms;
  const canWriteRoster = canWriteStudentRoster(session);

  const careStudents = useMemo(
    () => students.filter((student) => Object.keys(student.care_flags).length > 0),
    [students],
  );

  const filteredStudents = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    const activeFilterClassroom = rosterClassroomFilter !== 'all'
      ? classrooms.find((c) => c.id === rosterClassroomFilter)
      : null;
    const master = (!useRealBackend && activeFilterClassroom) ? getPrimaryMasterData(activeFilterClassroom.name) : null;
    const expectedCodes = master ? new Set(master.students.map((s) => s.student_code)) : null;

    return students.filter((student) => {
      if (rosterStatusFilter !== 'all' && student.status !== rosterStatusFilter) return false;

      if (!useRealBackend && expectedCodes && expectedCodes.size > 0) {
        if (!student.student_code || !expectedCodes.has(student.student_code)) return false;
      } else if (rosterClassroomFilter !== 'all' && student.classroom_id !== rosterClassroomFilter) {
        return false;
      }

      if (!normalizedQuery) return true;

      const classroom = classrooms.find((item) => item.id === student.classroom_id);
      const haystack = [
        student.student_code,
        student.first_name,
        student.last_name,
        student.nickname,
        classroom?.name,
        statusLabels[student.status],
        getCareLabel(student.care_flags),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return haystack.includes(normalizedQuery);
    });
  }, [classrooms, query, rosterClassroomFilter, rosterStatusFilter, students]);

  const activeClassroomForStats = useMemo(() => {
    if (rosterClassroomFilter === 'all') return null;
    return classrooms.find((c) => c.id === rosterClassroomFilter) || null;
  }, [classrooms, rosterClassroomFilter]);

  const currentViewStudents = useMemo(() => {
    if (rosterClassroomFilter === 'all') return students.filter((s) => s.status === 'active');
    const master = (!useRealBackend && activeClassroomForStats) ? getPrimaryMasterData(activeClassroomForStats.name) : null;
    const expectedCodes = master ? new Set(master.students.map((s) => s.student_code)) : null;

    return students.filter((student) => {
      if (student.status !== 'active') return false;
      if (!useRealBackend && expectedCodes && expectedCodes.size > 0) {
        return !!student.student_code && expectedCodes.has(student.student_code);
      }
      return student.classroom_id === rosterClassroomFilter;
    });
  }, [activeClassroomForStats, rosterClassroomFilter, students, useRealBackend]);

  const classroomStats = useMemo(() => {
    const list = currentViewStudents;
    const total = list.length;
    let maleCount = 0;
    let femaleCount = 0;
    let completeCount = 0;
    let specialCareCount = 0;

    list.forEach((s) => {
      const g = getStudentGender(s);
      if (g === 'male') maleCount++;
      else if (g === 'female') femaleCount++;

      const hasCode = !!s.student_code?.trim();
      const hasFirst = !!s.first_name?.trim();
      const hasLast = !!s.last_name?.trim();
      const meta = (s.metadata && typeof s.metadata === 'object' ? s.metadata : {}) as Record<string, unknown>;
      const hasExtra = !!s.nickname?.trim() || !!meta.national_id || !!meta.citizen_id;
      if (hasCode && hasFirst && hasLast && hasExtra) {
        completeCount++;
      }

      const hasCare = Object.keys(s.care_flags || {}).length > 0;
      const hasHealth = Object.keys(s.health_flags || {}).length > 0;
      if (hasCare || hasHealth) {
        specialCareCount++;
      }
    });

    const completePercent = total > 0 ? Math.round((completeCount / total) * 100) : 0;
    const incompleteCount = Math.max(0, total - completeCount);

    return {
      total,
      maleCount,
      femaleCount,
      completeCount,
      incompleteCount,
      completePercent,
      specialCareCount,
    };
  }, [currentViewStudents]);

  const handleFocusAddStudent = () => {
    if (!canWriteRoster) {
      setNotice('บัญชีนี้ดูรายชื่อได้ แต่ไม่ได้รับสิทธิ์เพิ่มหรือแก้ไขข้อมูลนักเรียน');
      return;
    }
    if (studentLimitReached) {
      setNotice(`โควตานักเรียนเต็มแล้ว (${activeStudents.length}/${workspaceLimits.activeStudents} คน) กรุณาเก็บรายชื่อเดิมหรืออัปเกรดแพ็กเกจ`);
      return;
    }
    const targetClassroomId =
      rosterClassroomFilter && rosterClassroomFilter !== 'all'
        ? rosterClassroomFilter
        : activeClassrooms[0]?.id || classrooms[0]?.id || '';
    setEditingStudentId(null);
    setStudentForm(emptyStudentForm(targetClassroomId));
    setIsEditModalOpen(true);
  };

  const studentsWithoutClassroom = useMemo(
    () => students.filter((student) => !student.classroom_id || !classrooms.some((classroom) => classroom.id === student.classroom_id)),
    [classrooms, students],
  );
  const activeStudentsWithoutClassroom = useMemo(
    () => studentsWithoutClassroom.filter((student) => student.status === 'active'),
    [studentsWithoutClassroom],
  );

  const studentsWithBlankIdentity = useMemo(
    () =>
      students.filter(
        (student) =>
          !student.student_code?.trim() ||
          !student.first_name?.trim() ||
          !student.last_name?.trim(),
      ),
    [students],
  );

  const archivedOrInactiveStudents = useMemo(
    () => students.filter((student) => ['archived', 'inactive', 'transferred', 'graduated'].includes(student.status)),
    [students],
  );

  const duplicateStudentGroups = useMemo(() => {
    const grouped = new Map<string, StudentRow[]>();

    students.forEach((student) => {
      const codeKey = student.student_code?.trim()
        ? `code:${student.student_code.trim().toLowerCase()}`
        : '';
      const nameKey = `${student.first_name.trim().toLowerCase()}|${student.last_name.trim().toLowerCase()}|${student.classroom_id || 'no-room'}`;
      const key = codeKey || `name:${nameKey}`;
      const current = grouped.get(key) || [];
      grouped.set(key, [...current, student]);
    });

    return [...grouped.entries()]
      .map(([key, group]) => ({ group, key }))
      .filter((item) => item.group.length > 1)
      .sort((left, right) => right.group.length - left.group.length);
  }, [students]);

  // ตรวจนักเรียนที่อยู่ผิดชั้นเรียน โดย cross-check รหัสนักเรียนกับ master template ของโรงเรียน
  // (P4/P5/P6 เฉพาะ รร.บ้านโคกสูง ในโหมด demo เท่านั้น)
  const wrongRoomStudents = useMemo(() => {
    if (useRealBackend) return [];
    const p4Codes = new Set(P4_MASTER_DATA.students.map((s) => s.student_code));
    const p5Codes = new Set(P5_MASTER_DATA.students.map((s) => s.student_code));
    const p6Codes = new Set(P6_MASTER_DATA.students.map((s) => s.student_code));

    return students.filter((student) => {
      if (student.status !== 'active' || !student.classroom_id || !student.student_code) return false;
      const room = classrooms.find((c) => c.id === student.classroom_id);
      if (!room) return false;
      const rName = room.name || '';
      const rGrade = room.grade_level || '';
      const isRoomP4 = rName.includes('4') || rGrade.includes('4');
      const isRoomP5 = rName.includes('5') || rGrade.includes('5');
      const isRoomP6 = rName.includes('6') || rGrade.includes('6');

      if (p4Codes.has(student.student_code) && !isRoomP4) return true;
      if (p5Codes.has(student.student_code) && !isRoomP5) return true;
      if (p6Codes.has(student.student_code) && !isRoomP6) return true;
      return false;
    });
  }, [classrooms, students, useRealBackend]);

  const [isRealigning, setIsRealigning] = useState(false);
  const autoRealignRef = useRef(false);


  async function fetchWorkspaceStudentsSafe(workspaceId: string) {
    if (!supabase) return { data: null as StudentRow[] | null, error: null as { message?: string } | null };
    const baseCols =
      'id,student_code,first_name,last_name,nickname,status,care_flags,health_flags,gender,classroom_id,birth_date,metadata';
    const primaryRes = await supabase
      .from('students')
      .select(`${baseCols},avatar_file_id`)
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false });

    const errMsg = (primaryRes.error?.message || '').toLowerCase();
    if (
      primaryRes.error &&
      (primaryRes.error.code === '42703' || errMsg.includes('avatar_file_id') || errMsg.includes('does not exist'))
    ) {
      const fallbackRes = await supabase
        .from('students')
        .select(baseCols)
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false });
      return {
        data: (fallbackRes.data as StudentRow[] | null) || null,
        error: fallbackRes.error,
      };
    }

    return {
      data: (primaryRes.data as StudentRow[] | null) || null,
      error: primaryRes.error,
    };
  }

  async function handleAutoRealignStudents() {
    setIsRealigning(true);
    try {
      const res = await autoRealignAllStudentsToCorrectRooms(session);
      setNotice(res.message);
      if (useRealBackend && supabase && session.workspace) {
        const [{ data: refreshedStudents }, { data: refreshedRooms }] = await Promise.all([
          fetchWorkspaceStudentsSafe(session.workspace.id),
          supabase
            .from('classrooms')
            .select('id,name,grade_level,academic_year,status')
            .eq('workspace_id', session.workspace.id)
            .order('name', { ascending: true }),
        ]);
        if (refreshedStudents) setStudents(refreshedStudents);
        if (refreshedRooms) {
          const hiddenIds = getHiddenClassroomIds(session.workspace?.id);
          const activeRooms = (refreshedRooms as ClassroomRow[]).filter(
            (c) => c.status === 'active' && !hiddenIds.has(c.id)
          );
          setClassrooms(activeRooms);
        }
      } else {
        setStudents(demoStudents);
        setClassrooms(demoClassrooms);
      }
    } catch (err: any) {
      setNotice('เกิดข้อผิดพลาดในการจัดระเบียบห้องเรียน: ' + (err.message || ''));
    } finally {
      setIsRealigning(false);
    }
  }

  const qualityIssueCount =
    studentsWithoutClassroom.length +
    studentsWithBlankIdentity.length +
    archivedOrInactiveStudents.length +
    wrongRoomStudents.length +
    duplicateStudentGroups.reduce((sum, item) => sum + item.group.length, 0);

  const studentSwitcherOptions = useMemo(
    () =>
      [...students].sort((left, right) => {
        const leftClassroom = classrooms.find((classroom) => classroom.id === left.classroom_id)?.name || '';
        const rightClassroom = classrooms.find((classroom) => classroom.id === right.classroom_id)?.name || '';
        return `${leftClassroom} ${left.student_code || ''} ${left.first_name}`.localeCompare(
          `${rightClassroom} ${right.student_code || ''} ${right.first_name}`,
          'th',
        );
      }),
    [classrooms, students],
  );

  // นักเรียนในห้องที่ปรึกษา — ใช้สำหรับ view ที่ต้องการแสดงเฉพาะห้อที่ปรึกษา (เยี่ยมบ้าน)
  const homeroomScope = useMemo(() => getTeacherClassroomScope(session, classrooms), [classrooms, session]);
  const homeroomStudents = useMemo(() => {
    const homeroomIds = new Set(homeroomScope.homeroomClassrooms.map((c) => c.id));
    // ถ้าไม่มีห้องที่ปรึกษาชัดเจน ให้ fallback เป็นนักเรียนทั้งหมด
    if (homeroomIds.size === 0) return studentSwitcherOptions;
    return studentSwitcherOptions.filter(
      (s) => s.status === 'active' && s.classroom_id && homeroomIds.has(s.classroom_id),
    );
  }, [homeroomScope.homeroomClassrooms, studentSwitcherOptions]);

  useEffect(() => {
    if (requestedStudentId && students.some((student) => student.id === requestedStudentId)) {
      setSelectedStudentId(requestedStudentId);
    }
  }, [requestedStudentId, students]);

  useEffect(() => {
    if (requestedClassroomId && classrooms.some((classroom) => classroom.id === requestedClassroomId)) {
      setRosterClassroomFilter(requestedClassroomId);
    }
  }, [classrooms, requestedClassroomId]);

  useEffect(() => {
    if (!selectedStudent || selectedCareCases.length === 0) {
      if (selectedCareCaseId) setSelectedCareCaseId(null);
      return;
    }

    if (!selectedCareCaseId || !selectedCareCases.some((careCase) => careCase.id === selectedCareCaseId)) {
      setSelectedCareCaseId(selectedCareCases[0].id);
    }
  }, [selectedCareCaseId, selectedCareCases, selectedStudent]);

  useEffect(() => {
    const nextForm = selectedHomeVisit;
    setHomeVisitForm({
      ...nextForm,
      guardianName: nextForm.guardianName || primaryGuardian?.display_name || '',
      relationship: nextForm.relationship || primaryGuardian?.relation || '',
    });
    setHomeVisitOutdoorFile(null);
    setHomeVisitIndoorFile(null);
  }, [primaryGuardian?.display_name, primaryGuardian?.relation, selectedHomeVisit, selectedStudent?.id]);

  useEffect(() => {
    let isMounted = true;

    async function loadRoster() {
      if (!useRealBackend || !supabase || !session.workspace) {
        setClassrooms(demoClassrooms);
        setStudents(demoStudents);
        setGuardians(demoGuardians);
        setStudentLinks(demoStudentLinks);
        setPortalInvitations(demoPortalInvitations);
        setCareCases(demoCareCases);
        setHomeVisits(demoHomeVisits);
        setAuditLogs(demoAuditLogs);
        setStudentForm(emptyStudentForm(demoClassrooms[0].id));
        setSelectedStudentId(demoStudents[0].id);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setNotice(null);

      const [
        { data: classroomRows, error: classroomError },
        { data: studentRows, error: studentError },
        { data: guardianRows, error: guardianError },
        { data: studentLinkRows, error: studentLinkError },
        { data: portalInvitationRows, error: portalInvitationError },
        { data: careCaseRows, error: careCaseError },
        { data: homeVisitRows, error: homeVisitError },
        { data: auditLogRows, error: auditLogError },
      ] = await Promise.all([
        supabase
          .from('classrooms')
          .select('id,name,grade_level,academic_year,status')
          .eq('workspace_id', session.workspace.id)
          .order('name', { ascending: true }),
        fetchWorkspaceStudentsSafe(session.workspace.id),
        supabase
          .from('student_guardians')
          .select('id,student_id,relation,display_name,phone,is_primary,consent_status')
          .eq('workspace_id', session.workspace.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('student_profile_links')
          .select('id,student_id,profile_id,status,linked_at')
          .eq('workspace_id', session.workspace.id)
          .order('linked_at', { ascending: false }),
        supabase
          .from('portal_invitations')
          .select('id,student_id,portal_role,invite_email,relation,status,created_at')
          .eq('workspace_id', session.workspace.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('student_care_cases')
          .select('id,student_id,case_type,risk_level,status,summary,next_action,opened_at,closed_at')
          .eq('workspace_id', session.workspace.id)
          .order('opened_at', { ascending: false }),
        supabase
          .from('student_home_visits')
          .select('id,student_id,academic_year,term,status,form_data,completion_percent,household_member_count,household_income_monthly,address_text,travel_method,distance_km,photo_status,consent_accepted,visited_at')
          .eq('workspace_id', session.workspace.id)
          .order('updated_at', { ascending: false }),
        supabase
          .from('audit_logs')
          .select('id,actor_profile_id,actor_role,action,entity_table,entity_id,risk_level,metadata,created_at')
          .eq('workspace_id', session.workspace.id)
          .order('created_at', { ascending: false })
          .limit(80),
      ]);

      if (!isMounted) return;

      if (classroomError || studentError || guardianError || studentLinkError || portalInvitationError || careCaseError) {
        setNotice(
          classroomError?.message ||
            studentError?.message ||
            guardianError?.message ||
            studentLinkError?.message ||
            portalInvitationError?.message ||
            careCaseError?.message ||
            'โหลดข้อมูล Student 360 ไม่สำเร็จ',
        );
        setIsLoading(false);
        return;
      }

      const hiddenIds = getHiddenClassroomIds(session.workspace?.id);
      const nextClassrooms = ((classroomRows || []) as ClassroomRow[]).filter(
        (c) => c.status === 'active' && !hiddenIds.has(c.id),
      );
      const nextStudents = (studentRows || []) as StudentRow[];
      setClassrooms(nextClassrooms);
      setStudents(nextStudents);
      setGuardians((guardianRows || []) as GuardianRow[]);
      setStudentLinks((studentLinkRows || []) as StudentProfileLinkRow[]);
      setPortalInvitations((portalInvitationRows || []) as PortalInvitationRow[]);
      setCareCases((careCaseRows || []) as StudentCareCaseRow[]);
      setHomeVisits(homeVisitError ? [] : ((homeVisitRows || []) as StudentHomeVisitRow[]));
      setAuditLogs(auditLogError ? [] : ((auditLogRows || []) as AuditLogRow[]));
      // ตั้งค่า default classroom filter เป็นห้องที่ปรึกษาของครู
      const homeroomScope = getTeacherClassroomScope(session, nextClassrooms);
      setRosterClassroomFilter((prev) => {
        // ถ้ามีการ request classroom มาจาก URL ให้คงไว้
        if (prev && prev !== 'all' && nextClassrooms.some((c) => c.id === prev)) return prev;
        return homeroomScope.defaultClassroomId || 'all';
      });
      setStudentForm(emptyStudentForm(homeroomScope.defaultClassroomId || nextClassrooms.find((classroom) => classroom.status === 'active')?.id || ''));
      setSelectedStudentId(nextStudents[0]?.id || '');
      if (homeVisitError) {
        setNotice('ยังไม่ได้รัน migration student_home_visits จึงแสดงแบบเยี่ยมบ้านจาก care_flags ชั่วคราว');
      }
      setIsLoading(false);
    }

    void loadRoster();

    return () => {
      isMounted = false;
    };
  }, [session.profile.id, session.workspace, useRealBackend]);

  function resetStudentForm(nextClassroomId = classrooms.find((classroom) => classroom.status === 'active')?.id || '') {
    setEditingStudentId(null);
    setIsEditModalOpen(false);
    setShowParentsForm(false);
    setStudentForm(emptyStudentForm(nextClassroomId));
  }

  function startEditStudent(student: StudentRow) {
    if (!canWriteRoster) {
      setNotice('บัญชีนี้ดูรายชื่อได้ แต่ไม่ได้รับสิทธิ์เพิ่มหรือแก้ไขข้อมูลนักเรียน');
      return;
    }
    const metadata = student.metadata || {};
    const address = objectValue(metadata.dmc_address);
    const guardian = objectValue(metadata.dmc_guardian);
    const father = objectValue(metadata.dmc_father);
    const mother = objectValue(metadata.dmc_mother);
    const healthFlags = student.health_flags || {};
    const careFlags = student.care_flags || {};
    const studentGuardians = guardians.filter((item) => item.student_id === student.id);
    const primaryStudentGuardian =
      studentGuardians.find((item) => item.is_primary) || studentGuardians[0] || null;
    setSelectedStudentId(student.id);
    setEditingStudentId(student.id);
    setShowParentsForm(Boolean(father.first_name || mother.first_name));
    setStudentForm({
      bloodType: textValue(healthFlags.blood_type),
      birthDate: student.birth_date || '',
      cannotDisposeStatus: textValue(careFlags.cannot_dispose_status),
      citizenId: textValue(metadata.dmc_id_card),
      classroomId: student.classroom_id || classrooms[0]?.id || '',
      disadvantage: textValue(careFlags.disadvantage),
      district: textValue(address.district),
      ethnicity: textValue(metadata.dmc_ethnicity),
      fatherFirstName: textValue(father.first_name),
      fatherLastName: textValue(father.last_name),
      fatherOccupation: textValue(father.occupation),
      fatherPrefix: textValue(father.prefix),
      firstName: student.first_name,
      gender: student.gender || 'unspecified',
      guardianFirstName: textValue(guardian.first_name),
      guardianLastName: textValue(guardian.last_name),
      guardianOccupation: textValue(guardian.occupation),
      guardianPhone: primaryStudentGuardian?.phone || '',
      guardianPrefix: textValue(guardian.prefix),
      guardianRelation: textValue(guardian.relation),
      heightCm: textValue(healthFlags.height_cm),
      houseNo: textValue(address.house_no),
      lastName: student.last_name,
      motherFirstName: textValue(mother.first_name),
      motherLastName: textValue(mother.last_name),
      motherOccupation: textValue(mother.occupation),
      motherPrefix: textValue(mother.prefix),
      nationality: textValue(metadata.dmc_nationality),
      nickname: student.nickname || '',
      prefix: textValue(metadata.dmc_prefix),
      province: textValue(address.province),
      religion: textValue(metadata.dmc_religion),
      roadOrSoi: textValue(address.road_or_soi),
      schoolCode: textValue(metadata.dmc_school_code),
      schoolName: textValue(metadata.dmc_school_name),
      studentCode: student.student_code || '',
      studentPhone: textValue(metadata.contact_phone),
      subdistrict: textValue(address.subdistrict),
      villageNo: textValue(address.village_no),
      weightKg: textValue(healthFlags.weight_kg),
    });
    setIsEditModalOpen(true);
  }

  function buildGuardianDisplayName() {
    const parts = [
      studentForm.guardianPrefix.trim(),
      studentForm.guardianFirstName.trim(),
      studentForm.guardianLastName.trim(),
    ].filter(Boolean);
    return parts.join(' ');
  }

  async function saveGuardianContactFromForm(studentId: string) {
    const trimmedPhone = studentForm.guardianPhone.trim() || null;
    const displayName = buildGuardianDisplayName();
    const relation = studentForm.guardianRelation.trim() || 'ผู้ปกครอง';
    const studentGuardians = guardians.filter((item) => item.student_id === studentId);
    const primaryStudentGuardian =
      studentGuardians.find((item) => item.is_primary) || studentGuardians[0] || null;

    if (!trimmedPhone && !displayName) return;

    if (!useRealBackend || !supabase || !session.workspace) {
      if (primaryStudentGuardian) {
        setGuardians((current) =>
          current.map((item) =>
            item.id === primaryStudentGuardian.id
              ? {
                  ...item,
                  display_name: displayName || item.display_name,
                  phone: trimmedPhone,
                  relation,
                }
              : item,
          ),
        );
        return;
      }

      const localGuardian: GuardianRow = {
        consent_status: 'pending',
        display_name: displayName || 'ผู้ปกครอง',
        id: `demo-guardian-${Date.now()}`,
        is_primary: true,
        phone: trimmedPhone,
        relation,
        student_id: studentId,
      };
      setGuardians((current) => [...current, localGuardian]);
      return;
    }

    if (primaryStudentGuardian) {
      const { data, error } = await supabase
        .from('student_guardians')
        .update({
          display_name: displayName || primaryStudentGuardian.display_name,
          phone: trimmedPhone,
          relation,
        })
        .eq('id', primaryStudentGuardian.id)
        .eq('workspace_id', session.workspace.id)
        .select('id,student_id,relation,display_name,phone,is_primary,consent_status')
        .single();

      if (error) throw error;
      setGuardians((current) =>
        current.map((item) => (item.id === primaryStudentGuardian.id ? (data as GuardianRow) : item)),
      );
      return;
    }

    const { data, error } = await supabase
      .from('student_guardians')
      .insert({
        consent_status: 'pending',
        display_name: displayName || 'ผู้ปกครอง',
        is_primary: true,
        phone: trimmedPhone,
        relation,
        student_id: studentId,
        workspace_id: session.workspace.id,
      })
      .select('id,student_id,relation,display_name,phone,is_primary,consent_status')
      .single();

    if (error) throw error;
    setGuardians((current) => [...current, data as GuardianRow]);
  }

  async function writeAuditLog({
    action,
    entityId,
    entityTable,
    metadata = {},
    riskLevel = 'normal',
  }: {
    action: string;
    entityId: string;
    entityTable: string;
    metadata?: Record<string, unknown>;
    riskLevel?: AuditRiskLevel;
  }) {
    if (!useRealBackend || !supabase || !session.workspace) return;

    const payload = {
      action,
      actor_profile_id: session.profile.id,
      actor_role: session.profile.role,
      entity_id: entityId,
      entity_table: entityTable,
      metadata: {
        ...metadata,
        source: 'student_360',
      },
      risk_level: riskLevel,
      workspace_id: session.workspace.id,
    };

    const { error } = await supabase.from('audit_logs').insert(payload);

    if (error) {
      console.warn('audit log insert failed', error.message);
      return;
    }

    setAuditLogs((current) => [
      {
        ...payload,
        created_at: new Date().toISOString(),
        id: `local-audit-${Date.now()}`,
      },
      ...current,
    ]);
  }

  function normalizeCitizenId(value: string) {
    return value.replace(/\D/g, '');
  }

  async function savePublicLookupIdentity(studentId: string) {
    const citizenId = normalizeCitizenId(studentForm.citizenId);
    if (!citizenId) return;

    if (citizenId.length !== 13) {
      throw new Error('เลขบัตรประชาชนต้องมี 13 หลักก่อนเปิดดูรายงานหน้าแรก');
    }

    if (!studentForm.birthDate) {
      throw new Error('ต้องกรอกวันเกิดนักเรียนก่อนเปิดดูรายงานหน้าแรก');
    }

    if (!supabase) return;

    const { data, error } = await supabase.rpc('set_student_public_lookup_identity', {
      citizen_id: citizenId,
      target_student_id: studentId,
    });

    if (error) {
      // Don't throw error to prevent blocking guardian phone saving
      return;
    }

    if (data && typeof data === 'object' && 'ok' in data && data.ok === false) {
      // Don't throw error to prevent blocking guardian phone saving
      return;
    }
  }

  async function ensureClassroom() {
    if (!useRealBackend || !supabase || !session.workspace) return studentForm.classroomId;
    if (studentForm.classroomId) return studentForm.classroomId;
    const existingActiveClassroom = classrooms.find((classroom) => classroom.status === 'active');
    if (existingActiveClassroom) {
      setStudentForm((current) => ({ ...current, classroomId: existingActiveClassroom.id }));
      return existingActiveClassroom.id;
    }

    const { data, error } = await supabase
      .from('classrooms')
      .insert({
        workspace_id: session.workspace.id,
        name: session.workspace.classroomName,
        academic_year: session.workspace.academicYear,
        homeroom_teacher_profile_id: session.profile.id,
      })
      .select('id,name,grade_level,academic_year,status')
      .single();

    if (error) throw error;

    const nextClassroom = data as ClassroomRow;
    setClassrooms((current) => [...current, nextClassroom]);
    setStudentForm((current) => ({ ...current, classroomId: nextClassroom.id }));
    return nextClassroom.id;
  }

  async function handleCreateClassroom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setNotice(null);

    if (!canManageWorkspace(session.profile.role)) {
      setNotice('เฉพาะเจ้าของ Workspace หรือ Superadmin เท่านั้นที่เพิ่มห้องเรียนได้');
      setIsSubmitting(false);
      return;
    }

    if (classroomLimitReached) {
      setNotice(`แพ็กเกจ ${planLabels[effectivePlanCode]} ใช้ห้อง active ได้ ${workspaceLimits.activeClassrooms} ห้อง กรุณาเก็บห้องเดิมหรืออัปเกรดแพ็กเกจ`);
      setIsSubmitting(false);
      return;
    }

    const trimmedName = classroomName.trim();
    if (!trimmedName) {
      setNotice('กรุณากรอกชื่อห้องเรียน');
      setIsSubmitting(false);
      return;
    }

    if (!useRealBackend || !supabase || !session.workspace) {
      const localClassroom: ClassroomRow = {
        academic_year: academicYear.trim() || null,
        grade_level: gradeLevel.trim() || null,
        id: `demo-classroom-${Date.now()}`,
        name: trimmedName,
        status: 'active',
      };
      setClassrooms((current) => [...current, localClassroom]);
      setStudentForm((current) => ({ ...current, classroomId: localClassroom.id }));
      setNotice('เพิ่มห้องเรียนในโหมดตัวอย่างแล้ว');
      setIsClassroomModalOpen(false);
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase
      .from('classrooms')
      .insert({
        workspace_id: session.workspace.id,
        name: trimmedName,
        grade_level: gradeLevel.trim() || null,
        academic_year: academicYear.trim() || null,
        homeroom_teacher_profile_id: session.profile.id,
      })
      .select('id,name,grade_level,academic_year,status')
      .single();

    if (error) {
      setNotice(getWorkspaceLimitErrorMessage(error.message, effectivePlanCode));
      setIsSubmitting(false);
      return;
    }

    const nextClassroom = data as ClassroomRow;
    setClassrooms((current) => [...current, nextClassroom]);
    setStudentForm((current) => ({ ...current, classroomId: nextClassroom.id }));
    setNotice('เพิ่มห้องเรียนสำเร็จ');
    setIsClassroomModalOpen(false);
    setIsSubmitting(false);
  }

  async function handleStudentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setNotice(null);

    if (!canWriteRoster) {
      setNotice('บัญชีนี้ไม่ได้รับสิทธิ์เพิ่มหรือแก้ไขข้อมูลนักเรียน');
      setIsSubmitting(false);
      return;
    }

    if (!editingStudentId && studentLimitReached) {
      setNotice(`แพ็กเกจ ${planLabels[effectivePlanCode]} ใช้นักเรียน active ได้ ${workspaceLimits.activeStudents} คน กรุณาเก็บรายชื่อเดิมหรืออัปเกรดแพ็กเกจ`);
      setIsSubmitting(false);
      return;
    }

    const trimmedFirstName = studentForm.firstName.trim();
    const trimmedLastName = studentForm.lastName.trim();

    if (!trimmedFirstName || !trimmedLastName) {
      setNotice('กรุณากรอกชื่อและนามสกุลนักเรียน');
      setIsSubmitting(false);
      return;
    }

    const currentStudent = editingStudentId
      ? students.find((student) => student.id === editingStudentId) || null
      : null;
    const nextHealthFlags = {
      ...(currentStudent?.health_flags || {}),
      blood_type: nullableValue(studentForm.bloodType),
      height_cm: nullableValue(studentForm.heightCm),
      weight_kg: nullableValue(studentForm.weightKg),
    };
    const nextCareFlags = {
      ...(currentStudent?.care_flags || {}),
      cannot_dispose_status: nullableValue(studentForm.cannotDisposeStatus),
      disadvantage: nullableValue(studentForm.disadvantage),
    };
    const nextMetadata = {
      ...(currentStudent?.metadata || {}),
      contact_phone: nullableValue(studentForm.studentPhone),
      dmc_address: {
        district: nullableValue(studentForm.district),
        house_no: nullableValue(studentForm.houseNo),
        province: nullableValue(studentForm.province),
        road_or_soi: nullableValue(studentForm.roadOrSoi),
        subdistrict: nullableValue(studentForm.subdistrict),
        village_no: nullableValue(studentForm.villageNo),
      },
      dmc_ethnicity: nullableValue(studentForm.ethnicity),
      dmc_father: {
        first_name: nullableValue(studentForm.fatherFirstName),
        last_name: nullableValue(studentForm.fatherLastName),
        occupation: nullableValue(studentForm.fatherOccupation),
        prefix: nullableValue(studentForm.fatherPrefix),
      },
      dmc_guardian: {
        first_name: nullableValue(studentForm.guardianFirstName),
        last_name: nullableValue(studentForm.guardianLastName),
        occupation: nullableValue(studentForm.guardianOccupation),
        prefix: nullableValue(studentForm.guardianPrefix),
        relation: nullableValue(studentForm.guardianRelation),
      },
      dmc_id_card: nullableValue(studentForm.citizenId),
      dmc_mother: {
        first_name: nullableValue(studentForm.motherFirstName),
        last_name: nullableValue(studentForm.motherLastName),
        occupation: nullableValue(studentForm.motherOccupation),
        prefix: nullableValue(studentForm.motherPrefix),
      },
      dmc_nationality: nullableValue(studentForm.nationality),
      dmc_prefix: nullableValue(studentForm.prefix),
      dmc_religion: nullableValue(studentForm.religion),
      dmc_school_code: nullableValue(studentForm.schoolCode),
      dmc_school_name: nullableValue(studentForm.schoolName),
    };

    if (!useRealBackend || !supabase || !session.workspace) {
      if (editingStudentId) {
        setStudents((current) =>
          current.map((student) =>
            student.id === editingStudentId
              ? {
                  ...student,
                  birth_date: studentForm.birthDate || null,
                  care_flags: nextCareFlags,
                  classroom_id: studentForm.classroomId,
                  first_name: trimmedFirstName,
                  gender: studentForm.gender,
                  health_flags: nextHealthFlags,
                  last_name: trimmedLastName,
                  metadata: nextMetadata,
                  nickname: studentForm.nickname.trim() || null,
                  student_code: studentForm.studentCode.trim() || null,
                }
              : student,
          ),
        );
        await saveGuardianContactFromForm(editingStudentId);
        setNotice('แก้ไขนักเรียนในโหมดตัวอย่างแล้ว');
      } else {
        const localStudent: StudentRow = {
          birth_date: studentForm.birthDate || null,
          care_flags: nextCareFlags,
          classroom_id: studentForm.classroomId,
          first_name: trimmedFirstName,
          gender: studentForm.gender,
          health_flags: nextHealthFlags,
          id: `demo-student-${Date.now()}`,
          last_name: trimmedLastName,
          metadata: {
            ...nextMetadata,
            ...(studentForm.citizenId ? { public_lookup_ready: true } : {}),
          },
          nickname: studentForm.nickname.trim() || null,
          status: 'active',
          student_code: studentForm.studentCode.trim() || null,
        };
        setStudents((current) => [localStudent, ...current]);
        setSelectedStudentId(localStudent.id);
        await saveGuardianContactFromForm(localStudent.id);
        setNotice('เพิ่มนักเรียนในโหมดตัวอย่างแล้ว');
      }
      resetStudentForm(studentForm.classroomId);
      setIsSubmitting(false);
      return;
    }

    try {
      const targetClassroomId = await ensureClassroom();
      const payload = {
        birth_date: studentForm.birthDate || null,
        care_flags: nextCareFlags,
        classroom_id: targetClassroomId || null,
        first_name: trimmedFirstName,
        gender: studentForm.gender,
        health_flags: nextHealthFlags,
        last_name: trimmedLastName,
        metadata: nextMetadata,
        nickname: studentForm.nickname.trim() || null,
        student_code: studentForm.studentCode.trim() || null,
      };

      if (editingStudentId) {
        const { data, error } = await supabase
          .from('students')
          .update(payload)
          .eq('id', editingStudentId)
          .eq('workspace_id', session.workspace.id)
          .select('id,student_code,first_name,last_name,nickname,status,care_flags,health_flags,gender,classroom_id,birth_date,metadata')
          .single();

        if (error) throw error;

        const nextStudent = data as StudentRow;
        await savePublicLookupIdentity(nextStudent.id);
        const refreshedStudent: StudentRow = studentForm.citizenId
          ? {
              ...nextStudent,
              metadata: {
                ...nextStudent.metadata,
                public_lookup_enabled: true,
              },
            }
          : nextStudent;
        setStudents((current) => current.map((student) => (student.id === editingStudentId ? refreshedStudent : student)));
        await saveGuardianContactFromForm(refreshedStudent.id);
        await writeAuditLog({
          action: 'student.updated',
          entityId: refreshedStudent.id,
          entityTable: 'students',
          metadata: {
            classroom_id: refreshedStudent.classroom_id,
            public_lookup_enabled: Boolean(studentForm.citizenId),
            student_code: refreshedStudent.student_code,
          },
          riskLevel: 'low',
        });
        setNotice('แก้ไขข้อมูลนักเรียนสำเร็จ');
      } else {
        const { data, error } = await supabase
          .from('students')
          .insert({
            ...payload,
            status: 'active',
            workspace_id: session.workspace.id,
          })
          .select('id,student_code,first_name,last_name,nickname,status,care_flags,health_flags,gender,classroom_id,birth_date,metadata')
          .single();

        if (error) throw error;

        const nextStudent = data as StudentRow;
        await savePublicLookupIdentity(nextStudent.id);
        const refreshedStudent: StudentRow = studentForm.citizenId
          ? {
              ...nextStudent,
              metadata: {
                ...nextStudent.metadata,
                public_lookup_enabled: true,
              },
            }
          : nextStudent;
        setStudents((current) => [refreshedStudent, ...current]);
        setSelectedStudentId(refreshedStudent.id);
        await saveGuardianContactFromForm(refreshedStudent.id);
        await writeAuditLog({
          action: 'student.created',
          entityId: refreshedStudent.id,
          entityTable: 'students',
          metadata: {
            classroom_id: refreshedStudent.classroom_id,
            public_lookup_enabled: Boolean(studentForm.citizenId),
            student_code: refreshedStudent.student_code,
          },
          riskLevel: 'low',
        });
        setNotice('เพิ่มนักเรียนสำเร็จ ข้อมูลเชื่อมต่อกับห้องเรียนและระบบความปลอดภัยเรียบร้อย');
      }

      resetStudentForm(targetClassroomId);
    } catch (error) {
      setNotice(error instanceof Error ? getWorkspaceLimitErrorMessage(error.message, effectivePlanCode) : 'บันทึกนักเรียนไม่สำเร็จ');
    }

    setIsSubmitting(false);
  }

  async function createDemoStudentsForCurrentWorkspace() {
    setIsSubmitting(true);
    setNotice(null);

    if (!canWriteRoster) {
      setNotice('บัญชีนี้ไม่ได้รับสิทธิ์เพิ่มรายชื่อนักเรียน');
      setIsSubmitting(false);
      return;
    }

    const remainingStudentSlots = Math.max(workspaceLimits.activeStudents - activeStudents.length, 0);
    if (remainingStudentSlots === 0) {
      setNotice(`ใช้โควตานักเรียน active ครบ ${workspaceLimits.activeStudents} คนตามแพ็กเกจ ${planLabels[effectivePlanCode]} แล้ว`);
      setIsSubmitting(false);
      return;
    }

    const targetClassroomId =
      rosterClassroomFilter !== 'all'
        ? rosterClassroomFilter
        : studentForm.classroomId || classrooms.find((classroom) => classroom.status === 'active')?.id || classrooms[0]?.id || '';

    if (!targetClassroomId) {
      setNotice('กรุณาสร้างห้องเรียนก่อนเพิ่มรายชื่อนักเรียนทดลอง');
      setIsSubmitting(false);
      return;
    }

    const nowSuffix = Date.now().toString().slice(-6);
    const demoRoster = [
      ['เด็กชาย', 'ก้องภพ', 'ใจดี', 'ก้อง'],
      ['เด็กหญิง', 'ณัฐธิดา', 'แสงทอง', 'นัท'],
      ['เด็กชาย', 'ปกรณ์', 'เรียนดี', 'ปอ'],
      ['เด็กหญิง', 'พิชชาพร', 'สุขใจ', 'พิม'],
      ['เด็กชาย', 'ธนวัฒน์', 'กล้าหาญ', 'ต้น'],
      ['เด็กหญิง', 'วรัญญา', 'ทองสุข', 'แอน'],
      ['เด็กชาย', 'ภาคิน', 'มีสุข', 'คิน'],
      ['เด็กหญิง', 'สุพิชชา', 'บ้านโคกสูง', 'ฟ้า'],
      ['เด็กชาย', 'อนุชา', 'รักเรียน', 'นุ'],
      ['เด็กหญิง', 'กมลชนก', 'เพียรดี', 'เมย์'],
    ];

    const rows = demoRoster.slice(0, remainingStudentSlots).map(([prefix, firstName, lastName, nickname], index) => ({
      care_flags: index % 4 === 0 ? { priority: 'watch', tags: ['ทดลองติดตาม'] } : {},
      classroom_id: targetClassroomId,
      first_name: `${prefix}${firstName}`,
      gender: prefix === 'เด็กหญิง' ? 'female' : 'male',
      health_flags: {},
      last_name: lastName,
      metadata: {
        seed_source: 'student_360_demo_button',
      },
      nickname,
      status: 'active',
      student_code: `TEST-${nowSuffix}-${String(index + 1).padStart(2, '0')}`,
      workspace_id: session.workspace?.id || 'demo-workspace',
    }));

    if (!useRealBackend || !supabase || !session.workspace) {
      const nextStudents = rows.map((row, index) => ({
        care_flags: row.care_flags,
        classroom_id: row.classroom_id,
        first_name: row.first_name,
        id: `demo-seed-student-${Date.now()}-${index}`,
        last_name: row.last_name,
        nickname: row.nickname,
        status: 'active' as const,
        student_code: row.student_code,
      }));
      setStudents((current) => [...nextStudents, ...current]);
      setRosterClassroomFilter(targetClassroomId);
      setRosterStatusFilter('active');
      setSelectedStudentId(nextStudents[0]?.id || selectedStudentId);
      setNotice(`เพิ่มนักเรียนทดลอง ${nextStudents.length} คนในโหมดตัวอย่างแล้ว`);
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase
      .from('students')
      .insert(rows)
      .select('id,student_code,first_name,last_name,nickname,status,care_flags,health_flags,gender,classroom_id,birth_date,metadata');

    if (error) {
      setNotice(`เพิ่มข้อมูลทดลองไม่สำเร็จ: ${getWorkspaceLimitErrorMessage(error.message, effectivePlanCode)}`);
      setIsSubmitting(false);
      return;
    }

    const nextStudents = (data || []) as StudentRow[];
    setStudents((current) => [...nextStudents, ...current]);
    setRosterClassroomFilter(targetClassroomId);
    setRosterStatusFilter('active');
    setSelectedStudentId(nextStudents[0]?.id || selectedStudentId);
    await writeAuditLog({
      action: 'student.demo_seeded',
      entityId: session.workspace.id,
      entityTable: 'students',
      metadata: {
        classroom_id: targetClassroomId,
        count: nextStudents.length,
        source: 'student_360',
      },
      riskLevel: 'normal',
    });
    setNotice(`เพิ่มนักเรียนทดลอง ${nextStudents.length} คนแล้ว ตอนนี้สามารถทดลองเช็กชื่อ/คะแนน/เยี่ยมบ้านได้`);
    setIsSubmitting(false);
  }

  async function updateStudentStatus(student: StudentRow, status: StudentStatus) {
    setNotice(null);

    if (!canWriteRoster) {
      setNotice('บัญชีนี้ดูสถานะได้ แต่ไม่ได้รับสิทธิ์เปลี่ยนสถานะนักเรียน');
      return;
    }

    if (status === 'active' && student.status !== 'active' && studentLimitReached) {
      setNotice(`ไม่สามารถนำกลับมาเป็นกำลังเรียนได้ เพราะใช้โควตาครบ ${workspaceLimits.activeStudents} คนแล้ว`);
      return;
    }

    if (!useRealBackend || !supabase || !session.workspace) {
      setStudents((current) => current.map((item) => (item.id === student.id ? { ...item, status } : item)));
      setNotice(`เปลี่ยนสถานะเป็น ${statusLabels[status]} ในโหมดตัวอย่างแล้ว`);
      return;
    }

    const { data, error } = await supabase
      .from('students')
      .update({ status })
      .eq('id', student.id)
      .eq('workspace_id', session.workspace.id)
      .select('id,student_code,first_name,last_name,nickname,status,care_flags,health_flags,gender,classroom_id,birth_date,metadata')
      .single();

    if (error) {
      setNotice(getWorkspaceLimitErrorMessage(error.message, effectivePlanCode));
      return;
    }

    const nextStudent = data as StudentRow;
    setStudents((current) => current.map((item) => (item.id === student.id ? nextStudent : item)));
    await writeAuditLog({
      action: 'student.status_changed',
      entityId: student.id,
      entityTable: 'students',
      metadata: {
        from_status: student.status,
        to_status: status,
      },
      riskLevel: status === 'archived' ? 'normal' : 'low',
    });
    setNotice(`เปลี่ยนสถานะเป็น ${statusLabels[status]} สำเร็จ`);
  }

  async function archiveStudentsWithoutClassroom() {
    if (!canManageWorkspace(session.profile.role)) {
      setNotice('เฉพาะเจ้าของ workspace หรือ Superadmin เท่านั้นที่เก็บนักเรียนเป็นชุดได้');
      return;
    }

    const targetStudents = activeStudentsWithoutClassroom;
    if (targetStudents.length === 0) {
      setNotice('ไม่มีนักเรียนกำลังเรียนที่อยู่ในสถานะ “ยังไม่ผูกห้อง”');
      return;
    }

    const confirmed = window.confirm(
      `เก็บนักเรียนที่ยังไม่ผูกห้อง ${targetStudents.length} คนเป็นประวัติหรือไม่?\n\nรายชื่อจะไม่ถูกนับใน Dashboard แต่ข้อมูลยังอยู่และสามารถกู้คืนได้`,
    );
    if (!confirmed) return;

    setIsSubmitting(true);
    setNotice(null);

    const targetIds = new Set(targetStudents.map((student) => student.id));
    if (!useRealBackend || !supabase || !session.workspace) {
      setStudents((current) =>
        current.map((student) => (targetIds.has(student.id) ? { ...student, status: 'archived' } : student)),
      );
      setRosterStatusFilter('archived');
      setNotice(`เก็บนักเรียนที่ยังไม่ผูกห้อง ${targetStudents.length} คนเป็นประวัติในโหมดตัวอย่างแล้ว`);
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase.rpc('archive_unassigned_students', {
      target_workspace_id: session.workspace.id,
    });

    if (error) {
      setNotice(`เก็บนักเรียนเป็นประวัติไม่สำเร็จ: ${error.message}`);
      setIsSubmitting(false);
      return;
    }

    const result = data as { archived_students?: number } | null;
    const archivedCount = result?.archived_students ?? 0;
    const archivedIds = targetIds;
    setStudents((current) =>
      current.map((student) => (archivedIds.has(student.id) ? { ...student, status: 'archived' } : student)),
    );
    await writeAuditLog({
      action: 'students.unassigned_archived',
      entityId: session.workspace.id,
      entityTable: 'students',
      metadata: {
        archived_count: archivedCount,
        student_ids: [...archivedIds],
      },
      riskLevel: 'normal',
    });
    setRosterStatusFilter('archived');
    setNotice(`เก็บนักเรียนที่ยังไม่ผูกห้อง ${archivedCount} คนเป็นประวัติแล้ว Dashboard จะไม่นับรายชื่อกลุ่มนี้`);
    setIsSubmitting(false);
  }

  async function deleteStudentPermanently(student: StudentRow) {
    const studentName = `${student.first_name} ${student.last_name}`.trim();
    const confirmed = window.confirm(
      `ลบนักเรียน "${studentName}" ถาวรหรือไม่?\n\nข้อมูลของนักเรียนและประวัติที่เกี่ยวข้องทั้งหมดจะถูกลบถาวรออกจากระบบ (มีบันทึก snapshot ในถังขยะกู้คืนได้)`,
    );
    if (!confirmed) return;

    setNotice(null);

    if (!useRealBackend || !supabase || !session.workspace) {
      setStudents((current) => current.filter((item) => item.id !== student.id));
      setSelectedStudentIds((current) => {
        const next = new Set(current);
        next.delete(student.id);
        return next;
      });
      if (selectedStudentId === student.id) {
        const nextStudent = students.find((item) => item.id !== student.id);
        setSelectedStudentId(nextStudent?.id || '');
      }
      setNotice('ลบนักเรียนออกจากโหมดตัวอย่างแล้ว');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await purgeStudentsPermanently({
        workspaceId: session.workspace.id,
        studentIds: [student.id],
        supabase,
        actorProfileId: session.profile.id,
        actorEmail: session.profile.email,
        reason: 'ลบรายชื่อนักเรียนรายบุคคลโดยผู้ใช้',
      });

      if (!result.success) {
        throw new Error(result.error || 'ไม่สามารถลบข้อมูลนักเรียนได้');
      }

      setStudents((current) => current.filter((item) => item.id !== student.id));
      setSelectedStudentIds((current) => {
        const next = new Set(current);
        next.delete(student.id);
        return next;
      });
      if (selectedStudentId === student.id) {
        const nextStudent = students.find((item) => item.id !== student.id);
        setSelectedStudentId(nextStudent?.id || '');
      }
      setNotice(`ลบนักเรียน ${studentName} ถาวรเรียบร้อยแล้ว`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ลบไม่สำเร็จ';
      setNotice(translateDatabaseError(msg));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function deleteSelectedStudentsPermanently() {
    const selectedCount = selectedStudentIds.size;
    if (selectedCount === 0) return;

    const confirmed = window.confirm(
      `ยืนยันลบนักเรียนที่เลือกจำนวน ${selectedCount} คน ถาวรหรือไม่?\n\nการกระทำนี้จะลบรายชื่อและประวัติที่เกี่ยวข้องทั้งหมด (สามารถตรวจสอบหรือกู้คืนได้ที่ศูนย์ความปลอดภัยข้อมูล)`,
    );
    if (!confirmed) return;

    setNotice(null);
    setIsSubmitting(true);

    const idsToDelete = Array.from(selectedStudentIds);

    if (!useRealBackend || !supabase || !session.workspace) {
      setStudents((current) => current.filter((item) => !selectedStudentIds.has(item.id)));
      setSelectedStudentIds(new Set());
      setNotice(`ลบนักเรียน ${selectedCount} คนออกจากโหมดตัวอย่างแล้ว`);
      setIsSubmitting(false);
      return;
    }

    try {
      const result = await purgeStudentsPermanently({
        workspaceId: session.workspace.id,
        studentIds: idsToDelete,
        supabase,
        actorProfileId: session.profile.id,
        actorEmail: session.profile.email,
        reason: `ลบนักเรียนแบบกลุ่ม ${selectedCount} คน`,
      });

      if (!result.success) {
        throw new Error(result.error || 'ไม่สามารถลบข้อมูลนักเรียนกลุ่มนี้ได้');
      }

      setStudents((current) => current.filter((item) => !selectedStudentIds.has(item.id)));
      setSelectedStudentIds(new Set());
      setNotice(`ลบนักเรียนที่เลือก ${result.purgedCount} คน ถาวรเรียบร้อยแล้ว`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ลบไม่สำเร็จ';
      setNotice(translateDatabaseError(msg));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function clearCurrentClassroomStudents() {
    if (rosterClassroomFilter === 'all') return;
    const targetRoom = classrooms.find((c) => c.id === rosterClassroomFilter);
    const roomName = targetRoom?.name || 'ห้องที่เลือก';
    const studentsInRoom = students.filter((s) => s.classroom_id === rosterClassroomFilter);

    if (studentsInRoom.length === 0) {
      setNotice(`ไม่มีนักเรียนใน ${roomName} ให้ล้าง`);
      return;
    }

    const confirmed = window.confirm(
      `คำเตือน: คุณกำลังจะล้างรายชื่อนักเรียนทั้งหมดในห้อง "${roomName}" (${studentsInRoom.length} คน) ถาวร!\n\nเหมาะสำหรับเตรียมนำเข้าไฟล์บัญชีรายชื่อใหม่ให้ถูกต้องทั้งหมด\n\nต้องการดำเนินการต่อหรือไม่?`,
    );
    if (!confirmed) return;

    setNotice(null);
    setIsSubmitting(true);

    const idsToDelete = studentsInRoom.map((s) => s.id);

    if (!useRealBackend || !supabase || !session.workspace) {
      setStudents((current) => current.filter((s) => s.classroom_id !== rosterClassroomFilter));
      setSelectedStudentIds((current) => {
        const next = new Set(current);
        idsToDelete.forEach((id) => next.delete(id));
        return next;
      });
      setNotice(`ล้างรายชื่อนักเรียนใน ${roomName} (${studentsInRoom.length} คน) ในโหมดตัวอย่างแล้ว`);
      setIsSubmitting(false);
      return;
    }

    try {
      const result = await purgeStudentsPermanently({
        workspaceId: session.workspace.id,
        studentIds: idsToDelete,
        supabase,
        actorProfileId: session.profile.id,
        actorEmail: session.profile.email,
        reason: `ล้างรายชื่อนักเรียนทั้งห้อง ${roomName} (${idsToDelete.length} คน) เพื่อนำเข้าใหม่`,
      });

      if (!result.success) {
        throw new Error(result.error || 'ไม่สามารถล้างรายชื่อนักเรียนในห้องได้');
      }

      setStudents((current) => current.filter((s) => s.classroom_id !== rosterClassroomFilter));
      setSelectedStudentIds((current) => {
        const next = new Set(current);
        idsToDelete.forEach((id) => next.delete(id));
        return next;
      });
      setNotice(`ล้างรายชื่อนักเรียนใน ${roomName} เรียบร้อยแล้ว (${result.purgedCount} คน) พร้อมนำเข้ารายชื่อใหม่`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'เกิดข้อผิดพลาด';
      setNotice(translateDatabaseError(msg));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function updateSelectedStudentsStatus(newStatus: StudentStatus) {
    const selectedCount = selectedStudentIds.size;
    if (selectedCount === 0) return;

    setNotice(null);
    setIsSubmitting(true);

    const ids = Array.from(selectedStudentIds);
    if (!useRealBackend || !supabase || !session.workspace) {
      setStudents((current) =>
        current.map((s) => (selectedStudentIds.has(s.id) ? { ...s, status: newStatus } : s)),
      );
      setSelectedStudentIds(new Set());
      setNotice(`เปลี่ยนสถานะนักเรียน ${selectedCount} คน เป็น ${statusLabels[newStatus]} แล้ว`);
      setIsSubmitting(false);
      return;
    }

    try {
      const { error } = await supabase
        .from('students')
        .update({ status: newStatus })
        .in('id', ids)
        .eq('workspace_id', session.workspace.id);

      if (error) throw error;

      setStudents((current) =>
        current.map((s) => (selectedStudentIds.has(s.id) ? { ...s, status: newStatus } : s)),
      );
      setSelectedStudentIds(new Set());
      setNotice(`เปลี่ยนสถานะนักเรียน ${selectedCount} คน เป็น ${statusLabels[newStatus]} เรียบร้อย`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'เกิดข้อผิดพลาด';
      setNotice(`ไม่สามารถเปลี่ยนสถานะได้: ${msg}`);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCareSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setNotice(null);

    if (!selectedStudent) {
      setNotice('กรุณาเลือกนักเรียนก่อนบันทึกเคสดูแล');
      setIsSubmitting(false);
      return;
    }

    const trimmedType = careType.trim();
    const trimmedNote = careNote.trim();
    const trimmedNextAction = careNextAction.trim();
    const openedAt = new Date().toISOString();

    if (!trimmedType || !trimmedNote) {
      setNotice('กรุณากรอกประเภทเคสและบันทึกการติดตาม');
      setIsSubmitting(false);
      return;
    }

    const nextCareFlags = {
      ...selectedStudent.care_flags,
      careLastNote: trimmedNote,
      careLastUpdatedAt: openedAt,
      careNextAction: trimmedNextAction || null,
      carePriority,
      careType: trimmedType,
      urgent: carePriority === 'urgent',
    };

    if (!useRealBackend || !supabase || !session.workspace) {
      const localCareCase: StudentCareCaseRow = {
        case_type: trimmedType,
        closed_at: null,
        id: `demo-care-case-${Date.now()}`,
        next_action: trimmedNextAction || null,
        opened_at: openedAt,
        risk_level: carePriority,
        status: carePriority === 'normal' ? 'monitoring' : 'open',
        student_id: selectedStudent.id,
        summary: trimmedNote,
      };
      setStudents((current) =>
        current.map((student) =>
          student.id === selectedStudent.id ? { ...student, care_flags: nextCareFlags } : student,
        ),
      );
      setCareCases((current) => [localCareCase, ...current]);
      setSelectedCareCaseId(localCareCase.id);
      setCareNote('');
      setCareNextAction('');
      setNotice('บันทึกเคสดูแลในโหมดตัวอย่างแล้ว');
      setIsSubmitting(false);
      return;
    }

    const [
      { data: careCaseData, error: careCaseError },
      { data, error },
    ] = await Promise.all([
      supabase
        .from('student_care_cases')
        .insert({
          assigned_to: session.profile.id,
          case_type: trimmedType,
          metadata: { source: 'student_360_quick_log' },
          next_action: trimmedNextAction || null,
          opened_by: session.profile.id,
          risk_level: carePriority,
          status: carePriority === 'normal' ? 'monitoring' : 'open',
          student_id: selectedStudent.id,
          summary: trimmedNote,
          workspace_id: session.workspace.id,
        })
        .select('id,student_id,case_type,risk_level,status,summary,next_action,opened_at,closed_at')
        .single(),
      supabase
        .from('students')
        .update({ care_flags: nextCareFlags })
        .eq('id', selectedStudent.id)
        .eq('workspace_id', session.workspace.id)
        .select('id,student_code,first_name,last_name,nickname,status,care_flags,health_flags,gender,classroom_id,birth_date,metadata')
        .single(),
    ]);

    if (careCaseError || error) {
      setNotice(careCaseError?.message || error?.message || 'บันทึกเคสดูแลไม่สำเร็จ');
      setIsSubmitting(false);
      return;
    }

    const nextCareCase = careCaseData as StudentCareCaseRow;
    setStudents((current) => current.map((student) => (student.id === selectedStudent.id ? (data as StudentRow) : student)));
    setCareCases((current) => [nextCareCase, ...current]);
    setSelectedCareCaseId(nextCareCase.id);
    await writeAuditLog({
      action: 'student_care_case.created',
      entityId: nextCareCase.id,
      entityTable: 'student_care_cases',
      metadata: {
        risk_level: nextCareCase.risk_level,
        status: nextCareCase.status,
        student_id: selectedStudent.id,
      },
      riskLevel: nextCareCase.risk_level === 'urgent' ? 'high' : 'normal',
    });
    setCareNote('');
    setCareNextAction('');
    setNotice('บันทึกเคสดูแลสำเร็จและอัปเดต care_flags แล้ว');
    setIsSubmitting(false);
  }

  function startEditCareCase(careCase: StudentCareCaseRow) {
    setEditingCareCaseId(careCase.id);
    setCareCaseEditPriority(careCase.risk_level);
    setCareCaseEditType(careCase.case_type);
    setCareCaseEditSummary(careCase.summary);
    setCareCaseEditNextAction(careCase.next_action || '');
  }

  function resetCareCaseEdit() {
    setEditingCareCaseId(null);
    setCareCaseEditPriority('watch');
    setCareCaseEditType('');
    setCareCaseEditSummary('');
    setCareCaseEditNextAction('');
  }

  async function handleCareCaseUpdate(careCase: StudentCareCaseRow) {
    setIsSubmitting(true);
    setNotice(null);

    const trimmedType = careCaseEditType.trim();
    const trimmedSummary = careCaseEditSummary.trim();
    const trimmedNextAction = careCaseEditNextAction.trim();

    if (!trimmedType || !trimmedSummary) {
      setNotice('กรุณากรอกประเภทเคสและรายละเอียดเคสก่อนบันทึก');
      setIsSubmitting(false);
      return;
    }

    const nextCareCase: StudentCareCaseRow = {
      ...careCase,
      case_type: trimmedType,
      next_action: trimmedNextAction || null,
      risk_level: careCaseEditPriority,
      summary: trimmedSummary,
    };

    if (!useRealBackend || !supabase || !session.workspace) {
      setCareCases((current) => current.map((item) => (item.id === careCase.id ? nextCareCase : item)));
      resetCareCaseEdit();
      setNotice('แก้ไขรายละเอียดเคสในโหมดตัวอย่างแล้ว');
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase
      .from('student_care_cases')
      .update({
        case_type: trimmedType,
        next_action: trimmedNextAction || null,
        risk_level: careCaseEditPriority,
        summary: trimmedSummary,
      })
      .eq('id', careCase.id)
      .eq('workspace_id', session.workspace.id)
      .select('id,student_id,case_type,risk_level,status,summary,next_action,opened_at,closed_at')
      .single();

    if (error) {
      setNotice(error.message);
      setIsSubmitting(false);
      return;
    }

    const updatedCareCase = data as StudentCareCaseRow;
    setCareCases((current) => current.map((item) => (item.id === careCase.id ? updatedCareCase : item)));
    await writeAuditLog({
      action: 'student_care_case.updated',
      entityId: careCase.id,
      entityTable: 'student_care_cases',
      metadata: {
        from_risk_level: careCase.risk_level,
        status: careCase.status,
        student_id: careCase.student_id,
        to_risk_level: updatedCareCase.risk_level,
      },
      riskLevel: updatedCareCase.risk_level === 'urgent' ? 'high' : 'normal',
    });
    resetCareCaseEdit();
    setNotice('แก้ไขรายละเอียดเคสสำเร็จ');
    setIsSubmitting(false);
  }

  async function updateCareCaseStatus(careCase: StudentCareCaseRow, status: CareCaseStatus) {
    setIsSubmitting(true);
    setNotice(null);

    const closedAt = status === 'closed' || status === 'archived' ? new Date().toISOString() : null;
    const nextCareCase = {
      ...careCase,
      closed_at: closedAt,
      status,
    };

    if (!useRealBackend || !supabase || !session.workspace) {
      setCareCases((current) => current.map((item) => (item.id === careCase.id ? nextCareCase : item)));
      setNotice(`เปลี่ยนสถานะเคสเป็น ${careCaseStatusLabels[status]} ในโหมดตัวอย่างแล้ว`);
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase
      .from('student_care_cases')
      .update({
        closed_at: closedAt,
        status,
      })
      .eq('id', careCase.id)
      .eq('workspace_id', session.workspace.id)
      .select('id,student_id,case_type,risk_level,status,summary,next_action,opened_at,closed_at')
      .single();

    if (error) {
      setNotice(error.message);
      setIsSubmitting(false);
      return;
    }

    const updatedCareCase = data as StudentCareCaseRow;
    setCareCases((current) => current.map((item) => (item.id === careCase.id ? updatedCareCase : item)));
    await writeAuditLog({
      action: 'student_care_case.status_changed',
      entityId: careCase.id,
      entityTable: 'student_care_cases',
      metadata: {
        from_status: careCase.status,
        student_id: careCase.student_id,
        to_status: status,
      },
      riskLevel: status === 'archived' || status === 'closed' ? 'normal' : 'low',
    });
    setNotice(`เปลี่ยนสถานะเคสเป็น ${careCaseStatusLabels[status]} สำเร็จ`);
    setIsSubmitting(false);
  }

  function updateHomeVisitField<K extends keyof HomeVisitFormState>(key: K, value: HomeVisitFormState[K]) {
    setHomeVisitForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  function handleGoogleMapUrlChange(value: string) {
    const coordinates = extractGoogleMapCoordinates(value);
    setHomeVisitForm((current) => ({
      ...current,
      googleMapUrl: value,
      latitude: coordinates?.latitude || current.latitude,
      longitude: coordinates?.longitude || current.longitude,
    }));
    if (coordinates) {
      setNotice('ดึงพิกัดจากลิงก์ Google Maps แล้ว');
    }
  }

  function useCurrentHomeVisitLocation() {
    if (!navigator.geolocation) {
      setNotice('Browser นี้ยังไม่รองรับการดึงพิกัดอัตโนมัติ กรุณาวางลิงก์ Google Maps หรือกรอกพิกัดเอง');
      return;
    }

    setNotice('กำลังขอพิกัดจากอุปกรณ์...');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = position.coords.latitude.toFixed(6);
        const longitude = position.coords.longitude.toFixed(6);
        setHomeVisitForm((current) => ({
          ...current,
          googleMapUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
          latitude,
          longitude,
          mapPlaceName: current.mapPlaceName || 'ตำแหน่งที่พักอาศัยจากอุปกรณ์',
        }));
        setNotice('ปักหมุดตำแหน่งจากอุปกรณ์เรียบร้อยแล้ว');
      },
      () => {
        setNotice('ไม่สามารถดึงพิกัดได้ กรุณาอนุญาต Location หรือวางลิงก์ Google Maps แทน');
      },
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 10000 },
    );
  }

  useEffect(() => {
    let active = true;
    const workspaceId = session.workspace?.id;
    if (!useRealBackend || !workspaceId) {
      setHomeVisitPreviewUrls({ indoor: null, outdoor: null });
      return;
    }

    void Promise.all([
      homeVisitForm.outdoorPhotoFileId
        ? resolveAppFileUrl(workspaceId, homeVisitForm.outdoorPhotoFileId)
        : Promise.resolve(null),
      homeVisitForm.indoorPhotoFileId
        ? resolveAppFileUrl(workspaceId, homeVisitForm.indoorPhotoFileId)
        : Promise.resolve(null),
    ]).then(([outdoorUrl, indoorUrl]) => {
      if (active) setHomeVisitPreviewUrls({ indoor: indoorUrl, outdoor: outdoorUrl });
    });

    return () => {
      active = false;
    };
  }, [homeVisitForm.indoorPhotoFileId, homeVisitForm.outdoorPhotoFileId, session.workspace?.id, useRealBackend]);

  async function handleUploadStudentAvatar(student: StudentRow, file: File) {
    if (!canWriteRoster) {
      setNotice('บัญชีนี้ดูรายชื่อได้ แต่ไม่ได้รับสิทธิ์เปลี่ยนภาพประจำตัวนักเรียน');
      return;
    }
    if (!useRealBackend || !supabase || !session.workspace) {
      setNotice('โหมดตัวอย่าง: ภาพประจำตัวเด็ก (.webp 512×512) จะอัปโหลดลง Google Drive ของโรงเรียนเมื่อใช้งานจริง');
      return;
    }

    try {
      const workspaceId = session.workspace.id;
      const previousAvatarFileId =
        student.avatar_file_id ||
        (typeof student.metadata?.avatar_file_id === 'string' ? student.metadata.avatar_file_id : null);
      const uploaded = await uploadWorkspaceFile({
        category: 'student_avatar',
        fallbackBucket: 'student-avatars',
        file,
        metadata: {
          purpose: 'student_avatar',
          student_id: student.id,
        },
        optimizePreset: IMAGE_WEBP_PRESETS.student_avatar,
        ownerProfileId: session.profile.id,
        privacyLevel: 'sensitive',
        replaceKey: `student_avatar:${student.id}`,
        storagePath: `${workspaceId}/avatars/${student.id}-${Date.now()}.webp`,
        workspaceId,
      });

      const nextMetadata = {
        ...(student.metadata || {}),
        avatar_file_id: uploaded.fileId,
      };

      let updateRes = await supabase
        .from('students')
        .update({
          avatar_file_id: uploaded.fileId,
          metadata: nextMetadata,
        })
        .eq('id', student.id)
        .eq('workspace_id', workspaceId);

      if (
        updateRes.error &&
        (updateRes.error.code === '42703' || (updateRes.error.message || '').toLowerCase().includes('avatar_file_id'))
      ) {
        updateRes = await supabase
          .from('students')
          .update({ metadata: nextMetadata })
          .eq('id', student.id)
          .eq('workspace_id', workspaceId);
      }

      if (updateRes.error) throw updateRes.error;

      const cleanup = await cleanupReplacedWorkspaceFile({
        category: 'student_avatar',
        keepFileId: uploaded.fileId,
        previousFileId: previousAvatarFileId,
        reason: 'replaced_student_avatar',
        replaceKey: `student_avatar:${student.id}`,
        workspaceId,
      });

      setStudents((current) =>
        current.map((item) =>
          item.id === student.id ? { ...item, avatar_file_id: uploaded.fileId, metadata: nextMetadata } : item,
        ),
      );
      setViewingStudent((current) =>
        current && current.id === student.id
          ? { ...current, avatar_file_id: uploaded.fileId, metadata: nextMetadata }
          : current,
      );

      const destLabel = uploaded.storageProvider === 'google_drive' ? 'Google Drive' : 'พื้นที่สำรอง Supabase';
      const savingText =
        uploaded.savedPercent > 0
          ? ` (แปลง .webp 512×512 ลดขนาด ${uploaded.savedPercent}% เหลือ ${formatFileBytes(uploaded.optimizedBytes)})`
          : ` (${formatFileBytes(uploaded.sizeBytes)})`;
      const cleanedText = cleanup.deletedCount > 0 ? ' · ลบภาพเดิมออกแล้ว' : '';
      setNotice(`✓ อัปเดตภาพประจำตัว "${student.first_name}" ลง ${destLabel} แล้ว${savingText}${cleanedText}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'อัปโหลดภาพประจำตัวไม่สำเร็จ');
    }
  }

  async function uploadHomeVisitPhoto(file: File, photoKind: 'indoor' | 'outdoor') {
    if (!useRealBackend || !supabase || !session.workspace || !selectedStudent) return null;

    const storagePath = getHomeVisitStoragePath(session.workspace.id, selectedStudent.id, photoKind);
    const uploaded = await uploadWorkspaceFile({
      category: 'home_visit',
      fallbackBucket: 'home-visit-photos',
      file,
      metadata: {
        photo_kind: photoKind,
        purpose: 'home_visit_photo',
        student_id: selectedStudent.id,
      },
      optimizePreset: IMAGE_WEBP_PRESETS.photo,
      ownerProfileId: session.profile.id,
      privacyLevel: 'sensitive',
      replaceKey: `home_visit:${selectedStudent.id}:${academicYear}:${photoKind}`,
      storagePath,
      workspaceId: session.workspace.id,
    });

    return uploaded.fileId;
  }

  async function handleHomeVisitSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setNotice(null);

    if (!selectedStudent) {
      setNotice('กรุณาเลือกนักเรียนก่อนบันทึกแบบเยี่ยมบ้าน');
      setIsSubmitting(false);
      return;
    }

    const previousIndoorFileId = homeVisitForm.indoorPhotoFileId || null;
    const previousOutdoorFileId = homeVisitForm.outdoorPhotoFileId || null;
    let uploadedOutdoorFileId: string | null = null;
    let uploadedIndoorFileId: string | null = null;

    let nextHomeVisit: HomeVisitFormState = {
      ...homeVisitForm,
      indoorPhotoLabel: homeVisitIndoorFile?.name || homeVisitForm.indoorPhotoLabel,
      outdoorPhotoLabel: homeVisitOutdoorFile?.name || homeVisitForm.outdoorPhotoLabel,
    };
    if (useRealBackend && supabase && session.workspace) {
      try {
        const [outdoorFileId, indoorFileId] = await Promise.all([
          homeVisitOutdoorFile ? uploadHomeVisitPhoto(homeVisitOutdoorFile, 'outdoor') : Promise.resolve(null),
          homeVisitIndoorFile ? uploadHomeVisitPhoto(homeVisitIndoorFile, 'indoor') : Promise.resolve(null),
        ]);
        uploadedOutdoorFileId = outdoorFileId;
        uploadedIndoorFileId = indoorFileId;
        nextHomeVisit = {
          ...nextHomeVisit,
          indoorPhotoFileId: indoorFileId || nextHomeVisit.indoorPhotoFileId,
          outdoorPhotoFileId: outdoorFileId || nextHomeVisit.outdoorPhotoFileId,
        };
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'อัปโหลดรูปเยี่ยมบ้านไม่สำเร็จ');
        setIsSubmitting(false);
        return;
      }
    } else {
      nextHomeVisit = {
        ...nextHomeVisit,
        indoorPhotoFileId: homeVisitIndoorFile ? `demo-home-visit-indoor-${Date.now()}` : nextHomeVisit.indoorPhotoFileId,
        outdoorPhotoFileId: homeVisitOutdoorFile ? `demo-home-visit-outdoor-${Date.now()}` : nextHomeVisit.outdoorPhotoFileId,
      };
    }

    const completion = getHomeVisitCompletion(nextHomeVisit);
    const nextStatus: HomeVisitStatus = completion >= 90 && nextHomeVisit.consentAccepted ? 'ready' : 'draft';
    nextHomeVisit = {
      ...nextHomeVisit,
      status: nextStatus,
    };
    const nextCareFlags = {
      ...selectedStudent.care_flags,
      homeVisit: nextHomeVisit,
      homeVisitCompletion: completion,
      homeVisitLastUpdatedAt: new Date().toISOString(),
    };
    const householdMemberCount = Number.parseInt(homeVisitForm.householdMembers, 10);
    const householdIncomeMonthly = Number.parseFloat(homeVisitForm.householdIncome);
    const distanceKm = Number.parseFloat(homeVisitForm.distanceKm);
    const nextHomeVisitRow: StudentHomeVisitRow = {
      academic_year: academicYear,
      address_text: nextHomeVisit.address.trim() || null,
      completion_percent: completion,
      consent_accepted: nextHomeVisit.consentAccepted,
      distance_km: Number.isFinite(distanceKm) ? distanceKm : null,
      form_data: nextHomeVisit,
      household_income_monthly: Number.isFinite(householdIncomeMonthly) ? householdIncomeMonthly : null,
      household_member_count: Number.isFinite(householdMemberCount) ? householdMemberCount : null,
      id: selectedHomeVisitRow?.id || `demo-home-visit-${Date.now()}`,
      photo_status: getHomeVisitPhotoStatus(nextHomeVisit),
      status: nextStatus,
      student_id: selectedStudent.id,
      term: '1',
      travel_method: nextHomeVisit.travelMethod.trim() || null,
      visited_at: nextHomeVisit.visitDate || null,
    };

    if (!useRealBackend || !supabase || !session.workspace) {
      setStudents((current) =>
        current.map((student) =>
          student.id === selectedStudent.id ? { ...student, care_flags: nextCareFlags } : student,
        ),
      );
      setHomeVisits((current) => {
        const exists = current.some((homeVisit) => homeVisit.id === nextHomeVisitRow.id);
        return exists
          ? current.map((homeVisit) => (homeVisit.id === nextHomeVisitRow.id ? nextHomeVisitRow : homeVisit))
          : [nextHomeVisitRow, ...current];
      });
      setHomeVisitForm(nextHomeVisit);
      setHomeVisitOutdoorFile(null);
      setHomeVisitIndoorFile(null);
      setNotice(`บันทึกแบบเยี่ยมบ้าน กสศ.01 ในโหมดตัวอย่างแล้ว (${completion}%)`);
      setIsSubmitting(false);
      return;
    }

    const homeVisitPayload = {
      academic_year: academicYear,
      address_text: nextHomeVisitRow.address_text,
      completion_percent: completion,
      consent_accepted: nextHomeVisit.consentAccepted,
      distance_km: nextHomeVisitRow.distance_km,
      form_data: nextHomeVisit,
      form_code: 'gsf_01',
      form_version: '2569-03-06',
      household_income_monthly: nextHomeVisitRow.household_income_monthly,
      household_member_count: nextHomeVisitRow.household_member_count,
      metadata: { source: 'student_360_home_visit_form' },
      photo_status: nextHomeVisitRow.photo_status,
      status: nextStatus,
      student_id: selectedStudent.id,
      term: '1',
      travel_method: nextHomeVisitRow.travel_method,
      visited_at: nextHomeVisitRow.visited_at,
      visited_by: session.profile.id,
      workspace_id: session.workspace.id,
    };
    const homeVisitMutation = selectedHomeVisitRow
      ? supabase
          .from('student_home_visits')
          .update(homeVisitPayload)
          .eq('id', selectedHomeVisitRow.id)
          .eq('workspace_id', session.workspace.id)
          .select('id,student_id,academic_year,term,status,form_data,completion_percent,household_member_count,household_income_monthly,address_text,travel_method,distance_km,photo_status,consent_accepted,visited_at')
          .single()
      : supabase
          .from('student_home_visits')
          .insert(homeVisitPayload)
          .select('id,student_id,academic_year,term,status,form_data,completion_percent,household_member_count,household_income_monthly,address_text,travel_method,distance_km,photo_status,consent_accepted,visited_at')
          .single();

    const [
      { data: homeVisitData, error: homeVisitError },
      { data: studentData, error: studentError },
    ] = await Promise.all([
      homeVisitMutation,
      supabase
        .from('students')
        .update({ care_flags: nextCareFlags })
        .eq('id', selectedStudent.id)
        .eq('workspace_id', session.workspace.id)
        .select('id,student_code,first_name,last_name,nickname,status,care_flags,health_flags,gender,classroom_id,birth_date,metadata')
        .single(),
    ]);

    if (studentError) {
      setNotice(studentError.message);
      setIsSubmitting(false);
      return;
    }

    const cleanupPromises: Array<Promise<unknown>> = [];
    if (uploadedOutdoorFileId) {
      cleanupPromises.push(
        cleanupReplacedWorkspaceFile({
          category: 'home_visit',
          keepFileId: uploadedOutdoorFileId,
          previousFileId: previousOutdoorFileId,
          reason: 'replaced_home_visit_outdoor',
          replaceKey: `home_visit:${selectedStudent.id}:${academicYear}:outdoor`,
          workspaceId: session.workspace.id,
        }),
      );
    }
    if (uploadedIndoorFileId) {
      cleanupPromises.push(
        cleanupReplacedWorkspaceFile({
          category: 'home_visit',
          keepFileId: uploadedIndoorFileId,
          previousFileId: previousIndoorFileId,
          reason: 'replaced_home_visit_indoor',
          replaceKey: `home_visit:${selectedStudent.id}:${academicYear}:indoor`,
          workspaceId: session.workspace.id,
        }),
      );
    }
    if (cleanupPromises.length > 0) {
      void Promise.all(cleanupPromises);
    }

    setStudents((current) =>
      current.map((student) => (student.id === selectedStudent.id ? (studentData as StudentRow) : student)),
    );
    if (!homeVisitError && homeVisitData) {
      setHomeVisits((current) => {
        const nextRow = homeVisitData as StudentHomeVisitRow;
        const exists = current.some((homeVisit) => homeVisit.id === nextRow.id);
        return exists
          ? current.map((homeVisit) => (homeVisit.id === nextRow.id ? nextRow : homeVisit))
          : [nextRow, ...current];
      });
    }
    setHomeVisitForm(nextHomeVisit);
    setHomeVisitOutdoorFile(null);
    setHomeVisitIndoorFile(null);
    if (!homeVisitError && homeVisitData) {
      await writeAuditLog({
        action: 'student_home_visit.saved',
        entityId: (homeVisitData as StudentHomeVisitRow).id,
        entityTable: 'student_home_visits',
        metadata: {
          completion_percent: completion,
          consent_accepted: nextHomeVisit.consentAccepted,
          photo_status: nextHomeVisitRow.photo_status,
          status: nextStatus,
          student_id: selectedStudent.id,
        },
        riskLevel: nextHomeVisit.consentAccepted ? 'normal' : 'high',
      });
    } else {
      await writeAuditLog({
        action: 'student_home_visit.fallback_saved',
        entityId: selectedStudent.id,
        entityTable: 'students',
        metadata: {
          completion_percent: completion,
          reason: homeVisitError?.message || 'student_home_visits_unavailable',
          student_id: selectedStudent.id,
        },
        riskLevel: 'normal',
      });
    }
    setNotice(
      homeVisitError
        ? `บันทึกสำรองใน care_flags แล้ว แต่ยังบันทึกตาราง student_home_visits ไม่ได้: ${homeVisitError.message}`
        : `บันทึกแบบเยี่ยมบ้าน กสศ.01 สำเร็จ (${completion}%)`,
    );
    setIsSubmitting(false);
  }

  function handlePrintHomeVisit() {
    if (!selectedStudent) {
      setNotice('กรุณาเลือกนักเรียนก่อนพิมพ์แบบเยี่ยมบ้าน');
      return;
    }

    const printWindow = window.open('', '_blank', 'noopener,noreferrer,width=900,height=1200');
    if (!printWindow) {
      setNotice('ไม่สามารถเปิดหน้าพิมพ์ได้ กรุณาอนุญาต popup ใน browser');
      return;
    }

    printWindow.document.open();
    printWindow.document.write(
      renderHomeVisitPrintHtml({
        classroom: selectedClassroom,
        completion: getHomeVisitCompletion(homeVisitForm),
        form: homeVisitForm,
        guardian: primaryGuardian,
        schoolName: session.workspace?.schoolName || session.workspace?.name || 'โรงเรียนตัวอย่าง ClassCare',
        student: selectedStudent,
        workspaceId: session.workspace?.id,
      }),
    );
    printWindow.document.close();
    setNotice('เปิดหน้าพิมพ์แบบเยี่ยมบ้าน กสศ.01 แล้ว สามารถเลือก Save as PDF ได้จากหน้าพิมพ์');
  }

  async function handleGuardianSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setNotice(null);

    if (!selectedStudent) {
      setNotice('กรุณาเลือกนักเรียนก่อนเพิ่มผู้ปกครอง');
      setIsSubmitting(false);
      return;
    }

    const trimmedName = guardianName.trim();
    if (!trimmedName) {
      setNotice('กรุณากรอกชื่อผู้ปกครอง');
      setIsSubmitting(false);
      return;
    }

    if (!useRealBackend || !supabase || !session.workspace) {
      const localGuardian: GuardianRow = {
        consent_status: guardianConsent,
        display_name: trimmedName,
        id: `demo-guardian-${Date.now()}`,
        is_primary: selectedGuardians.length === 0,
        phone: guardianPhone.trim() || null,
        relation: guardianRelation.trim() || 'ผู้ปกครอง',
        student_id: selectedStudent.id,
      };
      setGuardians((current) => [...current, localGuardian]);
      setGuardianName('');
      setGuardianPhone('');
      setGuardianConsent('pending');
      setNotice('เพิ่มผู้ปกครองในโหมดตัวอย่างแล้ว');
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase
      .from('student_guardians')
      .insert({
        workspace_id: session.workspace.id,
        student_id: selectedStudent.id,
        relation: guardianRelation.trim() || 'ผู้ปกครอง',
        display_name: trimmedName,
        phone: guardianPhone.trim() || null,
        is_primary: selectedGuardians.length === 0,
        consent_status: guardianConsent,
      })
      .select('id,student_id,relation,display_name,phone,is_primary,consent_status')
      .single();

    if (error) {
      setNotice(error.message);
      setIsSubmitting(false);
      return;
    }

    setGuardians((current) => [...current, data as GuardianRow]);
    setGuardianName('');
    setGuardianPhone('');
    setGuardianConsent('pending');
    setNotice('เพิ่มผู้ปกครองและสถานะ consent สำเร็จ');
    setIsSubmitting(false);
  }

  async function handlePortalInvitationSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setNotice(null);

    if (!selectedStudent) {
      setNotice('กรุณาเลือกนักเรียนก่อนส่งคำเชิญ');
      setIsSubmitting(false);
      return;
    }

    const normalizedEmail = inviteEmail.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setNotice('กรุณากรอกอีเมลสำหรับส่งคำเชิญให้ถูกต้อง');
      setIsSubmitting(false);
      return;
    }

    const relation = inviteRelation.trim() || (inviteRole === 'student' ? 'บัญชีนักเรียน' : 'ผู้ปกครอง');

    if (!useRealBackend || !supabase || !session.workspace) {
      const localInvite: PortalInvitationRow = {
        created_at: new Date().toISOString(),
        id: `demo-portal-invite-${Date.now()}`,
        invite_email: normalizedEmail,
        portal_role: inviteRole,
        relation,
        status: 'invited',
        student_id: selectedStudent.id,
      };
      setPortalInvitations((current) => [localInvite, ...current]);
      setInviteEmail('');
      setInviteRole('student');
      setInviteRelation('บัญชีนักเรียน');
      setNotice('สร้างคำเชิญ Portal ในโหมดตัวอย่างแล้ว');
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase
      .from('portal_invitations')
      .insert({
        workspace_id: session.workspace.id,
        student_id: selectedStudent.id,
        portal_role: inviteRole,
        invite_email: normalizedEmail,
        relation,
        status: 'invited',
        invited_by: session.profile.id,
        expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString(),
      })
      .select('id,student_id,portal_role,invite_email,relation,status,created_at')
      .single();

    if (error) {
      setNotice(error.message);
      setIsSubmitting(false);
      return;
    }

    setPortalInvitations((current) => [data as PortalInvitationRow, ...current]);
    setInviteEmail('');
    setInviteRole('student');
    setInviteRelation('บัญชีนักเรียน');
    setNotice('สร้างคำเชิญ Portal สำเร็จ ขั้นส่งอีเมล/รับสิทธิ์จริงจะต่อผ่าน Edge Function');
    setIsSubmitting(false);
  }

  async function updatePortalInvitationStatus(invite: PortalInvitationRow, status: PortalInviteStatus) {
    setNotice(null);

    if (!useRealBackend || !supabase || !session.workspace) {
      setPortalInvitations((current) => current.map((item) => (item.id === invite.id ? { ...item, status } : item)));
      setNotice(`เปลี่ยนสถานะคำเชิญเป็น ${portalInviteStatusLabels[status]} ในโหมดตัวอย่างแล้ว`);
      return;
    }

    const { data, error } = await supabase
      .from('portal_invitations')
      .update({ status })
      .eq('id', invite.id)
      .eq('workspace_id', session.workspace.id)
      .select('id,student_id,portal_role,invite_email,relation,status,created_at')
      .single();

    if (error) {
      setNotice(error.message);
      return;
    }

    setPortalInvitations((current) => current.map((item) => (item.id === invite.id ? (data as PortalInvitationRow) : item)));
    setNotice(`เปลี่ยนสถานะคำเชิญเป็น ${portalInviteStatusLabels[status]} สำเร็จ`);
  }

  async function handleStudentLinkSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setNotice(null);

    if (!selectedStudent) {
      setNotice('กรุณาเลือกนักเรียนก่อนผูกบัญชี');
      setIsSubmitting(false);
      return;
    }

    const trimmedProfileId = studentProfileId.trim();
    if (!trimmedProfileId) {
      setNotice('กรุณากรอก profile_id ของบัญชีนักเรียน');
      setIsSubmitting(false);
      return;
    }

    if (!useRealBackend || !supabase || !session.workspace) {
      const existingLink = studentLinks.find((link) => link.student_id === selectedStudent.id);
      const nextLink: StudentProfileLinkRow = {
        id: existingLink?.id || `demo-student-link-${Date.now()}`,
        linked_at: existingLink?.linked_at || new Date().toISOString(),
        profile_id: trimmedProfileId,
        status: studentLinkStatus,
        student_id: selectedStudent.id,
      };
      setStudentLinks((current) =>
        existingLink
          ? current.map((link) => (link.id === existingLink.id ? nextLink : link))
          : [...current, nextLink],
      );
      setStudentProfileId('');
      setStudentLinkStatus('active');
      setNotice('ผูกบัญชีนักเรียนในโหมดตัวอย่างแล้ว');
      setIsSubmitting(false);
      return;
    }

    const existingLink = selectedStudentLinks[0];
    const payload = {
      linked_by: session.profile.id,
      profile_id: trimmedProfileId,
      status: studentLinkStatus,
      student_id: selectedStudent.id,
      workspace_id: session.workspace.id,
    };

    const { data, error } = existingLink
      ? await supabase
          .from('student_profile_links')
          .update(payload)
          .eq('id', existingLink.id)
          .eq('workspace_id', session.workspace.id)
          .select('id,student_id,profile_id,status,linked_at')
          .single()
      : await supabase
          .from('student_profile_links')
          .insert(payload)
          .select('id,student_id,profile_id,status,linked_at')
          .single();

    if (error) {
      setNotice(error.message);
      setIsSubmitting(false);
      return;
    }

    const nextLink = data as StudentProfileLinkRow;
    setStudentLinks((current) =>
      existingLink
        ? current.map((link) => (link.id === existingLink.id ? nextLink : link))
        : [nextLink, ...current],
    );
    setStudentProfileId('');
    setStudentLinkStatus('active');
    setNotice('ผูกบัญชีนักเรียนสำเร็จ Student Portal จะอ่านผ่าน student_profile_links และ RLS');
    setIsSubmitting(false);
  }

  async function updateStudentLinkStatus(link: StudentProfileLinkRow, status: StudentLinkStatus) {
    setNotice(null);

    if (!useRealBackend || !supabase || !session.workspace) {
      setStudentLinks((current) => current.map((item) => (item.id === link.id ? { ...item, status } : item)));
      setNotice(`เปลี่ยนสถานะบัญชีนักเรียนเป็น ${studentLinkStatusLabels[status]} ในโหมดตัวอย่างแล้ว`);
      return;
    }

    const { data, error } = await supabase
      .from('student_profile_links')
      .update({ status })
      .eq('id', link.id)
      .eq('workspace_id', session.workspace.id)
      .select('id,student_id,profile_id,status,linked_at')
      .single();

    if (error) {
      setNotice(error.message);
      return;
    }

    setStudentLinks((current) => current.map((item) => (item.id === link.id ? (data as StudentProfileLinkRow) : item)));
    setNotice(`เปลี่ยนสถานะบัญชีนักเรียนเป็น ${studentLinkStatusLabels[status]} สำเร็จ`);
  }

  return (
    <main className="app-page">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="nexus-kicker">
            <Users size={18} aria-hidden="true" />
            Student 360
          </div>
          <h1 className="app-page-title">
            {activeStudentTask.title}
          </h1>
          <p className="mt-2 text-sm font-bold leading-6 text-slate-600">
            {session.workspace?.schoolName || 'Demo Workspace'} {activeClassroomForStats ? `| ${activeClassroomForStats.name}` : (session.workspace?.classroomName ? `| ${session.workspace?.classroomName}` : '')} | {activeStudentTask.description}
          </p>
        </div>

        {/* 4 Demographics & Quality Modern KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full xl:w-auto xl:min-w-[500px]">
          {/* 1. Classroom Students & Gender Breakdown */}
          <div className="rounded-2xl border border-sky-200/80 bg-gradient-to-br from-white via-sky-50/40 to-sky-100/30 p-3.5 shadow-2xs">
            <div className="flex items-center justify-between text-sky-800">
              <span className="text-xs font-black">
                {rosterClassroomFilter !== 'all' ? 'ในห้องที่เลือก' : 'ทั้งหมด'}
              </span>
              <div className="grid h-7 w-7 place-items-center rounded-xl bg-sky-100 text-sky-700">
                <Users size={15} />
              </div>
            </div>
            <p className="mt-1.5 text-2xl font-black text-slate-950">
              {classroomStats.total} <span className="text-xs font-bold text-slate-500">คน</span>
            </p>
            <p className="mt-1 text-[11px] font-bold text-sky-700">
              ชาย {classroomStats.maleCount} · หญิง {classroomStats.femaleCount}
            </p>
          </div>

          {/* 2. Complete Info */}
          <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-white via-emerald-50/40 to-emerald-100/30 p-3.5 shadow-2xs">
            <div className="flex items-center justify-between text-emerald-800">
              <span className="text-xs font-black">ข้อมูลสมบูรณ์</span>
              <div className="grid h-7 w-7 place-items-center rounded-xl bg-emerald-100 text-emerald-700">
                <CheckCircle2 size={15} />
              </div>
            </div>
            <p className="mt-1.5 text-2xl font-black text-emerald-950">
              {classroomStats.completePercent}<span className="text-xs font-bold text-emerald-700">%</span>
            </p>
            <p className="mt-1 text-[11px] font-bold text-emerald-700">
              ครบ {classroomStats.completeCount} จาก {classroomStats.total} คน
            </p>
          </div>

          {/* 3. Incomplete / Needs Docs */}
          <Link
            to="/app/dashboard?view=students&studentView=quality"
            className="group rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white via-amber-50/40 to-amber-100/30 p-3.5 shadow-2xs transition hover:border-amber-300 hover:shadow-xs active:scale-[0.98]"
            title="คลิกเพื่อตรวจคุณภาพข้อมูลนักเรียน"
          >
            <div className="flex items-center justify-between text-amber-800">
              <span className="text-xs font-black">รอเอกสาร/ไม่ครบ</span>
              <div className="grid h-7 w-7 place-items-center rounded-xl bg-amber-100 text-amber-700 transition group-hover:scale-110">
                <AlertTriangle size={15} />
              </div>
            </div>
            <p className="mt-1.5 text-2xl font-black text-amber-950">
              {classroomStats.incompleteCount} <span className="text-xs font-bold text-amber-700">คน</span>
            </p>
            <p className="mt-1 text-[11px] font-bold text-amber-800 group-hover:underline">
              ตรวจจุดบกพร่อง &rarr;
            </p>
          </Link>

          {/* 4. Special Care / Health */}
          <Link
            to="/app/dashboard?view=students&studentView=care"
            className="group rounded-2xl border border-rose-200/80 bg-gradient-to-br from-white via-rose-50/40 to-rose-100/30 p-3.5 shadow-2xs transition hover:border-rose-300 hover:shadow-xs active:scale-[0.98]"
            title="คลิกเพื่อดูนักเรียนที่ต้องดูแลเป็นพิเศษหรือมีโรคประจำตัว"
          >
            <div className="flex items-center justify-between text-rose-800">
              <span className="text-xs font-black">ดูแล & สุขภาพ</span>
              <div className="grid h-7 w-7 place-items-center rounded-xl bg-rose-100 text-rose-700 transition group-hover:scale-110">
                <HeartPulse size={15} />
              </div>
            </div>
            <p className="mt-1.5 text-2xl font-black text-rose-950">
              {classroomStats.specialCareCount} <span className="text-xs font-bold text-rose-700">คน</span>
            </p>
            <p className="mt-1 text-[11px] font-bold text-rose-800 group-hover:underline">
              ดูเคสดูแล &rarr;
            </p>
          </Link>
        </div>
      </div>

      {notice ? (
        <div aria-live="polite" className="mt-4 rounded-2xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm font-bold text-cyan-950">
          {notice}
        </div>
      ) : null}

      {/* Quick Action Toolbar & Compact Plan Quota */}
      <section className="mt-3.5 rounded-2xl border border-slate-200/90 bg-white/95 p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900/90" aria-label="เครื่องมือด่วนและโควตา">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Quick Actions for Teachers */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleFocusAddStudent}
              disabled={studentLimitReached || !canWriteRoster}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#2F7D5B] px-3.5 text-xs font-black text-white shadow-sm hover:bg-[#27684c] active:scale-95 disabled:opacity-50 transition-all"
            >
              <UserPlus size={15} />
              <span>เพิ่มนักเรียนใหม่</span>
            </button>

            {canManageWorkspace(session.profile.role) ? (
              <button
                type="button"
                onClick={() => setIsClassroomModalOpen(true)}
                disabled={classroomLimitReached}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 text-xs font-black text-slate-700 shadow-2xs hover:bg-slate-50 transition-all dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 disabled:opacity-50"
              >
                <School size={15} className="text-[#2F7D5B]" />
                <span>เพิ่มห้องเรียน</span>
              </button>
            ) : null}

            <Link
              to="/app/dashboard?view=import-export"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 text-xs font-black text-slate-700 shadow-2xs hover:bg-slate-50 transition-all dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <FileSpreadsheet size={15} className="text-emerald-600" />
              <span>นำเข้า / ส่งออก Excel</span>
            </Link>

            <Link
              to="/app/dashboard?view=reports&reportView=roster"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 text-xs font-black text-slate-700 shadow-2xs hover:bg-slate-50 transition-all dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Printer size={15} className="text-sky-600" />
              <span>พิมพ์ใบรายชื่อ A4</span>
            </Link>

            <Link
              to="/app/dashboard?view=students&studentView=quality"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 text-xs font-black text-amber-900 shadow-2xs hover:bg-amber-100 transition-all"
            >
              <Sparkles size={15} className="text-amber-600" />
              <span>ตรวจคุณภาพข้อมูล</span>
            </Link>
          </div>

          {/* Compact VIP Plan Quota Badge */}
          <div className="flex items-center gap-3 self-end sm:self-auto rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="text-right">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">{planLabels[effectivePlanCode]}</span>
              <p className="text-xs font-black text-slate-900 dark:text-white">
                นักเรียน {activeStudents.length} / {workspaceLimits.activeStudents} คน
              </p>
            </div>
            <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200 sm:w-28 dark:bg-slate-700">
              <div
                className={`h-full rounded-full transition-all ${studentLimitReached ? 'bg-rose-500' : 'bg-emerald-500'}`}
                style={{ width: `${Math.min((activeStudents.length / Math.max(workspaceLimits.activeStudents, 1)) * 100, 100)}%` }}
              />
            </div>
          </div>
        </div>

        {studentLimitReached ? (
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-rose-700">
            <AlertTriangle size={13} className="shrink-0" aria-hidden="true" />
            โควตานักเรียนเต็ม: จัดเก็บนักเรียนที่ย้ายออก/จบการศึกษาแล้วเป็นประวัติ หรืออัปเกรดแพ็กเกจก่อนเพิ่มรายชื่อใหม่
          </p>
        ) : null}
        {!canWriteRoster ? (
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
            <Info size={13} className="shrink-0" aria-hidden="true" />
            โหมดอ่านอย่างเดียว: เจ้าของ Workspace ยังไม่ได้เปิดสิทธิ์เพิ่มและแก้ไขรายชื่อนักเรียนให้บัญชีนี้
          </p>
        ) : null}
      </section>

      <nav
        aria-label="เมนูย่อย Student 360"
        className="mt-5 flex w-full max-w-full min-w-0 gap-2 overflow-x-auto rounded-3xl border border-amber-200/70 bg-white/80 p-2 shadow-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:hidden"
      >
        {studentTaskLinks.map((item) => (
          <Link
            className={`inline-flex h-10 shrink-0 whitespace-nowrap items-center justify-center rounded-2xl px-4 text-xs font-black ring-1 transition hover:-translate-y-0.5 ${
              activeStudentView === item.value
                ? 'bg-slate-950 text-white ring-slate-950'
                : 'text-slate-600 ring-slate-200 hover:bg-slate-950 hover:text-white hover:ring-slate-950'
            }`}
            key={item.value}
            to={`/app/dashboard?view=students&studentView=${item.value}`}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      {!['roster', 'quality'].includes(activeStudentView) ? (
        <section className="mt-5 rounded-[28px] border border-amber-200/70 bg-white/90 p-4 shadow-sm sm:p-5">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,460px)] lg:items-center">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-xs font-black text-amber-800 ring-1 ring-amber-100">
                <UserRound size={15} aria-hidden="true" />
                {activeStudentView === 'home-visit' ? (
                  <>
                    ห้องที่ปรึกษา
                    {homeroomScope.homeroomClassrooms[0] && (
                      <span className="rounded-full bg-amber-200/60 px-2 py-0.5 text-[10px] font-black text-amber-900">
                        {homeroomScope.homeroomClassrooms.map((c) => c.name).join(', ')}
                      </span>
                    )}
                  </>
                ) : 'เลือกนักเรียน'}
              </div>
              <div className="mt-3 flex items-center gap-3">
                {selectedStudent ? (
                  <StudentAvatar
                    avatarFileId={getStudentAvatarFileId(selectedStudent)}
                    firstName={selectedStudent.first_name}
                    lastName={selectedStudent.last_name}
                    size="md"
                    workspaceId={session.workspace?.id}
                  />
                ) : null}
                <div className="min-w-0">
                  <h2 className="truncate text-2xl font-black text-slate-950">
                    {selectedStudent ? `${selectedStudent.first_name} ${selectedStudent.last_name}` : 'ยังไม่ได้เลือกนักเรียน'}
                  </h2>
                  <p className="mt-1 text-sm font-bold leading-6 text-slate-500">
                    {selectedStudent
                      ? `${selectedStudent.student_code || 'ไม่มีรหัส'} | ${selectedClassroom?.name || 'ยังไม่ระบุห้อง'} | ${statusLabels[selectedStudent.status]}`
                      : 'เลือกนักเรียนจากช่องด้านขวาเพื่อทำงานในหน้านี้'}
                  </p>
                </div>
              </div>
            </div>

            <label className="grid gap-2 text-sm font-black text-slate-700">
              {activeStudentView === 'home-visit'
                ? `เลือกนักเรียนในห้องที่ปรึกษา (${homeroomStudents.length} คน)`
                : 'เปลี่ยนนักเรียนในหน้านี้'}
              <select
                className="nexus-field h-12 w-full px-3"
                disabled={(activeStudentView === 'home-visit' ? homeroomStudents : studentSwitcherOptions).length === 0}
                onChange={(event) => setSelectedStudentId(event.target.value)}
                value={selectedStudent?.id || ''}
              >
                {(activeStudentView === 'home-visit' ? homeroomStudents : studentSwitcherOptions).length === 0 ? <option value="">ยังไม่มีรายชื่อนักเรียน</option> : null}
                {(activeStudentView === 'home-visit' ? homeroomStudents : studentSwitcherOptions).map((student) => {
                  const classroom = classrooms.find((item) => item.id === student.classroom_id);

                  return (
                    <option key={student.id} value={student.id}>
                      {student.student_code ? `${student.student_code} - ` : ''}
                      {student.first_name} {student.last_name}
                      {classroom ? ` | ${classroom.name}` : ' | ยังไม่ผูกห้อง'}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
        </section>
      ) : null}

      {activeStudentView === 'quality' ? (
        <section className="mt-5 grid gap-5">
          <div className="nexus-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="nexus-kicker">
                  <AlertTriangle size={18} aria-hidden="true" />
                  Data Quality Center
                </div>
                <h2 className="mt-4 text-2xl font-black text-slate-950">ตรวจว่าทำไมรายชื่อนักเรียนไม่โผล่</h2>
                <p className="mt-2 max-w-3xl text-sm font-bold leading-6 text-slate-600">
                  ใช้หน้านี้หลัง import ทุกครั้ง เพื่อตรวจข้อมูลซ้ำ นักเรียนไม่มีห้อง ชื่อ/รหัสว่าง และสถานะที่ถูกซ่อนจากตัวกรองปกติ
                </p>
              </div>
              <div className={`rounded-3xl px-5 py-4 text-center ring-1 ${
                qualityIssueCount === 0
                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-100'
                  : 'bg-amber-50 text-amber-800 ring-amber-100'
              }`}>
                <p className="text-3xl font-black">{qualityIssueCount}</p>
                <p className="text-xs font-black">จุดที่ควรตรวจ</p>
              </div>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
              {[
                { label: 'ไม่มีห้อง', value: studentsWithoutClassroom.length, tone: 'amber' },
                { label: 'อยู่ผิดห้อง', value: wrongRoomStudents.length, tone: 'rose' },
                { label: 'ชื่อ/รหัสว่าง', value: studentsWithBlankIdentity.length, tone: 'rose' },
                { label: 'ซ้ำ', value: duplicateStudentGroups.reduce((sum, item) => sum + item.group.length, 0), tone: 'cyan' },
                { label: 'ถูกซ่อนด้วยสถานะ', value: archivedOrInactiveStudents.length, tone: 'slate' },
              ].map((item) => (
                <div className={`rounded-[24px] border p-4 shadow-sm ${item.label === 'อยู่ผิดห้อง' && item.value > 0 ? 'border-rose-300 bg-rose-50/80 ring-1 ring-rose-200' : 'border-slate-200 bg-white/88'}`} key={item.label}>
                  <p className={`text-3xl font-black ${item.label === 'อยู่ผิดห้อง' && item.value > 0 ? 'text-rose-700' : 'text-slate-950'}`}>{item.value}</p>
                  <p className="mt-1 text-xs font-black text-slate-500">{item.label}</p>
                </div>
              ))}
            </div>

            {wrongRoomStudents.length > 0 ? (
              <div className="mt-5 rounded-[24px] border border-rose-300 bg-rose-50/90 p-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 shrink-0 text-rose-700" size={20} aria-hidden="true" />
                    <div>
                      <h3 className="text-base font-black text-rose-950">
                        ตรวจพบนักเรียนอยู่ผิดห้องเรียน {wrongRoomStudents.length} คน
                      </h3>
                      <p className="mt-1 text-xs font-bold leading-5 text-rose-800">
                        เกิดจากข้อมูลถูกนำเข้าห้องผิด (เช่น นำเข้า ป.6 ไปอยู่ห้อง ป.5) สามารถกดปุ่มด้านขวาเพื่อจัดระเบียบย้าย ป.4 (16 คน), ป.5 (20 คน), ป.6 (16 คน) เข้าห้องที่ถูกต้องตามระเบียน รร.บ้านโคกสูง ทันที
                      </p>
                    </div>
                  </div>
                  <button
                    className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 px-5 text-xs font-black text-white shadow-md shadow-rose-600/20 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50"
                    disabled={isRealigning || isSubmitting}
                    onClick={() => void handleAutoRealignStudents()}
                    type="button"
                  >
                    <RefreshCw size={15} className={isRealigning ? 'animate-spin' : ''} aria-hidden="true" />
                    <span>{isRealigning ? 'กำลังจัดระเบียบ...' : 'จัดระเบียบห้องนักเรียนอัตโนมัติ'}</span>
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mt-5 grid gap-4">
              <div className="rounded-[24px] border border-amber-200 bg-amber-50/70 p-4">
                <h3 className="text-lg font-black text-amber-950">เช็กลำดับนี้เมื่อ import แล้วรายชื่อไม่ขึ้น</h3>
                <div className="mt-3 grid gap-2 text-sm font-bold leading-6 text-amber-900">
                  {[
                    'เปิดตัวกรองเป็นทุกห้องเรียนและทุกสถานะก่อน',
                    'ดูว่ารายชื่อถูก import เข้าห้องผิด หรือไม่มี classroom_id หรือไม่',
                    'ตรวจว่ามี workspace ซ้ำและ import เข้า workspace คนละอันหรือไม่',
                    'ถ้านำเข้าผิดไฟล์ ให้ไปหน้า นำเข้า/สำรอง แล้วใช้จัดการข้อมูลนำเข้าหรือลบรายชื่อที่ผิด',
                  ].map((item) => (
                    <div className="flex gap-2" key={item}>
                      <CheckCircle2 className="mt-0.5 shrink-0" size={16} aria-hidden="true" />
                      <p>{item}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    className="inline-flex h-10 items-center justify-center rounded-2xl border border-amber-200 bg-white px-4 text-xs font-black text-amber-800 shadow-sm transition hover:-translate-y-0.5"
                    onClick={() => {
                      setQuery('');
                      setRosterClassroomFilter('all');
                      setRosterStatusFilter('all');
                    }}
                    type="button"
                  >
                    ล้างตัวกรองรายชื่อ
                  </button>
                  <Link
                    className="blue-action inline-flex h-10 items-center justify-center rounded-2xl px-4 text-xs font-black"
                    to="/app/dashboard?view=import-export"
                  >
                    ไปหน้า Import / Backup
                  </Link>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <QualityList
                  allowArchive={canWriteRoster}
                  allowDelete={canManageWorkspace(session.profile.role)}
                  classrooms={classrooms}
                  emptyLabel="ไม่พบนักเรียนที่ไม่มีห้อง"
                  onArchive={(student) => void updateStudentStatus(student, 'archived')}
                  onDelete={(student) => void deleteStudentPermanently(student)}
                  onSelect={setSelectedStudentId}
                  students={studentsWithoutClassroom}
                  title="นักเรียนไม่มีห้องหรือห้องถูกลบ"
                />
                <QualityList
                  allowArchive={canWriteRoster}
                  allowDelete={canManageWorkspace(session.profile.role)}
                  classrooms={classrooms}
                  emptyLabel="ไม่พบข้อมูลชื่อ/รหัสว่าง"
                  onArchive={(student) => void updateStudentStatus(student, 'archived')}
                  onDelete={(student) => void deleteStudentPermanently(student)}
                  onSelect={setSelectedStudentId}
                  students={studentsWithBlankIdentity}
                  title="ชื่อ รหัส หรือข้อมูลหลักว่าง"
                />
              </div>
            </div>
          </div>

          <aside className="grid gap-5">
            <div className="nexus-card p-4 sm:p-5">
              <div className="nexus-kicker">
                <Users size={18} aria-hidden="true" />
                รายชื่อซ้ำ
              </div>
              <h2 className="mt-4 text-2xl font-black text-slate-950">{duplicateStudentGroups.length} กลุ่มซ้ำ</h2>
              <div className="mt-4 grid gap-3">
                {duplicateStudentGroups.map((item) => (
                  <div className="rounded-[24px] border border-cyan-100 bg-cyan-50/55 p-3" key={item.key}>
                    <p className="text-xs font-black text-cyan-700">{item.group.length} รายการในกลุ่มนี้</p>
                    <div className="mt-2 grid gap-2">
                      {item.group.map((student) => {
                        const classroom = classrooms.find((classroomItem) => classroomItem.id === student.classroom_id);

                        return (
                          <div className="rounded-2xl bg-white/90 p-3 ring-1 ring-cyan-100" key={student.id}>
                            <button
                              className="text-left text-sm font-black text-slate-950"
                              onClick={() => setSelectedStudentId(student.id)}
                              type="button"
                            >
                              {student.student_code || 'ไม่มีรหัส'} | {student.first_name} {student.last_name}
                            </button>
                            <p className="mt-1 text-xs font-bold text-slate-500">{classroom?.name || 'ยังไม่ผูกห้อง'} | {statusLabels[student.status]}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {duplicateStudentGroups.length === 0 ? (
                  <div className="nexus-muted-box p-4 text-sm font-bold text-slate-600">ไม่พบรายชื่อนักเรียนซ้ำ</div>
                ) : null}
              </div>
            </div>

            <QualityList
              allowArchive={canWriteRoster}
              allowDelete={canManageWorkspace(session.profile.role)}
              classrooms={classrooms}
              emptyLabel="ไม่มีนักเรียนที่ถูกซ่อนด้วยสถานะ"
              onArchive={(student) => void updateStudentStatus(student, 'active')}
              onDelete={(student) => void deleteStudentPermanently(student)}
              onSelect={setSelectedStudentId}
              students={archivedOrInactiveStudents}
              title="นักเรียนที่ไม่แสดงในตัวกรองกำลังเรียน"
            />
          </aside>
        </section>
      ) : null}

      {activeStudentView === 'roster' ? (
      <section id="student-roster" className="mt-5 scroll-mt-24 grid gap-5">
        <div className="nexus-card p-4 sm:p-5">
          <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
            <div className="grid flex-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[minmax(200px,1fr)_180px_160px] items-center">
              <label className="relative block min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} aria-hidden="true" />
                <input
                  className="nexus-field h-11 w-full pl-10 pr-3"
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="ค้นหาชื่อ รหัส ห้องเรียน สถานะ"
                  value={query}
                />
              </label>

              <select
                className="nexus-field h-11 px-3"
                onChange={(event) => setRosterClassroomFilter(event.target.value)}
                value={rosterClassroomFilter}
              >
                <option value="all">ทุกห้องเรียน</option>
                {classrooms.map((classroom) => (
                  <option key={classroom.id} value={classroom.id}>
                    {classroom.name} {classroom.academic_year ? `(${classroom.academic_year})` : ''}
                  </option>
                ))}
                <option value="">ยังไม่ผูกห้อง</option>
              </select>

              <select
                className="nexus-field h-11 px-3"
                onChange={(event) => setRosterStatusFilter(event.target.value as StudentStatus | 'all')}
                value={rosterStatusFilter}
              >
                <option value="active">กำลังเรียน</option>
                <option value="all">ทุกสถานะ</option>
                <option value="archived">เก็บถาวร</option>
                <option value="inactive">พักใช้งาน</option>
                <option value="graduated">จบการศึกษา / ศิษย์เก่า</option>
                <option value="transferred">ย้ายสถานศึกษา</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <div className="nexus-pill inline-flex h-11 items-center justify-center gap-2 px-3 text-xs font-black text-slate-600 shrink-0">
                <ShieldCheck size={16} className="text-teal-600" aria-hidden="true" />
                แสดง {filteredStudents.length}/{students.length}
              </div>

              {/* Manage Mode Toggle Button */}
              <button
                type="button"
                onClick={() => {
                  setIsManageMode((prev) => {
                    const next = !prev;
                    if (!next) setSelectedStudentIds(new Set());
                    return next;
                  });
                }}
                className={`inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-2xl px-3.5 text-xs font-black transition-all shadow-2xs ${
                  isManageMode
                    ? 'border border-amber-400 bg-amber-500 text-white hover:bg-amber-600 ring-2 ring-amber-300/40 shadow-sm'
                    : 'border border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
                title={isManageMode ? 'คลิกเพื่อปิดโหมดจัดการ (ซ่อนปุ่มแก้ไข/ลบ เพื่อความปลอดภัย)' : 'คลิกเพื่อเปิดโหมดจัดการ (แสดงปุ่มแก้ไข จัดเก็บ หรือลบรายชื่อ)'}
              >
                {isManageMode ? (
                  <>
                    <Unlock size={15} className="text-white" />
                    <span>โหมดจัดการ: เปิดอยู่</span>
                  </>
                ) : (
                  <>
                    <Lock size={15} className="text-slate-500" />
                    <span>โหมดจัดการ: ปิด</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {isManageMode ? (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-300 bg-amber-50/95 px-3.5 py-2 text-xs font-bold text-amber-900 shadow-2xs animate-fadeIn">
              <div className="flex items-center gap-2">
                <AlertTriangle size={15} className="text-amber-700 shrink-0" />
                <span>กำลังเปิด <strong>โหมดจัดการ</strong>: แสดงเครื่องมือแก้ไข จัดเก็บ และลบรายชื่อ (โปรดระมัดระวังการลบข้อมูล)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsManageMode(false);
                  setSelectedStudentIds(new Set());
                }}
                className="ml-2 shrink-0 rounded-lg bg-amber-200/80 px-2.5 py-1 text-xs font-black text-amber-950 hover:bg-amber-300 transition"
              >
                ปิดโหมดจัดการ
              </button>
            </div>
          ) : null}

          {rosterClassroomFilter && rosterClassroomFilter !== 'all' && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-850">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                กรองเฉพาะห้อง: <strong className="text-slate-900 dark:text-slate-100">{classrooms.find((c) => c.id === rosterClassroomFilter)?.name || 'ห้องที่เลือก'}</strong> ({filteredStudents.length} คน)
              </span>
              {canManageWorkspace(session.profile.role) && filteredStudents.length > 0 && (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void clearCurrentClassroomStudents()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-black text-rose-700 hover:bg-rose-100 transition disabled:opacity-50"
                  title="ลบรายชื่อนักเรียนในห้องนี้ทั้งหมดเพื่อเตรียมนำเข้าใหม่"
                >
                  <Trash2 size={13} />
                  ล้างรายชื่อในห้องนี้ทั้งหมดเพื่อนำเข้าใหม่
                </button>
              )}
            </div>
          )}

          {wrongRoomStudents.length > 0 ? (
            <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-rose-300 bg-rose-50/90 p-4 sm:flex-row sm:items-center sm:justify-between shadow-sm">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 shrink-0 text-rose-700" size={18} aria-hidden="true" />
                <div>
                  <p className="text-sm font-black text-rose-950">
                    ตรวจพบนักเรียนอยู่ผิดห้องเรียน {wrongRoomStudents.length} คน (เช่น รหัส ป.6 แต่อยู่ในห้อง ป.5)
                  </p>
                  <p className="mt-1 text-xs font-bold leading-5 text-rose-800">
                    สามารถกดปุ่มจัดระเบียบเพื่อย้ายนักเรียน ป.4 (16 คน), ป.5 (20 คน), ป.6 (16 คน) เข้าห้องที่ถูกต้องได้ทันที
                  </p>
                </div>
              </div>
              <button
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 px-4 text-xs font-black text-white shadow transition hover:bg-rose-700 disabled:opacity-50"
                disabled={isRealigning || isSubmitting}
                onClick={() => void handleAutoRealignStudents()}
                type="button"
              >
                <RefreshCw size={14} className={isRealigning ? 'animate-spin' : ''} aria-hidden="true" />
                <span>{isRealigning ? 'กำลังจัดระเบียบ...' : 'จัดระเบียบห้องนักเรียน'}</span>
              </button>
            </div>
          ) : null}

          {activeStudentsWithoutClassroom.length > 0 ? (
            <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 shrink-0 text-amber-700" size={18} aria-hidden="true" />
                <div>
                  <p className="text-sm font-black text-amber-900">
                    นักเรียนยังไม่ผูกห้อง {activeStudentsWithoutClassroom.length} คน
                  </p>
                  <p className="mt-1 text-xs font-bold leading-5 text-amber-800">
                    รายชื่อกลุ่มนี้ยังเป็น “กำลังเรียน” จึงยังถูกนับใน Dashboard สามารถจัดเข้าห้องใหม่หรือเก็บเป็นประวัติได้
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <button
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-amber-200 bg-white px-3 text-xs font-black text-amber-800 transition hover:bg-amber-100"
                  onClick={() => {
                    setRosterClassroomFilter('');
                    setRosterStatusFilter('active');
                  }}
                  type="button"
                >
                  ดูรายชื่อ
                </button>
                {canManageWorkspace(session.profile.role) ? (
                  <button
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-amber-700 px-3 text-xs font-black text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={isSubmitting}
                    onClick={() => void archiveStudentsWithoutClassroom()}
                    type="button"
                  >
                    <Archive size={15} aria-hidden="true" />
                    เก็บถาวรทั้งหมด
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {isManageMode && selectedStudentIds.size > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-300 bg-sky-50/95 p-3.5 shadow-sm dark:border-sky-800 dark:bg-sky-950/60">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-sky-600 text-xs font-black text-white shadow-sm">
                  {selectedStudentIds.size}
                </span>
                <span className="text-xs font-black text-slate-800 dark:text-slate-200">
                  เลือกแล้ว {selectedStudentIds.size} คน (จาก {filteredStudents.length} คนในรายการ)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmitting || (!canManageWorkspace(session.profile.role) && !canWriteRoster)}
                  onClick={() => void deleteSelectedStudentsPermanently()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-black text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50"
                  title="ลบรายชื่อนักเรียนที่เลือกทั้งหมดถาวร"
                >
                  <Trash2 size={14} />
                  ลบถาวรที่เลือก ({selectedStudentIds.size})
                </button>
                <button
                  type="button"
                  disabled={isSubmitting || !canWriteRoster}
                  onClick={() => void updateSelectedStudentsStatus('archived')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-black text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  title="เปลี่ยนสถานะนักเรียนที่เลือกเป็นเก็บถาวร"
                >
                  <Archive size={14} />
                  เก็บถาวร
                </button>
                <button
                  type="button"
                  disabled={isSubmitting || !canWriteRoster}
                  onClick={() => void updateSelectedStudentsStatus('active')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-black text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  title="เปลี่ยนสถานะนักเรียนที่เลือกเป็นกำลังเรียน"
                >
                  <CheckCircle2 size={14} />
                  เปิดใช้งาน
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStudentIds(new Set())}
                  className="rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  ยกเลิกเลือก
                </button>
              </div>
            </div>
          )}

          {/* Mobile Card List (หน้าจอสมาร์ตโฟน: แสดงแบบการ์ด อ่านง่าย สัมผัสง่าย ไม่ล้นจอ) */}
          <div className="mt-4 grid gap-3 sm:hidden">
            {filteredStudents.map((student) => {
              const classroom = classrooms.find((item) => item.id === student.classroom_id);
              const isSelected = selectedStudent?.id === student.id;
              const gender = getStudentGender(student);

              return (
                <div
                  key={student.id}
                  className={`rounded-2xl border p-3.5 transition-all shadow-sm ${
                    isSelected
                      ? 'border-sky-300 bg-sky-50/90 ring-2 ring-sky-200'
                      : 'border-slate-200/80 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      {isManageMode && (
                        <input
                          type="checkbox"
                          checked={selectedStudentIds.has(student.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelectedStudentIds((current) => {
                              const next = new Set(current);
                              if (checked) {
                                next.add(student.id);
                              } else {
                                next.delete(student.id);
                              }
                              return next;
                            });
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                          aria-label={`เลือก ${student.first_name} ${student.last_name}`}
                        />
                      )}
                      <span className="inline-flex items-center rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-black text-slate-700">
                        รหัส: {student.student_code || '-'}
                      </span>
                    </div>
                    <span className="rounded-full bg-cyan-50 px-2.5 py-0.5 text-[11px] font-black text-cyan-700 ring-1 ring-cyan-100">
                      {statusLabels[student.status]}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setViewingStudent(student)}
                      className="flex items-center gap-3 text-left flex-1"
                    >
                      {getStudentAvatarFileId(student) ? (
                        <StudentAvatar
                          avatarFileId={getStudentAvatarFileId(student)}
                          firstName={student.first_name}
                          lastName={student.last_name}
                          size="sm"
                          workspaceId={session.workspace?.id}
                        />
                      ) : (
                        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full shadow-2xs border ${
                          gender === 'female'
                            ? 'bg-rose-50 text-rose-700 border-rose-200/80 ring-2 ring-rose-100/60'
                            : gender === 'male'
                            ? 'bg-sky-50 text-sky-700 border-sky-200/80 ring-2 ring-sky-100/60'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                        }`}>
                          <span className="text-xl select-none leading-none" role="img" aria-label={gender === 'female' ? 'นักเรียนหญิง' : gender === 'male' ? 'นักเรียนชาย' : 'นักเรียน'}>
                            {gender === 'female' ? '👧' : gender === 'male' ? '👦' : '🧑'}
                          </span>
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h4 className="text-base font-black text-slate-900 leading-tight">
                            {student.first_name} {student.last_name}
                          </h4>
                          {student.nickname ? (
                            <span className="rounded-md bg-amber-50 px-1.5 py-0.2 text-[10.5px] font-black text-amber-800 border border-amber-200/60">
                              ({student.nickname})
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                          <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.2 text-[10px] font-black border ${
                            gender === 'female'
                              ? 'bg-rose-50/80 text-rose-700 border-rose-200/70'
                              : gender === 'male'
                              ? 'bg-sky-50/80 text-sky-700 border-sky-200/70'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}>
                            {gender === 'female' ? '👧 หญิง' : gender === 'male' ? '👦 ชาย' : '🧑 ไม่ระบุ'}
                          </span>
                          {classroom?.name ? <span>· ห้อง {classroom.name}</span> : null}
                        </div>
                      </div>
                    </button>
                    {classroom?.name && (
                      <span className="rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-700 shrink-0 border border-slate-200/60">
                        {classroom.name}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-black text-amber-700 ring-1 ring-amber-100">
                      {getCareLabel(student.care_flags)}
                    </span>

                    {isManageMode ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                          disabled={!canWriteRoster}
                          onClick={() => startEditStudent(student)}
                          type="button"
                          title="แก้ไขนักเรียน"
                          aria-label="แก้ไขข้อมูลนักเรียน"
                        >
                          <Edit3 size={15} aria-hidden="true" />
                        </button>
                        <button
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-rose-100 bg-white text-rose-600 shadow-sm active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                          disabled={!canWriteRoster}
                          onClick={() => updateStudentStatus(student, student.status === 'archived' ? 'active' : 'archived')}
                          type="button"
                          title={student.status === 'archived' ? 'นำกลับมาใช้งาน' : 'เก็บถาวร'}
                          aria-label="เปลี่ยนสถานะเก็บถาวร"
                        >
                          <Archive size={15} aria-hidden="true" />
                        </button>
                        <button
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 shadow-sm active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                          disabled={!canManageWorkspace(session.profile.role) && !canWriteRoster}
                          onClick={() => void deleteStudentPermanently(student)}
                          type="button"
                          title="ลบถาวรเมื่อ import ซ้ำหรือผิด"
                          aria-label="ลบถาวร"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setViewingStudent(student)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-black text-slate-700 shadow-2xs hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 transition"
                      >
                        <Eye size={13} className="text-emerald-600" />
                        <span>ดูข้อมูล</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table View (หน้าจอแท็บเล็ต/คอมพิวเตอร์) */}
          <div className="mt-4 hidden sm:block overflow-x-auto rounded-2xl border border-slate-200/80 shadow-2xs">
            <table className="min-w-full divide-y divide-slate-200/80 text-left bg-white">
              <thead className="bg-slate-50/90 text-xs font-black uppercase text-slate-500">
                <tr>
                  {isManageMode && (
                    <th className="px-3.5 py-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={
                          filteredStudents.length > 0 &&
                          filteredStudents.every((s) => selectedStudentIds.has(s.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedStudentIds((current) => {
                              const next = new Set(current);
                              filteredStudents.forEach((s) => next.add(s.id));
                              return next;
                            });
                          } else {
                            setSelectedStudentIds((current) => {
                              const next = new Set(current);
                              filteredStudents.forEach((s) => next.delete(s.id));
                              return next;
                            });
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        aria-label="เลือกทั้งหมดในหน้านี้"
                      />
                    </th>
                  )}
                  <th className="px-3.5 py-3">รหัส</th>
                  <th className="px-3.5 py-3">ชื่อ-นามสกุล / ข้อมูลนักเรียน</th>
                  <th className="px-3.5 py-3">ห้องเรียน</th>
                  <th className="px-3.5 py-3">สถานะดูแล</th>
                  <th className="px-3.5 py-3">สถานะ</th>
                  <th className="px-3.5 py-3 text-right">{isManageMode ? 'จัดการ' : 'ข้อมูล'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredStudents.map((student) => {
                  const classroom = classrooms.find((item) => item.id === student.classroom_id);
                  const isSelected = selectedStudent?.id === student.id;
                  const gender = getStudentGender(student);

                  return (
                    <tr
                      className={`group cursor-pointer transition-all duration-150 ${
                        isSelected
                          ? 'bg-sky-50/90 shadow-2xs'
                          : 'hover:bg-slate-50/80'
                      }`}
                      key={student.id}
                      onClick={() => setViewingStudent(student)}
                    >
                      {isManageMode && (
                        <td className="px-3.5 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedStudentIds.has(student.id)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSelectedStudentIds((current) => {
                                const next = new Set(current);
                                if (checked) {
                                  next.add(student.id);
                                } else {
                                  next.delete(student.id);
                                }
                                return next;
                              });
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                            aria-label={`เลือก ${student.first_name} ${student.last_name}`}
                          />
                        </td>
                      )}
                      <td className="whitespace-nowrap px-3.5 py-3">
                        <span className="inline-flex items-center rounded-lg bg-slate-100/90 px-2 py-0.5 font-mono text-xs font-black text-slate-700 border border-slate-200/60 shadow-2xs">
                          {student.student_code || '-'}
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex items-center gap-3 text-left group-hover:translate-x-0.5 transition-transform">
                          {getStudentAvatarFileId(student) ? (
                            <StudentAvatar
                              avatarFileId={getStudentAvatarFileId(student)}
                              firstName={student.first_name}
                              lastName={student.last_name}
                              size="sm"
                              workspaceId={session.workspace?.id}
                            />
                          ) : (
                            <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full shadow-2xs border ${
                              gender === 'female'
                                ? 'bg-rose-50 text-rose-700 border-rose-200/80 ring-2 ring-rose-100/60'
                                : gender === 'male'
                                ? 'bg-sky-50 text-sky-700 border-sky-200/80 ring-2 ring-sky-100/60'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                            }`}>
                              <span className="text-xl select-none leading-none" role="img" aria-label={gender === 'female' ? 'นักเรียนหญิง' : gender === 'male' ? 'นักเรียนชาย' : 'นักเรียน'}>
                                {gender === 'female' ? '👧' : gender === 'male' ? '👦' : '🧑'}
                              </span>
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-black text-slate-900 group-hover:text-emerald-800 transition">
                                {student.first_name} {student.last_name}
                              </span>
                              {student.nickname ? (
                                <span className="rounded-md bg-amber-50 px-1.5 py-0.2 text-[10.5px] font-black text-amber-800 border border-amber-200/60">
                                  ({student.nickname})
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                              <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.2 text-[10px] font-black border ${
                                gender === 'female'
                                  ? 'bg-rose-50/80 text-rose-700 border-rose-200/70'
                                  : gender === 'male'
                                  ? 'bg-sky-50/80 text-sky-700 border-sky-200/70'
                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}>
                                {gender === 'female' ? '👧 หญิง' : gender === 'male' ? '👦 ชาย' : '🧑 ไม่ระบุ'}
                              </span>
                              <span>· รหัส {student.student_code || '-'}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3">
                        {classroom?.name ? (
                          <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-700 border border-slate-200/60">
                            {classroom.name}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400 font-bold">-</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black border shadow-2xs ${
                          getCareLabel(student.care_flags) === 'ปกติ'
                            ? 'bg-emerald-50/80 text-emerald-700 border-emerald-200/80'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {getCareLabel(student.care_flags)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-black border shadow-2xs ${
                          student.status === 'active'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200/80'
                            : student.status === 'archived'
                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {student.status === 'active' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />}
                          {statusLabels[student.status]}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        {isManageMode ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              className="grid h-8 w-8 place-items-center rounded-xl border border-slate-200/80 bg-white text-slate-600 shadow-2xs transition hover:bg-slate-50 hover:text-slate-900 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                              disabled={!canWriteRoster}
                              onClick={() => startEditStudent(student)}
                              type="button"
                              title="แก้ไขข้อมูลนักเรียน"
                            >
                              <Edit3 size={14} aria-hidden="true" />
                            </button>
                            <button
                              className="grid h-8 w-8 place-items-center rounded-xl border border-slate-200/80 bg-white text-slate-600 shadow-2xs transition hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                              disabled={!canWriteRoster}
                              onClick={() => updateStudentStatus(student, student.status === 'archived' ? 'active' : 'archived')}
                              type="button"
                              title={student.status === 'archived' ? 'นำกลับมาใช้งาน' : 'เก็บประวัติ/พักสถานะ'}
                            >
                              <Archive size={14} aria-hidden="true" />
                            </button>
                            <button
                              className="grid h-8 w-8 place-items-center rounded-xl border border-rose-200/80 bg-rose-50/80 text-rose-600 shadow-2xs transition hover:bg-rose-100 hover:text-rose-800 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                              disabled={!canManageWorkspace(session.profile.role) && !canWriteRoster}
                              onClick={() => void deleteStudentPermanently(student)}
                              type="button"
                              title="ลบถาวรเมื่อ import ซ้ำหรือผิด"
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setViewingStudent(student)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs font-black text-slate-700 shadow-2xs hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 transition"
                          >
                            <Eye size={13} className="text-emerald-600" />
                            <span>ดูข้อมูล</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!isLoading && filteredStudents.length === 0 ? (
            <div className="nexus-muted-box mt-4 p-4 text-sm font-bold text-slate-600">
              <p>
                {students.length === 0
                  ? 'workspace นี้ยังไม่มีนักเรียนในฐานข้อมูล จึงยังทดลองเช็กชื่อ/คะแนน/เยี่ยมบ้านไม่ได้'
                  : 'ยังไม่พบนักเรียนตามตัวกรองนี้ ลองเปลี่ยนเป็น “ทุกห้องเรียน” และ “ทุกสถานะ” เพื่อตรวจว่ารายชื่อถูกนำเข้าไปอยู่ห้อง/สถานะอื่นหรือไม่'}
              </p>
              {students.length === 0 && isDevelopmentDemo ? (
                <button
                  className="blue-action mt-3 inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
                  disabled={isSubmitting || classrooms.length === 0 || studentLimitReached}
                  onClick={() => void createDemoStudentsForCurrentWorkspace()}
                  type="button"
                >
                  <UserPlus size={17} aria-hidden="true" />
                  เพิ่มนักเรียนทดลอง 10 คน (dev only)
                </button>
              ) : (
                <button
                  className="mt-3 inline-flex min-h-11 items-center justify-center rounded-2xl border border-amber-200 bg-white px-4 text-sm font-black text-amber-700 shadow-sm transition hover:-translate-y-0.5 hover:bg-amber-50"
                  onClick={() => {
                    setQuery('');
                    setRosterClassroomFilter('all');
                    setRosterStatusFilter('all');
                  }}
                  type="button"
                >
                  ล้างตัวกรองและแสดงนักเรียนทั้งหมด
                </button>
              )}
            </div>
          ) : null}
        </div>

      </section>
      ) : null}

      {activeStudentView === 'home-visit' ? (
      <section id="student-home-visit" className="mt-5 scroll-mt-24 grid gap-5">
        <div className="nexus-card overflow-hidden p-0">
          <div className="bg-slate-950 p-5 text-white">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full bg-cyan-300/15 px-3 py-1 text-xs font-black text-cyan-100 ring-1 ring-cyan-200/20">
                  <Home size={14} aria-hidden="true" />
                  กสศ.01 / Home Visit
                </div>
                <h2 className="mt-3 text-2xl font-black">แบบเยี่ยมบ้านตามฟอร์ม กสศ.</h2>
                <p className="mt-2 text-sm font-bold leading-6 text-slate-300">
                  เก็บข้อมูลครัวเรือน สภาพที่อยู่อาศัย การเดินทาง รูปถ่าย และการรับรองข้อมูลของนักเรียนที่เลือก
                </p>
              </div>
              <span className="rounded-3xl bg-white px-4 py-3 text-right text-slate-950">
                <span className="block text-2xl font-black">{homeVisitCompletion}%</span>
                <span className="block text-[11px] font-black uppercase tracking-[0.14em] text-slate-500">Complete</span>
              </span>
            </div>
          </div>
          <div className="grid gap-3 p-4 sm:p-5">
            {[
              { label: 'สถานะเอกสาร', value: homeVisitStatusLabels[selectedHomeVisit.status], tone: 'bg-sky-50 text-sky-700 ring-sky-100' },
              { label: 'สมาชิกครัวเรือน', value: selectedHomeVisit.householdMembers ? `${selectedHomeVisit.householdMembers} คน` : 'ยังไม่ระบุ', tone: 'bg-cyan-50 text-cyan-700 ring-cyan-100' },
              { label: 'รายได้ครัวเรือน', value: selectedHomeVisit.householdIncome ? `${selectedHomeVisit.householdIncome} บาท/เดือน` : 'ยังไม่ระบุ', tone: 'bg-emerald-50 text-emerald-700 ring-emerald-100' },
              { label: 'การเดินทาง', value: selectedHomeVisit.travelMethod || 'ยังไม่ระบุ', tone: 'bg-amber-50 text-amber-700 ring-amber-100' },
            ].map((item) => (
              <div className={`rounded-3xl px-4 py-3 ring-1 ${item.tone}`} key={item.label}>
                <p className="text-xs font-black uppercase tracking-[0.14em] opacity-70">{item.label}</p>
                <p className="mt-1 text-sm font-black">{item.value}</p>
              </div>
            ))}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-3xl bg-white/85 p-4 ring-1 ring-slate-100">
                <div className="flex items-center gap-2 text-sm font-black text-slate-950">
                  <MapPin size={16} aria-hidden="true" />
                  ที่พักอาศัยปัจจุบัน
                </div>
                <p className="mt-2 text-sm font-bold leading-6 text-slate-600">
                  {selectedHomeVisit.address || 'ยังไม่มีที่อยู่เยี่ยมบ้าน'}
                </p>
                <a
                  className="mt-3 inline-flex min-h-9 items-center justify-center gap-2 rounded-2xl bg-slate-950 px-3 text-xs font-black text-white transition hover:-translate-y-0.5"
                  href={getGoogleMapsHref(selectedHomeVisit)}
                  rel="noreferrer"
                  target="_blank"
                >
                  {selectedHomeVisit.googleMapUrl || (selectedHomeVisit.latitude && selectedHomeVisit.longitude)
                    ? 'เปิดหมุด Google Map'
                    : 'ค้นหาจากที่อยู่'}
                  <MapPin size={14} aria-hidden="true" />
                </a>
              </div>
              <div className="rounded-3xl bg-white/85 p-4 ring-1 ring-slate-100">
                <div className="flex items-center gap-2 text-sm font-black text-slate-950">
                  <Camera size={16} aria-hidden="true" />
                  รูปถ่ายประกอบ
                </div>
                <p className="mt-2 text-sm font-bold leading-6 text-slate-600">
                  {selectedHomeVisit.housePhotoNote || 'เตรียมช่องแนบภาพภายนอก/ภายในที่พักอาศัย'}
                </p>
              </div>
            </div>
          </div>
        </div>

        <form className="nexus-card p-4 sm:p-6 xl:p-8" data-testid="home-visit-form" onSubmit={handleHomeVisitSubmit}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-black text-cyan-700">Home Visit Form</p>
              <h2 className="mt-1 text-xl font-black text-slate-950">
                {selectedStudent ? `แบบเยี่ยมบ้านของ ${selectedStudent.first_name}` : 'เลือกนักเรียนก่อนบันทึก'}
              </h2>
            </div>
            <Home className="text-cyan-600" size={26} aria-hidden="true" />
          </div>

          <div className="mt-4 grid gap-4">
            <section className="home-visit-section border-amber-200/70">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-amber-700">01 Student & Guardian</p>
                  <h3 className="mt-1 text-lg font-black text-slate-950">ข้อมูลนักเรียนและผู้ปกครอง</h3>
                </div>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-amber-700 ring-1 ring-amber-100">นร.01</span>
              </div>

              <div className="home-visit-grid mt-4">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  วันที่เยี่ยมบ้าน
                  <ThaiDatePicker className="h-11 px-3" onValueChange={(value) => updateHomeVisitField('visitDate', value)} value={homeVisitForm.visitDate} />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ผู้ปกครอง
                  <input
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('guardianName', event.target.value)}
                    value={homeVisitForm.guardianName}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ความสัมพันธ์
                  <input
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('relationship', event.target.value)}
                    value={homeVisitForm.relationship}
                  />
                </label>
              </div>

              <div className="home-visit-grid mt-3">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  เบอร์ติดต่อ
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="tel"
                    onChange={(event) => updateHomeVisitField('guardianPhone', event.target.value)}
                    placeholder="08x-xxx-xxxx"
                    value={homeVisitForm.guardianPhone}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  การศึกษาสูงสุด
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('guardianEducation', event.target.value)}
                    value={homeVisitForm.guardianEducation}
                  >
                    <option>ไม่ได้ศึกษา</option>
                    <option>ประถมศึกษา</option>
                    <option>มัธยมศึกษาตอนต้น</option>
                    <option>มัธยมศึกษาตอนปลาย/ปวช.</option>
                    <option>ปวส./อนุปริญญา</option>
                    <option>ปริญญาตรีขึ้นไป</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  อาชีพ
                  <input
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('guardianOccupation', event.target.value)}
                    placeholder="เช่น เกษตรกร รับจ้าง ค้าขาย"
                    value={homeVisitForm.guardianOccupation}
                  />
                </label>
              </div>

              <div className="home-visit-grid mt-3">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  สถานภาพครอบครัว
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('familyStatus', event.target.value)}
                    value={homeVisitForm.familyStatus}
                  >
                    <option>พ่อแม่อยู่ด้วยกัน</option>
                    <option>พ่อแม่แยกกันอยู่</option>
                    <option>พ่อแม่หย่าร้าง</option>
                    <option>พ่อเสียชีวิต/สาบสูญ</option>
                    <option>แม่เสียชีวิต/สาบสูญ</option>
                    <option>เสียชีวิตทั้งคู่/สาบสูญ</option>
                    <option>พ่อ/แม่ทอดทิ้ง</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  นักเรียนอาศัยอยู่กับ
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('livingWith', event.target.value)}
                    value={homeVisitForm.livingWith}
                  >
                    <option>พ่อ/แม่</option>
                    <option>ญาติ</option>
                    <option>อยู่ลำพัง</option>
                    <option>ผู้อุปการะ/นายจ้าง</option>
                    <option>ครัวเรือนสถาบัน</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  เลขบัตรผู้ปกครอง
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="numeric"
                    onChange={(event) => updateHomeVisitField('guardianCitizenId', event.target.value)}
                    placeholder="13 หลัก หรือเว้นว่าง"
                    value={homeVisitForm.guardianCitizenId}
                  />
                </label>
              </div>
            </section>

            <section className="home-visit-section border-cyan-200/70">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700">02 Household</p>
                  <h3 className="mt-1 text-lg font-black text-slate-950">สมาชิกครัวเรือนและรายได้</h3>
                </div>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-cyan-700 ring-1 ring-cyan-100">รวมทั้งบ้าน</span>
              </div>

              <div className="home-visit-grid mt-4">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  สมาชิกครัวเรือน
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="numeric"
                    onChange={(event) => updateHomeVisitField('householdMembers', event.target.value)}
                    placeholder="รวมตัวนักเรียน"
                    value={homeVisitForm.householdMembers}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  รายได้รวม/เดือน
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="decimal"
                    onChange={(event) => updateHomeVisitField('householdIncome', event.target.value)}
                    placeholder="บาท"
                    value={homeVisitForm.householdIncome}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  เงินมาโรงเรียน/วัน
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="decimal"
                    onChange={(event) => updateHomeVisitField('dailyAllowance', event.target.value)}
                    placeholder="บาท"
                    value={homeVisitForm.dailyAllowance}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  สวัสดิการแห่งรัฐ
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('welfareSupport', event.target.value)}
                    value={homeVisitForm.welfareSupport}
                  >
                    <option>ไม่ได้รับสวัสดิการแห่งรัฐ</option>
                    <option>ได้สวัสดิการแห่งรัฐ</option>
                    <option>ไม่ทราบ/รอตรวจสอบ</option>
                  </select>
                </label>
              </div>

              <label className="mt-3 grid gap-2 text-sm font-black text-slate-700">
                ภาระพึ่งพิง / หมายเหตุครัวเรือน
                <input
                  className="nexus-field h-11 px-3"
                  onChange={(event) => updateHomeVisitField('dependencyNotes', event.target.value)}
                  placeholder="เช่น ผู้สูงอายุ ผู้พิการ ว่างงาน เลี้ยงเดี่ยว"
                  value={homeVisitForm.dependencyNotes}
                />
              </label>
            </section>

            <section className="home-visit-section border-slate-200">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">03 House & Map</p>
                  <h3 className="mt-1 text-lg font-black text-slate-950">ที่พักอาศัยและปักหมุด Google Map</h3>
                </div>
                <MapPin className="text-cyan-600" size={24} aria-hidden="true" />
              </div>

              <div className="home-visit-grid-wide mt-4">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ที่อยู่ปัจจุบัน
                  <input
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('address', event.target.value)}
                    placeholder="บ้านเลขที่ หมู่ ซอย ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์"
                    value={homeVisitForm.address}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  การอยู่อาศัย
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('housingType', event.target.value)}
                    value={homeVisitForm.housingType}
                  >
                    <option>อยู่บ้านตนเอง/เจ้าของบ้าน</option>
                    <option>อยู่บ้านเช่า</option>
                    <option>อยู่กับผู้อื่น/อยู่ฟรี</option>
                    <option>หอพัก</option>
                    <option>ครัวเรือนสถาบัน</option>
                  </select>
                </label>
              </div>

              <div className="mt-4 rounded-[24px] border border-sky-200 bg-sky-50/65 p-3 sm:p-4">
                <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
                  <label className="grid min-w-0 flex-1 gap-2 text-sm font-black text-slate-700">
                    ลิงก์ Google Maps / หมุดบ้าน
                    <input
                      className="nexus-field h-12 w-full px-3"
                      onChange={(event) => handleGoogleMapUrlChange(event.target.value)}
                      placeholder="วางลิงก์ Google Maps หลังเลือกหมุด เช่น https://maps.app.goo.gl/..."
                      value={homeVisitForm.googleMapUrl}
                    />
                  </label>
                  <a
                    className="sky-action inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black"
                    href={getGoogleMapsHref(homeVisitForm, 'pin')}
                    rel="noreferrer"
                    target="_blank"
                  >
                    เปิด Google Maps เพื่อปักหมุด
                    <MapPin size={17} aria-hidden="true" />
                  </a>
                </div>
                <p className="mt-3 text-xs font-bold leading-5 text-sky-800">
                  วิธีใช้: กดเปิด Google Maps เพื่อค้นหาหรือเลือกตำแหน่งบ้าน จากนั้นคัดลอกลิงก์มาใส่ช่องนี้ ระบบจะดึงพิกัดจากลิงก์ให้เมื่อพบ lat/lng
                </p>
              </div>

              <div className="home-visit-grid mt-3">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ชื่อหมุด / จุดสังเกต
                  <input
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('mapPlaceName', event.target.value)}
                    placeholder="เช่น บ้านนักเรียน หลังวัด"
                    value={homeVisitForm.mapPlaceName}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  Latitude
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="decimal"
                    onChange={(event) => updateHomeVisitField('latitude', event.target.value)}
                    placeholder="เช่น 14.970000"
                    value={homeVisitForm.latitude}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  Longitude
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="decimal"
                    onChange={(event) => updateHomeVisitField('longitude', event.target.value)}
                    placeholder="เช่น 104.070000"
                    value={homeVisitForm.longitude}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ค่าเช่า/เดือน
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="decimal"
                    onChange={(event) => updateHomeVisitField('rentPerMonth', event.target.value)}
                    placeholder="บาท"
                    value={homeVisitForm.rentPerMonth}
                  />
                </label>
              </div>

              <div className="home-visit-grid-wide mt-3">
                <button
                  className="sky-action inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black"
                  onClick={useCurrentHomeVisitLocation}
                  type="button"
                >
                  ใช้พิกัดจากอุปกรณ์
                  <MapPin size={17} aria-hidden="true" />
                </button>
                <a
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-white px-4 text-sm font-black text-slate-800 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:bg-slate-950 hover:text-white"
                  href={getGoogleMapsHref(homeVisitForm)}
                  rel="noreferrer"
                  target="_blank"
                >
                  เปิดหมุดที่บันทึกไว้
                  <MapPin size={17} aria-hidden="true" />
                </a>
              </div>
            </section>

            <section className="home-visit-section border-emerald-200/70">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700">04 Living Condition</p>
                <h3 className="mt-1 text-lg font-black text-slate-950">สภาพที่อยู่อาศัยและทรัพย์สิน</h3>
              </div>

              <div className="home-visit-grid mt-4">
                {[
                  { key: 'floorMaterial', label: 'พื้นบ้าน', options: ['กระเบื้อง/เซรามิค', 'ปาเก้/ไม้ขัดเงา', 'ซีเมนต์เปลือย', 'ไม้กระดาน', 'ไวนิล/กระเบื้องยาง', 'ไม้ไผ่', 'ดิน/ทราย', 'อื่น ๆ'] },
                  { key: 'wallMaterial', label: 'ฝาบ้าน', options: ['ฉาบซีเมนต์', 'อิฐ/ก้อนปูน/อิฐบล็อค', 'สังกะสี', 'ไม้กระดาน', 'ไม้อัด', 'สมาร์ทบอร์ด/ไฟเบอร์', 'ไม้ไผ่/เศษไม้', 'ดิน', 'ไวนิล', 'อื่น ๆ'] },
                  { key: 'roofMaterial', label: 'หลังคา', options: ['โลหะ', 'กระเบื้อง/เซรามิค', 'ไม้กระดาน', 'ใบไม้/วัสดุธรรมชาติ', 'ไวนิล/กระดาษ/แผ่นพลาสติก', 'อื่น ๆ'] },
                ].map((field) => (
                  <label className="grid gap-2 text-sm font-black text-slate-700" key={field.key}>
                    {field.label}
                    <select
                      className="nexus-field h-11 px-3"
                      onChange={(event) => updateHomeVisitField(field.key as keyof HomeVisitFormState, event.target.value)}
                      value={String(homeVisitForm[field.key as keyof HomeVisitFormState])}
                    >
                      {field.options.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>

              <div className="home-visit-grid mt-3">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ห้องส้วม
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('toilet', event.target.value)}
                    value={homeVisitForm.toilet}
                  >
                    <option>มี</option>
                    <option>ไม่มี</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  แหล่งน้ำดื่ม
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('drinkingWater', event.target.value)}
                    value={homeVisitForm.drinkingWater}
                  >
                    <option>น้ำดื่มบรรจุขวด/ตู้หยอดน้ำ</option>
                    <option>น้ำประปา</option>
                    <option>น้ำบ่อ/น้ำบาดาล</option>
                    <option>น้ำฝน/น้ำประปาภูเขา/ลำธาร</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  แหล่งไฟฟ้า
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('electricity', event.target.value)}
                    value={homeVisitForm.electricity}
                  >
                    <option>ไม่มีไฟฟ้า</option>
                    <option>เครื่องปั่นไฟ/โซลาเซลล์</option>
                    <option>ไฟต่อพ่วง/แบตเตอรี่</option>
                    <option>ไฟบ้านหรือมิเตอร์</option>
                  </select>
                </label>
              </div>

              <div className="home-visit-grid mt-3">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ที่ดินเกษตร
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('farmingLand', event.target.value)}
                    value={homeVisitForm.farmingLand}
                  >
                    <option>ไม่ทำเกษตร</option>
                    <option>ทำเกษตร มีที่ดินน้อยกว่า 1 ไร่</option>
                    <option>ทำเกษตร มีที่ดิน 1 ถึง 5 ไร่</option>
                    <option>ทำเกษตร มีที่ดินมากกว่า 5 ไร่</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ยานพาหนะที่ใช้งานได้
                  <input
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('vehicles', event.target.value)}
                    placeholder="เช่น ไม่มี, รถมอเตอร์ไซค์, รถปิกอัพ"
                    value={homeVisitForm.vehicles}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ของใช้ในครัวเรือน
                  <input
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('appliances', event.target.value)}
                    placeholder="เช่น ตู้เย็น ทีวี เครื่องซักผ้า"
                    value={homeVisitForm.appliances}
                  />
                </label>
              </div>
            </section>

            <section className="home-visit-section border-orange-200/70">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.16em] text-orange-700">05 Travel</p>
                <h3 className="mt-1 text-lg font-black text-slate-950">การเดินทางจากที่พักไปโรงเรียน</h3>
              </div>

              <div className="home-visit-grid mt-4">
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  วิธีเดินทางหลัก
                  <select
                    className="nexus-field h-11 px-3"
                    onChange={(event) => updateHomeVisitField('travelMethod', event.target.value)}
                    value={homeVisitForm.travelMethod}
                  >
                    <option>เดิน</option>
                    <option>จักรยาน</option>
                    <option>รถโรงเรียน</option>
                    <option>จักรยานยนต์ส่วนตัว</option>
                    <option>รถส่วนตัว</option>
                    <option>เรือส่วนตัว</option>
                    <option>จักรยานยนต์รับจ้าง</option>
                    <option>รถโดยสารประจำทาง/รับจ้าง</option>
                    <option>เรือโดยสารประจำทาง/รับจ้าง</option>
                  </select>
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ระยะทาง กม.
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="decimal"
                    onChange={(event) => updateHomeVisitField('distanceKm', event.target.value)}
                    value={homeVisitForm.distanceKm}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  เวลา นาที
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="numeric"
                    onChange={(event) => updateHomeVisitField('travelMinutes', event.target.value)}
                    value={homeVisitForm.travelMinutes}
                  />
                </label>
                <label className="grid gap-2 text-sm font-black text-slate-700">
                  ค่าเดินทาง/เดือน
                  <input
                    className="nexus-field h-11 px-3"
                    inputMode="decimal"
                    onChange={(event) => updateHomeVisitField('travelCost', event.target.value)}
                    value={homeVisitForm.travelCost}
                  />
                </label>
              </div>
            </section>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-black text-slate-700">
                แหล่งที่มาภาพถ่าย
                <select
                  className="nexus-field h-11 px-3"
                  onChange={(event) => updateHomeVisitField('photoSource', event.target.value)}
                  value={homeVisitForm.photoSource}
                >
                  <option>คุณครูลงเยี่ยมบ้านด้วยตนเอง</option>
                  <option>ให้นักเรียนถ่ายภาพมาให้</option>
                </select>
              </label>
              <label className="grid gap-2 text-sm font-black text-slate-700">
                ประเภทภาพถ่าย
                <select
                  className="nexus-field h-11 px-3"
                  onChange={(event) => updateHomeVisitField('photoType', event.target.value)}
                  value={homeVisitForm.photoType}
                >
                  <option>ภาพถ่ายที่พักอาศัย/หอพักของนักเรียน</option>
                  <option>ภาพถ่ายครัวเรือนสถาบัน</option>
                  <option>ภาพถ่ายนักเรียนคู่กับป้ายโรงเรียน</option>
                </select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {[
                {
                  description: 'กรุณาถ่ายให้เห็นหลังคาและฝาผนังของที่พักอาศัยทั้งหลัง (แปลง .webp เก็บลง Drive อัตโนมัติ)',
                  file: homeVisitOutdoorFile,
                  label: 'รูปที่ 1 ภายนอกที่พักอาศัย',
                  previewUrl: homeVisitPreviewUrls.outdoor,
                  savedLabel: homeVisitForm.outdoorPhotoLabel,
                  setFile: setHomeVisitOutdoorFile,
                },
                {
                  description: 'กรุณาถ่ายให้เห็นพื้นและบริเวณภายในของที่พักอาศัย (แปลง .webp เก็บลง Drive อัตโนมัติ)',
                  file: homeVisitIndoorFile,
                  label: 'รูปที่ 2 ภายในที่พักอาศัย',
                  previewUrl: homeVisitPreviewUrls.indoor,
                  savedLabel: homeVisitForm.indoorPhotoLabel,
                  setFile: setHomeVisitIndoorFile,
                },
              ].map((item) => (
                <label
                  className="group grid cursor-pointer gap-3 rounded-3xl border border-dashed border-sky-200 bg-sky-50/70 p-4 transition hover:-translate-y-0.5 hover:bg-sky-100"
                  key={item.label}
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 text-sm font-black text-slate-950">
                      <Camera size={16} aria-hidden="true" />
                      {item.label}
                    </span>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-sky-700 ring-1 ring-sky-100">
                      <Upload size={13} aria-hidden="true" />
                    </span>
                  </span>
                  <span className="text-xs font-bold leading-5 text-slate-500">{item.description}</span>
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.label}
                      className="h-36 w-full rounded-2xl border border-sky-200/80 object-cover bg-white"
                      loading="lazy"
                    />
                  ) : null}
                  <span className="rounded-2xl bg-white px-3 py-2 text-xs font-black text-slate-600 ring-1 ring-slate-100">
                    {item.file?.name || item.savedLabel || 'ยังไม่ได้เลือกไฟล์'}
                  </span>
                  <input
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => item.setFile(event.target.files?.[0] || null)}
                    type="file"
                  />
                </label>
              ))}
            </div>

            <div className="rounded-3xl border border-emerald-100 bg-emerald-50/70 px-4 py-3 text-xs font-bold leading-5 text-emerald-800">
              ระบบจะย่อรูปอัตโนมัติก่อนอัปโหลด: ด้านยาวไม่เกิน {HOME_VISIT_PHOTO_MAX_EDGE}px และแปลงเป็น WebP โดยคงความคมชัดเพื่อประหยัดพื้นที่จัดเก็บ
            </div>

            <label className="grid gap-2 text-sm font-black text-slate-700">
              หมายเหตุภาพถ่าย/ข้อจำกัด
              <textarea
                className="nexus-field min-h-20 px-3 py-3"
                onChange={(event) => updateHomeVisitField('housePhotoNote', event.target.value)}
                placeholder="เช่น ต้องแนบภาพภายนอกและภายใน หรือเหตุผลกรณีถ่ายภาพที่พักไม่ได้"
                value={homeVisitForm.housePhotoNote}
              />
            </label>

            <label className="flex items-start gap-3 rounded-3xl bg-cyan-50 p-4 text-sm font-bold leading-6 text-slate-700 ring-1 ring-cyan-100">
              <input
                checked={homeVisitForm.consentAccepted}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-cyan-600"
                onChange={(event) => updateHomeVisitField('consentAccepted', event.target.checked)}
                type="checkbox"
              />
              รับรองว่าได้แจ้งวัตถุประสงค์การเก็บข้อมูลและข้อมูลส่วนบุคคลตามแบบ กสศ.01 แล้ว
            </label>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <button
              className="sky-action inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
              disabled={isSubmitting || !selectedStudent}
              type="submit"
            >
              บันทึกแบบเยี่ยมบ้าน
              <Save size={17} aria-hidden="true" />
            </button>
            <button
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 text-sm font-black text-slate-800 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:bg-slate-950 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!selectedStudent}
              onClick={handlePrintHomeVisit}
              type="button"
            >
              พิมพ์ / Save PDF
              <Printer size={17} aria-hidden="true" />
            </button>
          </div>
        </form>
      </section>
      ) : null}

      {activeStudentView === 'timeline' ? (
      <section id="student-timeline" className="nexus-card mt-5 scroll-mt-24 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="nexus-kicker">
              <History size={16} aria-hidden="true" />
              Activity Timeline
            </div>
            <h2 className="mt-2 text-2xl font-black text-slate-950">
              {selectedStudent
                ? `ประวัติการทำงานของ ${selectedStudent.first_name}`
                : 'เลือกนักเรียนเพื่อดูประวัติการทำงาน'}
            </h2>
            <p className="mt-2 text-sm font-bold leading-6 text-slate-500">
              แสดงร่องรอยสำคัญจาก Student 360, เคสดูแล และแบบเยี่ยมบ้าน/กสศ.01 สำหรับตรวจสอบย้อนหลัง
            </p>
          </div>
          <span className="inline-flex rounded-full bg-slate-950 px-4 py-2 text-sm font-black text-cyan-100">
            {selectedAuditLogs.length} รายการล่าสุด
          </span>
        </div>

        {selectedStudent ? (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {selectedAuditLogs.length > 0 ? (
              selectedAuditLogs.map((log) => (
                <article className="rounded-3xl bg-white/85 p-4 ring-1 ring-slate-100" key={log.id}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-3 py-1 text-xs font-black ring-1 ${getAuditRiskTone(log.risk_level)}`}>
                        {auditRiskLabels[log.risk_level]}
                      </span>
                      <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-black text-sky-700 ring-1 ring-sky-100">
                        {log.entity_table || 'student_360'}
                      </span>
                    </div>
                    <time className="text-xs font-black text-slate-400">
                      {new Date(log.created_at).toLocaleString('th-TH', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </time>
                  </div>
                  <h3 className="mt-3 text-base font-black text-slate-950">
                    {auditActionLabels[log.action] || log.action}
                  </h3>
                  <p className="mt-2 text-sm font-bold leading-6 text-slate-500">{getAuditSummary(log)}</p>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-black text-slate-400">
                    <span>actor: {log.actor_role || '-'}</span>
                    <span>id: {log.entity_id ? log.entity_id.slice(0, 8) : '-'}</span>
                  </div>
                </article>
              ))
            ) : (
              <div className="rounded-3xl bg-slate-50 p-5 text-sm font-bold text-slate-500 ring-1 ring-slate-100 lg:col-span-2">
                ยังไม่มี audit log สำหรับนักเรียนคนนี้ เมื่อเพิ่ม/แก้ไขข้อมูล เคสดูแล หรือแบบเยี่ยมบ้าน ระบบจะแสดงรายการล่าสุดที่นี่
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 rounded-3xl bg-slate-50 p-5 text-sm font-bold text-slate-500 ring-1 ring-slate-100">
            เลือกนักเรียนจากตารางด้านบนก่อนเพื่อดู activity timeline
          </div>
        )}
      </section>
      ) : null}

      {activeStudentView === 'profile' ? (
      <section id="student-profile" className="mt-5 scroll-mt-24 grid gap-5">
        <div className="nexus-card p-4 sm:p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex items-start gap-4">
              {selectedStudent ? (
                <StudentAvatar
                  avatarFileId={getStudentAvatarFileId(selectedStudent)}
                  editable={canWriteRoster}
                  firstName={selectedStudent.first_name}
                  lastName={selectedStudent.last_name}
                  onUploadFile={(file) => handleUploadStudentAvatar(selectedStudent, file)}
                  size="lg"
                  workspaceId={session.workspace?.id}
                />
              ) : null}
              <div>
                <p className="text-sm font-black text-sky-700">Student Profile</p>
                <h2 className="mt-1 text-2xl font-black text-slate-950">
                  {selectedStudent
                    ? `${selectedStudent.first_name} ${selectedStudent.last_name}`
                    : 'เลือกนักเรียนเพื่อดูโปรไฟล์รายคน'}
                </h2>
                <p className="mt-1 text-sm font-bold leading-6 text-slate-500">
                  {selectedStudent
                    ? `${selectedStudent.student_code || 'ไม่มีรหัส'} | ${selectedClassroom?.name || 'ยังไม่ระบุห้องเรียน'}`
                    : 'โปรไฟล์นี้รวมข้อมูลพื้นฐาน ผู้ปกครอง Portal และเคสดูแลไว้ในจุดเดียว'}
                </p>
                {selectedStudent && canWriteRoster ? (
                  <p className="mt-0.5 text-[11px] font-bold text-emerald-700">
                    แตะไอคอนกล้องที่มุมรูปเพื่ออัปโหลดภาพประจำตัวเด็ก (.webp 512×512 → Google Drive)
                  </p>
                ) : null}
              </div>
            </div>
            {selectedStudent ? (
              <button
                className="blue-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:opacity-40"
                disabled={!canWriteRoster}
                onClick={() => startEditStudent(selectedStudent)}
                type="button"
              >
                แก้ไขข้อมูล
                <Edit3 size={17} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {selectedStudent ? (
            <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {[
                { label: 'สถานะนักเรียน', value: statusLabels[selectedStudent.status], tone: 'bg-cyan-50 text-cyan-700 ring-cyan-100' },
                { label: 'เคสเปิดอยู่', value: `${openCareCases.length} เคส`, tone: openCareCases.length > 0 ? 'bg-rose-50 text-rose-700 ring-rose-100' : 'bg-emerald-50 text-emerald-700 ring-emerald-100' },
                { label: 'ผู้ปกครองยินยอม', value: `${grantedGuardians.length}/${selectedGuardians.length} คน`, tone: 'bg-amber-50 text-amber-700 ring-amber-100' },
                { label: 'Student Portal', value: selectedStudentLinks.some((link) => link.status === 'active') ? 'พร้อมใช้งาน' : 'ยังไม่ active', tone: 'bg-sky-50 text-sky-700 ring-sky-100' },
              ].map((item) => (
                <div className="rounded-3xl bg-white/85 p-4 ring-1 ring-slate-100" key={item.label}>
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-400">{item.label}</p>
                  <p className={`mt-3 inline-flex rounded-full px-3 py-1 text-sm font-black ring-1 ${item.tone}`}>
                    {item.value}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {selectedStudent ? (
            <Student360SummaryPanel
              session={session}
              student={selectedStudent}
              classroomName={selectedClassroom?.name}
            />
          ) : null}

          {selectedStudent ? (
            <>
            <div className="mt-4 grid gap-3 lg:grid-cols-3">
              <article className="nexus-muted-box p-4">
                <div className="flex items-center gap-2 text-sm font-black text-slate-950">
                  <UserRound size={17} className="text-sky-600" aria-hidden="true" />
                  ข้อมูลพื้นฐาน
                </div>
                <dl className="mt-3 grid gap-2 text-sm font-bold text-slate-600">
                  <div className="flex justify-between gap-3">
                    <dt>ชื่อเล่น</dt>
                    <dd className="text-right text-slate-950">{selectedStudent.nickname || '-'}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>เบอร์โทรศัพท์</dt>
                    <dd className="text-right text-slate-950">
                      {textValue(selectedStudent.metadata?.contact_phone) || '-'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>ห้องเรียน</dt>
                    <dd className="text-right text-slate-950">{selectedClassroom?.name || '-'}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>ปีการศึกษา</dt>
                    <dd className="text-right text-slate-950">{selectedClassroom?.academic_year || session.workspace?.academicYear || '-'}</dd>
                  </div>
                </dl>
              </article>

              <article className="nexus-muted-box p-4">
                <div className="flex items-center gap-2 text-sm font-black text-slate-950">
                  <Phone size={17} className="text-emerald-600" aria-hidden="true" />
                  ผู้ปกครองหลัก
                </div>
                {primaryGuardian ? (
                  <div className="mt-3">
                    <p className="font-black text-slate-950">{primaryGuardian.display_name}</p>
                    <p className="mt-1 text-sm font-bold text-slate-500">
                      {primaryGuardian.relation} {primaryGuardian.phone ? `| ${primaryGuardian.phone}` : ''}
                    </p>
                    <span className="mt-3 inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700 ring-1 ring-emerald-100">
                      {consentLabels[primaryGuardian.consent_status]}
                    </span>
                  </div>
                ) : (
                  <p className="mt-3 text-sm font-bold text-slate-500">ยังไม่มีข้อมูลผู้ปกครอง</p>
                )}
              </article>

              <article className="nexus-muted-box p-4">
                <div className="flex items-center gap-2 text-sm font-black text-slate-950">
                  <ShieldCheck size={17} className="text-rose-600" aria-hidden="true" />
                  เคสดูแลล่าสุด
                </div>
                {selectedCareCases[0] ? (
                  <div className="mt-3">
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-black text-rose-700 ring-1 ring-rose-100">
                        {carePriorityLabels[selectedCareCases[0].risk_level]}
                      </span>
                      <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-black text-slate-600 ring-1 ring-slate-100">
                        {careCaseStatusLabels[selectedCareCases[0].status]}
                      </span>
                    </div>
                    <p className="mt-3 line-clamp-2 text-sm font-bold leading-6 text-slate-600">{selectedCareCases[0].summary}</p>
                  </div>
                ) : (
                  <p className="mt-3 text-sm font-bold text-slate-500">ยังไม่มีเคสดูแล</p>
                )}
              </article>
            </div>
            <details className="mt-4 rounded-3xl bg-white/85 p-4 ring-1 ring-slate-100" open>
              <summary className="cursor-pointer text-sm font-black text-slate-950">
                ข้อมูล DMC ที่นำเข้าทั้งหมด
                <span className="ml-2 text-xs font-bold text-cyan-700">ดูและตรวจข้อมูลรายบุคคล</span>
              </summary>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                {[
                  {
                    title: 'พื้นฐานและสุขภาพ',
                    rows: [
                      ['คำนำหน้า', selectedStudent.metadata?.dmc_prefix],
                      ['เพศ', selectedStudent.gender === 'male' ? '👦 ชาย' : selectedStudent.gender === 'female' ? '👧 หญิง' : selectedStudent.gender || '-'],
                      ['วันเกิด', selectedStudent.birth_date ? formatThaiOfficialDate(selectedStudent.birth_date) : '-'],
                      ['เลขบัตรประชาชน', selectedStudent.metadata?.dmc_id_card],
                      ['น้ำหนัก', selectedStudent.health_flags?.weight_kg ? `${selectedStudent.health_flags.weight_kg} กก.` : null],
                      ['ส่วนสูง', selectedStudent.health_flags?.height_cm ? `${selectedStudent.health_flags.height_cm} ซม.` : null],
                      ['กลุ่มเลือด', selectedStudent.health_flags?.blood_type],
                      ['ศาสนา', selectedStudent.metadata?.dmc_religion],
                      ['เชื้อชาติ', selectedStudent.metadata?.dmc_ethnicity],
                      ['สัญชาติ', selectedStudent.metadata?.dmc_nationality],
                    ],
                  },
                  {
                    title: 'ที่อยู่',
                    rows: (() => {
                      const address = objectValue(selectedStudent.metadata?.dmc_address);
                      return [
                        ['บ้านเลขที่', address.house_no],
                        ['หมู่', address.village_no],
                        ['ถนน/ซอย', address.road_or_soi],
                        ['ตำบล', address.subdistrict],
                        ['อำเภอ', address.district],
                        ['จังหวัด', address.province],
                      ];
                    })(),
                  },
                  {
                    title: 'ผู้ปกครอง',
                    rows: (() => {
                      const guardian = objectValue(selectedStudent.metadata?.dmc_guardian);
                      return [
                        ['ชื่อ', [guardian.prefix, guardian.first_name, guardian.last_name].filter(Boolean).join(' ')],
                        ['อาชีพ', guardian.occupation],
                        ['ความสัมพันธ์', guardian.relation],
                      ];
                    })(),
                  },
                  {
                    title: 'บิดาและมารดา',
                    rows: (() => {
                      const father = objectValue(selectedStudent.metadata?.dmc_father);
                      const mother = objectValue(selectedStudent.metadata?.dmc_mother);
                      return [
                        ['บิดา', [father.prefix, father.first_name, father.last_name].filter(Boolean).join(' ')],
                        ['อาชีพบิดา', father.occupation],
                        ['มารดา', [mother.prefix, mother.first_name, mother.last_name].filter(Boolean).join(' ')],
                        ['อาชีพมารดา', mother.occupation],
                      ];
                    })(),
                  },
                  {
                    title: 'สถานะการดูแล',
                    rows: [
                      ['ความด้อยโอกาส', selectedStudent.care_flags.disadvantage],
                      ['ยังไม่สามารถจำหน่ายได้', selectedStudent.care_flags.cannot_dispose_status],
                    ],
                  },
                  {
                    title: 'แหล่งข้อมูล',
                    rows: [
                      ['รหัสโรงเรียน', selectedStudent.metadata?.dmc_school_code],
                      ['ชื่อโรงเรียน', selectedStudent.metadata?.dmc_school_name],
                      ['ชั้น/ห้องจาก DMC', [selectedStudent.metadata?.dmc_grade, selectedStudent.metadata?.dmc_room].filter(Boolean).join('/')],
                      ['นำเข้าล่าสุด', selectedStudent.metadata?.last_imported_at],
                    ],
                  },
                ].map((group) => (
                  <article className="nexus-muted-box p-4" key={group.title}>
                    <p className="text-sm font-black text-cyan-800">{group.title}</p>
                    <dl className="mt-3 grid gap-2 text-sm font-bold text-slate-600">
                      {group.rows.map(([label, value]) => (
                        <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 last:border-0 last:pb-0" key={String(label)}>
                          <dt>{String(label)}</dt>
                          <dd className="break-words text-right text-slate-950">{textValue(value) || '-'}</dd>
                        </div>
                      ))}
                    </dl>
                  </article>
                ))}
              </div>
            </details>
            </>
          ) : (
            <div className="nexus-muted-box mt-4 p-4 text-sm font-bold text-slate-600">
              เลือกนักเรียนจากตารางด้านบนเพื่อเปิดโปรไฟล์รายคน
            </div>
          )}
        </div>

        {selectedStudent ? (
          <EvidenceVaultSection
            compact
            moduleKey="behavior_portfolio"
            optimizePreset={IMAGE_WEBP_PRESETS.photo}
            session={session}
            studentId={selectedStudent.id}
            subtitle="อัปโหลดเกียรติบัตร รูปกิจกรรม หรือเอกสารประจำตัวนักเรียน (บีบอัด .webp เก็บลง Google Drive อัตโนมัติ)"
            title={`คลังเกียรติบัตร ผลงาน และเอกสารของ ${selectedStudent.first_name}`}
          />
        ) : null}

        <div className="nexus-card p-4 sm:p-5">
          <div className="nexus-kicker">
            <Link2 size={16} aria-hidden="true" />
            Quick Links
          </div>
          <div className="mt-4 grid gap-3">
            {[
              { label: 'ผู้ปกครอง', value: `${selectedGuardians.length} คน`, icon: Users },
              { label: 'คำเชิญ Portal', value: `${selectedPortalInvitations.length} รายการ`, icon: Mail },
              { label: 'บัญชี Student', value: selectedStudentLinks[0]?.status ? studentLinkStatusLabels[selectedStudentLinks[0].status] : 'ยังไม่ผูก', icon: Link2 },
              { label: 'เคสดูแลทั้งหมด', value: `${selectedCareCases.length} เคส`, icon: ShieldCheck },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div className="rounded-3xl bg-white/85 p-4 ring-1 ring-slate-100" key={item.label}>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-black text-slate-950">{item.label}</p>
                      <p className="mt-1 text-xs font-bold text-slate-500">{item.value}</p>
                    </div>
                    <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-950 text-cyan-200">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      ) : null}

      {activeStudentView === 'care' ? (
      <section id="student-care" className="mt-5 scroll-mt-24 grid gap-5">
        <div className="nexus-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-black text-rose-700">Care Quick Log</p>
              <h2 className="mt-1 text-2xl font-black text-slate-950">
                {selectedStudent
                  ? `ติดตาม ${selectedStudent.first_name} ${selectedStudent.last_name}`
                  : 'เลือกนักเรียนเพื่อดูเคสดูแล'}
              </h2>
            </div>
            <ShieldCheck className="text-rose-600" size={28} aria-hidden="true" />
          </div>

          {selectedStudent ? (
            <div className="mt-4 grid gap-3">
              <div className="nexus-muted-box p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-black text-rose-700 ring-1 ring-rose-100">
                    {getCareLabel(selectedStudent.care_flags)}
                  </span>
                  <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-black text-slate-600 ring-1 ring-slate-100">
                  {String(selectedStudent.care_flags.careType || 'ยังไม่ระบุประเภท')}
                </span>
                <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-black text-slate-600 ring-1 ring-slate-100">
                  {carePriorityLabels[(selectedStudent.care_flags.carePriority as CarePriority) || 'normal']}
                </span>
                </div>
                <p className="mt-3 text-sm font-bold leading-6 text-slate-600">
                  {String(selectedStudent.care_flags.careLastNote || 'ยังไม่มีบันทึกเคสดูแลล่าสุด')}
                </p>
                <p className="mt-2 text-xs font-bold text-slate-500">
                  นัดหมายถัดไป: {String(selectedStudent.care_flags.careNextAction || '-')}
                </p>
              </div>
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-400">Case Timeline</p>
                  <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-black text-slate-500 ring-1 ring-slate-100">
                    {selectedCareCases.length} เคส
                  </span>
                </div>
                {selectedCareCases.length > 0 ? (
                  selectedCareCases.slice(0, 4).map((careCase) => {
                    const isEditingCareCase = editingCareCaseId === careCase.id;
                    const isSelectedCareCase = selectedCareCase?.id === careCase.id;

                    return (
                      <article
                        className={`rounded-3xl bg-white/85 p-4 ring-1 transition ${
                          isSelectedCareCase ? 'ring-2 ring-sky-300 shadow-[0_18px_40px_rgba(14,165,233,0.18)]' : 'ring-slate-100'
                        }`}
                        data-testid={`care-case-${careCase.id}`}
                        key={careCase.id}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-black text-rose-700 ring-1 ring-rose-100">
                            {carePriorityLabels[careCase.risk_level]}
                          </span>
                          <span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-700 ring-1 ring-cyan-100">
                            {careCaseStatusLabels[careCase.status]}
                          </span>
                          <span className="text-xs font-bold text-slate-400">
                            {careCase.opened_at ? new Date(careCase.opened_at).toLocaleDateString('th-TH') : 'ยังไม่ระบุวันที่'}
                          </span>
                        </div>

                        {isEditingCareCase ? (
                          <div className="mt-3 grid gap-3 rounded-3xl bg-sky-50/70 p-3 ring-1 ring-sky-100">
                            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_150px]">
                              <label className="grid gap-2 text-xs font-black text-slate-700">
                                ประเภทเคส
                                <input
                                  className="nexus-field h-11 px-3 text-sm"
                                  onChange={(event) => setCareCaseEditType(event.target.value)}
                                  value={careCaseEditType}
                                />
                              </label>
                              <label className="grid gap-2 text-xs font-black text-slate-700">
                                ระดับติดตาม
                                <select
                                  className="nexus-field h-11 px-3 text-sm"
                                  onChange={(event) => setCareCaseEditPriority(event.target.value as CarePriority)}
                                  value={careCaseEditPriority}
                                >
                                  <option value="normal">เฝ้าดูทั่วไป</option>
                                  <option value="watch">ต้องติดตาม</option>
                                  <option value="urgent">ติดตามด่วน</option>
                                </select>
                              </label>
                            </div>
                            <label className="grid gap-2 text-xs font-black text-slate-700">
                              รายละเอียดเคส
                              <textarea
                                className="nexus-field min-h-24 px-3 py-3 text-sm"
                                onChange={(event) => setCareCaseEditSummary(event.target.value)}
                                value={careCaseEditSummary}
                              />
                            </label>
                            <label className="grid gap-2 text-xs font-black text-slate-700">
                              สิ่งที่ต้องทำต่อ
                              <input
                                className="nexus-field h-11 px-3 text-sm"
                                onChange={(event) => setCareCaseEditNextAction(event.target.value)}
                                value={careCaseEditNextAction}
                              />
                            </label>
                            <div className="flex flex-wrap gap-2">
                              <button
                                className="inline-flex items-center gap-2 rounded-full bg-slate-950 px-4 py-2 text-xs font-black text-white transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                                data-testid={`care-case-save-${careCase.id}`}
                                disabled={isSubmitting}
                                onClick={() => handleCareCaseUpdate(careCase)}
                                type="button"
                              >
                                <Save size={14} aria-hidden="true" />
                                บันทึกการแก้ไข
                              </button>
                              <button
                                className="rounded-full bg-white px-4 py-2 text-xs font-black text-slate-700 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                                data-testid={`care-case-cancel-${careCase.id}`}
                                disabled={isSubmitting}
                                onClick={resetCareCaseEdit}
                                type="button"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <h3 className="mt-3 font-black text-slate-950">{careCase.case_type}</h3>
                            <p className="mt-1 text-sm font-bold leading-6 text-slate-600">{careCase.summary}</p>
                            {careCase.next_action ? (
                              <p className="mt-2 text-xs font-black text-slate-500">ถัดไป: {careCase.next_action}</p>
                            ) : null}
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                className="rounded-full bg-slate-950 px-3 py-1.5 text-xs font-black text-white transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                                data-testid={`care-case-detail-${careCase.id}`}
                                disabled={isSubmitting}
                                onClick={() => setSelectedCareCaseId(careCase.id)}
                                type="button"
                              >
                                ดูรายละเอียด
                              </button>
                              <button
                                className="inline-flex items-center gap-2 rounded-full bg-sky-50 px-3 py-1.5 text-xs font-black text-sky-700 ring-1 ring-sky-100 transition hover:-translate-y-0.5 hover:bg-sky-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                                data-testid={`care-case-edit-${careCase.id}`}
                                disabled={isSubmitting}
                                onClick={() => startEditCareCase(careCase)}
                                type="button"
                              >
                                <Edit3 size={14} aria-hidden="true" />
                                แก้ไข
                              </button>
                              {getCareCaseStatusActions(careCase.status).map((action) => (
                                <button
                                  className="rounded-full bg-white px-3 py-1.5 text-xs font-black text-slate-700 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:bg-slate-950 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                                  disabled={isSubmitting}
                                  key={action.status}
                                  onClick={() => updateCareCaseStatus(careCase, action.status)}
                                  type="button"
                                >
                                  {action.label}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </article>
                    );
                  })
                ) : (
                  <div className="rounded-3xl bg-white/80 p-4 text-sm font-bold text-slate-500 ring-1 ring-slate-100">
                    ยังไม่มีประวัติเคสดูแลสำหรับนักเรียนคนนี้
                  </div>
                )}
              </div>
              {selectedCareCase ? (
                <section
                  className="overflow-hidden rounded-[2rem] bg-slate-950 text-white shadow-[0_24px_70px_rgba(15,23,42,0.28)]"
                  data-testid="care-case-detail-panel"
                >
                  <div className="bg-[radial-gradient(circle_at_top_right,rgba(34,211,238,0.28),transparent_36%),linear-gradient(135deg,rgba(15,23,42,1),rgba(3,7,18,1))] p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-200">Case Detail</p>
                        <h3 className="mt-2 text-xl font-black text-white">{selectedCareCase.case_type}</h3>
                        <p className="mt-1 text-sm font-bold text-slate-300">
                          {selectedStudent.first_name} {selectedStudent.last_name}
                          {selectedClassroom ? ` | ${selectedClassroom.name}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <span className="rounded-full bg-cyan-300/15 px-3 py-1 text-xs font-black text-cyan-100 ring-1 ring-cyan-200/20">
                          {carePriorityLabels[selectedCareCase.risk_level]}
                        </span>
                        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-black text-white ring-1 ring-white/15">
                          {careCaseStatusLabels[selectedCareCase.status]}
                        </span>
                      </div>
                    </div>

                    <div className="mt-5 grid gap-3 sm:grid-cols-3">
                      {[
                        {
                          label: 'เปิดเคส',
                          value: selectedCareCase.opened_at
                            ? new Date(selectedCareCase.opened_at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
                            : 'ยังไม่ระบุ',
                        },
                        {
                          label: 'ปิดเคส',
                          value: selectedCareCase.closed_at
                            ? new Date(selectedCareCase.closed_at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
                            : 'ยังเปิดอยู่',
                        },
                        {
                          label: 'ผู้ปกครองหลัก',
                          value: primaryGuardian ? `${primaryGuardian.display_name} (${primaryGuardian.relation})` : 'ยังไม่บันทึก',
                        },
                      ].map((item) => (
                        <div className="rounded-3xl bg-white/10 p-3 ring-1 ring-white/10" key={item.label}>
                          <p className="text-[11px] font-black uppercase tracking-[0.14em] text-slate-400">{item.label}</p>
                          <p className="mt-1 text-sm font-black leading-5 text-white">{item.value}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-3 bg-white p-4 text-slate-900 sm:p-5">
                    <div className="rounded-3xl bg-sky-50 p-4 ring-1 ring-sky-100">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-sky-700">บันทึกเคส</p>
                      <p className="mt-2 text-sm font-bold leading-6 text-slate-700">{selectedCareCase.summary}</p>
                    </div>
                    <div className="rounded-3xl bg-amber-50 p-4 ring-1 ring-amber-100">
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-amber-700">สิ่งที่ต้องทำต่อ</p>
                      <p className="mt-2 text-sm font-bold leading-6 text-slate-700">
                        {selectedCareCase.next_action || 'ยังไม่มี action ถัดไป'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="inline-flex items-center gap-2 rounded-full bg-sky-600 px-4 py-2 text-xs font-black text-white transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={isSubmitting}
                        onClick={() => {
                          setSelectedCareCaseId(selectedCareCase.id);
                          startEditCareCase(selectedCareCase);
                        }}
                        type="button"
                      >
                        <Edit3 size={14} aria-hidden="true" />
                        แก้ไขเคสนี้
                      </button>
                      {getCareCaseStatusActions(selectedCareCase.status).map((action) => (
                        <button
                          className="rounded-full bg-white px-4 py-2 text-xs font-black text-slate-700 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:bg-slate-950 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={isSubmitting}
                          key={action.status}
                          onClick={() => updateCareCaseStatus(selectedCareCase, action.status)}
                          type="button"
                        >
                          {action.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              ) : null}
            </div>
          ) : (
            <div className="nexus-muted-box mt-4 p-4 text-sm font-bold text-slate-600">
              เลือกนักเรียนจากตารางด้านบนเพื่อดูและบันทึกเคสดูแล
            </div>
          )}
        </div>

        <form className="nexus-card p-4 sm:p-5" onSubmit={handleCareSubmit}>
          <div className="nexus-kicker">
            <ShieldCheck size={16} aria-hidden="true" />
            บันทึกเคสดูแล
          </div>
          <div className="mt-4 grid gap-3">
            <label className="grid gap-2 text-sm font-black text-slate-700">
              ระดับติดตาม
              <select
                className="nexus-field h-11 px-3"
                onChange={(event) => setCarePriority(event.target.value as CarePriority)}
                value={carePriority}
              >
                <option value="normal">เฝ้าดูทั่วไป</option>
                <option value="watch">ต้องติดตาม</option>
                <option value="urgent">ติดตามด่วน</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm font-black text-slate-700">
              ประเภทเคส
              <input
                className="nexus-field h-11 px-3"
                onChange={(event) => setCareType(event.target.value)}
                placeholder="เช่น เวลาเรียน งานค้าง พฤติกรรม สุขภาพ"
                value={careType}
              />
            </label>
            <label className="grid gap-2 text-sm font-black text-slate-700">
              บันทึกการติดตาม
              <textarea
                className="nexus-field min-h-24 px-3 py-3"
                onChange={(event) => setCareNote(event.target.value)}
                placeholder="สรุปสิ่งที่พบหรือสิ่งที่ครูทำไปแล้ว"
                value={careNote}
              />
            </label>
            <label className="grid gap-2 text-sm font-black text-slate-700">
              นัดหมาย/สิ่งที่ต้องทำต่อ
              <input
                className="nexus-field h-11 px-3"
                onChange={(event) => setCareNextAction(event.target.value)}
                placeholder="เช่น โทรผู้ปกครองวันศุกร์"
                value={careNextAction}
              />
            </label>
          </div>
          <button
            className="amber-action mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
            disabled={isSubmitting || !selectedStudent}
            type="submit"
          >
            บันทึกเคสดูแล
            <Save size={17} aria-hidden="true" />
          </button>
        </form>
      </section>
      ) : null}

      {activeStudentView === 'portal' ? (
      <>
      <section id="student-portal" className="mt-5 scroll-mt-24 grid gap-5">
        <div className="nexus-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-black text-cyan-700">Portal Invitations</p>
              <h2 className="mt-1 text-2xl font-black text-slate-950">
                {selectedStudent
                  ? `คำเชิญของ ${selectedStudent.first_name} ${selectedStudent.last_name}`
                  : 'เลือกนักเรียนเพื่อดูคำเชิญ'}
              </h2>
            </div>
            <Mail className="text-cyan-600" size={28} aria-hidden="true" />
          </div>

          <div className="mt-4 grid gap-3">
            {selectedPortalInvitations.map((invite) => (
              <div className="nexus-muted-box grid gap-3 p-3 md:grid-cols-[minmax(0,1fr)_190px] md:items-center" key={invite.id}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-700 ring-1 ring-cyan-100">
                      {portalInviteRoleLabels[invite.portal_role]}
                    </span>
                    <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-black text-slate-600 ring-1 ring-slate-100">
                      {portalInviteStatusLabels[invite.status]}
                    </span>
                  </div>
                  <p className="mt-3 truncate font-black text-slate-950">{invite.invite_email}</p>
                  <p className="mt-1 text-sm font-bold text-slate-500">
                    {invite.relation || '-'} | {invite.created_at ? new Date(invite.created_at).toLocaleDateString('th-TH') : 'ยังไม่ระบุวันที่'}
                  </p>
                </div>
                <div className="flex flex-wrap justify-start gap-2 md:justify-end">
                  {(['invited', 'revoked', 'expired'] as PortalInviteStatus[]).map((status) => (
                    <button
                      className={`rounded-full px-3 py-1 text-xs font-black ring-1 transition hover:-translate-y-0.5 ${
                        invite.status === status
                          ? 'bg-slate-950 text-white ring-slate-950'
                          : 'bg-white/90 text-slate-600 ring-slate-100'
                      }`}
                      key={status}
                      onClick={() => updatePortalInvitationStatus(invite, status)}
                      type="button"
                    >
                      {portalInviteStatusLabels[status]}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {selectedPortalInvitations.length === 0 ? (
              <div className="nexus-muted-box p-4 text-sm font-bold leading-6 text-slate-600">
                ยังไม่มีคำเชิญ Portal สำหรับนักเรียนคนนี้ ส่งคำเชิญด้วยอีเมลก่อน แล้วขั้น accept จริงจะสร้าง guardian/student link ผ่าน Edge Function ในเฟสถัดไป
              </div>
            ) : null}
          </div>
        </div>

        <form className="nexus-card p-4 sm:p-5" onSubmit={handlePortalInvitationSubmit}>
          <div className="nexus-kicker">
            <Send size={16} aria-hidden="true" />
            ส่งคำเชิญ Portal
          </div>
          <div className="mt-4 grid gap-3">
            <label className="grid gap-2 text-sm font-black text-slate-700">
              อีเมลผู้รับคำเชิญ
              <input
                className="nexus-field h-11 px-3"
                onChange={(event) => setInviteEmail(event.target.value)}
                placeholder="name@example.com"
                type="email"
                value={inviteEmail}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-black text-slate-700">
                ประเภท Portal
                <select
                  className="nexus-field h-11 px-3"
                  onChange={(event) => {
                    const nextRole = event.target.value as PortalInviteRole;
                    setInviteRole(nextRole);
                    setInviteRelation(nextRole === 'student' ? 'บัญชีนักเรียน' : 'ผู้ปกครอง');
                  }}
                  value={inviteRole}
                >
                  <option value="student">นักเรียน</option>
                  <option value="parent">ผู้ปกครอง</option>
                </select>
              </label>
              <label className="grid gap-2 text-sm font-black text-slate-700">
                ความสัมพันธ์
                <input
                  className="nexus-field h-11 px-3"
                  onChange={(event) => setInviteRelation(event.target.value)}
                  value={inviteRelation}
                />
              </label>
            </div>
          </div>
          <button
            className="blue-action mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
            disabled={isSubmitting || !selectedStudent}
            type="submit"
          >
            สร้างคำเชิญ
            <Send size={17} aria-hidden="true" />
          </button>
        </form>
      </section>

      <section className="mt-5 grid gap-5">
        <div className="nexus-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-black text-sky-700">Student Account Link</p>
              <h2 className="mt-1 text-2xl font-black text-slate-950">
                {selectedStudent
                  ? `บัญชีของ ${selectedStudent.first_name} ${selectedStudent.last_name}`
                  : 'เลือกนักเรียนเพื่อผูกบัญชี'}
              </h2>
            </div>
            <Link2 className="text-sky-600" size={28} aria-hidden="true" />
          </div>

          <div className="mt-4 grid gap-3">
            {selectedStudentLinks.map((link) => (
              <div className="nexus-muted-box grid gap-3 p-3 md:grid-cols-[minmax(0,1fr)_180px] md:items-center" key={link.id}>
                <div className="min-w-0">
                  <p className="truncate font-black text-slate-950">{link.profile_id}</p>
                  <p className="mt-1 text-sm font-bold text-slate-500">
                    profile_id | {link.linked_at ? new Date(link.linked_at).toLocaleDateString('th-TH') : 'ยังไม่มีเวลา link'}
                  </p>
                </div>
                <div className="flex flex-wrap justify-start gap-2 md:justify-end">
                  {(['active', 'suspended', 'removed'] as StudentLinkStatus[]).map((status) => (
                    <button
                      className={`rounded-full px-3 py-1 text-xs font-black ring-1 transition hover:-translate-y-0.5 ${
                        link.status === status
                          ? 'bg-slate-950 text-white ring-slate-950'
                          : 'bg-white/90 text-slate-600 ring-slate-100'
                      }`}
                      key={status}
                      onClick={() => updateStudentLinkStatus(link, status)}
                      type="button"
                    >
                      {studentLinkStatusLabels[status]}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {selectedStudentLinks.length === 0 ? (
              <div className="nexus-muted-box p-4 text-sm font-bold leading-6 text-slate-600">
                ยังไม่มีบัญชี student ที่ผูกกับนักเรียนคนนี้ กรอก profile_id แล้วตั้งสถานะ active เพื่อให้ Student Portal อ่านข้อมูลได้
              </div>
            ) : null}
          </div>
        </div>

        <form className="nexus-card p-4 sm:p-5" onSubmit={handleStudentLinkSubmit}>
          <div className="nexus-kicker">
            <Link2 size={16} aria-hidden="true" />
            ผูก Student Portal
          </div>
          <div className="mt-4 grid gap-3">
            <label className="grid gap-2 text-sm font-black text-slate-700">
              profile_id ของบัญชี student
              <input
                className="nexus-field h-11 px-3"
                onChange={(event) => setStudentProfileId(event.target.value)}
                placeholder="uuid จากตาราง profiles"
                value={studentProfileId}
              />
            </label>
            <label className="grid gap-2 text-sm font-black text-slate-700">
              สถานะ link
              <select
                className="nexus-field h-11 px-3"
                onChange={(event) => setStudentLinkStatus(event.target.value as StudentLinkStatus)}
                value={studentLinkStatus}
              >
                <option value="active">ใช้งานได้</option>
                <option value="invited">เชิญแล้ว</option>
                <option value="suspended">พักสิทธิ์</option>
                <option value="removed">ยกเลิก</option>
              </select>
            </label>
          </div>
          <button
            className="blue-action mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
            disabled={isSubmitting || !selectedStudent}
            type="submit"
          >
            บันทึกการผูกบัญชี
            <Link2 size={17} aria-hidden="true" />
          </button>
        </form>
      </section>

      <section className="mt-5 grid gap-5">
        <div className="nexus-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-black text-teal-700">Guardian Consent</p>
              <h2 className="mt-1 text-2xl font-black text-slate-950">
                {selectedStudent
                  ? `${selectedStudent.first_name} ${selectedStudent.last_name}`
                  : 'เลือกนักเรียนเพื่อดูผู้ปกครอง'}
              </h2>
            </div>
            <UserRound className="text-teal-600" size={28} aria-hidden="true" />
          </div>

          <div className="mt-4 grid gap-3">
            {selectedGuardians.map((guardian) => (
              <div className="nexus-muted-box flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between" key={guardian.id}>
                <div>
                  <p className="font-black text-slate-950">{guardian.display_name}</p>
                  <p className="mt-1 text-sm font-bold text-slate-500">
                    {guardian.relation} {guardian.phone ? `| ${guardian.phone}` : ''}
                  </p>
                </div>
                <span className="inline-flex items-center justify-center gap-2 rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-700 ring-1 ring-cyan-100">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  {consentLabels[guardian.consent_status]}
                </span>
              </div>
            ))}

            {selectedGuardians.length === 0 ? (
              <div className="nexus-muted-box p-4 text-sm font-bold text-slate-600">
                ยังไม่มีข้อมูลผู้ปกครองสำหรับนักเรียนคนนี้
              </div>
            ) : null}
          </div>
        </div>

        <form className="nexus-card p-4 sm:p-5" onSubmit={handleGuardianSubmit}>
          <div className="inline-flex h-10 items-center gap-2 rounded-full bg-amber-50/90 px-4 text-xs font-black text-amber-700 ring-1 ring-amber-100">
            <Phone size={16} aria-hidden="true" />
            เพิ่มผู้ปกครอง
          </div>
          <div className="mt-4 grid gap-3">
            <label className="grid gap-2 text-sm font-black text-slate-700">
              ชื่อผู้ปกครอง
              <input
                className="nexus-field h-11 px-3"
                onChange={(event) => setGuardianName(event.target.value)}
                value={guardianName}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-black text-slate-700">
                ความสัมพันธ์
                <input
                  className="nexus-field h-11 px-3"
                  onChange={(event) => setGuardianRelation(event.target.value)}
                  value={guardianRelation}
                />
              </label>
              <label className="grid gap-2 text-sm font-black text-slate-700">
                เบอร์ติดต่อ
                <input
                  className="nexus-field h-11 px-3"
                  onChange={(event) => setGuardianPhone(event.target.value)}
                  value={guardianPhone}
                />
              </label>
            </div>
            <label className="grid gap-2 text-sm font-black text-slate-700">
              Consent
              <select
                className="nexus-field h-11 px-3"
                onChange={(event) => setGuardianConsent(event.target.value as ConsentStatus)}
                value={guardianConsent}
              >
                <option value="pending">รอยืนยัน</option>
                <option value="granted">ยินยอมแล้ว</option>
                <option value="revoked">ถอนยินยอม</option>
              </select>
            </label>
          </div>
          <button
            className="amber-action mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
            disabled={isSubmitting || !selectedStudent}
            type="submit"
          >
            บันทึกผู้ปกครอง
            <Phone size={17} aria-hidden="true" />
          </button>
        </form>
      </section>
      </>
      ) : null}

      {/* Interactive Modal Popup for Editing/Adding Student Info */}
      {isEditModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-sm animate-fadeIn"
          onClick={() => resetStudentForm(studentForm.classroomId)}
          role="presentation"
        >
          <div
            className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-900/10 dark:bg-slate-900 dark:ring-slate-800"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-edit-modal-title"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-800/80">
              <div className="flex items-center gap-3">
                <span className={`grid h-10 w-10 place-items-center rounded-2xl ${editingStudentId ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-400' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400'}`}>
                  {editingStudentId ? <Edit3 size={20} aria-hidden="true" /> : <UserPlus size={20} aria-hidden="true" />}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-black text-slate-950 dark:text-white" id="student-edit-modal-title">
                      {editingStudentId ? 'แก้ไขข้อมูลนักเรียน' : 'เพิ่มนักเรียนใหม่'}
                    </h3>
                    {editingStudentId && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-black text-amber-900 border border-amber-200">
                        {studentForm.studentCode ? `รหัส ${studentForm.studentCode}` : 'กำลังแก้ไข'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-bold text-slate-500">
                    {editingStudentId
                      ? `${studentForm.prefix || ''}${studentForm.firstName} ${studentForm.lastName}`.trim() || 'ข้อมูลนักเรียน'
                      : 'กรอกข้อมูลนักเรียนเพื่อบันทึกเข้าห้องเรียน'}
                  </p>
                </div>
              </div>
              <button
                className="grid h-9 w-9 place-items-center rounded-full bg-white text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition dark:bg-slate-800 dark:hover:bg-slate-700 cursor-pointer"
                onClick={() => resetStudentForm(studentForm.classroomId)}
                type="button"
                title="ปิดหน้าต่าง"
              >
                ✕
              </button>
            </div>

            {/* Modal Body / Form */}
            <form className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6" onSubmit={handleStudentSubmit}>
              {/* หมวดที่ 1: ข้อมูลส่วนตัว & ประจำตัว */}
              <div className="rounded-2xl border border-amber-200/70 bg-gradient-to-b from-amber-50/30 to-white p-5 shadow-2xs dark:border-amber-900/40 dark:bg-slate-850">
                <div className="flex items-center gap-2.5 pb-3 mb-4 border-b border-amber-100 dark:border-amber-900/30">
                  <div className="grid h-8 w-8 place-items-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-400">
                    <UserRound size={17} />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-900 dark:text-white">
                      ข้อมูลส่วนตัว & ประจำตัว
                    </h4>
                    <p className="text-[11px] font-bold text-slate-400">
                      ห้องเรียน รหัสประจำตัว เลขบัตรประชาชน และข้อมูลส่วนบุคคล
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  {/* แถวที่ 1: ห้องเรียน, รหัสนักเรียน, เลขบัตรประชาชน */}
                  <div className="grid gap-3 sm:grid-cols-1 md:grid-cols-3">
                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="flex items-center gap-1 font-bold">
                        ห้องเรียน <span className="text-rose-500 font-bold">*</span>
                      </span>
                      <select
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, classroomId: e.target.value }))}
                        value={studentForm.classroomId}
                      >
                        {activeClassrooms.map((cls) => (
                          <option key={cls.id} value={cls.id}>
                            {cls.name} {cls.academic_year ? `(${cls.academic_year})` : ''}
                          </option>
                        ))}
                        {activeClassrooms.length === 0 ? <option value="">สร้างจากห้องเรียนปัจจุบัน</option> : null}
                      </select>
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">รหัสประจำตัวนักเรียน</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, studentCode: e.target.value }))}
                        placeholder="เช่น 2428 หรือ 001"
                        value={studentForm.studentCode}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">เลขบัตรประชาชน (13 หลัก)</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold font-mono tracking-wider bg-white dark:bg-slate-800"
                        maxLength={13}
                        onChange={(e) => setStudentForm((c) => ({ ...c, citizenId: e.target.value }))}
                        placeholder="1330501xxxxxx"
                        value={studentForm.citizenId}
                      />
                    </label>
                  </div>

                  {/* แถวที่ 2: คำนำหน้า, ชื่อจริง, นามสกุล, ชื่อเล่น */}
                  <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-12">
                    <label className="col-span-2 lg:col-span-2 flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">คำนำหน้า</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, prefix: e.target.value }))}
                        placeholder="ด.ช. / ด.ญ."
                        value={studentForm.prefix}
                      />
                    </label>

                    <label className="col-span-2 sm:col-span-1 lg:col-span-4 flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="flex items-center gap-1 font-bold">
                        ชื่อนักเรียน <span className="text-rose-500 font-bold">*</span>
                      </span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, firstName: e.target.value }))}
                        placeholder="ชื่อจริง"
                        required
                        value={studentForm.firstName}
                      />
                    </label>

                    <label className="col-span-2 sm:col-span-1 lg:col-span-4 flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="flex items-center gap-1 font-bold">
                        นามสกุล <span className="text-rose-500 font-bold">*</span>
                      </span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, lastName: e.target.value }))}
                        placeholder="นามสกุล"
                        required
                        value={studentForm.lastName}
                      />
                    </label>

                    <label className="col-span-2 lg:col-span-2 flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">ชื่อเล่น</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, nickname: e.target.value }))}
                        placeholder="ชื่อเล่น"
                        value={studentForm.nickname}
                      />
                    </label>
                  </div>

                  {/* แถวที่ 3: เพศ, วันเกิด, เบอร์โทรศัพท์นักเรียน */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">เพศ</span>
                      <select
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) =>
                          setStudentForm((c) => ({
                            ...c,
                            gender: e.target.value as NonNullable<StudentRow['gender']>,
                          }))
                        }
                        value={studentForm.gender}
                      >
                        <option value="unspecified">ไม่ระบุ</option>
                        <option value="male">ชาย</option>
                        <option value="female">หญิง</option>
                      </select>
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">วันเกิด (ปฏิทินไทย)</span>
                      <ThaiDatePicker
                        className="h-10 text-sm"
                        onValueChange={(value) => setStudentForm((current) => ({ ...current, birthDate: value }))}
                        value={studentForm.birthDate}
                        variant="birthdate"
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="flex items-center gap-1.5 font-bold">
                        <Phone size={13} className="text-teal-600" /> เบอร์โทรศัพท์นักเรียน
                      </span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, studentPhone: e.target.value }))}
                        placeholder="08X-XXX-XXXX"
                        type="tel"
                        value={studentForm.studentPhone}
                      />
                    </label>
                  </div>

                  {/* แถวที่ 4: สัญชาติ, เชื้อชาติ, ศาสนา */}
                  <div className="grid gap-3 sm:grid-cols-3 pt-1">
                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold text-slate-500 dark:text-slate-400">สัญชาติ</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-semibold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, nationality: e.target.value }))}
                        placeholder="ไทย"
                        value={studentForm.nationality}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold text-slate-500 dark:text-slate-400">เชื้อชาติ</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-semibold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, ethnicity: e.target.value }))}
                        placeholder="ไทย"
                        value={studentForm.ethnicity}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold text-slate-500 dark:text-slate-400">ศาสนา</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-semibold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, religion: e.target.value }))}
                        placeholder="พุทธ / คริสต์ / อิสลาม"
                        value={studentForm.religion}
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* หมวดที่ 2: ข้อมูลผู้ปกครอง & ครอบครัว */}
              <div className="rounded-2xl border border-sky-200/70 bg-gradient-to-b from-sky-50/30 to-white p-5 shadow-2xs dark:border-sky-900/40 dark:bg-slate-850">
                <div className="flex items-center justify-between pb-3 mb-4 border-b border-sky-100 dark:border-sky-900/30">
                  <div className="flex items-center gap-2.5">
                    <div className="grid h-8 w-8 place-items-center rounded-xl bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-400">
                      <Users size={17} />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">
                        ข้อมูลผู้ปกครอง & ครอบครัว
                      </h4>
                      <p className="text-[11px] font-bold text-slate-400">
                        ผู้ปกครองหลักที่ติดต่อได้ และข้อมูลบิดา-มารดา (DMC)
                      </p>
                    </div>
                  </div>
                </div>

                {/* การ์ดผู้ปกครองหลัก */}
                <div className="rounded-xl border border-sky-200/80 bg-white/80 p-4 shadow-2xs dark:border-sky-900/50 dark:bg-slate-800/80">
                  <div className="text-xs font-black text-sky-950 dark:text-sky-300 mb-3 flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-full bg-sky-500"></span>
                    <span>ผู้ปกครองหลัก</span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">คำนำหน้า</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, guardianPrefix: e.target.value }))}
                        placeholder="นาย / นาง / นางสาว"
                        value={studentForm.guardianPrefix}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">ชื่อผู้ปกครอง</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, guardianFirstName: e.target.value }))}
                        placeholder="ชื่อผู้ปกครอง"
                        value={studentForm.guardianFirstName}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">นามสกุลผู้ปกครอง</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, guardianLastName: e.target.value }))}
                        placeholder="นามสกุล"
                        value={studentForm.guardianLastName}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">ความสัมพันธ์</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, guardianRelation: e.target.value }))}
                        placeholder="เช่น มารดา, บิดา, ป้า"
                        value={studentForm.guardianRelation}
                      />
                    </label>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="flex items-center gap-1.5 font-bold text-sky-900 dark:text-sky-300">
                        <Phone size={13} className="text-sky-600" /> เบอร์โทรศัพท์ผู้ปกครอง
                      </span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800 text-sky-950 dark:text-sky-100"
                        onChange={(e) => setStudentForm((c) => ({ ...c, guardianPhone: e.target.value }))}
                        placeholder="08X-XXX-XXXX"
                        type="tel"
                        value={studentForm.guardianPhone}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">อาชีพผู้ปกครอง</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, guardianOccupation: e.target.value }))}
                        placeholder="เช่น รับจ้าง, ค้าขาย, เกษตรกรรม"
                        value={studentForm.guardianOccupation}
                      />
                    </label>
                  </div>
                </div>

                {/* บิดา & มารดา (DMC) Toggle & Form */}
                <div className="mt-4 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowParentsForm((prev) => !prev)}
                    className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-white px-3.5 py-2 text-xs font-bold text-sky-900 hover:bg-sky-50 transition cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300"
                  >
                    {showParentsForm ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    <span>{showParentsForm ? 'ซ่อนข้อมูลบิดา-มารดา (DMC)' : 'แสดง/แก้ไขข้อมูลบิดา-มารดา (DMC)'}</span>
                    {(studentForm.fatherFirstName || studentForm.motherFirstName) && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                        มีข้อมูล
                      </span>
                    )}
                  </button>

                  {showParentsForm && (
                    <div className="mt-3 grid gap-4 lg:grid-cols-2 pt-1 animate-fadeIn">
                      {/* บิดา */}
                      <div className="rounded-xl border border-slate-200/80 bg-white/90 p-4 shadow-2xs dark:border-slate-700 dark:bg-slate-800/60">
                        <span className="text-xs font-black text-slate-800 dark:text-slate-200 block mb-3">
                          👨 ข้อมูลบิดา (DMC)
                        </span>
                        <div className="space-y-3">
                          <div className="grid grid-cols-12 gap-2">
                            <label className="col-span-4 flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              <span>คำนำหน้า</span>
                              <input
                                className="nexus-field h-9 px-2.5 text-xs font-bold bg-white dark:bg-slate-800"
                                onChange={(e) => setStudentForm((c) => ({ ...c, fatherPrefix: e.target.value }))}
                                placeholder="นาย"
                                value={studentForm.fatherPrefix}
                              />
                            </label>
                            <label className="col-span-8 flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              <span>ชื่อบิดา</span>
                              <input
                                className="nexus-field h-9 px-2.5 text-xs font-bold bg-white dark:bg-slate-800"
                                onChange={(e) => setStudentForm((c) => ({ ...c, fatherFirstName: e.target.value }))}
                                placeholder="ชื่อบิดา"
                                value={studentForm.fatherFirstName}
                              />
                            </label>
                          </div>
                          <div className="grid sm:grid-cols-2 gap-2">
                            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              <span>นามสกุลบิดา</span>
                              <input
                                className="nexus-field h-9 px-2.5 text-xs font-bold bg-white dark:bg-slate-800"
                                onChange={(e) => setStudentForm((c) => ({ ...c, fatherLastName: e.target.value }))}
                                placeholder="นามสกุล"
                                value={studentForm.fatherLastName}
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              <span>อาชีพบิดา</span>
                              <input
                                className="nexus-field h-9 px-2.5 text-xs font-bold bg-white dark:bg-slate-800"
                                onChange={(e) => setStudentForm((c) => ({ ...c, fatherOccupation: e.target.value }))}
                                placeholder="เช่น เกษตรกรรม"
                                value={studentForm.fatherOccupation}
                              />
                            </label>
                          </div>
                        </div>
                      </div>

                      {/* มารดา */}
                      <div className="rounded-xl border border-slate-200/80 bg-white/90 p-4 shadow-2xs dark:border-slate-700 dark:bg-slate-800/60">
                        <span className="text-xs font-black text-slate-800 dark:text-slate-200 block mb-3">
                          👩 ข้อมูลมารดา (DMC)
                        </span>
                        <div className="space-y-3">
                          <div className="grid grid-cols-12 gap-2">
                            <label className="col-span-4 flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              <span>คำนำหน้า</span>
                              <input
                                className="nexus-field h-9 px-2.5 text-xs font-bold bg-white dark:bg-slate-800"
                                onChange={(e) => setStudentForm((c) => ({ ...c, motherPrefix: e.target.value }))}
                                placeholder="นาง / น.ส."
                                value={studentForm.motherPrefix}
                              />
                            </label>
                            <label className="col-span-8 flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              <span>ชื่อมารดา</span>
                              <input
                                className="nexus-field h-9 px-2.5 text-xs font-bold bg-white dark:bg-slate-800"
                                onChange={(e) => setStudentForm((c) => ({ ...c, motherFirstName: e.target.value }))}
                                placeholder="ชื่อมารดา"
                                value={studentForm.motherFirstName}
                              />
                            </label>
                          </div>
                          <div className="grid sm:grid-cols-2 gap-2">
                            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              <span>นามสกุลมารดา</span>
                              <input
                                className="nexus-field h-9 px-2.5 text-xs font-bold bg-white dark:bg-slate-800"
                                onChange={(e) => setStudentForm((c) => ({ ...c, motherLastName: e.target.value }))}
                                placeholder="นามสกุล"
                                value={studentForm.motherLastName}
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                              <span>อาชีพมารดา</span>
                              <input
                                className="nexus-field h-9 px-2.5 text-xs font-bold bg-white dark:bg-slate-800"
                                onChange={(e) => setStudentForm((c) => ({ ...c, motherOccupation: e.target.value }))}
                                placeholder="เช่น ค้าขาย"
                                value={studentForm.motherOccupation}
                              />
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* หมวดที่ 3: สุขภาพ & กายภาพ */}
              <div className="rounded-2xl border border-rose-200/70 bg-gradient-to-b from-rose-50/30 to-white p-5 shadow-2xs dark:border-rose-900/40 dark:bg-slate-850">
                <div className="flex items-center gap-2.5 pb-3 mb-4 border-b border-rose-100 dark:border-rose-900/30">
                  <div className="grid h-8 w-8 place-items-center rounded-xl bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-400">
                    <HeartPulse size={17} />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-900 dark:text-white">
                      สุขภาพ & การเจริญเติบโต
                    </h4>
                    <p className="text-[11px] font-bold text-slate-400">
                      ส่วนสูง น้ำหนัก ดัชนีมวลกาย และหมู่เลือด
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
                  <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span className="font-bold">ส่วนสูง (ซม.)</span>
                    <input
                      className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                      onChange={(e) => setStudentForm((c) => ({ ...c, heightCm: e.target.value }))}
                      placeholder="เช่น 146"
                      value={studentForm.heightCm}
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span className="font-bold">น้ำหนัก (กก.)</span>
                    <input
                      className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                      onChange={(e) => setStudentForm((c) => ({ ...c, weightKg: e.target.value }))}
                      placeholder="เช่น 36"
                      value={studentForm.weightKg}
                    />
                  </label>

                  <div className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span className="font-bold text-slate-500 dark:text-slate-400">ดัชนีมวลกาย (BMI)</span>
                    <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800">
                      {(() => {
                        const bmiInfo = calculateBmi(studentForm.weightKg, studentForm.heightCm);
                        if (bmiInfo) {
                          return (
                            <span className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-xs font-black border ${bmiInfo.tone}`}>
                              <span>{bmiInfo.value}</span>
                              <span className="text-[10px] font-bold hidden sm:inline">({bmiInfo.label})</span>
                            </span>
                          );
                        }
                        return <span className="text-[11px] font-medium text-slate-400">คำนวณอัตโนมัติ</span>;
                      })()}
                    </div>
                  </div>

                  <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span className="font-bold">หมู่เลือด</span>
                    <select
                      className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                      onChange={(e) => setStudentForm((c) => ({ ...c, bloodType: e.target.value }))}
                      value={studentForm.bloodType}
                    >
                      <option value="">ไม่ระบุ</option>
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="O">O</option>
                      <option value="AB">AB</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* หมวดที่ 4: ที่อยู่ตามทะเบียนราษฎร์ (DMC) */}
              <div className="rounded-2xl border border-emerald-200/70 bg-gradient-to-b from-emerald-50/30 to-white p-5 shadow-2xs dark:border-emerald-900/40 dark:bg-slate-850">
                <div className="flex items-center gap-2.5 pb-3 mb-4 border-b border-emerald-100 dark:border-emerald-900/30">
                  <div className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400">
                    <MapPin size={17} />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-900 dark:text-white">
                      ที่อยู่ตามทะเบียนราษฎร์ (DMC)
                    </h4>
                    <p className="text-[11px] font-bold text-slate-400">
                      ข้อมูลที่อยู่ตามทะเบียนบ้านที่ระบุในฐานข้อมูล DMC
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">บ้านเลขที่</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, houseNo: e.target.value }))}
                        placeholder="เช่น 163"
                        value={studentForm.houseNo}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">หมู่ที่</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, villageNo: e.target.value }))}
                        placeholder="เช่น 4"
                        value={studentForm.villageNo}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">ถนน / ซอย</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, roadOrSoi: e.target.value }))}
                        placeholder="เช่น ซอย 5 หรือ สุขุมวิท"
                        value={studentForm.roadOrSoi}
                      />
                    </label>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">ตำบล / แขวง</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, subdistrict: e.target.value }))}
                        placeholder="เช่น กันทรารมย์"
                        value={studentForm.subdistrict}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">อำเภอ / เขต</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, district: e.target.value }))}
                        placeholder="เช่น ขุขันธ์"
                        value={studentForm.district}
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="font-bold">จังหวัด</span>
                      <input
                        className="nexus-field h-10 px-3 text-sm font-bold bg-white dark:bg-slate-800"
                        onChange={(e) => setStudentForm((c) => ({ ...c, province: e.target.value }))}
                        placeholder="เช่น ศรีสะเกษ"
                        value={studentForm.province}
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Modal Footer Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/80 px-4 py-3.5 -mx-4 -mb-4 sm:-mx-6 sm:-mb-6 rounded-b-3xl dark:border-slate-800 dark:bg-slate-800/60">
                <span className="text-xs font-bold text-slate-400">
                  เครื่องหมาย <span className="text-rose-500 font-bold">*</span> จำเป็นต้องกรอก
                </span>
                <div className="flex items-center gap-3">
                  <button
                    className="inline-flex h-11 items-center justify-center rounded-2xl border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 hover:bg-slate-100 transition cursor-pointer dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300"
                    onClick={() => resetStudentForm(studentForm.classroomId)}
                    type="button"
                  >
                    ยกเลิก
                  </button>
                  <button
                    className={`inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-6 text-sm font-black transition hover:-translate-y-0.5 cursor-pointer shadow-sm ${
                      editingStudentId
                        ? 'bg-amber-600 text-white hover:bg-amber-700 shadow-amber-500/20'
                        : 'bg-[#2F7D5B] text-white hover:bg-[#27684c] shadow-emerald-500/20'
                    } disabled:opacity-50`}
                    disabled={isSubmitting || !canWriteRoster}
                    type="submit"
                  >
                    <Save size={18} aria-hidden="true" />
                    {isSubmitting ? 'กำลังบันทึก...' : editingStudentId ? 'บันทึกการแก้ไข' : 'บันทึกข้อมูลนักเรียน'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Interactive Modal Popup for Adding Classroom */}
      {isClassroomModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-fadeIn"
          onClick={() => setIsClassroomModalOpen(false)}
          role="presentation"
        >
          <div
            className="relative flex w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-900/10 dark:bg-slate-900"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="classroom-add-modal-title"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-800/80">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-2xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <School size={20} aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-base font-black text-slate-950 dark:text-white" id="classroom-add-modal-title">
                    เพิ่มห้องเรียนใหม่
                  </h3>
                  <p className="text-xs font-bold text-slate-500">
                    สร้างห้องเรียนใหม่สำหรับปีการศึกษานี้
                  </p>
                </div>
              </div>
              <button
                className="grid h-8 w-8 place-items-center rounded-full bg-white text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition dark:bg-slate-800 dark:hover:bg-slate-700"
                onClick={() => setIsClassroomModalOpen(false)}
                type="button"
                title="ปิดหน้าต่าง"
              >
                ✕
              </button>
            </div>

            {/* Modal Body / Form */}
            <form className="p-6" onSubmit={handleCreateClassroom}>
              <div className="grid gap-4">
                <label className="grid gap-1.5 text-xs font-black text-slate-700 dark:text-slate-300">
                  ชื่อห้องเรียน <span className="text-rose-500">*</span>
                  <input
                    className="nexus-field h-11 px-3 text-sm font-bold"
                    onChange={(event) => setClassroomName(event.target.value)}
                    placeholder="เช่น ป.5/2 หรือ อนุบาล 2"
                    required
                    value={classroomName}
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="grid gap-1.5 text-xs font-black text-slate-700 dark:text-slate-300">
                    ระดับชั้น
                    <input
                      className="nexus-field h-11 px-3 text-sm font-bold"
                      onChange={(event) => setGradeLevel(event.target.value)}
                      placeholder="เช่น ป.5"
                      value={gradeLevel}
                    />
                  </label>
                  <label className="grid gap-1.5 text-xs font-black text-slate-700 dark:text-slate-300">
                    ปีการศึกษา
                    <input
                      className="nexus-field h-11 px-3 text-sm font-bold"
                      onChange={(event) => setAcademicYear(event.target.value)}
                      placeholder="เช่น 2569"
                      value={academicYear}
                    />
                  </label>
                </div>
              </div>

              {/* Modal Footer Buttons */}
              <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-black text-slate-700 hover:bg-slate-100 transition dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  onClick={() => setIsClassroomModalOpen(false)}
                  type="button"
                >
                  ยกเลิก
                </button>
                <button
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#2F7D5B] px-5 text-xs font-black text-white hover:bg-[#27684c] shadow-sm transition disabled:opacity-50"
                  disabled={isSubmitting || classroomLimitReached || !canManageWorkspace(session.profile.role)}
                  type="submit"
                >
                  <School size={15} aria-hidden="true" />
                  {isSubmitting ? 'กำลังบันทึก...' : 'เพิ่มห้องเรียน'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Student Details Popup Modal */}
      {viewingStudent ? (() => {
        const student = viewingStudent;
        const metadata = student.metadata || {};
        const dmcAddress = objectValue(metadata.dmc_address);
        const dmcGuardian = objectValue(metadata.dmc_guardian);
        const healthFlags = student.health_flags || {};
        const studentGuardians = guardians.filter((item) => item.student_id === student.id);
        const primaryGuardian = studentGuardians.find((item) => item.is_primary) || studentGuardians[0] || null;
        const studentClassroom = classrooms.find((c) => c.id === student.classroom_id);
        const guardianPhone = primaryGuardian?.phone || textValue(student.metadata?.guardian_phone) || '';
        const studentPhone = textValue(metadata.contact_phone);
        const bmi = calculateBmi(textValue(healthFlags.weight_kg), textValue(healthFlags.height_cm));
        const age = calculateAge(student.birth_date);
        const gender = getStudentGender(student);

        const dmcFather = objectValue(metadata.dmc_father);
        const dmcMother = objectValue(metadata.dmc_mother);

        // วันเกิดรูปแบบปฏิทินไทย เช่น 31 พฤษภาคม 2558
        const thaiBirthDate = student.birth_date ? formatThaiOfficialDate(student.birth_date) : '-';

        // จัดรูปแบบเลขบัตรประชาชน 13 หลักให้อ่านง่าย (X-XXXX-XXXXX-XX-X)
        const rawCitizenId = textValue(metadata.dmc_id_card) || '';
        const formattedCitizenId = (() => {
          const digits = rawCitizenId.replace(/\D/g, '');
          if (digits.length === 13) {
            return `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`;
          }
          return rawCitizenId || '-';
        })();

        const guardianDisplayName = [
          textValue(dmcGuardian.prefix),
          textValue(dmcGuardian.first_name),
          textValue(dmcGuardian.last_name),
        ].filter(Boolean).join(' ') || primaryGuardian?.display_name || '-';

        const guardianOccupation = textValue(dmcGuardian.occupation);
        const guardianRelation = textValue(dmcGuardian.relation) || textValue(metadata.parent_relation) || 'ผู้ปกครอง';

        const fatherDisplayName = [
          textValue(dmcFather.prefix),
          textValue(dmcFather.first_name),
          textValue(dmcFather.last_name),
        ].filter(Boolean).join(' ') || textValue(metadata.father_name) || '';
        const fatherOccupation = textValue(dmcFather.occupation);

        const motherDisplayName = [
          textValue(dmcMother.prefix),
          textValue(dmcMother.first_name),
          textValue(dmcMother.last_name),
        ].filter(Boolean).join(' ') || textValue(metadata.mother_name) || '';
        const motherOccupation = textValue(dmcMother.occupation);

        const addressString = [
          textValue(dmcAddress.house_no) ? `บ้านเลขที่ ${textValue(dmcAddress.house_no)}` : '',
          textValue(dmcAddress.village_no) ? `หมู่ ${textValue(dmcAddress.village_no)}` : '',
          textValue(dmcAddress.road_or_soi) ? `ถ./ซอย ${textValue(dmcAddress.road_or_soi)}` : '',
          textValue(dmcAddress.subdistrict) ? `ต./แขวง ${textValue(dmcAddress.subdistrict)}` : '',
          textValue(dmcAddress.district) ? `อ./เขต ${textValue(dmcAddress.district)}` : '',
          textValue(dmcAddress.province) ? `จ.${textValue(dmcAddress.province)}` : '',
        ].filter(Boolean).join(' ') || '-';

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-sm animate-fadeIn"
            onClick={() => setViewingStudent(null)}
            role="presentation"
          >
            <div
              className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-900/10 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="student-detail-modal-title"
            >
              {/* Header */}
              <div className="relative border-b border-slate-100 bg-gradient-to-r from-emerald-50/90 via-teal-50/70 to-sky-50/80 px-6 py-5 dark:border-slate-800 dark:from-slate-850 dark:to-slate-900">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    {getStudentAvatarFileId(student) || canWriteRoster ? (
                      <StudentAvatar
                        avatarFileId={getStudentAvatarFileId(student)}
                        editable={canWriteRoster}
                        firstName={student.first_name}
                        lastName={student.last_name}
                        onUploadFile={(file) => handleUploadStudentAvatar(student, file)}
                        size="lg"
                        workspaceId={session.workspace?.id}
                      />
                    ) : (
                      <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl shadow-md border ${
                        gender === 'female'
                          ? 'bg-rose-50 text-rose-700 border-rose-200 ring-4 ring-rose-100/60'
                          : gender === 'male'
                          ? 'bg-sky-50 text-sky-700 border-sky-200 ring-4 ring-sky-100/60'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200 ring-4 ring-emerald-100/60'
                      }`}>
                        <span className="text-3xl select-none leading-none" role="img" aria-label={gender === 'female' ? 'นักเรียนหญิง' : gender === 'male' ? 'นักเรียนชาย' : 'นักเรียน'}>
                          {gender === 'female' ? '👧' : gender === 'male' ? '👦' : '🧑'}
                        </span>
                      </div>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xl font-black text-slate-950 dark:text-white" id="student-detail-modal-title">
                          {student.first_name} {student.last_name}
                        </h3>
                        {student.nickname ? (
                          <span className="rounded-full bg-amber-100/90 px-2.5 py-0.5 text-xs font-black text-amber-900 border border-amber-200 shadow-2xs">
                            น้อง{student.nickname.replace(/^น้อง/, '')}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-lg bg-white/95 px-2.5 py-0.5 font-mono font-black text-slate-700 shadow-2xs border border-slate-200/80 dark:bg-slate-800 dark:text-slate-300">
                          รหัส: {student.student_code || '-'}
                        </span>
                        <span className="rounded-lg bg-emerald-100/80 px-2.5 py-0.5 font-black text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-400">
                          ห้อง: {studentClassroom?.name || 'ยังไม่ผูกห้อง'}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 font-black text-emerald-800 border border-emerald-200/80">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          {statusLabels[student.status]}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition dark:bg-slate-800 dark:hover:bg-slate-700 shadow-2xs border border-slate-200/60 cursor-pointer"
                    onClick={() => setViewingStudent(null)}
                    type="button"
                    title="ปิดหน้าต่าง"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
                {/* หมวดที่ 1: ข้อมูลส่วนตัว & ประจำตัว */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4.5 shadow-2xs dark:border-slate-800 dark:bg-slate-850">
                  <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-100/80 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400">
                      <UserRound size={15} />
                    </div>
                    <span className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      ข้อมูลส่วนตัว & ประจำตัว
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    {/* เลขบัตรประชาชน */}
                    <div className="rounded-xl bg-slate-50/80 p-2.5 border border-slate-200/60 dark:bg-slate-800/50 dark:border-slate-700/60">
                      <span className="text-slate-400 block font-medium text-[11px]">เลขประจำตัวประชาชน</span>
                      <strong className="mt-0.5 block text-slate-900 dark:text-slate-100 font-mono text-xs font-black tracking-wide">
                        {formattedCitizenId}
                      </strong>
                    </div>

                    {/* วันเกิด / อายุ (ปฏิทินไทย) */}
                    <div className="rounded-xl bg-amber-50/60 p-2.5 border border-amber-200/60 dark:bg-amber-950/20 dark:border-amber-900/40">
                      <span className="text-amber-800/80 dark:text-amber-400 block font-medium text-[11px]">วันเกิด / อายุ (ปฏิทินไทย)</span>
                      <div className="mt-0.5">
                        <strong className="block text-slate-900 dark:text-slate-100 font-black text-xs">
                          {thaiBirthDate}
                        </strong>
                        {age && (
                          <span className="mt-1 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900 border border-amber-200/80">
                            อายุ {age}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* เพศ */}
                    <div className="rounded-xl bg-slate-50/80 p-2.5 border border-slate-200/60 dark:bg-slate-800/50 dark:border-slate-700/60">
                      <span className="text-slate-400 block font-medium text-[11px]">เพศ</span>
                      <div className="mt-1">
                        <span className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-[11px] font-black border ${
                          gender === 'female'
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : gender === 'male'
                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}>
                          {gender === 'female' ? '👧 หญิง' : gender === 'male' ? '👦 ชาย' : '🧑 ไม่ระบุ'}
                        </span>
                      </div>
                    </div>

                    {/* สัญชาติ / เชื้อชาติ */}
                    <div className="rounded-xl bg-slate-50/80 p-2.5 border border-slate-200/60 dark:bg-slate-800/50 dark:border-slate-700/60">
                      <span className="text-slate-400 block font-medium text-[11px]">สัญชาติ / เชื้อชาติ</span>
                      <strong className="mt-0.5 block text-slate-800 dark:text-slate-200 font-black">
                        {textValue(metadata.dmc_nationality) || 'ไทย'} / {textValue(metadata.dmc_ethnicity) || 'ไทย'}
                      </strong>
                    </div>

                    {/* ศาสนา */}
                    <div className="rounded-xl bg-slate-50/80 p-2.5 border border-slate-200/60 dark:bg-slate-800/50 dark:border-slate-700/60">
                      <span className="text-slate-400 block font-medium text-[11px]">ศาสนา</span>
                      <strong className="mt-0.5 block text-slate-800 dark:text-slate-200 font-black">
                        {textValue(metadata.dmc_religion) || 'พุทธ'}
                      </strong>
                    </div>

                    {/* สถานะการดูแล */}
                    <div className="rounded-xl bg-slate-50/80 p-2.5 border border-slate-200/60 dark:bg-slate-800/50 dark:border-slate-700/60">
                      <span className="text-slate-400 block font-medium text-[11px]">สถานะการดูแล</span>
                      <div className="mt-1">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-black text-emerald-800 border border-emerald-200/80">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          {getCareLabel(student.care_flags)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* หมวดที่ 2: ข้อมูลติดต่อ & ครอบครัว */}
                <div className="rounded-2xl border border-teal-200/80 bg-gradient-to-b from-teal-50/40 to-white p-4.5 shadow-2xs dark:border-teal-900/60 dark:bg-slate-850">
                  <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-teal-100 dark:border-teal-900/40">
                    <div className="grid h-7 w-7 place-items-center rounded-lg bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-400">
                      <Phone size={15} />
                    </div>
                    <span className="text-xs font-black uppercase tracking-wider text-teal-950 dark:text-teal-300">
                      ข้อมูลติดต่อ & ครอบครัว
                    </span>
                  </div>

                  {/* ผู้ปกครองหลัก Card */}
                  <div className="rounded-xl bg-white p-3.5 border border-teal-200/70 shadow-2xs dark:bg-slate-800 dark:border-slate-700">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-slate-400 text-[11px] font-bold">ผู้ปกครองหลัก:</span>
                          <strong className="text-sm font-black text-slate-900 dark:text-white">
                            {guardianDisplayName}
                          </strong>
                          <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-black text-teal-900 border border-teal-200 dark:bg-teal-950 dark:text-teal-300">
                            {guardianRelation}
                          </span>
                        </div>
                        {guardianOccupation && (
                          <p className="mt-1 text-xs text-slate-500 font-medium">
                            อาชีพ: {guardianOccupation}
                          </p>
                        )}
                      </div>

                      {/* Phone & Call Button */}
                      <div className="flex items-center gap-2 shrink-0">
                        {guardianPhone ? (
                          <a
                            href={`tel:${guardianPhone}`}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-black text-white hover:bg-emerald-700 shadow-sm transition active:scale-95 cursor-pointer"
                          >
                            <PhoneCall size={13} />
                            <span className="font-mono font-black">{guardianPhone}</span>
                            <span className="text-[10px] bg-emerald-700 px-1.5 py-0.5 rounded-md ml-0.5">โทรออก</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500">
                            ยังไม่มีเบอร์ติดต่อ
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Subgrid: บิดา, มารดา, เบอร์ส่วนตัวนักเรียน */}
                  <div className="mt-2.5 grid sm:grid-cols-3 gap-2.5 text-xs">
                    {/* บิดา */}
                    <div className="rounded-xl bg-white/90 p-2.5 border border-teal-100/80 shadow-2xs dark:bg-slate-800 dark:border-slate-700">
                      <span className="text-slate-400 block font-medium text-[11px]">บิดา</span>
                      <strong className="mt-0.5 block text-slate-800 dark:text-slate-200 font-bold truncate">
                        {fatherDisplayName || '-'}
                      </strong>
                      {fatherOccupation && (
                        <span className="text-[11px] text-slate-500 block truncate">
                          ({fatherOccupation})
                        </span>
                      )}
                    </div>

                    {/* มารดา */}
                    <div className="rounded-xl bg-white/90 p-2.5 border border-teal-100/80 shadow-2xs dark:bg-slate-800 dark:border-slate-700">
                      <span className="text-slate-400 block font-medium text-[11px]">มารดา</span>
                      <strong className="mt-0.5 block text-slate-800 dark:text-slate-200 font-bold truncate">
                        {motherDisplayName || '-'}
                      </strong>
                      {motherOccupation && (
                        <span className="text-[11px] text-slate-500 block truncate">
                          ({motherOccupation})
                        </span>
                      )}
                    </div>

                    {/* เบอร์โทรศัพท์นักเรียน */}
                    <div className="rounded-xl bg-white/90 p-2.5 border border-teal-100/80 shadow-2xs dark:bg-slate-800 dark:border-slate-700">
                      <span className="text-slate-400 block font-medium text-[11px]">เบอร์ส่วนตัวนักเรียน</span>
                      <div className="mt-0.5 flex items-center justify-between">
                        <strong className="text-slate-800 dark:text-slate-200 font-mono text-xs font-black">
                          {studentPhone || 'ยังไม่มีเบอร์'}
                        </strong>
                        {studentPhone && (
                          <a
                            href={`tel:${studentPhone}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-0.5 text-[10px] font-black text-teal-700 hover:bg-teal-100 transition"
                          >
                            <PhoneCall size={11} /> โทร
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* หมวดที่ 3: สุขภาพ & กายภาพ */}
                <div className="rounded-2xl border border-rose-200/80 bg-gradient-to-b from-rose-50/30 to-white p-4.5 shadow-2xs dark:border-rose-900/60 dark:bg-slate-850">
                  <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-rose-100 dark:border-rose-900/40">
                    <div className="grid h-7 w-7 place-items-center rounded-lg bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-400">
                      <HeartPulse size={15} />
                    </div>
                    <span className="text-xs font-black uppercase tracking-wider text-rose-950 dark:text-rose-300">
                      สุขภาพ & กายภาพ
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    {/* ส่วนสูง */}
                    <div className="rounded-xl border border-slate-200/80 bg-white p-3 text-center shadow-2xs dark:bg-slate-800 dark:border-slate-700">
                      <span className="text-slate-400 block font-bold text-[11px]">ส่วนสูง</span>
                      <div className="mt-1 flex items-baseline justify-center gap-0.5">
                        <span className="text-lg font-black text-slate-900 dark:text-white">
                          {textValue(healthFlags.height_cm) || '-'}
                        </span>
                        {textValue(healthFlags.height_cm) && <span className="text-[11px] font-bold text-slate-500">ซม.</span>}
                      </div>
                    </div>

                    {/* น้ำหนัก */}
                    <div className="rounded-xl border border-slate-200/80 bg-white p-3 text-center shadow-2xs dark:bg-slate-800 dark:border-slate-700">
                      <span className="text-slate-400 block font-bold text-[11px]">น้ำหนัก</span>
                      <div className="mt-1 flex items-baseline justify-center gap-0.5">
                        <span className="text-lg font-black text-slate-900 dark:text-white">
                          {textValue(healthFlags.weight_kg) || '-'}
                        </span>
                        {textValue(healthFlags.weight_kg) && <span className="text-[11px] font-bold text-slate-500">กก.</span>}
                      </div>
                    </div>

                    {/* ดัชนีมวลกาย (BMI) */}
                    <div className="rounded-xl border border-slate-200/80 bg-white p-3 text-center shadow-2xs dark:bg-slate-800 dark:border-slate-700">
                      <span className="text-slate-400 block font-bold text-[11px]">ดัชนีมวลกาย (BMI)</span>
                      <div className="mt-1 flex flex-col items-center justify-center">
                        {bmi ? (
                          <>
                            <span className="text-lg font-black text-slate-900 dark:text-white">{bmi.value}</span>
                            <span className={`mt-0.5 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-black border ${bmi.tone}`}>
                              {bmi.label}
                            </span>
                          </>
                        ) : (
                          <span className="text-lg font-black text-slate-400">-</span>
                        )}
                      </div>
                    </div>

                    {/* หมู่เลือด */}
                    <div className="rounded-xl border border-slate-200/80 bg-white p-3 text-center shadow-2xs dark:bg-slate-800 dark:border-slate-700">
                      <span className="text-slate-400 block font-bold text-[11px]">หมู่เลือด</span>
                      <div className="mt-1 flex items-center justify-center">
                        <span className="text-lg font-black text-rose-700 dark:text-rose-400">
                          {textValue(healthFlags.blood_type) || '-'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* โรคประจำตัว / การแพ้ */}
                  {(textValue(healthFlags.congenital_disease) || textValue(healthFlags.allergies)) && (
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                      {textValue(healthFlags.congenital_disease) && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 font-bold text-amber-900">
                          ⚠️ โรคประจำตัว: {textValue(healthFlags.congenital_disease)}
                        </div>
                      )}
                      {textValue(healthFlags.allergies) && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 font-bold text-rose-900">
                          🚫 ประวัติแพ้ยา/อาหาร: {textValue(healthFlags.allergies)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* หมวดที่ 4: ที่อยู่ตามทะเบียนราษฎร์ (DMC) */}
                <div className="rounded-2xl border border-sky-200/80 bg-gradient-to-b from-sky-50/30 to-white p-4.5 shadow-2xs dark:border-sky-900/60 dark:bg-slate-850">
                  <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-sky-100 dark:border-sky-900/40">
                    <div className="flex items-center gap-2">
                      <div className="grid h-7 w-7 place-items-center rounded-lg bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-400">
                        <MapPin size={15} />
                      </div>
                      <span className="text-xs font-black uppercase tracking-wider text-sky-950 dark:text-sky-300">
                        ที่อยู่ตามทะเบียนราษฎร์ (DMC)
                      </span>
                    </div>

                    {addressString && addressString !== '-' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (navigator.clipboard) {
                            navigator.clipboard.writeText(addressString);
                            setNotice('คัดลอกที่อยู่เรียบร้อยแล้ว');
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-50 transition cursor-pointer dark:bg-slate-800 dark:border-slate-700 dark:text-sky-300"
                        title="คัดลอกที่อยู่"
                      >
                        <Copy size={12} />
                        <span>คัดลอก</span>
                      </button>
                    )}
                  </div>

                  <p className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-relaxed">
                    {addressString}
                  </p>
                </div>
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-850">
                <button
                  type="button"
                  onClick={() => setViewingStudent(null)}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-black text-slate-700 hover:bg-slate-100 transition dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  ปิดหน้าต่าง
                </button>

                <div className="flex items-center gap-2">
                  {canWriteRoster && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewingStudent;
                        setViewingStudent(null);
                        startEditStudent(target);
                      }}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-black text-amber-900 hover:bg-amber-100 transition shadow-2xs"
                    >
                      <Edit3 size={14} />
                      <span>แก้ไขข้อมูลนักเรียน</span>
                    </button>
                  )}
                  {guardianPhone ? (
                    <a
                      href={`tel:${guardianPhone}`}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#2F7D5B] px-5 text-xs font-black text-white hover:bg-[#27684c] shadow-sm transition"
                    >
                      <PhoneCall size={14} />
                      <span>โทรหาผู้ปกครอง</span>
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        );
      })() : null}
    </main>
  );
}
