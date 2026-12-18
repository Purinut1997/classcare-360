import { isDemoSession } from './auth';
import { supabase } from './supabaseClient';
import type { AppSessionContext } from '../types/core';
import { formatAttendanceReport, type AttendanceReportDetails } from './parentReportFormat';
import { formatShortThaiDate, mergeNotificationPreferences } from './telegramAutomationPreferences';

export type TeacherReportKind = 'attendance_homeroom' | 'attendance_subject' | 'savings_saved' | 'daily_brief_saved';

interface TeacherReportInput {
  body: string;
  eventId: string;
  kind: TeacherReportKind;
  session: AppSessionContext;
  title: string;
  attendance?: AttendanceReportDetails;
}

export interface TeacherSavingsAlertInput {
  classroomId?: string | null;
  classroomName: string;
  dateStr: string;
  depositCount: number;
  depositTotal: number;
  eventId: string;
  isBatch: boolean;
  maxSingleAmount: number;
  session: AppSessionContext;
  studentName?: string;
  withdrawalCount: number;
  withdrawalTotal: number;
}

/** Sends a privacy-safe summary to the signed-in teacher's own verified Telegram only. */
export async function sendTeacherReport({ body, eventId, kind, session, title, attendance }: TeacherReportInput) {
  const workspaceId = session.workspace?.id;
  if (!supabase || !workspaceId || isDemoSession(session)) return;

  if (attendance) {
    const { data, error } = await supabase.from('teacher_notification_preferences')
      .select('preferences').eq('workspace_id', workspaceId).eq('profile_id', session.profile.id).maybeSingle();
    const detailLevel = error
      ? 'summary_only'
      : mergeNotificationPreferences(data?.preferences).instantAlerts.attendanceDetailLevel;
    body = formatAttendanceReport(attendance, detailLevel);
  }

  const { error } = await supabase.functions.invoke('dispatch-notification', {
    body: {
      body,
      channels: ['telegram'],
      eventId,
      personalReport: true,
      profileId: session.profile.id,
      title,
      type: kind,
      workspaceId,
    },
    // Report delivery is a secondary background action. Its network failure
    // must not be presented as if the savings/attendance record itself failed.
    headers: { 'x-silent': 'true' },
  });

  if (error) console.warn('Unable to deliver personal teacher report:', error.message);
}

/** Sends an anti-spam savings summary or anomaly alert according to the teacher's savingsMode preference. */
export async function sendTeacherSavingsAlert(input: TeacherSavingsAlertInput) {
  const workspaceId = input.session.workspace?.id;
  if (!supabase || !workspaceId || isDemoSession(input.session)) return;

  const { data, error } = await supabase
    .from('teacher_notification_preferences')
    .select('preferences')
    .eq('workspace_id', workspaceId)
    .eq('profile_id', input.session.profile.id)
    .maybeSingle();

  if (error || !data?.preferences) return;
  const prefs = mergeNotificationPreferences(data.preferences);
  if (!prefs.telegramEnabled) return;

  const mode = prefs.instantAlerts.savingsMode;
  if (mode === 'off' || mode === 'daily_evening_only') return;

  if (Array.isArray(prefs.reportClassroomIds)) {
    if (prefs.reportClassroomIds.length === 0) return;
    if (input.classroomId && !prefs.reportClassroomIds.includes(input.classroomId)) return;
  }

  const hasWithdrawal = input.withdrawalCount > 0;
  const exceedsThreshold = input.maxSingleAmount >= prefs.instantAlerts.savingsAnomalyThreshold;
  if (mode === 'anomaly_or_withdrawal' && !hasWithdrawal && !exceedsThreshold) {
    return;
  }

  const money = (value: number) => new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(value);
  const lines: string[] = [
    `ห้อง ${input.classroomName} · ${formatShortThaiDate(input.dateStr)}`,
  ];

  if (input.isBatch) {
    lines.push(`• บันทึกเงินฝาก ${input.depositCount} คน · รวม ${money(input.depositTotal)} บาท`);
    if (input.maxSingleAmount > 0) {
      lines.push(`• ยอดสูงสุดต่อรายการ: ${money(input.maxSingleAmount)} บาท`);
    }
  } else {
    const actorLabel = !prefs.summaryOnly && input.studentName ? ` (${input.studentName})` : '';
    if (input.depositCount > 0) {
      lines.push(`• รายการฝาก${actorLabel}: ${money(input.depositTotal)} บาท`);
    }
    if (input.withdrawalCount > 0) {
      lines.push(`• รายการถอน${actorLabel}: ${money(input.withdrawalTotal)} บาท`);
    }
  }

  const title = mode === 'anomaly_or_withdrawal'
    ? '💸 แจ้งเตือนรายการออม/ถอนเงิน'
    : '💰 สรุปการบันทึกเงินออม';

  await sendTeacherReport({
    body: lines.join('\n'),
    eventId: input.eventId,
    kind: 'savings_saved',
    session: input.session,
    title,
  });
}
