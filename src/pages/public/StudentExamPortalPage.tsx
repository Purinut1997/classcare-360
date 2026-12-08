import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  Clock,
  Flag,
  Flame,
  LayoutGrid,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  CuteCareyAvatar,
  MASCOT_OPTIONS,
  type MascotAvatarType,
} from '../../components/support/CuteCareyAvatar';
import { QuizCarey, QuizStageBackdrop } from '../../components/omr/QuizCarey';
import {
  ExamDynamicWatermark,
  ExamGuardToast,
  ExamPrivacyCurtain,
} from '../../components/omr/ExamAntiCheatOverlay';
import '../../styles/live-quiz-motion.css';
import '../../styles/exam-anti-cheat.css';
import { isSafeExamImageUrl } from '../../lib/examQuestionImages';
import { roundScoreTo2Decimals } from '../../lib/examReadiness';
import {
  DEFAULT_LIVE_QUIZ_SETTINGS,
  HYBRID_EXAM_CHANNEL_NAME,
  calculateLiveQuizQuestionPoints,
  checkOnlineExamProctorStatus,
  classifyExamShortcutViolation,
  computeRemainingExamSeconds,
  computeStudentIdentityKey,
  evaluateExamScheduleWindow,
  formatCountdownDuration,
  formatThaiDateTimeShort,
  formatViolationEventLabel,
  generateCuteThaiNickname,
  getChoiceDisplayLabel,
  getChoiceDisplayOrder,
  getLiveQuizPublicState,
  getQuestionDisplayOrder,
  isExamViolationEvent,
  isValidLiveQuizAvatar,
  joinOnlineExamByPin,
  normalizeAnswerText,
  normalizeChoiceKey,
  reportOnlineExamViolation,
  resolveExamSecurityConfig,
  resolveLiveQuizSettings,
  resolveStudentMascot,
  resumeOrStartOnlineExamAttempt,
  saveLocalExamDraft,
  stripInternalAnswerMeta,
  submitOnlineExamAttempt,
  syncOnlineExamProgress,
  withAvatarMetadata,
  withProctorMetadata,
  type ExamProctorLogEntry,
  type ExamProctorStatus,
  type ExamScheduleStatus,
  type ExamViolationEventType,
  type JoinExamResult,
  type LiveQuizPointBreakdown,
  type LiveQuizPublicState,
  type SubmissionProctorState,
} from '../../lib/hybridExamService';
import { playLiveQuizSound } from '../../lib/liveQuizSounds';

const STUDENT_MASCOT_STORAGE_KEY = 'classcare_student_mascot_v1';
const STUDENT_SOUND_STORAGE_KEY = 'classcare_student_quiz_sound_v1';

function loadSavedStudentMascot(): MascotAvatarType {
  try {
    const raw = window.localStorage.getItem(STUDENT_MASCOT_STORAGE_KEY);
    return isValidLiveQuizAvatar(raw) ? raw : 'shiba';
  } catch {
    return 'shiba';
  }
}

function loadSavedStudentSound(): boolean {
  try {
    return window.localStorage.getItem(STUDENT_SOUND_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

const QUIZ_BTN_STYLES = [
  'bg-emerald-600 border-emerald-400 text-white active:scale-[0.98]',
  'bg-rose-600 border-rose-400 text-white active:scale-[0.98]',
  'bg-amber-500 border-amber-300 text-slate-950 active:scale-[0.98]',
  'bg-sky-600 border-sky-400 text-white active:scale-[0.98]',
  'bg-violet-600 border-violet-400 text-white active:scale-[0.98]',
];

export function StudentExamPortalPage() {
  const { pin: routePin } = useParams<{ pin?: string }>();
  const [pinInput, setPinInput] = useState(routePin || '');
  const [joinData, setJoinData] = useState<JoinExamResult | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Student identity step
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [manualName, setManualName] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [nickname, setNickname] = useState(() => generateCuteThaiNickname());
  const [selectedMascot, setSelectedMascot] = useState<MascotAvatarType>(() =>
    loadSavedStudentMascot(),
  );
  const [studentSoundEnabled, setStudentSoundEnabled] = useState(() => loadSavedStudentSound());
  const [studentSearch, setStudentSearch] = useState('');
  const [hasAcceptedRules, setHasAcceptedRules] = useState(false);
  const [isEnteringRoom, setIsEnteringRoom] = useState(false);
  const [hasEnteredRoom, setHasEnteredRoom] = useState(false);
  const [resumedNotice, setResumedNotice] = useState(false);

  // Network, Schedule, Anti-Cheat & Resume state
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [scheduleClockMs, setScheduleClockMs] = useState(() => Date.now());
  const [examStartedAt, setExamStartedAt] = useState<string | null>(null);
  const [mobileRemainingSec, setMobileRemainingSec] = useState<number | null>(null);
  const [proctorStatus, setProctorStatus] = useState<ExamProctorStatus>('active');
  const [violationCount, setViolationCount] = useState(0);
  const [unlockCount, setUnlockCount] = useState(0);
  const [proctorUnlockedAt, setProctorUnlockedAt] = useState<string | null>(null);
  const [proctorLogs, setProctorLogs] = useState<ExamProctorLogEntry[]>([]);
  const [roomClosedReason, setRoomClosedReason] = useState<ExamScheduleStatus | null>(null);
  const [warningModalInfo, setWarningModalInfo] = useState<{
    violationCount: number;
    maxViolations: number;
    eventLabel: string;
    questionNumber?: number | null;
  } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [privacyCurtain, setPrivacyCurtain] = useState<{
    reason: string;
    mode: 'focus_loss' | 'timed_shield' | 'fullscreen_required';
  } | null>(null);
  const [guardToast, setGuardToast] = useState<string | null>(null);

  // Mobile Exam state
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [flagged, setFlagged] = useState<number[]>([]);
  const [isNavigatorOpen, setIsNavigatorOpen] = useState(false);
  const [isSubmitConfirmOpen, setIsSubmitConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [liveTextDraft, setLiveTextDraft] = useState('');
  const [zoomedImage, setZoomedImage] = useState<{ src: string; caption?: string; title: string } | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    score: number | null;
    maxScore: number;
  } | null>(null);

  // Live Quiz state
  const [liveState, setLiveState] = useState<LiveQuizPublicState | null>(null);
  const [livePoints, setLivePoints] = useState(0);
  const [lastQuestionResult, setLastQuestionResult] = useState<'correct' | 'wrong' | null>(null);
  const [lastEarned, setLastEarned] = useState<(LiveQuizPointBreakdown & { streak: number }) | null>(
    null,
  );
  const [studentCountdownSec, setStudentCountdownSec] = useState(
    DEFAULT_LIVE_QUIZ_SETTINGS.secondsPerQuestion,
  );
  const questionShownAtRef = useRef<number>(Date.now());
  const answerSubmittedAtRef = useRef<Record<string, number>>({});
  const awardedKeysRef = useRef<Set<string>>(new Set());
  const streakRef = useRef(0);
  const closedSoundPlayedRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const lastViolationAtRef = useRef(0);
  const enteredRoomAtRef = useRef(0);
  const blurGraceTimerRef = useRef<number | null>(null);
  const hiddenGraceTimerRef = useRef<number | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const privacyCurtainTimerRef = useRef<number | null>(null);
  const focusRestoreTimerRef = useRef<number | null>(null);
  const guardToastTimerRef = useRef<number | null>(null);
  const hasEverEnteredFullscreenRef = useRef(false);

  const showGuardToast = useCallback((msg: string) => {
    setGuardToast(msg);
    if (guardToastTimerRef.current !== null) {
      window.clearTimeout(guardToastTimerRef.current);
    }
    guardToastTimerRef.current = window.setTimeout(() => {
      guardToastTimerRef.current = null;
      setGuardToast(null);
    }, 3200);
  }, []);

  const activateTimedPrivacyCurtain = useCallback((reason: string, durationMs = 2600) => {
    setZoomedImage(null);
    setPrivacyCurtain({ reason, mode: 'timed_shield' });
    if (privacyCurtainTimerRef.current !== null) {
      window.clearTimeout(privacyCurtainTimerRef.current);
    }
    privacyCurtainTimerRef.current = window.setTimeout(() => {
      privacyCurtainTimerRef.current = null;
      setPrivacyCurtain((prev) => (prev?.mode === 'timed_shield' ? null : prev));
    }, durationMs);
  }, []);

  const requestExamFullscreen = useCallback(async () => {
    try {
      if (
        typeof document !== 'undefined' &&
        document.fullscreenEnabled &&
        !document.fullscreenElement &&
        typeof document.documentElement.requestFullscreen === 'function'
      ) {
        await document.documentElement.requestFullscreen();
        hasEverEnteredFullscreenRef.current = true;
        setPrivacyCurtain((prev) => (prev?.mode === 'fullscreen_required' ? null : prev));
      }
    } catch {
      // Gracefully ignore when browser or OS restricts fullscreen API
    }
  }, []);

  const handleSelectMascot = (mascot: MascotAvatarType) => {
    setSelectedMascot(mascot);
    try {
      window.localStorage.setItem(STUDENT_MASCOT_STORAGE_KEY, mascot);
    } catch {
      // Ignore storage quota errors
    }
  };

  const toggleStudentSound = () => {
    setStudentSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STUDENT_SOUND_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!zoomedImage) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setZoomedImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomedImage]);

  const activePin = (joinData?.session?.pin_code || pinInput).trim();

  const handleJoinPin = async (pinToTry: string) => {
    const clean = pinToTry.trim();
    if (!clean) {
      setJoinError('กรุณากรอกรหัส PIN 6 หลัก');
      return;
    }
    setIsJoining(true);
    setJoinError(null);
    try {
      const res = await joinOnlineExamByPin(clean);
      if (!res.found || !res.session) {
        setJoinError(res.error || 'ไม่พบห้องสอบนี้');
        setJoinData(null);
        return;
      }
      setJoinData(res);
    } finally {
      setIsJoining(false);
    }
  };

  useEffect(() => {
    if (routePin) {
      setPinInput(routePin);
      void handleJoinPin(routePin);
    }
  }, [routePin]);

  const selectedRosterStudent = useMemo(
    () => joinData?.students.find((s) => s.id === selectedStudentId) || null,
    [joinData?.students, selectedStudentId],
  );

  const effectiveStudentName = selectedRosterStudent
    ? `${selectedRosterStudent.first_name} ${selectedRosterStudent.last_name}`
    : manualName.trim();
  const effectiveStudentCode = selectedRosterStudent
    ? selectedRosterStudent.student_code
    : manualCode.trim();
  const liveSettings = useMemo(
    () => resolveLiveQuizSettings(joinData?.session?.exam_payload?.liveQuizSettings),
    [joinData?.session?.exam_payload?.liveQuizSettings],
  );
  const examSecurity = useMemo(() => {
    const base = resolveExamSecurityConfig(
      joinData?.session?.exam_payload?.examSecurity,
      joinData?.session?.time_limit_minutes ?? 0,
    );
    return {
      ...base,
      availableFrom: joinData?.session?.available_from ?? base.availableFrom,
      availableUntil: joinData?.session?.available_until ?? base.availableUntil,
      antiCheatEnabled: joinData?.session?.anti_cheat_enabled ?? base.antiCheatEnabled,
      maxViolations: joinData?.session?.max_violations ?? base.maxViolations,
    };
  }, [joinData?.session]);

  const effectiveNickname =
    liveSettings.identityDisplayMode === 'real_name' ? null : nickname.trim() || null;
  const studentDisplayName = effectiveNickname || effectiveStudentName;

  const filteredRoster = useMemo(() => {
    const list = joinData?.students || [];
    const q = studentSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (s) =>
        `${s.first_name} ${s.last_name}`.toLowerCase().includes(q) ||
        (s.student_code || '').toLowerCase().includes(q),
    );
  }, [joinData?.students, studentSearch]);

  const studentIdentityKey = computeStudentIdentityKey(
    effectiveStudentCode,
    effectiveStudentName,
  );
  const rawQuestions = useMemo(
    () => joinData?.session?.exam_payload?.questions || [],
    [joinData?.session?.exam_payload?.questions],
  );
  const mobileQuestions = useMemo(() => {
    if (joinData?.session?.mode !== 'mobile_exam' || !liveSettings.shuffleQuestions) {
      return rawQuestions;
    }
    const order = getQuestionDisplayOrder(
      activePin,
      studentIdentityKey,
      rawQuestions.length,
      true,
    );
    return order.map((idx) => rawQuestions[idx]).filter(Boolean);
  }, [
    joinData?.session?.mode,
    liveSettings.shuffleQuestions,
    rawQuestions,
    activePin,
    studentIdentityKey,
  ]);

  const buildCurrentProctorState = useCallback(
    (): SubmissionProctorState => ({
      status: proctorStatus,
      violationCount,
      unlockCount,
      unlockedAt: proctorUnlockedAt,
      startedAt: examStartedAt,
      lastQuestionIndex:
        joinData?.session?.mode === 'live_quiz'
          ? liveState?.current_question_index ?? 0
          : currentIdx,
      teacherNote: null,
      syncedBehaviorRecordId: null,
      logs: proctorLogs,
    }),
    [
      proctorStatus,
      violationCount,
      unlockCount,
      proctorUnlockedAt,
      examStartedAt,
      joinData?.session?.mode,
      liveState?.current_question_index,
      currentIdx,
      proctorLogs,
    ],
  );

  const applyTeacherUnlockResume = useCallback(
    async (res: {
      unlockCount: number;
      unlockedAt: string | null;
      resetAnswers?: boolean;
    }) => {
      if (!activePin || !effectiveStudentName) return;
      const resumed = await resumeOrStartOnlineExamAttempt({
        pin: activePin,
        studentName: effectiveStudentName,
        studentCode: effectiveStudentCode || null,
        studentId: selectedRosterStudent?.id || null,
        nickname: effectiveNickname,
        avatar: selectedMascot,
        sessionSecurity: examSecurity,
        unlockOverride: {
          unlockCount: res.unlockCount,
          unlockedAt: res.unlockedAt,
          resetAnswers: res.resetAnswers,
        },
      });
      setProctorStatus('active');
      setViolationCount(resumed.violationCount);
      setUnlockCount(resumed.unlockCount);
      setProctorUnlockedAt(resumed.unlockedAt);
      setProctorLogs(resumed.proctorLogs);
      setWarningModalInfo(null);
      setAnswers(resumed.answers);
      setFlagged(resumed.flaggedQuestions);
      setLivePoints(resumed.livePoints);
      setExamStartedAt(resumed.startedAt);
      if (res.resetAnswers) {
        setCurrentIdx(0);
        awardedKeysRef.current.clear();
        streakRef.current = 0;
        autoSubmittedRef.current = false;
      }
      enteredRoomAtRef.current = Date.now();
      lastViolationAtRef.current = Date.now();
      setStatusNotice(
        res.resetAnswers
          ? 'คุณครูเปิดสิทธิ์ให้เริ่มทำข้อสอบใหม่แล้ว! กรุณาตั้งใจทำโดยไม่สลับหน้าจอ'
          : 'คุณครูเปิดสิทธิ์ให้เข้าสอบต่อแล้ว! กรุณาตั้งใจทำต่อโดยไม่สลับหน้าจอ',
      );
      window.setTimeout(() => setStatusNotice(null), 5000);
    },
    [
      activePin,
      effectiveStudentName,
      effectiveStudentCode,
      selectedRosterStudent?.id,
      effectiveNickname,
      selectedMascot,
      examSecurity,
    ],
  );

  const handleEnterExamRoom = async () => {
    if (!effectiveStudentName || !activePin || !joinData?.session || !hasAcceptedRules) return;
    const evalNow = evaluateExamScheduleWindow({
      status: joinData.session.status,
      availableFrom: examSecurity.availableFrom,
      availableUntil: examSecurity.availableUntil,
      nowMs: Date.now(),
    });
    if (!evalNow.allowed) {
      setScheduleClockMs(Date.now());
      return;
    }

    if (
      examSecurity.requireFullscreen &&
      typeof document !== 'undefined' &&
      document.fullscreenEnabled &&
      !document.fullscreenElement
    ) {
      void requestExamFullscreen();
    }

    setIsEnteringRoom(true);
    closedSoundPlayedRef.current = false;
    autoSubmittedRef.current = false;
    try {
      const resumed = await resumeOrStartOnlineExamAttempt({
        pin: activePin,
        studentName: effectiveStudentName,
        studentCode: effectiveStudentCode || null,
        studentId: selectedRosterStudent?.id || null,
        nickname: effectiveNickname,
        avatar: selectedMascot,
        sessionSecurity: examSecurity,
      });

      if (resumed.blockedStatus) {
        void handleJoinPin(activePin);
        return;
      }

      setAnswers(resumed.answers);
      setFlagged(resumed.flaggedQuestions);
      setLivePoints(resumed.livePoints);
      setExamStartedAt(resumed.startedAt);
      setProctorStatus(resumed.proctorStatus);
      setViolationCount(resumed.violationCount);
      setUnlockCount(resumed.unlockCount);
      setProctorUnlockedAt(resumed.unlockedAt);
      setProctorLogs(resumed.proctorLogs);
      if (joinData.session.mode === 'mobile_exam' && resumed.lastQuestionIndex > 0) {
        const maxIdx = Math.max(0, (joinData.session.exam_payload.questions?.length || 1) - 1);
        setCurrentIdx(Math.min(maxIdx, resumed.lastQuestionIndex));
      }
      if (resumed.isResumed) {
        setResumedNotice(true);
      }
      if (resumed.submittedAt && joinData.session.mode === 'mobile_exam') {
        setSubmittedResult({
          score: resumed.score,
          maxScore: resumed.maxScore,
        });
      }
      if (joinData.session.mode === 'live_quiz') {
        playLiveQuizSound('join', studentSoundEnabled);
      }
      enteredRoomAtRef.current = Date.now();
      lastViolationAtRef.current = Date.now();
      setHasEnteredRoom(true);
    } finally {
      setIsEnteringRoom(false);
    }
  };

  // Schedule countdown ticker (ticks when room not yet started so countdown updates smoothly)
  useEffect(() => {
    if (!joinData?.session || hasEnteredRoom) return;
    const timer = window.setInterval(() => setScheduleClockMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [joinData?.session, hasEnteredRoom]);

  // Network online / offline monitoring + automatic flush when returning online
  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
      if (
        hasEnteredRoom &&
        !submittedResult &&
        activePin &&
        effectiveStudentName &&
        proctorStatus !== 'suspended'
      ) {
        void syncOnlineExamProgress({
          pin: activePin,
          studentName: effectiveStudentName,
          studentCode: effectiveStudentCode || null,
          studentId: selectedRosterStudent?.id || null,
          nickname: effectiveNickname,
          answers,
          flaggedQuestions: flagged,
          livePoints,
          lastQuestionIndex: currentIdx,
          proctorState: buildCurrentProctorState(),
          avatar: selectedMascot,
        });
        setStatusNotice('เชื่อมต่ออินเทอร์เน็ตกลับมาแล้ว · ซิงก์คำตอบที่สำรองไว้เรียบร้อย');
        window.setTimeout(() => setStatusNotice(null), 4000);
      }
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [
    hasEnteredRoom,
    submittedResult,
    activePin,
    effectiveStudentName,
    effectiveStudentCode,
    selectedRosterStudent?.id,
    effectiveNickname,
    answers,
    flagged,
    livePoints,
    currentIdx,
    proctorStatus,
    buildCurrentProctorState,
    selectedMascot,
  ]);

  // Instant local draft backup + debounced server progress auto-sync for seamless reconnect
  useEffect(() => {
    if (!hasEnteredRoom || submittedResult || !activePin || !effectiveStudentName) return;
    const identityKey = computeStudentIdentityKey(effectiveStudentCode, effectiveStudentName);
    const qIdxNow =
      joinData?.session?.mode === 'live_quiz'
        ? liveState?.current_question_index ?? 0
        : currentIdx;

    saveLocalExamDraft(activePin, identityKey, {
      answers: stripInternalAnswerMeta(answers),
      flaggedQuestions: flagged,
      lastQuestionIndex: qIdxNow,
      livePoints,
      startedAt: examStartedAt ?? new Date().toISOString(),
      proctorState: buildCurrentProctorState(),
      submittedAt: null,
      updatedAt: new Date().toISOString(),
    });

    if (
      joinData?.session?.mode !== 'mobile_exam' ||
      isOffline ||
      proctorStatus === 'suspended'
    ) {
      return;
    }

    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      void syncOnlineExamProgress({
        pin: activePin,
        studentName: effectiveStudentName,
        studentCode: effectiveStudentCode || null,
        studentId: selectedRosterStudent?.id || null,
        nickname: effectiveNickname,
        answers,
        flaggedQuestions: flagged,
        livePoints,
        lastQuestionIndex: qIdxNow,
        proctorState: buildCurrentProctorState(),
        avatar: selectedMascot,
      }).then((res) => {
        if (res.suspended) setProctorStatus('suspended');
      });
    }, 2200);

    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, [
    hasEnteredRoom,
    submittedResult,
    activePin,
    effectiveStudentName,
    effectiveStudentCode,
    selectedRosterStudent?.id,
    effectiveNickname,
    joinData?.session?.mode,
    liveState?.current_question_index,
    currentIdx,
    answers,
    flagged,
    livePoints,
    examStartedAt,
    isOffline,
    proctorStatus,
    buildCurrentProctorState,
    selectedMascot,
  ]);

  // Live Quiz Polling + Sync
  useEffect(() => {
    if (!hasEnteredRoom || joinData?.session?.mode !== 'live_quiz' || !activePin) return;
    let active = true;

    const refreshLive = async () => {
      const st = await getLiveQuizPublicState(activePin);
      if (!active || !st.found) return;
      setLiveState(st);
    };

    void refreshLive();
    const timer = window.setInterval(() => void refreshLive(), 1500);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(HYBRID_EXAM_CHANNEL_NAME);
        channel.onmessage = (ev) => {
          if (ev.data?.pin === activePin) void refreshLive();
        };
      }
    } catch {
      // Ignore unsupported BroadcastChannel
    }

    return () => {
      active = false;
      window.clearInterval(timer);
      channel?.close();
    };
  }, [activePin, hasEnteredRoom, joinData?.session?.mode]);

  // Reset per-question timer, questionShownAt timestamp & feedback whenever a live question becomes active
  const liveStatus = liveState?.status;
  const liveQuestionIndex = liveState?.current_question_index;
  const liveSecondsPerQuestion = liveSettings.secondsPerQuestion;
  useEffect(() => {
    if (joinData?.session?.mode !== 'live_quiz' || liveStatus !== 'active') return;
    questionShownAtRef.current = Date.now();
    setLastQuestionResult(null);
    setLastEarned(null);
    setLiveTextDraft('');

    if (liveSecondsPerQuestion <= 0) {
      setStudentCountdownSec(0);
      return;
    }

    let remaining = liveSecondsPerQuestion;
    setStudentCountdownSec(remaining);
    const timer = window.setInterval(() => {
      remaining = Math.max(0, remaining - 1);
      setStudentCountdownSec(remaining);
      if (remaining === 0) {
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [joinData?.session?.mode, liveStatus, liveQuestionIndex, liveSecondsPerQuestion]);

  // Score Live Quiz speed points & streak safely when the teacher clicks Reveal ('revealed')
  useEffect(() => {
    if (
      !liveState ||
      liveState.status !== 'revealed' ||
      !liveState.revealed_correct ||
      !joinData?.session ||
      !effectiveStudentName
    ) {
      return;
    }

    const qNumKey = liveState.revealed_correct.number;
    if (awardedKeysRef.current.has(qNumKey)) return;
    awardedKeysRef.current.add(qNumKey);

    const studentAns = answers[qNumKey];
    const revealed = liveState.revealed_correct;
    const correctChoice = (revealed.correctChoice || '').trim().toUpperCase();
    const correctChoices = (revealed.correctChoices || []).map((c) => c.trim().toUpperCase()).filter(Boolean);
    const acceptedTexts = (revealed.acceptedTextAnswers || []).map((t) => normalizeAnswerText(t, 'normal')).filter(Boolean);

    let isCorrect = Boolean(revealed.isBonus);
    if (!isCorrect && acceptedTexts.length > 0 && typeof studentAns === 'string') {
      isCorrect = acceptedTexts.includes(normalizeAnswerText(studentAns, 'normal'));
    } else if (!isCorrect && correctChoices.length > 0) {
      const actualArr = (Array.isArray(studentAns) ? studentAns : [String(studentAns || '')])
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean)
        .sort();
      const expectedSorted = [...correctChoices].sort();
      isCorrect =
        actualArr.length === expectedSorted.length &&
        expectedSorted.every((v, i) => v === actualArr[i]);
    } else if (!isCorrect && correctChoice && typeof studentAns === 'string') {
      isCorrect = studentAns.trim().toUpperCase() === correctChoice;
    }

    setLastQuestionResult(isCorrect ? 'correct' : 'wrong');

    if (isCorrect) {
      playLiveQuizSound('correct', studentSoundEnabled);
      const nextStreak = streakRef.current + 1;
      streakRef.current = nextStreak;
      const answeredAt = answerSubmittedAtRef.current[qNumKey] || Date.now();
      const elapsed = Math.max(0, answeredAt - questionShownAtRef.current);
      const breakdown = calculateLiveQuizQuestionPoints({
        isCorrect: true,
        elapsedMs: elapsed,
        settings: liveSettings,
        nextStreak,
      });
      setLastEarned({ ...breakdown, streak: nextStreak });
      const nextPoints = livePoints + breakdown.totalEarned;
      setLivePoints(nextPoints);

      void submitOnlineExamAttempt({
        pin: activePin,
        studentName: effectiveStudentName,
        studentCode: effectiveStudentCode || null,
        studentId: selectedRosterStudent?.id || null,
        nickname: effectiveNickname,
        answers: withProctorMetadata(
          withAvatarMetadata(answers, selectedMascot),
          buildCurrentProctorState(),
        ),
        flaggedQuestions: flagged,
        livePoints: nextPoints,
        finalize: false,
      });
    } else {
      playLiveQuizSound('wrong', studentSoundEnabled);
      streakRef.current = 0;
      setLastEarned(null);
    }
  }, [
    activePin,
    answers,
    buildCurrentProctorState,
    effectiveNickname,
    effectiveStudentCode,
    effectiveStudentName,
    flagged,
    joinData?.session,
    livePoints,
    liveSettings,
    liveState,
    selectedMascot,
    selectedRosterStudent?.id,
    studentSoundEnabled,
  ]);

  useEffect(() => {
    if (
      joinData?.session?.mode === 'live_quiz' &&
      liveStatus === 'closed' &&
      !closedSoundPlayedRef.current
    ) {
      closedSoundPlayedRef.current = true;
      playLiveQuizSound('podium', studentSoundEnabled);
    }
  }, [joinData?.session?.mode, liveStatus, studentSoundEnabled]);

  const handleSubmitMobileExam = useCallback(async () => {
    if (!joinData?.session || !effectiveStudentName) return;
    setIsSubmitting(true);
    try {
      const payloadAnswers = withProctorMetadata(
        withAvatarMetadata(answers, selectedMascot),
        buildCurrentProctorState(),
      );
      const res = await submitOnlineExamAttempt({
        pin: activePin,
        studentName: effectiveStudentName,
        studentCode: effectiveStudentCode || null,
        studentId: selectedRosterStudent?.id || null,
        answers: payloadAnswers,
        flaggedQuestions: flagged,
        finalize: true,
      });
      if (res.suspended) {
        setProctorStatus('suspended');
        return;
      }
      if (res.error) {
        setStatusNotice(res.error);
        return;
      }
      const identityKey = computeStudentIdentityKey(effectiveStudentCode, effectiveStudentName);
      saveLocalExamDraft(activePin, identityKey, {
        answers: stripInternalAnswerMeta(answers),
        flaggedQuestions: flagged,
        lastQuestionIndex: currentIdx,
        livePoints,
        startedAt: examStartedAt ?? new Date().toISOString(),
        proctorState: buildCurrentProctorState(),
        submittedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      playLiveQuizSound('podium', studentSoundEnabled);
      setSubmittedResult({
        score: res.score,
        maxScore: res.maxScore,
      });
    } finally {
      setIsSubmitting(false);
    }
  }, [
    joinData?.session,
    effectiveStudentName,
    answers,
    selectedMascot,
    buildCurrentProctorState,
    activePin,
    effectiveStudentCode,
    selectedRosterStudent?.id,
    flagged,
    currentIdx,
    livePoints,
    examStartedAt,
    studentSoundEnabled,
  ]);

  // Mobile Exam countdown & auto-submit on expiry
  useEffect(() => {
    if (
      !hasEnteredRoom ||
      joinData?.session?.mode !== 'mobile_exam' ||
      submittedResult ||
      proctorStatus === 'suspended'
    ) {
      return;
    }

    const tick = () => {
      const remaining = computeRemainingExamSeconds(
        examStartedAt,
        examSecurity.timeLimitMinutes,
        examSecurity.availableUntil,
      );
      setMobileRemainingSec(remaining);
      if (remaining !== null && remaining <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        setStatusNotice('หมดเวลาสอบแล้ว · ระบบกำลังส่งคำตอบอัตโนมัติ...');
        void handleSubmitMobileExam();
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [
    hasEnteredRoom,
    joinData?.session?.mode,
    submittedResult,
    proctorStatus,
    examStartedAt,
    examSecurity.timeLimitMinutes,
    examSecurity.availableUntil,
    handleSubmitMobileExam,
  ]);

  const isExamGuardActive =
    hasEnteredRoom &&
    !submittedResult &&
    proctorStatus !== 'suspended' &&
    !(joinData?.session?.mode === 'live_quiz' && liveState?.status === 'closed');

  const triggerViolation = useCallback(
    (eventType: ExamViolationEventType, options?: { bypassModalGuards?: boolean }) => {
      const sessMode = joinData?.session?.mode;
      if (
        !hasEnteredRoom ||
        submittedResult ||
        (sessMode === 'live_quiz' && liveState?.status === 'closed') ||
        !examSecurity.antiCheatEnabled ||
        proctorStatus === 'suspended' ||
        !activePin ||
        !effectiveStudentName
      ) {
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (warningModalInfo) return;
      if (!options?.bypassModalGuards && (zoomedImage || isSubmitConfirmOpen)) return;

      const now = Date.now();
      if (now - enteredRoomAtRef.current < 3000) return;
      if (now - lastViolationAtRef.current < 4000) return;
      lastViolationAtRef.current = now;

      if (options?.bypassModalGuards) {
        setZoomedImage(null);
      }

      const qIdxNow =
        sessMode === 'live_quiz'
          ? liveState?.current_question_index ?? 0
          : currentIdx;
      const activeQuestion =
        sessMode === 'live_quiz' ? rawQuestions[qIdxNow] : mobileQuestions[qIdxNow];

      void reportOnlineExamViolation({
        pin: activePin,
        studentName: effectiveStudentName,
        studentCode: effectiveStudentCode || null,
        studentId: selectedRosterStudent?.id || null,
        nickname: effectiveNickname,
        avatar: selectedMascot,
        answers,
        flaggedQuestions: flagged,
        livePoints,
        lastQuestionIndex: qIdxNow,
        eventType,
        questionNumber: activeQuestion?.number ?? qIdxNow + 1,
        questionPrompt: activeQuestion?.prompt ?? null,
        maxViolations: examSecurity.maxViolations,
      }).then((res) => {
        setProctorStatus(res.proctorStatus);
        setViolationCount(res.violationCount);
        setProctorLogs((prev) => [res.logEntry, ...prev].slice(0, 30));
        if (res.proctorStatus === 'suspended') {
          setWarningModalInfo(null);
          setPrivacyCurtain(null);
          playLiveQuizSound('wrong', studentSoundEnabled);
        } else {
          setWarningModalInfo({
            violationCount: res.violationCount,
            maxViolations: res.maxViolations,
            eventLabel: formatViolationEventLabel(eventType),
            questionNumber:
              sessMode === 'mobile_exam' ? qIdxNow + 1 : activeQuestion?.number ?? qIdxNow + 1,
          });
          playLiveQuizSound('tick_urgent', studentSoundEnabled);
        }
      });
    },
    [
      hasEnteredRoom,
      submittedResult,
      joinData?.session?.mode,
      liveState?.status,
      liveState?.current_question_index,
      examSecurity.antiCheatEnabled,
      examSecurity.maxViolations,
      proctorStatus,
      activePin,
      effectiveStudentName,
      effectiveStudentCode,
      selectedRosterStudent?.id,
      effectiveNickname,
      selectedMascot,
      answers,
      flagged,
      livePoints,
      currentIdx,
      rawQuestions,
      mobileQuestions,
      warningModalInfo,
      zoomedImage,
      isSubmitConfirmOpen,
      studentSoundEnabled,
    ],
  );

  // Anti-cheat listener: 1st warning modal -> 2nd immediate suspension + question log
  useEffect(() => {
    const sessMode = joinData?.session?.mode;
    if (
      !hasEnteredRoom ||
      submittedResult ||
      Boolean(warningModalInfo) ||
      (sessMode === 'live_quiz' && liveState?.status === 'closed') ||
      !examSecurity.antiCheatEnabled ||
      proctorStatus === 'suspended' ||
      !activePin ||
      !effectiveStudentName
    ) {
      return;
    }

    const clearGraceTimers = () => {
      if (hiddenGraceTimerRef.current !== null) {
        window.clearTimeout(hiddenGraceTimerRef.current);
        hiddenGraceTimerRef.current = null;
      }
      if (blurGraceTimerRef.current !== null) {
        window.clearTimeout(blurGraceTimerRef.current);
        blurGraceTimerRef.current = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (hiddenGraceTimerRef.current !== null) {
          window.clearTimeout(hiddenGraceTimerRef.current);
        }
        hiddenGraceTimerRef.current = window.setTimeout(() => {
          hiddenGraceTimerRef.current = null;
          if (document.hidden) {
            triggerViolation('app_background');
          }
        }, 700);
      } else if (hiddenGraceTimerRef.current !== null) {
        window.clearTimeout(hiddenGraceTimerRef.current);
        hiddenGraceTimerRef.current = null;
      }
    };
    const onBlur = () => {
      if (document.hidden) return;
      if (blurGraceTimerRef.current !== null) {
        window.clearTimeout(blurGraceTimerRef.current);
      }
      blurGraceTimerRef.current = window.setTimeout(() => {
        blurGraceTimerRef.current = null;
        if (!document.hidden && typeof document.hasFocus === 'function' && !document.hasFocus()) {
          triggerViolation('window_blur');
        }
      }, 2000);
    };
    const onFocus = () => {
      clearGraceTimers();
    };
    const onPageHide = () => {
      triggerViolation('page_leave');
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clearGraceTimers();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [
    hasEnteredRoom,
    submittedResult,
    warningModalInfo,
    joinData?.session?.mode,
    liveState?.status,
    examSecurity.antiCheatEnabled,
    proctorStatus,
    activePin,
    effectiveStudentName,
    triggerViolation,
  ]);

  // Content, Copy/Paste, Screenshot Privacy Curtain, Print & Fullscreen Guard
  useEffect(() => {
    if (!isExamGuardActive) {
      document.body.classList.remove('exam-print-blocked');
      setPrivacyCurtain(null);
      return;
    }

    const shouldBlockPrint = examSecurity.antiScreenshotShield || examSecurity.blockCopyPaste;
    if (shouldBlockPrint) {
      document.body.classList.add('exam-print-blocked');
    } else {
      document.body.classList.remove('exam-print-blocked');
    }

    const isEditableElement = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    const activateFocusLossCurtain = () => {
      if (!examSecurity.antiScreenshotShield) return;
      if (focusRestoreTimerRef.current !== null) {
        window.clearTimeout(focusRestoreTimerRef.current);
        focusRestoreTimerRef.current = null;
      }
      setZoomedImage(null);
      setPrivacyCurtain((prev) => {
        if (prev?.mode === 'timed_shield' || prev?.mode === 'fullscreen_required') return prev;
        return {
          reason: 'ซ่อนเนื้อหาข้อสอบเพื่อป้องกันการแคปหรือบันทึกหน้าจอขณะสลับหน้าต่าง',
          mode: 'focus_loss',
        };
      });
    };

    const scheduleFocusRestore = () => {
      if (!examSecurity.antiScreenshotShield || document.hidden) return;
      if (focusRestoreTimerRef.current !== null) {
        window.clearTimeout(focusRestoreTimerRef.current);
      }
      focusRestoreTimerRef.current = window.setTimeout(() => {
        focusRestoreTimerRef.current = null;
        if (!document.hidden && (typeof document.hasFocus !== 'function' || document.hasFocus())) {
          setPrivacyCurtain((prev) => (prev?.mode === 'focus_loss' ? null : prev));
        }
      }, 250);
    };

    const onVisibilityShield = () => {
      if (document.hidden) activateFocusLossCurtain();
      else scheduleFocusRestore();
    };

    const onContextMenu = (e: MouseEvent) => {
      if (!examSecurity.blockCopyPaste) return;
      e.preventDefault();
      showGuardToast('ระบบป้องกันการโกง: ไม่อนุญาตให้คลิกขวาหรือกดค้างบันทึกภาพ');
    };

    const onDragDrop = (e: DragEvent) => {
      if (!examSecurity.blockCopyPaste) return;
      e.preventDefault();
    };

    const onSelectStart = (e: Event) => {
      if (!examSecurity.blockCopyPaste) return;
      if (!isEditableElement(e.target)) {
        e.preventDefault();
      }
    };

    const onClipboardAttempt = (e: ClipboardEvent) => {
      if (!examSecurity.blockCopyPaste) return;
      e.preventDefault();
      showGuardToast('ไม่อนุญาตให้คัดลอกหรือวางข้อความระหว่างทำข้อสอบ');
      if (examSecurity.antiCheatEnabled) {
        triggerViolation('copy_attempt', { bypassModalGuards: true });
      }
    };

    const handleShortcutEvent = (e: KeyboardEvent, isKeyUp: boolean) => {
      if (isKeyUp && e.key !== 'PrintScreen' && e.code !== 'PrintScreen') return;
      if (!examSecurity.blockCopyPaste && !examSecurity.antiScreenshotShield) return;

      const classified = classifyExamShortcutViolation({
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        isEditableTarget: isEditableElement(e.target),
      });

      if (classified.action === 'allow') return;
      if (
        (classified.eventType === 'copy_attempt' || classified.action === 'block_only') &&
        !examSecurity.blockCopyPaste
      ) {
        return;
      }
      if (
        (classified.eventType === 'screenshot_attempt' ||
          classified.eventType === 'devtools_attempt') &&
        !examSecurity.antiScreenshotShield
      ) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      if (classified.triggerCurtain && classified.reason) {
        activateTimedPrivacyCurtain(classified.reason);
        if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
          try {
            void navigator.clipboard?.writeText('ไม่อนุญาตให้แคปหน้าจอข้อสอบ - ClassCare 360');
          } catch {
            // Ignore clipboard write restrictions
          }
        }
      }

      if (classified.reason) {
        showGuardToast(classified.reason);
      }

      if (
        classified.action === 'violation' &&
        classified.eventType &&
        examSecurity.antiCheatEnabled
      ) {
        triggerViolation(classified.eventType, { bypassModalGuards: true });
      }
    };

    const onKeyDown = (e: KeyboardEvent) => handleShortcutEvent(e, false);
    const onKeyUp = (e: KeyboardEvent) => handleShortcutEvent(e, true);

    const onBeforePrint = () => {
      if (!examSecurity.antiScreenshotShield) return;
      activateTimedPrivacyCurtain('ไม่อนุญาตให้พิมพ์หรือบันทึกหน้าข้อสอบ', 3000);
      showGuardToast('ไม่อนุญาตให้พิมพ์หรือบันทึกหน้าข้อสอบ');
      if (examSecurity.antiCheatEnabled) {
        triggerViolation('screenshot_attempt', { bypassModalGuards: true });
      }
    };

    const fullscreenSupported =
      examSecurity.requireFullscreen &&
      typeof document !== 'undefined' &&
      document.fullscreenEnabled;

    const onFullscreenChange = () => {
      if (!fullscreenSupported) return;
      if (document.fullscreenElement) {
        hasEverEnteredFullscreenRef.current = true;
        setPrivacyCurtain((prev) => (prev?.mode === 'fullscreen_required' ? null : prev));
      } else {
        setPrivacyCurtain({
          reason: 'กรุณาอยู่ในโหมดเต็มหน้าจอตลอดการทำข้อสอบ',
          mode: 'fullscreen_required',
        });
        if (hasEverEnteredFullscreenRef.current && examSecurity.antiCheatEnabled) {
          triggerViolation('fullscreen_exit', { bypassModalGuards: true });
        }
      }
    };

    if (examSecurity.antiScreenshotShield) {
      window.addEventListener('blur', activateFocusLossCurtain);
      window.addEventListener('focus', scheduleFocusRestore);
      document.addEventListener('visibilitychange', onVisibilityShield);
      window.addEventListener('beforeprint', onBeforePrint);
    }
    if (examSecurity.blockCopyPaste) {
      document.addEventListener('contextmenu', onContextMenu);
      document.addEventListener('dragstart', onDragDrop);
      document.addEventListener('drop', onDragDrop);
      document.addEventListener('selectstart', onSelectStart);
      document.addEventListener('copy', onClipboardAttempt);
      document.addEventListener('cut', onClipboardAttempt);
      document.addEventListener('paste', onClipboardAttempt);
    }
    if (examSecurity.blockCopyPaste || examSecurity.antiScreenshotShield) {
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('keyup', onKeyUp, true);
    }
    if (fullscreenSupported) {
      document.addEventListener('fullscreenchange', onFullscreenChange);
      if (!document.fullscreenElement) {
        setPrivacyCurtain({
          reason: 'กรุณากดเปิดโหมดเต็มหน้าจอก่อนเริ่มทำข้อสอบ',
          mode: 'fullscreen_required',
        });
      }
    }

    return () => {
      document.body.classList.remove('exam-print-blocked');
      if (focusRestoreTimerRef.current !== null) {
        window.clearTimeout(focusRestoreTimerRef.current);
        focusRestoreTimerRef.current = null;
      }
      if (privacyCurtainTimerRef.current !== null) {
        window.clearTimeout(privacyCurtainTimerRef.current);
        privacyCurtainTimerRef.current = null;
      }
      if (guardToastTimerRef.current !== null) {
        window.clearTimeout(guardToastTimerRef.current);
        guardToastTimerRef.current = null;
      }
      window.removeEventListener('blur', activateFocusLossCurtain);
      window.removeEventListener('focus', scheduleFocusRestore);
      document.removeEventListener('visibilitychange', onVisibilityShield);
      window.removeEventListener('beforeprint', onBeforePrint);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('dragstart', onDragDrop);
      document.removeEventListener('drop', onDragDrop);
      document.removeEventListener('selectstart', onSelectStart);
      document.removeEventListener('copy', onClipboardAttempt);
      document.removeEventListener('cut', onClipboardAttempt);
      document.removeEventListener('paste', onClipboardAttempt);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [
    isExamGuardActive,
    examSecurity.antiScreenshotShield,
    examSecurity.blockCopyPaste,
    examSecurity.antiCheatEnabled,
    examSecurity.requireFullscreen,
    showGuardToast,
    activateTimedPrivacyCurtain,
    triggerViolation,
  ]);

  // Poll teacher unlock & session status while suspended or periodically during active exam
  useEffect(() => {
    if (!hasEnteredRoom || submittedResult || !activePin || !effectiveStudentName) return;
    const isLiveQuizWithSchedule =
      joinData?.session?.mode === 'live_quiz' && Boolean(examSecurity.availableUntil);
    if (
      proctorStatus !== 'suspended' &&
      joinData?.session?.mode !== 'mobile_exam' &&
      !isLiveQuizWithSchedule
    ) {
      return;
    }

    const pollIntervalMs = proctorStatus === 'suspended' ? 3000 : 10000;
    const refreshProctor = async () => {
      const res = await checkOnlineExamProctorStatus({
        pin: activePin,
        studentName: effectiveStudentName,
        studentCode: effectiveStudentCode || null,
      });
      if (!res.found) return;
      if (res.sessionStatus === 'closed' || res.scheduleStatus === 'closed') {
        setRoomClosedReason('closed');
      } else if (res.scheduleStatus === 'expired') {
        setRoomClosedReason('expired');
      }
      if (proctorStatus === 'suspended' && res.proctorStatus === 'active') {
        await applyTeacherUnlockResume(res);
      }
    };

    const timer = window.setInterval(() => void refreshProctor(), pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [
    hasEnteredRoom,
    submittedResult,
    activePin,
    effectiveStudentName,
    effectiveStudentCode,
    proctorStatus,
    joinData?.session?.mode,
    examSecurity.availableUntil,
    applyTeacherUnlockResume,
  ]);

  // ==================== 1. JOIN BY PIN SCREEN ====================
  if (!joinData?.session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f8f5] p-4">
        <div className="w-full max-w-md rounded-3xl border border-[#dce3d7] bg-white p-6 shadow-sm sm:p-8">
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#2f7d5b]">ClassCare 360</p>
          <h1 className="mt-1 font-display text-2xl font-black text-[#1f2924]">
            เข้าห้องสอบ / ควิซสด
          </h1>
          <p className="mt-1 text-xs font-medium text-[#75827a]">
            กรอกรหัส PIN 6 หลักที่แสดงบนหน้าจอคุณครูเพื่อเข้าทำแบบทดสอบ
          </p>

          <form
            className="mt-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void handleJoinPin(pinInput);
            }}
          >
            <input
              type="text"
              inputMode="numeric"
              maxLength={8}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="กรอกรหัส PIN เช่น 482910"
              className="h-14 w-full rounded-2xl border-2 border-[#dce3d7] bg-[#fafbf8] px-4 text-center font-mono text-2xl font-black tracking-[0.25em] text-[#1c342b] outline-none focus:border-[#2f7d5b] focus:bg-white"
            />
            {joinError ? (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{joinError}</p>
            ) : null}
            <button
              type="submit"
              disabled={isJoining}
              className="h-12 w-full rounded-2xl bg-[#1c342b] text-sm font-black text-white shadow-sm transition hover:bg-[#2f7d5b] disabled:opacity-50"
            >
              {isJoining ? 'กำลังค้นหาห้อง...' : 'เข้าห้องสอบเลย'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  const sess = joinData.session;
  const payload = sess.exam_payload;
  const questions = payload.questions || [];
  const scheduleEval = evaluateExamScheduleWindow({
    status: roomClosedReason === 'closed' ? 'closed' : sess.status,
    availableFrom: examSecurity.availableFrom,
    availableUntil: examSecurity.availableUntil,
    nowMs: scheduleClockMs,
  });

  const handleManualCheckUnlock = async () => {
    if (!activePin || !effectiveStudentName) return;
    const res = await checkOnlineExamProctorStatus({
      pin: activePin,
      studentName: effectiveStudentName,
      studentCode: effectiveStudentCode || null,
    });
    if (res.proctorStatus === 'active') {
      await applyTeacherUnlockResume(res);
    } else {
      setStatusNotice('ยังไม่พบการเปิดสิทธิ์จากคุณครู กรุณาแจ้งคุณครูและลองใหม่อีกครั้ง');
      window.setTimeout(() => setStatusNotice(null), 4000);
    }
  };

  // ==================== 1B. SCHEDULE GATE BLOCKED SCREEN ====================
  if (!hasEnteredRoom && (!scheduleEval.allowed || (sess.schedule_status && sess.schedule_status !== 'open'))) {
    const blockedStatus =
      !scheduleEval.allowed ? scheduleEval.status : sess.schedule_status || 'closed';
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f8f5] p-4">
        <div className="w-full max-w-md rounded-3xl border border-[#dce3d7] bg-white p-7 text-center shadow-sm space-y-4">
          <span
            className={`mx-auto grid h-16 w-16 place-items-center rounded-2xl ${
              blockedStatus === 'not_started'
                ? 'bg-amber-100 text-amber-700'
                : 'bg-rose-100 text-rose-700'
            }`}
          >
            {blockedStatus === 'not_started' ? (
              <CalendarClock size={32} aria-hidden="true" />
            ) : (
              <Lock size={32} aria-hidden="true" />
            )}
          </span>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#75827a]">
              PIN {sess.pin_code} · {sess.subject_name}
            </p>
            <h1 className="mt-1 font-display text-xl font-black text-[#1f2924]">{sess.title}</h1>
          </div>

          <div
            className={`rounded-2xl border p-4 text-xs font-bold ${
              blockedStatus === 'not_started'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {blockedStatus === 'not_started'
              ? 'ยังไม่ถึงเวลาเปิดสอบ'
              : blockedStatus === 'expired'
                ? 'หมดเวลาการสอบตามกำหนดแล้ว'
                : 'คุณครูปิดการสอบ / ห้องควิซนี้แล้ว'}
          </div>

          {blockedStatus === 'not_started' && scheduleEval.msUntilStart > 0 ? (
            <div className="rounded-2xl bg-[#fafbf8] p-3">
              <p className="text-[11px] font-bold text-[#75827a]">จะเปิดให้เข้าสอบได้ในอีก</p>
              <p className="mt-0.5 font-mono text-2xl font-black text-[#1c573d]">
                {formatCountdownDuration(scheduleEval.msUntilStart, 'ms')}
              </p>
            </div>
          ) : null}

          {(examSecurity.availableFrom || examSecurity.availableUntil) ? (
            <p className="text-xs font-medium text-[#5c6861]">
              กำหนดเปิดสอบ: {formatThaiDateTimeShort(examSecurity.availableFrom)} –{' '}
              {formatThaiDateTimeShort(examSecurity.availableUntil)}
            </p>
          ) : null}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={isJoining}
              onClick={() => void handleJoinPin(activePin)}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#1c342b] text-xs font-black text-white hover:bg-[#2f7d5b] disabled:opacity-50"
            >
              <RefreshCw size={14} className={isJoining ? 'animate-spin' : ''} />
              <span>{isJoining ? 'กำลังตรวจสอบ...' : 'ตรวจสอบเวลาอีกครั้ง'}</span>
            </button>
            <button
              type="button"
              onClick={() => setJoinData(null)}
              className="inline-flex h-10 w-full items-center justify-center rounded-2xl border border-[#dce3d7] bg-white text-xs font-bold text-[#4c5751]"
            >
              เปลี่ยนรหัส PIN
            </button>
          </div>
        </div>
      </main>
    );
  }

  // ==================== 2. STUDENT IDENTITY SCREEN ====================
  if (!hasEnteredRoom) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f8f5] p-4">
        <div className="w-full max-w-lg rounded-3xl border border-[#dce3d7] bg-white p-6 shadow-sm space-y-4">
          <div className="border-b border-[#f0f2ee] pb-3">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f4ec] px-2.5 py-0.5 text-[11px] font-bold text-[#1c573d]">
              {sess.mode === 'live_quiz' ? 'โหมดควิซสด' : 'แบบทดสอบออนไลน์'} · PIN {sess.pin_code}
            </span>
            <h1 className="mt-1.5 font-display text-xl font-black text-[#1f2924]">{sess.title}</h1>
            <p className="text-xs font-medium text-[#75827a]">
              {sess.subject_name}
              {sess.classroom_name ? ` · ${sess.classroom_name}` : ''} · {questions.length} ข้อ
            </p>
          </div>

          {payload.instructions ? (
            <div className="rounded-2xl bg-[#fafbf8] p-3 text-xs font-medium text-[#55615a]">
              <strong>คำชี้แจง:</strong> {payload.instructions}
            </div>
          ) : null}

          {joinData.students.length > 0 ? (
            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#1f2924]">เลือกชื่อของคุณจากรายชื่อห้อง</label>
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="ค้นหาชื่อหรือรหัสนักเรียน..."
                className="h-10 w-full rounded-xl border border-[#dce3d7] bg-[#fafbf8] px-3 text-xs font-medium outline-none focus:border-[#2f7d5b]"
              />
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {filteredRoster.map((st) => {
                  const selected = selectedStudentId === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(st.id);
                        setManualName('');
                      }}
                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                        selected
                          ? 'border-[#2f7d5b] bg-[#e6f4ec] text-[#1c573d]'
                          : 'border-[#e5e8e1] bg-white text-[#1f2924] hover:bg-[#fafbf9]'
                      }`}
                    >
                      <span>
                        {st.student_code ? `#${st.student_code} ` : ''}
                        {st.first_name} {st.last_name}
                      </span>
                      {selected ? <UserCheck size={15} className="text-[#2f7d5b]" /> : null}
                    </button>
                  );
                })}
              </div>
              <p className="pt-1 text-center text-[11px] font-semibold text-[#75827a]">
                หรือพิมพ์ชื่อด้านล่างกรณีไม่มีในรายชื่อ
              </p>
            </div>
          ) : null}

          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={manualName}
              onChange={(e) => {
                setManualName(e.target.value);
                setSelectedStudentId('');
              }}
              placeholder="ชื่อ-นามสกุลนักเรียน"
              className="h-11 rounded-xl border border-[#dce3d7] bg-[#fafbf8] px-3 text-sm font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
            />
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="เลขที่ / รหัส (ถ้ามี)"
              className="h-11 rounded-xl border border-[#dce3d7] bg-[#fafbf8] px-3 text-sm font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
            />
          </div>

          {sess.mode === 'live_quiz' &&
            (liveSettings.identityDisplayMode === 'real_name' ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs font-bold text-emerald-900">
                ห้องนี้คุณครูตั้งค่าให้แสดง <strong>ชื่อจริงนักเรียน</strong> บนจอและกระดานอันดับ
              </div>
            ) : (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-indigo-950">ชื่อเล่นบนกระดานอันดับ</label>
                  <button
                    type="button"
                    onClick={() => setNickname(generateCuteThaiNickname())}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline"
                  >
                    <Sparkles size={12} /> สุ่มชื่อใหม่
                  </button>
                </div>
                <input
                  type="text"
                  readOnly={!liveSettings.allowCustomNickname}
                  value={nickname}
                  onChange={(e) => {
                    if (liveSettings.allowCustomNickname) setNickname(e.target.value);
                  }}
                  className={`mt-1.5 h-10 w-full rounded-xl border border-indigo-200 px-3 text-sm font-black text-indigo-950 outline-none ${
                    liveSettings.allowCustomNickname ? 'bg-white' : 'bg-indigo-100/60 cursor-default'
                  }`}
                />
                {!liveSettings.allowCustomNickname ? (
                  <p className="mt-1 text-[11px] font-semibold text-indigo-700">
                    ครูตั้งค่าให้ใช้ชื่อสุ่มจากระบบ (กดสุ่มชื่อใหม่ได้)
                  </p>
                ) : null}
              </div>
            ))}

          {/* Mascot Picker for both Live Quiz and Mobile Exam */}
          <div className="rounded-2xl border border-[#e3e9e0] bg-[#fafbf9] p-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[#1f2924]">เลือกตัวการ์ตูนประจำตัว</label>
              <span className="text-[11px] font-bold text-[#2f7d5b]">
                {MASCOT_OPTIONS.find((m) => m.id === selectedMascot)?.name}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-1.5">
              {MASCOT_OPTIONS.map((opt) => {
                const active = selectedMascot === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectMascot(opt.id)}
                    aria-pressed={active}
                    className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 transition ${
                      active
                        ? 'border-[#2f7d5b] bg-[#eaf5ef] ring-2 ring-[#2f7d5b]/30'
                        : 'border-[#e5e8e1] bg-white hover:border-[#bfe0cd]'
                    }`}
                  >
                    <CuteCareyAvatar type={opt.id} size={40} animate={false} />
                    <span className="w-full truncate text-center text-[10px] font-bold text-[#1f2924]">
                      {opt.name.replace('น้อง', '')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pre-Exam Conditions, Anti-Cheat Rules & Offline Auto-Save Consent */}
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2 text-xs text-amber-950">
            <div className="flex items-center gap-1.5 font-extrabold text-amber-900">
              <ShieldAlert size={15} className="text-amber-700" aria-hidden="true" />
              <span>กติกาและเงื่อนไขก่อนเริ่ม{sess.mode === 'live_quiz' ? 'ควิซสด' : 'ทำข้อสอบ'}</span>
            </div>
            <ul className="space-y-1 pl-4 text-[11px] font-semibold leading-relaxed list-disc text-amber-900">
              {(examSecurity.availableFrom || examSecurity.availableUntil) ? (
                <li>
                  ห้วงเวลาเปิดห้อง: {formatThaiDateTimeShort(examSecurity.availableFrom)} –{' '}
                  {formatThaiDateTimeShort(examSecurity.availableUntil)}
                </li>
              ) : null}
              {sess.mode === 'mobile_exam' ? (
                <li>
                  เวลาทำข้อสอบ:{' '}
                  <strong>
                    {examSecurity.timeLimitMinutes > 0
                      ? `${examSecurity.timeLimitMinutes} นาที (นับต่อเนื่องบนระบบ)`
                      : 'ไม่จำกัดเวลา'}
                  </strong>
                </li>
              ) : (
                <li>
                  เวลาตอบแต่ละข้อ:{' '}
                  <strong>
                    {liveSettings.secondsPerQuestion > 0
                      ? `${liveSettings.secondsPerQuestion} วินาที/ข้อ`
                      : 'ไม่จำกัดเวลา'}
                  </strong>
                </li>
              )}
              {examSecurity.antiCheatEnabled ? (
                <li className="text-rose-800">
                  <strong>ห้ามสลับหน้าจอ พับแอป หรือออกจากหน้าสอบ:</strong> ระบบจะแจ้งเตือนและส่งประวัติให้คุณครู เมื่อครบ{' '}
                  <strong>{examSecurity.maxViolations} ครั้ง</strong> จะถูก <strong>ระงับสิทธิ์ทันที</strong> (ต้องให้คุณครูเปิดสิทธิ์ให้จึงจะทำต่อได้)
                </li>
              ) : null}
              {examSecurity.antiScreenshotShield ? (
                <li>
                  <strong>ป้องกันแคปหน้าจอ บันทึกหน้าจอ &amp; สั่งพิมพ์:</strong> หน้าจอจะถูกซ่อนทันทีเมื่อหลุดโฟกัส กด PrintScreen หรือสั่งพิมพ์
                </li>
              ) : null}
              {examSecurity.blockCopyPaste ? (
                <li>
                  <strong>ห้ามคัดลอก วางข้อความ &amp; คลิกขวา:</strong> ปิดการคลุมดำคัดลอกโจทย์-ตัวเลือก การวางข้อความ และการกดค้างบันทึกภาพ
                </li>
              ) : null}
              {examSecurity.dynamicWatermark ? (
                <li>
                  <strong>ลายน้ำระบุตัวตนแบบเคลื่อนไหว:</strong> ระบบประทับชื่อ รหัส ห้องสอบ และเวลาสดไว้บนหน้าจอตลอดเวลา
                </li>
              ) : null}
              {examSecurity.requireFullscreen ? (
                <li>
                  <strong>บังคับโหมดเต็มหน้าจอ:</strong> อุปกรณ์ที่รองรับต้องเปิดเต็มหน้าจอตลอดการทำข้อสอบ
                </li>
              ) : null}
              {sess.mode === 'mobile_exam' && liveSettings.shuffleQuestions ? (
                <li>
                  ข้อสอบชุดนี้เปิดระบบสุ่มสลับลำดับโจทย์แยกแต่ละคน (หากเน็ตหลุดแล้วกลับเข้ามาใหม่ ระบบจะคงลำดับเดิมของคุณไว้)
                </li>
              ) : null}
              <li>
                หากอินเทอร์เน็ตหลุด ระบบจะสำรองคำตอบและประวัติไว้ให้อัตโนมัติ สามารถเข้า PIN เดิมเพื่อทำต่อได้
              </li>
            </ul>
            <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-white/80 px-3 py-2 text-[11px] font-extrabold text-[#1f2924] ring-1 ring-amber-200">
              <input
                type="checkbox"
                checked={hasAcceptedRules}
                onChange={(e) => setHasAcceptedRules(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#2f7d5b]"
              />
              <span>ฉันรับทราบกติกาและเงื่อนไขทั้งหมดแล้ว พร้อมเริ่มทำแบบทดสอบโดยซื่อสัตย์</span>
            </label>
          </div>

          <button
            type="button"
            disabled={!effectiveStudentName || !hasAcceptedRules || isEnteringRoom}
            onClick={() => void handleEnterExamRoom()}
            className="h-12 w-full rounded-2xl bg-[#1c342b] text-sm font-black text-white shadow-sm transition hover:bg-[#2f7d5b] disabled:opacity-40"
          >
            {isEnteringRoom
              ? 'กำลังเตรียมห้องสอบ...'
              : sess.mode === 'live_quiz'
                ? 'เข้าร่วมควิซสดเลย!'
                : 'เริ่มทำแบบทดสอบ'}
          </button>
        </div>
      </main>
    );
  }

  // ==================== 2B. ANTI-CHEAT SUSPENSION LOCK SCREEN ====================
  if (hasEnteredRoom && !submittedResult && proctorStatus === 'suspended') {
    const latestViolation = proctorLogs.find((l) => isExamViolationEvent(l.eventType));
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-white">
        <div className="w-full max-w-md rounded-3xl border border-rose-500/40 bg-slate-900 p-7 text-center shadow-2xl space-y-4">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-rose-500/20 text-rose-400">
            <Lock size={34} aria-hidden="true" />
          </span>
          <h1 className="font-display text-2xl font-black text-rose-300">
            ถูกระงับสิทธิ์การทดสอบชั่วคราว
          </h1>
          <p className="text-xs font-semibold leading-relaxed text-slate-300">
            ระบบตรวจพบพฤติกรรมผิดกติกาการสอบครบ {examSecurity.maxViolations} ครั้ง
            กรุณาติดต่อคุณครูผู้คุมสอบเพื่อเปิดสิทธิ์ให้คุณกลับมาทำต่อ
          </p>

          {latestViolation ? (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-950/50 p-3 text-left text-xs space-y-1">
              <p className="font-extrabold text-rose-200">
                สาเหตุล่าสุด: {formatViolationEventLabel(latestViolation.eventType)}
              </p>
              {latestViolation.questionNumber ? (
                <p className="text-[11px] font-semibold text-rose-300">
                  เกิดขึ้นขณะทำข้อที่ {latestViolation.questionNumber}
                </p>
              ) : null}
            </div>
          ) : null}

          {statusNotice ? (
            <p className="rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-amber-200">
              {statusNotice}
            </p>
          ) : null}

          <button
            type="button"
            onClick={() => void handleManualCheckUnlock()}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-white text-xs font-black text-slate-950 hover:bg-slate-100"
          >
            <RefreshCw size={14} />
            <span>ตรวจสอบการเปิดสิทธิ์จากคุณครู</span>
          </button>
          <p className="text-[11px] text-slate-400">
            หน้าจอนี้จะปลดล็อกให้อัตโนมัติทันทีที่คุณครูกดเปิดสิทธิ์ให้ (คำตอบเดิมถูกบันทึกไว้แล้ว)
          </p>
        </div>
      </main>
    );
  }

  // ==================== 2C. TEACHER CLOSED OR EXPIRED MID-EXAM ====================
  if (
    hasEnteredRoom &&
    !submittedResult &&
    ((sess.mode === 'mobile_exam' &&
      (roomClosedReason === 'closed' || roomClosedReason === 'expired')) ||
      (sess.mode === 'live_quiz' &&
        liveState?.status !== 'closed' &&
        roomClosedReason === 'expired'))
  ) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f8f5] p-4">
        <div className="w-full max-w-md rounded-3xl border border-rose-200 bg-white p-7 text-center shadow-sm space-y-4">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-rose-100 text-rose-700">
            <Lock size={32} aria-hidden="true" />
          </span>
          <h1 className="font-display text-xl font-black text-[#1f2924]">
            {roomClosedReason === 'expired' ? 'หมดเวลาการสอบแล้ว' : 'คุณครูปิดการสอบนี้แล้ว'}
          </h1>
          <p className="text-xs font-medium text-[#5c6861]">
            คำตอบที่ทำไว้ล่าสุดถูกบันทึกในระบบแล้ว
          </p>
        </div>
      </main>
    );
  }

  // ==================== 3. LIVE QUIZ STUDENT SCREEN ====================
  if (sess.mode === 'live_quiz') {
    const qIdx = liveState?.current_question_index ?? sess.current_question_index ?? 0;
    const liveQuestion = questions[qIdx];
    const qNumKey = liveQuestion ? String(liveQuestion.number) : '';
    const mySelectedAns = qNumKey ? answers[qNumKey] : undefined;
    const liveChoiceOrder = liveQuestion
      ? getChoiceDisplayOrder(
          activePin,
          liveQuestion.number,
          (liveQuestion.choices || []).length,
          liveSettings.shuffleChoices,
        )
      : [];
    const isTopChampion = liveState?.leaderboard?.[0]?.display_name === studentDisplayName;

    return (
      <>
      <div className="exam-print-blocked-notice">
        ไม่อนุญาตให้พิมพ์หรือบันทึกหน้าข้อสอบ (ClassCare 360 Anti-Cheat)
      </div>
      <main
        className={`exam-guard-surface live-quiz-motion relative flex min-h-screen flex-col justify-between overflow-hidden bg-gradient-to-br from-[#1b1448] via-[#261a66] to-[#34207c] p-4 text-white ${
          isExamGuardActive && examSecurity.blockCopyPaste ? 'exam-guard-active' : ''
        }`}
      >
        <QuizStageBackdrop />
        <header className="relative z-10 flex items-center justify-between gap-2 rounded-2xl bg-white/10 px-3.5 py-2 text-xs font-bold backdrop-blur-xs">
          <div className="flex min-w-0 items-center gap-2">
            <CuteCareyAvatar type={selectedMascot} size={26} animate={false} />
            <span className="truncate">{studentDisplayName}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleStudentSound}
              aria-label={studentSoundEnabled ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
              className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-indigo-100 hover:bg-white/20"
            >
              {studentSoundEnabled ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />}
            </button>
            <span className="rounded-full bg-amber-400/20 px-3 py-1 font-mono font-black text-amber-200">
              {livePoints} แต้ม
            </span>
          </div>
        </header>

        <div className="relative z-10 mx-auto my-auto w-full max-w-md space-y-5 py-6">
          {isOffline ? (
            <div className="flex items-center gap-2 rounded-2xl border border-amber-300/40 bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-100">
              <WifiOff size={14} aria-hidden="true" />
              <span>อินเทอร์เน็ตหลุด · กำลังเก็บประวัติในเครื่องไว้ให้อัตโนมัติ</span>
            </div>
          ) : null}
          {resumedNotice || statusNotice ? (
            <div className="rounded-2xl border border-emerald-300/40 bg-emerald-500/20 px-3.5 py-2 text-xs font-bold text-emerald-100">
              {statusNotice || 'กู้คืนประวัติเดิมแล้ว · กลับมาเล่นต่อจากจุดล่าสุด'}
            </div>
          ) : null}
          {(!liveState || liveState.status === 'lobby') && (
            <div className="quiz-enter rounded-3xl bg-white/10 p-8 text-center">
              <QuizCarey mascot={selectedMascot} mood="excited" size={76} speechBubble="พร้อมลุยแล้ว!" />
              <h2 className="mt-3 font-display text-2xl font-black">เข้ามาในห้องแล้ว!</h2>
              <p className="mt-2 text-sm text-indigo-200">
                ชื่อของคุณคือ <strong>{studentDisplayName}</strong>
              </p>
              <p className="mt-1 text-xs text-indigo-300">มองที่หน้าจอคุณครูเพื่อรอเริ่มข้อที่ 1...</p>
            </div>
          )}

          {liveState?.status === 'active' && liveQuestion && (
            <div key={qIdx} className="quiz-enter space-y-4">
              <div className="space-y-3 rounded-2xl bg-white p-4 text-center text-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <QuizCarey
                      mascot={selectedMascot}
                      mood={
                        mySelectedAns
                          ? 'excited'
                          : liveSettings.secondsPerQuestion > 0 &&
                              studentCountdownSec > 0 &&
                              studentCountdownSec <= 5
                            ? 'urgent'
                            : 'idle'
                      }
                      size={38}
                    />
                    <p className="text-xs font-bold text-indigo-600">
                      ข้อ {qIdx + 1} / {questions.length}
                    </p>
                  </div>
                  {liveSettings.secondsPerQuestion > 0 ? (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black tabular-nums ${
                        studentCountdownSec <= 5
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      <Clock size={11} aria-hidden="true" />
                      <span>{studentCountdownSec} วินาที</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                      <Clock size={11} aria-hidden="true" />
                      <span>ไม่จำกัดเวลา</span>
                    </span>
                  )}
                </div>
                <h2 className="mt-1 text-lg font-extrabold">{liveQuestion.prompt || `ข้อที่ ${liveQuestion.number}`}</h2>
                {isSafeExamImageUrl(liveQuestion.imageUrl) ? (
                  <figure className="mx-auto flex flex-col items-center justify-center">
                    <button
                      type="button"
                      onClick={() =>
                        setZoomedImage({
                          src: liveQuestion.imageUrl!,
                          caption: liveQuestion.imageCaption,
                          title: `ภาพประกอบข้อ ${liveQuestion.number}`,
                        })
                      }
                      className="group relative mx-auto block max-w-full"
                    >
                      <img
                        src={liveQuestion.imageUrl}
                        alt={`ภาพประกอบข้อ ${liveQuestion.number}`}
                        draggable={false}
                        onContextMenu={(e) => {
                          if (isExamGuardActive && examSecurity.blockCopyPaste) e.preventDefault();
                        }}
                        className="mx-auto block max-h-56 max-w-full rounded-xl border border-slate-200 bg-white object-contain"
                      />
                      <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                        <ZoomIn size={12} aria-hidden="true" />
                        <span>แตะขยายภาพ</span>
                      </span>
                    </button>
                    {liveQuestion.imageCaption ? (
                      <figcaption className="mt-1.5 text-center text-xs font-semibold text-slate-500">
                        {liveQuestion.imageCaption}
                      </figcaption>
                    ) : null}
                  </figure>
                ) : null}
              </div>

              {(liveQuestion.choices || []).length > 0 ? (
                <div className="grid gap-3">
                  {liveChoiceOrder.map((origIdx, visualIdx) => {
                    const choiceText = (liveQuestion.choices || [])[origIdx] || '';
                    const code = normalizeChoiceKey(origIdx);
                    const picked = mySelectedAns === code;
                    return (
                      <button
                        key={`${liveQuestion.id}-btn-${origIdx}`}
                        type="button"
                        disabled={Boolean(mySelectedAns)}
                        onClick={() => {
                          answerSubmittedAtRef.current[qNumKey] = Date.now();
                          const nextAns = { ...answers, [qNumKey]: code };
                          setAnswers(nextAns);
                          void submitOnlineExamAttempt({
                            pin: activePin,
                            studentName: effectiveStudentName,
                            studentCode: effectiveStudentCode || null,
                            studentId: selectedRosterStudent?.id || null,
                            nickname: effectiveNickname,
                            answers: withProctorMetadata(
                              withAvatarMetadata(nextAns, selectedMascot),
                              buildCurrentProctorState(),
                            ),
                            flaggedQuestions: flagged,
                            livePoints,
                            finalize: false,
                          });
                        }}
                        className={`flex min-h-[64px] items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-black shadow-lg quiz-choice transition-[opacity,scale] ${
                          QUIZ_BTN_STYLES[visualIdx % QUIZ_BTN_STYLES.length]
                        } ${mySelectedAns && !picked ? 'opacity-40' : ''} ${picked ? 'ring-4 ring-white' : ''}`}
                      >
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-black/25 text-sm">
                          {getChoiceDisplayLabel(payload.choiceLabelType, visualIdx)}
                        </span>
                        <span className="flex-1 text-sm">{choiceText}</span>
                        {picked ? <Check size={20} /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = liveTextDraft.trim();
                    if (!cleaned || mySelectedAns) return;
                    answerSubmittedAtRef.current[qNumKey] = Date.now();
                    const nextAns = { ...answers, [qNumKey]: cleaned };
                    setAnswers(nextAns);
                    void submitOnlineExamAttempt({
                      pin: activePin,
                      studentName: effectiveStudentName,
                      studentCode: effectiveStudentCode || null,
                      studentId: selectedRosterStudent?.id || null,
                      nickname: effectiveNickname,
                      answers: withProctorMetadata(
                        withAvatarMetadata(nextAns, selectedMascot),
                        buildCurrentProctorState(),
                      ),
                      flaggedQuestions: flagged,
                      livePoints,
                      finalize: false,
                    });
                  }}
                >
                  <input
                    type="text"
                    disabled={Boolean(mySelectedAns)}
                    value={typeof mySelectedAns === 'string' ? mySelectedAns : liveTextDraft}
                    onChange={(e) => setLiveTextDraft(e.target.value)}
                    placeholder="พิมพ์คำตอบของคุณที่นี่..."
                    className="h-12 w-full rounded-2xl border-2 border-white/25 bg-white px-4 text-sm font-bold text-slate-900 outline-none disabled:opacity-70"
                  />
                  {!mySelectedAns ? (
                    <button
                      type="submit"
                      disabled={!liveTextDraft.trim()}
                      className="h-11 w-full rounded-full bg-amber-400 text-sm font-black text-slate-950 shadow-lg transition hover:bg-amber-300 disabled:opacity-40"
                    >
                      ส่งคำตอบข้อนี้
                    </button>
                  ) : null}
                </form>
              )}

              {mySelectedAns ? (
                <p role="status" className="quiz-enter rounded-xl bg-white/15 py-2 text-center text-xs font-bold text-emerald-200">
                  ส่งคำตอบแล้ว! รอคุณครูเฉลย...
                </p>
              ) : null}
            </div>
          )}

          {liveState?.status === 'revealed' && (
            <div className="quiz-enter space-y-3 rounded-3xl bg-white p-6 text-center text-slate-900 shadow-xl">
              {lastQuestionResult === 'correct' ? (
                <>
                  <QuizCarey
                    key={qIdx}
                    mascot={selectedMascot}
                    mood="celebrating"
                    size={68}
                    speechBubble={lastEarned && lastEarned.streak >= 2 ? 'ร้อนแรงมาก!' : 'เก่งสุด ๆ!'}
                  />
                  <h2 className="text-xl font-black text-emerald-800">
                    {liveState.revealed_correct?.isBonus ? 'ข้อนี้แจกคะแนนฟรี!' : 'ตอบถูกต้อง! เก่งมาก!'}
                  </h2>
                  {lastEarned ? (
                    <div className="quiz-streak-pop flex flex-wrap items-center justify-center gap-1.5">
                      <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-800">
                        +{lastEarned.totalEarned} แต้ม
                      </span>
                      {liveSettings.scoringMode === 'speed_bonus' && lastEarned.speedPoints > 0 ? (
                        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">
                          เร็ว +{lastEarned.speedPoints}
                        </span>
                      ) : null}
                      {lastEarned.streakBonus > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-1 text-[11px] font-bold text-orange-800">
                          <Flame size={12} aria-hidden="true" />
                          <span>ติดกัน {lastEarned.streak} ข้อ (+{lastEarned.streakBonus})</span>
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  <QuizCarey
                    key={qIdx}
                    mascot={selectedMascot}
                    mood="encourage"
                    size={64}
                    speechBubble="ไม่เป็นไร ข้อหน้าสู้ใหม่!"
                  />
                  <h2 className="text-xl font-black text-slate-900">
                    เฉลยคือ{' '}
                    {(() => {
                      const rev = liveState.revealed_correct;
                      if (!rev) return '-';
                      if (rev.isBonus) return 'ฟรี (แจกคะแนนทุกคน)';
                      if (rev.acceptedTextAnswers && rev.acceptedTextAnswers.length > 0) {
                        return rev.acceptedTextAnswers[0];
                      }
                      const rawKeys =
                        rev.correctChoices && rev.correctChoices.length > 0
                          ? rev.correctChoices
                          : rev.correctChoice
                            ? [rev.correctChoice]
                            : [];
                      if (rawKeys.length === 0) return '-';
                      return rawKeys
                        .map((k) => {
                          const origIdx = ['A', 'B', 'C', 'D', 'E'].indexOf(k.trim().toUpperCase());
                          if (origIdx < 0) return k;
                          const mappedVisualIdx = liveChoiceOrder.indexOf(origIdx);
                          return getChoiceDisplayLabel(
                            payload.choiceLabelType,
                            mappedVisualIdx >= 0 ? mappedVisualIdx : origIdx,
                          );
                        })
                        .join(' / ');
                    })()}
                  </h2>
                </>
              )}
              <p className="text-xs font-bold text-slate-500">คะแนนสะสมตอนนี้: {livePoints} แต้ม</p>

              {liveSettings.showLeaderboardBetweenQuestions && liveState.leaderboard.length > 0 && (
                <div className="mt-3 border-t border-slate-100 pt-3 text-left space-y-1.5">
                  <p className="text-xs font-black text-slate-700">อันดับ Top 5</p>
                  {liveState.leaderboard.slice(0, 5).map((item, idx) => (
                    <div key={item.submission_id} className="flex items-center justify-between text-xs font-bold">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="w-4 text-slate-500">{idx + 1}.</span>
                        <CuteCareyAvatar
                          type={
                            item.display_name === studentDisplayName
                              ? selectedMascot
                              : resolveStudentMascot(null, item.submission_id)
                          }
                          size={20}
                          animate={false}
                        />
                        <span className="truncate">{item.display_name}</span>
                      </span>
                      <span className="font-mono">{item.live_points}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {liveState?.status === 'closed' && (
            <div className="quiz-enter space-y-3 rounded-3xl bg-white p-6 text-center text-slate-900 shadow-xl">
              <QuizCarey
                mascot={selectedMascot}
                mood="celebrating"
                confettiVariant="stage"
                showCrown={isTopChampion}
                speechBubble={isTopChampion ? 'แชมป์ประจำห้อง!' : 'ทำได้ดีมาก!'}
                size={84}
              />
              <h2 className="font-display text-2xl font-black">จบควิซแล้ว!</h2>
              <p className="text-sm font-bold text-indigo-700">คะแนนรวมของคุณ: {livePoints} แต้ม</p>
              <div className="space-y-1.5 border-t border-slate-100 pt-3 text-left text-xs font-bold">
                {liveState.leaderboard.slice(0, 5).map((item, idx) => (
                  <div key={item.submission_id} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="text-indigo-700">อันดับ {idx + 1}:</span>
                      <CuteCareyAvatar
                        type={
                          item.display_name === studentDisplayName
                            ? selectedMascot
                            : resolveStudentMascot(null, item.submission_id)
                        }
                        size={20}
                        animate={false}
                      />
                      <span className="truncate">{item.display_name}</span>
                    </span>
                    <span className="font-mono">{item.live_points}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <footer className="relative z-10 text-center text-[11px] text-indigo-200/70">ClassCare 360 Live Quiz</footer>

        {warningModalInfo ? (
          <div
            role="alertdialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          >
            <div className="w-full max-w-sm rounded-3xl border-2 border-amber-400 bg-white p-6 text-center text-slate-900 shadow-2xl space-y-3">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-100 text-amber-700">
                <AlertTriangle size={28} aria-hidden="true" />
              </span>
              <h3 className="font-display text-lg font-black text-rose-700">
                แจ้งเตือนครั้งที่ {warningModalInfo.violationCount} / {warningModalInfo.maxViolations}
              </h3>
              <p className="text-xs font-bold text-slate-700">
                พบพฤติกรรม: {warningModalInfo.eventLabel}
                {warningModalInfo.questionNumber ? ` (ขณะทำข้อ ${warningModalInfo.questionNumber})` : ''}
              </p>
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700">
                หากพบพฤติกรรมผิดกติกาอีกครั้ง (สลับจอ คัดลอก แคปหน้าจอ หรือออกจากหน้า) ระบบจะระงับสิทธิ์การทดสอบทันที
              </p>
              <button
                type="button"
                onClick={() => {
                  lastViolationAtRef.current = Date.now();
                  setWarningModalInfo(null);
                }}
                className="h-10 w-full rounded-2xl bg-slate-900 text-xs font-black text-white hover:bg-slate-800"
              >
                รับทราบและกลับเข้าสู่ควิซ
              </button>
            </div>
          </div>
        ) : null}

        {zoomedImage ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={zoomedImage.title}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
            onClick={() => setZoomedImage(null)}
          >
            <div
              className="relative flex max-w-3xl flex-col items-center space-y-3 text-center"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                aria-label="ปิดภาพขยาย"
                className="absolute -right-2 -top-2 grid h-9 w-9 place-items-center rounded-full bg-white text-slate-900 shadow-lg hover:bg-slate-100"
              >
                <X size={18} aria-hidden="true" />
              </button>
              <img
                src={zoomedImage.src}
                alt={zoomedImage.title}
                draggable={false}
                onContextMenu={(e) => {
                  if (isExamGuardActive && examSecurity.blockCopyPaste) e.preventDefault();
                }}
                className="mx-auto max-h-[85vh] max-w-[92vw] rounded-2xl bg-white p-2 object-contain shadow-2xl"
              />
              {zoomedImage.caption ? (
                <p className="rounded-full bg-black/60 px-4 py-1 text-center text-xs font-semibold text-white">
                  {zoomedImage.caption}
                </p>
              ) : null}
            </div>
            {isExamGuardActive && examSecurity.dynamicWatermark ? (
              <ExamDynamicWatermark
                studentName={effectiveStudentName}
                studentCode={effectiveStudentCode}
                pinCode={activePin}
                theme="dark"
                zIndexClass="z-[55]"
              />
            ) : null}
          </div>
        ) : null}

        {isExamGuardActive && examSecurity.dynamicWatermark ? (
          <ExamDynamicWatermark
            studentName={effectiveStudentName}
            studentCode={effectiveStudentCode}
            pinCode={activePin}
            theme="dark"
          />
        ) : null}
        {isExamGuardActive && privacyCurtain ? (
          <ExamPrivacyCurtain
            reason={privacyCurtain.reason}
            studentLabel={effectiveStudentName}
            pinCode={activePin}
            requireFullscreenAction={privacyCurtain.mode === 'fullscreen_required'}
            onRequestFullscreen={() => void requestExamFullscreen()}
            onResume={
              privacyCurtain.mode !== 'fullscreen_required'
                ? () => setPrivacyCurtain(null)
                : undefined
            }
          />
        ) : null}
        <ExamGuardToast message={guardToast} />
      </main>
      </>
    );
  }

  // ==================== 4. MOBILE EXAM RESULT SCREEN ====================
  if (submittedResult) {
    return (
      <main className="live-quiz-motion flex min-h-screen items-center justify-center bg-[#f6f8f5] p-4">
        <div className="quiz-enter w-full max-w-md rounded-3xl border border-[#dce3d7] bg-white p-7 text-center shadow-sm space-y-4">
          <QuizCarey
            mascot={selectedMascot}
            mood="celebrating"
            confettiVariant="stage"
            size={84}
            speechBubble="ส่งคำตอบเรียบร้อย เก่งมาก!"
          />
          <h1 className="font-display text-2xl font-black text-[#1f2924]">ส่งคำตอบเรียบร้อยแล้ว!</h1>
          <p className="text-xs font-semibold text-[#75827a]">
            {effectiveStudentName} · {sess.title}
          </p>
          {submittedResult.score !== null && (
            <div className="rounded-2xl bg-[#eaf5ef] p-5">
              <p className="text-xs font-bold text-[#2f7d5b]">คะแนนของคุณ</p>
              <p className="mt-1 font-display text-4xl font-black text-[#1c342b]">
                {submittedResult.score} / {submittedResult.maxScore}
              </p>
            </div>
          )}
          <p className="text-xs font-medium text-[#5b6a5f]">{payload.postSubmitMessage}</p>
        </div>
      </main>
    );
  }

  // ==================== 5. MOBILE EXAM QUESTION-BY-QUESTION UI ====================
  const activeQ = mobileQuestions[currentIdx];
  const activeKey = activeQ ? String(activeQ.number) : '';
  const activeAns = activeKey ? answers[activeKey] : undefined;
  const isFlagged = activeQ ? flagged.includes(activeQ.number) : false;
  const answeredCount = mobileQuestions.filter((q) => {
    const val = answers[String(q.number)];
    return Array.isArray(val) ? val.length > 0 : Boolean(val && String(val).trim());
  }).length;

  return (
    <>
    <div className="exam-print-blocked-notice">
      ไม่อนุญาตให้พิมพ์หรือบันทึกหน้าข้อสอบ (ClassCare 360 Anti-Cheat)
    </div>
    <main
      className={`exam-guard-surface flex min-h-screen flex-col bg-[#f6f8f5] pb-24 ${
        isExamGuardActive && examSecurity.blockCopyPaste ? 'exam-guard-active' : ''
      }`}
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[#e5e8e1] bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <CuteCareyAvatar type={selectedMascot} size={30} animate={false} />
            <div className="min-w-0">
              <p className="truncate text-xs font-extrabold text-[#1f2924]">{sess.title}</p>
              <p className="text-[11px] font-semibold text-[#75827a]">
                ข้อ {currentIdx + 1} จาก {mobileQuestions.length} · ตอบแล้ว {answeredCount} ข้อ
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {mobileRemainingSec !== null ? (
              <span
                className={`inline-flex h-9 items-center gap-1 rounded-xl px-2.5 font-mono text-xs font-black ${
                  mobileRemainingSec <= 300
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-[#eaf5ef] text-[#1c573d]'
                }`}
              >
                <Clock size={13} aria-hidden="true" />
                <span>{formatCountdownDuration(mobileRemainingSec, 's')}</span>
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => setIsNavigatorOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#dce3d7] bg-[#fafbf8] px-3 text-xs font-bold text-[#1f2924]"
            >
              <LayoutGrid size={14} />
              <span>ดูทุกข้อ</span>
            </button>
          </div>
        </div>
      </header>

      {(isOffline || resumedNotice || statusNotice) && (
        <div className="mx-auto w-full max-w-2xl px-4 pt-3 space-y-2">
          {isOffline ? (
            <div className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900">
              <WifiOff size={15} className="shrink-0 text-amber-700" aria-hidden="true" />
              <span>อินเทอร์เน็ตขาดหาย · กำลังเก็บคำตอบไว้ในเครื่องให้อัตโนมัติ (ไม่ถือเป็นการทุจริต)</span>
            </div>
          ) : null}
          {resumedNotice || statusNotice ? (
            <div className="rounded-2xl border border-emerald-200 bg-[#eaf5ef] px-3.5 py-2 text-xs font-bold text-[#1c573d]">
              {statusNotice || 'กู้คืนประวัติการสอบเดิมแล้ว · ทำต่อจากจุดล่าสุดได้เลย'}
            </div>
          ) : null}
        </div>
      )}

      {/* Active Question Card */}
      {activeQ ? (
        <div className="mx-auto w-full max-w-2xl flex-1 p-4 space-y-4">
          <div className="rounded-3xl border border-[#e5e8e1] bg-white p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full bg-[#e6f4ec] px-3 py-1 text-xs font-extrabold text-[#1c573d]">
                ข้อ {currentIdx + 1} ({roundScoreTo2Decimals(activeQ.points)} คะแนน)
              </span>
              <button
                type="button"
                onClick={() =>
                  setFlagged((prev) =>
                    prev.includes(activeQ.number)
                      ? prev.filter((n) => n !== activeQ.number)
                      : [...prev, activeQ.number],
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                  isFlagged
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-[#dce3d7] bg-white text-[#5b6a5f]'
                }`}
              >
                <Flag size={12} className={isFlagged ? 'fill-amber-500 text-amber-600' : ''} />
                <span>{isFlagged ? 'ปักธงทวนอยู่' : 'ปักธงกลับมาทวน'}</span>
              </button>
            </div>

            <h2 className="text-base font-extrabold leading-relaxed text-[#1f2924] sm:text-lg">
              {activeQ.prompt || `คำถามข้อที่ ${currentIdx + 1}`}
            </h2>

            {isSafeExamImageUrl(activeQ.imageUrl) ? (
              <figure className="mx-auto flex flex-col items-center justify-center rounded-2xl border border-[#e5eae2] bg-[#fafbf9] p-3 text-center">
                <button
                  type="button"
                  onClick={() =>
                    setZoomedImage({
                      src: activeQ.imageUrl!,
                      caption: activeQ.imageCaption,
                      title: `ภาพประกอบข้อ ${currentIdx + 1}`,
                    })
                  }
                  className="group mx-auto flex max-w-full flex-col items-center"
                >
                  <img
                    src={activeQ.imageUrl}
                    alt={`ภาพประกอบข้อ ${currentIdx + 1}`}
                    draggable={false}
                    onContextMenu={(e) => {
                      if (isExamGuardActive && examSecurity.blockCopyPaste) e.preventDefault();
                    }}
                    className="mx-auto block max-h-[320px] max-w-full rounded-xl border border-[#e3e9e0] bg-white object-contain shadow-2xs"
                  />
                  <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#4c5751] ring-1 ring-[#dce3d7]">
                    <ZoomIn size={12} aria-hidden="true" />
                    <span>แตะที่ภาพเพื่อขยายดูรายละเอียด</span>
                  </span>
                </button>
                {activeQ.imageCaption ? (
                  <figcaption className="mt-1.5 text-center text-xs font-semibold text-[#5b6a5f]">
                    {activeQ.imageCaption}
                  </figcaption>
                ) : null}
              </figure>
            ) : null}

            {(activeQ.type === 'single_choice' || activeQ.type === 'multiple_choice') && (
              <div className="space-y-2.5 pt-1">
                {getChoiceDisplayOrder(
                  `${activePin}:${studentIdentityKey}`,
                  activeQ.number,
                  (activeQ.choices || []).length,
                  liveSettings.shuffleChoices,
                ).map((origIdx, visualIdx) => {
                  const choiceText = (activeQ.choices || [])[origIdx] || '';
                  const code = normalizeChoiceKey(origIdx);
                  const isSelected =
                    activeQ.type === 'single_choice'
                      ? activeAns === code
                      : Array.isArray(activeAns) && activeAns.includes(code);

                  return (
                    <button
                      key={`${activeQ.id}-ans-${origIdx}`}
                      type="button"
                      onClick={() => {
                        if (activeQ.type === 'single_choice') {
                          setAnswers((prev) => ({ ...prev, [activeKey]: code }));
                        } else {
                          const cur = Array.isArray(activeAns) ? activeAns : [];
                          const next = cur.includes(code)
                            ? cur.filter((x) => x !== code)
                            : [...cur, code];
                          setAnswers((prev) => ({ ...prev, [activeKey]: next }));
                        }
                      }}
                      className={`flex min-h-[54px] w-full items-center gap-3 rounded-2xl border-2 px-3.5 py-2.5 text-left transition ${
                        isSelected
                          ? 'border-[#2f7d5b] bg-[#e6f4ec] text-[#1c573d]'
                          : 'border-[#e5e8e1] bg-[#fafbf9] text-[#1f2924] hover:border-[#bfe0cd]'
                      }`}
                    >
                      <span
                        className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl text-xs font-black ${
                          isSelected ? 'bg-[#2f7d5b] text-white' : 'bg-white border border-[#dce3d7] text-[#55615a]'
                        }`}
                      >
                        {getChoiceDisplayLabel(payload.choiceLabelType, visualIdx)}
                      </span>
                      <span className="flex-1 text-sm font-bold">{choiceText}</span>
                      {isSelected ? <Check size={17} className="shrink-0 text-[#2f7d5b]" /> : null}
                    </button>
                  );
                })}
              </div>
            )}

            {(activeQ.type === 'short_answer' || activeQ.type === 'essay') && (
              <textarea
                rows={activeQ.type === 'essay' ? 5 : 2}
                value={typeof activeAns === 'string' ? activeAns : ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [activeKey]: e.target.value }))}
                placeholder="พิมพ์คำตอบของคุณที่นี่..."
                className="w-full rounded-2xl border border-[#dce3d7] bg-[#fafbf9] p-3.5 text-sm font-semibold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
              />
            )}
          </div>
        </div>
      ) : null}

      {/* Bottom Navigation Bar */}
      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-[#e5e8e1] bg-white px-4 py-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2.5">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-4 text-xs font-bold text-[#1f2924] disabled:opacity-40"
          >
            <ArrowLeft size={15} />
            <span>ข้อก่อนหน้า</span>
          </button>

          {currentIdx + 1 < mobileQuestions.length ? (
            <button
              type="button"
              onClick={() => setCurrentIdx((i) => Math.min(mobileQuestions.length - 1, i + 1))}
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1c342b] px-5 text-xs font-black text-white"
            >
              <span>ข้อถัดไป</span>
              <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                if (answeredCount < mobileQuestions.length || flagged.length > 0) {
                  setIsSubmitConfirmOpen(true);
                } else {
                  void handleSubmitMobileExam();
                }
              }}
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#2f7d5b] px-5 text-xs font-black text-white shadow-sm disabled:opacity-50"
            >
              <Send size={15} />
              <span>{isSubmitting ? 'กำลังส่ง...' : `ส่งข้อสอบ (${answeredCount}/${mobileQuestions.length})`}</span>
            </button>
          )}
        </div>
      </footer>

      {/* All-Questions Navigator Sheet */}
      {isNavigatorOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 sm:items-center sm:p-4"
          onClick={() => setIsNavigatorOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-5 sm:rounded-3xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#1f2924]">ภาพรวมข้อสอบ ({mobileQuestions.length} ข้อ)</h3>
              <button type="button" onClick={() => setIsNavigatorOpen(false)} className="rounded-lg p-1 text-slate-500">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {mobileQuestions.map((q, idx) => {
                const val = answers[String(q.number)];
                const isAnswered = Array.isArray(val) ? val.length > 0 : Boolean(val && String(val).trim());
                const qFlagged = flagged.includes(q.number);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(idx);
                      setIsNavigatorOpen(false);
                    }}
                    className={`relative h-10 rounded-xl border text-xs font-black transition ${
                      idx === currentIdx
                        ? 'border-[#1c342b] bg-[#1c342b] text-white'
                        : qFlagged
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : isAnswered
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-[#e5e8e1] bg-[#fafbf9] text-slate-600'
                    }`}
                  >
                    {idx + 1}
                    {qFlagged ? (
                      <Flag size={9} className="absolute right-1 top-1 fill-amber-500 text-amber-600" />
                    ) : null}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-t border-[#f0f2ee] pt-3 text-[11px] font-bold text-[#75827a]">
              <span>ตอบแล้ว {answeredCount} · ปักธง {flagged.length}</span>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setIsNavigatorOpen(false);
                  if (answeredCount < mobileQuestions.length || flagged.length > 0) {
                    setIsSubmitConfirmOpen(true);
                  } else {
                    void handleSubmitMobileExam();
                  }
                }}
                className="rounded-full bg-[#2f7d5b] px-4 py-2 text-xs font-black text-white"
              >
                ส่งข้อสอบเลย
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Incomplete / Flagged Submit Confirmation Modal */}
      {isSubmitConfirmOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันการส่งข้อสอบ"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          onClick={() => setIsSubmitConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-[28px] bg-white p-6 shadow-2xl space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#fff5e6] text-[#c7741a]">
              <Flag size={22} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-extrabold text-[#1f2924]">ยืนยันการส่งข้อสอบหรือไม่?</h3>
              <p className="mt-1 text-xs font-medium text-[#75827a]">
                {answeredCount < mobileQuestions.length
                  ? `คุณยังไม่ได้ตอบอีก ${mobileQuestions.length - answeredCount} ข้อ`
                  : 'คุณตอบครบทุกข้อแล้ว'}
                {flagged.length > 0 ? ` · ปักธงกลับมาทวนอยู่ ${flagged.length} ข้อ` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setIsSubmitConfirmOpen(false);
                  setIsNavigatorOpen(true);
                }}
                className="h-10 flex-1 rounded-full border border-[#dce3d7] bg-white text-xs font-bold text-[#4c5751]"
              >
                กลับไปทวน
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setIsSubmitConfirmOpen(false);
                  void handleSubmitMobileExam();
                }}
                className="h-10 flex-1 rounded-full bg-[#2f7d5b] text-xs font-extrabold text-white shadow-2xs disabled:opacity-50"
              >
                {isSubmitting ? 'กำลังส่ง...' : 'ยืนยันส่งเลย'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Mobile Exam Warning #1 Modal */}
      {warningModalInfo ? (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-3xl border-2 border-amber-400 bg-white p-6 text-center text-[#1f2924] shadow-2xl space-y-3">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-100 text-amber-700">
              <AlertTriangle size={28} aria-hidden="true" />
            </span>
            <h3 className="font-display text-lg font-black text-rose-700">
              แจ้งเตือนครั้งที่ {warningModalInfo.violationCount} / {warningModalInfo.maxViolations}
            </h3>
            <p className="text-xs font-bold text-[#3f4b44]">
              พบพฤติกรรม: {warningModalInfo.eventLabel}
              {warningModalInfo.questionNumber ? ` (ขณะทำข้อ ${warningModalInfo.questionNumber})` : ''}
            </p>
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700">
              หากพบพฤติกรรมผิดกติกาอีกครั้ง (สลับจอ คัดลอก แคปหน้าจอ หรือออกจากหน้า) ระบบจะระงับสิทธิ์การสอบทันที (ต้องให้คุณครูเปิดสิทธิ์)
            </p>
            <button
              type="button"
              onClick={() => {
                lastViolationAtRef.current = Date.now();
                setWarningModalInfo(null);
              }}
              className="h-10 w-full rounded-2xl bg-[#1c342b] text-xs font-black text-white hover:bg-[#2f7d5b]"
            >
              รับทราบและกลับเข้าทำข้อสอบ
            </button>
          </div>
        </div>
      ) : null}

      {/* Mobile Exam Fullscreen Image Zoom Lightbox */}
      {zoomedImage ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomedImage.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
          onClick={() => setZoomedImage(null)}
        >
          <div
            className="relative flex max-w-3xl flex-col items-center space-y-3 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomedImage(null)}
              aria-label="ปิดภาพขยาย"
              className="absolute -right-2 -top-2 grid h-9 w-9 place-items-center rounded-full bg-white text-slate-900 shadow-lg hover:bg-slate-100"
            >
              <X size={18} aria-hidden="true" />
            </button>
            <img
              src={zoomedImage.src}
              alt={zoomedImage.title}
              draggable={false}
              onContextMenu={(e) => {
                if (isExamGuardActive && examSecurity.blockCopyPaste) e.preventDefault();
              }}
              className="mx-auto max-h-[85vh] max-w-[92vw] rounded-2xl bg-white p-2 object-contain shadow-2xl"
            />
            {zoomedImage.caption ? (
              <p className="rounded-full bg-black/60 px-4 py-1 text-center text-xs font-semibold text-white">
                {zoomedImage.caption}
              </p>
            ) : null}
          </div>
          {isExamGuardActive && examSecurity.dynamicWatermark ? (
            <ExamDynamicWatermark
              studentName={effectiveStudentName}
              studentCode={effectiveStudentCode}
              pinCode={activePin}
              theme="dark"
              zIndexClass="z-[55]"
            />
          ) : null}
        </div>
      ) : null}

      {isExamGuardActive && examSecurity.dynamicWatermark ? (
        <ExamDynamicWatermark
          studentName={effectiveStudentName}
          studentCode={effectiveStudentCode}
          pinCode={activePin}
          theme="light"
        />
      ) : null}
      {isExamGuardActive && privacyCurtain ? (
        <ExamPrivacyCurtain
          reason={privacyCurtain.reason}
          studentLabel={effectiveStudentName}
          pinCode={activePin}
          requireFullscreenAction={privacyCurtain.mode === 'fullscreen_required'}
          onRequestFullscreen={() => void requestExamFullscreen()}
          onResume={
            privacyCurtain.mode !== 'fullscreen_required'
              ? () => setPrivacyCurtain(null)
              : undefined
          }
        />
      ) : null}
      <ExamGuardToast message={guardToast} />
    </main>
    </>
  );
}
