import { formatThaiMonthYear, formatThaiShortDate } from './date';

export interface LeaderboardClassroom {
  academic_year: string | null;
  homeroom_teacher_profile_id?: string | null;
  id: string;
  name: string;
}

export interface LeaderboardStudent {
  avatar_file_id?: string | null;
  classroom_id: string | null;
  first_name: string;
  id: string;
  last_name: string;
  metadata?: Record<string, unknown> | null;
  nickname: string | null;
  student_code: string | null;
}

export function getStudentAvatarFileId(student: LeaderboardStudent | null | undefined): string | null {
  if (!student) return null;
  if (typeof student.avatar_file_id === 'string' && student.avatar_file_id.trim()) {
    return student.avatar_file_id.trim();
  }
  const metaId = student.metadata?.avatar_file_id;
  return typeof metaId === 'string' && metaId.trim() ? metaId.trim() : null;
}

export interface LeaderboardBehaviorRecord {
  behavior_date: string;
  category: string;
  created_at: string;
  description: string;
  follow_up_status: string;
  id: string;
  points: number;
  recorded_by: string | null;
  student_id: string;
  tone: 'positive' | 'concern' | 'support' | 'discipline';
  workspace_id: string;
}

export type LeaderboardPeriodType = 'weekly' | 'monthly' | 'term';
export type LeaderboardScoreMode = 'net' | 'positive';

export interface LeaderboardPeriodOption {
  endDate: string;
  id: string;
  isCurrent: boolean;
  label: string;
  startDate: string;
}

export interface AcademicTermQueryRow {
  academic_years: { year_name: string } | Array<{ year_name: string }> | null;
  end_date: string | null;
  id: string;
  is_current: boolean;
  start_date: string | null;
  status: string;
  term_name: string;
}

export interface RankedStudent {
  badge: string | null;
  classroomName: string;
  displayScore: number;
  entryCount: number;
  netPoints: number;
  negativePoints: number;
  positivePoints: number;
  prevRank: number | null;
  rank: number;
  rankDelta: number | null;
  records: LeaderboardBehaviorRecord[];
  student: LeaderboardStudent;
}

function parseIsoParts(iso: string): { day: number; month: number; year: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { day: d || 1, month: m || 1, year: y || 2026 };
}

function toIsoFromUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso: string, deltaDays: number): string {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return toIsoFromUtc(dt);
}

function getMondayIso(iso: string): string {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  return addDaysIso(iso, diff);
}

export function buildWeeklyOptions(todayIso: string, count = 26): LeaderboardPeriodOption[] {
  const currentMonday = getMondayIso(todayIso);
  const items: LeaderboardPeriodOption[] = [];
  for (let i = 0; i < count; i += 1) {
    const startDate = addDaysIso(currentMonday, -i * 7);
    const endDate = addDaysIso(startDate, 6);
    const rangeLabel = `${formatThaiShortDate(startDate)} – ${formatThaiShortDate(endDate)}`;
    items.push({
      endDate,
      id: `week-${startDate}`,
      isCurrent: i === 0,
      label: i === 0 ? `สัปดาห์นี้ (${rangeLabel})` : rangeLabel,
      startDate,
    });
  }
  return items;
}

export function buildMonthlyOptions(todayIso: string, count = 18): LeaderboardPeriodOption[] {
  const { year, month } = parseIsoParts(todayIso);
  const items: LeaderboardPeriodOption[] = [];
  for (let i = 0; i < count; i += 1) {
    const firstDt = new Date(Date.UTC(year, month - 1 - i, 1));
    const y = firstDt.getUTCFullYear();
    const m = firstDt.getUTCMonth() + 1;
    const lastDt = new Date(Date.UTC(y, m, 0));
    const startDate = toIsoFromUtc(firstDt);
    const endDate = toIsoFromUtc(lastDt);
    const monthLabel = formatThaiMonthYear(startDate);
    items.push({
      endDate,
      id: `month-${y}-${String(m).padStart(2, '0')}`,
      isCurrent: i === 0,
      label: i === 0 ? `${monthLabel} (เดือนปัจจุบัน)` : monthLabel,
      startDate,
    });
  }
  return items;
}

export function buildFallbackTermOptions(todayIso: string): LeaderboardPeriodOption[] {
  const { year, month } = parseIsoParts(todayIso);
  let startAcadYear = year;
  let startTerm: 1 | 2 = 1;
  if (month >= 5 && month <= 10) {
    startAcadYear = year;
    startTerm = 1;
  } else if (month >= 11) {
    startAcadYear = year;
    startTerm = 2;
  } else {
    startAcadYear = year - 1;
    startTerm = 2;
  }

  const terms: LeaderboardPeriodOption[] = [];
  let curYear = startAcadYear;
  let curTerm = startTerm;
  for (let i = 0; i < 4; i += 1) {
    const thaiYear = curYear + 543;
    if (curTerm === 1) {
      terms.push({
        endDate: `${curYear}-10-31`,
        id: `fallback-${curYear}-1`,
        isCurrent: i === 0,
        label: i === 0 ? `ภาคเรียนที่ 1 / ${thaiYear} (ปัจจุบัน)` : `ภาคเรียนที่ 1 / ${thaiYear}`,
        startDate: `${curYear}-05-01`,
      });
      curYear -= 1;
      curTerm = 2;
    } else {
      terms.push({
        endDate: `${curYear + 1}-04-30`,
        id: `fallback-${curYear}-2`,
        isCurrent: i === 0,
        label: i === 0 ? `ภาคเรียนที่ 2 / ${thaiYear} (ปัจจุบัน)` : `ภาคเรียนที่ 2 / ${thaiYear}`,
        startDate: `${curYear}-11-01`,
      });
      curTerm = 1;
    }
  }
  return terms;
}

export function mapAcademicTermRows(rows: AcademicTermQueryRow[]): LeaderboardPeriodOption[] {
  return rows
    .filter((row) => row.start_date && row.end_date)
    .map((row) => {
      const yearObj = Array.isArray(row.academic_years) ? row.academic_years[0] : row.academic_years;
      const yearName = yearObj?.year_name || '';
      const termDisplay =
        row.term_name === 'summer'
          ? `ภาคฤดูร้อน${yearName ? ` / ${yearName}` : ''}`
          : `ภาคเรียนที่ ${row.term_name}${yearName ? ` / ${yearName}` : ''}`;
      return {
        endDate: row.end_date as string,
        id: `term-${row.id}`,
        isCurrent: Boolean(row.is_current),
        label: row.is_current ? `${termDisplay} (ปัจจุบัน)` : termDisplay,
        startDate: row.start_date as string,
      };
    });
}

export function deriveHonorBadge(
  records: LeaderboardBehaviorRecord[],
  rank: number,
  displayScore: number,
): string | null {
  if (displayScore <= 0) return null;
  const counts = new Map<string, number>();
  records.forEach((r) => {
    if (r.points > 0 && r.category) {
      counts.set(r.category, (counts.get(r.category) || 0) + r.points);
    }
  });
  let topCat = '';
  let maxCatPts = 0;
  counts.forEach((pts, cat) => {
    if (pts > maxCatPts) {
      maxCatPts = pts;
      topCat = cat;
    }
  });

  if (topCat.includes('จิตอาสา') || topCat.includes('ช่วย')) return 'จิตอาสาดีเด่น';
  if (topCat.includes('มารยาท') || topCat.includes('ประพฤติ')) return 'มารยาทดีเยี่ยม';
  if (topCat.includes('วินัย') || topCat.includes('ตรงเวลา') || topCat.includes('ส่งงาน')) return 'วินัยยอดเยี่ยม';
  if (topCat.includes('ทำความดี')) return 'ดาวความดีประจำช่วง';

  if (rank === 1) return 'ดาวเด่นประจำช่วง';
  if (rank === 2) return 'แบบอย่างที่ดี';
  if (rank === 3) return 'ความดีน่าชื่นชม';
  return null;
}

export function getStudentInitials(firstName: string, nickname: string | null): string {
  const source = (nickname || firstName || 'นร').trim();
  return source.slice(0, 2);
}

export function computeLeaderboardRankings({
  classroomById,
  currentPeriod,
  prevPeriod,
  records,
  scoreMode,
  students,
}: {
  classroomById: Map<string, LeaderboardClassroom>;
  currentPeriod: LeaderboardPeriodOption | undefined;
  prevPeriod: LeaderboardPeriodOption | null;
  records: LeaderboardBehaviorRecord[];
  scoreMode: LeaderboardScoreMode;
  students: LeaderboardStudent[];
}): {
  hasAnyCurrentRecords: boolean;
  hasPrevData: boolean;
  rankedStudents: RankedStudent[];
  topScore: number;
  totalDisplayStars: number;
  totalEntries: number;
} {
  if (!currentPeriod || students.length === 0) {
    return {
      hasAnyCurrentRecords: false,
      hasPrevData: false,
      rankedStudents: [],
      topScore: 1,
      totalDisplayStars: 0,
      totalEntries: 0,
    };
  }

  const studentIdSet = new Set(students.map((s) => s.id));
  const curMap = new Map<string, LeaderboardBehaviorRecord[]>();
  const prevMap = new Map<string, LeaderboardBehaviorRecord[]>();
  let anyCurrent = false;
  let anyPrev = false;

  records.forEach((rec) => {
    if (!studentIdSet.has(rec.student_id)) return;
    if (rec.behavior_date >= currentPeriod.startDate && rec.behavior_date <= currentPeriod.endDate) {
      anyCurrent = true;
      const list = curMap.get(rec.student_id);
      if (list) list.push(rec);
      else curMap.set(rec.student_id, [rec]);
    } else if (prevPeriod && rec.behavior_date >= prevPeriod.startDate && rec.behavior_date <= prevPeriod.endDate) {
      anyPrev = true;
      const list = prevMap.get(rec.student_id);
      if (list) list.push(rec);
      else prevMap.set(rec.student_id, [rec]);
    }
  });

  function computeScore(list: LeaderboardBehaviorRecord[]): {
    displayScore: number;
    netPoints: number;
    negativePoints: number;
    positivePoints: number;
  } {
    let positivePoints = 0;
    let negativePoints = 0;
    let netPoints = 0;
    list.forEach((r) => {
      netPoints += r.points;
      if (r.points > 0) positivePoints += r.points;
      else if (r.points < 0) negativePoints += Math.abs(r.points);
    });
    return {
      displayScore: scoreMode === 'positive' ? positivePoints : netPoints,
      netPoints,
      negativePoints,
      positivePoints,
    };
  }

  const prevRankMap = new Map<string, number>();
  if (anyPrev) {
    const prevScored = students.map((s) => {
      const list = prevMap.get(s.id) || [];
      const sc = computeScore(list);
      return {
        displayScore: sc.displayScore,
        entryCount: list.length,
        firstName: s.first_name,
        id: s.id,
        positivePoints: sc.positivePoints,
        studentCode: s.student_code || '',
      };
    });
    prevScored.sort(
      (a, b) =>
        b.displayScore - a.displayScore ||
        b.positivePoints - a.positivePoints ||
        b.entryCount - a.entryCount ||
        a.studentCode.localeCompare(b.studentCode, 'th') ||
        a.firstName.localeCompare(b.firstName, 'th'),
    );
    prevScored.forEach((item, idx) => prevRankMap.set(item.id, idx + 1));
  }

  let totalEntries = 0;
  let totalDisplayStars = 0;

  const baseScored = students.map((s) => {
    const list = curMap.get(s.id) || [];
    const sc = computeScore(list);
    totalEntries += list.length;
    totalDisplayStars += Math.max(0, sc.displayScore);
    const roomName = (s.classroom_id ? classroomById.get(s.classroom_id)?.name : null) || '-';
    return {
      classroomName: roomName,
      displayScore: sc.displayScore,
      entryCount: list.length,
      netPoints: sc.netPoints,
      negativePoints: sc.negativePoints,
      positivePoints: sc.positivePoints,
      records: list,
      student: s,
    };
  });

  baseScored.sort(
    (a, b) =>
      b.displayScore - a.displayScore ||
      b.positivePoints - a.positivePoints ||
      b.entryCount - a.entryCount ||
      (a.student.student_code || '').localeCompare(b.student.student_code || '', 'th') ||
      a.student.first_name.localeCompare(b.student.first_name, 'th'),
  );

  const maxScore = Math.max(1, ...baseScored.map((r) => r.displayScore));

  const rankedStudents: RankedStudent[] = baseScored.map((item, idx) => {
    const rank = idx + 1;
    const prevRank = anyPrev ? prevRankMap.get(item.student.id) || null : null;
    return {
      ...item,
      badge: deriveHonorBadge(item.records, rank, item.displayScore),
      prevRank,
      rank,
      rankDelta: prevRank !== null ? prevRank - rank : null,
    };
  });

  return {
    hasAnyCurrentRecords: anyCurrent,
    hasPrevData: anyPrev,
    rankedStudents,
    topScore: maxScore,
    totalDisplayStars,
    totalEntries,
  };
}
