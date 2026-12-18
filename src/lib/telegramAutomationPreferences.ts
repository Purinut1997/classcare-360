import type { AttendanceDetailLevel } from './parentReportFormat';
import type { DayName } from './scheduleSettings';

export type TelegramMessageDensity = 'compact' | 'standard';
export type ScheduleAlertScope = 'my_timetable' | 'selected_rooms';
export type ClassDetailLevel = 'minimal' | 'standard';
export type CalendarEventFilter = 'holiday' | 'closed' | 'exam' | 'activity' | 'home_visit_deadline';
export type SavingsAlertMode = 'off' | 'every_batch' | 'anomaly_or_withdrawal' | 'daily_evening_only';

export interface CustomTelegramReminder {
  enabled: boolean;
  id: string;
  message: string;
  time: string;
  title: string;
  weekdays: number[]; // ISO 1 (Mon) .. 7 (Sun)
}

export interface TelegramMessageDesign {
  density: TelegramMessageDensity;
  footerText: string;
  headerPrefix: string;
  showEmoji: boolean;
  showSchoolName: boolean;
}

export interface DeliveryLogEntry {
  completed_at: string | null;
  created_at: string;
  delivery_key: string;
  delivery_kind: string;
  error_message: string | null;
  status: 'processing' | 'sent' | 'failed' | 'skipped';
  summary_preview: string | null;
}

export interface TeacherNotificationPreferences {
  afterDailyBrief: boolean;
  afterSavings: boolean;
  attendance: {
    homeroomClassroomIds: string[];
    homeroomEnabled: boolean;
    subjectClassroomIds: string[];
    subjectEnabled: boolean;
  };
  calendar: {
    advanceDays: number[];
    enabled: boolean;
    eventTypes: CalendarEventFilter[];
    fridayPreviewForMonday: boolean;
    includeNotes: boolean;
    includeToday: boolean;
    reminderTime: string;
  };
  classReminder: {
    activeDays: DayName[];
    detailLevel: ClassDetailLevel;
    enabled: boolean;
    includeSubstitute: boolean;
    leadMinutes: number;
    onlyMyTeacherName: boolean;
    scheduleScope: ScheduleAlertScope;
    skipHolidays: boolean;
  };
  customReminders: CustomTelegramReminder[];
  eveningDigest: {
    enabled: boolean;
    includeAttendance: boolean;
    includeEarlyWarning: boolean;
    includeSavings: boolean;
    time: string;
  };
  instantAlerts: {
    attendanceDetailLevel: AttendanceDetailLevel;
    earlyWarningPush: {
      enabled: boolean;
      includeStudentNames: boolean;
      minSeverity: 'high' | 'medium';
      onlyNewToday: boolean;
    };
    savingsAnomalyThreshold: number;
    savingsMode: SavingsAlertMode;
  };
  messageDesign: TelegramMessageDesign;
  morningDigest: {
    enabled: boolean;
    includeCalendar: boolean;
    includeDuty: boolean;
    includeSchedule: boolean;
    includeTasks: boolean;
    scheduleScope: ScheduleAlertScope;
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
    dayOfWeek: number; // ISO 1..7, default 5 (Friday)
    enabled: boolean;
    time: string;
  };
}

export interface CalendarNoticeItem {
  calendar_date: string;
  day_type: string;
  metadata?: Record<string, unknown> | null;
  title: string;
}

export interface GroupedCalendarNoticeItem {
  dayType: string;
  durationDays: number;
  endDate: string;
  note?: string;
  startDate: string;
  title: string;
}

export interface ScheduleLessonSummary {
  classroom?: string;
  end: string;
  label: string;
  start: string;
  subject: string;
  subjectCode?: string;
  substituteTeacherName?: string;
  teacherName?: string;
}

export const ALL_WEEKDAYS_THAI: Array<{ dayName: DayName; iso: number; shortLabel: string; label: string }> = [
  { dayName: 'จันทร์', iso: 1, shortLabel: 'จ.', label: 'จันทร์' },
  { dayName: 'อังคาร', iso: 2, shortLabel: 'อ.', label: 'อังคาร' },
  { dayName: 'พุธ', iso: 3, shortLabel: 'พ.', label: 'พุธ' },
  { dayName: 'พฤหัสบดี', iso: 4, shortLabel: 'พฤ.', label: 'พฤหัสบดี' },
  { dayName: 'ศุกร์', iso: 5, shortLabel: 'ศ.', label: 'ศุกร์' },
  { dayName: 'เสาร์', iso: 6, shortLabel: 'ส.', label: 'เสาร์' },
  { dayName: 'อาทิตย์', iso: 7, shortLabel: 'อา.', label: 'อาทิตย์' },
];

export const ALL_CALENDAR_EVENT_FILTERS: Array<{ key: CalendarEventFilter; label: string }> = [
  { key: 'holiday', label: 'วันหยุด' },
  { key: 'closed', label: 'ปิดเรียน' },
  { key: 'exam', label: 'วันสอบ' },
  { key: 'activity', label: 'กิจกรรมโรงเรียน' },
  { key: 'home_visit_deadline', label: 'กำหนดส่งเยี่ยมบ้าน' },
];

export const defaultNotificationPreferences: TeacherNotificationPreferences = {
  telegramEnabled: false,
  reportClassroomIds: null,
  morningDigest: {
    enabled: false,
    time: '06:30',
    weekdays: [1, 2, 3, 4, 5],
    skipHolidays: true,
    scheduleScope: 'my_timetable',
    includeSchedule: true,
    includeCalendar: true,
    includeTasks: true,
    includeDuty: false,
  },
  attendance: {
    homeroomEnabled: false,
    subjectEnabled: false,
    homeroomClassroomIds: [],
    subjectClassroomIds: [],
  },
  calendar: {
    enabled: false,
    reminderTime: '17:30',
    includeToday: false,
    advanceDays: [1],
    includeNotes: true,
    fridayPreviewForMonday: true,
    eventTypes: ['holiday', 'closed', 'exam', 'activity', 'home_visit_deadline'],
  },
  classReminder: {
    enabled: false,
    leadMinutes: 60,
    skipHolidays: true,
    includeSubstitute: true,
    activeDays: ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์'],
    onlyMyTeacherName: false,
    scheduleScope: 'my_timetable',
    detailLevel: 'minimal',
  },
  instantAlerts: {
    attendanceDetailLevel: 'absent_late_names',
    savingsMode: 'off',
    savingsAnomalyThreshold: 500,
    earlyWarningPush: {
      enabled: false,
      minSeverity: 'high',
      onlyNewToday: true,
      includeStudentNames: false,
    },
  },
  smartNudge: {
    uncheckedAttendance: {
      enabled: false,
      time: '09:30',
      skipHolidays: true,
    },
  },
  weeklyLeaderboard: {
    enabled: false,
    dayOfWeek: 5,
    time: '15:30',
  },
  messageDesign: {
    density: 'compact',
    headerPrefix: '',
    footerText: '',
    showSchoolName: true,
    showEmoji: true,
  },
  customReminders: [],
  afterSavings: false,
  afterDailyBrief: false,
  eveningDigest: {
    enabled: false,
    time: '16:30',
    includeAttendance: true,
    includeSavings: true,
    includeEarlyWarning: true,
  },
  summaryOnly: true,
};

function sanitizeTime(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed) ? trimmed : fallback;
}

function sanitizePositiveIntArray(value: unknown, fallback: number[], maxVal = 30): number[] {
  if (!Array.isArray(value)) return fallback;
  const clean = value
    .map((item) => Number(item))
    .filter((num) => Number.isInteger(num) && num >= 1 && num <= maxVal);
  return Array.from(new Set(clean)).sort((a, b) => a - b);
}

function sanitizeWeekdays(value: unknown, fallback: number[]): number[] {
  if (!Array.isArray(value)) return fallback;
  const clean = value
    .map((item) => Number(item))
    .filter((num) => Number.isInteger(num) && num >= 1 && num <= 7);
  const unique = Array.from(new Set(clean)).sort((a, b) => a - b);
  return unique.length > 0 ? unique : fallback;
}

function sanitizeDayNames(value: unknown, fallback: DayName[]): DayName[] {
  const validDays = new Set<DayName>(['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']);
  if (!Array.isArray(value)) return fallback;
  const clean = value.filter((item): item is DayName => typeof item === 'string' && validDays.has(item as DayName));
  return clean.length > 0 ? Array.from(new Set(clean)) : fallback;
}

function sanitizeEventTypes(value: unknown, fallback: CalendarEventFilter[]): CalendarEventFilter[] {
  const valid = new Set<CalendarEventFilter>(['holiday', 'closed', 'exam', 'activity', 'home_visit_deadline']);
  if (!Array.isArray(value)) return fallback;
  const clean = value.filter((item): item is CalendarEventFilter => typeof item === 'string' && valid.has(item as CalendarEventFilter));
  return clean.length > 0 ? Array.from(new Set(clean)) : fallback;
}

export function mergeNotificationPreferences(value: unknown): TeacherNotificationPreferences {
  if (!value || typeof value !== 'object') return defaultNotificationPreferences;
  const incoming = value as Partial<TeacherNotificationPreferences>;

  const rawCalendar = (incoming.calendar || {}) as Partial<TeacherNotificationPreferences['calendar']>;
  const rawMorning = (incoming.morningDigest || {}) as Partial<TeacherNotificationPreferences['morningDigest']>;
  const rawEvening = (incoming.eveningDigest || {}) as Partial<TeacherNotificationPreferences['eveningDigest']>;
  const rawClass = (incoming.classReminder || {}) as Partial<TeacherNotificationPreferences['classReminder']>;
  const rawLeaderboard = (incoming.weeklyLeaderboard || {}) as Partial<TeacherNotificationPreferences['weeklyLeaderboard']>;
  const rawDesign = (incoming.messageDesign || {}) as Partial<TeacherNotificationPreferences['messageDesign']>;
  const rawInstant = (incoming.instantAlerts || {}) as Partial<TeacherNotificationPreferences['instantAlerts']>;
  const rawEw = (rawInstant.earlyWarningPush || {}) as Partial<TeacherNotificationPreferences['instantAlerts']['earlyWarningPush']>;
  const rawNudge = (incoming.smartNudge || {}) as Partial<TeacherNotificationPreferences['smartNudge']>;
  const rawNudgeAtt = (rawNudge.uncheckedAttendance || {}) as Partial<TeacherNotificationPreferences['smartNudge']['uncheckedAttendance']>;

  const customReminders = Array.isArray(incoming.customReminders)
    ? incoming.customReminders
        .filter((item): item is CustomTelegramReminder => Boolean(item && typeof item === 'object'))
        .slice(0, 15)
        .map((item, idx) => ({
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `rule-${idx + 1}`,
          enabled: item.enabled !== false,
          title: typeof item.title === 'string' ? item.title.slice(0, 80) : '',
          message: typeof item.message === 'string' ? item.message.slice(0, 320) : '',
          time: sanitizeTime(item.time, '08:00'),
          weekdays: sanitizeWeekdays(item.weekdays, [1, 2, 3, 4, 5]),
        }))
        .filter((item) => item.title.trim().length > 0)
    : [];

  const leadMinutesNum = Number(rawClass.leadMinutes);
  const clampedLeadMinutes = Number.isFinite(leadMinutesNum)
    ? Math.min(180, Math.max(5, Math.round(leadMinutesNum)))
    : defaultNotificationPreferences.classReminder.leadMinutes;

  const leaderboardDow = Number(rawLeaderboard.dayOfWeek);
  const thresholdRaw = Number(rawInstant.savingsAnomalyThreshold);
  const savingsAnomalyThreshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 1
    ? Math.min(1_000_000, Math.round(thresholdRaw))
    : defaultNotificationPreferences.instantAlerts.savingsAnomalyThreshold;

  const validAttendanceLevels = new Set<AttendanceDetailLevel>(['summary_only', 'absent_late_names', 'full_roster']);
  const attendanceDetailLevel: AttendanceDetailLevel = validAttendanceLevels.has(rawInstant.attendanceDetailLevel as AttendanceDetailLevel)
    ? (rawInstant.attendanceDetailLevel as AttendanceDetailLevel)
    : incoming.summaryOnly === false
      ? 'full_roster'
      : defaultNotificationPreferences.instantAlerts.attendanceDetailLevel;

  const validSavingsModes = new Set<SavingsAlertMode>(['off', 'every_batch', 'anomaly_or_withdrawal', 'daily_evening_only']);
  const savingsMode: SavingsAlertMode = validSavingsModes.has(rawInstant.savingsMode as SavingsAlertMode)
    ? (rawInstant.savingsMode as SavingsAlertMode)
    : incoming.afterSavings === true
      ? 'every_batch'
      : defaultNotificationPreferences.instantAlerts.savingsMode;

  return {
    ...defaultNotificationPreferences,
    ...incoming,
    telegramEnabled: incoming.telegramEnabled === true,
    summaryOnly: incoming.summaryOnly !== false,
    afterSavings: incoming.afterSavings === true,
    afterDailyBrief: incoming.afterDailyBrief === true,
    reportClassroomIds: Array.isArray(incoming.reportClassroomIds)
      ? incoming.reportClassroomIds.filter((id): id is string => typeof id === 'string')
      : null,
    attendance: {
      ...defaultNotificationPreferences.attendance,
      ...(incoming.attendance || {}),
      homeroomClassroomIds: Array.isArray(incoming.attendance?.homeroomClassroomIds)
        ? incoming.attendance.homeroomClassroomIds.filter((id): id is string => typeof id === 'string')
        : [],
      subjectClassroomIds: Array.isArray(incoming.attendance?.subjectClassroomIds)
        ? incoming.attendance.subjectClassroomIds.filter((id): id is string => typeof id === 'string')
        : [],
    },
    morningDigest: {
      ...defaultNotificationPreferences.morningDigest,
      ...rawMorning,
      enabled: rawMorning.enabled === true,
      time: sanitizeTime(rawMorning.time, defaultNotificationPreferences.morningDigest.time),
      weekdays: sanitizeWeekdays(rawMorning.weekdays, defaultNotificationPreferences.morningDigest.weekdays),
      skipHolidays: rawMorning.skipHolidays !== false,
      scheduleScope: rawMorning.scheduleScope === 'selected_rooms' ? 'selected_rooms' : 'my_timetable',
      includeSchedule: rawMorning.includeSchedule !== false,
      includeCalendar: rawMorning.includeCalendar !== false,
      includeTasks: rawMorning.includeTasks === true,
      includeDuty: rawMorning.includeDuty === true,
    },
    calendar: {
      ...defaultNotificationPreferences.calendar,
      ...rawCalendar,
      enabled: rawCalendar.enabled === true,
      reminderTime: sanitizeTime(rawCalendar.reminderTime, defaultNotificationPreferences.calendar.reminderTime),
      includeToday: rawCalendar.includeToday === true,
      advanceDays: Array.isArray(rawCalendar.advanceDays)
        ? sanitizePositiveIntArray(rawCalendar.advanceDays, [])
        : defaultNotificationPreferences.calendar.advanceDays,
      includeNotes: rawCalendar.includeNotes !== false,
      fridayPreviewForMonday: rawCalendar.fridayPreviewForMonday !== false,
      eventTypes: sanitizeEventTypes(rawCalendar.eventTypes, defaultNotificationPreferences.calendar.eventTypes),
    },
    classReminder: {
      ...defaultNotificationPreferences.classReminder,
      ...rawClass,
      enabled: rawClass.enabled === true,
      leadMinutes: clampedLeadMinutes,
      skipHolidays: rawClass.skipHolidays !== false,
      includeSubstitute: rawClass.includeSubstitute !== false,
      onlyMyTeacherName: rawClass.onlyMyTeacherName === true,
      activeDays: sanitizeDayNames(rawClass.activeDays, defaultNotificationPreferences.classReminder.activeDays),
      scheduleScope: rawClass.scheduleScope === 'selected_rooms' ? 'selected_rooms' : 'my_timetable',
      detailLevel: rawClass.detailLevel === 'standard' ? 'standard' : 'minimal',
    },
    instantAlerts: {
      attendanceDetailLevel,
      savingsMode,
      savingsAnomalyThreshold,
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
        time: sanitizeTime(rawNudgeAtt.time, defaultNotificationPreferences.smartNudge.uncheckedAttendance.time),
        skipHolidays: rawNudgeAtt.skipHolidays !== false,
      },
    },
    weeklyLeaderboard: {
      ...defaultNotificationPreferences.weeklyLeaderboard,
      ...rawLeaderboard,
      enabled: rawLeaderboard.enabled === true,
      dayOfWeek: Number.isInteger(leaderboardDow) && leaderboardDow >= 1 && leaderboardDow <= 7 ? leaderboardDow : 5,
      time: sanitizeTime(rawLeaderboard.time, defaultNotificationPreferences.weeklyLeaderboard.time),
    },
    eveningDigest: {
      ...defaultNotificationPreferences.eveningDigest,
      ...rawEvening,
      enabled: rawEvening.enabled === true,
      time: sanitizeTime(rawEvening.time, defaultNotificationPreferences.eveningDigest.time),
      includeAttendance: rawEvening.includeAttendance !== false,
      includeSavings: rawEvening.includeSavings !== false,
      includeEarlyWarning: rawEvening.includeEarlyWarning !== false,
    },
    messageDesign: {
      density: rawDesign.density === 'standard' ? 'standard' : 'compact',
      headerPrefix: typeof rawDesign.headerPrefix === 'string' ? rawDesign.headerPrefix.slice(0, 60) : '',
      footerText: typeof rawDesign.footerText === 'string' ? rawDesign.footerText.slice(0, 120) : '',
      showSchoolName: rawDesign.showSchoolName !== false,
      showEmoji: rawDesign.showEmoji !== false,
    },
    customReminders,
  };
}

const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const THAI_WEEKDAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

export function formatShortThaiDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateObj = new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
  const weekday = THAI_WEEKDAYS_SHORT[dateObj.getUTCDay()] || '';
  const monthLabel = THAI_MONTHS_SHORT[month - 1] || '';
  const beShort = String((year + 543) % 100).padStart(2, '0');
  return `${weekday} ${day} ${monthLabel} ${beShort}`;
}

export function formatThaiDayRange(startDate: string, endDate?: string): string {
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

export function getCalendarTypeLabel(dayType: string): string {
  if (dayType === 'holiday') return 'วันหยุด';
  if (dayType === 'exam') return 'วันสอบ';
  if (dayType === 'activity') return 'กิจกรรม';
  if (dayType === 'makeup') return 'เรียนชดเชย';
  if (dayType === 'closed') return 'ปิดเรียน';
  if (dayType === 'home_visit_deadline') return 'กำหนดส่งเยี่ยมบ้าน';
  return 'กำหนดการ';
}

function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function diffDaysIso(targetDate: string, baseDate: string): number {
  const t = new Date(`${targetDate}T12:00:00Z`).getTime();
  const b = new Date(`${baseDate}T12:00:00Z`).getTime();
  return Math.round((t - b) / 86_400_000);
}

export function groupConsecutiveCalendarItems(items: CalendarNoticeItem[]): GroupedCalendarNoticeItem[] {
  if (!items.length) return [];
  const sorted = [...items].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date) || a.title.localeCompare(b.title));
  const groups: GroupedCalendarNoticeItem[] = [];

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

function applyHeaderFooter(
  headline: string,
  bodyLines: string[],
  schoolName: string | undefined,
  design: TelegramMessageDesign,
): string {
  const prefix = design.headerPrefix.trim();
  const footer = design.footerText.trim();
  const schoolBadge = design.showSchoolName && schoolName?.trim() ? `[${schoolName.trim()}] ` : '';
  const topLine = prefix ? `${prefix}\n${schoolBadge}${headline}` : `${schoolBadge}${headline}`;
  const cleanLines = bodyLines.filter((line) => line.trim().length > 0);
  if (footer) cleanLines.push(footer);
  return [topLine, ...cleanLines].join('\n');
}

function icon(design: TelegramMessageDesign, emoji: string, fallback = '•'): string {
  return design.showEmoji ? emoji : fallback;
}

export function buildClassReminderMessage(
  input: {
    dateStr: string;
    detailLevel?: ClassDetailLevel;
    leadMinutes: number;
    lesson: ScheduleLessonSummary;
    schoolName?: string;
  },
  design: TelegramMessageDesign,
): string {
  const { dateStr, detailLevel = 'minimal', leadMinutes, lesson, schoolName } = input;
  const head = `${icon(design, '⏰', '[เตือน]')} อีก ${leadMinutes} นาทีมีสอน · ${lesson.label} (${lesson.start}–${lesson.end})`;
  const subjectText = detailLevel === 'standard' && lesson.subjectCode
    ? `${lesson.subject} (${lesson.subjectCode})`
    : lesson.subject;
  const lines = detailLevel === 'minimal'
    ? [
        `${icon(design, '📘')} ${subjectText} · ${icon(design, '🏫')} ห้อง ${lesson.classroom || 'ไม่ระบุห้อง'}`,
      ]
    : [
        `${icon(design, '📘')} วิชา: ${subjectText}`,
        `${icon(design, '🏫')} ห้อง: ${lesson.classroom || 'ไม่ระบุห้อง'}`,
      ];
  if (lesson.substituteTeacherName) {
    lines.push(`${icon(design, '🔁')} สอนแทน: ${lesson.substituteTeacherName}`);
  }
  if (detailLevel === 'standard' || design.density === 'standard') {
    lines.push(`${icon(design, '📅')} ${formatShortThaiDate(dateStr)}`);
  }
  return applyHeaderFooter(head, lines, schoolName, design);
}

export function buildCalendarReminderMessage(
  input: {
    advanceDays: number[];
    dateStr: string;
    eventTypes?: CalendarEventFilter[];
    fridayPreviewForMonday?: boolean;
    includeNotes: boolean;
    includeToday: boolean;
    items: CalendarNoticeItem[];
    schoolName?: string;
  },
  design: TelegramMessageDesign,
): string | null {
  const allowedTypes = input.eventTypes ? new Set<string>(input.eventTypes) : null;
  const filteredItems = allowedTypes
    ? input.items.filter((item) => allowedTypes.has(item.day_type) || (!['holiday', 'closed', 'exam', 'activity', 'home_visit_deadline'].includes(item.day_type) && allowedTypes.has('activity')))
    : input.items;
  const grouped = groupConsecutiveCalendarItems(filteredItems);
  const todayGroups = input.includeToday
    ? grouped.filter((item) => input.dateStr >= item.startDate && input.dateStr <= item.endDate)
    : [];

  const dt = new Date(`${input.dateStr}T12:00:00Z`);
  const isFriday = dt.getUTCDay() === 5;
  const advanceSet = new Set(input.advanceDays);
  const upcomingGroups = grouped
    .map((item) => ({ item, diff: diffDaysIso(item.startDate, input.dateStr) }))
    .filter(({ diff }) => diff > 0 && (advanceSet.has(diff) || (input.fridayPreviewForMonday && isFriday && diff === 3)))
    .sort((a, b) => a.diff - b.diff);

  if (todayGroups.length === 0 && upcomingGroups.length === 0) {
    return null;
  }

  const lines: string[] = [];
  for (const ev of todayGroups) {
    const tag = getCalendarTypeLabel(ev.dayType);
    const noteSuffix = input.includeNotes && ev.note ? ` — ${ev.note}` : '';
    const spanText = ev.durationDays > 1 ? ` (${formatThaiDayRange(ev.startDate, ev.endDate)})` : '';
    lines.push(`• วันนี้: ${ev.title}${spanText} [${tag}]${noteSuffix}`);
  }
  for (const { item: ev, diff } of upcomingGroups) {
    const when = diff === 1 ? 'พรุ่งนี้' : isFriday && diff === 3 && !advanceSet.has(3) ? 'วันจันทร์นี้' : `อีก ${diff} วัน`;
    const dateRange = formatThaiDayRange(ev.startDate, ev.endDate);
    const tag = getCalendarTypeLabel(ev.dayType);
    const noteSuffix = input.includeNotes && ev.note ? ` — ${ev.note}` : '';
    lines.push(`• ${when} (${dateRange}): ${ev.title} [${tag}]${noteSuffix}`);
  }

  const head = `${icon(design, '🗓️', '[งานสำคัญ]')} เตรียมพร้อมล่วงหน้า (${formatShortThaiDate(input.dateStr)})`;
  return applyHeaderFooter(head, lines, input.schoolName, design);
}

export function buildMorningDigestMessage(
  input: {
    calendarItems: CalendarNoticeItem[];
    dateStr: string;
    dutySummaryLines?: string[];
    earlyWarningCount: number;
    highRiskCount: number;
    includeCalendar: boolean;
    includeDuty: boolean;
    includeSchedule: boolean;
    includeTasks: boolean;
    lessons: ScheduleLessonSummary[];
    schoolName?: string;
  },
  design: TelegramMessageDesign,
): string {
  const lines: string[] = [];
  if (input.includeCalendar) {
    const grouped = groupConsecutiveCalendarItems(input.calendarItems);
    const todayEvs = grouped.filter((g) => input.dateStr >= g.startDate && input.dateStr <= g.endDate);
    const soonEvs = grouped.filter((g) => {
      const d = diffDaysIso(g.startDate, input.dateStr);
      return d > 0 && d <= 3;
    });
    const todayText = todayEvs.length ? todayEvs.map((e) => e.title).join(', ') : 'เรียนตามปกติ';
    lines.push(`${icon(design, '📅')} ปฏิทินวันนี้: ${todayText}`);
    if (soonEvs.length > 0) {
      const next = soonEvs[0];
      const d = diffDaysIso(next.startDate, input.dateStr);
      lines.push(`${icon(design, '🗓️')} ใกล้ถึง: ${next.title} (${d === 1 ? 'พรุ่งนี้' : `อีก ${d} วัน`})`);
    }
  }

  if (input.includeSchedule) {
    if (input.lessons.length > 0) {
      lines.push(`${icon(design, '📚')} คาบสอนวันนี้ (${input.lessons.length} คาบ):`);
      const maxLessons = design.density === 'compact' ? 6 : 12;
      input.lessons.slice(0, maxLessons).forEach((lesson) => {
        lines.push(`  · ${lesson.start} ${lesson.subject} (${lesson.classroom || '-'})`);
      });
      if (input.lessons.length > maxLessons) {
        lines.push(`  · และอีก ${input.lessons.length - maxLessons} คาบ`);
      }
    } else {
      lines.push(`${icon(design, '📚')} คาบสอนวันนี้: ไม่มีคาบสอน`);
    }
  }

  if (input.includeTasks) {
    lines.push(
      `${icon(design, '⚠️')} เด็กเสี่ยง 360°: ${input.earlyWarningCount} รายการ${input.highRiskCount > 0 ? ` (เร่งด่วน ${input.highRiskCount})` : ''}`,
    );
  }

  if (input.includeDuty && input.dutySummaryLines && input.dutySummaryLines.length > 0) {
    lines.push(`${icon(design, '🧹')} เวรวันนี้: ${input.dutySummaryLines.join(' · ')}`);
  }

  if (lines.length === 0) {
    lines.push('เปิดหัวข้ออย่างน้อย 1 รายการเพื่อดูสรุปช่วงเช้า');
  }

  const head = `${icon(design, '☀️', '[เช้า]')} สรุปเช้า · ${formatShortThaiDate(input.dateStr)}`;
  return applyHeaderFooter(head, lines, input.schoolName, design);
}

export function buildEveningDigestMessage(
  input: {
    absentCount: number;
    attendanceRounds: number;
    dateStr: string;
    depositTotal: number;
    earlyWarningCount: number;
    highRiskCount: number;
    includeAttendance: boolean;
    includeEarlyWarning: boolean;
    includeSavings: boolean;
    lateCount: number;
    saverCount: number;
    schoolName?: string;
  },
  design: TelegramMessageDesign,
): string {
  const lines: string[] = [];
  if (input.includeAttendance) {
    lines.push(
      `${icon(design, '✅')} เช็กชื่อ: ${input.attendanceRounds} รอบ · ขาด ${input.absentCount} · สาย ${input.lateCount}`,
    );
  }
  if (input.includeSavings) {
    const moneyText = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(input.depositTotal);
    lines.push(`${icon(design, '💰')} เงินออมวันนี้: ฝาก ${moneyText} บ. (${input.saverCount} คน)`);
  }
  if (input.includeEarlyWarning) {
    lines.push(
      `${icon(design, '🛡️')} สัญญาณค้างดูแล: ${input.earlyWarningCount} รายการ${input.highRiskCount > 0 ? ` (เร่งด่วน ${input.highRiskCount})` : ''}`,
    );
  }
  if (lines.length === 0) {
    lines.push('เปิดหัวข้ออย่างน้อย 1 รายการเพื่อดูสรุปท้ายวัน');
  }

  const head = `${icon(design, '🌆', '[เย็น]')} สรุปท้ายวัน · ${formatShortThaiDate(input.dateStr)}`;
  return applyHeaderFooter(head, lines, input.schoolName, design);
}

export function buildEarlyWarningPushMessage(
  input: {
    dateStr: string;
    includeStudentNames: boolean;
    items: Array<{ reason: string; severity: string; studentName: string }>;
    schoolName?: string;
    summaryOnly: boolean;
  },
  design: TelegramMessageDesign,
): string {
  const highCount = input.items.filter((i) => i.severity === 'high' || i.severity === 'critical').length;
  const head = `${icon(design, '🚨', '[เด็กเสี่ยง]')} พบสัญญาณนักเรียนที่ต้องติดตาม (${input.items.length} รายการ)`;
  const lines: string[] = [];
  if (highCount > 0) {
    lines.push(`${icon(design, '🔴')} ระดับเร่งด่วน: ${highCount} รายการ`);
  }
  if (input.includeStudentNames && !input.summaryOnly) {
    input.items.slice(0, 5).forEach((item) => {
      lines.push(`• ${item.studentName}: ${item.reason}`);
    });
    if (input.items.length > 5) {
      lines.push(`• และอีก ${input.items.length - 5} รายการ (ดูรายละเอียดในระบบ)`);
    }
  } else {
    lines.push(`${icon(design, '🔒')} ซ่อนรายชื่อตามโหมดความเป็นส่วนตัว · เปิดแท็บ “เด็กเสี่ยง” เพื่อตรวจสอบ`);
  }
  lines.push(`${icon(design, '📅')} ${formatShortThaiDate(input.dateStr)}`);
  return applyHeaderFooter(head, lines, input.schoolName, design);
}

export function buildSmartNudgeMessage(
  input: {
    classroomNames: string[];
    dateStr: string;
    schoolName?: string;
  },
  design: TelegramMessageDesign,
): string {
  const head = `${icon(design, '📌', '[เตือนกันลืม]')} ยังไม่ได้บันทึกเช็กชื่อวันนี้ (${formatShortThaiDate(input.dateStr)})`;
  const lines = [
    `${icon(design, '🏫')} ห้องที่ยังไม่เช็กชื่อ: ${input.classroomNames.join(', ') || 'ห้องในความดูแล'}`,
    `${icon(design, '💡')} กดเข้าเมนู “เช็กชื่อ” เพื่อบันทึกให้เรียบร้อย`,
  ];
  return applyHeaderFooter(head, lines, input.schoolName, design);
}

export function buildSavingsAlertPreviewMessage(
  input: {
    classroomName: string;
    dateStr: string;
    depositCount: number;
    depositTotal: number;
    mode: SavingsAlertMode;
    schoolName?: string;
    threshold: number;
    withdrawalTotal?: number;
  },
  design: TelegramMessageDesign,
): string {
  const money = (v: number) => new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(v);
  const head = input.mode === 'anomaly_or_withdrawal'
    ? `${icon(design, '💸', '[เงินออม]')} แจ้งเตือนรายการออม/ถอนผิดปกติ (${input.classroomName})`
    : `${icon(design, '💰', '[เงินออม]')} บันทึกเงินออมแล้ว (${input.classroomName})`;
  const lines = [
    `• ฝากเงิน ${input.depositCount} คน รวม ${money(input.depositTotal)} บาท`,
    ...(input.withdrawalTotal && input.withdrawalTotal > 0 ? [`• ถอนเงินรวม ${money(input.withdrawalTotal)} บาท`] : []),
    ...(input.mode === 'anomaly_or_withdrawal' ? [`• เตือนอัตโนมัติเมื่อถอนหรือมียอด ≥ ${money(input.threshold)} บาท`] : []),
    `${icon(design, '📅')} ${formatShortThaiDate(input.dateStr)}`,
  ];
  return applyHeaderFooter(head, lines, input.schoolName, design);
}

export function buildCustomReminderMessage(
  rule: CustomTelegramReminder,
  context: { dateStr: string; schoolName?: string; thaiDayName: string },
  design: TelegramMessageDesign,
): string {
  const shortDate = formatShortThaiDate(context.dateStr);
  const replaceTokens = (raw: string) =>
    raw
      .replace(/\{วันที่\}/g, shortDate)
      .replace(/\{วัน\}/g, context.thaiDayName)
      .replace(/\{โรงเรียน\}/g, context.schoolName || 'โรงเรียน');

  const head = `${icon(design, '🔔', '[เตือน]')} ${replaceTokens(rule.title.trim())}`;
  const body = replaceTokens(rule.message.trim());
  return applyHeaderFooter(head, body ? [body] : [], context.schoolName, design);
}

export function buildWeeklyLeaderboardMessage(
  input: {
    classroomLabel: string;
    dateStr: string;
    schoolName?: string;
    summaryOnly: boolean;
    topEntries: Array<{ firstName: string; lastName: string; stars: number }>;
    totalParticipants: number;
    totalStars: number;
  },
  design: TelegramMessageDesign,
): string {
  const head = `${icon(design, '🏆', '[อันดับ]')} ดาวความดีประจำสัปดาห์ (${input.classroomLabel})`;
  const lines: string[] = [
    `${icon(design, '⭐')} สะสมทั้งสัปดาห์: ${input.totalStars} ดาว · มีส่วนร่วม ${input.totalParticipants} คน`,
  ];
  if (!input.summaryOnly && input.topEntries.length > 0) {
    const medals = ['🥇', '🥈', '🥉'];
    input.topEntries.slice(0, 3).forEach((entry, idx) => {
      const medal = design.showEmoji ? medals[idx] || `${idx + 1}.` : `${idx + 1}.`;
      lines.push(`${medal} ${entry.firstName} ${entry.lastName} — ${entry.stars} ดาว`);
    });
  } else if (input.summaryOnly) {
    lines.push(`${icon(design, '🔒')} โหมดความเป็นส่วนตัว: ซ่อนรายชื่อนักเรียน (ดูอันดับเต็มในระบบ)`);
  }
  return applyHeaderFooter(head, lines, input.schoolName, design);
}

export function formatWeekdayShortList(weekdays: number[]): string {
  const sorted = [...new Set(weekdays)].sort((a, b) => a - b);
  if (sorted.length === 7) return 'ทุกวัน';
  if (sorted.join(',') === '1,2,3,4,5') return 'จ.–ศ.';
  return sorted
    .map((iso) => ALL_WEEKDAYS_SHORT_BY_ISO[iso] || String(iso))
    .join(' ');
}

const ALL_WEEKDAYS_SHORT_BY_ISO: Record<number, string> = {
  1: 'จ.',
  2: 'อ.',
  3: 'พ.',
  4: 'พฤ.',
  5: 'ศ.',
  6: 'ส.',
  7: 'อา.',
};
