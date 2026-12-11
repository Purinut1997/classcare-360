import '../../styles/exam-workspace.css';
import { getExamReadiness, roundScoreTo2Decimals } from '../../lib/examReadiness';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { openQuestionPaper } from '../../lib/examQuestionPaper';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Camera,
  CheckCircle2,
  ChevronRight,
  Cloud,
  FileEdit,
  FileText,
  FolderOpen,
  GraduationCap,
  Home,
  MonitorPlay,
  Plus,
  Save,
  Settings2,
  Smartphone,
  Trash2,
  Users,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Sparkles,
  X,
  Copy,
  Check as CheckIcon,
  Zap,
} from 'lucide-react';
import QRCode from 'qrcode';
import type { AppSessionContext } from '../../types/core';
import type {
  AnswerSheetConfig,
  ChoiceLabelType,
  ExamBankTemplate,
  ExamQuestionItem,
  ExamScoreBand,
  ScannedExamResult,
  ShortAnswerStrictness,
} from '../../types/omr';
import { regradeScannedResults } from '../../lib/omrEngine';
import { writeAuditLog } from '../../lib/auditLog';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';
import { isDemoSession, withDemoContext } from '../../lib/auth';
import { IMAGE_WEBP_PRESETS } from '../../lib/imageOptimizer';
import { loadScheduleSettings, type ScheduleSettings } from '../../lib/scheduleSettings';
import {
  buildDefaultQuestionsFromOmrConfig,
  fetchRecentOnlineExamSessions,
  getChoiceDisplayLabel,
  normalizeChoiceKey,
  rememberActiveExamPin,
  syncQuestionsToOmrConfig,
  type OnlineExamMode,
  type OnlineExamSessionSummary,
} from '../../lib/hybridExamService';
import { EvidenceVaultSection } from '../../components/shared/EvidenceVaultSection';
import { DEMO_PRIMARY_CLASSROOMS, DEMO_PRIMARY_STUDENTS } from '../../data/p5MasterTemplate';
import { AnswerSheetDesigner } from '../../components/omr/AnswerSheetDesigner';
import { ExamAuthoringStudio, type StudioEditorMode } from '../../components/omr/ExamAuthoringStudio';
import {
  CuteAllGradedIllustration,
  CuteEmptyExamShelfIllustration,
  CuteExamNotebookIllustration,
  CuteInteractiveExamDesk,
} from '../../components/omr/ExamCuteIllustrations';
import { LiveQuizHostPanel } from '../../components/omr/LiveQuizHostPanel';
import { ExamSessionHistoryPanel } from '../../components/omr/ExamSessionHistoryPanel';
import { OmrScanner, type OmrAssessmentOption } from '../../components/omr/OmrScanner';
import { OmrItemAnalysis } from '../../components/omr/OmrItemAnalysis';
import { QuickBlankSheetModal } from '../../components/omr/QuickBlankSheetModal';
import {
  getExamBankTemplates,
  getOmrActiveDraftStorageKey,
  fetchCloudExamTemplates,
  fetchCloudActiveDraft,
  saveCloudActiveDraft,
  saveCloudExamTemplate,
  syncActiveExamIntoBankLocal,
  deleteCloudExamTemplate,
} from '../../lib/omrExamBankStorage';

interface OmrAssessmentPageProps {
  session: AppSessionContext | null;
}

export interface ScheduleSubjectEntry {
  key: string;
  name: string;
  code: string;
  gradeLevel: string;
  classrooms: string[];
}

function extractGradeLevel(raw?: string | null): string {
  if (!raw) return '';
  const m = raw.match(/(ป|ม|อ)\.\s*\d/);
  return m ? m[0].replace(/\s+/g, '') : '';
}

function inferGradeLevelFromSubjectCode(code?: string | null): string {
  if (!code) return '';
  const cleaned = code.trim().replace(/\s+/g, '');
  const m = cleaned.match(/^[ก-ฮa-zA-Z]([123])([1-6])\d{2,3}$/);
  if (!m) return '';
  const levelType = m[1];
  const yearNum = Number(m[2]);
  if (levelType === '1') return `ป.${yearNum}`;
  if (levelType === '2' && yearNum <= 3) return `ม.${yearNum}`;
  if (levelType === '3' && yearNum <= 3) return `ม.${yearNum + 3}`;
  return '';
}

function cleanDisplaySubjectCode(rawCode?: string | null, subjectName?: string | null): string {
  if (!rawCode) return '';
  const trimmed = rawCode.trim();
  if (!trimmed || /^NO_CODE::/i.test(trimmed)) return '';
  if (trimmed.toLowerCase() === (subjectName || '').trim().toLowerCase()) return '';
  return trimmed;
}

function formatSubjectOptionLabel(entry: ScheduleSubjectEntry): string {
  return entry.code ? `${entry.code} · ${entry.name}` : entry.name;
}

function filterSubjectsForClassroom(
  allSubjects: ScheduleSubjectEntry[],
  classroom?: { id: string; name: string; grade_level?: string } | null,
): {
  gradeLabel: string;
  matched: ScheduleSubjectEntry[];
  general: ScheduleSubjectEntry[];
  all: ScheduleSubjectEntry[];
} {
  const gradeLabel = extractGradeLevel(classroom?.grade_level || classroom?.name);
  const roomName = (classroom?.name || '').trim();
  const dedupe = (items: ScheduleSubjectEntry[]) => {
    const seen = new Set<string>();
    return items.filter((item) => {
      const sig = `${item.name.trim().toLowerCase()}::${item.code.trim().toUpperCase()}`;
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
  };

  if (!classroom || !gradeLabel) {
    const deduped = dedupe(allSubjects);
    return { gradeLabel: '', matched: deduped, general: [], all: deduped };
  }

  const matchedRaw = allSubjects.filter(
    (entry) =>
      (roomName && entry.classrooms.some((r) => r.trim() === roomName)) ||
      entry.gradeLevel === gradeLabel,
  );
  const matched = dedupe(matchedRaw);
  const matchedSignatures = new Set(
    matched.map((item) => `${item.name.trim().toLowerCase()}::${item.code.trim().toUpperCase()}`),
  );
  const general = dedupe(
    allSubjects.filter(
      (entry) =>
        !entry.gradeLevel &&
        !matchedSignatures.has(`${entry.name.trim().toLowerCase()}::${entry.code.trim().toUpperCase()}`),
    ),
  );
  const combined = [...matched, ...general];
  return {
    gradeLabel,
    matched,
    general,
    all: combined.length > 0 ? combined : dedupe(allSubjects),
  };
}

function resolveClassroomIdForExam(
  exam: { classroomId?: string | null; roomName?: string | null } | null | undefined,
  roomList: Array<{ id: string; name: string }>,
): string {
  if (!exam || roomList.length === 0) return '';
  if (exam.classroomId && roomList.some((c) => c.id === exam.classroomId)) {
    return exam.classroomId;
  }
  const normalizedRoomName = (exam.roomName || '').trim();
  if (normalizedRoomName) {
    const matchedByName = roomList.find((c) => c.name.trim() === normalizedRoomName);
    if (matchedByName) return matchedByName.id;
  }
  return '';
}

function buildScheduleSubjectEntries(
  settings: ScheduleSettings,
  academicRows: Array<{ subject_name?: string | null; subject_code?: string | null; grade_level?: string | null }> = [],
): ScheduleSubjectEntry[] {
  const byKey = new Map<string, { name: string; code: string; gradeLevel: string; classrooms: Set<string> }>();
  const isExcluded = (name: string, code: string) => {
    const cleanName = name.trim();
    const cleanCode = code.trim().toUpperCase();
    return !cleanName || cleanName === 'โฮมรูม' || cleanCode === 'HR';
  };
  const upsert = (rawName: string, rawCode = '', rawClassroom = '', explicitGrade = '') => {
    if (isExcluded(rawName, rawCode)) return;
    const name = rawName.trim();
    const cleanCode = cleanDisplaySubjectCode(rawCode, name);
    const gradeLevel =
      extractGradeLevel(explicitGrade) ||
      extractGradeLevel(rawClassroom) ||
      extractGradeLevel(rawCode) ||
      inferGradeLevelFromSubjectCode(cleanCode);
    const nameLower = name.toLowerCase();
    const codeUpper = cleanCode.toUpperCase();
    const key = `${nameLower}::${codeUpper}::${gradeLevel}`;
    const existing = byKey.get(key) || {
      name,
      code: cleanCode,
      gradeLevel,
      classrooms: new Set<string>(),
    };
    if (!existing.code && cleanCode) existing.code = cleanCode;
    if (!existing.gradeLevel && gradeLevel) existing.gradeLevel = gradeLevel;
    if (rawClassroom.trim()) existing.classrooms.add(rawClassroom.trim());
    byKey.set(key, existing);
  };

  // Official school_subjects catalog first so canonical OBEC names + codes take priority
  academicRows.forEach((row) => {
    if (row.subject_name) {
      upsert(row.subject_name, row.subject_code || '', '', row.grade_level || '');
    }
  });
  Object.values(settings.cells || {}).forEach((cell) => {
    if (cell?.subject) upsert(cell.subject, cell.subjectCode || '', cell.classroom || '');
  });
  (settings.subjects || []).forEach((s) => upsert(s.name, s.code || ''));

  return Array.from(byKey.entries()).map(([key, entry]) => ({
    key,
    name: entry.name,
    code: entry.code,
    gradeLevel: entry.gradeLevel,
    classrooms: Array.from(entry.classrooms),
  }));
}

function hasAuthoredExamQuestions(questions?: ExamQuestionItem[]): boolean {
  return Array.isArray(questions) && questions.some((question) => {
    const prompt = typeof question?.prompt === 'string' ? question.prompt.trim() : '';
    return prompt !== '' && !/^ข้อที่\s+\d+\s*\(/.test(prompt);
  });
}

function getSubjectCardTone(subjectName: string): 'mint' | 'honey' | 'sky' | 'peach' {
  const s = (subjectName || '').trim();
  if (/คณิต|คำนวณ|สถิติ/.test(s)) return 'honey';
  if (/วิทย|คอม|เทค|ai/i.test(s)) return 'sky';
  if (/ไทย|สังคม|ประวัติ|ศีล/.test(s)) return 'peach';
  if (/อังกฤษ|ภาษา|english/i.test(s)) return 'mint';
  const tones = ['mint', 'honey', 'sky', 'peach'] as const;
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) hash = (hash + s.charCodeAt(i)) % 997;
  return tones[hash % tones.length];
}

type OmrTabKey = 'bank' | 'hub' | 'studio' | 'run' | 'designer' | 'scanner' | 'live' | 'analysis';

export function OmrAssessmentPage({ session }: OmrAssessmentPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawOmrTab = searchParams.get('omrTab');
  const urlClassroomId = searchParams.get('classroomId') || '';
  const urlSubjectName = searchParams.get('subjectName') || '';
  const urlAssessmentId = searchParams.get('assessmentId') || '';
  const urlExamId = searchParams.get('examId') || searchParams.get('loadExam');
  const hasLinkedContext = Boolean(urlClassroomId || urlSubjectName || urlAssessmentId || urlExamId);
  const defaultTab = hasLinkedContext ? 'hub' : 'bank';
  const currentTab: OmrTabKey =
    rawOmrTab === 'bank' ||
    rawOmrTab === 'hub' ||
    rawOmrTab === 'studio' ||
    rawOmrTab === 'run' ||
    rawOmrTab === 'designer' ||
    rawOmrTab === 'scanner' ||
    rawOmrTab === 'live' ||
    rawOmrTab === 'analysis'
      ? rawOmrTab
      : defaultTab;
  const appliedDeepLinkRef = useRef<string>('');
  const bankSelectionRevision = useRef(0);
  const [designerSubTab, setDesignerSubTab] = useState<'settings' | 'answer_key' | 'preview'>('settings');
  const [studioInitialMode, setStudioInitialMode] = useState<StudioEditorMode>('quick_key');
  const [livePreferredMode, setLivePreferredMode] = useState<OnlineExamMode>('mobile_exam');
  const [isSettingsDrawerOpen, setIsSettingsDrawerOpen] = useState(false);
  const [isCreateExamOpen, setIsCreateExamOpen] = useState(false);
  const [isQuickBlankPrintOpen, setIsQuickBlankPrintOpen] = useState(false);
  const [examRunMode, setExamRunMode] = useState<'paper' | 'online'>('paper');
  const createExamCloseRef = useRef<HTMLButtonElement>(null);
  const [isSavingToBank, setIsSavingToBank] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [bankSearchQuery, setBankSearchQuery] = useState('');
  const [bankFilterTag, setBankFilterTag] = useState<string>('all');
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamSubject, setNewExamSubject] = useState('');
  const [newSubjectSource, setNewSubjectSource] = useState<'schedule' | 'custom'>('schedule');
  const [newSelectedScheduleSubject, setNewSelectedScheduleSubject] = useState('');
  const [newScoreCategory, setNewScoreCategory] = useState<ExamScoreBand>('quiz');
  const [newTargetClassroomId, setNewTargetClassroomId] = useState('');
  const [newCustomClassroomId, setNewCustomClassroomId] = useState('');
  const [newScaledMaxScore, setNewScaledMaxScore] = useState<number | null>(null);
  const [newScaledDraft, setNewScaledDraft] = useState<string | null>(null);
  const [settingsScaledDraft, setSettingsScaledDraft] = useState<string | null>(null);
  const [newExamQuestionsCount, setNewExamQuestionsCount] = useState(20);
  const [newExamCountDraft, setNewExamCountDraft] = useState<string | null>(null);
  const [newExamChoicesCount, setNewExamChoicesCount] = useState<4 | 5>(4);
  const [isCreatingExam, setIsCreatingExam] = useState(false);
  const [isSyncingLinkedScore, setIsSyncingLinkedScore] = useState(false);
  const [recentOnlineSessions, setRecentOnlineSessions] = useState<OnlineExamSessionSummary[]>([]);
  const [isLoadingOnlineHistory, setIsLoadingOnlineHistory] = useState(false);

  // Schedule & Academic Subjects (for linking exams to timetable subjects & gradebook)
  const [scheduleSubjects, setScheduleSubjects] = useState<ScheduleSubjectEntry[]>(() =>
    buildScheduleSubjectEntries(
      loadScheduleSettings(session?.workspace?.classroomName || 'ป.5/1', session?.workspace?.id),
    ),
  );

  // Classroom & Students Data
  const [classrooms, setClassrooms] = useState<Array<{ id: string; name: string; grade_level?: string }>>([]);
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>('');
  const [students, setStudents] = useState<
    Array<{ id: string; student_code: string; first_name: string; last_name: string; classroom_id?: string | null }>
  >([]);

  const draftStorageKey = `${getOmrActiveDraftStorageKey(session?.workspace?.id)}:${session?.profile?.id || 'guest'}`;

  // Default Initial Exam Configuration with LocalStorage Persistence
  const [config, setConfig] = useState<AnswerSheetConfig>(() => {
    try {
      let savedDraft = localStorage.getItem(draftStorageKey);
      if (!savedDraft && session?.profile?.id && session.workspace?.schoolName) {
        const legacyRaw = localStorage.getItem(getOmrActiveDraftStorageKey());
        const legacy = legacyRaw ? JSON.parse(legacyRaw) : null;
        if (legacy?.teacherId === session.profile.id && legacy.schoolName === session.workspace.schoolName) savedDraft = legacyRaw;
      }
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        if (parsed && typeof parsed.totalQuestions === 'number' && parsed.answerKeys) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse cached omr draft:', e);
    }

    const totalQ = 20;
    const defaultKeys: Record<number, string> = {
      1: 'A', 2: 'B', 3: 'C', 4: 'A', 5: 'D',
      6: 'B', 7: 'C', 8: 'A', 9: 'D', 10: 'C',
      11: 'A', 12: 'B', 13: 'D', 14: 'C', 15: 'A',
      16: 'B', 17: 'C', 18: 'D', 19: 'A', 20: 'B',
    };
    const defaultPoints: Record<number, number> = {};
    for (let i = 1; i <= totalQ; i++) defaultPoints[i] = 1;

    return {
      id: `omr-exam-${Date.now()}`,
      title: 'กระดาษคำตอบมาตรฐาน (Standard Answer Sheet)',
      subjectName: 'วิทยาศาสตร์และเทคโนโลยี',
      schoolName: session?.workspace?.schoolName || session?.workspace?.name || 'โรงเรียน ClassCare 360',
      isUniversalRoom: true,
      roomName: '',
      examDate: new Date().toISOString().slice(0, 10),
      instructions: 'ใช้ดินสอดำ 2B ฝนในวงกลมตัวเลือกที่ถูกต้องที่สุดเพียงข้อเดียว',
      totalQuestions: totalQ,
      choicesCount: 4,
      choiceLabelType: 'THAI',
      layout: 'eco_half',
      studentIdFormat: 'roll_number',
      themeColor: 'slate',
      answerKeys: defaultKeys,
      pointsPerQuestion: defaultPoints,
      classroomId: null,
      assessmentId: null,
      totalScore: totalQ,
      teacherId: session?.profile?.id || 'teacher_demo_01',
      teacherName: session?.profile?.displayName || 'ครูผู้สอน',
    };
  });

  // Sync real school/teacher metadata when workspace session hydrates asynchronously
  useEffect(() => {
    const wsSchool = session?.workspace?.schoolName || session?.workspace?.name;
    const teacherName = session?.profile?.displayName;
    const teacherId = session?.profile?.id;
    if (!wsSchool && !teacherName && !teacherId) return;
    setConfig((prev) => {
      const needsSchool = wsSchool && (!prev.schoolName || prev.schoolName === 'โรงเรียน ClassCare 360');
      const needsTeacher = teacherName && (!prev.teacherName || prev.teacherName === 'ครูผู้สอน');
      const needsTeacherId = teacherId && (!prev.teacherId || prev.teacherId === 'teacher_demo_01');
      if (!needsSchool && !needsTeacher && !needsTeacherId) return prev;
      return {
        ...prev,
        ...(needsSchool ? { schoolName: wsSchool } : {}),
        ...(needsTeacher ? { teacherName } : {}),
        ...(needsTeacherId ? { teacherId } : {}),
      };
    });
  }, [session?.workspace?.schoolName, session?.workspace?.name, session?.profile?.displayName, session?.profile?.id]);

  // Exam Bank & Cloud Sync State
  const [bankTemplates, setBankTemplates] = useState<ExamBankTemplate[]>(() =>
    getExamBankTemplates(session?.workspace?.id),
  );
  const bankTemplatesRef = useRef<ExamBankTemplate[]>(bankTemplates);
  bankTemplatesRef.current = bankTemplates;
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const hasMountedAutoSaveRef = useRef(false);
  const saveSeqRef = useRef(0);
  const [isCloudSynced, setIsCloudSynced] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // Automatically save any answer key or config updates to localStorage, Exam Bank & Cloud
  useEffect(() => {
    if (!hasMountedAutoSaveRef.current) {
      hasMountedAutoSaveRef.current = true;
      return;
    }
    if (!config || config.id === 'omr-exam-empty' || deletedIdsRef.current.has(config.id)) {
      setAutoSaveStatus('saved');
      return;
    }

    try {
      localStorage.setItem(draftStorageKey, JSON.stringify(config));
    } catch (e) {
      console.warn('Failed to save omr draft to localStorage:', e);
    }

    const isInBank = bankTemplatesRef.current.some((t) => t.id === config.id);
    if (isInBank) {
      setAutoSaveStatus('saving');
    }

    const seq = ++saveSeqRef.current;
    const timer = setTimeout(() => {
      if (deletedIdsRef.current.has(config.id)) {
        if (seq === saveSeqRef.current) setAutoSaveStatus('saved');
        return;
      }
      const latestIsInBank = bankTemplatesRef.current.some((t) => t.id === config.id);
      if (latestIsInBank) {
        const updatedBank = syncActiveExamIntoBankLocal(config, session);
        bankTemplatesRef.current = updatedBank;
        setBankTemplates(updatedBank);
        if (session?.profile?.id && isSupabaseReady) {
          saveCloudExamTemplate(config, { id: config.id }, session)
            .catch(() => {})
            .finally(() => {
              if (seq === saveSeqRef.current) setAutoSaveStatus('saved');
            });
        } else if (seq === saveSeqRef.current) {
          setAutoSaveStatus('saved');
        }
      } else if (session?.profile?.id && isSupabaseReady) {
        saveCloudActiveDraft(config, session)
          .catch(() => {})
          .finally(() => {
            if (seq === saveSeqRef.current) setAutoSaveStatus('saved');
          });
      } else if (seq === saveSeqRef.current) {
        setAutoSaveStatus('saved');
      }
    }, 900);

    return () => clearTimeout(timer);
  }, [config, session, draftStorageKey]);

  // Mobile Handoff QR Modal State
  const [showMobileHandoffModal, setShowMobileHandoffModal] = useState(false);
  const [mobileHandoffQrUrl, setMobileHandoffQrUrl] = useState<string>('');
  const [hasCopiedMobileLink, setHasCopiedMobileLink] = useState(false);

  useEffect(() => {
    if (!isCreateExamOpen) return;
    const previousFocus = document.activeElement;
    createExamCloseRef.current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [isCreateExamOpen]);

  const openCreateExamModal = (preset?: {
    questionsCount?: number;
    scoreCategory?: ExamScoreBand;
    subjectSource?: 'schedule' | 'custom';
  }) => {
    const targetRoomId = selectedClassroomId || classrooms[0]?.id || '';
    const targetRoom = classrooms.find((c) => c.id === targetRoomId);
    const roomFiltered = filterSubjectsForClassroom(scheduleSubjects, targetRoom);
    const defaultSchedule = roomFiltered.all[0] || scheduleSubjects[0];
    setNewExamTitle('');
    setNewSubjectSource(
      preset?.subjectSource ?? (scheduleSubjects.length > 0 ? 'schedule' : 'custom'),
    );
    setNewSelectedScheduleSubject(defaultSchedule?.key || '');
    setNewExamSubject('');
    setNewScoreCategory(preset?.scoreCategory ?? 'quiz');
    setNewTargetClassroomId(targetRoomId);
    setNewCustomClassroomId(selectedClassroomId || '');
    setNewScaledMaxScore(null);
    setNewScaledDraft(null);
    setNewExamCountDraft(null);
    setNewExamQuestionsCount(preset?.questionsCount ?? 20);
    setNewExamChoicesCount(4);
    setIsCreateExamOpen(true);
  };

  // Select an exam from cloud bank to use as active exam
  const handleSelectTemplate = (
    template: ExamBankTemplate,
    options?: { silent?: boolean; skipAutoSavePrevious?: boolean },
  ) => {
    if (
      !options?.skipAutoSavePrevious &&
      config.id &&
      config.id !== template.id &&
      !deletedIdsRef.current.has(config.id) &&
      bankTemplatesRef.current.some((t) => t.id === config.id)
    ) {
      const updated = syncActiveExamIntoBankLocal(config, session);
      bankTemplatesRef.current = updated;
      setBankTemplates(updated);
      if (session?.profile?.id && isSupabaseReady) {
        saveCloudExamTemplate(config, { id: config.id }, session).catch(() => {});
      }
    }

    deletedIdsRef.current.delete(template.id);

    const resolvedRoomId = resolveClassroomIdForExam(template, classrooms);
    const resolvedRoom = classrooms.find((c) => c.id === resolvedRoomId);

    const loadedConfig: AnswerSheetConfig = {
      ...config,
      id: template.id,
      title: template.title,
      paperDetails: template.paperDetails,
      subjectName: template.subjectName,
      subjectCode: template.subjectCode,
      subjectSource: template.subjectSource,
      scoreCategory: template.scoreCategory,
      scaledMaxScore: template.scaledMaxScore ?? null,
      assessmentId: template.assessmentId ?? null,
      classroomId: resolvedRoomId || template.classroomId || null,
      schoolName: template.schoolName || config.schoolName,
      teacherId: template.teacherId || session?.profile?.id,
      teacherName: template.teacherName || session?.profile?.displayName,
      academicYear: template.academicYear,
      term: template.term,
      isUniversalRoom: resolvedRoom ? false : template.isUniversalRoom !== false,
      roomName: resolvedRoom?.name || template.roomName || '',
      totalQuestions: template.totalQuestions,
      choicesCount: template.choicesCount,
      choiceLabelType: template.choiceLabelType,
      layout: template.layout,
      studentIdFormat: template.studentIdFormat,
      totalScore: template.totalScore,
      themeColor: template.themeColor || 'slate',
      examSet: template.examSet || '01',
      examSets: template.examSets || { [template.examSet || '01']: template.answerKeys },
      answerKeys: template.answerKeys,
      pointsPerQuestion: template.pointsPerQuestion,
      questions: template.questions || [],
      bonusQuestions: template.bonusQuestions || {},
      multiAnswerKeys: template.multiAnswerKeys || {},
      shortAnswerStrictness: template.shortAnswerStrictness || 'normal',
      postSubmitMessage: template.postSubmitMessage || '',
    };
    setSelectedClassroomId(resolvedRoomId);
    if (template.id !== config.id) {
      setSessionResults([]);
      setSelectedAssessmentId(template.assessmentId ?? null);
    }
    setConfig(loadedConfig);
    if (!options?.silent) {
      setToastMessage(`สลับไปใช้ชุดข้อสอบ "${template.title}" (${template.totalQuestions} ข้อ) เรียบร้อยแล้ว`);
      setTimeout(() => setToastMessage(null), 3500);
    }
  };

  const openExamOverview = (template: ExamBankTemplate) => {
    bankSelectionRevision.current += 1;
    if (template.id !== config.id) {
      handleSelectTemplate(template, { silent: true });
    }
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.delete('classroomId');
      params.delete('subjectName');
      params.delete('assessmentId');
      params.delete('examId');
      params.delete('loadExam');
      params.set('omrTab', 'hub');
      return params;
    });
  };

  // Sync exams from cloud on load & listen to query param loadExam/examId
  const refreshCloudExams = async () => {
    if (!session?.workspace?.id && !session?.profile?.id) return;
    const selectionAtStart = bankSelectionRevision.current;
    setIsSyncingCloud(true);
    try {
      const [cloudList, cloudDraft] = await Promise.all([
        fetchCloudExamTemplates(session?.workspace?.id, session?.profile?.id),
        fetchCloudActiveDraft(session),
      ]);

      if (Array.isArray(cloudList)) {
        bankTemplatesRef.current = cloudList;
        setBankTemplates(cloudList);
      }

      setIsCloudSynced(true);
      // Keep the selection made while the cloud request was in flight.
      if (selectionAtStart !== bankSelectionRevision.current) return;

      // Check if URL specifies an exam to load
      if (urlExamId) {
        const found = cloudList?.find((t) => t.id === urlExamId);
        if (found) {
          handleSelectTemplate(found);
          return;
        }
      }

      // If mobile first open and no local draft or empty draft, use cloud draft from computer
      const localRaw = localStorage.getItem(draftStorageKey);
      if (!localRaw && cloudDraft && cloudDraft.answerKeys && Object.keys(cloudDraft.answerKeys).length > 0) {
        setConfig(cloudDraft);
        setSelectedClassroomId(resolveClassroomIdForExam(cloudDraft, classrooms));
        setSelectedAssessmentId(cloudDraft.assessmentId ?? null);
      }

    } catch (err) {
      console.warn('OMR cloud sync warning:', err);
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const refreshCloudExamsRef = useRef(refreshCloudExams);
  refreshCloudExamsRef.current = refreshCloudExams;

  useEffect(() => {
    void refreshCloudExamsRef.current();
  }, [session?.workspace?.id, session?.profile?.id]);

  // Generate Mobile Handoff QR Code (flush pending edits first so phone immediately loads latest scaled score & keys)
  const handleOpenMobileHandoff = async () => {
    setShowMobileHandoffModal(true);
    setHasCopiedMobileLink(false);
    try {
      if (config.id && config.id !== 'omr-exam-empty') {
        if (bankTemplatesRef.current.some((t) => t.id === config.id)) {
          await saveCloudExamTemplate(config, { id: config.id }, session);
        } else {
          await saveCloudActiveDraft(config, session);
        }
      }
      const origin = window.location.origin;
      const targetUrl = `${origin}/app/dashboard?view=omr-scanner&examId=${encodeURIComponent(config.id)}&omrTab=scanner`;
      const qrData = await QRCode.toDataURL(targetUrl, {
        margin: 2,
        width: 320,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });
      setMobileHandoffQrUrl(qrData);
    } catch (e) {
      console.error('Failed to generate handoff QR:', e);
    }
  };

  // Session Results & History (persisted per workspace + exam ID)
  const [sessionResults, setSessionResults] = useState<ScannedExamResult[]>([]);
  const [assessments, setAssessments] = useState<OmrAssessmentOption[]>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(
    () => config.assessmentId || null
  );
  const [isBatchSyncing, setIsBatchSyncing] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const resultsStorageKey = useMemo(
    () => `classcare_omr_results:${session?.workspace?.id || 'demo'}:${config.id || 'draft'}`,
    [session?.workspace?.id, config.id]
  );

  const skipNextResultsPersistRef = useRef<boolean>(true);

  // Hydrate persisted scan history whenever active exam changes
  useEffect(() => {
    skipNextResultsPersistRef.current = true;
    try {
      const saved = localStorage.getItem(resultsStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setSessionResults(parsed);
          return;
        }
      }
    } catch {
      // ignore storage read error
    }
    setSessionResults([]);
  }, [resultsStorageKey]);

  // Persist scan history safely (fallback stripping large base64 images if quota hits limit)
  useEffect(() => {
    if (skipNextResultsPersistRef.current) {
      skipNextResultsPersistRef.current = false;
      return;
    }
    try {
      localStorage.setItem(resultsStorageKey, JSON.stringify(sessionResults));
    } catch {
      try {
        const compacted = sessionResults.map((item, idx) =>
          idx < 8
            ? item
            : { ...item, previewImageUrl: undefined, annotatedOverlayUrl: undefined }
        );
        localStorage.setItem(resultsStorageKey, JSON.stringify(compacted));
      } catch {
        // ignore quota errors
      }
    }
  }, [resultsStorageKey, sessionResults]);

  const setOmrTab = (tab: OmrTabKey) => {
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set('omrTab', tab);
      return p;
    });
  };

  // Load Classrooms and Students
  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      if (session?.workspace?.id && isSupabaseReady && supabase) {
        try {
          const { data: clsData } = await supabase
            .from('classrooms')
            .select('id, name, grade_level')
            .eq('workspace_id', session.workspace.id)
            .order('name');

          if (isMounted && clsData && clsData.length > 0) {
            setClassrooms(clsData);
            if (urlClassroomId && clsData.some((c) => c.id === urlClassroomId)) {
              setSelectedClassroomId(urlClassroomId);
            }

            const { data: stuData } = await supabase
              .from('students')
              .select('id, student_code, first_name, last_name, classroom_id')
              .eq('workspace_id', session.workspace.id)
              .order('student_code');

            if (isMounted && stuData) {
              setStudents(stuData);
            }
            return;
          }
        } catch {
          // Fallback to demo
        }
      }

      // Demo fallback only in demo session or when no workspace is selected
      if (isMounted && (!session?.workspace?.id || isDemoSession(session))) {
        setClassrooms(DEMO_PRIMARY_CLASSROOMS);
        if (urlClassroomId && DEMO_PRIMARY_CLASSROOMS.some((c) => c.id === urlClassroomId)) {
          setSelectedClassroomId(urlClassroomId);
        }
        setStudents(DEMO_PRIMARY_STUDENTS);
      }
    }

    loadData();
    return () => {
      isMounted = false;
    };
  }, [session, urlClassroomId]);

  // Keep selectedClassroomId synchronized with the active exam template/config
  useEffect(() => {
    if (classrooms.length === 0) return;
    const resolved = resolveClassroomIdForExam(
      { classroomId: config.classroomId, roomName: config.roomName },
      classrooms,
    );
    if (resolved) {
      setSelectedClassroomId((prev) => (prev === resolved ? prev : resolved));
    } else if (!urlClassroomId || !classrooms.some((c) => c.id === urlClassroomId)) {
      setSelectedClassroomId((prev) => (prev === '' ? prev : ''));
    }
  }, [classrooms, config.id, config.classroomId, config.roomName, urlClassroomId]);

  // Hydrate live schedule subjects + academic subjects from workspace so teachers can link exams directly
  useEffect(() => {
    let isMounted = true;
    const localSettings = loadScheduleSettings(
      session?.workspace?.classroomName || 'ป.5/1',
      session?.workspace?.id,
    );
    setScheduleSubjects(buildScheduleSubjectEntries(localSettings));

    async function loadSharedSubjects() {
      if (!session?.workspace?.id || !isSupabaseReady || !supabase || isDemoSession(session)) return;
      try {
        const [scheduleRes, academicRes] = await Promise.all([
          supabase
            .from('workspace_schedule_settings')
            .select('settings')
            .eq('workspace_id', session.workspace.id)
            .maybeSingle(),
          supabase
            .from('school_subjects')
            .select('subject_name, subject_code, grade_level')
            .eq('workspace_id', session.workspace.id)
            .eq('is_active', true),
        ]);

        if (!isMounted) return;
        const sharedSchedule =
          !scheduleRes.error && scheduleRes.data?.settings && typeof scheduleRes.data.settings === 'object'
            ? ({ ...localSettings, ...(scheduleRes.data.settings as Partial<ScheduleSettings>) } as ScheduleSettings)
            : localSettings;
        const academicRows =
          !academicRes.error && Array.isArray(academicRes.data)
            ? (academicRes.data as Array<{ subject_name?: string | null; subject_code?: string | null; grade_level?: string | null }>)
            : [];

        const combined = buildScheduleSubjectEntries(sharedSchedule, academicRows);
        if (combined.length > 0) {
          setScheduleSubjects(combined);
        }
      } catch {
        // Fallback to local schedule subjects already loaded
      }
    }

    void loadSharedSubjects();
    return () => {
      isMounted = false;
    };
  }, [session]);

  // Apply deep-linked classroom/subject/assessment context passed from Score Center once per signature
  useEffect(() => {
    const deepLinkKey = `${urlClassroomId}|${urlSubjectName}|${urlAssessmentId}`;
    if (!urlClassroomId && !urlSubjectName && !urlAssessmentId) return;
    if (appliedDeepLinkRef.current === deepLinkKey) return;
    if (urlClassroomId && classrooms.length === 0) return;

    appliedDeepLinkRef.current = deepLinkKey;

    const matchedRoom = classrooms.find((c) => c.id === urlClassroomId);
    if (matchedRoom) {
      setSelectedClassroomId(matchedRoom.id);
    }

    setConfig((prev) => ({
      ...prev,
      ...(urlSubjectName ? { subjectName: urlSubjectName } : {}),
      ...(urlAssessmentId ? { assessmentId: urlAssessmentId } : {}),
      ...(matchedRoom ? { classroomId: matchedRoom.id, roomName: matchedRoom.name } : {}),
    }));

    if (urlAssessmentId) {
      setSelectedAssessmentId(urlAssessmentId);
    }
  }, [classrooms, urlAssessmentId, urlClassroomId, urlSubjectName]);

  // Fetch Gradebook Score Assessments for selected classroom (workspace_id filtered)
  useEffect(() => {
    let isMounted = true;

    async function loadAssessments() {
      if (!selectedClassroomId) {
        setAssessments([]);
        return;
      }

      if (session?.workspace?.id && isSupabaseReady && supabase && !isDemoSession(session)) {
        try {
          const { data, error } = await supabase
            .from('score_assessments')
            .select('id, title, subject_name, max_score, category')
            .eq('workspace_id', session.workspace.id)
            .eq('classroom_id', selectedClassroomId)
            .order('assessment_date', { ascending: false })
            .limit(40);

          if (isMounted && !error && Array.isArray(data)) {
            const normalized = data.map((row) => ({
              id: row.id,
              title: row.title,
              subject_name: row.subject_name,
              max_score: Number(row.max_score || 0),
              category: row.category || undefined,
            }));
            setAssessments(normalized);
            if (config.assessmentId && normalized.some((a) => a.id === config.assessmentId)) {
              setSelectedAssessmentId(config.assessmentId);
            } else {
              setSelectedAssessmentId((prev) =>
                prev && normalized.some((a) => a.id === prev) ? prev : null,
              );
            }
            return;
          }
        } catch {
          // ignore
        }
      }

      if (isMounted && (!session?.workspace?.id || isDemoSession(session))) {
        const demoAssessments: OmrAssessmentOption[] = [
          {
            id: `demo_assess_${selectedClassroomId}_mid`,
            title: config.title || 'สอบกลางภาค OMR',
            subject_name: config.subjectName || 'วิชาทั่วไป',
            max_score: config.totalScore || 20,
            category: 'exam',
          },
        ];
        setAssessments(demoAssessments);
        setSelectedAssessmentId((prev) =>
          prev && demoAssessments.some((a) => a.id === prev) ? prev : demoAssessments[0].id,
        );
      }
    }

    loadAssessments();
    return () => {
      isMounted = false;
    };
    // Intentionally scoped so typing exam title/subject does not spam Supabase
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, selectedClassroomId, config.assessmentId]);

  const activeStudents = useMemo(() => {
    if (!selectedClassroomId) return classrooms.length === 0 ? students : [];
    return students.filter((s) => s.classroom_id === selectedClassroomId);
  }, [students, selectedClassroomId, classrooms.length]);

  const studentCountByClassroom = useMemo(() => {
    const counts: Record<string, number> = {};
    students.forEach((stu) => {
      if (stu.classroom_id) {
        counts[stu.classroom_id] = (counts[stu.classroom_id] || 0) + 1;
      }
    });
    return counts;
  }, [students]);

  const needsClassroomSelection = classrooms.length > 0 && !selectedClassroomId;

  const activeClassroomName = useMemo(
    () => classrooms.find((c) => c.id === selectedClassroomId)?.name || undefined,
    [classrooms, selectedClassroomId]
  );

  const handleSelectClassroom = (nextRoomId: string) => {
    const nextRoom = classrooms.find((c) => c.id === nextRoomId);
    const prevResolvedRoomId = resolveClassroomIdForExam(config, classrooms);
    if (nextRoomId === selectedClassroomId && prevResolvedRoomId === nextRoomId) return;

    const roomChanged = nextRoomId !== selectedClassroomId;
    setSelectedClassroomId(nextRoomId);
    if (roomChanged) {
      setAssessments([]);
      setSelectedAssessmentId(null);
    }
    setConfig((prev) => ({
      ...prev,
      classroomId: nextRoomId || null,
      roomName: nextRoom?.name || '',
      isUniversalRoom: !nextRoom,
      assessmentId:
        prev.classroomId && prev.classroomId !== (nextRoomId || null) ? null : prev.assessmentId,
    }));

    if (nextRoom) {
      setToastMessage(`กำหนดห้อง ${nextRoom.name} ให้ชุดข้อสอบ "${config.title || 'ชุดข้อสอบ'}" แล้ว`);
      setTimeout(() => setToastMessage(null), 3000);
    }
  };

  const validSelectedAssessmentId = useMemo(() => {
    if (!selectedAssessmentId) return null;
    if (assessments.length > 0 && !assessments.some((a) => a.id === selectedAssessmentId)) {
      return null;
    }
    return selectedAssessmentId;
  }, [selectedAssessmentId, assessments]);

  const handleSelectAssessment = (assessmentId: string | null) => {
    setSelectedAssessmentId(assessmentId);
    setConfig((prev) => ({
      ...prev,
      assessmentId,
    }));
  };

  const handleCreateAssessmentFromExam = async (params: {
    title: string;
    subjectName: string;
    maxScore: number;
    category?: ExamScoreBand;
    classroomId?: string;
    omrExamId?: string;
    assessmentDate?: string;
    skipSelectUpdate?: boolean;
    silentToast?: boolean;
  }): Promise<string | null> => {
    const targetRoomId = params.classroomId || selectedClassroomId;
    if (!targetRoomId) {
      setToastMessage('กรุณาเลือกห้องเรียนเป้าหมายก่อนสร้างช่องคะแนน');
      setTimeout(() => setToastMessage(null), 3500);
      return null;
    }

    const safeMaxScore = Math.max(0.05, roundScoreTo2Decimals(params.maxScore));
    const chosenCategory: ExamScoreBand = params.category || config.scoreCategory || 'quiz';

    if (!session?.workspace?.id || !isSupabaseReady || !supabase || isDemoSession(session)) {
      const demoId = `demo_omr_assess_${Date.now()}`;
      const newOpt: OmrAssessmentOption = {
        id: demoId,
        title: params.title,
        subject_name: params.subjectName,
        max_score: safeMaxScore,
        category: chosenCategory,
      };
      setAssessments((prev) => [newOpt, ...prev]);
      if (!params.skipSelectUpdate) {
        handleSelectAssessment(demoId);
      }
      if (!params.silentToast) {
        setToastMessage(`สร้างช่องคะแนนใหม่ "${params.title}" สำเร็จ (โหมดทดลอง)`);
        setTimeout(() => setToastMessage(null), 3500);
      }
      return demoId;
    }

    try {
      const baseInsert = {
        workspace_id: session.workspace.id,
        classroom_id: targetRoomId,
        title: params.title,
        subject_name: params.subjectName,
        category: chosenCategory,
        max_score: safeMaxScore,
        weight: safeMaxScore,
        assessment_date: params.assessmentDate || config.examDate || new Date().toISOString().slice(0, 10),
        status: 'published',
        created_by: session.profile?.id || null,
        metadata: {
          source: 'omr_scanner',
          omr_exam_id: params.omrExamId || config.id,
          exam_type: chosenCategory,
        },
      };

      let insertResult = await supabase
        .from('score_assessments')
        .insert(baseInsert)
        .select('id, title, subject_name, max_score, category')
        .single();

      // Resilient fallback if remote DB constraint uses legacy 'exam' instead of 'midterm'/'final'
      if (
        insertResult.error &&
        insertResult.error.message.includes('score_assessments_category_check') &&
        (chosenCategory === 'midterm' || chosenCategory === 'final')
      ) {
        insertResult = await supabase
          .from('score_assessments')
          .insert({
            ...baseInsert,
            category: 'exam',
            metadata: {
              ...baseInsert.metadata,
              original_category: chosenCategory,
            },
          })
          .select('id, title, subject_name, max_score, category')
          .single();
      }

      if (insertResult.error || !insertResult.data) {
        setToastMessage(`สร้างช่องคะแนนไม่สำเร็จ: ${insertResult.error?.message || 'Unknown error'}`);
        setTimeout(() => setToastMessage(null), 4000);
        return null;
      }

      const data = insertResult.data;
      const newOpt: OmrAssessmentOption = {
        id: data.id,
        title: data.title,
        subject_name: data.subject_name,
        max_score: Number(data.max_score || safeMaxScore),
        category: data.category || chosenCategory,
      };
      setAssessments((prev) => [newOpt, ...prev]);
      if (!params.skipSelectUpdate) {
        handleSelectAssessment(data.id);
      }
      if (!params.silentToast) {
        setToastMessage(`สร้างและเชื่อมช่องคะแนน "${data.title}" (เต็ม ${safeMaxScore}) เรียบร้อยแล้ว`);
        setTimeout(() => setToastMessage(null), 3500);
      }
      return data.id;
    } catch (err) {
      console.warn('Failed to create assessment:', err);
      setToastMessage('เกิดข้อผิดพลาดในการสร้างช่องคะแนน');
      setTimeout(() => setToastMessage(null), 3500);
      return null;
    }
  };

  const handleSyncLinkedAssessmentMaxScore = async () => {
    const linkedId = validSelectedAssessmentId || config.assessmentId;
    if (!linkedId) return;
    const safeMaxScore = Math.max(0.05, roundScoreTo2Decimals(readiness.points));
    setIsSyncingLinkedScore(true);
    try {
      if (!session?.workspace?.id || !isSupabaseReady || !supabase || isDemoSession(session)) {
        setAssessments((prev) =>
          prev.map((a) => (a.id === linkedId ? { ...a, max_score: safeMaxScore } : a)),
        );
        setToastMessage(`อัปเดตคะแนนเต็มในช่อง ปพ.5 เป็น ${safeMaxScore} คะแนนแล้ว`);
        setTimeout(() => setToastMessage(null), 3500);
        return;
      }

      const { error } = await supabase
        .from('score_assessments')
        .update({ max_score: safeMaxScore })
        .eq('workspace_id', session.workspace.id)
        .eq('id', linkedId);

      if (error) {
        setToastMessage(`อัปเดตคะแนนเต็มใน ปพ.5 ไม่สำเร็จ: ${error.message}`);
        setTimeout(() => setToastMessage(null), 4000);
        return;
      }

      setAssessments((prev) =>
        prev.map((a) => (a.id === linkedId ? { ...a, max_score: safeMaxScore } : a)),
      );
      setToastMessage(`อัปเดตคะแนนเต็มในช่อง ปพ.5 เป็น ${safeMaxScore} คะแนนแล้ว`);
      setTimeout(() => setToastMessage(null), 3500);
    } finally {
      setIsSyncingLinkedScore(false);
    }
  };

  // Handle Commit Score Entry to Gradebook
  const handleCommitScoreEntry = async (
    studentId: string,
    score: number,
    assessmentId?: string
  ): Promise<boolean> => {
    const roundedScore = roundScoreTo2Decimals(score);
    const student = students.find((s) => s.id === studentId);
    const studentName = student ? `${student.first_name} ${student.last_name}` : studentId;
    const effectiveAssessmentId = assessmentId || validSelectedAssessmentId || null;

    if (selectedClassroomId && student?.classroom_id && student.classroom_id !== selectedClassroomId) {
      setToastMessage(`ไม่สามารถบันทึกคะแนนได้: ${studentName} ไม่ได้อยู่ในห้องเรียนที่เลือกอยู่`);
      setTimeout(() => setToastMessage(null), 4000);
      return false;
    }

    if (!session || !session.workspace?.id || isDemoSession(session) || !isSupabaseReady || !supabase) {
      setToastMessage(
        `บันทึกคะแนน ${studentName} (${roundedScore}/${config.totalScore} คะแนน) เรียบร้อยแล้ว`
      );
      setTimeout(() => setToastMessage(null), 3500);
      return true;
    }

    if (!effectiveAssessmentId) {
      setToastMessage(
        `ตรวจคะแนน ${studentName} (${roundedScore}/${config.totalScore}) แล้ว • กรุณาเลือกหรือสร้างช่องคะแนน ปพ.5 เพื่อส่งขึ้นระบบ`
      );
      setTimeout(() => setToastMessage(null), 4000);
      return false;
    }

    try {
      const { error } = await supabase
        .from('score_entries')
        .upsert(
          {
            workspace_id: session.workspace.id,
            assessment_id: effectiveAssessmentId,
            student_id: studentId,
            score: roundedScore,
            note: 'ตรวจอัตโนมัติด้วย OMR Scanner',
            graded_by: session.profile?.id || null,
          },
          { onConflict: 'assessment_id,student_id' }
        );

      if (error) {
        console.warn('Supabase save score error:', error);
        setToastMessage(`ส่งคะแนน ${studentName} ไม่สำเร็จ: ${error.message}`);
        setTimeout(() => setToastMessage(null), 4000);
        return false;
      }

      await writeAuditLog(session, {
        action: 'score_entries.saved',
        entityId: effectiveAssessmentId,
        entityTable: 'score_entries',
        metadata: {
          score: roundedScore,
          source: 'omr_scanner',
          student_id: studentId,
        },
        riskLevel: 'low',
        source: 'omr_scanner',
      });

      setToastMessage(
        `บันทึกคะแนน ${studentName} (${roundedScore}/${config.totalScore} คะแนน) ลงสมุดคะแนนเรียบร้อย`
      );
      setTimeout(() => setToastMessage(null), 3500);
      return true;
    } catch (err) {
      console.warn('Supabase save score error:', err);
      setToastMessage(`เกิดข้อผิดพลาดระหว่างส่งคะแนนของ ${studentName}`);
      setTimeout(() => setToastMessage(null), 3500);
      return false;
    }
  };

  const handleBatchSyncToGradebook = async () => {
    const effectiveAssessmentId = validSelectedAssessmentId || null;
    if (!effectiveAssessmentId) {
      setToastMessage('กรุณาเลือกหรือสร้างช่องคะแนน ปพ.5 ของห้องเรียนนี้ก่อนกดส่งคะแนนทั้งหมด');
      setTimeout(() => setToastMessage(null), 3500);
      return;
    }

    const activeRoomStudentIds = new Set(activeStudents.map((s) => s.id));
    // Deduplicate latest confirmed result per studentId belonging strictly to the active classroom
    const latestByStudent = new Map<string, ScannedExamResult>();
    sessionResults.forEach((r) => {
      if (
        r.studentId &&
        (!selectedClassroomId || activeRoomStudentIds.has(r.studentId)) &&
        !r.isSimulation &&
        r.status === 'confirmed' &&
        !r.sheetIdentity?.hasIdentityMismatch &&
        !latestByStudent.has(r.studentId)
      ) {
        latestByStudent.set(r.studentId, r);
      }
    });
    const matchedEntries = Array.from(latestByStudent.values());
    if (matchedEntries.length === 0) {
      setToastMessage('ยังไม่มีรายการที่จับคู่ชื่อนักเรียนสำหรับส่งลงสมุดคะแนน');
      setTimeout(() => setToastMessage(null), 3500);
      return;
    }

    setIsBatchSyncing(true);
    try {
      if (session?.workspace?.id && isSupabaseReady && supabase && !isDemoSession(session)) {
        const rows = matchedEntries.map((r) => ({
          workspace_id: session.workspace!.id,
          assessment_id: effectiveAssessmentId,
          student_id: r.studentId!,
          score: roundScoreTo2Decimals(r.totalScore),
          note: 'ตรวจด้วย AI OMR Batch Sync',
          graded_by: session.profile?.id || null,
        }));

        const { error } = await supabase
          .from('score_entries')
          .upsert(rows, { onConflict: 'assessment_id,student_id' });

        if (error) {
          setToastMessage(`ส่งคะแนนไม่สำเร็จ: ${error.message}`);
          setTimeout(() => setToastMessage(null), 4000);
          return;
        }

        await writeAuditLog(session, {
          action: 'score_entries.batch_saved',
          entityId: effectiveAssessmentId,
          entityTable: 'score_entries',
          metadata: {
            count: rows.length,
            source: 'omr_scanner_batch',
          },
          riskLevel: 'low',
          source: 'omr_scanner',
        });
      }

      const syncedIds = new Set(matchedEntries.map((m) => m.id));
      setSessionResults((prev) =>
        prev.map((item) =>
          !item.isSimulation && syncedIds.has(item.id)
            ? {
                ...item,
                status: 'confirmed',
                isSavedToGradebook: true,
                savedAssessmentId: effectiveAssessmentId,
              }
            : item
        )
      );

      setToastMessage(`ส่งคะแนนนักเรียน ${matchedEntries.length} คนลงสมุดคะแนนเรียบร้อยแล้ว`);
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      setIsBatchSyncing(false);
    }
  };

  const handleBatchSaveDirectScores = async (
    entries: Array<{ studentId: string; score: number; note: string }>,
    assessmentId: string,
  ): Promise<boolean> => {
    if (!assessmentId || entries.length === 0) return false;
    if (!session?.workspace?.id || !isSupabaseReady || !supabase || isDemoSession(session)) {
      setToastMessage(`บันทึกคะแนนออนไลน์ ${entries.length} คนเรียบร้อย (โหมดตัวอย่าง)`);
      setTimeout(() => setToastMessage(null), 3500);
      return true;
    }

    const rows = entries.map((entry) => ({
      workspace_id: session.workspace!.id,
      assessment_id: assessmentId,
      student_id: entry.studentId,
      score: roundScoreTo2Decimals(entry.score),
      note: entry.note,
      graded_by: session.profile?.id || null,
    }));

    const { error } = await supabase
      .from('score_entries')
      .upsert(rows, { onConflict: 'assessment_id,student_id' });

    if (error) {
      setToastMessage(`บันทึกคะแนนไม่สำเร็จ: ${error.message}`);
      setTimeout(() => setToastMessage(null), 4000);
      return false;
    }

    await writeAuditLog(session, {
      action: 'score_entries.batch_saved',
      entityId: assessmentId,
      entityTable: 'score_entries',
      metadata: {
        count: rows.length,
        source: 'hybrid_online_exam',
      },
      riskLevel: 'low',
      source: 'omr_scanner',
    });

    setToastMessage(`นำคะแนนนักเรียน ${rows.length} คนลงสมุดคะแนนเรียบร้อยแล้ว!`);
    setTimeout(() => setToastMessage(null), 4000);
    return true;
  };

  const handleRegradeAll = () => {
    setSessionResults((prev) => regradeScannedResults(prev, config));
    setToastMessage(`ตรวจคำนวณคะแนนซ้ำให้กระดาษคำตอบทั้งหมดเรียบร้อยแล้ว`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleSaveCurrentExamToBank = async () => {
    setIsSavingToBank(true);
    try {
      const saved = await saveCloudExamTemplate(
        config,
        {
          id: config.id,
          title: config.title || 'ชุดข้อสอบของคุณครู',
          subjectName: config.subjectName || 'วิชาทั่วไป',
          schoolName: config.schoolName || session?.workspace?.name,
          teacherId: session?.profile?.id,
          teacherName: session?.profile?.displayName,
          workspaceId: session?.workspace?.id,
        },
        session,
      );
      setBankTemplates(getExamBankTemplates(session?.workspace?.id));
      setToastMessage(`บันทึก "${saved.title}" ลงคลังข้อสอบเรียบร้อยแล้ว`);
      setTimeout(() => setToastMessage(null), 3500);
      void refreshCloudExams();
    } catch {
      setToastMessage('ไม่สามารถบันทึกชุดข้อสอบลงคลังได้ กรุณาลองใหม่');
      setTimeout(() => setToastMessage(null), 3500);
    } finally {
      setIsSavingToBank(false);
    }
  };

  const handleDeleteTemplateFromBank = async (tplId: string, tplTitle: string) => {
    if (!window.confirm(`ต้องการลบชุดข้อสอบ "${tplTitle}" ออกจากคลังถาวรใช่หรือไม่?`)) return;
    deletedIdsRef.current.add(tplId);
    const remaining = await deleteCloudExamTemplate(tplId, session);
    bankTemplatesRef.current = remaining;
    setBankTemplates(remaining);

    try {
      localStorage.removeItem(`classcare_omr_results:${session?.workspace?.id || 'demo'}:${tplId}`);
    } catch {
      // ignore storage error
    }

    if (tplId === config.id) {
      setSessionResults([]);
      setSelectedAssessmentId(null);
      if (remaining.length > 0) {
        handleSelectTemplate(remaining[0], { silent: true, skipAutoSavePrevious: true });
        setToastMessage(`ลบชุด "${tplTitle}" แล้ว · สลับมาใช้ "${remaining[0].title}"`);
      } else {
        const defaultQ = 20;
        const freshKeys: Record<number, string> = {};
        const freshPoints: Record<number, number> = {};
        for (let i = 1; i <= defaultQ; i++) {
          freshKeys[i] = 'A';
          freshPoints[i] = 1;
        }
        try {
          localStorage.removeItem(draftStorageKey);
        } catch {
          // ignore
        }
        setConfig((prev) => ({
          ...prev,
          id: `omr-draft-${Date.now()}`,
          title: 'ชุดร่างใหม่ (ยังไม่ได้บันทึกลงคลัง)',
          subjectName: prev.subjectName || 'วิชาทั่วไป',
          subjectCode: undefined,
          subjectSource: undefined,
          scoreCategory: undefined,
          scaledMaxScore: null,
          classroomId: null,
          totalQuestions: defaultQ,
          choicesCount: 4,
          layout: 'eco_half',
          examSet: '01',
          examSets: { '01': freshKeys },
          answerKeys: freshKeys,
          pointsPerQuestion: freshPoints,
          bonusQuestions: {},
          multiAnswerKeys: {},
          assessmentId: null,
          questions: [],
          totalScore: defaultQ,
        }));
        setToastMessage(`ลบชุดข้อสอบ "${tplTitle}" ออกจากคลังแล้ว`);
      }
    } else {
      setToastMessage(`ลบชุดข้อสอบ "${tplTitle}" ออกจากคลังแล้ว`);
    }
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleDuplicateTemplate = async (tpl: ExamBankTemplate) => {
    if (
      config.id &&
      !deletedIdsRef.current.has(config.id) &&
      bankTemplatesRef.current.some((t) => t.id === config.id)
    ) {
      const updated = syncActiveExamIntoBankLocal(config, session);
      bankTemplatesRef.current = updated;
      setBankTemplates(updated);
    }

    const clonedId = `omr-exam-${Date.now()}`;
    const clonedConfig: AnswerSheetConfig = {
      ...config,
      id: clonedId,
      title: `${tpl.title} (สำเนา)`,
      paperDetails: tpl.paperDetails,
      subjectName: tpl.subjectName,
      subjectCode: tpl.subjectCode,
      subjectSource: tpl.subjectSource,
      scoreCategory: tpl.scoreCategory,
      scaledMaxScore: tpl.scaledMaxScore ?? null,
      schoolName: tpl.schoolName || config.schoolName,
      teacherId: session?.profile?.id || tpl.teacherId || config.teacherId,
      teacherName: session?.profile?.displayName || tpl.teacherName || config.teacherName,
      academicYear: tpl.academicYear || config.academicYear,
      term: tpl.term || config.term,
      isUniversalRoom: tpl.isUniversalRoom !== false,
      roomName: '',
      classroomId: null,
      totalQuestions: tpl.totalQuestions,
      choicesCount: tpl.choicesCount,
      choiceLabelType: tpl.choiceLabelType,
      layout: tpl.layout,
      studentIdFormat: tpl.studentIdFormat,
      totalScore: tpl.totalScore,
      themeColor: tpl.themeColor || 'slate',
      examSet: tpl.examSet || '01',
      examSets: tpl.examSets ? { ...tpl.examSets } : { [tpl.examSet || '01']: { ...tpl.answerKeys } },
      answerKeys: { ...tpl.answerKeys },
      pointsPerQuestion: { ...tpl.pointsPerQuestion },
      questions: tpl.questions ? [...tpl.questions] : [],
      bonusQuestions: tpl.bonusQuestions ? { ...tpl.bonusQuestions } : {},
      multiAnswerKeys: tpl.multiAnswerKeys ? { ...tpl.multiAnswerKeys } : {},
      shortAnswerStrictness: tpl.shortAnswerStrictness || 'normal',
      postSubmitMessage: tpl.postSubmitMessage || '',
      assessmentId: null,
    };

    const saved = await saveCloudExamTemplate(
      clonedConfig,
      {
        id: clonedId,
        title: clonedConfig.title,
        subjectName: clonedConfig.subjectName,
        subjectCode: clonedConfig.subjectCode,
        subjectSource: clonedConfig.subjectSource,
        scoreCategory: clonedConfig.scoreCategory,
        scaledMaxScore: clonedConfig.scaledMaxScore,
        classroomId: null,
        roomName: '',
        schoolName: clonedConfig.schoolName || session?.workspace?.name,
        teacherId: session?.profile?.id,
        teacherName: session?.profile?.displayName,
        workspaceId: session?.workspace?.id,
      },
      session,
    );
    const nextList = getExamBankTemplates(session?.workspace?.id);
    bankTemplatesRef.current = nextList;
    setBankTemplates(nextList);
    setSessionResults([]);
    setSelectedAssessmentId(null);
    handleSelectTemplate(saved, { silent: true, skipAutoSavePrevious: true });
    setToastMessage(`ทำสำเนา "${saved.title}" และสลับมาใช้งานแล้ว`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleSettingsChoicesCountChange = (nextChoicesCount: 3 | 4 | 5) => {
    const existingQuestions = buildDefaultQuestionsFromOmrConfig(config);
    const validKeys = new Set(Array.from({ length: nextChoicesCount }, (_, i) => normalizeChoiceKey(i)));
    const resizedQuestions = existingQuestions.map((q) => {
      if (q.type !== 'single_choice' && q.type !== 'multiple_choice') return q;
      const prevChoices = q.choices || [];
      const nextChoices = Array.from({ length: nextChoicesCount }, (_, idx) => {
        return prevChoices[idx] || `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, idx)}`;
      });
      return {
        ...q,
        choices: nextChoices,
        correctChoice:
          q.type === 'single_choice'
            ? validKeys.has((q.correctChoice || '').toUpperCase())
              ? q.correctChoice
              : 'A'
            : q.correctChoice,
        correctChoices:
          q.type === 'multiple_choice'
            ? (q.correctChoices || []).filter((k) => validKeys.has(k.toUpperCase()))
            : q.correctChoices,
      };
    });
    const synced = syncQuestionsToOmrConfig({ ...config, choicesCount: nextChoicesCount }, resizedQuestions);
    setConfig(synced);
  };

  const handleSettingsTotalQuestionsChange = (nextCount: number) => {
    const safeCount = Math.max(1, Math.min(100, Math.round(nextCount)));
    const existingQuestions = buildDefaultQuestionsFromOmrConfig(config);
    if (safeCount === config.totalQuestions && existingQuestions.length === safeCount) return;

    if (safeCount < existingQuestions.length) {
      const removedAuthored = existingQuestions
        .slice(safeCount)
        .filter((q) => Boolean(q.prompt?.trim()) && !/^ข้อที่\s+\d+\s*\(/.test(q.prompt.trim()));
      if (
        removedAuthored.length > 0 &&
        !window.confirm(
          `การลดจำนวนข้อจาก ${existingQuestions.length} เหลือ ${safeCount} ข้อ จะลบโจทย์ที่พิมพ์ไว้แล้ว ${removedAuthored.length} ข้อท้ายชุด ยืนยันหรือไม่?`,
        )
      ) {
        return;
      }
    }

    const resized =
      existingQuestions.length > safeCount
        ? existingQuestions.slice(0, safeCount)
        : [
            ...existingQuestions,
            ...Array.from({ length: safeCount - existingQuestions.length }, (_, idx) => {
              const num = existingQuestions.length + idx + 1;
              const choicesLen = config.choicesCount || 4;
              return {
                id: `q-${num}`,
                number: num,
                sectionIndex: 1 as const,
                type: 'single_choice' as const,
                prompt: `ข้อที่ ${num} (${config.subjectName || 'วิชาทั่วไป'})`,
                choices: Array.from(
                  { length: choicesLen },
                  (__, cIdx) => `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, cIdx)}`,
                ),
                correctChoice: (config.answerKeys?.[num] || 'A').toUpperCase(),
                points: config.pointsPerQuestion?.[num] ?? 1,
              };
            }),
          ];

    const synced = syncQuestionsToOmrConfig(
      {
        ...config,
        totalQuestions: safeCount,
        layout: safeCount <= 60 ? config.layout : 'single_full',
      },
      resized,
    );
    setConfig(synced);
  };

  const handleCreateNewExam = async (
    startMode: StudioEditorMode,
    customMeta?: {
      title?: string;
      subjectName?: string;
      subjectCode?: string;
      subjectSource?: 'schedule' | 'custom';
      scoreCategory?: ExamScoreBand;
      targetClassroomId?: string;
      scaledMaxScore?: number | null;
      totalQuestions?: number;
      choicesCount?: 4 | 5;
    },
  ) => {
    if (isCreatingExam) return;
    setIsCreatingExam(true);
    try {
      if (
        config.id &&
        !deletedIdsRef.current.has(config.id) &&
        bankTemplatesRef.current.some((t) => t.id === config.id)
      ) {
        const updated = syncActiveExamIntoBankLocal(config, session);
        bankTemplatesRef.current = updated;
        setBankTemplates(updated);
        if (session?.profile?.id && isSupabaseReady) {
          saveCloudExamTemplate(config, { id: config.id }, session).catch(() => {});
        }
      }

      const totalQ = Math.min(100, Math.max(1, Math.round(customMeta?.totalQuestions || 20)));
      const choicesCount: 4 | 5 = customMeta?.choicesCount === 5 ? 5 : 4;
      const examTitle =
        customMeta?.title?.trim() ||
        (startMode === 'quick_key' ? `ชุดเฉลย OMR ใหม่ (${totalQ} ข้อ)` : `แบบทดสอบใหม่ (${totalQ} ข้อ)`);
      const subjectSource: 'schedule' | 'custom' = customMeta?.subjectSource || 'custom';
      const subjectName = customMeta?.subjectName?.trim() || config.subjectName || 'วิชาทั่วไป';
      const subjectCode = subjectSource === 'schedule' ? customMeta?.subjectCode?.trim() || '' : '';
      const scoreCategory: ExamScoreBand = customMeta?.scoreCategory || 'quiz';
      const scaledMaxScore =
        customMeta?.scaledMaxScore && Number.isFinite(customMeta.scaledMaxScore) && customMeta.scaledMaxScore > 0
          ? Math.min(500, roundScoreTo2Decimals(customMeta.scaledMaxScore))
          : null;
      const effectiveTotalScore = scaledMaxScore ?? totalQ;
      const effectiveRoomId =
        subjectSource === 'schedule'
          ? customMeta?.targetClassroomId || selectedClassroomId || classrooms[0]?.id || ''
          : customMeta?.targetClassroomId || '';
      const effectiveRoom = classrooms.find((c) => c.id === effectiveRoomId);
      const todayDate = new Date().toISOString().slice(0, 10);

      const defaultKeys: Record<number, string> = {};
      const defaultPoints: Record<number, number> = {};
      for (let i = 1; i <= totalQ; i++) {
        defaultKeys[i] = 'A';
        defaultPoints[i] = 1;
      }
      const newId = `omr-exam-${Date.now()}`;

      let linkedAssessmentId: string | null = null;
      if (subjectSource === 'schedule' && effectiveRoomId) {
        linkedAssessmentId = await handleCreateAssessmentFromExam({
          title: examTitle,
          subjectName,
          maxScore: effectiveTotalScore,
          category: scoreCategory,
          classroomId: effectiveRoomId,
          omrExamId: newId,
          assessmentDate: todayDate,
          skipSelectUpdate: true,
          silentToast: true,
        });
      }

      const newConfig: AnswerSheetConfig = {
        ...config,
        id: newId,
        title: examTitle,
        paperDetails: undefined,
        subjectName,
        subjectCode: subjectCode || undefined,
        subjectSource,
        scoreCategory: subjectSource === 'schedule' ? scoreCategory : undefined,
        scaledMaxScore,
        examDate: todayDate,
        roomName: effectiveRoom?.name || '',
        isUniversalRoom: !effectiveRoom,
        instructions: 'ใช้ดินสอดำ 2B ฝนในวงกลมตัวเลือกที่ถูกต้องที่สุดเพียงข้อเดียว',
        postSubmitMessage: '',
        themeColor: 'slate',
        totalQuestions: totalQ,
        choicesCount,
        choiceLabelType: 'THAI',
        layout: totalQ <= 40 ? 'eco_half' : 'single_full',
        examSet: '01',
        examSets: { '01': defaultKeys },
        answerKeys: defaultKeys,
        pointsPerQuestion: defaultPoints,
        bonusQuestions: {},
        multiAnswerKeys: {},
        classroomId: effectiveRoomId || null,
        assessmentId: linkedAssessmentId,
        questions: [],
        totalScore: effectiveTotalScore,
      };

      await saveCloudExamTemplate(
        newConfig,
        {
          id: newId,
          title: examTitle,
          subjectName,
          subjectCode: subjectCode || undefined,
          subjectSource,
          scoreCategory: subjectSource === 'schedule' ? scoreCategory : undefined,
          scaledMaxScore,
          assessmentId: linkedAssessmentId,
          classroomId: newConfig.classroomId,
          roomName: newConfig.roomName,
          schoolName: newConfig.schoolName || session?.workspace?.name,
          teacherId: session?.profile?.id,
          teacherName: session?.profile?.displayName,
          workspaceId: session?.workspace?.id,
        },
        session,
      );
      const updatedBank = getExamBankTemplates(session?.workspace?.id);
      bankTemplatesRef.current = updatedBank;
      setBankTemplates(updatedBank);

      setSessionResults([]);
      setSelectedClassroomId(effectiveRoomId);
      setSelectedAssessmentId(linkedAssessmentId);
      setConfig(newConfig);

      setStudioInitialMode(startMode);
      setIsCreateExamOpen(false);
      setOmrTab('studio');
      setToastMessage(
        linkedAssessmentId
          ? `สร้าง "${examTitle}" และเพิ่มช่องคะแนนในวิชา${subjectName} (เต็ม ${effectiveTotalScore}) แล้ว!`
          : `สร้าง "${examTitle}" (ข้อสอบอิสระ เต็ม ${effectiveTotalScore}) และบันทึกลงคลังแล้ว!`,
      );
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      setIsCreatingExam(false);
    }
  };

  // Automatically re-grade in-session results whenever scaledMaxScore, answer keys, points, or bonus flags change
  const scoringFingerprint = useMemo(
    () =>
      JSON.stringify({
        totalQuestions: config.totalQuestions,
        choicesCount: config.choicesCount,
        scaledMaxScore: config.scaledMaxScore ?? null,
        examSet: config.examSet,
        examSets: config.examSets,
        answerKeys: config.answerKeys,
        pointsPerQuestion: config.pointsPerQuestion,
        bonusQuestions: config.bonusQuestions,
        multiAnswerKeys: config.multiAnswerKeys,
      }),
    [
      config.totalQuestions,
      config.choicesCount,
      config.scaledMaxScore,
      config.examSet,
      config.examSets,
      config.answerKeys,
      config.pointsPerQuestion,
      config.bonusQuestions,
      config.multiAnswerKeys,
    ],
  );
  const prevScoringStateRef = useRef<{ examId: string; fp: string }>({
    examId: config.id,
    fp: scoringFingerprint,
  });
  useEffect(() => {
    if (prevScoringStateRef.current.examId !== config.id) {
      prevScoringStateRef.current = { examId: config.id, fp: scoringFingerprint };
      return;
    }
    if (prevScoringStateRef.current.fp === scoringFingerprint) return;
    prevScoringStateRef.current = { examId: config.id, fp: scoringFingerprint };

    setSessionResults((prev) => {
      if (prev.length === 0) return prev;
      return regradeScannedResults(prev, config);
    });
  }, [config, scoringFingerprint]);

  const readiness = getExamReadiness(config);
  const realResults = sessionResults.filter((result) => !result.isSimulation);
  const confirmedResults = realResults.filter((result) => result.status === 'confirmed');
  const syncedResultsCount = realResults.filter((result) => result.isSavedToGradebook).length;
  const averagePercent = useMemo(() => {
    if (confirmedResults.length === 0 || config.totalScore <= 0) return 0;
    const avgScore =
      confirmedResults.reduce((sum, r) => sum + r.totalScore, 0) / confirmedResults.length;
    return Math.round((avgScore / config.totalScore) * 100);
  }, [confirmedResults, config.totalScore]);
  const passRatePercent = useMemo(() => {
    if (confirmedResults.length === 0 || config.totalScore <= 0) return 0;
    const threshold = config.totalScore * 0.5;
    const passed = confirmedResults.filter((r) => r.totalScore >= threshold).length;
    return Math.round((passed / confirmedResults.length) * 100);
  }, [confirmedResults, config.totalScore]);

  const hasActiveExam = config.id !== 'omr-exam-empty';

  const refreshOnlineExamHistory = useCallback(async () => {
    setIsLoadingOnlineHistory(true);
    try {
      const list = await fetchRecentOnlineExamSessions({
        workspaceId: session?.workspace?.id || '',
        isDemo: Boolean(session && isDemoSession(session)),
        limit: 30,
      });
      setRecentOnlineSessions(list);
    } finally {
      setIsLoadingOnlineHistory(false);
    }
  }, [session]);

  useEffect(() => {
    if (currentTab === 'hub' && hasActiveExam) {
      void refreshOnlineExamHistory();
    }
  }, [currentTab, hasActiveExam, refreshOnlineExamHistory]);
  const pendingReviewCount = realResults.filter(
    (result) => result.status === 'pending_review' || result.status === 'flagged',
  ).length;
  const hasUnsentScores = confirmedResults.some((result) => result.studentId && !result.isSavedToGradebook);
  const paperQuestions = useMemo(() => buildDefaultQuestionsFromOmrConfig(config), [config]);
  const hasAuthoredPrompts = hasAuthoredExamQuestions(config.questions);
  const readinessQuestionCount = Array.isArray(config.questions) && config.questions.length > 0
    ? config.questions.length
    : config.totalQuestions;
  const isRunStage = currentTab === 'designer' || currentTab === 'scanner' || currentTab === 'live';
  const strictness: ShortAnswerStrictness = config.shortAnswerStrictness || 'normal';
  const isCurrentExamInBank = useMemo(
    () => bankTemplates.some((tpl) => tpl.id === config.id),
    [bankTemplates, config.id],
  );
  const examBankWithRooms = useMemo(() => {
    return bankTemplates.map((template) => {
      const roomId = resolveClassroomIdForExam(template, classrooms);
      const roomName = classrooms.find((room) => room.id === roomId)?.name || template.roomName || '';
      return { template, roomName };
    });
  }, [bankTemplates, classrooms]);

  const bankFilterTags = useMemo(() => {
    const seen = new Set<string>();
    const tags: string[] = [];
    examBankWithRooms.forEach(({ template, roomName }) => {
      const candidates = [template.subjectName?.trim(), roomName ? `ห้อง ${roomName}` : ''];
      candidates.forEach((tag) => {
        if (tag && !seen.has(tag) && tags.length < 5) {
          seen.add(tag);
          tags.push(tag);
        }
      });
    });
    return tags;
  }, [examBankWithRooms]);

  const totalBankQuestions = useMemo(
    () => bankTemplates.reduce((sum, tpl) => sum + (tpl.totalQuestions || 0), 0),
    [bankTemplates],
  );

  const filteredBankTemplates = useMemo(() => {
    const q = bankSearchQuery.trim().toLowerCase();
    return examBankWithRooms.filter(({ template, roomName }) => {
      if (bankFilterTag !== 'all') {
        const matchesRoomTag = roomName && bankFilterTag === `ห้อง ${roomName}`;
        const matchesSubjectTag = (template.subjectName || '').trim() === bankFilterTag;
        if (!matchesRoomTag && !matchesSubjectTag) return false;
      }
      const searchText = `${template.title} ${template.subjectName} ${template.subjectCode ?? ''} ${roomName} ${template.totalQuestions}`;
      return !q || searchText.toLowerCase().includes(q);
    });
  }, [examBankWithRooms, bankFilterTag, bankSearchQuery]);
  const examSetCount = Math.max(1, Object.keys(config.examSets || {}).length);

  const activeRoomSubjects = useMemo(() => {
    const room = classrooms.find((c) => c.id === selectedClassroomId);
    return filterSubjectsForClassroom(scheduleSubjects, room);
  }, [scheduleSubjects, classrooms, selectedClassroomId]);

  const quickCreateTargetClassroomId = newTargetClassroomId || selectedClassroomId || classrooms[0]?.id || '';
  const quickCreateSubjects = useMemo(() => {
    const room = classrooms.find((c) => c.id === quickCreateTargetClassroomId);
    return filterSubjectsForClassroom(scheduleSubjects, room);
  }, [scheduleSubjects, classrooms, quickCreateTargetClassroomId]);

  const handleQuickCreateClassroomChange = (nextRoomId: string) => {
    setNewTargetClassroomId(nextRoomId);
    const nextRoom = classrooms.find((c) => c.id === nextRoomId);
    const nextFiltered = filterSubjectsForClassroom(scheduleSubjects, nextRoom);
    const currentMatched = nextFiltered.all.find(
      (s) => s.key === newSelectedScheduleSubject || s.name === newSelectedScheduleSubject,
    );
    if (!currentMatched && nextFiltered.all[0]) {
      setNewSelectedScheduleSubject(nextFiltered.all[0].key);
    }
  };

  const openStudio = (mode: StudioEditorMode = hasAuthoredPrompts ? 'write' : 'quick_key') => {
    setStudioInitialMode(mode);
    setOmrTab('studio');
  };

  const openExamRun = (mode: 'paper' | 'online') => {
    setExamRunMode(mode);
    setOmrTab('run');
  };

  const openOmrPreview = () => {
    setDesignerSubTab('preview');
    setOmrTab('designer');
  };

  const openOnlineExam = (mode: OnlineExamMode) => {
    setLivePreferredMode(mode);
    setOmrTab('live');
  };

  const printQuestionPaper = (includeAnswerKey: boolean) => {
    if (!openQuestionPaper(config, paperQuestions, includeAnswerKey, session?.workspace?.id)) {
      setToastMessage('กรุณาอนุญาตหน้าต่างป๊อปอัปเพื่อพิมพ์ชุดข้อสอบ');
      setTimeout(() => setToastMessage(null), 3500);
    }
  };

  const nextAction = !hasActiveExam
    ? { label: 'สร้างชุดข้อสอบ', run: () => openCreateExamModal() }
    : needsClassroomSelection
      ? { label: 'เลือกห้องเรียน', run: () => openStudio() }
      : !readiness.ready
        ? { label: 'ตรวจสอบโจทย์ เฉลย และคะแนน', run: () => openStudio() }
        : pendingReviewCount > 0
          ? { label: 'ตรวจทานผลที่ค้าง', run: () => setOmrTab('scanner') }
          : hasUnsentScores
            ? validSelectedAssessmentId
              ? { label: 'จัดการคะแนน ปพ.5', run: () => setOmrTab('analysis') }
              : { label: 'เลือกช่องคะแนน ปพ.5', run: () => setOmrTab('scanner') }
            : { label: 'เลือกวิธีจัดสอบ', run: () => setOmrTab('run') };

  const renderClassroomRequiredGate = (stage: 'studio' | 'run') => {
    const isStudioStage = stage === 'studio';
    return (
      <section className="exam-bento-card border-2 border-amber-300/90 bg-gradient-to-b from-[#fffdf7] to-white p-6 text-center shadow-sm sm:p-8">
        <div className="mx-auto max-w-2xl space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-1 text-xs font-extrabold text-amber-800">
            <AlertCircle size={14} className="shrink-0 text-amber-600" aria-hidden="true" />
            <span>ขั้นตอนบังคับ · กรุณาเลือกชั้นเรียนก่อน</span>
          </div>

          <h2 className="font-display text-lg font-extrabold tracking-tight text-[#1f2924] sm:text-xl">
            {isStudioStage
              ? 'เลือกชั้น / ห้องเรียนเพื่อออกแบบและสร้างข้อสอบ'
              : 'เลือกชั้น / ห้องเรียนเพื่อจัดสอบและตรวจคำตอบ'}
          </h2>

          <div className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-[#e5e8e1] bg-white px-3.5 py-1.5 text-xs font-bold text-[#4c5751]">
            <FolderOpen size={13} className="text-[#c7741a]" aria-hidden="true" />
            <span>{config.title || 'ชุดข้อสอบของคุณครู'}</span>
            <span className="text-[#9aa59e]">·</span>
            <span>วิชา{config.subjectName || 'ทั่วไป'}</span>
            <span className="text-[#9aa59e]">·</span>
            <span>{config.totalQuestions} ข้อ</span>
          </div>

          <p className="mx-auto max-w-xl text-xs font-semibold leading-relaxed text-[#5c6861]">
            {isStudioStage
              ? 'ชุดข้อสอบนี้ยังไม่ได้ผูกกับห้องเรียน กรุณาเลือกชั้นเรียนด้านล่างก่อนเริ่มสร้างหรือปรับข้อสอบ เพื่อให้รายวิชา รหัสวิชา และแบบฟอร์มตรงกับห้องที่สอนจริง'
              : 'ชุดข้อสอบนี้ยังไม่ได้ผูกกับห้องเรียน กรุณาเลือกชั้นเรียนด้านล่างก่อนพิมพ์กระดาษคำตอบ สแกนตรวจ หรือส่งผลคะแนนลงสมุด ปพ.5 รายห้อง'}
          </p>

          <div className="grid grid-cols-2 gap-2.5 pt-2 sm:grid-cols-3 lg:grid-cols-4">
            {classrooms.map((room) => {
              const studentCount = studentCountByClassroom[room.id] || 0;
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => handleSelectClassroom(room.id)}
                  className="group flex flex-col items-center justify-center gap-1 rounded-2xl border-2 border-[#f2dc9b] bg-white px-3 py-3.5 text-center shadow-2xs transition hover:-translate-y-0.5 hover:border-[#2f7d5b] hover:bg-[#eaf5ef]"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#fff5e6] text-[#c7741a] transition group-hover:bg-[#2f7d5b] group-hover:text-white">
                    <GraduationCap size={18} aria-hidden="true" />
                  </span>
                  <span className="text-sm font-extrabold text-[#1f2924]">ห้อง {room.name}</span>
                  <span className="text-[11px] font-semibold text-[#75827a]">
                    {room.grade_level && !room.name.includes(room.grade_level) ? `${room.grade_level} · ` : ''}
                    นักเรียน {studentCount} คน
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    );
  };

  return (
    <main className="app-page exam-workspace-root mx-auto max-w-[1140px] space-y-3.5 pb-24 print:m-0 print:max-w-none print:space-y-0 print:p-0">
      {/* Toast Alert */}
      {toastMessage && (
        <div className="print:hidden omr-no-print fixed top-4 right-4 z-50 flex items-center gap-2 rounded-full bg-[#1f2924] px-4 py-2.5 text-xs font-bold text-white shadow-xl animate-in slide-in-from-top-2">
          <CheckCircle2 size={15} className="text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* SINGLE-ROW FLOATING PILL TOP BAR (Harmonized with "วันนี้ | สถิติห้อง | เมนูทั้งหมด") */}
      <nav
        aria-label="แถบนำทางระบบข้อสอบ"
        className="exam-top-bar print:hidden omr-no-print"
      >
        <div className="exam-pill-nav">
          <button
            type="button"
            aria-current={currentTab === 'bank' ? 'page' : undefined}
            onClick={() => setOmrTab('bank')}
            className={`exam-pill-tab exam-bank-tab ${currentTab === 'bank' ? 'is-active' : ''}`}
          >
            <FolderOpen size={14} aria-hidden="true" />
            <span>คลังข้อสอบ</span>
          </button>
          <button
            type="button"
            aria-current={currentTab === 'hub' ? 'page' : undefined}
            onClick={() => setOmrTab('hub')}
            className={`exam-pill-tab ${currentTab === 'hub' ? 'is-active' : ''}`}
          >
            <Home size={14} aria-hidden="true" />
            <span>ภาพรวม</span>
          </button>
          <button
            type="button"
            aria-current={currentTab === 'studio' ? 'page' : undefined}
            onClick={() => openStudio()}
            className={`exam-pill-tab ${currentTab === 'studio' ? 'is-active' : ''}`}
          >
            <FileEdit size={14} aria-hidden="true" />
            <span>เตรียมข้อสอบ</span>
          </button>
          <button
            type="button"
            aria-current={isRunStage || currentTab === 'run' ? 'page' : undefined}
            onClick={() => setOmrTab('run')}
            className={`exam-pill-tab ${isRunStage || currentTab === 'run' ? 'is-active' : ''}`}
          >
            <Camera size={14} aria-hidden="true" />
            <span>จัดสอบและตรวจ</span>
          </button>
          <button
            type="button"
            aria-current={currentTab === 'analysis' ? 'page' : undefined}
            onClick={() => setOmrTab('analysis')}
            className={`exam-pill-tab ${currentTab === 'analysis' ? 'is-active' : ''}`}
          >
            <BarChart3 size={14} aria-hidden="true" />
            <span>ผลและวิเคราะห์</span>
          </button>
        </div>

        {currentTab !== 'bank' && (
          <div className="flex flex-wrap items-center gap-2">
            {classrooms.length > 0 ? (
              <label
                title={
                  needsClassroomSelection
                    ? 'ยังไม่ได้เลือกชั้นเรียนสำหรับชุดข้อสอบนี้ กรุณาเลือกชั้นก่อนสร้างข้อสอบและตรวจคำตอบ'
                    : 'ชั้นเรียนของชุดข้อสอบนี้ (คลิกเพื่อเปลี่ยนได้)'
                }
                className={
                  needsClassroomSelection
                    ? 'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-amber-400 bg-amber-50 px-4 text-[13px] font-extrabold text-amber-900 shadow-sm ring-2 ring-amber-200/70 transition hover:bg-amber-100'
                    : 'inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#f2dc9b] bg-[#fffaf0] px-3 text-xs font-extrabold text-[#7d5207] shadow-2xs transition hover:border-[#e6c465]'
                }
              >
                {needsClassroomSelection ? (
                  <AlertCircle size={15} className="shrink-0 text-amber-600" aria-hidden="true" />
                ) : (
                  <GraduationCap size={14} aria-hidden="true" />
                )}
                <select
                  aria-label="เลือกห้องเรียนของชุดข้อสอบ"
                  value={selectedClassroomId}
                  onChange={(e) => handleSelectClassroom(e.target.value)}
                  className={`cursor-pointer bg-transparent font-extrabold outline-none ${
                    needsClassroomSelection ? 'text-amber-950' : 'text-[#1f2924]'
                  }`}
                >
                  {needsClassroomSelection ? (
                    <option value="">เลือกชั้นเรียนของชุดนี้...</option>
                  ) : null}
                  {classrooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {needsClassroomSelection ? `ห้อง ${room.name}` : room.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <button
              type="button"
              onClick={() => setIsSettingsDrawerOpen(true)}
              title="ตั้งค่าชุดข้อสอบทั้งฉบับ"
              aria-label="ตั้งค่าชุดข้อสอบ"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#e5e8e1] bg-white px-3 text-xs font-bold text-[#4c5751] shadow-2xs transition hover:bg-[#f5f7f3]"
            >
              <Settings2 size={14} aria-hidden="true" />
              <span className="hidden sm:inline">ตั้งค่า</span>
            </button>
          </div>
        )}
      </nav>

      {currentTab === 'bank' && (
        <div className="exam-bank-workspace" aria-labelledby="exam-bank-title">
          {/* 1. Hero Bento Teacher Desk Card */}
          <section className="exam-bank-hero-card">
            <div className="min-w-0 space-y-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d6e7db] bg-[#eef7f1] px-3 py-1 text-[11px] font-extrabold text-[#1c573d]">
                  <FolderOpen size={12} aria-hidden="true" />
                  <span>คลังข้อสอบ OMR</span>
                </span>
                <button
                  type="button"
                  onClick={() => void refreshCloudExams()}
                  disabled={isSyncingCloud}
                  title="รีเฟรชข้อมูลชุดข้อสอบจากคลาวด์"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#e5dfd2] bg-white/85 px-3 py-1 text-[11px] font-bold text-[#53665b] transition hover:border-[#bfe0cd] hover:bg-white disabled:opacity-60"
                >
                  <Cloud size={12} className="text-[#2f7d5b]" aria-hidden="true" />
                  <RefreshCw size={11} className={isSyncingCloud ? 'exam-bank-syncing text-[#2f7d5b]' : 'hidden'} aria-hidden="true" />
                  <span>{isSyncingCloud ? 'กำลังซิงก์คลาวด์…' : isCloudSynced ? 'ซิงก์คลาวด์แล้ว' : 'ซิงก์คลาวด์'}</span>
                </button>
              </div>

              <div>
                <h1 id="exam-bank-title" className="exam-bank-heading font-display">
                  คลังข้อสอบของคุณครู
                </h1>
                <p className="mt-1 max-w-xl text-sm font-medium leading-relaxed text-[#4f6458]">
                  จัดเก็บชุดข้อสอบ พิมพ์กระดาษคำตอบ และสแกนตรวจด้วยกล้องได้ครบในโต๊ะเดียว
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => openCreateExamModal()}
                  className="exam-bank-cta-primary"
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>สร้างชุดข้อสอบใหม่</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsQuickBlankPrintOpen(true)}
                  className="exam-bank-cta-secondary"
                >
                  <Printer size={15} aria-hidden="true" />
                  <span>พิมพ์กระดาษคำตอบด่วน</span>
                </button>

                {hasActiveExam && !isCurrentExamInBank ? (
                  <button
                    type="button"
                    disabled={isSavingToBank}
                    onClick={() => void handleSaveCurrentExamToBank()}
                    className="exam-bank-cta-secondary"
                  >
                    <Save size={15} aria-hidden="true" />
                    <span>{isSavingToBank ? 'กำลังบันทึก…' : 'บันทึกชุดปัจจุบัน'}</span>
                  </button>
                ) : hasActiveExam ? (
                  <button
                    type="button"
                    onClick={() => setOmrTab('hub')}
                    className="exam-bank-cta-secondary"
                  >
                    <FileEdit size={15} aria-hidden="true" />
                    <span>เปิดชุดที่ใช้อยู่</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {/* Compact Desk Counter Pills */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="exam-bank-stat-pill">
                  <FileText size={13} className="text-[#2f7d5b]" aria-hidden="true" />
                  <strong className="tabular-nums text-[#1f2924]">{bankTemplates.length}</strong> ชุดในคลัง
                </span>
                <span className="exam-bank-stat-pill">
                  <CheckCircle2 size={13} className="text-[#c7741a]" aria-hidden="true" />
                  <strong className="tabular-nums text-[#1f2924]">{totalBankQuestions}</strong> ข้อรวมทั้งหมด
                </span>
                <span className="exam-bank-stat-pill">
                  <GraduationCap size={13} className="text-[#2563eb]" aria-hidden="true" />
                  <strong className="tabular-nums text-[#1f2924]">{classrooms.length}</strong> ห้องเรียน
                </span>
              </div>
            </div>

            <div className="exam-bank-art">
              <CuteInteractiveExamDesk />
            </div>
          </section>

          {/* 2. Quick-Start Bento Recipe Cards (1-Click Preset Templates) */}
          <div className="exam-bank-recipes" aria-label="ทางลัดเริ่มสร้างชุดข้อสอบ">
            <button
              type="button"
              onClick={() => openCreateExamModal({ questionsCount: 20, scoreCategory: 'quiz' })}
              className="exam-bank-recipe is-honey"
            >
              <span className="exam-recipe-icon">
                <Zap size={17} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block text-[13.5px] font-extrabold text-[#1f2924]">
                  ตั้งเฉลยด่วน 20 ข้อ
                </span>
                <span className="mt-0.5 block text-xs font-medium text-[#5c6b62]">
                  มีไฟล์โจทย์แล้ว ตั้งเฉลยไวใน 30 วิ
                </span>
              </span>
              <ChevronRight size={16} className="exam-recipe-arrow" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => openCreateExamModal({ questionsCount: 30, scoreCategory: 'midterm' })}
              className="exam-bank-recipe is-mint"
            >
              <span className="exam-recipe-icon">
                <GraduationCap size={17} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block text-[13.5px] font-extrabold text-[#1f2924]">
                  สอบกลางภาค 30 ข้อ
                </span>
                <span className="mt-0.5 block text-xs font-medium text-[#5c6b62]">
                  ผูกห้องเรียนและเชื่อมช่องคะแนน ปพ.5
                </span>
              </span>
              <ChevronRight size={16} className="exam-recipe-arrow" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => openCreateExamModal({ questionsCount: 20, subjectSource: 'custom' })}
              className="exam-bank-recipe is-sky"
            >
              <span className="exam-recipe-icon">
                <Sparkles size={17} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-left">
                <span className="block text-[13.5px] font-extrabold text-[#1f2924]">
                  ข้อสอบอิสระ / AI ช่วยคิด
                </span>
                <span className="mt-0.5 block text-xs font-medium text-[#5c6b62]">
                  สร้างวิชาเองหรือให้ AI ออกโจทย์พร้อมเฉลย
                </span>
              </span>
              <ChevronRight size={16} className="exam-recipe-arrow" aria-hidden="true" />
            </button>
          </div>

          {/* 3. Saved Exam Shelf Bento Card */}
          <section className="exam-bank-shelf exam-bento-card" aria-label="ชุดข้อสอบที่บันทึกไว้">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f0dfc2] bg-[#fff5e6] text-[#9c5a18]">
                  <FolderOpen size={17} aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-extrabold text-[#1f2924]">
                    ชุดข้อสอบที่บันทึกไว้{' '}
                    <span className="ml-1 rounded-full bg-[#eef5ef] px-2 py-0.5 text-xs font-extrabold tabular-nums text-[#1c573d]">
                      {bankTemplates.length}
                    </span>
                  </h2>
                  <p className="text-[11.5px] font-medium text-[#68796f]">
                    คลิกการ์ดชุดข้อสอบเพื่อดูภาพรวม พิมพ์กระดาษ หรือเริ่มตรวจทันที
                  </p>
                </div>
              </div>

              <div className="flex max-w-full flex-wrap items-center gap-1.5">
                {hasActiveExam && !isCurrentExamInBank && (
                  <button
                    type="button"
                    disabled={isSavingToBank}
                    onClick={() => void handleSaveCurrentExamToBank()}
                    className="exam-overview-link"
                  >
                    <Save size={15} aria-hidden="true" />
                    <span>{isSavingToBank ? 'กำลังบันทึก…' : 'บันทึกชุดปัจจุบัน'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void refreshCloudExams()}
                  disabled={isSyncingCloud}
                  className="exam-overview-link"
                >
                  <RefreshCw size={15} className={isSyncingCloud ? 'exam-bank-syncing' : undefined} aria-hidden="true" />
                  <span>{isSyncingCloud ? 'กำลังรีเฟรช…' : 'รีเฟรช'}</span>
                </button>
              </div>
            </div>

            {bankTemplates.length > 0 && (
              <div className="space-y-2.5">
                <label className="exam-bank-search">
                  <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5c7063]" aria-hidden="true" />
                  <input
                    type="search"
                    value={bankSearchQuery}
                    onChange={(event) => setBankSearchQuery(event.target.value)}
                    aria-label="ค้นหาชุดข้อสอบ"
                    placeholder="ค้นหาชื่อชุด วิชา หรือห้องเรียน..."
                  />
                </label>

                {bankFilterTags.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="กรองตามวิชาหรือห้องเรียน">
                    <button
                      type="button"
                      onClick={() => setBankFilterTag('all')}
                      className={`exam-bank-filter-chip ${bankFilterTag === 'all' ? 'is-active' : ''}`}
                    >
                      ทั้งหมด ({bankTemplates.length})
                    </button>
                    {bankFilterTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setBankFilterTag((prev) => (prev === tag ? 'all' : tag))}
                        className={`exam-bank-filter-chip ${bankFilterTag === tag ? 'is-active' : ''}`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {filteredBankTemplates.length === 0 ? (
              <div className="exam-bank-empty" role="status">
                <CuteEmptyExamShelfIllustration />
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-[#1f2924]">
                    {bankTemplates.length > 0
                      ? 'ไม่พบชุดข้อสอบที่ตรงกับตัวกรอง'
                      : isSyncingCloud
                        ? 'กำลังโหลดคลังข้อสอบของคุณครู…'
                        : 'โต๊ะข้อสอบยังว่างอยู่เลย'}
                  </p>
                  <p className="text-xs font-medium text-[#5c6f64]">
                    {bankTemplates.length > 0
                      ? 'ลองเปลี่ยนคำค้นหา หรือกดดูชุดข้อสอบทั้งหมดอีกครั้ง'
                      : 'เริ่มสร้างชุดข้อสอบแรก หรือกดเลือกแม่แบบด่วนด้านบนได้เลย'}
                  </p>
                </div>
                {bankTemplates.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setBankSearchQuery('');
                      setBankFilterTag('all');
                    }}
                    className="exam-bank-cta-secondary mt-1"
                  >
                    แสดงชุดข้อสอบทั้งหมด
                  </button>
                ) : !isSyncingCloud ? (
                  <button
                    type="button"
                    onClick={() => openCreateExamModal()}
                    className="exam-bank-cta-primary mt-1"
                  >
                    <Plus size={16} aria-hidden="true" />
                    <span>สร้างชุดข้อสอบแรก</span>
                  </button>
                ) : null}
              </div>
            ) : (
              <ul role="list" className="exam-bank-grid">
                {filteredBankTemplates.map(({ template: tpl, roomName }) => {
                  const isCurrent = tpl.id === config.id;
                  const tone = getSubjectCardTone(tpl.subjectName);
                  return (
                    <li
                      key={tpl.id}
                      className={`exam-bank-card is-tone-${tone}${isCurrent ? ' is-current' : ''}`}
                    >
                      <span className="exam-bank-card-tab" aria-hidden="true" />
                      <div className="exam-bank-card-body">
                        <button
                          type="button"
                          onClick={() => openExamOverview(tpl)}
                          aria-label={`เปิดชุดข้อสอบ ${tpl.title}`}
                          className="exam-bank-card-open"
                        >
                          <span className="exam-bank-file" aria-hidden="true">
                            <FileText size={18} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="min-w-0 break-words text-sm font-extrabold text-[#1f2924]">
                                {tpl.title}
                              </span>
                              {isCurrent && <span className="exam-bank-current">กำลังใช้</span>}
                            </span>

                            <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[#4c6255]">
                              {roomName ? (
                                <span className="rounded-full bg-[#f3f6f1] px-2 py-0.5 text-[#2d4a3a]">
                                  ห้อง {roomName}
                                </span>
                              ) : classrooms.length > 0 ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                                  ยังไม่เลือกชั้น
                                </span>
                              ) : null}
                              <span className="truncate text-[#54685c]">{tpl.subjectName}</span>
                            </span>

                            <span className="mt-2 flex items-center justify-between gap-2 text-xs font-semibold text-[#5a6d62]">
                              <span>
                                {tpl.totalQuestions} ข้อ · เต็ม {tpl.totalScore} คะแนน
                              </span>
                              <span className="exam-bank-open-label">
                                <span>เปิดชุด</span>
                                <ChevronRight size={15} aria-hidden="true" />
                              </span>
                            </span>
                          </span>
                        </button>

                        <div className="exam-bank-card-actions">
                          <button
                            type="button"
                            onClick={() => void handleDuplicateTemplate(tpl)}
                            title="ทำสำเนาชุดข้อสอบนี้"
                            aria-label={`ทำสำเนา ${tpl.title}`}
                          >
                            <Copy size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteTemplateFromBank(tpl.id, tpl.title)}
                            title="ลบชุดข้อสอบนี้ออกจากคลังถาวร"
                            aria-label={`ลบชุดข้อสอบ ${tpl.title}`}
                            className="exam-bank-delete"
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {currentTab === 'hub' && (
        <div className="exam-overview space-y-4">
          <section className="exam-bento-card exam-overview-hero p-4 sm:p-6" aria-labelledby="exam-overview-title">
            <div className="exam-overview-heading">
              <div className="min-w-0 space-y-2">
                {hasActiveExam && <p className="text-sm font-medium text-[#537060]">ชุดข้อสอบปัจจุบัน</p>}
                <h1 id="exam-overview-title" className="font-display break-words text-2xl font-semibold text-[#1f2924] sm:text-3xl">
                  {hasActiveExam ? config.title || 'ชุดข้อสอบของคุณครู' : 'เริ่มเตรียมข้อสอบ'}
                </h1>
                {hasActiveExam ? (
                  <>
                    <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-[#4c6255]">
                      <span>{config.subjectName || 'รายวิชาทั่วไป'}{config.subjectCode ? ` (${config.subjectCode})` : ''}</span>
                      <span>{activeClassroomName ? `ห้อง ${activeClassroomName}` : needsClassroomSelection ? 'ยังไม่ได้เลือกห้องเรียน' : 'ทุกห้อง'}</span>
                      <span>{paperQuestions.length} ข้อ · เต็ม {readiness.points} คะแนน</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className={readiness.ready ? 'font-semibold text-[#1c573d]' : 'font-semibold text-[#85530d]'}>
                        {readiness.ready
                          ? `พร้อมจัดสอบ · ตรวจความพร้อม ${readiness.keyedCount}/${readinessQuestionCount} ข้อ`
                          : readiness.issues[0]}
                      </span>
                      <span className="text-[#4c6255]">
                        {validSelectedAssessmentId ? 'เชื่อม ปพ.5 แล้ว' : 'ยังไม่ได้เชื่อม ปพ.5'}
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-[#4c6255]">สร้างชุดใหม่ หรือเปิดชุดเดิมจากคลังข้อสอบ</p>
                )}
              </div>
              <CuteExamNotebookIllustration className="exam-overview-illustration" />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button type="button" onClick={nextAction.run} className="exam-overview-button exam-overview-primary">
                {nextAction.label}<ArrowRight size={16} aria-hidden="true" />
              </button>
              {hasActiveExam && !needsClassroomSelection && readiness.ready && (
                <button type="button" onClick={() => openStudio()} className="exam-overview-button">
                  <FileEdit size={16} aria-hidden="true" /> แก้โจทย์และเฉลย
                </button>
              )}
            </div>
            {hasActiveExam && (
              <>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4c6255]">
                  {isCurrentExamInBank ? (
                    <span role="status">{autoSaveStatus === 'saving' ? 'กำลังบันทึกชุดข้อสอบ…' : 'อยู่ในคลังข้อสอบ'}</span>
                  ) : (
                    <button type="button" disabled={isSavingToBank} className="exam-overview-link" onClick={() => void handleSaveCurrentExamToBank()}>
                      <Save size={14} aria-hidden="true" /> {isSavingToBank ? 'กำลังบันทึก…' : 'บันทึกเข้าคลัง'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="exam-overview-link"
                    onClick={() => { setDesignerSubTab('answer_key'); setOmrTab('designer'); }}
                  >
                    รหัสชุด {config.examSet || '01'}{examSetCount > 1 ? ` · ${examSetCount} ชุดกันลอก` : ''}
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                </div>
                <dl className="exam-overview-metrics">
                  <div><dt>ยืนยันผลแล้ว</dt><dd>{confirmedResults.length}</dd></div>
                  <div><dt>รอตรวจทาน</dt><dd className={pendingReviewCount > 0 ? 'text-[#85530d]' : ''}>{pendingReviewCount}</dd></div>
                  <div><dt>ส่งเข้า ปพ.5 แล้ว</dt><dd>{syncedResultsCount}</dd></div>
                </dl>
              </>
            )}
          </section>
          {hasActiveExam && !needsClassroomSelection && (
            <section className="space-y-2" aria-labelledby="exam-overview-methods">
              <h2 id="exam-overview-methods" className="px-1 text-base font-semibold text-[#1f2924]">เอกสารและวิธีจัดสอบ</h2>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <button type="button" onClick={() => openExamRun('paper')} className="exam-overview-method">
                  <span className="exam-overview-method-icon is-paper"><Printer size={18} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1"><span className="block font-semibold">สอบกระดาษ</span><span className="block text-xs text-[#4c6255]">ชุดข้อสอบ A4 · กระดาษคำตอบ OMR</span></span>
                  <ChevronRight size={16} className="shrink-0 text-[#587366]" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => openExamRun('online')} className="exam-overview-method">
                  <span className="exam-overview-method-icon"><MonitorPlay size={18} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1"><span className="block font-semibold">สอบออนไลน์</span><span className="block text-xs text-[#4c6255]">สอบผ่านมือถือ · ควิซสด</span></span>
                  <ChevronRight size={16} className="shrink-0 text-[#587366]" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
          {hasActiveExam && (
            <ExamSessionHistoryPanel
              config={config}
              session={session}
              classrooms={classrooms}
              assessments={assessments}
              selectedAssessmentId={validSelectedAssessmentId}
              onSelectAssessment={handleSelectAssessment}
              onCreateAssessment={handleCreateAssessmentFromExam}
              onBatchSaveScores={handleBatchSaveDirectScores}
              sessions={recentOnlineSessions}
              isLoading={isLoadingOnlineHistory}
              onRefresh={refreshOnlineExamHistory}
              onOpenControlRoom={(item) => {
                rememberActiveExamPin(session?.workspace?.id || '', item.pin_code);
                if (item.classroom_id) setSelectedClassroomId(item.classroom_id);
                setLivePreferredMode(item.mode);
                setExamRunMode('online');
                setOmrTab('live');
              }}
              onSessionDeleted={(deletedIds) => {
                setRecentOnlineSessions((prev) =>
                  prev.filter((item) => !deletedIds.includes(item.id)),
                );
              }}
              onSessionStatusChanged={(sessionId, nextStatus) => {
                setRecentOnlineSessions((prev) =>
                  prev.map((item) =>
                    item.id === sessionId ? { ...item, status: nextStatus } : item,
                  ),
                );
              }}
              defaultScope="this_exam"
              compactEmptyState
              onQuickLaunchOnline={() => openExamRun('online')}
            />
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* STEP 1: PREPARE EXAM & ANSWER KEY (Quick OMR Key + Full Question Editor) */}
      {/* ===================================================================== */}
      {currentTab === 'studio' &&
        (needsClassroomSelection ? (
          renderClassroomRequiredGate('studio')
        ) : (
          <ExamAuthoringStudio
            config={config}
            onChangeConfig={(nextCfg) => setConfig(nextCfg)}
            onPrintOmr={openOmrPreview}
            onLaunchMobileExam={() => openOnlineExam('mobile_exam')}
            onLaunchLiveQuiz={() => openOnlineExam('live_quiz')}
            onProceedToRun={() => setOmrTab('run')}
            onOpenSettings={() => setIsSettingsDrawerOpen(true)}
            initialMode={studioInitialMode}
            session={session}
            availableSubjects={activeRoomSubjects.all}
            activeClassroomName={activeClassroomName}
          />
        ))}

      {currentTab === 'run' && (
        !hasActiveExam ? (
          <section className="exam-bento-card space-y-3 p-4 sm:p-6">
            <h2 className="text-lg font-semibold">เลือกชุดข้อสอบก่อนจัดสอบ</h2>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setOmrTab('bank')} className="exam-overview-button">เปิดคลังข้อสอบ</button>
              <button type="button" onClick={() => openCreateExamModal()} className="exam-overview-button exam-overview-primary">สร้างชุดใหม่</button>
            </div>
          </section>
        ) : needsClassroomSelection ? renderClassroomRequiredGate('run') : (
          <section className="exam-bento-card exam-run-options space-y-4 p-4 sm:p-6" aria-labelledby="exam-run-title">
            <h2 id="exam-run-title" className="text-lg font-semibold">จัดสอบและตรวจ</h2>
            <div className="flex flex-wrap gap-2" role="group" aria-label="วิธีจัดสอบ">
              <button type="button" className="exam-overview-button" aria-pressed={examRunMode === 'paper'} onClick={() => setExamRunMode('paper')}>
                <Printer size={16} aria-hidden="true" /> สอบกระดาษ
              </button>
              <button type="button" className="exam-overview-button" aria-pressed={examRunMode === 'online'} onClick={() => setExamRunMode('online')}>
                <MonitorPlay size={16} aria-hidden="true" /> สอบออนไลน์
              </button>
            </div>
            {examRunMode === 'paper' ? (
              <>
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">พิมพ์เอกสารสอบ</h3>
                  {!hasAuthoredPrompts && <p className="text-sm text-[#4c6255]">เพิ่มโจทย์ก่อนพิมพ์ชุดข้อสอบหรือฉบับเฉลย</p>}
                  <div className="exam-run-row">
                    <div><p className="font-semibold">ชุดข้อสอบ A4</p><p className="text-xs text-[#4c6255]">{config.paperDetails?.columns === 2 ? '2 คอลัมน์' : '1 คอลัมน์'} · แจกนักเรียนอ่านโจทย์</p></div>
                    <button type="button" className="exam-overview-button" onClick={() => hasAuthoredPrompts ? printQuestionPaper(false) : openStudio('write')}>
                      {hasAuthoredPrompts ? 'ดูตัวอย่างก่อนพิมพ์' : 'เพิ่มโจทย์'}
                    </button>
                  </div>
                  <div className="exam-run-row">
                    <div><p className="font-semibold">กระดาษคำตอบ OMR</p><p className="text-xs text-[#4c6255]">สำหรับฝนคำตอบและสแกนตรวจ</p></div>
                    <button type="button" className="exam-overview-button" onClick={openOmrPreview}>พิมพ์กระดาษคำตอบ</button>
                  </div>
                  {hasAuthoredPrompts && (
                    <div className="exam-run-row">
                      <p className="font-semibold">ฉบับเฉลยครู</p>
                      <button type="button" className="exam-overview-button" onClick={() => printQuestionPaper(true)}>ดูฉบับเฉลย</button>
                    </div>
                  )}
                </div>
                <div className="border-t border-[#e0ebe2] pt-3">
                  <button type="button" className="exam-overview-button exam-overview-primary" onClick={() => setOmrTab('scanner')}>
                    <Camera size={16} aria-hidden="true" /> สแกนตรวจหลังสอบ
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <div className="exam-run-row">
                  <div><p className="font-semibold">สอบผ่านมือถือ</p><p className="text-xs text-[#4c6255]">ให้นักเรียนเข้าทำข้อสอบด้วย PIN หรือ QR</p></div>
                  <button type="button" className="exam-overview-button" onClick={() => openOnlineExam('mobile_exam')}>ตั้งค่าสอบมือถือ</button>
                </div>
                <div className="exam-run-row">
                  <div><p className="font-semibold">ควิซสด</p><p className="text-xs text-[#4c6255]">ครูเปิดคำถามทีละข้อในชั้นเรียน</p></div>
                  <button type="button" className="exam-overview-button" onClick={() => openOnlineExam('live_quiz')}>ตั้งค่าควิซสด</button>
                </div>
              </div>
            )}
          </section>
        )
      )}

      {/* ===================================================================== */}
      {/* STEP 2: RUN & GRADE — Unified 3-Mode Bar (Print OMR | Scan | Mobile/Live) */}
      {/* ===================================================================== */}
      {isRunStage ? (
        <div className="space-y-3.5 print:space-y-0">
          <div className="exam-bento-card flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 print:hidden omr-no-print">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-full bg-[#f2f4ef] p-1">
              <button
                type="button"
                onClick={openOmrPreview}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  currentTab === 'designer'
                    ? 'bg-white text-[#1d4ed8] shadow-2xs ring-1 ring-[#cfe4fc]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <Printer size={13} aria-hidden="true" />
                <span>พิมพ์กระดาษคำตอบ OMR</span>
              </button>
              <button
                type="button"
                onClick={() => setOmrTab('scanner')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  currentTab === 'scanner'
                    ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <Camera size={13} aria-hidden="true" />
                <span>สแกนตรวจด้วยกล้อง</span>
              </button>
              <button
                type="button"
                onClick={() => setOmrTab('live')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  currentTab === 'live'
                    ? 'bg-white text-[#6d28d9] shadow-2xs ring-1 ring-[#dfd3fb]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <MonitorPlay size={13} aria-hidden="true" />
                <span>สอบออนไลน์ &amp; ควิซสด</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {currentTab === 'scanner' ? (
                <button
                  type="button"
                  onClick={handleOpenMobileHandoff}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#dfd3fb] bg-[#f5f0ff] px-3 text-xs font-extrabold text-[#6d28d9] transition hover:bg-[#ebe1ff]"
                >
                  <Smartphone size={13} aria-hidden="true" />
                  <span>ส่งไปสแกนบนมือถือ (QR)</span>
                </button>
              ) : null}
              <a
                href={withDemoContext('/app/dashboard?view=scores', window.location.search)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#4c5751] hover:bg-[#f5f7f3]"
              >
                <GraduationCap size={13} aria-hidden="true" />
                <span>สมุดคะแนน</span>
              </a>
            </div>
          </div>

          {needsClassroomSelection ? (
            renderClassroomRequiredGate('run')
          ) : (
            <>
              {currentTab === 'live' && (
                <LiveQuizHostPanel
                  embeddedInUnifiedShell
                  config={config}
                  session={session}
                  classrooms={classrooms}
                  activeClassroomId={selectedClassroomId}
                  onSelectClassroom={handleSelectClassroom}
                  studentsInActiveRoom={activeStudents}
                  assessments={assessments}
                  selectedAssessmentId={validSelectedAssessmentId}
                  onSelectAssessment={handleSelectAssessment}
                  onCreateAssessment={handleCreateAssessmentFromExam}
                  onBatchSaveScores={handleBatchSaveDirectScores}
                  preferredMode={livePreferredMode}
                  onGoToStudio={() => {
                    setStudioInitialMode('write');
                    setOmrTab('studio');
                  }}
                />
              )}

              {currentTab === 'scanner' && (
                <OmrScanner
                  embeddedInUnifiedShell
                  settingsRequest={0}
                  config={config}
                  session={session}
                  classrooms={classrooms}
                  activeClassroomId={selectedClassroomId}
                  onSelectClassroom={handleSelectClassroom}
                  studentsInActiveRoom={activeStudents}
                  allWorkspaceStudents={students}
                  onCommitScoreEntry={handleCommitScoreEntry}
                  onEditConfig={() => {
                    setStudioInitialMode('quick_key');
                    setOmrTab('studio');
                  }}
                  workspaceName={config.schoolName || (session?.workspace?.name && session.workspace.name !== 'ป.5' ? session.workspace.name : 'โรงเรียน ClassCare 360')}
                  savedTemplates={bankTemplates}
                  onSelectExamTemplate={handleSelectTemplate}
                  isCloudSynced={isCloudSynced}
                  isSyncingCloud={isSyncingCloud}
                  onRefreshCloud={refreshCloudExams}
                  onOpenMobileHandoffQr={handleOpenMobileHandoff}
                  sessionResults={sessionResults}
                  onResultsChange={setSessionResults}
                  assessments={assessments}
                  selectedAssessmentId={validSelectedAssessmentId}
                  onSelectAssessment={handleSelectAssessment}
                  onCreateAssessment={handleCreateAssessmentFromExam}
                  onBatchSyncToGradebook={handleBatchSyncToGradebook}
                  isBatchSyncing={isBatchSyncing}
                />
              )}

              {currentTab === 'designer' && (
                <AnswerSheetDesigner
                  embeddedInUnifiedShell
                  session={session}
                  onTemplatesChanged={() => void refreshCloudExams()}
                  config={config}
                  onChangeConfig={(newCfg) => setConfig(newCfg)}
                  onStartScanning={() => setOmrTab('scanner')}
                  workspaceName={config.schoolName || (session?.workspace?.name && session.workspace.name !== 'ป.5' ? session.workspace.name : 'โรงเรียน ClassCare 360')}
                  teacherId={session?.profile?.id}
                  teacherName={session?.profile?.displayName}
                  workspaceId={session?.workspace?.id}
                  initialSubTab={designerSubTab}
                  studentsInActiveRoom={activeStudents}
                  activeClassroomName={activeClassroomName}
                  scannedResultsCount={sessionResults.length}
                  onRegradeScanned={handleRegradeAll}
                />
              )}
            </>
          )}
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* STEP 3: RESULTS, GRADEBOOK SYNC & ITEM ANALYSIS (Soft Bento KPI + Charts) */}
      {/* ===================================================================== */}
      {currentTab === 'analysis' && (
        <div className="space-y-3.5">
          {/* Top Bento KPI Summary Row (4 clean non-duplicated KPI cards) */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="exam-bento-card flex items-center justify-between p-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#bfe0cd] bg-[#eaf5ef] text-[#1c573d]">
                    <Users size={14} aria-hidden="true" />
                  </span>
                  <span className="text-xs font-extrabold text-[#5c6861]">ตรวจยืนยันแล้ว</span>
                </div>
                <p className="mt-2 text-2xl font-extrabold tabular-nums text-[#1f2924]">
                  {confirmedResults.length}{' '}
                  <span className="text-xs font-bold text-[#75827a]">
                    / {activeStudents.length || confirmedResults.length} คน
                  </span>
                </p>
              </div>
              {confirmedResults.length > 0 ? <CuteAllGradedIllustration className="h-12 w-14" /> : null}
            </div>

            <div className="exam-bento-card flex flex-col justify-between p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#f5dfc0] bg-[#fff5e6] text-[#c7741a]">
                  <BarChart3 size={14} aria-hidden="true" />
                </span>
                <span className="text-xs font-extrabold text-[#5c6861]">คะแนนเฉลี่ยของชุดนี้</span>
              </div>
              <p className="mt-2 text-2xl font-extrabold tabular-nums text-[#1f2924]">
                {averagePercent}%{' '}
                <span className="text-xs font-bold text-[#75827a]">
                  (เต็ม {config.totalScore} คะแนน)
                </span>
              </p>
            </div>

            <div className="exam-bento-card flex flex-col justify-between p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#cfe4fc] bg-[#eaf4ff] text-[#2563eb]">
                  <CheckCircle2 size={14} aria-hidden="true" />
                </span>
                <span className="text-xs font-extrabold text-[#5c6861]">อัตราผ่าน (≥ 50%)</span>
              </div>
              <p className="mt-2 text-2xl font-extrabold tabular-nums text-[#1d4ed8]">
                {passRatePercent}%{' '}
                <span className="text-xs font-bold text-[#75827a]">ของนักเรียนที่ตรวจ</span>
              </p>
            </div>

            <div className="exam-bento-card flex flex-col justify-between gap-2 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#dfd3fb] bg-[#f3eeff] text-[#7c3aed]">
                    <GraduationCap size={14} aria-hidden="true" />
                  </span>
                  <span className="text-xs font-extrabold text-[#5c6861]">ส่งลง ปพ.๕</span>
                </div>
                <span className="rounded-full bg-[#eaf5ef] px-2 py-0.5 text-[11px] font-extrabold text-[#1c573d]">
                  ส่งแล้ว {syncedResultsCount}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={isBatchSyncing || confirmedResults.length === 0}
                  onClick={() => void handleBatchSyncToGradebook()}
                  className="inline-flex h-8 flex-1 items-center justify-center rounded-full bg-[#2f7d5b] px-3 text-xs font-extrabold text-white transition hover:brightness-105 disabled:opacity-40"
                >
                  {isBatchSyncing ? 'กำลังส่ง...' : 'ส่งคะแนนทั้งหมด'}
                </button>
                {realResults.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleRegradeAll}
                    title="คำนวณคะแนนใหม่ตามเฉลยล่าสุด"
                    className="inline-flex h-8 items-center justify-center rounded-full border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#4c5751] hover:bg-[#f5f7f3]"
                  >
                    <RefreshCw size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <OmrItemAnalysis
            embeddedInUnifiedShell
            config={config}
            results={realResults}
            onGoToScanner={() => setOmrTab('scanner')}
          />

          {session ? (
            <EvidenceVaultSection
              compact
              entityId={selectedAssessmentId || config.id || null}
              moduleKey="omr_score_scan"
              optimizePreset={IMAGE_WEBP_PRESETS.document_scan}
              session={session}
              subtitle="บันทึกภาพกระดาษคำตอบ OMR หรือใบคะแนนที่ตรวจแล้ว (แปลง .webp เก็บลง Google Drive ไว้ยืนยันผลย้อนหลัง)"
              title="คลังหลักฐานกระดาษคำตอบ OMR และใบคะแนน AI"
            />
          ) : null}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SLIDE-OVER DRAWER: ⚙ ตั้งค่าชุดข้อสอบทั้งฉบับ (Replaces right sidebar!) */}
      {/* ===================================================================== */}
      {isSettingsDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ตั้งค่าชุดข้อสอบ"
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px] animate-in fade-in duration-150"
          onClick={() => setIsSettingsDrawerOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#eff1ec] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#eaf5ef] text-[#1c573d]">
                  <Settings2 size={16} aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-[#1f2924]">ตั้งค่าชุดข้อสอบ</h3>
                  <p className="text-[11px] font-medium text-[#75827a]">
                    บันทึกอัตโนมัติทันทีที่แก้ไข
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsDrawerOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-full text-[#75827a] hover:bg-[#f2f4ef]"
                aria-label="ปิดตั้งค่า"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="space-y-3">
                <label className="block">
                  <span className="text-xs font-extrabold text-[#4c5751]">ชื่อแบบทดสอบ</span>
                  <input
                    type="text"
                    value={config.title}
                    onChange={(e) => setConfig({ ...config, title: e.target.value })}
                    className="mt-1 h-10 w-full rounded-2xl border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-sm font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-extrabold text-[#4c5751]">
                    รายวิชา{activeRoomSubjects.gradeLabel ? ` (กรองตามชั้น ${activeRoomSubjects.gradeLabel})` : ''}
                  </span>
                  <div className="mt-1 flex gap-1.5">
                    {activeRoomSubjects.all.length > 0 ? (
                      <select
                        aria-label="เลือกรายวิชาจากตารางสอน"
                        value={
                          config.subjectSource !== 'custom'
                            ? activeRoomSubjects.all.find(
                                (s) =>
                                  s.name === config.subjectName &&
                                  (!config.subjectCode || s.code === config.subjectCode),
                              )?.key || '__custom__'
                            : '__custom__'
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__custom__') {
                            setConfig({ ...config, subjectSource: 'custom', subjectCode: undefined });
                            return;
                          }
                          const matched = activeRoomSubjects.all.find((s) => s.key === val);
                          if (!matched) return;
                          setConfig({
                            ...config,
                            subjectName: matched.name,
                            subjectCode: matched.code || undefined,
                            subjectSource: 'schedule',
                          });
                        }}
                        className="h-10 flex-1 rounded-2xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                      >
                        {activeRoomSubjects.matched.length > 0 ? (
                          <optgroup
                            label={
                              activeRoomSubjects.gradeLabel
                                ? `รายวิชาชั้น ${activeRoomSubjects.gradeLabel}`
                                : 'รายวิชาจากตารางสอน'
                            }
                          >
                            {activeRoomSubjects.matched.map((sub) => (
                              <option key={sub.key} value={sub.key}>
                                {formatSubjectOptionLabel(sub)}
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                        {activeRoomSubjects.general.length > 0 ? (
                          <optgroup label="กิจกรรม / วิชาเพิ่มเติมทั่วไป">
                            {activeRoomSubjects.general.map((sub) => (
                              <option key={sub.key} value={sub.key}>
                                {formatSubjectOptionLabel(sub)}
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                        <option value="__custom__">พิมพ์ชื่อวิชาเอง (ข้อสอบอิสระ)</option>
                      </select>
                    ) : null}
                  </div>
                  <input
                    type="text"
                    value={config.subjectName}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      const matched = activeRoomSubjects.all.find(
                        (s) => s.name.trim().toLowerCase() === nextName.trim().toLowerCase(),
                      );
                      setConfig({
                        ...config,
                        subjectName: nextName,
                        subjectSource: matched ? 'schedule' : 'custom',
                        subjectCode: matched ? matched.code || undefined : undefined,
                      });
                    }}
                    className="mt-1.5 h-10 w-full rounded-2xl border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-sm font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                  />
                </label>

                {/* Scaled Max Score Control + Linked Gradebook Sync */}
                <div className="rounded-2xl border border-[#cfe4fc] bg-[#f4f9ff] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#1e3a8a]">ลดทอน / กำหนดคะแนนเต็ม</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1d4ed8] ring-1 ring-[#cfe4fc]">
                      {config.scaledMaxScore && config.scaledMaxScore > 0
                        ? `ดิบ ${readiness.rawPoints} → เต็ม ${readiness.points}`
                        : `เต็ม ${readiness.points} คะแนน`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({
                          ...config,
                          scaledMaxScore: null,
                          totalScore: readiness.rawPoints,
                        })
                      }
                      className={`h-7 rounded-full px-2.5 text-[11px] font-extrabold transition ${
                        !config.scaledMaxScore || config.scaledMaxScore <= 0
                          ? 'bg-[#2563eb] text-white'
                          : 'bg-white text-[#4c5751] ring-1 ring-[#dbeafe]'
                      }`}
                    >
                      ไม่ลดทอน ({readiness.rawPoints})
                    </button>
                    {[5, 10, 15, 20].map((targetPts) => (
                      <button
                        key={targetPts}
                        type="button"
                        onClick={() =>
                          setConfig({
                            ...config,
                            scaledMaxScore: targetPts,
                            totalScore: targetPts,
                          })
                        }
                        className={`h-7 rounded-full px-2.5 text-[11px] font-extrabold transition ${
                          Number(config.scaledMaxScore || 0) === targetPts
                            ? 'bg-[#2563eb] text-white'
                            : 'bg-white text-[#1d4ed8] ring-1 ring-[#cfe4fc]'
                        }`}
                      >
                        {targetPts} ค.
                      </button>
                    ))}
                    <input
                      aria-label="กำหนดคะแนนเต็มหลังลดทอนในการตั้งค่า"
                      type="number"
                      min={0.05}
                      max={500}
                      step="any"
                      placeholder="กำหนดเอง"
                      value={
                        settingsScaledDraft ??
                        (config.scaledMaxScore && config.scaledMaxScore > 0
                          ? String(config.scaledMaxScore)
                          : '')
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        setSettingsScaledDraft(raw);
                        const trimmed = raw.trim();
                        if (!trimmed) {
                          setConfig({
                            ...config,
                            scaledMaxScore: null,
                            totalScore: readiness.rawPoints,
                          });
                          return;
                        }
                        const num = Number(trimmed);
                        if (Number.isFinite(num) && num >= 0.05) {
                          const safe = Math.min(500, roundScoreTo2Decimals(num));
                          setConfig({
                            ...config,
                            scaledMaxScore: safe,
                            totalScore: safe,
                          });
                        }
                      }}
                      onBlur={() => setSettingsScaledDraft(null)}
                      className="h-7 w-20 rounded-full border border-[#cfe4fc] bg-white px-2 text-center text-[11px] font-extrabold text-[#1e3a8a] outline-none"
                    />
                  </div>
                  {validSelectedAssessmentId ? (
                    <div className="flex items-center justify-between gap-2 border-t border-[#dbeafe] pt-2">
                      <span className="text-[11px] font-semibold text-[#1e40af] truncate">
                        เชื่อม: {assessments.find((a) => a.id === validSelectedAssessmentId)?.title || 'ช่องคะแนน ปพ.5'}
                      </span>
                      <button
                        type="button"
                        disabled={isSyncingLinkedScore}
                        onClick={() => void handleSyncLinkedAssessmentMaxScore()}
                        className="shrink-0 rounded-full bg-[#2563eb] px-2.5 py-1 text-[11px] font-extrabold text-white hover:brightness-105 disabled:opacity-50"
                      >
                        {isSyncingLinkedScore ? 'กำลังซิงก์...' : `อัปเดตเต็ม ${readiness.points} ใน ปพ.5`}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] font-medium text-[#4c5751]">
                      ข้อสอบอิสระ (ยังไม่เชื่อมช่องคะแนน ปพ.5 — ไปแท็บ 2. จัดสอบ &amp; ตรวจ เพื่อเลือกผูกภายหลังได้)
                    </p>
                  )}
                </div>

                <label className="block">
                  <span className="text-xs font-extrabold text-[#4c5751]">คำชี้แจงก่อนเริ่มทำข้อสอบ</span>
                  <input
                    type="text"
                    value={config.instructions}
                    onChange={(e) => setConfig({ ...config, instructions: e.target.value })}
                    placeholder="เช่น ใช้ดินสอดำ 2B ฝนในวงกลมคำตอบที่ถูกต้องที่สุด"
                    className="mt-1 h-10 w-full rounded-2xl border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-xs font-semibold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-extrabold text-[#4c5751]">ข้อความหลังนักเรียนส่งคำตอบ (สอบมือถือ)</span>
                  <input
                    type="text"
                    value={config.postSubmitMessage || ''}
                    onChange={(e) => setConfig({ ...config, postSubmitMessage: e.target.value })}
                    placeholder="เช่น ส่งคำตอบสำเร็จ ขอบคุณที่ตั้งใจทำข้อสอบ!"
                    className="mt-1 h-10 w-full rounded-2xl border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-xs font-semibold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                  />
                </label>
              </div>

              <div className="border-t border-[#eff1ec] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#1f2924]">จำนวนข้อสอบทั้งชุด</p>
                  <span className="rounded-full bg-[#eaf5ef] px-2.5 py-0.5 text-[11px] font-extrabold text-[#1c573d]">
                    {config.totalQuestions} ข้อ
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {[10, 15, 20, 30, 40, 50, 60, 100].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => handleSettingsTotalQuestionsChange(cnt)}
                      className={`h-8 rounded-full border text-xs font-extrabold transition ${
                        config.totalQuestions === cnt
                          ? 'border-[#2f7d5b] bg-[#2f7d5b] text-white'
                          : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861] hover:bg-[#eff3ec]'
                      }`}
                    >
                      {cnt} ข้อ
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#eff1ec] pt-4">
                <p className="text-xs font-extrabold text-[#1f2924]">จำนวนตัวเลือกเริ่มต้น</p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {([3, 4, 5] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => handleSettingsChoicesCountChange(cnt)}
                      className={`h-9 rounded-full border text-xs font-extrabold transition ${
                        (config.choicesCount || 4) === cnt
                          ? 'border-[#2f7d5b] bg-[#2f7d5b] text-white'
                          : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861] hover:bg-[#eff3ec]'
                      }`}
                    >
                      {cnt} ตัวเลือก
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-extrabold text-[#1f2924]">ป้ายตัวเลือกทั้งฉบับ</p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { value: 'THAI', label: 'ก ข ค' },
                      { value: 'ABCD', label: 'A B C' },
                      { value: 'NUMERIC', label: '1 2 3' },
                    ] as Array<{ value: ChoiceLabelType; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setConfig({ ...config, choiceLabelType: opt.value })}
                      className={`h-9 rounded-full border text-xs font-extrabold transition ${
                        (config.choiceLabelType || 'THAI') === opt.value
                          ? 'border-[#2f7d5b] bg-[#2f7d5b] text-white'
                          : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861] hover:bg-[#eff3ec]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-extrabold text-[#1f2924]">ความเข้มงวดตรวจข้อตอบสั้น</p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { value: 'lenient', label: 'ผ่อนปรน' },
                      { value: 'normal', label: 'ปกติ' },
                      { value: 'strict', label: 'เข้มงวด' },
                    ] as Array<{ value: ShortAnswerStrictness; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setConfig({ ...config, shortAnswerStrictness: opt.value })}
                      className={`h-9 rounded-full border text-xs font-extrabold transition ${
                        strictness === opt.value
                          ? 'border-[#2f7d5b] bg-[#2f7d5b] text-white'
                          : 'border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861] hover:bg-[#eff3ec]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-[#eff1ec] pt-4">
                <p className="text-xs font-extrabold text-[#1f2924]">ทางลัดเพิ่มเติม</p>
                <button
                  type="button"
                  onClick={() => {
                    setIsSettingsDrawerOpen(false);
                    void handleOpenMobileHandoff();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-2xl border border-[#e5e8e1] bg-[#fafbf9] px-3.5 py-2.5 text-left text-xs font-bold text-[#1f2924] hover:bg-[#eaf5ef]"
                >
                  <Smartphone size={15} className="text-[#7c3aed]" aria-hidden="true" />
                  <span>เปิดสแกนตรวจบนมือถือ (QR Handoff)</span>
                </button>
                <a
                  href={withDemoContext('/app/dashboard?view=scores', window.location.search)}
                  className="flex w-full items-center gap-2.5 rounded-2xl border border-[#e5e8e1] bg-[#fafbf9] px-3.5 py-2.5 text-left text-xs font-bold text-[#1f2924] hover:bg-[#eaf5ef]"
                >
                  <GraduationCap size={15} className="text-[#2f7d5b]" aria-hidden="true" />
                  <span>ไปที่หน้าสมุดคะแนน &amp; ตัดเกรด</span>
                </a>
              </div>
            </div>

            <div className="border-t border-[#eff1ec] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setIsSettingsDrawerOpen(false)}
                className="h-10 w-full rounded-full bg-[#2f7d5b] text-xs font-extrabold text-white transition hover:brightness-105"
              >
                เสร็จสิ้น
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* Create exam dialog */}
      {/* ===================================================================== */}
      {isCreateExamOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-exam-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] animate-in fade-in duration-150"
          onClick={() => setIsCreateExamOpen(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setIsCreateExamOpen(false);
            if (event.key !== 'Tab') return;
            const controls = event.currentTarget.querySelectorAll<HTMLElement>(
              'button:not(:disabled), input:not(:disabled), select:not(:disabled)',
            );
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-[28px] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#eff1ec] px-6 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f5dfc0] bg-[#fff5e6] text-[#c7741a]">
                  <FolderOpen size={17} aria-hidden="true" />
                </span>
                <div>
                  <h2 id="create-exam-title" className="text-base font-semibold text-[#1f2924]">
                    สร้างชุดข้อสอบใหม่
                  </h2>
                </div>
              </div>
              <button
                type="button"
                ref={createExamCloseRef}
                aria-label="ปิดหน้าต่างข้อสอบ"
                onClick={() => setIsCreateExamOpen(false)}
                className="grid h-11 w-11 place-items-center rounded-lg text-[#4c6255] hover:bg-[#f2f4ef]"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              <div className="space-y-3 rounded-2xl border border-[#dce3d7] bg-[#fafbf9] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-full border border-[#e5e8e1] bg-white p-0.5 text-[11px] font-extrabold">
                    <button
                      type="button"
                      onClick={() => {
                        setNewSubjectSource('schedule');
                        const firstSub = quickCreateSubjects.all[0] || scheduleSubjects[0];
                        if (
                          firstSub &&
                          !quickCreateSubjects.all.some(
                            (s) => s.key === newSelectedScheduleSubject || s.name === newSelectedScheduleSubject,
                          )
                        ) {
                          setNewSelectedScheduleSubject(firstSub.key);
                        }
                      }}
                      disabled={scheduleSubjects.length === 0}
                      className={`rounded-full px-2.5 py-1 transition disabled:opacity-40 ${
                        newSubjectSource === 'schedule'
                          ? 'bg-[#2f7d5b] text-white'
                          : 'text-[#5c6861] hover:text-[#1f2924]'
                      }`}
                    >
                      จากตารางสอน (เชื่อม ปพ.5)
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewSubjectSource('custom')}
                      className={`rounded-full px-2.5 py-1 transition ${
                        newSubjectSource === 'custom'
                          ? 'bg-[#1f2924] text-white'
                          : 'text-[#5c6861] hover:text-[#1f2924]'
                      }`}
                    >
                      สร้างวิชาเอง (ไม่เชื่อม)
                    </button>
                  </div>
                </div>

                {newSubjectSource === 'schedule' && scheduleSubjects.length > 0 ? (
                  <>
                    {/* Step 1: Select Classroom/Grade -> Step 2: Filtered Subjects & Codes for that Grade */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-[11px] font-bold text-[#1c573d]">
                          1. เลือกชั้น / ห้องเรียน
                        </span>
                        {classrooms.length > 0 ? (
                          <select
                            aria-label="เลือกชั้นหรือห้องเรียน"
                            value={quickCreateTargetClassroomId}
                            onChange={(e) => handleQuickCreateClassroomChange(e.target.value)}
                            className="mt-1 h-9 w-full rounded-xl border border-[#bfe0cd] bg-white px-3 text-xs font-extrabold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                          >
                            {classrooms.map((room) => (
                              <option key={room.id} value={room.id}>
                                ห้อง {room.name}
                                {room.grade_level && !room.name.includes(room.grade_level)
                                  ? ` (${room.grade_level})`
                                  : ''}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="mt-1 flex h-9 items-center rounded-xl border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#75827a]">
                            ยังไม่มีข้อมูลห้องเรียน
                          </div>
                        )}
                      </label>

                      <label className="block">
                        <span className="text-[11px] font-bold text-[#1c573d]">
                          2. เลือกรหัสวิชา / รายวิชา
                          {quickCreateSubjects.gradeLabel ? ` (ชั้น ${quickCreateSubjects.gradeLabel})` : ''}
                        </span>
                        <select
                          aria-label="เลือกรหัสวิชาหรือรายวิชาในชั้น"
                          value={
                            quickCreateSubjects.all.some((s) => s.key === newSelectedScheduleSubject)
                              ? newSelectedScheduleSubject
                              : quickCreateSubjects.all[0]?.key || ''
                          }
                          onChange={(e) => setNewSelectedScheduleSubject(e.target.value)}
                          className="mt-1 h-9 w-full rounded-xl border border-[#bfe0cd] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                        >
                          {quickCreateSubjects.matched.length > 0 ? (
                            <optgroup
                              label={
                                quickCreateSubjects.gradeLabel
                                  ? `รายวิชาชั้น ${quickCreateSubjects.gradeLabel}`
                                  : 'รายวิชาจากตารางสอน'
                              }
                            >
                              {quickCreateSubjects.matched.map((sub) => (
                                <option key={sub.key} value={sub.key}>
                                  {formatSubjectOptionLabel(sub)}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                          {quickCreateSubjects.general.length > 0 ? (
                            <optgroup label="กิจกรรม / วิชาเพิ่มเติมทั่วไป">
                              {quickCreateSubjects.general.map((sub) => (
                                <option key={sub.key} value={sub.key}>
                                  {formatSubjectOptionLabel(sub)}
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-[11px] font-bold text-[#5c6861]">ชื่อชุดข้อสอบ</span>
                        <input
                          type="text"
                          value={newExamTitle}
                          onChange={(e) => setNewExamTitle(e.target.value)}
                          placeholder="เช่น หน่วยที่ 1 เศษส่วน / กลางภาค"
                          className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                        />
                      </label>

                      <div className="flex flex-col justify-end">
                        <span className="text-[11px] font-bold text-[#1c573d]">เชื่อมเข้าตารางคะแนน ปพ.5</span>
                        <div className="mt-1 flex h-9 items-center gap-1.5 rounded-xl border border-[#bfe0cd] bg-[#f4faf6] px-2.5 text-[11px]">
                          {(
                            [
                              { value: 'quiz', label: 'ระหว่างเรียน' },
                              { value: 'midterm', label: 'กลางภาค' },
                              { value: 'final', label: 'ปลายภาค' },
                            ] as Array<{ value: ExamScoreBand; label: string }>
                          ).map((cat) => (
                            <button
                              key={cat.value}
                              type="button"
                              onClick={() => setNewScoreCategory(cat.value)}
                              className={`flex-1 rounded-full py-1 text-center font-extrabold transition ${
                                newScoreCategory === cat.value
                                  ? 'bg-[#2f7d5b] text-white'
                                  : 'bg-white text-[#4c5751] ring-1 ring-[#dce3d7]'
                              }`}
                            >
                              {cat.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-[11px] font-bold text-[#5c6861]">ชื่อชุดข้อสอบ</span>
                        <input
                          type="text"
                          value={newExamTitle}
                          onChange={(e) => setNewExamTitle(e.target.value)}
                          placeholder="เช่น สอบแข่งขัน / ติว O-NET"
                          className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                        />
                      </label>

                      <label className="block">
                        <span className="text-[11px] font-bold text-[#5c6861]">ระบุชื่อวิชา (ข้อสอบอิสระ)</span>
                        <input
                          type="text"
                          value={newExamSubject}
                          onChange={(e) => setNewExamSubject(e.target.value)}
                          placeholder="เช่น ติว O-NET, สอบแข่งขัน"
                          className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                        />
                      </label>
                    </div>

                    {classrooms.length > 0 ? (
                      <label className="block">
                        <span className="text-[11px] font-bold text-[#5c6861]">
                          ชั้น / ห้องเรียนเป้าหมาย (ไม่เชื่อม ปพ.5)
                        </span>
                        <select
                          aria-label="ชั้นหรือห้องเรียนเป้าหมายสำหรับข้อสอบอิสระ"
                          value={newCustomClassroomId}
                          onChange={(e) => setNewCustomClassroomId(e.target.value)}
                          className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                        >
                          <option value="">ยังไม่ระบุชั้น (ไปเลือกก่อนสร้างข้อสอบและตรวจคำตอบ)</option>
                          {classrooms.map((room) => (
                            <option key={room.id} value={room.id}>
                              ห้อง {room.name}
                              {room.grade_level && !room.name.includes(room.grade_level)
                                ? ` (${room.grade_level})`
                                : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}

                    <p className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600">
                      วิชาที่สร้างเองเป็นข้อสอบอิสระ — จะไม่สร้างช่องคะแนนลงในตาราง ปพ.5
                    </p>
                  </>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-[#5c6861]">จำนวนข้อ:</span>
                    {[10, 20, 30, 40, 50].map((qCount) => (
                      <button
                        key={qCount}
                        type="button"
                        onClick={() => setNewExamQuestionsCount(qCount)}
                        className={`h-7 rounded-full px-2.5 text-[11px] font-extrabold transition ${
                          newExamQuestionsCount === qCount
                            ? 'bg-[#2f7d5b] text-white'
                            : 'border border-[#e5e8e1] bg-white text-[#5c6861] hover:bg-[#eaf5ef]'
                        }`}
                      >
                        {qCount}
                      </button>
                    ))}
                    <input
                      aria-label="จำนวนข้อสอบกำหนดเอง"
                      type="number"
                      min={1}
                      max={100}
                      value={newExamCountDraft ?? String(newExamQuestionsCount)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewExamCountDraft(raw);
                        if (!raw.trim()) return;
                        const num = Number(raw);
                        if (Number.isFinite(num) && num >= 1) {
                          setNewExamQuestionsCount(Math.min(100, Math.round(num)));
                        }
                      }}
                      onBlur={() => setNewExamCountDraft(null)}
                      className="h-7 w-14 rounded-xl border border-[#dce3d7] bg-white px-2 text-center text-xs font-extrabold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    {([4, 5] as const).map((choiceCnt) => (
                      <button
                        key={choiceCnt}
                        type="button"
                        onClick={() => setNewExamChoicesCount(choiceCnt)}
                        className={`h-7 rounded-full px-2.5 text-[11px] font-extrabold transition ${
                          newExamChoicesCount === choiceCnt
                            ? 'bg-[#1f2924] text-white'
                            : 'border border-[#e5e8e1] bg-white text-[#5c6861] hover:bg-slate-100'
                        }`}
                      >
                        {choiceCnt} ตัวเลือก
                      </button>
                    ))}
                  </div>
                </div>

                {/* Score Scaling Selector (e.g., 30 questions -> 5 points) */}
                <div className="space-y-1.5 rounded-xl border border-[#cfe4fc] bg-[#f4f9ff] px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <span className="font-extrabold text-[#1e3a8a]">คะแนนเต็ม / ลดทอนคะแนน:</span>
                    <span className="font-bold text-[#1d4ed8]">
                      {newScaledMaxScore && newScaledMaxScore > 0
                        ? `${newExamQuestionsCount} ข้อ → ลดทอนเต็ม ${newScaledMaxScore} ค. (ข้อละ ${(newScaledMaxScore / Math.max(1, newExamQuestionsCount)).toFixed(2)})`
                        : `${newExamQuestionsCount} ข้อ · ข้อละ 1 คะแนน`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNewScaledMaxScore(null)}
                      className={`h-7 rounded-full px-2.5 text-[11px] font-extrabold transition ${
                        !newScaledMaxScore
                          ? 'bg-[#2563eb] text-white'
                          : 'bg-white text-[#4c5751] ring-1 ring-[#dbeafe]'
                      }`}
                    >
                      เต็มตามข้อ ({newExamQuestionsCount})
                    </button>
                    {[5, 10, 15, 20].map((targetPts) => (
                      <button
                        key={targetPts}
                        type="button"
                        onClick={() => setNewScaledMaxScore(targetPts)}
                        className={`h-7 rounded-full px-2.5 text-[11px] font-extrabold transition ${
                          newScaledMaxScore === targetPts
                            ? 'bg-[#2563eb] text-white'
                            : 'bg-white text-[#1d4ed8] ring-1 ring-[#cfe4fc]'
                        }`}
                      >
                        ลดเหลือ {targetPts} ค.
                      </button>
                    ))}
                    <input
                      aria-label="กำหนดคะแนนเต็มที่ต้องการ"
                      type="number"
                      min={0.05}
                      max={500}
                      step="any"
                      placeholder="กำหนดเอง"
                      value={newScaledDraft ?? (newScaledMaxScore ? String(newScaledMaxScore) : '')}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewScaledDraft(raw);
                        const trimmed = raw.trim();
                        if (!trimmed) {
                          setNewScaledMaxScore(null);
                          return;
                        }
                        const num = Number(trimmed);
                        if (Number.isFinite(num) && num >= 0.05) {
                          setNewScaledMaxScore(Math.min(500, roundScoreTo2Decimals(num)));
                        }
                      }}
                      onBlur={() => setNewScaledDraft(null)}
                      className="h-7 w-20 rounded-xl border border-[#cfe4fc] bg-white px-2 text-center text-[11px] font-extrabold text-[#1e3a8a] outline-none focus:border-[#2563eb]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isCreatingExam}
                    onClick={() => {
                      const chosenSub =
                        quickCreateSubjects.all.find(
                          (s) => s.key === newSelectedScheduleSubject || s.name === newSelectedScheduleSubject,
                        ) || quickCreateSubjects.all[0];
                      void handleCreateNewExam('quick_key', {
                        title: newExamTitle,
                        subjectSource: newSubjectSource,
                        subjectName:
                          newSubjectSource === 'schedule' ? chosenSub?.name || newExamSubject : newExamSubject,
                        subjectCode: newSubjectSource === 'schedule' ? chosenSub?.code : undefined,
                        scoreCategory: newScoreCategory,
                        targetClassroomId:
                          newSubjectSource === 'schedule'
                            ? quickCreateTargetClassroomId
                            : newCustomClassroomId,
                        scaledMaxScore: newScaledMaxScore,
                        totalQuestions: newExamQuestionsCount,
                        choicesCount: newExamChoicesCount,
                      });
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[#f5dfc0] bg-[#fff5e6] py-2.5 text-xs font-extrabold text-[#946208] transition hover:bg-[#ffecd1] disabled:opacity-50"
                  >
                    <Zap size={14} aria-hidden="true" />
                    <span>{isCreatingExam ? 'กำลังสร้าง...' : 'สร้าง & ตั้งเฉลยด่วน OMR'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isCreatingExam}
                    onClick={() => {
                      const chosenSub =
                        quickCreateSubjects.all.find(
                          (s) => s.key === newSelectedScheduleSubject || s.name === newSelectedScheduleSubject,
                        ) || quickCreateSubjects.all[0];
                      void handleCreateNewExam('write', {
                        title: newExamTitle,
                        subjectSource: newSubjectSource,
                        subjectName:
                          newSubjectSource === 'schedule' ? chosenSub?.name || newExamSubject : newExamSubject,
                        subjectCode: newSubjectSource === 'schedule' ? chosenSub?.code : undefined,
                        scoreCategory: newScoreCategory,
                        targetClassroomId:
                          newSubjectSource === 'schedule'
                            ? quickCreateTargetClassroomId
                            : newCustomClassroomId,
                        scaledMaxScore: newScaledMaxScore,
                        totalQuestions: newExamQuestionsCount,
                        choicesCount: newExamChoicesCount,
                      });
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[#2f7d5b] py-2.5 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105 disabled:opacity-50"
                  >
                    <FileEdit size={14} aria-hidden="true" />
                    <span>{isCreatingExam ? 'กำลังสร้าง...' : 'สร้าง & พิมพ์โจทย์ / AI'}</span>
                  </button>
                </div>
              </div>

            </div>
          </div>
        </div>
      ) : null}

      {/* Modal: Mobile Scanner Handoff QR Code */}
      {showMobileHandoffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="flex max-h-[90vh] w-full max-w-md flex-col rounded-3xl bg-white shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-2xs">
                  <QrCode size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    เปิดตรวจบนมือถือ (QR Handoff)
                  </h3>
                  <p className="text-xs font-medium text-slate-500">
                    ยิง QR เพื่อเปิดชุดข้อสอบนี้บนมือถือได้ทันที
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMobileHandoffModal(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 text-center space-y-4">
              <div className="rounded-2xl bg-indigo-50/60 border border-indigo-100 p-3">
                <p className="text-xs font-black text-indigo-950">
                  {config.title}
                </p>
                <p className="text-[11px] font-bold text-indigo-700 mt-0.5">
                  วิชา: {config.subjectName} • จำนวน {config.totalQuestions} ข้อ • ชุดที่ {config.examSet || '01'}
                </p>
              </div>

              <div className="flex justify-center p-3 rounded-2xl border-2 border-dashed border-indigo-200 bg-slate-50">
                {mobileHandoffQrUrl ? (
                  <img
                    src={mobileHandoffQrUrl}
                    alt="Mobile Scanner QR"
                    className="h-56 w-56 rounded-xl object-contain shadow-2xs"
                  />
                ) : (
                  <div className="flex h-56 w-56 items-center justify-center">
                    <RefreshCw className="animate-spin text-indigo-600" size={32} />
                  </div>
                )}
              </div>

              <div className="text-left bg-slate-50 rounded-2xl p-3 border border-slate-100 space-y-1.5">
                <p className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-cyan-600 text-[10px] text-white">1</span>
                  เปิดกล้องโทรศัพท์มือถือ ส่องที่ QR Code ด้านบน
                </p>
                <p className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-cyan-600 text-[10px] text-white">2</span>
                  กดเปิดลิงก์ ระบบจะพาเข้าสู่หน้าตรวจ OMR พร้อมเฉลยชุดนี้ทันที
                </p>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5A6F64]">
                  <Cloud size={12} className="text-[#2F7D5B] shrink-0" aria-hidden="true" />
                  ข้อมูลชุดข้อสอบถูกซิงค์กับระบบคลาวด์แล้ว สามารถเปิดบนอุปกรณ์ใดก็ได้
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const targetUrl = `${window.location.origin}/app/dashboard?view=omr-scanner&examId=${encodeURIComponent(config.id)}&omrTab=scanner`;
                    navigator.clipboard.writeText(targetUrl);
                    setHasCopiedMobileLink(true);
                    setTimeout(() => setHasCopiedMobileLink(false), 2500);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-black text-slate-700 hover:bg-slate-50 transition shadow-2xs"
                >
                  {hasCopiedMobileLink ? <CheckIcon size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {hasCopiedMobileLink ? 'คัดลอกลิงก์แล้ว!' : 'คัดลอกลิงก์สำหรับเปิดบนมือถือ'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowMobileHandoffModal(false)}
                  className="rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-black text-white hover:bg-slate-800 transition shadow-2xs"
                >
                  ปิด
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <QuickBlankSheetModal
        isOpen={isQuickBlankPrintOpen}
        onClose={() => setIsQuickBlankPrintOpen(false)}
        schoolName={config.schoolName || session?.workspace?.schoolName || session?.workspace?.name}
      />
    </main>
  );
}
