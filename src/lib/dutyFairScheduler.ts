import type { DutyAssignment, DutyTask, Student } from "../types/duty";

export interface DutyWeightOption {
  value: 1 | 2 | 3 | 4 | 5;
  label: string;
  hint: string;
  badgeClass: string;
}

export const DUTY_WEIGHT_OPTIONS: ReadonlyArray<DutyWeightOption> = [
  {
    value: 1,
    label: "เบา",
    hint: "ลบกระดาน, ปิดไฟ-พัดลม",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  {
    value: 2,
    label: "ปานกลาง",
    hint: "กวาดพื้น, ทิ้งขยะ, จัดโต๊ะ",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-800",
  },
  {
    value: 3,
    label: "หนัก",
    hint: "ถูพื้น, ล้างห้องน้ำ",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  {
    value: 4,
    label: "หนักมาก",
    hint: "ทำความสะอาดพื้นที่ใหญ่",
    badgeClass: "border-orange-200 bg-orange-50 text-orange-800",
  },
  {
    value: 5,
    label: "หนักพิเศษ",
    hint: "เว้นรอบห่างที่สุด",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
  },
];

export function clampDutyWeight(weight: unknown): number {
  const num = Number(weight);
  if (!Number.isFinite(num)) return 1;
  return Math.max(1, Math.min(5, Math.round(num)));
}

export function getDutyWeightMeta(weight: number): DutyWeightOption {
  const clamped = clampDutyWeight(weight);
  return DUTY_WEIGHT_OPTIONS.find((item) => item.value === clamped) || DUTY_WEIGHT_OPTIONS[0];
}

export function suggestDefaultTaskWeight(taskName: string): number {
  const normalized = taskName.trim();
  if (normalized.includes("ห้องน้ำ") || normalized.includes("ถูพื้น")) return 3;
  if (normalized.includes("กวาด") || normalized.includes("จัดโต๊ะ") || normalized.includes("ขยะ")) return 2;
  return 1;
}

export function getEffectiveTaskWeight(
  task: (Pick<DutyTask, "id" | "name"> & { workload_weight?: number | null }) | undefined | null,
  weightOverrides?: Record<string, number>,
): number {
  if (!task) return 1;
  if (weightOverrides && Object.prototype.hasOwnProperty.call(weightOverrides, task.id)) {
    return clampDutyWeight(weightOverrides[task.id]);
  }
  if (typeof task.workload_weight === "number" && Number.isFinite(task.workload_weight)) {
    return clampDutyWeight(task.workload_weight);
  }
  return 1;
}

export function getTaskWeightStorageKey(workspaceId: string): string {
  return `classcare:duty-task-weights:${workspaceId}`;
}

export function loadTaskWeightOverrides(workspaceId: string): Record<string, number> {
  if (typeof window === "undefined" || !workspaceId) return {};
  try {
    const raw = window.localStorage.getItem(getTaskWeightStorageKey(workspaceId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const result: Record<string, number> = {};
    Object.entries(parsed).forEach(([taskId, value]) => {
      if (typeof value === "number" && Number.isFinite(value)) {
        result[taskId] = clampDutyWeight(value);
      }
    });
    return result;
  } catch {
    return {};
  }
}

export function saveTaskWeightOverride(workspaceId: string, taskId: string, weight: number): void {
  if (typeof window === "undefined" || !workspaceId || !taskId) return;
  try {
    const current = loadTaskWeightOverrides(workspaceId);
    current[taskId] = clampDutyWeight(weight);
    window.localStorage.setItem(getTaskWeightStorageKey(workspaceId), JSON.stringify(current));
  } catch {
    /* Keep in memory for active session. */
  }
}

export function getExcludedStudentsStorageKey(workspaceId: string, classroomId: string): string {
  return `classcare:duty-excluded-students:${workspaceId}:${classroomId}`;
}

export function loadExcludedStudentIds(workspaceId: string, classroomId: string): Set<string> {
  if (typeof window === "undefined" || !workspaceId || !classroomId) return new Set();
  try {
    const raw = window.localStorage.getItem(getExcludedStudentsStorageKey(workspaceId, classroomId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set();
  }
}

export function saveExcludedStudentIds(
  workspaceId: string,
  classroomId: string,
  excludedIds: Iterable<string>,
): void {
  if (typeof window === "undefined" || !workspaceId || !classroomId) return;
  try {
    window.localStorage.setItem(
      getExcludedStudentsStorageKey(workspaceId, classroomId),
      JSON.stringify(Array.from(excludedIds)),
    );
  } catch {
    /* Ignore storage quota errors. */
  }
}

export interface PlannedDutySlot {
  duty_date: string;
  duty_task_id: string;
  student_id: string;
  slot_number: number;
}

export interface StudentDutyBalanceStat {
  count: number;
  weight: number;
  heavyCount: number;
}

export interface WeightedFairPlanResult {
  planned: PlannedDutySlot[];
  schoolDays: number;
  stats: {
    minCount: number;
    maxCount: number;
    minWeight: number;
    maxWeight: number;
    minHeavyCount: number;
    maxHeavyCount: number;
    avgCount: number;
    avgWeight: number;
    totalSlots: number;
    perStudent: Map<string, StudentDutyBalanceStat>;
  };
}

function addDaysUtc(dateStr: string, offsetDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offsetDays));
  return dt.toISOString().slice(0, 10);
}

function getIsoWeekdayUtc(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.getUTCDay() || 7;
}

function diffDaysUtc(laterDate: string, earlierDate: string): number {
  const [ly, lm, ld] = laterDate.split("-").map(Number);
  const [ey, em, ed] = earlierDate.split("-").map(Number);
  const lMs = Date.UTC(ly, (lm || 1) - 1, ld || 1);
  const eMs = Date.UTC(ey, (em || 1) - 1, ed || 1);
  return Math.round((lMs - eMs) / 86_400_000);
}

export function computeWeightedFairDutyPlan({
  startDate,
  endDate,
  students,
  tasks,
  preservedAssignments = [],
  priorAssignments = [],
  holidayDates = new Set<string>(),
  weightOverrides,
  deterministicSeed = 1,
}: {
  startDate: string;
  endDate: string;
  students: Student[];
  tasks: Array<DutyTask & { effectiveWeight?: number }>;
  preservedAssignments?: Array<
    Pick<DutyAssignment, "duty_date" | "duty_task_id" | "student_id" | "status"> & {
      slot_number?: number;
    }
  >;
  priorAssignments?: Array<Pick<DutyAssignment, "duty_date" | "duty_task_id" | "student_id" | "status">>;
  holidayDates?: Set<string>;
  weightOverrides?: Record<string, number>;
  deterministicSeed?: number;
}): WeightedFairPlanResult {
  const emptyStats = {
    minCount: 0,
    maxCount: 0,
    minWeight: 0,
    maxWeight: 0,
    minHeavyCount: 0,
    maxHeavyCount: 0,
    avgCount: 0,
    avgWeight: 0,
    totalSlots: 0,
    perStudent: new Map<string, StudentDutyBalanceStat>(),
  };

  if (!startDate || !endDate || endDate < startDate || students.length === 0) {
    return { planned: [], schoolDays: 0, stats: emptyStats };
  }

  const autoTasks = tasks
    .filter((task) => task.is_active && task.rotation_strategy !== "manual")
    .map((task) => ({
      ...task,
      effectiveWeight:
        typeof task.effectiveWeight === "number"
          ? clampDutyWeight(task.effectiveWeight)
          : getEffectiveTaskWeight(task, weightOverrides),
    }))
    // LPT: Assign heaviest duties first so light slots fill remaining parity gaps
    .sort(
      (a, b) =>
        b.effectiveWeight - a.effectiveWeight ||
        a.sort_order - b.sort_order ||
        a.name.localeCompare(b.name, "th"),
    );

  if (autoTasks.length === 0) {
    return { planned: [], schoolDays: 0, stats: emptyStats };
  }

  const totalWeightedWeeklySlots = autoTasks.reduce(
    (acc, task) =>
      acc +
      task.effectiveWeight *
        Math.max(1, task.slots_per_day || 1) *
        Math.max(1, task.active_weekdays.length || 5),
    0,
  );
  const totalWeeklySlots = autoTasks.reduce(
    (acc, task) =>
      acc +
      Math.max(1, task.slots_per_day || 1) *
        Math.max(1, task.active_weekdays.length || 5),
    0,
  );
  const avgTaskWeight =
    totalWeeklySlots > 0 ? totalWeightedWeeklySlots / totalWeeklySlots : 1;

  const taskWeightById = new Map<string, number>();
  tasks.forEach((t) => {
    taskWeightById.set(t.id, getEffectiveTaskWeight(t, weightOverrides));
  });
  autoTasks.forEach((t) => {
    taskWeightById.set(t.id, t.effectiveWeight);
  });

  // Track cumulative counters inside [startDate, endDate]
  const rangeCount = new Map<string, number>();
  const rangeWeight = new Map<string, number>();
  const rangeHeavyCount = new Map<string, number>();
  const rangeTaskCount = new Map<string, number>(); // key `${studentId}:${taskId}`
  const priorWeight = new Map<string, number>();
  const lastAssignedDate = new Map<string, string>();
  const lastTaskDate = new Map<string, string>(); // key `${studentId}:${taskId}`
  const tieBreaker = new Map<string, number>();

  students.forEach((student, idx) => {
    rangeCount.set(student.id, 0);
    rangeWeight.set(student.id, 0);
    rangeHeavyCount.set(student.id, 0);
    priorWeight.set(student.id, 0);
    // Spread tie-breaker deterministically based on seed + student index
    tieBreaker.set(student.id, ((idx * 2654435761 + deterministicSeed * 1013904223) >>> 0) % 9973);
  });

  // Seed prior 30-day gentle tie-breaker history
  priorAssignments.forEach((item) => {
    if (item.duty_date >= startDate || item.status === "excused") return;
    if (!priorWeight.has(item.student_id)) return;
    const w = taskWeightById.get(item.duty_task_id) ?? 1;
    priorWeight.set(item.student_id, (priorWeight.get(item.student_id) || 0) + w);
    const prevDate = lastAssignedDate.get(item.student_id);
    if (!prevDate || item.duty_date > prevDate) {
      lastAssignedDate.set(item.student_id, item.duty_date);
    }
    const taskKey = `${item.student_id}:${item.duty_task_id}`;
    const prevTaskDate = lastTaskDate.get(taskKey);
    if (!prevTaskDate || item.duty_date > prevTaskDate) {
      lastTaskDate.set(taskKey, item.duty_date);
    }
  });

  // Track occupied dates/slots from preserved (checked) rows inside [startDate, endDate]
  const occupiedDateStudents = new Map<string, Set<string>>(); // date -> Set<studentId>
  const occupiedTaskDateSlots = new Map<string, Set<number>>(); // `${taskId}:${date}` -> Set<slotNumber>
  const fixedWeekSlotHistory = new Map<string, string>(); // `${taskId}:${date}:${slot}` -> studentId

  preservedAssignments.forEach((item) => {
    if (item.duty_date < startDate || item.duty_date > endDate) return;
    if (!occupiedDateStudents.has(item.duty_date)) {
      occupiedDateStudents.set(item.duty_date, new Set());
    }
    occupiedDateStudents.get(item.duty_date)!.add(item.student_id);

    const slotKey = `${item.duty_task_id}:${item.duty_date}`;
    if (!occupiedTaskDateSlots.has(slotKey)) {
      occupiedTaskDateSlots.set(slotKey, new Set());
    }
    const existingSet = occupiedTaskDateSlots.get(slotKey)!;
    const slotNum =
      typeof item.slot_number === "number" && item.slot_number >= 1
        ? item.slot_number
        : existingSet.size + 1;
    existingSet.add(slotNum);
    fixedWeekSlotHistory.set(`${item.duty_task_id}:${item.duty_date}:${slotNum}`, item.student_id);

    if (item.status !== "excused" && rangeCount.has(item.student_id)) {
      const w = taskWeightById.get(item.duty_task_id) ?? 1;
      rangeCount.set(item.student_id, (rangeCount.get(item.student_id) || 0) + 1);
      rangeWeight.set(item.student_id, (rangeWeight.get(item.student_id) || 0) + w);
      if (w >= 3) {
        rangeHeavyCount.set(item.student_id, (rangeHeavyCount.get(item.student_id) || 0) + 1);
      }
      const stKey = `${item.student_id}:${item.duty_task_id}`;
      rangeTaskCount.set(stKey, (rangeTaskCount.get(stKey) || 0) + 1);
    }
  });

  const planned: PlannedDutySlot[] = [];
  let schoolDays = 0;
  let currentDate = startDate;
  const studentIdSet = new Set(students.map((s) => s.id));

  while (currentDate <= endDate) {
    if (!holidayDates.has(currentDate)) {
      const weekday = getIsoWeekdayUtc(currentDate);
      const dayTasks = autoTasks.filter((t) => t.active_weekdays.includes(weekday));

      if (dayTasks.length > 0) {
        schoolDays += 1;
        if (!occupiedDateStudents.has(currentDate)) {
          occupiedDateStudents.set(currentDate, new Set());
        }
        const dayAssignedSet = occupiedDateStudents.get(currentDate)!;

        for (const task of dayTasks) {
          const slotKey = `${task.id}:${currentDate}`;
          const takenSlots = occupiedTaskDateSlots.get(slotKey) || new Set<number>();
          const slotsNeeded = Math.max(1, task.slots_per_day || 1);

          for (let slotNo = 1; slotNo <= slotsNeeded; slotNo++) {
            if (takenSlots.has(slotNo)) continue;

            let pickedId: string | null = null;

            // Fixed weekly rotation: keep same student from 7 days prior if eligible and free today
            if (task.rotation_strategy === "fixed") {
              const prevWeekDate = addDaysUtc(currentDate, -7);
              const prevStudentId = fixedWeekSlotHistory.get(`${task.id}:${prevWeekDate}:${slotNo}`);
              if (prevStudentId && studentIdSet.has(prevStudentId) && !dayAssignedSet.has(prevStudentId)) {
                pickedId = prevStudentId;
              }
            }

            if (!pickedId) {
              // Available students today first; if fewer students than daily slots, fall back to least-loaded student
              const freeCandidates = students.filter((s) => !dayAssignedSet.has(s.id));
              const pool = freeCandidates.length > 0 ? freeCandidates : students;
              const isHeavy = task.effectiveWeight >= 3;

              let bestStudentId: string | null = null;
              let bestTuple: number[] | null = null;

              for (const candidate of pool) {
                const sid = candidate.id;
                const taskDateKey = `${sid}:${task.id}`;
                const lastTask = lastTaskDate.get(taskDateKey);
                const lastAny = lastAssignedDate.get(sid);

                let cooldown = 0;
                if (lastTask) {
                  const daysSinceTask = diffDaysUtc(currentDate, lastTask);
                  if (daysSinceTask >= 1 && daysSinceTask <= (isHeavy ? 4 : 2)) {
                    cooldown = 3;
                  }
                }
                if (cooldown === 0 && lastAny) {
                  const daysSinceAny = diffDaysUtc(currentDate, lastAny);
                  if (daysSinceAny === 1) {
                    cooldown = 1;
                  }
                }

                // Rank lexicographically:
                // 1) Keep total duty count balanced wave-by-wave (guarantees maxCount - minCount <= 1)
                // 2) Guard heavy task (>= 3) against repeating within 2 days
                // 3) Rotate heavy tasks evenly across participating students
                // 4) Rotate each specific task evenly across participating students
                // 5) Pair heavy-task carriers with lighter tasks toward avgTaskWeight curve
                // 6) Avoid general consecutive-day / same-task cooldown
                // 7) Gentle prior 30-day tie-breaker + deterministic spread
                const currentCount = rangeCount.get(sid) || 0;
                const currentWeight = rangeWeight.get(sid) || 0;
                const heavyBackToBackGuard =
                  isHeavy && lastTask && diffDaysUtc(currentDate, lastTask) <= 2 ? 1 : 0;
                const projectedDeviation = Math.round(
                  Math.abs(currentWeight + task.effectiveWeight - (currentCount + 1) * avgTaskWeight) *
                    1000,
                );
                const candidateTuple = [
                  currentCount,
                  heavyBackToBackGuard,
                  isHeavy ? rangeHeavyCount.get(sid) || 0 : 0,
                  rangeTaskCount.get(taskDateKey) || 0,
                  projectedDeviation,
                  cooldown,
                  priorWeight.get(sid) || 0,
                  tieBreaker.get(sid) || 0,
                ];

                if (!bestTuple) {
                  bestTuple = candidateTuple;
                  bestStudentId = sid;
                } else {
                  for (let k = 0; k < candidateTuple.length; k++) {
                    if (candidateTuple[k] < bestTuple[k]) {
                      bestTuple = candidateTuple;
                      bestStudentId = sid;
                      break;
                    }
                    if (candidateTuple[k] > bestTuple[k]) {
                      break;
                    }
                  }
                }
              }

              pickedId = bestStudentId;
            }

            if (pickedId) {
              dayAssignedSet.add(pickedId);
              takenSlots.add(slotNo);
              occupiedTaskDateSlots.set(slotKey, takenSlots);
              fixedWeekSlotHistory.set(`${task.id}:${currentDate}:${slotNo}`, pickedId);

              rangeCount.set(pickedId, (rangeCount.get(pickedId) || 0) + 1);
              rangeWeight.set(pickedId, (rangeWeight.get(pickedId) || 0) + task.effectiveWeight);
              if (task.effectiveWeight >= 3) {
                rangeHeavyCount.set(pickedId, (rangeHeavyCount.get(pickedId) || 0) + 1);
              }
              const taskDateKey = `${pickedId}:${task.id}`;
              rangeTaskCount.set(taskDateKey, (rangeTaskCount.get(taskDateKey) || 0) + 1);
              lastAssignedDate.set(pickedId, currentDate);
              lastTaskDate.set(taskDateKey, currentDate);

              planned.push({
                duty_date: currentDate,
                duty_task_id: task.id,
                student_id: pickedId,
                slot_number: slotNo,
              });
            }
          }
        }
      }
    }
    currentDate = addDaysUtc(currentDate, 1);
  }

  const perStudent = new Map<string, StudentDutyBalanceStat>();
  let minCount = Infinity;
  let maxCount = 0;
  let minWeight = Infinity;
  let maxWeight = 0;
  let minHeavyCount = Infinity;
  let maxHeavyCount = 0;
  let sumCount = 0;
  let sumWeight = 0;

  students.forEach((s) => {
    const count = rangeCount.get(s.id) || 0;
    const weight = rangeWeight.get(s.id) || 0;
    const heavyCount = rangeHeavyCount.get(s.id) || 0;
    perStudent.set(s.id, { count, weight, heavyCount });
    if (count < minCount) minCount = count;
    if (count > maxCount) maxCount = count;
    if (weight < minWeight) minWeight = weight;
    if (weight > maxWeight) maxWeight = weight;
    if (heavyCount < minHeavyCount) minHeavyCount = heavyCount;
    if (heavyCount > maxHeavyCount) maxHeavyCount = heavyCount;
    sumCount += count;
    sumWeight += weight;
  });

  if (students.length === 0) {
    minCount = 0;
    minWeight = 0;
    minHeavyCount = 0;
  }

  return {
    planned,
    schoolDays,
    stats: {
      minCount: minCount === Infinity ? 0 : minCount,
      maxCount,
      minWeight: minWeight === Infinity ? 0 : minWeight,
      maxWeight,
      minHeavyCount: minHeavyCount === Infinity ? 0 : minHeavyCount,
      maxHeavyCount,
      avgCount: students.length ? Number((sumCount / students.length).toFixed(1)) : 0,
      avgWeight: students.length ? Number((sumWeight / students.length).toFixed(1)) : 0,
      totalSlots: planned.length,
      perStudent,
    },
  };
}
