import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  DatabaseZap,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  MonitorPlay,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  StopCircle,
  Trophy,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import QRCode from 'qrcode';
import '../../styles/live-quiz-motion.css';
import { isDemoSession } from '../../lib/auth';
import { isSafeExamImageUrl } from '../../lib/examQuestionImages';
import { computeEffectiveExamScore } from '../../lib/examReadiness';
import {
  DEFAULT_LIVE_QUIZ_SETTINGS,
  HYBRID_EXAM_CHANNEL_NAME,
  LIVE_QUIZ_TIME_PRESETS,
  buildDefaultQuestionsFromOmrConfig,
  createOnlineExamSession,
  fetchOnlineExamSubmissions,
  fetchRecentOnlineExamSessions,
  formatThaiDateTimeShort,
  formatViolationEventLabel,
  getChoiceDisplayLabel,
  getChoiceDisplayOrder,
  getLiveQuizPublicState,
  loadRememberedExamPin,
  markSubmissionsSynced,
  matchesExamSetSession,
  normalizeChoiceKey,
  pushProctorToBehaviorRecords,
  rememberActiveExamPin,
  resolveDisplayNameForLiveQuiz,
  resolveExamSecurityConfig,
  resolveLiveQuizSettings,
  resolveStudentMascot,
  saveTeacherProctorNote,
  teacherUnlockExamSubmission,
  updateOnlineExamSessionState,
  type LiveQuizPublicState,
  type LiveQuizSettings,
  type OnlineExamMode,
  type OnlineExamSessionRecord,
  type OnlineExamSessionSummary,
  type OnlineExamSubmissionRecord,
} from '../../lib/hybridExamService';
import { ExamSessionHistoryPanel } from './ExamSessionHistoryPanel';

const MOBILE_TIME_LIMIT_PRESETS = [0, 15, 30, 45, 60] as const;

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseLocalDateTimeInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}
import { playLiveQuizSound } from '../../lib/liveQuizSounds';
import type { AppSessionContext } from '../../types/core';
import type { AnswerSheetConfig, ExamScoreBand } from '../../types/omr';
import { CuteCareyAvatar } from '../support/CuteCareyAvatar';
import { QuizCarey, QuizPodiumStage, QuizStageBackdrop } from './QuizCarey';
import type { OmrAssessmentOption } from './OmrScanner';

const LIVE_QUIZ_SETTINGS_STORAGE_KEY = 'classcare_live_quiz_settings_v1';
const LIVE_QUIZ_SOUND_STORAGE_KEY = 'classcare_live_quiz_sound_v1';
const EXAM_SECURITY_PREFS_STORAGE_KEY = 'classcare_exam_security_prefs_v1';

interface StoredExamSecurityPrefs {
  antiCheatEnabled: boolean;
  maxViolations: 1 | 2 | 3;
  blockCopyPaste: boolean;
  antiScreenshotShield: boolean;
  dynamicWatermark: boolean;
  requireFullscreen: boolean;
}

const DEFAULT_STORED_SECURITY_PREFS: StoredExamSecurityPrefs = {
  antiCheatEnabled: true,
  maxViolations: 2,
  blockCopyPaste: true,
  antiScreenshotShield: true,
  dynamicWatermark: true,
  requireFullscreen: false,
};

function loadSavedSecurityPrefs(): StoredExamSecurityPrefs {
  try {
    const raw = window.localStorage.getItem(EXAM_SECURITY_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_STORED_SECURITY_PREFS;
    const parsed = JSON.parse(raw) as Partial<StoredExamSecurityPrefs>;
    const maxV = parsed.maxViolations === 1 || parsed.maxViolations === 3 ? parsed.maxViolations : 2;
    return {
      antiCheatEnabled:
        typeof parsed.antiCheatEnabled === 'boolean'
          ? parsed.antiCheatEnabled
          : DEFAULT_STORED_SECURITY_PREFS.antiCheatEnabled,
      maxViolations: maxV,
      blockCopyPaste:
        typeof parsed.blockCopyPaste === 'boolean'
          ? parsed.blockCopyPaste
          : DEFAULT_STORED_SECURITY_PREFS.blockCopyPaste,
      antiScreenshotShield:
        typeof parsed.antiScreenshotShield === 'boolean'
          ? parsed.antiScreenshotShield
          : DEFAULT_STORED_SECURITY_PREFS.antiScreenshotShield,
      dynamicWatermark:
        typeof parsed.dynamicWatermark === 'boolean'
          ? parsed.dynamicWatermark
          : DEFAULT_STORED_SECURITY_PREFS.dynamicWatermark,
      requireFullscreen:
        typeof parsed.requireFullscreen === 'boolean'
          ? parsed.requireFullscreen
          : DEFAULT_STORED_SECURITY_PREFS.requireFullscreen,
    };
  } catch {
    return DEFAULT_STORED_SECURITY_PREFS;
  }
}

function loadSavedSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(LIVE_QUIZ_SOUND_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function loadSavedLiveQuizSettings(): LiveQuizSettings {
  try {
    const raw = window.localStorage.getItem(LIVE_QUIZ_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LIVE_QUIZ_SETTINGS;
    return resolveLiveQuizSettings(JSON.parse(raw) as Partial<LiveQuizSettings>);
  } catch {
    return DEFAULT_LIVE_QUIZ_SETTINGS;
  }
}

interface LiveQuizHostPanelProps {
  config: AnswerSheetConfig;
  session: AppSessionContext | null;
  classrooms: Array<{ id: string; name: string }>;
  activeClassroomId: string;
  onSelectClassroom: (id: string) => void;
  studentsInActiveRoom: Array<{ id: string; student_code: string; first_name: string; last_name: string }>;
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
  preferredMode?: OnlineExamMode;
  onGoToStudio: () => void;
  embeddedInUnifiedShell?: boolean;
}

const OPTION_COLORS = [
  'bg-emerald-600 border-emerald-400 text-white',
  'bg-rose-600 border-rose-400 text-white',
  'bg-amber-500 border-amber-300 text-slate-950',
  'bg-sky-600 border-sky-400 text-white',
  'bg-violet-600 border-violet-400 text-white',
];

export function LiveQuizHostPanel({
  config,
  session,
  classrooms,
  activeClassroomId,
  onSelectClassroom,
  studentsInActiveRoom,
  assessments,
  selectedAssessmentId,
  onSelectAssessment,
  onCreateAssessment,
  onBatchSaveScores,
  preferredMode = 'mobile_exam',
  onGoToStudio,
  embeddedInUnifiedShell = false,
}: LiveQuizHostPanelProps) {
  const [launchMode, setLaunchMode] = useState<OnlineExamMode>(preferredMode);
  const [activeSession, setActiveSession] = useState<OnlineExamSessionRecord | null>(null);
  const [recentSessions, setRecentSessions] = useState<OnlineExamSessionSummary[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);
  const [isLocalFallback, setIsLocalFallback] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedPin, setCopiedPin] = useState(false);
  const [submissions, setSubmissions] = useState<OnlineExamSubmissionRecord[]>([]);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [publicRevealedCorrect, setPublicRevealedCorrect] =
    useState<LiveQuizPublicState['revealed_correct']>(null);
  const [liveQuizSettings, setLiveQuizSettings] = useState<LiveQuizSettings>(() =>
    loadSavedLiveQuizSettings(),
  );
  const [mobileShowScoreImmediately, setMobileShowScoreImmediately] = useState(true);
  const [mobileShuffleChoices, setMobileShuffleChoices] = useState(false);
  const [mobileShuffleQuestions, setMobileShuffleQuestions] = useState(false);
  const [mobileTimeLimitMinutes, setMobileTimeLimitMinutes] = useState(0);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [availableFromLocal, setAvailableFromLocal] = useState('');
  const [availableUntilLocal, setAvailableUntilLocal] = useState('');
  const [securityPrefs, setSecurityPrefs] = useState<StoredExamSecurityPrefs>(() =>
    loadSavedSecurityPrefs(),
  );
  const {
    antiCheatEnabled,
    maxViolations: antiCheatMaxViolations,
    blockCopyPaste,
    antiScreenshotShield,
    dynamicWatermark,
    requireFullscreen,
  } = securityPrefs;
  const updateSecurityPrefs = (patch: Partial<StoredExamSecurityPrefs>) => {
    setSecurityPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(EXAM_SECURITY_PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };
  const [proctorPanelOpen, setProctorPanelOpen] = useState(false);
  const [proctorNoteDrafts, setProctorNoteDrafts] = useState<Record<string, string>>({});
  const [busyProctorSubId, setBusyProctorSubId] = useState<string | null>(null);
  const [hostShowRealNamesOverride, setHostShowRealNamesOverride] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => loadSavedSoundEnabled());
  const [countdownSec, setCountdownSec] = useState(() => loadSavedLiveQuizSettings().secondsPerQuestion);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSyncingScores, setIsSyncingScores] = useState(false);
  const [isCreatingAssess, setIsCreatingAssess] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [zoomedImage, setZoomedImage] = useState<{ src: string; caption?: string; title: string } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const autoRevealedKeyRef = useRef<string | null>(null);
  const prevJoinCountRef = useRef<number>(0);
  const prevStageKeyRef = useRef<string>('');
  const prevSoundTickRef = useRef<number>(-1);

  const toggleHostSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(LIVE_QUIZ_SOUND_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const updateLiveQuizSettings = (patch: Partial<LiveQuizSettings>) => {
    setLiveQuizSettings((prev) => {
      const next = resolveLiveQuizSettings({ ...prev, ...patch });
      try {
        window.localStorage.setItem(LIVE_QUIZ_SETTINGS_STORAGE_KEY, JSON.stringify(next));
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

  useEffect(() => {
    setLaunchMode(preferredMode);
  }, [preferredMode]);

  const workspaceIdForSessions = session?.workspace?.id || '';
  const isDemoWorkspace = Boolean(session && isDemoSession(session));

  const refreshRecentSessions = useCallback(
    async (autoRestoreIfEmpty = false) => {
      setIsLoadingSessions(true);
      try {
        const list = await fetchRecentOnlineExamSessions({
          workspaceId: workspaceIdForSessions,
          isDemo: isDemoWorkspace,
          limit: 30,
        });
        setRecentSessions(list);
        if (autoRestoreIfEmpty) {
          const savedPin = loadRememberedExamPin(workspaceIdForSessions);
          const matchingThisExam = list.filter((item) =>
            matchesExamSetSession(item, {
              templateId: config.id || null,
              assessmentId: selectedAssessmentId || config.assessmentId || null,
              title: config.title,
              subjectName: config.subjectName,
            }),
          );
          const preferred =
            (savedPin ? list.find((item) => item.pin_code === savedPin) : undefined) ||
            matchingThisExam.find((item) => item.status !== 'closed') ||
            list.find((item) => item.status !== 'closed') ||
            matchingThisExam[0] ||
            list[0];
          if (preferred) {
            setActiveSession((prev) => prev ?? preferred);
            setIsLocalFallback(Boolean(preferred.is_local_fallback));
            rememberActiveExamPin(workspaceIdForSessions, preferred.pin_code);
          }
        }
      } finally {
        setIsLoadingSessions(false);
      }
    },
    [
      workspaceIdForSessions,
      isDemoWorkspace,
      config.id,
      config.assessmentId,
      config.title,
      config.subjectName,
      selectedAssessmentId,
    ],
  );

  useEffect(() => {
    void refreshRecentSessions(true);
  }, [refreshRecentSessions]);

  const handleSelectRecentSession = (item: OnlineExamSessionSummary) => {
    setActiveSession(item);
    setIsLocalFallback(Boolean(item.is_local_fallback));
    setLaunchMode(item.mode);
    setSubmissions([]);
    rememberActiveExamPin(workspaceIdForSessions, item.pin_code);
  };

  const authoredQuestions = useMemo(
    () => buildDefaultQuestionsFromOmrConfig(config),
    [config],
  );
  const questionImageCount = useMemo(
    () => authoredQuestions.filter((q) => Boolean(q.imageFileId || q.imageUrl)).length,
    [authoredQuestions],
  );

  const examPortalUrl = activeSession
    ? `${window.location.origin}/exam/${activeSession.pin_code}`
    : '';

  // Generate scannable QR whenever activeSession changes
  useEffect(() => {
    if (!examPortalUrl) {
      setQrDataUrl('');
      return;
    }
    void QRCode.toDataURL(examPortalUrl, {
      width: 280,
      margin: 2,
      color: { dark: '#1c342b', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [examPortalUrl]);

  // Poll live submissions + public answered count + listen to BroadcastChannel
  useEffect(() => {
    if (!activeSession) {
      setPublicRevealedCorrect(null);
      return;
    }
    let active = true;
    setPublicRevealedCorrect(null);

    const refresh = async () => {
      const [subs, pubState] = await Promise.all([
        fetchOnlineExamSubmissions({
          sessionId: activeSession.id,
          workspaceId: session?.workspace?.id || '',
          pinCode: activeSession.pin_code,
          isLocalFallback,
        }),
        getLiveQuizPublicState(activeSession.pin_code),
      ]);
      if (!active) return;
      setSubmissions(subs);
      if (pubState.found) {
        setAnsweredCount(pubState.answered_count);
        setPublicRevealedCorrect(pubState.revealed_correct ?? null);
      }
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(HYBRID_EXAM_CHANNEL_NAME);
        channel.onmessage = (ev) => {
          if (ev.data?.pin === activeSession.pin_code) {
            void refresh();
          }
        };
      }
    } catch {
      // Ignore BroadcastChannel unavailability
    }

    return () => {
      active = false;
      window.clearInterval(timer);
      channel?.close();
    };
  }, [activeSession, isLocalFallback, session?.workspace?.id]);

  const activeLiveSettings = useMemo(
    () => resolveLiveQuizSettings(activeSession?.exam_payload?.liveQuizSettings),
    [activeSession?.exam_payload?.liveQuizSettings],
  );

  // Countdown tick + optional auto-reveal during live quiz 'active' question
  const activeSessionId = activeSession?.id;
  const activeSessionMode = activeSession?.mode;
  const activeSessionStatus = activeSession?.status;
  const activeSessionQuestionIdx = activeSession?.current_question_index;
  const activeSecondsPerQuestion = activeLiveSettings.secondsPerQuestion;
  const activeAutoReveal = activeLiveSettings.autoRevealOnTimeout;
  const activeWorkspaceId = session?.workspace?.id || '';
  const activeSessionPin = activeSession?.pin_code || '';

  useEffect(() => {
    if (!activeSessionId || activeSessionMode !== 'live_quiz' || activeSessionStatus !== 'active') {
      return;
    }
    if (activeSecondsPerQuestion <= 0) {
      setCountdownSec(0);
      return;
    }
    const qIndex = activeSessionQuestionIdx ?? 0;
    const revealKey = `${activeSessionId}:${qIndex}`;
    let remaining = activeSecondsPerQuestion;
    setCountdownSec(remaining);

    const timer = window.setInterval(() => {
      remaining = Math.max(0, remaining - 1);
      setCountdownSec(remaining);
      if (remaining === 0) {
        window.clearInterval(timer);
        if (activeAutoReveal && autoRevealedKeyRef.current !== revealKey) {
          autoRevealedKeyRef.current = revealKey;
          setActiveSession((prev) => (prev ? { ...prev, status: 'revealed' } : prev));
          void updateOnlineExamSessionState({
            sessionId: activeSessionId,
            workspaceId: activeWorkspaceId,
            pinCode: activeSessionPin,
            status: 'revealed',
            isLocalFallback,
          });
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    activeSessionId,
    activeSessionMode,
    activeSessionStatus,
    activeSessionQuestionIdx,
    activeSecondsPerQuestion,
    activeAutoReveal,
    activeWorkspaceId,
    activeSessionPin,
    isLocalFallback,
  ]);

  // Trigger Live Quiz sound effects on clean state transitions
  useEffect(() => {
    if (!activeSessionId || activeSessionMode !== 'live_quiz') {
      prevJoinCountRef.current = 0;
      prevStageKeyRef.current = '';
      return;
    }
    if (activeSessionStatus === 'lobby' && submissions.length > prevJoinCountRef.current) {
      playLiveQuizSound('join', soundEnabled);
    }
    prevJoinCountRef.current = submissions.length;
  }, [activeSessionId, activeSessionMode, activeSessionStatus, submissions.length, soundEnabled]);

  useEffect(() => {
    if (!activeSessionId || activeSessionMode !== 'live_quiz' || !activeSessionStatus) return;
    const stageKey = `${activeSessionId}:${activeSessionStatus}:${activeSessionQuestionIdx ?? 0}`;
    if (stageKey === prevStageKeyRef.current) return;
    const hadPrevious = Boolean(prevStageKeyRef.current);
    prevStageKeyRef.current = stageKey;
    prevSoundTickRef.current = -1;
    if (!hadPrevious && activeSessionStatus === 'lobby') return;
    if (activeSessionStatus === 'active') playLiveQuizSound('start', soundEnabled);
    else if (activeSessionStatus === 'revealed') playLiveQuizSound('reveal', soundEnabled);
    else if (activeSessionStatus === 'closed') playLiveQuizSound('podium', soundEnabled);
  }, [activeSessionId, activeSessionMode, activeSessionStatus, activeSessionQuestionIdx, soundEnabled]);

  useEffect(() => {
    if (
      activeSessionMode !== 'live_quiz' ||
      activeSessionStatus !== 'active' ||
      activeSecondsPerQuestion <= 0
    ) {
      return;
    }
    if (countdownSec <= 0 || countdownSec > 5 || prevSoundTickRef.current === countdownSec) return;
    prevSoundTickRef.current = countdownSec;
    playLiveQuizSound(countdownSec <= 3 ? 'tick_urgent' : 'tick', soundEnabled);
  }, [activeSessionMode, activeSessionStatus, activeSecondsPerQuestion, countdownSec, soundEnabled]);

  const applySchedulePreset = (preset: '30m' | '60m' | '120m' | 'today_17') => {
    const now = new Date();
    const end = new Date(now);
    if (preset === '30m') end.setMinutes(end.getMinutes() + 30);
    else if (preset === '60m') end.setMinutes(end.getMinutes() + 60);
    else if (preset === '120m') end.setMinutes(end.getMinutes() + 120);
    else {
      end.setHours(17, 0, 0, 0);
      if (end.getTime() <= now.getTime()) {
        end.setDate(end.getDate() + 1);
      }
    }
    setScheduleEnabled(true);
    setAvailableFromLocal(toLocalDateTimeInputValue(now));
    setAvailableUntilLocal(toLocalDateTimeInputValue(end));
  };

  const scheduleValidationError = useMemo(() => {
    if (!scheduleEnabled) return null;
    const fromIso = parseLocalDateTimeInputToIso(availableFromLocal);
    const untilIso = parseLocalDateTimeInputToIso(availableUntilLocal);
    if (availableFromLocal && !fromIso) return 'รูปแบบเวลาเริ่มไม่ถูกต้อง';
    if (availableUntilLocal && !untilIso) return 'รูปแบบเวลาสิ้นสุดไม่ถูกต้อง';
    if (fromIso && untilIso && Date.parse(untilIso) <= Date.parse(fromIso)) {
      return 'เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่มเปิดสอบ';
    }
    if (!fromIso && !untilIso) {
      return 'กรุณากำหนดอย่างน้อยเวลาเริ่มหรือเวลาปิดสอบ (หรือกดปิดสวิตช์ตั้งเวลา)';
    }
    return null;
  }, [scheduleEnabled, availableFromLocal, availableUntilLocal]);

  const handleLaunchSession = async (targetMode: OnlineExamMode = launchMode) => {
    if (scheduleValidationError) {
      setToastMsg(scheduleValidationError);
      return;
    }
    setIsLaunching(true);
    setToastMsg(null);
    setHostShowRealNamesOverride(false);
    setProctorPanelOpen(false);
    autoRevealedKeyRef.current = null;
    const activeRoom = classrooms.find((c) => c.id === activeClassroomId);
    const sessionSettings: LiveQuizSettings =
      targetMode === 'live_quiz'
        ? resolveLiveQuizSettings({ ...liveQuizSettings, shuffleQuestions: false })
        : {
            ...DEFAULT_LIVE_QUIZ_SETTINGS,
            shuffleChoices: mobileShuffleChoices,
            shuffleQuestions: mobileShuffleQuestions,
          };
    const availableFrom = scheduleEnabled ? parseLocalDateTimeInputToIso(availableFromLocal) : null;
    const availableUntil = scheduleEnabled ? parseLocalDateTimeInputToIso(availableUntilLocal) : null;
    const timeLimitMinutes = targetMode === 'mobile_exam' ? mobileTimeLimitMinutes : 0;
    try {
      const res = await createOnlineExamSession({
        workspaceId: session?.workspace?.id || '',
        classroomId: activeClassroomId || null,
        classroomName: activeRoom?.name || null,
        assessmentId: selectedAssessmentId || null,
        createdBy: session?.profile?.id || null,
        mode: targetMode,
        config,
        questions: authoredQuestions,
        students: studentsInActiveRoom,
        isDemo: Boolean(session && isDemoSession(session)),
        timeLimitMinutes,
        showScoreImmediately: targetMode === 'mobile_exam' ? mobileShowScoreImmediately : true,
        liveQuizSettings: sessionSettings,
        examSecurity: {
          availableFrom,
          availableUntil,
          timeLimitMinutes,
          antiCheatEnabled,
          maxViolations: antiCheatMaxViolations,
          blockCopyPaste,
          antiScreenshotShield,
          dynamicWatermark,
          requireFullscreen,
        },
      });

      if (res.session) {
        setActiveSession(res.session);
        setIsLocalFallback(Boolean(res.isLocalFallback));
        setSubmissions([]);
        rememberActiveExamPin(workspaceIdForSessions, res.session.pin_code);
        void refreshRecentSessions(false);
      } else {
        setToastMsg(res.error || 'ไม่สามารถเปิดห้องสอบได้');
      }
    } finally {
      setIsLaunching(false);
    }
  };

  const handleManualRefreshSubmissions = async () => {
    if (!activeSession) return;
    const fresh = await fetchOnlineExamSubmissions({
      sessionId: activeSession.id,
      workspaceId: session?.workspace?.id || '',
      pinCode: activeSession.pin_code,
      isLocalFallback,
    });
    setSubmissions(fresh);
  };

  const handleUnlockStudent = async (sub: OnlineExamSubmissionRecord, resetAnswers: boolean) => {
    if (!activeSession) return;
    setBusyProctorSubId(sub.id);
    try {
      const note = proctorNoteDrafts[sub.id];
      const res = await teacherUnlockExamSubmission({
        workspaceId: session?.workspace?.id || '',
        sessionId: activeSession.id,
        pinCode: activeSession.pin_code,
        submission: sub,
        resetAnswers,
        teacherNote: note,
        isLocalFallback,
      });
      if (res.ok) {
        setToastMsg(
          resetAnswers
            ? `เปิดสิทธิ์ให้ ${sub.student_name} เริ่มทำข้อสอบใหม่แล้ว`
            : `เปิดสิทธิ์ให้ ${sub.student_name} ทำข้อสอบต่อจากเดิมแล้ว`,
        );
        await handleManualRefreshSubmissions();
        void refreshRecentSessions(false);
      } else {
        setToastMsg(res.error || 'ไม่สามารถปลดล็อกสิทธิ์ได้');
      }
    } finally {
      setBusyProctorSubId(null);
    }
  };

  const handleSaveProctorNote = async (sub: OnlineExamSubmissionRecord) => {
    if (!activeSession) return;
    const note = (proctorNoteDrafts[sub.id] || '').trim();
    if (!note) return;
    setBusyProctorSubId(sub.id);
    try {
      const res = await saveTeacherProctorNote({
        workspaceId: session?.workspace?.id || '',
        sessionId: activeSession.id,
        pinCode: activeSession.pin_code,
        submission: sub,
        teacherNote: note,
        isLocalFallback,
      });
      if (res.ok) {
        setToastMsg(`บันทึกหมายเหตุพฤติกรรมของ ${sub.student_name} แล้ว`);
        setProctorNoteDrafts((prev) => ({ ...prev, [sub.id]: '' }));
        await handleManualRefreshSubmissions();
      } else {
        setToastMsg(res.error || 'ไม่สามารถบันทึกหมายเหตุได้');
      }
    } finally {
      setBusyProctorSubId(null);
    }
  };

  const handlePushToBehaviorBoard = async (sub: OnlineExamSubmissionRecord) => {
    if (!activeSession) return;
    setBusyProctorSubId(sub.id);
    try {
      const customNote = (proctorNoteDrafts[sub.id] || '').trim();
      const res = await pushProctorToBehaviorRecords({
        workspaceId: session?.workspace?.id || '',
        sessionId: activeSession.id,
        pinCode: activeSession.pin_code,
        sessionTitle: activeSession.title,
        recordedBy: session?.profile?.id || null,
        submission: sub,
        customDescription: customNote || undefined,
        isLocalFallback,
      });
      if (res.ok) {
        setToastMsg(`ส่งบันทึกพฤติกรรมของ ${sub.student_name} ไปหน้า "พฤติกรรม" แล้ว`);
        await handleManualRefreshSubmissions();
      } else {
        setToastMsg(res.error || 'ไม่สามารถบันทึกลงสมุดพฤติกรรมได้');
      }
    } finally {
      setBusyProctorSubId(null);
    }
  };

  const activeMaxViolations =
    activeSession?.max_violations ??
    activeSession?.exam_payload?.examSecurity?.maxViolations ??
    2;
  const suspendedSubmissions = useMemo(
    () => submissions.filter((s) => s.proctor_status === 'suspended'),
    [submissions],
  );
  const warnedSubmissions = useMemo(
    () => submissions.filter((s) => s.proctor_status === 'warned'),
    [submissions],
  );
  const proctorSortedSubmissions = useMemo(() => {
    const rank = (status?: string) =>
      status === 'suspended' ? 0 : status === 'warned' ? 1 : 2;
    return [...submissions].sort(
      (a, b) =>
        rank(a.proctor_status) - rank(b.proctor_status) ||
        (b.violation_count || 0) - (a.violation_count || 0),
    );
  }, [submissions]);

  const handleUpdateState = async (patch: {
    status?: OnlineExamSessionRecord['status'];
    currentQuestionIndex?: number;
  }) => {
    if (!activeSession) return;
    const nextSession: OnlineExamSessionRecord = {
      ...activeSession,
      ...(patch.status ? { status: patch.status } : {}),
      ...(typeof patch.currentQuestionIndex === 'number'
        ? { current_question_index: patch.currentQuestionIndex }
        : {}),
    };
    setActiveSession(nextSession);
    await updateOnlineExamSessionState({
      sessionId: activeSession.id,
      workspaceId: session?.workspace?.id || '',
      pinCode: activeSession.pin_code,
      status: patch.status,
      currentQuestionIndex: patch.currentQuestionIndex,
      isLocalFallback,
    });
    void refreshRecentSessions(false);
  };

  const handleQuickCreateAssessment = async () => {
    setIsCreatingAssess(true);
    try {
      const rawTotalPts = authoredQuestions.reduce(
        (s, q) => s + (Number.isFinite(q.points) && q.points >= 0 ? q.points : 1),
        0,
      );
      const effectiveMax = computeEffectiveExamScore(rawTotalPts, rawTotalPts, config.scaledMaxScore).maxScore;
      await onCreateAssessment({
        title: config.title || 'แบบทดสอบออนไลน์',
        subjectName: config.subjectName || 'วิชาทั่วไป',
        maxScore: Math.max(0.05, effectiveMax),
        category: config.scoreCategory,
      });
    } finally {
      setIsCreatingAssess(false);
    }
  };

  const isActiveSessionMatchingConfig = useMemo(
    () =>
      Boolean(
        activeSession &&
          matchesExamSetSession(activeSession, {
            templateId: config.id || null,
            assessmentId: selectedAssessmentId || config.assessmentId || null,
            title: config.title,
            subjectName: config.subjectName,
          }),
      ),
    [
      activeSession,
      config.id,
      config.assessmentId,
      config.title,
      config.subjectName,
      selectedAssessmentId,
    ],
  );

  const handleSyncToGradebook = async () => {
    if (!activeSession) return;
    let targetAssessmentId = selectedAssessmentId || activeSession.assessment_id || null;
    if (!targetAssessmentId) {
      const rawTotalPts = authoredQuestions.reduce(
        (s, q) => s + (Number.isFinite(q.points) && q.points >= 0 ? q.points : 1),
        0,
      );
      const effectiveMaxFromConfig = computeEffectiveExamScore(
        rawTotalPts,
        rawTotalPts,
        config.scaledMaxScore,
      ).maxScore;
      const effectiveMax =
        activeSession.exam_payload?.totalScore ||
        (isActiveSessionMatchingConfig ? effectiveMaxFromConfig : 10);
      const created = await onCreateAssessment({
        title: activeSession.title || config.title || 'แบบทดสอบออนไลน์',
        subjectName: activeSession.subject_name || config.subjectName || 'วิชาทั่วไป',
        maxScore: Math.max(0.05, effectiveMax),
        category: config.scoreCategory,
      });
      if (!created) return;
      targetAssessmentId = created;
    }

    const eligibleSubs = submissions.filter(
      (s) =>
        Boolean(s.student_id) &&
        s.proctor_status !== 'suspended' &&
        (activeSession.mode === 'live_quiz' ||
          Boolean(s.submitted_at) ||
          activeSession.status === 'closed'),
    );

    const effectiveScaleMax = isActiveSessionMatchingConfig ? config.scaledMaxScore : null;
    const matched = eligibleSubs.map((s) => ({
      studentId: s.student_id!,
      score: computeEffectiveExamScore(
        Number(s.score || 0),
        Number(s.max_score || 0),
        effectiveScaleMax,
      ).totalScore,
      note:
        activeSession.mode === 'live_quiz'
          ? `ควิซสด PIN ${activeSession.pin_code}`
          : `สอบออนไลน์ PIN ${activeSession.pin_code}`,
    }));

    if (matched.length === 0) {
      setToastMsg(
        'ยังไม่มีผู้เข้าสอบที่พร้อมนำคะแนนลงสมุดคะแนน (ต้องจับคู่รายชื่อห้อง ไม่ถูกระงับสิทธิ์ และส่งคำตอบหรือปิดห้องแล้ว)',
      );
      return;
    }

    setIsSyncingScores(true);
    try {
      const ok = await onBatchSaveScores(matched, targetAssessmentId);
      if (ok) {
        const syncedIds = eligibleSubs.map((s) => s.id);
        const syncedIdSet = new Set(syncedIds);
        await markSubmissionsSynced({
          workspaceId: session?.workspace?.id || '',
          sessionId: activeSession.id,
          pinCode: activeSession.pin_code,
          submissionIds: syncedIds,
          isLocalFallback,
        });
        setSubmissions((prev) =>
          prev.map((s) => (syncedIdSet.has(s.id) ? { ...s, synced_to_gradebook: true } : s)),
        );
        setToastMsg(`บันทึกคะแนนนักเรียน ${matched.length} คนลงสมุดคะแนนเรียบร้อยแล้ว!`);
      }
    } finally {
      setIsSyncingScores(false);
    }
  };

  const toggleFullscreen = () => {
    if (!stageRef.current) return;
    if (!document.fullscreenElement) {
      void stageRef.current.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      void document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  const stageQuestions = useMemo(() => {
    const payloadQuestions = activeSession?.exam_payload?.questions;
    return payloadQuestions && payloadQuestions.length > 0 ? payloadQuestions : authoredQuestions;
  }, [activeSession?.exam_payload?.questions, authoredQuestions]);
  const stageQuestionIdx = Math.min(
    Math.max(0, activeSession?.current_question_index || 0),
    Math.max(0, stageQuestions.length - 1),
  );
  const stageQuestion = stageQuestions[stageQuestionIdx] || stageQuestions[0];
  const stageChoiceLabelType =
    activeSession?.exam_payload?.choiceLabelType || config.choiceLabelType;
  const matchingAuthoredQuestion =
    isActiveSessionMatchingConfig && stageQuestion
      ? authoredQuestions.find((q) => q.number === stageQuestion.number)
      : undefined;
  const isRevealed = activeSession?.status === 'revealed';
  const isCurrentBonus = Boolean(
    publicRevealedCorrect?.isBonus ||
      (matchingAuthoredQuestion && config.bonusQuestions?.[matchingAuthoredQuestion.number]),
  );
  const revealedCorrectKeys = useMemo(() => {
    if (!isRevealed) return new Set<string>();
    if (publicRevealedCorrect?.correctChoices?.length) {
      return new Set(publicRevealedCorrect.correctChoices.map((k) => k.trim().toUpperCase()));
    }
    if (publicRevealedCorrect?.correctChoice) {
      return new Set([publicRevealedCorrect.correctChoice.trim().toUpperCase()]);
    }
    if (!matchingAuthoredQuestion) return new Set<string>();
    if (
      matchingAuthoredQuestion.type === 'multiple_choice' &&
      matchingAuthoredQuestion.correctChoices?.length
    ) {
      return new Set(matchingAuthoredQuestion.correctChoices.map((k) => k.trim().toUpperCase()));
    }
    if (matchingAuthoredQuestion.correctChoice) {
      return new Set([matchingAuthoredQuestion.correctChoice.trim().toUpperCase()]);
    }
    return new Set<string>();
  }, [isRevealed, publicRevealedCorrect, matchingAuthoredQuestion]);
  const revealedShortAnswers =
    publicRevealedCorrect?.acceptedTextAnswers?.length
      ? publicRevealedCorrect.acceptedTextAnswers
      : matchingAuthoredQuestion?.acceptedTextAnswers || [];
  const maxLeaderboardPts = Math.max(1, ...submissions.map((s) => s.live_points || Math.round(s.score * 100)));
  const hasOnlyPlaceholderPrompts = useMemo(
    () =>
      authoredQuestions.length > 0 &&
      authoredQuestions.every((q) => {
        const txt = (q.prompt || '').trim();
        return !txt || /^ข้อที่ \d+ \(.+\)$/.test(txt);
      }),
    [authoredQuestions],
  );

  return (
    <div className="space-y-4">
      {/* Control & Context Setup Card */}
      <div className="exam-bento-card p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#dfd3fb] bg-[#f3eeff] text-[#7c3aed]">
              <MonitorPlay size={15} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-base font-extrabold text-[#1f2924]">
                สอบบนมือถือ &amp; ควิซสดทั้งห้อง
              </h2>
              <p className="text-xs font-medium text-[#75827a]">
                ชุดข้อสอบ "{config.title}" ({authoredQuestions.length} ข้อ) · แชร์ด้วย PIN 6 หลัก หรือ QR Code
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onGoToStudio}
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-full border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-xs font-bold text-[#1f2924] transition hover:bg-[#f0f3ee]"
          >
            แก้ไขโจทย์และเฉลย
          </button>
        </div>

        {/* Friendly guard if teacher only used Quick OMR Key and hasn't typed question text yet */}
        {hasOnlyPlaceholderPrompts ? (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-[#f5dfc0] bg-[#fffaf0] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#c7741a]" aria-hidden="true" />
              <div className="text-xs">
                <p className="font-extrabold text-[#7d5207]">
                  ข้อสอบชุดนี้ยังไม่มีข้อความโจทย์ (ตั้งไว้เฉพาะเฉลย OMR)
                </p>
                <p className="mt-0.5 font-medium text-[#946208]">
                  หากเปิดสอบบนมือถือหรือควิซสดตอนนี้ นักเรียนจะเห็นเป็น "ข้อที่ 1, ข้อที่ 2..." — แนะนำให้พิมพ์โจทย์หรือให้ AI ช่วยสร้างก่อน
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onGoToStudio}
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-full bg-[#c7741a] px-3.5 text-xs font-extrabold text-white transition hover:brightness-105"
            >
              ไปพิมพ์โจทย์ / AI สร้างโจทย์
            </button>
          </div>
        ) : null}

        {/* Select Mode + Classroom (hidden when unified top bar already has classroom selector) + Assessment */}
        <div className={`grid gap-3 ${embeddedInUnifiedShell ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
          <div>
            <label className="block text-[11px] font-bold text-[#75827a]">เลือกรูปแบบห้องสอบ</label>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-full bg-[#f2f4ef] p-1">
              <button
                type="button"
                onClick={() => setLaunchMode('mobile_exam')}
                className={`inline-flex h-8 items-center justify-center gap-1 rounded-full text-xs font-extrabold transition ${
                  launchMode === 'mobile_exam'
                    ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                    : 'text-[#5b6a5f]'
                }`}
              >
                <Smartphone size={13} aria-hidden="true" />
                <span>สอบบนมือถือ</span>
              </button>
              <button
                type="button"
                onClick={() => setLaunchMode('live_quiz')}
                className={`inline-flex h-8 items-center justify-center gap-1 rounded-full text-xs font-extrabold transition ${
                  launchMode === 'live_quiz'
                    ? 'bg-[#6d28d9] text-white shadow-2xs'
                    : 'text-[#5b6a5f]'
                }`}
              >
                <MonitorPlay size={13} aria-hidden="true" />
                <span>ควิซสด</span>
              </button>
            </div>
          </div>

          {!embeddedInUnifiedShell ? (
            <div>
              <label className="block text-[11px] font-bold text-[#75827a]">ห้องเรียนเป้าหมาย</label>
              <select
                value={activeClassroomId}
                onChange={(e) => onSelectClassroom(e.target.value)}
                className="mt-1 h-10 w-full rounded-full border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-xs font-bold text-[#1f2924] outline-none"
              >
                {classrooms.length === 0 ? <option value="">ห้องเรียนทั่วไป</option> : null}
                {classrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <label className="block text-[11px] font-bold text-[#75827a]">ช่องคะแนน ปพ.๕ ที่เชื่อมไว้</label>
            <div className="mt-1 flex gap-1.5">
              <select
                value={selectedAssessmentId || ''}
                onChange={(e) => onSelectAssessment(e.target.value || null)}
                className="h-10 min-w-0 flex-1 rounded-full border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-xs font-bold text-[#1f2924] outline-none"
              >
                <option value="">เลือกช่องคะแนนภายหลัง...</option>
                {assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} (เต็ม {a.max_score})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={isCreatingAssess}
                onClick={() => void handleQuickCreateAssessment()}
                title="สร้างช่องคะแนนใหม่ทันที"
                className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full border border-[#bfe0cd] bg-[#eaf5ef] px-3.5 text-xs font-extrabold text-[#1c573d]"
              >
                <Plus size={14} aria-hidden="true" />
                <span>สร้างช่อง</span>
              </button>
            </div>
          </div>
        </div>

        {/* Teacher Settings Panel */}
        {launchMode === 'live_quiz' ? (
          <div className="rounded-2xl border border-[#e3e0f3] bg-[#faf9ff] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={14} className="text-[#6d28d9]" aria-hidden="true" />
                <h3 className="text-xs font-extrabold text-[#2b1f5c]">ตั้งค่าควิซสดก่อนเปิดห้อง</h3>
              </div>
              {activeSession ? (
                <span className="text-[11px] font-semibold text-[#6b5ca5]">
                  ปรับแล้วกด "สร้าง PIN ห้องใหม่" เพื่อให้มีผลกับห้องใหม่
                </span>
              ) : null}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {/* Time per question */}
              <div className="rounded-xl border border-[#ece9f8] bg-white p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-[#1f2924]">เวลาต่อข้อ</span>
                  <span className="text-[11px] font-bold text-[#6d28d9]">
                    {liveQuizSettings.secondsPerQuestion > 0
                      ? `${liveQuizSettings.secondsPerQuestion} วินาที/ข้อ`
                      : 'ไม่จำกัดเวลา'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {LIVE_QUIZ_TIME_PRESETS.map((sec) => {
                    const active = liveQuizSettings.secondsPerQuestion === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => updateLiveQuizSettings({ secondsPerQuestion: sec })}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                          active
                            ? 'bg-[#6d28d9] text-white shadow-2xs'
                            : 'bg-[#f4f2fb] text-[#4c456e] hover:bg-[#e9e4f8]'
                        }`}
                      >
                        {sec === 0 ? 'ไม่จำกัด' : `${sec} วิ`}
                      </button>
                    );
                  })}
                </div>
                <label
                  className={`flex items-center gap-2 pt-0.5 text-[11px] font-semibold ${
                    liveQuizSettings.secondsPerQuestion === 0
                      ? 'cursor-not-allowed text-[#a3a9a5]'
                      : 'cursor-pointer text-[#4c5751]'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={liveQuizSettings.secondsPerQuestion === 0}
                    checked={liveQuizSettings.autoRevealOnTimeout}
                    onChange={(e) =>
                      updateLiveQuizSettings({ autoRevealOnTimeout: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-[#6d28d9]"
                  />
                  <span>เฉลยอัตโนมัติทันทีเมื่อหมดเวลา</span>
                </label>
              </div>

              {/* Identity display */}
              <div className="rounded-xl border border-[#ece9f8] bg-white p-3 space-y-2">
                <span className="block text-[11px] font-extrabold text-[#1f2924]">
                  ชื่อที่แสดงบนจอ &amp; กระดานอันดับ
                </span>
                <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[#f4f2fb] p-1">
                  <button
                    type="button"
                    onClick={() => updateLiveQuizSettings({ identityDisplayMode: 'nickname' })}
                    className={`h-7 rounded-full text-[11px] font-extrabold transition ${
                      liveQuizSettings.identityDisplayMode === 'nickname'
                        ? 'bg-white text-[#6d28d9] shadow-2xs'
                        : 'text-[#5c5678]'
                    }`}
                  >
                    ชื่อเล่นสุ่ม
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLiveQuizSettings({ identityDisplayMode: 'real_name' })}
                    className={`h-7 rounded-full text-[11px] font-extrabold transition ${
                      liveQuizSettings.identityDisplayMode === 'real_name'
                        ? 'bg-white text-[#6d28d9] shadow-2xs'
                        : 'text-[#5c5678]'
                    }`}
                  >
                    แสดงชื่อจริง
                  </button>
                </div>
                {liveQuizSettings.identityDisplayMode === 'nickname' ? (
                  <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] font-semibold text-[#4c5751]">
                    <input
                      type="checkbox"
                      checked={liveQuizSettings.allowCustomNickname}
                      onChange={(e) =>
                        updateLiveQuizSettings({ allowCustomNickname: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-[#6d28d9]"
                    />
                    <span>ให้นักเรียนพิมพ์แก้ชื่อเล่นเองได้ (ปิด = ใช้ชื่อสุ่มจากระบบ)</span>
                  </label>
                ) : (
                  <p className="pt-0.5 text-[11px] font-medium text-[#6b5ca5]">
                    นักเรียนจะเห็นชื่อ-นามสกุลจริงบนจอโปรเจกเตอร์และอันดับ Top 5 ทันที
                  </p>
                )}
              </div>

              {/* Scoring mode */}
              <div className="rounded-xl border border-[#ece9f8] bg-white p-3 space-y-2">
                <span className="block text-[11px] font-extrabold text-[#1f2924]">
                  การคิดแต้มเกมควิซสด
                </span>
                <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[#f4f2fb] p-1">
                  <button
                    type="button"
                    onClick={() => updateLiveQuizSettings({ scoringMode: 'speed_bonus' })}
                    className={`h-7 rounded-full text-[11px] font-extrabold transition ${
                      liveQuizSettings.scoringMode === 'speed_bonus'
                        ? 'bg-white text-[#6d28d9] shadow-2xs'
                        : 'text-[#5c5678]'
                    }`}
                  >
                    ตอบเร็วได้แต้มเพิ่ม
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLiveQuizSettings({ scoringMode: 'fixed_points' })}
                    className={`h-7 rounded-full text-[11px] font-extrabold transition ${
                      liveQuizSettings.scoringMode === 'fixed_points'
                        ? 'bg-white text-[#6d28d9] shadow-2xs'
                        : 'text-[#5c5678]'
                    }`}
                  >
                    ตอบถูกได้แต้มเท่ากัน
                  </button>
                </div>
                <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] font-semibold text-[#4c5751]">
                  <input
                    type="checkbox"
                    checked={liveQuizSettings.streakBonusEnabled}
                    onChange={(e) =>
                      updateLiveQuizSettings({ streakBonusEnabled: e.target.checked })
                    }
                    className="h-3.5 w-3.5 accent-[#6d28d9]"
                  />
                  <span>โบนัสตอบถูกต่อเนื่อง (Streak +100 ถึง +500 แต้ม)</span>
                </label>
                <p className="text-[10px] font-medium text-[#75827a]">
                  * คะแนนเข้า ปพ.๕ ยังคิดจากจำนวนข้อที่ตอบถูกจริงเสมอ
                </p>
              </div>

              {/* Extra room options */}
              <div className="rounded-xl border border-[#ece9f8] bg-white p-3 space-y-2">
                <span className="block text-[11px] font-extrabold text-[#1f2924]">ตัวเลือกเพิ่มเติม</span>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-[#4c5751]">
                  <input
                    type="checkbox"
                    checked={liveQuizSettings.showLeaderboardBetweenQuestions}
                    onChange={(e) =>
                      updateLiveQuizSettings({
                        showLeaderboardBetweenQuestions: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 accent-[#6d28d9]"
                  />
                  <span>แสดงอันดับคะแนน Top 5 หลังเฉลยแต่ละข้อ</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-[#4c5751]">
                  <input
                    type="checkbox"
                    checked={liveQuizSettings.shuffleChoices}
                    onChange={(e) => updateLiveQuizSettings({ shuffleChoices: e.target.checked })}
                    className="h-3.5 w-3.5 accent-[#6d28d9]"
                  />
                  <span>สลับลำดับตัวเลือก (ป้องกันลอกตำแหน่ง ก/ข/ค/ง)</span>
                </label>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#e5e8e1] bg-[#fafbf9] p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[#4c5751]">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-[#1c573d]">
                <SlidersHorizontal size={13} aria-hidden="true" />
                <span>ตั้งค่าสอบบนมือถือ:</span>
              </span>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={mobileShowScoreImmediately}
                  onChange={(e) => setMobileShowScoreImmediately(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#2f7d5b]"
                />
                <span>แสดงคะแนนให้นักเรียนเห็นทันทีหลังส่ง</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={mobileShuffleChoices}
                  onChange={(e) => setMobileShuffleChoices(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#2f7d5b]"
                />
                <span>สลับลำดับตัวเลือก</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={mobileShuffleQuestions}
                  onChange={(e) => setMobileShuffleQuestions(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#2f7d5b]"
                />
                <span>สลับลำดับโจทย์ (สุ่มเรียงข้อแยกแต่ละคน)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[#eceee9] pt-2.5 text-xs">
              <span className="font-extrabold text-[#1f2924]">เวลาในการทำข้อสอบ:</span>
              <div className="flex flex-wrap gap-1.5">
                {MOBILE_TIME_LIMIT_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setMobileTimeLimitMinutes(mins)}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                      mobileTimeLimitMinutes === mins
                        ? 'bg-[#2f7d5b] text-white shadow-2xs'
                        : 'bg-white text-[#4c5751] ring-1 ring-[#dce3d7] hover:bg-[#f0f3ee]'
                    }`}
                  >
                    {mins === 0 ? 'ไม่จำกัดเวลา' : `${mins} นาที`}
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5c6861]">
                <span>กำหนดเอง (นาที):</span>
                <input
                  type="number"
                  min={0}
                  max={360}
                  value={mobileTimeLimitMinutes}
                  onChange={(e) =>
                    setMobileTimeLimitMinutes(Math.max(0, Math.min(360, Number(e.target.value) || 0)))
                  }
                  className="h-7 w-16 rounded-lg border border-[#dce3d7] bg-white px-2 text-center font-mono text-xs font-bold text-[#1f2924] outline-none"
                />
              </label>
            </div>
          </div>
        )}

        {/* Shared Schedule Window & Anti-Cheat Protection Card */}
        <div className="rounded-2xl border border-[#dce6dc] bg-[#f8fbf8] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock size={15} className="text-[#1c573d]" aria-hidden="true" />
              <h3 className="text-xs font-extrabold text-[#1c342b]">
                กำหนดห้วงเวลาสอบ &amp; ระบบป้องกันการโกง (Anti-Cheat)
              </h3>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#1c573d]">
              <input
                type="checkbox"
                checked={scheduleEnabled}
                onChange={(e) => setScheduleEnabled(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#2f7d5b]"
              />
              <span>เปิดใช้ห้วงเวลาเปิด–ปิดห้องสอบ</span>
            </label>
          </div>

          {scheduleEnabled ? (
            <div className="space-y-2.5 rounded-xl border border-[#dce6dc] bg-white p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-[#5c6861]">ช่วงเวลาด่วน:</span>
                {[
                  { id: '30m' as const, label: 'เปิด 30 นาที' },
                  { id: '60m' as const, label: 'เปิด 1 ชม.' },
                  { id: '120m' as const, label: 'เปิด 2 ชม.' },
                  { id: 'today_17' as const, label: 'ถึง 17:00 น. วันนี้' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applySchedulePreset(p.id)}
                    className="rounded-full bg-[#eaf5ef] px-2.5 py-0.5 text-[11px] font-bold text-[#1c573d] hover:bg-[#d8eee1]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-[#5c6861]">
                    เริ่มเปิดเข้าสอบได้ตั้งแต่
                  </label>
                  <input
                    type="datetime-local"
                    value={availableFromLocal}
                    onChange={(e) => setAvailableFromLocal(e.target.value)}
                    className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs font-bold text-[#1f2924] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#5c6861]">
                    ปิดรับการเข้าสอบเวลา
                  </label>
                  <input
                    type="datetime-local"
                    value={availableUntilLocal}
                    onChange={(e) => setAvailableUntilLocal(e.target.value)}
                    className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs font-bold text-[#1f2924] outline-none"
                  />
                </div>
              </div>
              {scheduleValidationError ? (
                <p className="text-[11px] font-bold text-rose-600">{scheduleValidationError}</p>
              ) : (
                <p className="text-[11px] font-medium text-[#5c6861]">
                  นอกเหนือช่วงเวลานี้หรือเมื่อครูปิดห้อง นักเรียนจะเข้าลิงก์/PIN เพื่อดูข้อสอบไม่ได้
                </p>
              )}
            </div>
          ) : null}

          <div className="space-y-2.5 pt-0.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#1f2924]">
                <input
                  type="checkbox"
                  checked={antiCheatEnabled}
                  onChange={(e) => updateSecurityPrefs({ antiCheatEnabled: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#2f7d5b]"
                />
                <ShieldAlert size={14} className="text-amber-600" aria-hidden="true" />
                <span>ป้องกันสลับจอ / พับแอป / แบ่งหน้าจอ และตรวจจับการโกงอัตโนมัติ</span>
              </label>

              {antiCheatEnabled ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-bold text-[#5c6861]">ระงับสิทธิ์เมื่อครบ:</span>
                  {([1, 2, 3] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => updateSecurityPrefs({ maxViolations: n })}
                      className={`rounded-full px-2.5 py-0.5 font-extrabold transition ${
                        antiCheatMaxViolations === n
                          ? 'bg-[#2f7d5b] text-white shadow-2xs'
                          : 'bg-white text-[#4c5751] ring-1 ring-[#dce3d7] hover:bg-[#f0f3ee]'
                      }`}
                    >
                      {n === 2 ? '2 ครั้ง (แนะนำ)' : `${n} ครั้ง`}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="grid gap-2 rounded-xl border border-[#dce6dc] bg-white p-3 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={antiScreenshotShield}
                  onChange={(e) => updateSecurityPrefs({ antiScreenshotShield: e.target.checked })}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#2f7d5b]"
                />
                <span className="leading-snug">
                  <strong className="block text-[#1f2924]">ป้องกันแคปหน้าจอ / บันทึกหน้าจอ / สั่งพิมพ์</strong>
                  <span className="text-[11px] font-medium text-[#5c6861]">
                    ซ่อนหน้าจอทันทีเมื่อหลุดโฟกัส กด PrintScreen หรือสั่งพิมพ์
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={blockCopyPaste}
                  onChange={(e) => updateSecurityPrefs({ blockCopyPaste: e.target.checked })}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#2f7d5b]"
                />
                <span className="leading-snug">
                  <strong className="block text-[#1f2924]">ห้ามคลุมดำ คัดลอก วางข้อความ &amp; คลิกขวา</strong>
                  <span className="text-[11px] font-medium text-[#5c6861]">
                    ปิดการก๊อปปี้โจทย์-ตัวเลือก วางคำตอบ และกดค้างบันทึกภาพ
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={dynamicWatermark}
                  onChange={(e) => updateSecurityPrefs({ dynamicWatermark: e.target.checked })}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#2f7d5b]"
                />
                <span className="leading-snug">
                  <strong className="block text-[#1f2924]">ลายน้ำชื่อ-รหัส-เวลาสดแบบเคลื่อนไหว</strong>
                  <span className="text-[11px] font-medium text-[#5c6861]">
                    ประทับตัวตนนักเรียนจางๆ ทั่วหน้าจอ ติดตามไปในภาพแคปและวิดีโอ
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={requireFullscreen}
                  onChange={(e) => updateSecurityPrefs({ requireFullscreen: e.target.checked })}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#2f7d5b]"
                />
                <span className="leading-snug">
                  <strong className="block text-[#1f2924]">บังคับทำข้อสอบแบบเต็มหน้าจอ (Fullscreen)</strong>
                  <span className="text-[11px] font-medium text-[#5c6861]">
                    เหมาะสำหรับคอมพิวเตอร์/แท็บเล็ต Android (iPhone ข้ามอัตโนมัติ)
                  </span>
                </span>
              </label>
            </div>

            <p className="text-[11px] font-medium text-[#5c6861]">
              หมายเหตุ: เบราว์เซอร์ไม่สามารถบล็อกปุ่มแคประดับฮาร์ดแวร์หรือการถ่ายภาพจากกล้องอื่นได้ 100% ระบบจึงซ้อนม่านซ่อนโจทย์ทันทีเมื่อหลุดโฟกัสพร้อมลายน้ำระบุตัวตนรายบุคคล
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eff1ec] pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#75827a]">
            <span>
              {launchMode === 'mobile_exam'
                ? 'นักเรียนทำข้อสอบบนมือถือตามจังหวะของตัวเอง ปักธงข้อที่อยากกลับมาทวนได้ แล้วส่งเมื่อพร้อม'
                : 'เปิดจอโปรเจกเตอร์ให้ทั้งห้องเข้าด้วย PIN 6 หลัก ตอบพร้อมกันทีละข้อ แล้วขึ้นอันดับสดทันที'}
            </span>
            {questionImageCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf5ef] px-2.5 py-0.5 text-[11px] font-bold text-[#1c573d]">
                <ImageIcon size={12} aria-hidden="true" />
                <span>มีภาพประกอบ {questionImageCount} ข้อ · จัดกึ่งกลางอัตโนมัติบนมือถือและจอโปรเจกเตอร์</span>
              </span>
            ) : null}
          </div>

          <button
            type="button"
            disabled={isLaunching}
            onClick={() => void handleLaunchSession(launchMode)}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-[#2f7d5b] px-5 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105 disabled:opacity-50"
          >
            {activeSession ? <RefreshCw size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            <span>
              {isLaunching
                ? questionImageCount > 0
                  ? 'กำลังเตรียมภาพและเปิดห้อง...'
                  : 'กำลังเปิดห้อง...'
                : activeSession
                  ? 'สร้าง PIN ห้องใหม่'
                  : launchMode === 'live_quiz'
                    ? 'เปิดห้องควิซสดเลย'
                    : 'เปิดลิงก์สอบบนมือถือเลย'}
            </span>
          </button>
        </div>
      </div>

      <ExamSessionHistoryPanel
        config={config}
        session={session}
        classrooms={classrooms}
        assessments={assessments}
        selectedAssessmentId={selectedAssessmentId}
        onSelectAssessment={onSelectAssessment}
        onCreateAssessment={onCreateAssessment}
        onBatchSaveScores={onBatchSaveScores}
        sessions={recentSessions}
        isLoading={isLoadingSessions}
        activeSessionId={activeSession?.id}
        onRefresh={() => refreshRecentSessions(false)}
        onOpenControlRoom={handleSelectRecentSession}
        onSessionDeleted={(deletedIds) => {
          setRecentSessions((prev) => prev.filter((item) => !deletedIds.includes(item.id)));
          if (activeSession && deletedIds.includes(activeSession.id)) {
            setActiveSession(null);
            setSubmissions([]);
          }
        }}
        onSessionStatusChanged={(sessionId, nextStatus) => {
          setRecentSessions((prev) =>
            prev.map((item) => (item.id === sessionId ? { ...item, status: nextStatus } : item)),
          );
          if (activeSession && activeSession.id === sessionId) {
            setActiveSession((prev) => (prev ? { ...prev, status: nextStatus } : prev));
          }
        }}
        defaultScope="this_exam"
      />

      {toastMsg ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900">
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg(null)} className="underline">
            ปิด
          </button>
        </div>
      ) : null}

      {/* Active Session Dashboard / Projector Stage */}
      {activeSession ? (
        activeSession.mode === 'live_quiz' ? (
          /* ===================== LIVE QUIZ PROJECTOR HOST ===================== */
          <div
            ref={stageRef}
            className="live-quiz-motion relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1b1448] via-[#261a66] to-[#34207c] p-5 text-white shadow-xl sm:p-7"
          >
            <QuizStageBackdrop />
            <div className="relative z-10">
            {/* Stage Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Live Quiz · {activeSession.subject_name}
                </p>
                <h3 className="font-display text-lg font-extrabold sm:text-xl">{activeSession.title}</h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeSession.available_until || activeSession.exam_payload?.examSecurity?.availableUntil ? (
                  <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold text-amber-200">
                    ปิด {formatThaiDateTimeShort(activeSession.available_until || activeSession.exam_payload?.examSecurity?.availableUntil)}
                  </span>
                ) : null}
                {(activeSession.anti_cheat_enabled ??
                  activeSession.exam_payload?.examSecurity?.antiCheatEnabled ??
                  true) ? (
                  <button
                    type="button"
                    onClick={() => setProctorPanelOpen((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-black transition ${
                      suspendedSubmissions.length > 0
                        ? 'bg-rose-500 text-white shadow-sm animate-pulse'
                        : warnedSubmissions.length > 0
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-white/15 text-indigo-100 hover:bg-white/25'
                    }`}
                    title="เปิด/ปิดแผงติดตามพฤติกรรมและเปิดสิทธิ์สอบต่อ"
                  >
                    <ShieldAlert size={13} aria-hidden="true" />
                    <span>
                      {suspendedSubmissions.length > 0
                        ? `คุมสอบ · ระงับ ${suspendedSubmissions.length}`
                        : warnedSubmissions.length > 0
                          ? `คุมสอบ · เตือน ${warnedSubmissions.length}`
                          : 'คุมสอบ'}
                    </span>
                  </button>
                ) : null}
                {(() => {
                  const sec = resolveExamSecurityConfig(
                    activeSession.exam_payload?.examSecurity,
                    activeSession.time_limit_minutes,
                  );
                  return (
                    <>
                      {sec.antiScreenshotShield ? (
                        <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold text-amber-200">
                          กันแคป/ม่านบังจอ
                        </span>
                      ) : null}
                      {sec.blockCopyPaste ? (
                        <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold text-emerald-200">
                          กันคัดลอก
                        </span>
                      ) : null}
                      {sec.dynamicWatermark ? (
                        <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold text-sky-200">
                          ลายน้ำสด
                        </span>
                      ) : null}
                      {sec.requireFullscreen ? (
                        <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold text-rose-200">
                          เต็มจอ
                        </span>
                      ) : null}
                    </>
                  );
                })()}
                <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold text-indigo-100">
                  {activeLiveSettings.secondsPerQuestion > 0
                    ? `${activeLiveSettings.secondsPerQuestion} วิ/ข้อ`
                    : 'ไม่จำกัดเวลา'}
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold text-indigo-100">
                  {activeLiveSettings.scoringMode === 'speed_bonus' ? 'เร็วได้แต้มเพิ่ม' : 'แต้มเท่ากัน'}
                </span>
                {activeLiveSettings.identityDisplayMode === 'real_name' ? (
                  <span className="rounded-full bg-emerald-400/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                    แสดงชื่อจริง
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setHostShowRealNamesOverride((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                      hostShowRealNamesOverride
                        ? 'bg-emerald-400/25 text-emerald-100 ring-1 ring-emerald-300/40'
                        : 'bg-white/15 hover:bg-white/25'
                    }`}
                    title="สลับดูชื่อจริงหรือชื่อเล่นบนหน้าจอครู"
                  >
                    {hostShowRealNamesOverride ? (
                      <EyeOff size={13} aria-hidden="true" />
                    ) : (
                      <Eye size={13} aria-hidden="true" />
                    )}
                    <span>{hostShowRealNamesOverride ? 'ใช้ชื่อเล่น' : 'ดูชื่อจริง'}</span>
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold">
                  <QrCode size={14} aria-hidden="true" />
                  PIN: <strong className="font-mono text-sm tracking-widest text-amber-300">{activeSession.pin_code}</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold">
                  <Users size={14} aria-hidden="true" />
                  <span>{submissions.length} คนในห้อง</span>
                </span>
                <button
                  type="button"
                  onClick={toggleHostSound}
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25"
                  title={soundEnabled ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
                >
                  {soundEnabled ? <Volume2 size={13} aria-hidden="true" /> : <VolumeX size={13} aria-hidden="true" />}
                  <span>{soundEnabled ? 'เสียง' : 'ปิดเสียง'}</span>
                </button>
                <a
                  href={examPortalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25"
                  title="เปิดหน้าจอฝั่งนักเรียนในแท็บใหม่เพื่อทดสอบ"
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  <span>ทดสอบหน้าเด็ก</span>
                </a>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="grid h-8 w-8 place-items-center rounded-full bg-white/15 hover:bg-white/25"
                  title={isFullscreen ? 'ออกจากเต็มจอ' : 'ขยายเต็มจอโปรเจกเตอร์'}
                >
                  {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
                {activeSession.status !== 'closed' ? (
                  <button
                    type="button"
                    onClick={() => void handleUpdateState({ status: 'closed' })}
                    className="inline-flex items-center gap-1 rounded-full bg-rose-500/80 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-500"
                    title="ปิดห้องควิซสดทันที"
                  >
                    <StopCircle size={13} aria-hidden="true" />
                    <span>ปิดห้อง</span>
                  </button>
                ) : null}
              </div>
            </div>

            {/* Stage Body by Status */}
            {activeSession.status === 'lobby' && (
              <div className="quiz-enter mt-6 grid gap-6 md:grid-cols-12 md:items-center">
                <div className="flex flex-col items-center rounded-2xl bg-white/10 p-5 text-center md:col-span-5">
                  <QuizCarey mascot="shiba" mood="excited" size={60} speechBubble="สแกนเข้าห้องเลย!" />
                  <p className="mt-1.5 text-xs font-bold text-indigo-200">เข้าเล่นบนมือถือที่ /exam หรือสแกน QR</p>
                  <p className="mt-2 font-mono text-4xl font-black tracking-[0.2em] text-amber-300 sm:text-5xl">
                    {activeSession.pin_code}
                  </p>
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="QR Join Live Quiz"
                      className="mt-4 h-44 w-44 rounded-2xl bg-white p-2 shadow-lg"
                    />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(examPortalUrl);
                      setCopiedPin(true);
                      setTimeout(() => setCopiedPin(false), 2000);
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25"
                  >
                    {copiedPin ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedPin ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์เข้าห้อง'}</span>
                  </button>
                </div>

                <div className="space-y-4 md:col-span-7">
                  <div className="flex items-center justify-between">
                    <h4 className="text-base font-extrabold">ผู้เล่นที่เข้ามาแล้ว ({submissions.length} คน)</h4>
                    <button
                      type="button"
                      onClick={() => void handleUpdateState({ status: 'active', currentQuestionIndex: 0 })}
                      className="inline-flex h-11 items-center gap-2 rounded-2xl bg-amber-400 px-6 text-sm font-black text-slate-950 shadow-lg transition hover:bg-amber-300"
                    >
                      <Play size={16} aria-hidden="true" />
                      <span>เริ่มข้อที่ 1 เลย!</span>
                    </button>
                  </div>

                  {submissions.length > 0 ? (
                    <div className="quiz-rows flex flex-wrap gap-2">
                      {submissions.map((s) => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/15 py-1 pl-1.5 pr-3.5 text-xs font-bold"
                        >
                          <CuteCareyAvatar type={resolveStudentMascot(s.answers, s.id)} size={24} animate={false} />
                          <span>
                            {resolveDisplayNameForLiveQuiz(
                              s,
                              activeLiveSettings.identityDisplayMode,
                              hostShowRealNamesOverride,
                            )}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-white/25 p-8 text-center text-sm text-indigo-200">
                      รอนักเรียนสแกน QR Code หรือกรอก PIN {activeSession.pin_code} เพื่อเข้าห้อง...
                    </div>
                  )}
                </div>
              </div>
            )}

            {(activeSession.status === 'active' || activeSession.status === 'revealed') && stageQuestion ? (
              <div className="mt-5 space-y-5">
                {/* Question Progress & Timer */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
                    ข้อ {(activeSession.current_question_index || 0) + 1} / {stageQuestions.length}
                  </span>
                  {activeSession.status === 'active' ? (
                    <div className="flex items-center gap-3">
                      <QuizCarey
                        mascot="shiba"
                        mood={
                          activeLiveSettings.secondsPerQuestion > 0 && countdownSec > 0 && countdownSec <= 5
                            ? 'urgent'
                            : 'idle'
                        }
                        size={36}
                      />
                      {activeLiveSettings.secondsPerQuestion > 0 ? (
                        <span className={`inline-flex min-w-24 items-center gap-1 rounded-full px-3 py-1 text-xs font-black tabular-nums ${countdownSec <= 5 ? 'bg-rose-400/20 text-rose-100' : 'bg-amber-400/20 text-amber-200'}`}>
                          <Clock size={13} aria-hidden="true" />
                          {countdownSec} วินาที
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-3 py-1 text-xs font-black text-amber-200">
                          <Clock size={13} aria-hidden="true" />
                          ไม่จำกัดเวลา
                        </span>
                      )}
                      <span className="rounded-full bg-emerald-400/20 px-3 py-1 text-xs font-black text-emerald-200">
                        รับคำตอบแล้ว {answeredCount} / {Math.max(1, submissions.length)} คน
                      </span>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/25 px-3.5 py-1 text-xs font-black text-emerald-200">
                      <Trophy size={14} aria-hidden="true" />
                      อันดับหลังข้อ {(activeSession.current_question_index || 0) + 1}
                    </span>
                  )}
                </div>

                {activeSession.status === 'active' && activeLiveSettings.secondsPerQuestion > 0 && (
                  <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-white/15">
                    <div key={activeSession.current_question_index}
                      className={`quiz-clock-fill h-full rounded-full ${countdownSec <= 5 ? 'bg-rose-300' : 'bg-amber-300'}`}
                      style={{ transform: `scaleX(${Math.max(0, Math.min(1, countdownSec / activeLiveSettings.secondsPerQuestion))})` }} />
                  </div>
                )}

                {/* Question Prompt Banner */}
                {(() => {
                  const stageImageUrl =
                    stageQuestion.imageUrl || matchingAuthoredQuestion?.imageUrl || '';
                  const stageImageCaption =
                    stageQuestion.imageCaption || matchingAuthoredQuestion?.imageCaption || '';

                  return (
                    <div
                      key={stageQuestion.id}
                      className="quiz-enter space-y-3 rounded-2xl bg-white p-5 text-center text-slate-900 shadow-lg"
                    >
                      <p className="text-lg font-extrabold sm:text-2xl">
                        {stageQuestion.prompt || `ข้อที่ ${stageQuestion.number}`}
                      </p>
                      {isSafeExamImageUrl(stageImageUrl) ? (
                        <figure className="mx-auto flex flex-col items-center justify-center">
                          <button
                            type="button"
                            onClick={() =>
                              setZoomedImage({
                                src: stageImageUrl,
                                caption: stageImageCaption || undefined,
                                title: `ภาพประกอบข้อ ${stageQuestion.number}`,
                              })
                            }
                            className="group relative mx-auto block max-w-full"
                          >
                            <img
                              src={stageImageUrl}
                              alt={`ภาพประกอบข้อ ${stageQuestion.number}`}
                              className="mx-auto block max-h-[38vh] max-w-full rounded-xl border border-slate-200 bg-white object-contain shadow-xs"
                            />
                            <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 transition group-hover:bg-slate-200">
                              <ZoomIn size={12} aria-hidden="true" />
                              <span>คลิกเพื่อขยายภาพ</span>
                            </span>
                          </button>
                          {stageImageCaption ? (
                            <figcaption className="mt-1.5 text-center text-xs font-semibold text-slate-500">
                              {stageImageCaption}
                            </figcaption>
                          ) : null}
                        </figure>
                      ) : null}
                    </div>
                  );
                })()}

                {/* Options Grid or Short-Answer Reveal Banner */}
                {(stageQuestion.choices || []).length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {getChoiceDisplayOrder(
                      activeSession.pin_code,
                      stageQuestion.number,
                      (stageQuestion.choices || []).length,
                      activeLiveSettings.shuffleChoices,
                    ).map((origIdx, visualIdx) => {
                      const choiceText = (stageQuestion.choices || [])[origIdx] || '';
                      const code = normalizeChoiceKey(origIdx);
                      const isCorrectOption = isRevealed && (isCurrentBonus || revealedCorrectKeys.has(code));
                      const dimmed = Boolean(isRevealed && !isCurrentBonus && revealedCorrectKeys.size > 0 && !isCorrectOption);
                      return (
                        <div
                          key={`${stageQuestion.id}-opt-${origIdx}`}
                          className={`flex items-center justify-between gap-3 rounded-2xl border-2 px-4 py-4 font-extrabold shadow-md transition-opacity motion-reduce:transition-none ${
                            OPTION_COLORS[visualIdx % OPTION_COLORS.length]
                          } ${dimmed ? 'opacity-35' : ''} ${isCorrectOption ? 'ring-4 ring-white' : ''}`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-black/25 text-sm font-black">
                              {getChoiceDisplayLabel(stageChoiceLabelType, visualIdx)}
                            </span>
                            <span className="text-base">{choiceText}</span>
                          </div>
                          {isCorrectOption ? <CheckCircle2 size={22} className="quiz-reveal shrink-0" aria-hidden="true" /> : null}
                        </div>
                      );
                    })}
                  </div>
                ) : isRevealed ? (
                  <div className="quiz-enter rounded-2xl border-2 border-emerald-300 bg-emerald-500/20 p-4 text-center">
                    <p className="text-xs font-bold text-emerald-200">
                      {isCurrentBonus ? 'ข้อนี้แจกคะแนนฟรีทุกคน!' : 'คำตอบที่ถูกต้อง'}
                    </p>
                    {!isCurrentBonus ? (
                      <p className="mt-1 text-xl font-black text-white">
                        {revealedShortAnswers.join(' / ') || 'ตรวจโดยคุณครู'}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {isRevealed && isCurrentBonus && (stageQuestion.choices || []).length > 0 ? (
                  <p className="rounded-full bg-sky-400/25 py-1.5 text-center text-xs font-black text-sky-100">
                    ข้อนี้ตั้งเป็นข้อแจกฟรี — นักเรียนทุกคนได้รับคะแนนเต็ม!
                  </p>
                ) : null}

                {/* Revealed Leaderboard Card */}
                {activeSession.status === 'revealed' &&
                  (activeLiveSettings.showLeaderboardBetweenQuestions ? (
                    <div className="rounded-2xl bg-white p-5 text-slate-900 shadow-lg">
                      <div className="flex items-center justify-between">
                        <h4 className="flex items-center gap-2 text-base font-black">
                          <Trophy size={18} className="text-amber-500" aria-hidden="true" />
                          อันดับคะแนนล่าสุด (Top 5)
                        </h4>
                      </div>
                      <div className="quiz-rows mt-3 space-y-2.5">
                        {submissions.slice(0, 5).map((sub, idx) => {
                          const pts = sub.live_points || Math.round(sub.score * 100);
                          const scoreRatio = Math.min(1, Math.max(0, pts / maxLeaderboardPts));
                          return (
                            <div key={sub.id} className="flex items-center gap-3">
                              <span
                                className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-black ${
                                  idx === 0
                                    ? 'bg-amber-100 text-amber-800'
                                    : idx === 1
                                      ? 'bg-slate-200 text-slate-700'
                                      : idx === 2
                                        ? 'bg-orange-100 text-orange-800'
                                        : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <CuteCareyAvatar type={resolveStudentMascot(sub.answers, sub.id)} size={28} animate={false} />
                              <span className="w-36 truncate text-sm font-extrabold">
                                {resolveDisplayNameForLiveQuiz(
                                  sub,
                                  activeLiveSettings.identityDisplayMode,
                                  hostShowRealNamesOverride,
                                )}
                              </span>
                              <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`quiz-rank-fill h-full rounded-full ${
                                    idx === 0 ? 'bg-amber-400' : idx === 1 ? 'bg-emerald-500' : 'bg-sky-500'
                                  }`}
                                  style={{ transform: `scaleX(${scoreRatio})` }}
                                />
                              </div>
                              <span className="w-16 text-right font-mono text-sm font-black">{pts}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-center text-xs font-bold text-indigo-100">
                      ซ่อนอันดับระหว่างข้อไว้ · จะสรุปอันดับทั้งหมดเมื่อจบควิซ
                    </div>
                  ))}

                {/* Host Controls Footer */}
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                  {activeSession.status === 'active' ? (
                    <button
                      type="button"
                      onClick={() => void handleUpdateState({ status: 'revealed' })}
                      className="inline-flex h-11 items-center gap-2 rounded-2xl bg-amber-400 px-5 text-sm font-black text-slate-950 shadow-md hover:bg-amber-300"
                    >
                      <span>เฉลยตอนนี้</span>
                    </button>
                  ) : (activeSession.current_question_index || 0) + 1 < stageQuestions.length ? (
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateState({
                          status: 'active',
                          currentQuestionIndex: (activeSession.current_question_index || 0) + 1,
                        })
                      }
                      className="inline-flex h-11 items-center gap-2 rounded-2xl bg-emerald-400 px-5 text-sm font-black text-slate-950 shadow-md hover:bg-emerald-300"
                    >
                      <span>ไปข้อถัดไป</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleUpdateState({ status: 'closed' })}
                      className="inline-flex h-11 items-center gap-2 rounded-2xl bg-amber-400 px-5 text-sm font-black text-slate-950 shadow-md hover:bg-amber-300"
                    >
                      <Award size={16} aria-hidden="true" />
                      <span>สรุปผล & มอบรางวัล</span>
                    </button>
                  )}
                </div>
              </div>
            ) : null}

            {activeSession.status === 'closed' && (
              <div className="mt-6 space-y-5 text-center">
                <h4 className="font-display text-2xl font-black">สรุปอันดับควิซสด &amp; แท่นรับรางวัล</h4>
                <QuizPodiumStage
                  entries={submissions.slice(0, 5).map((sub) => ({
                    id: sub.id,
                    displayName: resolveDisplayNameForLiveQuiz(
                      sub,
                      activeLiveSettings.identityDisplayMode,
                      hostShowRealNamesOverride,
                    ),
                    mascot: resolveStudentMascot(sub.answers, sub.id),
                    livePoints: sub.live_points || Math.round(sub.score * 100),
                    score: sub.score,
                    maxScore: sub.max_score,
                  }))}
                />
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={isSyncingScores}
                    onClick={() => void handleSyncToGradebook()}
                    className="inline-flex h-11 items-center gap-2 rounded-2xl bg-emerald-400 px-6 text-sm font-black text-slate-950 shadow-lg hover:bg-emerald-300 disabled:opacity-50"
                  >
                    <DatabaseZap size={16} aria-hidden="true" />
                    <span>{isSyncingScores ? 'กำลังบันทึก...' : 'นำคะแนนลงสมุดคะแนนทันที'}</span>
                  </button>
                </div>
              </div>
            )}
            </div>
          </div>
        ) : (
          /* ===================== MOBILE EXAM HOST DASHBOARD ===================== */
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Left Share Card */}
            <div className="exam-bento-card p-5 text-center lg:col-span-4 space-y-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eaf4ff] px-3 py-1 text-xs font-extrabold text-[#1d4ed8]">
                <Smartphone size={13} aria-hidden="true" />
                {activeSession.status === 'closed' ? 'ปิดรับคำตอบแล้ว' : 'กำลังเปิดให้นักเรียนสอบบนมือถือ'}
              </span>
              {(activeSession.exam_payload?.liveQuizSettings?.shuffleQuestions ||
                activeSession.exam_payload?.liveQuizSettings?.shuffleChoices ||
                (() => {
                  const sec = resolveExamSecurityConfig(
                    activeSession.exam_payload?.examSecurity,
                    activeSession.time_limit_minutes,
                  );
                  return (
                    sec.antiScreenshotShield ||
                    sec.blockCopyPaste ||
                    sec.dynamicWatermark ||
                    sec.requireFullscreen
                  );
                })()) && (
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {activeSession.exam_payload?.liveQuizSettings?.shuffleQuestions ? (
                    <span className="rounded-full bg-[#e6f4ec] px-2.5 py-0.5 text-[10px] font-bold text-[#1c573d]">
                      สลับโจทย์รายคน
                    </span>
                  ) : null}
                  {activeSession.exam_payload?.liveQuizSettings?.shuffleChoices ? (
                    <span className="rounded-full bg-[#e6f4ec] px-2.5 py-0.5 text-[10px] font-bold text-[#1c573d]">
                      สลับตัวเลือก
                    </span>
                  ) : null}
                  {(() => {
                    const sec = resolveExamSecurityConfig(
                      activeSession.exam_payload?.examSecurity,
                      activeSession.time_limit_minutes,
                    );
                    return (
                      <>
                        {sec.antiScreenshotShield ? (
                          <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                            กันแคป/ม่านบังจอ
                          </span>
                        ) : null}
                        {sec.blockCopyPaste ? (
                          <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                            กันคัดลอก
                          </span>
                        ) : null}
                        {sec.dynamicWatermark ? (
                          <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-800">
                            ลายน้ำสด
                          </span>
                        ) : null}
                        {sec.requireFullscreen ? (
                          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                            เต็มจอ
                          </span>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
              )}
              <p className="font-mono text-4xl font-black tracking-[0.18em] text-[#1c342b]">
                {activeSession.pin_code}
              </p>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QR Mobile Exam"
                  className="mx-auto h-44 w-44 rounded-2xl border border-[#e5e8e1] p-1.5"
                />
              ) : null}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(examPortalUrl);
                    setCopiedPin(true);
                    setTimeout(() => setCopiedPin(false), 2000);
                  }}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full border border-[#dce3d7] bg-[#fafbf9] text-xs font-bold text-[#1f2924] hover:bg-[#f0f3ee]"
                >
                  {copiedPin ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  <span>{copiedPin ? 'คัดลอกลิงก์แล้ว!' : 'คัดลอกลิงก์ห้องสอบ'}</span>
                </button>
                <a
                  href={examPortalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full border border-[#cfe4fc] bg-[#eaf4ff] text-xs font-extrabold text-[#1d4ed8] hover:bg-[#dcebff]"
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  <span>เปิดหน้าจอสอบฝั่งนักเรียน (ทดสอบ)</span>
                </a>
                {activeSession.status !== 'closed' ? (
                  <button
                    type="button"
                    onClick={() => void handleUpdateState({ status: 'closed' })}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 text-xs font-extrabold text-rose-700 hover:bg-rose-100"
                  >
                    <StopCircle size={14} aria-hidden="true" />
                    <span>ปิดรับคำตอบ</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleUpdateState({ status: 'active' })}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full border border-emerald-300 bg-[#eaf5ef] text-xs font-extrabold text-[#1c573d] hover:bg-[#d8eee1]"
                  >
                    <Play size={14} aria-hidden="true" />
                    <span>เปิดรับคำตอบอีกครั้ง</span>
                  </button>
                )}
              </div>
            </div>

            {/* Right Live Submissions Table */}
            <div className="exam-bento-card p-5 lg:col-span-8 flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-extrabold text-[#1f2924]">
                      ผู้เข้าสอบ ({submissions.length} คน · ส่งแล้ว{' '}
                      {submissions.filter((s) => Boolean(s.submitted_at)).length} คน)
                    </h3>
                    <p className="text-xs font-medium text-[#75827a]">
                      อัปเดตผลคะแนนอัตโนมัติทันทีที่นักเรียนกดส่งบนมือถือ
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isSyncingScores || submissions.length === 0}
                    onClick={() => void handleSyncToGradebook()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-4 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105 disabled:opacity-45"
                  >
                    <DatabaseZap size={14} aria-hidden="true" />
                    <span>{isSyncingScores ? 'กำลังลงคะแนน...' : 'นำคะแนนลงสมุดคะแนนทันที'}</span>
                  </button>
                </div>

                {submissions.length > 0 ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#f0f2ee] text-[11px] font-bold text-[#75827a]">
                          <th className="py-2 pr-3">รหัส</th>
                          <th className="py-2 pr-3">ชื่อนักเรียน</th>
                          <th className="py-2 pr-3">คะแนน</th>
                          <th className="py-2 text-right">สถานะ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f0f2ee]">
                        {submissions.map((sub) => (
                          <tr key={sub.id}>
                            <td className="py-2.5 pr-3 font-mono text-[#75827a]">
                              {sub.student_code || '-'}
                            </td>
                            <td className="py-2.5 pr-3 font-bold text-[#1f2924]">{sub.student_name}</td>
                            <td className="py-2.5 pr-3 font-black text-[#1c573d]">
                              {sub.score} / {sub.max_score}
                            </td>
                            <td className="py-2.5 text-right">
                              {sub.proctor_status === 'suspended' ? (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-black text-rose-700">
                                    ถูกระงับสิทธิ์ ({sub.violation_count || activeMaxViolations}/{activeMaxViolations})
                                  </span>
                                  <button
                                    type="button"
                                    disabled={busyProctorSubId === sub.id}
                                    onClick={() => void handleUnlockStudent(sub, false)}
                                    className="inline-flex items-center gap-1 rounded-full bg-[#2f7d5b] px-2.5 py-0.5 text-[10px] font-extrabold text-white hover:brightness-105 disabled:opacity-50"
                                  >
                                    <Unlock size={10} aria-hidden="true" />
                                    <span>เปิดสิทธิ์</span>
                                  </button>
                                </div>
                              ) : sub.proctor_status === 'warned' && !sub.submitted_at ? (
                                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-black text-amber-800">
                                  เตือน ({sub.violation_count || 1}/{activeMaxViolations})
                                </span>
                              ) : sub.synced_to_gradebook ? (
                                <span className="rounded-full bg-[#e6f4ec] px-2.5 py-0.5 text-[10px] font-bold text-[#1c573d]">
                                  ลง ปพ.5 แล้ว
                                </span>
                              ) : sub.submitted_at ? (
                                <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-800">
                                  ส่งแล้ว
                                </span>
                              ) : (
                                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  กำลังทำ
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="mt-8 rounded-2xl border border-dashed border-[#dce3d7] bg-[#fafbf9] p-8 text-center text-xs font-medium text-[#75827a]">
                    ให้นักเรียนสแกน QR Code หรือเปิดลิงก์ด้วย PIN <strong>{activeSession.pin_code}</strong> รายชื่อและคะแนนจะปรากฏที่นี่อัตโนมัติ
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      ) : null}

      {/* Teacher Proctoring, Unlock & Behavior Log Console (shared for Live Quiz & Mobile Exam) */}
      {activeSession &&
      (activeSession.mode === 'mobile_exam' ||
        proctorPanelOpen ||
        suspendedSubmissions.length > 0 ||
        warnedSubmissions.length > 0) ? (
        <div className="exam-bento-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eff1ec] pb-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`grid h-8 w-8 place-items-center rounded-xl ${
                  suspendedSubmissions.length > 0
                    ? 'bg-rose-100 text-rose-700'
                    : warnedSubmissions.length > 0
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-[#eaf5ef] text-[#1c573d]'
                }`}
              >
                <ShieldAlert size={16} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-extrabold text-[#1f2924]">
                  ติดตามพฤติกรรม ป้องกันทุจริต &amp; เปิดสิทธิ์สอบต่อ
                </h3>
                <p className="text-xs font-medium text-[#75827a]">
                  แจ้งเตือน {warnedSubmissions.length} คน · ถูกระงับสิทธิ์ {suspendedSubmissions.length} คน
                  {(activeSession.available_from ||
                    activeSession.available_until ||
                    activeSession.exam_payload?.examSecurity?.availableFrom ||
                    activeSession.exam_payload?.examSecurity?.availableUntil) && (
                    <>
                      {' '}
                      · ห้วงเวลา{' '}
                      {formatThaiDateTimeShort(
                        activeSession.available_from ||
                          activeSession.exam_payload?.examSecurity?.availableFrom,
                      )}{' '}
                      –{' '}
                      {formatThaiDateTimeShort(
                        activeSession.available_until ||
                          activeSession.exam_payload?.examSecurity?.availableUntil,
                      )}
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          {proctorSortedSubmissions.filter(
            (s) =>
              s.proctor_status === 'suspended' ||
              s.proctor_status === 'warned' ||
              (s.proctor_logs && s.proctor_logs.length > 0) ||
              Boolean(s.teacher_note),
          ).length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#dce3d7] bg-[#fafbf9] p-5 text-center text-xs font-medium text-[#75827a]">
              ยังไม่มีการแจ้งเตือนสลับหน้าจอหรือระงับสิทธิ์ในห้องนี้
            </div>
          ) : (
            <div className="space-y-3">
              {proctorSortedSubmissions
                .filter(
                  (s) =>
                    s.proctor_status === 'suspended' ||
                    s.proctor_status === 'warned' ||
                    (s.proctor_logs && s.proctor_logs.length > 0) ||
                    Boolean(s.teacher_note),
                )
                .map((sub) => {
                  const isSuspended = sub.proctor_status === 'suspended';
                  const isWarned = sub.proctor_status === 'warned';
                  const busy = busyProctorSubId === sub.id;
                  const logs = (sub.proctor_logs || []).slice(0, 5);
                  return (
                    <div
                      key={`proctor-${sub.id}`}
                      className={`rounded-2xl border p-4 space-y-3 ${
                        isSuspended
                          ? 'border-rose-200 bg-rose-50/60'
                          : isWarned
                            ? 'border-amber-200 bg-amber-50/50'
                            : 'border-[#e5e8e1] bg-[#fafbf9]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                              isSuspended
                                ? 'bg-rose-600 text-white'
                                : isWarned
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {isSuspended
                              ? `ถูกระงับสิทธิ์ (${sub.violation_count || 0}/${activeMaxViolations})`
                              : isWarned
                                ? `แจ้งเตือน (${sub.violation_count || 1}/${activeMaxViolations})`
                                : `ปกติ (ปลดล็อก ${sub.unlock_count || 0} ครั้ง)`}
                          </span>
                          <span className="truncate text-sm font-extrabold text-[#1f2924]">
                            {sub.student_code ? `#${sub.student_code} ` : ''}
                            {sub.student_name}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUnlockStudent(sub, false)}
                            className="inline-flex h-8 items-center gap-1 rounded-full bg-[#2f7d5b] px-3 text-[11px] font-extrabold text-white hover:brightness-105 disabled:opacity-50"
                          >
                            <Unlock size={12} aria-hidden="true" />
                            <span>เปิดสิทธิ์ให้ทำต่อ</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUnlockStudent(sub, true)}
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-3 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee] disabled:opacity-50"
                          >
                            <RefreshCw size={12} aria-hidden="true" />
                            <span>เริ่มทำใหม่</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy || !sub.student_id || Boolean(sub.synced_behavior_record_id)}
                            onClick={() => void handlePushToBehaviorBoard(sub)}
                            className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-extrabold transition ${
                              sub.synced_behavior_record_id
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'border border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200 disabled:opacity-45'
                            }`}
                          >
                            <ClipboardList size={12} aria-hidden="true" />
                            <span>
                              {sub.synced_behavior_record_id
                                ? 'บันทึกเข้าหน้าพฤติกรรมแล้ว'
                                : 'บันทึกลงสมุดพฤติกรรม'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {logs.length > 0 ? (
                        <div className="space-y-1 rounded-xl border border-black/5 bg-white/80 p-2.5 text-xs">
                          {logs.map((log) => (
                            <div
                              key={log.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#1f2924]">
                                <span className="text-rose-700">
                                  {formatViolationEventLabel(log.eventType)}
                                </span>
                                {log.questionNumber ? (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-black text-slate-700">
                                    ข้อ {log.questionNumber}
                                  </span>
                                ) : null}
                                {log.questionPrompt ? (
                                  <span className="max-w-[260px] truncate font-medium text-[#5c6861]">
                                    "{log.questionPrompt}"
                                  </span>
                                ) : null}
                                {log.teacherNote ? (
                                  <span className="font-medium text-[#1c573d]">
                                    · {log.teacherNote}
                                  </span>
                                ) : null}
                              </div>
                              <span className="text-[10px] font-medium text-[#75827a]">
                                {formatThaiDateTimeShort(log.createdAt)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={proctorNoteDrafts[sub.id] ?? ''}
                          onChange={(e) =>
                            setProctorNoteDrafts((prev) => ({
                              ...prev,
                              [sub.id]: e.target.value,
                            }))
                          }
                          placeholder={
                            sub.teacher_note
                              ? `หมายเหตุล่าสุด: ${sub.teacher_note}`
                              : 'บันทึกพฤติกรรมเพิ่มเติม (เช่น แอบสลับแอปตอนทำข้อ 4)...'
                          }
                          className="h-8 min-w-[220px] flex-1 rounded-full border border-[#dce3d7] bg-white px-3 text-xs font-medium text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                        />
                        <button
                          type="button"
                          disabled={busy || !(proctorNoteDrafts[sub.id] || '').trim()}
                          onClick={() => void handleSaveProctorNote(sub)}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-3 text-[11px] font-bold text-[#1f2924] hover:bg-[#f0f3ee] disabled:opacity-45"
                        >
                          <MessageSquarePlus size={12} aria-hidden="true" />
                          <span>บันทึกหมายเหตุ</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      ) : null}

      {/* Fullscreen Image Zoom Lightbox */}
      {zoomedImage ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomedImage.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
          onClick={() => setZoomedImage(null)}
        >
          <div
            className="relative flex max-w-4xl flex-col items-center space-y-3 text-center"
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
              className="mx-auto max-h-[85vh] max-w-[92vw] rounded-2xl bg-white p-2 object-contain shadow-2xl"
            />
            {zoomedImage.caption ? (
              <p className="rounded-full bg-black/60 px-4 py-1 text-center text-xs font-semibold text-white">
                {zoomedImage.caption}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
