import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.50.0';

type CronJobType = 'tick' | 'early_warning' | 'morning_digest' | 'evening_digest' | 'all';

interface CronPayload {
  job?: CronJobType;
  workspaceId?: string;
}

interface CustomReminderRule {
  enabled: boolean;
  id: string;
  message: string;
  time: string;
  title: string;
  weekdays: number[];
}

interface MessageDesign {
  density: 'compact' | 'standard';
  footerText: string;
  headerPrefix: string;
  showEmoji: boolean;
  showSchoolName: boolean;
}

interface ParsedPreferences {
  calendar: {
    advanceDays: number[];
    enabled: boolean;
    eventTypes: string[];
    fridayPreviewForMonday: boolean;
    includeNotes: boolean;
    includeToday: boolean;
    reminderTime: string;
  };
  classReminder: {
    activeDays: string[];
    detailLevel: 'minimal' | 'standard';
    enabled: boolean;
    includeSubstitute: boolean;
    leadMinutes: number;
    onlyMyTeacherName: boolean;
    scheduleScope: 'my_timetable' | 'selected_rooms';
    skipHolidays: boolean;
  };
  customReminders: CustomReminderRule[];
  eveningDigest: {
    enabled: boolean;
    includeAttendance: boolean;
    includeEarlyWarning: boolean;
    includeSavings: boolean;
    time: string;
  };
  instantAlerts: {
    earlyWarningPush: {
      enabled: boolean;
      includeStudentNames: boolean;
      minSeverity: 'high' | 'medium';
      onlyNewToday: boolean;
    };
  };
  messageDesign: MessageDesign;
  morningDigest: {
    enabled: boolean;
    includeCalendar: boolean;
    includeDuty: boolean;
    includeSchedule: boolean;
    includeTasks: boolean;
    scheduleScope: 'my_timetable' | 'selected_rooms';
    skipHolidays: boolean;
    time: string;
    weekdays: number[];
  };
  reportClassroomIds: string[] | null;
  smartNudge: {
    uncheckedAttendance: {
      enabled: boolean;
      skipHolidays: boolean;
      time: string;
    };
  };
  summaryOnly: boolean;
  telegramEnabled: boolean;
  weeklyLeaderboard: {
    dayOfWeek: number;
    enabled: boolean;
    time: string;
  };
}

interface ScheduleCell {
  classroom?: string;
  subject?: string;
  subjectCode?: string;
  substituteDate?: string;
  substituteTeacherName?: string;
  teacherName?: string;
}

interface SchedulePeriod {
  end: string;
  index: number;
  label: string;
  start: string;
}

interface ScheduleSettingsJson {
  activeDays?: string[];
  cells?: Record<string, ScheduleCell>;
  lunchEnd?: string;
  lunchStart?: string;
  periodCount?: number;
  periodMinutes?: number;
  startTime?: string;
}

interface CalendarRow {
  calendar_date: string;
  day_type: string;
  metadata?: Record<string, unknown> | null;
  title: string;
}

interface GroupedCalendarItem {
  dayType: string;
  durationDays: number;
  endDate: string;
  note?: string;
  startDate: string;
  title: string;
}

interface WorkspaceRuntimeCache {
  attendanceLoaded: boolean;
  behaviorLoaded: boolean;
  behaviorRows: Array<{ behavior_date: string; points: number; student_id: string; tone: string }>;
  calendarLoaded: boolean;
  calendarRows: CalendarRow[];
  classrooms: Array<{ id: string; name: string }>;
  coreLoaded: boolean;
  dutyLoaded: boolean;
  dutyTasks: Array<{ classroom_id: string | null; id: string; name: string }>;
  dutyAssignments: Array<{ duty_task_id: string }>;
  openSignals: Array<{ evaluation_date: string | null; id: string; reason: string; severity: string; signal_type: string; student_id: string | null }>;
  savingsLoaded: boolean;
  savingsRows: Array<{ amount: number; student_id: string; transaction_type: string }>;
  scheduleSettings: ScheduleSettingsJson | null;
  sessionRecords: Array<{ session_id: string; status: string }>;
  sessionsToday: Array<{ classroom_id: string; id: string }>;
  students: Array<{ classroom_id: string | null; first_name: string | null; id: string; last_name: string | null }>;
  workspaceName: string;
}

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret, x-cron-ts, x-cron-sig',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
};

const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'] as const;
const THAI_WEEKDAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'] as const;
const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'] as const;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
    status,
  });
}

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required env: ${name}`);
  return value;
}

function getBangkokClock(now = new Date()) {
  const bkk = new Date(now.getTime() + 7 * 3_600_000);
  const dateStr = bkk.toISOString().slice(0, 10);
  const hours = bkk.getUTCHours();
  const minutes = bkk.getUTCMinutes();
  const utcDay = bkk.getUTCDay();
  const isoWeekday = utcDay === 0 ? 7 : utcDay;
  return {
    dateStr,
    hhmm: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
    isoWeekday,
    minutesOfDay: hours * 60 + minutes,
    thaiDayName: THAI_DAYS[utcDay],
  };
}

function addDaysIso(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta)).toISOString().slice(0, 10);
}

function diffDaysIso(targetDate: string, baseDate: string): number {
  const t = new Date(`${targetDate}T12:00:00Z`).getTime();
  const b = new Date(`${baseDate}T12:00:00Z`).getTime();
  return Math.round((t - b) / 86_400_000);
}

function formatShortThaiDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
  const weekday = THAI_WEEKDAYS_SHORT[dt.getUTCDay()] || '';
  const monthLabel = THAI_MONTHS_SHORT[month - 1] || '';
  const beShort = String((year + 543) % 100).padStart(2, '0');
  return `${weekday} ${day} ${monthLabel} ${beShort}`;
}

function formatThaiDayRange(startDate: string, endDate?: string): string {
  if (!endDate || endDate === startDate) {
    const [, m, d] = startDate.split('-').map(Number);
    return `${d} ${THAI_MONTHS_SHORT[(m || 1) - 1] || ''}`;
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  if (sy === ey && sm === em) {
    return `${sd}–${ed} ${THAI_MONTHS_SHORT[(sm || 1) - 1] || ''}`;
  }
  return `${sd} ${THAI_MONTHS_SHORT[(sm || 1) - 1] || ''}–${ed} ${THAI_MONTHS_SHORT[(em || 1) - 1] || ''}`;
}

function parseTimeToMinutes(timeStr: string, fallback = 0): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '').trim());
  if (!match) return fallback;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallback;
  return h * 60 + m;
}

function toTimeString(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function isTimeSlotDue(nowMinutes: number, targetHhmm: string, windowMinutes = 120): boolean {
  const target = parseTimeToMinutes(targetHhmm, -1);
  if (target < 0) return false;
  return nowMinutes >= target && nowMinutes <= target + windowMinutes;
}

function isClassLeadDue(nowMinutes: number, classStartHhmm: string, leadMinutes: number): boolean {
  const classStart = parseTimeToMinutes(classStartHhmm, -1);
  if (classStart <= 0) return false;
  const triggerAt = Math.max(0, classStart - leadMinutes);
  return nowMinutes >= triggerAt && nowMinutes < classStart;
}

function buildSchedulePeriods(settings: ScheduleSettingsJson): SchedulePeriod[] {
  const periodCount = Math.min(12, Math.max(0, Number(settings.periodCount || 7)));
  const periodMinutes = Math.min(180, Math.max(20, Number(settings.periodMinutes || 60)));
  let cursor = parseTimeToMinutes(settings.startTime || '08:30', 8 * 60 + 30);
  const lunchStartMinutes = parseTimeToMinutes(settings.lunchStart || '11:40', 11 * 60 + 40);
  const lunchEndMinutes = parseTimeToMinutes(settings.lunchEnd || '12:30', 12 * 60 + 30);
  const hasLunchBreak = lunchEndMinutes > lunchStartMinutes;
  const periods: SchedulePeriod[] = [];

  for (let index = 1; index <= periodCount; index += 1) {
    const periodEnd = cursor + periodMinutes;
    if (hasLunchBreak && cursor < lunchEndMinutes && periodEnd > lunchStartMinutes) {
      cursor = lunchEndMinutes;
    }
    const end = cursor + periodMinutes;
    periods.push({
      index,
      label: `คาบ ${index}`,
      start: toTimeString(cursor),
      end: toTimeString(end),
    });
    cursor = end;
  }

  return periods;
}

function parsePreferences(raw: unknown): ParsedPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawMorning = (obj.morningDigest && typeof obj.morningDigest === 'object' ? obj.morningDigest : {}) as Record<string, unknown>;
  const rawEvening = (obj.eveningDigest && typeof obj.eveningDigest === 'object' ? obj.eveningDigest : {}) as Record<string, unknown>;
  const rawCal = (obj.calendar && typeof obj.calendar === 'object' ? obj.calendar : {}) as Record<string, unknown>;
  const rawClass = (obj.classReminder && typeof obj.classReminder === 'object' ? obj.classReminder : {}) as Record<string, unknown>;
  const rawLb = (obj.weeklyLeaderboard && typeof obj.weeklyLeaderboard === 'object' ? obj.weeklyLeaderboard : {}) as Record<string, unknown>;
  const rawDesign = (obj.messageDesign && typeof obj.messageDesign === 'object' ? obj.messageDesign : {}) as Record<string, unknown>;
  const rawInstant = (obj.instantAlerts && typeof obj.instantAlerts === 'object' ? obj.instantAlerts : {}) as Record<string, unknown>;
  const rawEw = (rawInstant.earlyWarningPush && typeof rawInstant.earlyWarningPush === 'object' ? rawInstant.earlyWarningPush : {}) as Record<string, unknown>;
  const rawNudge = (obj.smartNudge && typeof obj.smartNudge === 'object' ? obj.smartNudge : {}) as Record<string, unknown>;
  const rawNudgeAtt = (rawNudge.uncheckedAttendance && typeof rawNudge.uncheckedAttendance === 'object' ? rawNudge.uncheckedAttendance : {}) as Record<string, unknown>;

  const sanitizeTime = (v: unknown, fb: string) =>
    typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? v.trim() : fb;

  const sanitizeWeekdays = (v: unknown, fb: number[]) => {
    if (!Array.isArray(v)) return fb;
    const clean = Array.from(new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))).sort((a, b) => a - b);
    return clean.length > 0 ? clean : fb;
  };

  const advanceDays = Array.isArray(rawCal.advanceDays)
    ? Array.from(new Set(rawCal.advanceDays.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30))).sort((a, b) => a - b)
    : [1];

  const validEventTypes = new Set(['holiday', 'closed', 'exam', 'activity', 'home_visit_deadline']);
  const eventTypes = Array.isArray(rawCal.eventTypes)
    ? Array.from(new Set(rawCal.eventTypes.filter((t): t is string => typeof t === 'string' && validEventTypes.has(t))))
    : ['holiday', 'closed', 'exam', 'activity', 'home_visit_deadline'];

  const leadMinutesRaw = Number(rawClass.leadMinutes);
  const leadMinutes = Number.isFinite(leadMinutesRaw)
    ? Math.min(180, Math.max(5, Math.round(leadMinutesRaw)))
    : 60;

  const activeDays = Array.isArray(rawClass.activeDays) && rawClass.activeDays.length > 0
    ? rawClass.activeDays.filter((d): d is string => typeof d === 'string')
    : ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์'];

  const customReminders = Array.isArray(obj.customReminders)
    ? obj.customReminders
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 15)
        .map((item, idx) => ({
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `rule-${idx + 1}`,
          enabled: item.enabled !== false,
          title: typeof item.title === 'string' ? item.title.trim().slice(0, 80) : '',
          message: typeof item.message === 'string' ? item.message.trim().slice(0, 320) : '',
          time: sanitizeTime(item.time, '08:00'),
          weekdays: Array.isArray(item.weekdays)
            ? Array.from(new Set(item.weekdays.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7)))
            : [1, 2, 3, 4, 5],
        }))
        .filter((item) => item.title.length > 0 && item.weekdays.length > 0)
    : [];

  const lbDow = Number(rawLb.dayOfWeek);

  return {
    telegramEnabled: obj.telegramEnabled === true,
    summaryOnly: obj.summaryOnly !== false,
    reportClassroomIds: Array.isArray(obj.reportClassroomIds)
      ? obj.reportClassroomIds.filter((id): id is string => typeof id === 'string')
      : null,
    morningDigest: {
      enabled: rawMorning.enabled === true,
      time: sanitizeTime(rawMorning.time, '06:30'),
      weekdays: sanitizeWeekdays(rawMorning.weekdays, [1, 2, 3, 4, 5]),
      skipHolidays: rawMorning.skipHolidays !== false,
      scheduleScope: rawMorning.scheduleScope === 'selected_rooms' ? 'selected_rooms' : 'my_timetable',
      includeSchedule: rawMorning.includeSchedule !== false,
      includeCalendar: rawMorning.includeCalendar !== false,
      includeTasks: rawMorning.includeTasks === true,
      includeDuty: rawMorning.includeDuty === true,
    },
    calendar: {
      enabled: rawCal.enabled === true,
      reminderTime: sanitizeTime(rawCal.reminderTime, '17:30'),
      includeToday: rawCal.includeToday === true,
      advanceDays,
      includeNotes: rawCal.includeNotes !== false,
      fridayPreviewForMonday: rawCal.fridayPreviewForMonday !== false,
      eventTypes: eventTypes.length > 0 ? eventTypes : ['holiday', 'closed', 'exam', 'activity', 'home_visit_deadline'],
    },
    classReminder: {
      enabled: rawClass.enabled === true,
      leadMinutes,
      skipHolidays: rawClass.skipHolidays !== false,
      includeSubstitute: rawClass.includeSubstitute !== false,
      onlyMyTeacherName: rawClass.onlyMyTeacherName === true,
      activeDays,
      scheduleScope: rawClass.scheduleScope === 'selected_rooms' ? 'selected_rooms' : 'my_timetable',
      detailLevel: rawClass.detailLevel === 'standard' ? 'standard' : 'minimal',
    },
    instantAlerts: {
      earlyWarningPush: {
        enabled: rawEw.enabled === true,
        minSeverity: rawEw.minSeverity === 'medium' ? 'medium' : 'high',
        onlyNewToday: rawEw.onlyNewToday !== false,
        includeStudentNames: rawEw.includeStudentNames === true,
      },
    },
    smartNudge: {
      uncheckedAttendance: {
        enabled: rawNudgeAtt.enabled === true,
        time: sanitizeTime(rawNudgeAtt.time, '09:30'),
        skipHolidays: rawNudgeAtt.skipHolidays !== false,
      },
    },
    eveningDigest: {
      enabled: rawEvening.enabled === true,
      time: sanitizeTime(rawEvening.time, '16:30'),
      includeAttendance: rawEvening.includeAttendance !== false,
      includeSavings: rawEvening.includeSavings !== false,
      includeEarlyWarning: rawEvening.includeEarlyWarning !== false,
    },
    weeklyLeaderboard: {
      enabled: rawLb.enabled === true,
      dayOfWeek: Number.isInteger(lbDow) && lbDow >= 1 && lbDow <= 7 ? lbDow : 5,
      time: sanitizeTime(rawLb.time, '15:30'),
    },
    messageDesign: {
      density: rawDesign.density === 'standard' ? 'standard' : 'compact',
      headerPrefix: typeof rawDesign.headerPrefix === 'string' ? rawDesign.headerPrefix.trim().slice(0, 60) : '',
      footerText: typeof rawDesign.footerText === 'string' ? rawDesign.footerText.trim().slice(0, 120) : '',
      showSchoolName: rawDesign.showSchoolName !== false,
      showEmoji: rawDesign.showEmoji !== false,
    },
    customReminders,
  };
}

function groupConsecutiveCalendarItems(items: CalendarRow[]): GroupedCalendarItem[] {
  if (!items.length) return [];
  const sorted = [...items].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date) || a.title.localeCompare(b.title));
  const groups: GroupedCalendarItem[] = [];

  for (const item of sorted) {
    const rawNote = typeof item.metadata?.note === 'string'
      ? item.metadata.note.trim()
      : typeof item.metadata?.description === 'string'
        ? item.metadata.description.trim()
        : '';
    const last = groups[groups.length - 1];
    if (
      last
      && last.title.trim().toLowerCase() === item.title.trim().toLowerCase()
      && last.dayType === item.day_type
    ) {
      if (item.calendar_date === last.endDate) continue;
      if (item.calendar_date === addDaysIso(last.endDate, 1)) {
        last.endDate = item.calendar_date;
        last.durationDays += 1;
        if (!last.note && rawNote) last.note = rawNote;
        continue;
      }
    }
    groups.push({
      startDate: item.calendar_date,
      endDate: item.calendar_date,
      durationDays: 1,
      dayType: item.day_type,
      title: item.title.trim(),
      note: rawNote || undefined,
    });
  }
  return groups;
}

function getCalendarTypeLabel(dayType: string): string {
  if (dayType === 'holiday') return 'วันหยุด';
  if (dayType === 'exam') return 'วันสอบ';
  if (dayType === 'activity') return 'กิจกรรม';
  if (dayType === 'makeup') return 'เรียนชดเชย';
  if (dayType === 'closed') return 'ปิดเรียน';
  if (dayType === 'home_visit_deadline') return 'กำหนดส่งเยี่ยมบ้าน';
  return 'กำหนดการ';
}

function icon(design: MessageDesign, emoji: string, fallback = '•'): string {
  return design.showEmoji ? emoji : fallback;
}

function applyHeaderFooter(
  headline: string,
  bodyLines: string[],
  schoolName: string,
  design: MessageDesign,
): string {
  const schoolBadge = design.showSchoolName && schoolName.trim() ? `[${schoolName.trim()}] ` : '';
  const topLine = design.headerPrefix
    ? `${design.headerPrefix}\n${schoolBadge}${headline}`
    : `${schoolBadge}${headline}`;
  const cleanLines = bodyLines.filter((line) => line.trim().length > 0);
  if (design.footerText) cleanLines.push(design.footerText);
  return [topLine, ...cleanLines].join('\n');
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function decryptTelegramSecret(value: string): Promise<string> {
  const keyText = Deno.env.get('TELEGRAM_CONNECTION_ENCRYPTION_KEY');
  if (!keyText) throw new Error('Telegram account encryption is not configured');
  const keyBytes = fromBase64(keyText);
  if (keyBytes.byteLength !== 32) throw new Error('Telegram account encryption key is invalid');
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  const [ivText, encryptedText] = value.split('.');
  if (!ivText || !encryptedText) throw new Error('Encrypted Telegram credential is malformed');
  const clear = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(ivText) },
    key,
    fromBase64(encryptedText),
  );
  return new TextDecoder().decode(clear);
}

async function getWorkspaceCache(
  serviceClient: ReturnType<typeof createClient>,
  caches: Map<string, WorkspaceRuntimeCache>,
  workspaceId: string,
): Promise<WorkspaceRuntimeCache> {
  const existing = caches.get(workspaceId);
  if (existing?.coreLoaded) return existing;

  const [{ data: wsRow }, { data: roomRows }, { data: studentRows }, { data: signalRows }, { data: schedRow }] =
    await Promise.all([
      serviceClient.from('workspaces').select('name').eq('id', workspaceId).maybeSingle(),
      serviceClient.from('classrooms').select('id,name').eq('workspace_id', workspaceId).eq('status', 'active').order('name'),
      serviceClient.from('students').select('id,classroom_id,first_name,last_name').eq('workspace_id', workspaceId).eq('status', 'active'),
      serviceClient.from('early_warning_signals').select('id,severity,student_id,evaluation_date,signal_type,reason').eq('workspace_id', workspaceId).eq('status', 'open'),
      serviceClient.from('workspace_schedule_settings').select('settings').eq('workspace_id', workspaceId).maybeSingle(),
    ]);

  const cache: WorkspaceRuntimeCache = {
    workspaceName: String(wsRow?.name || 'ClassCare 360'),
    classrooms: (roomRows || []) as Array<{ id: string; name: string }>,
    students: (studentRows || []) as Array<{ classroom_id: string | null; first_name: string | null; id: string; last_name: string | null }>,
    openSignals: (signalRows || []) as Array<{ evaluation_date: string | null; id: string; reason: string; severity: string; signal_type: string; student_id: string | null }>,
    scheduleSettings: schedRow?.settings && typeof schedRow.settings === 'object' ? (schedRow.settings as ScheduleSettingsJson) : null,
    coreLoaded: true,
    calendarLoaded: false,
    calendarRows: [],
    attendanceLoaded: false,
    sessionsToday: [],
    sessionRecords: [],
    savingsLoaded: false,
    savingsRows: [],
    dutyLoaded: false,
    dutyTasks: [],
    dutyAssignments: [],
    behaviorLoaded: false,
    behaviorRows: [],
  };
  caches.set(workspaceId, cache);
  return cache;
}

async function ensureCalendarLoaded(
  serviceClient: ReturnType<typeof createClient>,
  cache: WorkspaceRuntimeCache,
  workspaceId: string,
  dateStr: string,
) {
  if (cache.calendarLoaded) return;
  cache.calendarLoaded = true;
  const endDate = addDaysIso(dateStr, 15);
  const [{ data }, { data: hvRule }] = await Promise.all([
    serviceClient
      .from('school_calendar_days')
      .select('calendar_date,title,day_type,metadata')
      .eq('workspace_id', workspaceId)
      .gte('calendar_date', dateStr)
      .lte('calendar_date', endDate)
      .order('calendar_date', { ascending: true }),
    serviceClient
      .from('automation_rules')
      .select('config')
      .eq('workspace_id', workspaceId)
      .eq('trigger_type', 'home_visit_incomplete')
      .eq('is_active', true)
      .maybeSingle(),
  ]);
  const rows = ((data || []) as CalendarRow[]).slice();
  const hvDeadline = typeof (hvRule?.config as Record<string, unknown> | null)?.deadline === 'string'
    ? String((hvRule?.config as Record<string, unknown>).deadline).trim()
    : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(hvDeadline) && hvDeadline >= dateStr && hvDeadline <= endDate) {
    rows.push({
      calendar_date: hvDeadline,
      day_type: 'home_visit_deadline',
      title: 'ครบกำหนดส่งแบบเยี่ยมบ้าน',
      metadata: null,
    });
  }
  cache.calendarRows = rows;
}

async function ensureAttendanceLoaded(
  serviceClient: ReturnType<typeof createClient>,
  cache: WorkspaceRuntimeCache,
  workspaceId: string,
  dateStr: string,
) {
  if (cache.attendanceLoaded) return;
  cache.attendanceLoaded = true;
  const { data: sess } = await serviceClient
    .from('attendance_sessions')
    .select('id,classroom_id')
    .eq('workspace_id', workspaceId)
    .eq('attendance_date', dateStr)
    .neq('status', 'archived');
  cache.sessionsToday = (sess || []) as Array<{ classroom_id: string; id: string }>;
  if (cache.sessionsToday.length > 0) {
    const { data: recs } = await serviceClient
      .from('attendance_records')
      .select('session_id,status')
      .eq('workspace_id', workspaceId)
      .in('session_id', cache.sessionsToday.map((s) => s.id));
    cache.sessionRecords = (recs || []) as Array<{ session_id: string; status: string }>;
  }
}

async function ensureSavingsLoaded(
  serviceClient: ReturnType<typeof createClient>,
  cache: WorkspaceRuntimeCache,
  workspaceId: string,
  dateStr: string,
) {
  if (cache.savingsLoaded) return;
  cache.savingsLoaded = true;
  try {
    const { data } = await serviceClient
      .from('savings_transactions')
      .select('student_id,transaction_type,amount')
      .eq('workspace_id', workspaceId)
      .eq('transaction_date', dateStr);
    cache.savingsRows = (data || []) as Array<{ amount: number; student_id: string; transaction_type: string }>;
  } catch {
    cache.savingsRows = [];
  }
}

async function ensureDutyLoaded(
  serviceClient: ReturnType<typeof createClient>,
  cache: WorkspaceRuntimeCache,
  workspaceId: string,
  dateStr: string,
) {
  if (cache.dutyLoaded) return;
  cache.dutyLoaded = true;
  try {
    const [{ data: tasks }, { data: assignments }] = await Promise.all([
      serviceClient.from('duty_tasks').select('id,name,classroom_id').eq('workspace_id', workspaceId),
      serviceClient.from('duty_assignments').select('duty_task_id').eq('workspace_id', workspaceId).eq('duty_date', dateStr),
    ]);
    cache.dutyTasks = ((tasks || []) as Array<{ classroom_id: string | null; id: string; name: string | null }>).map((t) => ({
      id: String(t.id),
      name: String(t.name || 'เวร'),
      classroom_id: t.classroom_id ? String(t.classroom_id) : null,
    }));
    cache.dutyAssignments = ((assignments || []) as Array<{ duty_task_id: string }>).map((a) => ({
      duty_task_id: String(a.duty_task_id),
    }));
  } catch {
    cache.dutyTasks = [];
    cache.dutyAssignments = [];
  }
}

async function ensureBehaviorLoaded(
  serviceClient: ReturnType<typeof createClient>,
  cache: WorkspaceRuntimeCache,
  workspaceId: string,
  dateStr: string,
  isoWeekday: number,
) {
  if (cache.behaviorLoaded) return;
  cache.behaviorLoaded = true;
  try {
    const mondayStr = addDaysIso(dateStr, -(isoWeekday - 1));
    const { data } = await serviceClient
      .from('behavior_records')
      .select('student_id,points,tone,behavior_date')
      .eq('workspace_id', workspaceId)
      .gte('behavior_date', mondayStr)
      .lte('behavior_date', dateStr);
    cache.behaviorRows = (data || []) as Array<{ behavior_date: string; points: number; student_id: string; tone: string }>;
  } catch {
    cache.behaviorRows = [];
  }
}

async function dispatchWithLog(
  serviceClient: ReturnType<typeof createClient>,
  params: {
    botToken: string;
    chatId: string;
    deliveryKey: string;
    deliveryKind: string;
    profileId: string;
    text: string;
    workspaceId: string;
  },
): Promise<'sent' | 'skipped' | 'failed'> {
  const { botToken, chatId, deliveryKey, deliveryKind, profileId, text, workspaceId } = params;
  const summaryPreview = text.split('\n').slice(0, 2).join(' · ').slice(0, 160);
  const { error: markerError } = await serviceClient.from('teacher_notification_delivery_log').insert({
    workspace_id: workspaceId,
    profile_id: profileId,
    delivery_key: deliveryKey,
    delivery_kind: deliveryKind,
    summary_preview: summaryPreview,
  });

  if (markerError?.code === '23505') return 'skipped';
  if (markerError) return 'failed';

  const nowIso = new Date().toISOString();
  try {
    const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        disable_web_page_preview: true,
        text: text.slice(0, 4000),
      }),
    });
    const tgJson = (await tgRes.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
    };

    if (!tgRes.ok || tgJson.ok !== true) {
      await serviceClient
        .from('teacher_notification_delivery_log')
        .update({
          status: 'failed',
          error_message: tgJson.description || `Telegram HTTP ${tgRes.status}`,
          completed_at: nowIso,
        })
        .eq('workspace_id', workspaceId)
        .eq('profile_id', profileId)
        .eq('delivery_key', deliveryKey);
      return 'failed';
    }

    await serviceClient
      .from('teacher_notification_delivery_log')
      .update({
        status: 'sent',
        provider_message_id: tgJson.result?.message_id ? String(tgJson.result.message_id) : null,
        completed_at: nowIso,
      })
      .eq('workspace_id', workspaceId)
      .eq('profile_id', profileId)
      .eq('delivery_key', deliveryKey);
    return 'sent';
  } catch (err) {
    await serviceClient
      .from('teacher_notification_delivery_log')
      .update({
        status: 'failed',
        error_message: err instanceof Error ? err.message : 'Telegram dispatch error',
        completed_at: new Date().toISOString(),
      })
      .eq('workspace_id', workspaceId)
      .eq('profile_id', profileId)
      .eq('delivery_key', deliveryKey);
    return 'failed';
  }
}

async function verifyCronHmac(tsHeader: string | null, sigHeader: string | null): Promise<boolean> {
  const keyText = Deno.env.get('TELEGRAM_CONNECTION_ENCRYPTION_KEY')?.trim();
  if (!keyText || !tsHeader || !sigHeader) return false;
  const ts = Number(tsHeader.trim());
  if (!Number.isFinite(ts)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > 300) return false;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(keyText),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(`cc360-automation-cron:${Math.trunc(ts)}`));
  const expected = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const provided = sigHeader.trim().toLowerCase();
  if (expected.length !== provided.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = requireEnv('SUPABASE_URL');
    const supabaseAnonKey = requireEnv('SUPABASE_ANON_KEY');
    const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
    const cronSecret = Deno.env.get('CRON_SECRET')?.trim();

    const headerSecret = request.headers.get('x-cron-secret')?.trim();
    const authHeader = request.headers.get('Authorization')?.trim() || '';
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const hasHmacAuth = await verifyCronHmac(request.headers.get('x-cron-ts'), request.headers.get('x-cron-sig'));
    const isCronAuthorized = Boolean(
      hasHmacAuth
      || (cronSecret && ((headerSecret && headerSecret === cronSecret) || (bearerToken && bearerToken === cronSecret))),
    );

    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    if (!isCronAuthorized) {
      if (!authHeader) {
        return jsonResponse({ error: 'Missing Authorization or x-cron-secret header' }, 401);
      }

      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false },
        global: { headers: { Authorization: authHeader } },
      });

      const {
        data: { user },
        error: userError,
      } = await userClient.auth.getUser();

      if (userError || !user) {
        return jsonResponse({ error: 'Invalid user token' }, 401);
      }

      const { data: superadmin } = await serviceClient
        .from('superadmin_profiles')
        .select('profile_id,is_active')
        .eq('profile_id', user.id)
        .eq('is_active', true)
        .maybeSingle();

      if (!superadmin) {
        return jsonResponse({ error: 'Superadmin role or valid x-cron-secret required' }, 403);
      }
    }

    const payload = (await request.json().catch(() => ({}))) as CronPayload;
    const job: CronJobType = payload.job || 'all';
    const targetWorkspaceId = payload.workspaceId?.trim();
    const clock = getBangkokClock();

    const summary = {
      ok: true,
      bangkokDate: clock.dateStr,
      bangkokTime: clock.hhmm,
      job,
      evaluatedWorkspaces: 0,
      digestsSent: 0,
      digestsSkipped: 0,
      digestsFailed: 0,
      byKind: {} as Record<string, { sent: number; skipped: number; failed: number }>,
    };

    const bumpKind = (kind: string, outcome: 'sent' | 'skipped' | 'failed') => {
      if (!summary.byKind[kind]) summary.byKind[kind] = { sent: 0, skipped: 0, failed: 0 };
      summary.byKind[kind][outcome] += 1;
      if (outcome === 'sent') summary.digestsSent += 1;
      else if (outcome === 'skipped') summary.digestsSkipped += 1;
      else summary.digestsFailed += 1;
    };

    // 1. Evaluate early warning signals across workspaces with active rules
    if (job === 'early_warning' || job === 'all') {
      let rulesQuery = serviceClient
        .from('automation_rules')
        .select('workspace_id')
        .eq('is_active', true);

      if (targetWorkspaceId) {
        rulesQuery = rulesQuery.eq('workspace_id', targetWorkspaceId);
      }

      const { data: activeRuleRows, error: rulesError } = await rulesQuery;
      if (rulesError) throw rulesError;

      const workspaceIds = Array.from(
        new Set(((activeRuleRows || []) as Array<{ workspace_id: string }>).map((r) => r.workspace_id)),
      );

      for (const wsId of workspaceIds) {
        const { error: evalError } = await serviceClient.rpc('evaluate_early_warning_signals', {
          target_workspace_id: wsId,
        });
        if (!evalError) {
          summary.evaluatedWorkspaces += 1;
        }
      }
    }

    // 2. Dispatch scheduled Telegram notifications
    const shouldProcessTelegram =
      job === 'tick' || job === 'morning_digest' || job === 'evening_digest' || job === 'early_warning' || job === 'all';

    if (shouldProcessTelegram && Deno.env.get('TELEGRAM_CONNECTION_ENCRYPTION_KEY')) {
      let prefQuery = serviceClient
        .from('teacher_notification_preferences')
        .select('workspace_id,profile_id,preferences');
      let connQuery = serviceClient
        .from('teacher_telegram_connections')
        .select('workspace_id,profile_id,encrypted_bot_token,encrypted_chat_id')
        .eq('status', 'connected');
      let logQuery = serviceClient
        .from('teacher_notification_delivery_log')
        .select('workspace_id,profile_id,delivery_key')
        .gte('created_at', `${addDaysIso(clock.dateStr, -1)}T00:00:00Z`);
      let schedQuery = serviceClient
        .from('teacher_schedule_settings')
        .select('workspace_id,profile_id,settings');

      if (targetWorkspaceId) {
        prefQuery = prefQuery.eq('workspace_id', targetWorkspaceId);
        connQuery = connQuery.eq('workspace_id', targetWorkspaceId);
        logQuery = logQuery.eq('workspace_id', targetWorkspaceId);
        schedQuery = schedQuery.eq('workspace_id', targetWorkspaceId);
      }

      const [
        { data: prefRows, error: prefError },
        { data: connRows, error: connError },
        { data: logRows },
        schedRes,
      ] = await Promise.all([
        prefQuery,
        connQuery,
        logQuery,
        schedQuery,
      ]);
      if (prefError) throw prefError;
      if (connError) throw connError;

      const teacherScheduleMap = new Map<string, ScheduleSettingsJson>();
      if (!schedRes.error && Array.isArray(schedRes.data)) {
        for (const sRow of schedRes.data as Array<{ profile_id: string; settings: unknown; workspace_id: string }>) {
          if (sRow.settings && typeof sRow.settings === 'object') {
            teacherScheduleMap.set(`${sRow.workspace_id}:${sRow.profile_id}`, sRow.settings as ScheduleSettingsJson);
          }
        }
      }

      const deliveredKeys = new Set<string>();
      for (const item of (logRows || []) as Array<{
        delivery_key: string;
        profile_id: string;
        workspace_id: string;
      }>) {
        deliveredKeys.add(`${item.workspace_id}:${item.profile_id}:${item.delivery_key}`);
      }

      const connMap = new Map<string, { encrypted_bot_token: string; encrypted_chat_id: string }>();
      for (const conn of (connRows || []) as Array<{
        encrypted_bot_token: string | null;
        encrypted_chat_id: string | null;
        profile_id: string;
        workspace_id: string;
      }>) {
        if (conn.encrypted_bot_token && conn.encrypted_chat_id) {
          connMap.set(`${conn.workspace_id}:${conn.profile_id}`, {
            encrypted_bot_token: conn.encrypted_bot_token,
            encrypted_chat_id: conn.encrypted_chat_id,
          });
        }
      }

      const workspaceCaches = new Map<string, WorkspaceRuntimeCache>();
      const profileNameCache = new Map<string, string>();
      const decryptedCredCache = new Map<string, { botToken: string; chatId: string }>();

      for (const row of (prefRows || []) as Array<{
        profile_id: string;
        preferences: unknown;
        workspace_id: string;
      }>) {
        const prefs = parsePreferences(row.preferences);
        if (!prefs.telegramEnabled) continue;

        const connKey = `${row.workspace_id}:${row.profile_id}`;
        const conn = connMap.get(connKey);
        if (!conn) continue;

        const design = prefs.messageDesign;
        const selectedRooms = prefs.reportClassroomIds;
        const hasDelivered = (deliveryKey: string) =>
          deliveredKeys.has(`${row.workspace_id}:${row.profile_id}:${deliveryKey}`);

        // Determine which tasks are due and not yet logged BEFORE fetching optional tables or decrypting credentials
        const dueMorning =
          prefs.morningDigest.enabled
          && !hasDelivered(`morning_digest:${clock.dateStr}`)
          && (job === 'morning_digest' || job === 'all' || (
            job === 'tick'
            && prefs.morningDigest.weekdays.includes(clock.isoWeekday)
            && isTimeSlotDue(clock.minutesOfDay, prefs.morningDigest.time)
          ));
        const dueEvening =
          prefs.eveningDigest.enabled
          && !hasDelivered(`evening_digest:${clock.dateStr}`)
          && (job === 'evening_digest' || job === 'all' || (job === 'tick' && isTimeSlotDue(clock.minutesOfDay, prefs.eveningDigest.time)));
        const dueCalendar =
          prefs.calendar.enabled
          && !hasDelivered(`calendar_reminder:${clock.dateStr}`)
          && (job === 'tick' || job === 'all')
          && isTimeSlotDue(clock.minutesOfDay, prefs.calendar.reminderTime);
        const dueClass =
          prefs.classReminder.enabled
          && (job === 'tick' || job === 'all')
          && prefs.classReminder.activeDays.includes(clock.thaiDayName);
        const dueEarlyWarningPush =
          prefs.instantAlerts.earlyWarningPush.enabled
          && !hasDelivered(`early_warning_push:${clock.dateStr}`)
          && (job === 'early_warning' || job === 'tick' || job === 'all');
        const dueNudgeAttendance =
          prefs.smartNudge.uncheckedAttendance.enabled
          && !hasDelivered(`nudge_attendance:${clock.dateStr}`)
          && clock.isoWeekday <= 5
          && (job === 'tick' || job === 'all')
          && isTimeSlotDue(clock.minutesOfDay, prefs.smartNudge.uncheckedAttendance.time);
        const dueLeaderboard =
          prefs.weeklyLeaderboard.enabled
          && !hasDelivered(`weekly_leaderboard:${clock.dateStr}`)
          && (job === 'tick' || job === 'all')
          && clock.isoWeekday === prefs.weeklyLeaderboard.dayOfWeek
          && isTimeSlotDue(clock.minutesOfDay, prefs.weeklyLeaderboard.time);
        const dueCustomRules =
          job === 'tick' || job === 'all'
            ? prefs.customReminders.filter(
                (rule) =>
                  rule.enabled
                  && !hasDelivered(`custom_reminder:${rule.id}:${clock.dateStr}`)
                  && rule.weekdays.includes(clock.isoWeekday)
                  && isTimeSlotDue(clock.minutesOfDay, rule.time),
              )
            : [];

        if (
          !dueMorning
          && !dueEvening
          && !dueCalendar
          && !dueClass
          && !dueEarlyWarningPush
          && !dueNudgeAttendance
          && !dueLeaderboard
          && dueCustomRules.length === 0
        ) {
          continue;
        }

        const ws = await getWorkspaceCache(serviceClient, workspaceCaches, row.workspace_id);
        const teacherSchedule = teacherScheduleMap.get(connKey) || ws.scheduleSettings;
        const allowedRoomNames = new Set(
          (selectedRooms === null
            ? ws.classrooms
            : ws.classrooms.filter((r) => selectedRooms.includes(r.id))
          ).map((r) => r.name),
        );
        const matchesRoom = (classroomLabel?: string) => {
          if (selectedRooms === null) return true;
          if (selectedRooms.length === 0) return false;
          if (!classroomLabel) return true;
          return Array.from(allowedRoomNames).some(
            (name) => name === classroomLabel || name.split('/')[0] === classroomLabel,
          );
        };

        const getCreds = async () => {
          const cached = decryptedCredCache.get(connKey);
          if (cached) return cached;
          const botToken = await decryptTelegramSecret(conn.encrypted_bot_token);
          const chatId = await decryptTelegramSecret(conn.encrypted_chat_id);
          const creds = { botToken, chatId };
          decryptedCredCache.set(connKey, creds);
          return creds;
        };

        const sendItem = async (deliveryKind: string, deliveryKey: string, text: string) => {
          try {
            const { botToken, chatId } = await getCreds();
            const outcome = await dispatchWithLog(serviceClient, {
              botToken,
              chatId,
              deliveryKey,
              deliveryKind,
              profileId: row.profile_id,
              text,
              workspaceId: row.workspace_id,
            });
            bumpKind(deliveryKind, outcome);
          } catch {
            bumpKind(deliveryKind, 'failed');
          }
        };

        const filteredStudents =
          selectedRooms === null
            ? ws.students
            : ws.students.filter((s) => s.classroom_id && selectedRooms.includes(String(s.classroom_id)));
        const filteredStudentIds = new Set(filteredStudents.map((s) => s.id));
        const filteredSignals =
          selectedRooms === null
            ? ws.openSignals
            : ws.openSignals.filter((s) => !s.student_id || filteredStudentIds.has(s.student_id));
        const highSignals = filteredSignals.filter((s) => s.severity === 'high' || s.severity === 'critical').length;

        // A. Class Schedule Lead-Time Reminders (uses personal timetable; respects scheduleScope)
        if (dueClass && teacherSchedule) {
          const sched = teacherSchedule;
          const schedActiveDays = Array.isArray(sched.activeDays) ? sched.activeDays : [];
          if (schedActiveDays.includes(clock.thaiDayName)) {
            await ensureCalendarLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
            const isHolidayToday =
              prefs.classReminder.skipHolidays
              && ws.calendarRows.some(
                (item) =>
                  item.calendar_date === clock.dateStr
                  && (item.day_type === 'holiday' || item.day_type === 'closed'),
              );

            if (!isHolidayToday) {
              let teacherNameLower = '';
              if (prefs.classReminder.onlyMyTeacherName) {
                if (!profileNameCache.has(row.profile_id)) {
                  const { data: prof } = await serviceClient
                    .from('profiles')
                    .select('display_name')
                    .eq('id', row.profile_id)
                    .maybeSingle();
                  profileNameCache.set(row.profile_id, String(prof?.display_name || '').trim().toLowerCase());
                }
                teacherNameLower = profileNameCache.get(row.profile_id) || '';
              }

              const periods = buildSchedulePeriods(sched);
              for (const period of periods) {
                const cell = sched.cells?.[`${clock.thaiDayName}-${period.index}`];
                if (!cell?.subject?.trim()) continue;
                if (prefs.classReminder.scheduleScope === 'selected_rooms' && !matchesRoom(cell.classroom)) continue;
                if (prefs.classReminder.onlyMyTeacherName && teacherNameLower) {
                  const cellTeacher = (cell.teacherName || '').trim().toLowerCase();
                  if (cellTeacher && !cellTeacher.includes(teacherNameLower) && !teacherNameLower.includes(cellTeacher)) {
                    continue;
                  }
                }
                if (!isClassLeadDue(clock.minutesOfDay, period.start, prefs.classReminder.leadMinutes)) {
                  continue;
                }
                const classDeliveryKey = `class_reminder:${clock.dateStr}:p${period.index}`;
                if (hasDelivered(classDeliveryKey)) {
                  continue;
                }

                const remainingMinutes = Math.max(1, parseTimeToMinutes(period.start) - clock.minutesOfDay);
                const head = `${icon(design, '⏰', '[เตือน]')} อีก ${remainingMinutes} นาทีมีสอน · ${period.label} (${period.start}–${period.end})`;
                const subjectText =
                  prefs.classReminder.detailLevel === 'standard' && cell.subjectCode
                    ? `${cell.subject} (${cell.subjectCode})`
                    : cell.subject;
                const lines = prefs.classReminder.detailLevel === 'minimal'
                  ? [
                      `${icon(design, '📘')} ${subjectText} · ${icon(design, '🏫')} ห้อง ${cell.classroom || 'ไม่ระบุห้อง'}`,
                    ]
                  : [
                      `${icon(design, '📘')} วิชา: ${subjectText}`,
                      `${icon(design, '🏫')} ห้อง: ${cell.classroom || 'ไม่ระบุห้อง'}`,
                    ];
                const subDateOk = !cell.substituteDate || cell.substituteDate === clock.dateStr;
                if (prefs.classReminder.includeSubstitute && cell.substituteTeacherName?.trim() && subDateOk) {
                  lines.push(`${icon(design, '🔁')} สอนแทน: ${cell.substituteTeacherName.trim()}`);
                }
                if (prefs.classReminder.detailLevel === 'standard' || design.density === 'standard') {
                  lines.push(`${icon(design, '📅')} ${formatShortThaiDate(clock.dateStr)}`);
                }
                const text = applyHeaderFooter(head, lines, ws.workspaceName, design);
                await sendItem('class_reminder', `class_reminder:${clock.dateStr}:p${period.index}`, text);
              }
            }
          }
        }

        // B. School Calendar & Important Events Advance Alerts
        if (dueCalendar) {
          await ensureCalendarLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
          const allowedTypes = new Set(prefs.calendar.eventTypes);
          const filteredCalRows = ws.calendarRows.filter((item) => (
            allowedTypes.has(item.day_type)
            || (!['holiday', 'closed', 'exam', 'activity', 'home_visit_deadline'].includes(item.day_type) && allowedTypes.has('activity'))
          ));
          const grouped = groupConsecutiveCalendarItems(filteredCalRows);
          const todayGroups = prefs.calendar.includeToday
            ? grouped.filter((item) => clock.dateStr >= item.startDate && clock.dateStr <= item.endDate)
            : [];
          const isFriday = clock.isoWeekday === 5;
          const advSet = new Set(prefs.calendar.advanceDays);
          const upcomingGroups = grouped
            .map((item) => ({ item, diff: diffDaysIso(item.startDate, clock.dateStr) }))
            .filter(({ diff }) => diff > 0 && (advSet.has(diff) || (prefs.calendar.fridayPreviewForMonday && isFriday && diff === 3)))
            .sort((a, b) => a.diff - b.diff);

          if (todayGroups.length > 0 || upcomingGroups.length > 0) {
            const lines: string[] = [];
            for (const ev of todayGroups) {
              const tag = getCalendarTypeLabel(ev.dayType);
              const spanText = ev.durationDays > 1 ? ` (${formatThaiDayRange(ev.startDate, ev.endDate)})` : '';
              const noteText = prefs.calendar.includeNotes && ev.note ? ` — ${ev.note}` : '';
              lines.push(`• วันนี้: ${ev.title}${spanText} [${tag}]${noteText}`);
            }
            for (const { item: ev, diff } of upcomingGroups) {
              const when = diff === 1 ? 'พรุ่งนี้' : isFriday && diff === 3 && !advSet.has(3) ? 'วันจันทร์นี้' : `อีก ${diff} วัน`;
              const tag = getCalendarTypeLabel(ev.dayType);
              const noteText = prefs.calendar.includeNotes && ev.note ? ` — ${ev.note}` : '';
              lines.push(`• ${when} (${formatThaiDayRange(ev.startDate, ev.endDate)}): ${ev.title} [${tag}]${noteText}`);
            }
            const head = `${icon(design, '🗓️', '[งานสำคัญ]')} เตรียมพร้อมล่วงหน้า (${formatShortThaiDate(clock.dateStr)})`;
            const text = applyHeaderFooter(head, lines, ws.workspaceName, design);
            await sendItem('calendar_reminder', `calendar_reminder:${clock.dateStr}`, text);
          }
        }

        // C. Morning Digest
        if (dueMorning) {
          let skipMorningHoliday = false;
          if (prefs.morningDigest.skipHolidays) {
            await ensureCalendarLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
            skipMorningHoliday = ws.calendarRows.some(
              (item) => item.calendar_date === clock.dateStr && (item.day_type === 'holiday' || item.day_type === 'closed'),
            );
          }

          if (!skipMorningHoliday) {
            const lines: string[] = [];
            if (prefs.morningDigest.includeCalendar) {
              await ensureCalendarLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
              const grouped = groupConsecutiveCalendarItems(ws.calendarRows);
              const todayEvs = grouped.filter((g) => clock.dateStr >= g.startDate && clock.dateStr <= g.endDate);
              const soonEvs = grouped.filter((g) => {
                const d = diffDaysIso(g.startDate, clock.dateStr);
                return d > 0 && d <= 3;
              });
              lines.push(`${icon(design, '📅')} ปฏิทินวันนี้: ${todayEvs.length ? todayEvs.map((e) => e.title).join(', ') : 'เรียนตามปกติ'}`);
              if (soonEvs.length > 0) {
                const next = soonEvs[0];
                const d = diffDaysIso(next.startDate, clock.dateStr);
                lines.push(`${icon(design, '🗓️')} ใกล้ถึง: ${next.title} (${d === 1 ? 'พรุ่งนี้' : `อีก ${d} วัน`})`);
              }
            }

            if (prefs.morningDigest.includeSchedule) {
              const sched = teacherSchedule;
              const lessonsToday: Array<{ classroom?: string; start: string; subject: string }> = [];
              if (sched && Array.isArray(sched.activeDays) && sched.activeDays.includes(clock.thaiDayName)) {
                for (const period of buildSchedulePeriods(sched)) {
                  const cell = sched.cells?.[`${clock.thaiDayName}-${period.index}`];
                  if (!cell?.subject?.trim()) continue;
                  if (prefs.morningDigest.scheduleScope === 'selected_rooms' && !matchesRoom(cell.classroom)) continue;
                  lessonsToday.push({ start: period.start, subject: cell.subject.trim(), classroom: cell.classroom });
                }
              }
              if (lessonsToday.length > 0) {
                lines.push(`${icon(design, '📚')} คาบสอนวันนี้ (${lessonsToday.length} คาบ):`);
                const maxLines = design.density === 'compact' ? 6 : 12;
                lessonsToday.slice(0, maxLines).forEach((l) => {
                  lines.push(`  · ${l.start} ${l.subject} (${l.classroom || '-'})`);
                });
                if (lessonsToday.length > maxLines) {
                  lines.push(`  · และอีก ${lessonsToday.length - maxLines} คาบ`);
                }
              } else {
                lines.push(`${icon(design, '📚')} คาบสอนวันนี้: ไม่มีคาบสอน`);
              }
            }

            if (prefs.morningDigest.includeTasks) {
              lines.push(
                `${icon(design, '⚠️')} เด็กเสี่ยง 360°: ${filteredSignals.length} รายการ${highSignals > 0 ? ` (เร่งด่วน ${highSignals})` : ''}`,
              );
            }

            if (prefs.morningDigest.includeDuty) {
              await ensureDutyLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
              const allowedTaskById = new Map<string, string>();
              for (const task of ws.dutyTasks) {
                if (selectedRooms !== null && (!task.classroom_id || !selectedRooms.includes(task.classroom_id))) {
                  continue;
                }
                allowedTaskById.set(task.id, task.name);
              }
              const dutyCounts = new Map<string, number>();
              for (const item of ws.dutyAssignments) {
                const taskName = allowedTaskById.get(item.duty_task_id);
                if (!taskName) continue;
                dutyCounts.set(taskName, (dutyCounts.get(taskName) || 0) + 1);
              }
              const dutySummaryLines = Array.from(dutyCounts.entries())
                .slice(0, 4)
                .map(([name, count]) => `${name} (${count} คน)`);
              if (dutySummaryLines.length > 0) {
                lines.push(`${icon(design, '🧹')} เวรวันนี้: ${dutySummaryLines.join(' · ')}`);
              }
            }

            if (lines.length === 0) {
              lines.push(`นักเรียนในความดูแล: ${filteredStudents.length} คน`);
            }

            const head = `${icon(design, '☀️', '[เช้า]')} สรุปเช้า · ${formatShortThaiDate(clock.dateStr)}`;
            const text = applyHeaderFooter(head, lines, ws.workspaceName, design);
            await sendItem('morning_digest', `morning_digest:${clock.dateStr}`, text);
          }
        }

        // D. Evening Digest
        if (dueEvening) {
          const lines: string[] = [];
          if (prefs.eveningDigest.includeAttendance) {
            await ensureAttendanceLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
            const relevantSessions =
              selectedRooms === null
                ? ws.sessionsToday
                : ws.sessionsToday.filter((s) => selectedRooms.includes(String(s.classroom_id)));
            const sessionIdSet = new Set(relevantSessions.map((s) => s.id));
            let absentToday = 0;
            let lateToday = 0;
            for (const rec of ws.sessionRecords) {
              if (!sessionIdSet.has(rec.session_id)) continue;
              if (rec.status === 'absent') absentToday += 1;
              if (rec.status === 'late') lateToday += 1;
            }
            lines.push(`${icon(design, '✅')} เช็กชื่อ: ${relevantSessions.length} รอบ · ขาด ${absentToday} · สาย ${lateToday}`);
          }

          if (prefs.eveningDigest.includeSavings) {
            await ensureSavingsLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
            const deposits = ws.savingsRows.filter(
              (r) => r.transaction_type === 'deposit' && (selectedRooms === null || filteredStudentIds.has(r.student_id)),
            );
            const depositTotal = deposits.reduce((sum, r) => sum + Number(r.amount || 0), 0);
            const saverCount = new Set(deposits.map((r) => r.student_id)).size;
            const moneyText = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(depositTotal);
            lines.push(`${icon(design, '💰')} เงินออมวันนี้: ฝาก ${moneyText} บ. (${saverCount} คน)`);
          }

          if (prefs.eveningDigest.includeEarlyWarning) {
            lines.push(
              `${icon(design, '🛡️')} สัญญาณค้างดูแล: ${filteredSignals.length} รายการ${highSignals > 0 ? ` (เร่งด่วน ${highSignals})` : ''}`,
            );
          }

          if (lines.length === 0) {
            lines.push(`นักเรียนในความดูแล: ${filteredStudents.length} คน`);
          }

          const head = `${icon(design, '🌆', '[เย็น]')} สรุปท้ายวัน · ${formatShortThaiDate(clock.dateStr)}`;
          const text = applyHeaderFooter(head, lines, ws.workspaceName, design);
          await sendItem('evening_digest', `evening_digest:${clock.dateStr}`, text);
        }

        // E. Weekly Leaderboard Top 3
        if (dueLeaderboard) {
          await ensureBehaviorLoaded(serviceClient, ws, row.workspace_id, clock.dateStr, clock.isoWeekday);
          const scoreByStudent = new Map<string, number>();
          let totalStars = 0;
          for (const rec of ws.behaviorRows) {
            if (selectedRooms !== null && !filteredStudentIds.has(rec.student_id)) continue;
            const pts = Number(rec.points || 0);
            if (rec.tone === 'positive' && pts > 0) {
              totalStars += pts;
              scoreByStudent.set(rec.student_id, (scoreByStudent.get(rec.student_id) || 0) + pts);
            }
          }
          if (scoreByStudent.size > 0) {
            const studentById = new Map(filteredStudents.map((s) => [s.id, s]));
            const top3 = Array.from(scoreByStudent.entries())
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([sid, stars]) => ({
                student: studentById.get(sid),
                stars,
              }));
            const roomLabel =
              selectedRooms === null
                ? 'ทุกห้องที่ดูแล'
                : ws.classrooms.filter((r) => selectedRooms.includes(r.id)).map((r) => r.name).join(', ') || 'ห้องเรียน';
            const head = `${icon(design, '🏆', '[อันดับ]')} ดาวความดีประจำสัปดาห์ (${roomLabel})`;
            const lines: string[] = [
              `${icon(design, '⭐')} สะสมทั้งสัปดาห์: ${totalStars} ดาว · มีส่วนร่วม ${scoreByStudent.size} คน`,
            ];
            if (!prefs.summaryOnly) {
              const medals = ['🥇', '🥈', '🥉'];
              top3.forEach((entry, idx) => {
                const medal = design.showEmoji ? medals[idx] || `${idx + 1}.` : `${idx + 1}.`;
                const name = entry.student
                  ? `${entry.student.first_name || ''} ${entry.student.last_name || ''}`.trim()
                  : 'นักเรียน';
                lines.push(`${medal} ${name} — ${entry.stars} ดาว`);
              });
            } else {
              lines.push(`${icon(design, '🔒')} โหมดความเป็นส่วนตัว: ซ่อนรายชื่อนักเรียน (ดูอันดับเต็มในระบบ)`);
            }
            const text = applyHeaderFooter(head, lines, ws.workspaceName, design);
            await sendItem('weekly_leaderboard', `weekly_leaderboard:${clock.dateStr}`, text);
          }
        }

        // F. Personal Custom Reminders
        for (const rule of dueCustomRules) {
          const shortDate = formatShortThaiDate(clock.dateStr);
          const expand = (raw: string) =>
            raw
              .replace(/\{วันที่\}/g, shortDate)
              .replace(/\{วัน\}/g, clock.thaiDayName)
              .replace(/\{โรงเรียน\}/g, ws.workspaceName);
          const head = `${icon(design, '🔔', '[เตือน]')} ${expand(rule.title)}`;
          const body = expand(rule.message);
          const text = applyHeaderFooter(head, body ? [body] : [], ws.workspaceName, design);
          await sendItem('custom_reminder', `custom_reminder:${rule.id}:${clock.dateStr}`, text);
        }

        // G. Early Warning Statistical Push (new/urgent risk signals in Scope A)
        if (dueEarlyWarningPush) {
          const ewCfg = prefs.instantAlerts.earlyWarningPush;
          const matchingSignals = filteredSignals.filter((sig) => {
            if (ewCfg.onlyNewToday && sig.evaluation_date !== clock.dateStr) return false;
            if (ewCfg.minSeverity === 'high' && sig.severity !== 'high' && sig.severity !== 'critical') return false;
            return true;
          });
          if (matchingSignals.length > 0) {
            const studentById = new Map(filteredStudents.map((s) => [s.id, s]));
            const urgentCount = matchingSignals.filter((s) => s.severity === 'high' || s.severity === 'critical').length;
            const head = `${icon(design, '🚨', '[เด็กเสี่ยง]')} พบสัญญาณนักเรียนที่ต้องติดตาม (${matchingSignals.length} รายการ)`;
            const lines: string[] = [];
            if (urgentCount > 0) {
              lines.push(`${icon(design, '🔴')} ระดับเร่งด่วน: ${urgentCount} รายการ`);
            }
            if (ewCfg.includeStudentNames && !prefs.summaryOnly) {
              matchingSignals.slice(0, 5).forEach((sig) => {
                const st = sig.student_id ? studentById.get(sig.student_id) : undefined;
                const name = st ? `${st.first_name || ''} ${st.last_name || ''}`.trim() : 'นักเรียน';
                lines.push(`• ${name}: ${sig.reason}`);
              });
              if (matchingSignals.length > 5) {
                lines.push(`• และอีก ${matchingSignals.length - 5} รายการ (ดูในระบบ)`);
              }
            } else {
              lines.push(`${icon(design, '🔒')} ซ่อนรายชื่อตามโหมดความเป็นส่วนตัว · เปิดแท็บ “เด็กเสี่ยง” เพื่อตรวจสอบ`);
            }
            const text = applyHeaderFooter(head, lines, ws.workspaceName, design);
            await sendItem('early_warning_push', `early_warning_push:${clock.dateStr}`, text);
          }
        }

        // H. Smart Nudge: Unchecked Attendance Reminder
        if (dueNudgeAttendance) {
          let skipNudgeHoliday = false;
          if (prefs.smartNudge.uncheckedAttendance.skipHolidays) {
            await ensureCalendarLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
            skipNudgeHoliday = ws.calendarRows.some(
              (item) => item.calendar_date === clock.dateStr && (item.day_type === 'holiday' || item.day_type === 'closed'),
            );
          }
          if (!skipNudgeHoliday) {
            await ensureAttendanceLoaded(serviceClient, ws, row.workspace_id, clock.dateStr);
            const scopeRooms =
              selectedRooms === null
                ? ws.classrooms
                : ws.classrooms.filter((r) => selectedRooms.includes(r.id));
            const checkedRoomIds = new Set(ws.sessionsToday.map((s) => String(s.classroom_id)));
            const uncheckedRoomNames = scopeRooms
              .filter((r) => !checkedRoomIds.has(r.id))
              .map((r) => r.name);
            if (uncheckedRoomNames.length > 0) {
              const head = `${icon(design, '📌', '[เตือนกันลืม]')} ยังไม่ได้บันทึกเช็กชื่อวันนี้ (${formatShortThaiDate(clock.dateStr)})`;
              const lines = [
                `${icon(design, '🏫')} ห้องที่ยังไม่เช็กชื่อ: ${uncheckedRoomNames.join(', ')}`,
                `${icon(design, '💡')} กดเข้าเมนู “เช็กชื่อ” เพื่อบันทึกให้เรียบร้อย`,
              ];
              const text = applyHeaderFooter(head, lines, ws.workspaceName, design);
              await sendItem('nudge_attendance', `nudge_attendance:${clock.dateStr}`, text);
            }
          }
        }
      }
    }

    return jsonResponse(summary);
  } catch (error) {
    return jsonResponse(
      {
        error: error instanceof Error ? error.message : 'Unexpected scheduled cron error',
      },
      500,
    );
  }
});
