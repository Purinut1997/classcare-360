import { useMemo, useState } from "react";
import {
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Edit3,
  Layers,
  LayoutGrid,
  Plus,
  Printer,
  Scale,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { getBangkokDate } from "../../lib/date";
import { getDutyWeightMeta, getEffectiveTaskWeight } from "../../lib/dutyFairScheduler";
import {
  buildMonthCalendarWeeks,
  getTaskDotColor,
  shiftMonthString,
} from "../../lib/dutyPosterReport";
import type { DutyAssignment, DutyTask, Student } from "../../types/duty";
import { DUTY_STATUS_CONFIG } from "../../types/duty";

export type DutyScheduleViewMode = "matrix" | "cards" | "month";

interface DutyScheduleViewProps {
  viewMode: DutyScheduleViewMode;
  onViewModeChange: (mode: DutyScheduleViewMode) => void;
  weekStart: string;
  onWeekChange: (week: string) => void;
  selectedMonth: string;
  onMonthChange: (month: string) => void;
  tasks: DutyTask[];
  uniqueTasks: DutyTask[];
  taskAliasIds: Map<string, string[]>;
  assignments: DutyAssignment[];
  monthAssignments: DutyAssignment[];
  students: Student[];
  studentMap: Map<string, Student>;
  canManage: boolean;
  busy: boolean;
  excludedStudentIds?: Set<string>;
  selectedDutyDate: string;
  onSelectDutyDate: (date: string) => void;
  onOpenAssignModal: (task: DutyTask, date: string, assignment?: DutyAssignment) => void;
  onOpenGenerator: () => void;
  onOpenPosterModal: (defaultScope?: "week" | "month") => void;
  onOpenTaskDesigner: () => void;
  onOpenInspection: (date: string) => void;
  onQuickAssignPresets?: () => void;
  onDeleteAssignment: (assignmentId: string) => Promise<void>;
  onSeedDefaultTasks?: () => Promise<void>;
}

function addDaysLocal(baseDate: string, days: number): string {
  const d = new Date(`${baseDate}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function mondayOfDate(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  const day = d.getDay() || 7;
  d.setDate(d.getDate() - day + 1);
  return d.toISOString().slice(0, 10);
}

function statusDotClass(status: DutyAssignment["status"]): string {
  if (status === "completed" || status === "substituted") return "bg-emerald-500";
  if (status === "missed") return "bg-rose-500";
  if (status === "excused") return "bg-amber-400";
  return "bg-cyan-500";
}

export function DutyScheduleView({
  viewMode,
  onViewModeChange,
  weekStart,
  onWeekChange,
  selectedMonth,
  onMonthChange,
  tasks: _tasks,
  uniqueTasks,
  taskAliasIds,
  assignments,
  monthAssignments,
  students,
  studentMap,
  canManage,
  busy,
  excludedStudentIds,
  selectedDutyDate,
  onSelectDutyDate,
  onOpenAssignModal,
  onOpenGenerator,
  onOpenPosterModal,
  onOpenTaskDesigner,
  onOpenInspection,
  onQuickAssignPresets,
  onDeleteAssignment,
  onSeedDefaultTasks,
}: DutyScheduleViewProps) {
  const [mobileMonthOnlyAssigned, setMobileMonthOnlyAssigned] = useState(true);

  const todayStr = getBangkokDate();
  const currentMonthStr = todayStr.slice(0, 7);

  const days = [
    { label: "จันทร์", short: "จ.", value: 1, date: weekStart },
    { label: "อังคาร", short: "อ.", value: 2, date: addDaysLocal(weekStart, 1) },
    { label: "พุธ", short: "พ.", value: 3, date: addDaysLocal(weekStart, 2) },
    { label: "พฤหัสบดี", short: "พฤ.", value: 4, date: addDaysLocal(weekStart, 3) },
    { label: "ศุกร์", short: "ศ.", value: 5, date: addDaysLocal(weekStart, 4) },
  ];

  const activeUniqueTasks = useMemo(() => uniqueTasks.filter((t) => t.is_active), [uniqueTasks]);
  const includeWeekendsInMonth = useMemo(
    () => activeUniqueTasks.some((task) => task.active_weekdays.some((d) => d >= 6)),
    [activeUniqueTasks],
  );
  const monthCalendar = useMemo(
    () => buildMonthCalendarWeeks(selectedMonth, includeWeekendsInMonth),
    [includeWeekendsInMonth, selectedMonth],
  );

  // Scoped metrics based on current viewMode (month vs week)
  const scopedAssignments = viewMode === "month" ? monthAssignments : assignments;
  const totalAssignedInScope = scopedAssignments.length;
  const assignedStudentIds = useMemo(
    () => new Set(scopedAssignments.map((a) => a.student_id)),
    [scopedAssignments],
  );
  const participationRate =
    students.length > 0 ? Math.round((assignedStudentIds.size / students.length) * 100) : 0;

  const taskById = useMemo(() => new Map(_tasks.map((task) => [task.id, task])), [_tasks]);
  const participatingStudents = useMemo(
    () => (excludedStudentIds?.size ? students.filter((s) => !excludedStudentIds.has(s.id)) : students),
    [excludedStudentIds, students],
  );
  const participatingStudentIds = useMemo(
    () => new Set(participatingStudents.map((s) => s.id)),
    [participatingStudents],
  );
  const excludedCount = Math.max(0, students.length - participatingStudents.length);

  const monthlyCountsByStudent = useMemo(() => {
    const counts = new Map<string, { assigned: number; completed: number; missed: number; totalWeight: number }>();
    monthAssignments.forEach((a) => {
      const curr = counts.get(a.student_id) || { assigned: 0, completed: 0, missed: 0, totalWeight: 0 };
      const weight = getEffectiveTaskWeight(taskById.get(a.duty_task_id));
      curr.assigned += 1;
      curr.totalWeight += weight;
      if (a.status === "completed" || a.status === "substituted") curr.completed += 1;
      if (a.status === "missed") curr.missed += 1;
      counts.set(a.student_id, curr);
    });
    return counts;
  }, [monthAssignments, taskById]);

  const { balanceGap, weightGap, avgWeight } = useMemo(() => {
    if (!participatingStudents.length || !scopedAssignments.length) {
      return { balanceGap: 0, weightGap: 0, avgWeight: 0 };
    }
    const countMap = new Map<string, number>();
    const weightMap = new Map<string, number>();
    participatingStudents.forEach((s) => {
      countMap.set(s.id, 0);
      weightMap.set(s.id, 0);
    });
    scopedAssignments.forEach((a) => {
      if (!participatingStudentIds.has(a.student_id)) return;
      const w = getEffectiveTaskWeight(taskById.get(a.duty_task_id));
      countMap.set(a.student_id, (countMap.get(a.student_id) || 0) + 1);
      weightMap.set(a.student_id, (weightMap.get(a.student_id) || 0) + w);
    });
    const counts = [...countMap.values()];
    const weights = [...weightMap.values()];
    const sumWeight = weights.reduce((acc, val) => acc + val, 0);
    return {
      balanceGap: counts.length ? Math.max(...counts) - Math.min(...counts) : 0,
      weightGap: weights.length ? Math.max(...weights) - Math.min(...weights) : 0,
      avgWeight: weights.length ? sumWeight / weights.length : 0,
    };
  }, [participatingStudentIds, participatingStudents, scopedAssignments, taskById]);

  const todayAssignments = useMemo(
    () =>
      (assignments.some((a) => a.duty_date === todayStr) ? assignments : monthAssignments).filter(
        (a) => a.duty_date === todayStr,
      ),
    [assignments, monthAssignments, todayStr],
  );
  const todayDoneCount = todayAssignments.filter((a) => a.status === "completed").length;

  const mobileMonthDays = useMemo(() => {
    const inMonthDays = monthCalendar.weeks.flat().filter((cell) => cell.inMonth);
    if (!mobileMonthOnlyAssigned) return inMonthDays;
    return inMonthDays.filter((cell) => monthAssignments.some((a) => a.duty_date === cell.date));
  }, [mobileMonthOnlyAssigned, monthAssignments, monthCalendar]);

  function handleJumpToWeek(dateStr: string) {
    onSelectDutyDate(dateStr);
    onWeekChange(mondayOfDate(dateStr));
    onViewModeChange("matrix");
  }

  return (
    <div className="space-y-5">
      {/* Top Metric Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold">นักเรียนทั้งหมด</span>
            <Users className="text-cyan-600" size={16} />
          </div>
          <p className="mt-2 text-2xl font-black text-slate-900">{students.length} คน</p>
          <p className="mt-0.5 text-[11px] font-bold text-slate-400">
            มีเวรใน{viewMode === "month" ? "เดือนนี้" : "สัปดาห์นี้"} {assignedStudentIds.size} คน ({participationRate}%)
          </p>
        </div>

        <div className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold">
              หน้าที่เวร{viewMode === "month" ? "เดือนนี้" : "สัปดาห์นี้"}
            </span>
            <ClipboardList className="text-blue-600" size={16} />
          </div>
          <p className="mt-2 text-2xl font-black text-slate-900">{totalAssignedInScope} งาน</p>
          <p className="mt-0.5 text-[11px] font-bold text-slate-400">
            {activeUniqueTasks.length} หน้าที่หลักเปิดใช้งาน
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold">ความสมดุลของเวร</span>
            <Scale className="text-emerald-600" size={16} />
          </div>
          <p className="mt-2 text-2xl font-black text-emerald-700">
            {totalAssignedInScope === 0
              ? "ยังไม่จัดเวร"
              : balanceGap <= 1
                ? "กระจายเท่าเทียม"
                : `ต่างกัน ${balanceGap} ครั้ง`}
          </p>
          <p className="mt-0.5 text-[11px] font-bold text-slate-400">
            {totalAssignedInScope === 0
              ? "อัลกอริทึมเฉลี่ยภาระงานอัตโนมัติ"
              : `ห่าง ${balanceGap} ครั้ง · น้ำหนักห่าง ${weightGap} แต้ม (เฉลี่ย ${avgWeight.toFixed(1)})${excludedCount > 0 ? ` · งดเวร ${excludedCount} คน` : ""}`}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold">สถานะเวรวันนี้</span>
            <CheckCircle2 className="text-amber-600" size={16} />
          </div>
          <p className="mt-2 text-2xl font-black text-slate-900">
            {todayAssignments.length === 0
              ? "ไม่มีเวรวันนี้"
              : `${todayDoneCount}/${todayAssignments.length} คน`}
          </p>
          <p className="mt-0.5 text-[11px] font-bold text-slate-400">
            {todayAssignments.length > 0 && todayDoneCount === todayAssignments.length
              ? "ตรวจเรียบร้อยครบทุกคน"
              : todayAssignments.length > 0
                ? "รอตรวจเวรตอนเย็น"
                : "วันหยุดหรือไม่มีการลงเวร"}
          </p>
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="nexus-card p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Period Navigator + View Mode Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === "month" ? (
              <div className="inline-flex items-center gap-1 rounded-2xl border border-slate-200 bg-slate-50 p-1">
                <button
                  className="grid h-9 w-9 place-items-center rounded-xl text-slate-600 hover:bg-white hover:text-slate-900"
                  onClick={() => onMonthChange(shiftMonthString(selectedMonth, -1))}
                  title="เดือนก่อนหน้า"
                  type="button"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  className="rounded-xl px-3 py-1 text-center transition hover:bg-white"
                  onClick={() => onMonthChange(currentMonthStr)}
                  title="กลับไปเดือนปัจจุบัน"
                  type="button"
                >
                  <span className="block text-[10px] font-black uppercase text-slate-400">เดือน</span>
                  <p className="text-xs font-black text-slate-900">{monthCalendar.monthLabelTh}</p>
                </button>
                <button
                  className="grid h-9 w-9 place-items-center rounded-xl text-slate-600 hover:bg-white hover:text-slate-900"
                  onClick={() => onMonthChange(shiftMonthString(selectedMonth, 1))}
                  title="เดือนถัดไป"
                  type="button"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1 rounded-2xl border border-slate-200 bg-slate-50 p-1">
                <button
                  className="grid h-9 w-9 place-items-center rounded-xl text-slate-600 hover:bg-white hover:text-slate-900"
                  onClick={() => onWeekChange(addDaysLocal(weekStart, -7))}
                  title="สัปดาห์ก่อนหน้า"
                  type="button"
                >
                  <ChevronLeft size={16} />
                </button>
                <div className="px-3 text-center">
                  <span className="text-[10px] font-black uppercase text-slate-400">สัปดาห์</span>
                  <p className="text-xs font-black text-slate-900">
                    {new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
                      day: "numeric",
                      month: "short",
                    }).format(new Date(`${weekStart}T12:00:00`))}{" "}
                    –{" "}
                    {new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }).format(new Date(`${addDaysLocal(weekStart, 4)}T12:00:00`))}
                  </p>
                </div>
                <button
                  className="grid h-9 w-9 place-items-center rounded-xl text-slate-600 hover:bg-white hover:text-slate-900"
                  onClick={() => onWeekChange(addDaysLocal(weekStart, 7))}
                  title="สัปดาห์ถัดไป"
                  type="button"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}

            {/* View Mode Toggle */}
            <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 text-xs font-bold" role="group" aria-label="รูปแบบมุมมองตารางเวร">
              <button
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  viewMode === "matrix"
                    ? "bg-white text-cyan-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                onClick={() => onViewModeChange("matrix")}
                type="button"
              >
                <LayoutGrid size={13} />
                ตารางสัปดาห์
              </button>
              <button
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  viewMode === "cards"
                    ? "bg-white text-cyan-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                onClick={() => onViewModeChange("cards")}
                type="button"
              >
                <Layers size={13} />
                การ์ดรายวัน
              </button>
              <button
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  viewMode === "month"
                    ? "bg-white text-cyan-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                onClick={() => onViewModeChange("month")}
                type="button"
              >
                <CalendarDays size={13} />
                ปฏิทินรายเดือน
              </button>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 hover:border-cyan-300 hover:bg-slate-50"
              onClick={onOpenTaskDesigner}
              type="button"
            >
              <Plus size={14} />
              จัดการหน้าที่เวร
            </button>

            <button
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 px-3 text-xs font-black text-cyan-800 hover:bg-cyan-100"
              onClick={() => onOpenPosterModal(viewMode === "month" ? "month" : "week")}
              type="button"
            >
              <Printer size={14} />
              {viewMode === "month" ? "พิมพ์ตารางเวรรายเดือน" : "พิมพ์ป้ายเวรหน้าห้อง"}
            </button>

            <button
              className="blue-action inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-black shadow-xs disabled:opacity-50"
              disabled={busy || !canManage}
              onClick={onOpenGenerator}
              type="button"
            >
              <Sparkles size={14} />
              สุ่มจัดเวรอัตโนมัติ
            </button>
          </div>
        </div>

        {/* Empty State Banner */}
        {activeUniqueTasks.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-cyan-200 bg-gradient-to-r from-cyan-50/90 via-white to-blue-50/90 p-6 text-center shadow-xs">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-cyan-100 text-cyan-700">
              <ClipboardList size={26} />
            </div>
            <h3 className="mt-3 text-lg font-black text-slate-900">
              ห้องเรียนนี้ยังไม่มีหน้าที่เวรทำความสะอาด
            </h3>
            <p className="mx-auto mt-1 max-w-lg text-xs font-bold leading-5 text-slate-500">
              เริ่มต้นใช้งานง่ายๆ โดยสร้างหน้าที่เวรพื้นฐานของห้องเรียน (กวาดพื้น, ทิ้งขยะ, ลบกระดาน, จัดโต๊ะเก้าอี้, รดน้ำต้นไม้) ในคลิกเดียว
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {onSeedDefaultTasks ? (
                <button
                  className="blue-action inline-flex h-10 items-center gap-2 rounded-xl px-5 text-xs font-black shadow-xs"
                  disabled={busy || !canManage}
                  onClick={() => void onSeedDefaultTasks()}
                  type="button"
                >
                  <Sparkles size={15} />
                  สร้างหน้าที่เวรมาตรฐาน 5 หน้าที่ทันที
                </button>
              ) : null}
              <button
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-black text-slate-700 hover:bg-slate-50"
                onClick={onOpenTaskDesigner}
                type="button"
              >
                <Plus size={15} />
                กำหนดหน้าที่เวรเอง
              </button>
            </div>
          </div>
        ) : totalAssignedInScope === 0 ? (
          <div className="mt-5 rounded-2xl border border-cyan-200 bg-gradient-to-r from-cyan-50/80 via-white to-blue-50/80 p-6 text-center shadow-xs">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-cyan-100 text-cyan-700">
              <CalendarCheck size={26} />
            </div>
            <h3 className="mt-3 text-lg font-black text-slate-900">
              {viewMode === "month"
                ? `เดือน ${monthCalendar.monthLabelTh} ยังไม่มีการมอบหมายเวรทำความสะอาด`
                : "สัปดาห์นี้ยังไม่มีการมอบหมายเวรทำความสะอาด"}
            </h3>
            <p className="mx-auto mt-1 max-w-lg text-xs font-bold leading-5 text-slate-500">
              คุณครูสามารถให้ระบบช่วยสุ่มจัดเวรแบบเฉลี่ยความเท่าเทียมให้เด็กทุกคนได้ทันทีในคลิกเดียว
              หรือคลิกที่ช่องตารางเพื่อมอบหมายเองตามต้องการ
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                className="blue-action inline-flex h-10 items-center gap-2 rounded-xl px-5 text-xs font-black"
                disabled={busy || !canManage}
                onClick={onOpenGenerator}
                type="button"
              >
                <Sparkles size={15} />
                {viewMode === "month" ? "สุ่มจัดเวรเดือนนี้ / รายเทอม" : "สุ่มจัดเวรอัตโนมัติในสัปดาห์นี้"}
              </button>
              {viewMode !== "month" && onQuickAssignPresets ? (
                <button
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-black text-slate-700 hover:bg-slate-50"
                  disabled={busy || !canManage}
                  onClick={onQuickAssignPresets}
                  type="button"
                >
                  <Users size={15} />
                  แบ่งกลุ่มเวรวันจันทร์-ศุกร์ (5 กลุ่ม)
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Schedule Matrix Table View (Weekly) */}
        {viewMode === "matrix" ? (
          <>
            <p className="mt-4 rounded-xl bg-cyan-50 px-3 py-1.5 text-xs font-bold text-cyan-800 lg:hidden">
              ← เลื่อนซ้าย–ขวาเพื่อดูเวรครบทั้งสัปดาห์ (หรือกด &ldquo;การ์ดรายวัน&rdquo; / &ldquo;ปฏิทินรายเดือน&rdquo;) →
            </p>
            <div className="mt-2 w-full max-w-full overflow-x-auto rounded-2xl border border-slate-200 shadow-xs lg:mt-5">
              <table className="w-full min-w-[920px] table-fixed text-left text-sm">
                <thead className="bg-slate-950 text-white">
                  <tr>
                    <th className="w-[170px] min-w-[170px] max-w-[180px] whitespace-nowrap p-3 text-xs font-black">งาน / วัน</th>
                    {days.map((day) => {
                      const isToday = day.date === todayStr;
                      return (
                        <th
                          className={`w-[calc((100%-170px)/5)] min-w-[150px] p-2 text-center transition ${
                            selectedDutyDate === day.date
                              ? "bg-cyan-900"
                              : isToday
                                ? "bg-slate-900"
                                : ""
                          }`}
                          key={day.value}
                        >
                          <div className="flex flex-col items-center justify-between gap-1">
                            <button
                              className="w-full rounded-xl px-2 py-1.5 text-center transition hover:bg-white/10"
                              onClick={() => onSelectDutyDate(day.date)}
                              type="button"
                            >
                              <span className="block whitespace-nowrap text-xs font-black">
                                {day.label}{" "}
                                {new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
                                  day: "numeric",
                                  month: "short",
                                }).format(new Date(`${day.date}T12:00:00`))}
                              </span>
                              {isToday ? (
                                <span className="mt-0.5 inline-block rounded-full bg-cyan-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                                  วันนี้
                                </span>
                              ) : null}
                            </button>
                            <button
                              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-cyan-200 hover:bg-white/25 hover:text-white"
                              onClick={() => onOpenInspection(day.date)}
                              title="ตรวจเวรวันนี้"
                              type="button"
                            >
                              <CheckCircle2 size={12} />
                              ตรวจเวร
                            </button>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {activeUniqueTasks.length === 0 ? (
                    <tr>
                      <td className="p-8 text-center text-xs font-bold text-slate-400" colSpan={6}>
                        ยังไม่มีหน้าที่เวรที่เปิดใช้งาน — กรุณากดปุ่ม &ldquo;สร้างหน้าที่เวรมาตรฐาน 5 หน้าที่ทันที&rdquo; ด้านบน
                      </td>
                    </tr>
                  ) : (
                    activeUniqueTasks.map((task) => (
                      <tr className="hover:bg-slate-50/50" key={task.id}>
                        <th className="w-[170px] min-w-[170px] max-w-[180px] bg-slate-50/70 p-3 align-top font-black text-slate-900">
                          <span className="block break-words text-sm font-black leading-snug text-slate-900" title={task.name}>
                            {task.name}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 whitespace-nowrap text-[11px] font-bold text-slate-500">
                            <span>{task.location || "ประจำห้อง"} · {task.slots_per_day} คน</span>
                            <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-black ${getDutyWeightMeta(getEffectiveTaskWeight(task)).badgeClass}`}>
                              น้ำหนัก {getEffectiveTaskWeight(task)}
                            </span>
                          </span>
                        </th>
                        {days.map((day) => {
                          const isActiveOnThisDay = task.active_weekdays.includes(day.value);
                          const aliasIds = taskAliasIds.get(task.id) || [task.id];
                          const slotAssignments = assignments.filter(
                            (a) => aliasIds.includes(a.duty_task_id) && a.duty_date === day.date,
                          );

                          return (
                            <td
                              className={`w-[calc((100%-170px)/5)] min-w-[150px] p-2 align-top ${
                                selectedDutyDate === day.date ? "bg-cyan-50/30" : ""
                              }`}
                              key={day.date}
                            >
                              {!isActiveOnThisDay ? (
                                <div className="py-3 text-center text-xs font-bold text-slate-300">
                                  ไม่มีเวรวันนี้
                                </div>
                              ) : (
                                <div className="space-y-1.5">
                                  {slotAssignments.map((assignment) => {
                                    const student = studentMap.get(assignment.student_id);
                                    const statusConfig = DUTY_STATUS_CONFIG[assignment.status];

                                    return (
                                      <div
                                        className={`group relative flex items-center justify-between gap-1.5 rounded-xl border p-2 text-xs transition ${statusConfig.badgeClass}`}
                                        key={assignment.id}
                                      >
                                        <div className="min-w-0 flex-1">
                                          <p className="truncate font-black">
                                            {student?.student_code ? `${student.student_code}. ` : ""}
                                            {student
                                              ? `${student.first_name} ${student.last_name}`
                                              : "-"}
                                          </p>
                                          <span className="text-[10px] font-bold opacity-80">
                                            {statusConfig.label}
                                          </span>
                                        </div>

                                        <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                                          <button
                                            className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-cyan-800"
                                            onClick={() => onOpenAssignModal(task, day.date, assignment)}
                                            title="เปลี่ยนตัวนักเรียน"
                                            type="button"
                                          >
                                            <Edit3 size={13} />
                                          </button>
                                          {canManage ? (
                                            <button
                                              className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-rose-600"
                                              onClick={() => void onDeleteAssignment(assignment.id)}
                                              title="นำออกจากช่อง"
                                              type="button"
                                            >
                                              <Trash2 size={13} />
                                            </button>
                                          ) : null}
                                        </div>
                                      </div>
                                    );
                                  })}

                                  {slotAssignments.length < task.slots_per_day ? (
                                    <button
                                      className="w-full rounded-xl border border-dashed border-slate-300 bg-white/70 py-1.5 text-center text-xs font-black text-slate-500 hover:border-cyan-400 hover:bg-cyan-50/50 hover:text-cyan-800"
                                      disabled={busy || !canManage}
                                      onClick={() => onOpenAssignModal(task, day.date)}
                                      type="button"
                                    >
                                      + มอบหมาย
                                    </button>
                                  ) : null}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : viewMode === "cards" ? (
          /* Daily Cards View (Weekly) */
          <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {days.map((day) => {
              const dayAssignments = assignments.filter((a) => a.duty_date === day.date);
              const isToday = day.date === todayStr;

              return (
                <div
                  className={`rounded-2xl border p-4 transition ${
                    isToday
                      ? "border-cyan-400 bg-cyan-50/20 shadow-md ring-1 ring-cyan-300"
                      : "border-slate-200 bg-white shadow-xs"
                  }`}
                  key={day.date}
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-black text-slate-900">{day.label}</h4>
                        {isToday ? (
                          <span className="rounded-full bg-cyan-600 px-2 py-0.5 text-[10px] font-black text-white">
                            วันนี้
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs font-bold text-slate-500">
                        {new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        }).format(new Date(`${day.date}T12:00:00`))}
                      </p>
                    </div>
                    <button
                      className="inline-flex items-center gap-1 rounded-xl bg-cyan-50 px-2.5 py-1.5 text-xs font-black text-cyan-800 hover:bg-cyan-100"
                      onClick={() => onOpenInspection(day.date)}
                      type="button"
                    >
                      <CheckCircle2 size={13} />
                      ตรวจเวร
                    </button>
                  </div>

                  <div className="mt-3 space-y-2.5">
                    {activeUniqueTasks
                      .filter((t) => t.active_weekdays.includes(day.value))
                      .map((task) => {
                        const aliasIds = taskAliasIds.get(task.id) || [task.id];
                        const list = dayAssignments.filter((a) =>
                          aliasIds.includes(a.duty_task_id),
                        );

                        return (
                          <div
                            className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 text-xs"
                            key={task.id}
                          >
                            <div className="flex items-center justify-between font-black text-slate-800">
                              <span>{task.name}</span>
                              <span className="text-[10px] font-bold text-slate-400">
                                {list.length}/{task.slots_per_day} คน
                              </span>
                            </div>
                            <div className="mt-1.5 space-y-1">
                              {list.map((assignment) => {
                                const s = studentMap.get(assignment.student_id);
                                const statusConfig = DUTY_STATUS_CONFIG[assignment.status];
                                return (
                                  <div
                                    className={`flex items-center justify-between rounded-lg border px-2 py-1 ${statusConfig.badgeClass}`}
                                    key={assignment.id}
                                  >
                                    <span className="font-bold">
                                      {s?.student_code ? `[${s.student_code}] ` : ""}
                                      {s ? `${s.first_name} ${s.last_name}` : "-"}
                                    </span>
                                    <span className="text-[10px]">{statusConfig.label}</span>
                                  </div>
                                );
                              })}
                              {list.length < task.slots_per_day ? (
                                <button
                                  className="w-full rounded-lg border border-dashed border-slate-300 py-1 text-center font-bold text-slate-400 hover:text-cyan-700"
                                  onClick={() => onOpenAssignModal(task, day.date)}
                                  type="button"
                                >
                                  + มอบหมาย
                                </button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Monthly Calendar View */
          <div className="mt-5 space-y-4">
            {/* Color Legend + Quick Hint */}
            {activeUniqueTasks.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  {activeUniqueTasks.map((task) => (
                    <span
                      key={task.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: getTaskDotColor(task.name) }}
                      />
                      {task.name}
                    </span>
                  ))}
                </div>
                <span className="hidden text-[11px] font-bold text-slate-500 md:inline">
                  คลิกเลขวันที่เพื่อเปิดดูสัปดาห์นั้น · คลิกชื่อนักเรียนเพื่อแก้ไข/สับเปลี่ยน
                </span>
              </div>
            ) : null}

            {/* Desktop & Tablet Monthly Calendar Grid */}
            <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 shadow-xs md:block">
              <table className="w-full min-w-[760px] table-fixed border-collapse text-left text-xs">
                <thead className="bg-slate-950 text-white">
                  <tr>
                    {monthCalendar.weekdayHeaders.map((day) => (
                      <th key={day.value} className="border-r border-slate-800 px-2.5 py-2.5 text-center font-black last:border-r-0">
                        {day.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {monthCalendar.weeks.map((week, weekIdx) => (
                    <tr key={weekIdx}>
                      {week.map((cell) => {
                        if (!cell.inMonth) {
                          return (
                            <td
                              key={cell.date}
                              className="min-h-28 border-r border-slate-200 bg-slate-50/80 p-2 align-top text-slate-300 last:border-r-0"
                            >
                              <span className="text-[11px] font-bold">{cell.dayOfMonth}</span>
                            </td>
                          );
                        }

                        const dayList = monthAssignments.filter((a) => a.duty_date === cell.date);
                        const isToday = cell.date === todayStr;
                        const activeTasksToday = activeUniqueTasks.filter((t) =>
                          t.active_weekdays.includes(cell.weekday),
                        );

                        return (
                          <td
                            key={cell.date}
                            className={`border-r border-slate-200 p-2 align-top last:border-r-0 ${
                              isToday ? "bg-cyan-50/45" : ""
                            }`}
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-1 border-b border-slate-100 pb-1">
                              <button
                                className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-xs font-black text-slate-900 hover:bg-cyan-100 hover:text-cyan-900"
                                onClick={() => handleJumpToWeek(cell.date)}
                                title="คลิกเพื่อเปิดดูสัปดาห์นี้แบบเต็ม"
                                type="button"
                              >
                                <span>{cell.dayOfMonth}</span>
                                {isToday ? (
                                  <span className="rounded-full bg-cyan-600 px-1.5 py-0.5 text-[9px] font-black text-white">
                                    วันนี้
                                  </span>
                                ) : null}
                              </button>
                              {dayList.length > 0 ? (
                                <button
                                  className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                                  onClick={() => onOpenInspection(cell.date)}
                                  title="ตรวจเวรวันนี้"
                                  type="button"
                                >
                                  ตรวจ ({dayList.filter((a) => a.status !== "assigned").length}/{dayList.length})
                                </button>
                              ) : null}
                            </div>

                            <div className="space-y-1">
                              {activeTasksToday.map((task) => {
                                const aliasIds = taskAliasIds.get(task.id) || [task.id];
                                const taskList = dayList.filter((a) => aliasIds.includes(a.duty_task_id));

                                if (!taskList.length) {
                                  if (!canManage) return null;
                                  return (
                                    <button
                                      key={task.id}
                                      className="flex w-full items-center gap-1 rounded-md border border-dashed border-slate-200 px-1.5 py-0.5 text-left text-[10px] font-bold text-slate-400 hover:border-cyan-300 hover:bg-cyan-50/40 hover:text-cyan-800"
                                      disabled={busy}
                                      onClick={() => onOpenAssignModal(task, cell.date)}
                                      type="button"
                                    >
                                      <span
                                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                                        style={{ backgroundColor: getTaskDotColor(task.name) }}
                                      />
                                      <span className="truncate">+ {task.name}</span>
                                    </button>
                                  );
                                }

                                return (
                                  <div key={task.id} className="rounded-lg bg-slate-50/80 px-1.5 py-1">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="inline-flex min-w-0 items-center gap-1 text-[10px] font-black text-slate-600">
                                        <span
                                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                                          style={{ backgroundColor: getTaskDotColor(task.name) }}
                                        />
                                        <span className="truncate">{task.name}</span>
                                      </span>
                                      {canManage && taskList.length < task.slots_per_day ? (
                                        <button
                                          className="shrink-0 text-[10px] font-black text-cyan-700 hover:underline"
                                          onClick={() => onOpenAssignModal(task, cell.date)}
                                          title={`เพิ่มคนทำ ${task.name}`}
                                          type="button"
                                        >
                                          +
                                        </button>
                                      ) : null}
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap gap-1">
                                      {taskList.map((assignment) => {
                                        const s = studentMap.get(assignment.student_id);
                                        return (
                                          <button
                                            key={assignment.id}
                                            className="inline-flex max-w-full items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-800 hover:border-cyan-400 hover:bg-cyan-50"
                                            onClick={() => onOpenAssignModal(task, cell.date, assignment)}
                                            title={`${s ? `${s.first_name} ${s.last_name}` : "-"} (${DUTY_STATUS_CONFIG[assignment.status]?.label || assignment.status})`}
                                            type="button"
                                          >
                                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass(assignment.status)}`} />
                                            <span className="truncate">{s?.first_name || "-"}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Vertical Monthly Timeline */}
            <div className="space-y-3 md:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-700">
                  รายการเวรเดือน {monthCalendar.monthLabelTh}
                </span>
                <button
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700"
                  onClick={() => setMobileMonthOnlyAssigned((prev) => !prev)}
                  type="button"
                >
                  {mobileMonthOnlyAssigned ? "แสดงทุกวันในเดือน" : "เฉพาะวันที่มีเวร"}
                </button>
              </div>

              {mobileMonthDays.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs font-bold text-slate-500">
                  ไม่มีรายการเวรที่ตรงกับตัวกรองในเดือนนี้
                </div>
              ) : (
                mobileMonthDays.map((cell) => {
                  const dayList = monthAssignments.filter((a) => a.duty_date === cell.date);
                  const isToday = cell.date === todayStr;

                  return (
                    <div
                      key={cell.date}
                      className={`rounded-2xl border p-3.5 ${
                        isToday ? "border-cyan-400 bg-cyan-50/25" : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <button
                          className="text-left"
                          onClick={() => handleJumpToWeek(cell.date)}
                          type="button"
                        >
                          <span className="text-sm font-black text-slate-900">
                            {new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
                              weekday: "short",
                              day: "numeric",
                              month: "short",
                            }).format(new Date(`${cell.date}T12:00:00`))}
                          </span>
                          {isToday ? (
                            <span className="ml-2 rounded-full bg-cyan-600 px-2 py-0.5 text-[10px] font-black text-white">
                              วันนี้
                            </span>
                          ) : null}
                        </button>
                        {dayList.length > 0 ? (
                          <button
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 text-xs font-bold text-emerald-700"
                            onClick={() => onOpenInspection(cell.date)}
                            type="button"
                          >
                            <CheckCircle2 size={12} />
                            ตรวจเวร
                          </button>
                        ) : null}
                      </div>

                      <div className="mt-2.5 space-y-2">
                        {activeUniqueTasks
                          .filter((t) => t.active_weekdays.includes(cell.weekday))
                          .map((task) => {
                            const aliasIds = taskAliasIds.get(task.id) || [task.id];
                            const taskList = dayList.filter((a) => aliasIds.includes(a.duty_task_id));
                            return (
                              <div key={task.id} className="rounded-xl bg-slate-50 p-2 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="inline-flex items-center gap-1.5 font-black text-slate-800">
                                    <span
                                      className="h-2 w-2 rounded-full"
                                      style={{ backgroundColor: getTaskDotColor(task.name) }}
                                    />
                                    {task.name}
                                  </span>
                                  {canManage && taskList.length < task.slots_per_day ? (
                                    <button
                                      className="font-black text-cyan-700"
                                      onClick={() => onOpenAssignModal(task, cell.date)}
                                      type="button"
                                    >
                                      + มอบหมาย
                                    </button>
                                  ) : null}
                                </div>
                                {taskList.length > 0 ? (
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {taskList.map((assignment) => {
                                      const s = studentMap.get(assignment.student_id);
                                      return (
                                        <button
                                          key={assignment.id}
                                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-800"
                                          onClick={() => onOpenAssignModal(task, cell.date, assignment)}
                                          type="button"
                                        >
                                          <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass(assignment.status)}`} />
                                          {s?.student_code ? `${s.student_code}. ` : ""}
                                          {s ? `${s.first_name} ${s.last_name}` : "-"}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Collapsible Monthly Per-Student Duty Count Summary */}
            <details className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <summary className="cursor-pointer text-xs font-black text-slate-800 select-none">
                สรุปจำนวนครั้งเวรรายคนประจำเดือน {monthCalendar.monthLabelTh} ({students.length} คน)
              </summary>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
                {students.map((student) => {
                  const stat = monthlyCountsByStudent.get(student.id) || {
                    assigned: 0,
                    completed: 0,
                    missed: 0,
                    totalWeight: 0,
                  };
                  const isExcluded = Boolean(excludedStudentIds?.has(student.id));
                  return (
                    <div
                      key={student.id}
                      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-xs ${
                        isExcluded
                          ? "border-slate-200 bg-slate-100/80 text-slate-400"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className={`truncate font-bold ${isExcluded ? "line-through" : "text-slate-700"}`}>
                          {student.student_code ? `${student.student_code}. ` : ""}
                          {student.first_name} {student.last_name}
                        </span>
                        {isExcluded ? (
                          <span className="shrink-0 rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-black text-slate-600">
                            งดเวร
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-right font-black text-cyan-800">
                        {stat.assigned} ครั้ง
                        {stat.totalWeight > 0 ? (
                          <span className="ml-1 text-[10px] font-bold text-slate-500">
                            · {stat.totalWeight} แต้ม
                          </span>
                        ) : null}
                        {stat.completed > 0 ? (
                          <span className="ml-1 text-[10px] font-bold text-emerald-600">
                            (ผ่าน {stat.completed})
                          </span>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
