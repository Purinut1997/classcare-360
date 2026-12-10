import { useEffect, useState } from "react";
import {
  CalendarDays,
  CalendarRange,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Droplets,
  FileText,
  Palette,
  Printer,
  Sparkles,
  Trash2,
  Wind,
  X,
} from "lucide-react";
import { formatThaiShortDate, getBangkokDate } from "../../lib/date";
import {
  buildMonthCalendarWeeks,
  getTaskDotColor,
  shiftMonthString,
} from "../../lib/dutyPosterReport";
import type { DutyAssignment, DutyTask, Student } from "../../types/duty";

export interface DutyPrintRequest {
  style: "poster" | "official";
  scope: "week" | "month";
  weekStart: string;
  month: string;
}

interface DutyPosterModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialScope?: "week" | "month";
  weekStart: string;
  selectedMonth: string;
  onMonthChange?: (month: string) => void;
  roomName: string;
  schoolName: string;
  teacherName: string;
  tasks: DutyTask[];
  taskAliasIds?: Map<string, string[]>;
  assignments: DutyAssignment[];
  students: Student[];
  studentMap: Map<string, Student>;
  onPrint: (request: DutyPrintRequest) => void;
  busy: boolean;
}

export function DutyPosterModal({
  isOpen,
  onClose,
  initialScope = "week",
  weekStart,
  selectedMonth,
  onMonthChange,
  roomName,
  schoolName,
  teacherName,
  tasks,
  taskAliasIds,
  assignments,
  students,
  studentMap,
  onPrint,
  busy,
}: DutyPosterModalProps) {
  const [printScope, setPrintScope] = useState<"week" | "month">(initialScope);
  const [printWeek, setPrintWeek] = useState(weekStart);
  const [printMonth, setPrintMonth] = useState(selectedMonth);
  const [posterStyle, setPosterStyle] = useState<"poster" | "official">("poster");

  useEffect(() => {
    if (!isOpen) return;
    setPrintScope(initialScope);
    setPrintWeek(weekStart);
    setPrintMonth(selectedMonth);
  }, [initialScope, isOpen, selectedMonth, weekStart]);

  if (!isOpen) return null;

  function addDays(baseDate: string, days: number): string {
    const d = new Date(`${baseDate}T12:00:00`);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function handleChangePrintMonth(nextMonth: string) {
    setPrintMonth(nextMonth);
    onMonthChange?.(nextMonth);
  }

  const weekEnd = addDays(printWeek, 4);
  const activeTasks = tasks.filter((t) => t.is_active);
  const hasWeekendDuties = activeTasks.some((t) => t.active_weekdays.some((d) => d >= 6));
  const monthCalendar = buildMonthCalendarWeeks(printMonth, hasWeekendDuties);
  const monthAssignments = assignments.filter(
    (item) => item.duty_date >= monthCalendar.monthStart && item.duty_date <= monthCalendar.monthEnd,
  );
  const currentMonthStr = getBangkokDate().slice(0, 7);

  const days = [
    { label: "จันทร์", full: "วันจันทร์", date: printWeek, value: 1 },
    { label: "อังคาร", full: "วันอังคาร", date: addDays(printWeek, 1), value: 2 },
    { label: "พุธ", full: "วันพุธ", date: addDays(printWeek, 2), value: 3 },
    { label: "พฤหัสฯ", full: "วันพฤหัสบดี", date: addDays(printWeek, 3), value: 4 },
    { label: "ศุกร์", full: "วันศุกร์", date: addDays(printWeek, 4), value: 5 },
  ];

  function getMatchIds(task: DutyTask) {
    return taskAliasIds?.get(task.id) || [task.id];
  }

  function renderTaskIcon(name: string) {
    if (name.includes("กวาด") || name.includes("ถู") || name.includes("กระดาน") || name.includes("โต๊ะ")) {
      return <Sparkles size={13} className="shrink-0 text-[#2F7D5B]" aria-hidden="true" />;
    }
    if (name.includes("ขยะ")) return <Trash2 size={13} className="shrink-0 text-[#D98B26]" aria-hidden="true" />;
    if (name.includes("ห้องน้ำ")) return <Droplets size={13} className="shrink-0 text-[#2D72A3]" aria-hidden="true" />;
    if (name.includes("ไฟ") || name.includes("แอร์") || name.includes("หน้าต่าง")) {
      return <Wind size={13} className="shrink-0 text-[#2F7D5B]" aria-hidden="true" />;
    }
    return <CheckSquare size={13} className="shrink-0 text-[#2F7D5B]" aria-hidden="true" />;
  }

  return (
    <div
      aria-labelledby="duty-print-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C342B]/65 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] border border-[#DCE3D7] bg-white shadow-2xl">
        {/* Header */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#1C342B] via-[#1C342B] to-[#152821] px-5 py-4 text-white sm:px-6 sm:py-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7D5B]/30 px-3 py-1 text-xs font-black text-[#E9F0EA] ring-1 ring-white/20">
                <Printer size={13} />
                พิมพ์ป้ายเวร &amp; รายงาน A4 แนวนอน
              </span>
              <h2 className="mt-2 text-lg font-black sm:text-xl" id="duty-print-title">
                พิมพ์ตารางเวรห้อง {roomName} ({printScope === "month" ? "รายเดือน" : "รายสัปดาห์"})
              </h2>
              <p className="mt-0.5 text-xs font-bold text-emerald-100/80">
                {printScope === "month"
                  ? `เดือน ${monthCalendar.monthLabelTh} (${monthAssignments.length} งาน)`
                  : `สัปดาห์วันที่ ${new Intl.DateTimeFormat("th-TH", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }).format(new Date(`${printWeek}T12:00:00`))} – ${new Intl.DateTimeFormat("th-TH", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }).format(new Date(`${weekEnd}T12:00:00`))}`}
              </p>
            </div>
            <button
              aria-label="ปิด"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-white/75 hover:bg-white/20 hover:text-white"
              onClick={onClose}
              type="button"
            >
              <X size={18} />
            </button>
          </div>

          {/* Scope + Style Switcher + Period Navigator */}
          <div className="mt-3 flex flex-col gap-2.5 border-t border-white/10 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Period Scope Toggle */}
              <div className="inline-flex rounded-xl bg-white/10 p-1 text-xs font-black" role="group" aria-label="ช่วงเวลาที่พิมพ์">
                <button
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    printScope === "week"
                      ? "bg-cyan-400 text-slate-950 shadow-sm"
                      : "text-white/80 hover:text-white"
                  }`}
                  onClick={() => setPrintScope("week")}
                  type="button"
                >
                  <CalendarRange size={13} />
                  รายสัปดาห์
                </button>
                <button
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    printScope === "month"
                      ? "bg-cyan-400 text-slate-950 shadow-sm"
                      : "text-white/80 hover:text-white"
                  }`}
                  onClick={() => {
                    setPrintScope("month");
                    onMonthChange?.(printMonth);
                  }}
                  type="button"
                >
                  <CalendarDays size={13} />
                  รายเดือน
                </button>
              </div>

              {/* Period Navigation */}
              {printScope === "week" ? (
                <div className="flex flex-wrap items-center gap-1 text-xs font-bold">
                  <button
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/20"
                    onClick={() => setPrintWeek((w) => addDays(w, -7))}
                    type="button"
                  >
                    <ChevronLeft size={13} aria-hidden="true" />
                    สัปดาห์ก่อน
                  </button>
                  <button
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2F7D5B]/40 px-2.5 py-1.5 text-[#E9F0EA] hover:bg-[#2F7D5B]/60"
                    onClick={() => setPrintWeek(weekStart)}
                    type="button"
                  >
                    <CalendarRange size={12} aria-hidden="true" />
                    สัปดาห์นี้
                  </button>
                  <button
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/20"
                    onClick={() => setPrintWeek((w) => addDays(w, 7))}
                    type="button"
                  >
                    สัปดาห์ถัดไป
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1 text-xs font-bold">
                  <button
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/20"
                    onClick={() => handleChangePrintMonth(shiftMonthString(printMonth, -1))}
                    type="button"
                  >
                    <ChevronLeft size={13} aria-hidden="true" />
                    เดือนก่อน
                  </button>
                  <button
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2F7D5B]/40 px-2.5 py-1.5 text-[#E9F0EA] hover:bg-[#2F7D5B]/60"
                    onClick={() => handleChangePrintMonth(currentMonthStr)}
                    type="button"
                  >
                    <CalendarDays size={12} aria-hidden="true" />
                    {monthCalendar.monthLabelTh}
                  </button>
                  <button
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/20"
                    onClick={() => handleChangePrintMonth(shiftMonthString(printMonth, 1))}
                    type="button"
                  >
                    เดือนถัดไป
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {/* Style Switcher */}
            <div className="inline-flex self-start rounded-xl bg-white/10 p-1 text-xs font-black">
              <button
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  posterStyle === "poster"
                    ? "bg-[#E9F0EA] text-[#1C342B] shadow-sm"
                    : "text-white/80 hover:text-white"
                }`}
                onClick={() => setPosterStyle("poster")}
                type="button"
              >
                <Palette size={14} />
                ป้ายเวรสดใสติดบอร์ดห้องเรียน (แนะนำ)
              </button>
              <button
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  posterStyle === "official"
                    ? "bg-[#E9F0EA] text-[#1C342B] shadow-sm"
                    : "text-white/80 hover:text-white"
                }`}
                onClick={() => setPosterStyle("official")}
                type="button"
              >
                <FileText size={14} />
                แบบรายงานราชการ (ทางการ)
              </button>
            </div>
          </div>
        </div>

        {/* Live Preview Paper Canvas */}
        <div className="flex-1 overflow-y-auto bg-[#F6F7F3] p-4 sm:p-6">
          <div className="mx-auto max-w-3xl rounded-2xl border border-[#DCE3D7] bg-white p-4 shadow-md sm:p-6">
            {printScope === "week" && posterStyle === "poster" ? (
              /* Weekly Poster Preview */
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#2F7D5B] pb-3">
                  <div>
                    <span className="text-[11px] font-black uppercase tracking-wider text-[#2F7D5B]">
                      {schoolName}
                    </span>
                    <h3 className="text-lg font-black text-[#1C342B] sm:text-xl">
                      ตารางเวรทำความสะอาดประจำห้อง {roomName}
                    </h3>
                  </div>
                  <div className="rounded-xl bg-[#E9F0EA] px-3 py-1.5 text-right ring-1 ring-[#DCE3D7]">
                    <p className="text-[10px] font-black text-[#2F7D5B]">ช่วงวันที่</p>
                    <p className="text-xs font-black text-[#1C342B]">
                      {new Intl.DateTimeFormat("th-TH", {
                        day: "numeric",
                        month: "short",
                      }).format(new Date(`${printWeek}T12:00:00`))}{" "}
                      -{" "}
                      {new Intl.DateTimeFormat("th-TH", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }).format(new Date(`${weekEnd}T12:00:00`))}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  {days.map((day) => {
                    const dayAssignments = assignments.filter((a) => a.duty_date === day.date);

                    return (
                      <div
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 text-center"
                        key={day.date}
                      >
                        <div className="rounded-lg bg-cyan-700 py-1 text-white shadow-xs">
                          <p className="text-xs font-black">{day.full}</p>
                          <p className="text-[10px] opacity-80">
                            {new Intl.DateTimeFormat("th-TH", {
                              day: "numeric",
                              month: "short",
                            }).format(new Date(`${day.date}T12:00:00`))}
                          </p>
                        </div>

                        <div className="mt-2.5 space-y-2">
                          {activeTasks.map((task) => {
                            const matchIds = getMatchIds(task);
                            const taskAssignments = dayAssignments.filter((a) =>
                              matchIds.includes(a.duty_task_id),
                            );

                            return (
                              <div
                                className="rounded-lg border border-slate-200 bg-white p-1.5 text-left text-xs"
                                key={task.id}
                              >
                                <p className="inline-flex items-center gap-1.5 font-black text-[#1C342B]">
                                  {renderTaskIcon(task.name)}
                                  <span>{task.name}</span>
                                </p>
                                <div className="mt-1 space-y-0.5">
                                  {taskAssignments.length > 0 ? (
                                    taskAssignments.map((a) => {
                                      const s = studentMap.get(a.student_id);
                                      return (
                                        <p
                                          className="truncate rounded bg-cyan-50 px-1 py-0.5 text-[11px] font-bold text-cyan-900"
                                          key={a.id}
                                        >
                                          {s?.student_code ? `${s.student_code}. ` : ""}
                                          {s ? `${s.first_name} ${s.last_name.slice(0, 1)}.` : "-"}
                                        </p>
                                      );
                                    })
                                  ) : (
                                    <p className="text-[10px] text-slate-300">—</p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-5 flex flex-wrap items-end justify-between gap-2 border-t border-[#DCE3D7] pt-3 text-xs text-[#5A6F64]">
                  <p>ห้องเรียนสะอาด ปลอดโปร่ง ร่วมใจรักษาความสะอาดประจำวัน</p>
                  <p className="font-bold text-[#1C342B]">ครูประจำชั้น: {teacherName}</p>
                </div>
              </div>
            ) : printScope === "week" && posterStyle === "official" ? (
              /* Weekly Official Form Preview */
              <div>
                <div className="border-b border-slate-900 pb-2 text-center">
                  <p className="text-xs font-bold text-slate-500">เอกสารงานกิจวัตรและเวรประจำชั้น</p>
                  <h3 className="text-base font-black text-slate-900">
                    ตารางเวรทำความสะอาดและการดูแลห้องเรียน {roomName}
                  </h3>
                  <p className="text-xs text-slate-600">
                    {schoolName} · สัปดาห์ {formatThaiShortDate(printWeek)} ถึง {formatThaiShortDate(weekEnd)}
                  </p>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse border border-slate-400 text-left text-[11px]">
                    <thead className="bg-slate-100">
                      <tr>
                        <th className="border border-slate-400 p-1.5">หน้าที่</th>
                        {days.map((d) => (
                          <th className="border border-slate-400 p-1.5 text-center" key={d.date}>
                            {d.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activeTasks.map((t) => {
                        const matchIds = getMatchIds(t);
                        return (
                          <tr key={t.id}>
                            <td className="border border-slate-400 p-1.5 font-bold">{t.name}</td>
                            {days.map((d) => {
                              const list = assignments.filter(
                                (a) => a.duty_date === d.date && matchIds.includes(a.duty_task_id),
                              );
                              return (
                                <td className="border border-slate-400 p-1 text-center" key={d.date}>
                                  {list.map((a) => {
                                    const s = studentMap.get(a.student_id);
                                    return (
                                      <div key={a.id}>
                                        {s ? `${s.first_name} ${s.last_name.slice(0, 1)}.` : "-"}
                                      </div>
                                    );
                                  })}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : posterStyle === "poster" ? (
              /* Monthly Poster Preview */
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#0284c7] pb-2.5">
                  <div>
                    <span className="text-[11px] font-black text-[#0369a1]">{schoolName}</span>
                    <h3 className="text-lg font-black text-[#1C342B]">
                      ป้ายตารางเวรประจำเดือน {monthCalendar.monthLabelTh} · ห้อง {roomName}
                    </h3>
                  </div>
                  <div className="rounded-xl bg-sky-50 px-3 py-1 text-right ring-1 ring-sky-200">
                    <p className="text-[10px] font-bold text-sky-700">สรุปเดือน</p>
                    <p className="text-xs font-black text-slate-900">
                      {monthAssignments.length} งาน
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {activeTasks.map((task) => (
                    <span
                      key={task.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: getTaskDotColor(task.name) }}
                      />
                      {task.name}
                    </span>
                  ))}
                </div>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[540px] table-fixed border-collapse border border-slate-300 text-[10px]">
                    <thead>
                      <tr className="bg-sky-50 text-sky-900">
                        {monthCalendar.weekdayHeaders.map((day) => (
                          <th key={day.value} className="border border-slate-300 p-1.5 text-center font-black">
                            {day.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {monthCalendar.weeks.map((week, idx) => (
                        <tr key={idx}>
                          {week.map((cell) => {
                            if (!cell.inMonth) {
                              return (
                                <td key={cell.date} className="border border-slate-200 bg-slate-50 p-1 text-slate-300">
                                  {cell.dayOfMonth}
                                </td>
                              );
                            }
                            const dayList = monthAssignments.filter((a) => a.duty_date === cell.date);
                            return (
                              <td key={cell.date} className="border border-slate-300 p-1.5 align-top">
                                <div className="mb-1 flex items-center justify-between border-b border-slate-100 pb-0.5 font-black text-slate-800">
                                  <span>วันที่ {cell.dayOfMonth}</span>
                                  {dayList.length ? (
                                    <span className="text-[9px] text-sky-700">{dayList.length}</span>
                                  ) : null}
                                </div>
                                {activeTasks.map((task) => {
                                  const matchIds = getMatchIds(task);
                                  const matched = dayList.filter((a) => matchIds.includes(a.duty_task_id));
                                  if (!matched.length) return null;
                                  return (
                                    <div key={task.id} className="mb-0.5 flex items-start gap-1 text-[9.5px] leading-tight">
                                      <span
                                        className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full"
                                        style={{ backgroundColor: getTaskDotColor(task.name) }}
                                      />
                                      <span className="truncate font-bold text-slate-700">
                                        {matched
                                          .map((a) => studentMap.get(a.student_id)?.first_name || "-")
                                          .join(", ")}
                                      </span>
                                    </div>
                                  );
                                })}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-xs text-slate-500">
                  <span>"ห้องเรียนสะอาด จิตใจแจ่มใส ร่วมใจดูแลของส่วนรวม"</span>
                  <span className="font-bold text-slate-800">ครูประจำชั้น: {teacherName}</span>
                </div>
              </div>
            ) : (
              /* Monthly Official Report Preview */
              <div>
                <div className="border-b-2 border-cyan-600 pb-2 text-center">
                  <p className="text-[11px] font-bold text-slate-500">{schoolName}</p>
                  <h3 className="text-base font-black text-slate-900">
                    รายงานตารางเวรทำความสะอาดประจำเดือน {monthCalendar.monthLabelTh}
                  </h3>
                  <p className="text-xs text-slate-600">
                    ห้องเรียน {roomName} · มอบหมายทั้งหมด {monthAssignments.length} รายการ · นักเรียน {students.length} คน
                  </p>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[540px] table-fixed border-collapse border border-slate-400 text-[10px]">
                    <thead className="bg-slate-100">
                      <tr>
                        {monthCalendar.weekdayHeaders.map((day) => (
                          <th key={day.value} className="border border-slate-400 p-1 text-center font-bold">
                            {day.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {monthCalendar.weeks.map((week, idx) => (
                        <tr key={idx}>
                          {week.map((cell) => {
                            if (!cell.inMonth) {
                              return (
                                <td key={cell.date} className="border border-slate-300 bg-slate-50 p-1 text-slate-300">
                                  {cell.dayOfMonth}
                                </td>
                              );
                            }
                            const dayList = monthAssignments.filter((a) => a.duty_date === cell.date);
                            return (
                              <td key={cell.date} className="border border-slate-300 p-1 align-top">
                                <div className="font-bold text-slate-900">วันที่ {cell.dayOfMonth}</div>
                                {activeTasks.map((task) => {
                                  const matchIds = getMatchIds(task);
                                  const matched = dayList.filter((a) => matchIds.includes(a.duty_task_id));
                                  if (!matched.length) return null;
                                  return (
                                    <div key={task.id} className="truncate text-[9px] text-slate-700">
                                      <strong>{task.name}:</strong>{" "}
                                      {matched
                                        .map((a) => studentMap.get(a.student_id)?.first_name || "-")
                                        .join(", ")}
                                    </div>
                                  );
                                })}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2.5 text-[11px] font-semibold text-slate-500">
                  * ฉบับพิมพ์จริงจะแนบตารางสรุปจำนวนครั้งเวรรายบุคคลประจำเดือน และช่องลงนามรับรอง 3 ฝ่ายอัตโนมัติ
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5 sm:px-6">
          <p className="text-xs font-bold text-slate-500">
            ระบบปรับขนาดพอดีหน้ากระดาษ A4 แนวนอนอัตโนมัติ
          </p>
          <div className="flex gap-2">
            <button
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
              onClick={onClose}
              type="button"
            >
              ปิด
            </button>
            <button
              className="inline-flex items-center gap-2 rounded-xl bg-[#1C342B] px-5 py-2 text-sm font-black text-white shadow-md hover:bg-[#152821] disabled:opacity-50"
              disabled={busy}
              onClick={() =>
                onPrint({
                  style: posterStyle,
                  scope: printScope,
                  weekStart: printWeek,
                  month: printMonth,
                })
              }
              type="button"
            >
              <Printer size={16} />
              {printScope === "month" ? "พิมพ์รายเดือน (Print / PDF)" : "พิมพ์รายสัปดาห์ (Print / PDF)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
