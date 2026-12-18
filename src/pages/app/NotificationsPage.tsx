import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Activity,
  ArrowRight,
  Banknote,
  Bell,
  CalendarDays,
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  KeyRound,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Filter,
  HeartPulse,
  Home,
  RefreshCw,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  UserX,
  Users,
} from 'lucide-react';

import { ContextLink as Link } from '../../components/navigation/ContextLink';
import { TelegramAutomationPanel } from '../../components/notifications/TelegramAutomationPanel';
import { useLocation } from 'react-router-dom';
import { NexusAuroraInline } from '../../components/system/NexusAuroraLoader';
import { isDemoSession } from '../../lib/auth';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';
import { getTeacherClassroomScope, type ScopedClassroom } from '../../lib/teacherClassrooms';
import { getBangkokDate } from '../../lib/date';
import { formatReportDate } from '../../lib/parentReportFormat';
import { buildSchedulePeriods, loadScheduleSettings, makeScheduleCellKey, type DayName, type ScheduleSettings } from '../../lib/scheduleSettings';
import {
  defaultNotificationPreferences,
  diffDaysIso,
  formatShortThaiDate,
  formatThaiDayRange,
  getCalendarTypeLabel,
  groupConsecutiveCalendarItems,
  mergeNotificationPreferences,
  type CalendarNoticeItem,
  type DeliveryLogEntry,
  type ScheduleLessonSummary,
  type TeacherNotificationPreferences,
} from '../../lib/telegramAutomationPreferences';
import type { AppSessionContext } from '../../types/core';
import { AutomationCenterPage } from './AutomationCenterPage';

interface NotificationsPageProps {
  initialTab?: NotificationTab;
  session: AppSessionContext;
}

type NotificationFilter = 'all' | 'unread';
type TelegramConnectionStatus = 'disconnected' | 'pending' | 'connected';
type NotificationTab = 'tasks' | 'early-warning' | 'inbox' | 'activity' | 'settings';

type NotificationClassroom = ScopedClassroom;

function isMissingNotificationPreferencesTable(error: { code?: string; message?: string } | null | undefined) {
  return error?.code === '42P01'
    || error?.code === 'PGRST205'
    || /teacher_notification_preferences.*(not found|does not exist|schema cache)/i.test(error?.message || '');
}

interface NotificationRow {
  body: string;
  created_at: string;
  data: Record<string, unknown>;
  id: string;
  privacy_level: 'normal' | 'restricted' | 'sensitive';
  profile_id: string | null;
  read_at: string | null;
  title: string;
  type: string;
  workspace_id: string | null;
}

interface ActivityLogRow {
  action: string;
  created_at: string;
  entity_id: string | null;
  id: string;
  metadata: Record<string, unknown> | null;
}

interface ActivityFeedEntry extends ActivityLogRow {
  details: string[];
  moneyDirection?: 'deposit' | 'withdrawal';
  amount?: number;
  summary: string;
  title: string;
}

interface AttendanceActivityRecord {
  session_id: string;
  status: string;
  student: { first_name?: string; last_name?: string; student_code?: string } | null;
}

interface SavingsActivityTransaction {
  amount: number;
  id: string;
  student_id: string;
  student: { first_name?: string; last_name?: string; student_code?: string } | null;
  transaction_type: string;
}

interface ActivityStudentDirectoryRow {
  first_name?: string;
  id: string;
  last_name?: string;
  student_code?: string;
}

interface CareCaseItem {
  caseType: string;
  id: string;
  nextAction?: string | null;
  openedAt: string;
  riskLevel: 'normal' | 'watch' | 'urgent';
  studentName: string;
  summary: string;
}

interface EarlyWarningItem {
  id: string;
  reason: string;
  severity: string;
  signalType: string;
  studentName: string;
}

interface HomeVisitItem {
  completionPercent: number;
  id: string;
  studentName: string;
}

const demoNotifications: NotificationRow[] = [
  {
    body: 'มีนักเรียน 2 คนขาดเรียนช่วงเช้า (ด.ช. ธีรภัทร, ด.ญ. กานดา) ระบบเตรียมรายการสำหรับติดตามผู้ปกครองแล้ว',
    created_at: new Date().toISOString(),
    data: { channels: ['in_app'], source: 'attendance' },
    id: 'demo-notification-1',
    privacy_level: 'normal',
    profile_id: 'demo-teacher',
    read_at: null,
    title: 'สรุปเช็คชื่อวันนี้: พบนักเรียนขาดเรียน',
    type: 'attendance_alert',
    workspace_id: 'demo-workspace',
  },
  {
    body: 'เคสดูแลช่วยเหลือ ด.ช. ธีรภัทร ยอดเยี่ยม ถูกยกระดับเป็น "ด่วน" เนื่องจากขาดเรียนเกิน 4 วัน',
    created_at: new Date(Date.now() - 1000 * 60 * 120).toISOString(),
    data: { channels: ['in_app'], source: 'student_care' },
    id: 'demo-notification-2',
    privacy_level: 'restricted',
    profile_id: 'demo-teacher',
    read_at: null,
    title: 'แจ้งเตือนเคสดูแลนักเรียนเร่งด่วน',
    type: 'student_care_alert',
    workspace_id: 'demo-workspace',
  },
  {
    body: 'คำเชิญ Parent Portal ถูกส่งออกรอบล่าสุดเรียบร้อยแล้ว มีผู้ปกครองเปิดใช้งานแล้ว 18 บัญชี',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
    data: { channels: ['in_app'], source: 'portal_invitation' },
    id: 'demo-notification-3',
    privacy_level: 'normal',
    profile_id: 'demo-teacher',
    read_at: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
    title: 'ความคืบหน้า Parent Portal',
    type: 'portal_invite_batch',
    workspace_id: 'demo-workspace',
  },
];

const demoCareCases: CareCaseItem[] = [
  {
    caseType: 'ขาดเรียนต่อเนื่อง',
    id: 'demo-case-1',
    nextAction: 'นัดหมายเยี่ยมบ้านด่วนช่วงเย็นวันนี้ พร้อมติดต่อผู้ปกครอง',
    openedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    riskLevel: 'urgent',
    studentName: 'ด.ช. ธีรภัทร ยอดเยี่ยม (เลขที่ 4)',
    summary: 'ขาดเรียนต่อเนื่อง 4 วันโดยไม่ทราบสาเหตุ ผู้ปกครองยังไม่รับสายโทรศัพท์',
  },
  {
    caseType: 'พฤติกรรมเสี่ยง/แยกตัว',
    id: 'demo-case-2',
    nextAction: 'ประสานครูแนะแนวและจัดเวลาคุยรายบุคคล',
    openedAt: new Date(Date.now() - 86400000 * 5).toISOString(),
    riskLevel: 'watch',
    studentName: 'ด.ญ. กานดา วงศ์สุวรรณ (เลขที่ 12)',
    summary: 'ไม่เข้าร่วมกิจกรรมกลุ่ม มีอาการซึมเศร้าและไม่พูดคุยกับเพื่อนในชั้นเรียน',
  },
];

const demoEarlyWarnings: EarlyWarningItem[] = [
  {
    id: 'demo-ew-1',
    reason: 'คะแนนสอบเก็บคะแนนคณิตศาสตร์ลดลงกว่า 25% เมื่อเทียบกับรอบก่อน',
    severity: 'high',
    signalType: 'คะแนนลดลงผิดปกติ',
    studentName: 'ด.ช. ภานุวัฒน์ ใจหาญ (เลขที่ 8)',
  },
  {
    id: 'demo-ew-2',
    reason: 'มาสายเกิน 4 ครั้งในช่วง 2 สัปดาห์ที่ผ่านมา',
    severity: 'medium',
    signalType: 'สถิติมาสายสะสม',
    studentName: 'ด.ช. อัครพงษ์ สุขใจ (เลขที่ 15)',
  },
];

const demoHomeVisits: HomeVisitItem[] = [
  { completionPercent: 40, id: 'demo-hv-1', studentName: 'ด.ช. ชัยวัฒน์ มั่นคง (เลขที่ 2)' },
  { completionPercent: 20, id: 'demo-hv-2', studentName: 'ด.ญ. นลินี วงศ์สว่าง (เลขที่ 7)' },
  { completionPercent: 0, id: 'demo-hv-3', studentName: 'ด.ช. ธีรภัทร ยอดเยี่ยม (เลขที่ 4)' },
];

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(new Date(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeZone: 'Asia/Bangkok',
  }).format(new Date(value));
}

function activityStudentName(student: AttendanceActivityRecord['student']) {
  if (!student) return 'ไม่พบชื่อนักเรียน';
  const name = `${student.first_name || ''} ${student.last_name || ''}`.trim();
  return student.student_code ? `${name} (เลขที่ ${student.student_code})` : name || 'ไม่พบชื่อนักเรียน';
}

function buildActivityFeed(
  logs: ActivityLogRow[],
  attendanceRecords: AttendanceActivityRecord[],
  savingsTransactions: SavingsActivityTransaction[],
  studentDirectory: ActivityStudentDirectoryRow[],
): ActivityFeedEntry[] {
  const recordsBySession = new Map<string, AttendanceActivityRecord[]>();
  attendanceRecords.forEach((record) => {
    const current = recordsBySession.get(record.session_id) || [];
    current.push(record);
    recordsBySession.set(record.session_id, current);
  });
  const transactionsById = new Map(savingsTransactions.map((transaction) => [transaction.id, transaction]));
  const studentsById = new Map(studentDirectory.map((student) => [student.id, student]));

  return logs.map((log) => {
    const metadata = log.metadata || {};
    if (log.action === 'attendance.records.saved') {
      const records = log.entity_id ? recordsBySession.get(log.entity_id) || [] : [];
      const statusCounts = records.reduce<Record<string, number>>((counts, record) => {
        counts[record.status] = (counts[record.status] || 0) + 1;
        return counts;
      }, {});
      ['absent', 'late', 'leave', 'present', 'sick'].forEach((status) => {
        const snapshotCount = metadata[`${status}_count`];
        if (typeof snapshotCount === 'number') statusCounts[status] = snapshotCount;
      });
      const statusNames: Record<string, string> = { absent: 'ขาด', activity: 'กิจกรรม', late: 'สาย', leave: 'ลา', present: 'มา', sick: 'ป่วย' };
      const countSummary = Object.entries(statusNames)
        .filter(([key]) => (statusCounts[key] || 0) > 0)
        .map(([key, label]) => `${label} ${statusCounts[key]} คน`);
      const details = ['late', 'absent', 'leave', 'sick'].flatMap((status) => {
        const snapshotIds = metadata[`${status}_student_ids`];
        const names = Array.isArray(snapshotIds)
          ? snapshotIds.map((id) => {
            const student = studentsById.get(String(id));
            return student ? activityStudentName(student) : 'ไม่พบชื่อ (ข้อมูลนักเรียนถูกนำออกแล้ว)';
          })
          : records.filter((record) => record.status === status).map((record) => activityStudentName(record.student));
        return names.length ? [`${statusNames[status]}: ${names.join(', ')}`] : [];
      });
      const subjectName = String(metadata.subject_name || '');
      const periodLabel = String(metadata.period_label || '');
      return {
        ...log,
        details,
        summary: `${Number(metadata.student_count ?? records.length)} รายการ${countSummary.length ? ` · ${countSummary.join(' · ')}` : ''}`,
        title: subjectName ? `เช็กชื่อวิชา${subjectName}${periodLabel ? ` (${periodLabel})` : ''}` : `เช็กชื่อประจำชั้น${metadata.classroom_name ? ` · ${String(metadata.classroom_name)}` : ''}`,
      };
    }

    if (log.action === 'attendance.records.undo') {
      return {
        ...log,
        details: [],
        summary: `ย้อนผลเช็กชื่อ ${Number(metadata.restored_record_count || 0)} รายการ`,
        title: 'ย้อนผลการเช็กชื่อ',
      };
    }

    if (log.action === 'savings_transaction.created') {
      const transaction = log.entity_id ? transactionsById.get(log.entity_id) : undefined;
      const amount = Number(transaction?.amount ?? metadata.amount ?? 0);
      const action = transaction?.transaction_type === 'withdrawal' ? 'ถอน' : 'ฝาก';
      return {
        ...log,
        details: transaction?.student ? [`นักเรียน: ${activityStudentName(transaction.student)}`] : [],
        amount,
        moneyDirection: transaction?.transaction_type === 'withdrawal' ? 'withdrawal' : 'deposit',
        summary: `${action} ${amount.toLocaleString('th-TH')} บาท`,
        title: 'บันทึกรายการเงินออม',
      };
    }

    const transaction = log.entity_id ? transactionsById.get(log.entity_id) : undefined;
    const oldAmount = Number(transaction?.amount || 0);
    const newAmount = Number(metadata.replacement_amount || 0);
    return {
      ...log,
      details: [String(metadata.correction_reason || 'มีการแก้ไขรายการเงินออม')],
      summary: `แก้ไขยอด ${oldAmount.toLocaleString('th-TH')} → ${newAmount.toLocaleString('th-TH')} บาท`,
      title: 'แก้ไขรายการเงินออม',
    };
  });
}

function getPrivacyClass(level: NotificationRow['privacy_level']) {
  if (level === 'sensitive') return 'bg-rose-50 text-rose-700 ring-rose-100';
  if (level === 'restricted') return 'bg-amber-50 text-amber-700 ring-amber-100';
  return 'bg-cyan-50 text-cyan-700 ring-cyan-100';
}

function resolveTabFromUrl(search: string, initialTab?: NotificationTab): NotificationTab {
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  const view = params.get('view');
  if (tab === 'early-warning' || tab === 'automation' || view === 'automation') return 'early-warning';
  if (tab === 'settings' || tab === 'activity' || tab === 'inbox' || tab === 'tasks') return tab;
  return initialTab || 'tasks';
}

export function NotificationsPage({ initialTab, session }: NotificationsPageProps) {
  const location = useLocation();
  const demoMode = isDemoSession(session);
  const workspaceId = session.workspace?.id || '';

  // Tabs: งานค้าง | เด็กเสี่ยง & อนุมัติส่ง | ความเคลื่อนไหว | กล่องแจ้งเตือน | ตั้งค่ารายงาน
  const [activeTab, setActiveTab] = useState<NotificationTab>(() => resolveTabFromUrl(location.search, initialTab));
  useEffect(() => {
    setActiveTab(resolveTabFromUrl(location.search, initialTab));
  }, [initialTab, location.search]);
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [isLoading, setIsLoading] = useState(Boolean(supabase && session.workspace));
  const [isDispatching, setIsDispatching] = useState(false);
  const [notice, setNotice] = useState<string | null>(
    isSupabaseReady ? null : 'โหมดตัวอย่าง: เชื่อมต่อข้อมูลจำลองเพื่อการสาธิตการทำงานจริง'
  );
  const [notifications, setNotifications] = useState<NotificationRow[]>(demoNotifications);
  const [activityEntries, setActivityEntries] = useState<ActivityFeedEntry[]>([]);
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);
  const [preferences, setPreferences] = useState<TeacherNotificationPreferences>(defaultNotificationPreferences);
  const [savedPreferencesSnapshot, setSavedPreferencesSnapshot] = useState<string>(() => JSON.stringify(defaultNotificationPreferences));
  const [preferenceClassrooms, setPreferenceClassrooms] = useState<NotificationClassroom[]>([]);
  const [isClassroomPickerExpanded, setIsClassroomPickerExpanded] = useState(false);
  const [isSavingPreferences, setIsSavingPreferences] = useState(false);
  const [telegramStatus, setTelegramStatus] = useState<TelegramConnectionStatus>('disconnected');
  const [telegramBotUsername, setTelegramBotUsername] = useState<string | null>(null);
  const [telegramToken, setTelegramToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [telegramCode, setTelegramCode] = useState('');
  const [telegramBotUrl, setTelegramBotUrl] = useState<string | null>(null);
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [cloudScheduleSettings, setCloudScheduleSettings] = useState<ScheduleSettings | null>(null);
  const [upcomingCalendarItems, setUpcomingCalendarItems] = useState<CalendarNoticeItem[]>([]);
  const [deliveryLogs, setDeliveryLogs] = useState<DeliveryLogEntry[]>([]);
  const [isLoadingDeliveryLogs, setIsLoadingDeliveryLogs] = useState(false);

  // Live Task States
  const [attendanceCheckedToday, setAttendanceCheckedToday] = useState<boolean>(true);
  const [nonAttendanceDayReason, setNonAttendanceDayReason] = useState<string | null>(null);
  const [absentStudentsToday, setAbsentStudentsToday] = useState<number>(demoMode ? 2 : 0);
  const [lateStudentsToday, setLateStudentsToday] = useState<number>(demoMode ? 1 : 0);
  const [careCases, setCareCases] = useState<CareCaseItem[]>(demoMode ? demoCareCases : []);
  const [earlyWarnings, setEarlyWarnings] = useState<EarlyWarningItem[]>(demoMode ? demoEarlyWarnings : []);
  const [earlyWarningTotalCount, setEarlyWarningTotalCount] = useState<number>(demoMode ? demoEarlyWarnings.length : 0);
  const [pendingHomeVisits, setPendingHomeVisits] = useState<HomeVisitItem[]>(demoMode ? demoHomeVisits : []);
  const [totalStudentsCount, setTotalStudentsCount] = useState<number>(demoMode ? 35 : 0);
  const [isLoadingTasks, setIsLoadingTasks] = useState<boolean>(false);
  const preferenceClassroomScope = getTeacherClassroomScope(session, preferenceClassrooms);
  const reportClassrooms = preferenceClassroomScope.allClassrooms.filter((room) => preferences.reportClassroomIds === null || preferences.reportClassroomIds.includes(room.id));
  const reportGrades = [...new Set(preferenceClassroomScope.allClassrooms.map((room) => room.name.split('/')[0]))];
  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(preferences) !== savedPreferencesSnapshot,
    [preferences, savedPreferencesSnapshot],
  );

  useEffect(() => {
    let isMounted = true;
    async function loadPreferences() {
      if (demoMode || !supabase || !workspaceId) {
        try {
          const raw = window.localStorage.getItem(`classcare:notification-preferences:${workspaceId}:${session.profile.id}`);
          if (isMounted && raw) {
            const merged = mergeNotificationPreferences(JSON.parse(raw));
            setPreferences(merged);
            setSavedPreferencesSnapshot(JSON.stringify(merged));
          }
        } catch { /* Use defaults if local demo settings are unavailable. */ }
        return;
      }
      const [{ data, error }, classroomsResult] = await Promise.all([
        supabase.from('teacher_notification_preferences').select('preferences').eq('workspace_id', workspaceId).eq('profile_id', session.profile.id).maybeSingle(),
        supabase.from('classrooms').select('id,name,grade_level,academic_year,homeroom_teacher_profile_id,status').eq('workspace_id', workspaceId).eq('status', 'active').order('name'),
      ]);
      if (!isMounted) return;
      if (!error && data?.preferences) {
        const merged = mergeNotificationPreferences(data.preferences);
        setPreferences(merged);
        setSavedPreferencesSnapshot(JSON.stringify(merged));
      } else if (isMissingNotificationPreferencesTable(error)) {
        if (isMounted) setNotice('ยังโหลดการตั้งค่ารายงานไม่ได้ กรุณาอัปเดตฐานข้อมูลโรงเรียนก่อน แล้วลองใหม่');
      }
      if (classroomsResult.data) {
        const scope = getTeacherClassroomScope(session, classroomsResult.data as NotificationClassroom[]);
        setPreferenceClassrooms([...scope.homeroomClassrooms, ...scope.teachingClassrooms]);
      }
    }
    void loadPreferences();
    return () => { isMounted = false; };
  }, [demoMode, session, workspaceId]);

  const refreshDeliveryLogs = useCallback(async () => {
    if (demoMode || !supabase || !workspaceId) return;
    setIsLoadingDeliveryLogs(true);
    try {
      const { data, error } = await supabase.rpc('get_my_notification_delivery_log', {
        limit_rows: 20,
        target_workspace_id: workspaceId,
      });
      if (!error && Array.isArray(data)) {
        setDeliveryLogs(data as DeliveryLogEntry[]);
      }
    } finally {
      setIsLoadingDeliveryLogs(false);
    }
  }, [demoMode, workspaceId]);

  useEffect(() => {
    let active = true;
    if (activeTab !== 'settings' || demoMode || !supabase || !workspaceId) return;
    const todayStr = getBangkokDate();
    const endDt = new Date(`${todayStr}T12:00:00+07:00`);
    endDt.setUTCDate(endDt.getUTCDate() + 14);
    const endDateStr = endDt.toISOString().slice(0, 10);

    void refreshDeliveryLogs();

    void Promise.all([
      supabase
        .from('teacher_schedule_settings')
        .select('settings')
        .eq('workspace_id', workspaceId)
        .eq('profile_id', session.profile.id)
        .maybeSingle(),
      supabase.from('workspace_schedule_settings').select('settings').eq('workspace_id', workspaceId).maybeSingle(),
      supabase
        .from('school_calendar_days')
        .select('calendar_date,title,day_type,metadata')
        .eq('workspace_id', workspaceId)
        .gte('calendar_date', todayStr)
        .lte('calendar_date', endDateStr)
        .order('calendar_date', { ascending: true }),
    ]).then(([personalScheduleRes, workspaceScheduleRes, calendarRes]) => {
      if (!active) return;
      const personalCloud =
        !personalScheduleRes.error && personalScheduleRes.data?.settings && typeof personalScheduleRes.data.settings === 'object'
          ? (personalScheduleRes.data.settings as Partial<ScheduleSettings>)
          : null;
      const workspaceCloud =
        !workspaceScheduleRes.error && workspaceScheduleRes.data?.settings && typeof workspaceScheduleRes.data.settings === 'object'
          ? (workspaceScheduleRes.data.settings as Partial<ScheduleSettings>)
          : null;
      const cloud = personalCloud || workspaceCloud;
      if (cloud) {
        const localFallback = loadScheduleSettings(session.workspace?.classroomName, workspaceId);
        setCloudScheduleSettings({
          ...localFallback,
          ...cloud,
          activeDays: Array.isArray(cloud.activeDays) && cloud.activeDays.length ? cloud.activeDays : localFallback.activeDays,
          cells: cloud.cells && typeof cloud.cells === 'object' ? cloud.cells : localFallback.cells,
        });
      }
      if (!calendarRes.error && Array.isArray(calendarRes.data)) {
        setUpcomingCalendarItems(calendarRes.data as CalendarNoticeItem[]);
      }
    });

    return () => {
      active = false;
    };
  }, [activeTab, demoMode, refreshDeliveryLogs, session.profile.id, session.workspace?.classroomName, workspaceId]);

  const todayDateStr = useMemo(() => getBangkokDate(), []);
  const activeScheduleSettings = useMemo(
    () => cloudScheduleSettings || loadScheduleSettings(session.workspace?.classroomName, workspaceId),
    [cloudScheduleSettings, session.workspace?.classroomName, workspaceId],
  );
  const totalWeeklyLessonsCount = useMemo(
    () => Object.values(activeScheduleSettings.cells || {}).filter((cell) => Boolean(cell?.subject?.trim())).length,
    [activeScheduleSettings],
  );
  const todayLessonsForPreview = useMemo<ScheduleLessonSummary[]>(() => {
    const schedule = activeScheduleSettings;
    const weekdayByIndex: Record<number, DayName> = {
      0: 'อาทิตย์',
      1: 'จันทร์',
      2: 'อังคาร',
      3: 'พุธ',
      4: 'พฤหัสบดี',
      5: 'ศุกร์',
      6: 'เสาร์',
    };
    const weekday = weekdayByIndex[new Date(`${todayDateStr}T12:00:00+07:00`).getUTCDay()];
    if (!schedule.activeDays.includes(weekday)) return [];
    const periods = buildSchedulePeriods(schedule);
    const teacherName = (session.profile.displayName || '').trim().toLowerCase();
    const shouldFilterByRooms = preferences.classReminder.scheduleScope === 'selected_rooms' && preferences.reportClassroomIds !== null;
    return periods
      .map((period) => ({ period, cell: schedule.cells[makeScheduleCellKey(weekday, period.index)] }))
      .filter(({ cell }) => {
        if (!cell?.subject) return false;
        if (
          shouldFilterByRooms
          && cell.classroom
          && !reportClassrooms.some((room) => room.name === cell.classroom || room.name.split('/')[0] === cell.classroom)
        ) {
          return false;
        }
        if (preferences.classReminder.onlyMyTeacherName && teacherName) {
          const cellTeacher = (cell.teacherName || '').trim().toLowerCase();
          if (cellTeacher && !cellTeacher.includes(teacherName) && !teacherName.includes(cellTeacher)) {
            return false;
          }
        }
        return true;
      })
      .map(({ period, cell }) => ({
        label: period.label,
        start: period.start,
        end: period.end,
        subject: cell.subject,
        subjectCode: cell.subjectCode,
        classroom: cell.classroom,
        teacherName: cell.teacherName,
        substituteTeacherName:
          preferences.classReminder.includeSubstitute
          && cell.substituteTeacherName?.trim()
          && (!cell.substituteDate || cell.substituteDate === todayDateStr)
            ? cell.substituteTeacherName.trim()
            : undefined,
      }));
  }, [
    activeScheduleSettings,
    preferences.classReminder.includeSubstitute,
    preferences.classReminder.onlyMyTeacherName,
    preferences.classReminder.scheduleScope,
    preferences.reportClassroomIds,
    reportClassrooms,
    session.profile.displayName,
    todayDateStr,
  ]);

  async function savePreferences(nextPreferences = preferences) {
    setIsSavingPreferences(true);
    setNotice(null);
    if (demoMode || !supabase || !workspaceId) {
      try {
        window.localStorage.setItem(`classcare:notification-preferences:${workspaceId}:${session.profile.id}`, JSON.stringify(nextPreferences));
        setSavedPreferencesSnapshot(JSON.stringify(nextPreferences));
        setNotice('บันทึกการตั้งค่าในเครื่องนี้แล้ว (โหมดตัวอย่าง)');
      } catch {
        setNotice('บันทึกการตั้งค่าไม่สำเร็จ กรุณาลองอีกครั้ง');
      }
      setIsSavingPreferences(false);
      return;
    }
    try {
      const { error } = await supabase.from('teacher_notification_preferences').upsert({
        workspace_id: workspaceId,
        profile_id: session.profile.id,
        preferences: nextPreferences,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'workspace_id,profile_id' });
      if (isMissingNotificationPreferencesTable(error)) {
        setNotice('ยังบันทึกการตั้งค่าไม่ได้ กรุณาอัปเดตฐานข้อมูลโรงเรียนก่อน แล้วลองใหม่');
      } else if (error) {
        setNotice(`บันทึกไม่สำเร็จ: ${error.message}`);
      } else {
        setSavedPreferencesSnapshot(JSON.stringify(nextPreferences));
        setNotice('บันทึกตัวเลือกการรายงานของคุณครูแล้ว');
      }
    } catch (error) {
      setNotice(`บันทึกไม่สำเร็จ: ${error instanceof Error ? error.message : 'กรุณาลองอีกครั้ง'}`);
    } finally {
      setIsSavingPreferences(false);
    }
  }

  function updatePreferences(update: (current: TeacherNotificationPreferences) => TeacherNotificationPreferences) {
    setPreferences((current) => update(current));
  }

  const manageTelegram = useCallback(async (action: 'status' | 'connect' | 'start' | 'confirm' | 'disconnect' | 'test', values: { chatId?: string; code?: string; token?: string } = {}) => {
    if (!supabase || !workspaceId || demoMode) {
      setNotice('การเชื่อม Telegram ใช้ได้เมื่อเข้าสู่ระบบโรงเรียนที่เชื่อมฐานข้อมูลแล้ว');
      return null;
    }
    const { data, error } = await supabase.functions.invoke('manage-telegram-account', {
      body: { action, workspaceId, ...values },
    });
    const result = data as { botUrl?: string; botUsername?: string | null; error?: string; expiresAt?: string; status?: TelegramConnectionStatus | 'needs_start' | 'sent' } | null;
    if (error || result?.error) {
      let message = result?.error || '';
      const context = (error as { context?: unknown } | null)?.context;
      if (!message && context instanceof Response) {
        const responseBody = await context.clone().json().catch(() => null) as { error?: string } | null;
        message = responseBody?.error || '';
      }
      message ||= error?.message || 'เชื่อม Telegram ไม่สำเร็จ';
      setNotice(message.includes('teacher_telegram_connections') || message.includes('manage-telegram-account')
        ? 'ระบบเชื่อม Telegram ยังอัปเดตไม่ครบ กรุณาลองอีกครั้งภายหลัง'
        : message);
      return null;
    }
    return result;
  }, [demoMode, workspaceId]);

  useEffect(() => {
    let active = true;
    if (demoMode || !supabase || !workspaceId) return;
    void manageTelegram('status').then((result) => {
      if (!active || !result) return;
      if (result.status === 'connected' || result.status === 'pending' || result.status === 'disconnected') {
        setTelegramStatus(result.status);
      }
      setTelegramBotUsername(result.botUsername || null);
      setTelegramBotUrl(result.botUrl || null);
    });
    return () => { active = false; };
  }, [demoMode, manageTelegram, workspaceId]);

  async function startTelegramConnection() {
    if (!telegramToken.trim()) {
      setNotice('กรอก Bot Token ก่อนเชื่อมต่อ');
      return;
    }
    setTelegramBusy(true);
    const result = await manageTelegram('start', { token: telegramToken.trim() });
    if (result?.status === 'needs_start') {
      setTelegramBotUrl(result.botUrl || null);
      setTelegramBotUsername(result.botUsername || null);
      setNotice('เปิดบอตจากปุ่มด้านล่าง แล้วกด Start จากนั้นกลับมากด “ส่งรหัสยืนยัน”');
    } else if (result?.status === 'pending') {
      setTelegramStatus('pending');
      setTelegramBotUrl(null);
      setTelegramBotUsername(result.botUsername || null);
      setTelegramToken('');
      setTelegramCode('');
      setNotice('ส่งรหัสยืนยันเข้า Telegram แล้ว รหัสใช้ได้ 10 นาที');
    }
    setTelegramBusy(false);
  }

  async function connectTelegramWithChatId() {
    const token = telegramToken.trim();
    const chatId = telegramChatId.trim();
    if (!token) {
      setNotice('วาง Bot Token จาก BotFather ก่อนครับ');
      return;
    }
    if (!/^-?\d{1,20}$/.test(chatId)) {
      setNotice('กรอก Chat ID เป็นตัวเลข เช่น 123456789');
      return;
    }
    setTelegramBusy(true);
    const result = await manageTelegram('connect', { token, chatId });
    if (result?.status === 'pending') {
      setTelegramStatus('pending');
      setTelegramBotUrl(null);
      setTelegramBotUsername(result.botUsername || null);
      setTelegramToken('');
      setTelegramCode('');
      setNotice('ส่งรหัสยืนยันไปยัง Chat ID แล้ว กรอกรหัสด้านล่างเพื่อเชื่อมให้เสร็จ');
    }
    setTelegramBusy(false);
  }

  async function confirmTelegramConnection() {
    setTelegramBusy(true);
    const result = await manageTelegram('confirm', { code: telegramCode });
    if (result?.status === 'connected') {
      setTelegramStatus('connected');
      setTelegramBotUsername(result.botUsername || null);
      setTelegramCode('');
      setNotice('เชื่อม Telegram สำเร็จแล้ว');
    }
    setTelegramBusy(false);
  }

  async function disconnectTelegram() {
    setTelegramBusy(true);
    const result = await manageTelegram('disconnect');
    if (result?.status === 'disconnected') {
      setTelegramStatus('disconnected');
      setTelegramBotUsername(null);
      setTelegramToken('');
      setTelegramCode('');
      setTelegramBotUrl(null);
      const nextPreferences = { ...preferences, telegramEnabled: false };
      setPreferences(nextPreferences);
      await savePreferences(nextPreferences);
      setNotice('ยกเลิกการเชื่อม Telegram และปิดการรับรายงานแล้ว');
    }
    setTelegramBusy(false);
  }

  async function sendTelegramTest() {
    setTelegramBusy(true);
    const result = await manageTelegram('test');
    if (result?.status === 'sent') setNotice('ส่งข้อความทดสอบถึง Telegram ของคุณแล้ว');
    setTelegramBusy(false);
  }

  async function sendPersonalReport(kind: 'daily_report_test' | 'daily_report_today' | 'savings_daily_summary', title: string, body: string) {
    if (!supabase || !workspaceId || demoMode) {
      setNotice('การส่งรายงาน Telegram ใช้ได้เมื่อเข้าสู่ระบบโรงเรียนที่เชื่อมฐานข้อมูลแล้ว');
      return;
    }
    setTelegramBusy(true);
    setNotice(null);
    try {
      const { data, error } = await supabase.functions.invoke('dispatch-notification', {
        body: {
          body,
          channels: ['telegram'],
          eventId: `${kind}:${getBangkokDate()}:${crypto.randomUUID()}`,
          personalReport: true,
          profileId: session.profile.id,
          title,
          type: kind,
          workspaceId,
        },
      });
      const response = data as { dispatchResults?: Array<{ errorMessage?: string; status?: string }>; error?: string } | null;
      const result = response?.dispatchResults?.[0];
      if (error || response?.error) {
        let message = response?.error || '';
        const context = (error as { context?: unknown } | null)?.context;
        if (!message && context instanceof Response) {
          const responseBody = await context.clone().json().catch(() => null) as { error?: string } | null;
          message = responseBody?.error || '';
        }
        setNotice(message === 'Personal report payload is invalid'
          ? 'ระบบส่งรายงานยังเป็นรุ่นเก่า กรุณาอัปเดตฟังก์ชันส่งรายงานก่อน'
          : message || error?.message || 'ส่งรายงานไม่สำเร็จ กรุณาลองใหม่');
      } else if (result?.status === 'sent') {
        setNotice(kind === 'savings_daily_summary' ? 'ส่งสรุปเงินออมวันนี้ไป Telegram แล้ว' : kind === 'daily_report_today' ? 'ส่งรายงานข้อมูลจริงวันนี้ไป Telegram แล้ว' : 'ส่งรายงานทดสอบวันนี้ไป Telegram แล้ว');
      } else {
        setNotice(result?.errorMessage || 'ยังส่งไม่ได้ กรุณาตรวจการเชื่อม Telegram และเปิดรับรายงาน');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'ส่งรายงานไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setTelegramBusy(false);
    }
  }

  async function sendTodaySavingsSummary() {
    if (!supabase || !workspaceId || demoMode) {
      setNotice('การส่งรายงาน Telegram ใช้ได้เมื่อเข้าสู่ระบบโรงเรียนที่เชื่อมฐานข้อมูลแล้ว');
      return;
    }
    const classroomIds = reportClassrooms.map((room) => room.id);
    if (classroomIds.length === 0) {
      setNotice('ยังไม่มีห้องเรียนที่บัญชีนี้เข้าถึงได้ จึงสร้างสรุปเงินออมไม่ได้');
      return;
    }
    setTelegramBusy(true);
    setNotice(null);
    const today = getBangkokDate();
    try {
      const { data: studentRows, error: studentError } = await supabase
        .from('students')
        .select('id,first_name,last_name')
        .eq('workspace_id', workspaceId)
        .in('classroom_id', classroomIds);
      if (studentError) {
        setNotice(`อ่านรายชื่อนักเรียนไม่สำเร็จ: ${studentError.message}`);
        return;
      }
      const studentIds = (studentRows || []).map((student) => student.id as string);
      if (studentIds.length === 0) {
        setNotice('ห้องเรียนที่ดูแลยังไม่มีรายชื่อนักเรียน');
        return;
      }
      const { data: transactions, error: savingsError } = await supabase
        .from('savings_transactions')
        .select('student_id,transaction_type,amount')
        .eq('workspace_id', workspaceId)
        .eq('transaction_date', today)
        .in('student_id', studentIds);
      if (savingsError) {
        setNotice(`อ่านรายการออมวันนี้ไม่สำเร็จ: ${savingsError.message}`);
        return;
      }
      const deposits = (transactions || []).filter((row) => row.transaction_type === 'deposit');
      const withdrawals = (transactions || []).filter((row) => row.transaction_type === 'withdrawal');
      const depositTotal = deposits.reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const withdrawalTotal = withdrawals.reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const uniqueSavers = new Set(deposits.map((row) => row.student_id)).size;
      const money = (value: number) => new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 }).format(value);
      const body = [
        session.workspace?.schoolName || 'รายงานชั้นเรียน',
        `ประจำวันที่ ${formatReportDate(today)}`,
        '', 'เรียน ผู้ปกครองนักเรียน', 'ขอแจ้งสรุปเงินออมประจำวัน ดังนี้',
        `นักเรียนที่ออมวันนี้ ${uniqueSavers} คน จาก ${studentIds.length} คน`,
        `ยอดฝากรวม ${money(depositTotal)} บาท (${deposits.length} รายการ)`,
        `ยอดถอนรวม ${money(withdrawalTotal)} บาท (${withdrawals.length} รายการ)`,
      ].join('\n');
      const totals = new Map<string, { deposits: number; withdrawals: number }>();
      for (const transaction of transactions || []) {
        const total = totals.get(transaction.student_id) || { deposits: 0, withdrawals: 0 };
        if (transaction.transaction_type === 'deposit') total.deposits += Number(transaction.amount || 0);
        if (transaction.transaction_type === 'withdrawal') total.withdrawals += Number(transaction.amount || 0);
        totals.set(transaction.student_id, total);
      }
      const names = preferences.summaryOnly ? [] : (studentRows || []).filter((student) => totals.has(student.id)).map((student, index) => {
        const total = totals.get(student.id)!;
        return `${index + 1}. ${student.first_name} ${student.last_name} — ฝาก ${money(total.deposits)} บาท / ถอน ${money(total.withdrawals)} บาท`;
      });
      const report = [body, ...(names.length ? ['', 'รายละเอียดรายบุคคล', ...names] : []), '', 'จึงเรียนมาเพื่อทราบ', 'ครูผู้บันทึกเงินออม'].join('\n');
      await sendPersonalReport('savings_daily_summary', 'รายงานเงินออมประจำวัน', report);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'สร้างสรุปเงินออมวันนี้ไม่สำเร็จ');
    } finally {
      setTelegramBusy(false);
    }
  }

  async function sendTodayActualReport() {
    if (!supabase || !workspaceId || demoMode) {
      setNotice('รายงานข้อมูลจริงใช้ได้เมื่อเข้าสู่ระบบโรงเรียนที่เชื่อมฐานข้อมูลแล้ว');
      return;
    }
    if (telegramStatus !== 'connected' || !preferences.telegramEnabled) {
      setNotice('กรุณาเชื่อม Telegram และเปิดรับรายงานก่อน');
      return;
    }
    if (reportClassrooms.length === 0) {
      setNotice('กรุณาเลือกห้องเรียนที่ต้องการรับรายงานก่อน');
      return;
    }
    const today = getBangkokDate();
    const design = preferences.messageDesign;
    const ico = (emoji: string, fallback = '•') => (design.showEmoji ? emoji : fallback);
    const rooms = reportClassrooms;
    const roomNameById = new Map(rooms.map((room) => [room.id, room.name]));
    const money = (value: number) => new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(value);
    const lines: string[] = [];

    setTelegramBusy(true);
    setNotice(null);
    try {
      if (preferences.morningDigest.includeSchedule) {
        if (todayLessonsForPreview.length > 0) {
          lines.push(`${ico('📚')} ตารางสอนวันนี้ (${todayLessonsForPreview.length} คาบ):`);
          const maxLessons = design.density === 'compact' ? 5 : 10;
          todayLessonsForPreview.slice(0, maxLessons).forEach((lesson) => {
            lines.push(`  · ${lesson.start} ${lesson.subject} (${lesson.classroom || '-'})`);
          });
          if (todayLessonsForPreview.length > maxLessons) {
            lines.push(`  · และอีก ${todayLessonsForPreview.length - maxLessons} คาบ`);
          }
        } else {
          lines.push(`${ico('📚')} ตารางสอนวันนี้: ไม่มีคาบสอน`);
        }
      }

      if (preferences.morningDigest.includeCalendar || preferences.calendar.enabled) {
        const maxAdvDays = Math.max(14, ...(preferences.calendar.advanceDays.length ? preferences.calendar.advanceDays : [1]));
        const endDate = new Date(`${today}T12:00:00+07:00`);
        endDate.setUTCDate(endDate.getUTCDate() + maxAdvDays);
        const { data: calRows, error: calError } = await supabase
          .from('school_calendar_days')
          .select('calendar_date,title,day_type,metadata')
          .eq('workspace_id', workspaceId)
          .gte('calendar_date', today)
          .lte('calendar_date', endDate.toISOString().slice(0, 10))
          .order('calendar_date', { ascending: true });
        if (calError) throw new Error(`อ่านปฏิทินไม่สำเร็จ: ${calError.message}`);
        const grouped = groupConsecutiveCalendarItems((calRows || []) as CalendarNoticeItem[]);
        const todayEvs = grouped.filter((g) => today >= g.startDate && today <= g.endDate);
        lines.push(`${ico('📅')} ปฏิทินวันนี้: ${todayEvs.length ? todayEvs.map((e) => e.title).join(', ') : 'เรียนตามปกติ'}`);

        if (preferences.calendar.enabled && preferences.calendar.advanceDays.length > 0) {
          const advSet = new Set(preferences.calendar.advanceDays);
          const upcomingEvs = grouped
            .map((item) => ({ item, diff: diffDaysIso(item.startDate, today) }))
            .filter(({ diff }) => diff > 0 && advSet.has(diff))
            .sort((a, b) => a.diff - b.diff);
          upcomingEvs.forEach(({ item, diff }) => {
            const when = diff === 1 ? 'พรุ่งนี้' : `อีก ${diff} วัน`;
            lines.push(`  · ${when} (${formatThaiDayRange(item.startDate, item.endDate)}): ${item.title} [${getCalendarTypeLabel(item.dayType)}]`);
          });
        }
      }

      const attendanceScopes: Array<{ enabled: boolean; ids: string[]; subject: boolean }> = [
        {
          enabled: preferences.attendance.homeroomEnabled,
          ids: (preferences.attendance.homeroomClassroomIds.length
            ? preferenceClassroomScope.homeroomClassrooms.filter((room) => preferences.attendance.homeroomClassroomIds.includes(room.id))
            : preferenceClassroomScope.homeroomClassrooms
          ).map((room) => room.id),
          subject: false,
        },
        {
          enabled: preferences.attendance.subjectEnabled,
          ids: (preferences.attendance.subjectClassroomIds.length
            ? preferenceClassroomScope.teachingClassrooms.filter((room) => preferences.attendance.subjectClassroomIds.includes(room.id))
            : preferenceClassroomScope.teachingClassrooms
          ).map((room) => room.id),
          subject: true,
        },
      ];
      const enabledScopes = attendanceScopes.filter((scope) => scope.enabled);
      if (enabledScopes.length) {
        const allowedClassroomIds = [...new Set(enabledScopes.flatMap((scope) => scope.ids))].filter((id) => rooms.some((room) => room.id === id));
        if (allowedClassroomIds.length > 0) {
          const { data: sessions, error: sessionError } = await supabase
            .from('attendance_sessions')
            .select('id,classroom_id,period_label,subject_name')
            .eq('workspace_id', workspaceId)
            .eq('attendance_date', today)
            .in('classroom_id', allowedClassroomIds)
            .neq('status', 'archived');
          if (sessionError) throw new Error(`อ่านผลเช็กชื่อวันนี้ไม่สำเร็จ: ${sessionError.message}`);
          const relevantSessions = (sessions || []).filter((row) =>
            enabledScopes.some((scope) => scope.ids.includes(row.classroom_id) && (scope.subject ? Boolean(row.subject_name) : !row.subject_name)),
          );
          const sessionIds = relevantSessions.map((row) => row.id as string);
          const { data: records, error: recordsError } = sessionIds.length
            ? await supabase.from('attendance_records').select('session_id,student_id,status').eq('workspace_id', workspaceId).in('session_id', sessionIds)
            : { data: [], error: null };
          if (recordsError) throw new Error(`อ่านรายละเอียดเช็กชื่อวันนี้ไม่สำเร็จ: ${recordsError.message}`);
          const countsBySession = new Map<string, Record<string, number>>();
          for (const record of records || []) {
            const counts = countsBySession.get(record.session_id) || {};
            counts[record.status] = (counts[record.status] || 0) + 1;
            countsBySession.set(record.session_id, counts);
          }
          const studentNames = new Map<string, string>();
          if (!preferences.summaryOnly && (records || []).length > 0) {
            const studentIds = [...new Set((records || []).map((record) => record.student_id as string))];
            const { data: students } = await supabase.from('students').select('id,first_name,last_name').eq('workspace_id', workspaceId).in('id', studentIds);
            for (const student of students || []) studentNames.set(student.id, `${student.first_name || ''} ${student.last_name || ''}`.trim());
          }
          const recordedSessions = relevantSessions.filter((row) => countsBySession.has(row.id));
          if (recordedSessions.length > 0) {
            lines.push(`${ico('✅')} เช็กชื่อวันนี้ (${recordedSessions.length} รอบ):`);
            recordedSessions.forEach((row) => {
              const counts = countsBySession.get(row.id) || {};
              const bits = [`มา ${counts.present || 0}`, `สาย ${counts.late || 0}`, `ขาด ${counts.absent || 0}`, `ลา ${counts.leave || 0}`, `ป่วย ${counts.sick || 0}`];
              lines.push(`  · ${roomNameById.get(row.classroom_id) || 'ห้องเรียน'}${row.subject_name ? ` (${row.subject_name})` : ''}: ${bits.join(' · ')}`);
              if (!preferences.summaryOnly) {
                const followUps = (records || [])
                  .filter((rec) => rec.session_id === row.id && ['absent', 'late', 'leave', 'sick'].includes(rec.status))
                  .map((rec) => `${({ absent: 'ขาด', late: 'สาย', leave: 'ลา', sick: 'ป่วย' } as Record<string, string>)[rec.status]}: ${studentNames.get(rec.student_id) || 'นักเรียน'}`);
                if (followUps.length > 0) {
                  lines.push(`    (${followUps.slice(0, 6).join(', ')}${followUps.length > 6 ? ' …' : ''})`);
                }
              }
            });
          } else {
            lines.push(`${ico('✅')} เช็กชื่อวันนี้: ยังไม่มีบันทึก`);
          }
        }
      }

      const classroomIds = rooms.map((room) => room.id);
      const { data: studentRows, error: studentError } = await supabase
        .from('students')
        .select('id,first_name,last_name')
        .eq('workspace_id', workspaceId)
        .in('classroom_id', classroomIds);
      if (studentError) throw new Error(`อ่านรายชื่อนักเรียนไม่สำเร็จ: ${studentError.message}`);
      const studentIds = (studentRows || []).map((student) => student.id as string);

      if (preferences.morningDigest.includeTasks) {
        const [casesResult, warningsResult, visitsResult] = studentIds.length
          ? await Promise.all([
              supabase.from('student_care_cases').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).in('student_id', studentIds).in('status', ['open', 'monitoring']),
              supabase.from('early_warning_signals').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).in('student_id', studentIds).eq('status', 'open'),
              supabase.from('student_home_visits').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).in('student_id', studentIds).in('status', ['draft', 'ready']),
            ])
          : [{ count: 0, error: null }, { count: 0, error: null }, { count: 0, error: null }];
        const taskError = casesResult.error || warningsResult.error || visitsResult.error;
        if (taskError) throw new Error(`อ่านงานที่ต้องติดตามไม่สำเร็จ: ${taskError.message}`);
        lines.push(`${ico('⚠️')} งานติดตาม: เคส ${casesResult.count || 0} · เด็กเสี่ยง ${warningsResult.count || 0} · เยี่ยมบ้าน ${visitsResult.count || 0}`);
      }

      if (preferences.afterDailyBrief) {
        const { data: briefRows, error: briefError } = await supabase
          .from('daily_school_briefs')
          .select('title,summary')
          .eq('workspace_id', workspaceId)
          .eq('created_by', session.profile.id)
          .eq('brief_date', today)
          .in('classroom_id', classroomIds)
          .order('created_at', { ascending: false })
          .limit(3);
        if (briefError) throw new Error(`อ่านสรุปประจำวันไม่สำเร็จ: ${briefError.message}`);
        if (briefRows?.length) {
          lines.push(`${ico('📝')} สรุปประจำวัน: ${briefRows.map((b) => b.title).join(', ')}`);
        }
      }

      if (studentIds.length > 0 && preferences.eveningDigest.includeSavings) {
        const { data: transactions, error: savingsError } = await supabase
          .from('savings_transactions')
          .select('student_id,transaction_type,amount')
          .eq('workspace_id', workspaceId)
          .eq('transaction_date', today)
          .in('student_id', studentIds);
        if (savingsError) throw new Error(`อ่านรายการออมวันนี้ไม่สำเร็จ: ${savingsError.message}`);
        const deposits = (transactions || []).filter((row) => row.transaction_type === 'deposit');
        const withdrawals = (transactions || []).filter((row) => row.transaction_type === 'withdrawal');
        const depositTotal = deposits.reduce((sum, row) => sum + Number(row.amount || 0), 0);
        const withdrawalTotal = withdrawals.reduce((sum, row) => sum + Number(row.amount || 0), 0);
        lines.push(
          `${ico('💰')} เงินออม: ออม ${new Set(deposits.map((row) => row.student_id)).size} คน · ฝาก ${money(depositTotal)} บ.${withdrawalTotal > 0 ? ` · ถอน ${money(withdrawalTotal)} บ.` : ''}`,
        );
      }

      const schoolName = session.workspace?.schoolName || session.workspace?.name || '';
      const schoolBadge = design.showSchoolName && schoolName.trim() ? `[${schoolName.trim()}] ` : '';
      const header = `${ico('📊', '[สรุป]')} สรุปข้อมูลจริงวันนี้ · ${formatShortThaiDate(today)} (${rooms.map((r) => r.name).join(', ')})`;
      const prefix = design.headerPrefix.trim();
      const footer = design.footerText.trim();
      const fullLines = [
        ...(prefix ? [prefix] : []),
        `${schoolBadge}${header}`,
        ...(lines.length ? lines : ['ยังไม่มีรายการเปิดไว้สำหรับรายงานวันนี้']),
        ...(footer ? [footer] : []),
      ];
      const reportBody = fullLines.join('\n');
      const safeBody = reportBody.length > 3800 ? `${reportBody.slice(0, 3760)}\n…` : reportBody;
      await sendPersonalReport('daily_report_today', `${schoolBadge}รายงานประจำวัน`.trim(), safeBody);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'สร้างรายงานข้อมูลจริงวันนี้ไม่สำเร็จ');
    } finally {
      setTelegramBusy(false);
    }
  }

  const loadData = useCallback(async () => {
    if (!supabase || !workspaceId || demoMode) {
      setNotifications(demoNotifications);
      setActivityEntries([]);
      setCareCases(demoCareCases);
      setEarlyWarnings(demoEarlyWarnings);
      setPendingHomeVisits(demoHomeVisits);
      setIsLoading(false);
      setIsLoadingTasks(false);
      setIsLoadingActivity(false);
      return;
    }

    setIsLoading(true);
    setIsLoadingTasks(true);
    setIsLoadingActivity(true);
    setNotice(null);

    const todayStr = getBangkokDate();
    const bangkokDayOfWeek = new Date(`${todayStr}T12:00:00+07:00`).getUTCDay();
    const isWeekendToday = bangkokDayOfWeek === 0 || bangkokDayOfWeek === 6;
    const activityFrom = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    try {
      const [
        notifsRes,
        attendanceRes,
        calendarRes,
        careCasesRes,
        signalsRes,
        homeVisitsRes,
        studentsCountRes,
        activityRes,
      ] = await Promise.all([
        supabase
          .from('notifications')
          .select('id,workspace_id,profile_id,type,title,body,data,privacy_level,read_at,created_at')
          .eq('workspace_id', workspaceId)
          .eq('profile_id', session.profile.id)
          .order('created_at', { ascending: false })
          .limit(80),
        supabase
          .from('attendance_sessions')
          .select('id,attendance_date,status,attendance_records(status, student_id)')
          .eq('workspace_id', workspaceId)
          .eq('attendance_date', todayStr),
        supabase
          .from('school_calendar_days')
          .select('title,day_type,affects_attendance')
          .eq('workspace_id', workspaceId)
          .eq('calendar_date', todayStr)
          .limit(1),
        supabase
          .from('student_care_cases')
          .select('id,student_id,case_type,risk_level,status,summary,next_action,opened_at,student:students(id,first_name,last_name,student_code)')
          .eq('workspace_id', workspaceId)
          .in('status', ['open', 'monitoring'])
          .order('risk_level', { ascending: false })
          .order('opened_at', { ascending: false })
          .limit(10),
        supabase
          .from('early_warning_signals')
          .select('id,student_id,signal_type,severity,risk_score,reason,status,student:students(id,first_name,last_name)', { count: 'exact' })
          .eq('workspace_id', workspaceId)
          .eq('status', 'open')
          .order('risk_score', { ascending: false })
          .limit(10),
        supabase
          .from('student_home_visits')
          .select('id,student_id,status,completion_percent,student:students(id,first_name,last_name)')
          .eq('workspace_id', workspaceId)
          .in('status', ['draft', 'ready'])
          .limit(10),
        supabase
          .from('students')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', workspaceId)
          .eq('status', 'active'),
        supabase
          .from('audit_logs')
          .select('id,action,entity_id,metadata,created_at')
          .eq('workspace_id', workspaceId)
          .eq('actor_profile_id', session.profile.id)
          .in('action', ['attendance.records.saved', 'attendance.records.undo', 'savings_transaction.created', 'savings_transaction.corrected'])
          .gte('created_at', activityFrom)
          .order('created_at', { ascending: false })
          .limit(120),
      ]);

      if (notifsRes.data) {
        setNotifications(notifsRes.data as NotificationRow[]);
      }

      const calDay = (calendarRes.data?.[0] || null) as { title?: string; day_type?: string; affects_attendance?: boolean } | null;
      if (calDay && (calDay.affects_attendance === false || calDay.day_type === 'holiday' || calDay.day_type === 'closed')) {
        setNonAttendanceDayReason(calDay.title || 'วันหยุดตามปฏิทินโรงเรียน');
      } else if (isWeekendToday) {
        setNonAttendanceDayReason(bangkokDayOfWeek === 0 ? 'วันอาทิตย์ (วันหยุดสุดสัปดาห์)' : 'วันเสาร์ (วันหยุดสุดสัปดาห์)');
      } else {
        setNonAttendanceDayReason(null);
      }

      // 1. Process Attendance Today
      const sessions = attendanceRes.data || [];
      if (sessions.length > 0) {
        setAttendanceCheckedToday(true);
        let absCount = 0;
        let lateCount = 0;
        for (const s of sessions) {
          const records = (s.attendance_records as Array<{ status: string }>) || [];
          for (const r of records) {
            if (r.status === 'absent') absCount++;
            if (r.status === 'late') lateCount++;
          }
        }
        setAbsentStudentsToday(absCount);
        setLateStudentsToday(lateCount);
      } else {
        setAttendanceCheckedToday(false);
        setAbsentStudentsToday(0);
        setLateStudentsToday(0);
      }

      // 2. Process Care Cases
      if (careCasesRes.data) {
        const mappedCases: CareCaseItem[] = (careCasesRes.data as Record<string, unknown>[]).map((item) => {
          const st = item.student as { first_name?: string; last_name?: string; student_code?: string } | null;
          return {
            caseType: String(item.case_type || 'เคสทั่วไป'),
            id: String(item.id),
            nextAction: item.next_action ? String(item.next_action) : null,
            openedAt: String(item.opened_at || ''),
            riskLevel: (item.risk_level as 'normal' | 'watch' | 'urgent') || 'watch',
            studentName: st?.first_name ? `${st.first_name} ${st.last_name || ''} (${st.student_code || ''})` : 'ไม่ระบุชื่อ',
            summary: String(item.summary || ''),
          };
        });
        setCareCases(mappedCases);
      }

      // 3. Process Signals
      if (signalsRes.data) {
        const mappedSignals: EarlyWarningItem[] = (signalsRes.data as Record<string, unknown>[]).map((item) => {
          const st = item.student as { first_name?: string; last_name?: string } | null;
          return {
            id: String(item.id),
            reason: String(item.reason || ''),
            severity: String(item.severity || 'medium'),
            signalType: String(item.signal_type || 'แจ้งเตือนพฤติกรรม'),
            studentName: st?.first_name ? `${st.first_name} ${st.last_name || ''}` : 'นักเรียนในห้อง',
          };
        });
        setEarlyWarnings(mappedSignals);
        setEarlyWarningTotalCount(signalsRes.count ?? mappedSignals.length);
      }

      // 4. Process Home Visits
      if (homeVisitsRes.data) {
        const mappedVisits: HomeVisitItem[] = (homeVisitsRes.data as Record<string, unknown>[]).map((item) => {
          const st = item.student as { first_name?: string; last_name?: string } | null;
          return {
            completionPercent: Number(item.completion_percent || 0),
            id: String(item.id),
            studentName: st?.first_name ? `${st.first_name} ${st.last_name || ''}` : 'นักเรียนในชั้น',
          };
        });
        setPendingHomeVisits(mappedVisits);
      }

      if (studentsCountRes.count !== null) {
        setTotalStudentsCount(studentsCountRes.count);
      }

      if (activityRes.error) {
        setActivityEntries([]);
        setNotice('ยังโหลดประวัติความเคลื่อนไหวไม่ได้ กรุณาลองรีเฟรชอีกครั้ง');
      } else {
        const logs = (activityRes.data || []) as ActivityLogRow[];
        const sessionIds = [...new Set(logs
          .filter((log) => log.action === 'attendance.records.saved' && log.entity_id)
          .map((log) => log.entity_id as string))];
        const transactionIds = [...new Set(logs.flatMap((log) => {
          if (log.action !== 'savings_transaction.created' && log.action !== 'savings_transaction.corrected') return [];
          const correctionId = log.metadata?.correction_id;
          return [log.entity_id, typeof correctionId === 'string' ? correctionId : null].filter((id): id is string => Boolean(id));
        }))];
        const attendanceStudentIds = [...new Set(logs.flatMap((log) => {
          if (log.action !== 'attendance.records.saved') return [];
          return ['late_student_ids', 'absent_student_ids', 'leave_student_ids', 'sick_student_ids']
            .flatMap((key) => Array.isArray(log.metadata?.[key]) ? (log.metadata?.[key] as unknown[]).map(String) : []);
        }))];

        const [attendanceDetailsRes, savingsDetailsRes, activityStudentsRes] = await Promise.all([
          sessionIds.length
            ? supabase.from('attendance_records')
              .select('session_id,status,student:students(first_name,last_name,student_code)')
              .eq('workspace_id', workspaceId)
              .in('session_id', sessionIds)
            : Promise.resolve({ data: [] }),
          transactionIds.length
            ? supabase.from('savings_transactions')
              .select('id,amount,student_id,transaction_type,student:students(first_name,last_name,student_code)')
              .eq('workspace_id', workspaceId)
              .in('id', transactionIds)
            : Promise.resolve({ data: [] }),
          attendanceStudentIds.length
            ? supabase.from('students')
              .select('id,first_name,last_name,student_code')
              .eq('workspace_id', workspaceId)
              .in('id', attendanceStudentIds)
            : Promise.resolve({ data: [] }),
        ]);
        setActivityEntries(buildActivityFeed(
          logs,
          (attendanceDetailsRes.data || []) as unknown as AttendanceActivityRecord[],
          (savingsDetailsRes.data || []) as unknown as SavingsActivityTransaction[],
          (activityStudentsRes.data || []) as ActivityStudentDirectoryRow[],
        ));
      }
    } catch (err: unknown) {
      const e = err as Error;
      setNotice(`เกิดข้อผิดพลาดในการโหลดข้อมูล: ${e.message}`);
    } finally {
      setIsLoading(false);
      setIsLoadingTasks(false);
      setIsLoadingActivity(false);
    }
  }, [demoMode, session.profile.id, workspaceId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredNotifications = useMemo(
    () =>
      notifications.filter((notification) => {
        if (filter === 'unread') return !notification.read_at;
        if (filter === 'all') return true;
        return true;
      }),
    [filter, notifications],
  );

  const activityGroups = useMemo(() => {
    const groups = new Map<string, ActivityFeedEntry[]>();
    activityEntries.forEach((entry) => {
      const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(entry.created_at));
      groups.set(dayKey, [...(groups.get(dayKey) || []), entry]);
    });
    return [...groups.entries()];
  }, [activityEntries]);

  const unreadCount = notifications.filter((notification) => !notification.read_at).length;
  // Total Action Items count
  const totalTasksCount =
    (!attendanceCheckedToday ? 1 : 0) +
    careCases.length +
    earlyWarningTotalCount +
    (absentStudentsToday > 0 ? 1 : 0) +
    pendingHomeVisits.length;

  const urgentTasksCount =
    (!attendanceCheckedToday ? 1 : 0) +
    careCases.filter((c) => c.riskLevel === 'urgent').length +
    (absentStudentsToday > 0 ? 1 : 0);

  async function markAsRead(notificationId: string) {
    const readAt = new Date().toISOString();

    if (!supabase || demoMode) {
      setNotifications((current) =>
        current.map((notification) =>
          notification.id === notificationId ? { ...notification, read_at: readAt } : notification,
        ),
      );
      return;
    }

    const { error } = await supabase
      .from('notifications')
      .update({ read_at: readAt })
      .eq('id', notificationId)
      .eq('workspace_id', workspaceId)
      .eq('profile_id', session.profile.id);

    if (error) {
      setNotice(error.message);
      return;
    }

    setNotifications((current) =>
      current.map((notification) =>
        notification.id === notificationId ? { ...notification, read_at: readAt } : notification,
      ),
    );
  }

  async function markAllAsRead() {
    const readAt = new Date().toISOString();
    const unreadIds = notifications
      .filter((notification) => !notification.read_at && notification.profile_id === session.profile.id)
      .map((notification) => notification.id);

    if (!supabase || demoMode) {
      setNotifications((current) =>
        current.map((notification) => (notification.read_at ? notification : { ...notification, read_at: readAt })),
      );
      return;
    }

    if (unreadIds.length === 0) return;

    const { error } = await supabase
      .from('notifications')
      .update({ read_at: readAt })
      .in('id', unreadIds)
      .eq('workspace_id', workspaceId)
      .eq('profile_id', session.profile.id);

    if (error) {
      setNotice(error.message);
      return;
    }

    setNotifications((current) =>
      current.map((notification) =>
        unreadIds.includes(notification.id) ? { ...notification, read_at: readAt } : notification,
      ),
    );
  }

  async function createTestNotification() {
    const now = new Date().toISOString();
    setIsDispatching(true);
    setNotice(null);

    if (!supabase || !session.workspace || demoMode) {
      setNotifications((current) => [
        {
          body: 'แจ้งเตือนทดสอบระบบ Notification Center (โหมดตัวอย่าง)',
          created_at: now,
          data: { channels: ['in_app'], dispatch_source: 'local-demo' },
          id: `demo-notification-${Date.now()}`,
          privacy_level: 'normal',
          profile_id: session.profile.id,
          read_at: null,
          title: 'ทดสอบการแจ้งเตือน',
          type: 'manual_test',
          workspace_id: workspaceId,
        },
        ...current,
      ]);
      setNotice('สร้างแจ้งเตือนทดสอบในโหมดตัวอย่างแล้ว');
      setIsDispatching(false);
      return;
    }

    const { data, error } = await supabase.functions.invoke('dispatch-notification', {
      body: {
        body: 'สร้างจากปุ่มทดสอบใน Notification Center เพื่อยืนยันการเชื่อมต่อ Edge Function dispatch',
        channels: ['in_app'],
        data: { source_ui: 'notifications_page' },
        privacyLevel: 'normal',
        profileId: session.profile.id,
        title: 'แจ้งเตือนทดสอบจากระบบ',
        type: 'manual_test',
        workspaceId: workspaceId,
      },
    });

    if (error) {
      setNotice(error.message);
      setIsDispatching(false);
      return;
    }

    const notification = (data as { notification?: Pick<NotificationRow, 'created_at' | 'id'> }).notification;
    if (notification) {
      setNotifications((current) => [
        {
          body: 'สร้างจากปุ่มทดสอบใน Notification Center เพื่อยืนยันการเชื่อมต่อ Edge Function dispatch',
          created_at: notification.created_at,
          data: { channels: ['in_app'], dispatch_source: 'dispatch-notification' },
          id: notification.id,
          privacy_level: 'normal',
          profile_id: session.profile.id,
          read_at: null,
          title: 'แจ้งเตือนทดสอบจากระบบ',
          type: 'manual_test',
          workspace_id: workspaceId,
        },
        ...current,
      ]);
    }

    setNotice('เรียก dispatch-notification สำเร็จและบันทึก notification แล้ว');
    setIsDispatching(false);
  }

  return (
    <main className="app-page">
      {/* Page Header */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="nexus-kicker">
            <Bell size={16} aria-hidden="true" />
            ศูนย์แจ้งเตือน
          </div>
          <h1 className="mt-3 text-2xl font-bold leading-tight text-slate-950 sm:text-3xl">
            แจ้งเตือนและงานที่ต้องติดตาม
          </h1>
          <p className="mt-2 max-w-3xl text-sm font-medium leading-6 text-slate-600">
            รวมงานค้าง ประวัติการบันทึก และการแจ้งเตือนของห้องเรียน
          </p>
        </div>

        {/* Quick Stats Banner */}
        <div className="grid grid-cols-3 gap-2.5 sm:min-w-[420px]">
          <div className="nexus-card bg-amber-50/70 p-3 text-center ring-1 ring-amber-200/60">
            <p className="text-2xl font-black text-amber-700">{totalTasksCount}</p>
            <p className="mt-0.5 text-xs font-black text-slate-600">งานที่ต้องตามต่อ</p>
          </div>
          <div className="nexus-card bg-rose-50/70 p-3 text-center ring-1 ring-rose-200/60">
            <p className="text-2xl font-black text-rose-700">{urgentTasksCount}</p>
            <p className="mt-0.5 text-xs font-black text-slate-600">รายการเร่งด่วน</p>
          </div>
          <div className="nexus-card bg-cyan-50/70 p-3 text-center ring-1 ring-cyan-200/60">
            <p className="text-2xl font-black text-cyan-700">{unreadCount}</p>
            <p className="mt-0.5 text-xs font-black text-slate-600">แจ้งเตือนใหม่</p>
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="mt-4 flex flex-col gap-2 border-b border-slate-200 pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid min-w-0 grid-cols-2 gap-2 pb-2 sm:flex sm:flex-1 sm:flex-wrap sm:pb-0" role="tablist" aria-label="หมวดการแจ้งเตือน">
          <button
            aria-selected={activeTab === 'tasks'}
            role="tab"
            className={`inline-flex min-h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-700 sm:w-auto sm:shrink-0 sm:px-3.5 ${
              activeTab === 'tasks'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
            onClick={() => setActiveTab('tasks')}
            type="button"
          >
            <Sparkles size={15} />
            งานค้าง
            {totalTasksCount > 0 ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                  urgentTasksCount > 0 ? 'bg-rose-500 text-white' : 'bg-amber-400 text-slate-950'
                }`}
              >
                {totalTasksCount}
              </span>
            ) : null}
          </button>

          <button
            aria-selected={activeTab === 'early-warning'}
            role="tab"
            className={`inline-flex min-h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-700 sm:w-auto sm:shrink-0 sm:px-3.5 ${
              activeTab === 'early-warning'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
            onClick={() => setActiveTab('early-warning')}
            type="button"
          >
            <ShieldAlert size={15} />
            เด็กเสี่ยง & อนุมัติส่ง
            {earlyWarningTotalCount > 0 ? (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-white">
                {earlyWarningTotalCount}
              </span>
            ) : null}
          </button>

          <button
            aria-selected={activeTab === 'activity'}
            role="tab"
            className={`inline-flex min-h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-700 sm:w-auto sm:shrink-0 sm:px-3.5 ${
              activeTab === 'activity'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
            onClick={() => setActiveTab('activity')}
            type="button"
          >
            <Activity size={15} />
            ความเคลื่อนไหว
            {activityEntries.length > 0 ? (
              <span className="rounded-full bg-cyan-600 px-2 py-0.5 text-[10px] font-black text-white">{activityEntries.length}</span>
            ) : null}
          </button>

          <button
            aria-selected={activeTab === 'inbox'}
            role="tab"
            className={`inline-flex min-h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-700 sm:w-auto sm:shrink-0 sm:px-3.5 ${
              activeTab === 'inbox'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
            onClick={() => setActiveTab('inbox')}
            type="button"
          >
            <Bell size={15} />
            กล่องแจ้งเตือน
            {unreadCount > 0 ? (
              <span className="rounded-full bg-cyan-600 px-2 py-0.5 text-[10px] font-black text-white">
                {unreadCount}
              </span>
            ) : null}
          </button>

          <button
            aria-selected={activeTab === 'settings'}
            role="tab"
            className={`inline-flex min-h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-2.5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-700 sm:w-auto sm:shrink-0 sm:px-3.5 ${
              activeTab === 'settings'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
            onClick={() => setActiveTab('settings')}
            type="button"
          >
            <Settings2 size={15} />
            ตั้งค่ารายงาน
          </button>
        </div>

        <button
          className="inline-flex min-h-9 shrink-0 self-end items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-700 sm:self-auto"
          disabled={isLoading || isLoadingTasks || isLoadingActivity}
          onClick={() => void loadData()}
          title="รีเฟรชข้อมูลล่าสุด"
          type="button"
        >
          <RefreshCw className={isLoading || isLoadingTasks || isLoadingActivity ? 'animate-spin' : ''} size={14} />
          รีเฟรช
        </button>
      </div>

      {notice ? (
        <div className="mt-4 flex gap-2 rounded-2xl border border-cyan-200 bg-cyan-50/90 p-3 text-sm font-bold text-cyan-900 shadow-sm">
          <AlertTriangle className="mt-0.5 shrink-0" size={17} />
          <p>{notice}</p>
        </div>
      ) : null}

      {/* TAB 1: งานที่ต้องตามต่อ (ACTION ITEMS) */}
      {activeTab === 'tasks' ? (
        <div className="mt-4 space-y-4">
          {isLoadingTasks ? (
            <div className="nexus-card p-12 text-center">
              <NexusAuroraInline label="กำลังสแกนและประมวลผลงานค้างประจำวัน..." />
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-3">
              {/* Left 2 Columns: Action Item Cards */}
              <div className="space-y-4 lg:col-span-2">
                {/* 1. Daily Attendance Action Card */}
                {!attendanceCheckedToday && nonAttendanceDayReason ? (
                  <div className="rounded-3xl border border-slate-200 bg-slate-50/80 p-4">
                    <div className="flex items-center gap-3">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-slate-200 text-slate-700">
                        <CalendarDays size={20} />
                      </div>
                      <div>
                        <h3 className="font-black text-slate-900">วันนี้เป็น{nonAttendanceDayReason}</h3>
                        <p className="text-xs font-bold text-slate-500">
                          วันที่ {formatDate(getBangkokDate())} ไม่ต้องบันทึกการมาเรียนตามปฏิทินโรงเรียน
                        </p>
                      </div>
                    </div>
                  </div>
                ) : !attendanceCheckedToday ? (
                  <div className="rounded-3xl border-2 border-rose-300 bg-rose-50/70 p-4 sm:p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-rose-600 text-white shadow-md">
                          <UserX size={22} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-black text-white">
                              ด่วนมาก
                            </span>
                            <h3 className="font-black text-slate-950">ยังไม่ได้บันทึกการมาเรียนวันนี้!</h3>
                          </div>
                          <p className="mt-1 text-xs font-bold leading-5 text-rose-900">
                            ยังไม่มีการเปิดเซสชันเช็คชื่อสำหรับวันที่ {formatDate(getBangkokDate())} กรุณาเริ่มบันทึกเพื่อให้ผู้ปกครองและโรงเรียนทราบสถานะ
                          </p>
                        </div>
                      </div>
                      <Link
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-black text-white shadow hover:bg-rose-700"
                        to="/app/dashboard?view=teacher-work"
                      >
                        เริ่มเช็คชื่อวันนี้ <ArrowRight size={14} />
                      </Link>
                    </div>
                  </div>
                ) : absentStudentsToday > 0 ? (
                  <div className="rounded-3xl border border-amber-300 bg-amber-50/70 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-amber-500 text-white">
                          <CalendarCheck size={20} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-black text-amber-900">
                              ต้องติดตาม
                            </span>
                            <h3 className="font-black text-slate-950">
                              มีนักเรียนขาดเรียนวันนี้ {absentStudentsToday} คน {lateStudentsToday > 0 ? `(มาสาย ${lateStudentsToday} คน)` : ''}
                            </h3>
                          </div>
                          <p className="mt-1 text-xs font-bold text-slate-600">
                            เช็คชื่อเรียบร้อยแล้ว แนะนำให้โทรสอบถามหรือส่งข้อความถึงผู้ปกครองเพื่อยืนยันสาเหตุการขาด
                          </p>
                        </div>
                      </div>
                      <Link
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 text-xs font-black text-amber-800 hover:bg-amber-100"
                        to="/app/dashboard?view=teacher-work"
                      >
                        ดูรายชื่อ <ExternalLink size={13} />
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-3xl border border-emerald-200 bg-emerald-50/60 p-4">
                    <div className="flex items-center gap-3">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white">
                        <CheckCircle2 size={20} />
                      </div>
                      <div>
                        <h3 className="font-black text-emerald-950">บันทึกการมาเรียนวันนี้เรียบร้อยแล้ว</h3>
                        <p className="text-xs font-bold text-emerald-700">ไม่มีนักเรียนขาดเรียนในเซสชันล่าสุด</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. Student Care Cases to Follow Up */}
                <div className="nexus-card p-4 sm:p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <HeartPulse className="text-rose-600" size={19} />
                      <h3 className="font-black text-slate-950">เคสดูแลช่วยเหลือนักเรียนที่ต้องติดตาม ({careCases.length})</h3>
                    </div>
                    <Link
                      className="inline-flex min-h-10 items-center px-2 text-xs font-black text-blue-600 hover:underline"
                      to="/app/dashboard?view=students"
                    >
                      ดูนักเรียนทั้งหมด &rarr;
                    </Link>
                  </div>

                  {careCases.length === 0 ? (
                    <div className="mt-4 rounded-2xl bg-slate-50 p-6 text-center text-xs font-bold text-slate-500">
                      ไม่มีเคสดูแลช่วยเหลือค้างในขณะนี้ ห้องเรียนอยู่ในเกณฑ์ปกติ
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {careCases.map((item) => (
                        <div
                          className={`rounded-2xl border p-3.5 transition-colors ${
                            item.riskLevel === 'urgent'
                              ? 'border-rose-200 bg-rose-50/40'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                          key={item.id}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                                    item.riskLevel === 'urgent'
                                      ? 'bg-rose-600 text-white'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {item.riskLevel === 'urgent' ? 'เคสด่วน' : 'เฝ้าระวัง'}
                                </span>
                                <span className="font-black text-slate-900">{item.studentName}</span>
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                                  {item.caseType}
                                </span>
                              </div>
                              <p className="mt-1 text-xs font-bold text-slate-600">{item.summary}</p>
                              {item.nextAction ? (
                                <p className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#2F7D5B]">
                                  <ArrowRight size={12} aria-hidden="true" />
                                  <span>สิ่งที่ต้องตามต่อ: {item.nextAction}</span>
                                </p>
                              ) : null}
                            </div>
                            <div className="text-right">
                              <p className="text-[11px] font-bold text-slate-400">เปิดเคสเมื่อ: {formatDate(item.openedAt)}</p>
                              <Link
                                className="mt-2 inline-flex items-center gap-1 text-xs font-black text-blue-600 hover:underline"
                                to="/app/dashboard?view=students"
                              >
                                จัดการเคส <ArrowRight size={12} />
                              </Link>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. Early Warning Signals */}
                <div className="nexus-card p-4 sm:p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="text-amber-600" size={19} />
                      <h3 className="font-black text-slate-950">สัญญาณเตือนนักเรียน (Early Warning) ({earlyWarningTotalCount})</h3>
                    </div>
                    <button
                      className="text-xs font-black text-blue-600 hover:underline"
                      onClick={() => setActiveTab('early-warning')}
                      type="button"
                    >
                      เปิดแท็บเด็กเสี่ยง & อนุมัติส่ง &rarr;
                    </button>
                  </div>

                  {earlyWarnings.length === 0 ? (
                    <div className="mt-4 rounded-2xl bg-slate-50 p-6 text-center text-xs font-bold text-slate-500">
                      ไม่พบสัญญาณเตือนความเสี่ยงในระบบ
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {earlyWarnings.map((sig) => (
                        <div className="nexus-muted-box flex flex-wrap items-center justify-between gap-2 p-3 text-xs" key={sig.id}>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-black text-slate-900">{sig.studentName}</span>
                              <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                {sig.signalType}
                              </span>
                            </div>
                            <p className="mt-0.5 text-slate-600">{sig.reason}</p>
                          </div>
                          <button
                            className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1 text-xs font-black text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                            onClick={() => setActiveTab('early-warning')}
                            type="button"
                          >
                            ตรวจสอบ <ExternalLink size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Home Visits & Fast Shortcuts */}
              <div className="space-y-4">
                {/* Home Visits Card */}
                <div className="nexus-card p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <Home className="text-teal-600" size={19} />
                    <h3 className="font-black text-slate-950">การเยี่ยมบ้านที่ยังไม่เสร็จ</h3>
                  </div>
                  <p className="mt-1 text-xs font-bold text-slate-500">
                    {totalStudentsCount > 0 ? `นักเรียนในห้อง ${totalStudentsCount} คน · ` : ''}
                    รอการเยี่ยมบ้าน {pendingHomeVisits.length} คน
                  </p>

                  <div className="mt-3 space-y-2">
                    {pendingHomeVisits.length === 0 ? (
                      <p className="text-center text-xs font-bold text-slate-400 py-4">
                        เยี่ยมบ้านครบสมบูรณ์แล้ว
                      </p>
                    ) : (
                      pendingHomeVisits.map((hv) => (
                        <div className="nexus-muted-box p-2.5 text-xs" key={hv.id}>
                          <div className="flex items-center justify-between">
                            <span className="font-black text-slate-800">{hv.studentName}</span>
                            <span className="font-bold text-teal-700">{hv.completionPercent}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full bg-teal-600 transition-all"
                              style={{ width: `${Math.max(5, hv.completionPercent)}%` }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <Link
                    className="blue-action mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-black"
                    to="/app/dashboard?view=students"
                  >
                    ไปที่ระบบบันทึกเยี่ยมบ้าน <ArrowRight size={14} />
                  </Link>
                </div>

                {/* Useful Shortcuts */}
                <div className="nexus-card p-4 sm:p-5">
                  <h4 className="text-xs font-black uppercase text-slate-400">ทางลัดจัดการห้องเรียน</h4>
                  <div className="mt-3 grid gap-2">
                    <Link
                      className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      to="/app/dashboard?view=teacher-work"
                    >
                      <span className="flex items-center gap-2">
                        <CalendarCheck className="text-blue-600" size={16} /> เช็คชื่อประจำวัน
                      </span>
                      <ArrowRight size={14} />
                    </Link>
                    <Link
                      className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      to="/app/dashboard?view=parent-access"
                    >
                      <span className="flex items-center gap-2">
                        <Users className="text-amber-600" size={16} /> ส่งบัตร Parent Portal ให้ผู้ปกครอง
                      </span>
                      <ArrowRight size={14} />
                    </Link>
                    <Link
                      className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      to="/app/dashboard?view=daily-brief"
                    >
                      <span className="flex items-center gap-2">
                        <Clock3 className="text-teal-600" size={16} /> สรุปข้อมูลประจำวัน (Daily Brief)
                      </span>
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB: ระบบติดตามเด็กเสี่ยง & คิวอนุมัติส่งผู้ปกครอง (Early Warning / Automation) */}
      {activeTab === 'early-warning' ? (
        <AutomationCenterPage embedded onSignalsChanged={() => void loadData()} session={session} />
      ) : null}

      {/* TAB: ประวัติความเคลื่อนไหวของผู้ใช้ใน Workspace นี้ */}
      {activeTab === 'activity' ? (
        <section className="mt-4 space-y-4">
          <article className="nexus-card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-cyan-100 bg-cyan-50/70 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="inline-flex items-center gap-2 text-xs font-black text-cyan-800"><Activity size={15} /> ประวัติการใช้งานของฉัน</p>
                <h2 className="mt-1 text-xl font-black text-slate-950">สรุปสิ่งที่บันทึกในระบบ</h2>
                <p className="mt-1 text-xs font-semibold text-slate-600">แสดงเฉพาะรายการที่คุณบันทึกในโรงเรียนที่เลือก พร้อมรายชื่อนักเรียนที่ต้องติดตาม</p>
              </div>
              <span className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-600 ring-1 ring-slate-200">ย้อนหลัง 30 วัน · {activityEntries.length} รายการ</span>
            </div>

            <div className="space-y-4 p-4 sm:p-5">
              {isLoadingActivity ? (
                <div className="py-10 text-center"><NexusAuroraInline label="กำลังโหลดประวัติความเคลื่อนไหว…" /></div>
              ) : activityGroups.length ? activityGroups.map(([day, entries]) => {
                const savings = entries.filter((entry) => entry.action === 'savings_transaction.created');
                const deposits = savings.filter((entry) => entry.moneyDirection === 'deposit');
                const withdrawals = savings.filter((entry) => entry.moneyDirection === 'withdrawal');
                const depositTotal = deposits.reduce((sum, entry) => sum + (entry.amount || 0), 0);
                const withdrawalTotal = withdrawals.reduce((sum, entry) => sum + (entry.amount || 0), 0);
                const saverCount = new Set(deposits.flatMap((entry) => entry.details)).size;
                return (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white" key={day}>
                    <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-2 text-sm font-black text-slate-900"><CalendarDays size={16} className="text-cyan-700" />{formatDate(`${day}T12:00:00+07:00`)}</div>
                      <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                        {entries.some((entry) => entry.action.startsWith('attendance.')) ? <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-800">เช็กชื่อ {entries.filter((entry) => entry.action.startsWith('attendance.')).length} ครั้ง</span> : null}
                        {savings.length ? <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">ฝาก {depositTotal.toLocaleString('th-TH')} บาท · {saverCount} คน</span> : null}
                        {withdrawals.length ? <span className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-800">ถอน {withdrawalTotal.toLocaleString('th-TH')} บาท</span> : null}
                      </div>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {entries.map((entry) => (
                        <div className="flex gap-3 px-4 py-3" key={entry.id}>
                          <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${entry.action.startsWith('attendance.') ? 'bg-blue-50 text-blue-700' : 'bg-emerald-50 text-emerald-700'}`}>
                            {entry.action.startsWith('attendance.') ? <Users size={17} /> : <Banknote size={17} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-black text-slate-900">{entry.title}</p>
                              <time className="text-[11px] font-bold text-slate-500">{new Date(entry.created_at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })}</time>
                            </div>
                            <p className="mt-1 text-xs font-semibold text-slate-600">{entry.summary}</p>
                            {entry.details.length ? (
                              <ul className="mt-2 space-y-1 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                                {entry.details.map((detail) => <li key={detail}>{detail}</li>)}
                              </ul>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }) : (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-12 text-center">
                  <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-white text-cyan-700 shadow-sm"><Activity size={21} /></span>
                  <p className="mt-3 text-sm font-black text-slate-800">ยังไม่มีความเคลื่อนไหวในช่วงนี้</p>
                  <p className="mt-1 text-xs font-semibold text-slate-500">เมื่อบันทึกเช็กชื่อหรือเงินออม รายการสรุปจะปรากฏที่นี่</p>
                </div>
              )}
            </div>
          </article>
        </section>
      ) : null}

      {/* TAB 2: กล่องข้อความแจ้งเตือน (INBOX) */}
      {activeTab === 'inbox' ? (
        <section className="app-workbench mt-4">
          <aside className="grid gap-4">
            <div className="nexus-card p-4 sm:p-5">
              <div className="flex items-center gap-2 text-sm font-black text-cyan-700">
                <Filter size={16} aria-hidden="true" />
                ตัวกรองกล่องข้อความ
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {[
                  { key: 'all', label: 'ทั้งหมด' },
                  { key: 'unread', label: 'ยังไม่อ่าน' },
                ].map((item) => (
                  <button
                    className={`h-10 rounded-2xl px-3 text-xs font-black transition ${
                      filter === item.key
                        ? 'bg-slate-950 text-white shadow-md'
                        : 'bg-white/80 text-slate-600 ring-1 ring-slate-200 hover:bg-white'
                    }`}
                    key={item.key}
                    onClick={() => setFilter(item.key as NotificationFilter)}
                    type="button"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                className="blue-action mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
                disabled={unreadCount === 0 || isLoading || isDispatching}
                onClick={() => void markAllAsRead()}
                type="button"
              >
                <CheckCircle2 size={17} aria-hidden="true" />
                ทำเครื่องหมายว่าอ่านแล้ว
              </button>
              <button
                className="dark-action mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black disabled:cursor-not-allowed disabled:bg-slate-300"
                disabled={isLoading || isDispatching}
                onClick={() => void createTestNotification()}
                type="button"
              >
                <Send size={17} aria-hidden="true" />
                สร้างแจ้งเตือนทดสอบ
              </button>
            </div>

          </aside>

          <section className="nexus-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-sm font-black text-cyan-700">รายการแจ้งเตือน</p>
                <h2 className="mt-1 text-2xl font-black text-slate-950">
                  {isLoading ? <NexusAuroraInline label="กำลังโหลดแจ้งเตือน" /> : `${filteredNotifications.length} รายการ`}
                </h2>
              </div>
              <div className="rounded-2xl bg-white/80 px-4 py-3 text-xs font-black text-slate-500 ring-1 ring-slate-200">
                Workspace: {session.workspace?.classroomName || session.workspace?.name || '-'}
              </div>
            </div>

            <div className="mt-5 grid gap-3">
              {filteredNotifications.map((notification) => (
                  <article
                    className={`rounded-3xl border p-4 transition ${
                      notification.read_at
                        ? 'border-slate-100 bg-white/70'
                        : 'border-cyan-100 bg-cyan-50/70 shadow-[0_16px_40px_rgba(14,165,233,0.12)]'
                    }`}
                    key={notification.id}
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-3 py-1 text-[11px] font-black ring-1 ${getPrivacyClass(notification.privacy_level)}`}>
                            {notification.privacy_level}
                          </span>
                          <span className="rounded-full bg-white px-3 py-1 text-[11px] font-black text-slate-500 ring-1 ring-slate-200">
                            {notification.type}
                          </span>
                          {!notification.read_at ? (
                            <span className="rounded-full bg-rose-50 px-3 py-1 text-[11px] font-black text-rose-700 ring-1 ring-rose-100">
                              unread
                            </span>
                          ) : null}
                        </div>
                        <h3 className="mt-3 text-lg font-black leading-7 text-slate-950">{notification.title}</h3>
                        <p className="mt-2 text-sm font-bold leading-7 text-slate-600">{notification.body}</p>
                      </div>

                      <div className="flex shrink-0 flex-col gap-2 lg:items-end">
                        <span className="inline-flex items-center gap-1 text-xs font-black text-slate-500">
                          <Clock3 size={14} aria-hidden="true" />
                          {formatDateTime(notification.created_at)}
                        </span>
                        {!notification.read_at ? (
                          <button
                            className="dark-action inline-flex h-10 items-center justify-center gap-2 rounded-2xl px-4 text-xs font-black"
                            onClick={() => void markAsRead(notification.id)}
                            type="button"
                          >
                            <CheckCircle2 size={15} aria-hidden="true" />
                            อ่านแล้ว
                          </button>
                        ) : (
                          <span className="inline-flex h-10 items-center gap-2 rounded-2xl bg-white px-4 text-xs font-black text-slate-500 ring-1 ring-slate-200">
                            <CheckCircle2 size={15} aria-hidden="true" />
                            อ่านแล้ว
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
              ))}
            </div>

            {filteredNotifications.length === 0 ? (
              <div className="mt-5 nexus-muted-box p-5 text-center text-sm font-bold text-slate-600">
                ยังไม่มีแจ้งเตือนในตัวกรองนี้
              </div>
            ) : null}
          </section>
        </section>
      ) : null}

      {activeTab === 'settings' ? (
        <section className="mt-4 space-y-4">
          {telegramStatus === 'connected' ? (
            <article className="nexus-card overflow-hidden border border-emerald-200 bg-gradient-to-r from-emerald-50/70 via-white to-cyan-50/40 p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white">
                    <Send size={20} />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-black text-slate-950 sm:text-lg">
                        เชื่อม Telegram แล้ว · @{telegramBotUsername || 'Telegram Bot'}
                      </h2>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-black text-emerald-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                        พร้อมใช้งาน
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-semibold text-slate-600">
                      แยกการตั้งค่าตามบัญชีคุณในโรงเรียนนี้ · Token ถูกเข้ารหัสและยืนยันปลายทางแล้ว
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    aria-checked={preferences.telegramEnabled}
                    className={`inline-flex h-10 items-center gap-2.5 rounded-xl px-3.5 text-xs font-black ring-1 transition ${
                      preferences.telegramEnabled
                        ? 'bg-emerald-600 text-white ring-emerald-700'
                        : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
                    }`}
                    onClick={() => {
                      const nextPreferences = { ...preferences, telegramEnabled: !preferences.telegramEnabled };
                      setPreferences(nextPreferences);
                      void savePreferences(nextPreferences);
                    }}
                    role="switch"
                    type="button"
                  >
                    <span className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition ${preferences.telegramEnabled ? 'bg-white/30 justify-end' : 'bg-slate-200 justify-start'}`}>
                      <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                    </span>
                    {preferences.telegramEnabled ? 'เปิดรับแจ้งเตือน Telegram อยู่' : 'ปิดรับแจ้งเตือน Telegram อยู่'}
                  </button>
                  <button
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-black text-emerald-800 ring-1 ring-emerald-200 transition hover:bg-emerald-50 disabled:opacity-50"
                    disabled={telegramBusy}
                    onClick={() => void sendTelegramTest()}
                    type="button"
                  >
                    <Send size={14} />
                    ทดสอบเชื่อมต่อ
                  </button>
                  <button
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-black text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-50 disabled:opacity-50"
                    disabled={telegramBusy}
                    onClick={() => void disconnectTelegram()}
                    type="button"
                  >
                    <AlertTriangle size={14} />
                    ยกเลิกการเชื่อม
                  </button>
                </div>
              </div>
            </article>
          ) : (
            <article className="nexus-card overflow-hidden border border-cyan-100">
              <div className="flex flex-col gap-4 border-b border-cyan-100 bg-cyan-50/70 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-cyan-600 text-white"><Send size={20} /></span>
                  <div>
                    <p className="text-xs font-black text-cyan-800">ตั้งค่าสำหรับบัญชีของคุณ</p>
                    <h2 className="mt-1 text-xl font-black text-slate-950">เชื่อม Telegram เพื่อรับรายงาน</h2>
                    <p className="mt-1 text-sm font-bold text-slate-600">ครูแต่ละคนเชื่อมบอตของตนเอง การเชื่อมนี้ไม่กระทบบัญชีครูคนอื่น</p>
                  </div>
                </div>
                <span className={`inline-flex items-center gap-2 self-start rounded-full px-3 py-2 text-xs font-black ${telegramStatus === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}>
                  <span className="h-2 w-2 rounded-full bg-current" />
                  {telegramStatus === 'pending' ? 'รอยืนยันรหัส' : 'ยังไม่ได้เชื่อม'}
                </span>
              </div>

              <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
                <div className="space-y-4">
                  <label className="block text-sm font-black text-slate-800">
                    Telegram Bot Token
                    <input
                      autoComplete="off"
                      className="mt-2 h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 font-mono text-sm font-semibold text-slate-900 outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100"
                      onChange={(event) => setTelegramToken(event.target.value)}
                      placeholder="วาง token ที่ได้จาก BotFather"
                      spellCheck={false}
                      type="password"
                      value={telegramToken}
                    />
                    <span className="mt-1 block text-xs font-medium leading-5 text-slate-500">วาง Token จาก BotFather แล้วกดปุ่มบันทึกด้านล่าง ระบบจะเข้ารหัสให้</span>
                  </label>
                  <label className="block text-sm font-black text-slate-800">
                    Telegram Chat ID
                    <input autoComplete="off" className="mt-2 h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 font-mono text-sm font-semibold text-slate-900 outline-none focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100" inputMode="numeric" onChange={(event) => setTelegramChatId(event.target.value.replace(/[^\d-]/g, ''))} placeholder="ตัวเลข Chat ID ของคุณ" spellCheck={false} value={telegramChatId} />
                    <span className="mt-1 block text-xs font-medium leading-5 text-slate-500">เปิดบอตของคุณแล้วกด Start จากนั้นหา ID ได้จาก @userinfobot · อย่าส่ง Token ให้ผู้อื่น</span>
                  </label>
                  {telegramBotUrl ? (
                    <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4">
                      <p className="text-sm font-black text-sky-950">เริ่มคุยกับบอตก่อน</p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">กดเปิด Telegram แล้วกด Start จากนั้นกลับมากรอก Token และ Chat ID</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <a className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-700 px-4 text-xs font-black text-white" href={telegramBotUrl} rel="noreferrer" target="_blank"><ExternalLink size={14} />เปิด Telegram</a>
                        <button className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-xs font-black text-sky-800 ring-1 ring-sky-200 disabled:opacity-50" disabled={telegramBusy || !telegramToken.trim()} onClick={() => void startTelegramConnection()} type="button"><RefreshCw size={14} />ส่งรหัสยืนยัน</button>
                      </div>
                    </div>
                  ) : null}
                  {telegramStatus === 'pending' ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                      <label className="block text-sm font-black text-amber-950">ขั้นสุดท้าย: กรอกรหัส 6 หลักจาก Telegram
                        <input autoComplete="one-time-code" className="mt-2 h-12 w-full rounded-xl border border-amber-200 bg-white px-4 text-center font-mono text-xl font-black tracking-[0.35em]" inputMode="numeric" maxLength={6} onChange={(event) => setTelegramCode(event.target.value.replace(/\D/g, '').slice(0, 6))} value={telegramCode} />
                      </label>
                      <button className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-black text-white disabled:opacity-50" disabled={telegramBusy || telegramCode.length !== 6} onClick={() => void confirmTelegramConnection()} type="button"><CheckCircle2 size={16} />{telegramBusy ? 'กำลังบันทึก…' : 'ยืนยันรหัสและบันทึกการเชื่อมต่อ'}</button>
                    </div>
                  ) : null}
                  {!telegramBotUrl && telegramStatus !== 'pending' ? (
                    <button className="blue-action inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-black disabled:opacity-50" disabled={telegramBusy || !telegramToken.trim() || !telegramChatId.trim()} onClick={() => void connectTelegramWithChatId()} type="button"><KeyRound size={16} />{telegramBusy ? 'กำลังตรวจสอบและบันทึก…' : 'บันทึก Token และส่งรหัสยืนยัน'}</button>
                  ) : null}
                </div>

                <aside className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="font-black text-slate-900">วิธีเชื่อมแบบสั้น ๆ</h3>
                  <ol className="mt-3 space-y-3 text-xs font-semibold leading-5 text-slate-600">
                    <li className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-cyan-800 ring-1 ring-slate-200">1</span><span>สร้างบอตกับ <b>BotFather</b> แล้วเปิดแชตบอต กด <b>Start</b></span></li>
                    <li className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-cyan-800 ring-1 ring-slate-200">2</span><span>วาง <b>Bot Token</b> และ <b>Chat ID</b> ของคุณในช่องด้านซ้าย</span></li>
                    <li className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-cyan-800 ring-1 ring-slate-200">3</span><span>กดส่งรหัส แล้วกรอกรหัส 6 หลักเพื่อยืนยันปลายทาง</span></li>
                  </ol>
                  <p className="mt-4 rounded-xl bg-white p-3 text-[11px] font-semibold leading-5 text-slate-500 ring-1 ring-slate-200">ระบบเข้ารหัส Token และแยกการเชื่อมตามบัญชีครู ห้ามส่ง Token ในแชตหรือให้ผู้อื่น</p>
                </aside>
              </div>
            </article>
          )}

          <section className="space-y-4">
            <article className="nexus-card border border-sky-100 p-4 sm:p-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-black text-slate-950">ขอบเขตห้องดูแล (เช็กชื่อ · เงินออม · เด็กเสี่ยง · เวร)</h3>
                    <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-black text-sky-900">
                      {reportClassrooms.length > 0
                        ? `${reportClassrooms.length} ห้อง: ${reportClassrooms.map((room) => room.name).join(', ')}`
                        : 'ยังไม่ได้เลือกห้อง'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">
                    ใช้กรองผลเช็กชื่อ เงินออม เด็กเสี่ยง และเวรห้องเรียน · ส่วนตารางสอนดึงจากตารางส่วนตัวของคุณครบทุกห้องที่สอน ({totalWeeklyLessonsCount} คาบ/สัปดาห์)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-black transition ${preferences.reportClassroomIds === null ? 'border-sky-500 bg-sky-50 text-sky-950' : 'border-slate-200 bg-white text-slate-700'}`}>
                    <input
                      checked={preferences.reportClassroomIds === null}
                      className="accent-sky-600"
                      name="report-room-scope"
                      onChange={() => {
                        setIsClassroomPickerExpanded(false);
                        updatePreferences((current) => ({ ...current, reportClassroomIds: null }));
                      }}
                      type="radio"
                    />
                    ทุกห้องที่ฉันมีสิทธิ์
                  </label>
                  <label className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-black transition ${preferences.reportClassroomIds !== null ? 'border-sky-500 bg-sky-50 text-sky-950' : 'border-slate-200 bg-white text-slate-700'}`}>
                    <input
                      checked={preferences.reportClassroomIds !== null}
                      className="accent-sky-600"
                      name="report-room-scope"
                      onChange={() => {
                        setIsClassroomPickerExpanded(true);
                        updatePreferences((current) => ({
                          ...current,
                          reportClassroomIds: current.reportClassroomIds ?? reportClassrooms.map((room) => room.id),
                        }));
                      }}
                      type="radio"
                    />
                    เลือกเฉพาะห้อง
                  </label>
                  {preferences.reportClassroomIds !== null ? (
                    <button
                      className="inline-flex h-9 items-center gap-1 rounded-xl bg-slate-100 px-3 text-xs font-black text-slate-700 transition hover:bg-slate-200"
                      onClick={() => setIsClassroomPickerExpanded((prev) => !prev)}
                      type="button"
                    >
                      {isClassroomPickerExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      {isClassroomPickerExpanded ? 'ซ่อนรายการห้อง' : 'แก้ไขห้องที่เลือก'}
                    </button>
                  ) : null}
                </div>
              </div>

              {preferences.reportClassroomIds !== null && isClassroomPickerExpanded ? (
                <div className="mt-4 grid gap-3 border-t border-sky-100 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                  {reportGrades.map((grade) => {
                    const rooms = preferenceClassroomScope.allClassrooms.filter((room) => room.name.split('/')[0] === grade);
                    const allChecked = rooms.every((room) => preferences.reportClassroomIds?.includes(room.id));
                    return (
                      <fieldset className="rounded-2xl border border-sky-100 bg-sky-50/40 p-3" key={grade}>
                        <legend className="px-1 text-xs font-black text-sky-900">ชั้น {grade}</legend>
                        <label className="flex items-center gap-2 border-b border-sky-100 pb-2 text-xs font-bold text-slate-800">
                          <input
                            checked={allChecked}
                            className="accent-sky-600"
                            onChange={(event) => updatePreferences((current) => ({
                              ...current,
                              reportClassroomIds: event.target.checked
                                ? [...new Set([...(current.reportClassroomIds || []), ...rooms.map((room) => room.id)])]
                                : (current.reportClassroomIds || []).filter((id) => !rooms.some((room) => room.id === id)),
                            }))}
                            type="checkbox"
                          />
                          เลือกทุกห้องในชั้นนี้
                        </label>
                        {rooms.map((room) => (
                          <label className="mt-2 flex items-center gap-2 rounded-lg bg-white p-2 text-xs font-bold text-slate-800" key={room.id}>
                            <input
                              checked={preferences.reportClassroomIds?.includes(room.id) || false}
                              className="accent-sky-600"
                              onChange={(event) => updatePreferences((current) => ({
                                ...current,
                                reportClassroomIds: event.target.checked
                                  ? [...new Set([...(current.reportClassroomIds || []), room.id])]
                                  : (current.reportClassroomIds || []).filter((id) => id !== room.id),
                              }))}
                              type="checkbox"
                            />
                            {room.name}
                          </label>
                        ))}
                      </fieldset>
                    );
                  })}
                </div>
              ) : null}
              {preferences.reportClassroomIds !== null && reportClassrooms.length === 0 ? (
                <p className="mt-2 text-xs font-bold text-amber-700">
                  ยังไม่ได้เลือกห้องเรียน — ระบบจะไม่ส่งรายงานเฉพาะห้องจนกว่าจะเลือกอย่างน้อย 1 ห้อง
                </p>
              ) : null}
            </article>

            <TelegramAutomationPanel
              deliveryLogs={deliveryLogs}
              hasUnsavedChanges={hasUnsavedChanges}
              homeroomClassroomNames={preferenceClassroomScope.homeroomClassrooms.map((room) => room.name)}
              isLoadingDeliveryLogs={isLoadingDeliveryLogs}
              isSaving={isSavingPreferences}
              onRefreshDeliveryLogs={() => void refreshDeliveryLogs()}
              onSave={() => savePreferences()}
              onSendPreviewMessage={(title, body) => sendPersonalReport('daily_report_test', title, body)}
              onSendTodayActualReport={sendTodayActualReport}
              onSendTodaySavingsSummary={sendTodaySavingsSummary}
              onUpdate={updatePreferences}
              preferences={preferences}
              schoolName={session.workspace?.schoolName || session.workspace?.name || 'ClassCare 360'}
              teachingClassroomNames={preferenceClassroomScope.teachingClassrooms.map((room) => room.name)}
              telegramBusy={telegramBusy}
              telegramConnected={telegramStatus === 'connected'}
              todayDateStr={todayDateStr}
              todayLessons={todayLessonsForPreview}
              totalWeeklyLessonsCount={totalWeeklyLessonsCount}
              upcomingCalendarItems={upcomingCalendarItems}
            />
          </section>
        </section>
      ) : null}
    </main>
  );
}
