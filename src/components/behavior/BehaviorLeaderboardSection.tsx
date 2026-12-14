import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Maximize2,
  Medal,
  Minimize2,
  Printer,
  RotateCcw,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  X,
} from 'lucide-react';

import { formatThaiDate, formatThaiMonthYear, formatThaiShortDate, getBangkokDate } from '../../lib/date';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';
import { getClassroomScopeBadge, getTeacherClassroomScope } from '../../lib/teacherClassrooms';
import type { AppSessionContext } from '../../types/core';

export interface LeaderboardClassroom {
  academic_year: string | null;
  homeroom_teacher_profile_id?: string | null;
  id: string;
  name: string;
}

export interface LeaderboardStudent {
  classroom_id: string | null;
  first_name: string;
  id: string;
  last_name: string;
  nickname: string | null;
  student_code: string | null;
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

interface BehaviorLeaderboardSectionProps {
  activeClassroomId: string;
  classrooms: LeaderboardClassroom[];
  demoMode: boolean;
  initialRecords: LeaderboardBehaviorRecord[];
  onSelectClassroom?: (classroomId: string) => void;
  recordsVersion: number;
  session: AppSessionContext;
  students: LeaderboardStudent[];
}

type PeriodType = 'weekly' | 'monthly' | 'term';
type ScoreMode = 'net' | 'positive';

interface PeriodOption {
  endDate: string;
  id: string;
  isCurrent: boolean;
  label: string;
  startDate: string;
}

interface AcademicTermRow {
  academic_years: { year_name: string } | Array<{ year_name: string }> | null;
  end_date: string | null;
  id: string;
  is_current: boolean;
  start_date: string | null;
  status: string;
  term_name: string;
}

interface RankedStudent {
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

const ALL_MY_CARE_VALUE = '__all_my_care__';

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

function buildWeeklyOptions(todayIso: string, count = 26): PeriodOption[] {
  const currentMonday = getMondayIso(todayIso);
  const items: PeriodOption[] = [];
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

function buildMonthlyOptions(todayIso: string, count = 18): PeriodOption[] {
  const { year, month } = parseIsoParts(todayIso);
  const items: PeriodOption[] = [];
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

function buildFallbackTermOptions(todayIso: string): PeriodOption[] {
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

  const terms: PeriodOption[] = [];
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

function deriveHonorBadge(records: LeaderboardBehaviorRecord[], rank: number, displayScore: number): string | null {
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

function getInitials(firstName: string, nickname: string | null): string {
  const source = (nickname || firstName || 'นร').trim();
  return source.slice(0, 2);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function TrendBadge({ delta, hasPrev }: { delta: number | null; hasPrev: boolean }) {
  if (!hasPrev || delta === null) {
    return (
      <span className="inline-flex items-center rounded-full border border-[#DCE3D7] bg-[#F6F7F3] px-2 py-0.5 text-[11px] font-bold text-[#5B6A5F]">
        • ใหม่
      </span>
    );
  }
  if (delta > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#E6F4EC] px-2 py-0.5 text-[11px] font-bold text-[#1C573D] tabular-nums">
        <TrendingUp size={11} aria-hidden="true" />
        <span>+{delta}</span>
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FBEFF2] px-2 py-0.5 text-[11px] font-bold text-[#8E354A] tabular-nums">
        <TrendingDown size={11} aria-hidden="true" />
        <span>-{Math.abs(delta)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-[#F2F4F0] px-2 py-0.5 text-[11px] font-bold text-[#5B6A5F]">
      • คงที่
    </span>
  );
}

export function BehaviorLeaderboardSection({
  activeClassroomId,
  classrooms,
  demoMode,
  initialRecords,
  onSelectClassroom,
  recordsVersion,
  session,
  students,
}: BehaviorLeaderboardSectionProps) {
  const todayIso = useMemo(() => getBangkokDate(), []);
  const [periodType, setPeriodType] = useState<PeriodType>('weekly');
  const [historyIndex, setHistoryIndex] = useState(0);
  const [scoreMode, setScoreMode] = useState<ScoreMode>('net');
  const [isTvMode, setIsTvMode] = useState(false);
  const [showAllRows, setShowAllRows] = useState(true);
  const [selectedRanked, setSelectedRanked] = useState<RankedStudent | null>(null);
  const [dbTermOptions, setDbTermOptions] = useState<PeriodOption[]>([]);
  const [fetchedRecords, setFetchedRecords] = useState<LeaderboardBehaviorRecord[]>([]);
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const teacherScope = useMemo(() => getTeacherClassroomScope(session, classrooms), [session, classrooms]);

  const myCareClassrooms = useMemo(() => {
    const merged: LeaderboardClassroom[] = [];
    const seen = new Set<string>();
    const preferred =
      teacherScope.hasHomeroom || teacherScope.teachingClassrooms.length > 0
        ? [...teacherScope.homeroomClassrooms, ...teacherScope.teachingClassrooms]
        : classrooms;

    preferred.forEach((room) => {
      if (!seen.has(room.id)) {
        seen.add(room.id);
        merged.push(room);
      }
    });
    return merged.length > 0 ? merged : classrooms;
  }, [classrooms, teacherScope]);

  const otherClassrooms = useMemo(() => {
    const myIds = new Set(myCareClassrooms.map((c) => c.id));
    return classrooms.filter((c) => !myIds.has(c.id));
  }, [classrooms, myCareClassrooms]);

  const [scopeValue, setScopeValue] = useState<string>(() => activeClassroomId || myCareClassrooms[0]?.id || '');

  useEffect(() => {
    setScopeValue((prev) => {
      if (prev === ALL_MY_CARE_VALUE && myCareClassrooms.length > 1) return prev;
      if (activeClassroomId) return activeClassroomId;
      return myCareClassrooms[0]?.id || '';
    });
  }, [activeClassroomId, myCareClassrooms]);

  const classroomById = useMemo(() => new Map(classrooms.map((c) => [c.id, c])), [classrooms]);
  const myCareIdSet = useMemo(() => new Set(myCareClassrooms.map((c) => c.id)), [myCareClassrooms]);

  const scopedStudents = useMemo(() => {
    if (scopeValue === ALL_MY_CARE_VALUE) {
      return students.filter((s) => s.classroom_id && myCareIdSet.has(s.classroom_id));
    }
    return students.filter((s) => s.classroom_id === scopeValue);
  }, [myCareIdSet, scopeValue, students]);

  const careStudentCount = useMemo(
    () => students.filter((s) => s.classroom_id && myCareIdSet.has(s.classroom_id)).length,
    [myCareIdSet, students],
  );

  // Fetch academic_terms for term period dropdown
  useEffect(() => {
    let active = true;
    async function loadTerms() {
      if (!supabase || !isSupabaseReady || !session.workspace || demoMode) return;
      const { data, error } = await supabase
        .from('academic_terms')
        .select('id,term_name,start_date,end_date,is_current,status,academic_years(year_name)')
        .eq('workspace_id', session.workspace.id)
        .order('start_date', { ascending: false });

      if (!active || error || !data) return;
      const rows = (data as AcademicTermRow[]).filter((row) => row.start_date && row.end_date);
      const mapped: PeriodOption[] = rows.map((row) => {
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
      setDbTermOptions(mapped);
    }

    void loadTerms();
    return () => {
      active = false;
    };
  }, [demoMode, session.workspace]);

  const periodOptions = useMemo<PeriodOption[]>(() => {
    if (periodType === 'weekly') return buildWeeklyOptions(todayIso, 26);
    if (periodType === 'monthly') return buildMonthlyOptions(todayIso, 18);
    return dbTermOptions.length > 0 ? dbTermOptions : buildFallbackTermOptions(todayIso);
  }, [dbTermOptions, periodType, todayIso]);

  const safeHistoryIndex = Math.min(historyIndex, Math.max(0, periodOptions.length - 1));
  const currentPeriod = periodOptions[safeHistoryIndex];
  const prevPeriod = periodOptions[safeHistoryIndex + 1] || null;

  // Fetch exact historical behavior_records for current + previous periods
  useEffect(() => {
    let active = true;

    async function loadPeriodRecords() {
      if (!currentPeriod) return;
      if (!supabase || !isSupabaseReady || !session.workspace || demoMode) {
        setFetchedRecords(initialRecords);
        setFetchError(null);
        return;
      }

      setIsFetching(true);
      setFetchError(null);
      const minStart = prevPeriod && prevPeriod.startDate < currentPeriod.startDate ? prevPeriod.startDate : currentPeriod.startDate;
      const maxEnd = prevPeriod && prevPeriod.endDate > currentPeriod.endDate ? prevPeriod.endDate : currentPeriod.endDate;

      const { data, error } = await supabase
        .from('behavior_records')
        .select('id,workspace_id,student_id,tone,category,description,points,follow_up_status,behavior_date,recorded_by,created_at')
        .eq('workspace_id', session.workspace.id)
        .gte('behavior_date', minStart)
        .lte('behavior_date', maxEnd)
        .order('behavior_date', { ascending: false })
        .limit(5000);

      if (!active) return;
      if (error) {
        setFetchError(error.message);
        setIsFetching(false);
        return;
      }

      setFetchedRecords((data || []) as LeaderboardBehaviorRecord[]);
      setIsFetching(false);
    }

    void loadPeriodRecords();
    return () => {
      active = false;
    };
  }, [currentPeriod, demoMode, initialRecords, prevPeriod, recordsVersion, session.workspace]);

  // Escape key closes TV mode or Student Detail modal
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (selectedRanked) {
          setSelectedRanked(null);
        } else if (isTvMode) {
          setIsTvMode(false);
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isTvMode, selectedRanked]);

  const { hasAnyCurrentRecords, hasPrevData, rankedStudents, topScore } = useMemo(() => {
    if (!currentPeriod || scopedStudents.length === 0) {
      return { hasAnyCurrentRecords: false, hasPrevData: false, rankedStudents: [] as RankedStudent[], topScore: 1 };
    }

    const activeRecords = !supabase || !isSupabaseReady || demoMode ? initialRecords : fetchedRecords;
    const studentIdSet = new Set(scopedStudents.map((s) => s.id));

    const curMap = new Map<string, LeaderboardBehaviorRecord[]>();
    const prevMap = new Map<string, LeaderboardBehaviorRecord[]>();
    let anyCurrent = false;
    let anyPrev = false;

    activeRecords.forEach((rec) => {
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

    // Compute previous period rank map
    const prevRankMap = new Map<string, number>();
    if (anyPrev) {
      const prevScored = scopedStudents.map((s) => {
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

    const baseScored = scopedStudents.map((s) => {
      const list = curMap.get(s.id) || [];
      const sc = computeScore(list);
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

    const finalRanked: RankedStudent[] = baseScored.map((item, idx) => {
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
      rankedStudents: finalRanked,
      topScore: maxScore,
    };
  }, [classroomById, currentPeriod, demoMode, fetchedRecords, initialRecords, prevPeriod, scopedStudents, scoreMode]);

  const topThree = rankedStudents.slice(0, 3);
  const restStudents = useMemo(() => {
    const rest = rankedStudents.slice(3);
    if (isTvMode) return rest.slice(0, 6); // Ranks 4-9 clean on TV
    return showAllRows ? rest : rest.slice(0, 9);
  }, [isTvMode, rankedStudents, showAllRows]);

  const activeScopeTitle = useMemo(() => {
    if (scopeValue === ALL_MY_CARE_VALUE) {
      return `รวมทุกห้องในการดูแล (${myCareClassrooms.map((c) => c.name).join(', ')})`;
    }
    const room = classroomById.get(scopeValue);
    return room ? `ห้อง ${room.name}${room.academic_year ? ` (${room.academic_year})` : ''}` : 'ห้องเรียน';
  }, [classroomById, myCareClassrooms, scopeValue]);

  const hasPrintableTop3 = hasAnyCurrentRecords && topThree.some((t) => t.displayScore > 0);

  function handleScopeChange(nextScope: string) {
    setScopeValue(nextScope);
    if (nextScope !== ALL_MY_CARE_VALUE && onSelectClassroom) {
      onSelectClassroom(nextScope);
    }
  }

  function handlePrintCertificates() {
    const winners = topThree.filter((w) => w.displayScore > 0);
    if (winners.length === 0) return;
    const printWin = window.open('', '_blank', 'width=1100,height=780');
    if (!printWin) {
      setFetchError('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาตป๊อปอัพสำหรับเว็บไซต์นี้แล้วลองอีกครั้ง');
      return;
    }

    const schoolTitle = escapeHtml(session.workspace?.schoolName || session.workspace?.name || 'โรงเรียน ClassCare 360');
    const periodLabel = escapeHtml(currentPeriod?.label || '');
    const teacherName = escapeHtml(session.profile.displayName || 'ครูประจำชั้น');
    const issuedDate = escapeHtml(formatThaiDate(todayIso));

    const rankTitles: Record<number, string> = {
      1: 'รางวัลนักเรียนความดีดีเด่น · อันดับที่ 1',
      2: 'รางวัลนักเรียนความดีดีเด่น · อันดับที่ 2',
      3: 'รางวัลนักเรียนความดีดีเด่น · อันดับที่ 3',
    };

    const pagesHtml = winners
      .map((winner) => {
        const studentName = escapeHtml(
          `${winner.student.first_name} ${winner.student.last_name}${winner.student.nickname ? ` (${winner.student.nickname})` : ''}`,
        );
        const roomText = escapeHtml(winner.classroomName);
        const badgeText = escapeHtml(winner.badge || 'นักเรียนความประพฤติดีเยี่ยม');
        const rankHeading = escapeHtml(rankTitles[winner.rank] || `อันดับที่ ${winner.rank}`);
        return `
          <section class="cert-page">
            <div class="cert-frame">
              <div class="cert-inner">
                <p class="school-name">${schoolTitle}</p>
                <h1 class="cert-heading">เกียรติบัตรเชิดชูเกียรติ</h1>
                <p class="cert-sub">${rankHeading}</p>
                <p class="cert-lead">ขอมอบเกียรติบัตรฉบับนี้ไว้เพื่อแสดงว่า</p>
                <p class="student-name">${studentName}</p>
                <p class="student-room">นักเรียนชั้น ${roomText}</p>
                <p class="cert-body">
                  ได้รับรางวัล <strong>${badgeText}</strong> ประจำช่วงเวลา <strong>${periodLabel}</strong><br />
                  ด้วยคะแนนความดีสะสม <strong>${winner.displayScore} ดาวความดี</strong> (บันทึกความดี ${winner.entryCount} ครั้ง)
                </p>
                <p class="cert-wish">ขอให้รักษาความดี มีจิตอาสา และเป็นแบบอย่างที่ดีแก่เพื่อนนักเรียนสืบไป</p>
                <div class="cert-footer">
                  <div class="sig-box">
                    <p class="sig-line">.....................................................</p>
                    <p class="sig-name">(${teacherName})</p>
                    <p class="sig-role">ครูผู้ดูแลและบันทึกพฤติกรรม</p>
                  </div>
                  <div class="date-box">
                    <p class="date-label">ให้ไว้ ณ วันที่ ${issuedDate}</p>
                  </div>
                </div>
              </div>
            </div>
          </section>
        `;
      })
      .join('');

    printWin.document.open();
    printWin.document.write(`<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>เกียรติบัตรอันดับความดี Top 3</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 landscape; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: 'TH Sarabun New', 'Sarabun', sans-serif;
      color: #1C342B;
      background: #ffffff;
    }
    .cert-page {
      width: 297mm;
      height: 209.5mm;
      padding: 12mm;
      page-break-after: always;
      display: flex;
    }
    .cert-page:last-child { page-break-after: auto; }
    .cert-frame {
      flex: 1;
      border: 4px double #C89B3C;
      padding: 6mm;
      background: #FFFEFA;
      display: flex;
    }
    .cert-inner {
      flex: 1;
      border: 1.5px solid #1C342B;
      padding: 12mm 18mm;
      text-align: center;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    .school-name { margin: 0; font-size: 22pt; font-weight: 700; color: #2F7D5B; }
    .cert-heading { margin: 4mm 0 1mm; font-size: 34pt; font-weight: 700; color: #1C342B; }
    .cert-sub {
      margin: 0 auto 5mm;
      display: inline-block;
      padding: 2mm 8mm;
      border-radius: 999px;
      background: #FDF4DC;
      border: 1px solid #C89B3C;
      font-size: 18pt;
      font-weight: 700;
      color: #8B5312;
    }
    .cert-lead { margin: 2mm 0; font-size: 18pt; }
    .student-name { margin: 2mm 0; font-size: 30pt; font-weight: 700; color: #1C342B; }
    .student-room { margin: 0 0 4mm; font-size: 18pt; font-weight: 600; color: #4E6257; }
    .cert-body { margin: 0 0 3mm; font-size: 17pt; line-height: 1.45; }
    .cert-wish { margin: 0 0 8mm; font-size: 16pt; color: #4E6257; }
    .cert-footer {
      margin-top: auto;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      padding: 0 10mm;
      font-size: 16pt;
    }
    .sig-box, .date-box { text-align: center; }
    .sig-line, .sig-name, .sig-role, .date-label { margin: 1mm 0; }
    .sig-name { font-weight: 700; }
  </style>
</head>
<body>
  ${pagesHtml}
  <script>
    (async function () {
      try { await document.fonts.ready; } catch (e) {}
      setTimeout(function () { window.print(); }, 250);
    })();
  </script>
</body>
</html>`);
    printWin.document.close();
  }

  function renderPodiumAndStarCards() {
    if (!currentPeriod) return null;

    const podiumSlots = [
      { item: topThree[1], rank: 2 },
      { item: topThree[0], rank: 1 },
      { item: topThree[2], rank: 3 },
    ].filter((slot): slot is { item: RankedStudent; rank: number } => Boolean(slot.item));

    return (
      <div className="space-y-6">
        {/* Top 3 Elevated Podium with Style 2 Star & Medal Cards */}
        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg sm:text-xl font-bold text-[#1F2A22]">
                <Trophy size={20} className="text-[#D98B26]" aria-hidden="true" />
                <span>โพเดียมดาวความดี · {currentPeriod.label}</span>
              </h2>
              <p className="text-xs font-medium text-[#5B6A5F]">
                {activeScopeTitle} · แตะการ์ดนักเรียนเพื่อดูประวัติรายการคะแนนในช่วงเวลานี้
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#F0D9AE] bg-[#FDF4E1] px-3 py-1 text-xs font-bold text-[#8B5312]">
              <Sparkles size={13} aria-hidden="true" />
              <span>โพเดียมการ์ดดาวเกียรติยศ</span>
            </span>
          </div>

          {!hasAnyCurrentRecords ? (
            <div className="rounded-3xl border border-dashed border-[#DCE3D7] bg-white p-8 text-center">
              <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#FDF4E1] text-[#D98B26]">
                <Star size={28} aria-hidden="true" />
              </div>
              <p className="mt-3 text-base font-bold text-[#1F2A22]">ยังไม่มีการบันทึกความดีในช่วงเวลานี้</p>
              <p className="mt-1 text-xs text-[#5B6A5F]">
                ลองกด "ย้อนหลัง" เพื่อดูอันดับงวดที่ผ่านมา หรือกลับไปที่แท็บกระดานดาวความดีเพื่อเริ่มบันทึกคะแนน
              </p>
              {safeHistoryIndex < periodOptions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setHistoryIndex(safeHistoryIndex + 1)}
                  className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE3D7] bg-[#FAFBF8] px-4 py-2 text-xs font-bold text-[#1C342B] transition hover:border-[#2F7D5B]"
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                  <span>ลองดูช่วงเวลาก่อนหน้า</span>
                </button>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-1 items-end gap-4 pt-2 sm:grid-cols-3">
              {podiumSlots.map(({ item, rank }) => {
                const pct = Math.min(100, Math.max(0, Math.round((Math.max(0, item.displayScore) / topScore) * 100)));
                const isFirst = rank === 1;
                const isSecond = rank === 2;

                const orderClass = isFirst ? 'order-1 sm:order-2 sm:-mt-4' : isSecond ? 'order-2 sm:order-1 sm:mt-4' : 'order-3 sm:order-3 sm:mt-8';
                const cardSkin = isFirst
                  ? 'border-2 border-[#E7BA4A] bg-gradient-to-b from-[#FFFDF2] via-[#FFF8DE] to-white shadow-md'
                  : isSecond
                    ? 'border-2 border-[#A8D5BE] bg-gradient-to-b from-[#F2FAF5] to-white shadow-xs'
                    : 'border-2 border-[#E6C59C] bg-gradient-to-b from-[#FEF8F0] to-white shadow-xs';
                const avatarSkin = isFirst
                  ? 'bg-[#D98B26] text-white ring-4 ring-[#F6DF9F]'
                  : isSecond
                    ? 'bg-[#2F7D5B] text-white ring-4 ring-[#CFEAD9]'
                    : 'bg-[#B46927] text-white ring-4 ring-[#F4D9BA]';
                const barFill = isFirst ? 'bg-[#D98B26]' : isSecond ? 'bg-[#2F7D5B]' : 'bg-[#C47C34]';
                const pedestalFooter = isFirst
                  ? 'bg-[#F5C544] text-[#4E3405] py-3'
                  : isSecond
                    ? 'bg-[#CFEAD9] text-[#1C573D] py-2.5'
                    : 'bg-[#F4DDC0] text-[#784312] py-2';
                const pedestalTitle = isFirst
                  ? 'อันดับที่ 1 · แชมป์ประจำช่วง'
                  : isSecond
                    ? 'อันดับที่ 2 · รองชนะเลิศ'
                    : 'อันดับที่ 3 · รองชนะเลิศ';

                return (
                  <button
                    key={item.student.id}
                    type="button"
                    onClick={() => setSelectedRanked(item)}
                    className={`group flex w-full cursor-pointer flex-col overflow-hidden rounded-3xl text-left transition hover:-translate-y-0.5 ${orderClass} ${cardSkin}`}
                  >
                    <div className="p-4 sm:p-5">
                      {/* Top row: Rank Medal + Honor Badge */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE3D7] bg-white px-2.5 py-0.5 text-xs font-bold text-[#1F2A22]">
                          {isFirst ? (
                            <Crown size={13} className="text-[#D98B26]" aria-hidden="true" />
                          ) : (
                            <Medal size={13} className={isSecond ? 'text-[#2F7D5B]' : 'text-[#B46927]'} aria-hidden="true" />
                          )}
                          <span>อันดับ {rank}</span>
                        </span>
                        {item.badge ? (
                          <span className="rounded-full bg-[#E6F4EC] px-2.5 py-0.5 text-[11px] font-bold text-[#1C573D]">
                            {item.badge}
                          </span>
                        ) : null}
                      </div>

                      {/* Avatar + Name */}
                      <div className="mt-3.5 flex items-center gap-3">
                        <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-sm font-bold ${avatarSkin}`}>
                          {getInitials(item.student.first_name, item.student.nickname)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-base font-bold text-[#1F2A22]">
                            {item.student.first_name} {item.student.last_name}
                          </p>
                          <p className="truncate text-xs font-medium text-[#5B6A5F]">
                            {item.student.nickname ? `น้อง${item.student.nickname} · ` : ''}
                            {item.classroomName}
                            {item.student.student_code ? ` · รหัส ${item.student.student_code}` : ''}
                          </p>
                        </div>
                      </div>

                      {/* Star Score + Trend */}
                      <div className="mt-4 flex items-end justify-between gap-2">
                        <div className="flex items-baseline gap-1.5">
                          <Star size={18} className="fill-[#D98B26] text-[#D98B26] self-center" aria-hidden="true" />
                          <span className="font-display text-3xl font-extrabold text-[#1C342B] tabular-nums">
                            {item.displayScore}
                          </span>
                          <span className="text-xs font-semibold text-[#5B6A5F]">ดาวความดี</span>
                        </div>
                        <TrendBadge delta={item.rankDelta} hasPrev={hasPrevData} />
                      </div>

                      {/* Star-Power Bar */}
                      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#E6EBE2]">
                        <div className={`h-full rounded-full transition-all ${barFill}`} style={{ width: `${pct}%` }} />
                      </div>
                      <p className="mt-1.5 text-[11px] font-medium text-[#5B6A5F] tabular-nums">
                        บันทึก {item.entryCount} ครั้ง (บวก +{item.positivePoints} / หัก -{item.negativePoints})
                      </p>
                    </div>

                    {/* Pedestal Base Footer */}
                    <div className={`mt-auto w-full px-4 text-center text-xs font-extrabold tracking-wide ${pedestalFooter}`}>
                      {pedestalTitle}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Ranks 4 - N: Style 2 Star Cards */}
        {hasAnyCurrentRecords && restStudents.length > 0 ? (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#5B6A5F]">
                {isTvMode
                  ? `อันดับถัดไป (อันดับ 4–${3 + restStudents.length} สำหรับแสดงหน้าห้อง)`
                  : `การ์ดอันดับนักเรียน (อันดับที่ 4 – ${rankedStudents.length})`}
              </h3>
              {!isTvMode && rankedStudents.length > 12 ? (
                <button
                  type="button"
                  onClick={() => setShowAllRows((prev) => !prev)}
                  className="cursor-pointer text-xs font-bold text-[#2F7D5B] hover:underline"
                >
                  {showAllRows ? 'ย่อเหลือ 12 อันดับแรก' : `แสดงครบทุกคน (${rankedStudents.length} คน)`}
                </button>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {restStudents.map((item) => {
                const pct = Math.min(100, Math.max(0, Math.round((Math.max(0, item.displayScore) / topScore) * 100)));
                return (
                  <button
                    key={item.student.id}
                    type="button"
                    onClick={() => setSelectedRanked(item)}
                    className="flex cursor-pointer flex-col rounded-2xl border border-[#DCE3D7] bg-white p-3.5 text-left shadow-2xs transition hover:border-[#D98B26] hover:shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center rounded-lg border border-[#DCE3D7] bg-[#FAFBF8] px-2 py-0.5 text-xs font-bold text-[#465549] tabular-nums">
                        #{item.rank}
                      </span>
                      <span className="inline-flex items-center gap-1 text-sm font-extrabold text-[#B86E14] tabular-nums">
                        <Star size={13} className="fill-[#D98B26] text-[#D98B26]" aria-hidden="true" />
                        <span>{item.displayScore}</span>
                      </span>
                    </div>

                    <p className="mt-2 truncate text-sm font-bold text-[#1F2A22]">
                      {item.student.first_name} {item.student.last_name}
                    </p>
                    <p className="truncate text-[11px] font-medium text-[#5B6A5F]">
                      {item.student.nickname ? `น้อง${item.student.nickname} · ` : ''}
                      {item.classroomName}
                    </p>

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <TrendBadge delta={item.rankDelta} hasPrev={hasPrevData} />
                      <span className="text-[11px] font-semibold text-[#5B6A5F] tabular-nums">
                        {item.entryCount} ครั้ง
                      </span>
                    </div>

                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF1EA]">
                      <div className="h-full rounded-full bg-[#D98B26]" style={{ width: `${pct}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Control Strip */}
      <div className="rounded-2xl border border-[#DCE3D7] bg-white p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Period Type Tabs */}
          <div className="inline-flex rounded-xl border border-[#DCE3D7] bg-[#F6F7F3] p-1">
            {(
              [
                { key: 'weekly', label: 'รายสัปดาห์' },
                { key: 'monthly', label: 'รายเดือน' },
                { key: 'term', label: 'รายภาคเรียน' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setPeriodType(tab.key);
                  setHistoryIndex(0);
                  setSelectedRanked(null);
                }}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  periodType === tab.key
                    ? 'bg-[#1C342B] text-white shadow-2xs'
                    : 'text-[#5B6A5F] hover:text-[#1F2A22]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Right Controls: User Care Scope + Score Mode + TV + Print */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Per-user Care Scope Selector */}
            <div className="relative inline-flex items-center">
              <Users size={14} className="pointer-events-none absolute left-3 text-[#2F7D5B]" aria-hidden="true" />
              <select
                aria-label="ขอบเขตนักเรียนในการดูแล"
                value={scopeValue}
                onChange={(e) => handleScopeChange(e.target.value)}
                className="appearance-none rounded-xl border border-[#DCE3D7] bg-[#FAFBF8] py-1.5 pl-8 pr-8 text-xs font-bold text-[#1F2A22] outline-none focus:ring-2 focus:ring-[#2F7D5B] cursor-pointer"
              >
                {myCareClassrooms.map((c) => {
                  const badge = getClassroomScopeBadge(c, session.profile.id);
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.academic_year ? `(${c.academic_year})` : ''} — {badge.label}
                    </option>
                  );
                })}
                {myCareClassrooms.length > 1 ? (
                  <option value={ALL_MY_CARE_VALUE}>
                    รวมทุกห้องในการดูแลของฉัน ({myCareClassrooms.length} ห้อง · {careStudentCount} คน)
                  </option>
                ) : null}
                {otherClassrooms.length > 0 ? (
                  <optgroup label="ห้องเรียนอื่นในโรงเรียน">
                    {otherClassrooms.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.academic_year ? `(${c.academic_year})` : ''}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
              </select>
              <ChevronDown
                size={13}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B6A5F]"
                aria-hidden="true"
              />
            </div>

            {/* Score calculation mode */}
            <div className="inline-flex rounded-xl border border-[#DCE3D7] bg-[#F6F7F3] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setScoreMode('net')}
                className={`cursor-pointer rounded-lg px-2.5 py-1 font-bold transition ${
                  scoreMode === 'net' ? 'bg-white text-[#1C342B] shadow-2xs' : 'text-[#5B6A5F]'
                }`}
              >
                คะแนนสุทธิ
              </button>
              <button
                type="button"
                onClick={() => setScoreMode('positive')}
                className={`cursor-pointer rounded-lg px-2.5 py-1 font-bold transition ${
                  scoreMode === 'positive' ? 'bg-white text-[#1C342B] shadow-2xs' : 'text-[#5B6A5F]'
                }`}
              >
                เฉพาะแต้มบวก (+)
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsTvMode(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DCE3D7] bg-[#FAFBF8] px-3 py-1.5 text-xs font-bold text-[#1C342B] transition hover:border-[#2F7D5B] hover:bg-white"
            >
              <Maximize2 size={13} aria-hidden="true" />
              <span>ฉายหน้าห้อง (TV)</span>
            </button>

            <button
              type="button"
              disabled={!hasPrintableTop3}
              onClick={handlePrintCertificates}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1C342B] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#244236] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Printer size={13} aria-hidden="true" />
              <span>พิมพ์เกียรติบัตร Top 3</span>
            </button>
          </div>
        </div>

        {/* Historical Navigator Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF1EA] pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={safeHistoryIndex >= periodOptions.length - 1}
              onClick={() => {
                setHistoryIndex(safeHistoryIndex + 1);
                setSelectedRanked(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#DCE3D7] bg-[#FAFBF8] px-2.5 py-1.5 text-xs font-bold text-[#1F2A22] transition hover:border-[#2F7D5B] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft size={14} aria-hidden="true" />
              <span>ย้อนหลัง</span>
            </button>

            <div className="relative inline-flex items-center">
              <Calendar size={13} className="pointer-events-none absolute left-2.5 text-[#2F7D5B]" aria-hidden="true" />
              <select
                aria-label="เลือกช่วงเวลาย้อนหลัง"
                value={safeHistoryIndex}
                onChange={(e) => {
                  setHistoryIndex(Number(e.target.value));
                  setSelectedRanked(null);
                }}
                className="appearance-none rounded-xl border border-[#DCE3D7] bg-white py-1.5 pl-8 pr-8 text-xs font-bold text-[#1F2A22] outline-none focus:ring-2 focus:ring-[#2F7D5B] cursor-pointer"
              >
                {periodOptions.map((option, idx) => (
                  <option key={option.id} value={idx}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={13}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B6A5F]"
                aria-hidden="true"
              />
            </div>

            <button
              type="button"
              disabled={safeHistoryIndex <= 0}
              onClick={() => {
                setHistoryIndex(Math.max(0, safeHistoryIndex - 1));
                setSelectedRanked(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#DCE3D7] bg-[#FAFBF8] px-2.5 py-1.5 text-xs font-bold text-[#1F2A22] transition hover:border-[#2F7D5B] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>ถัดไป</span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>

            {safeHistoryIndex > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setHistoryIndex(0);
                  setSelectedRanked(null);
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#2F7D5B] hover:bg-[#E6F4EC]"
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>กลับงวดปัจจุบัน</span>
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {currentPeriod?.isCurrent ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EC] px-2.5 py-0.5 font-bold text-[#1C573D]">
                <Flame size={12} aria-hidden="true" />
                <span>ช่วงเวลาปัจจุบัน</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF4E1] px-2.5 py-0.5 font-bold text-[#8B5312]">
                <span>ข้อมูลย้อนหลัง</span>
              </span>
            )}
            <span className="font-semibold text-[#5B6A5F] tabular-nums">
              นักเรียนในขอบเขต {scopedStudents.length} คน
            </span>
          </div>
        </div>
      </div>

      {fetchError ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          โหลดข้อมูลไม่สำเร็จ: {fetchError}
        </div>
      ) : null}

      {/* Main Content */}
      {isFetching ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-56 animate-pulse rounded-3xl border border-[#DCE3D7] bg-white p-5" />
          ))}
        </div>
      ) : (
        renderPodiumAndStarCards()
      )}

      {/* TV / Projector Fullscreen Overlay */}
      {isTvMode ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-[#F6F7F3] p-5 sm:p-10">
          <div className="mx-auto max-w-6xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE3D7] bg-white px-5 py-4 shadow-xs">
              <div>
                <p className="text-xs font-bold text-[#2F7D5B]">
                  {session.workspace?.schoolName || session.workspace?.name || 'ClassCare 360'} · {activeScopeTitle}
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1C342B]">
                  บอร์ดเกียรติยศนักเรียนดีเด่น ({currentPeriod?.label})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsTvMode(false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1C342B] px-4 py-2 text-xs font-bold text-white hover:bg-[#244236]"
              >
                <Minimize2 size={14} aria-hidden="true" />
                <span>ออกจากโหมดฉายหน้าห้อง (ESC)</span>
              </button>
            </div>
            {renderPodiumAndStarCards()}
          </div>
        </div>
      ) : null}

      {/* Student Detail Breakdown Modal */}
      {selectedRanked ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setSelectedRanked(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[#DCE3D7] bg-white p-5 shadow-xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF4E1] px-2.5 py-0.5 text-xs font-bold text-[#8B5312]">
                    <Award size={12} aria-hidden="true" />
                    <span>อันดับที่ {selectedRanked.rank}</span>
                  </span>
                  {selectedRanked.badge ? (
                    <span className="rounded-full bg-[#E6F4EC] px-2.5 py-0.5 text-xs font-bold text-[#1C573D]">
                      {selectedRanked.badge}
                    </span>
                  ) : null}
                </div>
                <h3 className="mt-1.5 font-display text-xl font-bold text-[#1F2A22]">
                  {selectedRanked.student.first_name} {selectedRanked.student.last_name}
                  {selectedRanked.student.nickname ? ` (น้อง${selectedRanked.student.nickname})` : ''}
                </h3>
                <p className="text-xs font-medium text-[#5B6A5F]">
                  {selectedRanked.classroomName} · {currentPeriod?.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRanked(null)}
                className="cursor-pointer rounded-xl border border-[#DCE3D7] p-1.5 text-[#5B6A5F] hover:bg-[#FAFBF8] hover:text-[#1F2A22]"
                aria-label="ปิดหน้าต่าง"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-[#BFE0CD] bg-[#E6F4EC] p-3 text-center">
                <p className="text-[11px] font-bold text-[#1C573D]">คะแนนสุทธิ</p>
                <p className="mt-0.5 font-display text-xl font-bold text-[#1C573D] tabular-nums">
                  {selectedRanked.netPoints}
                </p>
              </div>
              <div className="rounded-2xl border border-[#F0D9AE] bg-[#FDF4E1] p-3 text-center">
                <p className="text-[11px] font-bold text-[#8B5312]">แต้มความดี (+)</p>
                <p className="mt-0.5 font-display text-xl font-bold text-[#8B5312] tabular-nums">
                  +{selectedRanked.positivePoints}
                </p>
              </div>
              <div className="rounded-2xl border border-[#F0CFD7] bg-[#FBEFF2] p-3 text-center">
                <p className="text-[11px] font-bold text-[#8E354A]">แต้มตักเตือน (-)</p>
                <p className="mt-0.5 font-display text-xl font-bold text-[#8E354A] tabular-nums">
                  -{selectedRanked.negativePoints}
                </p>
              </div>
            </div>

            <div className="mt-4">
              <p className="mb-2 text-xs font-bold text-[#5B6A5F]">
                รายการบันทึกในช่วงเวลานี้ ({selectedRanked.records.length} รายการ)
              </p>
              {selectedRanked.records.length === 0 ? (
                <div className="rounded-2xl border border-[#DCE3D7] bg-[#FAFBF8] p-4 text-center text-xs text-[#5B6A5F]">
                  ยังไม่มีการบันทึกพฤติกรรมในช่วงเวลานี้
                </div>
              ) : (
                <ul className="divide-y divide-[#EDF1EA] rounded-2xl border border-[#DCE3D7] bg-[#FAFBF8] px-4">
                  {selectedRanked.records.map((rec) => (
                    <li key={rec.id} className="flex items-start justify-between gap-3 py-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-[#1F2A22]">{rec.category}</p>
                        <p className="mt-0.5 text-[#5B6A5F]">{rec.description}</p>
                        <p className="mt-1 text-[11px] text-[#7D8C80]">{formatThaiShortDate(rec.behavior_date)}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 font-bold tabular-nums ${
                          rec.points >= 0
                            ? 'bg-[#E6F4EC] text-[#1C573D]'
                            : 'bg-[#FBEFF2] text-[#8E354A]'
                        }`}
                      >
                        {rec.points >= 0 ? `+${rec.points}` : rec.points}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
