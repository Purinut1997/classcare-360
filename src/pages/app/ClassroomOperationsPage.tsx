import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  AlertCircle,
  Archive,
  ArrowRight,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Download,
  GraduationCap,
  LockKeyhole,
  Minus,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import QRCode from "qrcode";
import { ThaiDatePicker } from "../../components/shared/ThaiDatePicker";
import { StudentAssignModal } from "../../components/duty/StudentAssignModal";
import { DailyInspectionModal } from "../../components/duty/DailyInspectionModal";
import { DutyPosterModal, type DutyPrintRequest } from "../../components/duty/DutyPosterModal";
import { DutyScheduleView, type DutyScheduleViewMode } from "../../components/duty/DutyScheduleView";
import {
  buildClassroomPosterHtml,
  buildMonthCalendarWeeks,
  buildMonthlyDutyPosterHtml,
  buildMonthlyOfficialDutyHtml,
} from "../../lib/dutyPosterReport";
import { DUTY_STATUS_CONFIG } from "../../types/duty";

import { writeAuditLog } from "../../lib/auditLog";
import { formatThaiMonthYear, formatThaiShortDate, getBangkokDate } from "../../lib/date";
import {
  computeWeightedFairDutyPlan,
  DUTY_WEIGHT_OPTIONS,
  getDutyWeightMeta,
  getEffectiveTaskWeight,
  loadExcludedStudentIds,
  loadTaskWeightOverrides,
  saveExcludedStudentIds,
  saveTaskWeightOverride,
  suggestDefaultTaskWeight,
} from "../../lib/dutyFairScheduler";
import {
  buildOfficialDocumentCode,
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  buildOfficialReportCss,
  buildOfficialSignaturesHtml,
} from "../../lib/officialReport";
import { loadSchoolReportIdentity } from "../../lib/scheduleSettings";
import { isDemoSession } from "../../lib/auth";
import { hasWorkspaceCapability } from "../../lib/roles";
import { isSupabaseReady, supabase } from "../../lib/supabaseClient";
import { getTeacherClassroomScope } from "../../lib/teacherClassrooms";
import type { AppSessionContext } from "../../types/core";

type TabKey = "duty" | "tasks" | "locks" | "rollover" | "archive" | "parent-qr";
type DutyStatus =
  "assigned" | "completed" | "missed" | "excused" | "substituted";
type DutyGenerationScope = "day" | "month" | "term";

interface Classroom {
  academic_year: string | null;
  homeroom_teacher_profile_id?: string | null;
  id: string;
  name: string;
  status: string;
}
interface Student {
  classroom_id: string | null;
  first_name: string;
  id: string;
  last_name: string;
  student_code: string | null;
}
interface DutyTask {
  active_weekdays: number[];
  allow_substitute: boolean;
  checklist: string[];
  classroom_id: string;
  evidence_required: boolean;
  id: string;
  instructions: string | null;
  is_active: boolean;
  location: string | null;
  missed_points: number;
  name: string;
  positive_points: number;
  rotation_strategy: "balanced" | "random" | "fixed" | "manual";
  slots_per_day: number;
  sort_order: number;
  workload_weight?: number;
}
interface DutyAssignment {
  duty_date: string;
  duty_task_id: string;
  id: string;
  status: DutyStatus;
  student_id: string;
  substitute_student_id: string | null;
}
interface PeriodLock {
  classroom_id: string | null;
  id: string;
  module_key: "attendance" | "scores" | "savings";
  period_month: string;
  reason: string;
  status: "locked" | "unlocked";
}
interface UnlockRequest {
  id: string;
  lock_id: string;
  reason: string;
  status: string;
}
interface YearClosure {
  id: string;
  source_academic_year: string;
  source_classroom_id: string;
  status: string;
  summary: Record<string, number>;
  target_academic_year: string;
  target_classroom_id: string | null;
  undo_deadline: string | null;
}
interface YearTransition {
  closure_id: string;
  id: string;
  student_id: string;
  transition_type: "promoted" | "retained" | "graduated" | "transferred" | "inactive";
}
interface YearSnapshot {
  academic_year: string;
  classroom_name: string;
  created_at: string;
  id: string;
  record_counts: Record<string, number>;
}
interface PortalInvite {
  expires_at: string | null;
  id: string;
  invite_email: string;
  status: string;
  student_id: string;
}
interface BehaviorPoint {
  points: number;
  student_id: string;
}

const tabs: Array<{ icon: typeof CalendarCheck; key: TabKey; label: string }> =
  [
    { icon: CalendarCheck, key: "duty", label: "ตารางเวร" },
    { icon: Users, key: "tasks", label: "ตั้งค่าเวร" },
    { icon: LockKeyhole, key: "locks", label: "ล็อกข้อมูล" },
    { icon: GraduationCap, key: "rollover", label: "ปิดชั้น/เลื่อนชั้น" },
    { icon: Archive, key: "archive", label: "คลังย้อนหลัง" },
    { icon: QrCode, key: "parent-qr", label: "QR ผู้ปกครอง" },
  ];

const moduleLabels = {
  attendance: "เวลาเรียน",
  savings: "เงินออม",
  scores: "คะแนน",
};
const dutyWeekdays = [
  { label: "จันทร์", short: "จ.", value: 1 },
  { label: "อังคาร", short: "อ.", value: 2 },
  { label: "พุธ", short: "พ.", value: 3 },
  { label: "พฤหัสบดี", short: "พฤ.", value: 4 },
  { label: "ศุกร์", short: "ศ.", value: 5 },
  { label: "เสาร์", short: "ส.", value: 6 },
  { label: "อาทิตย์", short: "อา.", value: 7 },
];
const demoClassrooms: Classroom[] = [
  { academic_year: "2569", id: "demo-room", name: "ป.5/1", status: "active" },
];
const demoStudents: Student[] = [
  {
    classroom_id: "demo-room",
    first_name: "กิตติภพ",
    id: "demo-1",
    last_name: "ใจดี",
    student_code: "2454",
  },
  {
    classroom_id: "demo-room",
    first_name: "พิมพ์ชนก",
    id: "demo-2",
    last_name: "แสงทอง",
    student_code: "2455",
  },
  {
    classroom_id: "demo-room",
    first_name: "ธนกฤต",
    id: "demo-3",
    last_name: "มั่นคง",
    student_code: "2456",
  },
];

function mondayOf(date = new Date()) {
  const value = new Date(date);
  const day = value.getDay() || 7;
  value.setDate(value.getDate() - day + 1);
  return getBangkokDate(value);
}

function fullName(student: Student | undefined) {
  return student ? `${student.first_name} ${student.last_name}` : "-";
}

function dutyTaskKey(name: string) {
  return name.normalize("NFKC").replace(/[\s\u200B-\u200D\uFEFF]+/g, "").toLocaleLowerCase("th");
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function downloadJson(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

type OperationsMode = "duty" | "locks" | "year" | "parent";

export function ClassroomOperationsPage({
  mode = "duty",
  session,
}: {
  mode?: OperationsMode;
  session: AppSessionContext;
}) {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const requestedTab = searchParams.get("tab") as TabKey | null;

  const [tab, setTab] = useState<TabKey>(() => {
    if (requestedTab && ["duty", "locks", "rollover", "archive", "parent-qr"].includes(requestedTab)) {
      return requestedTab;
    }
    return mode === "locks" ? "locks" : mode === "year" ? "rollover" : mode === "parent" ? "parent-qr" : "duty";
  });
  const canManageDuty = hasWorkspaceCapability(session, "duty.manage");
  const isDemo = isDemoSession(session);
  const [classrooms, setClassrooms] = useState<Classroom[]>(isDemo ? demoClassrooms : []);
  const [students, setStudents] = useState<Student[]>(isDemo ? demoStudents : []);
  const [classroomId, setClassroomId] = useState(
    isDemo ? "demo-room" : "",
  );
  const [scopeFilter, setScopeFilter] = useState<"homeroom" | "all">("homeroom");

  const teacherScope = useMemo(
    () => getTeacherClassroomScope(session, classrooms),
    [classrooms, session],
  );

  const displayClassrooms = useMemo(() => {
    if (scopeFilter === "homeroom" && teacherScope.homeroomClassrooms.length > 0) {
      return teacherScope.homeroomClassrooms;
    }
    return classrooms.filter((room) => room.status === "active");
  }, [classrooms, scopeFilter, teacherScope]);

  const handleScopeChange = (nextScope: "homeroom" | "all") => {
    setScopeFilter(nextScope);
    if (nextScope === "homeroom" && teacherScope.homeroomClassrooms.length > 0) {
      if (!teacherScope.homeroomClassrooms.some((c) => c.id === classroomId)) {
        setClassroomId(teacherScope.homeroomClassrooms[0].id);
      }
    }
  };

  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date(`${getBangkokDate()}T12:00:00`)));
  const [tasks, setTasks] = useState<DutyTask[]>([]);
  const [assignments, setAssignments] = useState<DutyAssignment[]>([]);
  const [locks, setLocks] = useState<PeriodLock[]>([]);
  const [unlockRequests, setUnlockRequests] = useState<UnlockRequest[]>([]);
  const [closures, setClosures] = useState<YearClosure[]>([]);
  const [transitions, setTransitions] = useState<YearTransition[]>([]);
  const [snapshots, setSnapshots] = useState<YearSnapshot[]>([]);
  const [invitations, setInvitations] = useState<PortalInvite[]>([]);
  const [behaviorPoints, setBehaviorPoints] = useState<BehaviorPoint[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(
    isSupabaseReady
      ? null
      : "โหมดตัวอย่าง: เชื่อม Supabase เพื่อบันทึกข้อมูลจริง",
  );
  const [lockForm, setLockForm] = useState({
    module: "attendance" as keyof typeof moduleLabels,
    month: getBangkokDate().slice(0, 7),
    reason: "ตรวจสอบข้อมูลประจำเดือนเรียบร้อยแล้ว",
  });
  const [rolloverForm, setRolloverForm] = useState({
    targetClassroomId: "",
    targetYear: String(Number(session.workspace?.academicYear || "2569") + 1),
    note: "",
  });
  const [inviteForm, setInviteForm] = useState({
    days: "7",
    email: "",
    studentId: "",
  });
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [designerOpen, setDesignerOpen] = useState(false);
  const [taskDeleteCandidate, setTaskDeleteCandidate] = useState<DutyTask | null>(null);
  const [selectedDutyDate, setSelectedDutyDate] = useState(getBangkokDate());
  const [scheduleViewMode, setScheduleViewMode] = useState<DutyScheduleViewMode>("matrix");
  const [selectedMonth, setSelectedMonth] = useState(() => getBangkokDate().slice(0, 7));
  const [posterDefaultScope, setPosterDefaultScope] = useState<"week" | "month">("week");
  const [dutyGeneratorOpen, setDutyGeneratorOpen] = useState(false);
  const [assignModalState, setAssignModalState] = useState<{
    currentAssignment?: DutyAssignment | null;
    dutyDate: string;
    isOpen: boolean;
    task: DutyTask | null;
  }>({
    currentAssignment: null,
    dutyDate: "",
    isOpen: false,
    task: null,
  });
  const [inspectionModalOpen, setInspectionModalOpen] = useState(false);
  const [posterModalOpen, setPosterModalOpen] = useState(false);
  const [dutyGenerationScope, setDutyGenerationScope] = useState<DutyGenerationScope>("day");
  const [excludedStudentIds, setExcludedStudentIds] = useState<Set<string>>(() =>
    loadExcludedStudentIds(session.workspace?.id || "demo", isDemo ? "demo-room" : ""),
  );
  const [recentAbsenceDaysByStudent, setRecentAbsenceDaysByStudent] = useState<Map<string, number>>(
    () => new Map(),
  );
  const [dutyGenerationDates, setDutyGenerationDates] = useState(() => {
    const today = getBangkokDate();
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    return {
      day: today,
      month: today.slice(0, 7),
      termStart: month >= 5 && month <= 10 ? `${year}-05-01` : month >= 11 ? `${year}-11-01` : `${year - 1}-11-01`,
      termEnd: month >= 5 && month <= 10 ? `${year}-10-31` : month >= 11 ? `${year + 1}-03-31` : `${year}-03-31`,
    };
  });
  const [taskForm, setTaskForm] = useState({
    activeWeekdays: [1, 2, 3, 4, 5] as number[],
    allowSubstitute: true,
    checklist: "",
    evidenceRequired: false,
    instructions: "",
    isActive: true,
    location: "",
    missedPoints: -1,
    name: "",
    positivePoints: 1,
    rotationStrategy: "balanced" as DutyTask["rotation_strategy"],
    slotsPerDay: 1,
    workloadWeight: 1,
  });

  const roomStudents = useMemo(
    () => students.filter((student) => student.classroom_id === classroomId),
    [classroomId, students],
  );
  const studentMap = useMemo(
    () => new Map(students.map((student) => [student.id, student])),
    [students],
  );
  const classroomTasks = useMemo(
    () => tasks.filter((task) => task.classroom_id === classroomId),
    [classroomId, tasks],
  );
  const classroomTaskIds = useMemo(
    () => new Set(classroomTasks.map((task) => task.id)),
    [classroomTasks],
  );
  const selectedMonthBounds = useMemo(
    () => buildMonthCalendarWeeks(selectedMonth, false),
    [selectedMonth],
  );
  const roomAssignments = useMemo(
    () =>
      assignments.filter(
        (item) =>
          classroomTaskIds.has(item.duty_task_id) &&
          item.duty_date >= weekStart &&
          item.duty_date <= addDays(weekStart, 6),
      ),
    [assignments, classroomTaskIds, weekStart],
  );
  const monthAssignments = useMemo(
    () =>
      assignments.filter(
        (item) =>
          classroomTaskIds.has(item.duty_task_id) &&
          item.duty_date >= selectedMonthBounds.monthStart &&
          item.duty_date <= selectedMonthBounds.monthEnd,
      ),
    [assignments, classroomTaskIds, selectedMonthBounds.monthEnd, selectedMonthBounds.monthStart],
  );
  const classroomTaskIdsKey = useMemo(
    () => Array.from(classroomTaskIds).sort().join(","),
    [classroomTaskIds],
  );
  const loadedAssignmentRangesRef = useRef<Set<string>>(new Set());
  const loadedTodayClassroomRef = useRef<string | null>(null);
  const hasWorkloadWeightColumnRef = useRef<boolean | null>(null);
  const hasWeightedDutyRpcRef = useRef<boolean | null>(null);
  const classroomIdRef = useRef(classroomId);
  useEffect(() => {
    classroomIdRef.current = classroomId;
  }, [classroomId]);
  const displayedDutyDays = useMemo(() => {
    const configured = new Set(classroomTasks.flatMap((task) => task.active_weekdays));
    const values = dutyWeekdays.filter((day) => configured.has(day.value));
    return values.length ? values : dutyWeekdays.slice(0, 5);
  }, [classroomTasks]);
  const uniqueTasks = useMemo(() => {
    const seen = new Set<string>();
    return classroomTasks.filter((task) => {
      const key = dutyTaskKey(task.name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [classroomTasks]);
  const taskAliasIds = useMemo(() => {
    const groups = new Map<string, string[]>();
    classroomTasks.forEach((task) => {
      const key = dutyTaskKey(task.name);
      groups.set(key, [...(groups.get(key) || []), task.id]);
    });
    return new Map(uniqueTasks.map((task) => [task.id, groups.get(dutyTaskKey(task.name)) || [task.id]]));
  }, [classroomTasks, uniqueTasks]);
  const selectedDayAssignments = useMemo(
    () => roomAssignments.filter((assignment) => assignment.duty_date === selectedDutyDate),
    [roomAssignments, selectedDutyDate],
  );
  const todayDutyDate = getBangkokDate();
  const todayDutyAssignments = useMemo(
    () => assignments.filter((assignment) => classroomTaskIds.has(assignment.duty_task_id) && assignment.duty_date === todayDutyDate),
    [assignments, classroomTaskIds, todayDutyDate],
  );
  const todayDutyGroups = useMemo(() => {
    const groups = new Map<string, { task: DutyTask | undefined; assignments: DutyAssignment[] }>();
    todayDutyAssignments.forEach((assignment) => {
      const existing = groups.get(assignment.duty_task_id);
      if (existing) existing.assignments.push(assignment);
      else groups.set(assignment.duty_task_id, {
        task: tasks.find((item) => item.id === assignment.duty_task_id),
        assignments: [assignment],
      });
    });
    const taskOrder = new Map(tasks.map((task, index) => [task.id, index]));
    return [...groups.entries()]
      .sort(([left], [right]) => (taskOrder.get(left) ?? Number.MAX_SAFE_INTEGER) - (taskOrder.get(right) ?? Number.MAX_SAFE_INTEGER))
      .map(([taskId, group]) => ({ taskId, ...group }));
  }, [tasks, todayDutyAssignments]);
  const pointsByStudent = useMemo(() => {
    const totals = new Map<string, number>();
    behaviorPoints.forEach((item) =>
      totals.set(
        item.student_id,
        (totals.get(item.student_id) || 0) + item.points,
      ),
    );
    return totals;
  }, [behaviorPoints]);

  useEffect(() => {
    setExcludedStudentIds(loadExcludedStudentIds(session.workspace?.id || "demo", classroomId));
  }, [classroomId, session.workspace?.id]);

  const handleToggleExcludedStudent = useCallback(
    (studentId: string) => {
      setExcludedStudentIds((prev) => {
        const next = new Set(prev);
        if (next.has(studentId)) next.delete(studentId);
        else next.add(studentId);
        saveExcludedStudentIds(session.workspace?.id || "demo", classroomId, next);
        return next;
      });
    },
    [classroomId, session.workspace?.id],
  );

  const handleSetExcludedStudents = useCallback(
    (nextIds: Iterable<string>) => {
      const next = new Set(nextIds);
      setExcludedStudentIds(next);
      saveExcludedStudentIds(session.workspace?.id || "demo", classroomId, next);
    },
    [classroomId, session.workspace?.id],
  );

  useEffect(() => {
    if (!dutyGeneratorOpen || !supabase || !session.workspace || !isUuid(session.workspace.id) || !classroomId || isDemo) {
      return;
    }
    const client = supabase;
    const wsId = session.workspace.id;
    let active = true;
    const sinceDate = addDays(todayDutyDate, -30);

    void (async () => {
      try {
        const { data: sessRows } = await client
          .from("attendance_sessions")
          .select("id,attendance_date")
          .eq("workspace_id", wsId)
          .eq("classroom_id", classroomId)
          .gte("attendance_date", sinceDate)
          .lte("attendance_date", todayDutyDate)
          .limit(200);
        if (!active) return;
        if (!sessRows || sessRows.length === 0) {
          setRecentAbsenceDaysByStudent(new Map());
          return;
        }
        const dateBySess = new Map<string, string>(
          (sessRows as Array<{ id: string; attendance_date: string }>).map((s) => [s.id, s.attendance_date]),
        );
        const { data: recRows } = await client
          .from("attendance_records")
          .select("session_id,student_id,status")
          .eq("workspace_id", wsId)
          .in("session_id", Array.from(dateBySess.keys()))
          .eq("status", "absent")
          .limit(2000);
        if (!active) return;
        if (!recRows || recRows.length === 0) {
          setRecentAbsenceDaysByStudent(new Map());
          return;
        }
        const datesByStudent = new Map<string, Set<string>>();
        (recRows as Array<{ session_id: string; student_id: string }>).forEach((rec) => {
          const d = dateBySess.get(rec.session_id);
          if (!d) return;
          if (!datesByStudent.has(rec.student_id)) datesByStudent.set(rec.student_id, new Set());
          datesByStudent.get(rec.student_id)!.add(d);
        });
        const counts = new Map<string, number>();
        datesByStudent.forEach((dates, sid) => counts.set(sid, dates.size));
        setRecentAbsenceDaysByStudent(counts);
      } catch {
        /* Non-blocking absence insight hint */
      }
    })();

    return () => {
      active = false;
    };
  }, [classroomId, dutyGeneratorOpen, isDemo, session.workspace, todayDutyDate]);

  const loadWorkspaceCore = useCallback(async () => {
    if (!supabase || !session.workspace || !isUuid(session.workspace.id) || isDemo) return;
    setBusy(true);
    const workspaceId = session.workspace.id;
    const client = supabase;

    const loadTasksWithFallback = async () => {
      if (hasWorkloadWeightColumnRef.current === false) {
        return client
          .from("duty_tasks")
          .select("id,classroom_id,name,location,instructions,checklist,active_weekdays,slots_per_day,positive_points,missed_points,rotation_strategy,allow_substitute,evidence_required,is_active,sort_order")
          .eq("workspace_id", workspaceId)
          .order("sort_order");
      }
      const withWeight = await client
        .from("duty_tasks")
        .select("id,classroom_id,name,location,instructions,checklist,active_weekdays,slots_per_day,positive_points,missed_points,rotation_strategy,allow_substitute,evidence_required,is_active,sort_order,workload_weight")
        .eq("workspace_id", workspaceId)
        .order("sort_order");
      if (withWeight.error && /workload_weight|42703|PGRST204/i.test(`${withWeight.error.code || ""} ${withWeight.error.message || ""}`)) {
        hasWorkloadWeightColumnRef.current = false;
        hasWeightedDutyRpcRef.current = false;
        return client
          .from("duty_tasks")
          .select("id,classroom_id,name,location,instructions,checklist,active_weekdays,slots_per_day,positive_points,missed_points,rotation_strategy,allow_substitute,evidence_required,is_active,sort_order")
          .eq("workspace_id", workspaceId)
          .order("sort_order");
      }
      if (!withWeight.error) {
        hasWorkloadWeightColumnRef.current = true;
      }
      return withWeight;
    };

    const [roomRes, studentRes, taskRes, behaviorRes] = await Promise.all([
      client
        .from("classrooms")
        .select("id,name,academic_year,status,homeroom_teacher_profile_id")
        .eq("workspace_id", workspaceId)
        .order("name"),
      client
        .from("students")
        .select("id,classroom_id,student_code,first_name,last_name")
        .eq("workspace_id", workspaceId)
        .eq("status", "active")
        .order("student_code"),
      loadTasksWithFallback(),
      client
        .from("behavior_records")
        .select("student_id,points")
        .eq("workspace_id", workspaceId)
        .eq("category", "งานเวรประจำชั้น"),
    ]);

    const coreError = [roomRes, studentRes, taskRes, behaviorRes].find((r) => r.error)?.error;
    if (coreError) setNotice(coreError.message);
    const roomRows = (roomRes.data || []) as Classroom[];
    const weightOverrides = loadTaskWeightOverrides(workspaceId);
    const hydratedTasks = ((taskRes.data || []) as DutyTask[]).map((item) => ({
      ...item,
      workload_weight: getEffectiveTaskWeight(item, weightOverrides),
    }));
    setClassrooms(roomRows);
    setStudents((studentRes.data || []) as Student[]);
    setTasks(hydratedTasks);
    setBehaviorPoints((behaviorRes.data || []) as BehaviorPoint[]);

    if (mode !== "duty") {
      const [lockRes, unlockRes, closureRes, snapshotRes, transitionRes, inviteRes] = await Promise.all([
        supabase
          .from("data_period_locks")
          .select("id,classroom_id,period_month,module_key,status,reason")
          .eq("workspace_id", workspaceId)
          .order("period_month", { ascending: false }),
        supabase
          .from("data_unlock_requests")
          .select("id,lock_id,reason,status")
          .eq("workspace_id", workspaceId)
          .order("created_at", { ascending: false }),
        supabase
          .from("academic_year_closures")
          .select(
            "id,source_classroom_id,target_classroom_id,source_academic_year,target_academic_year,status,summary,undo_deadline",
          )
          .eq("workspace_id", workspaceId)
          .order("created_at", { ascending: false }),
        supabase
          .from("academic_year_snapshots")
          .select("id,academic_year,classroom_name,record_counts,created_at")
          .eq("workspace_id", workspaceId)
          .order("created_at", { ascending: false }),
        supabase
          .from("student_year_transitions")
          .select("id,closure_id,student_id,transition_type")
          .eq("workspace_id", workspaceId),
        supabase
          .from("portal_invitations")
          .select("id,student_id,invite_email,status,expires_at")
          .eq("workspace_id", workspaceId)
          .eq("portal_role", "parent")
          .order("created_at", { ascending: false }),
      ]);
      setLocks((lockRes.data || []) as PeriodLock[]);
      setUnlockRequests((unlockRes.data || []) as UnlockRequest[]);
      setClosures((closureRes.data || []) as YearClosure[]);
      setSnapshots((snapshotRes.data || []) as YearSnapshot[]);
      setTransitions((transitionRes.data || []) as YearTransition[]);
      setInvitations((inviteRes.data || []) as PortalInvite[]);
    }

    const currentRoomId = classroomIdRef.current;
    const nextScope = getTeacherClassroomScope(session, roomRows);
    const initialRoom =
      currentRoomId && roomRows.some((room) => room.id === currentRoomId)
        ? currentRoomId
        : nextScope.defaultClassroomId ||
          roomRows.find((room) => room.status === "active")?.id ||
          roomRows[0]?.id ||
          "";
    if (initialRoom !== currentRoomId) {
      setClassroomId(initialRoom);
    }
    setRolloverForm((current) => ({
      ...current,
      targetClassroomId:
        current.targetClassroomId ||
        roomRows.find(
          (room) => room.id !== initialRoom && room.status === "active",
        )?.id ||
        "",
    }));
    setBusy(false);
  }, [isDemo, mode, session]);

  const ensureAssignmentRangeLoaded = useCallback(
    async (rangeStart: string, rangeEnd: string, force = false): Promise<DutyAssignment[] | null> => {
      if (!supabase || !session.workspace || !isUuid(session.workspace.id) || isDemo) return null;
      if (!classroomId || !classroomTaskIdsKey) return [];

      const workspaceId = session.workspace.id;
      const cacheKey = `${workspaceId}:${classroomId}:${rangeStart}:${rangeEnd}:${classroomTaskIdsKey}`;
      if (!force && loadedAssignmentRangesRef.current.has(cacheKey)) {
        return null;
      }

      const taskIds = classroomTaskIdsKey.split(",").filter(Boolean);
      if (!taskIds.length) return [];

      const shouldIncludeToday =
        loadedTodayClassroomRef.current !== `${classroomId}:${classroomTaskIdsKey}` &&
        (todayDutyDate < rangeStart || todayDutyDate > rangeEnd);

      const rangeQuery = supabase
        .from("duty_assignments")
        .select("id,duty_task_id,duty_date,student_id,substitute_student_id,status")
        .eq("workspace_id", workspaceId)
        .in("duty_task_id", taskIds)
        .gte("duty_date", rangeStart)
        .lte("duty_date", rangeEnd)
        .order("duty_date")
        .limit(5000);

      const [rangeRes, todayRes] = await Promise.all([
        rangeQuery,
        shouldIncludeToday
          ? supabase
              .from("duty_assignments")
              .select("id,duty_task_id,duty_date,student_id,substitute_student_id,status")
              .eq("workspace_id", workspaceId)
              .in("duty_task_id", taskIds)
              .eq("duty_date", todayDutyDate)
          : Promise.resolve(null),
      ]);

      if (rangeRes.error) {
        setNotice(rangeRes.error.message);
        return null;
      }

      loadedAssignmentRangesRef.current.add(cacheKey);
      if (todayDutyDate >= rangeStart && todayDutyDate <= rangeEnd || (todayRes && !todayRes.error)) {
        loadedTodayClassroomRef.current = `${classroomId}:${classroomTaskIdsKey}`;
      }

      const rows = (rangeRes.data || []) as DutyAssignment[];
      const todayRows = todayRes && !todayRes.error ? ((todayRes.data || []) as DutyAssignment[]) : [];
      const taskIdSet = new Set(taskIds);

      setAssignments((current) => {
        const preserved = current.filter((item) => {
          if (!taskIdSet.has(item.duty_task_id)) return true;
          if (item.duty_date >= rangeStart && item.duty_date <= rangeEnd) return false;
          if (shouldIncludeToday && item.duty_date === todayDutyDate) return false;
          return true;
        });
        return [...preserved, ...rows, ...todayRows];
      });
      return rows;
    },
    [classroomId, classroomTaskIdsKey, isDemo, session.workspace, todayDutyDate],
  );

  // Load workspace classrooms, students, and tasks ONCE per workspace/mode
  useEffect(() => {
    void loadWorkspaceCore();
  }, [loadWorkspaceCore]);

  // Load ONLY the active classroom's duty assignments for the visible week or month
  useEffect(() => {
    if (!classroomId || !classroomTaskIdsKey) return;
    const rangeStart =
      scheduleViewMode === "month" ? selectedMonthBounds.monthStart : addDays(weekStart, -7);
    const rangeEnd =
      scheduleViewMode === "month" ? selectedMonthBounds.monthEnd : addDays(weekStart, 13);
    void ensureAssignmentRangeLoaded(rangeStart, rangeEnd);
  }, [
    classroomId,
    classroomTaskIdsKey,
    ensureAssignmentRangeLoaded,
    scheduleViewMode,
    selectedMonthBounds.monthEnd,
    selectedMonthBounds.monthStart,
    weekStart,
  ]);

  useEffect(() => {
    setTab(
      mode === "locks"
        ? "locks"
        : mode === "year"
          ? "rollover"
          : mode === "parent"
            ? "parent-qr"
            : "duty",
    );
  }, [mode]);

  useEffect(() => setSelectedDutyDate(weekStart), [weekStart]);

  async function refreshOperations() {
    loadedAssignmentRangesRef.current.clear();
    loadedTodayClassroomRef.current = null;
    setBusy(true);
    await loadWorkspaceCore();
    const rangeStart =
      scheduleViewMode === "month" ? selectedMonthBounds.monthStart : addDays(weekStart, -7);
    const rangeEnd =
      scheduleViewMode === "month" ? selectedMonthBounds.monthEnd : addDays(weekStart, 13);
    await ensureAssignmentRangeLoaded(rangeStart, rangeEnd, true);
    setNotice("รีเฟรชข้อมูลเวรและกิจกรรมประจำห้องเรียบร้อยแล้ว");
    setBusy(false);
  }

  async function printDutyReport(targetWeekStart = weekStart) {
    if (!session.workspace || !classroomId) return;
    const normalizedPrintWeek = mondayOf(new Date(`${targetWeekStart}T12:00:00`));
    const reportWindow = window.open("", "classcare-duty-report", "width=1200,height=820");
    if (!reportWindow) {
      setNotice("เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up สำหรับเว็บไซต์นี้แล้วลองอีกครั้ง");
      return;
    }
    reportWindow.opener = null;
    reportWindow.document.write('<!doctype html><html lang="th"><head><meta charset="utf-8"><title>กำลังเตรียมตารางเวร</title></head><body style="font-family:Tahoma,sans-serif;padding:32px;color:#0f172a">กำลังเตรียมเอกสาร A4...</body></html>');
    reportWindow.document.close();

    const identity = loadSchoolReportIdentity(session.workspace?.id);
    const classroom = classrooms.find((item) => item.id === classroomId);
    const reportDays = displayedDutyDays.map((day) => ({
      ...day,
      date: addDays(normalizedPrintWeek, day.value - 1),
    }));
    const weekEnd = reportDays[reportDays.length - 1]?.date || addDays(normalizedPrintWeek, 4);
    let reportAssignments = assignments.filter(
      (item) =>
        classroomTaskIds.has(item.duty_task_id) &&
        item.duty_date >= normalizedPrintWeek &&
        item.duty_date <= addDays(normalizedPrintWeek, 6),
    );
    if (supabase && classroomTaskIds.size && isUuid(session.workspace.id) && !isDemo) {
      setBusy(true);
      const result = await supabase
        .from("duty_assignments")
        .select("id,duty_task_id,duty_date,student_id,substitute_student_id,status")
        .eq("workspace_id", session.workspace.id)
        .in("duty_task_id", Array.from(classroomTaskIds))
        .gte("duty_date", normalizedPrintWeek)
        .lte("duty_date", addDays(normalizedPrintWeek, 6))
        .order("duty_date");
      setBusy(false);
      if (result.error) {
        reportWindow.close();
        setNotice(`ไม่สามารถเตรียมข้อมูลสำหรับพิมพ์ได้: ${result.error.message}`);
        return;
      }
      reportAssignments = (result.data || []) as DutyAssignment[];
    }
    const dateLabel = (value: string, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("th-TH-u-ca-buddhist", options || { day: "numeric", month: "short", year: "numeric" })
        .format(new Date(`${value}T12:00:00`));
    const taskRows = uniqueTasks
      .filter((task) => task.is_active)
      .map((task) => {
        const cells = reportDays.map(({ date }) => {
          const list = reportAssignments.filter(
            (item) => (taskAliasIds.get(task.id) || [task.id]).includes(item.duty_task_id) && item.duty_date === date,
          );
          if (!list.length) return '<td><span class="empty">— ไม่มีเวร —</span></td>';
          return `<td>${list.map((assignment) => {
            const student = studentMap.get(assignment.student_id);
            const substitute = assignment.substitute_student_id ? studentMap.get(assignment.substitute_student_id) : null;
            return `<div class="student"><b>${escapeDutyHtml(student?.student_code || "-")}</b><span>${escapeDutyHtml(fullName(student))}</span>${substitute ? `<small>แทนโดย ${escapeDutyHtml(fullName(substitute))}</small>` : ""}</div>`;
          }).join("")}</td>`;
        }).join("");
        return `<tr><th><strong>${escapeDutyHtml(task.name)}</strong>${task.location ? `<small>${escapeDutyHtml(task.location)}</small>` : ""}</th>${cells}</tr>`;
      }).join("");
    const assignmentCount = reportAssignments.length;
    const assignedStudentCount = new Set(reportAssignments.map((item) => item.student_id)).size;
    const teacherName = identity.teacherName || session.profile.displayName || "................................................";
    const schoolName = identity.schoolName && identity.schoolName !== "โรงเรียนตัวอย่าง ClassCare"
      ? identity.schoolName
      : session.workspace.schoolName;
    const logo = identity.schoolLogoDataUrl || "/brand/classcare-360-icon-128.png";
    const classroomName = classroom?.name || session.workspace.classroomName;
    const documentCode = buildOfficialDocumentCode("CC-DTY", normalizedPrintWeek, classroomName);

    reportWindow.document.open();
    reportWindow.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8" />
      <title>ตารางเวร ${escapeDutyHtml(classroom?.name || session.workspace.classroomName)}</title>
      <style>
        @page { size: A4 landscape; margin: 12mm; }
        * { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; }
        body { color: #101828; font-family: "TH Sarabun New", "Noto Sans Thai", Tahoma, sans-serif; font-size: 10.5pt; line-height: 1.12; }
        .sheet { display: grid; grid-template-rows: auto auto auto 1fr auto auto auto; height: 186mm; margin: 0 auto; overflow: hidden; position: relative; width: 273mm; }
        header { align-items: center; border-bottom: 2.5px solid #155eef; display: grid; grid-template-columns: 62px 1fr 62px; min-height: 64px; padding: 0 0 7px; }
        .logo { height: 54px; object-fit: contain; width: 54px; }
        .header-copy { text-align: center; }
        h1 { color: #07111f; font-size: 23px; line-height: 1.05; margin: 0; }
        .school { font-size: 13px; font-weight: 700; margin-top: 3px; }
        .period { color: #344054; font-size: 11px; font-weight: 700; margin-top: 3px; }
        .meta { display: grid; gap: 6px; grid-template-columns: 1.15fr .8fr 1fr 1.15fr; margin: 8px 0; }
        .meta div { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 7px; min-height: 38px; padding: 5px 8px; }
        .meta span { color: #475467; display: block; font-size: 9px; }
        .meta strong { color: #101828; display: block; font-size: 12px; margin-top: 2px; }
        table { border: 1px solid #b8c7d9; border-collapse: separate; border-radius: 8px; border-spacing: 0; overflow: hidden; table-layout: fixed; width: 100%; }
        thead th { background: #e6f7fb; border-bottom: 1px solid #b8c7d9; border-right: 1px solid #b8c7d9; border-top: 3px solid #0f2742; color: #0f2742; font-size: 10.5px; height: 34px; padding: 4px; text-align: center; }
        thead th:last-child { border-right: 0; }
        thead th:first-child { background: #d7f1f7; color: #0f2742; text-align: left; width: 27mm; }
        tbody th, tbody td { border-bottom: 1px solid #d8e1eb; border-right: 1px solid #d8e1eb; padding: 5px; vertical-align: top; }
        tbody tr:last-child th, tbody tr:last-child td { border-bottom: 0; }
        tbody tr > :last-child { border-right: 0; }
        tbody tr:nth-child(even) td { background: #f8fafc; }
        tbody th { background: #e6f7fb; color: #0f2742; font-size: 10.5px; text-align: left; }
        tbody th strong, tbody th small { display: block; }
        tbody th small { color: #667085; font-size: 8.5px; margin-top: 2px; }
        tbody td { height: ${uniqueTasks.filter((task) => task.is_active).length > 6 ? "13mm" : "16mm"}; text-align: center; }
        .student { align-items: baseline; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 6px; display: flex; gap: 4px; justify-content: center; margin-bottom: 3px; padding: 3px 5px; }
        .student:last-child { margin-bottom: 0; }
        .student b { color: #155eef; font-size: 8.5px; white-space: nowrap; }
        .student span { font-size: 9.5px; font-weight: 700; }
        .student small { color: #7f56d9; display: block; font-size: 7.5px; }
        .empty { color: #98a2b3; display: block; font-size: 9px; margin-top: 10px; }
        footer { align-items: end; display: grid; gap: 12px; grid-template-columns: 1.15fr 1fr 1fr; margin-top: 8px; }
        .summary { border: 1px solid #b9d5ff; border-radius: 9px; padding: 6px 8px; }
        .summary strong { display: block; font-size: 11px; }
        .summary p { color: #475467; margin: 2px 0 0; }
        .signature { min-height: 49px; padding-top: 18px; text-align: center; }
        .signature .line { border-bottom: 1px dotted #344054; display: inline-block; min-width: 160px; }
        .signature p { margin: 2px 0 0; }
        .generated { bottom: 0; color: #98a2b3; font-size: 7.5px; position: absolute; right: 0; }
        ${buildOfficialReportCss({ dense: true, marginMm: 12, orientation: "landscape" })}
        .official-sheet { height: 186mm; min-height: 0; width: 273mm; }
        .official-header { gap: 5mm; grid-template-columns: 18mm 1fr 18mm; padding-bottom: 1.5mm; }
        .official-logo-frame { height: 15mm; width: 15mm; }
        .official-logo { height: 14mm; width: 14mm; }
        .official-title { font-size: 15.5pt; }
        .official-school { font-size: 12pt; margin-top: .4mm; }
        .official-subtitle { font-size: 10pt; margin-top: .3mm; }
        .official-meta { font-size: 8.5pt; gap: .5mm 5mm; margin-bottom: 1.5mm; padding: 1mm 0; }
        .official-certification { font-size: 9pt; margin-top: 1.5mm; padding: 1mm 2mm; }
        .official-signatures { align-self: end; font-size: 9pt; gap: 6mm; margin: 3mm 5mm 5mm; }
        .official-signature-line { min-width: 32mm; }
        .official-signature-name, .official-signature-role { margin-top: .2mm; }
        .official-footer { font-size: 7.5pt; position: static; }
        @media print { .sheet { break-after: avoid; break-inside: avoid; margin: 0; page-break-after: avoid; page-break-inside: avoid; } }
      </style></head><body><main class="sheet official-sheet">
        ${buildOfficialHeaderHtml({ classroomName, dateFrom: normalizedPrintWeek, dateTo: weekEnd, documentCode, identity: { ...identity, schoolLogoDataUrl: logo }, schoolName, subtitle: `ปีการศึกษา ${classroom?.academic_year || session.workspace.academicYear}`, title: "ตารางเวรประจำสัปดาห์" })}
        <section class="meta"><div><span>โรงเรียน</span><strong>${escapeDutyHtml(schoolName)}</strong></div><div><span>ห้องเรียน</span><strong>${escapeDutyHtml(classroom?.name || session.workspace.classroomName)}</strong></div><div><span>ครูประจำชั้น</span><strong>${escapeDutyHtml(teacherName)}</strong></div><div><span>ช่วงวันที่</span><strong>${dateLabel(normalizedPrintWeek)} – ${dateLabel(weekEnd)}</strong></div></section>
        <table class="duty-print-table"><thead><tr><th>หน้าที่เวร</th>${reportDays.map(({ date, label }) => `<th>${escapeDutyHtml(label)}<br />${dateLabel(date, { day: "numeric", month: "short", year: "numeric" })}</th>`).join("")}</tr></thead><tbody>${taskRows || `<tr><td colspan="${reportDays.length + 1}" class="empty">ยังไม่มีหน้าที่เวรในสัปดาห์นี้</td></tr>`}</tbody></table>
        <div class="official-closing-block">
          <div class="official-certification">สรุปหน้าที่ ${uniqueTasks.filter((task) => task.is_active).length} งาน · มอบหมาย ${assignmentCount} รายการ · นักเรียนมีเวร ${assignedStudentCount}/${roomStudents.length} คน · ขอรับรองว่าตารางเวรฉบับนี้ได้รับการตรวจสอบแล้ว</div>
          ${buildOfficialSignaturesHtml([
            { name: teacherName, role: "ผู้จัดทำ / ครูประจำชั้น" },
            { name: identity.academicHeadName, role: "ผู้ตรวจสอบ / หัวหน้างานวิชาการ" },
            { name: identity.directorName, role: "ผู้รับรอง / ผู้อำนวยการโรงเรียน" },
          ])}
          ${buildOfficialFooterHtml({ confidential: true, documentCode })}
        </div>
      </main></body></html>`);
    reportWindow.document.close();
    reportWindow.focus();
    window.setTimeout(() => reportWindow.print(), 350);
  }

  async function printMonthlyReport(targetMonth: string, style: "poster" | "official") {
    if (!session.workspace || !classroomId) return;
    const reportWindow = window.open("", "classcare-duty-monthly", "width=1280,height=900");
    if (!reportWindow) {
      setNotice("เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up สำหรับเว็บไซต์นี้แล้วลองอีกครั้ง");
      return;
    }
    reportWindow.opener = null;
    reportWindow.document.write('<!doctype html><html lang="th"><head><meta charset="utf-8"><title>กำลังเตรียมตารางเวรรายเดือน</title></head><body style="font-family:Tahoma,sans-serif;padding:32px;color:#0f172a">กำลังเตรียมเอกสารรายเดือน...</body></html>');
    reportWindow.document.close();

    const monthBounds = buildMonthCalendarWeeks(targetMonth, false);
    let targetAssignments = assignments.filter(
      (item) =>
        classroomTaskIds.has(item.duty_task_id) &&
        item.duty_date >= monthBounds.monthStart &&
        item.duty_date <= monthBounds.monthEnd,
    );

    if (supabase && classroomTaskIds.size && isUuid(session.workspace.id) && !isDemo) {
      setBusy(true);
      const loaded = await ensureAssignmentRangeLoaded(monthBounds.monthStart, monthBounds.monthEnd, true);
      setBusy(false);
      if (loaded) {
        targetAssignments = loaded;
      }
    }

    const identity = loadSchoolReportIdentity(session.workspace?.id);
    const classroom = classrooms.find((item) => item.id === classroomId);
    const roomName = classroom?.name || session.workspace?.classroomName || "ประจำห้อง";
    const schoolName =
      identity.schoolName && identity.schoolName !== "โรงเรียนตัวอย่าง ClassCare"
        ? identity.schoolName
        : session.workspace?.schoolName || "โรงเรียน";
    const teacherName = identity.teacherName || session.profile.displayName || "";
    const academicYear = classroom?.academic_year || session.workspace?.academicYear || "";

    const html =
      style === "official"
        ? buildMonthlyOfficialDutyHtml({
            academicYear,
            assignments: targetAssignments,
            identity,
            month: targetMonth,
            roomName,
            schoolName,
            studentMap,
            students: roomStudents,
            taskAliasIds,
            tasks: uniqueTasks,
            teacherName,
          })
        : buildMonthlyDutyPosterHtml({
            assignments: targetAssignments,
            month: targetMonth,
            roomName,
            schoolName,
            studentMap,
            taskAliasIds,
            tasks: uniqueTasks,
            teacherName,
          });

    reportWindow.document.open();
    reportWindow.document.write(html);
    reportWindow.document.close();
    reportWindow.focus();
  }

  function getDutyGenerationRange() {
    if (dutyGenerationScope === "day") return { start: dutyGenerationDates.day, end: dutyGenerationDates.day };
    if (dutyGenerationScope === "month") {
      const [year, month] = dutyGenerationDates.month.split("-").map(Number);
      const endDay = new Date(year, month, 0).getDate();
      return { start: `${dutyGenerationDates.month}-01`, end: `${dutyGenerationDates.month}-${String(endDay).padStart(2, "0")}` };
    }
    return { start: dutyGenerationDates.termStart, end: dutyGenerationDates.termEnd };
  }

  async function seedDefaultTasks(targetRoomId = classroomId) {
    if (!targetRoomId || !session.workspace) return;
    setBusy(true);
    setNotice(null);
    if (!isSupabaseReady || !supabase || isDemo) {
      const demoDutyTasks: DutyTask[] = [
        { active_weekdays: [1, 2, 3, 4, 5], allow_substitute: true, checklist: ["กวาดเศษขยะใต้โต๊ะ", "ถูพื้นให้สะอาด"], classroom_id: targetRoomId, evidence_required: false, id: `demo-task-1`, instructions: "", is_active: true, location: "ประจำห้อง", missed_points: -1, name: "กวาดพื้น", positive_points: 1, rotation_strategy: "balanced", slots_per_day: 2, sort_order: 10, workload_weight: 2 },
        { active_weekdays: [1, 2, 3, 4, 5], allow_substitute: true, checklist: ["มัดปากถุงขยะ", "นำไปทิ้งที่จุดรวมขยะ"], classroom_id: targetRoomId, evidence_required: false, id: `demo-task-2`, instructions: "", is_active: true, location: "ประจำห้อง", missed_points: -1, name: "ทิ้งขยะ", positive_points: 1, rotation_strategy: "balanced", slots_per_day: 1, sort_order: 20, workload_weight: 2 },
        { active_weekdays: [1, 2, 3, 4, 5], allow_substitute: true, checklist: ["ลบกระดานสะอาด", "เคาะแปรงลบกระดาน"], classroom_id: targetRoomId, evidence_required: false, id: `demo-task-3`, instructions: "", is_active: true, location: "ประจำห้อง", missed_points: -1, name: "ลบกระดาน", positive_points: 1, rotation_strategy: "balanced", slots_per_day: 1, sort_order: 30, workload_weight: 1 },
        { active_weekdays: [1, 2, 3, 4, 5], allow_substitute: true, checklist: ["จัดโต๊ะตรงแนว", "ยกเก้าอี้ขึ้นโต๊ะ"], classroom_id: targetRoomId, evidence_required: false, id: `demo-task-4`, instructions: "", is_active: true, location: "ประจำห้อง", missed_points: -1, name: "จัดโต๊ะเก้าอี้", positive_points: 1, rotation_strategy: "balanced", slots_per_day: 2, sort_order: 40, workload_weight: 2 },
        { active_weekdays: [1, 2, 3, 4, 5], allow_substitute: true, checklist: ["รดน้ำต้นไม้หน้าห้อง", "เก็บอุปกรณ์เข้าที่"], classroom_id: targetRoomId, evidence_required: false, id: `demo-task-5`, instructions: "", is_active: true, location: "หน้าห้อง", missed_points: -1, name: "รดน้ำต้นไม้", positive_points: 1, rotation_strategy: "balanced", slots_per_day: 1, sort_order: 50, workload_weight: 1 },
      ];
      setTasks((prev) => [...prev.filter((t) => t.classroom_id !== targetRoomId), ...demoDutyTasks]);
      setNotice("สร้างหน้าที่เวรพื้นฐาน 5 รายการเรียบร้อยแล้ว (กวาดพื้น, ทิ้งขยะ, ลบกระดาน, จัดโต๊ะ, รดน้ำต้นไม้)");
      setBusy(false);
      return;
    }

    const { error } = await supabase.rpc("seed_default_duty_tasks", {
      target_classroom_id: targetRoomId,
      target_workspace_id: session.workspace.id,
    });
    if (error) {
      setNotice(`ไม่สามารถสร้างหน้าที่เวรเริ่มต้นได้: ${error.message}`);
    } else {
      const { data: refreshedTasks } = await supabase
        .from("duty_tasks")
        .select("id,classroom_id,name,location,instructions,checklist,active_weekdays,slots_per_day,positive_points,missed_points,rotation_strategy,allow_substitute,evidence_required,is_active,sort_order")
        .eq("workspace_id", session.workspace.id)
        .eq("classroom_id", targetRoomId)
        .order("sort_order");
      if (refreshedTasks) {
        const wsId = session.workspace.id;
        const existingOverrides = loadTaskWeightOverrides(wsId);
        const hydratedSeeded = (refreshedTasks as DutyTask[]).map((item) => {
          const suggested = suggestDefaultTaskWeight(item.name);
          const resolvedWeight =
            existingOverrides[item.id] ??
            (item.workload_weight && item.workload_weight > 1 ? item.workload_weight : suggested);
          if (!existingOverrides[item.id] && resolvedWeight !== 1) {
            saveTaskWeightOverride(wsId, item.id, resolvedWeight);
          }
          return { ...item, workload_weight: resolvedWeight };
        });
        setTasks((curr) => [...curr.filter((t) => t.classroom_id !== targetRoomId), ...hydratedSeeded]);
      }
      setNotice("สร้างหน้าที่เวรมาตรฐาน 5 รายการเรียบร้อยแล้ว (กวาดพื้น, ทิ้งขยะ, ลบกระดาน, จัดโต๊ะ, รดน้ำต้นไม้)");
    }
    setBusy(false);
  }

  async function generateDuty() {
    if (!canManageDuty) return;
    if (!session.workspace || !classroomId) return;
    let activeTasksList = classroomTasks.filter((t) => t.is_active && t.rotation_strategy !== "manual");
    if (activeTasksList.length === 0) {
      await seedDefaultTasks(classroomId);
      activeTasksList = uniqueTasks.filter((t) => t.is_active && t.rotation_strategy !== "manual");
    }
    const eligibleStudents = roomStudents.filter((s) => !excludedStudentIds.has(s.id));
    if (eligibleStudents.length === 0) {
      setNotice("กรุณาเลือกนักเรียนร่วมจัดเวรอย่างน้อย 1 คน");
      return;
    }
    const range = getDutyGenerationRange();
    if (!range.start || !range.end || range.end < range.start) {
      setNotice("ช่วงวันที่จัดเวรไม่ถูกต้อง กรุณาตรวจสอบวันเริ่มต้นและวันสิ้นสุด");
      return;
    }

    const weightOverrides = loadTaskWeightOverrides(session.workspace.id);
    const activePool = activeTasksList.length ? activeTasksList : uniqueTasks.filter((t) => t.is_active);
    const excludedCount = roomStudents.length - eligibleStudents.length;

    if (!isSupabaseReady || !supabase || isDemo) {
      setBusy(true);
      const preservedChecked = assignments.filter(
        (item) => item.duty_date >= range.start && item.duty_date <= range.end && item.status !== "assigned",
      );
      const priorStart = addDays(range.start, -30);
      const priorRows = assignments.filter(
        (item) => item.duty_date >= priorStart && item.duty_date < range.start,
      );
      const planResult = computeWeightedFairDutyPlan({
        deterministicSeed: Date.now() % 997,
        endDate: range.end,
        preservedAssignments: preservedChecked,
        priorAssignments: priorRows,
        startDate: range.start,
        students: eligibleStudents,
        tasks: activePool,
        weightOverrides,
      });
      const created: DutyAssignment[] = planResult.planned.map((slot) => ({
        duty_date: slot.duty_date,
        duty_task_id: slot.duty_task_id,
        id: `demo-gen-${slot.duty_date}-${slot.duty_task_id}-${slot.slot_number}`,
        status: "assigned",
        student_id: slot.student_id,
        substitute_student_id: null,
      }));
      setAssignments((current) => [
        ...current.filter((item) => item.duty_date < range.start || item.duty_date > range.end || item.status !== "assigned"),
        ...created,
      ]);
      setDutyGeneratorOpen(false);
      const countSpread = planResult.stats.maxCount - planResult.stats.minCount;
      setNotice(
        `จัดเวรสมดุลสำเร็จ ${created.length} รายการ (${planResult.schoolDays} วัน) · คนละ ${planResult.stats.minCount}–${planResult.stats.maxCount} ครั้ง (ต่างกัน ${countSpread}) · น้ำหนัก ${planResult.stats.minWeight}–${planResult.stats.maxWeight} แต้ม${excludedCount > 0 ? ` · ยกเว้น ${excludedCount} คน` : ""}`,
      );
      setWeekStart(startOfWeek(range.start));
      setSelectedMonth(range.start.slice(0, 7));
      setBusy(false);
      return;
    }

    setBusy(true);
    setNotice("กำลังคำนวณและจัดตารางเวรสมดุลตามน้ำหนักภาระงาน...");
    const client = supabase;
    const workspaceId = session.workspace.id;
    const taskWeightsPayload: Record<string, number> = {};
    activePool.forEach((t) => {
      taskWeightsPayload[t.id] = getEffectiveTaskWeight(t, weightOverrides);
    });

    let totalAssignments = 0;
    let totalSchoolDays = 0;
    let failedError: string | null = null;
    let useClientFallback =
      hasWeightedDutyRpcRef.current === false || hasWorkloadWeightColumnRef.current === false;
    let v2Error: { code?: string; message?: string } | null = null;

    if (!useClientFallback) {
      // Try atomic v2 RPC first (balanced across entire date range in one pass)
      const v2Res = await client.rpc("generate_weighted_duty_range", {
        included_student_ids: eligibleStudents.map((s) => s.id),
        target_classroom_id: classroomId,
        target_end_date: range.end,
        target_scope: dutyGenerationScope,
        target_start_date: range.start,
        target_workspace_id: workspaceId,
        task_weight_overrides: taskWeightsPayload,
      });

      if (!v2Res.error) {
        hasWeightedDutyRpcRef.current = true;
        const result = (v2Res.data || {}) as { assignments?: number; school_days?: number };
        totalAssignments = result.assignments || 0;
        totalSchoolDays = result.school_days || 0;
      } else if (/generate_weighted_duty_range|PGRST202|42883/i.test(`${v2Res.error.code || ""} ${v2Res.error.message || ""}`)) {
        hasWeightedDutyRpcRef.current = false;
        useClientFallback = true;
      } else {
        v2Error = v2Res.error;
      }
    }

    if (useClientFallback) {
      // Expand-only zero-downtime fallback when 0109 migration has not been applied on remote DB yet
      const taskIds = Array.from(classroomTaskIds);
      const priorStart = addDays(range.start, -30);
      const [holidayRes, existingAssignRes] = await Promise.all([
        client
          .from("school_calendar_days")
          .select("calendar_date")
          .eq("workspace_id", workspaceId)
          .in("day_type", ["holiday", "closed"])
          .gte("calendar_date", range.start)
          .lte("calendar_date", range.end),
        taskIds.length > 0
          ? client
              .from("duty_assignments")
              .select("id,duty_task_id,duty_date,student_id,status,slot_number")
              .eq("workspace_id", workspaceId)
              .in("duty_task_id", taskIds)
              .gte("duty_date", priorStart)
              .lte("duty_date", range.end)
              .limit(5000)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (existingAssignRes.error) {
        failedError = `โหลดข้อมูลเดิมไม่สำเร็จ: ${existingAssignRes.error.message}`;
      } else {
        const holidaySet = new Set(
          ((holidayRes.data || []) as Array<{ calendar_date: string }>).map((row) =>
            String(row.calendar_date).slice(0, 10),
          ),
        );
        const existingRows = (existingAssignRes.data || []) as Array<{
          duty_date: string;
          duty_task_id: string;
          id: string;
          slot_number?: number;
          status: DutyStatus;
          student_id: string;
        }>;
        const preservedChecked = existingRows.filter(
          (row) => row.duty_date >= range.start && row.duty_date <= range.end && row.status !== "assigned",
        );
        const priorRows = existingRows.filter((row) => row.duty_date < range.start);

        const planResult = computeWeightedFairDutyPlan({
          deterministicSeed: Date.now() % 997,
          endDate: range.end,
          holidayDates: holidaySet,
          preservedAssignments: preservedChecked,
          priorAssignments: priorRows,
          startDate: range.start,
          students: eligibleStudents,
          tasks: activePool,
          weightOverrides,
        });

        totalSchoolDays = planResult.schoolDays;
        totalAssignments = planResult.planned.length;

        const neededWeekStarts = Array.from(
          new Set(planResult.planned.map((slot) => startOfWeek(slot.duty_date))),
        );

        if (taskIds.length > 0) {
          const delRes = await client
            .from("duty_assignments")
            .delete()
            .eq("workspace_id", workspaceId)
            .in("duty_task_id", taskIds)
            .eq("status", "assigned")
            .gte("duty_date", range.start)
            .lte("duty_date", range.end);
          if (delRes.error) {
            failedError = `ล้างตารางเดิมไม่สำเร็จ: ${delRes.error.message}`;
          }
        }

        if (!failedError && neededWeekStarts.length > 0) {
          const weekRowsPayload = neededWeekStarts.map((wStart) => ({
            classroom_id: classroomId,
            generated_by: session.profile.id,
            metadata: {
              generation_scope: dutyGenerationScope,
              range_end: range.end,
              range_start: range.start,
              scheduler_version: "weighted_fair_client_v2",
            },
            published_at: new Date().toISOString(),
            status: "published",
            strategy: "balanced",
            week_start: wStart,
            workspace_id: workspaceId,
          }));

          const weekUpsert = await client
            .from("duty_weeks")
            .upsert(weekRowsPayload, { onConflict: "workspace_id,classroom_id,week_start" })
            .select("id,week_start");

          if (weekUpsert.error) {
            failedError = `สร้างสัปดาห์เวรไม่สำเร็จ: ${weekUpsert.error.message}`;
          } else {
            const weekIdByStart = new Map<string, string>(
              ((weekUpsert.data || []) as Array<{ id: string; week_start: string }>).map((w) => [
                w.week_start,
                w.id,
              ]),
            );
            const insertPayload = planResult.planned
              .map((slot) => {
                const wId = weekIdByStart.get(startOfWeek(slot.duty_date));
                if (!wId) return null;
                return {
                  duty_date: slot.duty_date,
                  duty_task_id: slot.duty_task_id,
                  duty_week_id: wId,
                  slot_number: slot.slot_number,
                  student_id: slot.student_id,
                  workspace_id: workspaceId,
                };
              })
              .filter((row): row is NonNullable<typeof row> => row !== null);

            for (let i = 0; i < insertPayload.length; i += 250) {
              const batch = insertPayload.slice(i, i + 250);
              const insRes = await client.from("duty_assignments").insert(batch);
              if (insRes.error) {
                failedError = `บันทึกรายการเวรไม่สำเร็จ: ${insRes.error.message}`;
                break;
              }
            }
          }
        }
      }
    } else if (v2Error) {
      failedError = `สุ่มจัดเวรไม่สำเร็จ: ${v2Error.message || "เกิดข้อผิดพลาด"}`;
    }

    if (failedError) {
      setNotice(failedError);
    } else {
      loadedAssignmentRangesRef.current.clear();
      await ensureAssignmentRangeLoaded(range.start, range.end, true);
      setNotice(
        `จัดเวรสมดุลสำเร็จ ${totalAssignments} รายการ ครอบคลุม ${totalSchoolDays} วันเรียน (ข้ามวันหยุดแล้ว)${excludedCount > 0 ? ` · ยกเว้น ${excludedCount} คน` : ""}`,
      );
      setDutyGeneratorOpen(false);
      setWeekStart(startOfWeek(range.start));
      setSelectedMonth(range.start.slice(0, 7));
      void writeAuditLog(session, {
        action: "duty.range_generated",
        entityId: classroomId,
        entityTable: "duty_weeks",
        metadata: {
          assignments: totalAssignments,
          classroomId,
          excludedCount,
          schoolDays: totalSchoolDays,
          scope: dutyGenerationScope,
          ...range,
        },
        riskLevel: "normal",
        source: "classroom_operations",
      });
    }
    setBusy(false);
  }

  function openAssignModal(task: DutyTask, dutyDate: string, assignment?: DutyAssignment) {
    setAssignModalState({
      currentAssignment: assignment || null,
      dutyDate,
      isOpen: true,
      task,
    });
  }

  async function handleAssignStudent(studentId: string) {
    if (!canManageDuty || !assignModalState.task) return;
    const targetTask = assignModalState.task;
    const targetDate = assignModalState.dutyDate;
    const student = roomStudents.find((s) => s.id === studentId);
    if (!student) return;

    setBusy(true);
    if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
      const newAssignment: DutyAssignment = {
        duty_date: targetDate,
        duty_task_id: targetTask.id,
        id: `demo-${Date.now()}`,
        status: "assigned",
        student_id: studentId,
        substitute_student_id: null,
      };
      setAssignments((curr) => {
        if (assignModalState.currentAssignment) {
          return curr.map((item) =>
            item.id === assignModalState.currentAssignment?.id ? newAssignment : item
          );
        }
        return [...curr, newAssignment];
      });
      setNotice(`มอบหมาย ${fullName(student)} ทำหน้าที่ ${targetTask.name} เรียบร้อยแล้ว`);
      setAssignModalState({ currentAssignment: null, dutyDate: "", isOpen: false, task: null });
      setBusy(false);
      return;
    }

    if (assignModalState.currentAssignment) {
      if (assignModalState.currentAssignment.student_id === student.id) {
        setAssignModalState({ currentAssignment: null, dutyDate: "", isOpen: false, task: null });
        setBusy(false);
        return;
      }
      await supabase
        .from("duty_assignments")
        .delete()
        .eq("id", assignModalState.currentAssignment.id)
        .eq("workspace_id", session.workspace.id);
    }

    const { error } = await supabase.rpc("set_manual_duty_assignment", {
      target_classroom_id: classroomId,
      target_date: targetDate,
      target_student_id: student.id,
      target_task_id: targetTask.id,
      target_workspace_id: session.workspace.id,
    });

    if (error) {
      setNotice(error.message);
    } else {
      const refreshed = await supabase
        .from("duty_assignments")
        .select("id,duty_task_id,duty_date,student_id,substitute_student_id,status")
        .eq("workspace_id", session.workspace.id)
        .gte("duty_date", addDays(weekStart, -7))
        .lte("duty_date", addDays(weekStart, 14))
        .order("duty_date");

      if (refreshed.data) {
        setAssignments((current) => [
          ...current.filter(
            (item) => item.duty_date < addDays(weekStart, -7) || item.duty_date > addDays(weekStart, 14)
          ),
          ...(refreshed.data as DutyAssignment[]),
        ]);
      }
      setNotice(`มอบหมาย ${fullName(student)} ทำหน้าที่ ${targetTask.name} เรียบร้อยแล้ว`);
      setAssignModalState({ currentAssignment: null, dutyDate: "", isOpen: false, task: null });
    }
    setBusy(false);
  }

  async function handleUnassignStudent(assignmentId: string) {
    if (!canManageDuty) return;
    setBusy(true);
    if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
      setAssignments((curr) => curr.filter((item) => item.id !== assignmentId));
      setNotice("นำนักเรียนออกจากหน้าที่เวรเรียบร้อยแล้ว");
      setAssignModalState({ currentAssignment: null, dutyDate: "", isOpen: false, task: null });
      setBusy(false);
      return;
    }

    const { error } = await supabase
      .from("duty_assignments")
      .delete()
      .eq("id", assignmentId)
      .eq("workspace_id", session.workspace.id);

    if (error) {
      setNotice(`เกิดข้อผิดพลาดในการนำออก: ${error.message}`);
    } else {
      setAssignments((curr) => curr.filter((item) => item.id !== assignmentId));
      setNotice("นำนักเรียนออกจากหน้าที่เวรเรียบร้อยแล้ว");
      setAssignModalState({ currentAssignment: null, dutyDate: "", isOpen: false, task: null });
    }
    setBusy(false);
  }

  async function quickAssignDailyGroups() {
    if (!canManageDuty || !classroomId) return;
    if (roomStudents.length === 0) {
      setNotice("ไม่มีรายชื่อนักเรียนในห้องนี้");
      return;
    }
    let activeTasks = uniqueTasks.filter((t) => t.is_active);
    if (activeTasks.length === 0) {
      await seedDefaultTasks(classroomId);
      activeTasks = tasks.filter((t) => t.classroom_id === classroomId && t.is_active);
      if (activeTasks.length === 0) {
        setNotice("กรุณาเปิดใช้งานหน้าที่เวรอย่างน้อย 1 หน้าที่");
        return;
      }
    }

    setBusy(true);
    const dayDates = [
      weekStart,
      addDays(weekStart, 1),
      addDays(weekStart, 2),
      addDays(weekStart, 3),
      addDays(weekStart, 4),
    ];

    const eligibleGroupStudents = roomStudents.filter((s) => !excludedStudentIds.has(s.id));
    if (eligibleGroupStudents.length === 0) {
      setNotice("ไม่มีนักเรียนที่เปิดสิทธิ์จัดเวรในห้องนี้");
      setBusy(false);
      return;
    }

    const groups: Student[][] = [[], [], [], [], []];
    eligibleGroupStudents.forEach((student, index) => {
      groups[index % 5].push(student);
    });

    const newAssignments: DutyAssignment[] = [];
    const rpcPayloads: Array<{ duty_date: string; duty_task_id: string; student_id: string }> = [];
    for (let dayIndex = 0; dayIndex < 5; dayIndex++) {
      const targetDate = dayDates[dayIndex];
      const dayGroup = groups[dayIndex];
      let studentIdx = 0;

      for (const task of activeTasks) {
        if (!task.active_weekdays.includes(dayIndex + 1)) continue;
        const slots = task.slots_per_day || 1;

        for (let s = 0; s < slots; s++) {
          if (studentIdx < dayGroup.length) {
            const student = dayGroup[studentIdx];
            studentIdx++;

            if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
              newAssignments.push({
                duty_date: targetDate,
                duty_task_id: task.id,
                id: `demo-${Date.now()}-${dayIndex}-${s}`,
                status: "assigned",
                student_id: student.id,
                substitute_student_id: null,
              });
            } else {
              rpcPayloads.push({
                duty_date: targetDate,
                duty_task_id: task.id,
                student_id: student.id,
              });
            }
          }
        }
      }
    }

    if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
      setAssignments((curr) => [
        ...curr.filter((item) => !dayDates.includes(item.duty_date)),
        ...newAssignments,
      ]);
    } else {
      const client = supabase;
      const wsId = session.workspace.id;
      for (let i = 0; i < rpcPayloads.length; i += 8) {
        const batch = rpcPayloads.slice(i, i + 8);
        await Promise.all(
          batch.map((item) =>
            client.rpc("set_manual_duty_assignment", {
              target_classroom_id: classroomId,
              target_date: item.duty_date,
              target_student_id: item.student_id,
              target_task_id: item.duty_task_id,
              target_workspace_id: wsId,
            }),
          ),
        );
      }

      loadedAssignmentRangesRef.current.clear();
      await ensureAssignmentRangeLoaded(weekStart, addDays(weekStart, 6), true);
    }

    setNotice("แบ่งกลุ่มเวรวันจันทร์-ศุกร์ (5 กลุ่ม) เข้าตารางเรียบร้อยแล้ว");
    setBusy(false);
  }

  async function handlePrintPoster({ style, scope, weekStart: targetWeek, month: targetMonth }: DutyPrintRequest) {
    setPosterModalOpen(false);
    if (scope === "month") {
      await printMonthlyReport(targetMonth, style);
      return;
    }

    if (style === "official") {
      await printDutyReport(targetWeek);
      return;
    }

    const reportWindow = window.open("", "classcare-duty-poster", "width=1280,height=900");
    if (!reportWindow) {
      setNotice("เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up แล้วลองใหม่อีกครั้ง");
      return;
    }
    reportWindow.opener = null;

    const weekEnd = addDays(targetWeek, 4);
    let weekAssignments = assignments;
    if (supabase && classroomTaskIds.size && session.workspace && isUuid(session.workspace.id) && !isDemo) {
      reportWindow.document.write('<!doctype html><html lang="th"><head><meta charset="utf-8"><title>กำลังเตรียมป้ายเวร</title></head><body style="font-family:Tahoma,sans-serif;padding:32px;color:#0f172a">กำลังเตรียมป้ายตารางเวร...</body></html>');
      reportWindow.document.close();
      const loaded = await ensureAssignmentRangeLoaded(targetWeek, addDays(targetWeek, 6), true);
      if (loaded) {
        weekAssignments = loaded;
      }
    }

    const identity = loadSchoolReportIdentity(session.workspace?.id);
    const classroom = classrooms.find((item) => item.id === classroomId);
    const roomName = classroom?.name || session.workspace?.classroomName || "ประจำห้อง";
    const schoolName = identity.schoolName && identity.schoolName !== "โรงเรียนตัวอย่าง ClassCare"
      ? identity.schoolName
      : session.workspace?.schoolName || "โรงเรียน";
    const teacherName = identity.teacherName || session.profile.displayName || "";

    const html = buildClassroomPosterHtml({
      assignments: weekAssignments,
      roomName,
      schoolName,
      studentMap,
      taskAliasIds,
      tasks: uniqueTasks,
      teacherName,
      weekEnd,
      weekStart: targetWeek,
    });

    reportWindow.document.open();
    reportWindow.document.write(html);
    reportWindow.document.close();
    reportWindow.focus();
  }

  async function markAllDoneForDate(date: string) {
    if (!canManageDuty) return;
    const pending = assignments.filter((a) => a.duty_date === date && a.status === "assigned");
    if (pending.length === 0) {
      setNotice("ไม่มีรายการเวรที่รอตรวจในวันนี้");
      return;
    }

    setBusy(true);
    if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
      setAssignments((curr) =>
        curr.map((item) =>
          item.duty_date === date && item.status === "assigned"
            ? { ...item, status: "completed" }
            : item
        )
      );
      setBehaviorPoints((curr) => [
        ...curr,
        ...pending.map((item) => ({ points: 1, student_id: item.student_id })),
      ]);
      setNotice(`บันทึกผลสำเร็จ: มาทำเวรครบทุกคน (${pending.length} คน) +1 คะแนนจิตพิสัย`);
      setBusy(false);
      return;
    }

    const client = supabase;
    const succeededIds = new Set<string>();
    const earnedPoints: BehaviorPoint[] = [];

    for (let i = 0; i < pending.length; i += 8) {
      const batch = pending.slice(i, i + 8);
      const results = await Promise.all(
        batch.map(async (item) => {
          const { error } = await client.rpc("record_duty_result_v2", {
            next_status: "completed",
            result_note: "ตรวจเรียบร้อยครบทุกคน",
            target_assignment_id: item.id,
            target_checklist_result: [],
            target_evidence_paths: [],
            target_substitute_student_id: null,
          });
          return { item, ok: !error };
        }),
      );
      results.forEach(({ item, ok }) => {
        if (ok) {
          succeededIds.add(item.id);
          earnedPoints.push({ points: 1, student_id: item.student_id });
        }
      });
    }

    if (succeededIds.size > 0) {
      setAssignments((curr) =>
        curr.map((item) =>
          succeededIds.has(item.id)
            ? { ...item, status: "completed" }
            : item
        )
      );
      setBehaviorPoints((curr) => [...curr, ...earnedPoints]);
    }
    setNotice(`บันทึกผลสำเร็จ: มาทำเวรครบทุกคน (${succeededIds.size} คน) +1 คะแนนจิตพิสัย`);
    setBusy(false);
  }

  function editTask(task?: DutyTask) {
    setDesignerOpen(true);
    setEditingTaskId(task?.id || null);
    setTaskForm(task ? {
      activeWeekdays: task.active_weekdays,
      allowSubstitute: task.allow_substitute,
      checklist: task.checklist.join("\n"),
      evidenceRequired: task.evidence_required,
      instructions: task.instructions || "",
      isActive: task.is_active,
      location: task.location || "",
      missedPoints: task.missed_points,
      name: task.name,
      positivePoints: task.positive_points,
      rotationStrategy: task.rotation_strategy,
      slotsPerDay: task.slots_per_day,
      workloadWeight: getEffectiveTaskWeight(task),
    } : {
      activeWeekdays: [1, 2, 3, 4, 5], allowSubstitute: true, checklist: "", evidenceRequired: false,
      instructions: "", isActive: true, location: "", missedPoints: -1, name: "", positivePoints: 1,
      rotationStrategy: "balanced", slotsPerDay: 1, workloadWeight: 1,
    });
  }

  async function saveDutyTask(event: FormEvent) {
    event.preventDefault();
    if (!canManageDuty || !classroomId || !taskForm.name.trim() || !taskForm.activeWeekdays.length) return;

    const checklistArr = taskForm.checklist.split("\n").map((item) => item.trim()).filter(Boolean);
    const trimmedName = taskForm.name.trim();
    const trimmedLocation = taskForm.location.trim() || null;
    const trimmedInstructions = taskForm.instructions.trim() || null;
    const clampedMissed = Math.min(0, taskForm.missedPoints);
    const clampedPositive = Math.max(0, taskForm.positivePoints);
    const clampedSlots = Math.max(1, Math.min(10, taskForm.slotsPerDay));
    const clampedWeight = Math.max(1, Math.min(5, Math.round(taskForm.workloadWeight || 1)));
    const workspaceKey = session.workspace?.id || "demo";

    if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
      if (editingTaskId) {
        saveTaskWeightOverride(workspaceKey, editingTaskId, clampedWeight);
        setTasks((curr) =>
          curr.map((item) =>
            item.id === editingTaskId
              ? {
                  ...item,
                  active_weekdays: taskForm.activeWeekdays,
                  allow_substitute: taskForm.allowSubstitute,
                  checklist: checklistArr,
                  evidence_required: taskForm.evidenceRequired,
                  instructions: trimmedInstructions,
                  is_active: taskForm.isActive,
                  location: trimmedLocation,
                  missed_points: clampedMissed,
                  name: trimmedName,
                  positive_points: clampedPositive,
                  rotation_strategy: taskForm.rotationStrategy,
                  slots_per_day: clampedSlots,
                  workload_weight: clampedWeight,
                }
              : item,
          ),
        );
        setNotice("แก้ไขหน้าที่เวรเรียบร้อยแล้ว");
      } else {
        const demoId = `demo-task-${Date.now()}`;
        saveTaskWeightOverride(workspaceKey, demoId, clampedWeight);
        const demoTask: DutyTask = {
          active_weekdays: taskForm.activeWeekdays,
          allow_substitute: taskForm.allowSubstitute,
          checklist: checklistArr,
          classroom_id: classroomId,
          evidence_required: taskForm.evidenceRequired,
          id: demoId,
          instructions: trimmedInstructions,
          is_active: taskForm.isActive,
          location: trimmedLocation,
          missed_points: clampedMissed,
          name: trimmedName,
          positive_points: clampedPositive,
          rotation_strategy: taskForm.rotationStrategy,
          slots_per_day: clampedSlots,
          sort_order: classroomTasks.length * 10 + 10,
          workload_weight: clampedWeight,
        };
        setTasks((curr) => [...curr, demoTask]);
        setNotice("เพิ่มหน้าที่เวรเรียบร้อยแล้ว");
        editTask();
      }
      return;
    }

    setBusy(true);
    const client = supabase;
    const basePayload = {
      active_weekdays: taskForm.activeWeekdays,
      allow_substitute: taskForm.allowSubstitute,
      checklist: checklistArr,
      classroom_id: classroomId,
      evidence_required: taskForm.evidenceRequired,
      instructions: trimmedInstructions,
      is_active: taskForm.isActive,
      location: trimmedLocation,
      missed_points: clampedMissed,
      name: trimmedName,
      positive_points: clampedPositive,
      rotation_strategy: taskForm.rotationStrategy,
      slots_per_day: clampedSlots,
      workspace_id: session.workspace.id,
    };

    const runSaveWithWeight = (includeWeight: boolean) => {
      const payload = includeWeight ? { ...basePayload, workload_weight: clampedWeight } : basePayload;
      const selectCols = includeWeight
        ? "id,classroom_id,name,location,instructions,checklist,active_weekdays,slots_per_day,positive_points,missed_points,rotation_strategy,allow_substitute,evidence_required,is_active,sort_order,workload_weight"
        : "id,classroom_id,name,location,instructions,checklist,active_weekdays,slots_per_day,positive_points,missed_points,rotation_strategy,allow_substitute,evidence_required,is_active,sort_order";

      return editingTaskId
        ? client
            .from("duty_tasks")
            .update(payload)
            .eq("id", editingTaskId)
            .eq("workspace_id", session.workspace!.id)
            .select(selectCols)
            .single()
        : client
            .from("duty_tasks")
            .insert({ ...payload, created_by: session.profile.id, sort_order: classroomTasks.length * 10 + 10 })
            .select(selectCols)
            .single();
    };

    let result = await runSaveWithWeight(hasWorkloadWeightColumnRef.current !== false);
    if (
      hasWorkloadWeightColumnRef.current !== false &&
      result.error &&
      /workload_weight|42703|PGRST204/i.test(`${result.error.code || ""} ${result.error.message || ""}`)
    ) {
      hasWorkloadWeightColumnRef.current = false;
      hasWeightedDutyRpcRef.current = false;
      result = await runSaveWithWeight(false);
    } else if (!result.error && hasWorkloadWeightColumnRef.current === null) {
      hasWorkloadWeightColumnRef.current = true;
    }

    if (result.error) {
      setNotice(result.error.message);
    } else if (result.data) {
      const savedRow = result.data as unknown as DutyTask;
      saveTaskWeightOverride(workspaceKey, savedRow.id, clampedWeight);
      const savedTask: DutyTask = { ...savedRow, workload_weight: clampedWeight };
      setTasks((curr) =>
        editingTaskId
          ? curr.map((item) => (item.id === editingTaskId ? savedTask : item))
          : [...curr, savedTask],
      );
      if (editingTaskId) {
        setEditingTaskId(savedTask.id);
        setNotice("แก้ไขหน้าที่เวรเรียบร้อยแล้ว");
      } else {
        editTask();
        setNotice("เพิ่มหน้าที่เวรเรียบร้อยแล้ว");
      }
    }
    setBusy(false);
  }

  async function toggleDutyTask(task: DutyTask) {
    if (!canManageDuty) return;
    const nextIsActive = !task.is_active;
    if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
      setTasks((current) => current.map((item) => item.id === task.id ? { ...item, is_active: nextIsActive } : item));
      if (editingTaskId === task.id) {
        setTaskForm((prev) => ({ ...prev, isActive: nextIsActive }));
      }
      return;
    }
    const { error } = await supabase.from("duty_tasks").update({ is_active: nextIsActive }).eq("id", task.id).eq("workspace_id", session.workspace.id);
    if (error) setNotice(error.message);
    else {
      setTasks((current) => current.map((item) => item.id === task.id ? { ...item, is_active: nextIsActive } : item));
      if (editingTaskId === task.id) {
        setTaskForm((prev) => ({ ...prev, isActive: nextIsActive }));
      }
    }
  }

  async function deleteDutyTask(task: DutyTask, taskIds: string[]) {
    if (!canManageDuty) return false;
    const resetDeletedEditor = () => {
      if (editingTaskId && taskIds.includes(editingTaskId)) {
        setEditingTaskId(null);
        setTaskForm({
          activeWeekdays: [1, 2, 3, 4, 5],
          allowSubstitute: true,
          checklist: "",
          evidenceRequired: false,
          instructions: "",
          isActive: true,
          location: "",
          missedPoints: -1,
          name: "",
          positivePoints: 1,
          rotationStrategy: "balanced",
          slotsPerDay: 1,
          workloadWeight: 1,
        });
      }
    };
    const relatedAssignmentCount = assignments.filter((item) => taskIds.includes(item.duty_task_id)).length;
    if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
      setTasks((current) => current.filter((item) => !taskIds.includes(item.id)));
      setAssignments((current) => current.filter((item) => !taskIds.includes(item.duty_task_id)));
      resetDeletedEditor();
      setNotice(`ลบหน้าที่ “${task.name}” และรายการมอบหมายที่เกี่ยวข้อง ${relatedAssignmentCount} รายการแล้ว`);
      return true;
    }

    setBusy(true);
    setNotice(null);
    const { error } = await supabase
      .from("duty_tasks")
      .delete()
      .eq("workspace_id", session.workspace.id)
      .in("id", taskIds);

    if (error) {
      setNotice(`ลบหน้าที่เวรไม่สำเร็จ: ${error.message}`);
      setBusy(false);
      return false;
    }

    setTasks((current) => current.filter((item) => !taskIds.includes(item.id)));
    setAssignments((current) => current.filter((item) => !taskIds.includes(item.duty_task_id)));
    resetDeletedEditor();
    setNotice(`ลบหน้าที่ “${task.name}” และรายการมอบหมายที่เกี่ยวข้อง ${relatedAssignmentCount} รายการแล้ว`);
    setBusy(false);
    void writeAuditLog(session, {
      action: "duty.task_deleted",
      entityId: task.id,
      entityTable: "duty_tasks",
      metadata: { assignmentCount: relatedAssignmentCount, name: task.name, taskIds },
      riskLevel: "high",
      source: "classroom_operations",
    });
    return true;
  }

  async function recordDuty(
    assignment: DutyAssignment,
    status: DutyStatus,
    options?: {
      checklistResult?: Array<{ checked: boolean; label: string }>;
      evidencePaths?: string[];
      note?: string | null;
      substituteId?: string | null;
    },
  ) {
    if (!canManageDuty) return;
    setBusy(true);
    const task = tasks.find((item) => item.id === assignment.duty_task_id);
    if (status === "substituted" && task && !task.allow_substitute) {
      setNotice("หน้าที่นี้ไม่อนุญาตให้ใช้คนแทน");
      setBusy(false);
      return;
    }

    if (!isSupabaseReady || !supabase || !session.workspace || isDemo) {
      setAssignments((current) =>
        current.map((item) =>
          item.id === assignment.id
            ? {
                ...item,
                status,
                substitute_student_id: options?.substituteId || null,
              }
            : item,
        ),
      );
      const delta = status === "completed" ? 1 : status === "missed" ? -1 : 0;
      if (delta !== 0) {
        setBehaviorPoints((curr) => [
          ...curr,
          { points: delta, student_id: options?.substituteId || assignment.student_id },
        ]);
      }
      setNotice(`บันทึกผลเวรเป็น "${DUTY_STATUS_CONFIG[status]?.label || status}" เรียบร้อยแล้ว`);
      setBusy(false);
      return;
    }

    const { data, error } = await supabase.rpc("record_duty_result_v2", {
      next_status: status,
      result_note: options?.note || null,
      target_assignment_id: assignment.id,
      target_checklist_result: options?.checklistResult || [],
      target_evidence_paths: options?.evidencePaths || [],
      target_substitute_student_id: options?.substituteId || null,
    });

    if (error) {
      setNotice(error.message);
    } else {
      const points =
        (data as { behavior_points?: number } | null)?.behavior_points || 0;
      setAssignments((current) =>
        current.map((item) =>
          item.id === assignment.id
            ? {
                ...item,
                status,
                substitute_student_id: options?.substituteId || null,
              }
            : item,
        ),
      );
      if (points !== 0) {
        setBehaviorPoints((curr) => [
          ...curr,
          {
            points,
            student_id: options?.substituteId || assignment.student_id,
          },
        ]);
      }
      setNotice(
        `บันทึกผลเวรแล้ว (${DUTY_STATUS_CONFIG[status]?.label || status})${
          points !== 0 ? ` พร้อมปรับ ${points > 0 ? "+" : ""}${points} คะแนนจิตพิสัย` : ""
        }`,
      );
    }
    setBusy(false);
  }

  async function lockPeriod(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !session.workspace || !classroomId) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_period_lock", {
      lock_reason: lockForm.reason,
      target_classroom_id: classroomId,
      target_module: lockForm.module,
      target_month: `${lockForm.month}-01`,
      target_workspace_id: session.workspace.id,
    });
    setNotice(
      error
        ? error.message
        : `ล็อก${moduleLabels[lockForm.module]} เดือน ${formatThaiMonthYear(lockForm.month)} แล้ว`,
    );
    if (!error) setTimeout(() => window.location.reload(), 400);
    setBusy(false);
  }

  async function requestUnlock(lock: PeriodLock) {
    if (!supabase) return;
    const reason = window.prompt("ระบุเหตุผลที่ต้องการปลดล็อก");
    if (!reason) return;
    const { error } = await supabase.rpc("request_period_unlock", {
      request_reason: reason,
      target_lock_id: lock.id,
    });
    setNotice(
      error ? error.message : "ส่งคำขอปลดล็อกให้เจ้าของ Workspace แล้ว",
    );
  }

  async function reviewUnlock(request: UnlockRequest, approve: boolean) {
    if (!supabase) return;
    const { error } = await supabase.rpc("review_period_unlock", {
      approve,
      review_note: approve ? "อนุมัติจากศูนย์งานประจำชั้น" : "ไม่อนุมัติ",
      target_request_id: request.id,
    });
    setNotice(
      error
        ? error.message
        : approve
          ? "อนุมัติและปลดล็อกแล้ว"
          : "ปฏิเสธคำขอแล้ว",
    );
    if (!error) setTimeout(() => window.location.reload(), 400);
  }

  async function prepareClosure(event: FormEvent) {
    event.preventDefault();
    if (
      !supabase ||
      !session.workspace ||
      !classroomId ||
      !rolloverForm.targetClassroomId
    )
      return;
    setBusy(true);
    const { error } = await supabase.rpc("prepare_year_closure", {
      closure_note: rolloverForm.note || null,
      source_classroom: classroomId,
      target_classroom: rolloverForm.targetClassroomId,
      target_workspace_id: session.workspace.id,
      target_year: rolloverForm.targetYear,
    });
    setNotice(
      error ? error.message : "สร้าง Preview และส่งคำขออนุมัติการปิดชั้นแล้ว",
    );
    if (!error) setTimeout(() => window.location.reload(), 500);
    setBusy(false);
  }

  async function closureAction(
    closure: YearClosure,
    action: "approve" | "execute" | "undo",
  ) {
    if (!supabase) return;
    if (
      action === "execute" &&
      !window.confirm(
        "ยืนยัน Execute การปิดชั้น? ระบบจะสร้าง Snapshot ก่อนย้ายนักเรียน",
      )
    )
      return;
    if (
      action === "undo" &&
      !window.confirm("ยืนยัน Undo และย้ายนักเรียนกลับห้องเดิม?")
    )
      return;
    setBusy(true);
    const response =
      action === "approve"
        ? await supabase.rpc("approve_year_closure", {
            target_closure_id: closure.id,
          })
        : action === "execute"
          ? await supabase.rpc("execute_year_closure", {
              target_closure_id: closure.id,
            })
          : await supabase.rpc("undo_year_closure", {
              target_closure_id: closure.id,
              undo_reason: "เจ้าของ Workspace สั่งย้อนกลับ",
            });
    setNotice(
      response.error
        ? response.error.message
        : action === "approve"
          ? "อนุมัติแล้ว พร้อม Execute"
          : action === "execute"
            ? "ปิดชั้นและสร้าง Snapshot สำเร็จ"
            : "Undo สำเร็จ นักเรียนกลับสู่ห้องเดิมแล้ว",
    );
    if (!response.error) setTimeout(() => window.location.reload(), 600);
    setBusy(false);
  }

  async function createQuickClassroom(name: string, academicYear: string) {
    if (!name.trim() || !academicYear.trim()) {
      setNotice("กรุณาระบุชื่อห้องและปีการศึกษา");
      return;
    }
    setBusy(true);
    if (!supabase || !session.workspace) {
      const demoId = `demo-room-${Date.now()}`;
      const newRoom: Classroom = {
        academic_year: academicYear.trim(),
        id: demoId,
        name: name.trim(),
        status: "active",
      };
      setClassrooms((prev) => [...prev, newRoom]);
      setRolloverForm((prev) => ({
        ...prev,
        targetClassroomId: demoId,
        targetYear: academicYear.trim(),
      }));
      setNotice(`สร้างห้อง ${name} (${academicYear}) ในโหมดตัวอย่างแล้ว`);
      setBusy(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from("classrooms")
        .insert({
          academic_year: academicYear.trim(),
          name: name.trim(),
          status: "active",
          homeroom_teacher_profile_id: session.profile.id,
          workspace_id: session.workspace.id,
        })
        .select("id,name,academic_year,status,homeroom_teacher_profile_id")
        .single();

      if (error) {
        setNotice(error.message);
      } else if (data) {
        const createdRoom = data as Classroom;
        setClassrooms((prev) => [...prev, createdRoom]);
        setRolloverForm((prev) => ({
          ...prev,
          targetClassroomId: createdRoom.id,
          targetYear: academicYear.trim(),
        }));
        await writeAuditLog(session, {
          action: "classroom.created",
          entityId: createdRoom.id,
          entityTable: "classrooms",
          metadata: {
            academic_year: academicYear.trim(),
            name: name.trim(),
            source: "quick_rollover",
          },
          riskLevel: "low",
          source: "classroom_operations",
        });
        setNotice(`สร้างห้อง ${name} (ปีการศึกษา ${academicYear}) สำเร็จและเลือกให้อัตโนมัติแล้ว`);
      }
    } catch (err: any) {
      setNotice(err.message || "เกิดข้อผิดพลาดในการสร้างห้อง");
    } finally {
      setBusy(false);
    }
  }

  async function fastTrackRollover(
    targetClassroomId: string,
    targetYear: string,
    studentOverrides: Map<string, YearTransition["transition_type"]>,
    note?: string,
  ) {
    if (!classroomId || !targetClassroomId) {
      setNotice("กรุณาเลือกห้องต้นทางและห้องปลายทางให้ครบถ้วน");
      return;
    }

    if (!supabase || !session.workspace) {
      setNotice("จำลองการเลื่อนชั้นในโหมดตัวอย่างสำเร็จ! (สร้าง Snapshot และย้ายนักเรียนแล้ว)");
      return;
    }

    const confirmed = window.confirm(
      `ยืนยันดำเนินการเลื่อนชั้นทันที?\n\nระบบจะสร้าง Snapshot สำรองข้อมูลเดิมไว้ในคลังย้อนหลัง และย้ายนักเรียนเข้าห้องใหม่ทันที (สามารถกดย้อนกลับ Undo ได้ภายใน 7 วัน)`,
    );
    if (!confirmed) return;

    setBusy(true);
    setNotice("กำลังดำเนินการเลื่อนชั้นและสร้าง Snapshot สำรองข้อมูล...");

    try {
      // 1. Prepare year closure
      const { data: closureId, error: prepError } = await supabase.rpc("prepare_year_closure", {
        closure_note: note || "เลื่อนชั้นอัจฉริยะ (Smart Rollover)",
        source_classroom: classroomId,
        target_classroom: targetClassroomId,
        target_workspace_id: session.workspace.id,
        target_year: targetYear,
      });
      if (prepError) throw prepError;

      // 2. Apply student overrides if any
      if (studentOverrides && studentOverrides.size > 0) {
        const { data: generatedTransitions } = await supabase
          .from("student_year_transitions")
          .select("id, student_id")
          .eq("closure_id", closureId);

        if (generatedTransitions && generatedTransitions.length > 0) {
          for (const item of generatedTransitions) {
            const override = studentOverrides.get(item.student_id);
            if (override && override !== "promoted") {
              await supabase.rpc("set_year_transition", {
                next_classroom_id: null,
                next_type: override,
                target_transition_id: item.id,
                transition_note: null,
              });
            }
          }
        }
      }

      // 3. Approve closure
      const { error: appError } = await supabase.rpc("approve_year_closure", {
        target_closure_id: closureId,
      });
      if (appError) throw appError;

      // 4. Execute closure
      const { error: execError } = await supabase.rpc("execute_year_closure", {
        target_closure_id: closureId,
      });
      if (execError) throw execError;

      await writeAuditLog(session, {
        action: "year_closure.executed",
        entityId: closureId,
        entityTable: "academic_year_closures",
        metadata: {
          source_classroom_id: classroomId,
          target_classroom_id: targetClassroomId,
          target_year: targetYear,
        },
        riskLevel: "high",
        source: "classroom_operations",
      });

      setNotice("เลื่อนชั้นสำเร็จเรียบร้อยแล้ว! ข้อมูลเดิมถูกสำรองเป็น Snapshot ในคลังย้อนหลัง และย้ายนักเรียนเข้าห้องใหม่เรียบร้อยแล้ว (สามารถ Undo คืนค่าเดิมได้ภายใน 7 วัน)");
      setTimeout(() => window.location.reload(), 700);
    } catch (err: any) {
      setNotice(err.message || "เกิดข้อผิดพลาดในการเลื่อนชั้น");
    } finally {
      setBusy(false);
    }
  }

  async function updateTransition(transition: YearTransition, nextType: YearTransition["transition_type"]) {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_year_transition", {
      next_classroom_id: null,
      next_type: nextType,
      target_transition_id: transition.id,
      transition_note: null,
    });
    if (error) setNotice(error.message);
    else {
      setTransitions((current) => current.map((item) => item.id === transition.id ? { ...item, transition_type: nextType } : item));
      setNotice("ปรับผลการปิดชั้นของนักเรียนแล้ว");
    }
    setBusy(false);
  }

  async function createParentInvite(event: FormEvent) {
    event.preventDefault();
    if (
      !supabase ||
      !session.workspace ||
      !inviteForm.studentId ||
      !inviteForm.email
    )
      return;
    setBusy(true);
    const expiresAt = new Date(
      Date.now() + Number(inviteForm.days) * 86400000,
    ).toISOString();
    const { data, error } = await supabase
      .from("portal_invitations")
      .insert({
        expires_at: expiresAt,
        invite_email: inviteForm.email.trim().toLowerCase(),
        invited_by: session.profile.id,
        portal_role: "parent",
        relation: "ผู้ปกครอง",
        status: "invited",
        student_id: inviteForm.studentId,
        workspace_id: session.workspace.id,
      })
      .select("id")
      .single();
    if (error) setNotice(error.message);
    else if (data) {
      const claimUrl = `${window.location.origin}/portal/invitations?invitation=${data.id}`;
      setQrDataUrl(await QRCode.toDataURL(claimUrl, { margin: 2, width: 320 }));
      setNotice(
        "สร้างคำเชิญและ QR แบบหมดอายุได้แล้ว ผู้ปกครองต้องเข้าสู่ระบบด้วยอีเมลที่ระบุ",
      );
    }
    setBusy(false);
  }

  async function revokeInvite(invite: PortalInvite) {
    if (
      !supabase ||
      !session.workspace ||
      !window.confirm("เพิกถอน QR และคำเชิญนี้?")
    )
      return;
    const { error } = await supabase
      .from("portal_invitations")
      .update({ status: "revoked" })
      .eq("workspace_id", session.workspace.id)
      .eq("id", invite.id);
    setNotice(
      error ? error.message : "เพิกถอนคำเชิญแล้ว QR เดิมไม่สามารถรับสิทธิ์ได้",
    );
    if (!error)
      setInvitations((current) =>
        current.map((item) =>
          item.id === invite.id ? { ...item, status: "revoked" } : item,
        ),
      );
  }

  const activeLocks = locks.filter((item) => item.status === "locked").length;
  const pendingRequests = unlockRequests.filter(
    (item) => item.status === "pending",
  ).length;
  const expiringInvites = invitations.filter(
    (item) =>
      item.status === "invited" &&
      item.expires_at &&
      new Date(item.expires_at).getTime() < Date.now() + 7 * 86400000,
  ).length;
  const modeTab: TabKey = mode === "locks"
    ? "locks"
    : mode === "parent"
      ? "parent-qr"
      : mode === "year"
        ? "rollover"
        : "duty";
  const isYearOrLock = mode === "year" || mode === "locks";
  const visibleTabs = isYearOrLock
    ? tabs.filter((item) => item.key === "locks" || item.key === "rollover" || item.key === "archive")
    : mode === "parent"
      ? tabs.filter((item) => item.key === "parent-qr")
      : tabs.filter((item) => item.key === "duty" || item.key === "tasks");
  const pageTitle = isYearOrLock
    ? "ปีการศึกษาและควบคุมข้อมูล"
    : mode === "parent"
      ? "QR เชื่อมต่อผู้ปกครอง"
      : "เวรประจำวันและกิจวัตรห้องเรียน";
  const pageDescription = isYearOrLock
    ? "ล็อกงวดข้อมูล (เวลาเรียน/คะแนน/เงินออม), เลื่อนชั้นเรียนข้ามปีการศึกษา และเรียกดูคลังข้อมูลย้อนหลัง"
    : mode === "parent"
      ? "สร้างรหัส QR และจัดการคำเชิญเชื่อมต่อระบบสำหรับผู้ปกครอง"
      : "ดูว่าใครมีเวรวันนี้ ทำหน้าที่อะไร และเช็คความเรียบร้อยได้ทันที";
  const tabNavigation = visibleTabs.length > 1 ? (
    <nav className={`mt-4 grid overflow-hidden rounded-2xl border border-slate-200 bg-white/80 ${visibleTabs.length >= 3 ? "grid-cols-3 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-2"}`}>
      {visibleTabs.map((item) => {
        const Icon = item.icon;
        return (
          <button
            className={`flex min-h-12 items-center justify-center gap-1 border-b-2 px-1.5 py-2 text-xs font-semibold leading-tight transition sm:h-14 sm:gap-2 sm:px-3 sm:text-sm sm:font-bold ${tab === item.key ? "border-cyan-500 bg-cyan-50 text-cyan-800" : "border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-900"}`}
            key={item.key}
            onClick={() => setTab(item.key)}
            type="button"
          >
            <Icon size={17} />
            {item.label}
          </button>
        );
      })}
    </nav>
  ) : null;

  return (
    <main className="app-page">
      <header className="border-b border-slate-200/70 pb-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <h1 className="text-3xl font-black text-slate-950 sm:text-4xl">
              {pageTitle}
            </h1>
            <p className="mt-2 max-w-3xl text-sm font-bold leading-6 text-slate-500">
              {pageDescription}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {teacherScope.hasHomeroom ? (
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-black">
                <button
                  className={`inline-flex min-h-10 items-center gap-1 rounded-lg px-3 py-1.5 transition ${
                    scopeFilter === "homeroom"
                      ? "bg-white text-[#1C342B] shadow-sm ring-1 ring-[#DCE3D7]"
                      : "text-[#5A6F64] hover:text-[#1C342B]"
                  }`}
                  onClick={() => handleScopeChange("homeroom")}
                  type="button"
                >
                  <Star size={12} className="text-[#D98B26]" aria-hidden="true" />
                  เฉพาะในที่ปรึกษา ({teacherScope.homeroomClassrooms.length})
                </button>
                <button
                  className={`min-h-10 rounded-lg px-3 py-1.5 transition ${
                    scopeFilter === "all"
                      ? "bg-white text-cyan-900 shadow-sm ring-1 ring-slate-200"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                  onClick={() => handleScopeChange("all")}
                  type="button"
                >
                  ทั้งหมด ({classrooms.filter((room) => room.status === "active").length})
                </button>
              </div>
            ) : null}
            <select
              className="nexus-field h-11 min-w-48 px-3"
              onChange={(event) => setClassroomId(event.target.value)}
              value={classroomId}
            >
              {scopeFilter === "all" && teacherScope.hasHomeroom ? (
                <>
                  <optgroup label="ห้องที่ปรึกษาของฉัน">
                    {teacherScope.homeroomClassrooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.name} ({room.academic_year || "-"})
                      </option>
                    ))}
                  </optgroup>
                  {teacherScope.otherClassrooms.length > 0 ? (
                    <optgroup label="ห้องเรียนอื่น ๆ">
                      {teacherScope.otherClassrooms.map((room) => (
                        <option key={room.id} value={room.id}>
                          {room.name} ({room.academic_year || "-"})
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </>
              ) : (
                displayClassrooms.map((room) => {
                  const isHome = teacherScope.homeroomClassrooms.some((c) => c.id === room.id);
                  return (
                    <option key={room.id} value={room.id}>
                      {room.name} ({room.academic_year || "-"}){isHome ? " [ห้องที่ปรึกษา]" : ""}
                    </option>
                  );
                })
              )}
            </select>
            <button
              className="dark-action inline-flex h-11 items-center gap-2 rounded-2xl px-4 text-sm font-black"
              onClick={() => void refreshOperations()}
              type="button"
            >
              <RefreshCw size={16} />
              รีเฟรช
            </button>
          </div>
        </div>
      </header>

      {mode !== "duty" ? <section className="mt-4 rounded-2xl border border-slate-200 bg-white/75 p-2">
        {mode === "locks" ? <StatusRail
          icon={LockKeyhole}
          label={`ล็อกอยู่ ${activeLocks} งวด · รออนุมัติ ${pendingRequests}`}
          tone="amber"
        /> : null}
        {mode === "year" ? <StatusRail
          icon={Archive}
          label={`Snapshot พร้อมค้น ${snapshots.length} ชุด`}
          tone="cyan"
        /> : null}
        {mode === "parent" ? <StatusRail
          icon={QrCode}
          label={`คำเชิญใกล้หมดอายุ ${expiringInvites} รายการ`}
          tone="rose"
        /> : null}
      </section> : null}

      {tab !== "duty" ? tabNavigation : null}

      {notice ? (
        <div className="mt-4 rounded-2xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm font-bold text-cyan-900">
          {notice}
        </div>
      ) : null}

      {tab === "duty" ? (
        <>
          <section aria-labelledby="today-duty-title" className="nexus-card mt-5 border-cyan-200 bg-gradient-to-br from-cyan-50 via-white to-rose-50/70 p-4 shadow-sm sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-cyan-100 text-cyan-800 ring-1 ring-cyan-200 sm:h-12 sm:w-12">
                  <CalendarCheck size={21} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-cyan-800">เวรประจำวัน</p>
                  <h2 className="mt-0.5 text-xl font-bold leading-tight text-slate-950 sm:text-2xl" id="today-duty-title">วันนี้ใครทำเวรบ้าง</h2>
                  <p className="mt-1 text-sm font-medium text-slate-600">
                    {new Intl.DateTimeFormat("th-TH-u-ca-buddhist", { dateStyle: "full" }).format(new Date(`${todayDutyDate}T12:00:00`))}
                  </p>
                </div>
              </div>
              <button
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border border-cyan-200 bg-white/90 px-3 text-sm font-semibold text-cyan-900 transition hover:bg-cyan-50 sm:self-auto"
                onClick={() => setTab("tasks")}
                type="button"
              >
                <Pencil size={15} />
                ตั้งค่าเวร
              </button>
            </div>

            {todayDutyAssignments.length ? (
              <>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cyan-100 bg-white/80 px-4 py-3 text-sm">
                  <span className="font-bold text-slate-800">งานวันนี้ {todayDutyAssignments.length} รายการ</span>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-800 ring-1 ring-emerald-100">
                    เช็คแล้ว {todayDutyAssignments.filter((item) => item.status !== "assigned").length}/{todayDutyAssignments.length}
                  </span>
                </div>
                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  {todayDutyGroups.map(({ taskId, task, assignments: dutyItems }, index) => {
                    const cardTones = ["border-cyan-200 bg-cyan-50/70", "border-amber-200 bg-amber-50/70", "border-violet-200 bg-violet-50/60", "border-rose-200 bg-rose-50/60", "border-emerald-200 bg-emerald-50/60"];
                    return (
                      <article className={`overflow-hidden rounded-2xl border ${cardTones[index % cardTones.length]}`} key={taskId}>
                        <header className="flex items-center justify-between gap-3 border-b border-white/80 px-4 py-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-500">หน้าที่</p>
                            <h3 className="mt-0.5 text-base font-bold leading-snug text-slate-900">{task?.name || "หน้าที่เวร"}</h3>
                          </div>
                          <span className="shrink-0 rounded-full border border-white bg-white/80 px-2.5 py-1 text-xs font-semibold text-slate-700">
                            {dutyItems.filter((item) => item.status !== "assigned").length}/{dutyItems.length} เช็คแล้ว
                          </span>
                        </header>
                        <ul className="divide-y divide-white/80 px-3">
                          {dutyItems.map((assignment) => {
                            const statusConf = DUTY_STATUS_CONFIG[assignment.status];
                            return (
                              <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={assignment.id}>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-800">{fullName(studentMap.get(assignment.student_id))}</p>
                                  <p className="mt-0.5 text-xs font-medium text-slate-500">
                                    {task?.location ? `${task.location} · ` : ""}{statusConf?.label || assignment.status}
                                  </p>
                                </div>
                                {assignment.status === "assigned" ? (
                                  <div className="flex shrink-0 gap-1.5">
                                    <button
                                      aria-label={`เช็คว่า ${fullName(studentMap.get(assignment.student_id))} ทำ${task?.name || "หน้าที่เวร"}เรียบร้อย`}
                                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                                      disabled={busy || !canManageDuty}
                                      onClick={() => void recordDuty(assignment, "completed")}
                                      type="button"
                                    >
                                      <CheckCircle2 size={14} />เรียบร้อย
                                    </button>
                                    <button
                                      aria-label={`บันทึกว่า ${fullName(studentMap.get(assignment.student_id))} ยังไม่ทำ${task?.name || "หน้าที่เวร"}เรียบร้อย`}
                                      className="inline-flex min-h-9 items-center justify-center rounded-lg border border-rose-200 bg-white/80 px-2.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                                      disabled={busy || !canManageDuty}
                                      onClick={() => void recordDuty(assignment, "missed")}
                                      type="button"
                                    >
                                      ยังไม่เสร็จ
                                    </button>
                                  </div>
                                ) : (
                                  <span className={`shrink-0 rounded-full border bg-white/80 px-2.5 py-1 text-xs font-semibold ${statusConf?.badgeClass || ""}`}>
                                    {statusConf?.label || assignment.status}
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </article>
                    );
                  })}
                </div>
                {todayDutyAssignments.some((item) => item.status === "assigned") ? (
                  <button
                    className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    disabled={busy || !canManageDuty}
                    onClick={() => void markAllDoneForDate(todayDutyDate)}
                    type="button"
                  >
                    <Check size={17} />
                    เช็คว่าทำครบแล้วทั้งห้อง
                  </button>
                ) : null}
              </>
            ) : (
              <div className="mt-5 rounded-2xl border border-dashed border-amber-200 bg-amber-50/70 px-4 py-6 text-center">
                <p className="text-sm font-semibold text-slate-800">วันนี้ยังไม่มีรายชื่อเวร</p>
                <p className="mt-1 text-sm font-medium text-slate-600">จัดเวรให้นักเรียนได้จากเมนูตั้งค่าเวร</p>
                <button
                  className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-cyan-700 px-4 text-sm font-semibold text-white transition hover:bg-cyan-800"
                  onClick={() => setTab("tasks")}
                  type="button"
                >
                  <Users size={16} />
                  จัดเวรให้นักเรียน
                </button>
              </div>
            )}
          </section>

          {tabNavigation}

          <section className={scheduleViewMode === "month" ? "mt-5 grid gap-5" : "mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]"}>
          <DutyScheduleView
            assignments={roomAssignments}
            busy={busy}
            canManage={canManageDuty}
            excludedStudentIds={excludedStudentIds}
            monthAssignments={monthAssignments}
            onDeleteAssignment={handleUnassignStudent}
            onMonthChange={setSelectedMonth}
            onOpenAssignModal={openAssignModal}
            onOpenGenerator={() => setDutyGeneratorOpen(true)}
            onOpenInspection={(date) => {
              setSelectedDutyDate(date);
              setInspectionModalOpen(true);
            }}
            onOpenPosterModal={(defaultScope) => {
              setPosterDefaultScope(defaultScope || "week");
              setPosterModalOpen(true);
            }}
            onOpenTaskDesigner={() => setDesignerOpen(true)}
            onQuickAssignPresets={() => void quickAssignDailyGroups()}
            onSeedDefaultTasks={() => seedDefaultTasks()}
            onSelectDutyDate={setSelectedDutyDate}
            onViewModeChange={setScheduleViewMode}
            onWeekChange={setWeekStart}
            selectedDutyDate={selectedDutyDate}
            selectedMonth={selectedMonth}
            studentMap={studentMap}
            students={roomStudents}
            taskAliasIds={taskAliasIds}
            tasks={classroomTasks}
            uniqueTasks={uniqueTasks}
            viewMode={scheduleViewMode}
            weekStart={weekStart}
          />
          {dutyGeneratorOpen ? (
            <DutyGenerationDialog
              absenceDaysByStudent={recentAbsenceDaysByStudent}
              busy={busy}
              dates={dutyGenerationDates}
              excludedStudentIds={excludedStudentIds}
              onClose={() => setDutyGeneratorOpen(false)}
              onConfirm={() => void generateDuty()}
              onDates={setDutyGenerationDates}
              onScope={setDutyGenerationScope}
              onSetExcludedStudents={handleSetExcludedStudents}
              onToggleExcludedStudent={handleToggleExcludedStudent}
              range={getDutyGenerationRange()}
              roomName={classrooms.find((room) => room.id === classroomId)?.name || "-"}
              scope={dutyGenerationScope}
              students={roomStudents}
              tasks={uniqueTasks}
            />
          ) : null}
          <aside className="grid content-start gap-4">
            <details className="nexus-card group p-5">
              <summary className="cursor-pointer list-none text-base font-black text-slate-950">
                สรุปคะแนนจิตพิสัยรายคน <span className="ml-2 text-xs text-cyan-700">เปิดดู ({roomStudents.length} คน)</span>
              </summary>
              <p className="mt-1 text-xs font-bold text-slate-500">คะแนนฐาน 80 + ผลพฤติกรรมและผลเวรที่บันทึกแล้ว</p>
              <div className="mt-3 grid max-h-72 gap-1.5 overflow-y-auto">
                {roomStudents.map((student) => {
                  const point = pointsByStudent.get(student.id) || 0;
                  const score = Math.max(0, Math.min(100, 80 + point));
                  return (
                    <div
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-xs"
                      key={student.id}
                    >
                      <span className="font-bold text-slate-700">
                        {student.student_code ? `${student.student_code}. ` : ""}
                        {fullName(student)}
                      </span>
                      <span className="font-black text-cyan-700">
                        {score}/100
                      </span>
                    </div>
                  );
                })}
              </div>
            </details>
          </aside>
          </section>
        </>
      ) : null}

      {tab === "tasks" ? (
        <section className="mt-5">
          <div className="nexus-card p-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-800 ring-1 ring-cyan-200">
                  <CalendarCheck size={13} />
                  จัดการหน้าที่เวร & เช็กลิสต์
                </span>
                <h2 className="mt-2 text-2xl font-black text-slate-950">
                  หน้าที่เวรทำความสะอาด ({uniqueTasks.length} หน้าที่)
                </h2>
                <p className="mt-1 text-xs font-bold text-slate-500">
                  กำหนดวัน จำนวนคน จุดปฏิบัติงาน เช็กลิสต์ และเกณฑ์คะแนนจิตพิสัย
                </p>
              </div>
              <button
                className="blue-action inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-black"
                disabled={!canManageDuty}
                onClick={() => editTask()}
                type="button"
              >
                <Plus size={15} />
                เพิ่มหน้าที่ใหม่
              </button>
            </div>

            {uniqueTasks.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-cyan-100 text-cyan-700">
                  <ClipboardList size={24} />
                </div>
                <h3 className="mt-3 text-base font-black text-slate-900">
                  ยังไม่มีหน้าที่เวรทำความสะอาดในห้องเรียนนี้
                </h3>
                <p className="mx-auto mt-1 max-w-md text-xs font-bold leading-5 text-slate-500">
                  คุณครูสามารถกดสร้างหน้าที่เวรพื้นฐานของโรงเรียน (5 หน้าที่) ได้ในคลิกเดียว หรือกดเพิ่มหน้าที่ใหม่เพื่อกำหนดเอง
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-3">
                  <button
                    className="blue-action inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-black shadow-xs"
                    disabled={!canManageDuty || busy}
                    onClick={() => void seedDefaultTasks()}
                    type="button"
                  >
                    <Sparkles size={14} />
                    สร้างหน้าที่เวรมาตรฐาน 5 หน้าที่
                  </button>
                  <button
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-black text-slate-700 hover:bg-slate-50"
                    disabled={!canManageDuty}
                    onClick={() => editTask()}
                    type="button"
                  >
                    <Plus size={14} />
                    เพิ่มหน้าที่ใหม่
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {uniqueTasks.map((task) => {
                  const weight = getEffectiveTaskWeight(task);
                  const weightMeta = getDutyWeightMeta(weight);
                  return (
                  <article
                    className={`rounded-2xl border p-4 shadow-xs transition ${
                      task.is_active ? "border-slate-200 bg-white" : "border-slate-200 bg-slate-50 opacity-60"
                    }`}
                    key={task.id}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-black text-slate-900">{task.name}</h4>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {task.location || "ประจำห้อง"} · {task.slots_per_day} คน/วัน
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black ${weightMeta.badgeClass}`}>
                          น้ำหนัก {weight} ({weightMeta.label})
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            task.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {task.is_active ? "เปิดใช้" : "ปิด"}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1">
                      {dutyWeekdays.map((day) => (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                            task.active_weekdays.includes(day.value)
                              ? "bg-cyan-50 text-cyan-800"
                              : "bg-slate-100 text-slate-300"
                          }`}
                          key={day.value}
                        >
                          {day.short}
                        </span>
                      ))}
                    </div>

                    {task.checklist && task.checklist.length > 0 ? (
                      <p className="mt-2 text-[11px] font-bold text-slate-500">
                        เช็กลิสต์: {task.checklist.length} รายการ
                      </p>
                    ) : null}

                    <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                      <button
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-black text-slate-700 hover:bg-slate-50"
                        onClick={() => editTask(task)}
                        type="button"
                      >
                        แก้ไข
                      </button>
                      <button
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-black text-slate-600 hover:bg-slate-50"
                        onClick={() => void toggleDutyTask(task)}
                        type="button"
                      >
                        {task.is_active ? "พักงาน" : "เปิดใช้"}
                      </button>
                      <button
                        aria-label={`ลบหน้าที่ ${task.name}`}
                        className="rounded-lg border border-rose-200 p-1.5 text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={busy || !canManageDuty}
                        onClick={() => setTaskDeleteCandidate(task)}
                        title="ลบหน้าที่เวร"
                        type="button"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {tab === "locks" ? (
        <LocksPanel
          busy={busy}
          form={lockForm}
          locks={locks.filter(
            (item) => !item.classroom_id || item.classroom_id === classroomId,
          )}
          onForm={setLockForm}
          onLock={lockPeriod}
          onRequest={requestUnlock}
          onReview={reviewUnlock}
          owner={
            session.profile.role === "teacher_owner" ||
            session.profile.role === "superadmin"
          }
          requests={unlockRequests}
        />
      ) : null}
      {tab === "rollover" ? (
        <RolloverPanel
          busy={busy}
          classroomId={classroomId}
          classrooms={classrooms}
          closures={closures}
          form={rolloverForm}
          onAction={closureAction}
          onFastTrack={fastTrackRollover}
          onForm={setRolloverForm}
          onNavigateArchive={() => setTab("archive")}
          onPrepare={prepareClosure}
          onQuickCreateClassroom={createQuickClassroom}
          onSelectClassroom={setClassroomId}
          studentCount={roomStudents.length}
          students={students}
          transitions={transitions}
          onTransition={updateTransition}
          session={session}
        />
      ) : null}
      {tab === "archive" ? (
        <ArchivePanel
          onExport={(snapshot) =>
            downloadJson(
              `classcare-archive-${snapshot.academic_year}-${snapshot.id}.json`,
              snapshot,
            )
          }
          snapshots={snapshots}
        />
      ) : null}
      {tab === "parent-qr" ? (
        <ParentQrPanel
          busy={busy}
          form={inviteForm}
          invitations={invitations}
          onCreate={createParentInvite}
          onForm={setInviteForm}
          onRevoke={revokeInvite}
          qrDataUrl={qrDataUrl}
          students={roomStudents}
        />
      ) : null}

      {assignModalState.isOpen ? (
        <StudentAssignModal
          assignments={assignments}
          busy={busy}
          currentAssignment={assignModalState.currentAssignment}
          dutyDate={assignModalState.dutyDate}
          isOpen={assignModalState.isOpen}
          onAssign={handleAssignStudent}
          onClose={() =>
            setAssignModalState({ currentAssignment: null, dutyDate: "", isOpen: false, task: null })
          }
          onUnassign={handleUnassignStudent}
          students={roomStudents}
          task={assignModalState.task}
          tasks={uniqueTasks}
        />
      ) : null}

      {inspectionModalOpen ? (
        <DailyInspectionModal
          assignments={assignments}
          busy={busy}
          canManage={canManageDuty}
          isOpen={inspectionModalOpen}
          onClose={() => setInspectionModalOpen(false)}
          onDateChange={setSelectedDutyDate}
          onMarkAllDone={markAllDoneForDate}
          onRecord={recordDuty}
          selectedDate={selectedDutyDate}
          studentMap={studentMap}
          students={roomStudents}
          tasks={uniqueTasks}
        />
      ) : null}

      {posterModalOpen ? (
        <DutyPosterModal
          assignments={assignments}
          busy={busy}
          initialScope={posterDefaultScope}
          isOpen={posterModalOpen}
          onClose={() => setPosterModalOpen(false)}
          onMonthChange={(nextMonth) => {
            setSelectedMonth(nextMonth);
            const bounds = buildMonthCalendarWeeks(nextMonth, false);
            void ensureAssignmentRangeLoaded(bounds.monthStart, bounds.monthEnd);
          }}
          onPrint={handlePrintPoster}
          roomName={
            classrooms.find((r) => r.id === classroomId)?.name ||
            session.workspace?.classroomName ||
            "ประจำห้อง"
          }
          schoolName={session.workspace?.schoolName || "โรงเรียน"}
          selectedMonth={selectedMonth}
          studentMap={studentMap}
          students={roomStudents}
          taskAliasIds={taskAliasIds}
          tasks={uniqueTasks}
          teacherName={session.profile.displayName || ""}
          weekStart={weekStart}
        />
      ) : null}

      {designerOpen ? (
        <DutyTaskSettings
          busy={busy}
          editingTaskId={editingTaskId}
          form={taskForm}
          getDeleteImpact={(task) => assignments.filter((item) => (taskAliasIds.get(task.id) || [task.id]).includes(item.duty_task_id)).length}
          onCancel={() => editTask()}
          onClose={() => setDesignerOpen(false)}
          onDelete={(task) => deleteDutyTask(task, taskAliasIds.get(task.id) || [task.id])}
          onEdit={editTask}
          onForm={setTaskForm}
          onSave={saveDutyTask}
          onToggle={toggleDutyTask}
          tasks={uniqueTasks}
        />
      ) : null}

      {taskDeleteCandidate ? (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/55 p-4 backdrop-blur-md" role="presentation">
          <section
            aria-describedby="card-delete-duty-description"
            aria-labelledby="card-delete-duty-title"
            aria-modal="true"
            className="w-full max-w-md overflow-hidden rounded-3xl border border-rose-200/80 bg-white shadow-[0_28px_90px_rgba(15,23,42,0.35)]"
            role="alertdialog"
          >
            <div className="border-b border-rose-100 bg-gradient-to-br from-rose-50 to-white p-5">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-rose-100 text-rose-700"><Trash2 size={20} /></span>
              <h3 className="mt-4 text-xl font-black text-slate-950" id="card-delete-duty-title">ลบหน้าที่ “{taskDeleteCandidate.name}”?</h3>
              <p className="mt-2 text-sm font-bold leading-6 text-slate-600" id="card-delete-duty-description">
                หน้าที่นี้จะหายจากระบบและลบรายการมอบหมายที่เกี่ยวข้อง{" "}
                {assignments.filter((item) => (taskAliasIds.get(taskDeleteCandidate.id) || [taskDeleteCandidate.id]).includes(item.duty_task_id)).length}{" "}
                รายการ การดำเนินการนี้ย้อนกลับไม่ได้
              </p>
            </div>
            <div className="grid gap-2 p-5 sm:grid-cols-2">
              <button
                className="h-11 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-black text-slate-700 hover:bg-slate-50"
                disabled={busy}
                onClick={() => setTaskDeleteCandidate(null)}
                type="button"
              >
                เก็บไว้ก่อน
              </button>
              <button
                className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 text-sm font-black text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-700 disabled:cursor-wait disabled:opacity-60"
                disabled={busy}
                onClick={() =>
                  void deleteDutyTask(
                    taskDeleteCandidate,
                    taskAliasIds.get(taskDeleteCandidate.id) || [taskDeleteCandidate.id],
                  ).then((deleted) => {
                    if (deleted) setTaskDeleteCandidate(null);
                  })
                }
                type="button"
              >
                <Trash2 size={16} /> {busy ? "กำลังลบ..." : "ยืนยันลบหน้าที่"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}

function addDays(value: string, count: number) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + count);
  return date.toISOString().slice(0, 10);
}
function escapeDutyHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;",
  })[character] || character);
}
function startOfWeek(value: string) {
  const date = new Date(`${value}T12:00:00`);
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return date.toISOString().slice(0, 10);
}

function DutyGenerationDialog({
  absenceDaysByStudent,
  busy,
  dates,
  excludedStudentIds,
  onClose,
  onConfirm,
  onDates,
  onScope,
  onSetExcludedStudents,
  onToggleExcludedStudent,
  range,
  roomName,
  scope,
  students,
  tasks,
}: {
  absenceDaysByStudent: Map<string, number>;
  busy: boolean;
  dates: { day: string; month: string; termEnd: string; termStart: string };
  excludedStudentIds: Set<string>;
  onClose: () => void;
  onConfirm: () => void;
  onDates: (value: { day: string; month: string; termEnd: string; termStart: string }) => void;
  onScope: (value: DutyGenerationScope) => void;
  onSetExcludedStudents: (nextIds: Iterable<string>) => void;
  onToggleExcludedStudent: (studentId: string) => void;
  range: { end: string; start: string };
  roomName: string;
  scope: DutyGenerationScope;
  students: Student[];
  tasks: DutyTask[];
}) {
  const scopeOptions: Array<{
    description: string;
    icon: typeof CalendarCheck;
    label: string;
    value: DutyGenerationScope;
  }> = [
    { description: "จัดเฉพาะวันที่ต้องการ เหมาะกับการจัดเวรแทน", icon: CalendarCheck, label: "รายวัน", value: "day" },
    { description: "วางตารางทั้งเดือนในครั้งเดียวและกระจายภาระ", icon: CalendarDays, label: "รายเดือน", value: "month" },
    { description: "สร้างตารางยาวตลอดภาคเรียน ปรับช่วงวันที่ได้", icon: CalendarRange, label: "รายเทอม", value: "term" },
  ];
  const days = range.start && range.end
    ? Math.max(0, Math.round((new Date(`${range.end}T12:00:00`).getTime() - new Date(`${range.start}T12:00:00`).getTime()) / 86400000) + 1)
    : 0;
  const displayDate = (value: string) => formatThaiShortDate(value);
  const activeTasks = useMemo(
    () => tasks.filter((task) => task.is_active && task.rotation_strategy !== "manual"),
    [tasks],
  );
  const includedStudents = useMemo(
    () => students.filter((student) => !excludedStudentIds.has(student.id)),
    [excludedStudentIds, students],
  );
  const frequentAbsentees = useMemo(
    () => students.filter((student) => (absenceDaysByStudent.get(student.id) || 0) >= 3),
    [absenceDaysByStudent, students],
  );
  const previewPlan = useMemo(() => {
    if (!range.start || !range.end || range.end < range.start || !includedStudents.length || !activeTasks.length) {
      return null;
    }
    return computeWeightedFairDutyPlan({
      startDate: range.start,
      endDate: range.end,
      students: includedStudents,
      tasks: activeTasks,
    });
  }, [activeTasks, includedStudents, range.end, range.start]);

  return (
    <div aria-labelledby="duty-generator-title" aria-modal="true" className="fixed inset-0 z-[80] flex justify-center overflow-y-auto bg-slate-950/65 p-3 backdrop-blur-md sm:p-5" role="dialog">
      <div className="my-auto w-full max-w-4xl overflow-visible rounded-[28px] border border-white/15 bg-white shadow-2xl dark:bg-[#171a16]">
        <div className="flex items-start justify-between gap-5 rounded-t-[28px] border-b border-slate-200 bg-gradient-to-br from-slate-950 to-slate-900 p-5 text-white sm:p-7">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-lime-300">Weighted Fair Duty Scheduler</p>
            <h2 className="mt-2 text-2xl font-black" id="duty-generator-title">สุ่มจัดเวรแบบสมดุลและถ่วงน้ำหนัก</h2>
            <p className="mt-2 max-w-2xl text-sm font-bold leading-6 text-slate-300">กำลังจัดเวรเฉพาะห้อง <span className="text-lime-300">{roomName}</span> · กระจายจำนวนครั้งเท่าเทียม เฉลี่ยน้ำหนักงานหนัก–เบา และคัดคนงดเวรได้</p>
          </div>
          <button aria-label="ปิด" className="grid size-10 shrink-0 place-items-center rounded-full border border-white/15 text-slate-300 transition hover:bg-white/10 hover:text-white" disabled={busy} onClick={onClose} type="button"><X size={19} /></button>
        </div>

        <div className="p-5 sm:p-7">
          <div className="grid gap-3 sm:grid-cols-3">
            {scopeOptions.map((item) => {
              const Icon = item.icon;
              const selected = scope === item.value;
              return <button className={`rounded-2xl border p-4 text-left transition ${selected ? "border-cyan-400 bg-cyan-50 shadow-[0_0_0_3px_rgba(34,211,238,0.12)] dark:bg-lime-300/10" : "border-slate-200 bg-slate-50 hover:border-cyan-200 dark:bg-white/[0.03]"}`} key={item.value} onClick={() => onScope(item.value)} type="button">
                <span className={`grid size-9 place-items-center rounded-xl ${selected ? "bg-cyan-500 text-white dark:bg-lime-300 dark:text-slate-950" : "bg-white text-slate-500 dark:bg-white/10"}`}><Icon size={18} /></span>
                <strong className="mt-3 block text-base text-slate-950 dark:text-white">{item.label}</strong>
                <span className="mt-1 block text-xs font-bold leading-5 text-slate-500 dark:text-slate-400">{item.description}</span>
              </button>;
            })}
          </div>

          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:bg-black/20">
            {scope === "day" ? <label className="grid gap-2 text-sm font-black text-slate-700 dark:text-slate-200">วันที่ต้องการจัดเวร<ThaiDatePicker className="h-11 px-3" onValueChange={(value) => onDates({ ...dates, day: value })} value={dates.day} /></label> : null}
            {scope === "month" ? <label className="grid gap-2 text-sm font-black text-slate-700 dark:text-slate-200">เดือนที่ต้องการจัดเวร<ThaiDatePicker className="h-11 px-3" mode="month" onValueChange={(value) => onDates({ ...dates, month: value })} value={dates.month} /></label> : null}
            {scope === "term" ? <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-black text-slate-700 dark:text-slate-200">เปิดภาคเรียน<ThaiDatePicker className="h-11 px-3" onValueChange={(value) => onDates({ ...dates, termStart: value })} value={dates.termStart} /></label>
              <label className="grid gap-2 text-sm font-black text-slate-700 dark:text-slate-200">สิ้นสุดภาคเรียน<ThaiDatePicker className="h-11 px-3" onValueChange={(value) => onDates({ ...dates, termEnd: value })} value={dates.termEnd} /></label>
            </div> : null}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="นักเรียนร่วมเวร" value={`${includedStudents.length}/${students.length} คน`} />
            <Metric label="หน้าที่อัตโนมัติ" value={`${activeTasks.length} งาน`} />
            <Metric label="ช่วงเวลา" value={`${days} วัน`} />
            <Metric label="ตั้งแต่" value={displayDate(range.start)} />
          </div>

          <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:bg-white/[0.03]">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="inline-flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
                  <Users className="text-cyan-600" size={16} />
                  เลือกนักเรียนที่ร่วมจัดเวร ({includedStudents.length}/{students.length} คน)
                </h3>
                <p className="mt-0.5 text-xs font-bold text-slate-500">
                  ติ๊กออกสำหรับนักเรียนที่ขาดเรียนนาน ลาป่วย หรือพักการทำเวร เพื่อไม่ให้ช่องเวรว่าง
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-black text-slate-700 hover:bg-slate-100"
                  onClick={() => onSetExcludedStudents([])}
                  type="button"
                >
                  เลือกทั้งหมด
                </button>
                <button
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-black text-slate-600 hover:bg-slate-100"
                  onClick={() => onSetExcludedStudents(students.map((student) => student.id))}
                  type="button"
                >
                  ไม่เลือกเลย
                </button>
                {frequentAbsentees.length > 0 ? (
                  <button
                    className="rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-black text-amber-800 hover:bg-amber-100"
                    onClick={() => onSetExcludedStudents(frequentAbsentees.map((student) => student.id))}
                    type="button"
                  >
                    ยกเว้นผู้ขาดบ่อย ≥ 3 วัน ({frequentAbsentees.length})
                  </button>
                ) : null}
              </div>
            </div>

            <div className="mt-3 grid max-h-52 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {students.map((student) => {
                const included = !excludedStudentIds.has(student.id);
                const absentDays = absenceDaysByStudent.get(student.id) || 0;
                return (
                  <label
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                      included
                        ? "border-cyan-200 bg-white text-slate-800 hover:border-cyan-300"
                        : "border-slate-200 bg-slate-100/80 text-slate-400"
                    }`}
                    key={student.id}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        checked={included}
                        className="size-4 shrink-0 rounded accent-cyan-600"
                        onChange={() => onToggleExcludedStudent(student.id)}
                        type="checkbox"
                      />
                      <span className={`truncate font-bold ${included ? "text-slate-800" : "line-through"}`}>
                        {student.student_code ? `${student.student_code}. ` : ""}
                        {student.first_name} {student.last_name}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {absentDays > 0 ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                            absentDays >= 3
                              ? "bg-rose-100 text-rose-700"
                              : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          ขาด {absentDays} วัน
                        </span>
                      ) : null}
                      {!included ? (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-black text-slate-600">
                          งดเวร
                        </span>
                      ) : null}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {includedStudents.length === 0 ? (
            <p className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-black text-rose-700">
              <AlertCircle size={16} />
              กรุณาเลือกนักเรียนอย่างน้อย 1 คนเพื่อใช้ในการจัดเวร
            </p>
          ) : previewPlan && previewPlan.stats.totalSlots > 0 ? (
            <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-900">
                  <Sparkles className="text-emerald-600" size={15} />
                  คาดการณ์ความสมดุล ({previewPlan.schoolDays} วันเรียน · {previewPlan.stats.totalSlots} ตำแหน่งเวร)
                </p>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-black text-emerald-800">
                  ต่างกันไม่เกิน {previewPlan.stats.maxCount - previewPlan.stats.minCount} ครั้ง
                </span>
              </div>
              <div className="mt-2 grid gap-2 text-xs font-bold text-emerald-800 sm:grid-cols-2">
                <p>จำนวนครั้ง/คน: {previewPlan.stats.minCount}–{previewPlan.stats.maxCount} ครั้ง (เฉลี่ย {previewPlan.stats.avgCount.toFixed(1)})</p>
                <p>น้ำหนักภาระงาน/คน: {previewPlan.stats.minWeight}–{previewPlan.stats.maxWeight} แต้ม (เฉลี่ย {previewPlan.stats.avgWeight.toFixed(1)} แต้ม)</p>
              </div>
            </div>
          ) : null}

          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold leading-5 text-amber-800 dark:border-amber-300/20 dark:bg-amber-300/10 dark:text-amber-200">หากช่วงนี้มีตารางที่ยัง “รอตรวจ” ระบบจะจัดใหม่ ส่วนผลเวรที่ตรวจแล้วจะถูกเก็บไว้เพื่อป้องกันข้อมูลสูญหาย</p>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button className="h-11 rounded-2xl border border-slate-200 px-5 text-sm font-black text-slate-600 hover:bg-slate-50 dark:text-slate-300" disabled={busy} onClick={onClose} type="button">ยกเลิก</button>
            <button className="blue-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-6 text-sm font-black disabled:opacity-50" disabled={busy || !range.start || !range.end || range.end < range.start || includedStudents.length === 0 || activeTasks.length === 0} onClick={onConfirm} type="button"><Scale size={17} />{busy ? "กำลังจัดตาราง..." : `ยืนยันสุ่มแบบ${scope === "day" ? "รายวัน" : scope === "month" ? "รายเดือน" : "รายเทอม"}`}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
function StatusRail({
  icon: Icon,
  label,
  tone,
}: {
  icon: typeof LockKeyhole;
  label: string;
  tone: "amber" | "cyan" | "rose";
}) {
  const color = {
    amber: "text-amber-700 bg-amber-50",
    cyan: "text-cyan-700 bg-cyan-50",
    rose: "text-rose-700 bg-rose-50",
  }[tone];
  return (
    <div
      className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-black ${color}`}
    >
      <Icon size={18} />
      {label}
    </div>
  );
}
function dutyStatusStyle(status: DutyStatus) {
  return status === "completed" || status === "substituted"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : status === "missed"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : status === "excused"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : "border-slate-200 bg-slate-50 text-slate-600";
}
function dutyStatusLabel(status: DutyStatus) {
  return { assigned: "รอตรวจ", completed: "ทำแล้ว", excused: "ลาเวร", missed: "ไม่ทำเวร", substituted: "มีคนแทน" }[status];
}
function DutySummary({
  assignments,
  studentCount,
}: {
  assignments: DutyAssignment[];
  studentCount: number;
}) {
  const counts = assignments.reduce(
    (map, item) => (
      (map[item.student_id] = (map[item.student_id] || 0) + 1),
      map
    ),
    {} as Record<string, number>,
  );
  const values = Object.values(counts);
  const gap = values.length ? Math.max(...values) - Math.min(...values) : 0;
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-4">
      <Metric label="นักเรียน" value={`${studentCount} คน`} />
      <Metric label="มอบหมายทั้งหมด" value={`${assignments.length} งาน`} />
      <Metric label="ความต่างสูงสุด" value={`${gap} ครั้ง`} />
      <Metric label="ความสมดุล" value={gap <= 1 ? "สมดุลดี" : "ควรจัดใหม่"} />
    </div>
  );
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm shadow-slate-200/40">
      <p className="text-xs font-black text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-black text-slate-950">{value}</p>
    </div>
  );
}

type DutyTaskForm = {
  activeWeekdays: number[];
  allowSubstitute: boolean;
  checklist: string;
  evidenceRequired: boolean;
  instructions: string;
  isActive: boolean;
  location: string;
  missedPoints: number;
  name: string;
  positivePoints: number;
  rotationStrategy: DutyTask["rotation_strategy"];
  slotsPerDay: number;
  workloadWeight: number;
};

const QUICK_DUTY_TEMPLATES: ReadonlyArray<{
  activeWeekdays: number[];
  checklist: string;
  location: string;
  name: string;
  slotsPerDay: number;
  workloadWeight: number;
}> = [
  { name: "กวาดพื้น", location: "ในห้องเรียน", slotsPerDay: 2, workloadWeight: 2, activeWeekdays: [1, 2, 3, 4, 5], checklist: "กวาดเศษขยะใต้โต๊ะ\nเก็บอุปกรณ์เข้าที่" },
  { name: "ถูพื้น", location: "ในห้องเรียน", slotsPerDay: 2, workloadWeight: 3, activeWeekdays: [1, 2, 3, 4, 5], checklist: "ถูพื้นทั่วห้องให้สะอาด\nซักและผึ่งไม้ถูพื้น" },
  { name: "ทิ้งขยะ", location: "จุดรวมขยะ", slotsPerDay: 1, workloadWeight: 2, activeWeekdays: [1, 2, 3, 4, 5], checklist: "มัดปากถุงขยะ\nเปลี่ยนถุงใหม่" },
  { name: "ลบกระดาน", location: "หน้าชั้นเรียน", slotsPerDay: 1, workloadWeight: 1, activeWeekdays: [1, 2, 3, 4, 5], checklist: "ลบกระดานสะอาด\nเคาะแปรงลบกระดาน" },
  { name: "ล้างห้องน้ำ", location: "ห้องน้ำประจำชั้น", slotsPerDay: 2, workloadWeight: 4, activeWeekdays: [1, 2, 3, 4, 5], checklist: "ล้างพื้นและโถสุขภัณฑ์\nเช็คความสะอาดก่อนปิด" },
  { name: "จัดโต๊ะเก้าอี้", location: "ในห้องเรียน", slotsPerDay: 2, workloadWeight: 2, activeWeekdays: [1, 2, 3, 4, 5], checklist: "จัดโต๊ะตรงแนว\nยกเก้าอี้ขึ้นโต๊ะ" },
  { name: "รดน้ำต้นไม้", location: "หน้าห้องเรียน", slotsPerDay: 1, workloadWeight: 1, activeWeekdays: [1, 2, 3, 4, 5], checklist: "รดน้ำต้นไม้หน้าห้อง\nเก็บอุปกรณ์เข้าที่" },
];

function DutyTaskSettings({
  busy,
  editingTaskId,
  form,
  onCancel,
  onClose,
  onEdit,
  onForm,
  onDelete,
  getDeleteImpact,
  onSave,
  onToggle,
  tasks,
}: {
  busy: boolean;
  editingTaskId: string | null;
  form: DutyTaskForm;
  onCancel: () => void;
  onClose: () => void;
  onEdit: (task?: DutyTask) => void;
  onForm: (value: DutyTaskForm) => void;
  onDelete: (task: DutyTask) => Promise<boolean>;
  getDeleteImpact: (task: DutyTask) => number;
  onSave: (event: FormEvent) => void;
  onToggle: (task: DutyTask) => void;
  tasks: DutyTask[];
}) {
  const [deleteCandidate, setDeleteCandidate] = useState<DutyTask | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const selectedTask = editingTaskId
    ? tasks.find((task) => task.id === editingTaskId)
    : null;
  const activeTasksCount = tasks.filter((task) => task.is_active).length;
  const totalDailySlots = tasks
    .filter((task) => task.is_active)
    .reduce((sum, task) => sum + Math.max(1, task.slots_per_day || 1), 0);
  const strategyLabel =
    form.rotationStrategy === "balanced"
      ? "จัดสมดุล"
      : form.rotationStrategy === "random"
        ? "สุ่มรายสัปดาห์"
        : form.rotationStrategy === "fixed"
          ? "ชุดเดิม"
          : "ครูจัดเอง";

  return (
    <div
      className="fixed inset-0 z-[75] flex justify-end bg-slate-950/45 p-2 backdrop-blur-sm sm:p-5"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      role="presentation"
    >
    <section
      aria-label="ตั้งค่าหน้าที่เวรของห้อง"
      className="flex h-full max-h-[calc(100vh-1rem)] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] border border-white/70 bg-white shadow-2xl sm:max-h-[calc(100vh-2.5rem)]"
      role="dialog"
    >
      {/* Sticky Top Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-white px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-black text-slate-950 sm:text-2xl">ตั้งค่าหน้าที่เวรของห้อง</h2>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-black text-emerald-700">
              ใช้งาน {activeTasksCount}/{tasks.length} หน้าที่
            </span>
            <span className="rounded-full bg-cyan-50 px-2.5 py-0.5 text-[11px] font-black text-cyan-800">
              รวม {totalDailySlots} คน/วัน
            </span>
          </div>
          <p className="mt-1 text-xs font-bold text-slate-500">
            คลิกที่รายการด้านซ้ายเพื่อแก้ไข หรือกรอกข้อมูล 4 ช่องหลักด้านขวาแล้วกดบันทึกต่อเนื่องได้ทันที
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-950 px-3.5 text-xs font-black text-white transition hover:bg-slate-800"
            onClick={() => onEdit()}
            type="button"
          >
            <Plus size={15} />
            เพิ่มหน้าที่ใหม่
          </button>
          <button
            aria-label="ปิดหน้าต่างตั้งค่าเวร"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-black text-slate-700 transition hover:bg-slate-100"
            onClick={onClose}
            type="button"
          >
            เสร็จสิ้น
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Split Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(420px,0.95fr)] xl:gap-5 xl:overflow-hidden">
        {/* Left Pane: Clickable Duty Cards */}
        <div className="grid content-start gap-2.5 xl:h-full xl:overflow-y-auto xl:pr-1">
          {tasks.length ? tasks.map((task) => {
            const weight = getEffectiveTaskWeight(task);
            const weightMeta = getDutyWeightMeta(weight);
            const isSelected = editingTaskId === task.id;
            return (
              <article
                className={`cursor-pointer rounded-2xl border p-4 transition ${
                  isSelected
                    ? "border-cyan-500 bg-cyan-50/50 ring-2 ring-cyan-200/70"
                    : task.is_active
                      ? "border-slate-200 bg-white hover:border-cyan-300"
                      : "border-slate-200 bg-slate-50 opacity-75 hover:border-slate-300"
                }`}
                key={task.id}
                onClick={() => onEdit(task)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="font-black text-slate-950">{task.name}</h3>
                      {isSelected ? (
                        <span className="rounded-full bg-cyan-600 px-2 py-0.5 text-[10px] font-black text-white">
                          กำลังแก้ไข
                        </span>
                      ) : null}
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-black ${weightMeta.badgeClass}`}>
                        น้ำหนัก {weight} ({weightMeta.label})
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-bold text-slate-500">
                      {task.slots_per_day} คน/วัน · {task.location || "ประจำห้อง"}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {dutyWeekdays.map((day) => (
                        <span
                          className={`rounded-lg px-2 py-0.5 text-[11px] font-black ${
                            task.active_weekdays.includes(day.value)
                              ? "bg-cyan-50 text-cyan-800"
                              : "bg-slate-50 text-slate-300"
                          }`}
                          key={day.value}
                        >
                          {day.short}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-black transition ${
                        task.is_active
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
                      }`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void onToggle(task);
                      }}
                      title={task.is_active ? "คลิกเพื่อพักใช้หน้าที่นี้" : "คลิกเพื่อเปิดใช้หน้าที่นี้"}
                      type="button"
                    >
                      {task.is_active ? "เปิดอยู่" : "พักอยู่"}
                    </button>
                    <button
                      aria-label={`ลบหน้าที่ ${task.name}`}
                      className="rounded-xl border border-rose-200 p-1.5 text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        setDeleteCandidate(task);
                      }}
                      title="ลบหน้าที่เวร"
                      type="button"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </article>
            );
          }) : (
            <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm font-bold text-slate-500">
              ยังไม่มีหน้าที่เวร เลือกแม่แบบด่วนทางขวาหรือกรอกชื่อหน้าที่ใหม่ได้เลย
            </div>
          )}
        </div>

        {/* Right Pane: Focused Form + Sticky Save Footer */}
        <form
          className="mt-4 flex flex-col overflow-hidden rounded-3xl border border-cyan-100 bg-slate-50/70 xl:mt-0 xl:h-full"
          onSubmit={onSave}
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-black text-slate-950">
                  {selectedTask ? `แก้ไข “${selectedTask.name}”` : "เพิ่มหน้าที่เวรใหม่"}
                </h3>
                <p className="mt-0.5 text-xs font-bold text-slate-500">
                  กรอกแค่ชื่อ จำนวนคน น้ำหนัก และวันที่ทำเวร แล้วกดบันทึกได้เลย
                </p>
              </div>
            </div>

            {!selectedTask ? (
              <div>
                <p className="text-[11px] font-black text-slate-500">เลือกแม่แบบยอดนิยม 1 คลิก</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {QUICK_DUTY_TEMPLATES.map((tpl) => {
                    const active = form.name.trim() === tpl.name;
                    return (
                      <button
                        className={`rounded-full border px-2.5 py-1 text-xs font-black transition ${
                          active
                            ? "border-cyan-500 bg-cyan-600 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:border-cyan-300 hover:bg-cyan-50"
                        }`}
                        key={tpl.name}
                        onClick={() =>
                          onForm({
                            ...form,
                            activeWeekdays: tpl.activeWeekdays,
                            checklist: tpl.checklist,
                            location: tpl.location,
                            name: tpl.name,
                            slotsPerDay: tpl.slotsPerDay,
                            workloadWeight: tpl.workloadWeight,
                          })
                        }
                        type="button"
                      >
                        + {tpl.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* 1. Duty Name */}
            <label className="grid gap-1 text-xs font-black text-slate-700">
              1. ชื่อหน้าที่
              <input
                className="nexus-field h-11 bg-white px-3 text-sm font-bold"
                onChange={(event) => {
                  const nextName = event.target.value;
                  onForm({
                    ...form,
                    name: nextName,
                    workloadWeight: !editingTaskId ? suggestDefaultTaskWeight(nextName) : form.workloadWeight,
                  });
                }}
                placeholder="เช่น กวาดพื้น, ล้างห้องน้ำ, ลบกระดาน"
                required
                value={form.name}
              />
            </label>

            {/* 2. Slots Per Day Stepper */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-700">2. จำนวนคนต่อวัน</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 4].map((preset) => (
                    <button
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-black transition ${
                        form.slotsPerDay === preset
                          ? "bg-cyan-600 text-white"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                      key={preset}
                      onClick={() => onForm({ ...form, slotsPerDay: preset })}
                      type="button"
                    >
                      {preset} คน
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-1.5 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-1.5">
                <button
                  aria-label="ลดจำนวนคนต่อวัน"
                  className="grid h-9 w-11 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  disabled={form.slotsPerDay <= 1}
                  onClick={() => onForm({ ...form, slotsPerDay: Math.max(1, (form.slotsPerDay || 1) - 1) })}
                  type="button"
                >
                  <Minus size={15} />
                </button>
                <div className="flex-1 text-center text-sm font-black text-slate-950">
                  {form.slotsPerDay || 1} คน/วัน
                </div>
                <button
                  aria-label="เพิ่มจำนวนคนต่อวัน"
                  className="grid h-9 w-11 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  disabled={form.slotsPerDay >= 10}
                  onClick={() => onForm({ ...form, slotsPerDay: Math.min(10, (form.slotsPerDay || 1) + 1) })}
                  type="button"
                >
                  <Plus size={15} />
                </button>
              </div>
            </div>

            {/* 3. Task Workload Weight */}
            <fieldset>
              <legend className="text-xs font-black text-slate-700">
                3. น้ำหนักภาระงาน (ยิ่งมาก ยิ่งเฉลี่ยห่างไม่ให้โดนติดกัน)
              </legend>
              <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                {DUTY_WEIGHT_OPTIONS.map((option) => {
                  const selected = (form.workloadWeight || 1) === option.value;
                  return (
                    <button
                      className={`rounded-xl border px-1.5 py-2 text-center transition ${
                        selected
                          ? "border-cyan-500 bg-cyan-600 text-white shadow-sm"
                          : "border-slate-200 bg-white text-slate-700 hover:border-cyan-300"
                      }`}
                      key={option.value}
                      onClick={() => onForm({ ...form, workloadWeight: option.value })}
                      title={option.hint}
                      type="button"
                    >
                      <span className="block text-sm font-black">{option.value}</span>
                      <span className={`block text-[10px] font-bold ${selected ? "text-cyan-100" : "text-slate-500"}`}>
                        {option.label}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[11px] font-bold text-slate-500">
                ตัวอย่าง: {getDutyWeightMeta(form.workloadWeight || 1).hint}
              </p>
            </fieldset>

            {/* 4. Active Weekdays with Presets */}
            <fieldset>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <legend className="text-xs font-black text-slate-700">4. วันที่มีหน้าที่นี้</legend>
                <div className="flex flex-wrap gap-1">
                  {[
                    { days: [1, 2, 3, 4, 5], label: "จ.–ศ." },
                    { days: [1, 3, 5], label: "จ. พ. ศ." },
                    { days: [1, 2, 3, 4, 5, 6, 7], label: "ทุกวัน" },
                  ].map((preset) => (
                    <button
                      className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-black text-slate-600 hover:border-cyan-300 hover:text-cyan-800"
                      key={preset.label}
                      onClick={() => onForm({ ...form, activeWeekdays: preset.days })}
                      type="button"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-1.5 grid grid-cols-7 gap-1.5">
                {dutyWeekdays.map((day) => {
                  const checked = form.activeWeekdays.includes(day.value);
                  return (
                    <label
                      className={`cursor-pointer rounded-xl border px-1 py-2 text-center text-xs font-black transition ${
                        checked
                          ? "border-cyan-400 bg-cyan-100 text-cyan-900"
                          : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
                      }`}
                      key={day.value}
                    >
                      <input
                        checked={checked}
                        className="sr-only"
                        onChange={() =>
                          onForm({
                            ...form,
                            activeWeekdays: checked
                              ? form.activeWeekdays.filter((value) => value !== day.value)
                              : [...form.activeWeekdays, day.value].sort(),
                          })
                        }
                        type="checkbox"
                      />
                      {day.short}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {/* Collapsible Advanced Settings */}
            <div className="rounded-2xl border border-slate-200 bg-white">
              <button
                aria-expanded={advancedOpen}
                className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                type="button"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <SlidersHorizontal className="shrink-0 text-slate-500" size={14} />
                  <span className="truncate text-xs font-black text-slate-800">ตั้งค่าเพิ่มเติม</span>
                  <span className="truncate text-[11px] font-bold text-slate-400">
                    ({form.location || "ประจำห้อง"} · {strategyLabel} · +{form.positivePoints}/{form.missedPoints} คะแนน)
                  </span>
                </span>
                <ChevronDown
                  className={`shrink-0 text-slate-500 transition-transform ${advancedOpen ? "rotate-180" : ""}`}
                  size={15}
                />
              </button>

              {advancedOpen ? (
                <div className="space-y-3 border-t border-slate-100 p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-xs font-black text-slate-600">
                      จุดปฏิบัติงาน
                      <input
                        className="nexus-field h-10 bg-slate-50 px-3"
                        onChange={(event) => onForm({ ...form, location: event.target.value })}
                        placeholder="เช่น หน้าอาคาร 1"
                        value={form.location}
                      />
                    </label>
                    <label className="grid gap-1 text-xs font-black text-slate-600">
                      วิธีจัดเวร
                      <select
                        className="nexus-field h-10 bg-slate-50 px-3"
                        onChange={(event) =>
                          onForm({ ...form, rotationStrategy: event.target.value as DutyTask["rotation_strategy"] })
                        }
                        value={form.rotationStrategy}
                      >
                        <option value="balanced">สมดุลจำนวนครั้ง</option>
                        <option value="random">สุ่มรายสัปดาห์</option>
                        <option value="fixed">ชุดเดิมต่อเนื่อง</option>
                        <option value="manual">ครูจัดเอง</option>
                      </select>
                    </label>
                  </div>
                  <label className="grid gap-1 text-xs font-black text-slate-600">
                    คำแนะนำการทำเวร
                    <textarea
                      className="nexus-field min-h-16 bg-slate-50 p-2.5 text-xs"
                      onChange={(event) => onForm({ ...form, instructions: event.target.value })}
                      placeholder="ขอบเขตงานและข้อควรระวัง"
                      value={form.instructions}
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-black text-slate-600">
                    เช็กลิสต์ตรวจงาน (1 บรรทัดต่อ 1 ข้อ)
                    <textarea
                      className="nexus-field min-h-20 bg-slate-50 p-2.5 text-xs"
                      onChange={(event) => onForm({ ...form, checklist: event.target.value })}
                      placeholder={"กวาดพื้นสะอาด\nเก็บอุปกรณ์เข้าที่"}
                      value={form.checklist}
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-xs font-black text-slate-600">
                      คะแนนเมื่อผ่าน
                      <input
                        className="nexus-field h-10 bg-slate-50 px-3"
                        min={0}
                        onChange={(event) => onForm({ ...form, positivePoints: Number(event.target.value) })}
                        type="number"
                        value={form.positivePoints}
                      />
                    </label>
                    <label className="grid gap-1 text-xs font-black text-slate-600">
                      คะแนนเมื่อไม่ทำ
                      <input
                        className="nexus-field h-10 bg-slate-50 px-3"
                        max={0}
                        onChange={(event) => onForm({ ...form, missedPoints: Number(event.target.value) })}
                        type="number"
                        value={form.missedPoints}
                      />
                    </label>
                  </div>
                  <div className="grid gap-2 text-xs font-bold text-slate-700 sm:grid-cols-2">
                    <label className="flex items-center gap-2">
                      <input
                        checked={form.allowSubstitute}
                        onChange={(event) => onForm({ ...form, allowSubstitute: event.target.checked })}
                        type="checkbox"
                      />
                      อนุญาตคนแทน
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        checked={form.evidenceRequired}
                        onChange={(event) => onForm({ ...form, evidenceRequired: event.target.checked })}
                        type="checkbox"
                      />
                      ต้องแนบหลักฐาน
                    </label>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Sticky Form Save Footer */}
          <div className="shrink-0 border-t border-slate-200/80 bg-white/95 px-4 py-3 sm:px-5">
            {!form.activeWeekdays.length ? (
              <p className="mb-2 text-xs font-black text-rose-600">กรุณาเลือกอย่างน้อย 1 วัน</p>
            ) : null}
            <div className="flex gap-2">
              <button
                className="blue-action h-11 flex-1 rounded-2xl px-4 text-sm font-black disabled:opacity-50"
                disabled={busy || !form.activeWeekdays.length || !form.name.trim()}
                type="submit"
              >
                {busy ? "กำลังบันทึก..." : selectedTask ? "บันทึกการแก้ไข" : "+ เพิ่มหน้าที่เวร"}
              </button>
              {selectedTask ? (
                <button
                  className="h-11 rounded-2xl border border-slate-200 bg-white px-4 text-xs font-black text-slate-700 hover:bg-slate-50"
                  onClick={onCancel}
                  type="button"
                >
                  เพิ่มหน้าที่ใหม่
                </button>
              ) : null}
            </div>
          </div>
        </form>
      </div>
      {deleteCandidate ? (
        <div className="fixed inset-0 z-[85] grid place-items-center bg-slate-950/55 p-4 backdrop-blur-md" role="presentation">
          <section
            aria-describedby="delete-duty-description"
            aria-labelledby="delete-duty-title"
            aria-modal="true"
            className="w-full max-w-md overflow-hidden rounded-3xl border border-rose-200/80 bg-white shadow-[0_28px_90px_rgba(15,23,42,0.35)]"
            role="alertdialog"
          >
            <div className="border-b border-rose-100 bg-gradient-to-br from-rose-50 to-white p-5">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-rose-100 text-rose-700"><Trash2 size={20} /></span>
              <h3 className="mt-4 text-xl font-black text-slate-950" id="delete-duty-title">ลบหน้าที่ “{deleteCandidate.name}”?</h3>
              <p className="mt-2 text-sm font-bold leading-6 text-slate-600" id="delete-duty-description">
                หน้าที่นี้จะหายจากตัวออกแบบและตารางเวร พร้อมลบรายการมอบหมายที่เกี่ยวข้อง {getDeleteImpact(deleteCandidate)} รายการ การดำเนินการนี้ย้อนกลับไม่ได้
              </p>
            </div>
            <div className="grid gap-2 p-5 sm:grid-cols-2">
              <button
                className="h-11 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-black text-slate-700 hover:bg-slate-50"
                disabled={busy}
                onClick={() => setDeleteCandidate(null)}
                type="button"
              >
                เก็บไว้ก่อน
              </button>
              <button
                className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 text-sm font-black text-white shadow-lg shadow-rose-600/20 transition hover:bg-rose-700 disabled:cursor-wait disabled:opacity-60"
                disabled={busy}
                onClick={() => void onDelete(deleteCandidate).then((deleted) => { if (deleted) setDeleteCandidate(null); })}
                type="button"
              >
                <Trash2 size={16} /> {busy ? "กำลังลบ..." : "ยืนยันลบหน้าที่"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
    </div>
  );
}

function LocksPanel({
  busy,
  form,
  locks,
  onForm,
  onLock,
  onRequest,
  onReview,
  owner,
  requests,
}: {
  busy: boolean;
  form: { module: keyof typeof moduleLabels; month: string; reason: string };
  locks: PeriodLock[];
  onForm: (value: typeof form) => void;
  onLock: (event: FormEvent) => void;
  onRequest: (lock: PeriodLock) => void;
  onReview: (request: UnlockRequest, approve: boolean) => void;
  owner: boolean;
  requests: UnlockRequest[];
}) {
  return (
    <section className="mt-5 grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
      <form className="nexus-card p-5" onSubmit={onLock}>
        <h2 className="text-xl font-black text-slate-950">
          ล็อกข้อมูลประจำเดือน
        </h2>
        <p className="mt-2 text-sm font-bold leading-6 text-slate-500">
          เมื่อผู้ตรวจยืนยันแล้ว ครูต้องส่งคำขอพร้อมเหตุผลก่อนแก้ย้อนหลัง
        </p>
        <div className="mt-4 grid gap-3">
          <label className="grid gap-2 text-sm font-black text-slate-700">
            โมดูล
            <select
              className="nexus-field h-11 px-3"
              onChange={(e) =>
                onForm({
                  ...form,
                  module: e.target.value as keyof typeof moduleLabels,
                })
              }
              value={form.module}
            >
              {Object.entries(moduleLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-black text-slate-700">
            เดือน
            <ThaiDatePicker className="h-11 px-3" mode="month" onValueChange={(value) => onForm({ ...form, month: value })} value={form.month} />
          </label>
          <label className="grid gap-2 text-sm font-black text-slate-700">
            เหตุผล
            <textarea
              className="nexus-field min-h-24 p-3"
              onChange={(e) => onForm({ ...form, reason: e.target.value })}
              value={form.reason}
            />
          </label>
          <button
            className="blue-action h-11 rounded-2xl px-4 text-sm font-black disabled:opacity-50"
            disabled={busy || !owner}
          >
            ล็อกข้อมูล
          </button>
        </div>
      </form>
      <div className="nexus-card p-5">
        <h2 className="text-xl font-black text-slate-950">
          สถานะงวดและคำขอปลดล็อก
        </h2>
        <div className="mt-4 grid gap-3">
          {locks.map((lock) => (
            <article
              className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
              key={lock.id}
            >
              <div>
                <p className="font-black text-slate-950">
                  {moduleLabels[lock.module_key]} ·{" "}
                  {formatThaiMonthYear(lock.period_month.slice(0, 7))}
                </p>
                <p className="mt-1 text-xs font-bold text-slate-500">
                  {lock.reason}
                </p>
              </div>
              <button
                className="dark-action h-9 rounded-xl px-3 text-xs font-black"
                onClick={() => void onRequest(lock)}
                type="button"
              >
                ขอปลดล็อก
              </button>
            </article>
          ))}
          {requests
            .filter((r) => r.status === "pending")
            .map((request) => (
              <article
                className="rounded-2xl border border-amber-200 bg-amber-50 p-4"
                key={request.id}
              >
                <p className="font-black text-amber-950">
                  คำขอ: {request.reason}
                </p>
                {owner ? (
                  <div className="mt-3 flex gap-2">
                    <button
                      className="rounded-xl bg-teal-600 px-3 py-2 text-xs font-black text-white"
                      onClick={() => void onReview(request, true)}
                    >
                      อนุมัติ
                    </button>
                    <button
                      className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-black text-white"
                      onClick={() => void onReview(request, false)}
                    >
                      ปฏิเสธ
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          {!locks.length && !requests.length ? (
            <p className="rounded-2xl border border-dashed border-slate-300 p-5 text-sm font-bold text-slate-500">
              ยังไม่มีงวดที่ล็อกหรือคำขอปลดล็อก
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function getPredictedNextClassroom(currentName: string, currentYear: string | null) {
  const cleanName = (currentName || "").trim();
  const baseYear = parseInt(currentYear || "2568", 10) || 2568;
  const nextYear = String(baseYear + 1);

  // Match: ป.1/1, ป.1, ม.1/2, อ.2/1, อนุบาล 1/1, ประถม 5/2, มัธยม 3/1
  const match = cleanName.match(/^(อ\.|อนุบาล|ป\.|ประถม|ม\.|มัธยม)\s*([0-9]+)(\/.*)?$/i);
  if (match) {
    const prefix = match[1];
    const gradeNum = parseInt(match[2], 10);
    const slashSection = match[3] || "";

    // Kindergarten 3 -> Prathom 1
    if (prefix.startsWith("อ") && gradeNum === 3) {
      return {
        gradeLabel: "ป.1",
        isGraduating: false,
        nextYear,
        suggestedName: `ป.1${slashSection}`,
      };
    }

    // Graduating grades: Prathom 6, Mathayom 3, Mathayom 6
    if (
      (prefix.startsWith("ป") && gradeNum === 6) ||
      (prefix.startsWith("ม") && (gradeNum === 3 || gradeNum === 6))
    ) {
      return {
        gradeLabel: "จบการศึกษา",
        isGraduating: true,
        nextYear,
        suggestedName: `จบการศึกษา (${cleanName} รุ่นปี ${baseYear})`,
      };
    }

    const nextGrade = gradeNum + 1;
    return {
      gradeLabel: `${prefix}${nextGrade}`,
      isGraduating: false,
      nextYear,
      suggestedName: `${prefix}${nextGrade}${slashSection}`,
    };
  }

  return {
    gradeLabel: cleanName,
    isGraduating: false,
    nextYear,
    suggestedName: `${cleanName} (ปี ${nextYear})`,
  };
}

function RolloverPanel({
  busy,
  classroomId,
  classrooms,
  closures,
  form,
  onAction,
  onFastTrack,
  onForm,
  onNavigateArchive,
  onPrepare,
  onQuickCreateClassroom,
  onSelectClassroom,
  studentCount,
  students,
  transitions,
  onTransition,
  session,
}: {
  busy: boolean;
  classroomId: string;
  classrooms: Classroom[];
  closures: YearClosure[];
  form: { targetClassroomId: string; targetYear: string; note: string };
  onAction: (
    closure: YearClosure,
    action: "approve" | "execute" | "undo",
  ) => void;
  onFastTrack: (
    targetClassroomId: string,
    targetYear: string,
    studentOverrides: Map<string, YearTransition["transition_type"]>,
    note?: string,
  ) => void;
  onForm: (value: typeof form) => void;
  onNavigateArchive?: () => void;
  onPrepare: (event: FormEvent) => void;
  onQuickCreateClassroom: (name: string, academicYear: string) => void;
  onSelectClassroom: (id: string) => void;
  studentCount: number;
  students: Student[];
  transitions: YearTransition[];
  onTransition: (transition: YearTransition, nextType: YearTransition["transition_type"]) => void;
  session: AppSessionContext;
}) {
  const currentClassroom = classrooms.find((c) => c.id === classroomId);
  const roomStudents = students.filter((s) => s.classroom_id === classroomId);
  const predicted = useMemo(
    () => getPredictedNextClassroom(currentClassroom?.name || "", currentClassroom?.academic_year || "2568"),
    [currentClassroom],
  );

  // Check if predicted classroom already exists in the system
  const matchingExistingRoom = useMemo(() => {
    return classrooms.find(
      (r) =>
        r.id !== classroomId &&
        r.status === "active" &&
        r.name.trim().toLowerCase() === predicted.suggestedName.trim().toLowerCase() &&
        r.academic_year === predicted.nextYear,
    );
  }, [classroomId, classrooms, predicted]);

  // Auto-fill target classroom if matching room exists and not set yet
  useEffect(() => {
    if (matchingExistingRoom && (!form.targetClassroomId || form.targetClassroomId !== matchingExistingRoom.id)) {
      onForm({
        ...form,
        targetClassroomId: matchingExistingRoom.id,
        targetYear: predicted.nextYear,
      });
    } else if (!form.targetYear) {
      onForm({
        ...form,
        targetYear: predicted.nextYear,
      });
    }
  }, [matchingExistingRoom, predicted.nextYear]);

  // Student overrides map: student_id -> transition_type
  const [studentOverrides, setStudentOverrides] = useState<Record<string, YearTransition["transition_type"]>>({});
  const [studentSearch, setStudentSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | YearTransition["transition_type"]>("all");
  const [academicPromotionsLoaded, setAcademicPromotionsLoaded] = useState(false);
  const [promotionsSummary, setPromotionsSummary] = useState<{ promoted: number; retained: number; graduated: number } | null>(null);

  // โหลดผลการตัดสินเลื่อนชั้นจากระบบงานวิชาการ (student_promotions) อัตโนมัติ
  useEffect(() => {
    const currentWorkspaceId = session.workspace?.id;
    if (!classroomId || !currentWorkspaceId || !supabase) return;

    let isMounted = true;
    async function loadAcademicDecisions() {
      const client = supabase;
      if (!client) return;
      try {
        const { data: promData } = await client
          .from("student_promotions")
          .select("student_id, decision, to_grade_level")
          .eq("classroom_id", classroomId)
          .eq("workspace_id", currentWorkspaceId);

        if (!isMounted) return;

        if (promData && promData.length > 0) {
          const autoMap: Record<string, YearTransition["transition_type"]> = {};
          let pCount = 0;
          let rCount = 0;
          let gCount = 0;

          promData.forEach((p: any) => {
            if (p.decision === "graduated") {
              autoMap[p.student_id] = "graduated";
              gCount++;
            } else if (p.decision === "retained" || p.decision === "pending_remedial") {
              autoMap[p.student_id] = "retained";
              rCount++;
            } else {
              autoMap[p.student_id] = "promoted";
              pCount++;
            }
          });

          setStudentOverrides(autoMap);
          setAcademicPromotionsLoaded(true);
          setPromotionsSummary({ promoted: pCount, retained: rCount, graduated: gCount });
        } else {
          setAcademicPromotionsLoaded(false);
          setPromotionsSummary(null);
        }
      } catch (err) {
        console.warn("Failed to load academic promotions:", err);
      }
    }

    loadAcademicDecisions();
    return () => {
      isMounted = false;
    };
  }, [classroomId, session.workspace?.id]);

  const defaultType: YearTransition["transition_type"] = predicted.isGraduating ? "graduated" : "promoted";

  const getStudentStatus = (studentId: string): YearTransition["transition_type"] => {
    return studentOverrides[studentId] || defaultType;
  };

  const handleSetStudentStatus = (studentId: string, type: YearTransition["transition_type"]) => {
    setStudentOverrides((prev) => ({
      ...prev,
      [studentId]: type,
    }));
  };

  const handleSetAllStudents = (type: YearTransition["transition_type"]) => {
    const next: Record<string, YearTransition["transition_type"]> = {};
    roomStudents.forEach((s) => {
      next[s.id] = type;
    });
    setStudentOverrides(next);
  };

  // Counts
  const promotedCount = roomStudents.filter((s) => getStudentStatus(s.id) === "promoted").length;
  const retainedCount = roomStudents.filter((s) => getStudentStatus(s.id) === "retained").length;
  const graduatedCount = roomStudents.filter((s) => getStudentStatus(s.id) === "graduated").length;
  const transferredCount = roomStudents.filter((s) => getStudentStatus(s.id) === "transferred").length;

  const filteredStudents = roomStudents.filter((s) => {
    const matchesSearch =
      !studentSearch ||
      (s.student_code && s.student_code.includes(studentSearch)) ||
      `${s.first_name} ${s.last_name}`.toLowerCase().includes(studentSearch.toLowerCase());
    const matchesStatus = statusFilter === "all" || getStudentStatus(s.id) === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const handleExecuteFastTrack = () => {
    if (!form.targetClassroomId && !predicted.isGraduating) {
      alert("กรุณาเลือกหรือสร้างห้องปลายทางก่อนดำเนินการ");
      return;
    }

    const overridesMap = new Map<string, YearTransition["transition_type"]>();
    Object.entries(studentOverrides).forEach(([sid, type]) => {
      overridesMap.set(sid, type);
    });

    onFastTrack(form.targetClassroomId, form.targetYear || predicted.nextYear, overridesMap, form.note);
  };

  // Active closure for this specific room
  const activeRoomClosure = closures.find(
    (c) => c.source_classroom_id === classroomId && (c.status === "pending_approval" || c.status === "approved"),
  );

  return (
    <section className="mt-5 space-y-6">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-[#DCE3D7] bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#1C342B] text-white shadow-sm">
              <GraduationCap size={24} aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-[#1C342B] dark:text-white sm:text-2xl">
                  ระบบเลื่อนชั้นเรียนข้ามปีการศึกษา (Promotion Wizard)
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE3D7] bg-[#E9F0EA] px-2.5 py-0.5 text-xs font-black text-[#2F7D5B] dark:text-emerald-300">
                  <ShieldCheck size={12} aria-hidden="true" />
                  สำรอง Snapshot อัตโนมัติ
                </span>
              </div>
              <p className="mt-1 text-xs font-bold text-slate-500 dark:text-slate-400">
                ย้ายข้อมูลนักเรียน ปรับสถานะรายคน พร้อมระบบความปลอดภัยย้อนกลับ (Undo) ได้ภายใน 7 วัน
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateArchive && (
              <button
                type="button"
                onClick={onNavigateArchive}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-black text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <Archive size={15} />
                <span>คลังย้อนหลัง (Snapshots)</span>
              </button>
            )}
          </div>
        </div>

        {/* 3 Steps Overview Bar */}
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex items-center gap-2 rounded-xl bg-cyan-50/70 p-2.5 text-xs font-black text-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-200">
            <span className="grid h-6 w-6 place-items-center rounded-lg bg-cyan-600 text-white">1</span>
            <span>เลือกหรือสร้างห้องปีถัดไป</span>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-xs font-black text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            <span className="grid h-6 w-6 place-items-center rounded-lg bg-slate-400 text-white">2</span>
            <span>ตรวจรายชื่อ & ปรับคนซ้ำชั้น/ย้าย</span>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50/70 p-2.5 text-xs font-black text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
            <span className="grid h-6 w-6 place-items-center rounded-lg bg-emerald-600 text-white">3</span>
            <span>ยืนยันเลื่อนชั้นในคลิกเดียว</span>
          </div>
        </div>
      </div>

      {/* 🎓 Academic Decision Hand-off Banner */}
      {academicPromotionsLoaded && promotionsSummary && (
        <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-emerald-800/40 dark:bg-emerald-950/30">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white font-black">
              <CheckCircle2 size={20} />
            </span>
            <div>
              <p className="text-sm font-black text-emerald-950 dark:text-emerald-200">
                ดึงผลการตัดสินเลื่อนชั้นจากระบบงานวิชาการอัตโนมัติแล้ว
              </p>
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                พร้อมเลื่อนชั้น {promotionsSummary.promoted} คน · ซ้ำชั้น {promotionsSummary.retained} คน · จบการศึกษา {promotionsSummary.graduated} คน
              </p>
            </div>
          </div>
          <span className="inline-flex items-center rounded-xl bg-white px-3 py-1.5 text-xs font-black text-emerald-800 shadow-sm border border-emerald-100 dark:bg-emerald-900/60 dark:text-emerald-200 dark:border-emerald-800">
            ระบบจัดสรรสถานะตั้งต้นให้อัตโนมัติ
          </span>
        </div>
      )}

      {/* 🚀 Active Closure Alert (If previously prepared) */}
      {activeRoomClosure && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-500/30 dark:bg-amber-950/30">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-500 text-white font-black">
              !
            </span>
            <div>
              <p className="text-sm font-black text-amber-950 dark:text-amber-200">
                ห้องนี้มีคำขอปิดชั้นรออนุมัติอยู่: {activeRoomClosure.source_academic_year} → {activeRoomClosure.target_academic_year}
              </p>
              <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                นักเรียน {activeRoomClosure.summary?.total_students || 0} คน · สถานะ: {activeRoomClosure.status}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {activeRoomClosure.status === "pending_approval" && (
              <button
                type="button"
                onClick={() => void onAction(activeRoomClosure, "approve")}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-black text-white hover:bg-amber-700 shadow-sm"
              >
                อนุมัติ (Approve)
              </button>
            )}
            {activeRoomClosure.status === "approved" && (
              <button
                type="button"
                onClick={() => void onAction(activeRoomClosure, "execute")}
                className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-black text-white hover:bg-teal-700 shadow-sm"
              >
                ดำเนินการย้ายจริง (Execute)
              </button>
            )}
          </div>
        </div>
      )}

      {/* 🧩 Step 1: Mapping Control Card */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="flex items-center gap-2 text-xs font-black text-cyan-700 dark:text-cyan-400">
          <span>ขั้นตอนที่ 1</span>
          <span>·</span>
          <span>จับคู่ห้องเรียนต้นทางและปลายทาง</span>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_auto_1fr] lg:items-center">
          {/* Source Classroom */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-800/50">
            <span className="text-xs font-black uppercase text-slate-500 dark:text-slate-400">
              ห้องเรียนต้นทาง (ปีปัจจุบัน)
            </span>
            <div className="mt-2 flex items-center justify-between gap-2">
              <select
                className="nexus-field h-11 flex-1 px-3 text-sm font-black"
                value={classroomId}
                onChange={(e) => onSelectClassroom(e.target.value)}
              >
                {classrooms
                  .filter((r) => r.status === "active")
                  .map((r) => {
                    const count = students.filter((s) => s.classroom_id === r.id).length;
                    return (
                      <option key={r.id} value={r.id}>
                        {r.name} (ปี {r.academic_year || "-"}) · {count} คน
                      </option>
                    );
                  })}
              </select>
            </div>
            <p className="mt-2 text-xs font-bold text-slate-500 dark:text-slate-400">
              นักเรียนในห้องนี้: <strong className="text-slate-900 dark:text-white">{roomStudents.length} คน</strong>
            </p>
          </div>

          {/* Arrow */}
          <div className="hidden lg:grid h-10 w-10 place-items-center rounded-full bg-cyan-100 text-cyan-800 dark:bg-cyan-900/50 dark:text-cyan-200">
            <ArrowRight size={20} />
          </div>

          {/* Target Classroom */}
          <div className="rounded-2xl border border-cyan-200 bg-cyan-50/40 p-4 dark:border-cyan-800/60 dark:bg-cyan-950/20">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase text-cyan-800 dark:text-cyan-300">
                ห้องเรียนปลายทาง (ปีถัดไป)
              </span>
              <span className="text-[11px] font-bold text-slate-500">
                ปีการศึกษา: {form.targetYear || predicted.nextYear}
              </span>
            </div>

            <div className="mt-2">
              {predicted.isGraduating ? (
                <div className="flex h-11 items-center gap-2 rounded-xl border border-purple-300 bg-purple-50 px-3 text-xs font-black text-purple-900 dark:border-purple-800/60 dark:bg-purple-950/40 dark:text-purple-200">
                  <GraduationCap size={18} className="text-purple-600" />
                  <span>ระดับชั้นจบการศึกษา (ไม่ต้องเลือกห้องปลายทาง)</span>
                </div>
              ) : (
                <select
                  className="nexus-field h-11 w-full px-3 text-sm font-black"
                  value={form.targetClassroomId}
                  onChange={(e) => onForm({ ...form, targetClassroomId: e.target.value })}
                >
                  <option value="">-- เลือกห้องเรียนปลายทาง --</option>
                  {classrooms
                    .filter((r) => r.id !== classroomId && r.status === "active")
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} (ปี {r.academic_year})
                      </option>
                    ))}
                </select>
              )}
            </div>

            {/* Smart Auto Suggestion helper button */}
            {!predicted.isGraduating && !matchingExistingRoom && (
              <div className="mt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onQuickCreateClassroom(predicted.suggestedName, predicted.nextYear)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 p-2.5 text-xs font-black text-white shadow-sm transition-all hover:scale-[1.01] hover:shadow-md active:scale-95"
                >
                  <Sparkles size={15} aria-hidden="true" />
                  <span>สร้างห้อง "{predicted.suggestedName}" (ปี {predicted.nextYear}) อัตโนมัติ</span>
                </button>
              </div>
            )}

            {matchingExistingRoom && (
              <p className="mt-2 flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 size={13} />
                <span>ตรวจพบห้อง {matchingExistingRoom.name} ({matchingExistingRoom.academic_year}) และเลือกให้ทันทีแล้ว</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 👥 Step 2: Student Roster & Quick Adjustments */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-black text-cyan-700 dark:text-cyan-400">
              <span>ขั้นตอนที่ 2</span>
              <span>·</span>
              <span>ตรวจรายชื่อ & กำหนดสถานะรายคน (ค่าตั้งต้น: ทุกคนเลื่อนชั้น 100%)</span>
            </div>
            <h3 className="mt-1 text-lg font-black text-slate-900 dark:text-white">
              รายชื่อนักเรียนห้อง {currentClassroom?.name || "-"} ({roomStudents.length} คน)
            </h3>
          </div>

          {/* Quick Bulk Setting */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500">ปรับทั้งห้อง:</span>
            <button
              type="button"
              onClick={() => handleSetAllStudents("promoted")}
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-black text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              เลื่อนชั้นทุกคน
            </button>
            <button
              type="button"
              onClick={() => handleSetAllStudents("graduated")}
              className="rounded-lg border border-purple-200 bg-purple-50 px-2 py-1 text-[11px] font-black text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-300"
            >
              จบการศึกษาทุกคน
            </button>
          </div>
        </div>

        {/* Status Count Summary Pills */}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            className={`rounded-xl px-3 py-1.5 text-xs font-black transition-all ${
              statusFilter === "all"
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            ทั้งหมด ({roomStudents.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("promoted")}
            className={`flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black transition-all ${
              statusFilter === "promoted"
                ? "bg-emerald-600 text-white"
                : "border border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
            }`}
          >
            <Check size={13} />
            <span>เลื่อนชั้น ({promotedCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("retained")}
            className={`flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black transition-all ${
              statusFilter === "retained"
                ? "bg-amber-600 text-white"
                : "border border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
            }`}
          >
            <span>ซ้ำชั้น ({retainedCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("graduated")}
            className={`flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black transition-all ${
              statusFilter === "graduated"
                ? "bg-purple-600 text-white"
                : "border border-purple-300 bg-purple-50 text-purple-800 dark:border-purple-800 dark:bg-purple-950/30 dark:text-purple-300"
            }`}
          >
            <GraduationCap size={13} />
            <span>จบการศึกษา ({graduatedCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("transferred")}
            className={`flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black transition-all ${
              statusFilter === "transferred"
                ? "bg-sky-600 text-white"
                : "border border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-300"
            }`}
          >
            <span>ย้ายสถานศึกษา ({transferredCount})</span>
          </button>
        </div>

        {/* Search input */}
        <div className="relative mt-4">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#5A6F64]" aria-hidden="true" />
          <input
            type="text"
            placeholder="ค้นหาชื่อหรือเลขประจำตัวนักเรียน..."
            className="nexus-field h-10 w-full pl-9 pr-3 text-xs font-bold"
            value={studentSearch}
            onChange={(e) => setStudentSearch(e.target.value)}
          />
        </div>

        {/* Student Roster Table */}
        <div className="mt-3 max-h-80 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 scrollbar-thin">
          {filteredStudents.length > 0 ? (
            filteredStudents.map((student, idx) => {
              const status = getStudentStatus(student.id);

              return (
                <div
                  key={student.id}
                  className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-black text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {idx + 1}
                    </span>
                    <div>
                      <p className="text-sm font-black text-slate-900 dark:text-white">
                        {fullName(student)}
                      </p>
                      <p className="text-xs font-bold text-slate-400">
                        เลขประจำตัว: {student.student_code || "-"}
                      </p>
                    </div>
                  </div>

                  {/* Interactive Status Segmented Button */}
                  <div className="flex flex-wrap items-center gap-1 self-start sm:self-center">
                      <button
                        type="button"
                        onClick={() => handleSetStudentStatus(student.id, "promoted")}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-black transition-all ${
                          status === "promoted"
                            ? "bg-emerald-600 text-white shadow-sm"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        <Check size={12} aria-hidden="true" />
                        เลื่อนชั้น
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetStudentStatus(student.id, "retained")}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-black transition-all ${
                          status === "retained"
                            ? "bg-amber-600 text-white shadow-sm"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        <RotateCcw size={12} aria-hidden="true" />
                        ซ้ำชั้น
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetStudentStatus(student.id, "graduated")}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-black transition-all ${
                          status === "graduated"
                            ? "bg-purple-600 text-white shadow-sm"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        <GraduationCap size={12} aria-hidden="true" />
                        จบการศึกษา
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetStudentStatus(student.id, "transferred")}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-black transition-all ${
                          status === "transferred"
                            ? "bg-sky-600 text-white shadow-sm"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        <ArrowRight size={12} aria-hidden="true" />
                        ย้าย รร.
                      </button>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center text-sm font-bold text-slate-500">
              {roomStudents.length === 0 ? "ไม่มีนักเรียนในห้องนี้" : "ไม่พบนักเรียนตามเงื่อนไขที่ค้นหา"}
            </div>
          )}
        </div>
      </div>

      {/* 🚀 Step 3: Action Execution Card */}
      <div className="rounded-3xl border border-slate-200/80 bg-gradient-to-r from-cyan-500/10 via-indigo-500/10 to-teal-500/10 p-5 shadow-sm sm:p-6 dark:border-cyan-500/20">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-black text-cyan-800 dark:text-cyan-300">
              <span>ขั้นตอนที่ 3</span>
              <span>·</span>
              <span>ยืนยันและดำเนินการ</span>
            </div>
            <h3 className="mt-1 text-base sm:text-lg font-black text-slate-950 dark:text-white">
              พร้อมเลื่อนชั้น: ย้ายนักเรียน {promotedCount} คน
              {retainedCount > 0 ? `, ซ้ำชั้น ${retainedCount} คน` : ""}
              {graduatedCount > 0 ? `, จบการศึกษา ${graduatedCount} คน` : ""}
            </h3>
            <p className="mt-0.5 text-xs font-bold text-slate-600 dark:text-slate-400">
              ระบบจะบันทึก Snapshot ประวัติการเรียนทั้งหมดไว้ในคลังย้อนหลังอัตโนมัติ และย้ายนักเรียนเข้าห้องใหม่ทันที
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2.5">
              <button
                type="button"
                disabled={busy || (!form.targetClassroomId && !predicted.isGraduating) || roomStudents.length === 0}
                onClick={handleExecuteFastTrack}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-[#1C342B] px-6 py-3.5 text-sm font-black text-white shadow-sm transition-all hover:bg-[#2F7D5B] hover:scale-[1.02] active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none"
              >
                <Sparkles size={17} aria-hidden="true" />
                <span>ยืนยันเลื่อนชั้นทันที (1-Click Promote)</span>
              </button>
          </div>
        </div>
      </div>

      {/* 📜 Past Closures History & Safe Undo */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-black text-slate-950 dark:text-white flex items-center gap-2">
              <RotateCcw size={17} className="text-cyan-600" />
              <span>ประวัติการเลื่อนชั้น & ระบบกู้คืน (Undo)</span>
            </h3>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
              สามารถสั่งย้อนกลับ (Undo) เพื่อดึงนักเรียนกลับสู่ห้องเดิมได้ภายใน 7 วัน
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-3">
          {closures.map((closure) => {
            const sourceRoom = classrooms.find((c) => c.id === closure.source_classroom_id);
            const targetRoom = classrooms.find((c) => c.id === closure.target_classroom_id);

            return (
              <article
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700 dark:bg-slate-800/40"
                key={closure.id}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-black text-slate-900 dark:text-white">
                      {sourceRoom ? sourceRoom.name : "ห้องเดิม"} ({closure.source_academic_year}) ➔{" "}
                      {targetRoom ? targetRoom.name : "ห้องปลายทาง"} ({closure.target_academic_year})
                    </p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                        closure.status === "executed"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300"
                      }`}
                    >
                      {closure.status === "executed" ? "✓ ย้ายแล้ว" : closure.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-bold text-slate-500 dark:text-slate-400">
                    นักเรียนทั้งหมด {closure.summary?.total_students || 0} คน
                    {closure.summary?.promoted ? ` · เลื่อนชั้น ${closure.summary.promoted} คน` : ""}
                    {closure.summary?.retained ? ` · ซ้ำชั้น ${closure.summary.retained} คน` : ""}
                    {closure.summary?.graduated ? ` · จบการศึกษา ${closure.summary.graduated} คน` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {closure.status === "executed" && (
                    <button
                      type="button"
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-black text-white hover:bg-rose-700 shadow-sm transition-all"
                      onClick={() => void onAction(closure, "undo")}
                    >
                      <RotateCcw size={13} />
                      <span>ย้อนกลับ (Undo)</span>
                    </button>
                  )}
                  {closure.status === "pending_approval" && (
                    <button
                      type="button"
                      disabled={busy}
                      className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-black text-white"
                      onClick={() => void onAction(closure, "approve")}
                    >
                      Approve
                    </button>
                  )}
                  {closure.status === "approved" && (
                    <button
                      type="button"
                      disabled={busy}
                      className="rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-black text-white"
                      onClick={() => void onAction(closure, "execute")}
                    >
                      Execute
                    </button>
                  )}
                </div>
              </article>
            );
          })}

          {closures.length === 0 && (
            <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm font-bold text-slate-500 dark:border-slate-700">
              ยังไม่มีประวัติการเลื่อนชั้นในระบบ
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
function ArchivePanel({
  onExport,
  snapshots,
}: {
  onExport: (snapshot: YearSnapshot) => void;
  snapshots: YearSnapshot[];
}) {
  return (
    <section className="nexus-card mt-5 p-5">
      <div className="flex items-center gap-3">
        <Archive className="text-cyan-600" />
        <div>
          <h2 className="text-2xl font-black text-slate-950">
            คลังข้อมูลปีการศึกษา
          </h2>
          <p className="text-sm font-bold text-slate-500">
            Snapshot แบบอ่านอย่างเดียว เก็บสถานะก่อนปิดชั้นและพร้อมส่งออกตรวจสอบ
          </p>
        </div>
      </div>
      <div className="mt-5 grid gap-3">
        {snapshots.map((snapshot) => (
          <article
            className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
            key={snapshot.id}
          >
            <div>
              <p className="font-black text-slate-950">
                {snapshot.classroom_name} · ปี {snapshot.academic_year}
              </p>
              <p className="mt-1 text-xs font-bold text-slate-500">
                นักเรียน {snapshot.record_counts?.students || 0} คน ·{" "}
                {new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(snapshot.created_at))}
              </p>
            </div>
            <button
              className="dark-action inline-flex h-10 items-center gap-2 rounded-xl px-3 text-xs font-black"
              onClick={() => onExport(snapshot)}
            >
              <Download size={15} />
              ส่งออก Snapshot
            </button>
          </article>
        ))}
        {!snapshots.length ? (
          <p className="rounded-2xl border border-dashed border-slate-300 p-5 text-sm font-bold text-slate-500">
            Snapshot แรกจะถูกสร้างอัตโนมัติก่อน Execute การปิดชั้น
          </p>
        ) : null}
      </div>
    </section>
  );
}
function ParentQrPanel({
  busy,
  form,
  invitations,
  onCreate,
  onForm,
  onRevoke,
  qrDataUrl,
  students,
}: {
  busy: boolean;
  form: { days: string; email: string; studentId: string };
  invitations: PortalInvite[];
  onCreate: (event: FormEvent) => void;
  onForm: (value: typeof form) => void;
  onRevoke: (invite: PortalInvite) => void;
  qrDataUrl: string | null;
  students: Student[];
}) {
  return (
    <section className="mt-5 grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
      <form className="nexus-card p-5" onSubmit={onCreate}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black text-slate-950">
            สร้าง QR คำเชิญผู้ปกครอง
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-black text-[#2F7D5B] ring-1 ring-emerald-200">
            <Star size={11} aria-hidden="true" /> เฉพาะนักเรียนในที่ปรึกษา
          </span>
        </div>
        <p className="mt-2 text-sm font-bold leading-6 text-slate-500">
          QR ไม่บรรจุเลขบัตรประชาชน
          ผู้ปกครองต้องเข้าสู่ระบบด้วยอีเมลที่ตรงกับคำเชิญ
        </p>
        <div className="mt-4 grid gap-3">
          <label className="grid gap-2 text-sm font-black text-slate-700">
            นักเรียนในที่ปรึกษา ({students.length} คน)
            <select
              className="nexus-field h-11 px-3"
              onChange={(e) => onForm({ ...form, studentId: e.target.value })}
              value={form.studentId}
            >
              <option value="">เลือกนักเรียนในที่ปรึกษา</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.student_code} · {fullName(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-black text-slate-700">
            อีเมลผู้ปกครอง
            <input
              className="nexus-field h-11 px-3"
              onChange={(e) => onForm({ ...form, email: e.target.value })}
              type="email"
              value={form.email}
            />
          </label>
          <label className="grid gap-2 text-sm font-black text-slate-700">
            หมดอายุใน
            <select
              className="nexus-field h-11 px-3"
              onChange={(e) => onForm({ ...form, days: e.target.value })}
              value={form.days}
            >
              <option value="1">1 วัน</option>
              <option value="7">7 วัน</option>
              <option value="14">14 วัน</option>
              <option value="30">30 วัน</option>
            </select>
          </label>
          <button
            className="blue-action h-11 rounded-2xl px-4 text-sm font-black disabled:opacity-50"
            disabled={busy || !form.studentId || !form.email}
          >
            สร้างคำเชิญและ QR
          </button>
        </div>
        {qrDataUrl ? (
          <div className="mt-5 rounded-2xl bg-white p-4 text-center ring-1 ring-slate-200">
            <img
              alt="QR คำเชิญผู้ปกครอง"
              className="mx-auto h-56 w-56"
              src={qrDataUrl}
            />
            <p className="mt-2 text-xs font-black text-teal-700">
              QR พร้อมใช้งานและเพิกถอนได้
            </p>
          </div>
        ) : null}
      </form>
      <div className="nexus-card p-5">
        <h2 className="text-xl font-black text-slate-950">คำเชิญล่าสุด</h2>
        <div className="mt-4 grid gap-3">
          {invitations.map((invite) => (
            <article
              className="flex flex-col gap-3 rounded-2xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between"
              key={invite.id}
            >
              <div>
                <p className="font-black text-slate-950">
                  {invite.invite_email}
                </p>
                <p className="mt-1 text-xs font-bold text-slate-500">
                  {fullName(students.find((s) => s.id === invite.student_id))} ·{" "}
                  {invite.status} · หมดอายุ{" "}
                  {invite.expires_at
                    ? new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
                        dateStyle: "medium",
                      }).format(new Date(invite.expires_at))
                    : "ไม่กำหนด"}
                </p>
              </div>
              {invite.status === "invited" ? (
                <button
                  className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-black text-white"
                  onClick={() => void onRevoke(invite)}
                >
                  เพิกถอน
                </button>
              ) : null}
            </article>
          ))}
          {!invitations.length ? (
            <p className="rounded-2xl border border-dashed border-slate-300 p-5 text-sm font-bold text-slate-500">
              ยังไม่มีคำเชิญผู้ปกครอง
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
