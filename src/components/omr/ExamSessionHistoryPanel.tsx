import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  DatabaseZap,
  Download,
  History,
  Lock,
  MessageSquarePlus,
  MonitorPlay,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  Square,
  StopCircle,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { computeEffectiveExamScore, roundScoreTo2Decimals } from '../../lib/examReadiness';
import {
  bulkDeleteOnlineExamSessions,
  fetchOnlineExamSubmissions,
  formatThaiDateTimeShort,
  formatViolationEventLabel,
  isExamViolationEvent,
  markSubmissionsSynced,
  matchesExamSetSession,
  pushProctorToBehaviorRecords,
  resolveExamSecurityConfig,
  saveTeacherProctorNote,
  summarizeSessionHistoryMetrics,
  teacherUnlockExamSubmission,
  updateOnlineExamSessionState,
  type OnlineExamSessionSummary,
  type OnlineExamSubmissionRecord,
} from '../../lib/hybridExamService';
import type { AppSessionContext } from '../../types/core';
import type { AnswerSheetConfig, ExamScoreBand } from '../../types/omr';
import type { OmrAssessmentOption } from './OmrScanner';

export interface ExamSessionHistoryPanelProps {
  config: AnswerSheetConfig;
  session: AppSessionContext | null;
  classrooms: Array<{ id: string; name: string }>;
  assessments: OmrAssessmentOption[];
  selectedAssessmentId: string | null;
  onSelectAssessment: (id: string | null) => void;
  onCreateAssessment: (params: {
    title: string;
    subjectName: string;
    maxScore: number;
    category?: ExamScoreBand;
  }) => Promise<string | null>;
  onBatchSaveScores: (
    entries: Array<{ studentId: string; score: number; note: string }>,
    assessmentId: string,
  ) => Promise<boolean>;
  sessions: OnlineExamSessionSummary[];
  isLoading: boolean;
  activeSessionId?: string | null;
  onRefresh: () => Promise<void> | void;
  onOpenControlRoom: (item: OnlineExamSessionSummary) => void;
  onSessionDeleted?: (deletedIds: string[]) => void;
  onSessionStatusChanged?: (sessionId: string, nextStatus: 'active' | 'closed') => void;
  defaultScope?: 'this_exam' | 'all_exams';
  compactEmptyState?: boolean;
  onQuickLaunchOnline?: () => void;
}

type HistoryModeFilter = 'all' | 'mobile_exam' | 'live_quiz';
type HistoryAuditFilter = 'all' | 'unsynced' | 'flagged' | 'unlocked';
type ModalStudentFilter = 'all' | 'unsynced' | 'flagged' | 'unlocked';

function csvEscapeCell(value: unknown): string {
  const raw = String(value ?? '');
  const sanitized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${sanitized.replace(/"/g, '""')}"`;
}

function GradebookStatusBadge({ item }: { item: OnlineExamSessionSummary }) {
  if (item.synced_count > 0 && item.unsynced_eligible_count === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f4ec] px-2.5 py-0.5 text-[10px] font-extrabold text-[#1c573d]">
        <CheckCircle2 size={11} aria-hidden="true" />
        <span>นำเข้า ปพ.5 ครบแล้ว ({item.synced_count}/{item.submitted_count || item.participant_count})</span>
      </span>
    );
  }
  if (item.synced_count > 0 && item.unsynced_eligible_count > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900">
        <DatabaseZap size={11} aria-hidden="true" />
        <span>นำเข้าบางส่วน ({item.synced_count}) · รอนำเข้า {item.unsynced_eligible_count}</span>
      </span>
    );
  }
  if (item.unsynced_eligible_count > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-800">
        <DatabaseZap size={11} aria-hidden="true" />
        <span>ยังไม่ได้นำเข้า ปพ.5 (รอ {item.unsynced_eligible_count} คน)</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
      <span>ยังไม่มีรายการพร้อมนำเข้า</span>
    </span>
  );
}

export function ExamSessionHistoryPanel({
  config,
  session,
  classrooms,
  assessments,
  selectedAssessmentId,
  onSelectAssessment,
  onCreateAssessment,
  onBatchSaveScores,
  sessions,
  isLoading,
  activeSessionId,
  onRefresh,
  onOpenControlRoom,
  onSessionDeleted,
  onSessionStatusChanged,
  defaultScope = 'this_exam',
  compactEmptyState = false,
  onQuickLaunchOnline,
}: ExamSessionHistoryPanelProps) {
  const [scope, setScope] = useState<'this_exam' | 'all_exams'>(defaultScope);
  const [modeFilter, setModeFilter] = useState<HistoryModeFilter>('all');
  const [auditFilter, setAuditFilter] = useState<HistoryAuditFilter>('all');
  const [auditSession, setAuditSession] = useState<OnlineExamSessionSummary | null>(null);
  const [bulkSelectMode, setBulkSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [isBulkWorking, setIsBulkWorking] = useState(false);
  const [confirmDeleteTargets, setConfirmDeleteTargets] = useState<
    OnlineExamSessionSummary[] | null
  >(null);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);

  const classroomNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const room of classrooms) {
      map.set(room.id, room.name);
    }
    return map;
  }, [classrooms]);

  const thisExamSessions = useMemo(
    () =>
      sessions.filter((item) =>
        matchesExamSetSession(item, {
          templateId: config.id || null,
          assessmentId: selectedAssessmentId || config.assessmentId || null,
          title: config.title,
          subjectName: config.subjectName,
        }),
      ),
    [sessions, config.id, config.assessmentId, config.title, config.subjectName, selectedAssessmentId],
  );

  const scopedSessions = scope === 'this_exam' ? thisExamSessions : sessions;
  const kpi = useMemo(() => summarizeSessionHistoryMetrics(scopedSessions), [scopedSessions]);

  const filteredSessions = useMemo(() => {
    return scopedSessions.filter((item) => {
      if (modeFilter !== 'all' && item.mode !== modeFilter) return false;
      if (auditFilter === 'unsynced' && item.unsynced_eligible_count === 0) return false;
      if (auditFilter === 'flagged' && item.suspended_count === 0 && item.warned_count === 0) {
        return false;
      }
      if (auditFilter === 'unlocked' && item.unlocked_count === 0) return false;
      return true;
    });
  }, [scopedSessions, modeFilter, auditFilter]);

  useEffect(() => {
    if (!auditSession) return;
    const latest = sessions.find((s) => s.id === auditSession.id);
    if (latest && latest !== auditSession) {
      setAuditSession(latest);
    }
  }, [sessions, auditSession]);

  const workspaceIdForActions = session?.workspace?.id || '';
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const emptyScopedSessions = useMemo(
    () => scopedSessions.filter((s) => s.participant_count === 0),
    [scopedSessions],
  );
  const selectedSessions = useMemo(
    () => scopedSessions.filter((s) => selectedIdSet.has(s.id)),
    [scopedSessions, selectedIdSet],
  );

  const toggleSelectSession = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleToggleRoomStatus = async (item: OnlineExamSessionSummary) => {
    const nextStatus = item.status === 'closed' ? 'active' : 'closed';
    setBusyActionId(item.id);
    try {
      await updateOnlineExamSessionState({
        sessionId: item.id,
        workspaceId: session?.workspace?.id || item.workspace_id || '',
        pinCode: item.pin_code,
        status: nextStatus,
        isLocalFallback: item.is_local_fallback,
      });
      onSessionStatusChanged?.(item.id, nextStatus);
      setPanelNotice(
        nextStatus === 'closed'
          ? `ปิดห้องสอบ PIN ${item.pin_code} เรียบร้อยแล้ว`
          : `เปิดรับคำตอบห้อง PIN ${item.pin_code} อีกครั้งแล้ว`,
      );
      void onRefresh();
    } finally {
      setBusyActionId(null);
    }
  };

  const handleBulkCloseSelected = async () => {
    const openTargets = selectedSessions.filter((s) => s.status !== 'closed');
    if (openTargets.length === 0) return;
    setIsBulkWorking(true);
    try {
      await Promise.all(
        openTargets.map((item) =>
          updateOnlineExamSessionState({
            sessionId: item.id,
            workspaceId: workspaceIdForActions || item.workspace_id || '',
            pinCode: item.pin_code,
            status: 'closed',
            isLocalFallback: item.is_local_fallback,
          }),
        ),
      );
      for (const item of openTargets) {
        onSessionStatusChanged?.(item.id, 'closed');
      }
      setPanelNotice(`ปิดห้องสอบที่เลือกจำนวน ${openTargets.length} ห้องเรียบร้อยแล้ว`);
      setSelectedIds([]);
      setBulkSelectMode(false);
      void onRefresh();
    } finally {
      setIsBulkWorking(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTargets || confirmDeleteTargets.length === 0) return;
    setIsBulkWorking(true);
    try {
      const targetWs = workspaceIdForActions || confirmDeleteTargets[0]?.workspace_id || '';
      const res = await bulkDeleteOnlineExamSessions({
        workspaceId: targetWs,
        sessions: confirmDeleteTargets.map((s) => ({
          id: s.id,
          pin_code: s.pin_code,
          is_local_fallback: s.is_local_fallback,
        })),
      });
      if (res.ok) {
        const deletedIds = confirmDeleteTargets.map((s) => s.id);
        if (auditSession && deletedIds.includes(auditSession.id)) {
          setAuditSession(null);
        }
        onSessionDeleted?.(deletedIds);
        setSelectedIds((prev) => prev.filter((id) => !deletedIds.includes(id)));
        setBulkSelectMode(false);
        setConfirmDeleteTargets(null);
        setPanelNotice(
          `ลบห้องสอบจำนวน ${res.deletedCount} ห้องเรียบร้อยแล้ว (คะแนนที่นำเข้า ปพ.5 ไปแล้วยังคงอยู่ครบ)`,
        );
        void onRefresh();
      } else {
        setPanelNotice(res.error || 'ไม่สามารถลบห้องสอบได้');
      }
    } finally {
      setIsBulkWorking(false);
    }
  };

  return (
    <section
      className="exam-bento-card p-4 sm:p-5 space-y-4"
      aria-labelledby="exam-history-heading"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#bfe0cd] bg-[#eaf5ef] text-[#1c573d]">
            <History size={16} aria-hidden="true" />
          </span>
          <div>
            <h3 id="exam-history-heading" className="text-sm font-extrabold text-[#1f2924]">
              ประวัติการเปิดสอบออนไลน์ &amp; ควิซสด
            </h3>
            <p className="text-xs font-medium text-[#75827a]">
              ตรวจสอบย้อนหลังว่านักเรียนได้กี่คะแนน นำเข้า ปพ.5 หรือยัง พบแจ้งเตือน/โกงข้อใด และครูเปิดสิทธิ์ให้สอบต่อหรือไม่
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-[#f2f4ef] p-1 text-[11px] font-extrabold">
            <button
              type="button"
              onClick={() => setScope('this_exam')}
              className={`rounded-full px-3 py-1 transition ${
                scope === 'this_exam'
                  ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                  : 'text-[#5b6a5f] hover:text-[#1f2924]'
              }`}
            >
              เฉพาะชุดข้อสอบนี้ ({thisExamSessions.length})
            </button>
            <button
              type="button"
              onClick={() => setScope('all_exams')}
              className={`rounded-full px-3 py-1 transition ${
                scope === 'all_exams'
                  ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                  : 'text-[#5b6a5f] hover:text-[#1f2924]'
              }`}
            >
              ทุกชุดในโรงเรียน ({sessions.length})
            </button>
          </div>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void onRefresh()}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-[#fafbf9] px-3 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee] disabled:opacity-50"
          >
            <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} aria-hidden="true" />
            <span>รีเฟรช</span>
          </button>

          {emptyScopedSessions.length > 0 ? (
            <button
              type="button"
              disabled={isBulkWorking}
              onClick={() => setConfirmDeleteTargets(emptyScopedSessions)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 text-[11px] font-extrabold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              title="ลบเฉพาะห้องที่ยังไม่มีนักเรียนเข้าสอบ (0 คน)"
            >
              <Trash2 size={12} aria-hidden="true" />
              <span>ลบห้องว่าง ({emptyScopedSessions.length})</span>
            </button>
          ) : null}

          {scopedSessions.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setBulkSelectMode((prev) => !prev);
                setSelectedIds([]);
              }}
              className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-bold transition ${
                bulkSelectMode
                  ? 'bg-[#1c342b] text-white'
                  : 'border border-[#dce3d7] bg-white text-[#1f2924] hover:bg-[#f0f3ee]'
              }`}
            >
              <CheckSquare size={12} aria-hidden="true" />
              <span>{bulkSelectMode ? 'เสร็จสิ้น' : 'จัดการหลายห้อง'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {panelNotice ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-900">
          <span>{panelNotice}</span>
          <button type="button" onClick={() => setPanelNotice(null)} className="underline">
            ปิด
          </button>
        </div>
      ) : null}

      {bulkSelectMode && scopedSessions.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#dce6dc] bg-[#f4f9f5] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-extrabold text-[#1c342b] pr-1">
              เลือกแล้ว {selectedIds.length} ห้อง:
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === filteredSessions.length && filteredSessions.length > 0
                    ? []
                    : filteredSessions.map((s) => s.id),
                )
              }
              className="rounded-full border border-[#dce3d7] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee]"
            >
              {selectedIds.length === filteredSessions.length && filteredSessions.length > 0
                ? 'ยกเลิกทั้งหมด'
                : `เลือกทั้งหมด (${filteredSessions.length})`}
            </button>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  filteredSessions.filter((s) => s.participant_count === 0).map((s) => s.id),
                )
              }
              className="rounded-full border border-[#dce3d7] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee]"
            >
              เลือกห้องว่าง ({filteredSessions.filter((s) => s.participant_count === 0).length})
            </button>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  filteredSessions.filter((s) => s.status === 'closed').map((s) => s.id),
                )
              }
              className="rounded-full border border-[#dce3d7] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee]"
            >
              เลือกที่ปิดแล้ว ({filteredSessions.filter((s) => s.status === 'closed').length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isBulkWorking || !selectedSessions.some((s) => s.status !== 'closed')}
              onClick={() => void handleBulkCloseSelected()}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3 text-[11px] font-extrabold text-amber-900 hover:bg-amber-100 disabled:opacity-45"
            >
              <StopCircle size={12} aria-hidden="true" />
              <span>ปิดห้องที่เลือก</span>
            </button>
            <button
              type="button"
              disabled={isBulkWorking || selectedSessions.length === 0}
              onClick={() => setConfirmDeleteTargets(selectedSessions)}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-rose-600 px-3 text-[11px] font-extrabold text-white hover:bg-rose-700 disabled:opacity-45"
            >
              <Trash2 size={12} aria-hidden="true" />
              <span>ลบที่เลือก ({selectedSessions.length})</span>
            </button>
          </div>
        </div>
      ) : null}

      {compactEmptyState && scope === 'this_exam' && thisExamSessions.length === 0 && !isLoading ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-[#dce3d7] bg-[#fafbf9] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs">
            <p className="font-bold text-[#1f2924]">
              ข้อสอบชุด "{config.title || 'ชุดนี้'}" ยังไม่เคยเปิดสอบผ่านมือถือหรือควิซสด
            </p>
            <p className="mt-0.5 font-medium text-[#75827a]">
              {sessions.length > 0
                ? `คุณสามารถสลับแท็บ "ทุกชุดในโรงเรียน (${sessions.length})" ด้านบนเพื่อดูประวัติย้อนหลังของชุดอื่นได้`
                : 'เมื่อเปิดสอบออนไลน์ครั้งแรก ประวัติคะแนน สถานะ ปพ.5 และบันทึกทุจริตจะแสดงที่นี่ทันที'}
            </p>
          </div>
          {onQuickLaunchOnline ? (
            <button
              type="button"
              onClick={onQuickLaunchOnline}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-4 text-xs font-extrabold text-white hover:brightness-105"
            >
              <Play size={13} aria-hidden="true" />
              <span>เปิดสอบออนไลน์</span>
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {/* 4 KPI Summary Tiles */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#e7ece4] bg-[#fafbf9] px-3.5 py-2.5">
              <p className="text-[11px] font-bold text-[#75827a]">รอบที่เปิดสอบ</p>
              <p className="mt-0.5 text-lg font-black text-[#1f2924]">{kpi.totalSessions} รอบ</p>
              <p className="text-[10px] font-semibold text-[#5c6861]">
                มือถือ {kpi.mobileCount} · ควิซสด {kpi.liveQuizCount} · เปิดอยู่ {kpi.openCount}
              </p>
            </div>
            <div className="rounded-2xl border border-[#e7ece4] bg-[#fafbf9] px-3.5 py-2.5">
              <p className="text-[11px] font-bold text-[#75827a]">นำเข้า ปพ.5 แล้ว</p>
              <p className="mt-0.5 text-lg font-black text-[#1c573d]">
                {kpi.totalSynced} <span className="text-xs font-bold text-[#5c6861]">/ {kpi.totalParticipants} คน</span>
              </p>
              <p className="text-[10px] font-semibold text-[#5c6861]">
                {kpi.unsyncedSessionsCount > 0
                  ? `มี ${kpi.unsyncedSessionsCount} รอบที่ยังรอนำเข้าคะแนน`
                  : 'ยังไม่มีรอบค้างนำเข้าคะแนน'}
              </p>
            </div>
            <div className="rounded-2xl border border-[#e7ece4] bg-[#fafbf9] px-3.5 py-2.5">
              <p className="text-[11px] font-bold text-[#75827a]">แจ้งเตือน &amp; ระงับสิทธิ์</p>
              <p className={`mt-0.5 text-lg font-black ${kpi.totalSuspended > 0 ? 'text-rose-700' : 'text-[#1f2924]'}`}>
                ระงับ {kpi.totalSuspended} คน
              </p>
              <p className="text-[10px] font-semibold text-[#5c6861]">
                แจ้งเตือนสะสม {kpi.totalWarned} คน
              </p>
            </div>
            <div className="rounded-2xl border border-[#e7ece4] bg-[#fafbf9] px-3.5 py-2.5">
              <p className="text-[11px] font-bold text-[#75827a]">ครูเปิดสิทธิ์สอบต่อ</p>
              <p className="mt-0.5 text-lg font-black text-[#1d4ed8]">{kpi.totalUnlockedStudents} คน</p>
              <p className="text-[10px] font-semibold text-[#5c6861]">
                กด "ดูรายงานย้อนหลัง" เพื่อตรวจรายละเอียดรายคน
              </p>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[#eff2ec] py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'ทุกโหมด' },
                  { id: 'mobile_exam', label: 'สอบมือถือ' },
                  { id: 'live_quiz', label: 'ควิซสด' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setModeFilter(m.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                    modeFilter === m.id
                      ? 'bg-[#1c342b] text-white'
                      : 'bg-[#f4f6f2] text-[#4c5751] hover:bg-[#e8ede5]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'ทั้งหมด' },
                  { id: 'unsynced', label: 'ยังไม่นำเข้า ปพ.5' },
                  { id: 'flagged', label: 'มีเตือน/ระงับสิทธิ์' },
                  { id: 'unlocked', label: 'ครูเคยเปิดสิทธิ์' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAuditFilter(f.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                    auditFilter === f.id
                      ? 'bg-[#2f7d5b] text-white'
                      : 'bg-white text-[#4c5751] ring-1 ring-[#dce3d7] hover:bg-[#f4f6f2]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Session Cards List */}
          {isLoading && filteredSessions.length === 0 ? (
            <div className="rounded-2xl border border-[#e7ece4] bg-[#fafbf9] p-6 text-center text-xs font-semibold text-[#75827a]">
              กำลังโหลดประวัติการเปิดสอบ...
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#dce3d7] bg-[#fafbf9] p-6 text-center text-xs font-semibold text-[#75827a]">
              ไม่พบรอบการเปิดสอบที่ตรงกับตัวกรองที่เลือก
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredSessions.map((item) => {
                const isSelected = activeSessionId === item.id;
                const isChecked = selectedIdSet.has(item.id);
                const busyThis = busyActionId === item.id;
                const roomLabel = item.classroom_id ? classroomNameMap.get(item.classroom_id) : null;
                const liveSettings = item.exam_payload?.liveQuizSettings;
                const securityCfg = item.exam_payload?.examSecurity;
                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border p-3.5 transition ${
                      isChecked
                        ? 'border-[#1c342b] bg-[#eff7f2] ring-2 ring-[#1c342b]/15'
                        : isSelected
                          ? 'border-[#2f7d5b] bg-[#f4faf6] ring-2 ring-[#2f7d5b]/15'
                          : 'border-[#e5e8e1] bg-[#fafbf9] hover:border-[#bfe0cd] hover:bg-white'
                    }`}
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {bulkSelectMode ? (
                          <button
                            type="button"
                            onClick={() => toggleSelectSession(item.id)}
                            aria-label={isChecked ? `ยกเลิกเลือก ${item.pin_code}` : `เลือก ${item.pin_code}`}
                            className="mt-0.5 shrink-0 text-[#1c342b]"
                          >
                            {isChecked ? (
                              <CheckSquare size={18} aria-hidden="true" />
                            ) : (
                              <Square size={18} className="text-[#8a948e]" aria-hidden="true" />
                            )}
                          </button>
                        ) : null}
                        <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-lg bg-[#1c342b] px-2 py-0.5 font-mono text-xs font-black tracking-wider text-white">
                            {item.pin_code}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              item.mode === 'live_quiz'
                                ? 'bg-[#ede9fe] text-[#6d28d9]'
                                : 'bg-[#eaf4ff] text-[#1d4ed8]'
                            }`}
                          >
                            {item.mode === 'live_quiz' ? (
                              <MonitorPlay size={11} aria-hidden="true" />
                            ) : (
                              <Smartphone size={11} aria-hidden="true" />
                            )}
                            <span>{item.mode === 'live_quiz' ? 'ควิซสด' : 'สอบบนมือถือ'}</span>
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              item.status === 'closed'
                                ? 'bg-slate-200/80 text-slate-700'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {item.status === 'closed' ? 'ปิดห้องแล้ว' : 'กำลังเปิด'}
                          </span>
                          {roomLabel ? (
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#4c5751] ring-1 ring-[#e5e8e1]">
                              {roomLabel}
                            </span>
                          ) : null}
                          <span className="truncate text-sm font-extrabold text-[#1f2924]">
                            {item.title}
                          </span>
                          {liveSettings?.shuffleQuestions ? (
                            <span className="rounded-full bg-[#e6f4ec] px-2 py-0.5 text-[10px] font-bold text-[#1c573d]">
                              สลับโจทย์
                            </span>
                          ) : null}
                          {liveSettings?.shuffleChoices ? (
                            <span className="rounded-full bg-[#e6f4ec] px-2 py-0.5 text-[10px] font-bold text-[#1c573d]">
                              สลับตัวเลือก
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-[#5c6861]">
                          <span>เปิดเมื่อ {formatThaiDateTimeShort(item.created_at)}</span>
                          {(item.available_from ||
                            item.available_until ||
                            securityCfg?.availableFrom ||
                            securityCfg?.availableUntil) ? (
                            <span>
                              · ห้วงเวลา{' '}
                              {formatThaiDateTimeShort(
                                item.available_from || securityCfg?.availableFrom,
                              )}{' '}
                              –{' '}
                              {formatThaiDateTimeShort(
                                item.available_until || securityCfg?.availableUntil,
                              )}
                            </span>
                          ) : null}
                          <span>
                            · เข้าสอบ {item.participant_count} คน (ส่งแล้ว {item.submitted_count} คน)
                          </span>
                          {item.avg_score !== null ? (
                            <span className="font-bold text-[#1c573d]">
                              · เฉลี่ย {item.avg_score} / {item.max_score} คะแนน
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <GradebookStatusBadge item={item} />

                          {item.suspended_count === 0 &&
                          item.warned_count === 0 &&
                          item.unlocked_count === 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200/70">
                              ความซื่อสัตย์ปกติ
                            </span>
                          ) : null}
                          {item.suspended_count > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-black text-white">
                              <ShieldAlert size={11} aria-hidden="true" />
                              <span>ถูกระงับ {item.suspended_count} คน</span>
                            </span>
                          ) : null}
                          {item.warned_count > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black text-slate-950">
                              <span>แจ้งเตือน {item.warned_count} คน</span>
                            </span>
                          ) : null}
                          {item.unlocked_count > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-extrabold text-sky-900">
                              <Unlock size={10} aria-hidden="true" />
                              <span>ครูเปิดสิทธิ์แล้ว {item.unlocked_count} คน</span>
                            </span>
                          ) : null}
                        </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAuditSession(item)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#1c342b] px-3.5 text-xs font-extrabold text-white shadow-2xs transition hover:bg-[#2f7d5b]"
                        >
                          <Users size={13} aria-hidden="true" />
                          <span>ดูรายงานย้อนหลัง</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenControlRoom(item)}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#1f2924] transition hover:bg-[#f0f3ee]"
                        >
                          <span>{isSelected ? 'กำลังคุมห้องนี้อยู่' : 'เปิดคุมห้องนี้'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyThis}
                          onClick={() => void handleToggleRoomStatus(item)}
                          className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-bold transition disabled:opacity-50 ${
                            item.status === 'closed'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          }`}
                          title={item.status === 'closed' ? 'เปิดห้องนี้ให้นักเรียนเข้าทำอีกครั้ง' : 'ปิดห้องสอบนี้ทันที'}
                        >
                          {item.status === 'closed' ? (
                            <>
                              <Play size={12} aria-hidden="true" />
                              <span>เปิดอีกครั้ง</span>
                            </>
                          ) : (
                            <>
                              <StopCircle size={12} aria-hidden="true" />
                              <span>ปิดห้อง</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isBulkWorking}
                          onClick={() => setConfirmDeleteTargets([item])}
                          aria-label={`ลบห้องสอบ ${item.pin_code}`}
                          title="ลบห้องสอบนี้ออกจากประวัติ"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-rose-200 bg-white text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {auditSession ? (
        <ExamSessionAuditModal
          sessionSummary={auditSession}
          workspaceSession={session}
          config={config}
          classroomName={
            auditSession.classroom_id ? classroomNameMap.get(auditSession.classroom_id) || null : null
          }
          assessments={assessments}
          selectedAssessmentId={selectedAssessmentId || auditSession.assessment_id || null}
          onSelectAssessment={onSelectAssessment}
          onCreateAssessment={onCreateAssessment}
          onBatchSaveScores={onBatchSaveScores}
          onRefreshParent={onRefresh}
          onToggleRoomStatus={() => void handleToggleRoomStatus(auditSession)}
          onRequestDeleteSession={() => setConfirmDeleteTargets([auditSession])}
          isTogglingStatus={busyActionId === auditSession.id}
          onOpenControlRoom={() => {
            const target = auditSession;
            setAuditSession(null);
            onOpenControlRoom(target);
          }}
          onClose={() => setAuditSession(null)}
        />
      ) : null}

      {confirmDeleteTargets && confirmDeleteTargets.length > 0 ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="ยืนยันการลบห้องสอบ"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => !isBulkWorking && setConfirmDeleteTargets(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-[#dce3d7] bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-rose-100 text-rose-700">
                <Trash2 size={20} aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <h3 className="font-display text-lg font-black text-[#1f2924]">
                  ยืนยันลบห้องสอบ {confirmDeleteTargets.length} ห้องหรือไม่?
                </h3>
                <p className="text-xs font-medium leading-relaxed text-[#5c6861]">
                  {(() => {
                    const totalSubs = confirmDeleteTargets.reduce(
                      (sum, item) => sum + (item.participant_count || 0),
                      0,
                    );
                    return totalSubs > 0
                      ? `มีข้อมูลผู้เข้าสอบในห้องที่เลือกรวม ${totalSubs} คน — การลบจะล้างห้องสอบและบันทึกการตอบในห้องนั้นออกถาวร (เฉพาะคะแนนที่นำเข้า ปพ.5 ไปแล้วยังคงอยู่ครบในสมุดคะแนน)`
                      : 'ห้องสอบที่เลือกเป็นห้องว่าง (ยังไม่มีผู้เข้าสอบ) สามารถลบออกได้ทันทีโดยไม่กระทบคะแนนนักเรียน';
                  })()}
                </p>
              </div>
            </div>

            <div className="max-h-32 overflow-y-auto rounded-2xl border border-[#eef1eb] bg-[#fafbf9] p-3 text-xs space-y-1">
              {confirmDeleteTargets.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 font-semibold">
                  <span className="truncate text-[#1f2924]">
                    <span className="font-mono font-black text-[#1c342b]">{t.pin_code}</span> · {t.title}
                  </span>
                  <span className="shrink-0 text-[11px] text-[#75827a]">
                    {t.participant_count} คน
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isBulkWorking}
                onClick={() => setConfirmDeleteTargets(null)}
                className="inline-flex h-10 items-center justify-center rounded-full border border-[#dce3d7] bg-white px-4 text-xs font-bold text-[#4c5751] hover:bg-[#f0f3ee] disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isBulkWorking}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-rose-600 px-5 text-xs font-black text-white shadow-sm hover:bg-rose-700 disabled:opacity-50"
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>{isBulkWorking ? 'กำลังลบ...' : `ยืนยันลบ (${confirmDeleteTargets.length})`}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

interface ExamSessionAuditModalProps {
  sessionSummary: OnlineExamSessionSummary;
  workspaceSession: AppSessionContext | null;
  config: AnswerSheetConfig;
  classroomName: string | null;
  assessments: OmrAssessmentOption[];
  selectedAssessmentId: string | null;
  onSelectAssessment: (id: string | null) => void;
  onCreateAssessment: (params: {
    title: string;
    subjectName: string;
    maxScore: number;
    category?: ExamScoreBand;
  }) => Promise<string | null>;
  onBatchSaveScores: (
    entries: Array<{ studentId: string; score: number; note: string }>,
    assessmentId: string,
  ) => Promise<boolean>;
  onRefreshParent: () => Promise<void> | void;
  onToggleRoomStatus: () => void;
  onRequestDeleteSession: () => void;
  isTogglingStatus: boolean;
  onOpenControlRoom: () => void;
  onClose: () => void;
}

function ExamSessionAuditModal({
  sessionSummary,
  workspaceSession,
  config,
  classroomName,
  assessments,
  selectedAssessmentId,
  onSelectAssessment,
  onCreateAssessment,
  onBatchSaveScores,
  onRefreshParent,
  onToggleRoomStatus,
  onRequestDeleteSession,
  isTogglingStatus,
  onOpenControlRoom,
  onClose,
}: ExamSessionAuditModalProps) {
  const [submissions, setSubmissions] = useState<OnlineExamSubmissionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [studentFilter, setStudentFilter] = useState<ModalStudentFilter>('all');
  const [expandedTimelineIds, setExpandedTimelineIds] = useState<Record<string, boolean>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busySubId, setBusySubId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const workspaceId = workspaceSession?.workspace?.id || sessionSummary.workspace_id || '';
  const maxViolations =
    sessionSummary.max_violations ??
    sessionSummary.exam_payload?.examSecurity?.maxViolations ??
    2;

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchOnlineExamSubmissions({
        sessionId: sessionSummary.id,
        workspaceId,
        pinCode: sessionSummary.pin_code,
        isLocalFallback: sessionSummary.is_local_fallback,
      });
      setSubmissions(list);
    } finally {
      setLoading(false);
    }
  }, [sessionSummary.id, sessionSummary.pin_code, sessionSummary.is_local_fallback, workspaceId]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const filteredSubmissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions.filter((s) => {
      if (q) {
        const hay = `${s.student_code || ''} ${s.student_name} ${s.nickname || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (studentFilter === 'unsynced') {
        const eligible =
          Boolean(s.student_id) &&
          !s.synced_to_gradebook &&
          s.proctor_status !== 'suspended' &&
          (sessionSummary.mode === 'live_quiz' ||
            Boolean(s.submitted_at) ||
            sessionSummary.status === 'closed');
        if (!eligible) return false;
      } else if (studentFilter === 'flagged') {
        if (s.proctor_status === 'active' && (s.violation_count || 0) === 0) return false;
      } else if (studentFilter === 'unlocked') {
        if ((s.unlock_count || 0) === 0) return false;
      }
      return true;
    });
  }, [submissions, search, studentFilter, sessionSummary.mode, sessionSummary.status]);

  const handleUnlock = async (sub: OnlineExamSubmissionRecord, resetAnswers: boolean) => {
    setBusySubId(sub.id);
    try {
      const res = await teacherUnlockExamSubmission({
        workspaceId,
        sessionId: sessionSummary.id,
        pinCode: sessionSummary.pin_code,
        submission: sub,
        resetAnswers,
        teacherNote: noteDrafts[sub.id],
        isLocalFallback: sessionSummary.is_local_fallback,
      });
      if (res.ok) {
        setFeedbackMsg(
          resetAnswers
            ? `เปิดสิทธิ์ให้ ${sub.student_name} เริ่มทำข้อสอบใหม่แล้ว`
            : `เปิดสิทธิ์ให้ ${sub.student_name} ทำข้อสอบต่อแล้ว`,
        );
        await loadSubmissions();
        await onRefreshParent();
      } else {
        setFeedbackMsg(res.error || 'ไม่สามารถเปิดสิทธิ์ได้');
      }
    } finally {
      setBusySubId(null);
    }
  };

  const handleSaveNote = async (sub: OnlineExamSubmissionRecord) => {
    const clean = (noteDrafts[sub.id] || '').trim();
    if (!clean) return;
    setBusySubId(sub.id);
    try {
      const res = await saveTeacherProctorNote({
        workspaceId,
        sessionId: sessionSummary.id,
        pinCode: sessionSummary.pin_code,
        submission: sub,
        teacherNote: clean,
        isLocalFallback: sessionSummary.is_local_fallback,
      });
      if (res.ok) {
        setNoteDrafts((prev) => ({ ...prev, [sub.id]: '' }));
        setFeedbackMsg(`บันทึกหมายเหตุพฤติกรรมของ ${sub.student_name} เรียบร้อยแล้ว`);
        await loadSubmissions();
      } else {
        setFeedbackMsg(res.error || 'ไม่สามารถบันทึกหมายเหตุได้');
      }
    } finally {
      setBusySubId(null);
    }
  };

  const handlePushBehavior = async (sub: OnlineExamSubmissionRecord) => {
    setBusySubId(sub.id);
    try {
      const customNote = (noteDrafts[sub.id] || '').trim();
      const res = await pushProctorToBehaviorRecords({
        workspaceId,
        sessionId: sessionSummary.id,
        pinCode: sessionSummary.pin_code,
        sessionTitle: sessionSummary.title,
        recordedBy: workspaceSession?.profile?.id || null,
        submission: sub,
        customDescription: customNote || undefined,
        isLocalFallback: sessionSummary.is_local_fallback,
      });
      if (res.ok) {
        setFeedbackMsg(`บันทึกพฤติกรรมของ ${sub.student_name} ลงสมุดพฤติกรรมแล้ว`);
        await loadSubmissions();
      } else {
        setFeedbackMsg(res.error || 'ไม่สามารถส่งไปสมุดพฤติกรรมได้');
      }
    } finally {
      setBusySubId(null);
    }
  };

  const handleImportScores = async () => {
    const eligibleSubs = submissions.filter(
      (s) =>
        Boolean(s.student_id) &&
        s.proctor_status !== 'suspended' &&
        (sessionSummary.mode === 'live_quiz' ||
          Boolean(s.submitted_at) ||
          sessionSummary.status === 'closed'),
    );
    if (eligibleSubs.length === 0) {
      setFeedbackMsg(
        'ยังไม่มีผู้เข้าสอบที่พร้อมนำเข้าสมุดคะแนน (ต้องจับคู่รายชื่อห้อง ไม่ถูกระงับสิทธิ์ และส่งคำตอบหรือปิดห้องแล้ว)',
      );
      return;
    }

    setIsSyncing(true);
    try {
      let targetAssessmentId = selectedAssessmentId;
      if (!targetAssessmentId) {
        const effectiveMax = Math.max(
          0.05,
          sessionSummary.max_score || sessionSummary.exam_payload?.totalScore || config.totalScore || 10,
        );
        targetAssessmentId = await onCreateAssessment({
          title: sessionSummary.title || config.title || 'แบบทดสอบออนไลน์',
          subjectName: sessionSummary.subject_name || config.subjectName || 'วิชาทั่วไป',
          maxScore: effectiveMax,
          category: config.scoreCategory,
        });
        if (!targetAssessmentId) {
          setFeedbackMsg('ยังไม่ได้เลือกช่องคะแนน ปพ.5 สำหรับนำเข้า');
          return;
        }
      }

      const matchesCurrentExam = matchesExamSetSession(sessionSummary, {
        templateId: config.id || null,
        assessmentId: config.assessmentId || null,
        title: config.title,
        subjectName: config.subjectName,
      });
      const effectiveScaleMax = matchesCurrentExam ? config.scaledMaxScore : null;
      const matched = eligibleSubs.map((s) => ({
        studentId: s.student_id!,
        score: computeEffectiveExamScore(
          Number(s.score || 0),
          Number(s.max_score || 0),
          effectiveScaleMax,
        ).totalScore,
        note:
          sessionSummary.mode === 'live_quiz'
            ? `ควิซสด PIN ${sessionSummary.pin_code}`
            : `สอบออนไลน์ PIN ${sessionSummary.pin_code}`,
      }));

      const ok = await onBatchSaveScores(matched, targetAssessmentId);
      if (ok) {
        const syncedIds = eligibleSubs.map((s) => s.id);
        await markSubmissionsSynced({
          workspaceId,
          sessionId: sessionSummary.id,
          pinCode: sessionSummary.pin_code,
          submissionIds: syncedIds,
          isLocalFallback: sessionSummary.is_local_fallback,
        });
        setFeedbackMsg(`นำเข้าคะแนนนักเรียน ${matched.length} คนลงสมุดคะแนน ปพ.5 เรียบร้อยแล้ว!`);
        await loadSubmissions();
        await onRefreshParent();
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'รหัสนักเรียน',
      'ชื่อ-นามสกุล',
      'ชื่อเล่น',
      'คะแนนที่ได้',
      'คะแนนเต็ม',
      'ร้อยละ',
      'แต้มควิซสด',
      'สถานะการส่ง',
      'เวลาส่ง',
      'นำเข้า ปพ.5 แล้ว',
      'สถานะความซื่อสัตย์',
      'จำนวนครั้งเตือน/สลับจอ',
      'จำนวนครั้งเปิดสิทธิ์',
      'เวลาเปิดสิทธิ์ล่าสุด',
      'หมายเหตุครู',
      'ส่งเข้าสมุดพฤติกรรมแล้ว',
    ];
    const rows = submissions.map((s) => {
      const pct = s.max_score > 0 ? roundScoreTo2Decimals((s.score / s.max_score) * 100) : 0;
      const statusLabel =
        s.proctor_status === 'suspended'
          ? 'ถูกระงับสิทธิ์'
          : s.proctor_status === 'warned'
            ? 'มีประวัติแจ้งเตือน'
            : 'ปกติ';
      return [
        s.student_code || '',
        s.student_name,
        s.nickname || '',
        s.score,
        s.max_score,
        `${pct}%`,
        s.live_points || 0,
        s.submitted_at ? 'ส่งแล้ว' : sessionSummary.mode === 'live_quiz' ? 'เข้าร่วมควิซ' : 'กำลังทำ',
        s.submitted_at ? formatThaiDateTimeShort(s.submitted_at) : '-',
        s.synced_to_gradebook ? 'ใช่' : 'ยัง',
        statusLabel,
        s.violation_count || 0,
        s.unlock_count || 0,
        s.unlocked_at ? formatThaiDateTimeShort(s.unlocked_at) : '-',
        s.teacher_note || '',
        s.synced_behavior_record_id ? 'ใช่' : 'ยัง',
      ]
        .map(csvEscapeCell)
        .join(',');
    });
    const csvContent = '\uFEFF' + [headers.map(csvEscapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `exam-history-${sessionSummary.pin_code}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`รายงานย้อนหลังห้องสอบ ${sessionSummary.pin_code}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[#dce3d7] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <header className="flex items-start justify-between gap-3 border-b border-[#eff2ec] bg-[#fafbf9] px-5 py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-[#1c342b] px-2.5 py-0.5 font-mono text-xs font-black tracking-wider text-white">
                PIN {sessionSummary.pin_code}
              </span>
              <span className="rounded-full bg-[#e6f4ec] px-2.5 py-0.5 text-[11px] font-extrabold text-[#1c573d]">
                {sessionSummary.mode === 'live_quiz' ? 'ควิซสด' : 'สอบบนมือถือ'}
              </span>
              {classroomName ? (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#4c5751] ring-1 ring-[#dce3d7]">
                  {classroomName}
                </span>
              ) : null}
              <GradebookStatusBadge item={sessionSummary} />
            </div>
            <h2 className="truncate font-display text-lg font-black text-[#1f2924]">
              {sessionSummary.title}
            </h2>
            <p className="text-xs font-medium text-[#5c6861]">
              {sessionSummary.subject_name} · เปิดสอบ {formatThaiDateTimeShort(sessionSummary.created_at)}
              {sessionSummary.time_limit_minutes > 0
                ? ` · จับเวลา ${sessionSummary.time_limit_minutes} นาที`
                : ' · ไม่จำกัดเวลา'}
              {' · '}
              {sessionSummary.anti_cheat_enabled !== false
                ? `ป้องกันสลับจอ (ระงับเมื่อครบ ${maxViolations} ครั้ง)`
                : 'ไม่ได้เปิดป้องกันสลับจอ'}
            </p>
            {(() => {
              const sec = resolveExamSecurityConfig(
                {
                  ...sessionSummary.exam_payload?.examSecurity,
                  antiCheatEnabled:
                    sessionSummary.anti_cheat_enabled ??
                    sessionSummary.exam_payload?.examSecurity?.antiCheatEnabled,
                },
                sessionSummary.time_limit_minutes,
              );
              const shields = [
                sec.blockCopyPaste ? 'กันคัดลอก' : null,
                sec.antiScreenshotShield ? 'กันแคป/ม่านบังจอ' : null,
                sec.dynamicWatermark ? 'ลายน้ำสด' : null,
                sec.requireFullscreen ? 'เต็มจอ' : null,
              ].filter((x): x is string => Boolean(x));
              if (shields.length === 0) return null;
              return (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {shields.map((label) => (
                    <span
                      key={label}
                      className="rounded-full bg-[#eaf5ef] px-2 py-0.5 text-[10px] font-bold text-[#1c573d]"
                    >
                      {label}
                    </span>
                  ))}
                </div>
              );
            })()}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดรายงานย้อนหลัง"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#dce3d7] bg-white text-[#4c5751] hover:bg-[#f0f3ee]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eff2ec] bg-white px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedAssessmentId || ''}
              onChange={(e) => onSelectAssessment(e.target.value || null)}
              aria-label="เลือกช่องคะแนน ปพ.5"
              className="h-9 max-w-[230px] rounded-full border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs font-bold text-[#1f2924] outline-none"
            >
              <option value="">สร้าง/เลือกช่องคะแนนอัตโนมัติ</option>
              {assessments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} (เต็ม {a.max_score})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={isSyncing || submissions.length === 0}
              onClick={() => void handleImportScores()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-4 text-xs font-extrabold text-white shadow-2xs hover:brightness-105 disabled:opacity-45"
            >
              <DatabaseZap size={13} aria-hidden="true" />
              <span>{isSyncing ? 'กำลังนำเข้า...' : 'นำเข้าคะแนน ปพ.5'}</span>
            </button>
            <button
              type="button"
              disabled={submissions.length === 0}
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-xs font-bold text-[#1f2924] hover:bg-[#f0f3ee] disabled:opacity-45"
            >
              <Download size={13} aria-hidden="true" />
              <span>ส่งออก CSV</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenControlRoom}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#bfe0cd] bg-[#eaf5ef] px-4 text-xs font-extrabold text-[#1c573d] hover:bg-[#d8eee1]"
            >
              <Play size={13} aria-hidden="true" />
              <span>เปิดคุมห้องสอบนี้</span>
            </button>
            <button
              type="button"
              disabled={isTogglingStatus}
              onClick={onToggleRoomStatus}
              className={`inline-flex h-9 items-center gap-1 rounded-full border px-3.5 text-xs font-bold disabled:opacity-50 ${
                sessionSummary.status === 'closed'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              {sessionSummary.status === 'closed' ? (
                <>
                  <Play size={13} aria-hidden="true" />
                  <span>เปิดห้องอีกครั้ง</span>
                </>
              ) : (
                <>
                  <StopCircle size={13} aria-hidden="true" />
                  <span>ปิดห้อง</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onRequestDeleteSession}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>ลบห้องนี้</span>
            </button>
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eff2ec] bg-[#fafbf9] px-5 py-2.5">
          <div className="relative min-w-[210px] flex-1 max-w-xs">
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#75827a]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหารหัสหรือชื่อนักเรียน..."
              className="h-8 w-full rounded-full border border-[#dce3d7] bg-white pl-8 pr-3 text-xs font-medium text-[#1f2924] outline-none focus:border-[#2f7d5b]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `ทั้งหมด (${submissions.length})` },
                { id: 'unsynced', label: 'ยังไม่นำเข้า ปพ.5' },
                { id: 'flagged', label: 'มีเตือน/ระงับ' },
                { id: 'unlocked', label: 'ครูเปิดสิทธิ์แล้ว' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStudentFilter(f.id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  studentFilter === f.id
                    ? 'bg-[#1c342b] text-white'
                    : 'bg-white text-[#4c5751] ring-1 ring-[#dce3d7] hover:bg-[#f0f3ee]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {feedbackMsg ? (
          <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-xs font-bold text-emerald-900">
            <span>{feedbackMsg}</span>
            <button type="button" onClick={() => setFeedbackMsg(null)} className="underline">
              ปิด
            </button>
          </div>
        ) : null}

        {/* Student Retrospective Audit List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {loading ? (
            <div className="py-12 text-center text-xs font-semibold text-[#75827a]">
              กำลังโหลดข้อมูลคะแนนและประวัติพฤติกรรมรายคน...
            </div>
          ) : filteredSubmissions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#dce3d7] bg-[#fafbf9] p-10 text-center text-xs font-semibold text-[#75827a]">
              ไม่พบข้อมูลนักเรียนในหมวดนี้
            </div>
          ) : (
            filteredSubmissions.map((sub) => {
              const pct =
                sub.max_score > 0 ? roundScoreTo2Decimals((sub.score / sub.max_score) * 100) : 0;
              const isSuspended = sub.proctor_status === 'suspended';
              const isWarned = sub.proctor_status === 'warned';
              const logs = sub.proctor_logs || [];
              const violationLogs = logs.filter((l) => isExamViolationEvent(l.eventType));
              const isExpanded = Boolean(expandedTimelineIds[sub.id]);
              const busy = busySubId === sub.id;

              return (
                <div
                  key={sub.id}
                  className={`rounded-2xl border p-4 space-y-2.5 ${
                    isSuspended
                      ? 'border-rose-200 bg-rose-50/40'
                      : isWarned
                        ? 'border-amber-200 bg-amber-50/30'
                        : 'border-[#e5e8e1] bg-white'
                  }`}
                >
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {sub.student_code ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                            #{sub.student_code}
                          </span>
                        ) : null}
                        <span className="text-sm font-extrabold text-[#1f2924]">
                          {sub.student_name}
                        </span>
                        {sub.nickname ? (
                          <span className="text-xs font-semibold text-[#6b5ca5]">
                            ({sub.nickname})
                          </span>
                        ) : null}

                        {/* Gradebook Sync Badge */}
                        {sub.synced_to_gradebook ? (
                          <span className="rounded-full bg-[#e6f4ec] px-2.5 py-0.5 text-[10px] font-extrabold text-[#1c573d]">
                            นำเข้า ปพ.5 แล้ว
                          </span>
                        ) : !sub.student_id ? (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                            พิมพ์ชื่อเอง (ไม่ลง ปพ.5 อัตโนมัติ)
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                            ยังไม่นำเข้า ปพ.5
                          </span>
                        )}

                        {/* Integrity / Unlock Status Badge */}
                        {isSuspended ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-black text-white">
                            <Lock size={10} aria-hidden="true" />
                            <span>ถูกระงับสิทธิ์ ({sub.violation_count || maxViolations}/{maxViolations})</span>
                          </span>
                        ) : isWarned ? (
                          <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black text-slate-950">
                            แจ้งเตือน ({sub.violation_count || 1}/{maxViolations})
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            ปกติ
                          </span>
                        )}

                        {(sub.unlock_count || 0) > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-extrabold text-sky-900">
                            <Unlock size={10} aria-hidden="true" />
                            <span>
                              ครูเปิดสิทธิ์แล้ว {sub.unlock_count} ครั้ง
                              {sub.unlocked_at ? ` (${formatThaiDateTimeShort(sub.unlocked_at)})` : ''}
                            </span>
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[#5c6861]">
                        <span className="font-black text-[#1c573d]">
                          คะแนน {sub.score} / {sub.max_score} ({pct}%)
                        </span>
                        {sessionSummary.mode === 'live_quiz' ? (
                          <span className="text-[#6d28d9]">· แต้มเกม {sub.live_points} แต้ม</span>
                        ) : null}
                        <span>
                          ·{' '}
                          {sub.submitted_at
                            ? `ส่งคำตอบ ${formatThaiDateTimeShort(sub.submitted_at)}`
                            : sessionSummary.mode === 'live_quiz'
                              ? 'เข้าร่วมควิซสด'
                              : 'กำลังทำ / ยังไม่กดส่ง'}
                        </span>
                        {violationLogs.length > 0 ? (
                          <span className="text-rose-700">
                            · พฤติกรรมที่พบ:{' '}
                            {violationLogs
                              .slice(0, 3)
                              .map((l) =>
                                `${formatViolationEventLabel(l.eventType)}${l.questionNumber ? ` (ข้อ ${l.questionNumber})` : ''}`,
                              )
                              .join(', ')}
                          </span>
                        ) : null}
                      </div>
                      {sub.teacher_note ? (
                        <p className="text-[11px] font-bold text-[#1c573d]">
                          หมายเหตุครู: {sub.teacher_note}
                        </p>
                      ) : null}
                    </div>

                    {/* Inline Controls */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {logs.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTimelineIds((prev) => ({
                              ...prev,
                              [sub.id]: !prev[sub.id],
                            }))
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-[#fafbf9] px-3 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee]"
                        >
                          {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          <span>ดูไทม์ไลน์ ({logs.length})</span>
                        </button>
                      ) : null}
                      {(isSuspended || isWarned) ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUnlock(sub, false)}
                            className="inline-flex h-8 items-center gap-1 rounded-full bg-[#2f7d5b] px-3 text-[11px] font-extrabold text-white hover:brightness-105 disabled:opacity-50"
                          >
                            <Unlock size={11} aria-hidden="true" />
                            <span>เปิดสิทธิ์ทำต่อ</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUnlock(sub, true)}
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-3 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee] disabled:opacity-50"
                          >
                            <RefreshCw size={11} aria-hidden="true" />
                            <span>เริ่มใหม่</span>
                          </button>
                        </>
                      ) : null}
                      {sub.student_id && (violationLogs.length > 0 || Boolean(sub.teacher_note)) ? (
                        <button
                          type="button"
                          disabled={busy || Boolean(sub.synced_behavior_record_id)}
                          onClick={() => void handlePushBehavior(sub)}
                          className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-extrabold ${
                            sub.synced_behavior_record_id
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'border border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200 disabled:opacity-50'
                          }`}
                        >
                          <ClipboardList size={11} aria-hidden="true" />
                          <span>
                            {sub.synced_behavior_record_id ? 'ลงสมุดพฤติกรรมแล้ว' : 'ส่งสมุดพฤติกรรม'}
                          </span>
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Expanded Chronological Timeline & Note Input */}
                  {isExpanded ? (
                    <div className="space-y-2 rounded-xl border border-[#e5e8e1] bg-[#fafbf9] p-3">
                      <div className="space-y-1.5">
                        {logs.map((log) => (
                          <div
                            key={log.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#1f2924]">
                              <span
                                className={
                                  isExamViolationEvent(log.eventType)
                                    ? 'text-rose-700'
                                    : log.eventType === 'teacher_unlock'
                                      ? 'text-sky-700'
                                      : 'text-[#1c573d]'
                                }
                              >
                                {formatViolationEventLabel(log.eventType)}
                              </span>
                              {log.questionNumber ? (
                                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-black text-slate-700 ring-1 ring-slate-200">
                                  ข้อ {log.questionNumber}
                                </span>
                              ) : null}
                              {log.questionPrompt ? (
                                <span className="max-w-[300px] truncate font-medium text-[#5c6861]">
                                  "{log.questionPrompt}"
                                </span>
                              ) : null}
                              {log.teacherNote ? (
                                <span className="font-medium text-[#1c573d]">· {log.teacherNote}</span>
                              ) : null}
                            </div>
                            <span className="text-[10px] font-medium text-[#75827a]">
                              {formatThaiDateTimeShort(log.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-[#eceee9] pt-2">
                        <input
                          type="text"
                          value={noteDrafts[sub.id] ?? ''}
                          onChange={(e) =>
                            setNoteDrafts((prev) => ({ ...prev, [sub.id]: e.target.value }))
                          }
                          placeholder="เพิ่มหมายเหตุพฤติกรรมของครู..."
                          className="h-8 min-w-[200px] flex-1 rounded-full border border-[#dce3d7] bg-white px-3 text-xs font-medium text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                        />
                        <button
                          type="button"
                          disabled={busy || !(noteDrafts[sub.id] || '').trim()}
                          onClick={() => void handleSaveNote(sub)}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-3 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee] disabled:opacity-45"
                        >
                          <MessageSquarePlus size={11} aria-hidden="true" />
                          <span>บันทึกหมายเหตุ</span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
