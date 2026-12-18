import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Banknote,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Clock3,
  ExternalLink,
  Eye,
  History,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import { ContextLink as Link } from '../navigation/ContextLink';
import { formatAttendanceReport, type AttendanceDetailLevel } from '../../lib/parentReportFormat';
import {
  ALL_CALENDAR_EVENT_FILTERS,
  ALL_WEEKDAYS_THAI,
  buildCalendarReminderMessage,
  buildClassReminderMessage,
  buildCustomReminderMessage,
  buildEarlyWarningPushMessage,
  buildEveningDigestMessage,
  buildMorningDigestMessage,
  buildSavingsAlertPreviewMessage,
  buildSmartNudgeMessage,
  buildWeeklyLeaderboardMessage,
  formatWeekdayShortList,
  groupConsecutiveCalendarItems,
  type CalendarNoticeItem,
  type CustomTelegramReminder,
  type DeliveryLogEntry,
  type SavingsAlertMode,
  type ScheduleLessonSummary,
  type TeacherNotificationPreferences,
} from '../../lib/telegramAutomationPreferences';

type PreviewTabKey =
  | 'morning'
  | 'class'
  | 'calendar'
  | 'attendance'
  | 'savings'
  | 'early_warning'
  | 'nudge'
  | 'evening'
  | 'leaderboard'
  | 'custom';

interface TelegramAutomationPanelProps {
  deliveryLogs: DeliveryLogEntry[];
  hasUnsavedChanges: boolean;
  homeroomClassroomNames: string[];
  isLoadingDeliveryLogs: boolean;
  isSaving: boolean;
  onRefreshDeliveryLogs: () => void;
  onSave: () => Promise<void>;
  onSendPreviewMessage: (title: string, body: string) => Promise<void>;
  onSendTodayActualReport: () => Promise<void>;
  onSendTodaySavingsSummary: () => Promise<void>;
  onUpdate: (updater: (current: TeacherNotificationPreferences) => TeacherNotificationPreferences) => void;
  preferences: TeacherNotificationPreferences;
  schoolName: string;
  teachingClassroomNames: string[];
  telegramBusy: boolean;
  telegramConnected: boolean;
  todayDateStr: string;
  todayLessons: ScheduleLessonSummary[];
  totalWeeklyLessonsCount: number;
  upcomingCalendarItems: CalendarNoticeItem[];
}

const LEAD_MINUTE_PRESETS = [15, 30, 45, 60];
const ADVANCE_DAY_OPTIONS = [1, 3, 7, 14];

const THAI_WEEKDAY_BY_ISO: Record<number, string> = {
  1: 'จันทร์',
  2: 'อังคาร',
  3: 'พุธ',
  4: 'พฤหัสบดี',
  5: 'ศุกร์',
  6: 'เสาร์',
  7: 'อาทิตย์',
};

const DELIVERY_KIND_LABELS: Record<string, string> = {
  morning_digest: 'สรุปเช้า',
  class_reminder: 'เตือนก่อนเข้าคาบ',
  calendar_reminder: 'เตือนงานสำคัญ',
  evening_digest: 'สรุปท้ายวัน',
  early_warning_push: 'เด็กเสี่ยงตามสถิติ',
  nudge_attendance: 'เตือนกันลืมเช็กชื่อ',
  weekly_leaderboard: 'ดาวความดีรายสัปดาห์',
  custom_reminder: 'กฎส่วนตัว',
  attendance_homeroom: 'เช็กชื่อประจำชั้น',
  attendance_subject: 'เช็กชื่อรายคาบ',
  savings_saved: 'บันทึกเงินออม',
  savings_daily_summary: 'สรุปเงินออมวันนี้',
  daily_brief_saved: 'สรุปประจำวัน',
  daily_report_today: 'รายงานข้อมูลจริงวันนี้',
  daily_report_test: 'ทดสอบข้อความ',
};

function RuleSwitch({
  accentClass = 'bg-cyan-600',
  checked,
  label,
  onChange,
}: {
  accentClass?: string;
  checked: boolean;
  label: string;
  onChange: (nextChecked: boolean) => void;
}) {
  return (
    <button
      aria-checked={checked}
      aria-label={label}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
        checked ? accentClass : 'bg-slate-200 hover:bg-slate-300'
      }`}
      onClick={() => onChange(!checked)}
      role="switch"
      type="button"
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

function formatBangkokLogTime(isoStr: string): string {
  try {
    return new Intl.DateTimeFormat('th-TH', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Bangkok',
    }).format(new Date(isoStr));
  } catch {
    return isoStr;
  }
}

export function TelegramAutomationPanel({
  deliveryLogs,
  hasUnsavedChanges,
  homeroomClassroomNames,
  isLoadingDeliveryLogs,
  isSaving,
  onRefreshDeliveryLogs,
  onSave,
  onSendPreviewMessage,
  onSendTodayActualReport,
  onSendTodaySavingsSummary,
  onUpdate,
  preferences,
  schoolName,
  teachingClassroomNames,
  telegramBusy,
  telegramConnected,
  todayDateStr,
  todayLessons,
  totalWeeklyLessonsCount,
  upcomingCalendarItems,
}: TelegramAutomationPanelProps) {
  const [previewTab, setPreviewTab] = useState<PreviewTabKey>('morning');
  const [isExtrasExpanded, setIsExtrasExpanded] = useState(
    () =>
      preferences.smartNudge.uncheckedAttendance.enabled
      || preferences.eveningDigest.enabled
      || preferences.weeklyLeaderboard.enabled
      || preferences.customReminders.length > 0,
  );
  const [isDesignExpanded, setIsDesignExpanded] = useState(false);
  const [isHistoryExpanded, setIsHistoryExpanded] = useState(false);
  const [isAddingRule, setIsAddingRule] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftMessage, setDraftMessage] = useState('');
  const [draftTime, setDraftTime] = useState('07:30');
  const [draftWeekdays, setDraftWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [ruleError, setRuleError] = useState<string | null>(null);

  const canSendNow = telegramConnected && preferences.telegramEnabled && !telegramBusy;

  const activeRuleCount = useMemo(() => {
    let count = 0;
    if (preferences.morningDigest.enabled) count += 1;
    if (preferences.classReminder.enabled) count += 1;
    if (preferences.calendar.enabled) count += 1;
    if (preferences.attendance.homeroomEnabled) count += 1;
    if (preferences.attendance.subjectEnabled) count += 1;
    if (preferences.instantAlerts.savingsMode !== 'off') count += 1;
    if (preferences.instantAlerts.earlyWarningPush.enabled) count += 1;
    if (preferences.afterDailyBrief) count += 1;
    if (preferences.smartNudge.uncheckedAttendance.enabled) count += 1;
    if (preferences.eveningDigest.enabled) count += 1;
    if (preferences.weeklyLeaderboard.enabled) count += 1;
    count += preferences.customReminders.filter((rule) => rule.enabled).length;
    return count;
  }, [preferences]);

  const extrasActiveCount = useMemo(() => {
    let count = 0;
    if (preferences.smartNudge.uncheckedAttendance.enabled) count += 1;
    if (preferences.eveningDigest.enabled) count += 1;
    if (preferences.weeklyLeaderboard.enabled) count += 1;
    count += preferences.customReminders.filter((rule) => rule.enabled).length;
    return count;
  }, [preferences]);

  const hasCalendarOverlap =
    preferences.calendar.enabled
    && preferences.calendar.includeToday
    && preferences.morningDigest.enabled
    && preferences.morningDigest.includeCalendar;

  const sampleLesson: ScheduleLessonSummary = useMemo(() => {
    if (todayLessons.length > 0) return todayLessons[0];
    return {
      label: 'คาบ 1',
      start: '09:00',
      end: '10:00',
      subject: 'คณิตศาสตร์',
      subjectCode: 'ค15101',
      classroom: teachingClassroomNames[0] || homeroomClassroomNames[0] || 'ป.5/1',
    };
  }, [homeroomClassroomNames, teachingClassroomNames, todayLessons]);

  const sampleCalendarItems: CalendarNoticeItem[] = useMemo(() => {
    if (upcomingCalendarItems.length > 0) return upcomingCalendarItems;
    const base = new Date(`${todayDateStr}T12:00:00+07:00`);
    const plus1 = new Date(base.getTime() + 86_400_000).toISOString().slice(0, 10);
    const plus3 = new Date(base.getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
    return [
      { calendar_date: todayDateStr, day_type: 'activity', title: 'กิจกรรมหน้าเสาธงพิเศษ (ตัวอย่าง)' },
      { calendar_date: plus1, day_type: 'exam', title: 'ทดสอบเก็บคะแนนกลางภาค (ตัวอย่าง)' },
      { calendar_date: plus3, day_type: 'holiday', title: 'วันหยุดพิเศษ (ตัวอย่าง)' },
    ];
  }, [todayDateStr, upcomingCalendarItems]);

  const groupedUpcomingCalendarCount = useMemo(
    () => groupConsecutiveCalendarItems(upcomingCalendarItems).length,
    [upcomingCalendarItems],
  );

  const weeklyLeaderboardSampleText = useMemo(
    () =>
      buildWeeklyLeaderboardMessage(
        {
          classroomLabel: homeroomClassroomNames[0] || 'ป.5/1',
          dateStr: todayDateStr,
          schoolName,
          summaryOnly: preferences.summaryOnly,
          topEntries: [
            { firstName: 'ณัฐพัฒน์', lastName: 'อินทนู', stars: 18 },
            { firstName: 'รัตนชัย', lastName: 'ขอบเขต', stars: 15 },
            { firstName: 'ธนัญชิตา', lastName: 'สมน้อย', stars: 12 },
          ],
          totalParticipants: 20,
          totalStars: 84,
        },
        preferences.messageDesign,
      ),
    [homeroomClassroomNames, preferences.messageDesign, preferences.summaryOnly, schoolName, todayDateStr],
  );

  const previewText = useMemo(() => {
    const design = preferences.messageDesign;
    const roomLabel = homeroomClassroomNames[0] || teachingClassroomNames[0] || 'ป.5/1';

    if (previewTab === 'morning') {
      return buildMorningDigestMessage(
        {
          calendarItems: sampleCalendarItems,
          dateStr: todayDateStr,
          dutySummaryLines: ['ทำความสะอาดห้อง (3 คน)'],
          earlyWarningCount: 2,
          highRiskCount: 1,
          includeCalendar: preferences.morningDigest.includeCalendar,
          includeDuty: preferences.morningDigest.includeDuty,
          includeSchedule: preferences.morningDigest.includeSchedule,
          includeTasks: preferences.morningDigest.includeTasks,
          lessons: todayLessons.length ? todayLessons : [sampleLesson],
          schoolName,
        },
        design,
      );
    }

    if (previewTab === 'class') {
      return buildClassReminderMessage(
        {
          dateStr: todayDateStr,
          detailLevel: preferences.classReminder.detailLevel,
          leadMinutes: preferences.classReminder.leadMinutes,
          lesson: sampleLesson,
          schoolName,
        },
        design,
      );
    }

    if (previewTab === 'calendar') {
      return (
        buildCalendarReminderMessage(
          {
            advanceDays: preferences.calendar.advanceDays,
            dateStr: todayDateStr,
            eventTypes: preferences.calendar.eventTypes,
            fridayPreviewForMonday: preferences.calendar.fridayPreviewForMonday,
            includeNotes: preferences.calendar.includeNotes,
            includeToday: preferences.calendar.includeToday,
            items: sampleCalendarItems,
            schoolName,
          },
          design,
        ) || 'ไม่มีงานสำคัญตรงกับเงื่อนไขที่เลือกไว้ (ระบบจะไม่ส่งข้อความรบกวนในวันที่ไม่มีงาน)'
      );
    }

    if (previewTab === 'attendance') {
      return formatAttendanceReport(
        {
          classroom: roomLabel,
          date: todayDateStr,
          school: schoolName,
          students: [
            { name: 'ด.ช. ณัฐพัฒน์ อินทนู', status: 'present' },
            { name: 'ด.ช. รัตนชัย ขอบเขต', status: 'present' },
            { name: 'ด.ญ. ธนัญชิตา สมน้อย', status: 'present' },
            { name: 'ด.ช. ธีรภัทร ยอดเยี่ยม', status: 'absent' },
            { name: 'ด.ญ. กานดา วงศ์สุวรรณ', status: 'late' },
          ],
        },
        preferences.instantAlerts.attendanceDetailLevel,
      );
    }

    if (previewTab === 'savings') {
      const mode: SavingsAlertMode =
        preferences.instantAlerts.savingsMode === 'off' || preferences.instantAlerts.savingsMode === 'daily_evening_only'
          ? 'every_batch'
          : preferences.instantAlerts.savingsMode;
      return buildSavingsAlertPreviewMessage(
        {
          classroomName: roomLabel,
          dateStr: todayDateStr,
          depositCount: 16,
          depositTotal: 1450,
          mode,
          schoolName,
          threshold: preferences.instantAlerts.savingsAnomalyThreshold,
          withdrawalTotal: mode === 'anomaly_or_withdrawal' ? 500 : 0,
        },
        design,
      );
    }

    if (previewTab === 'early_warning') {
      return buildEarlyWarningPushMessage(
        {
          dateStr: todayDateStr,
          includeStudentNames: preferences.instantAlerts.earlyWarningPush.includeStudentNames,
          items: [
            { studentName: 'ด.ช. ธีรภัทร ยอดเยี่ยม', severity: 'high', reason: 'ขาดเรียน 4 ครั้งใน 7 วัน (เกณฑ์ 3)' },
            { studentName: 'ด.ญ. กานดา วงศ์สุวรรณ', severity: 'medium', reason: 'คะแนนเฉลี่ย 42.5% ต่ำกว่าเกณฑ์ 50%' },
          ],
          schoolName,
          summaryOnly: preferences.summaryOnly,
        },
        design,
      );
    }

    if (previewTab === 'nudge') {
      return buildSmartNudgeMessage(
        {
          classroomNames: homeroomClassroomNames.length ? homeroomClassroomNames : [roomLabel],
          dateStr: todayDateStr,
          schoolName,
        },
        design,
      );
    }

    if (previewTab === 'evening') {
      return buildEveningDigestMessage(
        {
          absentCount: 1,
          attendanceRounds: 3,
          dateStr: todayDateStr,
          depositTotal: 1450,
          earlyWarningCount: 2,
          highRiskCount: 1,
          includeAttendance: preferences.eveningDigest.includeAttendance,
          includeEarlyWarning: preferences.eveningDigest.includeEarlyWarning,
          includeSavings: preferences.eveningDigest.includeSavings,
          lateCount: 2,
          saverCount: 18,
          schoolName,
        },
        design,
      );
    }

    if (previewTab === 'leaderboard') {
      return weeklyLeaderboardSampleText;
    }

    const activeCustom = preferences.customReminders[0] || {
      id: 'sample',
      enabled: true,
      title: 'ตรวจเวรและบันทึกออมประจำวัน',
      message: 'อย่าลืมสรุปยอดเงินออมห้อง {โรงเรียน} ประจำวันที่ {วันที่}',
      time: '15:30',
      weekdays: [1, 2, 3, 4, 5],
    };
    const iso = ((new Date(`${todayDateStr}T12:00:00+07:00`).getUTCDay() + 6) % 7) + 1;
    return buildCustomReminderMessage(
      activeCustom,
      {
        dateStr: todayDateStr,
        schoolName,
        thaiDayName: THAI_WEEKDAY_BY_ISO[iso] || 'จันทร์',
      },
      design,
    );
  }, [
    homeroomClassroomNames,
    preferences,
    previewTab,
    sampleCalendarItems,
    sampleLesson,
    schoolName,
    teachingClassroomNames,
    todayDateStr,
    todayLessons,
    weeklyLeaderboardSampleText,
  ]);

  function applyPreset(preset: 'homeroom' | 'minimal' | 'off') {
    onUpdate((current) => {
      if (preset === 'homeroom') {
        return {
          ...current,
          morningDigest: {
            ...current.morningDigest,
            enabled: true,
            time: '06:00',
            weekdays: [1, 2, 3, 4, 5],
            skipHolidays: true,
            scheduleScope: 'my_timetable',
            includeSchedule: true,
            includeCalendar: true,
            includeTasks: true,
          },
          classReminder: {
            ...current.classReminder,
            enabled: true,
            leadMinutes: 60,
            scheduleScope: 'my_timetable',
          },
          calendar: {
            ...current.calendar,
            enabled: true,
            reminderTime: '17:30',
            includeToday: false,
            advanceDays: [1],
            fridayPreviewForMonday: true,
          },
          attendance: {
            ...current.attendance,
            homeroomEnabled: true,
          },
          instantAlerts: {
            ...current.instantAlerts,
            attendanceDetailLevel: 'absent_late_names',
            savingsMode: 'every_batch',
            earlyWarningPush: {
              ...current.instantAlerts.earlyWarningPush,
              enabled: true,
              minSeverity: 'high',
              onlyNewToday: true,
            },
          },
          smartNudge: {
            uncheckedAttendance: {
              ...current.smartNudge.uncheckedAttendance,
              enabled: true,
              time: '09:30',
              skipHolidays: true,
            },
          },
        };
      }
      if (preset === 'minimal') {
        return {
          ...current,
          morningDigest: {
            ...current.morningDigest,
            enabled: true,
            time: '06:30',
            scheduleScope: 'my_timetable',
            includeSchedule: true,
            includeCalendar: true,
          },
          classReminder: {
            ...current.classReminder,
            enabled: true,
            leadMinutes: 60,
            scheduleScope: 'my_timetable',
          },
          calendar: {
            ...current.calendar,
            enabled: true,
            reminderTime: '17:30',
            includeToday: false,
            advanceDays: [1],
          },
          attendance: { ...current.attendance, homeroomEnabled: false, subjectEnabled: false },
          instantAlerts: {
            ...current.instantAlerts,
            savingsMode: 'off',
            earlyWarningPush: { ...current.instantAlerts.earlyWarningPush, enabled: false },
          },
          smartNudge: {
            uncheckedAttendance: { ...current.smartNudge.uncheckedAttendance, enabled: false },
          },
          eveningDigest: { ...current.eveningDigest, enabled: false },
        };
      }
      return {
        ...current,
        morningDigest: { ...current.morningDigest, enabled: false },
        classReminder: { ...current.classReminder, enabled: false },
        calendar: { ...current.calendar, enabled: false },
        eveningDigest: { ...current.eveningDigest, enabled: false },
        weeklyLeaderboard: { ...current.weeklyLeaderboard, enabled: false },
        attendance: { ...current.attendance, homeroomEnabled: false, subjectEnabled: false },
        afterDailyBrief: false,
        instantAlerts: {
          ...current.instantAlerts,
          savingsMode: 'off',
          earlyWarningPush: { ...current.instantAlerts.earlyWarningPush, enabled: false },
        },
        smartNudge: {
          uncheckedAttendance: { ...current.smartNudge.uncheckedAttendance, enabled: false },
        },
        customReminders: current.customReminders.map((rule) => ({ ...rule, enabled: false })),
      };
    });
  }

  function toggleAdvanceDay(day: number) {
    onUpdate((current) => {
      const exists = current.calendar.advanceDays.includes(day);
      const nextDays = exists
        ? current.calendar.advanceDays.filter((item) => item !== day)
        : [...current.calendar.advanceDays, day].sort((a, b) => a - b);
      return {
        ...current,
        calendar: {
          ...current.calendar,
          advanceDays: nextDays,
        },
      };
    });
  }

  function addCustomReminder() {
    const cleanTitle = draftTitle.trim();
    if (!cleanTitle) {
      setRuleError('กรอกชื่อหัวข้อแจ้งเตือนก่อนเพิ่มครับ');
      return;
    }
    if (draftWeekdays.length === 0) {
      setRuleError('เลือกอย่างน้อย 1 วันในสัปดาห์');
      return;
    }
    if (preferences.customReminders.length >= 15) {
      setRuleError('สร้างกฎแจ้งเตือนส่วนตัวได้สูงสุด 15 รายการ');
      return;
    }

    const newRule: CustomTelegramReminder = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : `rule-${Date.now()}`,
      enabled: true,
      title: cleanTitle.slice(0, 80),
      message: draftMessage.trim().slice(0, 320),
      time: draftTime || '07:30',
      weekdays: [...draftWeekdays].sort((a, b) => a - b),
    };

    onUpdate((current) => ({
      ...current,
      customReminders: [...current.customReminders, newRule],
    }));

    setDraftTitle('');
    setDraftMessage('');
    setDraftTime('07:30');
    setDraftWeekdays([1, 2, 3, 4, 5]);
    setRuleError(null);
    setIsAddingRule(false);
  }

  function appendToken(token: string) {
    setDraftMessage((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`.slice(0, 320));
  }

  return (
    <div className="space-y-4">
      {/* Header + Dual-Scope Timetable Link + Quick Presets */}
      <div className="nexus-card flex flex-col gap-3 border border-cyan-100 bg-gradient-to-r from-cyan-50/70 via-white to-sky-50/50 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-cyan-600 text-white">
            <Sparkles size={19} />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-black text-slate-950">ตั้งค่าแจ้งเตือน Telegram 4 เสาหลัก</h3>
              <span className="rounded-full bg-cyan-100 px-2.5 py-0.5 text-[11px] font-black text-cyan-800">
                เปิดใช้งาน {activeRuleCount} กฎ
              </span>
              <Link
                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-black text-indigo-800 ring-1 ring-indigo-200 hover:bg-indigo-100"
                to="/app/dashboard?view=schedule"
              >
                <BookOpen size={11} />
                ตารางสอนส่วนตัว {totalWeeklyLessonsCount} คาบ/สัปดาห์
                <ExternalLink size={10} />
              </Link>
            </div>
            <p className="mt-0.5 text-xs font-semibold text-slate-600">
              ตรวจสอบอัตโนมัติทุก 5 นาที (05:00–21:55 น.) · แยกตารางสอนของคุณออกจากห้องประจำชั้นโดยอัตโนมัติ
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-black text-slate-500">ตั้งค่าด่วน:</span>
          <button
            className="h-8 rounded-xl bg-cyan-600 px-3 text-xs font-black text-white transition hover:bg-cyan-700"
            onClick={() => applyPreset('homeroom')}
            type="button"
          >
            โหมดครูประจำชั้นครบชุด (แนะนำ)
          </button>
          <button
            className="h-8 rounded-xl bg-white px-3 text-xs font-black text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-50"
            onClick={() => applyPreset('minimal')}
            type="button"
          >
            เฉพาะตารางสอน & งานสำคัญ
          </button>
          <button
            className="h-8 rounded-xl bg-white px-3 text-xs font-black text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-50"
            onClick={() => applyPreset('off')}
            type="button"
          >
            ปิดทั้งหมด
          </button>
        </div>
      </div>

      {/* Smart Overlap Warning Banner */}
      {hasCalendarOverlap ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 shrink-0 text-amber-600" size={18} />
            <div>
              <p className="text-xs font-black text-amber-950">
                พบการแจ้งกิจกรรม “วันนี้” ซ้ำซ้อนระหว่าง “เสา 1 สรุปเช้า” และ “เสา 3 งานสำคัญล่วงหน้า”
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-amber-800">
                แนะนำให้ “สรุปเช้า” แจ้งเรื่องของวันนี้ และให้ “เสา 3” เตือนเฉพาะล่วงหน้า 1 วันขึ้นไปเพื่อไม่ให้ส่งซ้ำครับ
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              className="h-8 rounded-xl bg-amber-600 px-3 text-xs font-black text-white transition hover:bg-amber-700"
              onClick={() =>
                onUpdate((current) => ({
                  ...current,
                  calendar: { ...current.calendar, includeToday: false },
                }))
              }
              type="button"
            >
              ให้เสา 3 เตือนเฉพาะล่วงหน้า
            </button>
            <button
              className="h-8 rounded-xl bg-white px-3 text-xs font-black text-amber-900 ring-1 ring-amber-300 transition hover:bg-amber-100"
              onClick={() =>
                onUpdate((current) => ({
                  ...current,
                  morningDigest: { ...current.morningDigest, includeCalendar: false },
                }))
              }
              type="button"
            >
              ปิดปฏิทินในสรุปเช้า
            </button>
          </div>
        </div>
      ) : null}

      {/* 4 Main Pillar Cards */}
      <div className="grid gap-4 xl:grid-cols-2">
        {/* Pillar 1: Morning Brief */}
        <article className="nexus-card flex flex-col justify-between border border-amber-100 p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-700">
                  <Sun size={20} />
                </span>
                <div>
                  <h3 className="font-black text-slate-950">1. สรุปรายวันช่วงเช้า (Morning Brief)</h3>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">
                    รู้ทันทีว่าวันนี้วันอะไร มีงานอะไร และต้องสอนกี่คาบ กี่โมงบ้าง
                  </p>
                </div>
              </div>
              <RuleSwitch
                accentClass="bg-amber-600"
                checked={preferences.morningDigest.enabled}
                label="เปิดสรุปรายวันช่วงเช้า"
                onChange={(checked) =>
                  onUpdate((current) => ({
                    ...current,
                    morningDigest: { ...current.morningDigest, enabled: checked },
                  }))
                }
              />
            </div>

            {preferences.morningDigest.enabled ? (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-black text-slate-700">
                    เวลาส่งสรุปเช้า
                    <input
                      className="mt-1 h-9 w-full rounded-xl border border-amber-200 bg-white px-3 text-xs font-black text-slate-900"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          morningDigest: { ...current.morningDigest, time: event.target.value },
                        }))
                      }
                      type="time"
                      value={preferences.morningDigest.time}
                    />
                  </label>
                  <div className="flex flex-col justify-end pb-1">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                      <input
                        checked={preferences.morningDigest.skipHolidays}
                        className="h-4 w-4 accent-amber-600"
                        onChange={(event) =>
                          onUpdate((current) => ({
                            ...current,
                            morningDigest: { ...current.morningDigest, skipHolidays: event.target.checked },
                          }))
                        }
                        type="checkbox"
                      />
                      งดส่งในวันหยุด / วันปิดเรียน
                    </label>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-black text-slate-700">วันส่งสรุปเช้า</span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {ALL_WEEKDAYS_THAI.map((day) => {
                      const active = preferences.morningDigest.weekdays.includes(day.iso);
                      return (
                        <button
                          className={`h-8 min-w-[2.4rem] rounded-lg px-2 text-xs font-black transition ${
                            active
                              ? 'bg-amber-100 text-amber-950 ring-1 ring-amber-300'
                              : 'bg-slate-50 text-slate-400 ring-1 ring-slate-200 hover:text-slate-600'
                          }`}
                          key={day.iso}
                          onClick={() =>
                            onUpdate((current) => {
                              const exists = current.morningDigest.weekdays.includes(day.iso);
                              const next = exists
                                ? current.morningDigest.weekdays.filter((d) => d !== day.iso)
                                : [...current.morningDigest.weekdays, day.iso].sort((a, b) => a - b);
                              return {
                                ...current,
                                morningDigest: {
                                  ...current.morningDigest,
                                  weekdays: next.length ? next : current.morningDigest.weekdays,
                                },
                              };
                            })
                          }
                          type="button"
                        >
                          {day.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 text-xs font-bold text-slate-700">
                  {(
                    [
                      ['includeCalendar', 'ปฏิทินวันนี้ & ใกล้ถึง'],
                      ['includeSchedule', 'ตารางสอนวันนี้'],
                      ['includeDuty', 'เวรห้องเรียนวันนี้'],
                      ['includeTasks', 'งานค้าง / เด็กเสี่ยง 360°'],
                    ] as const
                  ).map(([key, label]) => (
                    <label className="flex items-center gap-2 rounded-xl bg-amber-50/50 px-3 py-2 ring-1 ring-amber-100" key={key}>
                      <input
                        checked={preferences.morningDigest[key]}
                        className="h-4 w-4 accent-amber-600"
                        onChange={(event) =>
                          onUpdate((current) => ({
                            ...current,
                            morningDigest: { ...current.morningDigest, [key]: event.target.checked },
                          }))
                        }
                        type="checkbox"
                      />
                      {label}
                    </label>
                  ))}
                </div>

                {preferences.morningDigest.includeSchedule ? (
                  <div className="rounded-2xl bg-slate-50 p-3">
                    <span className="block text-[11px] font-black text-slate-700">ขอบเขตคาบสอนในสรุปเช้า</span>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      {(
                        [
                          ['my_timetable', 'ทุกคาบในตารางสอนฉัน (แนะนำ)'],
                          ['selected_rooms', 'เฉพาะห้องดูแลที่เลือกด้านบน'],
                        ] as const
                      ).map(([scopeKey, label]) => (
                        <button
                          className={`rounded-xl px-3 py-1.5 text-[11px] font-black transition ${
                            preferences.morningDigest.scheduleScope === scopeKey
                              ? 'bg-amber-600 text-white'
                              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                          }`}
                          key={scopeKey}
                          onClick={() =>
                            onUpdate((current) => ({
                              ...current,
                              morningDigest: { ...current.morningDigest, scheduleScope: scopeKey },
                            }))
                          }
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-500">
                ปิดอยู่ — เปิดสวิตช์ด้านบนเพื่อรับสรุปภาพรวมทุกเช้า
              </p>
            )}
          </div>
        </article>

        {/* Pillar 2: Class Schedule Lead-Time Alert */}
        <article className="nexus-card flex flex-col justify-between border border-sky-100 p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sky-100 text-sky-700">
                  <Clock3 size={20} />
                </span>
                <div>
                  <h3 className="font-black text-slate-950">2. แจ้งเตือนก่อนเข้าคาบสอน</h3>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">
                    พบ {todayLessons.length} คาบวันนี้{todayLessons.length > 0 ? ` · แรกสุด ${todayLessons[0].start} น.` : ''} · เตือนจากตารางสอนของคุณ
                  </p>
                </div>
              </div>
              <RuleSwitch
                accentClass="bg-sky-600"
                checked={preferences.classReminder.enabled}
                label="เปิดแจ้งเตือนก่อนเข้าคาบสอน"
                onChange={(checked) =>
                  onUpdate((current) => ({
                    ...current,
                    classReminder: { ...current.classReminder, enabled: checked },
                  }))
                }
              />
            </div>

            {preferences.classReminder.enabled ? (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div>
                  <span className="block text-xs font-black text-slate-700">เตือนล่วงหน้าก่อนเริ่มคาบ (นาที)</span>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {LEAD_MINUTE_PRESETS.map((minutes) => {
                      const active = preferences.classReminder.leadMinutes === minutes;
                      return (
                        <button
                          className={`h-8 rounded-xl px-3 text-xs font-black transition ${
                            active
                              ? 'bg-sky-600 text-white shadow-sm'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                          key={minutes}
                          onClick={() =>
                            onUpdate((current) => ({
                              ...current,
                              classReminder: { ...current.classReminder, leadMinutes: minutes },
                            }))
                          }
                          type="button"
                        >
                          {minutes} นาที
                        </button>
                      );
                    })}
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
                      กำหนดเอง
                      <input
                        className="h-8 w-16 rounded-xl border border-slate-200 bg-white px-2 text-center text-xs font-black text-slate-900"
                        max={180}
                        min={5}
                        onChange={(event) => {
                          const val = Math.min(180, Math.max(5, Number(event.target.value) || 60));
                          onUpdate((current) => ({
                            ...current,
                            classReminder: { ...current.classReminder, leadMinutes: val },
                          }));
                        }}
                        type="number"
                        value={preferences.classReminder.leadMinutes}
                      />
                    </label>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <span className="block text-xs font-black text-slate-700">ขอบเขตตารางสอน</span>
                    <div className="mt-1.5 flex flex-col gap-1.5">
                      {(
                        [
                          ['my_timetable', 'ทุกห้องในตารางสอนฉัน'],
                          ['selected_rooms', 'เฉพาะห้องดูแลที่เลือก'],
                        ] as const
                      ).map(([scopeKey, label]) => (
                        <button
                          className={`rounded-xl px-3 py-1.5 text-left text-[11px] font-black transition ${
                            preferences.classReminder.scheduleScope === scopeKey
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                          key={scopeKey}
                          onClick={() =>
                            onUpdate((current) => ({
                              ...current,
                              classReminder: { ...current.classReminder, scheduleScope: scopeKey },
                            }))
                          }
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="block text-xs font-black text-slate-700">ระดับรายละเอียดข้อความ</span>
                    <div className="mt-1.5 flex flex-col gap-1.5">
                      {(
                        [
                          ['minimal', 'สั้นกระชับ (วิชา · ห้อง)'],
                          ['standard', 'มาตรฐาน (รหัสวิชา · วันที่)'],
                        ] as const
                      ).map(([levelKey, label]) => (
                        <button
                          className={`rounded-xl px-3 py-1.5 text-left text-[11px] font-black transition ${
                            preferences.classReminder.detailLevel === levelKey
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                          key={levelKey}
                          onClick={() =>
                            onUpdate((current) => ({
                              ...current,
                              classReminder: { ...current.classReminder, detailLevel: levelKey },
                            }))
                          }
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-black text-slate-700">วันที่มีผลแจ้งเตือน</span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {ALL_WEEKDAYS_THAI.map((day) => {
                      const selected = preferences.classReminder.activeDays.includes(day.dayName);
                      return (
                        <button
                          className={`h-8 min-w-[2.4rem] rounded-lg px-2 text-xs font-black transition ${
                            selected
                              ? 'bg-sky-100 text-sky-900 ring-1 ring-sky-300'
                              : 'bg-slate-50 text-slate-400 ring-1 ring-slate-200 hover:text-slate-600'
                          }`}
                          key={day.dayName}
                          onClick={() =>
                            onUpdate((current) => {
                              const exists = current.classReminder.activeDays.includes(day.dayName);
                              const nextDays = exists
                                ? current.classReminder.activeDays.filter((item) => item !== day.dayName)
                                : [...current.classReminder.activeDays, day.dayName];
                              return {
                                ...current,
                                classReminder: {
                                  ...current.classReminder,
                                  activeDays: nextDays.length ? nextDays : current.classReminder.activeDays,
                                },
                              };
                            })
                          }
                          type="button"
                        >
                          {day.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-1.5 rounded-2xl bg-slate-50/90 p-3 text-xs font-bold text-slate-700">
                  <label className="flex items-center gap-2">
                    <input
                      checked={preferences.classReminder.skipHolidays}
                      className="h-4 w-4 accent-sky-600"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          classReminder: { ...current.classReminder, skipHolidays: event.target.checked },
                        }))
                      }
                      type="checkbox"
                    />
                    ข้ามวันหยุด / วันปิดเรียนในปฏิทินอัตโนมัติ
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      checked={preferences.classReminder.includeSubstitute}
                      className="h-4 w-4 accent-sky-600"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          classReminder: { ...current.classReminder, includeSubstitute: event.target.checked },
                        }))
                      }
                      type="checkbox"
                    />
                    แสดงชื่อครูสอนแทน (ถ้ามีการบันทึกในตาราง)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      checked={preferences.classReminder.onlyMyTeacherName}
                      className="h-4 w-4 accent-sky-600"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          classReminder: { ...current.classReminder, onlyMyTeacherName: event.target.checked },
                        }))
                      }
                      type="checkbox"
                    />
                    แจ้งเฉพาะคาบที่ระบุชื่อครูผู้สอนตรงกับชื่อบัญชีฉัน
                  </label>
                </div>
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-500">
                ปิดอยู่ — เปิดสวิตช์ด้านบนเพื่อรับแจ้งเตือนก่อนเข้าคาบทุกห้องที่คุณสอน
              </p>
            )}
          </div>
        </article>

        {/* Pillar 3: Important Events Advance Reminder */}
        <article className="nexus-card flex flex-col justify-between border border-emerald-100 p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-emerald-700">
                  <CalendarDays size={20} />
                </span>
                <div>
                  <h3 className="font-black text-slate-950">3. แจ้งเตือนล่วงหน้างานสำคัญ</h3>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">
                    เตือนเตรียมความพร้อมก่อนวันงาน (14 วันข้างหน้ามี {groupedUpcomingCalendarCount} รายการ · ไม่ส่งวันที่ไม่มีงาน)
                  </p>
                </div>
              </div>
              <RuleSwitch
                accentClass="bg-emerald-600"
                checked={preferences.calendar.enabled}
                label="เปิดแจ้งเตือนล่วงหน้างานสำคัญ"
                onChange={(checked) =>
                  onUpdate((current) => ({
                    ...current,
                    calendar: { ...current.calendar, enabled: checked },
                  }))
                }
              />
            </div>

            {preferences.calendar.enabled ? (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-black text-slate-700">
                    เวลาส่งแจ้งเตือนล่วงหน้า
                    <input
                      className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-900"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          calendar: { ...current.calendar, reminderTime: event.target.value },
                        }))
                      }
                      type="time"
                      value={preferences.calendar.reminderTime}
                    />
                  </label>

                  <div className="flex flex-col justify-end gap-1.5 pb-0.5 text-xs font-bold text-slate-700">
                    <label className="flex items-center gap-2">
                      <input
                        checked={preferences.calendar.fridayPreviewForMonday}
                        className="h-4 w-4 accent-emerald-600"
                        onChange={(event) =>
                          onUpdate((current) => ({
                            ...current,
                            calendar: { ...current.calendar, fridayPreviewForMonday: event.target.checked },
                          }))
                        }
                        type="checkbox"
                      />
                      งานวันจันทร์ ให้เตือนวันศุกร์ด้วย
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        checked={preferences.calendar.includeNotes}
                        className="h-4 w-4 accent-emerald-600"
                        onChange={(event) =>
                          onUpdate((current) => ({
                            ...current,
                            calendar: { ...current.calendar, includeNotes: event.target.checked },
                          }))
                        }
                        type="checkbox"
                      />
                      แนบหมายเหตุกิจกรรม (ถ้ามี)
                    </label>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-black text-slate-700">ระยะเวลาเตือนล่วงหน้า (เลือกได้หลายระยะ)</span>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {ADVANCE_DAY_OPTIONS.map((days) => {
                      const active = preferences.calendar.advanceDays.includes(days);
                      return (
                        <button
                          className={`h-8 rounded-xl px-3 text-xs font-black transition ${
                            active
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                          key={days}
                          onClick={() => toggleAdvanceDay(days)}
                          type="button"
                        >
                          {days === 1 ? 'ล่วงหน้า 1 วัน (พรุ่งนี้)' : `ล่วงหน้า ${days} วัน`}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-black text-slate-700">ประเภทงานสำคัญที่ต้องการเตือน</span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {ALL_CALENDAR_EVENT_FILTERS.map((evType) => {
                      const active = preferences.calendar.eventTypes.includes(evType.key);
                      return (
                        <button
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-black transition ${
                            active
                              ? 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300'
                              : 'bg-slate-50 text-slate-400 ring-1 ring-slate-200 hover:text-slate-600'
                          }`}
                          key={evType.key}
                          onClick={() =>
                            onUpdate((current) => {
                              const exists = current.calendar.eventTypes.includes(evType.key);
                              const next = exists
                                ? current.calendar.eventTypes.filter((item) => item !== evType.key)
                                : [...current.calendar.eventTypes, evType.key];
                              return {
                                ...current,
                                calendar: {
                                  ...current.calendar,
                                  eventTypes: next.length ? next : current.calendar.eventTypes,
                                },
                              };
                            })
                          }
                          type="button"
                        >
                          {evType.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700">
                  <input
                    checked={preferences.calendar.includeToday}
                    className="h-4 w-4 accent-emerald-600"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        calendar: { ...current.calendar, includeToday: event.target.checked },
                      }))
                    }
                    type="checkbox"
                  />
                  รวมกิจกรรมของ “วันนี้” ด้วย (ปิดไว้หากรับในสรุปเช้าแล้ว)
                </label>
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-500">
                ปิดอยู่ — เปิดสวิตช์ด้านบนเพื่อรับเตือนล่วงหน้า 1 วันก่อนงานสำคัญ/วันสอบ/กำหนดส่งงาน
              </p>
            )}
          </div>
        </article>

        {/* Pillar 4: Instant Triggers & Statistical Risk Push */}
        <article className="nexus-card flex flex-col justify-between border border-teal-100 p-5">
          <div className="space-y-3.5">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-teal-100 text-teal-700">
                <CalendarCheck size={20} />
              </span>
              <div>
                <h3 className="font-black text-slate-950">4. แจ้งเตือนทันทีหลังบันทึก & เด็กเสี่ยงตามสถิติ</h3>
                <p className="mt-0.5 text-xs font-semibold text-slate-500">
                  ตั้งระดับรายละเอียดเช็กชื่อ โหมดแจ้งเตือนเงินออม (กันสแปม) และผลวิเคราะห์เด็กเสี่ยง
                </p>
              </div>
            </div>

            {/* 4.1 Attendance */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-900">✅ หลังบันทึกเช็กชื่อ</span>
                <div className="flex flex-wrap gap-2 text-[11px] font-bold text-slate-700">
                  <label className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 ring-1 ring-slate-200">
                    <input
                      checked={preferences.attendance.homeroomEnabled}
                      className="h-3.5 w-3.5 accent-teal-600"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          attendance: { ...current.attendance, homeroomEnabled: event.target.checked },
                        }))
                      }
                      type="checkbox"
                    />
                    ประจำชั้น
                  </label>
                  <label className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 ring-1 ring-slate-200">
                    <input
                      checked={preferences.attendance.subjectEnabled}
                      className="h-3.5 w-3.5 accent-teal-600"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          attendance: { ...current.attendance, subjectEnabled: event.target.checked },
                        }))
                      }
                      type="checkbox"
                    />
                    รายคาบ
                  </label>
                  <label className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 ring-1 ring-slate-200">
                    <input
                      checked={preferences.afterDailyBrief}
                      className="h-3.5 w-3.5 accent-teal-600"
                      onChange={(event) =>
                        onUpdate((current) => ({ ...current, afterDailyBrief: event.target.checked }))
                      }
                      type="checkbox"
                    />
                    สรุปประจำวัน
                  </label>
                </div>
              </div>

              {preferences.attendance.homeroomEnabled || preferences.attendance.subjectEnabled ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {(
                    [
                      ['summary_only', 'ตัวเลขอย่างเดียว'],
                      ['absent_late_names', 'เฉพาะชื่อคนขาด·สาย·ลา (แนะนำ)'],
                      ['full_roster', 'รายชื่อครบทุกคน'],
                    ] as Array<[AttendanceDetailLevel, string]>
                  ).map(([level, label]) => (
                    <button
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-black transition ${
                        preferences.instantAlerts.attendanceDetailLevel === level
                          ? 'bg-teal-700 text-white'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                      }`}
                      key={level}
                      onClick={() =>
                        onUpdate((current) => ({
                          ...current,
                          instantAlerts: { ...current.instantAlerts, attendanceDetailLevel: level },
                        }))
                      }
                      type="button"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* 4.2 Savings */}
            <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-emerald-950">💰 หลังบันทึกเงินออม</span>
                <select
                  aria-label="โหมดแจ้งเตือนเงินออม"
                  className="h-8 rounded-lg border border-emerald-200 bg-white px-2.5 text-[11px] font-black text-slate-800"
                  onChange={(event) => {
                    const nextMode = event.target.value as SavingsAlertMode;
                    onUpdate((current) => ({
                      ...current,
                      afterSavings: nextMode === 'every_batch' || nextMode === 'anomaly_or_withdrawal',
                      instantAlerts: { ...current.instantAlerts, savingsMode: nextMode },
                    }));
                  }}
                  value={preferences.instantAlerts.savingsMode}
                >
                  <option value="off">ปิดการแจ้งเตือนเงินออม</option>
                  <option value="every_batch">สรุปรอบที่บันทึก (ส่ง 1 ข้อความต่อชุด)</option>
                  <option value="anomaly_or_withdrawal">เฉพาะรายการถอน / ยอดสูงกว่าเกณฑ์</option>
                  <option value="daily_evening_only">รวมส่งในสรุปท้ายวันอย่างเดียว</option>
                </select>
              </div>
              {preferences.instantAlerts.savingsMode === 'anomaly_or_withdrawal' ? (
                <label className="mt-2.5 flex items-center gap-2 text-[11px] font-bold text-emerald-900">
                  เตือนเมื่อรายการฝาก/ถอนตั้งแต่
                  <input
                    className="h-8 w-24 rounded-lg border border-emerald-200 bg-white px-2 text-center text-xs font-black text-slate-900"
                    max={1_000_000}
                    min={1}
                    onChange={(event) => {
                      const val = Math.min(1_000_000, Math.max(1, Number(event.target.value) || 500));
                      onUpdate((current) => ({
                        ...current,
                        instantAlerts: { ...current.instantAlerts, savingsAnomalyThreshold: val },
                      }));
                    }}
                    type="number"
                    value={preferences.instantAlerts.savingsAnomalyThreshold}
                  />
                  บาทขึ้นไป
                </label>
              ) : null}
            </div>

            {/* 4.3 Early Warning Push */}
            <div className="rounded-2xl border border-rose-100 bg-rose-50/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-rose-950">🚨 เด็กที่ต้องติดตามตามสถิติ (Early Warning)</span>
                <RuleSwitch
                  accentClass="bg-rose-600"
                  checked={preferences.instantAlerts.earlyWarningPush.enabled}
                  label="เปิดแจ้งเตือนเด็กเสี่ยงตามสถิติ"
                  onChange={(checked) =>
                    onUpdate((current) => ({
                      ...current,
                      instantAlerts: {
                        ...current.instantAlerts,
                        earlyWarningPush: { ...current.instantAlerts.earlyWarningPush, enabled: checked },
                      },
                    }))
                  }
                />
              </div>
              {preferences.instantAlerts.earlyWarningPush.enabled ? (
                <div className="mt-2.5 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['high', 'เฉพาะระดับวิกฤต (High)'],
                        ['medium', 'ทุกระดับ (Medium + High)'],
                      ] as const
                    ).map(([sev, label]) => (
                      <button
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-black transition ${
                          preferences.instantAlerts.earlyWarningPush.minSeverity === sev
                            ? 'bg-rose-600 text-white'
                            : 'bg-white text-slate-600 ring-1 ring-slate-200'
                        }`}
                        key={sev}
                        onClick={() =>
                          onUpdate((current) => ({
                            ...current,
                            instantAlerts: {
                              ...current.instantAlerts,
                              earlyWarningPush: { ...current.instantAlerts.earlyWarningPush, minSeverity: sev },
                            },
                          }))
                        }
                        type="button"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] font-bold text-slate-700">
                    <label className="flex items-center gap-1.5">
                      <input
                        checked={preferences.instantAlerts.earlyWarningPush.onlyNewToday}
                        className="h-3.5 w-3.5 accent-rose-600"
                        onChange={(event) =>
                          onUpdate((current) => ({
                            ...current,
                            instantAlerts: {
                              ...current.instantAlerts,
                              earlyWarningPush: {
                                ...current.instantAlerts.earlyWarningPush,
                                onlyNewToday: event.target.checked,
                              },
                            },
                          }))
                        }
                        type="checkbox"
                      />
                      เฉพาะสัญญาณใหม่วันนี้
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        checked={preferences.instantAlerts.earlyWarningPush.includeStudentNames}
                        className="h-3.5 w-3.5 accent-rose-600"
                        onChange={(event) =>
                          onUpdate((current) => ({
                            ...current,
                            instantAlerts: {
                              ...current.instantAlerts,
                              earlyWarningPush: {
                                ...current.instantAlerts.earlyWarningPush,
                                includeStudentNames: event.target.checked,
                              },
                            },
                          }))
                        }
                        type="checkbox"
                      />
                      แสดงรายชื่อในแชต (เมื่อปิดโหมดความเป็นส่วนตัว)
                    </label>
                  </div>
                </div>
              ) : (
                <p className="mt-1.5 text-[11px] font-semibold text-slate-500">
                  ส่งสรุปทันทีเมื่อรอบประเมินอัตโนมัติ (06:00 / 16:30 น.) พบเด็กเสี่ยงใหม่
                </p>
              )}
            </div>
          </div>
        </article>
      </div>

      {/* Collapsible Extras: Smart Nudge, Evening Digest, Weekly Leaderboard, Custom Reminders */}
      <article className="nexus-card overflow-hidden border border-violet-100">
        <button
          aria-expanded={isExtrasExpanded}
          className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-slate-50/70 sm:p-5"
          onClick={() => setIsExtrasExpanded((prev) => !prev)}
          type="button"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-violet-100 text-violet-700">
              <Bell size={18} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-black text-slate-950">ส่วนเสริมอัจฉริยะ (เตือนกันลืม · สรุปท้ายวัน · ดาวความดี · กฎส่วนตัว)</h3>
                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-black text-violet-800">
                  เปิดใช้งาน {extrasActiveCount} รายการ
                </span>
              </div>
              <p className="mt-0.5 text-xs font-semibold text-slate-500">
                เตือนเมื่อลืมเช็กชื่อประจำวัน, สรุปปิดท้ายวันตอนเย็น, Top 3 ดาวความดีทุกศุกร์ และกฎเตือนงานส่วนตัว
              </p>
            </div>
          </div>
          <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-slate-100 px-3 text-xs font-black text-slate-700">
            {isExtrasExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            {isExtrasExpanded ? 'ย่อ' : 'ตั้งค่าส่วนเสริม'}
          </span>
        </button>

        {isExtrasExpanded ? (
          <div className="space-y-4 border-t border-slate-100 p-4 sm:p-5">
            <div className="grid gap-4 lg:grid-cols-3">
              {/* Smart Nudge */}
              <div className="rounded-2xl border border-cyan-100 bg-cyan-50/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-cyan-950">📌 เตือนกันลืมเช็กชื่อ (Smart Nudge)</span>
                  <RuleSwitch
                    accentClass="bg-cyan-600"
                    checked={preferences.smartNudge.uncheckedAttendance.enabled}
                    label="เปิดเตือนกันลืมเช็กชื่อ"
                    onChange={(checked) =>
                      onUpdate((current) => ({
                        ...current,
                        smartNudge: {
                          uncheckedAttendance: { ...current.smartNudge.uncheckedAttendance, enabled: checked },
                        },
                      }))
                    }
                  />
                </div>
                <p className="mt-1 text-[11px] font-semibold text-slate-500">
                  เตือนเฉพาะวันที่ยังไม่บันทึกเช็กชื่อห้องดูแล (ถ้าเช็กแล้วจะไม่ส่ง)
                </p>
                {preferences.smartNudge.uncheckedAttendance.enabled ? (
                  <div className="mt-3 space-y-2">
                    <input
                      aria-label="เวลาเตือนกันลืมเช็กชื่อ"
                      className="h-9 w-full rounded-lg border border-cyan-200 bg-white px-2.5 text-xs font-black text-slate-900"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          smartNudge: {
                            uncheckedAttendance: {
                              ...current.smartNudge.uncheckedAttendance,
                              time: event.target.value,
                            },
                          },
                        }))
                      }
                      type="time"
                      value={preferences.smartNudge.uncheckedAttendance.time}
                    />
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                      <input
                        checked={preferences.smartNudge.uncheckedAttendance.skipHolidays}
                        className="h-3.5 w-3.5 accent-cyan-600"
                        onChange={(event) =>
                          onUpdate((current) => ({
                            ...current,
                            smartNudge: {
                              uncheckedAttendance: {
                                ...current.smartNudge.uncheckedAttendance,
                                skipHolidays: event.target.checked,
                              },
                            },
                          }))
                        }
                        type="checkbox"
                      />
                      งดเตือนในวันหยุด/วันปิดเรียน
                    </label>
                  </div>
                ) : null}
              </div>

              {/* Evening Digest */}
              <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-indigo-950">🌆 สรุปท้ายวัน (Evening Digest)</span>
                  <RuleSwitch
                    accentClass="bg-indigo-600"
                    checked={preferences.eveningDigest.enabled}
                    label="เปิดสรุปท้ายวัน"
                    onChange={(checked) =>
                      onUpdate((current) => ({
                        ...current,
                        eveningDigest: { ...current.eveningDigest, enabled: checked },
                      }))
                    }
                  />
                </div>
                <p className="mt-1 text-[11px] font-semibold text-slate-500">
                  สรุปยอดเช็กชื่อ เงินออม และสัญญาณค้างดูแลช่วงเย็น
                </p>
                {preferences.eveningDigest.enabled ? (
                  <>
                    <input
                      aria-label="เวลาส่งสรุปท้ายวัน"
                      className="mt-3 h-9 w-full rounded-lg border border-indigo-200 bg-white px-2.5 text-xs font-black text-slate-900"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          eveningDigest: { ...current.eveningDigest, time: event.target.value },
                        }))
                      }
                      type="time"
                      value={preferences.eveningDigest.time}
                    />
                    <div className="mt-2.5 space-y-1.5 text-[11px] font-bold text-slate-700">
                      {(
                        [
                          ['includeAttendance', 'ผลเช็กชื่อวันนี้'],
                          ['includeSavings', 'ยอดเงินออมวันนี้'],
                          ['includeEarlyWarning', 'สัญญาณเสี่ยงค้างดูแล'],
                        ] as const
                      ).map(([key, label]) => (
                        <label className="flex items-center gap-1.5" key={key}>
                          <input
                            checked={preferences.eveningDigest[key]}
                            className="h-3.5 w-3.5 accent-indigo-600"
                            onChange={(event) =>
                              onUpdate((current) => ({
                                ...current,
                                eveningDigest: { ...current.eveningDigest, [key]: event.target.checked },
                              }))
                            }
                            type="checkbox"
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>

              {/* Weekly Leaderboard */}
              <div className="rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/70 to-orange-50/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-black text-amber-950">
                    <Award className="text-amber-600" size={16} />
                    Top 3 ดาวความดีรายสัปดาห์
                  </span>
                  <RuleSwitch
                    accentClass="bg-amber-600"
                    checked={preferences.weeklyLeaderboard.enabled}
                    label="เปิดสรุป Top 3 ดาวความดีประจำสัปดาห์"
                    onChange={(checked) =>
                      onUpdate((current) => ({
                        ...current,
                        weeklyLeaderboard: { ...current.weeklyLeaderboard, enabled: checked },
                      }))
                    }
                  />
                </div>
                <p className="mt-1 text-[11px] font-semibold text-slate-500">
                  สรุปดาวความดีสะสมประจำสัปดาห์ของห้องในความดูแล
                </p>
                {preferences.weeklyLeaderboard.enabled ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <select
                      aria-label="วันส่งสรุปอันดับความดี"
                      className="h-9 rounded-lg border border-amber-200 bg-white px-2 text-xs font-bold text-slate-800"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          weeklyLeaderboard: { ...current.weeklyLeaderboard, dayOfWeek: Number(event.target.value) },
                        }))
                      }
                      value={preferences.weeklyLeaderboard.dayOfWeek}
                    >
                      {ALL_WEEKDAYS_THAI.map((day) => (
                        <option key={day.iso} value={day.iso}>
                          ทุกวัน{day.label}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="เวลาส่งสรุปอันดับความดี"
                      className="h-9 rounded-lg border border-amber-200 bg-white px-2 text-xs font-bold text-slate-800"
                      onChange={(event) =>
                        onUpdate((current) => ({
                          ...current,
                          weeklyLeaderboard: { ...current.weeklyLeaderboard, time: event.target.value },
                        }))
                      }
                      type="time"
                      value={preferences.weeklyLeaderboard.time}
                    />
                  </div>
                ) : null}
              </div>
            </div>

            {/* Custom Personal Reminders */}
            <div className="rounded-2xl border border-violet-100 bg-violet-50/30 p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="text-xs font-black text-slate-950">
                    🔔 กฎแจ้งเตือนส่วนตัว ({preferences.customReminders.length}/15 รายการ)
                  </span>
                  <p className="text-[11px] font-semibold text-slate-500">
                    ตั้งเตือนงานประจำของครูเอง เช่น ส่งแผนการสอน ตรวจเวร หรือนัดหมายส่วนตัว
                  </p>
                </div>
                <button
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-violet-600 px-3 text-xs font-black text-white transition hover:bg-violet-700"
                  onClick={() => {
                    setIsAddingRule((prev) => !prev);
                    setRuleError(null);
                  }}
                  type="button"
                >
                  <Plus size={14} />
                  {isAddingRule ? 'ปิดฟอร์ม' : 'เพิ่มกฎใหม่'}
                </button>
              </div>

              {isAddingRule ? (
                <div className="mt-3 space-y-2.5 rounded-2xl border border-violet-200 bg-white p-3.5">
                  <div className="grid gap-2 sm:grid-cols-[1fr_130px]">
                    <input
                      className="h-10 rounded-xl border border-violet-200 bg-white px-3 text-xs font-bold text-slate-900"
                      maxLength={80}
                      onChange={(event) => setDraftTitle(event.target.value)}
                      placeholder="หัวข้อเตือน เช่น สรุปเงินออมส่งฝ่ายการเงิน"
                      type="text"
                      value={draftTitle}
                    />
                    <input
                      aria-label="เวลาแจ้งเตือนกฎส่วนตัว"
                      className="h-10 rounded-xl border border-violet-200 bg-white px-2.5 text-xs font-bold text-slate-900"
                      onChange={(event) => setDraftTime(event.target.value)}
                      type="time"
                      value={draftTime}
                    />
                  </div>
                  <textarea
                    className="min-h-[60px] w-full rounded-xl border border-violet-200 bg-white p-2.5 text-xs font-semibold text-slate-800"
                    maxLength={320}
                    onChange={(event) => setDraftMessage(event.target.value)}
                    placeholder="รายละเอียดสั้นๆ (ไม่บังคับ) เช่น รวบรวมยอดออมประจำวัน {วันที่}"
                    value={draftMessage}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] font-bold text-slate-500">แทรกตัวแปร:</span>
                      {['{วันที่}', '{วัน}', '{โรงเรียน}'].map((token) => (
                        <button
                          className="rounded-lg bg-violet-50 px-2 py-1 text-[11px] font-black text-violet-700 ring-1 ring-violet-200 hover:bg-violet-100"
                          key={token}
                          onClick={() => appendToken(token)}
                          type="button"
                        >
                          {token}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700"
                        onClick={() => setDraftWeekdays([1, 2, 3, 4, 5])}
                        type="button"
                      >
                        จ.–ศ.
                      </button>
                      <button
                        className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700"
                        onClick={() => setDraftWeekdays([1, 2, 3, 4, 5, 6, 7])}
                        type="button"
                      >
                        ทุกวัน
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1">
                      {ALL_WEEKDAYS_THAI.map((day) => {
                        const active = draftWeekdays.includes(day.iso);
                        return (
                          <button
                            className={`h-8 w-9 rounded-lg text-[11px] font-black ${
                              active
                                ? 'bg-violet-600 text-white'
                                : 'bg-white text-slate-500 ring-1 ring-slate-200'
                            }`}
                            key={day.iso}
                            onClick={() =>
                              setDraftWeekdays((prev) =>
                                prev.includes(day.iso) ? prev.filter((item) => item !== day.iso) : [...prev, day.iso],
                              )
                            }
                            type="button"
                          >
                            {day.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      className="inline-flex h-9 items-center gap-1 rounded-xl bg-slate-900 px-3.5 text-xs font-black text-white hover:bg-slate-800"
                      onClick={addCustomReminder}
                      type="button"
                    >
                      <Plus size={14} />
                      เพิ่มในรายการ
                    </button>
                  </div>
                  {ruleError ? <p className="text-xs font-bold text-rose-600">{ruleError}</p> : null}
                </div>
              ) : null}

              {preferences.customReminders.length > 0 ? (
                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  {preferences.customReminders.map((rule) => (
                    <div
                      className={`flex items-start justify-between gap-3 rounded-xl border p-3 transition ${
                        rule.enabled ? 'border-violet-100 bg-white' : 'border-slate-100 bg-slate-50/60 opacity-75'
                      }`}
                      key={rule.id}
                    >
                      <label className="flex min-w-0 flex-1 items-start gap-2.5">
                        <input
                          checked={rule.enabled}
                          className="mt-0.5 h-4 w-4 accent-violet-600"
                          onChange={(event) =>
                            onUpdate((current) => ({
                              ...current,
                              customReminders: current.customReminders.map((item) =>
                                item.id === rule.id ? { ...item, enabled: event.target.checked } : item,
                              ),
                            }))
                          }
                          type="checkbox"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-black text-slate-900">{rule.title}</span>
                          {rule.message ? (
                            <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-500">
                              {rule.message}
                            </span>
                          ) : null}
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-black text-violet-800">
                            {formatWeekdayShortList(rule.weekdays)} · {rule.time} น.
                          </span>
                        </span>
                      </label>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          aria-label={`ทดสอบส่ง ${rule.title}`}
                          className="grid h-8 w-8 place-items-center rounded-lg bg-slate-50 text-slate-600 hover:bg-violet-50 hover:text-violet-700 disabled:opacity-40"
                          disabled={!canSendNow}
                          onClick={() => {
                            const iso = ((new Date(`${todayDateStr}T12:00:00+07:00`).getUTCDay() + 6) % 7) + 1;
                            const body = buildCustomReminderMessage(
                              rule,
                              {
                                dateStr: todayDateStr,
                                schoolName,
                                thaiDayName: THAI_WEEKDAY_BY_ISO[iso] || 'จันทร์',
                              },
                              preferences.messageDesign,
                            );
                            void onSendPreviewMessage(`ทดสอบ: ${rule.title}`, body);
                          }}
                          title="ทดสอบส่งเข้า Telegram"
                          type="button"
                        >
                          <Send size={13} />
                        </button>
                        <button
                          aria-label={`ลบ ${rule.title}`}
                          className="grid h-8 w-8 place-items-center rounded-lg bg-slate-50 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          onClick={() =>
                            onUpdate((current) => ({
                              ...current,
                              customReminders: current.customReminders.filter((item) => item.id !== rule.id),
                            }))
                          }
                          title="ลบรายการนี้"
                          type="button"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </article>

      {/* Collapsible Message Design & Unified Live Preview */}
      <article className="nexus-card overflow-hidden border border-slate-200">
        <button
          aria-expanded={isDesignExpanded}
          className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-slate-50/70 sm:p-5"
          onClick={() => setIsDesignExpanded((prev) => !prev)}
          type="button"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-900 text-white">
              <Eye size={17} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-black text-slate-950">ปรับแต่งรูปแบบข้อความ & ดูตัวอย่างจริงทุกหมวด</h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-700">
                  {preferences.messageDesign.density === 'compact' ? 'กระชับ' : 'มาตรฐาน'}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-700">
                  {preferences.messageDesign.showEmoji ? 'มี Emoji' : 'ไม่มี Emoji'}
                </span>
                {preferences.summaryOnly ? (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-800">
                    ซ่อนชื่อนักเรียน
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs font-semibold text-slate-500">
                ปรับความกระชับ ความเป็นส่วนตัว และทดลองส่งข้อความตัวอย่างเข้า Telegram ของทุกหมวดได้ที่นี่
              </p>
            </div>
          </div>
          <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-slate-100 px-3 text-xs font-black text-slate-700">
            {isDesignExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            {isDesignExpanded ? 'ย่อ' : 'ปรับแต่ง & ดูตัวอย่าง'}
          </span>
        </button>

        {isDesignExpanded ? (
          <div className="grid gap-5 border-t border-slate-100 p-4 sm:p-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div>
                <span className="block text-xs font-black text-slate-700">ระดับรายละเอียดของข้อความ</span>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {(
                    [
                      ['compact', 'กระชับ (แนะนำ)', 'อ่านไว 3–6 บรรทัด'],
                      ['standard', 'มาตรฐาน', 'แสดงวันที่/รายละเอียดเพิ่ม'],
                    ] as const
                  ).map(([key, title, desc]) => {
                    const active = preferences.messageDesign.density === key;
                    return (
                      <button
                        className={`rounded-xl border p-2.5 text-left transition ${
                          active
                            ? 'border-cyan-500 bg-cyan-50 text-cyan-950 shadow-xs'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                        key={key}
                        onClick={() =>
                          onUpdate((current) => ({
                            ...current,
                            messageDesign: { ...current.messageDesign, density: key },
                          }))
                        }
                        type="button"
                      >
                        <span className="block text-xs font-black">{title}</span>
                        <span className="block text-[10px] font-semibold text-slate-500">{desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 text-xs font-bold text-slate-700">
                <label className="flex items-center gap-2 rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                  <input
                    checked={preferences.messageDesign.showEmoji}
                    className="h-4 w-4 accent-cyan-600"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        messageDesign: { ...current.messageDesign, showEmoji: event.target.checked },
                      }))
                    }
                    type="checkbox"
                  />
                  ใส่ไอคอนหัวข้อ (Emoji)
                </label>
                <label className="flex items-center gap-2 rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                  <input
                    checked={preferences.messageDesign.showSchoolName}
                    className="h-4 w-4 accent-cyan-600"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        messageDesign: { ...current.messageDesign, showSchoolName: event.target.checked },
                      }))
                    }
                    type="checkbox"
                  />
                  แสดงชื่อโรงเรียนนำหน้า
                </label>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="text-xs font-black text-slate-700">
                  ข้อความหัวข้อนำหน้า (ไม่บังคับ)
                  <input
                    className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900"
                    maxLength={60}
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        messageDesign: { ...current.messageDesign, headerPrefix: event.target.value },
                      }))
                    }
                    placeholder="เช่น 📌 บันทึกช่วยจำครู"
                    type="text"
                    value={preferences.messageDesign.headerPrefix}
                  />
                </label>
                <label className="text-xs font-black text-slate-700">
                  คำลงท้ายสั้นๆ (ไม่บังคับ)
                  <input
                    className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900"
                    maxLength={120}
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        messageDesign: { ...current.messageDesign, footerText: event.target.value },
                      }))
                    }
                    placeholder="เช่น ขอให้สอนสนุกนะครับ"
                    type="text"
                    value={preferences.messageDesign.footerText}
                  />
                </label>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs font-bold text-amber-950">
                <ShieldAlert className="mt-0.5 shrink-0 text-amber-700" size={16} />
                <span>
                  <span className="flex items-center gap-2">
                    <input
                      checked={preferences.summaryOnly}
                      className="h-4 w-4 accent-amber-700"
                      onChange={(event) =>
                        onUpdate((current) => ({ ...current, summaryOnly: event.target.checked }))
                      }
                      type="checkbox"
                    />
                    โหมดความเป็นส่วนตัว: ซ่อนชื่อนักเรียนในสรุปรายงาน (เงินออม/เด็กเสี่ยง/ดาวความดี)
                  </span>
                </span>
              </label>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-[#e8f0f6] p-4">
              <div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['morning', 'สรุปเช้า'],
                      ['class', 'ก่อนเข้าคาบ'],
                      ['calendar', 'งานสำคัญล่วงหน้า'],
                      ['attendance', 'เช็กชื่อทันที'],
                      ['savings', 'เงินออม'],
                      ['early_warning', 'เด็กเสี่ยง'],
                      ['nudge', 'เตือนกันลืม'],
                      ['evening', 'สรุปเย็น'],
                      ['leaderboard', 'ดาวความดี'],
                      ['custom', 'เตือนส่วนตัว'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-black transition ${
                        previewTab === key
                          ? 'bg-slate-900 text-white'
                          : 'bg-white/90 text-slate-600 hover:bg-white'
                      }`}
                      key={key}
                      onClick={() => setPreviewTab(key)}
                      type="button"
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 rounded-2xl rounded-tl-md bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80">
                  <pre className="whitespace-pre-wrap font-sans text-xs font-semibold leading-relaxed text-slate-800">
                    {previewText}
                  </pre>
                  <div className="mt-2 flex items-center justify-end text-[10px] font-bold text-slate-400">
                    ตัวอย่างการแสดงผลบน Telegram · อ่านไว กระชับ
                  </div>
                </div>
              </div>

              <div className="mt-3 flex justify-end">
                <button
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-cyan-700 px-3.5 text-xs font-black text-white transition hover:bg-cyan-800 disabled:opacity-50"
                  disabled={!canSendNow}
                  onClick={() => void onSendPreviewMessage('ตัวอย่างรูปแบบข้อความ Telegram', previewText)}
                  type="button"
                >
                  <Send size={13} />
                  ส่งตัวอย่างแท็บนี้เข้า Telegram
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </article>

      {/* Collapsible Delivery History (7 Days) */}
      <article className="nexus-card overflow-hidden border border-slate-200">
        <button
          aria-expanded={isHistoryExpanded}
          className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-slate-50/70 sm:p-5"
          onClick={() => setIsHistoryExpanded((prev) => !prev)}
          type="button"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700">
              <History size={18} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-black text-slate-950">ประวัติการส่งข้อความ Telegram ล่าสุด</h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-700">
                  {deliveryLogs.length} รายการล่าสุด
                </span>
              </div>
              <p className="mt-0.5 text-xs font-semibold text-slate-500">
                ตรวจสอบสถานะการส่งจริงของบัญชีคุณ (ส่งสำเร็จ / ส่งไม่สำเร็จพร้อมสาเหตุ)
              </p>
            </div>
          </div>
          <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-slate-100 px-3 text-xs font-black text-slate-700">
            {isHistoryExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            {isHistoryExpanded ? 'ย่อ' : 'ดูประวัติการส่ง'}
          </span>
        </button>

        {isHistoryExpanded ? (
          <div className="border-t border-slate-100 p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500">แสดงสูงสุด 20 รายการล่าสุดเฉพาะบัญชีของคุณ</span>
              <button
                className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-slate-100 px-3 text-xs font-black text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                disabled={isLoadingDeliveryLogs}
                onClick={onRefreshDeliveryLogs}
                type="button"
              >
                <RefreshCw className={isLoadingDeliveryLogs ? 'animate-spin' : ''} size={13} />
                รีเฟรชประวัติ
              </button>
            </div>

            {deliveryLogs.length > 0 ? (
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
                {deliveryLogs.map((log) => (
                  <div className="flex flex-col gap-1.5 p-3 sm:flex-row sm:items-center sm:justify-between" key={`${log.delivery_key}:${log.created_at}`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            log.status === 'sent'
                              ? 'bg-emerald-100 text-emerald-800'
                              : log.status === 'failed'
                                ? 'bg-rose-100 text-rose-800'
                                : log.status === 'skipped'
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {log.status === 'sent'
                            ? 'ส่งแล้ว ✓'
                            : log.status === 'failed'
                              ? 'ล้มเหลว ✗'
                              : log.status === 'skipped'
                                ? 'ข้าม'
                                : 'กำลังส่ง'}
                        </span>
                        <span className="text-xs font-black text-slate-900">
                          {DELIVERY_KIND_LABELS[log.delivery_kind] || log.delivery_kind}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">
                          {formatBangkokLogTime(log.completed_at || log.created_at)}
                        </span>
                      </div>
                      {log.summary_preview ? (
                        <p className="mt-1 truncate text-xs font-semibold text-slate-600">{log.summary_preview}</p>
                      ) : null}
                      {log.error_message ? (
                        <p className="mt-0.5 text-[11px] font-bold text-rose-600">สาเหตุ: {log.error_message}</p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs font-bold text-slate-500">
                ยังไม่มีประวัติการส่งข้อความในระบบ
              </div>
            )}
          </div>
        ) : null}
      </article>

      {/* Single Sticky Bottom Action Bar */}
      <div className="sticky bottom-3 z-20 flex flex-col gap-3 rounded-2xl border border-cyan-200 bg-white/95 p-3.5 shadow-[0_12px_32px_rgba(15,23,42,0.12)] backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-black text-slate-600">
            <Zap className="text-amber-500" size={14} />
            ส่งรายงานด่วนตอนนี้:
          </span>
          <button
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-black text-white transition hover:bg-teal-800 disabled:opacity-50"
            disabled={!canSendNow}
            onClick={() => void onSendTodayActualReport()}
            type="button"
          >
            <Activity size={14} />
            ส่งรายงานข้อมูลจริงวันนี้
          </button>
          <button
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-black text-white transition hover:bg-emerald-800 disabled:opacity-50"
            disabled={!canSendNow}
            onClick={() => void onSendTodaySavingsSummary()}
            type="button"
          >
            <Banknote size={14} />
            ส่งสรุปออมวันนี้
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          {hasUnsavedChanges ? (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-black text-amber-800">
              มีการแก้ไขที่ยังไม่บันทึก
            </span>
          ) : (
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-black text-emerald-700 ring-1 ring-emerald-200">
              บันทึกแล้ว
            </span>
          )}
          <button
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-5 text-xs font-black transition disabled:opacity-60 ${
              hasUnsavedChanges
                ? 'blue-action shadow-md ring-2 ring-cyan-300'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
            disabled={isSaving}
            onClick={() => void onSave()}
            type="button"
          >
            <Save size={15} />
            {isSaving ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}
          </button>
        </div>
      </div>
    </div>
  );
}
