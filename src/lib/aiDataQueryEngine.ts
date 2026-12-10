import { formatThaiShortDate, getBangkokDate } from './date';
import { formatViolationEventLabel } from './onlineExamSecurity';
import { parseThaiDateRangeIntent, type AiAssistantScope } from './aiAssistantScope';
import type { AtRiskStudentSummary } from './schoolContextService';
import { supabase, isSupabaseReady } from './supabaseClient';
import type { AppSessionContext } from '../types/core';

export interface AuthorizedClassroomSummary {
  id: string;
  name: string;
  grade_level?: string | null;
}

export interface AuthorizedStudentSummary {
  id: string;
  student_code: string | null;
  first_name: string;
  last_name: string;
  nickname: string | null;
  classroom_id: string | null;
  classroom_name: string;
}

export interface AiQueryIntents {
  needsTodayFocus: boolean;
  needsWorkSummary: boolean;
  needsAttendance: boolean;
  needsExams: boolean;
  needsLeaveRequests: boolean;
  needsBehaviorCare: boolean;
  needsScores: boolean;
  needsFinanceCalendar: boolean;
  needsRiskRanking: boolean;
  isFollowUp: boolean;
}

const THAI_NAME_PREFIX_RE = /^(?:เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นางสาว|นาย|น\.ส\.|น้อง)\s*/g;

function normalizeThaiEntityText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(THAI_NAME_PREFIX_RE, '')
    .replace(/\s+/g, ' ');
}

/** Detects domain intents inside a Thai or English teacher/executive query. */
export function detectAiQueryIntents(prompt: string): AiQueryIntents {
  const lower = (prompt || '').toLowerCase();

  const needsTodayFocus =
    lower.includes('วันนี้') ||
    lower.includes('เช้านี้') ||
    lower.includes('ด่วน') ||
    lower.includes('ต้องทำ') ||
    lower.includes('งานค้าง') ||
    lower.includes('รีบ');

  const needsWorkSummary =
    lower.includes('สรุปงาน') ||
    lower.includes('สรุปภาพรวม') ||
    lower.includes('สรุปประจำวัน') ||
    lower.includes('daily brief') ||
    lower.includes('brief') ||
    lower.includes('งานค้าง') ||
    lower.includes('รายงานผู้บริหาร') ||
    lower.includes('สิ่งที่ต้องทำ');

  const needsAttendance =
    lower.includes('เช็กชื่อ') ||
    lower.includes('เช็คชื่อ') ||
    lower.includes('มาเรียน') ||
    lower.includes('ขาดเรียน') ||
    lower.includes('มาสาย') ||
    lower.includes('เวลาเรียน') ||
    lower.includes('80%') ||
    lower.includes('เข้าแถว') ||
    lower.includes('ใครขาด') ||
    lower.includes('ใครลา');

  const needsExams =
    lower.includes('ข้อสอบ') ||
    lower.includes('สอบออนไลน์') ||
    lower.includes('ควิซ') ||
    lower.includes('omr') ||
    lower.includes('สลับจอ') ||
    lower.includes('ระงับสิทธิ์') ||
    lower.includes('ทุจริต') ||
    lower.includes('quiz');

  const needsLeaveRequests =
    lower.includes('ใบลา') ||
    lower.includes('ลาป่วย') ||
    lower.includes('ลากิจ') ||
    lower.includes('อนุมัติลา') ||
    lower.includes('ขอลา') ||
    lower.includes('ใครลา');

  const needsBehaviorCare =
    lower.includes('พฤติกรรม') ||
    lower.includes('เยี่ยมบ้าน') ||
    lower.includes('ดูแล') ||
    lower.includes('เสี่ยง') ||
    lower.includes('เฝ้าระวัง') ||
    lower.includes('warning');

  const needsScores =
    lower.includes('คะแนน') ||
    lower.includes('เกรด') ||
    lower.includes('ปพ.5') ||
    lower.includes('ปพ.6') ||
    lower.includes('สอบตก') ||
    lower.includes('ซ่อมเสริม') ||
    lower.includes('คุณลักษณะ');

  const needsFinanceCalendar =
    lower.includes('เงินออม') ||
    lower.includes('ออมเงิน') ||
    lower.includes('ปฏิทิน') ||
    lower.includes('วันหยุด') ||
    lower.includes('เวร');

  const needsRiskRanking =
    lower.includes('น่าเป็นห่วง') ||
    lower.includes('เสี่ยง') ||
    lower.includes('วิกฤต') ||
    lower.includes('ต้องดูแล') ||
    lower.includes('หนักสุด') ||
    lower.includes('แย่สุด') ||
    lower.includes('มีปัญหา') ||
    lower.includes('ซ่อมเสริม') ||
    lower.includes('ขาดเยอะ') ||
    lower.includes('คะแนนน้อย');

  const hasExplicitNewTopic =
    needsExams || needsLeaveRequests || needsFinanceCalendar || lower.includes('ปฏิทิน');

  const isFollowUp =
    lower.includes('ใครน่าเป็นห่วง') ||
    lower.includes('คนไหน') ||
    lower.includes('แล้วคนอื่น') ||
    lower.includes('คนแรก') ||
    lower.includes('คนที่') ||
    lower.includes('ขอรายละเอียด') ||
    lower.includes('เพิ่มเติม') ||
    lower.includes('ขยายความ') ||
    lower.includes('ทำไม') ||
    lower.includes('เพราะอะไร') ||
    lower.includes('สรุปให้หน่อย') ||
    lower.includes('ช่วยร่าง') ||
    lower.includes('จัดอันดับ') ||
    lower.includes('หนักสุด') ||
    lower.includes('แย่สุด') ||
    lower.includes('ต่อเลย') ||
    (lower.trim().length > 0 && lower.trim().length < 35 && !hasExplicitNewTopic);

  return {
    needsTodayFocus,
    needsWorkSummary,
    needsAttendance,
    needsExams,
    needsLeaveRequests,
    needsBehaviorCare,
    needsScores,
    needsFinanceCalendar,
    needsRiskRanking,
    isFollowUp,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Matches only students and classrooms inside the user's authorized scope. */
export function matchMentionedEntities(
  prompt: string,
  authorizedStudents: AuthorizedStudentSummary[],
  authorizedClassrooms: AuthorizedClassroomSummary[],
): {
  students: AuthorizedStudentSummary[];
  classrooms: AuthorizedClassroomSummary[];
} {
  const raw = (prompt || '').trim();
  if (!raw) return { students: [], classrooms: [] };
  const normalizedPrompt = normalizeThaiEntityText(raw);
  const compactPrompt = normalizedPrompt.replace(/\s+/g, '');

  const matchedStudents: Array<{ student: AuthorizedStudentSummary; score: number }> = [];
  for (const st of authorizedStudents) {
    const first = normalizeThaiEntityText(st.first_name || '');
    const last = normalizeThaiEntityText(st.last_name || '');
    const full = `${first} ${last}`.trim();
    const compactFull = `${first}${last}`;
    const nick = normalizeThaiEntityText(st.nickname || '');
    const code = (st.student_code || '').trim().toLowerCase();

    let matchScore = 0;
    if (full.length >= 3 && (normalizedPrompt.includes(full) || compactPrompt.includes(compactFull))) {
      matchScore = 100;
    } else if (first.length >= 2 && last.length >= 2 && normalizedPrompt.includes(first) && normalizedPrompt.includes(last)) {
      matchScore = 95;
    } else if (code) {
      const explicitCodePattern = new RegExp(`(?:#|รหัส\\s*|เลขที่\\s*)${escapeRegex(code)}(?:\\b|$)`, 'i');
      const tokenCodePattern = new RegExp(`(?:^|\\s)${escapeRegex(code)}(?:\\s|$)`, 'i');
      if (explicitCodePattern.test(raw) || (code.length >= 3 && tokenCodePattern.test(raw))) {
        matchScore = 90;
      }
    }

    if (matchScore === 0 && first.length >= 3) {
      const firstTokenRe = new RegExp(`(?:^|[\\s(])${escapeRegex(first)}(?:$|[\\s),])`, 'i');
      if (firstTokenRe.test(normalizedPrompt) || normalizedPrompt.includes(`น้อง${first}`)) {
        matchScore = 70;
      }
    }

    if (matchScore === 0 && nick.length >= 2) {
      if (
        normalizedPrompt.includes(`น้อง${nick}`) ||
        new RegExp(`(?:^|\\s)${escapeRegex(nick)}(?:$|\\s)`, 'i').test(normalizedPrompt)
      ) {
        matchScore = 60;
      }
    }

    if (matchScore > 0) {
      matchedStudents.push({ student: st, score: matchScore });
    }
  }

  matchedStudents.sort((a, b) => b.score - a.score);

  const matchedClassrooms: AuthorizedClassroomSummary[] = [];
  for (const room of authorizedClassrooms) {
    const rName = (room.name || '').trim().toLowerCase();
    if (!rName) continue;
    const compactRoom = rName.replace(/\s+/g, '');
    if (normalizedPrompt.includes(rName) || compactPrompt.includes(compactRoom)) {
      matchedClassrooms.push(room);
    }
    if (matchedClassrooms.length >= 2) break;
  }

  return {
    students: matchedStudents.slice(0, 3).map((m) => m.student),
    classrooms: matchedClassrooms,
  };
}

/** Runs precision, permission-scoped live queries based on prompt intents and mentioned entities. */
export async function buildTargetedQueryContext(params: {
  prompt: string;
  session: AppSessionContext;
  scope: AiAssistantScope;
  authorizedStudents: AuthorizedStudentSummary[];
  authorizedClassrooms: AuthorizedClassroomSummary[];
  recentConversationText?: string;
  topAtRiskStudents?: AtRiskStudentSummary[];
  todayDate?: string;
}): Promise<{ extraContext: string; consultedSources: string[] }> {
  const { prompt, session, scope, authorizedStudents, authorizedClassrooms } = params;
  if (scope.isPortalUser || !isSupabaseReady || !supabase || !session.workspace?.id) {
    return { extraContext: '', consultedSources: [] };
  }

  const workspaceId = session.workspace.id;
  const todayDate = params.todayDate || getBangkokDate();
  const baseIntents = detectAiQueryIntents(prompt);
  let matched = matchMentionedEntities(prompt, authorizedStudents, authorizedClassrooms);

  let intents = baseIntents;
  if (baseIntents.isFollowUp && params.recentConversationText?.trim()) {
    const prevIntents = detectAiQueryIntents(params.recentConversationText);
    intents = {
      ...baseIntents,
      needsAttendance: baseIntents.needsAttendance || prevIntents.needsAttendance,
      needsExams: baseIntents.needsExams || prevIntents.needsExams,
      needsLeaveRequests: baseIntents.needsLeaveRequests || prevIntents.needsLeaveRequests,
      needsBehaviorCare: baseIntents.needsBehaviorCare || prevIntents.needsBehaviorCare,
      needsScores: baseIntents.needsScores || prevIntents.needsScores,
      needsWorkSummary: baseIntents.needsWorkSummary || prevIntents.needsWorkSummary,
    };

    if (matched.students.length === 0 && matched.classrooms.length === 0) {
      const inherited = matchMentionedEntities(
        params.recentConversationText,
        authorizedStudents,
        authorizedClassrooms,
      );
      if (inherited.students.length > 0 || inherited.classrooms.length > 0) {
        matched = inherited;
      }
    }
  }

  const dateRange =
    parseThaiDateRangeIntent(prompt, todayDate) ||
    (baseIntents.isFollowUp && params.recentConversationText
      ? parseThaiDateRangeIntent(params.recentConversationText, todayDate)
      : null);

  const allowedClassroomIds = new Set(authorizedClassrooms.map((c) => c.id));
  const allowedStudentIds = new Set(authorizedStudents.map((s) => s.id));
  const classroomNameMap = new Map(authorizedClassrooms.map((c) => [c.id, c.name]));
  const studentMap = new Map(authorizedStudents.map((s) => [s.id, s]));

  const sections: string[] = [];
  const consultedSources: string[] = [];

  // 0. Dedicated Multi-Factor Risk Ranking section when asked who needs urgent attention
  if (intents.needsRiskRanking && params.topAtRiskStudents && params.topAtRiskStudents.length > 0) {
    consultedSources.push('จัดอันดับนักเรียนกลุ่มเสี่ยง');
    const riskLines = params.topAtRiskStudents.slice(0, 8).map(
      (st, idx) =>
        `${idx + 1}. ${st.name} (${st.classroom}) [คะแนนความเสี่ยง ${st.riskScore}, student_id: ${st.studentId}]: ${st.reasons.join(' · ')}`,
    );
    sections.push(
      `--- [จัดอันดับนักเรียนที่น่าเป็นห่วงที่สุด (เรียงตามความเสี่ยงจริง)] ---\n${riskLines.join('\n')}`,
    );
  }

  // A. 360-degree individual student dossier (max 3 matched authorized students)
  if (matched.students.length > 0) {
    consultedSources.push('ข้อมูลรายบุคคล 360°');
    const dossiers = await Promise.all(
      matched.students.map(async (st) => {
        const lines: string[] = [
          `• นักเรียน: ${st.first_name} ${st.last_name}${st.nickname ? ` (${st.nickname})` : ''} | รหัส: ${st.student_code || '-'} | ห้อง: ${st.classroom_name} | student_id: ${st.id}`,
        ];

        const [
          attRes,
          scoreEntriesRes,
          assessmentsRes,
          behRes,
          healthRes,
          leaveRes,
          examSubRes,
          savingsRes,
          careRes,
          visitsRes,
          guardianRes,
        ] = await Promise.all([
          supabase!
            .from('attendance_records')
            .select('status, created_at, attendance_sessions(attendance_date, period_label)')
            .eq('workspace_id', workspaceId)
            .eq('student_id', st.id)
            .order('created_at', { ascending: false })
            .limit(30),
          supabase!
            .from('score_entries')
            .select('assessment_id, score, note')
            .eq('workspace_id', workspaceId)
            .eq('student_id', st.id),
          supabase!
            .from('score_assessments')
            .select('id, title, subject_name, max_score')
            .eq('workspace_id', workspaceId)
            .limit(100),
          supabase!
            .from('behavior_records')
            .select('tone, category, description, points, follow_up_status, behavior_date')
            .eq('workspace_id', workspaceId)
            .eq('student_id', st.id)
            .order('behavior_date', { ascending: false })
            .limit(10),
          supabase!
            .from('student_health_records')
            .select('record_type, weight_kg, height_cm, bmi, status, note, record_date')
            .eq('workspace_id', workspaceId)
            .eq('student_id', st.id)
            .order('record_date', { ascending: false })
            .limit(5),
          scope.canReadLeaveRequests
            ? (async () => {
                try {
                  return await supabase!
                    .from('student_leave_requests')
                    .select('leave_type, start_date, end_date, reason, status')
                    .eq('workspace_id', workspaceId)
                    .eq('student_id', st.id)
                    .order('created_at', { ascending: false })
                    .limit(5);
                } catch {
                  return { data: [] };
                }
              })()
            : Promise.resolve({ data: [] }),
          (async () => {
            try {
              return await supabase!
                .from('online_exam_submissions')
                .select('session_id, score, max_score, proctor_status, violation_count, submitted_at')
                .eq('workspace_id', workspaceId)
                .eq('student_id', st.id)
                .order('created_at', { ascending: false })
                .limit(5);
            } catch {
              return { data: [] };
            }
          })(),
          scope.canReadSavings
            ? supabase!
                .from('savings_accounts')
                .select('balance')
                .eq('workspace_id', workspaceId)
                .eq('student_id', st.id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          scope.canReadSensitiveCare
            ? (async () => {
                try {
                  return await supabase!
                    .from('student_care_cases')
                    .select('case_type, risk_level, status, summary, next_action')
                    .eq('workspace_id', workspaceId)
                    .eq('student_id', st.id)
                    .limit(5);
                } catch {
                  return { data: [] };
                }
              })()
            : Promise.resolve({ data: [] }),
          scope.canReadSensitiveCare
            ? (async () => {
                try {
                  return await supabase!
                    .from('student_home_visits')
                    .select('status, completion_percent, visited_at, household_income_monthly')
                    .eq('workspace_id', workspaceId)
                    .eq('student_id', st.id)
                    .limit(3);
                } catch {
                  return { data: [] };
                }
              })()
            : Promise.resolve({ data: [] }),
          scope.canReadGuardianContacts
            ? supabase!
                .from('student_guardians')
                .select('display_name, relation, phone')
                .eq('workspace_id', workspaceId)
                .eq('student_id', st.id)
                .limit(3)
            : Promise.resolve({ data: [] }),
        ]);

        const attList = (attRes.data || []) as Array<{
          status: string;
          created_at: string;
          attendance_sessions?: { attendance_date?: string; period_label?: string } | null;
        }>;
        if (attList.length > 0) {
          const counts = { present: 0, late: 0, leave: 0, absent: 0 };
          attList.forEach((r) => {
            if (r.status === 'absent') counts.absent++;
            else if (r.status === 'late') counts.late++;
            else if (r.status === 'leave' || r.status === 'sick') counts.leave++;
            else counts.present++;
          });
          const pct = (((counts.present + counts.late) / attList.length) * 100).toFixed(1);
          const recentDates = attList
            .slice(0, 6)
            .map((r) => `${r.attendance_sessions?.attendance_date || r.created_at.slice(0, 10)}:${r.status}`)
            .join(', ');
          lines.push(
            `  - เวลาเรียน (${attList.length} ครั้งล่าสุด): มา ${counts.present}, สาย ${counts.late}, ลา ${counts.leave}, ขาด ${counts.absent} (ร้อยละ ${pct}%) [${recentDates}]`,
          );
        } else {
          lines.push('  - เวลาเรียน: ยังไม่มีข้อมูลบันทึก');
        }

        const assessMap = new Map(
          ((assessmentsRes.data || []) as Array<{ id: string; title: string; subject_name: string; max_score: number }>).map(
            (a) => [a.id, a],
          ),
        );
        const sEntries = (scoreEntriesRes.data || []) as Array<{
          assessment_id: string;
          score: number | null;
          note?: string | null;
        }>;
        if (sEntries.length > 0) {
          const scoreParts = sEntries
            .filter((e) => e.score !== null && e.score !== undefined)
            .slice(0, 12)
            .map((e) => {
              const a = assessMap.get(e.assessment_id);
              return a ? `${a.subject_name}(${a.title}): ${e.score}/${a.max_score}` : `${e.score}`;
            });
          if (scoreParts.length > 0) {
            lines.push(`  - คะแนนเก็บ/สอบ: ${scoreParts.join(' | ')}`);
          }
        }

        const behList = (behRes.data || []) as Array<{
          tone: string;
          category: string;
          description: string;
          points: number;
          follow_up_status: string;
          behavior_date: string;
        }>;
        if (behList.length > 0) {
          const netPts = behList.reduce((acc, b) => acc + Number(b.points || 0), 0);
          lines.push(
            `  - พฤติกรรม (${behList.length} รายการล่าสุด, รวม ${netPts} แต้ม): ${behList
              .slice(0, 4)
              .map((b) => `[${b.behavior_date} ${b.tone}] ${b.description} (${b.points >= 0 ? `+${b.points}` : b.points})`)
              .join(' ; ')}`,
          );
        }

        const healthList = (healthRes.data || []) as Array<{
          record_type: string;
          bmi?: number | null;
          status?: string | null;
          note?: string | null;
          record_date: string;
        }>;
        if (healthList.length > 0) {
          lines.push(
            `  - สุขภาพล่าสุด: ${healthList
              .slice(0, 3)
              .map((h) => `${h.record_date} ${h.record_type}${h.bmi ? ` BMI=${h.bmi}` : ''}${h.status ? ` (${h.status})` : ''}`)
              .join(' | ')}`,
          );
        }

        const leaveList = (leaveRes.data || []) as Array<{
          leave_type: string;
          start_date: string;
          end_date: string;
          reason: string;
          status: string;
        }>;
        if (leaveList.length > 0) {
          lines.push(
            `  - ประวัติใบลา: ${leaveList
              .slice(0, 3)
              .map((l) => `${l.start_date}..${l.end_date} (${l.leave_type}/${l.status}: ${l.reason})`)
              .join(' | ')}`,
          );
        }

        const examSubs = (examSubRes.data || []) as Array<{
          score: number;
          max_score: number;
          proctor_status?: string | null;
          violation_count?: number | null;
          submitted_at?: string | null;
        }>;
        if (examSubs.length > 0) {
          lines.push(
            `  - สอบออนไลน์ล่าสุด: ${examSubs
              .slice(0, 3)
              .map(
                (ex) =>
                  `${ex.score}/${ex.max_score}${ex.proctor_status && ex.proctor_status !== 'active' ? ` [${ex.proctor_status} แจ้งเตือน ${ex.violation_count || 0} ครั้ง]` : ''}`,
              )
              .join(' | ')}`,
          );
        }

        if (scope.canReadSavings && savingsRes.data) {
          lines.push(`  - เงินออมคงเหลือ: ${Number((savingsRes.data as { balance: number }).balance || 0).toLocaleString('th-TH')} บาท`);
        }

        if (scope.canReadSensitiveCare) {
          const cares = (careRes.data || []) as Array<{
            case_type: string;
            risk_level: string;
            status: string;
            summary: string;
          }>;
          if (cares.length > 0) {
            lines.push(
              `  - เคสดูแลช่วยเหลือ: ${cares.map((c) => `[${c.risk_level}/${c.status}] ${c.summary}`).join(' | ')}`,
            );
          }
          const visits = (visitsRes.data || []) as Array<{
            status: string;
            completion_percent?: number | null;
            visited_at?: string | null;
          }>;
          if (visits.length > 0) {
            lines.push(
              `  - เยี่ยมบ้าน: สถานะ ${visits[0].status} (${visits[0].completion_percent ?? 0}%)`,
            );
          }
        }

        if (scope.canReadGuardianContacts) {
          const gList = (guardianRes.data || []) as Array<{
            display_name: string;
            relation: string;
            phone?: string | null;
          }>;
          if (gList.length > 0) {
            lines.push(
              `  - ผู้ปกครอง: ${gList.map((g) => `${g.display_name} (${g.relation}) โทร ${g.phone || '-'}`).join(', ')}`,
            );
          }
        }

        return lines.join('\n');
      }),
    );

    sections.push(`--- [เจาะลึกข้อมูลรายบุคคล 360° (พร้อม student_id สำหรับอ้างอิง)] ---\n${dossiers.join('\n\n')}`);
  }

  // B. Date-range attendance query
  if (dateRange && (intents.needsAttendance || intents.needsTodayFocus || intents.needsWorkSummary)) {
    consultedSources.push(`เวลาเรียน (${dateRange.label})`);
    try {
      const { data: sessions } = await supabase
        .from('attendance_sessions')
        .select('id, classroom_id, attendance_date, period_label')
        .eq('workspace_id', workspaceId)
        .gte('attendance_date', dateRange.startDate)
        .lte('attendance_date', dateRange.endDate)
        .order('attendance_date', { ascending: false })
        .limit(80);

      const scopedSessions = ((sessions || []) as Array<{
        id: string;
        classroom_id: string;
        attendance_date: string;
        period_label?: string | null;
      }>).filter((s) => allowedClassroomIds.has(s.classroom_id));

      if (scopedSessions.length > 0) {
        const sessionIds = scopedSessions.map((s) => s.id);
        const sessionById = new Map(scopedSessions.map((s) => [s.id, s]));
        const { data: recs } = await supabase
          .from('attendance_records')
          .select('session_id, student_id, status')
          .eq('workspace_id', workspaceId)
          .in('session_id', sessionIds)
          .limit(2000);

        const scopedRecs = ((recs || []) as Array<{
          session_id: string;
          student_id: string;
          status: string;
        }>).filter((r) => allowedStudentIds.has(r.student_id));

        const checkedRoomIds = new Set(scopedSessions.map((s) => s.classroom_id));
        const uncheckedRooms = authorizedClassrooms
          .filter((c) => !checkedRoomIds.has(c.id))
          .map((c) => c.name);

        let present = 0;
        let absent = 0;
        let late = 0;
        let leave = 0;
        const issueLines: string[] = [];

        scopedRecs.forEach((r) => {
          if (r.status === 'absent') absent++;
          else if (r.status === 'late') late++;
          else if (r.status === 'leave' || r.status === 'sick') leave++;
          else present++;

          if (r.status === 'absent' || r.status === 'late' || r.status === 'leave' || r.status === 'sick') {
            const st = studentMap.get(r.student_id);
            const sess = sessionById.get(r.session_id);
            if (st && sess) {
              const roomName = classroomNameMap.get(sess.classroom_id) || st.classroom_name;
              const statusTh =
                r.status === 'absent' ? 'ขาดเรียน' : r.status === 'late' ? 'มาสาย' : r.status === 'sick' ? 'ลาป่วย' : 'ลากิจ';
              issueLines.push(
                `  - [${sess.attendance_date}] ${st.first_name} ${st.last_name} (${roomName}): ${statusTh}`,
              );
            }
          }
        });

        const block: string[] = [
          `--- [สรุปการเช็กชื่อช่วง ${dateRange.label} (${formatThaiShortDate(dateRange.startDate)} ถึง ${formatThaiShortDate(dateRange.endDate)})] ---`,
          `• เช็กชื่อแล้ว ${checkedRoomIds.size}/${authorizedClassrooms.length} ห้อง (${scopedRecs.length} รายการ: มา ${present}, ขาด ${absent}, ลา ${leave}, สาย ${late})`,
        ];
        if (uncheckedRooms.length > 0 && dateRange.startDate === dateRange.endDate) {
          block.push(`• ห้องที่ยังไม่ได้เช็กชื่อ: ${uncheckedRooms.join(', ')}`);
        }
        if (issueLines.length > 0) {
          block.push(`• รายชื่อนักเรียนที่ ขาด/ลา/มาสาย:\n${issueLines.slice(0, 30).join('\n')}`);
        } else {
          block.push('• ไม่มีนักเรียนขาด ลา หรือมาสายในช่วงเวลาที่ตรวจสอบ');
        }
        sections.push(block.join('\n'));
      } else {
        sections.push(
          `--- [สรุปการเช็กชื่อช่วง ${dateRange.label}] ---\n• ยังไม่มีบันทึกการเช็กชื่อในช่วง ${formatThaiShortDate(dateRange.startDate)} ถึง ${formatThaiShortDate(dateRange.endDate)} ในห้องเรียนที่รับผิดชอบ`,
        );
      }
    } catch {
      // Ignore query issues gracefully
    }
  }

  // C. Detailed Online Exam & Anti-Cheat Lookup
  if (intents.needsExams && scope.canReadExams) {
    consultedSources.push('ผลสอบออนไลน์ & คุมสอบ');
    try {
      const { data: examSessions } = await supabase
        .from('online_exam_sessions')
        .select('id, pin_code, mode, status, title, subject_name, classroom_id, created_at')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false })
        .limit(8);

      const scopedExams = ((examSessions || []) as Array<{
        id: string;
        pin_code: string;
        mode: string;
        status: string;
        title: string;
        subject_name: string;
        classroom_id: string | null;
        created_at: string;
      }>).filter((ex) => scope.isFullWorkspaceScope || !ex.classroom_id || allowedClassroomIds.has(ex.classroom_id));

      if (scopedExams.length > 0) {
        const examIds = scopedExams.map((e) => e.id);
        const [{ data: subs }, { data: proctorLogs }] = await Promise.all([
          supabase
            .from('online_exam_submissions')
            .select('session_id, student_id, student_name, score, max_score, synced_to_gradebook, proctor_status, violation_count')
            .eq('workspace_id', workspaceId)
            .in('session_id', examIds)
            .limit(400),
          supabase
            .from('online_exam_proctor_logs')
            .select('session_id, student_id, event_type, question_number')
            .eq('workspace_id', workspaceId)
            .in('session_id', examIds)
            .order('created_at', { ascending: false })
            .limit(40),
        ]);

        const subsList = (subs || []) as Array<{
          session_id: string;
          student_id: string | null;
          student_name: string;
          score: number;
          max_score: number;
          synced_to_gradebook: boolean;
          proctor_status?: string | null;
          violation_count?: number | null;
        }>;
        const logsList = (proctorLogs || []) as Array<{
          session_id: string;
          student_id: string | null;
          event_type: string;
          question_number?: number | null;
        }>;

        const lines: string[] = ['--- [เจาะลึกผลสอบออนไลน์ ควิซสด & การคุมสอบ] ---'];
        scopedExams.slice(0, 5).forEach((ex) => {
          const exSubs = subsList.filter((s) => s.session_id === ex.id);
          const avg =
            exSubs.length > 0
              ? (exSubs.reduce((acc, s) => acc + Number(s.score || 0), 0) / exSubs.length).toFixed(1)
              : '-';
          const unsynced = exSubs.filter((s) => s.student_id && !s.synced_to_gradebook).length;
          const suspended = exSubs.filter((s) => s.proctor_status === 'suspended');
          const warned = exSubs.filter((s) => s.proctor_status === 'warned');
          const roomLabel = ex.classroom_id ? classroomNameMap.get(ex.classroom_id) || 'ทั้งห้อง' : 'ไม่ระบุห้อง';
          lines.push(
            `• [${ex.mode === 'live_quiz' ? 'ควิซสด' : 'สอบมือถือ'} PIN ${ex.pin_code}] ${ex.title} (${ex.subject_name} / ${roomLabel}) สถานะ: ${ex.status} | ผู้เข้าสอบ ${exSubs.length} คน | เฉลี่ย ${avg} | รอลง ปพ.5: ${unsynced} คน | เตือน ${warned.length} | ระงับสิทธิ์ ${suspended.length}`,
          );
          if (suspended.length > 0) {
            lines.push(
              `  - นักเรียนที่ถูกระงับสิทธิ์: ${suspended.map((s) => `${s.student_name} (${s.violation_count || 0} ครั้ง)`).join(', ')}`,
            );
          }
        });

        const violationLogs = logsList.filter(
          (l) => l.event_type !== 'teacher_unlock' && l.event_type !== 'teacher_note' && l.event_type !== 'reconnect_resume',
        );
        if (violationLogs.length > 0) {
          lines.push(
            `• เหตุการณ์คุมสอบล่าสุด: ${violationLogs
              .slice(0, 6)
              .map((l) => {
                const st = l.student_id ? studentMap.get(l.student_id) : null;
                const name = st ? `${st.first_name} ${st.last_name}` : 'นักเรียน';
                return `${name}: ${formatViolationEventLabel(l.event_type as never)}${l.question_number ? ` ข้อ ${l.question_number}` : ''}`;
              })
              .join(' | ')}`,
          );
        }

        sections.push(lines.join('\n'));
      }
    } catch {
      // Optional table resilience
    }
  }

  // D. Leave requests detail
  if (scope.canReadLeaveRequests && (intents.needsLeaveRequests || intents.needsWorkSummary || intents.needsTodayFocus)) {
    consultedSources.push('คำร้องใบลาเรียน');
    try {
      const { data: leaves } = await supabase
        .from('student_leave_requests')
        .select('student_id, leave_type, start_date, end_date, reason, status')
        .eq('workspace_id', workspaceId)
        .in('status', ['pending', 'approved'])
        .order('created_at', { ascending: false })
        .limit(40);

      const scopedLeaves = ((leaves || []) as Array<{
        student_id: string;
        leave_type: string;
        start_date: string;
        end_date: string;
        reason: string;
        status: string;
      }>).filter((l) => allowedStudentIds.has(l.student_id));

      const pending = scopedLeaves.filter((l) => l.status === 'pending');
      const todayApproved = scopedLeaves.filter(
        (l) => l.status === 'approved' && l.start_date <= todayDate && l.end_date >= todayDate,
      );

      if (pending.length > 0 || todayApproved.length > 0) {
        const lines = ['--- [รายละเอียดคำร้องใบลาเรียน] ---'];
        if (pending.length > 0) {
          lines.push(`• รออนุมัติ (${pending.length} รายการ):`);
          pending.slice(0, 10).forEach((l) => {
            const st = studentMap.get(l.student_id);
            lines.push(
              `  - ${st ? `${st.first_name} ${st.last_name} (${st.classroom_name})` : 'นักเรียน'}: ${l.leave_type} ${l.start_date}–${l.end_date} (${l.reason})`,
            );
          });
        }
        if (todayApproved.length > 0) {
          lines.push(
            `• อนุมัติแล้วและตรงกับวันนี้ (${todayApproved.length} คน): ${todayApproved
              .map((l) => {
                const st = studentMap.get(l.student_id);
                return st ? `${st.first_name} ${st.last_name} (${l.leave_type})` : l.leave_type;
              })
              .join(', ')}`,
          );
        }
        sections.push(lines.join('\n'));
      }
    } catch {
      // Optional table resilience
    }
  }

  // E. Focused classroom breakdown
  if (matched.classrooms.length > 0) {
    consultedSources.push(`ข้อมูลเฉพาะห้อง ${matched.classrooms.map((c) => c.name).join(', ')}`);
    const roomLines: string[] = ['--- [เจาะลึกห้องเรียนที่ระบุ] ---'];
    for (const room of matched.classrooms) {
      const roomStudents = authorizedStudents.filter((s) => s.classroom_id === room.id);
      roomLines.push(
        `• ห้อง ${room.name}: นักเรียน ${roomStudents.length} คน (${roomStudents
          .slice(0, 45)
          .map((s) => `${s.student_code ? `#${s.student_code} ` : ''}${s.first_name} ${s.last_name}`)
          .join(', ')})`,
      );
    }
    sections.push(roomLines.join('\n'));
  }

  return {
    extraContext: sections.join('\n\n'),
    consultedSources,
  };
}
