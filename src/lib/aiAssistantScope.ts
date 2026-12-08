import { getBangkokDate } from './date';
import { hasWorkspaceCapability, roleLabels } from './roles';
import type { AppSessionContext, WorkspaceRole } from '../types/core';

export type AiAssistantActionType =
  | 'navigate'
  | 'copy'
  | 'handover'
  | 'calendar'
  | 'calendar_batch'
  | 'daily_brief'
  | 'behavior_log';

export interface AiAssistantScope {
  role: WorkspaceRole;
  roleLabel: string;
  personaTitle: string;
  isFullWorkspaceScope: boolean;
  isPortalUser: boolean;
  canReadSchoolData: boolean;
  canReadGuardianContacts: boolean;
  canReadSavings: boolean;
  canReadSensitiveCare: boolean;
  canReadExams: boolean;
  canReadLeaveRequests: boolean;
  canReadAdminLocks: boolean;
  canWriteCalendar: boolean;
  canWriteDailyBrief: boolean;
  canWriteBehavior: boolean;
  canReviewLeave: boolean;
  deniedModuleLabels: string[];
  allowedActionTypes: AiAssistantActionType[];
  systemScopeDirective: string;
}

function getPersonaTitle(role: WorkspaceRole): string {
  switch (role) {
    case 'superadmin':
      return 'ผู้ช่วยระดับผู้ดูแลระบบ (Superadmin Copilot)';
    case 'teacher_owner':
      return 'ผู้ช่วยบริหารจัดการโรงเรียน & ห้องเรียน';
    case 'teacher_member':
      return 'ผู้ช่วยครูประจำชั้น / ครูผู้สอนตามห้องที่รับผิดชอบ';
    case 'viewer':
      return 'ผู้ช่วยสรุปข้อมูลและรายงานผู้บริหาร (โหมดอ่านอย่างเดียว)';
    case 'parent':
      return 'ผู้ช่วยผู้ปกครอง (ข้อมูลบุตรหลานส่วนตัว)';
    case 'student':
      return 'ผู้ช่วยนักเรียน (ข้อมูลส่วนตัว)';
  }
}

/** Resolves strict read/write scope and AI assistant persona for the active session. */
export function resolveAiAssistantScope(
  session: AppSessionContext | null | undefined,
): AiAssistantScope {
  const role: WorkspaceRole = session?.profile?.role || 'viewer';
  const roleLabel = roleLabels[role] || role;
  const personaTitle = getPersonaTitle(role);
  const isFullWorkspaceScope = role === 'superadmin' || role === 'teacher_owner';
  const isPortalUser = role === 'parent' || role === 'student';
  const canReadSchoolData = !isPortalUser;

  const canReadGuardianContacts =
    canReadSchoolData && role !== 'viewer';
  const canReadSavings =
    canReadSchoolData &&
    Boolean(session && (isFullWorkspaceScope || hasWorkspaceCapability(session, 'savings.write')));
  const canReadSensitiveCare =
    canReadSchoolData &&
    Boolean(
      session &&
        (isFullWorkspaceScope ||
          hasWorkspaceCapability(session, 'student_care.write') ||
          hasWorkspaceCapability(session, 'home_visits.write')),
    );
  const canReadExams = canReadSchoolData;
  const canReadLeaveRequests = canReadSchoolData && role !== 'viewer';
  const canReadAdminLocks = isFullWorkspaceScope;

  const canWriteCalendar =
    !isPortalUser &&
    role !== 'viewer' &&
    Boolean(
      session &&
        (isFullWorkspaceScope ||
          hasWorkspaceCapability(session, 'workspace.manage') ||
          hasWorkspaceCapability(session, 'daily_brief.write')),
    );
  const canWriteDailyBrief =
    !isPortalUser &&
    role !== 'viewer' &&
    Boolean(session && hasWorkspaceCapability(session, 'daily_brief.write'));
  const canWriteBehavior =
    !isPortalUser &&
    role !== 'viewer' &&
    Boolean(session && hasWorkspaceCapability(session, 'behavior.write'));
  const canReviewLeave =
    !isPortalUser &&
    role !== 'viewer' &&
    Boolean(session && hasWorkspaceCapability(session, 'attendance.write'));

  const deniedModuleLabels: string[] = [];
  if (isPortalUser) {
    deniedModuleLabels.push(
      'ข้อมูลนักเรียนคนอื่น',
      'สถิติทั้งโรงเรียน',
      'บันทึกพฤติกรรมหรือข้อมูลเยี่ยมบ้านของผู้อื่น',
      'การตั้งค่าระบบและปุ่มแก้ไขข้อมูลโรงเรียน',
    );
  } else {
    if (!canReadSavings) deniedModuleLabels.push('ข้อมูลเงินออมนักเรียน');
    if (!canReadSensitiveCare)
      deniedModuleLabels.push('ข้อมูลเยี่ยมบ้าน/รายได้ครัวเรือน และเคสดูแลช่วยเหลือ');
    if (!canReadGuardianContacts) deniedModuleLabels.push('เบอร์โทรติดต่อผู้ปกครอง');
    if (!canReadLeaveRequests) deniedModuleLabels.push('รายละเอียดใบลาเรียนของนักเรียน');
    if (!canReadAdminLocks) deniedModuleLabels.push('การตั้งค่าล็อกงวดและผู้ดูแลระบบ');
  }

  const allowedActionTypes: AiAssistantActionType[] = ['navigate', 'copy', 'handover'];
  if (canWriteCalendar) {
    allowedActionTypes.push('calendar', 'calendar_batch');
  }
  if (canWriteDailyBrief) {
    allowedActionTypes.push('daily_brief');
  }
  if (canWriteBehavior) {
    allowedActionTypes.push('behavior_log');
  }

  const writeDirective =
    isPortalUser || role === 'viewer'
      ? 'บัญชีนี้เป็นสิทธิ์อ่าน/พอร์ทัลส่วนตัว ห้ามสร้างปุ่มบันทึกข้อมูล ([ACTION:DAILY_BRIEF], [ACTION:BEHAVIOR], [CALENDAR], [CALENDAR_BATCH]) โดยเด็ดขาด หากผู้ใช้ขอให้บันทึกหรือแก้ไขข้อมูล ให้แจ้งข้อจำกัดสิทธิ์อย่างสุภาพ'
      : `สิทธิ์การสร้างปุ่มลงมือทำ (Human-in-the-Loop) ที่บัญชีนี้ใช้ได้: ${allowedActionTypes.join(', ')}. ห้ามสร้างแท็ก Action ที่อยู่นอกเหนือรายการนี้`;

  const roleFocusDirective = (() => {
    switch (role) {
      case 'superadmin':
      case 'teacher_owner':
        return 'เน้นสรุปภาพรวมทั้งโรงเรียน งานค้างเร่งด่วน ความเสี่ยงรายห้อง ผลสอบออนไลน์/คุมสอบ และการช่วยเตรียมรายงานผู้บริหาร';
      case 'teacher_member':
        return 'เน้นสรุปงานและข้อมูลเฉพาะห้องเรียนที่ครูได้รับมอบหมาย (เช็กชื่อวันนี้ ใบลาเรียน คะแนนสอบ พฤติกรรม และร่างข้อความแจ้งผู้ปกครอง) ห้ามกล่าวถึงห้องที่ไม่ได้รับสิทธิ์';
      case 'viewer':
        return 'ทำหน้าที่สรุปสถิติ ภาพรวมโรงเรียน แนวโน้มเวลาเรียน ผลการเรียน และข้อเสนอแนะเชิงบริหาร (โหมดอ่านอย่างเดียว ไม่เปิดเผยเบอร์โทรผู้ปกครอง และไม่สร้างปุ่มบันทึกข้อมูล)';
      case 'parent':
        return 'ตอบเฉพาะข้อมูลบุตรหลานที่เชื่อมโยงกับบัญชีนี้และปฏิทินโรงเรียน ห้ามเปิดเผยข้อมูลนักเรียนอื่นเด็ดขาด';
      case 'student':
        return 'ตอบเฉพาะข้อมูลการเรียน เวลาเรียน คะแนน และกิจกรรมของนักเรียนเจ้าของบัญชีนี้เท่านั้น ห้ามเปิดเผยข้อมูลเพื่อนร่วมชั้นหรือข้อมูลภายในของครู';
    }
  })();

  const systemScopeDirective = [
    `[บทบาทผู้ช่วยปัจจุบัน]: ${personaTitle} (${roleLabel})`,
    `[แนวทางการสรุปงาน]: ${roleFocusDirective}`,
    `[ขอบเขตปุ่ม Action]: ${writeDirective}`,
  ].join('\n');

  return {
    role,
    roleLabel,
    personaTitle,
    isFullWorkspaceScope,
    isPortalUser,
    canReadSchoolData,
    canReadGuardianContacts,
    canReadSavings,
    canReadSensitiveCare,
    canReadExams,
    canReadLeaveRequests,
    canReadAdminLocks,
    canWriteCalendar,
    canWriteDailyBrief,
    canWriteBehavior,
    canReviewLeave,
    deniedModuleLabels,
    allowedActionTypes,
    systemScopeDirective,
  };
}

/** Checks whether a parsed assistant action is permitted under the active user's scope. */
export function isActionAllowedByScope(
  actionType: AiAssistantActionType,
  scope: AiAssistantScope,
): boolean {
  switch (actionType) {
    case 'navigate':
    case 'copy':
    case 'handover':
      return true;
    case 'calendar':
    case 'calendar_batch':
      return scope.canWriteCalendar;
    case 'daily_brief':
      return scope.canWriteDailyBrief;
    case 'behavior_log':
      return scope.canWriteBehavior;
  }
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Extracts Thai natural-language date window intents (today, yesterday, this week, this month, or explicit YYYY-MM-DD). */
export function parseThaiDateRangeIntent(
  prompt: string,
  todayIso?: string,
): { startDate: string; endDate: string; label: string } | null {
  const clean = (prompt || '').trim();
  if (!clean) return null;
  const today = todayIso || getBangkokDate();

  const explicitIso = clean.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (explicitIso) {
    const target = explicitIso[1];
    return { startDate: target, endDate: target, label: `วันที่ ${target}` };
  }

  if (clean.includes('วันนี้') || clean.includes('เช้านี้') || clean.includes('ล่าสุดวันนี้')) {
    return { startDate: today, endDate: today, label: 'วันนี้' };
  }

  if (clean.includes('เมื่อวาน')) {
    const yday = shiftIsoDate(today, -1);
    return { startDate: yday, endDate: yday, label: 'เมื่อวาน' };
  }

  if (
    clean.includes('สัปดาห์นี้') ||
    clean.includes('อาทิตย์นี้') ||
    clean.includes('7 วัน') ||
    clean.includes('เจ็ดวัน')
  ) {
    return { startDate: shiftIsoDate(today, -6), endDate: today, label: '7 วันล่าสุด' };
  }

  if (clean.includes('เดือนนี้') || clean.includes('30 วัน')) {
    const monthStart = `${today.slice(0, 7)}-01`;
    return { startDate: monthStart, endDate: today, label: 'เดือนนี้' };
  }

  return null;
}
