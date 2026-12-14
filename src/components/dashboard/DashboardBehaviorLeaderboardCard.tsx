import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Medal,
  RotateCcw,
  Star,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';

import { isDemoSession } from '../../lib/auth';
import {
  type AcademicTermQueryRow,
  buildFallbackTermOptions,
  buildMonthlyOptions,
  buildWeeklyOptions,
  computeLeaderboardRankings,
  getStudentInitials,
  type LeaderboardBehaviorRecord,
  type LeaderboardClassroom,
  type LeaderboardPeriodOption,
  type LeaderboardPeriodType,
  type LeaderboardStudent,
  mapAcademicTermRows,
} from '../../lib/behaviorLeaderboard';
import { getBangkokDate } from '../../lib/date';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';
import { getTeacherClassroomScope } from '../../lib/teacherClassrooms';
import type { AppSessionContext } from '../../types/core';
import { ContextLink as Link } from '../navigation/ContextLink';

interface DashboardBehaviorLeaderboardCardProps {
  classroomName: string;
  classrooms?: LeaderboardClassroom[];
  selectedClassroomId: string;
  session: AppSessionContext;
}

const DEMO_STUDENTS: LeaderboardStudent[] = [
  { classroom_id: 'demo-classroom', first_name: 'ณัฏฐชัย', id: 'demo-s1', last_name: 'สุกไสย์', nickname: 'ชัย', student_code: '01' },
  { classroom_id: 'demo-classroom', first_name: 'พิมพ์ชนก', id: 'demo-s2', last_name: 'แสงทอง', nickname: 'พิม', student_code: '02' },
  { classroom_id: 'demo-classroom', first_name: 'ธนาทิป', id: 'demo-s3', last_name: 'แก้วใส', nickname: 'ทิป', student_code: '03' },
  { classroom_id: 'demo-classroom', first_name: 'กัญญารัตน์', id: 'demo-s4', last_name: 'วงศ์ดี', nickname: 'รัตน์', student_code: '04' },
  { classroom_id: 'demo-classroom', first_name: 'ธีระพัฒน์', id: 'demo-s5', last_name: 'มั่นคง', nickname: 'ธีร์', student_code: '05' },
  { classroom_id: 'demo-classroom', first_name: 'ณัฐณิชา', id: 'demo-s6', last_name: 'รักเรียน', nickname: 'ณิชา', student_code: '06' },
  { classroom_id: 'demo-classroom', first_name: 'วีรเทพ', id: 'demo-s7', last_name: 'ศรีสุข', nickname: 'เทพ', student_code: '07' },
];

function buildDemoRecords(todayIso: string): LeaderboardBehaviorRecord[] {
  return [
    { behavior_date: todayIso, category: 'จิตอาสา/ช่วยเหลือ', created_at: new Date().toISOString(), description: 'ช่วยจัดห้องเรียน', follow_up_status: 'none', id: 'd1', points: 6, recorded_by: null, student_id: 'demo-s1', tone: 'positive', workspace_id: 'demo' },
    { behavior_date: todayIso, category: 'มารยาทและความประพฤติดีเยี่ยม', created_at: new Date().toISOString(), description: 'มีน้ำใจต่อเพื่อน', follow_up_status: 'none', id: 'd2', points: 5, recorded_by: null, student_id: 'demo-s2', tone: 'positive', workspace_id: 'demo' },
    { behavior_date: todayIso, category: 'ทำความดี', created_at: new Date().toISOString(), description: 'เก็บของตกคืนครู', follow_up_status: 'none', id: 'd3', points: 4, recorded_by: null, student_id: 'demo-s3', tone: 'positive', workspace_id: 'demo' },
    { behavior_date: todayIso, category: 'ทำความดี', created_at: new Date().toISOString(), description: 'ส่งงานครบ', follow_up_status: 'none', id: 'd4', points: 3, recorded_by: null, student_id: 'demo-s4', tone: 'positive', workspace_id: 'demo' },
    { behavior_date: todayIso, category: 'ทำความดี', created_at: new Date().toISOString(), description: 'ช่วยยกสมุด', follow_up_status: 'none', id: 'd5', points: 2, recorded_by: null, student_id: 'demo-s5', tone: 'positive', workspace_id: 'demo' },
    { behavior_date: todayIso, category: 'ทำความดี', created_at: new Date().toISOString(), description: 'ตั้งใจเรียน', follow_up_status: 'none', id: 'd6', points: 2, recorded_by: null, student_id: 'demo-s6', tone: 'positive', workspace_id: 'demo' },
    { behavior_date: todayIso, category: 'ทำความดี', created_at: new Date().toISOString(), description: 'ดูแลความสะอาด', follow_up_status: 'none', id: 'd7', points: 1, recorded_by: null, student_id: 'demo-s7', tone: 'positive', workspace_id: 'demo' },
  ];
}

function CompactTrendPill({ delta, hasPrev }: { delta: number | null; hasPrev: boolean }) {
  if (!hasPrev || delta === null) {
    return (
      <span className="rounded-full border border-[#DCE3D7] bg-[#FAFBF8] px-1.5 py-0.5 text-[10.5px] font-bold text-[#5B6A5F]">
        • ใหม่
      </span>
    );
  }
  if (delta > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#E6F4EC] px-1.5 py-0.5 text-[10.5px] font-bold text-[#1C573D] tabular-nums">
        <TrendingUp size={10} aria-hidden="true" />
        <span>+{delta}</span>
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FBEFF2] px-1.5 py-0.5 text-[10.5px] font-bold text-[#8E354A] tabular-nums">
        <TrendingDown size={10} aria-hidden="true" />
        <span>-{Math.abs(delta)}</span>
      </span>
    );
  }
  return (
    <span className="rounded-full bg-[#F1F3EF] px-1.5 py-0.5 text-[10.5px] font-bold text-[#5B6A5F]">
      • คงที่
    </span>
  );
}

export function DashboardBehaviorLeaderboardCard({
  classroomName,
  classrooms = [],
  selectedClassroomId,
  session,
}: DashboardBehaviorLeaderboardCardProps) {
  const demoMode = isDemoSession(session) || !supabase || !isSupabaseReady;
  const todayIso = useMemo(() => getBangkokDate(), []);
  const demoRecords = useMemo(() => buildDemoRecords(todayIso), [todayIso]);

  const [periodType, setPeriodType] = useState<LeaderboardPeriodType>('weekly');
  const [historyIndex, setHistoryIndex] = useState(0);
  const [scopeToAllCare, setScopeToAllCare] = useState(false);

  const [students, setStudents] = useState<LeaderboardStudent[]>(demoMode ? DEMO_STUDENTS : []);
  const [dbTerms, setDbTerms] = useState<LeaderboardPeriodOption[]>([]);
  const [records, setRecords] = useState<LeaderboardBehaviorRecord[]>(demoMode ? demoRecords : []);
  const [isLoading, setIsLoading] = useState(!demoMode);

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
    return merged;
  }, [classrooms, teacherScope]);

  const myCareIdSet = useMemo(() => new Set(myCareClassrooms.map((c) => c.id)), [myCareClassrooms]);
  const classroomById = useMemo(() => new Map(classrooms.map((c) => [c.id, c])), [classrooms]);

  // Load students & academic terms once per workspace
  useEffect(() => {
    let active = true;

    async function loadRosterAndTerms() {
      if (demoMode || !supabase || !session.workspace) {
        setStudents(DEMO_STUDENTS);
        setIsLoading(false);
        return;
      }

      const [{ data: studentRows }, { data: termRows }] = await Promise.all([
        supabase
          .from('students')
          .select('id,student_code,first_name,last_name,nickname,classroom_id')
          .eq('workspace_id', session.workspace.id)
          .eq('status', 'active')
          .order('student_code', { ascending: true }),
        supabase
          .from('academic_terms')
          .select('id,term_name,start_date,end_date,is_current,status,academic_years(year_name)')
          .eq('workspace_id', session.workspace.id)
          .order('start_date', { ascending: false }),
      ]);

      if (!active) return;
      if (studentRows) setStudents(studentRows as LeaderboardStudent[]);
      if (termRows) setDbTerms(mapAcademicTermRows(termRows as AcademicTermQueryRow[]));
    }

    void loadRosterAndTerms();
    return () => {
      active = false;
    };
  }, [demoMode, session.workspace]);

  const periodOptions = useMemo<LeaderboardPeriodOption[]>(() => {
    if (periodType === 'weekly') return buildWeeklyOptions(todayIso, 26);
    if (periodType === 'monthly') return buildMonthlyOptions(todayIso, 18);
    return dbTerms.length > 0 ? dbTerms : buildFallbackTermOptions(todayIso);
  }, [dbTerms, periodType, todayIso]);

  const safeHistoryIndex = Math.min(historyIndex, Math.max(0, periodOptions.length - 1));
  const currentPeriod = periodOptions[safeHistoryIndex];
  const prevPeriod = periodOptions[safeHistoryIndex + 1] || null;

  // Fetch behavior records for the selected window + previous comparison window
  useEffect(() => {
    let active = true;

    async function loadBehaviorRecords() {
      if (!currentPeriod) return;
      if (demoMode || !supabase || !session.workspace) {
        setRecords(demoRecords);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      const minStart = prevPeriod && prevPeriod.startDate < currentPeriod.startDate ? prevPeriod.startDate : currentPeriod.startDate;
      const maxEnd = prevPeriod && prevPeriod.endDate > currentPeriod.endDate ? prevPeriod.endDate : currentPeriod.endDate;

      const { data } = await supabase
        .from('behavior_records')
        .select('id,workspace_id,student_id,tone,category,description,points,follow_up_status,behavior_date,recorded_by,created_at')
        .eq('workspace_id', session.workspace.id)
        .gte('behavior_date', minStart)
        .lte('behavior_date', maxEnd)
        .order('behavior_date', { ascending: false })
        .limit(5000);

      if (!active) return;
      setRecords((data || []) as LeaderboardBehaviorRecord[]);
      setIsLoading(false);
    }

    void loadBehaviorRecords();
    return () => {
      active = false;
    };
  }, [currentPeriod, demoMode, demoRecords, prevPeriod, session.workspace]);

  const scopedStudents = useMemo(() => {
    if (demoMode) return students;
    if (scopeToAllCare && myCareIdSet.size > 0) {
      return students.filter((s) => s.classroom_id && myCareIdSet.has(s.classroom_id));
    }
    if (selectedClassroomId) {
      return students.filter((s) => s.classroom_id === selectedClassroomId);
    }
    return students;
  }, [demoMode, myCareIdSet, scopeToAllCare, selectedClassroomId, students]);

  const { hasAnyCurrentRecords, hasPrevData, rankedStudents, topScore, totalDisplayStars, totalEntries } = useMemo(
    () =>
      computeLeaderboardRankings({
        classroomById,
        currentPeriod,
        prevPeriod,
        records,
        scoreMode: 'net',
        students: scopedStudents,
      }),
    [classroomById, currentPeriod, prevPeriod, records, scopedStudents],
  );

  const topThree = rankedStudents.slice(0, 3);
  const nextFour = rankedStudents.slice(3, 7);

  const podiumSlots = [
    { item: topThree[1], rank: 2 },
    { item: topThree[0], rank: 1 },
    { item: topThree[2], rank: 3 },
  ].filter((slot) => Boolean(slot.item));

  const scopeBadgeText =
    scopeToAllCare && myCareClassrooms.length > 1
      ? `ทุกห้องที่ดูแล (${myCareClassrooms.length} ห้อง)`
      : classroomName || 'ห้องเรียน';

  return (
    <section aria-label="บอร์ดจัดอันดับความดีนักเรียน" className="bento-card p-4 sm:p-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FDF4E1] text-[#D98B26]">
              <Trophy size={15} aria-hidden="true" />
            </span>
            <h2 className="text-[15px] font-bold text-[#1f2924]">บอร์ดจัดอันดับความดี</h2>

            {myCareClassrooms.length > 1 ? (
              <button
                type="button"
                onClick={() => setScopeToAllCare((prev) => !prev)}
                title="สลับดูเฉพาะห้องที่เลือก หรือรวมทุกห้องที่ครูดูแล"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DCE3D7] bg-[#FAFBF8] px-2.5 py-0.5 text-[11px] font-bold text-[#1C573D] transition hover:border-[#2F7D5B]"
              >
                <Users size={11} aria-hidden="true" />
                <span>{scopeBadgeText}</span>
              </button>
            ) : (
              <span className="rounded-full bg-[#EAF6EF] px-2.5 py-0.5 text-[11px] font-bold text-[#1C573D]">
                {scopeBadgeText}
              </span>
            )}

            {currentPeriod?.isCurrent ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EC] px-2 py-0.5 text-[11px] font-bold text-[#1C573D]">
                <Flame size={10} aria-hidden="true" />
                <span>ปัจจุบัน</span>
              </span>
            ) : (
              <span className="rounded-full bg-[#FDF4E1] px-2 py-0.5 text-[11px] font-bold text-[#8B5312]">
                ย้อนหลัง
              </span>
            )}
          </div>
          <p className="text-xs text-[#75827a]">{currentPeriod?.label || '-'}</p>
        </div>

        {/* Period Tabs + Historical Arrows + Quick Links */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#e3e7e0] bg-[#f7f8f5] p-0.5">
            {(
              [
                { key: 'weekly', label: 'สัปดาห์' },
                { key: 'monthly', label: 'เดือน' },
                { key: 'term', label: 'ภาคเรียน' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setPeriodType(tab.key);
                  setHistoryIndex(0);
                }}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  periodType === tab.key
                    ? 'bg-[#1C342B] text-white shadow-2xs'
                    : 'text-[#5B6A5F] hover:text-[#1F2A22]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={safeHistoryIndex >= periodOptions.length - 1}
              onClick={() => setHistoryIndex(safeHistoryIndex + 1)}
              aria-label="ดูช่วงเวลาย้อนหลัง"
              title="ดูช่วงเวลาย้อนหลัง"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[#DCE3D7] bg-white text-[#1f2924] transition hover:border-[#2F7D5B] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={safeHistoryIndex <= 0}
              onClick={() => setHistoryIndex(Math.max(0, safeHistoryIndex - 1))}
              aria-label="ดูช่วงเวลาถัดไป"
              title="ดูช่วงเวลาถัดไป"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[#DCE3D7] bg-white text-[#1f2924] transition hover:border-[#2F7D5B] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
            {safeHistoryIndex > 0 ? (
              <button
                type="button"
                onClick={() => setHistoryIndex(0)}
                title="กลับช่วงเวลาปัจจุบัน"
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-bold text-[#2F7D5B] hover:bg-[#EAF6EF]"
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>ปัจจุบัน</span>
              </button>
            ) : null}
          </div>

          <Link
            to="/app/dashboard?view=behavior"
            className="inline-flex items-center rounded-full bg-[#1C342B] px-3 py-1 text-xs font-bold text-white transition hover:bg-[#244236]"
          >
            + ให้ดาว
          </Link>
          <Link
            to="/app/dashboard?view=behavior&tab=leaderboard"
            className="inline-flex items-center gap-0.5 text-xs font-bold text-[#2F7D5B] hover:underline"
          >
            <span>ดูบอร์ดเต็ม</span>
            <ChevronRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Body */}
      <div className="mt-4">
        {isLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-36 animate-pulse rounded-2xl border border-[#DCE3D7] bg-[#FAFBF8]" />
            ))}
          </div>
        ) : !hasAnyCurrentRecords ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-[#DCE3D7] bg-[#FAFBF8] px-4 py-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FDF4E1] text-[#D98B26]">
                <Star size={20} aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-[#1f2924]">ยังไม่มีบันทึกดาวความดีในช่วงเวลานี้</p>
                <p className="text-xs text-[#75827a]">
                  กดให้ดาวความดีในห้องเรียนหรือกดปุ่มย้อนหลังเพื่อดูอันดับงวดที่ผ่านมา
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {safeHistoryIndex < periodOptions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setHistoryIndex(safeHistoryIndex + 1)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#DCE3D7] bg-white px-3 py-1.5 text-xs font-bold text-[#1f2924] transition hover:border-[#2F7D5B]"
                >
                  <ChevronLeft size={13} aria-hidden="true" />
                  <span>ดูช่วงก่อนหน้า</span>
                </button>
              ) : null}
              <Link
                to="/app/dashboard?view=behavior"
                className="inline-flex items-center gap-1 rounded-xl bg-[#2F7D5B] px-3 py-1.5 text-xs font-bold text-white transition hover:brightness-105"
              >
                <span>ไปให้ดาวความดีเลย</span>
                <ChevronRight size={13} aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
            {/* Left: Compact 3-Step Elevated Podium (Style 2 Star & Medal Cards) */}
            <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-3 lg:col-span-7">
              {podiumSlots.map(({ item, rank }) => {
                if (!item) return null;
                const pct = Math.min(100, Math.max(0, Math.round((Math.max(0, item.displayScore) / topScore) * 100)));
                const isFirst = rank === 1;
                const isSecond = rank === 2;

                const orderClass = isFirst
                  ? 'order-1 sm:order-2'
                  : isSecond
                    ? 'order-2 sm:order-1'
                    : 'order-3 sm:order-3';
                const cardSkin = isFirst
                  ? 'border-2 border-[#E7BA4A] bg-gradient-to-b from-[#FFFDF2] via-[#FFF8DE] to-white shadow-xs'
                  : isSecond
                    ? 'border border-[#A8D5BE] bg-gradient-to-b from-[#F2FAF5] to-white'
                    : 'border border-[#E6C59C] bg-gradient-to-b from-[#FEF8F0] to-white';
                const avatarSkin = isFirst
                  ? 'bg-[#D98B26] text-white ring-2 ring-[#F6DF9F]'
                  : isSecond
                    ? 'bg-[#2F7D5B] text-white ring-2 ring-[#CFEAD9]'
                    : 'bg-[#B46927] text-white ring-2 ring-[#F4D9BA]';
                const barFill = isFirst ? 'bg-[#D98B26]' : isSecond ? 'bg-[#2F7D5B]' : 'bg-[#C47C34]';
                const pedestalFooter = isFirst
                  ? 'bg-[#F5C544] text-[#4E3405] py-2'
                  : isSecond
                    ? 'bg-[#CFEAD9] text-[#1C573D] py-1.5'
                    : 'bg-[#F4DDC0] text-[#784312] py-1';

                return (
                  <Link
                    key={item.student.id}
                    to="/app/dashboard?view=behavior&tab=leaderboard"
                    className={`flex flex-col overflow-hidden rounded-2xl transition hover:-translate-y-0.5 ${orderClass} ${cardSkin}`}
                  >
                    <div className="p-3 sm:p-3.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE3D7] bg-white px-2 py-0.5 text-[11px] font-bold text-[#1F2A22]">
                          {isFirst ? (
                            <Crown size={11} className="text-[#D98B26]" aria-hidden="true" />
                          ) : (
                            <Medal size={11} className={isSecond ? 'text-[#2F7D5B]' : 'text-[#B46927]'} aria-hidden="true" />
                          )}
                          <span>อันดับ {rank}</span>
                        </span>
                        <CompactTrendPill delta={item.rankDelta} hasPrev={hasPrevData} />
                      </div>

                      <div className="mt-2.5 flex items-center gap-2.5">
                        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-xs font-bold ${avatarSkin}`}>
                          {getStudentInitials(item.student.first_name, item.student.nickname)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-bold text-[#1f2924]">
                            {item.student.first_name} {item.student.last_name}
                          </p>
                          <p className="truncate text-[11px] text-[#5B6A5F]">
                            {item.badge || item.classroomName}
                          </p>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-baseline justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <Star size={14} className="fill-[#D98B26] text-[#D98B26]" aria-hidden="true" />
                          <span className="text-xl font-extrabold text-[#1C342B] tabular-nums">
                            {item.displayScore}
                          </span>
                          <span className="text-[11px] font-semibold text-[#5B6A5F]">ดาว</span>
                        </div>
                        <span className="text-[11px] text-[#75827a] tabular-nums">{item.entryCount} ครั้ง</span>
                      </div>

                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E6EBE2]">
                        <div className={`h-full rounded-full ${barFill}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className={`mt-auto px-2 text-center text-[11px] font-extrabold ${pedestalFooter}`}>
                      {isFirst ? 'แชมป์ประจำช่วง' : isSecond ? 'รองอันดับ 1' : 'รองอันดับ 2'}
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* Right: Ranks 4-7 Compact Star Cards + Summary Footer */}
            <div className="flex flex-col justify-between gap-2.5 lg:col-span-5">
              {nextFour.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {nextFour.map((item) => {
                    const pct = Math.min(
                      100,
                      Math.max(0, Math.round((Math.max(0, item.displayScore) / topScore) * 100)),
                    );
                    return (
                      <Link
                        key={item.student.id}
                        to="/app/dashboard?view=behavior&tab=leaderboard"
                        className="flex flex-col justify-between rounded-xl border border-[#DCE3D7] bg-[#FAFBF8] p-2.5 transition hover:border-[#D98B26] hover:bg-white"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="rounded-md border border-[#DCE3D7] bg-white px-1.5 py-0.5 text-[11px] font-bold text-[#465549] tabular-nums">
                            #{item.rank}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-xs font-extrabold text-[#B86E14] tabular-nums">
                            <Star size={11} className="fill-[#D98B26] text-[#D98B26]" aria-hidden="true" />
                            <span>{item.displayScore}</span>
                          </span>
                        </div>
                        <p className="mt-1.5 truncate text-xs font-bold text-[#1f2924]">
                          {item.student.first_name} {item.student.last_name}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between gap-1">
                          <span className="truncate text-[10.5px] text-[#75827a]">{item.classroomName}</span>
                          <CompactTrendPill delta={item.rankDelta} hasPrev={hasPrevData} />
                        </div>
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#E6EBE2]">
                          <div className="h-full rounded-full bg-[#D98B26]" style={{ width: `${pct}%` }} />
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center rounded-xl border border-[#DCE3D7] bg-[#FAFBF8] p-4 text-center text-xs text-[#75827a]">
                  แสดงผลอันดับทั้งหมดที่มีข้อมูลแล้ว
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5EAE2] bg-[#FAFBF8] px-3 py-2 text-xs">
                <span className="font-medium text-[#5B6A5F] tabular-nums">
                  บันทึกช่วงนี้ <strong className="text-[#1f2924]">{totalEntries}</strong> ครั้ง · รวม{' '}
                  <strong className="text-[#1C573D]">{totalDisplayStars}</strong> ดาว
                </span>
                <Link
                  to="/app/dashboard?view=behavior&tab=leaderboard"
                  className="font-bold text-[#2F7D5B] hover:underline"
                >
                  ดูครบทุกคน &amp; พิมพ์เกียรติบัตร ›
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
