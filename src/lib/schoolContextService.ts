import { supabase, isSupabaseReady } from './supabaseClient';
import { getBangkokDate } from './date';
import { resolveAiAssistantScope, type AiAssistantScope } from './aiAssistantScope';
import type {
  AuthorizedClassroomSummary,
  AuthorizedStudentSummary,
} from './aiDataQueryEngine';
import type { AppSessionContext } from '../types/core';
import {
  buildSchedulePeriods,
  loadScheduleSettings,
  makeScheduleCellKey,
} from './scheduleSettings';

export interface AtRiskStudentSummary {
  studentId: string;
  name: string;
  classroom: string;
  riskScore: number;
  reasons: string[];
}

export interface QuickLocalDigest {
  todayAttendanceLine: string;
  workQueueLines: string[];
  topRiskLines: string[];
}

export interface LiveSchoolContextBundle {
  context: string;
  scope: AiAssistantScope;
  authorizedClassrooms: AuthorizedClassroomSummary[];
  authorizedStudents: AuthorizedStudentSummary[];
  activeSummaryBadges: string[];
  topAtRiskStudents: AtRiskStudentSummary[];
  quickLocalDigest: QuickLocalDigest;
  refreshedAt: string;
}

const SCHOOL_CONTEXT_CACHE_TTL_MS = 180_000;
const schoolContextCache = new Map<
  string,
  { bundle: LiveSchoolContextBundle; expiresAt: number }
>();

/** Pure multi-factor risk scorer ranking authorized students needing attention. */
export function computeAtRiskStudentRankings(params: {
  students: Array<{
    id: string;
    first_name: string;
    last_name: string;
    nickname?: string | null;
    classroom_id?: string | null;
  }>;
  classroomMap: Map<string, string>;
  attendanceStatsMap: Map<string, { absent: number; late: number; leave: number; present: number }>;
  scorePercentByStudent: Map<string, number>;
  behaviorWatchByStudent: Map<string, string[]>;
  netBehaviorPointsByStudent: Map<string, number>;
  careCasesByStudent: Map<string, Array<{ case_type: string; risk_level: string; status: string }>>;
  earlyWarningsByStudent: Map<string, Array<{ severity: string; reason: string }>>;
  examViolationByStudent: Map<string, { status: string; count: number }>;
  canReadSensitiveCare: boolean;
  limit?: number;
}): AtRiskStudentSummary[] {
  const results: AtRiskStudentSummary[] = [];

  for (const s of params.students) {
    let riskScore = 0;
    const reasons: string[] = [];

    const att = params.attendanceStatsMap.get(s.id);
    if (att) {
      const totalAtt = att.present + att.late + att.leave + att.absent;
      const pct = totalAtt > 0 ? ((att.present + att.late) / totalAtt) * 100 : 100;
      if (totalAtt >= 3 && pct < 80) {
        riskScore += 45;
        reasons.push(`เวลาเรียน ${pct.toFixed(1)}% ต่ำกว่าเกณฑ์ 80%`);
      } else if (totalAtt >= 3 && pct < 90) {
        riskScore += 20;
        reasons.push(`เวลาเรียน ${pct.toFixed(1)}% (ควรติดตาม)`);
      }
      if (att.absent >= 3) {
        riskScore += 25;
        reasons.push(`ขาดเรียน ${att.absent} วัน`);
      } else if (att.absent >= 1) {
        riskScore += 10;
        reasons.push(`ขาดเรียน ${att.absent} วัน`);
      }
      if (att.late >= 3) {
        riskScore += 8;
        reasons.push(`มาสาย ${att.late} ครั้ง`);
      }
    }

    const scorePct = params.scorePercentByStudent.get(s.id);
    if (typeof scorePct === 'number') {
      if (scorePct < 50) {
        riskScore += 35;
        reasons.push(`คะแนนสะสม ${scorePct.toFixed(1)}% ต่ำกว่าเกณฑ์`);
      } else if (scorePct < 60) {
        riskScore += 20;
        reasons.push(`คะแนนสะสม ${scorePct.toFixed(1)}%`);
      }
    }

    const watchItems = params.behaviorWatchByStudent.get(s.id) || [];
    if (watchItems.length > 0) {
      riskScore += 25;
      reasons.push(`พฤติกรรมเฝ้าระวัง (${watchItems[0]})`);
    }
    const netBeh = params.netBehaviorPointsByStudent.get(s.id) ?? 0;
    if (netBeh < 0) {
      riskScore += 15;
      reasons.push(`คะแนนพฤติกรรมรวม ${netBeh}`);
    }

    if (params.canReadSensitiveCare) {
      const careList = params.careCasesByStudent.get(s.id) || [];
      const openCare = careList.filter((c) => c.risk_level === 'urgent' || c.status === 'open');
      if (openCare.length > 0) {
        riskScore += 40;
        reasons.push(`เคสดูแลช่วยเหลือ (${openCare[0].case_type})`);
      }
      const ewList = params.earlyWarningsByStudent.get(s.id) || [];
      if (ewList.length > 0) {
        riskScore += 35;
        reasons.push(`Early Warning (${ewList[0].reason})`);
      }
    }

    const exViol = params.examViolationByStudent.get(s.id);
    if (exViol) {
      if (exViol.status === 'suspended') {
        riskScore += 30;
        reasons.push(`ถูกระงับสิทธิ์สอบออนไลน์ (${exViol.count} ครั้ง)`);
      } else if (exViol.status === 'warned') {
        riskScore += 12;
        reasons.push(`แจ้งเตือนคุมสอบออนไลน์ (${exViol.count} ครั้ง)`);
      }
    }

    if (riskScore > 0) {
      const classroom = s.classroom_id
        ? params.classroomMap.get(s.classroom_id) || 'ไม่ระบุห้อง'
        : 'ไม่ระบุห้อง';
      results.push({
        studentId: s.id,
        name: `${s.first_name} ${s.last_name}${s.nickname ? ` (${s.nickname})` : ''}`,
        classroom,
        riskScore,
        reasons,
      });
    }
  }

  results.sort((a, b) => b.riskScore - a.riskScore || b.reasons.length - a.reasons.length);
  return results.slice(0, params.limit ?? 10);
}

const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'] as const;

function getBangkokWeekdayThai(isoDate: string): string {
  const parsed = Date.parse(`${isoDate}T12:00:00+07:00`);
  if (!Number.isFinite(parsed)) return '';
  return THAI_WEEKDAYS[new Date(parsed).getUTCDay()] || '';
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Invalidates cached live AI school context after edits (or for all workspaces if omitted).
 */
export function invalidateSchoolContextCache(workspaceId?: string) {
  if (!workspaceId) {
    schoolContextCache.clear();
    return;
  }
  for (const key of schoolContextCache.keys()) {
    if (key.startsWith(`${workspaceId}:`)) {
      schoolContextCache.delete(key);
    }
  }
}

async function buildPortalContextBundle(
  session: AppSessionContext,
  scope: AiAssistantScope,
  activeView: string,
  todayDate: string,
): Promise<LiveSchoolContextBundle> {
  const workspaceId = session.workspace?.id || '';
  const schoolName = session.workspace?.schoolName || session.workspace?.name || 'โรงเรียน';
  const lines: string[] = [
    '=== [สิทธิ์และขอบเขตการเข้าถึงข้อมูลของผู้ใช้งานปัจจุบัน] ===',
    `• ผู้ใช้งาน: ${session.profile.displayName} (บทบาท: ${scope.roleLabel})`,
    `• บทบาทผู้ช่วย: ${scope.personaTitle}`,
    '• ขอบเขตข้อมูล: เฉพาะข้อมูลพอร์ทัลส่วนตัวของผู้ใช้งานเท่านั้น (ห้ามเปิดเผยข้อมูลนักเรียนรายอื่นหรือข้อมูลภายในของโรงเรียน)',
    `• ข้อมูลที่อยู่นอกสิทธิ์: ${scope.deniedModuleLabels.join(', ')}`,
    `• วันที่ปัจจุบัน (เวลาไทย): ${todayDate}`,
    `• เมนูปัจจุบัน: ${activeView}`,
    '',
    scope.systemScopeDirective,
  ];

  const authorizedStudents: AuthorizedStudentSummary[] = [];
  const badges: string[] = ['ข้อมูลส่วนตัวตามสิทธิ์พอร์ทัล'];

  if (isSupabaseReady && supabase && workspaceId) {
    try {
      let linkedStudentIds: string[] = [];
      if (scope.role === 'parent') {
        const { data: guardianLinks } = await supabase
          .from('student_guardians')
          .select('student_id')
          .eq('workspace_id', workspaceId)
          .eq('profile_id', session.profile.id);
        linkedStudentIds = ((guardianLinks || []) as Array<{ student_id: string }>).map(
          (g) => g.student_id,
        );
      }

      const studentQuery = supabase
        .from('students')
        .select('id, student_code, first_name, last_name, nickname, classroom_id')
        .eq('workspace_id', workspaceId)
        .eq('status', 'active')
        .limit(10);

      const { data: portalStudents } =
        scope.role === 'parent'
          ? linkedStudentIds.length > 0
            ? await studentQuery.in('id', linkedStudentIds)
            : { data: [] }
          : await studentQuery;

      const stList = (portalStudents || []) as Array<{
        id: string;
        student_code: string | null;
        first_name: string;
        last_name: string;
        nickname: string | null;
        classroom_id: string | null;
      }>;

      if (stList.length > 0) {
        const ids = stList.map((s) => s.id);
        stList.forEach((s) => {
          authorizedStudents.push({
            id: s.id,
            student_code: s.student_code,
            first_name: s.first_name,
            last_name: s.last_name,
            nickname: s.nickname,
            classroom_id: s.classroom_id,
            classroom_name: session.workspace?.classroomName || 'ห้องเรียน',
          });
        });

        const [{ data: att }, { data: cal }] = await Promise.all([
          supabase
            .from('attendance_records')
            .select('student_id, status, attendance_sessions(attendance_date)')
            .eq('workspace_id', workspaceId)
            .in('student_id', ids)
            .order('created_at', { ascending: false })
            .limit(40),
          supabase
            .from('school_calendar_days')
            .select('calendar_date, title, day_type')
            .eq('workspace_id', workspaceId)
            .gte('calendar_date', todayDate)
            .order('calendar_date', { ascending: true })
            .limit(5),
        ]);

        lines.push(`\n=== [ข้อมูลในความดูแล (${schoolName})] ===`);
        stList.forEach((s) => {
          const sAtt = ((att || []) as Array<{ student_id: string; status: string }>).filter(
            (r) => r.student_id === s.id,
          );
          const present = sAtt.filter((r) => r.status === 'present' || r.status === 'activity').length;
          const late = sAtt.filter((r) => r.status === 'late').length;
          const absent = sAtt.filter((r) => r.status === 'absent').length;
          const leave = sAtt.filter((r) => r.status === 'leave' || r.status === 'sick').length;
          lines.push(
            `• ${s.first_name} ${s.last_name}${s.nickname ? ` (${s.nickname})` : ''}: เช็กชื่อล่าสุด ${sAtt.length} ครั้ง (มา ${present}, สาย ${late}, ลา ${leave}, ขาด ${absent})`,
          );
        });

        const calList = (cal || []) as Array<{ calendar_date: string; title: string; day_type: string }>;
        if (calList.length > 0) {
          lines.push(
            `• ปฏิทินโรงเรียนที่กำลังจะมาถึง: ${calList.map((c) => `${c.calendar_date} ${c.title}`).join(', ')}`,
          );
        }
      }
    } catch {
      // Fallback gracefully when portal RLS limits direct queries
    }
  }

  return {
    context: lines.join('\n'),
    scope,
    authorizedClassrooms: [],
    authorizedStudents,
    activeSummaryBadges: badges,
    topAtRiskStudents: [],
    quickLocalDigest: {
      todayAttendanceLine: 'แสดงเฉพาะข้อมูลส่วนตัวตามสิทธิ์พอร์ทัล',
      workQueueLines: [],
      topRiskLines: [],
    },
    refreshedAt: new Date().toISOString(),
  };
}

/**
 * Compiles comprehensive 10-dimension real-time school context directly from Supabase,
 * strictly scoped to the authenticated user's role, assigned classrooms, and capabilities.
 */
export async function fetchLiveSchoolContextBundle(
  session: AppSessionContext | null | undefined,
  activeView: string = 'dashboard',
  options?: { forceRefresh?: boolean },
): Promise<LiveSchoolContextBundle> {
  const scope = resolveAiAssistantScope(session);
  const todayDate = getBangkokDate();
  const todayWeekday = getBangkokWeekdayThai(todayDate);

  if (!session?.workspace?.id || !isSupabaseReady || !supabase) {
    return {
      context: `[บริบทปัจจุบัน: หน้า '${activeView}' ห้องเรียน: '${session?.workspace?.classroomName || 'ไม่ได้เลือก'}' ปีการศึกษา: '${session?.workspace?.academicYear || '2569'}' วันที่: '${todayDate}']\n${scope.systemScopeDirective}\n(หมายเหตุ: ระบบยังไม่ได้เชื่อมต่อฐานข้อมูล)`,
      scope,
      authorizedClassrooms: [],
      authorizedStudents: [],
      activeSummaryBadges: ['โหมดออฟไลน์/ตัวอย่าง'],
      topAtRiskStudents: [],
      quickLocalDigest: {
        todayAttendanceLine: 'ยังไม่ได้เชื่อมต่อฐานข้อมูล',
        workQueueLines: [],
        topRiskLines: [],
      },
      refreshedAt: new Date().toISOString(),
    };
  }

  if (scope.isPortalUser) {
    return buildPortalContextBundle(session, scope, activeView, todayDate);
  }

  const cacheKey = `${session.workspace.id}:${session.profile.id}:${scope.role}:${activeView}`;
  if (!options?.forceRefresh) {
    const cached = schoolContextCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.bundle;
    }
  }

  const workspaceId = session.workspace.id;
  const currentClassroomName = session.workspace.classroomName || 'ห้องเรียนปัจจุบัน';
  const academicYear = session.workspace.academicYear || '2569';
  const schoolName = session.workspace.schoolName || session.workspace.name || 'โรงเรียน';
  const workspaceTitle = session.workspace.name || '';
  const upcomingCutoffDate = addDaysIso(todayDate, 14);
  const weekAheadDate = addDaysIso(todayDate, 7);

  try {
    let assignedClassroomIds: Set<string> | null = null;
    if (!scope.isFullWorkspaceScope) {
      const { data: scopeRows } = await supabase
        .from('workspace_member_classrooms')
        .select('classroom_id')
        .eq('workspace_id', workspaceId)
        .eq('profile_id', session.profile.id);
      assignedClassroomIds = new Set(
        ((scopeRows || []) as Array<{ classroom_id: string }>).map((row) => row.classroom_id),
      );
    }

    const [
      { data: rawClassrooms },
      { data: rawStudents },
      { data: rawAttendanceRecords },
      { data: rawBehaviorRecords },
      { data: rawHealthRecords },
      { data: rawScoreAssessments },
      { data: rawScoreEntries },
      { data: rawDesirableRecords },
      { data: dutyTasks },
      { data: rawDutyAssignments },
      { data: rawSavingsAccounts },
      { data: calendarDays },
      { data: rawCareCases },
      { data: rawHomeVisits },
      { data: rawEarlyWarnings },
      { data: dailyBriefs },
      { data: periodLocks },
      rawOnlineExamSessions,
      rawOnlineExamSubmissions,
      rawLeaveRequests,
    ] = await Promise.all([
      supabase
        .from('classrooms')
        .select('id, name, grade_level, academic_year, homeroom_teacher_profile_id')
        .eq('workspace_id', workspaceId)
        .eq('status', 'active')
        .order('name', { ascending: true }),

      supabase
        .from('students')
        .select('id, student_code, first_name, last_name, nickname, gender, classroom_id, health_flags, care_flags')
        .eq('workspace_id', workspaceId)
        .eq('status', 'active')
        .order('student_code', { ascending: true }),

      (async () => {
        try {
          const { data, error } = await supabase
            .from('attendance_records')
            .select('student_id, status, session_id, created_at, attendance_sessions(attendance_date, classroom_id, period_label)')
            .eq('workspace_id', workspaceId)
            .order('created_at', { ascending: false })
            .limit(1500);

          if (!error && data) return { data };

          const fallback = await supabase
            .from('attendance_records')
            .select('student_id, status, session_id, created_at')
            .eq('workspace_id', workspaceId)
            .order('created_at', { ascending: false })
            .limit(1500);
          return { data: fallback.data || [] };
        } catch {
          return { data: [] };
        }
      })(),

      supabase
        .from('behavior_records')
        .select('student_id, points, tone, category, description, follow_up_status, behavior_date')
        .eq('workspace_id', workspaceId)
        .order('behavior_date', { ascending: false })
        .limit(200),

      supabase
        .from('student_health_records')
        .select('student_id, record_type, weight_kg, height_cm, bmi, status, note, record_date')
        .eq('workspace_id', workspaceId)
        .order('record_date', { ascending: false })
        .limit(200),

      supabase
        .from('score_assessments')
        .select('id, title, subject_name, max_score, weight, category, classroom_id')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false })
        .limit(100),

      (async () => {
        try {
          const { data, error } = await supabase
            .from('score_entries')
            .select('assessment_id, student_id, score, note')
            .eq('workspace_id', workspaceId)
            .limit(1500);

          if (!error && data && data.length > 0) return { data };
          const fallback = await supabase
            .from('score_entries')
            .select('assessment_id, student_id, score, note')
            .limit(1500);
          return { data: fallback.data || [] };
        } catch {
          return { data: [] };
        }
      })(),

      supabase
        .from('student_desirable_records')
        .select('student_id, trait_summary, reading_summary, note')
        .eq('workspace_id', workspaceId)
        .limit(200),

      supabase
        .from('duty_tasks')
        .select('id, name, is_active')
        .eq('workspace_id', workspaceId)
        .limit(50),

      supabase
        .from('duty_assignments')
        .select('duty_task_id, student_id, duty_date, status')
        .eq('workspace_id', workspaceId)
        .order('duty_date', { ascending: false })
        .limit(150),

      scope.canReadSavings
        ? supabase
            .from('savings_accounts')
            .select('student_id, balance, metadata')
            .eq('workspace_id', workspaceId)
            .limit(200)
        : Promise.resolve({ data: [] }),

      supabase
        .from('school_calendar_days')
        .select('calendar_date, title, day_type, affects_attendance')
        .eq('workspace_id', workspaceId)
        .order('calendar_date', { ascending: true })
        .limit(120),

      (async () => {
        if (!scope.canReadSensitiveCare) return { data: [] };
        try {
          const { data } = await supabase
            .from('student_care_cases')
            .select('student_id, case_type, risk_level, status, summary, next_action')
            .eq('workspace_id', workspaceId)
            .limit(50);
          return { data: data || [] };
        } catch {
          return { data: [] };
        }
      })(),

      (async () => {
        if (!scope.canReadSensitiveCare) return { data: [] };
        try {
          const { data } = await supabase
            .from('student_home_visits')
            .select('student_id, status, completion_percent, visited_at, household_income_monthly, distance_km')
            .eq('workspace_id', workspaceId)
            .limit(100);
          return { data: data || [] };
        } catch {
          return { data: [] };
        }
      })(),

      (async () => {
        if (!scope.canReadSensitiveCare) return { data: [] };
        try {
          const { data } = await supabase
            .from('early_warning_signals')
            .select('student_id, signal_type, severity, risk_score, reason, status')
            .eq('workspace_id', workspaceId)
            .eq('status', 'open')
            .limit(50);
          return { data: data || [] };
        } catch {
          return { data: [] };
        }
      })(),

      (async () => {
        try {
          const { data } = await supabase
            .from('daily_school_briefs')
            .select('brief_date, report_type, title, summary, highlights, tomorrow_plan, status')
            .eq('workspace_id', workspaceId)
            .order('brief_date', { ascending: false })
            .limit(5);
          return { data: data || [] };
        } catch {
          return { data: [] };
        }
      })(),

      (async () => {
        if (!scope.canReadAdminLocks) return { data: [] };
        try {
          const { data } = await supabase
            .from('data_period_locks')
            .select('module_key, period_name, is_locked, locked_reason')
            .eq('workspace_id', workspaceId)
            .limit(20);
          return { data: data || [] };
        } catch {
          return { data: [] };
        }
      })(),

      // 8.1 Online Exam Sessions (optional resilience)
      (async () => {
        if (!scope.canReadExams) return [];
        try {
          const { data } = await supabase
            .from('online_exam_sessions')
            .select('id, pin_code, mode, status, title, subject_name, classroom_id, created_at')
            .eq('workspace_id', workspaceId)
            .order('created_at', { ascending: false })
            .limit(8);
          return data || [];
        } catch {
          return [];
        }
      })(),

      // 8.2 Online Exam Submissions (optional resilience)
      (async () => {
        if (!scope.canReadExams) return [];
        try {
          const { data } = await supabase
            .from('online_exam_submissions')
            .select('session_id, student_id, student_name, score, max_score, synced_to_gradebook, proctor_status, violation_count')
            .eq('workspace_id', workspaceId)
            .order('created_at', { ascending: false })
            .limit(300);
          return data || [];
        } catch {
          return [];
        }
      })(),

      // 9. Student Leave Requests (optional resilience)
      (async () => {
        if (!scope.canReadLeaveRequests) return [];
        try {
          const { data } = await supabase
            .from('student_leave_requests')
            .select('id, student_id, classroom_id, leave_type, start_date, end_date, reason, status')
            .eq('workspace_id', workspaceId)
            .in('status', ['pending', 'approved'])
            .order('created_at', { ascending: false })
            .limit(60);
          return data || [];
        } catch {
          return [];
        }
      })(),
    ]);

    const scheduleSettings = loadScheduleSettings(currentClassroomName, workspaceId);

    // Strict classroom & student scope filtering
    const allActiveClassrooms = (rawClassrooms || []) as Array<{
      id: string;
      name: string;
      grade_level: string | null;
      academic_year: string | null;
      homeroom_teacher_profile_id?: string | null;
    }>;

    let allowedClassroomIdSet: Set<string>;
    if (scope.isFullWorkspaceScope) {
      allowedClassroomIdSet = new Set(allActiveClassrooms.map((c) => c.id));
    } else {
      allowedClassroomIdSet = new Set(assignedClassroomIds || []);
      allActiveClassrooms.forEach((c) => {
        if (c.homeroom_teacher_profile_id === session.profile.id) {
          allowedClassroomIdSet.add(c.id);
        }
      });
    }

    const classroomList = allActiveClassrooms.filter((c) => allowedClassroomIdSet.has(c.id));
    const studentList = (rawStudents || []).filter((s) =>
      scope.isFullWorkspaceScope
        ? true
        : Boolean(s.classroom_id && allowedClassroomIdSet.has(s.classroom_id)),
    );
    const allowedStudentIdSet = new Set(studentList.map((s) => s.id));

    type AttendanceRow = {
      student_id: string;
      status: string;
      session_id: string;
      created_at: string;
      attendance_sessions?: {
        attendance_date?: string;
        classroom_id?: string;
        period_label?: string;
      } | null;
    };
    type ScoreEntryRow = {
      assessment_id: string;
      student_id: string;
      score: number | string | null;
      note?: string | null;
    };

    const attendanceRecords = ((rawAttendanceRecords as AttendanceRow[]) || []).filter((r) =>
      allowedStudentIdSet.has(r.student_id),
    );
    const behaviorRecords = (rawBehaviorRecords || []).filter((r) =>
      allowedStudentIdSet.has(r.student_id),
    );
    const healthRecords = (rawHealthRecords || []).filter((r) =>
      allowedStudentIdSet.has(r.student_id),
    );
    const scoreAssessments = (rawScoreAssessments || []).filter((a) =>
      scope.isFullWorkspaceScope
        ? true
        : Boolean(a.classroom_id && allowedClassroomIdSet.has(a.classroom_id)),
    );
    const scoreEntries = ((rawScoreEntries as ScoreEntryRow[]) || []).filter((e) =>
      allowedStudentIdSet.has(e.student_id),
    );
    const desirableRecords = (rawDesirableRecords || []).filter((r) =>
      allowedStudentIdSet.has(r.student_id),
    );
    const dutyAssignments = (rawDutyAssignments || []).filter((d) =>
      allowedStudentIdSet.has(d.student_id),
    );
    const savingsAccounts = (rawSavingsAccounts || []).filter((a) =>
      allowedStudentIdSet.has(a.student_id),
    );
    const careCases = (rawCareCases || []).filter((c) => allowedStudentIdSet.has(c.student_id));
    const homeVisits = (rawHomeVisits || []).filter((h) => allowedStudentIdSet.has(h.student_id));
    const earlyWarnings = (rawEarlyWarnings || []).filter((w) =>
      allowedStudentIdSet.has(w.student_id),
    );

    const onlineExams = (
      (rawOnlineExamSessions || []) as Array<{
        id: string;
        pin_code: string;
        mode: string;
        status: string;
        title: string;
        subject_name: string;
        classroom_id: string | null;
        created_at: string;
      }>
    ).filter(
      (ex) =>
        scope.isFullWorkspaceScope ||
        !ex.classroom_id ||
        allowedClassroomIdSet.has(ex.classroom_id),
    );
    const onlineExamIdSet = new Set(onlineExams.map((e) => e.id));
    const onlineExamSubs = (
      (rawOnlineExamSubmissions || []) as Array<{
        session_id: string;
        student_id: string | null;
        student_name: string;
        score: number;
        max_score: number;
        synced_to_gradebook: boolean;
        proctor_status?: string | null;
        violation_count?: number | null;
      }>
    ).filter((s) => onlineExamIdSet.has(s.session_id));

    const leaveRequests = (
      (rawLeaveRequests || []) as Array<{
        id: string;
        student_id: string;
        classroom_id: string;
        leave_type: string;
        start_date: string;
        end_date: string;
        reason: string;
        status: string;
      }>
    ).filter((l) => allowedStudentIdSet.has(l.student_id));

    const classroomMap = new Map<string, string>();
    classroomList.forEach((c) => classroomMap.set(c.id, c.name));

    const studentMap = new Map<string, (typeof studentList)[0]>();
    studentList.forEach((s) => studentMap.set(s.id, s));

    const authorizedClassrooms: AuthorizedClassroomSummary[] = classroomList.map((c) => ({
      id: c.id,
      name: c.name,
      grade_level: c.grade_level,
    }));
    const authorizedStudents: AuthorizedStudentSummary[] = studentList.map((s) => ({
      id: s.id,
      student_code: s.student_code,
      first_name: s.first_name,
      last_name: s.last_name,
      nickname: s.nickname,
      classroom_id: s.classroom_id,
      classroom_name: s.classroom_id ? classroomMap.get(s.classroom_id) || 'ไม่ระบุห้อง' : 'ไม่ระบุห้อง',
    }));

    const studentsByClassroom = new Map<string, typeof studentList>();
    const unassignedStudents: typeof studentList = [];
    studentList.forEach((s) => {
      if (s.classroom_id && classroomMap.has(s.classroom_id)) {
        const cName = classroomMap.get(s.classroom_id)!;
        if (!studentsByClassroom.has(cName)) studentsByClassroom.set(cName, []);
        studentsByClassroom.get(cName)!.push(s);
      } else {
        unassignedStudents.push(s);
      }
    });

    // --- Header Context with Role & Access Scope ---
    const scopeSummary = scope.isFullWorkspaceScope
      ? `ทุกห้องเรียนในพื้นที่ทำงานนี้ (${classroomList.length} ห้อง)`
      : classroomList.length > 0
        ? `เฉพาะห้องเรียนที่ได้รับมอบหมาย: ${classroomList.map((c) => c.name).join(', ')}`
        : 'ยังไม่ได้รับมอบหมายห้องเรียน (ไม่สามารถเข้าถึงข้อมูลรายบุคคลของนักเรียนได้)';

    let context = `=== [สิทธิ์และขอบเขตการเข้าถึงข้อมูลของผู้ใช้งานปัจจุบัน] ===\n`;
    context += `• ผู้ใช้งาน: ${session.profile.displayName} (บทบาท: ${scope.roleLabel})\n`;
    context += `• ขอบเขตห้องเรียนที่ได้รับสิทธิ์: ${scopeSummary}\n`;
    if (scope.deniedModuleLabels.length > 0) {
      context += `• ข้อมูลที่อยู่นอกสิทธิ์ของบัญชีนี้ (ห้ามเปิดเผยหรือสมมุติตัวเลข): ${scope.deniedModuleLabels.join(', ')}\n`;
    }
    context += `${scope.systemScopeDirective}\n\n`;
    context += `=== [ข้อมูลจริงจากฐานข้อมูลระบบ ClassCare 360 ตามสิทธิ์ของผู้ใช้งาน (10 มิติ)] ===\n`;
    context += `• โรงเรียน: ${schoolName}${workspaceTitle && workspaceTitle !== schoolName ? ` (Workspace: ${workspaceTitle})` : ''}\n`;
    context += `• ห้องเรียนที่กำลังเปิดดู: ${currentClassroomName}\n`;
    context += `• ปีการศึกษาปัจจุบัน: ${academicYear} | วันที่ปัจจุบัน (เวลาไทย): ${todayDate} (วัน${todayWeekday})\n`;
    context += `• เมนูปัจจุบัน: ${activeView}\n\n`;

    // =========================================================================
    // มิติที่ 1: ข้อมูลห้องเรียนและทะเบียนนักเรียน (กระชับ ประหยัด Token)
    // =========================================================================
    context += `--- [มิติที่ 1: ข้อมูลห้องเรียนและทะเบียนนักเรียน] ---\n`;
    context += `• จำนวนนักเรียนในขอบเขตสิทธิ์: ${studentList.length} คน จาก ${classroomList.length} ห้องเรียน\n`;

    classroomList.forEach((c) => {
      const roomStudents = studentsByClassroom.get(c.name) || [];
      const boys = roomStudents.filter((s) => s.gender === 'male').length;
      const girls = roomStudents.filter((s) => s.gender === 'female').length;
      const sample = roomStudents
        .slice(0, 25)
        .map((s) => `${s.first_name} ${s.last_name}${s.nickname ? ` (${s.nickname})` : ''}${s.student_code ? ` #${s.student_code}` : ''}`)
        .join(', ');

      context += `  - ห้อง "${c.name}": ${roomStudents.length} คน (ชาย ${boys}, หญิง ${girls})`;
      if (roomStudents.length > 0) {
        context += ` — ${sample}${roomStudents.length > 25 ? ` และอีก ${roomStudents.length - 25} คน` : ''}`;
      }
      context += '\n';
    });

    if (unassignedStudents.length > 0) {
      context += `  - นักเรียนที่ยังไม่ได้จัดเข้าห้องเรียน: ${unassignedStudents.length} คน\n`;
    }

    // =========================================================================
    // มิติที่ 2: สถิติการมาเรียนวันนี้ สะสม & กลุ่มเสี่ยง <80%
    // =========================================================================
    let totalPresent = 0;
    let totalLate = 0;
    let totalLeave = 0;
    let totalAbsent = 0;

    const todayCheckedClassroomIds = new Set<string>();
    const todayAbsentList: string[] = [];
    const todayLeaveList: string[] = [];
    const todayLateList: string[] = [];
    let todayPresentCount = 0;

    const statsMap = new Map<string, { absent: number; late: number; leave: number; present: number }>();
    attendanceRecords.forEach((rec) => {
      if (!statsMap.has(rec.student_id)) {
        statsMap.set(rec.student_id, { absent: 0, late: 0, leave: 0, present: 0 });
      }
      const st = statsMap.get(rec.student_id)!;
      if (rec.status === 'absent') {
        st.absent++;
        totalAbsent++;
      } else if (rec.status === 'late') {
        st.late++;
        totalLate++;
      } else if (rec.status === 'leave' || rec.status === 'sick') {
        st.leave++;
        totalLeave++;
      } else if (rec.status === 'present' || rec.status === 'activity') {
        st.present++;
        totalPresent++;
      }

      const sessDate =
        rec.attendance_sessions?.attendance_date ||
        (typeof rec.created_at === 'string' ? rec.created_at.slice(0, 10) : '');
      if (sessDate === todayDate) {
        const stu = studentMap.get(rec.student_id);
        const rId = rec.attendance_sessions?.classroom_id || stu?.classroom_id;
        if (rId) todayCheckedClassroomIds.add(rId);
        const stuLabel = stu
          ? `${stu.first_name} ${stu.last_name} (${stu.classroom_id ? classroomMap.get(stu.classroom_id) || '' : ''})`
          : 'นักเรียน';
        if (rec.status === 'absent') todayAbsentList.push(stuLabel);
        else if (rec.status === 'leave' || rec.status === 'sick') todayLeaveList.push(stuLabel);
        else if (rec.status === 'late') todayLateList.push(stuLabel);
        else todayPresentCount++;
      }
    });

    const uncheckedTodayRooms = classroomList
      .filter((c) => !todayCheckedClassroomIds.has(c.id))
      .map((c) => c.name);

    const totalRecords = attendanceRecords.length;
    const absentees = studentList
      .map((s) => {
        const st = statsMap.get(s.id) || { absent: 0, late: 0, leave: 0, present: 0 };
        const totalSt = st.present + st.late + st.leave + st.absent;
        const pct = totalSt > 0 ? ((st.present + st.late) / totalSt) * 100 : 100;
        const cName = s.classroom_id ? classroomMap.get(s.classroom_id) || 'ไม่ระบุห้อง' : 'ไม่ระบุห้อง';
        return {
          id: s.id,
          name: `${s.first_name} ${s.last_name}${s.nickname ? ` (${s.nickname})` : ''}`,
          classroom: cName,
          totalSt,
          pct,
          ...st,
        };
      })
      .filter((item) => item.absent > 0 || item.late > 0 || item.leave > 0)
      .sort((a, b) => b.absent - a.absent || b.leave - a.leave);

    const under80Students = absentees
      .filter((item) => item.totalSt >= 3 && item.pct < 80)
      .sort((a, b) => a.pct - b.pct);
    const pureAbsentStudents = absentees.filter((item) => item.absent > 0);
    const lateOrLeaveStudents = absentees.filter(
      (item) => item.absent === 0 && (item.late > 0 || item.leave > 0),
    );

    context += `\n--- [มิติที่ 2: สถิติการมาเรียนวันนี้ (${todayDate}) & ภาพรวมเวลาเรียน] ---\n`;
    context += `• สถานะเช็กชื่อวันนี้: เช็กชื่อแล้ว ${todayCheckedClassroomIds.size}/${classroomList.length} ห้อง (มา ${todayPresentCount} | ขาด ${todayAbsentList.length} | ลา ${todayLeaveList.length} | สาย ${todayLateList.length})\n`;
    if (uncheckedTodayRooms.length > 0) {
      context += `• ห้องที่ยังไม่ได้เช็กชื่อวันนี้: ${uncheckedTodayRooms.join(', ')}\n`;
    }
    if (todayAbsentList.length > 0) {
      context += `• ขาดเรียนวันนี้ (${todayAbsentList.length} คน): ${todayAbsentList.slice(0, 20).join(', ')}\n`;
    }
    if (todayLeaveList.length > 0) {
      context += `• ลาเรียนวันนี้ (${todayLeaveList.length} คน): ${todayLeaveList.slice(0, 20).join(', ')}\n`;
    }
    if (todayLateList.length > 0) {
      context += `• มาสายวันนี้ (${todayLateList.length} คน): ${todayLateList.slice(0, 20).join(', ')}\n`;
    }

    if (totalRecords > 0) {
      context += `• ภาพรวมสะสม: บันทึก ${totalRecords} รายการ (มา ${totalPresent}, ขาด ${totalAbsent}, ลา ${totalLeave}, สาย ${totalLate})\n`;
      if (under80Students.length > 0) {
        context += `• นักเรียนที่เสี่ยงเวลาเรียนต่ำกว่าเกณฑ์ 80% (${under80Students.length} คน):\n`;
        under80Students.slice(0, 12).forEach((item, idx) => {
          context += `  ${idx + 1}. ${item.name} (${item.classroom}) -> เวลาเรียน ${item.pct.toFixed(1)}% (ขาด ${item.absent}, ลา ${item.leave}, มา ${item.present + item.late})\n`;
        });
      }
      if (pureAbsentStudents.length > 0) {
        context += `• นักเรียนที่มีสถิติขาดเรียนสะสมสูงสุด:\n`;
        pureAbsentStudents.slice(0, 15).forEach((item, idx) => {
          context += `  ${idx + 1}. ${item.name} (${item.classroom}) -> ขาด ${item.absent} วัน, ลา ${item.leave} วัน, สาย ${item.late} วัน\n`;
        });
      }
      if (lateOrLeaveStudents.length > 0) {
        context += `• นักเรียนที่มีประวัติลาหรือมาสาย (ไม่เคยขาด): ${lateOrLeaveStudents
          .slice(0, 8)
          .map((i) => `${i.name} (ลา ${i.leave}/สาย ${i.late})`)
          .join(', ')}\n`;
      }
    } else {
      context += `• การเช็กชื่อสะสม: ยังไม่มีบันทึกข้อมูลการเช็กชื่อในระบบ\n`;
    }

    // =========================================================================
    // มิติที่ 3: สุขภาพและโภชนาการนักเรียน
    // =========================================================================
    context += `\n--- [มิติที่ 3: สุขภาพ โภชนาการ และการแพ้อาหาร] ---\n`;
    const healthCases: string[] = [];
    studentList.forEach((s) => {
      const hFlags = (s.health_flags as Record<string, unknown>) || {};
      if (hFlags.allergies || hFlags.chronic_illness || hFlags.blood_group) {
        healthCases.push(
          `${s.first_name} ${s.last_name}: ${hFlags.chronic_illness ? `โรคประจำตัว (${hFlags.chronic_illness}) ` : ''}${hFlags.allergies ? `แพ้อาหาร/ยา (${hFlags.allergies}) ` : ''}${hFlags.blood_group ? `กรุ๊ปเลือด ${hFlags.blood_group}` : ''}`.trim(),
        );
      }
    });
    if (healthCases.length > 0) {
      context += `• นักเรียนที่มีข้อมูลโรคประจำตัวหรือแพ้อาหาร:\n`;
      healthCases.slice(0, 8).forEach((h, idx) => {
        context += `  ${idx + 1}. ${h}\n`;
      });
    } else {
      context += `• ข้อมูลโรคประจำตัว/แพ้อาหาร: ไม่มีนักเรียนแจ้งข้อมูลการแพ้อาหารหรือโรคประจำตัว\n`;
    }
    const growthRecords = (healthRecords || []).filter((r) => r.record_type === 'growth' && r.bmi);
    if (growthRecords.length > 0) {
      context += `• การตรวจวัดสุขภาพและ BMI: บันทึกไว้แล้ว ${growthRecords.length} รายการ\n`;
    }
    const milkRecords = (healthRecords || []).filter((r) => r.record_type === 'milk');
    const toothRecords = (healthRecords || []).filter((r) => r.record_type === 'toothbrushing');
    if (milkRecords.length > 0 || toothRecords.length > 0) {
      context += `• บันทึกสุขนิสัยประจำวัน: ดื่มนม ${milkRecords.length} รายการ, แปรงฟัน ${toothRecords.length} รายการ\n`;
    }

    // =========================================================================
    // มิติที่ 4: บันทึกพฤติกรรม & การดูแลช่วยเหลือ
    // =========================================================================
    context += `\n--- [มิติที่ 4: บันทึกพฤติกรรม คะแนนความประพฤติ และเคสดูแลช่วยเหลือ] ---\n`;
    const studentScoreMap = new Map<string, number>();
    const watchList: string[] = [];
    (behaviorRecords || []).forEach((b) => {
      const cur = studentScoreMap.get(b.student_id) || 0;
      studentScoreMap.set(b.student_id, cur + (b.points || 0));
      if (b.follow_up_status && b.follow_up_status !== 'none' && b.follow_up_status !== 'resolved') {
        const s = studentMap.get(b.student_id);
        if (s) watchList.push(`${s.first_name} ${s.last_name}: ${b.description} (สถานะ: ${b.follow_up_status})`);
      }
    });

    const topBehavior = Array.from(studentScoreMap.entries())
      .map(([sId, points]) => ({ s: studentMap.get(sId), points }))
      .filter((item) => item.s && item.points > 0)
      .sort((a, b) => b.points - a.points);

    if (topBehavior.length > 0) {
      context += `• นักเรียนที่มีคะแนนความประพฤติสูงสุด: ${topBehavior
        .slice(0, 5)
        .map((i) => `${i.s?.first_name} ${i.s?.last_name} (${i.points})`)
        .join(', ')}\n`;
    } else {
      context += `• บันทึกพฤติกรรม: มีการบันทึก ${(behaviorRecords || []).length} รายการ\n`;
    }

    if (watchList.length > 0) {
      context += `• นักเรียนที่ต้องเฝ้าระวังพฤติกรรม (${watchList.length} รายการ): ${watchList.slice(0, 5).join(' | ')}\n`;
    }

    const careList = (careCases || []) as Array<{
      student_id: string;
      case_type: string;
      risk_level: string;
      status: string;
      summary: string;
      next_action?: string | null;
    }>;
    const urgentCare = careList.filter((c) => c.risk_level === 'urgent' || c.status === 'open');
    if (careList.length > 0) {
      context += `• เคสดูแลช่วยเหลือนักเรียน: ${careList.length} เคส (ต้องติดตาม ${urgentCare.length} เคส)\n`;
      urgentCare.slice(0, 5).forEach((c, idx) => {
        const s = studentMap.get(c.student_id);
        const sName = s ? `${s.first_name} ${s.last_name}` : 'นักเรียน';
        context += `  ${idx + 1}. ${sName}: [${c.case_type}] ${c.summary} (ดำเนินการ: ${c.next_action || 'รอติดตาม'})\n`;
      });
    }

    const visitsList = (homeVisits || []) as Array<{
      status: string;
      completion_percent?: number | null;
    }>;
    if (visitsList.length > 0) {
      const completedVisits = visitsList.filter(
        (v) => v.status === 'certified' || v.status === 'submitted' || v.completion_percent === 100,
      );
      const pct = studentList.length > 0 ? ((completedVisits.length / studentList.length) * 100).toFixed(1) : '0';
      context += `• สถิติการเยี่ยมบ้าน: เยี่ยมแล้ว ${visitsList.length} คน (สมบูรณ์ ${completedVisits.length}/${studentList.length} คน = ${pct}%)\n`;
    }

    const warningsList = (earlyWarnings || []) as Array<{
      student_id: string;
      severity: string;
      reason: string;
    }>;
    if (warningsList.length > 0) {
      context += `• สัญญาณเตือนความเสี่ยงล่วงหน้า (Early Warning) ${warningsList.length} รายการ: ${warningsList
        .slice(0, 5)
        .map((w) => {
          const s = studentMap.get(w.student_id);
          return `${s ? `${s.first_name} ${s.last_name}` : 'นักเรียน'} [${w.severity}: ${w.reason}]`;
        })
        .join(' | ')}\n`;
    }

    // =========================================================================
    // มิติที่ 5: ผลการเรียน คะแนนสอบ และคุณลักษณะ 8 ประการ
    // =========================================================================
    context += `\n--- [มิติที่ 5: ระบบคะแนน ผลการเรียน และคุณลักษณะ 8 ประการ สพฐ.] ---\n`;
    const assessmentsList = (scoreAssessments || []) as Array<{
      id: string;
      title: string;
      subject_name: string;
      max_score: number;
      weight: number;
      category: string;
      classroom_id?: string;
    }>;
    const rawEntries = scoreEntries || [];
    const entriesList = rawEntries.filter(
      (e) => e.score !== null && e.score !== undefined && !isNaN(Number(e.score)),
    );
    const assessmentMap = new Map(assessmentsList.map((a) => [a.id, a]));
    const entriesByAssessment = new Map<string, Array<{ student_id: string; score: number; note?: string | null }>>();
    const scoresByStudent = new Map<
      string,
      Array<{ assessmentId: string; subject: string; title: string; score: number; maxScore: number }>
    >();

    entriesList.forEach((entry) => {
      const aId = entry.assessment_id;
      const sId = entry.student_id;
      const score = Number(entry.score);
      if (!entriesByAssessment.has(aId)) entriesByAssessment.set(aId, []);
      entriesByAssessment.get(aId)!.push({ student_id: sId, score, note: entry.note });
      const a = assessmentMap.get(aId);
      if (a) {
        if (!scoresByStudent.has(sId)) scoresByStudent.set(sId, []);
        scoresByStudent.get(sId)!.push({
          assessmentId: aId,
          subject: a.subject_name,
          title: a.title,
          score,
          maxScore: Number(a.max_score) || 100,
        });
      }
    });

    if (assessmentsList.length > 0) {
      context += `• ชุดเก็บคะแนน (${assessmentsList.length} ช่อง) บันทึกแล้ว ${entriesList.length} รายการ:\n`;
      assessmentsList.slice(0, 10).forEach((a, idx) => {
        const entries = entriesByAssessment.get(a.id) || [];
        const roomName = a.classroom_id ? classroomMap.get(a.classroom_id) || '' : '';
        context += `  ${idx + 1}. วิชา ${a.subject_name}: "${a.title}"${roomName ? ` [${roomName}]` : ''} (เต็ม ${a.max_score}, น้ำหนัก ${a.weight}%)\n`;
        if (entries.length > 0) {
          const sortedEntries = [...entries].sort((x, y) => x.score - y.score);
          const minEntry = sortedEntries[0];
          const maxEntry = sortedEntries[sortedEntries.length - 1];
          const avg = (sortedEntries.reduce((sum, item) => sum + item.score, 0) / sortedEntries.length).toFixed(1);
          const minStudents = sortedEntries
            .filter((e) => e.score === minEntry.score)
            .slice(0, 3)
            .map((e) => {
              const s = studentMap.get(e.student_id);
              return s ? `${s.first_name} ${s.last_name}` : 'นักเรียน';
            })
            .join(', ');
          const maxStudents = sortedEntries
            .filter((e) => e.score === maxEntry.score)
            .slice(0, 3)
            .map((e) => {
              const s = studentMap.get(e.student_id);
              return s ? `${s.first_name} ${s.last_name}` : 'นักเรียน';
            })
            .join(', ');
          context += `     -> กรอกแล้ว ${entries.length} คน (เฉลี่ย ${avg}, ต่ำสุด ${minEntry.score} [${minStudents}], สูงสุด ${maxEntry.score} [${maxStudents}])\n`;
        } else {
          context += `     -> (ยังไม่ได้กรอกคะแนน)\n`;
        }
      });

      if (entriesList.length > 0) {
        const studentAggregates = Array.from(scoresByStudent.entries())
          .map(([sId, sScores]) => {
            const s = studentMap.get(sId);
            const totalEarned = sScores.reduce((sum, sc) => sum + sc.score, 0);
            const totalMax = sScores.reduce((sum, sc) => sum + sc.maxScore, 0);
            const percent = totalMax > 0 ? (totalEarned / totalMax) * 100 : 0;
            const cName = s?.classroom_id ? classroomMap.get(s.classroom_id) || '' : '';
            return {
              name: s ? `${s.first_name} ${s.last_name}` : 'นักเรียน',
              classroom: cName,
              totalEarned,
              totalMax,
              percent,
            };
          })
          .sort((a, b) => a.percent - b.percent);

        if (studentAggregates.length > 0) {
          context += `• นักเรียนที่ได้คะแนนสะสมต่ำสุด (ควรเสริม): ${studentAggregates
            .slice(0, 5)
            .map((i) => `${i.name} (${i.classroom}: ${i.percent.toFixed(1)}%)`)
            .join(', ')}\n`;
          context += `• นักเรียนที่ได้คะแนนสะสมสูงสุด: ${studentAggregates
            .slice(-3)
            .reverse()
            .map((i) => `${i.name} (${i.classroom}: ${i.percent.toFixed(1)}%)`)
            .join(', ')}\n`;
        }
      }
    } else {
      context += `• ระบบคะแนน: ยังไม่มีการสร้างชุดเก็บคะแนนในระบบ\n`;
    }
    if ((desirableRecords || []).length > 0) {
      context += `• การประเมินคุณลักษณะ 8 ประการ: บันทึกแล้ว ${(desirableRecords || []).length} คน\n`;
    }

    // =========================================================================
    // มิติที่ 6: ตารางเวรวันนี้และตารางสอนของครู
    // =========================================================================
    context += `\n--- [มิติที่ 6: ตารางเวรวันนี้และตารางสอนของครู] ---\n`;
    const activeTasks = (dutyTasks || []).filter((t) => t.is_active);
    const taskNameMap = new Map(activeTasks.map((t) => [t.id, t.name]));
    const todayDutyList = (dutyAssignments || []).filter((d) => d.duty_date === todayDate);
    const pendingDutyToday = todayDutyList.filter((d) => d.status === 'pending' || d.status === 'assigned');

    if (activeTasks.length > 0) {
      context += `• งานเวรประจำวัน: ${activeTasks.map((t) => t.name).join(', ')}\n`;
    }
    if (todayDutyList.length > 0) {
      context += `• เวรวันนี้ (${todayDate}): มอบหมาย ${todayDutyList.length} รายการ (รอตรวจ/ยังไม่เสร็จ ${pendingDutyToday.length} รายการ)\n`;
      todayDutyList.slice(0, 8).forEach((d) => {
        const s = studentMap.get(d.student_id);
        const taskName = taskNameMap.get(d.duty_task_id) || 'เวรห้องเรียน';
        context += `  - ${taskName}: ${s ? `${s.first_name} ${s.last_name}` : 'นักเรียน'} (${d.status})\n`;
      });
    }

    if (scheduleSettings.subjects && scheduleSettings.subjects.length > 0) {
      context += `• รายวิชาตามตารางสอน: ${scheduleSettings.subjects.map((s) => `${s.name} (${s.code})`).join(', ')}\n`;
    }
    const schedulePeriods = buildSchedulePeriods(scheduleSettings);
    if (scheduleSettings.activeDays && scheduleSettings.activeDays.length > 0) {
      context += `• ตารางสอนรายสัปดาห์ (วันนี้วัน${todayWeekday}):\n`;
      scheduleSettings.activeDays.forEach((day) => {
        const dayClasses: string[] = [];
        schedulePeriods.forEach((period) => {
          const cell = scheduleSettings.cells[makeScheduleCellKey(day, period.index)];
          if (cell && cell.subject) {
            dayClasses.push(
              `คาบ ${period.index} (${period.start}-${period.end} น.): ${cell.subject}${cell.classroom ? ` [ห้อง ${cell.classroom}]` : ''}`,
            );
          }
        });
        const dayMarker = day === todayWeekday ? ' [วันนี้]' : '';
        context += `  - วัน${day}${dayMarker}: ${dayClasses.length > 0 ? dayClasses.join(' | ') : 'ไม่มีคาบสอน'}\n`;
      });
    }

    // =========================================================================
    // มิติที่ 7: เงินออม ปฏิทินโรงเรียน & สรุปประจำวัน
    // =========================================================================
    context += `\n--- [มิติที่ 7: ยอดเงินออม ปฏิทินโรงเรียน และสรุปประจำวัน] ---\n`;
    if (scope.canReadSavings) {
      let totalSavingsBalance = 0;
      ((savingsAccounts || []) as Array<{ balance?: number | string | null }>).forEach((sa) => {
        totalSavingsBalance += Number(sa.balance || 0);
      });
      context += `• ยอดเงินออมรวม: ${totalSavingsBalance.toLocaleString('th-TH')} บาท (${(savingsAccounts || []).length} บัญชี)\n`;
    }

    const eventsList = (calendarDays || []) as Array<{
      calendar_date: string;
      title: string;
      day_type: string;
      affects_attendance: boolean;
    }>;
    const upcomingEvents = eventsList.filter(
      (ev) => ev.calendar_date >= todayDate && ev.calendar_date <= upcomingCutoffDate,
    );
    const next7DaysEvents = eventsList.filter(
      (ev) => ev.calendar_date >= todayDate && ev.calendar_date <= weekAheadDate,
    );
    if (upcomingEvents.length > 0) {
      context += `• กิจกรรม/วันหยุดใน 14 วันข้างหน้า: ${upcomingEvents
        .slice(0, 8)
        .map((ev) => `${ev.calendar_date} ${ev.title} (${ev.day_type})`)
        .join(' | ')}\n`;
    } else if (eventsList.length > 0) {
      context += `• ปฏิทินโรงเรียน: บันทึกไว้ทั้งหมด ${eventsList.length} วัน\n`;
    } else {
      context += `• ปฏิทินโรงเรียน: ยังไม่มีการบันทึกวันหยุดหรือกิจกรรมพิเศษ\n`;
    }

    const briefsList = (dailyBriefs || []) as Array<{
      brief_date: string;
      report_type: string;
      title: string;
      summary: string;
      highlights: string;
      tomorrow_plan: string;
      status: string;
    }>;
    const todayBrief = briefsList.find((b) => b.brief_date === todayDate);
    if (briefsList.length > 0) {
      context += `• สรุปประจำวันล่าสุด (Daily Brief): วันนี้${todayBrief ? `มีฉบับสถานะ "${todayBrief.status}" แล้ว` : 'ยังไม่ได้บันทึก'}\n`;
      briefsList.slice(0, 3).forEach((b) => {
        context += `  - [${b.brief_date} / ${b.status}] ${b.title}: ${b.summary || b.highlights || '-'}\n`;
      });
    } else {
      context += `• สรุปประจำวัน (Daily Brief): ยังไม่มีบันทึกในระบบ (วันนี้ยังไม่ได้จัดทำ)\n`;
    }

    const locksList = (periodLocks || []) as Array<{
      module_key: string;
      period_name: string;
      is_locked: boolean;
    }>;
    const activeLocks = locksList.filter((l) => l.is_locked);
    if (activeLocks.length > 0) {
      context += `• การล็อกงวดข้อมูล: ล็อกอยู่ ${activeLocks.length} รายการ (${activeLocks.map((l) => `${l.module_key}:${l.period_name}`).join(', ')})\n`;
    }

    // =========================================================================
    // มิติที่ 8: สอบออนไลน์ ควิซสด & ระบบคุมสอบ (Anti-Cheat)
    // =========================================================================
    context += `\n--- [มิติที่ 8: สอบออนไลน์ ควิซสด & คุมสอบ] ---\n`;
    let totalUnsyncedExamScores = 0;
    let totalSuspendedExamStudents = 0;
    if (onlineExams.length > 0) {
      onlineExams.slice(0, 5).forEach((ex) => {
        const subs = onlineExamSubs.filter((s) => s.session_id === ex.id);
        const unsynced = subs.filter((s) => s.student_id && !s.synced_to_gradebook).length;
        const suspended = subs.filter((s) => s.proctor_status === 'suspended').length;
        const warned = subs.filter((s) => s.proctor_status === 'warned').length;
        totalUnsyncedExamScores += unsynced;
        totalSuspendedExamStudents += suspended;
        const avg =
          subs.length > 0
            ? (subs.reduce((sum, s) => sum + Number(s.score || 0), 0) / subs.length).toFixed(1)
            : '-';
        context += `  - [${ex.mode === 'live_quiz' ? 'ควิซสด' : 'สอบมือถือ'} PIN ${ex.pin_code}] ${ex.title} (${ex.subject_name}) สถานะ: ${ex.status} | เข้าสอบ ${subs.length} คน | เฉลี่ย ${avg} | รอลง ปพ.5: ${unsynced} | เตือน ${warned} | ระงับสิทธิ์ ${suspended}\n`;
      });
    } else {
      context += `• ยังไม่มีรอบสอบออนไลน์หรือควิซสดในขอบเขตสิทธิ์นี้\n`;
    }

    // =========================================================================
    // มิติที่ 9: คำร้องใบลาเรียนออนไลน์
    // =========================================================================
    const pendingLeaves = leaveRequests.filter((l) => l.status === 'pending');
    const approvedTodayLeaves = leaveRequests.filter(
      (l) => l.status === 'approved' && l.start_date <= todayDate && l.end_date >= todayDate,
    );
    if (scope.canReadLeaveRequests) {
      context += `\n--- [มิติที่ 9: ใบลาเรียนออนไลน์จากผู้ปกครอง] ---\n`;
      context += `• รอครูอนุมัติ: ${pendingLeaves.length} รายการ | อนุมัติแล้วและลาวันนี้: ${approvedTodayLeaves.length} คน\n`;
      pendingLeaves.slice(0, 5).forEach((l) => {
        const s = studentMap.get(l.student_id);
        context += `  - [รออนุมัติ] ${s ? `${s.first_name} ${s.last_name}` : 'นักเรียน'}: ${l.leave_type} ${l.start_date}–${l.end_date} (${l.reason})\n`;
      });
    }

    // =========================================================================
    // มิติที่ 10: กระดานสรุปงานค้างและงานด่วนวันนี้ (Actionable Triage)
    // =========================================================================
    context += `\n--- [มิติที่ 10: กระดานสรุปงานค้างและงานด่วนวันนี้ (${todayDate})] ---\n`;
    const workQueue: string[] = [];
    if (uncheckedTodayRooms.length > 0) {
      workQueue.push(`1) ห้องที่ยังไม่ได้เช็กชื่อวันนี้ (${uncheckedTodayRooms.length} ห้อง): ${uncheckedTodayRooms.join(', ')}`);
    }
    if (scope.canReadLeaveRequests && pendingLeaves.length > 0) {
      workQueue.push(`2) ใบลาเรียนรอตรวจสอบ/อนุมัติ: ${pendingLeaves.length} รายการ`);
    }
    if (totalSuspendedExamStudents > 0) {
      workQueue.push(`3) สอบออนไลน์: มีนักเรียนถูกระงับสิทธิ์รอครูเปิดสิทธิ์ ${totalSuspendedExamStudents} คน`);
    }
    if (totalUnsyncedExamScores > 0) {
      workQueue.push(`4) คะแนนสอบออนไลน์ที่ยังไม่ได้กดนำเข้า ปพ.5: ${totalUnsyncedExamScores} รายการ`);
    }
    if (pendingDutyToday.length > 0) {
      workQueue.push(`5) เวรทำความสะอาดวันนี้รอตรวจ: ${pendingDutyToday.length} รายการ`);
    }
    if (scope.canReadSensitiveCare && (urgentCare.length > 0 || warningsList.length > 0)) {
      workQueue.push(`6) เคสดูแลเร่งด่วน ${urgentCare.length} เคส / Early Warning ${warningsList.length} สัญญาณ`);
    }
    if (!todayBrief) {
      workQueue.push(`7) สรุปประจำวัน (Daily School Brief) ของวันนี้ (${todayDate}) ยังไม่ได้บันทึก`);
    }
    if (next7DaysEvents.length > 0) {
      workQueue.push(
        `8) กำหนดการใน 7 วันข้างหน้า: ${next7DaysEvents.map((e) => `${e.calendar_date} ${e.title}`).join(', ')}`,
      );
    }

    if (workQueue.length > 0) {
      context += workQueue.map((item) => `• ${item}`).join('\n') + '\n';
    } else {
      context += `• งานประจำวันหลักครบถ้วนแล้ว ไม่มีรายการค้างเร่งด่วนในขอบเขตสิทธิ์นี้\n`;
    }

    // =========================================================================
    // จัดอันดับนักเรียนที่น่าเป็นห่วงที่สุด (Multi-Factor Risk Ranking)
    // =========================================================================
    const scorePercentByStudent = new Map<string, number>();
    scoresByStudent.forEach((sScores, sId) => {
      const totalEarned = sScores.reduce((sum, sc) => sum + sc.score, 0);
      const totalMax = sScores.reduce((sum, sc) => sum + sc.maxScore, 0);
      if (totalMax > 0) {
        scorePercentByStudent.set(sId, (totalEarned / totalMax) * 100);
      }
    });

    const behaviorWatchByStudent = new Map<string, string[]>();
    (behaviorRecords || []).forEach((b) => {
      if (b.follow_up_status && b.follow_up_status !== 'none' && b.follow_up_status !== 'resolved') {
        const arr = behaviorWatchByStudent.get(b.student_id) || [];
        arr.push(b.description);
        behaviorWatchByStudent.set(b.student_id, arr);
      }
    });

    const careCasesByStudent = new Map<
      string,
      Array<{ case_type: string; risk_level: string; status: string }>
    >();
    careList.forEach((c) => {
      const arr = careCasesByStudent.get(c.student_id) || [];
      arr.push(c);
      careCasesByStudent.set(c.student_id, arr);
    });

    const earlyWarningsByStudent = new Map<
      string,
      Array<{ severity: string; reason: string }>
    >();
    warningsList.forEach((w) => {
      const arr = earlyWarningsByStudent.get(w.student_id) || [];
      arr.push(w);
      earlyWarningsByStudent.set(w.student_id, arr);
    });

    const examViolationByStudent = new Map<string, { status: string; count: number }>();
    onlineExamSubs.forEach((sub) => {
      if (!sub.student_id) return;
      if (sub.proctor_status === 'suspended' || sub.proctor_status === 'warned') {
        const prev = examViolationByStudent.get(sub.student_id);
        const count = Number(sub.violation_count || 1);
        if (!prev || sub.proctor_status === 'suspended' || count > prev.count) {
          examViolationByStudent.set(sub.student_id, {
            status: sub.proctor_status,
            count,
          });
        }
      }
    });

    const topAtRiskStudents = computeAtRiskStudentRankings({
      students: studentList,
      classroomMap,
      attendanceStatsMap: statsMap,
      scorePercentByStudent,
      behaviorWatchByStudent,
      netBehaviorPointsByStudent: studentScoreMap,
      careCasesByStudent,
      earlyWarningsByStudent,
      examViolationByStudent,
      canReadSensitiveCare: scope.canReadSensitiveCare,
      limit: 10,
    });

    const topRiskLines = topAtRiskStudents
      .slice(0, 8)
      .map(
        (st, idx) =>
          `${idx + 1}. ${st.name} (${st.classroom}) [คะแนนความเสี่ยง ${st.riskScore}, student_id: ${st.studentId}]: ${st.reasons.join(' · ')}`,
      );

    if (topRiskLines.length > 0) {
      context += `\n--- [กลุ่มนักเรียนที่น่าเป็นห่วงที่สุดตามสิทธิ์ (เรียงจากความเสี่ยงสูงสุด)] ---\n`;
      context += topRiskLines.map((line) => `• ${line}`).join('\n') + '\n';
    }

    context += `\n=== [สิ้นสุดข้อมูลจริง 10 มิติจากระบบ ClassCare 360] ===\n`;

    const todayAttendanceLine = `เช็กชื่อวันนี้แล้ว ${todayCheckedClassroomIds.size}/${classroomList.length} ห้อง (มา ${todayPresentCount} | ขาด ${todayAbsentList.length} | ลา ${todayLeaveList.length} | สาย ${todayLateList.length})`;

    const activeSummaryBadges: string[] = [
      `${classroomList.length} ห้อง · ${studentList.length} คน`,
      `เช็กชื่อวันนี้ ${todayCheckedClassroomIds.size}/${classroomList.length} ห้อง`,
    ];
    if (pendingLeaves.length > 0 && scope.canReadLeaveRequests) {
      activeSummaryBadges.push(`ใบลารอตรวจ ${pendingLeaves.length}`);
    }
    if (onlineExams.length > 0) {
      activeSummaryBadges.push(`สอบออนไลน์ ${onlineExams.length} รอบ`);
    }

    const bundle: LiveSchoolContextBundle = {
      context,
      scope,
      authorizedClassrooms,
      authorizedStudents,
      activeSummaryBadges,
      topAtRiskStudents,
      quickLocalDigest: {
        todayAttendanceLine,
        workQueueLines: workQueue,
        topRiskLines,
      },
      refreshedAt: new Date().toISOString(),
    };

    schoolContextCache.set(cacheKey, {
      bundle,
      expiresAt: Date.now() + SCHOOL_CONTEXT_CACHE_TTL_MS,
    });

    return bundle;
  } catch (error) {
    console.warn('Error fetching 10-dimension live school AI context:', error);
    return {
      context: `[บริบท: โรงเรียน '${schoolName}' ห้อง '${currentClassroomName}' ปีการศึกษา '${academicYear}' หน้า '${activeView}' วันที่ '${todayDate}']\n${scope.systemScopeDirective}\n\n`,
      scope,
      authorizedClassrooms: [],
      authorizedStudents: [],
      activeSummaryBadges: ['โหลดข้อมูลบางส่วนไม่สำเร็จ'],
      topAtRiskStudents: [],
      quickLocalDigest: {
        todayAttendanceLine: 'โหลดข้อมูลบางส่วนไม่สำเร็จ',
        workQueueLines: [],
        topRiskLines: [],
      },
      refreshedAt: new Date().toISOString(),
    };
  }
}

/** Backward-compatible wrapper returning the compiled live context string. */
export async function fetchLiveSchoolDataContext(
  session: AppSessionContext | null | undefined,
  activeView: string = 'dashboard',
  options?: { forceRefresh?: boolean },
): Promise<string> {
  const bundle = await fetchLiveSchoolContextBundle(session, activeView, options);
  return bundle.context;
}
