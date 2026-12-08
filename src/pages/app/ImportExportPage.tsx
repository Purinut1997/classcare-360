import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Download,
  Eye,
  FileSpreadsheet,
  FileUp,
  Filter,
  HelpCircle,
  Info,
  Lightbulb,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import readXlsxFile from 'read-excel-file/browser';
import { ContextLink as Link } from '../../components/navigation/ContextLink';

import { exportTableToXlsxFile } from '../../lib/excelClipboard';
import { writeAuditLog } from '../../lib/auditLog';
import { getEffectivePlanCode, getWorkspaceLimitErrorMessage, planLabels, planLimits } from '../../lib/entitlements';
import { translateDatabaseError } from '../../lib/errorTranslator';
import {
  type ImportDmcClassOption,
  type ImportPreviewRow,
  extractGradeLevelLabel,
  findMatchingClassroom,
  parseGeneralExcelRows,
  parseWorkbookSheets,
} from '../../lib/studentImportParser';
import { purgeStudentsPermanently } from '../../lib/studentOperations';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';
import type { AppSessionContext } from '../../types/core';

interface ImportExportPageProps {
  session: AppSessionContext;
}

const isDevelopmentDemo =
  import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('demo');

interface ClassroomRow {
  id: string;
  name: string;
  status: 'active' | 'archived';
}

interface StudentExportRow {
  birth_date?: string | null;
  care_flags?: Record<string, unknown>;
  classroom_id: string | null;
  first_name: string;
  gender?: 'male' | 'female' | 'other' | 'unspecified';
  health_flags?: Record<string, unknown>;
  id: string;
  last_name: string;
  metadata?: Record<string, unknown>;
  nickname: string | null;
  status?: 'active' | 'transferred' | 'graduated' | 'inactive' | 'archived';
  student_code: string | null;
}

type RosterReviewClassification =
  | 'pending'
  | 'belongs_here'
  | 'duplicate'
  | 'wrong_workspace'
  | 'transferred'
  | 'graduated'
  | 'inactive';

type StudentImportMode = 'merge' | 'overwrite';
type OverwriteScope = 'target_rooms' | 'all_workspace';

interface StudentRosterReviewRow {
  classification: RosterReviewClassification;
  id: string;
  note: string | null;
  reviewed_at: string | null;
  student_id: string | null;
  workspace_id: string;
}

type PreviewRow = ImportPreviewRow;
type DmcClassOption = ImportDmcClassOption;

interface GuardianPreviewRow {
  consentStatus: 'pending' | 'granted' | 'revoked';
  createPortalInvite: boolean;
  errors: string[];
  guardianEmail: string;
  guardianName: string;
  guardianPhone: string;
  relation: string;
  rowNumber: number;
  studentCode: string;
  studentId: string | null;
  studentName: string;
  warnings: string[];
}

interface StudentInsertRow {
  birth_date?: string | null;
  care_flags?: Record<string, unknown>;
  classroom_id: string;
  first_name: string;
  gender?: 'male' | 'female' | 'other' | 'unspecified';
  health_flags?: Record<string, unknown>;
  last_name: string;
  metadata?: Record<string, unknown>;
  nickname: string | null;
  status: NonNullable<StudentExportRow['status']>;
  student_code: string | null;
  workspace_id: string;
}

const templateHeaders = ['student_code', 'first_name', 'last_name', 'nickname', 'classroom_name'];
const studentStatusLabels: Record<NonNullable<StudentExportRow['status']>, string> = {
  active: 'กำลังเรียน',
  archived: 'เก็บถาวร',
  graduated: 'จบแล้ว',
  inactive: 'พักใช้งาน',
  transferred: 'ย้ายออก',
};
const rosterReviewLabels: Record<RosterReviewClassification, string> = {
  pending: 'รอตรวจ',
  belongs_here: 'เป็นนักเรียนของโรงเรียนนี้',
  duplicate: 'ข้อมูลซ้ำ',
  wrong_workspace: 'มาจากอีกโรงเรียน',
  transferred: 'ย้ายออกแล้ว',
  graduated: 'จบการศึกษาแล้ว',
  inactive: 'พักใช้งาน',
};
const guardianTemplateHeaders = [
  'student_code',
  'relation',
  'guardian_name',
  'guardian_email',
  'guardian_phone',
  'consent_status',
  'create_portal_invite',
];

const demoClassrooms: ClassroomRow[] = [{ id: 'demo-classroom', name: 'ป.5/2', status: 'active' }];

const demoStudents: StudentExportRow[] = [
  { classroom_id: 'demo-classroom', first_name: 'ณัฐวุฒิ', id: 'demo-student-1', last_name: 'ใจดี', nickname: 'นัท', student_code: '001' },
  { classroom_id: 'demo-classroom', first_name: 'พิมพ์ชนก', id: 'demo-student-2', last_name: 'แสงทอง', nickname: 'พิม', student_code: '002' },
];

function escapeCsv(value: string | number | null) {
  const raw = String(value ?? '');
  const trimmed = raw.trimStart();
  const text =
    typeof value === 'string' && /^[=+\-@\t\r]/.test(trimmed) && !/^-?\d+(\.\d+)?$/.test(trimmed.trim())
      ? `'${raw}`
      : raw;
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function parseCsvLine(line: string) {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const nextChar = line[index + 1];

    if (char === '"' && inQuotes && nextChar === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      values.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  values.push(current.trim());
  return values;
}

function parseDelimitedTextToMatrix(text: string): unknown[][] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim().length > 0);
  return lines.map((line) => {
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    return parseCsvLine(line);
  });
}

function parsePastedRosterText(
  pastedText: string,
  existingCodes: Set<string>,
  defaultClassroomName = 'ป.5/1'
): PreviewRow[] {
  const rows = parseDelimitedTextToMatrix(pastedText);
  return parseGeneralExcelRows(rows, existingCodes, defaultClassroomName);
}

function parseBooleanCell(value: string) {
  return ['1', 'true', 'yes', 'y', 'invite', 'ส่ง', 'ใช่'].includes(value.trim().toLowerCase());
}

function normalizeConsent(value: string): GuardianPreviewRow['consentStatus'] {
  if (value === 'granted' || value === 'ยินยอมแล้ว') return 'granted';
  if (value === 'revoked' || value === 'ถอนยินยอม') return 'revoked';
  return 'pending';
}

function parseGuardianCsv(text: string, studentsByCode: Map<string, StudentExportRow>) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  const [headerLine, ...rows] = lines;
  const headers = parseCsvLine(headerLine || '').map((header) => header.trim());
  const seenPairs = new Set<string>();

  return rows.map((line, index) => {
    const values = parseCsvLine(line);
    const record = Object.fromEntries(headers.map((header, valueIndex) => [header, values[valueIndex] || '']));
    const studentCode = String(record.student_code || '').trim();
    const relation = String(record.relation || '').trim() || 'ผู้ปกครอง';
    const guardianName = String(record.guardian_name || '').trim();
    const guardianEmail = String(record.guardian_email || '').trim().toLowerCase();
    const guardianPhone = String(record.guardian_phone || '').trim();
    const student = studentCode ? studentsByCode.get(studentCode) : null;
    const pairKey = `${studentCode}:${guardianEmail || guardianPhone || guardianName}`;
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!studentCode) errors.push('ไม่มี student_code');
    if (!student) errors.push('ไม่พบนักเรียนตาม student_code');
    if (!guardianName) errors.push('ไม่มี guardian_name');
    if (!guardianEmail && !guardianPhone) warnings.push('ไม่มี email/phone อย่างน้อยควรมีช่องทางติดต่อ');
    if (guardianEmail && !guardianEmail.includes('@')) errors.push('guardian_email ไม่ถูกต้อง');
    if (seenPairs.has(pairKey)) warnings.push('ข้อมูลผู้ปกครองซ้ำในไฟล์เดียวกัน');
    seenPairs.add(pairKey);

    return {
      consentStatus: normalizeConsent(String(record.consent_status || 'pending').trim()),
      createPortalInvite: parseBooleanCell(String(record.create_portal_invite || '')),
      errors,
      guardianEmail,
      guardianName,
      guardianPhone,
      relation,
      rowNumber: index + 2,
      studentCode,
      studentId: student?.id || null,
      studentName: student ? `${student.first_name} ${student.last_name}` : '-',
      warnings,
    };
  });
}

function downloadText(filename: string, content: string, mimeType: string) {
  const blob = new Blob([`\uFEFF${content}`], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportExportPage({ session }: ImportExportPageProps) {
  const useRealBackend = Boolean(supabase) && !isDevelopmentDemo;
  const dmcFileInputRef = useRef<HTMLInputElement | null>(null);
  const guardianCsvInputRef = useRef<HTMLInputElement | null>(null);
  const previewSectionRef = useRef<HTMLDivElement | null>(null);
  const [classrooms, setClassrooms] = useState<ClassroomRow[]>(demoClassrooms);
  const [students, setStudents] = useState<StudentExportRow[]>(demoStudents);
  const [rosterReviews, setRosterReviews] = useState<StudentRosterReviewRow[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [dmcRows, setDmcRows] = useState<PreviewRow[]>([]);
  const [dmcClassOptions, setDmcClassOptions] = useState<DmcClassOption[]>([]);
  const [selectedDmcClassKeys, setSelectedDmcClassKeys] = useState<string[]>([]);
  const [manualStudent, setManualStudent] = useState({
    classroomName: session.workspace?.classroomName || demoClassrooms[0].name,
    firstName: '',
    lastName: '',
    nickname: '',
    studentCode: '',
  });

  // Manual & Copy-Paste Modes
  const [manualEntryMode, setManualEntryMode] = useState<'paste' | 'single'>('paste');
  const [pastedRosterText, setPastedRosterText] = useState('');
  const [pastedTargetClassroom, setPastedTargetClassroom] = useState(
    () => session.workspace?.classroomName || demoClassrooms[0]?.name || 'ป.5/1'
  );
  const [showSchemaGuideModal, setShowSchemaGuideModal] = useState(false);
  const [guardianPreviewRows, setGuardianPreviewRows] = useState<GuardianPreviewRow[]>([]);
  const [isLoading, setIsLoading] = useState(Boolean(useRealBackend && session.workspace));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(
    isSupabaseReady ? null : 'โหมดตัวอย่าง: ตั้งค่า .env.local เพื่อ import/export/backup กับ Supabase จริง',
  );
  const [studentManageQuery, setStudentManageQuery] = useState('');
  const [studentManageClassroomId, setStudentManageClassroomId] = useState('all');
  const [studentManageStatus, setStudentManageStatus] = useState<StudentExportRow['status'] | 'all'>('all');
  const [studentManageReview, setStudentManageReview] = useState<RosterReviewClassification | 'all'>('all');
  const [activeCategoryTab, setActiveCategoryTab] = useState<'all' | 'active' | 'archived' | 'duplicate' | 'unassigned'>('all');
  const [selectedManagedStudentIds, setSelectedManagedStudentIds] = useState<string[]>([]);
  const [managedPage, setManagedPage] = useState(1);
  const MANAGED_PAGE_SIZE = 20;
  const [reviewClassification, setReviewClassification] = useState<RosterReviewClassification>('belongs_here');
  const [reviewNote, setReviewNote] = useState('');
  const [activeMainTab, setActiveMainTab] = useState<'import' | 'roster' | 'export_backup'>('import');
  const [targetClassroomMode, setTargetClassroomMode] = useState<'from_file' | 'specific_classroom'>('from_file');
  const [selectedTargetClassroomName, setSelectedTargetClassroomName] = useState(
    () => session.workspace?.classroomName || demoClassrooms[0].name,
  );
  const [nameMismatchModalOpen, setNameMismatchModalOpen] = useState(false);
  const [pendingNameMismatches, setPendingNameMismatches] = useState<Array<{
    studentCode: string;
    existingName: string;
    newName: string;
    existingStatus: string;
  }>>([]);

  const classroomNameById = useMemo(
    () => Object.fromEntries(classrooms.map((classroom) => [classroom.id, classroom.name])),
    [classrooms],
  );
  const existingCodes = useMemo(
    () =>
      new Set(
        students
          .filter((student) => (student.status || 'active') !== 'archived')
          .map((student) => student.student_code)
          .filter(Boolean) as string[],
      ),
    [students],
  );
  const validPreviewRows = useMemo(
    () =>
      previewRows.filter(
        (row) => row.errors.length === 0 && !row.warnings.some((warning) => warning.includes('ซ้ำในไฟล์')),
      ),
    [previewRows],
  );
  const targetClassroomOptions = useMemo(() => {
    const names = new Set<string>();
    classrooms.filter((c) => c.status === 'active').forEach((c) => names.add(c.name));
    if (session.workspace?.classroomName) names.add(session.workspace.classroomName);
    if (selectedTargetClassroomName.trim()) names.add(selectedTargetClassroomName.trim());
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'th'));
  }, [classrooms, selectedTargetClassroomName, session.workspace?.classroomName]);
  const effectiveTargetClassroomName =
    selectedTargetClassroomName.trim() ||
    session.workspace?.classroomName ||
    classrooms.find((c) => c.status === 'active')?.name ||
    classrooms[0]?.name ||
    'ป.5/1';
  const resolvedTargetSummary = useMemo(() => {
    const groups = new Map<string, { count: number; isNew: boolean; label: string; matchedId: string | null }>();
    for (const row of validPreviewRows) {
      const resolvedName =
        targetClassroomMode === 'specific_classroom'
          ? effectiveTargetClassroomName
          : row.classroomName.trim() || effectiveTargetClassroomName;
      const matched = findMatchingClassroom(resolvedName, classrooms);
      const key = matched ? `id:${matched.id}` : `new:${resolvedName}`;
      const existing = groups.get(key);
      groups.set(key, {
        count: (existing?.count || 0) + 1,
        isNew: !matched,
        label: matched ? matched.name : resolvedName,
        matchedId: matched?.id || null,
      });
    }
    return Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label, 'th'));
  }, [classrooms, effectiveTargetClassroomName, targetClassroomMode, validPreviewRows]);
  const conflictingFileRooms = useMemo(() => {
    if (targetClassroomMode !== 'specific_classroom') return [] as string[];
    const targetMatched = findMatchingClassroom(effectiveTargetClassroomName, classrooms);
    const conflicts = new Set<string>();
    for (const row of validPreviewRows) {
      if (!row.hasExplicitClassroom || !row.classroomName.trim()) continue;
      const rowName = row.classroomName.trim();
      const rowMatched = findMatchingClassroom(rowName, classrooms);
      const isSameRoom =
        targetMatched && rowMatched
          ? targetMatched.id === rowMatched.id
          : rowName === effectiveTargetClassroomName;
      if (!isSameRoom) {
        conflicts.add(rowName);
      }
    }
    return Array.from(conflicts).sort((a, b) => a.localeCompare(b, 'th'));
  }, [classrooms, effectiveTargetClassroomName, targetClassroomMode, validPreviewRows]);
  const effectivePlanCode = getEffectivePlanCode(session.subscription);
  const workspaceLimits = planLimits[effectivePlanCode];
  const activeStudentCount = students.filter((student) => (student.status || 'active') === 'active').length;
  const activeClassroomCount = classrooms.filter((classroom) => classroom.status === 'active').length;
  const invalidPreviewRows = previewRows.filter(
    (row) => row.errors.length > 0 || row.warnings.some((warning) => warning.includes('ซ้ำในไฟล์')),
  );
  const rosterReviewByStudentId = useMemo(
    () => new Map(rosterReviews.filter((review) => review.student_id).map((review) => [review.student_id as string, review])),
    [rosterReviews],
  );

  const categoryCounts = useMemo(() => {
    const all = students.length;
    const active = students.filter((s) => (s.status || 'active') === 'active').length;
    const archived = students.filter((s) => (s.status || 'active') === 'archived').length;
    const duplicate = students.filter((s) => rosterReviewByStudentId.get(s.id)?.classification === 'duplicate').length;
    const unassigned = students.filter((s) => !s.classroom_id).length;
    return { active, all, archived, duplicate, unassigned };
  }, [rosterReviewByStudentId, students]);

  const managedStudents = useMemo(() => {
    const normalizedQuery = studentManageQuery.trim().toLowerCase();

    return students.filter((student) => {
      const status = student.status || 'active';
      const review = rosterReviewByStudentId.get(student.id);
      const classification = review?.classification || 'pending';

      // Category tab quick filter
      if (activeCategoryTab === 'active' && status !== 'active') return false;
      if (activeCategoryTab === 'archived' && status !== 'archived') return false;
      if (activeCategoryTab === 'duplicate' && classification !== 'duplicate') return false;
      if (activeCategoryTab === 'unassigned' && Boolean(student.classroom_id)) return false;

      // Secondary dropdown filters (when in 'all' tab or specific combinations)
      if (activeCategoryTab === 'all') {
        if (studentManageStatus !== 'all' && status !== studentManageStatus) return false;
        if (studentManageReview !== 'all' && classification !== studentManageReview) return false;
      }
      if (studentManageClassroomId !== 'all' && student.classroom_id !== studentManageClassroomId) return false;
      if (!normalizedQuery) return true;

      const haystack = [
        student.student_code,
        student.first_name,
        student.last_name,
        student.nickname,
        classroomNameById[student.classroom_id || ''],
        studentStatusLabels[status],
        rosterReviewLabels[classification],
        review?.note,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return haystack.includes(normalizedQuery);
    });
  }, [activeCategoryTab, classroomNameById, rosterReviewByStudentId, studentManageClassroomId, studentManageQuery, studentManageReview, studentManageStatus, students]);
  const managedTotalPages = Math.max(1, Math.ceil(managedStudents.length / MANAGED_PAGE_SIZE));
  const safeManagedPage = Math.min(managedPage, managedTotalPages);
  const paginatedManagedStudents = useMemo(() => {
    const start = (safeManagedPage - 1) * MANAGED_PAGE_SIZE;
    return managedStudents.slice(start, start + MANAGED_PAGE_SIZE);
  }, [managedStudents, safeManagedPage]);

  useEffect(() => {
    setManagedPage(1);
  }, [activeCategoryTab, studentManageClassroomId, studentManageQuery, studentManageReview, studentManageStatus]);

  const archivedPendingReviewCount = students.filter(
    (student) => (student.status || 'active') === 'archived' && !rosterReviewByStudentId.has(student.id),
  ).length;
  const reviewedDuplicateCount = rosterReviews.filter((review) => review.student_id && review.classification === 'duplicate').length;
  const reviewedWrongWorkspaceCount = rosterReviews.filter((review) => review.student_id && review.classification === 'wrong_workspace').length;
  const selectedStudentsCanDelete = selectedManagedStudentIds.length > 0;
  const studentsByCode = useMemo(
    () =>
      new Map(
        students
          .filter((student) => student.student_code)
          .map((student) => [student.student_code as string, student]),
      ),
    [students],
  );
  const validGuardianRows = guardianPreviewRows.filter((row) => row.errors.length === 0);
  const invalidGuardianRows = guardianPreviewRows.filter((row) => row.errors.length > 0);

  const [importMode, setImportMode] = useState<StudentImportMode>('merge');
  const [overwriteScope, setOverwriteScope] = useState<OverwriteScope>('target_rooms');
  const [confirmOverwriteWorkspace, setConfirmOverwriteWorkspace] = useState(false);

  async function reloadData(showNotice = false) {
    if (!useRealBackend || !supabase || !session.workspace) {
      setClassrooms(demoClassrooms);
      setStudents(demoStudents);
      setRosterReviews([]);
      setIsLoading(false);
      return;
    }

    try {
      const [
        { data: classroomRows, error: classroomError },
        { data: studentRows, error: studentError },
        { data: reviewRows, error: reviewError },
      ] = await Promise.all([
        supabase
          .from('classrooms')
          .select('id,name,status')
          .eq('workspace_id', session.workspace.id)
          .order('name', { ascending: true }),
        supabase
          .from('students')
          .select('id,student_code,first_name,last_name,nickname,status,classroom_id,birth_date,gender,care_flags,health_flags,metadata')
          .eq('workspace_id', session.workspace.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('student_roster_reviews')
          .select('id,workspace_id,student_id,classification,note,reviewed_at')
          .eq('workspace_id', session.workspace.id)
          .not('student_id', 'is', null)
          .order('updated_at', { ascending: false }),
      ]);

      if (classroomError || studentError || reviewError) {
        if (showNotice) {
          setNotice(classroomError?.message || studentError?.message || reviewError?.message || 'โหลดข้อมูล import/export ไม่สำเร็จ');
        }
        return;
      }

      setClassrooms((classroomRows || []) as ClassroomRow[]);
      setStudents((studentRows || []) as StudentExportRow[]);
      setRosterReviews((reviewRows || []) as StudentRosterReviewRow[]);
    } catch {
      // ignore
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void reloadData();
  }, [session.workspace, useRealBackend]);

  function exportExcelTemplate() {
    const headers = [
      'เลขที่',
      'เลขประจำตัว',
      'เลขบัตรประชาชน',
      'คำนำหน้า',
      'ชื่อ',
      'นามสกุล',
      'ชื่อเล่น',
      'ชั้น/ห้อง',
      'เพศ',
      'วันเกิด',
      'เบอร์โทรผู้ปกครอง',
    ];

    const currentClass = session.workspace?.classroomName || 'ป.5/1';
    const sampleRows = [
      [1, '10001', '1330501234561', 'เด็กชาย', 'กิตติศักดิ์', 'รักการเรียน', 'กิต', currentClass, 'ชาย', '15/05/2557', '0812345678'],
      [2, '10002', '1330501234562', 'เด็กหญิง', 'กัลยาณี', 'มุ่งมั่นศึกษา', 'กิ๊ฟ', currentClass, 'หญิง', '20/08/2557', '0898765432'],
      [3, '10003', '1330501234563', 'เด็กชาย', 'ชลวิทย์', 'เจริญพร', 'บอส', currentClass, 'ชาย', '02/11/2557', '0861112233'],
    ];

    void exportTableToXlsxFile({
      extraSheets: [
        {
          sheetName: 'คู่มือการกรอก',
          title: 'คำแนะนำการกรอกไฟล์นำเข้ารายชื่อนักเรียน ClassCare 360',
          headers: ['หัวข้อ', 'ตัวอย่างที่ถูกต้อง', 'คำอธิบาย'],
          rows: [
            ['ชั้น/ห้อง (สำคัญมาก)', 'อ.2/1, ป.4/1, ป.5/1, ป.6/1, ม.1/2', 'ระบบจะแยกนำเข้าตามห้องที่ระบุในคอลัมน์นี้ รองรับหลายชั้นในไฟล์เดียว หรือแยก 1 ชีตต่อ 1 ห้อง (ตั้งชื่อชีตเป็น ป.6/1)'],
            ['เลขประจำตัว', '10001 หรือ 00254', 'ตั้งรูปแบบเป็นข้อความ (Text) แล้ว เลข 0 นำหน้าจะไม่หาย หากเว้นว่างระบบจะสร้างรหัสชั่วคราวให้'],
            ['เลขบัตรประชาชน', '1330501234567', 'กรอก 13 หลัก (ไม่บังคับ) เพื่อเปิดใช้งานระบบค้นหารายงานผู้ปกครองหน้าเว็บ'],
            ['วันเกิด', '15/05/2557 หรือ 2014-05-15', 'กรอกเป็น วว/ดด/ปปปป (พ.ศ. หรือ ค.ศ. ก็ได้)'],
            ['เบอร์โทรผู้ปกครอง', '0812345678', 'ตั้งรูปแบบเป็นข้อความ (Text) แล้ว เลข 0 นำหน้าจะไม่หาย ระบบจะบันทึกเข้าสมุดรายชื่อผู้ปกครองให้อัตโนมัติ'],
            ['ชื่อ-นามสกุล', 'แยกคอลัมน์ ชื่อ / นามสกุล หรือใช้ ชื่อ-สกุล', 'หากมีคำนำหน้า ด.ช./ด.ญ./นาย ติดมาในช่องชื่อ ระบบจะแยกคำนำหน้าและระบุเพศให้อัตโนมัติ'],
          ],
        },
      ],
      filename: 'แบบฟอร์มรายชื่อนักเรียน_ClassCare360.xlsx',
      headers,
      rows: sampleRows,
      sheetName: 'รายชื่อนักเรียน',
      textColumns: [1, 2, 9, 10],
      title: `แบบฟอร์มนำเข้ารายชื่อนักเรียน (${session.workspace?.name || 'ClassCare 360'}) - แก้ไขคอลัมน์ "ชั้น/ห้อง" ให้ตรงกับชั้นเรียนจริงก่อนอัปโหลด`,
    });
  }

  function exportCsvTemplate() {
    const headers = [
      'เลขที่',
      'เลขประจำตัว',
      'เลขบัตรประชาชน',
      'คำนำหน้า',
      'ชื่อ',
      'นามสกุล',
      'ชื่อเล่น',
      'ชั้น/ห้อง',
      'เพศ',
      'วันเกิด',
      'เบอร์โทรผู้ปกครอง',
    ];
    const currentClass = session.workspace?.classroomName || 'ป.5/1';
    const sampleRows = [
      `1,10001,1330501234561,เด็กชาย,กิตติศักดิ์,รักการเรียน,กิต,${currentClass},ชาย,15/05/2557,0812345678`,
      `2,10002,1330501234562,เด็กหญิง,กัลยาณี,มุ่งมั่นศึกษา,กิ๊ฟ,${currentClass},หญิง,20/08/2557,0898765432`,
      `3,10003,1330501234563,เด็กชาย,ชลวิทย์,เจริญพร,บอส,${currentClass},ชาย,02/11/2557,0861112233`,
    ];
    const csvContent = '\uFEFF' + [headers.join(','), ...sampleRows].join('\r\n');
    downloadText('แบบฟอร์มรายชื่อนักเรียน_ClassCare360.csv', csvContent, 'text/csv;charset=utf-8');
  }

  function exportTemplate() {
    exportExcelTemplate();
  }

  function handleImportPastedText() {
    if (!pastedRosterText.trim()) {
      setNotice('กรุณาวางข้อความรายชื่อนักเรียนจาก Excel ก่อน');
      return;
    }

    const targetClass = pastedTargetClassroom.trim() || effectiveTargetClassroomName;
    const parsed = parsePastedRosterText(pastedRosterText, existingCodes, targetClass);

    if (parsed.length === 0) {
      setNotice('ไม่พบข้อมูลรายชื่อนักเรียนในข้อความที่วาง กรุณาตรวจสอบรูปแบบข้อความ');
      return;
    }

    setDmcRows([]);
    setDmcClassOptions([]);
    setSelectedDmcClassKeys([]);
    if (parsed.some((row) => row.hasExplicitClassroom)) {
      setTargetClassroomMode('from_file');
    } else {
      setSelectedTargetClassroomName(targetClass);
      setTargetClassroomMode('specific_classroom');
    }

    setPreviewRows((current) => [...parsed, ...current]);
    setPastedRosterText('');
    setNotice(`แปลงและเพิ่มรายชื่อจากข้อความที่วางจำนวน ${parsed.length} คน เข้าสู่ Preview เรียบร้อยแล้ว`);
  }

  function exportGuardianTemplate() {
    const sample = ['001', 'มารดา', 'คุณแม่สมชาย', 'parent@example.com', '08x-xxx-xxxx', 'pending', 'yes'];
    downloadText(
      'classcare-guardians-template.csv',
      [guardianTemplateHeaders.join(','), sample.map(escapeCsv).join(',')].join('\n'),
      'text/csv;charset=utf-8',
    );
  }

  function exportStudents() {
    const lines = [
      templateHeaders.join(','),
      ...students.map((student) =>
        [
          student.student_code || '',
          student.first_name,
          student.last_name,
          student.nickname || '',
          classroomNameById[student.classroom_id || ''] || '',
        ]
          .map(escapeCsv)
          .join(','),
      ),
    ];
    downloadText('classcare-students-export.csv', lines.join('\n'), 'text/csv;charset=utf-8');
  }

  function applyDmcClassSelection(classKeys: string[], rows = dmcRows) {
    setSelectedDmcClassKeys(classKeys);
    const selectedKeySet = new Set(classKeys);
    const selectedRows = rows.filter((row) => selectedKeySet.has(`${row.dmcGrade || ''}::${row.dmcRoom || ''}`));
    setPreviewRows(selectedRows);
  }

  function toggleDmcClassSelection(classKey: string) {
    const nextKeys = selectedDmcClassKeys.includes(classKey)
      ? selectedDmcClassKeys.filter((key) => key !== classKey)
      : [...selectedDmcClassKeys, classKey];
    applyDmcClassSelection(nextKeys);
  }

  async function handleDmcFileChange(event: ChangeEvent<HTMLInputElement>) {
    const inputElement = event.target;
    const file = inputElement.files?.[0];
    if (!file) return;

    const fallbackClass = effectiveTargetClassroomName;
    try {
      let sheets: Array<{ data: unknown[][]; sheet: string }> = [];
      const fileNameLower = file.name.toLowerCase();

      if (fileNameLower.endsWith('.csv') || file.type === 'text/csv') {
        const text = await file.text();
        const matrix = parseDelimitedTextToMatrix(text);
        if (matrix.length > 0) {
          sheets = [{ data: matrix, sheet: file.name }];
        }
      } else {
        try {
          const workbookSheets = await readXlsxFile(file);
          sheets = workbookSheets.map((item) => ({
            data: item.data as unknown[][],
            sheet: item.sheet,
          }));
        } catch (excelErr) {
          const text = await file.text();
          const matrix = parseDelimitedTextToMatrix(text);
          if (matrix.length > 0) {
            sheets = [{ data: matrix, sheet: file.name }];
          } else {
            throw excelErr;
          }
        }
      }

      if (sheets.length === 0) {
        setNotice('ไม่พบข้อมูลในไฟล์ที่เลือก');
        return;
      }

      const parsed = parseWorkbookSheets(sheets, existingCodes, fallbackClass);
      if (parsed.previewRows.length === 0) {
        setNotice('ไม่พบข้อมูลรายชื่อนักเรียนที่สามารถอ่านได้จากไฟล์นี้ กรุณาตรวจสอบหัวตาราง (ต้องมีคอลัมน์ ชื่อ และ นามสกุล หรือ ชื่อ-สกุล)');
        return;
      }

      if (parsed.isDmc) {
        const firstClassKey = parsed.dmcClassOptions[0]?.key;
        const initialKeys = firstClassKey ? [firstClassKey] : [];
        setDmcRows(parsed.dmcRows);
        setDmcClassOptions(parsed.dmcClassOptions);
        setSelectedDmcClassKeys(initialKeys);
        setTargetClassroomMode('from_file');
        const initialPreview = firstClassKey
          ? parsed.dmcRows.filter((row) => `${row.dmcGrade || ''}::${row.dmcRoom || ''}` === firstClassKey)
          : parsed.previewRows;
        setPreviewRows(initialPreview);
        const multiHint = parsed.dmcClassOptions.length > 1
          ? ` (ระบบเลือกห้องแรกให้อัตโนมัติ สามารถติ๊กเลือกเพิ่มหรือกด "เลือกทั้งหมด" ได้)`
          : '';
        setNotice(
          `อ่านไฟล์ DMC "${file.name}" สำเร็จ: พบ ${parsed.dmcClassOptions.length} ชั้น/ห้อง รวม ${parsed.dmcRows.length} รายชื่อ${multiHint}`
        );
      } else {
        setDmcRows([]);
        setDmcClassOptions([]);
        setSelectedDmcClassKeys([]);
        setTargetClassroomMode(parsed.hasExplicitClassroom ? 'from_file' : 'specific_classroom');
        setPreviewRows(parsed.previewRows);
        const roomList = Array.from(new Set(parsed.previewRows.map((row) => row.classroomName).filter(Boolean)));
        const roomSummary = parsed.hasExplicitClassroom
          ? `แยกตามห้องในไฟล์: ${roomList.slice(0, 6).join(', ')}${roomList.length > 6 ? ` และอีก ${roomList.length - 6} ห้อง` : ''}`
          : `ไฟล์ไม่ได้ระบุห้อง — ใช้ห้องเป้าหมาย "${fallbackClass}"`;
        setNotice(`อ่านไฟล์ "${file.name}" (${parsed.sheetsRead.length} ชีต) สำเร็จ พบ ${parsed.previewRows.length} รายชื่อ (${roomSummary})`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'อ่านไฟล์ไม่สำเร็จ');
    } finally {
      inputElement.value = '';
    }
  }

  function addManualStudentToPreview() {
    const firstName = manualStudent.firstName.trim();
    const lastName = manualStudent.lastName.trim();
    const classroomName = manualStudent.classroomName.trim();
    const studentCode = manualStudent.studentCode.trim();
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!firstName) errors.push('ไม่มีชื่อ');
    if (!lastName) errors.push('ไม่มีนามสกุล');
    if (!classroomName) errors.push('ไม่มีชั้น/ห้อง');
    if (studentCode && existingCodes.has(studentCode)) warnings.push('พบข้อมูลเดิม ระบบจะเติมและอัปเดตข้อมูลนักเรียนคนนี้');
    if (studentCode && previewRows.some((row) => row.studentCode === studentCode)) warnings.push('เลขประจำตัวซ้ำใน preview');

    setPreviewRows((current) => [
      {
        classroomName,
        dmcGrade: extractGradeLevelLabel(classroomName) || undefined,
        errors,
        firstName,
        gender: 'unspecified',
        hasExplicitClassroom: Boolean(classroomName),
        lastName,
        metadata: {
          dmc_grade: extractGradeLevelLabel(classroomName) || undefined,
          manual_added_by: session.profile.id,
          manual_source: 'ImportExportPage',
        },
        nickname: manualStudent.nickname.trim(),
        rowNumber: current.length + 1,
        source: 'manual',
        studentCode,
        warnings,
      },
      ...current,
    ]);
    if (classroomName) {
      setTargetClassroomMode('from_file');
    }
    setManualStudent((current) => ({
      ...current,
      firstName: '',
      lastName: '',
      nickname: '',
      studentCode: '',
    }));
    setNotice('เพิ่มนักเรียนเข้ารายการ preview แล้ว กรุณาตรวจสอบก่อน import');
  }

  async function handleGuardianFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const text = await file.text();
    setGuardianPreviewRows(parseGuardianCsv(text, studentsByCode));
    setNotice(`อ่านไฟล์ ${file.name} แล้ว กรุณาตรวจ preview ผู้ปกครองก่อน import`);
  }

  async function ensureClassroomByName(
    classroomName: string,
    gradeLevel?: string,
    runtimeClassroomsMap?: Map<string, string>,
    runtimeClassrooms?: ClassroomRow[],
  ) {
    const raw = classroomName.trim();
    const classroomPool = runtimeClassrooms || classrooms;

    // 0. Check in-memory map first (CRITICAL: prevents duplicate classrooms in import loop!)
    if (runtimeClassroomsMap && runtimeClassroomsMap.has(raw)) {
      return runtimeClassroomsMap.get(raw)!;
    }

    // 1. Safe canonical match (exact match, Thai/Arabic numeral equivalence, single room fallback only)
    const existing = findMatchingClassroom(raw, classroomPool);

    if (existing?.status === 'active') {
      runtimeClassroomsMap?.set(raw, existing.id);
      runtimeClassroomsMap?.set(existing.name, existing.id);
      return existing.id;
    }

    if (existing) {
      if (!useRealBackend || !supabase || !session.workspace) {
        const reactivated: ClassroomRow = { ...existing, status: 'active' };
        setClassrooms((current) => current.map((classroom) => (classroom.id === existing.id ? reactivated : classroom)));
        if (runtimeClassrooms) {
          const idx = runtimeClassrooms.findIndex((c) => c.id === existing.id);
          if (idx >= 0) runtimeClassrooms[idx] = reactivated;
        }
        runtimeClassroomsMap?.set(raw, existing.id);
        runtimeClassroomsMap?.set(existing.name, existing.id);
        return existing.id;
      }
      const { data, error } = await supabase
        .from('classrooms')
        .update({ status: 'active' })
        .eq('id', existing.id)
        .eq('workspace_id', session.workspace.id)
        .select('id,name,status')
        .single();
      if (error) throw error;
      const reactivated = data as ClassroomRow;
      setClassrooms((current) => current.map((classroom) => (classroom.id === existing.id ? reactivated : classroom)));
      if (runtimeClassrooms) {
        const idx = runtimeClassrooms.findIndex((c) => c.id === existing.id);
        if (idx >= 0) runtimeClassrooms[idx] = reactivated;
      }
      runtimeClassroomsMap?.set(raw, reactivated.id);
      runtimeClassroomsMap?.set(reactivated.name, reactivated.id);
      return reactivated.id;
    }

    const resolvedGradeLevel = gradeLevel || extractGradeLevelLabel(raw) || null;

    if (!useRealBackend || !supabase || !session.workspace) {
      const localClassroom: ClassroomRow = {
        id: `demo-classroom-${Date.now()}-${raw}`,
        name: raw,
        status: 'active',
      };
      setClassrooms((current) => [...current, localClassroom]);
      runtimeClassrooms?.push(localClassroom);
      runtimeClassroomsMap?.set(raw, localClassroom.id);
      return localClassroom.id;
    }

    const { data, error } = await supabase
      .from('classrooms')
      .insert({
        academic_year: session.workspace.academicYear,
        grade_level: resolvedGradeLevel,
        homeroom_teacher_profile_id: session.profile.id,
        name: raw,
        workspace_id: session.workspace.id,
      })
      .select('id,name,status')
      .single();

    if (error) throw error;
    const nextClassroom = data as ClassroomRow;
    setClassrooms((current) => [...current, nextClassroom]);
    runtimeClassrooms?.push(nextClassroom);
    runtimeClassroomsMap?.set(raw, nextClassroom.id);
    runtimeClassroomsMap?.set(nextClassroom.name, nextClassroom.id);
    return nextClassroom.id;
  }

  function toggleManagedStudentSelection(studentId: string) {
    setSelectedManagedStudentIds((current) =>
      current.includes(studentId) ? current.filter((id) => id !== studentId) : [...current, studentId],
    );
  }

  function selectAllManagedStudents() {
    setSelectedManagedStudentIds(managedStudents.map((student) => student.id));
  }

  async function saveManagedStudentReview(studentIds: string[]) {
    if (studentIds.length === 0) {
      setNotice('กรุณาเลือกรายชื่อก่อนบันทึกผลตรวจ');
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    const now = new Date().toISOString();
    if (!useRealBackend || !supabase || !session.workspace) {
      setRosterReviews((current) => {
        const byStudentId = new Map(current.filter((review) => review.student_id).map((review) => [review.student_id as string, review]));
        for (const studentId of studentIds) {
          byStudentId.set(studentId, {
            classification: reviewClassification,
            id: `demo-review-${studentId}`,
            note: reviewNote.trim() || null,
            reviewed_at: reviewClassification === 'pending' ? null : now,
            student_id: studentId,
            workspace_id: session.workspace?.id || 'demo-workspace',
          });
        }
        return [...byStudentId.values()];
      });
      setSelectedManagedStudentIds([]);
      setReviewNote('');
      setNotice(`บันทึกผลตรวจ ${studentIds.length} รายการในโหมดตัวอย่างแล้ว`);
      setIsSubmitting(false);
      return;
    }

    const { error } = await supabase.rpc('set_student_roster_reviews', {
      target_classification: reviewClassification,
      target_note: reviewNote.trim() || null,
      target_student_ids: studentIds,
      target_workspace_id: session.workspace.id,
    });

    if (error) {
      setNotice(`บันทึกผลตรวจไม่สำเร็จ: ${error.message}`);
      setIsSubmitting(false);
      return;
    }

    const { data, error: reloadError } = await supabase
      .from('student_roster_reviews')
      .select('id,workspace_id,student_id,classification,note,reviewed_at')
      .eq('workspace_id', session.workspace.id)
      .not('student_id', 'is', null)
      .order('updated_at', { ascending: false });

    if (reloadError) {
      setNotice(`บันทึกแล้ว แต่โหลดผลตรวจซ้ำไม่สำเร็จ: ${reloadError.message}`);
      setIsSubmitting(false);
      return;
    }

    setRosterReviews((data || []) as StudentRosterReviewRow[]);
    setSelectedManagedStudentIds([]);
    setReviewNote('');
    setNotice(`บันทึกผลตรวจ ${studentIds.length} รายการเป็น “${rosterReviewLabels[reviewClassification]}” แล้ว`);
    setIsSubmitting(false);
  }

  async function updateManagedStudentStatus(studentIds: string[], status: NonNullable<StudentExportRow['status']>) {
    if (studentIds.length === 0) {
      setNotice('กรุณาเลือกรายชื่อก่อนจัดการ');
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    if (!useRealBackend || !supabase || !session.workspace) {
      setStudents((current) => current.map((student) => (studentIds.includes(student.id) ? { ...student, status } : student)));
      setSelectedManagedStudentIds([]);
      setNotice(`เปลี่ยนสถานะ ${studentIds.length} รายชื่อเป็น ${studentStatusLabels[status]} ในโหมดตัวอย่างแล้ว`);
      setIsSubmitting(false);
      return;
    }

    const { data, error } = await supabase
      .from('students')
      .update({ status })
      .in('id', studentIds)
      .eq('workspace_id', session.workspace.id)
      .select('id,student_code,first_name,last_name,nickname,status,classroom_id');

    if (error) {
      setNotice(error.message);
      setIsSubmitting(false);
      return;
    }

    const updatedById = new Map(((data || []) as StudentExportRow[]).map((student) => [student.id, student]));
    setStudents((current) => current.map((student) => updatedById.get(student.id) || student));
    setSelectedManagedStudentIds([]);
    await writeAuditLog(session, {
      action: 'import_job.students_status_changed',
      entityId: session.workspace.id,
      entityTable: 'students',
      metadata: {
        count: studentIds.length,
        status,
        student_ids: studentIds,
      },
      riskLevel: status === 'archived' ? 'normal' : 'low',
      source: 'import_export',
    });
    setNotice(`เปลี่ยนสถานะ ${studentIds.length} รายชื่อเป็น ${studentStatusLabels[status]} แล้ว`);
    setIsSubmitting(false);
  }

  async function deleteManagedStudents(studentIds: string[]) {
    if (studentIds.length === 0) {
      setNotice('กรุณาเลือกรายชื่อก่อนลบ');
      return;
    }

    const confirmed = window.confirm(
      `ยืนยันลบนักเรียน ${studentIds.length} รายชื่อนี้ออกจากระบบอย่างถาวรหรือไม่?\n\nข้อมูลนักเรียนและประวัติที่ผูกอยู่จะถูกลบออกจากฐานข้อมูลอย่างสมบูรณ์`,
    );
    if (!confirmed) return;

    setIsSubmitting(true);
    setNotice(null);

    try {
      const result = await purgeStudentsPermanently({
        actorProfileId: session.profile.id,
        isDemo: !useRealBackend || !supabase || !session.workspace,
        studentIds,
        supabase,
        workspaceId: session.workspace?.id || '',
      });

      if (!result.success) {
        throw new Error(result.error || 'ไม่สามารถลบข้อมูลนักเรียนออกจากระบบได้ กรุณารัน migration 0075 ใน Supabase SQL Editor');
      }

      setStudents((current) => current.filter((student) => !studentIds.includes(student.id)));
      setRosterReviews((current) => current.filter((review) => !review.student_id || !studentIds.includes(review.student_id)));
      setSelectedManagedStudentIds([]);

      void reloadData();

      if (session.workspace) {
        await writeAuditLog(session, {
          action: 'import_job.students_deleted',
          entityId: session.workspace.id,
          entityTable: 'students',
          metadata: {
            count: result.deletedCount,
            student_ids: studentIds,
          },
          riskLevel: 'critical',
          source: 'import_export',
        });
      }
      setNotice(`ลบนักเรียน ${result.deletedCount} รายชื่อออกจากระบบอย่างถาวรเรียบร้อยแล้ว`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ลบไม่สำเร็จ';
      setNotice(translateDatabaseError(msg));
    } finally {
      setIsSubmitting(false);
    }
  }

  function requestImport() {
    if (validPreviewRows.length === 0) {
      setNotice('ไม่มีแถวที่พร้อม import กรุณาตรวจสอบไฟล์ก่อน');
      return;
    }

    if (importMode === 'overwrite') {
      if (overwriteScope === 'all_workspace' && !confirmOverwriteWorkspace) {
        setNotice('กรุณาทำเครื่องหมายยืนยันความยินยอมเพื่อล้างข้อมูลนักเรียนทั้งโรงเรียน');
        return;
      }
      const confirmMsg = overwriteScope === 'all_workspace'
        ? `ยืนยันล้างข้อมูลนักเรียนทั้งโรงเรียน (${students.length} คน) และนำเข้ารายชื่อใหม่ ${validPreviewRows.length} คน หรือไม่?\n\nข้อมูลนักเรียนเดิมและประวัติที่ผูกอยู่จะถูกลบออกจากฐานข้อมูลอย่างสมบูรณ์`
        : `ยืนยันลบข้อมูลนักเรียนเดิมในห้องเป้าหมายและนำเข้ารายชื่อใหม่ ${validPreviewRows.length} คน หรือไม่?`;
      if (!window.confirm(confirmMsg)) return;

      void executeImport('update_name');
      return;
    }

    // Check for students with matching code but changed names
    const mismatches: Array<{
      studentCode: string;
      existingName: string;
      newName: string;
      existingStatus: string;
    }> = [];

    for (const row of validPreviewRows) {
      if (row.studentCode && studentsByCode.has(row.studentCode)) {
        const existing = studentsByCode.get(row.studentCode)!;
        const existingName = `${existing.first_name || ''} ${existing.last_name || ''}`.trim();
        const newName = `${row.firstName || ''} ${row.lastName || ''}`.trim();
        if (existingName && newName && existingName !== newName) {
          mismatches.push({
            studentCode: row.studentCode,
            existingName,
            newName,
            existingStatus: existing.status || 'active',
          });
        }
      }
    }

    if (mismatches.length > 0) {
      setPendingNameMismatches(mismatches);
      setNameMismatchModalOpen(true);
      return;
    }

    void executeImport('update_name');
  }

  async function executeImport(nameAction: 'update_name' | 'keep_name' = 'update_name') {
    setIsSubmitting(true);
    setNotice(null);
    setNameMismatchModalOpen(false);

    if (validPreviewRows.length === 0) {
      setNotice('ไม่มีแถวที่พร้อม import');
      setIsSubmitting(false);
      return;
    }

    const newActiveStudents = validPreviewRows.filter((row) => !row.studentCode || !studentsByCode.has(row.studentCode)).length;
    const requestedClassroomNames =
      targetClassroomMode === 'specific_classroom'
        ? [effectiveTargetClassroomName]
        : Array.from(new Set(validPreviewRows.map((row) => row.classroomName.trim() || effectiveTargetClassroomName)));

    let newActiveClassrooms = 0;
    const simulatedRooms = [...classrooms];
    for (const reqName of requestedClassroomNames) {
      if (!findMatchingClassroom(reqName, simulatedRooms)) {
        newActiveClassrooms += 1;
        simulatedRooms.push({ id: `pending-${newActiveClassrooms}`, name: reqName, status: 'active' });
      }
    }

    const targetClassroomIds = new Set(
      requestedClassroomNames
        .map((name) => findMatchingClassroom(name, classrooms)?.id)
        .filter((id): id is string => Boolean(id)),
    );

    let projectedActiveStudents = activeStudentCount + newActiveStudents;
    if (importMode === 'overwrite') {
      if (overwriteScope === 'all_workspace') {
        projectedActiveStudents = validPreviewRows.length;
      } else {
        const keptStudents = students.filter(
          (s) => s.status === 'active' && (!s.classroom_id || !targetClassroomIds.has(s.classroom_id)),
        );
        projectedActiveStudents = keptStudents.length + validPreviewRows.length;
      }
    }

    if (projectedActiveStudents > workspaceLimits.activeStudents) {
      setNotice(`นำเข้าไม่ได้: จะมีนักเรียน active ${projectedActiveStudents} คน แต่แพ็กเกจ ${planLabels[effectivePlanCode]} รองรับ ${workspaceLimits.activeStudents} คน (กรุณาเก็บถาวรหรือลบนักเรียนที่ไม่ใช้งานออกก่อน)`);
      setIsSubmitting(false);
      return;
    }
    if (activeClassroomCount + newActiveClassrooms > workspaceLimits.activeClassrooms) {
      setNotice(`นำเข้าไม่ได้: ต้องสร้างห้องใหม่ ${newActiveClassrooms} ห้อง ซึ่งเกินโควตา ${workspaceLimits.activeClassrooms} ห้องของแพ็กเกจ ${planLabels[effectivePlanCode]} (แนะนำให้เลือกรูปแบบ "บังคับลงห้องเดียว" หรือเก็บถาวรห้องเดิมที่ไม่ใช้งาน)`);
      setIsSubmitting(false);
      return;
    }

    try {
      // In-memory cache to prevent duplicate classroom inserts in loop
      const runtimeClassrooms = [...classrooms];
      const runtimeClassroomsMap = new Map<string, string>();
      for (const c of classrooms) {
        runtimeClassroomsMap.set(c.name.trim(), c.id);
      }

      // Handle purge if in overwrite mode
      if (importMode === 'overwrite' && session.workspace) {
        let studentsToPurge: StudentExportRow[] = [];
        if (overwriteScope === 'all_workspace') {
          studentsToPurge = students;
        } else {
          studentsToPurge = students.filter(
            (s) => s.classroom_id && targetClassroomIds.has(s.classroom_id),
          );
        }

        if (studentsToPurge.length > 0) {
          await purgeStudentsPermanently({
            actorProfileId: session.profile.id,
            isDemo: !useRealBackend || !supabase || !session.workspace,
            studentIds: studentsToPurge.map((s) => s.id),
            supabase,
            workspaceId: session.workspace.id,
          });
        }
      }

      const rowsToInsert: StudentInsertRow[] = [];

      for (const row of validPreviewRows) {
        const rowClassroomName =
          targetClassroomMode === 'specific_classroom'
            ? effectiveTargetClassroomName
            : row.classroomName.trim() || effectiveTargetClassroomName;
        const classroomId = await ensureClassroomByName(
          rowClassroomName,
          row.dmcGrade,
          runtimeClassroomsMap,
          runtimeClassrooms,
        );
        const existingStudent = row.studentCode ? studentsByCode.get(row.studentCode) : null;

        let firstName = row.firstName;
        let lastName = row.lastName;
        if (existingStudent && nameAction === 'keep_name') {
          firstName = existingStudent.first_name;
          lastName = existingStudent.last_name;
        }

        rowsToInsert.push({
          birth_date: row.birthDate || null,
          care_flags: {
            ...(existingStudent?.care_flags || {}),
            ...(row.careFlags || {}),
          },
          classroom_id: classroomId,
          first_name: firstName,
          gender: row.gender || existingStudent?.gender || 'unspecified',
          health_flags: {
            ...(existingStudent?.health_flags || {}),
            ...(row.healthFlags || {}),
          },
          last_name: lastName,
          metadata: {
            ...(existingStudent?.metadata || {}),
            ...(row.metadata || {}),
            citizen_id: row.metadata?.citizen_id || existingStudent?.metadata?.citizen_id || undefined,
            dmc_id_card: row.metadata?.dmc_id_card || existingStudent?.metadata?.dmc_id_card || undefined,
            dmc_prefix:
              row.metadata?.dmc_prefix ||
              row.metadata?.prefix ||
              existingStudent?.metadata?.dmc_prefix ||
              existingStudent?.metadata?.prefix ||
              undefined,
            prefix:
              row.metadata?.prefix ||
              row.metadata?.dmc_prefix ||
              existingStudent?.metadata?.prefix ||
              existingStudent?.metadata?.dmc_prefix ||
              undefined,
            import_source: row.source || 'student_csv',
            last_imported_at: new Date().toISOString(),
            reactivated_from_archive: existingStudent?.status === 'archived' ? true : undefined,
          },
          nickname: row.nickname || existingStudent?.nickname || null,
          status: 'active', // Always reactivate to active!
          student_code: row.studentCode || null,
          workspace_id: session.workspace?.id || 'demo-workspace',
        });
      }

      if (!useRealBackend || !supabase || !session.workspace) {
        setStudents((current) => {
          let remainingStudents = current;
          if (importMode === 'overwrite') {
            if (overwriteScope === 'all_workspace') {
              remainingStudents = [];
            } else {
              remainingStudents = current.filter(
                (s) => !s.classroom_id || !targetClassroomIds.has(s.classroom_id),
              );
            }
          }
          return [
            ...rowsToInsert.map((row, index) => ({
              classroom_id: row.classroom_id,
              first_name: row.first_name,
              id: `demo-imported-student-${Date.now()}-${index}`,
              last_name: row.last_name,
              nickname: row.nickname,
              status: 'active' as const,
              student_code: row.student_code,
            })),
            ...remainingStudents,
          ];
        });
        setPreviewRows([]);
        setNotice('import นักเรียนในโหมดตัวอย่างสำเร็จ');
        setIsSubmitting(false);
        return;
      }

      const workspaceId = session.workspace.id;
      const rowsWithCode = rowsToInsert.filter((row) => row.student_code);
      const rowsWithoutCode = rowsToInsert.filter((row) => !row.student_code);
      const importedStudents: StudentExportRow[] = [];

      if (rowsWithCode.length > 0) {
        const { data, error } = await supabase
          .from('students')
          .upsert(rowsWithCode, { onConflict: 'workspace_id,student_code' })
          .select('id,student_code,first_name,last_name,nickname,status,classroom_id,birth_date,gender,care_flags,health_flags,metadata');
        if (error) throw error;
        importedStudents.push(...((data || []) as StudentExportRow[]));
      }

      if (rowsWithoutCode.length > 0) {
        const { data, error } = await supabase
          .from('students')
          .insert(rowsWithoutCode)
          .select('id,student_code,first_name,last_name,nickname,status,classroom_id,birth_date,gender,care_flags,health_flags,metadata');
        if (error) throw error;
        importedStudents.push(...((data || []) as StudentExportRow[]));
      }

      const importedIds = importedStudents.map((student) => student.id);
      if (importedIds.length > 0) {
        const { data: existingGuardianRows, error: guardianReadError } = await supabase
          .from('student_guardians')
          .select('id,student_id,display_name,relation,consent_status,is_primary,metadata,phone')
          .in('student_id', importedIds)
          .eq('workspace_id', workspaceId);
        if (guardianReadError) throw guardianReadError;

        const guardianByStudentId = new Map<string, NonNullable<typeof existingGuardianRows>[number]>();
        for (const existingRow of existingGuardianRows || []) {
          const sid = existingRow.student_id as string;
          const prev = guardianByStudentId.get(sid);
          if (!prev || (!prev.is_primary && existingRow.is_primary)) {
            guardianByStudentId.set(sid, existingRow);
          }
        }
        const importedByCode = new Map(
          importedStudents
            .filter((student) => student.student_code)
            .map((student) => [student.student_code as string, student]),
        );
        const guardianUpserts = validPreviewRows.flatMap((row) => {
          const importedStudent = importedByCode.get(row.studentCode);
          if (!importedStudent) return [];

          const existingGuardian = guardianByStudentId.get(importedStudent.id);
          const guardianRaw = row.metadata?.dmc_guardian;
          const guardianRecord =
            guardianRaw && typeof guardianRaw === 'object' && !Array.isArray(guardianRaw)
              ? (guardianRaw as Record<string, unknown>)
              : null;

          const dmcDisplayName = guardianRecord
            ? [guardianRecord.prefix, guardianRecord.first_name, guardianRecord.last_name]
                .filter(Boolean)
                .join(' ')
                .trim()
            : '';
          const generalGuardianName =
            typeof row.metadata?.guardian_name === 'string' ? row.metadata.guardian_name.trim() : '';
          const incomingPhone =
            typeof row.metadata?.guardian_phone === 'string' ? row.metadata.guardian_phone.trim() : '';

          const displayName = dmcDisplayName || generalGuardianName;
          if (!displayName && !incomingPhone) return [];

          return [{
            consent_status: existingGuardian?.consent_status || 'pending',
            display_name: displayName || String(existingGuardian?.display_name || 'ผู้ปกครองหลัก'),
            existing_id: existingGuardian?.id as string | undefined,
            is_primary: existingGuardian?.is_primary ?? true,
            metadata: {
              ...((existingGuardian?.metadata as Record<string, unknown> | null) || {}),
              imported_from: row.source === 'dmc' ? 'DMC' : 'excel_import',
              ...(guardianRecord?.occupation ? { occupation: guardianRecord.occupation } : {}),
            },
            phone: incomingPhone || (existingGuardian?.phone as string | null) || null,
            relation: String(guardianRecord?.relation || existingGuardian?.relation || 'ผู้ปกครอง'),
            student_id: importedStudent.id,
            workspace_id: workspaceId,
          }];
        });

        if (guardianUpserts.length > 0) {
          const guardianInserts = guardianUpserts
            .filter((guardian) => !guardian.existing_id)
            .map((guardian) => {
              const guardianInsert = { ...guardian };
              delete guardianInsert.existing_id;
              return guardianInsert;
            });
          const guardianUpdates = guardianUpserts.filter((guardian) => guardian.existing_id);

          if (guardianInserts.length > 0) {
            const { error } = await supabase.from('student_guardians').insert(guardianInserts);
            if (error) throw error;
          }

          for (const { existing_id: existingId, ...guardian } of guardianUpdates) {
            const { error } = await supabase
              .from('student_guardians')
              .update(guardian)
              .eq('id', existingId as string)
              .eq('workspace_id', workspaceId);
            if (error) throw error;
          }
        }

        // Auto-upsert initial growth measurements (weight, height, BMI) into student_health_records
        const todayDateStr = new Date().toISOString().slice(0, 10);
        const growthRecordsToUpsert: Array<{
          classroom_id: string;
          height_cm: number;
          note: string;
          record_date: string;
          record_type: 'growth';
          recorded_by: string;
          status: 'recorded';
          student_id: string;
          weight_kg: number;
          workspace_id: string;
        }> = [];

        for (const row of validPreviewRows) {
          const student = row.studentCode ? importedByCode.get(row.studentCode) : null;
          if (!student) continue;

          const weight = row.healthFlags?.weight_kg ? Number(row.healthFlags.weight_kg) : null;
          const height = row.healthFlags?.height_cm ? Number(row.healthFlags.height_cm) : null;

          if (
            weight !== null &&
            height !== null &&
            !Number.isNaN(weight) &&
            !Number.isNaN(height) &&
            weight >= 1 &&
            weight <= 300 &&
            height >= 30 &&
            height <= 250
          ) {
            growthRecordsToUpsert.push({
              classroom_id: student.classroom_id || runtimeClassroomsMap.get(row.classroomName.trim()) || '',
              height_cm: height,
              note: 'บันทึกน้ำหนัก-ส่วนสูงตั้งต้นจากระบบ DMC',
              record_date: todayDateStr,
              record_type: 'growth',
              recorded_by: session.profile.id,
              status: 'recorded',
              student_id: student.id,
              weight_kg: weight,
              workspace_id: workspaceId,
            });
          }
        }

        if (growthRecordsToUpsert.length > 0) {
          try {
            const { error: healthError } = await supabase.from('student_health_records').upsert(
              growthRecordsToUpsert,
              { onConflict: 'workspace_id,student_id,record_date,record_type' }
            );
            if (healthError) {
              console.warn('Auto growth record upsert warning:', healthError);
            }
          } catch (healthErr) {
            console.warn('Auto growth record upsert catch:', healthErr);
          }
        }
      }

      try {
        await supabase.from('import_jobs').insert({
          workspace_id: workspaceId,
          import_type: 'students',
          status: 'imported',
          total_rows: previewRows.length,
          valid_rows: validPreviewRows.length,
          invalid_rows: invalidPreviewRows.length,
          preview: previewRows.slice(0, 50),
          error_summary: invalidPreviewRows.map((row) => ({
            errors: row.errors,
            rowNumber: row.rowNumber,
            warnings: row.warnings,
          })),
          created_by: session.profile.id,
          imported_at: new Date().toISOString(),
        });
      } catch (jobLoggingError) {
        console.warn('Import job history record warning:', jobLoggingError);
      }

      await writeAuditLog(session, {
        action: 'import_job.students_imported',
        entityId: session.workspace.id,
        entityTable: 'import_jobs',
        metadata: {
          dmc_class_keys: selectedDmcClassKeys,
          growth_records_synced: rowsToInsert.filter((r) => r.health_flags?.weight_kg && r.health_flags?.height_cm).length,
          import_mode: importMode,
          import_sources: Array.from(new Set(previewRows.map((row) => row.source || 'csv'))),
          invalid_rows: invalidPreviewRows.length,
          overwrite_scope: importMode === 'overwrite' ? overwriteScope : undefined,
          total_rows: previewRows.length,
          valid_rows: validPreviewRows.length,
        },
        riskLevel: invalidPreviewRows.length > 0 || importMode === 'overwrite' ? 'normal' : 'low',
        source: 'import_export',
      });
      setStudents((current) => {
        const importedIds = new Set(importedStudents.map((student) => student.id));
        return [...importedStudents, ...current.filter((student) => !importedIds.has(student.id))];
      });
      setPreviewRows([]);

      const reactivatedCount = rowsWithCode.filter((row) => {
        const ex = studentsByCode.get(row.student_code || '');
        return ex && ex.status === 'archived';
      }).length;
      const updatedCount = rowsWithCode.filter((row) => studentsByCode.has(row.student_code || '')).length;
      const insertedCount = rowsToInsert.length - updatedCount;
      const reactivatedMsg = reactivatedCount > 0 ? ` (ในนี้มี ${reactivatedCount} คนที่ฟื้นคืนชีพกลับมาจากหมวดเก็บถาวร)` : '';
      const modeSummary = importMode === 'overwrite'
        ? (overwriteScope === 'all_workspace' ? ' (โหมดล้างทั้งโรงเรียนแล้ววางทับใหม่)' : ' (โหมดล้างเฉพาะห้องเป้าหมายแล้ววางทับใหม่)')
        : ' (โหมดผสานและอัปเดต)';
      const healthGrowthCount = rowsToInsert.filter((r) => r.health_flags?.weight_kg && r.health_flags?.height_cm).length;
      const healthSummary = healthGrowthCount > 0 ? ` พร้อมบันทึกข้อมูลสุขภาพ/BMI เริ่มต้น ${healthGrowthCount} คน` : '';
      void reloadData();
      setNotice(`นำเข้าข้อมูลครบชุดสำเร็จ${modeSummary}: เพิ่มใหม่ ${insertedCount} คน อัปเดตข้อมูลเดิม ${updatedCount} คน${reactivatedMsg}${healthSummary}`);
    } catch (error) {
      setNotice(translateDatabaseError(error instanceof Error ? error.message : 'import ไม่สำเร็จ'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function importGuardianRows() {
    setIsSubmitting(true);
    setNotice(null);

    if (validGuardianRows.length === 0) {
      setNotice('ไม่มีแถวผู้ปกครองที่พร้อม import');
      setIsSubmitting(false);
      return;
    }

    const guardianRows = validGuardianRows
      .filter((row) => row.studentId)
      .map((row) => ({
        consent_status: row.consentStatus,
        display_name: row.guardianName,
        is_primary: false,
        metadata: {
          imported_email: row.guardianEmail || null,
          imported_from: 'guardian_csv',
        },
        phone: row.guardianPhone || null,
        relation: row.relation,
        student_id: row.studentId as string,
        workspace_id: session.workspace?.id || 'demo-workspace',
      }));

    const invitationRows = validGuardianRows
      .filter((row) => row.studentId && row.createPortalInvite && row.guardianEmail)
      .map((row) => ({
        invite_email: row.guardianEmail,
        invited_by: session.profile.id,
        portal_role: 'parent',
        relation: row.relation,
        status: 'invited',
        student_id: row.studentId as string,
        workspace_id: session.workspace?.id || 'demo-workspace',
      }));

    if (!useRealBackend || !supabase || !session.workspace) {
      setGuardianPreviewRows([]);
      setNotice(`import ผู้ปกครอง ${guardianRows.length} รายการ และเตรียมคำเชิญ ${invitationRows.length} รายการในโหมดตัวอย่างแล้ว`);
      setIsSubmitting(false);
      return;
    }

    try {
      if (guardianRows.length > 0) {
        const { error: guardianError } = await supabase.from('student_guardians').insert(guardianRows);
        if (guardianError) throw guardianError;
      }

      if (invitationRows.length > 0) {
        const { error: invitationError } = await supabase.from('portal_invitations').insert(invitationRows);
        if (invitationError) throw invitationError;
      }

      const { error: jobError } = await supabase.from('import_jobs').insert({
        workspace_id: session.workspace.id,
        import_type: 'guardians',
        status: 'imported',
        total_rows: guardianPreviewRows.length,
        valid_rows: validGuardianRows.length,
        invalid_rows: invalidGuardianRows.length,
        preview: guardianPreviewRows.slice(0, 50),
        error_summary: invalidGuardianRows.map((row) => ({
          errors: row.errors,
          rowNumber: row.rowNumber,
          warnings: row.warnings,
        })),
        created_by: session.profile.id,
        imported_at: new Date().toISOString(),
      });

      if (jobError) throw jobError;

      await writeAuditLog(session, {
        action: 'import_job.guardians_imported',
        entityId: session.workspace.id,
        entityTable: 'import_jobs',
        metadata: {
          guardian_rows: guardianRows.length,
          invalid_rows: invalidGuardianRows.length,
          portal_invitations: invitationRows.length,
          total_rows: guardianPreviewRows.length,
          valid_rows: validGuardianRows.length,
        },
        riskLevel: invitationRows.length > 0 ? 'normal' : 'low',
        source: 'import_export',
      });
      setGuardianPreviewRows([]);
      setNotice(`import ผู้ปกครอง ${guardianRows.length} รายการ และสร้างคำเชิญ Portal ${invitationRows.length} รายการสำเร็จ`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'import ผู้ปกครองไม่สำเร็จ');
    }

    setIsSubmitting(false);
  }

  function renderTargetClassroomBox(variant: 'compact' | 'banner' = 'compact') {
    const isBanner = variant === 'banner';
    return (
      <div
        className={
          isBanner
            ? 'mt-4 rounded-2xl border border-cyan-500/30 bg-gradient-to-r from-cyan-50/60 to-emerald-50/40 p-4 dark:border-cyan-500/20 dark:from-cyan-950/20 dark:to-emerald-950/20'
            : 'mt-3 rounded-2xl border border-cyan-300/80 bg-white/95 p-3 shadow-xs dark:border-cyan-800/60 dark:bg-slate-900/70'
        }
      >
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-black text-cyan-800 border border-cyan-500/30 dark:text-cyan-300">
              <Building2 size={12} aria-hidden="true" />
              ห้องเรียนเป้าหมายที่จะนำเข้า
            </span>
            {isBanner ? (
              <p className="mt-1 text-xs text-slate-700 dark:text-slate-300 font-bold">
                เลือกแยกห้องตามข้อมูลในไฟล์ (ป.4 / ป.5 / ป.6) หรือบังคับนำเข้าลงห้องเดียว
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTargetClassroomMode('from_file')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-black transition-all ${
                targetClassroomMode === 'from_file'
                  ? 'border-cyan-600 bg-cyan-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <CheckCircle2 size={13} aria-hidden="true" />
              แยกตามห้องในไฟล์ (แนะนำ)
            </button>

            <button
              type="button"
              onClick={() => setTargetClassroomMode('specific_classroom')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-black transition-all ${
                targetClassroomMode === 'specific_classroom'
                  ? 'border-cyan-600 bg-cyan-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Filter size={13} aria-hidden="true" />
              บังคับลงห้องเดียว
            </button>
          </div>
        </div>

        {targetClassroomMode === 'specific_classroom' && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/70">
            <span className="text-xs font-black text-slate-600 dark:text-slate-300">เลือกห้องปลายทาง:</span>
            <select
              className="nexus-field h-9 min-w-[160px] px-2.5 text-xs font-black"
              onChange={(e) => setSelectedTargetClassroomName(e.target.value)}
              value={effectiveTargetClassroomName}
            >
              {targetClassroomOptions.map((roomName) => (
                <option key={roomName} value={roomName}>
                  {roomName}
                </option>
              ))}
            </select>
          </div>
        )}

        {resolvedTargetSummary.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-black text-slate-500">จะนำเข้าเข้าห้อง:</span>
            {resolvedTargetSummary.map((item) => (
              <span
                key={`${item.label}-${item.isNew ? 'new' : 'existing'}`}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black ring-1 ${
                  item.isNew
                    ? 'bg-sky-50 text-sky-800 ring-sky-200'
                    : 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                }`}
              >
                {item.label} ({item.count} คน · {item.isNew ? 'สร้างห้องใหม่' : 'ห้องเดิม'})
              </span>
            ))}
          </div>
        )}

        {conflictingFileRooms.length > 0 && (
          <div className="mt-2.5 flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-start gap-1.5 leading-5">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                คำเตือน: ในไฟล์ระบุห้อง <strong>{conflictingFileRooms.join(', ')}</strong> แต่คุณเลือกบังคับนำเข้าลงห้อง <strong>{effectiveTargetClassroomName}</strong> — นักเรียนทั้งหมดจะถูกย้ายไปห้องนี้
              </span>
            </span>
            <button
              type="button"
              onClick={() => setTargetClassroomMode('from_file')}
              className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-black text-white hover:bg-amber-700 transition"
            >
              เปลี่ยนเป็นแยกตามห้องในไฟล์
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <main className={`app-page ${validPreviewRows.length > 0 && activeMainTab === 'import' ? 'pb-28' : ''}`}>
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="nexus-kicker">
            <Archive size={18} aria-hidden="true" />
            Import &amp; Export
          </div>
          <h1 className="app-page-title">
            นำเข้า &amp; ส่งออกรายชื่อข้อมูล
          </h1>
          <p className="mt-3 max-w-3xl text-sm font-bold leading-7 text-slate-600">
            ทุกงานต้อง preview ก่อน import, ตรวจ duplicate และบันทึก metadata เพื่อ audit โดยไม่ใช้ Google Sheet เป็น database หลัก
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:min-w-[520px]">
          {[
            { label: 'นักเรียน', value: students.length },
            { label: 'ห้องเรียน', value: classrooms.length },
            { label: 'Preview', value: previewRows.length + guardianPreviewRows.length },
          ].map((item) => (
            <div className="nexus-card p-3 text-center" key={item.label}>
              <p className="text-2xl font-black text-slate-950">{item.value}</p>
              <p className="mt-1 text-xs font-black text-slate-500">{item.label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Top-Level Workstream Tabs */}
      <nav className="mt-5 flex flex-wrap gap-2 border-b border-[#DCE3D7] pb-3" aria-label="หมวดหมู่งานนำเข้าส่งออก">
        <button
          type="button"
          onClick={() => setActiveMainTab('import')}
          className={`inline-flex h-11 items-center gap-2 rounded-2xl px-5 text-sm font-black transition ${
            activeMainTab === 'import'
              ? 'bg-[#D98B26] text-white shadow-sm'
              : 'bg-white text-[#1C342B] hover:bg-[#FAFBF8] ring-1 ring-[#DCE3D7]'
          }`}
        >
          <FileUp size={17} aria-hidden="true" />
          นำเข้าข้อมูล (CSV / DMC / ผู้ปกครอง)
          {(previewRows.length > 0 || guardianPreviewRows.length > 0) && (
            <span className="ml-1 rounded-full bg-white/25 px-2 py-0.5 text-xs font-black">
              {previewRows.length + guardianPreviewRows.length} แถว
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveMainTab('roster')}
          className={`inline-flex h-11 items-center gap-2 rounded-2xl px-5 text-sm font-black transition ${
            activeMainTab === 'roster'
              ? 'bg-[#2F7D5B] text-white shadow-sm'
              : 'bg-white text-[#1C342B] hover:bg-[#FAFBF8] ring-1 ring-[#DCE3D7]'
          }`}
        >
          <Users size={17} aria-hidden="true" />
          จัดการบัญชีรายชื่อ & ลบชื่อซ้ำ
          <span className="ml-1 rounded-full bg-[#E9F0EA] text-[#1C342B] px-2 py-0.5 text-xs font-black">
            {students.length} คน
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveMainTab('export_backup')}
          className={`inline-flex h-11 items-center gap-2 rounded-2xl px-5 text-sm font-black transition ${
            activeMainTab === 'export_backup'
              ? 'bg-[#1C342B] text-white shadow-sm'
              : 'bg-white text-[#1C342B] hover:bg-[#FAFBF8] ring-1 ring-[#DCE3D7]'
          }`}
        >
          <Download size={17} aria-hidden="true" />
          ส่งออก CSV &amp; ไฟล์ตัวอย่าง
        </button>
      </nav>

      {activeMainTab === 'import' && (
        <div className="mt-5 space-y-5">
          {/* Compact 3-Step Flow Bar */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2 text-xs font-black">
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-1.5 text-amber-900 ring-1 ring-amber-200/70">
                1. อัปโหลดไฟล์ หรือวางจาก Excel
              </span>
              <span className="text-slate-300">→</span>
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-50 px-3 py-1.5 text-cyan-900 ring-1 ring-cyan-200/70">
                2. ตรวจและแก้ไขใน Preview
              </span>
              <span className="text-slate-300">→</span>
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-emerald-900 ring-1 ring-emerald-200/70">
                3. กดนำเข้าห้องเรียน
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-black text-slate-700 hover:bg-slate-100"
                onClick={() => setShowSchemaGuideModal(true)}
                type="button"
              >
                <BookOpen size={14} aria-hidden="true" />
                ดูโครงร่างหัวตาราง
              </button>
              {validPreviewRows.length > 0 ? (
                <button
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-black transition-all disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-white ${
                    importMode === 'overwrite'
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'dark-action'
                  }`}
                  disabled={
                    isSubmitting ||
                    (importMode === 'overwrite' && overwriteScope === 'all_workspace' && !confirmOverwriteWorkspace)
                  }
                  onClick={requestImport}
                  type="button"
                >
                  {importMode === 'overwrite' ? (
                    <>
                      <Trash2 size={14} aria-hidden="true" />
                      ลบทับ &amp; นำเข้า ({validPreviewRows.length})
                    </>
                  ) : (
                    <>
                      <Save size={14} aria-hidden="true" />
                      นำเข้า {validPreviewRows.length} แถว
                    </>
                  )}
                </button>
              ) : null}
            </div>
          </div>

          <section className="grid gap-5 lg:grid-cols-2 lg:items-start">
          {/* Card 1: Excel / CSV / DMC Upload */}
          <div className="nexus-card p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div className="nexus-kicker">
                <FileSpreadsheet size={16} aria-hidden="true" />
                อัปโหลดไฟล์ Excel / CSV หรือ DMC
              </div>
              <button
                type="button"
                onClick={() => setShowSchemaGuideModal(true)}
                className="inline-flex min-h-10 items-center gap-1 px-2 text-xs font-black text-cyan-700 hover:text-cyan-800 hover:underline"
              >
                <HelpCircle size={14} />
                ดูโครงร่าง
              </button>
            </div>
            <p className="mt-3 text-sm font-bold leading-6 text-slate-600">
              อัปโหลดไฟล์รายชื่อจาก Excel (.xlsx หลายชีตได้), CSV หรือไฟล์ DMC ระบบจะแยกห้องเรียน คำนำหน้า เพศ วันเกิด และเบอร์โทรผู้ปกครองให้อัตโนมัติ
            </p>
            <label className="mt-4 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-3xl border border-dashed border-cyan-300 bg-cyan-50/60 p-4 text-center transition hover:bg-white">
              <Upload className="text-cyan-700" size={26} aria-hidden="true" />
              <span className="mt-2 text-sm font-black text-slate-700">เลือกไฟล์ Excel (.xlsx) / CSV หรือ DMC</span>
              <span className="mt-1 text-xs font-bold text-slate-500">รองรับ: เลขที่, เลขประจำตัว, เลขบัตรประชาชน, คำนำหน้า, ชื่อ, นามสกุล, ชื่อเล่น, ชั้น/ห้อง, วันเกิด, เบอร์โทรผู้ปกครอง</span>
              <input
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.csv,text/csv"
                className="sr-only"
                onChange={(event) => void handleDmcFileChange(event)}
                ref={dmcFileInputRef}
                type="file"
              />
            </label>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <span className="text-xs font-bold text-slate-500">ไม่มีไฟล์เริ่มต้น?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={exportExcelTemplate}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-black text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                >
                  <Download size={13} />
                  แบบฟอร์ม Excel
                </button>
                <button
                  type="button"
                  onClick={exportCsvTemplate}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                >
                  <Download size={13} />
                  CSV
                </button>
              </div>
            </div>

            {dmcClassOptions.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase text-slate-500">เลือกชั้น/ห้องที่ดูแลได้หลายรายการ (จาก DMC)</span>
                  <span className="rounded-full bg-white px-3 py-1 text-[11px] font-black text-cyan-700 ring-1 ring-cyan-100">
                    {selectedDmcClassKeys.length} ห้อง
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    className="h-9 rounded-2xl bg-slate-950 px-3 text-xs font-black text-white disabled:cursor-not-allowed disabled:bg-slate-300"
                    disabled={dmcClassOptions.length === 0}
                    onClick={() => applyDmcClassSelection(dmcClassOptions.map((option) => option.key))}
                    type="button"
                  >
                    เลือกทั้งหมด
                  </button>
                  <button
                    className="h-9 rounded-2xl bg-white px-3 text-xs font-black text-slate-600 ring-1 ring-slate-200 disabled:cursor-not-allowed disabled:bg-slate-100"
                    disabled={dmcClassOptions.length === 0}
                    onClick={() => applyDmcClassSelection([])}
                    type="button"
                  >
                    ล้างทั้งหมด
                  </button>
                </div>
                <div className="mt-3 grid max-h-64 gap-2 overflow-y-auto pr-1">
                  {dmcClassOptions.map((option) => {
                    const checked = selectedDmcClassKeys.includes(option.key);

                    return (
                      <label
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl px-3 py-3 text-sm font-bold transition ${
                          checked
                            ? 'bg-cyan-50 text-cyan-800 ring-1 ring-cyan-100'
                            : 'bg-white/80 text-slate-600 ring-1 ring-slate-200 hover:bg-white'
                        }`}
                        key={option.key}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            checked={checked}
                            className="h-4 w-4 rounded border-slate-300 text-cyan-600 focus:ring-cyan-500"
                            onChange={() => toggleDmcClassSelection(option.key)}
                            type="checkbox"
                          />
                          <span className="truncate">{option.classroomName}</span>
                        </span>
                        <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[11px] font-black text-slate-500 ring-1 ring-slate-200">
                          {option.count} คน
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Import Action Panel directly inside Card 1 */}
            {validPreviewRows.length > 0 && (
              <div className="mt-4 rounded-2xl border-2 border-emerald-500/50 bg-gradient-to-br from-emerald-50/90 via-white to-cyan-50/80 p-4 shadow-md ring-1 ring-emerald-500/20">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200/70 pb-3">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-emerald-900">
                      <Sparkles size={15} className="text-emerald-600" />
                      พร้อมนำเข้าข้อมูลทันที
                    </span>
                    <p className="mt-0.5 text-xs font-bold text-slate-600">
                      {selectedDmcClassKeys.length > 0
                        ? `เลือก ${selectedDmcClassKeys.length} ห้องเรียน (จาก DMC)`
                        : 'อ่านข้อมูลรายชื่อจากไฟล์เรียบร้อย'}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-black text-emerald-800 shadow-sm ring-1 ring-emerald-300">
                    <CheckCircle2 size={13} className="text-emerald-600" />
                    พร้อมนำเข้า {validPreviewRows.length} รายชื่อ
                  </span>
                </div>

                {renderTargetClassroomBox('compact')}

                {/* Import Strategy Options right inside Card 1 */}
                <div className="mt-3">
                  <div className="text-[11px] font-black uppercase text-slate-500 mb-1.5">
                    เลือกรูปแบบการนำเข้า (Import Strategy):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge')}
                      className={`flex items-start gap-2 rounded-xl p-2.5 text-left transition-all ${
                        importMode === 'merge'
                          ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25 ring-2 ring-emerald-600'
                          : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <RefreshCw size={15} className={`shrink-0 mt-0.5 ${importMode === 'merge' ? 'text-white' : 'text-emerald-600'}`} />
                      <div>
                        <div className="text-xs font-black">อัปเดต/ผสานข้อมูล</div>
                        <div className={`text-[10px] mt-0.5 ${importMode === 'merge' ? 'text-emerald-100' : 'text-slate-500'}`}>
                          คงข้อมูลเดิม เติม/อัปเดตข้อมูลใหม่ (แนะนำ)
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setImportMode('overwrite')}
                      className={`flex items-start gap-2 rounded-xl p-2.5 text-left transition-all ${
                        importMode === 'overwrite'
                          ? 'bg-rose-600 text-white shadow-md shadow-rose-600/25 ring-2 ring-rose-600'
                          : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Trash2 size={15} className={`shrink-0 mt-0.5 ${importMode === 'overwrite' ? 'text-white' : 'text-rose-600'}`} />
                      <div>
                        <div className="text-xs font-black">ลบข้อมูลเดิมแล้ววางทับ</div>
                        <div className={`text-[10px] mt-0.5 ${importMode === 'overwrite' ? 'text-rose-100' : 'text-slate-500'}`}>
                          ลบข้อมูลในห้องที่เลือกแล้วใส่ใหม่
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Overwrite Scope Options when Overwrite is selected */}
                {importMode === 'overwrite' && (
                  <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/90 p-3 space-y-2 text-xs font-bold text-rose-900">
                    <p className="font-black text-rose-800 flex items-center gap-1.5">
                      <AlertTriangle size={14} /> ขอบเขตการลบข้อมูลเดิม:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-1.5 ring-1 ring-rose-200 text-slate-700">
                        <input
                          type="radio"
                          name="card1_overwriteScope"
                          checked={overwriteScope === 'target_rooms'}
                          onChange={() => setOverwriteScope('target_rooms')}
                          className="text-rose-600"
                        />
                        <span>
                          ลบเฉพาะห้องเป้าหมาย (
                          {resolvedTargetSummary.length <= 3 && resolvedTargetSummary.length > 0
                            ? resolvedTargetSummary.map((r) => r.label).join(', ')
                            : `${resolvedTargetSummary.length} ห้อง`}
                          )
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-1.5 ring-1 ring-rose-200 text-rose-700">
                        <input
                          type="radio"
                          name="card1_overwriteScope"
                          checked={overwriteScope === 'all_workspace'}
                          onChange={() => setOverwriteScope('all_workspace')}
                          className="text-rose-600"
                        />
                        <span>ล้างนักเรียนทั้งโรงเรียน ({students.length} คน)</span>
                      </label>
                    </div>
                    {overwriteScope === 'all_workspace' && (
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-rose-100/80 p-2 text-rose-900">
                        <input
                          type="checkbox"
                          checked={confirmOverwriteWorkspace}
                          onChange={(e) => setConfirmOverwriteWorkspace(e.target.checked)}
                          className="rounded border-rose-400 text-rose-600 focus:ring-rose-500"
                        />
                        <span className="font-black text-[11px]">
                          ข้าพเจ้ายืนยันที่จะลบข้อมูลนักเรียนทั้งหมดในโรงเรียน ({students.length} คน) เพื่อวางทับใหม่
                        </span>
                      </label>
                    )}
                  </div>
                )}

                {/* Big Action Buttons */}
                <div className="mt-4 space-y-2">
                  <button
                    type="button"
                    onClick={requestImport}
                    disabled={
                      isSubmitting ||
                      validPreviewRows.length === 0 ||
                      (importMode === 'overwrite' && overwriteScope === 'all_workspace' && !confirmOverwriteWorkspace)
                    }
                    className={`w-full py-3.5 px-4 rounded-2xl text-base font-black flex items-center justify-center gap-2.5 shadow-lg transition-all active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none ${
                      importMode === 'overwrite'
                        ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/30'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/30'
                    }`}
                  >
                    {isSubmitting ? (
                      <>กำลังนำเข้าข้อมูล...</>
                    ) : importMode === 'overwrite' ? (
                      <>
                        <Trash2 size={20} aria-hidden="true" />
                        ยืนยันลบทับ & นำเข้ารายชื่อ ({validPreviewRows.length} คน)
                      </>
                    ) : (
                      <>
                        <Save size={20} aria-hidden="true" />
                        บันทึกนำเข้ารายชื่อทันที ({validPreviewRows.length} คน)
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => previewSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
                    className="w-full py-1.5 text-xs font-black text-cyan-800 hover:text-cyan-900 hover:underline flex items-center justify-center gap-1.5"
                  >
                    <Eye size={14} />
                    ดูตาราง Preview ตรวจสอบความถูกต้องแบบละเอียด ({validPreviewRows.length} รายชื่อ) ↓
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Copy-Paste Text OR Manual Entry */}
          <div className="nexus-card p-4 sm:p-5">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setManualEntryMode('paste')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition ${
                    manualEntryMode === 'paste'
                      ? 'bg-[#2F7D5B] text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <ClipboardList size={14} aria-hidden="true" />
                  วางตารางจาก Excel
                </button>
                <button
                  type="button"
                  onClick={() => setManualEntryMode('single')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition ${
                    manualEntryMode === 'single'
                      ? 'bg-[#2F7D5B] text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Users size={14} aria-hidden="true" />
                  พิมพ์ทีละคน
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowSchemaGuideModal(true)}
                className="text-xs font-black text-cyan-700 hover:underline"
              >
                ดูตัวอย่างคอลัมน์
              </button>
            </div>

            {manualEntryMode === 'paste' ? (
              <div className="mt-3.5 space-y-3">
                <p className="text-xs font-bold leading-5 text-slate-600">
                  ครูสามารถคลุมดำตารางรายชื่อใน <span className="font-black text-slate-800">Excel</span> หรือ <span className="font-black text-slate-800">Google Sheets</span> แล้วกด <kbd className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">Ctrl+C</kbd> และนำมา <kbd className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">Ctrl+V</kbd> วางในกล่องข้อความได้เลย:
                </p>

                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-black uppercase text-slate-500">นำเข้ารายชื่อเข้าชั้น/ห้อง</span>
                    <input
                      className="mt-1 h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-100"
                      onChange={(e) => setPastedTargetClassroom(e.target.value)}
                      placeholder="เช่น ป.5/1"
                      value={pastedTargetClassroom}
                    />
                  </label>
                  <div className="flex items-center pt-5">
                    <span className="inline-flex items-start gap-1.5 text-[11px] font-bold leading-tight text-[#5A6F64]">
                      <Lightbulb size={13} className="mt-0.5 shrink-0 text-[#D98B26]" aria-hidden="true" />
                      หากข้อมูลที่วางมีคอลัมน์ "ชั้น/ห้อง" อยู่แล้ว ระบบจะแยกตามตารางให้อัตโนมัติ
                    </span>
                  </div>
                </div>

                <div className="relative">
                  <textarea
                    className="h-32 w-full rounded-2xl border border-slate-200 bg-white p-3 font-mono text-xs font-bold text-slate-700 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-100"
                    onChange={(e) => setPastedRosterText(e.target.value)}
                    placeholder={"ตัวอย่างการวางจาก Excel:\n10001\tเด็กชายกิตติศักดิ์\tรักการเรียน\tกิต\n10002\tเด็กหญิงกัลยาณี\tมุ่งมั่นศึกษา\tกิ๊ฟ\n10003\tเด็กชายชลวิทย์\tเจริญพร\tบอส"}
                    value={pastedRosterText}
                  />
                  {pastedRosterText && (
                    <button
                      type="button"
                      onClick={() => setPastedRosterText('')}
                      className="absolute right-3 top-3 rounded-lg bg-slate-100 p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                      title="ล้างข้อความ"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-500">
                    {pastedRosterText.trim() ? `${pastedRosterText.trim().split(/\r?\n/).length} แถวที่วาง` : 'ยังไม่มีข้อความที่วาง'}
                  </span>
                  <button
                    className="dark-action inline-flex h-10 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-white"
                    disabled={!pastedRosterText.trim()}
                    onClick={handleImportPastedText}
                    type="button"
                  >
                    <Sparkles size={16} aria-hidden="true" />
                    แปลงเป็นรายชื่อเข้า Preview
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <label className="col-span-2 block">
                    <span className="text-xs font-black uppercase text-slate-500">ชั้น/ห้อง</span>
                    <input
                      className="mt-1 h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-100"
                      onChange={(event) => setManualStudent((current) => ({ ...current, classroomName: event.target.value }))}
                      value={manualStudent.classroomName}
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-black uppercase text-slate-500">เลขประจำตัว</span>
                    <input
                      className="mt-1 h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-100"
                      onChange={(event) => setManualStudent((current) => ({ ...current, studentCode: event.target.value }))}
                      value={manualStudent.studentCode}
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-black uppercase text-slate-500">ชื่อเล่น</span>
                    <input
                      className="mt-1 h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-100"
                      onChange={(event) => setManualStudent((current) => ({ ...current, nickname: event.target.value }))}
                      value={manualStudent.nickname}
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-black uppercase text-slate-500">ชื่อ</span>
                    <input
                      className="mt-1 h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-100"
                      onChange={(event) => setManualStudent((current) => ({ ...current, firstName: event.target.value }))}
                      value={manualStudent.firstName}
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-black uppercase text-slate-500">นามสกุล</span>
                    <input
                      className="mt-1 h-10 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 outline-none transition focus:border-cyan-400 focus:ring-4 focus:ring-cyan-100"
                      onChange={(event) => setManualStudent((current) => ({ ...current, lastName: event.target.value }))}
                      value={manualStudent.lastName}
                    />
                  </label>
                </div>
                <button
                  className="dark-action mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black"
                  onClick={addManualStudentToPreview}
                  type="button"
                >
                  <Upload size={17} aria-hidden="true" />
                  เพิ่มเข้า Preview
                </button>
              </div>
            )}
          </div>

          </section>

          {/* Compact Collapsible Guardian CSV Import (separate from student import) */}
          <details className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs" open={guardianPreviewRows.length > 0}>
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-xs font-black text-slate-800">
              <span className="inline-flex items-center gap-2">
                <FileUp size={15} className="text-teal-700" aria-hidden="true" />
                นำเข้าข้อมูลผู้ปกครอง &amp; เชิญ Parent Portal (Guardian CSV)
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                {guardianPreviewRows.length > 0 ? `รอตรวจ ${guardianPreviewRows.length} แถว` : 'คลิกเพื่อเปิด'}
              </span>
            </summary>
            <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs font-bold leading-5 text-slate-600">
                นำเข้าผู้ปกครองและสร้างคำเชิญ Parent Portal ด้วยอีเมล โดยจับคู่จาก <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">student_code</code>
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-black text-slate-700 hover:bg-slate-50"
                  onClick={exportGuardianTemplate}
                  type="button"
                >
                  <Download size={14} aria-hidden="true" />
                  แบบฟอร์มผู้ปกครอง CSV
                </button>
                <label className="blue-action inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-black">
                  <Upload size={14} aria-hidden="true" />
                  เลือกไฟล์ Guardian CSV
                  <input
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(event) => void handleGuardianFileChange(event)}
                    ref={guardianCsvInputRef}
                    type="file"
                  />
                </label>
              </div>
            </div>
          </details>

          {/* Smart Preview Hint when empty */}
          {previewRows.length === 0 && guardianPreviewRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3.5 text-center text-xs font-bold text-slate-500">
              ตาราง Preview สำหรับตรวจสอบความถูกต้องจะปรากฏอัตโนมัติทันทีเมื่อคุณเลือกไฟล์หรือวางรายชื่อด้านบน
            </div>
          ) : null}

          {/* Import Preview (Rendered only when there are rows!) */}
          {previewRows.length > 0 ? (
          <div ref={previewSectionRef} className="nexus-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-sm font-black text-cyan-700">Import Preview</p>
                <h2 className="mt-1 text-2xl font-black text-slate-950">
                  พร้อม import {validPreviewRows.length} แถว | ต้องแก้ไข {invalidPreviewRows.length} แถว
                </h2>
              </div>
              <button
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-black transition-all ${
                  importMode === 'overwrite'
                    ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/30 hover:bg-rose-700 disabled:bg-slate-300'
                    : 'blue-action disabled:bg-slate-300'
                } disabled:cursor-not-allowed`}
                disabled={
                  isSubmitting ||
                  validPreviewRows.length === 0 ||
                  (importMode === 'overwrite' && overwriteScope === 'all_workspace' && !confirmOverwriteWorkspace)
                }
                onClick={requestImport}
                type="button"
              >
                {importMode === 'overwrite' ? (
                  <>
                    <Trash2 size={17} aria-hidden="true" />
                    ลบข้อมูลเดิมและนำเข้ารายชื่อใหม่ ({validPreviewRows.length} คน)
                  </>
                ) : (
                  <>
                    <Upload size={17} aria-hidden="true" />
                    ผสานและอัปเดตรายชื่อนักเรียน ({validPreviewRows.length} คน)
                  </>
                )}
              </button>
            </div>

            {/* Target Classroom Selection Banner */}
            {previewRows.length > 0 && renderTargetClassroomBox('banner')}

            {/* Import Strategy Mode Selector */}
            {previewRows.length > 0 && (
              <div className="mt-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <span className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <Sparkles size={14} className="text-cyan-600" />
                      รูปแบบการนำเข้าข้อมูล (Import Mode)
                    </span>
                    <p className="mt-0.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                      เลือกว่าต้องการผสานข้อมูลกับของเดิม หรือลบข้อมูลเดิมในระบบแล้ววางทับใหม่
                    </p>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 self-start sm:self-auto rounded-full px-3 py-1 text-xs font-black ${
                    importMode === 'merge'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800'
                      : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800'
                  }`}>
                    {importMode === 'merge' ? <RotateCcw size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}
                    {importMode === 'merge' ? 'โหมดผสานข้อมูล' : 'โหมดลบทับข้อมูล'}
                  </span>
                </div>

                <div className="mt-3.5 grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Mode A: Merge */}
                  <label
                    className={`relative flex cursor-pointer flex-col rounded-2xl border p-4 transition-all ${
                      importMode === 'merge'
                        ? 'border-cyan-500 bg-cyan-50/50 shadow-sm ring-2 ring-cyan-500/20 dark:border-cyan-400 dark:bg-cyan-950/20'
                        : 'border-slate-200 bg-white/70 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === 'merge'}
                          onChange={() => setImportMode('merge')}
                          className="h-4 w-4 text-cyan-600 focus:ring-cyan-500"
                        />
                        <span className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <RotateCcw size={15} className="text-cyan-600" />
                          ผสานและอัปเดตข้อมูล (Smart Merge)
                        </span>
                      </div>
                      <span className="rounded-full bg-cyan-100/80 px-2 py-0.5 text-[10px] font-black text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-200">
                        แนะนำ
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600 dark:text-slate-300 pl-6">
                      • อัปเดตข้อมูลนักเรียนเดิม (ส่วนสูง, น้ำหนัก, ที่อยู่, ผู้ปกครอง, ความด้อยโอกาส)<br />
                      • <strong className="font-bold text-slate-800 dark:text-slate-200">คงประวัติเดิมครบ 100%</strong>: เช็คชื่อ, คะแนน OMR, ความดี, เงินออม<br />
                      • เพิ่มนักเรียนใหม่ที่ยังไม่มีในระบบให้อัตโนมัติ
                    </p>
                  </label>

                  {/* Mode B: Overwrite */}
                  <label
                    className={`relative flex cursor-pointer flex-col rounded-2xl border p-4 transition-all ${
                      importMode === 'overwrite'
                        ? 'border-rose-400 bg-rose-50/50 shadow-sm ring-2 ring-rose-500/20 dark:border-rose-500 dark:bg-rose-950/20'
                        : 'border-slate-200 bg-white/70 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="importMode"
                          checked={importMode === 'overwrite'}
                          onChange={() => setImportMode('overwrite')}
                          className="h-4 w-4 text-rose-600 focus:ring-rose-500"
                        />
                        <span className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <Trash2 size={15} className="text-rose-600" />
                          ลบข้อมูลเดิมแล้ววางทับใหม่ (Full Overwrite)
                        </span>
                      </div>
                      <span className="rounded-full bg-rose-100/80 px-2 py-0.5 text-[10px] font-black text-rose-800 dark:bg-rose-900/60 dark:text-rose-200">
                        เริ่มปีใหม่
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600 dark:text-slate-300 pl-6">
                      • ล้างรายชื่อนักเรียนเดิมออกจากระบบ แล้วใส่รายชื่อใหม่ทั้งหมดจากไฟล์<br />
                      • เหมาะสำหรับเริ่มต้นปีการศึกษาใหม่ หรือจัดห้องเรียนใหม่ยกแผง<br />
                      • ป้องกันนักเรียนตกค้างหรือชื่อซ้ำซ้อน
                    </p>
                  </label>
                </div>

                {/* Sub-options when Overwrite Mode is active */}
                {importMode === 'overwrite' && (
                  <div className="mt-3.5 rounded-2xl border border-rose-200 bg-rose-50/60 p-4 dark:border-rose-900/50 dark:bg-rose-950/30">
                    <p className="text-xs font-black text-rose-950 dark:text-rose-200 flex items-center gap-1.5">
                      <AlertTriangle size={15} className="text-rose-600" />
                      ระบุขอบเขตการลบข้อมูลเดิม:
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-3">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                        <input
                          type="radio"
                          name="overwriteScope"
                          checked={overwriteScope === 'target_rooms'}
                          onChange={() => setOverwriteScope('target_rooms')}
                          className="h-4 w-4 text-rose-600 focus:ring-rose-500"
                        />
                        <span>ลบเฉพาะห้องเรียนที่มีในไฟล์นี้ (ปลอดภัยกว่า)</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-rose-900 dark:text-rose-300">
                        <input
                          type="radio"
                          name="overwriteScope"
                          checked={overwriteScope === 'all_workspace'}
                          onChange={() => setOverwriteScope('all_workspace')}
                          className="h-4 w-4 text-rose-600 focus:ring-rose-500"
                        />
                        <span>ล้างข้อมูลนักเรียนทั้งโรงเรียน (ทุกห้องเรียน)</span>
                      </label>
                    </div>

                    {overwriteScope === 'all_workspace' && (
                      <div className="mt-3 rounded-xl border border-rose-300 bg-white/90 p-3 dark:border-rose-800 dark:bg-slate-900/80">
                        <p className="inline-flex items-start gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-300">
                          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                          <span>คำเตือน: ระบบจะลบนักเรียนทั้งหมด {students.length} คนในโรงเรียน พร้อมประวัติการเข้าเรียนและคะแนนที่ผูกอยู่ทั้งหมดอย่างถาวร</span>
                        </p>
                        <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs font-black text-rose-900 dark:text-rose-200">
                          <input
                            type="checkbox"
                            checked={confirmOverwriteWorkspace}
                            onChange={(e) => setConfirmOverwriteWorkspace(e.target.checked)}
                            className="h-4 w-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                          />
                          <span>ฉันเข้าใจและยืนยันต้องการล้างข้อมูลนักเรียนทั้งโรงเรียน</span>
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-left">
                <thead>
                  <tr className="text-xs font-black uppercase text-slate-500">
                    <th className="px-3 py-3">แถว</th>
                    <th className="px-3 py-3">รหัส</th>
                    <th className="px-3 py-3">นักเรียน</th>
                    <th className="px-3 py-3">ห้องเรียน</th>
                    <th className="px-3 py-3">ผลตรวจ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {previewRows.map((row, rowIndex) => {
                    const matchedRoom =
                      targetClassroomMode === 'specific_classroom'
                        ? findMatchingClassroom(effectiveTargetClassroomName, classrooms)
                        : findMatchingClassroom(row.classroomName, classrooms);
                    const displayRoom =
                      targetClassroomMode === 'specific_classroom'
                        ? matchedRoom?.name || effectiveTargetClassroomName
                        : matchedRoom?.name || row.classroomName || '-';

                    return (
                    <tr
                      className="hover:bg-slate-50"
                      key={`${row.sheetName || 'sheet'}-${rowIndex}-${row.rowNumber}-${row.studentCode}-${row.firstName}`}
                    >
                      <td className="whitespace-nowrap px-3 py-3 font-black text-slate-600">
                        {row.rowNumber}
                        {row.sheetName && !row.sheetName.includes('.') ? (
                          <p className="text-[10px] font-bold text-slate-400">{row.sheetName}</p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-600">
                        <span>{row.studentCode || '-'}</span>
                        {row.metadata?.citizen_id ? (
                          <p className="text-[11px] font-medium text-slate-400">
                            ปชช: {String(row.metadata.citizen_id)}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-black text-slate-950">{row.firstName} {row.lastName}</p>
                        {row.source === 'dmc' ? (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                            {row.healthFlags?.weight_kg && row.healthFlags?.height_cm ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-emerald-700 ring-1 ring-emerald-200/60">
                                <Scale size={11} aria-hidden="true" />
                                {String(row.healthFlags.weight_kg)} กก. / {String(row.healthFlags.height_cm)} ซม.
                                {row.healthFlags.bmi ? ` (BMI ${String(row.healthFlags.bmi)})` : ''}
                              </span>
                            ) : null}
                            {row.careFlags?.disadvantage ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-amber-800 ring-1 ring-amber-200/60">
                                <Tag size={11} aria-hidden="true" />
                                {String(row.careFlags.disadvantage)}
                              </span>
                            ) : null}
                            {row.metadata?.dmc_guardian && typeof row.metadata.dmc_guardian === 'object' && (row.metadata.dmc_guardian as Record<string, unknown>).first_name ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-1.5 py-0.5 text-slate-600 ring-1 ring-slate-200">
                                <UserRound size={11} aria-hidden="true" />
                                ปกครอง: {String((row.metadata.dmc_guardian as Record<string, unknown>).first_name)} ({String((row.metadata.dmc_guardian as Record<string, unknown>).relation || 'ผู้ปกครอง')})
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <p className="text-xs font-bold text-slate-500">
                            {row.nickname || 'ไม่มีชื่อเล่น'}
                            {row.birthDate ? ` · เกิด ${row.birthDate}` : ''}
                            {row.metadata?.guardian_phone ? ` · โทร ${String(row.metadata.guardian_phone)}` : ''}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-600">
                        {targetClassroomMode === 'specific_classroom' ? (
                          <div>
                            <span className="font-black text-cyan-700 dark:text-cyan-400">
                              {displayRoom}
                            </span>
                            {row.hasExplicitClassroom && row.classroomName && row.classroomName !== displayRoom && (
                              <p className="text-[10px] text-amber-700">
                                (ในไฟล์: {row.classroomName})
                              </p>
                            )}
                          </div>
                        ) : (
                          <div>
                            <span className={`font-black ${matchedRoom ? 'text-emerald-700' : 'text-sky-700'}`}>
                              {displayRoom}
                            </span>
                            {matchedRoom && matchedRoom.name !== row.classroomName ? (
                              <p className="text-[10px] text-slate-400">(ในไฟล์: {row.classroomName})</p>
                            ) : !matchedRoom && row.classroomName ? (
                              <p className="text-[10px] text-sky-600">(สร้างห้องใหม่)</p>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {importMode === 'overwrite' ? (
                          <div className="grid gap-1">
                            <span className="w-fit rounded-full bg-rose-50 px-3 py-1 text-xs font-black text-rose-700 ring-1 ring-rose-200">
                              ลบทับข้อมูลเดิม
                            </span>
                            {row.errors.length > 0 && (
                              <span className="text-xs font-bold text-rose-700">{row.errors.join(', ')}</span>
                            )}
                          </div>
                        ) : row.errors.length === 0 && row.warnings.length === 0 ? (
                          <span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-700 ring-1 ring-cyan-100">ผ่าน</span>
                        ) : row.errors.length === 0 && !row.warnings.some((warning) => warning.includes('ซ้ำในไฟล์')) ? (
                          <div className="grid gap-1">
                            <span className="w-fit rounded-full bg-sky-50 px-3 py-1 text-xs font-black text-sky-700 ring-1 ring-sky-100">
                              อัปเดตข้อมูลเดิม
                            </span>
                            {row.warnings.map((message) => <span className="text-xs font-bold text-sky-700" key={message}>{message}</span>)}
                          </div>
                        ) : (
                          <div className="grid gap-1 text-xs font-bold text-amber-700">
                            {[...row.errors, ...row.warnings].map((message) => <span key={message}>{message}</span>)}
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          ) : null}

          {/* Guardian Preview (Rendered only when there are rows!) */}
          {guardianPreviewRows.length > 0 ? (
          <div className="nexus-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-sm font-black text-teal-700">Guardian Preview</p>
                <h2 className="mt-1 text-2xl font-black text-slate-950">
                  พร้อม import {validGuardianRows.length} แถว | ต้องแก้ไข {invalidGuardianRows.length} แถว
                </h2>
              </div>
              <button
                className="blue-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
                disabled={isSubmitting || validGuardianRows.length === 0}
                onClick={() => void importGuardianRows()}
                type="button"
              >
                <Upload size={17} aria-hidden="true" />
                Import ผู้ปกครอง
              </button>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-left">
                <thead>
                  <tr className="text-xs font-black uppercase text-slate-500">
                    <th className="px-3 py-3">แถว</th>
                    <th className="px-3 py-3">นักเรียน</th>
                    <th className="px-3 py-3">ผู้ปกครอง</th>
                    <th className="px-3 py-3">ติดต่อ</th>
                    <th className="px-3 py-3">เชิญ Portal</th>
                    <th className="px-3 py-3">ผลตรวจ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {guardianPreviewRows.map((row) => (
                    <tr className="hover:bg-slate-50" key={`${row.rowNumber}-${row.studentCode}-${row.guardianEmail}-${row.guardianName}`}>
                      <td className="whitespace-nowrap px-3 py-3 font-black text-slate-600">{row.rowNumber}</td>
                      <td className="px-3 py-3">
                        <p className="font-black text-slate-950">{row.studentName}</p>
                        <p className="text-xs font-bold text-slate-500">รหัส {row.studentCode || '-'}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-black text-slate-950">{row.guardianName || '-'}</p>
                        <p className="text-xs font-bold text-slate-500">{row.relation} | {row.consentStatus}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-bold text-slate-600">{row.guardianEmail || '-'}</p>
                        <p className="text-xs font-bold text-slate-500">{row.guardianPhone || '-'}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span className={`rounded-full px-3 py-1 text-xs font-black ring-1 ${
                          row.createPortalInvite
                            ? 'bg-cyan-50 text-cyan-700 ring-cyan-100'
                            : 'bg-slate-50 text-slate-500 ring-slate-100'
                        }`}>
                          {row.createPortalInvite ? 'สร้าง invite' : 'ไม่สร้าง'}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {row.errors.length === 0 ? (
                          <div className="grid gap-1">
                            <span className="w-fit rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-700 ring-1 ring-cyan-100">ผ่าน</span>
                            {row.warnings.map((message) => (
                              <span className="text-xs font-bold text-amber-700" key={message}>{message}</span>
                            ))}
                          </div>
                        ) : (
                          <div className="grid gap-1 text-xs font-bold text-amber-700">
                            {[...row.errors, ...row.warnings].map((message) => <span key={message}>{message}</span>)}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          ) : null}
        </div>
      )}

      {activeMainTab === 'roster' && (
        <section className="mt-5 space-y-5">
          <div className="nexus-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              <div>
                <p className="text-sm font-black text-amber-700">Imported Students</p>
                <h2 className="mt-1 text-2xl font-black text-slate-950">
                  จัดการรายชื่อที่นำเข้าแล้ว {managedStudents.length} รายการ
                </h2>
                <p className="mt-2 text-sm font-bold leading-6 text-slate-600">
                  ใช้ตรวจรายชื่อซ้ำ ผิดห้อง หรือ import ผิดไฟล์ ก่อนซ่อนด้วยเก็บถาวรหรือลบถาวรเฉพาะรายการที่แน่ใจ
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  className="nexus-pill inline-flex h-10 items-center justify-center px-3 text-xs font-black text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={managedStudents.length === 0}
                  onClick={selectAllManagedStudents}
                  type="button"
                >
                  เลือกผลลัพธ์ทั้งหมด
                </button>
                <button
                  className="nexus-pill inline-flex h-10 items-center justify-center gap-2 px-3 text-xs font-black text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isSubmitting || selectedManagedStudentIds.length === 0}
                  onClick={() => void updateManagedStudentStatus(selectedManagedStudentIds, 'archived')}
                  type="button"
                >
                  <Archive size={15} aria-hidden="true" />
                  เก็บถาวร
                </button>
                <button
                  className="nexus-pill inline-flex h-10 items-center justify-center gap-2 px-3 text-xs font-black text-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isSubmitting || selectedManagedStudentIds.length === 0}
                  onClick={() => void updateManagedStudentStatus(selectedManagedStudentIds, 'active')}
                  type="button"
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  กู้คืน
                </button>
                <button
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 text-xs font-black text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isSubmitting || selectedManagedStudentIds.length === 0}
                  onClick={() => void deleteManagedStudents(selectedManagedStudentIds)}
                  title={
                    selectedManagedStudentIds.length === 0
                      ? 'กรุณาเลือกรายชื่อที่ต้องการลบ'
                      : `ลบ ${selectedManagedStudentIds.length} รายชื่อที่เลือกถาวร`
                  }
                  type="button"
                >
                  <Trash2 size={15} aria-hidden="true" />
                  ลบถาวร {selectedManagedStudentIds.length > 0 ? `(${selectedManagedStudentIds.length})` : ''}
                </button>
              </div>
            </div>

            {/* Compact Inline Review Status Summary */}
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-black">
              <span className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 ring-1 ${archivedPendingReviewCount > 0 ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-slate-50 text-slate-500 ring-slate-200/70'}`}>
                เก็บถาวรยังไม่ตรวจ: <strong>{archivedPendingReviewCount}</strong>
              </span>
              <span className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 ring-1 ${reviewedDuplicateCount > 0 ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-slate-50 text-slate-500 ring-slate-200/70'}`}>
                ยืนยันว่าซ้ำ: <strong>{reviewedDuplicateCount}</strong>
              </span>
              <span className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 ring-1 ${reviewedWrongWorkspaceCount > 0 ? 'bg-cyan-50 text-cyan-800 ring-cyan-200' : 'bg-slate-50 text-slate-500 ring-slate-200/70'}`}>
                มาจากอีกโรงเรียน: <strong>{reviewedWrongWorkspaceCount}</strong>
              </span>
            </div>

            {selectedManagedStudentIds.length > 0 ? (
              <div className="mt-4 rounded-2xl border border-cyan-200 bg-cyan-50/60 p-3.5">
                <div className="flex items-center gap-2 text-xs font-black text-cyan-950">
                  <ClipboardCheck className="shrink-0 text-cyan-700" size={16} aria-hidden="true" />
                  <span>บันทึกผลตรวจสำหรับ {selectedManagedStudentIds.length} รายชื่อที่เลือก</span>
                </div>
                <div className="mt-2.5 grid gap-2.5 xl:grid-cols-[240px_minmax(220px,1fr)_auto]">
                  <select
                    className="nexus-field h-10 px-3 text-xs font-bold"
                    onChange={(event) => setReviewClassification(event.target.value as RosterReviewClassification)}
                    value={reviewClassification}
                  >
                    {Object.entries(rosterReviewLabels).filter(([value]) => value !== 'pending').map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                  <input
                    className="nexus-field h-10 px-3 text-xs font-bold"
                    onChange={(event) => setReviewNote(event.target.value)}
                    placeholder="หมายเหตุหรือหลักฐาน (ไม่บังคับ)"
                    value={reviewNote}
                  />
                  <button
                    className="blue-action inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-black disabled:cursor-not-allowed disabled:bg-slate-300"
                    disabled={isSubmitting || selectedManagedStudentIds.length === 0}
                    onClick={() => void saveManagedStudentReview(selectedManagedStudentIds)}
                    type="button"
                  >
                    <ClipboardCheck size={15} aria-hidden="true" />
                    บันทึกผลตรวจ ({selectedManagedStudentIds.length})
                  </button>
                </div>
              </div>
            ) : null}

            {/* หมวดหมู่ด่วน (Category Tabs) */}
            <div className="mt-5 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
              <span className="text-xs font-black uppercase text-slate-400 mr-1 flex items-center gap-1">
                <Filter size={13} aria-hidden="true" />
                หมวดหมู่:
              </span>
              {[
                { id: 'all', label: 'ทั้งหมด', count: categoryCounts.all, icon: Users },
                { id: 'active', label: 'กำลังเรียน', count: categoryCounts.active, icon: CheckCircle2 },
                { id: 'archived', label: 'หมวดเก็บถาวร', count: categoryCounts.archived, icon: Archive, badgeClass: 'bg-amber-100 text-amber-900 ring-amber-300' },
                { id: 'duplicate', label: 'ข้อมูลซ้ำ', count: categoryCounts.duplicate, icon: AlertTriangle, badgeClass: 'bg-rose-100 text-rose-900 ring-rose-300' },
                { id: 'unassigned', label: 'ยังไม่ผูกห้อง', count: categoryCounts.unassigned, icon: Filter },
              ].map((tab) => {
                const isActive = activeCategoryTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveCategoryTab(tab.id as any);
                      if (tab.id === 'all') {
                        setStudentManageStatus('all');
                        setStudentManageReview('all');
                        setStudentManageClassroomId('all');
                      } else if (tab.id === 'active') {
                        setStudentManageStatus('active');
                        setStudentManageReview('all');
                      } else if (tab.id === 'archived') {
                        setStudentManageStatus('archived');
                        setStudentManageReview('all');
                      } else if (tab.id === 'duplicate') {
                        setStudentManageStatus('all');
                        setStudentManageReview('duplicate');
                      } else if (tab.id === 'unassigned') {
                        setStudentManageStatus('all');
                        setStudentManageReview('all');
                        setStudentManageClassroomId('');
                      }
                    }}
                    className={`inline-flex items-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-black transition ${
                      isActive
                        ? 'bg-slate-950 text-white shadow-md'
                        : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Icon size={14} className={isActive ? 'text-amber-400' : 'text-slate-400'} aria-hidden="true" />
                    <span>{tab.label}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : tab.badgeClass || 'bg-slate-100 text-slate-700 ring-1 ring-slate-200'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* แถบแนะนำพิเศษสำหรับหมวดเก็บถาวร */}
            {activeCategoryTab === 'archived' && (
              <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 sm:flex-row sm:items-center sm:justify-between shadow-xs">
                <div className="flex items-start gap-3">
                  <Archive className="mt-0.5 shrink-0 text-amber-700" size={20} aria-hidden="true" />
                  <div>
                    <h4 className="text-sm font-black text-amber-950">
                      หมวดเก็บถาวร / รายชื่อเก่าที่ตกค้าง ({categoryCounts.archived} คน)
                    </h4>
                    <p className="mt-0.5 text-xs font-bold leading-5 text-amber-900/80">
                      รายชื่อกลุ่มนี้ถูกแยกออกจากห้องเรียนแล้ว คุณครูสามารถกดปุ่ม "เลือกทั้งหมดในหมวดนี้" แล้วกดปุ่มสีแดง <strong>"ลบถาวร"</strong> เพื่อเคลียร์ข้อมูลซ้ำหรือรายชื่อเก่าพร้อมกันได้ทันที
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const allArchivedIds = managedStudents.map((s) => s.id);
                      setSelectedManagedStudentIds(allArchivedIds);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 text-xs font-black text-amber-900 shadow-xs hover:bg-amber-100 transition"
                  >
                    <CheckCircle2 size={14} className="text-amber-700" />
                    เลือกทั้งหมดในหมวดนี้ ({managedStudents.length})
                  </button>
                  {selectedManagedStudentIds.length > 0 && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void deleteManagedStudents(selectedManagedStudentIds)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-black text-white shadow-xs hover:bg-rose-700 transition"
                    >
                      <Trash2 size={14} />
                      ลบถาวร {selectedManagedStudentIds.length} รายชื่อที่เลือก
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* แถบคำสั่งลอยเมื่อเลือกหลายคน (Batch Action Bar) */}
            {selectedManagedStudentIds.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-300 bg-cyan-50/95 p-3.5 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 items-center justify-center rounded-xl bg-cyan-700 px-2.5 text-xs font-black text-white shadow-xs">
                    เลือกแล้ว {selectedManagedStudentIds.length} คน
                  </span>
                  <span className="text-xs font-bold text-cyan-900">
                    (จาก {managedStudents.length} คนในหน้านี้)
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedManagedStudentIds([])}
                    className="ml-2 text-xs font-black text-cyan-800 underline hover:text-cyan-950"
                  >
                    ยกเลิกเลือก
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void updateManagedStudentStatus(selectedManagedStudentIds, 'archived')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-black text-slate-700 shadow-xs hover:bg-slate-50 transition"
                  >
                    <Archive size={14} aria-hidden="true" />
                    เก็บถาวร ({selectedManagedStudentIds.length})
                  </button>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void updateManagedStudentStatus(selectedManagedStudentIds, 'active')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 text-xs font-black text-teal-800 shadow-xs hover:bg-teal-100 transition"
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    กู้คืน ({selectedManagedStudentIds.length})
                  </button>

                  <button
                    type="button"
                    disabled={isSubmitting || selectedManagedStudentIds.length === 0}
                    onClick={() => void deleteManagedStudents(selectedManagedStudentIds)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-600 px-4 text-xs font-black text-white shadow-sm hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed transition"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    ลบถาวร ({selectedManagedStudentIds.length} คน)
                  </button>
                </div>
              </div>
            )}

            <div className="mt-4 grid gap-3 2xl:grid-cols-[minmax(220px,1fr)_200px_160px_210px_auto] 2xl:items-center">
              <label className="relative block min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} aria-hidden="true" />
                <input
                  className="nexus-field h-11 w-full pl-10 pr-3"
                  onChange={(event) => setStudentManageQuery(event.target.value)}
                  placeholder="ค้นหาชื่อ รหัส หรือห้องเรียน"
                  value={studentManageQuery}
                />
              </label>
              <select
                className="nexus-field h-11 px-3"
                onChange={(event) => setStudentManageClassroomId(event.target.value)}
                value={studentManageClassroomId}
              >
                <option value="all">ทุกห้องเรียน</option>
                {classrooms.map((classroom) => (
                  <option key={classroom.id} value={classroom.id}>
                    {classroom.name}
                  </option>
                ))}
                <option value="">ยังไม่ผูกห้อง</option>
              </select>
              <select
                className="nexus-field h-11 px-3"
                onChange={(event) => setStudentManageStatus(event.target.value as StudentExportRow['status'] | 'all')}
                value={studentManageStatus}
              >
                <option value="all">ทุกสถานะ</option>
                <option value="active">กำลังเรียน</option>
                <option value="archived">เก็บถาวร</option>
                <option value="inactive">พักใช้งาน</option>
                <option value="transferred">ย้ายออก</option>
                <option value="graduated">จบแล้ว</option>
              </select>
              <select
                className="nexus-field h-11 px-3"
                onChange={(event) => setStudentManageReview(event.target.value as RosterReviewClassification | 'all')}
                value={studentManageReview}
              >
                <option value="all">ทุกผลตรวจ</option>
                {Object.entries(rosterReviewLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <div className="nexus-pill inline-flex h-11 items-center justify-center px-3 text-xs font-black text-slate-600">
                เลือกแล้ว {selectedManagedStudentIds.length} คน
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-left">
                <thead>
                  <tr className="text-xs font-black uppercase text-slate-500">
                    <th className="px-3 py-3">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          checked={
                            paginatedManagedStudents.length > 0 &&
                            paginatedManagedStudents.every((student) => selectedManagedStudentIds.includes(student.id))
                          }
                          className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                          onChange={() => {
                            const allVisibleSelected =
                              paginatedManagedStudents.length > 0 &&
                              paginatedManagedStudents.every((student) => selectedManagedStudentIds.includes(student.id));

                            if (allVisibleSelected) {
                              const visibleIds = new Set(paginatedManagedStudents.map((s) => s.id));
                              setSelectedManagedStudentIds((current) => current.filter((id) => !visibleIds.has(id)));
                            } else {
                              const visibleIds = paginatedManagedStudents.map((s) => s.id);
                              setSelectedManagedStudentIds((current) => Array.from(new Set([...current, ...visibleIds])));
                            }
                          }}
                          type="checkbox"
                          title="เลือก/ยกเลิกเลือกทั้งหมดในหน้านี้"
                        />
                        <span className="text-xs font-black uppercase text-slate-500">เลือก</span>
                      </label>
                    </th>
                    <th className="px-3 py-3">รหัส</th>
                    <th className="px-3 py-3">นักเรียน</th>
                    <th className="px-3 py-3">ห้องเรียน</th>
                    <th className="px-3 py-3">สถานะ</th>
                    <th className="px-3 py-3">ผลตรวจ</th>
                    <th className="px-3 py-3 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedManagedStudents.map((student) => {
                    const status = student.status || 'active';
                    const checked = selectedManagedStudentIds.includes(student.id);
                    const review = rosterReviewByStudentId.get(student.id);
                    const classification = review?.classification || 'pending';

                    return (
                      <tr className={checked ? 'bg-amber-50/80' : 'hover:bg-amber-50/40'} key={student.id}>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <input
                            checked={checked}
                            className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                            onChange={() => toggleManagedStudentSelection(student.id)}
                            type="checkbox"
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-bold text-slate-600">{student.student_code || '-'}</td>
                        <td className="px-3 py-2.5">
                          <p className="font-black text-slate-950">
                            {student.first_name} {student.last_name}
                          </p>
                          {student.nickname ? <p className="text-xs font-bold text-slate-500">{student.nickname}</p> : null}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-bold text-slate-600">
                          {classroomNameById[student.classroom_id || ''] || 'ยังไม่ผูกห้อง'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-black text-slate-700 ring-1 ring-slate-200">
                            {studentStatusLabels[status]}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-black ring-1 ${classification === 'pending' ? 'bg-amber-50 text-amber-700 ring-amber-200' : classification === 'duplicate' ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-cyan-50 text-cyan-700 ring-cyan-200'}`}>
                            {rosterReviewLabels[classification]}
                          </span>
                          {review?.note ? <p className="mt-1 text-xs font-bold text-slate-500">{review.note}</p> : null}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <div className="flex justify-end gap-2">
                            <button
                              className="nexus-icon-button h-9 w-9"
                              onClick={() => void updateManagedStudentStatus([student.id], status === 'archived' ? 'active' : 'archived')}
                              title={status === 'archived' ? 'กู้คืนเป็นกำลังเรียน' : 'เก็บถาวร'}
                              type="button"
                            >
                              {status === 'archived' ? <RotateCcw size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}
                            </button>
                            <button
                              className="inline-flex h-9 w-9 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-700 shadow-sm transition hover:-translate-y-0.5 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:translate-y-0"
                              disabled={isSubmitting}
                              onClick={() => void deleteManagedStudents([student.id])}
                              title="ลบรายชื่อนี้ถาวร"
                              type="button"
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {managedStudents.length > MANAGED_PAGE_SIZE ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs font-black text-slate-600">
                <span>
                  แสดง {(safeManagedPage - 1) * MANAGED_PAGE_SIZE + 1}–{Math.min(safeManagedPage * MANAGED_PAGE_SIZE, managedStudents.length)} จาก {managedStudents.length} รายการ (หน้า {safeManagedPage}/{managedTotalPages})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeManagedPage <= 1}
                    onClick={() => setManagedPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    ← ก่อนหน้า
                  </button>
                  <button
                    type="button"
                    disabled={safeManagedPage >= managedTotalPages}
                    onClick={() => setManagedPage((p) => Math.min(managedTotalPages, p + 1))}
                    className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    ถัดไป →
                  </button>
                </div>
              </div>
            ) : null}

            {managedStudents.length === 0 ? (
              <div className="nexus-muted-box mt-4 p-4 text-sm font-bold text-slate-600">
                ไม่พบรายชื่อตามตัวกรองนี้ ถ้านำเข้าแล้วไม่เห็นในเมนูนักเรียน ให้ลองเลือกทุกห้องเรียนและทุกสถานะเพื่อตรวจว่าข้อมูลไปอยู่ผิดห้องหรือถูกเก็บถาวรหรือไม่
              </div>
            ) : null}
          </div>
        </section>
      )}

      {activeMainTab === 'export_backup' && (
        <section className="mt-5 space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Data Export & Templates */}
            <div className="nexus-card p-5">
              <div className="nexus-kicker">
                <Download size={16} aria-hidden="true" />
                Export รายชื่อ &amp; ไฟล์ตัวอย่าง
              </div>
              <p className="mt-3 text-sm font-bold leading-6 text-slate-600">
                ส่งออกรายชื่อนักเรียนทั้งหมดเป็น CSV หรือดาวน์โหลดไฟล์ Template สำหรับเตรียมนำเข้าข้อมูล
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <button
                  className="dark-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:opacity-50 sm:col-span-2"
                  disabled={isLoading}
                  onClick={exportStudents}
                  type="button"
                >
                  <Download size={17} aria-hidden="true" />
                  Export นักเรียนทั้งหมด ({students.length} คน)
                </button>
                <button
                  className="blue-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black"
                  onClick={exportTemplate}
                  type="button"
                >
                  <Download size={17} aria-hidden="true" />
                  Template นักเรียน Excel (.xlsx)
                </button>
                <button
                  className="nexus-pill inline-flex h-11 items-center justify-center gap-2 px-4 text-sm font-black text-slate-700"
                  onClick={exportGuardianTemplate}
                  type="button"
                >
                  <Download size={17} aria-hidden="true" />
                  Template ผู้ปกครอง CSV
                </button>
              </div>
            </div>

            {/* Single-Source Backup Pointer (No Duplication) */}
            <div className="nexus-card flex flex-col justify-between p-5">
              <div>
                <div className="nexus-kicker">
                  <ShieldCheck size={16} aria-hidden="true" />
                  สำรองข้อมูลครบทั้งโรงเรียน (.JSON)
                </div>
                <p className="mt-3 text-sm font-bold leading-6 text-slate-600">
                  งานสำรองข้อมูลครบทุกตาราง (ห้องเรียน นักเรียน เงินออม แม่แบบข้อความ) การกู้คืนไฟล์สำรอง และถังขยะ ถูกรวมไว้ที่เมนู <strong>“สำรองข้อมูล &amp; ถังขยะ”</strong> เพียงจุดเดียวเพื่อไม่ให้ไฟล์สำรองซ้ำซ้อน
                </p>
              </div>
              <div className="mt-4">
                <Link
                  to="/app/dashboard?view=data-safety"
                  className="amber-action inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black"
                >
                  <ShieldCheck size={17} aria-hidden="true" />
                  เปิดศูนย์สำรองข้อมูล &amp; ถังขยะ →
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      {notice ? (
        <div className="mt-5 flex gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 p-3 text-sm font-bold leading-6 text-amber-800 shadow-sm">
          <AlertTriangle className="mt-0.5 shrink-0" size={17} aria-hidden="true" />
          <p>{notice}</p>
        </div>
      ) : null}

      {/* Name Mismatch Confirmation Modal */}
      {nameMismatchModalOpen && (
        <div
          aria-labelledby="name-mismatch-title"
          aria-modal="true"
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
        >
          <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-amber-500/40 bg-slate-900 text-slate-100 shadow-2xl shadow-amber-950/40 ring-1 ring-white/10">
            {/* Header */}
            <div className="border-b border-slate-800 bg-slate-950/80 px-6 py-5">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  <AlertTriangle size={20} />
                </span>
                <div>
                  <h3 id="name-mismatch-title" className="text-base font-black text-white sm:text-lg">
                    ตรวจพบรหัสนักเรียนตรงกัน แต่ชื่อ-นามสกุลมีการเปลี่ยนแปลง ({pendingNameMismatches.length} คน)
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    ระบบพบว่ารหัสประจำตัวนักเรียนตรงกับข้อมูลเดิมในโรงเรียน ซึ่งอาจเป็นคนเดียวกันที่มีการเปลี่ยนชื่อ หรือเป็นเด็กคนละคน กรุณาเลือกวิธีดำเนินการ:
                  </p>
                </div>
              </div>
            </div>

            {/* List */}
            <div className="scrollbar-thin flex-1 overflow-y-auto p-6">
              <div className="rounded-2xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                  <thead className="bg-slate-900/90 text-slate-400 font-bold uppercase">
                    <tr>
                      <th className="px-3 py-2.5">รหัส</th>
                      <th className="px-3 py-2.5">ชื่อเดิมในระบบ</th>
                      <th className="px-3 py-2.5">ชื่อใหม่ในไฟล์</th>
                      <th className="px-3 py-2.5">สถานะเดิม</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-slate-300">
                    {pendingNameMismatches.map((m) => (
                      <tr key={m.studentCode} className="hover:bg-slate-900/50">
                        <td className="px-3 py-2.5 font-black text-cyan-400">{m.studentCode}</td>
                        <td className="px-3 py-2.5 font-bold text-slate-400">{m.existingName}</td>
                        <td className="px-3 py-2.5 font-black text-amber-300">{m.newName}</td>
                        <td className="px-3 py-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            m.existingStatus === 'archived'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          }`}>
                            {m.existingStatus === 'archived' ? 'เก็บถาวร' : 'กำลังเรียน'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-slate-400">
                <Lightbulb size={15} className="mt-0.5 shrink-0 text-amber-400" aria-hidden="true" />
                <span><span className="font-bold text-amber-400">คำแนะนำ:</span> หากเป็นคนเดียวกันที่มีการเปลี่ยนชื่อ-นามสกุลจริง ให้เลือก <strong>"อัปเดตเป็นชื่อใหม่"</strong> หรือหากต้องการคงชื่อเดิมไว้ในระบบ ให้เลือก <strong>"คงชื่อเดิมไว้"</strong> โดยทั้งสองตัวเลือกจะฟื้นคืนชีพสถานะกลับมาเป็น active ในห้องเรียนปัจจุบันให้อัตโนมัติ</span>
              </p>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 bg-slate-950/80 px-6 py-4">
              <button
                type="button"
                onClick={() => setNameMismatchModalOpen(false)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300 hover:bg-slate-700"
              >
                ยกเลิกเพื่อตรวจไฟล์
              </button>
              <button
                type="button"
                onClick={() => void executeImport('keep_name')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-black text-sky-300 hover:bg-sky-500/25"
              >
                <ShieldCheck size={14} aria-hidden="true" />
                คงชื่อเดิมไว้ (อัปเดตข้อมูลอื่น & ฟื้นคืนชีพ)
              </button>
              <button
                type="button"
                onClick={() => void executeImport('update_name')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#D98B26] to-[#B5721B] px-4 py-2 text-xs font-black text-white shadow-lg hover:brightness-110"
              >
                <CheckCircle2 size={14} aria-hidden="true" />
                ยืนยันอัปเดตเป็นชื่อใหม่ทั้งหมด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Schema Guide Modal for Teachers without DMC */}
      {showSchemaGuideModal && (
        <div
          aria-labelledby="schema-guide-title"
          aria-modal="true"
          className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
        >
          <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-cyan-500/30 bg-slate-900 text-slate-100 shadow-2xl shadow-cyan-950/40 ring-1 ring-white/10">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/80 px-6 py-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                  <BookOpen size={20} />
                </span>
                <div>
                  <h3 id="schema-guide-title" className="text-base font-black text-white sm:text-lg">
                    คู่มือโครงร่างไฟล์ Excel สำหรับนำเข้าระบบ ClassCare 360
                  </h3>
                  <p className="text-xs text-slate-400">
                    สำหรับคุณครูที่ไม่มีสิทธิ์เข้า DMC หรือต้องการเตรียมไฟล์รายชื่อใน Excel / Google Sheets เอง
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSchemaGuideModal(false)}
                className="rounded-xl border border-slate-700 bg-slate-800 p-2 text-slate-400 hover:bg-slate-700 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="scrollbar-thin flex-1 overflow-y-auto p-6 space-y-6">
              {/* Highlight cards */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                  <div className="flex items-center gap-2 text-emerald-400 font-black text-xs">
                    <CheckCircle2 size={16} />
                    แยกคำนำหน้า & เพศ อัตโนมัติ
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    แม้ในช่องชื่อจะมี "ด.ช.สมชาย" หรือ "เด็กหญิงวิภา" ระบบจะตัดคำนำหน้าและระบุเพศเป็น ชาย/หญิง ให้ทันที
                  </p>
                </div>

                <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3.5">
                  <div className="flex items-center gap-2 text-sky-400 font-black text-xs">
                    <Sparkles size={16} />
                    ไม่บังคับต้องมีรหัสนักเรียน
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    หากไม่มีเลขประจำตัว ระบบจะสร้างรหัสชั่วคราวให้ (เช่น ป.5/1-01) เพื่อให้ครูเริ่มเช็คชื่อและบันทึกคะแนนได้ทันที
                  </p>
                </div>

                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                  <div className="flex items-center gap-2 text-amber-400 font-black text-xs">
                    <ClipboardCheck size={16} />
                    คัดลอกตารางมาวางได้ทันที
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    แค่คลุมดำใน Excel แล้วกด Ctrl+C มาวางในช่อง "วางตารางจาก Excel" ได้เลย ไม่ต้องเซฟไฟล์ก่อน
                  </p>
                </div>
              </div>

              {/* Schema Table */}
              <div>
                <h4 className="text-sm font-black text-slate-200 mb-2.5 flex items-center gap-2">
                  <ClipboardList size={15} className="text-cyan-400" aria-hidden="true" />
                  <span>รายการคอลัมน์และชื่อหัวตารางที่รองรับ</span>
                </h4>
                <div className="rounded-2xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                  <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                    <thead className="bg-slate-900/90 text-slate-400 font-bold uppercase">
                      <tr>
                        <th className="px-3.5 py-2.5">คอลัมน์</th>
                        <th className="px-3.5 py-2.5">ชื่อหัวตารางที่รองรับ (ไทย / อังกฤษ)</th>
                        <th className="px-3.5 py-2.5">ความจำเป็น</th>
                        <th className="px-3.5 py-2.5">คำอธิบายและตัวอย่าง</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-slate-300">
                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">1. ชื่อ</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">ชื่อ, ชื่อจริง, first_name, name (หรือ ชื่อ-สกุล)</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-black text-rose-300 border border-rose-500/30">
                            จำเป็น
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">
                          ชื่อนักเรียน (หากมี ด.ช./ด.ญ./นาย/น.ส. ติดมา ระบบจะแยกคำนำหน้าให้อัตโนมัติ)
                        </td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">2. นามสกุล</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">นามสกุล, สกุล, last_name, surname</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-black text-amber-300 border border-amber-500/30">
                            แนะนำ
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">
                          นามสกุล (ถ้าใช้คอลัมน์ "ชื่อ-สกุล" รวมกัน ระบบจะแยกชื่อกับนามสกุลให้เอง)
                        </td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">3. เลขประจำตัว</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">เลขประจำตัว, รหัสนักเรียน, รหัส, student_code, code</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-black text-amber-300 border border-amber-500/30">
                            แนะนำ
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">
                          รหัสประจำตัวนักเรียน เช่น 10001 (หากไม่มี ระบบจะสร้างรหัสชั่วคราวให้)
                        </td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">4. เลขบัตรประชาชน</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">เลขบัตรประชาชน, เลขประจำตัวประชาชน, citizen_id, id_card</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-black text-slate-300 border border-slate-500/30">
                            ทางเลือก
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">
                          เลข 13 หลัก สำหรับใช้ยืนยันตัวตนดูรายงานผู้ปกครองออนไลน์
                        </td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">5. เลขที่</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">เลขที่, ลำดับ, no, number, roll_no</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-black text-slate-300 border border-slate-500/30">
                            ทางเลือก
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">เลขที่ในห้องเรียน เช่น 1, 2, 3</td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">6. ชั้น/ห้อง</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">ชั้น/ห้อง, ห้องเรียน, ชั้น + ห้อง (แยกคอลัมน์ได้), classroom, class</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-black text-slate-300 border border-slate-500/30">
                            ทางเลือก
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">
                          เช่น อ.2/1, ป.5/1, ป.6/1, ม.1/2 (รองรับแยกหลายชีตตามชื่อชั้น หรือรวมหลายชั้นในตารางเดียว)
                        </td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">7. คำนำหน้า</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">คำนำหน้า, คำนำหน้าชื่อ, prefix, title</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-black text-slate-300 border border-slate-500/30">
                            ทางเลือก
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">เช่น เด็กชาย, เด็กหญิง, ด.ช., ด.ญ., นาย, นางสาว</td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">8. ชื่อเล่น</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">ชื่อเล่น, nickname</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-black text-slate-300 border border-slate-500/30">
                            ทางเลือก
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">เช่น กิต, กิ๊ฟ, บอส</td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">9. เพศ</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">เพศ, gender, sex</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-black text-slate-300 border border-slate-500/30">
                            ทางเลือก
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">ชาย / หญิง หรือ male / female</td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">10. วันเกิด</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">วันเกิด, วัน/เดือน/ปีเกิด, birth_date, dob</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-black text-slate-300 border border-slate-500/30">
                            ทางเลือก
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">รูปแบบ วว/ดด/ปปปป เช่น 15/05/2557 (พ.ศ. หรือ ค.ศ.)</td>
                      </tr>

                      <tr className="hover:bg-slate-900/50">
                        <td className="px-3.5 py-2.5 font-bold text-white">11. เบอร์โทรผู้ปกครอง</td>
                        <td className="px-3.5 py-2.5 font-mono text-cyan-400">เบอร์โทร, เบอร์โทรผู้ปกครอง, phone, guardian_phone</td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[10px] font-black text-slate-300 border border-slate-500/30">
                            ทางเลือก
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-400">เช่น 0812345678 (บันทึกเข้าสมุดผู้ปกครองอัตโนมัติ)</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Sample Excel Preview Table */}
              <div>
                <h4 className="text-sm font-black text-slate-200 mb-2.5 flex items-center gap-2">
                  <BarChart3 size={15} className="text-emerald-400" aria-hidden="true" />
                  <span>ตัวอย่างหน้าตาใน Excel หรือ Google Sheets ที่ใช้งานได้ทันที</span>
                </h4>
                <div className="overflow-x-auto rounded-2xl border border-emerald-500/30 bg-slate-950 p-3">
                  <table className="min-w-full text-left font-mono text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-emerald-400 font-bold">
                        <th className="px-2 py-1.5">เลขที่</th>
                        <th className="px-2 py-1.5">เลขประจำตัว</th>
                        <th className="px-2 py-1.5">เลขบัตรประชาชน</th>
                        <th className="px-2 py-1.5">คำนำหน้า</th>
                        <th className="px-2 py-1.5">ชื่อ</th>
                        <th className="px-2 py-1.5">นามสกุล</th>
                        <th className="px-2 py-1.5">ชื่อเล่น</th>
                        <th className="px-2 py-1.5">ชั้น/ห้อง</th>
                        <th className="px-2 py-1.5">เพศ</th>
                        <th className="px-2 py-1.5">วันเกิด</th>
                        <th className="px-2 py-1.5">เบอร์โทรผู้ปกครอง</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 text-slate-300">
                      <tr>
                        <td className="px-2 py-1.5 text-slate-500">1</td>
                        <td className="px-2 py-1.5 text-cyan-400">10001</td>
                        <td className="px-2 py-1.5 text-slate-400">1330501234561</td>
                        <td className="px-2 py-1.5 text-slate-400">เด็กชาย</td>
                        <td className="px-2 py-1.5 font-sans font-bold text-white">กิตติศักดิ์</td>
                        <td className="px-2 py-1.5 font-sans">รักการเรียน</td>
                        <td className="px-2 py-1.5 font-sans text-amber-300">กิต</td>
                        <td className="px-2 py-1.5 text-emerald-300">ป.5/1</td>
                        <td className="px-2 py-1.5 text-sky-400">ชาย</td>
                        <td className="px-2 py-1.5 text-slate-400">15/05/2557</td>
                        <td className="px-2 py-1.5 text-slate-300">0812345678</td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1.5 text-slate-500">2</td>
                        <td className="px-2 py-1.5 text-cyan-400">10002</td>
                        <td className="px-2 py-1.5 text-slate-400">1330501234562</td>
                        <td className="px-2 py-1.5 text-slate-400">เด็กหญิง</td>
                        <td className="px-2 py-1.5 font-sans font-bold text-white">กัลยาณี</td>
                        <td className="px-2 py-1.5 font-sans">มุ่งมั่นศึกษา</td>
                        <td className="px-2 py-1.5 font-sans text-amber-300">กิ๊ฟ</td>
                        <td className="px-2 py-1.5 text-emerald-300">ป.5/1</td>
                        <td className="px-2 py-1.5 text-pink-400">หญิง</td>
                        <td className="px-2 py-1.5 text-slate-400">20/08/2557</td>
                        <td className="px-2 py-1.5 text-slate-300">0898765432</td>
                      </tr>
                      <tr>
                        <td className="px-2 py-1.5 text-slate-500">1</td>
                        <td className="px-2 py-1.5 text-cyan-400">10003</td>
                        <td className="px-2 py-1.5 text-slate-400">1330501234563</td>
                        <td className="px-2 py-1.5 text-slate-400">เด็กชาย</td>
                        <td className="px-2 py-1.5 font-sans font-bold text-white">ชลวิทย์</td>
                        <td className="px-2 py-1.5 font-sans">เจริญพร</td>
                        <td className="px-2 py-1.5 font-sans text-amber-300">บอส</td>
                        <td className="px-2 py-1.5 text-sky-300">ป.6/1</td>
                        <td className="px-2 py-1.5 text-sky-400">ชาย</td>
                        <td className="px-2 py-1.5 text-slate-400">02/11/2556</td>
                        <td className="px-2 py-1.5 text-slate-300">0861112233</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/80 px-6 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={exportExcelTemplate}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2F7D5B] px-4 py-2 text-xs font-black text-white shadow-md hover:bg-[#1C342B]"
                >
                  <FileSpreadsheet size={16} />
                  ดาวน์โหลดแม่แบบ Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={exportCsvTemplate}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-black text-slate-200 hover:bg-slate-700"
                >
                  <Download size={16} />
                  ดาวน์โหลดแม่แบบ CSV (.csv)
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowSchemaGuideModal(false)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-5 py-2 text-xs font-black text-slate-300 hover:bg-slate-700 hover:text-white"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Bottom Import Dock */}
      {validPreviewRows.length > 0 && activeMainTab === 'import' && (
        <aside
          aria-label="แถบดำเนินการนำเข้าด่วน"
          className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 sm:left-6 sm:right-6 z-40 max-w-4xl mx-auto rounded-3xl bg-[#1C342B]/95 text-white backdrop-blur-md p-3.5 sm:p-4 shadow-2xl border border-[#2F7D5B]/50 ring-1 ring-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-4 duration-300"
        >
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#2F7D5B] to-[#1C342B] text-white shadow-md border border-white/15">
              <Save size={22} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-black text-white">
                  พร้อมนำเข้า {validPreviewRows.length} รายชื่อ
                </span>
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                  importMode === 'overwrite'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                }`}>
                  {importMode === 'overwrite' ? <AlertTriangle size={11} aria-hidden="true" /> : <RotateCcw size={11} aria-hidden="true" />}
                  {importMode === 'overwrite' ? 'โหมดลบทับ' : 'โหมดผสาน'}
                </span>
              </div>
              <p className="text-xs text-emerald-100/80 font-bold truncate">
                {resolvedTargetSummary.length > 0
                  ? `เป้าหมาย: ${resolvedTargetSummary.map((item) => `${item.label} (${item.count})`).join(', ')}`
                  : 'จากไฟล์ Excel / CSV'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 justify-end">
            <button
              type="button"
              onClick={() => previewSectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
              className="h-11 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white/90 flex items-center gap-1.5 transition"
            >
              <Eye size={15} />
              ดูตาราง Preview
            </button>
            <button
              type="button"
              onClick={requestImport}
              disabled={
                isSubmitting ||
                validPreviewRows.length === 0 ||
                (importMode === 'overwrite' && overwriteScope === 'all_workspace' && !confirmOverwriteWorkspace)
              }
              className={`h-11 px-6 rounded-xl text-sm font-black flex items-center justify-center gap-2 shadow-lg transition-all active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-500 ${
                importMode === 'overwrite'
                  ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/30'
                : 'bg-[#2F7D5B] hover:bg-[#25664A] text-white'
              }`}
            >
              {isSubmitting ? (
                <>กำลังนำเข้า...</>
              ) : importMode === 'overwrite' ? (
                <>
                  <Trash2 size={16} />
                  ลบทับ & บันทึก ({validPreviewRows.length})
                </>
              ) : (
                <>
                  <Save size={16} />
                  กดนำเข้าทันที ({validPreviewRows.length} คน)
                </>
              )}
            </button>
          </div>
        </aside>
      )}
    </main>
  );
}
