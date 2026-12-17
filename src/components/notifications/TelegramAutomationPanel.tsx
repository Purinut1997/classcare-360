import { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Banknote,
  Bell,
  CalendarCheck,
  CalendarDays,
  Clock3,
  Eye,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  ALL_WEEKDAYS_THAI,
  buildCalendarReminderMessage,
  buildClassReminderMessage,
  buildCustomReminderMessage,
  buildEveningDigestMessage,
  buildMorningDigestMessage,
  buildWeeklyLeaderboardMessage,
  formatWeekdayShortList,
  groupConsecutiveCalendarItems,
  type CalendarNoticeItem,
  type CustomTelegramReminder,
  type ScheduleLessonSummary,
  type TeacherNotificationPreferences,
} from '../../lib/telegramAutomationPreferences';

type PreviewTabKey = 'class' | 'calendar' | 'morning' | 'evening' | 'custom';

interface TelegramAutomationPanelProps {
  homeroomClassroomNames: string[];
  isSaving: boolean;
  onSave: () => Promise<void>;
  onSendPreviewMessage: (title: string, body: string) => Promise<void>;
  onSendTodayActualReport: () => Promise<void>;
  onSendTodayReportTest: () => Promise<void>;
  onSendTodaySavingsSummary: () => Promise<void>;
  onUpdate: (updater: (current: TeacherNotificationPreferences) => TeacherNotificationPreferences) => void;
  preferences: TeacherNotificationPreferences;
  schoolName: string;
  teachingClassroomNames: string[];
  telegramBusy: boolean;
  telegramConnected: boolean;
  todayDateStr: string;
  todayLessons: ScheduleLessonSummary[];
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

export function TelegramAutomationPanel({
  homeroomClassroomNames,
  isSaving,
  onSave,
  onSendPreviewMessage,
  onSendTodayActualReport,
  onSendTodayReportTest,
  onSendTodaySavingsSummary,
  onUpdate,
  preferences,
  schoolName,
  teachingClassroomNames,
  telegramBusy,
  telegramConnected,
  todayDateStr,
  todayLessons,
  upcomingCalendarItems,
}: TelegramAutomationPanelProps) {
  const [previewTab, setPreviewTab] = useState<PreviewTabKey>('class');
  const [isAddingRule, setIsAddingRule] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftMessage, setDraftMessage] = useState('');
  const [draftTime, setDraftTime] = useState('07:30');
  const [draftWeekdays, setDraftWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [ruleError, setRuleError] = useState<string | null>(null);

  const canSendNow = telegramConnected && preferences.telegramEnabled && !telegramBusy;

  const activeRuleCount = useMemo(() => {
    let count = 0;
    if (preferences.classReminder.enabled) count += 1;
    if (preferences.calendar.enabled) count += 1;
    if (preferences.morningDigest.enabled) count += 1;
    if (preferences.eveningDigest.enabled) count += 1;
    if (preferences.weeklyLeaderboard.enabled) count += 1;
    count += preferences.customReminders.filter((rule) => rule.enabled).length;
    return count;
  }, [preferences]);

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

  const previewText = useMemo(() => {
    const design = preferences.messageDesign;
    if (previewTab === 'class') {
      return buildClassReminderMessage(
        {
          dateStr: todayDateStr,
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
            includeNotes: preferences.calendar.includeNotes,
            includeToday: preferences.calendar.includeToday,
            items: sampleCalendarItems,
            schoolName,
          },
          design,
        ) || 'ไม่มีกิจกรรมตรงกับวันนี้หรือวันล่วงหน้าที่เลือกไว้ (ระบบจะไม่ส่งข้อความรบกวนในวันที่ไม่มีรายการ)'
      );
    }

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
  }, [preferences, previewTab, sampleCalendarItems, sampleLesson, schoolName, todayDateStr, todayLessons]);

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
      {/* Summary Strip */}
      <div className="nexus-card flex flex-col gap-3 border border-cyan-100 bg-gradient-to-r from-cyan-50/70 via-white to-sky-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-cyan-600 text-white">
            <Sparkles size={19} />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-black text-slate-950">ตั้งเวลาแจ้งเตือน Telegram อัตโนมัติ</h3>
              <span className="rounded-full bg-cyan-100 px-2.5 py-0.5 text-[11px] font-black text-cyan-800">
                เปิดใช้งาน {activeRuleCount} กฎ
              </span>
            </div>
            <p className="mt-0.5 text-xs font-semibold text-slate-600">
              ทำงานอัตโนมัติทุก 5 นาที (05:00–21:55 น.) แยกการตั้งค่าตามบัญชีคุณ · ข้อความสั้นกระชับ อ่านจบใน 5 วินาที
            </p>
          </div>
        </div>
        <button
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-black text-white transition hover:bg-slate-800 disabled:opacity-60"
          disabled={isSaving}
          onClick={() => void onSave()}
          type="button"
        >
          <Save size={15} />
          {isSaving ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}
        </button>
      </div>

      {/* 4 Main Configuration Cards */}
      <div className="grid gap-4 xl:grid-cols-2">
        {/* Card 1: Class Schedule Lead-Time Reminder */}
        <article className="nexus-card flex flex-col justify-between border border-sky-100 p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sky-100 text-sky-700">
                  <Clock3 size={20} />
                </span>
                <div>
                  <h3 className="font-black text-slate-950">1. แจ้งเตือนตารางสอนก่อนเข้าคาบ</h3>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">
                    ดึงคาบสอนจริงจากตารางสอน เตือนล่วงหน้าพร้อมวิชา ห้องเรียน และครูสอนแทน
                  </p>
                </div>
              </div>
              <input
                aria-label="เปิดแจ้งเตือนตารางสอนก่อนเข้าคาบ"
                checked={preferences.classReminder.enabled}
                className="mt-1 h-5 w-5 accent-sky-600"
                onChange={(event) =>
                  onUpdate((current) => ({
                    ...current,
                    classReminder: { ...current.classReminder, enabled: event.target.checked },
                  }))
                }
                type="checkbox"
              />
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <span className="block text-xs font-black text-slate-700">เตือนล่วงหน้าก่อนเริ่มคาบ (นาที)</span>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {LEAD_MINUTE_PRESETS.map((minutes) => {
                    const active = preferences.classReminder.leadMinutes === minutes;
                    return (
                      <button
                        className={`h-9 rounded-xl px-3 text-xs font-black transition ${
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
                      className="h-9 w-20 rounded-xl border border-slate-200 bg-white px-2.5 text-center text-xs font-black text-slate-900"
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

              <div className="grid gap-2 rounded-2xl bg-slate-50/90 p-3 text-xs font-bold text-slate-700">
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
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <span className="text-[11px] font-semibold text-slate-500">
              พบ {todayLessons.length} คาบในวันนี้{todayLessons.length > 0 ? ` · แรกสุด ${todayLessons[0].start} น.` : ''}
            </span>
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-50 px-3 text-xs font-black text-sky-800 ring-1 ring-sky-200 transition hover:bg-sky-100 disabled:opacity-50"
              disabled={!canSendNow}
              onClick={() => {
                const msg = buildClassReminderMessage(
                  {
                    dateStr: todayDateStr,
                    leadMinutes: preferences.classReminder.leadMinutes,
                    lesson: sampleLesson,
                    schoolName,
                  },
                  preferences.messageDesign,
                );
                void onSendPreviewMessage('ทดสอบแจ้งเตือนคาบสอน', msg);
              }}
              type="button"
            >
              <Send size={13} />
              ทดสอบส่งคาบสอน
            </button>
          </div>
        </article>

        {/* Card 2: School Calendar (Today + Advance Days) */}
        <article className="nexus-card flex flex-col justify-between border border-emerald-100 p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-emerald-700">
                  <CalendarDays size={20} />
                </span>
                <div>
                  <h3 className="font-black text-slate-950">2. แจ้งเตือนปฏิทินโรงเรียน (วันนี้ & ล่วงหน้า)</h3>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">
                    ตั้งเวลาแจ้งเฉพาะปฏิทินแยกต่างหาก รวมช่วงกิจกรรมหลายวันให้อัตโนมัติ ไม่ส่งวันที่ไม่มีงาน
                  </p>
                </div>
              </div>
              <input
                aria-label="เปิดแจ้งเตือนปฏิทินโรงเรียน"
                checked={preferences.calendar.enabled}
                className="mt-1 h-5 w-5 accent-emerald-600"
                onChange={(event) =>
                  onUpdate((current) => ({
                    ...current,
                    calendar: { ...current.calendar, enabled: event.target.checked },
                  }))
                }
                type="checkbox"
              />
            </div>

            <div className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-black text-slate-700">
                  เวลาส่งแจ้งเตือนปฏิทิน
                  <input
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900"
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

                <div className="flex flex-col justify-end gap-2 pb-1">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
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
                    แจ้งกิจกรรม/วันหยุดของ “วันนี้”
                  </label>
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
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
                <span className="block text-xs font-black text-slate-700">แจ้งเตือนล่วงหน้าก่อนถึงวันงาน (เลือกได้หลายระยะ)</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {ADVANCE_DAY_OPTIONS.map((days) => {
                    const active = preferences.calendar.advanceDays.includes(days);
                    return (
                      <button
                        className={`h-9 rounded-xl px-3.5 text-xs font-black transition ${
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
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <span className="text-[11px] font-semibold text-slate-500">
              กิจกรรม 14 วันข้างหน้า: {groupedUpcomingCalendarCount} กิจกรรม
            </span>
            <button
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-50 px-3 text-xs font-black text-emerald-800 ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-50"
              disabled={!canSendNow}
              onClick={() => {
                const msg =
                  buildCalendarReminderMessage(
                    {
                      advanceDays: preferences.calendar.advanceDays,
                      dateStr: todayDateStr,
                      includeNotes: preferences.calendar.includeNotes,
                      includeToday: preferences.calendar.includeToday,
                      items: sampleCalendarItems,
                      schoolName,
                    },
                    preferences.messageDesign,
                  ) || 'วันนี้และช่วงวันล่วงหน้าที่เลือกไว้ยังไม่มีรายการในปฏิทินโรงเรียน';
                void onSendPreviewMessage('ทดสอบแจ้งเตือนปฏิทิน', msg);
              }}
              type="button"
            >
              <Send size={13} />
              ทดสอบส่งปฏิทิน
            </button>
          </div>
        </article>

        {/* Card 3: Morning / Evening Digests, Weekly Leaderboard & Event Triggers */}
        <article className="nexus-card flex flex-col justify-between border border-amber-100 p-5">
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-700">
                <Sun size={20} />
              </span>
              <div>
                <h3 className="font-black text-slate-950">3. สรุปเช้า / ท้ายวัน & อันดับดาวความดี</h3>
                <p className="mt-0.5 text-xs font-semibold text-slate-500">
                  เลือกเวลาและหัวข้อที่อยากให้สรุปส่งเข้าแชต รวมถึงแจ้งเตือนทันทีหลังบันทึก
                </p>
              </div>
            </div>

            {/* Morning & Evening compact boxes */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-amber-100 bg-amber-50/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-amber-950">☀️ สรุปเช้า</span>
                  <input
                    aria-label="เปิดสรุปเช้า"
                    checked={preferences.morningDigest.enabled}
                    className="h-4 w-4 accent-amber-600"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        morningDigest: { ...current.morningDigest, enabled: event.target.checked },
                      }))
                    }
                    type="checkbox"
                  />
                </div>
                <input
                  aria-label="เวลาส่งสรุปเช้า"
                  className="mt-2 h-9 w-full rounded-lg border border-amber-200 bg-white px-2.5 text-xs font-black text-slate-900"
                  onChange={(event) =>
                    onUpdate((current) => ({
                      ...current,
                      morningDigest: { ...current.morningDigest, time: event.target.value },
                    }))
                  }
                  type="time"
                  value={preferences.morningDigest.time}
                />
                <div className="mt-2 space-y-1.5 text-[11px] font-bold text-slate-700">
                  {(
                    [
                      ['includeSchedule', 'ตารางสอนวันนี้'],
                      ['includeCalendar', 'ปฏิทินวันนี้ & ใกล้ถึง'],
                      ['includeTasks', 'เด็กเสี่ยง 360°'],
                      ['includeDuty', 'เวรห้องเรียนวันนี้'],
                    ] as const
                  ).map(([key, label]) => (
                    <label className="flex items-center gap-1.5" key={key}>
                      <input
                        checked={preferences.morningDigest[key]}
                        className="h-3.5 w-3.5 accent-amber-600"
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
              </div>

              <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-indigo-950">🌆 สรุปท้ายวัน</span>
                  <input
                    aria-label="เปิดสรุปท้ายวัน"
                    checked={preferences.eveningDigest.enabled}
                    className="h-4 w-4 accent-indigo-600"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        eveningDigest: { ...current.eveningDigest, enabled: event.target.checked },
                      }))
                    }
                    type="checkbox"
                  />
                </div>
                <input
                  aria-label="เวลาส่งสรุปท้ายวัน"
                  className="mt-2 h-9 w-full rounded-lg border border-indigo-200 bg-white px-2.5 text-xs font-black text-slate-900"
                  onChange={(event) =>
                    onUpdate((current) => ({
                      ...current,
                      eveningDigest: { ...current.eveningDigest, time: event.target.value },
                    }))
                  }
                  type="time"
                  value={preferences.eveningDigest.time}
                />
                <div className="mt-2 space-y-1.5 text-[11px] font-bold text-slate-700">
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
              </div>
            </div>

            {/* Weekly Leaderboard */}
            <div className="rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/70 to-orange-50/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-black text-amber-950">
                  <input
                    checked={preferences.weeklyLeaderboard.enabled}
                    className="h-4 w-4 accent-amber-600"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        weeklyLeaderboard: { ...current.weeklyLeaderboard, enabled: event.target.checked },
                      }))
                    }
                    type="checkbox"
                  />
                  <Award className="text-amber-600" size={16} />
                  สรุป Top 3 ดาวความดีประจำสัปดาห์
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="วันส่งสรุปอันดับความดี"
                    className="h-8 rounded-lg border border-amber-200 bg-white px-2 text-xs font-bold text-slate-800"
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
                    className="h-8 rounded-lg border border-amber-200 bg-white px-2 text-xs font-bold text-slate-800"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        weeklyLeaderboard: { ...current.weeklyLeaderboard, time: event.target.value },
                      }))
                    }
                    type="time"
                    value={preferences.weeklyLeaderboard.time}
                  />
                  <button
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-white px-2.5 text-[11px] font-black text-amber-800 ring-1 ring-amber-200 hover:bg-amber-50 disabled:opacity-50"
                    disabled={!canSendNow}
                    onClick={() => void onSendPreviewMessage('สรุปดาวความดีประจำสัปดาห์ (ตัวอย่าง)', weeklyLeaderboardSampleText)}
                    type="button"
                  >
                    <Send size={11} />
                    ทดสอบ
                  </button>
                </div>
              </div>
            </div>

            {/* Instant Event Triggers (Preserved) */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
              <div className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                <CalendarCheck className="text-teal-600" size={15} />
                แจ้งเตือนทันทีหลังบันทึกข้อมูลในระบบ
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 text-xs font-bold text-slate-700">
                <label className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-2 ring-1 ring-slate-200/80">
                  <input
                    checked={preferences.attendance.homeroomEnabled}
                    className="h-4 w-4 accent-sky-600"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        attendance: { ...current.attendance, homeroomEnabled: event.target.checked },
                      }))
                    }
                    type="checkbox"
                  />
                  หลังเช็กชื่อประจำชั้น
                </label>
                <label className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-2 ring-1 ring-slate-200/80">
                  <input
                    checked={preferences.attendance.subjectEnabled}
                    className="h-4 w-4 accent-violet-600"
                    onChange={(event) =>
                      onUpdate((current) => ({
                        ...current,
                        attendance: { ...current.attendance, subjectEnabled: event.target.checked },
                      }))
                    }
                    type="checkbox"
                  />
                  หลังเช็กชื่อรายคาบ
                </label>
                <label className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-2 ring-1 ring-slate-200/80">
                  <input
                    checked={preferences.afterDailyBrief}
                    className="h-4 w-4 accent-cyan-600"
                    onChange={(event) =>
                      onUpdate((current) => ({ ...current, afterDailyBrief: event.target.checked }))
                    }
                    type="checkbox"
                  />
                  หลังบันทึกสรุปประจำวัน
                </label>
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
            </div>
          </div>
        </article>

        {/* Card 4: Personal Custom Rules */}
        <article className="nexus-card flex flex-col justify-between border border-violet-100 p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-violet-100 text-violet-700">
                  <Bell size={20} />
                </span>
                <div>
                  <h3 className="font-black text-slate-950">4. กฎแจ้งเตือนส่วนตัว (สร้างเองได้)</h3>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">
                    ตั้งเตือนงานประจำของครูเอง เช่น ส่งแผนการสอน ตรวจเวร สรุปเงินออมรายสัปดาห์
                  </p>
                </div>
              </div>
              <button
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-violet-600 px-3 text-xs font-black text-white transition hover:bg-violet-700"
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
              <div className="mt-4 space-y-2.5 rounded-2xl border border-violet-200 bg-violet-50/50 p-3.5">
                <div className="grid gap-2 sm:grid-cols-[1fr_120px]">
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
                  className="min-h-[66px] w-full rounded-xl border border-violet-200 bg-white p-2.5 text-xs font-semibold text-slate-800"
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
                        className="rounded-lg bg-white px-2 py-1 text-[11px] font-black text-violet-700 ring-1 ring-violet-200 hover:bg-violet-100"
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
                      className="rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200"
                      onClick={() => setDraftWeekdays([1, 2, 3, 4, 5])}
                      type="button"
                    >
                      จ.–ศ.
                    </button>
                    <button
                      className="rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200"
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

            <div className="mt-4 space-y-2">
              {preferences.customReminders.length > 0 ? (
                preferences.customReminders.map((rule) => (
                  <div
                    className={`flex items-start justify-between gap-3 rounded-2xl border p-3 transition ${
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
                ))
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-7 text-center">
                  <p className="text-xs font-black text-slate-700">ยังไม่มีกฎแจ้งเตือนส่วนตัว</p>
                  <p className="mt-1 text-[11px] font-semibold text-slate-500">
                    กด “เพิ่มกฎใหม่” ด้านบน เพื่อตั้งเตือนส่งเอกสาร ตรวจเวร หรือนัดหมายส่วนตัวได้ทันที
                  </p>
                </div>
              )}
            </div>
          </div>
          <p className="mt-3 text-[11px] font-semibold text-slate-400">
            บันทึกได้สูงสุด 15 รายการ ({preferences.customReminders.length}/15)
          </p>
        </article>
      </div>

      {/* Card 5: Message Design + Live Telegram Preview */}
      <article className="nexus-card border border-slate-200 p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-900 text-white">
              <Eye size={17} />
            </span>
            <div>
              <h3 className="font-black text-slate-950">ออกแบบข้อความ & ตัวอย่างจริงบน Telegram</h3>
              <p className="text-xs font-semibold text-slate-500">ปรับความกระชับ หัวข้อ และคำลงท้ายได้ตามสไตล์การอ่านของคุณครู</p>
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          {/* Left: Design controls */}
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
                  โหมดความเป็นส่วนตัว: ส่งเฉพาะจำนวนรวม ไม่ส่งชื่อนักเรียนผ่าน Telegram
                </span>
              </span>
            </label>
          </div>

          {/* Right: Live Telegram bubble preview */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-[#e8f0f6] p-4">
            <div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['class', 'คาบสอน'],
                    ['calendar', 'ปฏิทิน'],
                    ['morning', 'สรุปเช้า'],
                    ['evening', 'สรุปเย็น'],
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
      </article>

      {/* Bottom Action Bar */}
      <div className="nexus-card flex flex-col gap-3 border border-cyan-100 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs font-semibold text-slate-600">
          ระบบตรวจสอบตารางเวลาทุก 5 นาที (05:00–21:55 น.) และป้องกันการส่งซ้ำในวันเดียวกันอัตโนมัติ
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-black text-white transition hover:bg-teal-800 disabled:opacity-50"
            disabled={!canSendNow}
            onClick={() => void onSendTodayActualReport()}
            type="button"
          >
            <Activity size={15} />
            ส่งรายงานข้อมูลจริงวันนี้
          </button>
          <button
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50/70 px-3.5 text-xs font-black text-cyan-900 transition hover:bg-cyan-100 disabled:opacity-50"
            disabled={!canSendNow}
            onClick={() => void onSendTodayReportTest()}
            type="button"
          >
            <Send size={15} />
            ทดสอบเชื่อมต่อ
          </button>
          <button
            className="blue-action inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-5 text-xs font-black disabled:opacity-60"
            disabled={isSaving}
            onClick={() => void onSave()}
            type="button"
          >
            <Save size={15} />
            {isSaving ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่าทั้งหมด'}
          </button>
        </div>
      </div>
    </div>
  );
}
