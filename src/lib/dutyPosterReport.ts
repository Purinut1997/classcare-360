import type { SchoolReportIdentity } from "./scheduleSettings";
import {
  buildOfficialDocumentCode,
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  buildOfficialReportCss,
  buildOfficialSignaturesHtml,
} from "./officialReport";
import { getEffectiveTaskWeight } from "./dutyFairScheduler";
import type { DutyAssignment, DutyTask, Student } from "../types/duty";

export interface MonthCalendarCell {
  date: string;
  dayOfMonth: number;
  weekday: number;
  inMonth: boolean;
}

export interface MonthCalendarStructure {
  year: number;
  monthIndex: number;
  monthStart: string;
  monthEnd: string;
  monthLabelTh: string;
  weekdayHeaders: Array<{ value: number; label: string; short: string }>;
  weeks: MonthCalendarCell[][];
}

const ALL_WEEKDAY_HEADERS = [
  { value: 1, label: "วันจันทร์", short: "จ." },
  { value: 2, label: "วันอังคาร", short: "อ." },
  { value: 3, label: "วันพุธ", short: "พ." },
  { value: 4, label: "วันพฤหัสบดี", short: "พฤ." },
  { value: 5, label: "วันศุกร์", short: "ศ." },
  { value: 6, label: "วันเสาร์", short: "ส." },
  { value: 7, label: "วันอาทิตย์", short: "อา." },
];

export function shiftMonthString(monthStr: string, offsetMonths: number): string {
  const [y, m] = monthStr.split("-").map(Number);
  const d = new Date(Date.UTC(y || 2026, (m || 1) - 1 + offsetMonths, 1));
  return d.toISOString().slice(0, 7);
}

export function formatThaiMonthYear(monthStr: string): string {
  const [y, m] = monthStr.split("-").map(Number);
  if (!y || !m) return monthStr;
  return new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(new Date(Date.UTC(y, m - 1, 15, 5, 0, 0)));
}

export function buildMonthCalendarWeeks(monthStr: string, includeWeekends: boolean): MonthCalendarStructure {
  const [y, m] = monthStr.split("-").map(Number);
  const year = Number.isFinite(y) && y > 1900 ? y : new Date().getUTCFullYear();
  const monthIndex = Number.isFinite(m) && m >= 1 && m <= 12 ? m - 1 : 0;

  const firstUtc = new Date(Date.UTC(year, monthIndex, 1));
  const lastUtc = new Date(Date.UTC(year, monthIndex + 1, 0));
  const monthStart = firstUtc.toISOString().slice(0, 10);
  const monthEnd = lastUtc.toISOString().slice(0, 10);
  const daysInMonth = lastUtc.getUTCDate();
  const firstIsoWeekday = firstUtc.getUTCDay() || 7;
  const gridStartUtc = new Date(Date.UTC(year, monthIndex, 1 - (firstIsoWeekday - 1)));
  const totalWeekRows = Math.ceil((firstIsoWeekday - 1 + daysInMonth) / 7);

  const rawWeeks: MonthCalendarCell[][] = [];
  for (let w = 0; w < totalWeekRows; w++) {
    const row: MonthCalendarCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cellUtc = new Date(gridStartUtc.getTime() + (w * 7 + d) * 86400000);
      const weekday = cellUtc.getUTCDay() || 7;
      if (!includeWeekends && weekday > 5) continue;
      row.push({
        date: cellUtc.toISOString().slice(0, 10),
        dayOfMonth: cellUtc.getUTCDate(),
        weekday,
        inMonth: cellUtc.getUTCFullYear() === year && cellUtc.getUTCMonth() === monthIndex,
      });
    }
    if (row.some((cell) => cell.inMonth)) {
      rawWeeks.push(row);
    }
  }

  return {
    year,
    monthIndex,
    monthStart,
    monthEnd,
    monthLabelTh: formatThaiMonthYear(monthStr),
    weekdayHeaders: includeWeekends ? ALL_WEEKDAY_HEADERS : ALL_WEEKDAY_HEADERS.slice(0, 5),
    weeks: rawWeeks,
  };
}

export function getTaskDotColor(name: string): string {
  if (name.includes("กวาด")) return "#2F7D5B";
  if (name.includes("ถู")) return "#2D72A3";
  if (name.includes("ขยะ")) return "#D98B26";
  if (name.includes("กระดาน") || name.includes("โต๊ะ")) return "#6B63B5";
  if (name.includes("ห้องน้ำ")) return "#0284c7";
  if (name.includes("ไฟ") || name.includes("แอร์") || name.includes("หน้าต่าง")) return "#0f766e";
  return "#1C342B";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getTaskMatchingIds(task: DutyTask, taskAliasIds?: Map<string, string[]>): string[] {
  return taskAliasIds?.get(task.id) || [task.id];
}

export function buildClassroomPosterHtml({
  roomName,
  schoolName,
  teacherName,
  weekStart,
  weekEnd,
  tasks,
  assignments,
  studentMap,
  taskAliasIds,
}: {
  roomName: string;
  schoolName: string;
  teacherName: string;
  weekStart: string;
  weekEnd: string;
  tasks: DutyTask[];
  assignments: DutyAssignment[];
  studentMap: Map<string, Student>;
  taskAliasIds?: Map<string, string[]>;
}): string {
  function addDays(baseDate: string, days: number): string {
    const d = new Date(`${baseDate}T12:00:00`);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  const days = [
    { label: "วันจันทร์", short: "จันทร์", date: weekStart, color: "#fef08a", darkColor: "#854d0e" },
    { label: "วันอังคาร", short: "อังคาร", date: addDays(weekStart, 1), color: "#fbcfe8", darkColor: "#9d174d" },
    { label: "วันพุธ", short: "พุธ", date: addDays(weekStart, 2), color: "#bbf7d0", darkColor: "#166534" },
    { label: "วันพฤหัสบดี", short: "พฤหัสฯ", date: addDays(weekStart, 3), color: "#fed7aa", darkColor: "#9a3412" },
    { label: "วันศุกร์", short: "ศุกร์", date: addDays(weekStart, 4), color: "#bae6fd", darkColor: "#075985" },
  ];

  const activeTasks = tasks.filter((t) => t.is_active);

  const formattedWeekStart = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
    day: "numeric",
    month: "short",
  }).format(new Date(`${weekStart}T12:00:00`));

  const formattedWeekEnd = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${weekEnd}T12:00:00`));

  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <title>ป้ายเวรทำความสะอาดประจำห้อง ${escapeHtml(roomName)}</title>
  <style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body {
      font-family: "TH Sarabun New", "Noto Sans Thai", "Prompt", Tahoma, sans-serif;
      color: #0f172a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .poster-container {
      width: 281mm;
      height: 194mm;
      margin: 0 auto;
      border: 4px dashed #0284c7;
      border-radius: 20px;
      padding: 12px 16px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: radial-gradient(circle at 10% 10%, #f0fdf4 0%, #ffffff 40%, #f0f9ff 100%);
    }
    .poster-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 3px solid #0284c7;
      padding-bottom: 8px;
    }
    .poster-title-area h1 {
      margin: 0;
      font-size: 26pt;
      font-weight: 900;
      color: #0369a1;
      line-height: 1.1;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .poster-title-area p {
      margin: 2px 0 0 0;
      font-size: 13pt;
      font-weight: 700;
      color: #475569;
    }
    .poster-badge {
      background: #e0f2fe;
      border: 2px solid #38bdf8;
      border-radius: 14px;
      padding: 6px 14px;
      text-align: right;
    }
    .poster-badge .period-label {
      font-size: 10pt;
      font-weight: 800;
      color: #0369a1;
      text-transform: uppercase;
    }
    .poster-badge .period-dates {
      font-size: 14pt;
      font-weight: 900;
      color: #0f172a;
    }
    .poster-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 10px;
      margin-top: 10px;
      flex: 1;
    }
    .day-column {
      background: #ffffff;
      border: 2px solid #cbd5e1;
      border-radius: 14px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      box-shadow: 0 2px 5px rgba(0,0,0,0.04);
    }
    .day-header {
      padding: 6px 4px;
      text-align: center;
      font-size: 14pt;
      font-weight: 900;
      border-bottom: 2px solid #cbd5e1;
    }
    .day-body {
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex: 1;
      background: #fafafa;
    }
    .task-block {
      background: #ffffff;
      border: 1.5px solid #e2e8f0;
      border-radius: 10px;
      padding: 6px 8px;
    }
    .task-title {
      font-size: 12pt;
      font-weight: 800;
      color: #1e293b;
      margin-bottom: 4px;
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .student-pill {
      background: #f0fdf4;
      border: 1px solid #86efac;
      border-radius: 6px;
      padding: 2px 6px;
      font-size: 11pt;
      font-weight: 700;
      color: #166534;
      margin-bottom: 3px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .student-pill:last-child {
      margin-bottom: 0;
    }
    .student-code {
      font-size: 9pt;
      color: #15803d;
      font-weight: 800;
    }
    .empty-slot {
      font-size: 10pt;
      color: #94a3b8;
      text-align: center;
      padding: 4px;
    }
    .poster-footer {
      border-top: 2px solid #e2e8f0;
      padding-top: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5pt;
      font-weight: 700;
      color: #64748b;
    }
    .poster-footer .slogan {
      color: #0284c7;
    }
    .poster-footer .teacher {
      color: #1e293b;
    }
  </style>
</head>
<body>
  <div class="poster-container">
    <div class="poster-header">
      <div class="poster-title-area">
        <h1>ตารางเวรทำความสะอาดประจำห้อง ${escapeHtml(roomName)}</h1>
        <p>${escapeHtml(schoolName)} · ร่วมสร้างห้องเรียนสะอาด น่าอยู่ มีระเบียบวินัย</p>
      </div>
      <div class="poster-badge">
        <div class="period-label">สัปดาห์ประจำวันที่</div>
        <div class="period-dates">${formattedWeekStart} - ${formattedWeekEnd}</div>
      </div>
    </div>

    <div class="poster-grid">
      ${days
        .map((day) => {
          const dayAssignments = assignments.filter((a) => a.duty_date === day.date);

          return `
        <div class="day-column">
          <div class="day-header" style="background:${day.color}; color:${day.darkColor};">
            ${day.label}
          </div>
          <div class="day-body">
            ${activeTasks
              .map((task) => {
                const matchIds = getTaskMatchingIds(task, taskAliasIds);
                const list = dayAssignments.filter((a) => matchIds.includes(a.duty_task_id));
                return `
              <div class="task-block">
                <div class="task-title">
                  <span style="display:inline-block;width:8px;height:8px;border-radius:9999px;background:${getTaskDotColor(task.name)};flex-shrink:0;"></span>
                  <span>${escapeHtml(task.name)}</span>
                </div>
                ${
                  list.length > 0
                    ? list
                        .map((a) => {
                          const s = studentMap.get(a.student_id);
                          return `
                    <div class="student-pill">
                      <span>${escapeHtml(s ? `${s.first_name} ${s.last_name}` : "-")}</span>
                      ${s?.student_code ? `<span class="student-code">#${escapeHtml(s.student_code)}</span>` : ""}
                    </div>
                  `;
                        })
                        .join("")
                    : `<div class="empty-slot">—</div>`
                }
              </div>
            `;
              })
              .join("")}
          </div>
        </div>
      `;
        })
        .join("")}
    </div>

    <div class="poster-footer">
      <div class="slogan">"ห้องเรียนสะอาด จิตใจแจ่มใส ร่วมใจดูแลของส่วนรวม"</div>
      <div class="teacher">ครูประจำชั้น: ${escapeHtml(teacherName || "................................................")}</div>
    </div>
  </div>
  <script>
    window.addEventListener("load", function() {
      setTimeout(function() {
        window.print();
      }, 400);
    });
  </script>
</body>
</html>`;
}

export function buildMonthlyDutyPosterHtml({
  roomName,
  schoolName,
  teacherName,
  month,
  tasks,
  assignments,
  studentMap,
  taskAliasIds,
}: {
  roomName: string;
  schoolName: string;
  teacherName: string;
  month: string;
  tasks: DutyTask[];
  assignments: DutyAssignment[];
  studentMap: Map<string, Student>;
  taskAliasIds?: Map<string, string[]>;
}): string {
  const activeTasks = tasks.filter((t) => t.is_active);
  const hasWeekendDuties = activeTasks.some((t) => t.active_weekdays.some((d) => d >= 6));
  const calendar = buildMonthCalendarWeeks(month, hasWeekendDuties);
  const monthAssignments = assignments.filter(
    (item) => item.duty_date >= calendar.monthStart && item.duty_date <= calendar.monthEnd,
  );
  const assignedStudentsCount = new Set(monthAssignments.map((item) => item.student_id)).size;

  const dayColors: Record<number, { bg: string; color: string }> = {
    1: { bg: "#fef08a", color: "#854d0e" },
    2: { bg: "#fbcfe8", color: "#9d174d" },
    3: { bg: "#bbf7d0", color: "#166534" },
    4: { bg: "#fed7aa", color: "#9a3412" },
    5: { bg: "#bae6fd", color: "#075985" },
    6: { bg: "#ddd6fe", color: "#5b21b6" },
    7: { bg: "#fecdd3", color: "#9f1239" },
  };

  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <title>ป้ายเวรรายเดือน ${escapeHtml(calendar.monthLabelTh)} · ห้อง ${escapeHtml(roomName)}</title>
  <style>
    @page { size: A4 landscape; margin: 7mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body {
      font-family: "TH Sarabun New", "Sarabun", "Noto Sans Thai", Tahoma, sans-serif;
      color: #0f172a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 283mm;
      height: 196mm;
      margin: 0 auto;
      border: 3px dashed #0284c7;
      border-radius: 16px;
      padding: 8px 12px;
      display: flex;
      flex-direction: column;
      background: radial-gradient(circle at 12% 10%, #f0fdf4 0%, #ffffff 42%, #f0f9ff 100%);
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2.5px solid #0284c7;
      padding-bottom: 6px;
      margin-bottom: 6px;
    }
    .header h1 {
      margin: 0;
      font-size: 21pt;
      font-weight: 900;
      color: #0369a1;
      line-height: 1.05;
    }
    .header p {
      margin: 2px 0 0;
      font-size: 11.5pt;
      font-weight: 700;
      color: #475569;
    }
    .badge {
      background: #e0f2fe;
      border: 1.5px solid #38bdf8;
      border-radius: 12px;
      padding: 4px 12px;
      text-align: right;
    }
    .badge small {
      display: block;
      font-size: 9.5pt;
      font-weight: 800;
      color: #0369a1;
    }
    .badge strong {
      display: block;
      font-size: 14pt;
      font-weight: 900;
      color: #0f172a;
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 14px;
      margin-bottom: 6px;
      font-size: 10.5pt;
      font-weight: 700;
      color: #1e293b;
    }
    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      padding: 1px 8px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      display: inline-block;
      flex-shrink: 0;
    }
    table.cal {
      width: 100%;
      flex: 1;
      border-collapse: separate;
      border-spacing: 0;
      table-layout: fixed;
      border: 1.5px solid #94a3b8;
      border-radius: 10px;
      overflow: hidden;
      background: #ffffff;
    }
    table.cal thead th {
      padding: 4px;
      font-size: 12pt;
      font-weight: 900;
      text-align: center;
      border-bottom: 1.5px solid #94a3b8;
      border-right: 1px solid #cbd5e1;
    }
    table.cal thead th:last-child { border-right: 0; }
    table.cal tbody td {
      vertical-align: top;
      border-bottom: 1px solid #cbd5e1;
      border-right: 1px solid #cbd5e1;
      padding: 3px 5px;
      font-size: 9.5pt;
      line-height: 1.12;
    }
    table.cal tbody tr:last-child td { border-bottom: 0; }
    table.cal tbody td:last-child { border-right: 0; }
    table.cal tbody td.out-month {
      background: #f8fafc;
      color: #94a3b8;
    }
    .day-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 2px;
      border-bottom: 1px dotted #e2e8f0;
      padding-bottom: 1px;
    }
    .day-num {
      font-size: 11.5pt;
      font-weight: 900;
      color: #0f172a;
    }
    .out-month .day-num { color: #cbd5e1; font-weight: 700; }
    .day-count {
      font-size: 8.5pt;
      font-weight: 700;
      color: #0284c7;
    }
    .task-line {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      margin-bottom: 1.5px;
      font-size: 9.2pt;
    }
    .task-line .dot { margin-top: 3px; width: 6px; height: 6px; }
    .task-name {
      font-weight: 800;
      color: #334155;
      white-space: nowrap;
    }
    .student-names {
      color: #0f172a;
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .empty-day {
      color: #cbd5e1;
      font-size: 9pt;
      text-align: center;
      padding-top: 6px;
    }
    .footer {
      margin-top: 6px;
      padding-top: 4px;
      border-top: 1.5px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5pt;
      font-weight: 700;
      color: #475569;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <h1>ป้ายตารางเวรประจำเดือน ${escapeHtml(calendar.monthLabelTh)} · ห้อง ${escapeHtml(roomName)}</h1>
        <p>${escapeHtml(schoolName)} · ร่วมสร้างห้องเรียนสะอาด น่าอยู่ มีระเบียบวินัย</p>
      </div>
      <div class="badge">
        <small>สรุปประจำเดือน</small>
        <strong>${monthAssignments.length} งาน · นักเรียน ${assignedStudentsCount} คน</strong>
      </div>
    </div>

    <div class="legend">
      ${activeTasks
        .map(
          (task) => `
        <span class="legend-item">
          <span class="dot" style="background:${getTaskDotColor(task.name)};"></span>
          <span>${escapeHtml(task.name)}</span>
        </span>`,
        )
        .join("")}
    </div>

    <table class="cal">
      <thead>
        <tr>
          ${calendar.weekdayHeaders
            .map((day) => {
              const tone = dayColors[day.value] || { bg: "#e2e8f0", color: "#0f172a" };
              return `<th style="background:${tone.bg};color:${tone.color};">${escapeHtml(day.label)}</th>`;
            })
            .join("")}
        </tr>
      </thead>
      <tbody>
        ${calendar.weeks
          .map(
            (week) => `
          <tr>
            ${week
              .map((cell) => {
                if (!cell.inMonth) {
                  return `<td class="out-month"><div class="day-top"><span class="day-num">${cell.dayOfMonth}</span></div></td>`;
                }
                const dayList = monthAssignments.filter((a) => a.duty_date === cell.date);
                const taskLines = activeTasks
                  .map((task) => {
                    const matchIds = getTaskMatchingIds(task, taskAliasIds);
                    const matched = dayList.filter((a) => matchIds.includes(a.duty_task_id));
                    if (!matched.length) return "";
                    const names = matched
                      .map((a) => {
                        const s = studentMap.get(a.student_id);
                        return s ? s.first_name : "-";
                      })
                      .join(", ");
                    return `
                      <div class="task-line">
                        <span class="dot" style="background:${getTaskDotColor(task.name)};"></span>
                        <span><span class="task-name">${escapeHtml(task.name)}:</span> <span class="student-names">${escapeHtml(names)}</span></span>
                      </div>`;
                  })
                  .filter(Boolean)
                  .join("");

                return `
                  <td>
                    <div class="day-top">
                      <span class="day-num">วันที่ ${cell.dayOfMonth}</span>
                      ${dayList.length ? `<span class="day-count">${dayList.length} คน</span>` : ""}
                    </div>
                    ${taskLines || `<div class="empty-day">—</div>`}
                  </td>`;
              })
              .join("")}
          </tr>`,
          )
          .join("")}
      </tbody>
    </table>

    <div class="footer">
      <span>"ห้องเรียนสะอาด จิตใจแจ่มใส ร่วมใจดูแลของส่วนรวม"</span>
      <span>ครูประจำชั้น: ${escapeHtml(teacherName || "................................................")}</span>
    </div>
  </div>
  <script>
    window.addEventListener("load", function() {
      setTimeout(function() { window.print(); }, 400);
    });
  </script>
</body>
</html>`;
}

export function buildMonthlyOfficialDutyHtml({
  roomName,
  schoolName,
  academicYear,
  teacherName,
  identity,
  month,
  tasks,
  assignments,
  students,
  studentMap,
  taskAliasIds,
}: {
  roomName: string;
  schoolName: string;
  academicYear: string;
  teacherName: string;
  identity: SchoolReportIdentity;
  month: string;
  tasks: DutyTask[];
  assignments: DutyAssignment[];
  students: Student[];
  studentMap: Map<string, Student>;
  taskAliasIds?: Map<string, string[]>;
}): string {
  const activeTasks = tasks.filter((t) => t.is_active);
  const hasWeekendDuties = activeTasks.some((t) => t.active_weekdays.some((d) => d >= 6));
  const calendar = buildMonthCalendarWeeks(month, hasWeekendDuties);
  const monthAssignments = assignments.filter(
    (item) => item.duty_date >= calendar.monthStart && item.duty_date <= calendar.monthEnd,
  );
  const assignedStudentIds = new Set(monthAssignments.map((item) => item.student_id));
  const completedCount = monthAssignments.filter(
    (item) => item.status === "completed" || item.status === "substituted",
  ).length;
  const missedCount = monthAssignments.filter((item) => item.status === "missed").length;

  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const countsByStudent = new Map<string, { assigned: number; completed: number; missed: number; weight: number }>();
  monthAssignments.forEach((item) => {
    const curr = countsByStudent.get(item.student_id) || { assigned: 0, completed: 0, missed: 0, weight: 0 };
    curr.assigned += 1;
    curr.weight += getEffectiveTaskWeight(taskById.get(item.duty_task_id));
    if (item.status === "completed" || item.status === "substituted") curr.completed += 1;
    if (item.status === "missed") curr.missed += 1;
    countsByStudent.set(item.student_id, curr);
  });

  const documentCode = buildOfficialDocumentCode("CC-DTY-M", calendar.monthStart, roomName);
  const logo = identity.schoolLogoDataUrl || "/brand/classcare-360-icon-128.png";

  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>รายงานตารางเวรประจำเดือน ${escapeHtml(calendar.monthLabelTh)} · ${escapeHtml(roomName)}</title>
  <style>
    ${buildOfficialReportCss({ dense: true, marginMm: 10, orientation: "landscape" })}
    .official-sheet { min-height: 190mm; width: 277mm; }
    table.duty-month-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      border: 1px solid #94a3b8;
      margin-top: 2mm;
      font-size: 8.8pt;
    }
    table.duty-month-table th {
      background: #e6f7fb;
      color: #0f2742;
      border: 1px solid #94a3b8;
      padding: 3px 4px;
      text-align: center;
      font-weight: 700;
    }
    table.duty-month-table td {
      border: 1px solid #cbd5e1;
      padding: 3px 4px;
      vertical-align: top;
      line-height: 1.15;
    }
    table.duty-month-table td.out { background: #f8fafc; color: #94a3b8; }
    .d-num { font-weight: 700; color: #0f2742; font-size: 9.5pt; margin-bottom: 2px; border-bottom: 1px dotted #e2e8f0; }
    .d-item { margin-bottom: 1.5px; font-size: 8.5pt; }
    .d-task { font-weight: 700; color: #334155; }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 3px 8px;
      margin-top: 2.5mm;
      padding: 4px 6px;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      background: #f8fafc;
      font-size: 8.3pt;
      break-inside: avoid;
    }
    .summary-title {
      grid-column: 1 / -1;
      font-weight: 700;
      color: #0f2742;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 2px;
      margin-bottom: 1px;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      gap: 4px;
    }
    @media print {
      .sheet-break { page-break-inside: avoid; break-inside: avoid; }
    }
  </style>
</head>
<body>
  <main class="official-sheet">
    ${buildOfficialHeaderHtml({
      classroomName: roomName,
      dateFrom: calendar.monthStart,
      dateTo: calendar.monthEnd,
      documentCode,
      identity: { ...identity, academicYear, schoolLogoDataUrl: logo },
      schoolName,
      subtitle: `ประจำเดือน ${calendar.monthLabelTh} · ปีการศึกษา ${academicYear || "-"}`,
      title: "รายงานตารางเวรทำความสะอาดประจำเดือน",
    })}

    <section class="official-kpi-grid">
      <div class="official-kpi"><span>งานเวรตลอดเดือน</span><strong>${monthAssignments.length} รายการ</strong></div>
      <div class="official-kpi"><span>นักเรียนปฏิบัติเวร</span><strong>${assignedStudentIds.size}/${students.length} คน</strong></div>
      <div class="official-kpi"><span>ตรวจผ่าน/ทำแทน</span><strong>${completedCount} รายการ</strong></div>
      <div class="official-kpi"><span>ไม่ปฏิบัติหน้าที่</span><strong>${missedCount} รายการ</strong></div>
    </section>

    <table class="duty-month-table">
      <thead>
        <tr>
          ${calendar.weekdayHeaders.map((day) => `<th>${escapeHtml(day.label)}</th>`).join("")}
        </tr>
      </thead>
      <tbody>
        ${calendar.weeks
          .map(
            (week) => `
          <tr>
            ${week
              .map((cell) => {
                if (!cell.inMonth) {
                  return `<td class="out"><div class="d-num">${cell.dayOfMonth}</div></td>`;
                }
                const dayList = monthAssignments.filter((a) => a.duty_date === cell.date);
                const rows = activeTasks
                  .map((task) => {
                    const matchIds = getTaskMatchingIds(task, taskAliasIds);
                    const matched = dayList.filter((a) => matchIds.includes(a.duty_task_id));
                    if (!matched.length) return "";
                    const studentText = matched
                      .map((a) => {
                        const s = studentMap.get(a.student_id);
                        return s ? `${s.student_code ? `${s.student_code}.` : ""}${s.first_name}` : "-";
                      })
                      .join(", ");
                    return `<div class="d-item"><span class="d-task">${escapeHtml(task.name)}:</span> ${escapeHtml(studentText)}</div>`;
                  })
                  .filter(Boolean)
                  .join("");

                return `<td><div class="d-num">วันที่ ${cell.dayOfMonth}</div>${rows || '<div class="d-item" style="color:#94a3b8">—</div>'}</td>`;
              })
              .join("")}
          </tr>`,
          )
          .join("")}
      </tbody>
    </table>

    ${
      students.length > 0
        ? `<section class="summary-grid">
            <div class="summary-title">สรุปจำนวนเวรรายบุคคลประจำเดือน (${students.length} คน) — เรียงตามเลขที่/รหัสนักเรียน</div>
            ${students
              .map((s) => {
                const stat = countsByStudent.get(s.id) || { assigned: 0, completed: 0, missed: 0, weight: 0 };
                return `<div class="summary-row"><span>${escapeHtml(s.student_code ? `${s.student_code}. ` : "")}${escapeHtml(s.first_name)}</span><strong>${stat.assigned} ครั้ง${stat.weight > 0 ? ` · ${stat.weight} แต้ม` : ""}${stat.completed ? ` (ผ่าน ${stat.completed})` : ""}</strong></div>`;
              })
              .join("")}
          </section>`
        : ""
    }

    <div class="official-closing-block sheet-break">
      <div class="official-certification">
        สรุปข้อมูลเดือน ${escapeHtml(calendar.monthLabelTh)} · หน้าที่หลัก ${activeTasks.length} งาน · มอบหมาย ${monthAssignments.length} รายการ · ขอรับรองว่าข้อมูลตารางเวรและการปฏิบัติหน้าที่ถูกต้องตรงตามจริง
      </div>
      ${buildOfficialSignaturesHtml([
        { name: teacherName, role: "ผู้จัดทำ / ครูประจำชั้น" },
        { name: identity.academicHeadName, role: "ผู้ตรวจสอบ / หัวหน้างานวิชาการ" },
        { name: identity.directorName, role: "ผู้รับรอง / ผู้อำนวยการโรงเรียน" },
      ])}
      ${buildOfficialFooterHtml({ confidential: true, documentCode })}
    </div>
  </main>
  <script>
    window.addEventListener("load", function() {
      setTimeout(function() { window.print(); }, 400);
    });
  </script>
</body>
</html>`;
}
