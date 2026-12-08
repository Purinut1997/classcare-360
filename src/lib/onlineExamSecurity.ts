export type ExamScheduleStatus = 'open' | 'not_started' | 'expired' | 'closed';
export type ExamProctorStatus = 'active' | 'warned' | 'suspended';
export type ExamViolationEventType =
  | 'tab_switch'
  | 'app_background'
  | 'window_blur'
  | 'page_leave'
  | 'copy_attempt'
  | 'screenshot_attempt'
  | 'devtools_attempt'
  | 'fullscreen_exit'
  | 'teacher_unlock'
  | 'teacher_note'
  | 'reconnect_resume';

const EXAM_VIOLATION_EVENT_SET = new Set<string>([
  'tab_switch',
  'app_background',
  'window_blur',
  'page_leave',
  'copy_attempt',
  'screenshot_attempt',
  'devtools_attempt',
  'fullscreen_exit',
]);

/** Returns true when a proctor log event represents a student integrity violation. */
export function isExamViolationEvent(eventType: string): boolean {
  return EXAM_VIOLATION_EVENT_SET.has(eventType);
}

export interface ExamProctorLogEntry {
  id: string;
  eventType: ExamViolationEventType;
  questionNumber?: number | null;
  questionPrompt?: string | null;
  violationIndex: number;
  teacherNote?: string | null;
  syncedBehaviorRecordId?: string | null;
  createdAt: string;
}

export interface ExamUnlockToken {
  unlockCount: number;
  unlockedAt: string;
  resetAnswers: boolean;
  teacherNote?: string | null;
}

export interface ExamSecurityConfig {
  availableFrom: string | null;
  availableUntil: string | null;
  timeLimitMinutes: number;
  antiCheatEnabled: boolean;
  maxViolations: number;
  blockCopyPaste: boolean;
  antiScreenshotShield: boolean;
  dynamicWatermark: boolean;
  requireFullscreen: boolean;
  unlocks?: Record<string, ExamUnlockToken>;
}

export interface SubmissionProctorState {
  status: ExamProctorStatus;
  violationCount: number;
  unlockCount: number;
  unlockedAt: string | null;
  startedAt: string | null;
  lastQuestionIndex: number;
  teacherNote: string | null;
  syncedBehaviorRecordId: string | null;
  logs: ExamProctorLogEntry[];
}

export const PROCTOR_ANSWER_META_KEY = '__proctor';

export const DEFAULT_EXAM_SECURITY_CONFIG: ExamSecurityConfig = {
  availableFrom: null,
  availableUntil: null,
  timeLimitMinutes: 0,
  antiCheatEnabled: true,
  maxViolations: 2,
  blockCopyPaste: true,
  antiScreenshotShield: true,
  dynamicWatermark: true,
  requireFullscreen: false,
};

function normalizeIsoTimestamp(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

/** Normalizes partial or legacy exam security settings safely. */
export function resolveExamSecurityConfig(
  raw?: Partial<ExamSecurityConfig> | null,
  fallbackTimeLimitMinutes = 0,
): ExamSecurityConfig {
  const rawMinutes =
    typeof raw?.timeLimitMinutes === 'number' && Number.isFinite(raw.timeLimitMinutes)
      ? raw.timeLimitMinutes
      : fallbackTimeLimitMinutes;
  const timeLimitMinutes =
    Number.isFinite(rawMinutes) && rawMinutes > 0
      ? Math.max(1, Math.min(360, Math.round(rawMinutes)))
      : 0;

  const rawMaxV = raw?.maxViolations;
  const maxViolations =
    typeof rawMaxV === 'number' && Number.isFinite(rawMaxV)
      ? Math.max(1, Math.min(10, Math.round(rawMaxV)))
      : DEFAULT_EXAM_SECURITY_CONFIG.maxViolations;

  const cleanUnlocks =
    raw?.unlocks && typeof raw.unlocks === 'object' ? raw.unlocks : undefined;

  const antiCheatEnabled =
    typeof raw?.antiCheatEnabled === 'boolean'
      ? raw.antiCheatEnabled
      : DEFAULT_EXAM_SECURITY_CONFIG.antiCheatEnabled;

  return {
    availableFrom: normalizeIsoTimestamp(raw?.availableFrom),
    availableUntil: normalizeIsoTimestamp(raw?.availableUntil),
    timeLimitMinutes,
    antiCheatEnabled,
    maxViolations,
    blockCopyPaste:
      typeof raw?.blockCopyPaste === 'boolean' ? raw.blockCopyPaste : antiCheatEnabled,
    antiScreenshotShield:
      typeof raw?.antiScreenshotShield === 'boolean'
        ? raw.antiScreenshotShield
        : antiCheatEnabled,
    dynamicWatermark:
      typeof raw?.dynamicWatermark === 'boolean' ? raw.dynamicWatermark : antiCheatEnabled,
    requireFullscreen:
      typeof raw?.requireFullscreen === 'boolean'
        ? raw.requireFullscreen
        : DEFAULT_EXAM_SECURITY_CONFIG.requireFullscreen,
    ...(cleanUnlocks ? { unlocks: cleanUnlocks } : {}),
  };
}

/** Evaluates whether a PIN room is currently open based on status and schedule timestamps. */
export function evaluateExamScheduleWindow(params: {
  status?: string | null;
  availableFrom?: string | null;
  availableUntil?: string | null;
  nowMs?: number;
}): {
  status: ExamScheduleStatus;
  allowed: boolean;
  message: string | null;
  msUntilStart: number;
  msUntilEnd: number;
} {
  const now = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();
  const fromMs = params.availableFrom ? Date.parse(params.availableFrom) : NaN;
  const untilMs = params.availableUntil ? Date.parse(params.availableUntil) : NaN;

  if (params.status === 'closed') {
    return {
      status: 'closed',
      allowed: false,
      message: 'คุณครูปิดห้องสอบนี้แล้ว ไม่สามารถเข้าทำข้อสอบได้',
      msUntilStart: 0,
      msUntilEnd: 0,
    };
  }

  if (Number.isFinite(fromMs) && now < fromMs) {
    return {
      status: 'not_started',
      allowed: false,
      message: `ยังไม่ถึงเวลาเปิดสอบ (เปิด ${formatThaiDateTimeShort(params.availableFrom)})`,
      msUntilStart: Math.max(0, fromMs - now),
      msUntilEnd: Number.isFinite(untilMs) ? Math.max(0, untilMs - now) : 0,
    };
  }

  if (Number.isFinite(untilMs) && now > untilMs) {
    return {
      status: 'expired',
      allowed: false,
      message: `หมดเวลาการสอบตามที่กำหนดแล้ว (ปิดเมื่อ ${formatThaiDateTimeShort(params.availableUntil)})`,
      msUntilStart: 0,
      msUntilEnd: 0,
    };
  }

  return {
    status: 'open',
    allowed: true,
    message: null,
    msUntilStart: 0,
    msUntilEnd: Number.isFinite(untilMs) ? Math.max(0, untilMs - now) : 0,
  };
}

/** Computes tighter remaining seconds between per-student exam duration and hard schedule close. */
export function computeRemainingExamSeconds(
  startedAtIso: string | null | undefined,
  timeLimitMinutes: number,
  availableUntilIso?: string | null,
  nowMs?: number,
): number | null {
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const limits: number[] = [];

  if (timeLimitMinutes > 0) {
    const startedMs = startedAtIso ? Date.parse(startedAtIso) : NaN;
    const baseStart = Number.isFinite(startedMs) ? startedMs : now;
    const deadlineMs = baseStart + timeLimitMinutes * 60 * 1000;
    limits.push(Math.max(0, Math.ceil((deadlineMs - now) / 1000)));
  }

  if (availableUntilIso) {
    const untilMs = Date.parse(availableUntilIso);
    if (Number.isFinite(untilMs)) {
      limits.push(Math.max(0, Math.ceil((untilMs - now) / 1000)));
    }
  }

  if (limits.length === 0) return null;
  return Math.min(...limits);
}

/** Builds the canonical normalized student identity key matching SQL RPC constraints. */
export function computeStudentIdentityKey(
  studentCode: string | null | undefined,
  studentName: string,
): string {
  const code = (studentCode || '').trim();
  const name = studentName.trim();
  return (code || name).toLowerCase();
}

/** Strips internal `__*` metadata keys (`__avatar`, `__proctor`) from an answers map. */
export function stripInternalAnswerMeta(
  answers?: Record<string, unknown> | null,
): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  if (!answers || typeof answers !== 'object') return result;

  for (const [key, val] of Object.entries(answers)) {
    if (key.startsWith('__')) continue;
    if (typeof val === 'string') {
      result[key] = val;
    } else if (Array.isArray(val)) {
      result[key] = val.filter((item): item is string => typeof item === 'string');
    }
  }
  return result;
}

/** Extracts unified proctoring state from SQL columns and/or fallback `__proctor` answer metadata. */
export function extractSubmissionProctorState(
  sub?: {
    answers?: Record<string, unknown> | null;
    proctor_status?: string | null;
    violation_count?: number | null;
    unlock_count?: number | null;
    unlocked_at?: string | null;
    started_at?: string | null;
    last_question_index?: number | null;
  } | null,
): SubmissionProctorState {
  const metaRaw = sub?.answers?.[PROCTOR_ANSWER_META_KEY];
  const meta =
    metaRaw && typeof metaRaw === 'object' && !Array.isArray(metaRaw)
      ? (metaRaw as Partial<SubmissionProctorState>)
      : null;

  const normalizeStatus = (val: unknown): ExamProctorStatus => {
    if (val === 'suspended' || val === 'warned' || val === 'active') return val;
    return 'active';
  };

  const colUnlockCount =
    typeof sub?.unlock_count === 'number' && Number.isFinite(sub.unlock_count)
      ? sub.unlock_count
      : 0;
  const metaUnlockCount =
    typeof meta?.unlockCount === 'number' && Number.isFinite(meta.unlockCount)
      ? meta.unlockCount
      : 0;
  const unlockCount = Math.max(colUnlockCount, metaUnlockCount);

  const colViolation =
    typeof sub?.violation_count === 'number' && Number.isFinite(sub.violation_count)
      ? sub.violation_count
      : 0;
  const metaViolation =
    typeof meta?.violationCount === 'number' && Number.isFinite(meta.violationCount)
      ? meta.violationCount
      : 0;

  // Prefer column state when column shows activity/suspension, or fall back to meta state when columns don't exist
  const hasSqlColumns =
    typeof sub?.proctor_status === 'string' &&
    sub.proctor_status.length > 0 &&
    (colViolation > 0 || colUnlockCount > 0 || !meta || metaUnlockCount <= colUnlockCount);

  const rawStatus = hasSqlColumns ? sub?.proctor_status : meta?.status ?? sub?.proctor_status;
  const violationCount = hasSqlColumns ? colViolation : Math.max(colViolation, metaViolation);

  const logs = Array.isArray(meta?.logs)
    ? meta.logs.filter(
        (entry): entry is ExamProctorLogEntry =>
          Boolean(entry && typeof entry === 'object' && typeof entry.id === 'string'),
      )
    : [];

  return {
    status: normalizeStatus(rawStatus),
    violationCount: Math.max(0, violationCount),
    unlockCount,
    unlockedAt: normalizeIsoTimestamp(sub?.unlocked_at ?? meta?.unlockedAt),
    startedAt: normalizeIsoTimestamp(sub?.started_at ?? meta?.startedAt),
    lastQuestionIndex:
      typeof sub?.last_question_index === 'number' && Number.isFinite(sub.last_question_index)
        ? Math.max(0, sub.last_question_index)
        : typeof meta?.lastQuestionIndex === 'number' && Number.isFinite(meta.lastQuestionIndex)
          ? Math.max(0, meta.lastQuestionIndex)
          : 0,
    teacherNote: typeof meta?.teacherNote === 'string' ? meta.teacherNote : null,
    syncedBehaviorRecordId:
      typeof meta?.syncedBehaviorRecordId === 'string' ? meta.syncedBehaviorRecordId : null,
    logs,
  };
}

/** Embeds fallback proctor metadata inside `answers` JSONB without affecting question keys. */
export function withProctorMetadata(
  answers: Record<string, unknown>,
  proctor: SubmissionProctorState,
): Record<string, unknown> {
  return {
    ...answers,
    [PROCTOR_ANSWER_META_KEY]: proctor,
  };
}

/** Merges server-saved and local offline draft answers without losing answered questions. */
export function mergeResumeAnswers(
  serverAnswers: Record<string, string | string[]>,
  localAnswers: Record<string, string | string[]>,
): Record<string, string | string[]> {
  const cleanServer = stripInternalAnswerMeta(serverAnswers);
  const cleanLocal = stripInternalAnswerMeta(localAnswers);
  return {
    ...cleanServer,
    ...cleanLocal,
  };
}

/** Formats violation event codes into clear Thai labels for teacher logs and student alerts. */
export function formatViolationEventLabel(eventType: ExamViolationEventType): string {
  switch (eventType) {
    case 'tab_switch':
      return 'สลับแท็บ / ซ่อนหน้าต่างสอบ';
    case 'app_background':
      return 'พับแอป / สลับไปแอปอื่น';
    case 'window_blur':
      return 'แบ่งหน้าจอ / เปิดหน้าต่างอื่นทับ';
    case 'page_leave':
      return 'พยายามออกจากหน้าสอบ';
    case 'copy_attempt':
      return 'พยายามคัดลอก / วางข้อความข้อสอบ';
    case 'screenshot_attempt':
      return 'พยายามแคปหน้าจอ / พิมพ์ข้อสอบ';
    case 'devtools_attempt':
      return 'พยายามเปิดเครื่องมือตรวจสอบหน้าเว็บ (DevTools)';
    case 'fullscreen_exit':
      return 'ออกจากโหมดเต็มหน้าจอระหว่างสอบ';
    case 'teacher_unlock':
      return 'ครูเปิดสิทธิ์ให้สอบต่อ';
    case 'teacher_note':
      return 'บันทึกพฤติกรรมจากคุณครู';
    case 'reconnect_resume':
      return 'กลับมาเชื่อมต่อทำข้อสอบต่อ';
  }
}

export interface ShortcutClassification {
  action: 'allow' | 'block_only' | 'violation';
  eventType?: ExamViolationEventType;
  triggerCurtain?: boolean;
  reason?: string;
}

/** Classifies keyboard shortcuts into allowed, block-only, or integrity violation actions. */
export function classifyExamShortcutViolation(input: {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  isEditableTarget?: boolean;
}): ShortcutClassification {
  const key = input.key || '';
  const lower = key.toLowerCase();
  const code = input.code || '';
  const ctrl = Boolean(input.ctrlKey);
  const meta = Boolean(input.metaKey);
  const shift = Boolean(input.shiftKey);
  const alt = Boolean(input.altKey);
  const mod = ctrl || meta;

  if (key === 'PrintScreen' || code === 'PrintScreen') {
    return {
      action: 'violation',
      eventType: 'screenshot_attempt',
      triggerCurtain: true,
      reason: 'ไม่อนุญาตให้แคปหน้าจอข้อสอบ',
    };
  }

  if (
    meta &&
    shift &&
    (['3', '4', '5', '6'].includes(key) ||
      ['Digit3', 'Digit4', 'Digit5', 'Digit6'].includes(code) ||
      lower === 's')
  ) {
    return {
      action: 'violation',
      eventType: 'screenshot_attempt',
      triggerCurtain: true,
      reason: 'ตรวจพบปุ่มลัดแคปหรือบันทึกหน้าจอ',
    };
  }

  if (mod && (lower === 'p' || lower === 's')) {
    return {
      action: 'violation',
      eventType: 'screenshot_attempt',
      triggerCurtain: true,
      reason: 'ไม่อนุญาตให้พิมพ์หรือบันทึกหน้าข้อสอบ',
    };
  }

  if (
    key === 'F12' ||
    (mod && shift && ['i', 'j', 'c'].includes(lower)) ||
    (meta && alt && ['i', 'j', 'c'].includes(lower)) ||
    (mod && lower === 'u')
  ) {
    return {
      action: 'violation',
      eventType: 'devtools_attempt',
      triggerCurtain: true,
      reason: 'ไม่อนุญาตให้เปิดเครื่องมือตรวจสอบหน้าเว็บ',
    };
  }

  if (mod && ['c', 'x', 'v'].includes(lower)) {
    return {
      action: 'violation',
      eventType: 'copy_attempt',
      triggerCurtain: false,
      reason: 'ไม่อนุญาตให้คัดลอกหรือวางข้อความระหว่างสอบ',
    };
  }

  if (mod && lower === 'a') {
    if (!input.isEditableTarget) {
      return {
        action: 'block_only',
        reason: 'ไม่อนุญาตให้คลุมดำเลือกข้อความข้อสอบ',
      };
    }
    return { action: 'allow' };
  }

  return { action: 'allow' };
}

/** Builds a forensic watermark string stamping student identity, PIN, and Bangkok time. */
export function buildExamWatermarkText(params: {
  studentName: string;
  studentCode?: string | null;
  pinCode: string;
  nowDate?: Date;
}): string {
  const name = params.studentName.trim() || 'นักเรียน';
  const code = (params.studentCode || '').trim();
  const pin = params.pinCode.trim();
  const date = params.nowDate ?? new Date();
  let timeStr = '';
  try {
    timeStr = new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    timeStr = date.toTimeString().slice(0, 8);
  }
  const codePart = code ? ` (#${code})` : '';
  return `${name}${codePart} · PIN ${pin} · ${timeStr}`;
}

/** Formats an ISO timestamp concisely in Asia/Bangkok timezone. */
export function formatThaiDateTimeShort(iso?: string | null): string {
  if (!iso) return '-';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '-';
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(parsed));
  } catch {
    return new Date(parsed).toLocaleString();
  }
}

/** Formats remaining milliseconds or seconds into MM:SS or H ชม. M นาที. */
export function formatCountdownDuration(
  msOrSeconds: number,
  unit: 'ms' | 's' = 's',
): string {
  const totalSec = Math.max(
    0,
    Math.floor(unit === 'ms' ? msOrSeconds / 1000 : msOrSeconds),
  );
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days} วัน ${remHours} ชม.`;
  }
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Matches an online exam/quiz session record to the currently opened exam set (supports templateId, assessmentId, and legacy title/subject fallback). */
export function matchesExamSetSession(
  session: {
    assessment_id?: string | null;
    title?: string | null;
    subject_name?: string | null;
    exam_payload?: { examTemplateId?: string | null } | null;
  },
  target: {
    templateId?: string | null;
    assessmentId?: string | null;
    title?: string | null;
    subjectName?: string | null;
  },
): boolean {
  const sessTplId = (session.exam_payload?.examTemplateId || '').trim();
  const targetTplId = (target.templateId || '').trim();
  if (sessTplId && targetTplId) {
    return sessTplId === targetTplId;
  }

  const sessAssessId = (session.assessment_id || '').trim();
  const targetAssessId = (target.assessmentId || '').trim();
  if (sessAssessId && targetAssessId) {
    return sessAssessId === targetAssessId;
  }

  const sessTitle = (session.title || '').trim().toLowerCase();
  const targetTitle = (target.title || '').trim().toLowerCase();
  const sessSubject = (session.subject_name || '').trim().toLowerCase();
  const targetSubject = (target.subjectName || '').trim().toLowerCase();
  if (!sessTitle || !targetTitle) return false;
  if (sessTitle !== targetTitle) return false;
  if (sessSubject && targetSubject) {
    return sessSubject === targetSubject;
  }
  return true;
}

export interface SessionHistorySummaryMetrics {
  totalSessions: number;
  mobileCount: number;
  liveQuizCount: number;
  openCount: number;
  unsyncedSessionsCount: number;
  totalParticipants: number;
  totalSynced: number;
  totalSuspended: number;
  totalWarned: number;
  totalUnlockedStudents: number;
}

/** Aggregates high-level KPI metrics across a list of session summaries. */
export function summarizeSessionHistoryMetrics(
  sessions: Array<{
    mode: string;
    status: string;
    participant_count?: number;
    synced_count?: number;
    unsynced_eligible_count?: number;
    suspended_count?: number;
    warned_count?: number;
    unlocked_count?: number;
  }>,
): SessionHistorySummaryMetrics {
  const metrics: SessionHistorySummaryMetrics = {
    totalSessions: sessions.length,
    mobileCount: 0,
    liveQuizCount: 0,
    openCount: 0,
    unsyncedSessionsCount: 0,
    totalParticipants: 0,
    totalSynced: 0,
    totalSuspended: 0,
    totalWarned: 0,
    totalUnlockedStudents: 0,
  };

  for (const s of sessions) {
    if (s.mode === 'live_quiz') metrics.liveQuizCount += 1;
    else metrics.mobileCount += 1;
    if (s.status !== 'closed') metrics.openCount += 1;
    if ((s.unsynced_eligible_count || 0) > 0) metrics.unsyncedSessionsCount += 1;
    metrics.totalParticipants += s.participant_count || 0;
    metrics.totalSynced += s.synced_count || 0;
    metrics.totalSuspended += s.suspended_count || 0;
    metrics.totalWarned += s.warned_count || 0;
    metrics.totalUnlockedStudents += s.unlocked_count || 0;
  }

  return metrics;
}
