import '../../styles/exam-workspace.css';
import { getExamReadiness } from '../../lib/examReadiness';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  FileEdit,
  FolderOpen,
  GraduationCap,
  Home,
  KeyRound,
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
  ScannedExamResult,
  ShortAnswerStrictness,
} from '../../types/omr';
import { regradeScannedResults } from '../../lib/omrEngine';
import { writeAuditLog } from '../../lib/auditLog';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';
import { isDemoSession, withDemoContext } from '../../lib/auth';
import { IMAGE_WEBP_PRESETS } from '../../lib/imageOptimizer';
import {
  buildDefaultQuestionsFromOmrConfig,
  getChoiceDisplayLabel,
  normalizeChoiceKey,
  syncQuestionsToOmrConfig,
  type OnlineExamMode,
} from '../../lib/hybridExamService';
import { EvidenceVaultSection } from '../../components/shared/EvidenceVaultSection';
import { DEMO_PRIMARY_CLASSROOMS, DEMO_PRIMARY_STUDENTS } from '../../data/p5MasterTemplate';
import { AnswerSheetDesigner } from '../../components/omr/AnswerSheetDesigner';
import { ExamAuthoringStudio, type StudioEditorMode } from '../../components/omr/ExamAuthoringStudio';
import {
  CuteAllGradedIllustration,
  CuteExamNotebookIllustration,
} from '../../components/omr/ExamCuteIllustrations';
import { LiveQuizHostPanel } from '../../components/omr/LiveQuizHostPanel';
import { OmrScanner, type OmrAssessmentOption } from '../../components/omr/OmrScanner';
import { OmrItemAnalysis } from '../../components/omr/OmrItemAnalysis';
import {
  getExamBankTemplates,
  fetchCloudExamTemplates,
  fetchCloudActiveDraft,
  saveCloudActiveDraft,
  saveCloudExamTemplate,
  syncActiveExamIntoBankLocal,
  deleteCloudExamTemplate,
} from '../../lib/omrExamBankStorage';

const STORAGE_DRAFT_KEY = 'classcare_omr_active_draft';

interface OmrAssessmentPageProps {
  session: AppSessionContext | null;
}

type OmrTabKey = 'hub' | 'studio' | 'designer' | 'scanner' | 'live' | 'analysis';

export function OmrAssessmentPage({ session }: OmrAssessmentPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawOmrTab = searchParams.get('omrTab');
  const currentTab: OmrTabKey =
    rawOmrTab === 'hub' ||
    rawOmrTab === 'studio' ||
    rawOmrTab === 'designer' ||
    rawOmrTab === 'scanner' ||
    rawOmrTab === 'live' ||
    rawOmrTab === 'analysis'
      ? rawOmrTab
      : 'hub';
  const urlClassroomId = searchParams.get('classroomId') || '';
  const urlSubjectName = searchParams.get('subjectName') || '';
  const urlAssessmentId = searchParams.get('assessmentId') || '';
  const appliedDeepLinkRef = useRef<string>('');
  const [designerSubTab, setDesignerSubTab] = useState<'settings' | 'answer_key' | 'preview'>('settings');
  const [studioInitialMode, setStudioInitialMode] = useState<StudioEditorMode>('quick_key');
  const [livePreferredMode, setLivePreferredMode] = useState<OnlineExamMode>('mobile_exam');
  const [isSettingsDrawerOpen, setIsSettingsDrawerOpen] = useState(false);
  const [isExamPickerOpen, setIsExamPickerOpen] = useState(false);
  const [isSavingToBank, setIsSavingToBank] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [bankSearchQuery, setBankSearchQuery] = useState('');
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamSubject, setNewExamSubject] = useState('');
  const [newExamQuestionsCount, setNewExamQuestionsCount] = useState(20);
  const [newExamChoicesCount, setNewExamChoicesCount] = useState<4 | 5>(4);

  // Classroom & Students Data
  const [classrooms, setClassrooms] = useState<Array<{ id: string; name: string; grade_level?: string }>>([]);
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>('');
  const [students, setStudents] = useState<
    Array<{ id: string; student_code: string; first_name: string; last_name: string; classroom_id?: string | null }>
  >([]);

  const draftStorageKey = `${STORAGE_DRAFT_KEY}:${session?.workspace?.id || 'demo'}:${session?.profile?.id || 'guest'}`;

  // Default Initial Exam Configuration with LocalStorage Persistence
  const [config, setConfig] = useState<AnswerSheetConfig>(() => {
    try {
      let savedDraft = localStorage.getItem(draftStorageKey);
      if (!savedDraft && session?.profile?.id && session.workspace?.schoolName) {
        const legacyRaw = localStorage.getItem(STORAGE_DRAFT_KEY);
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
  const [bankTemplates, setBankTemplates] = useState<ExamBankTemplate[]>(() => getExamBankTemplates());
  const bankTemplatesRef = useRef<ExamBankTemplate[]>(bankTemplates);
  bankTemplatesRef.current = bankTemplates;
  const [isCloudSynced, setIsCloudSynced] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // Automatically save any answer key or config updates to localStorage, Exam Bank & Cloud
  useEffect(() => {
    if (!config || config.id === 'omr-exam-empty') {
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

    const timer = setTimeout(() => {
      const latestIsInBank = bankTemplatesRef.current.some((t) => t.id === config.id);
      if (latestIsInBank) {
        const updatedBank = syncActiveExamIntoBankLocal(config, session);
        setBankTemplates(updatedBank);
        if (session?.profile?.id && isSupabaseReady) {
          saveCloudExamTemplate(config, { id: config.id }, session)
            .catch(() => {})
            .finally(() => setAutoSaveStatus('saved'));
        } else {
          setAutoSaveStatus('saved');
        }
      } else if (session?.profile?.id && isSupabaseReady) {
        saveCloudActiveDraft(config, session)
          .catch(() => {})
          .finally(() => setAutoSaveStatus('saved'));
      } else {
        setAutoSaveStatus('saved');
      }
    }, 900);

    return () => clearTimeout(timer);
  }, [config, session, draftStorageKey]);

  // Mobile Handoff QR Modal State
  const [showMobileHandoffModal, setShowMobileHandoffModal] = useState(false);
  const [mobileHandoffQrUrl, setMobileHandoffQrUrl] = useState<string>('');
  const [hasCopiedMobileLink, setHasCopiedMobileLink] = useState(false);

  const openExamPickerModal = () => {
    setNewExamTitle('');
    setNewExamSubject(config.subjectName || 'วิชาทั่วไป');
    setNewExamQuestionsCount(20);
    setNewExamChoicesCount(4);
    setBankSearchQuery('');
    setIsExamPickerOpen(true);
  };

  // Select an exam from cloud bank to use as active exam
  const handleSelectTemplate = (template: ExamBankTemplate, options?: { silent?: boolean }) => {
    if (config.id && config.id !== template.id && bankTemplatesRef.current.some((t) => t.id === config.id)) {
      const updated = syncActiveExamIntoBankLocal(config, session);
      setBankTemplates(updated);
      if (session?.profile?.id && isSupabaseReady) {
        saveCloudExamTemplate(config, { id: config.id }, session).catch(() => {});
      }
    }

    const loadedConfig: AnswerSheetConfig = {
      ...config,
      id: template.id,
      title: template.title,
      subjectName: template.subjectName,
      schoolName: template.schoolName || config.schoolName,
      teacherId: template.teacherId || session?.profile?.id,
      teacherName: template.teacherName || session?.profile?.displayName,
      academicYear: template.academicYear,
      term: template.term,
      isUniversalRoom: template.isUniversalRoom !== false,
      roomName: template.roomName || '',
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
    if (template.id !== config.id) {
      setSessionResults([]);
      setSelectedAssessmentId(null);
    }
    setConfig(loadedConfig);
    if (!options?.silent) {
      setToastMessage(`สลับไปใช้ชุดข้อสอบ "${template.title}" (${template.totalQuestions} ข้อ) เรียบร้อยแล้ว`);
      setTimeout(() => setToastMessage(null), 3500);
    }
  };

  // Sync exams from cloud on load & listen to query param loadExam/examId
  const refreshCloudExams = async () => {
    if (!session?.workspace?.id && !session?.profile?.id) return;
    setIsSyncingCloud(true);
    try {
      const [cloudList, cloudDraft] = await Promise.all([
        fetchCloudExamTemplates(session?.workspace?.id, session?.profile?.id),
        fetchCloudActiveDraft(session),
      ]);

      if (Array.isArray(cloudList)) {
        setBankTemplates(cloudList);
      }

      // Check if URL specifies an exam to load
      const targetExamId = searchParams.get('examId') || searchParams.get('loadExam');
      if (targetExamId) {
        const found = cloudList?.find((t) => t.id === targetExamId);
        if (found) {
          handleSelectTemplate(found);
          setIsCloudSynced(true);
          return;
        }
      }

      // If mobile first open and no local draft or empty draft, use cloud draft from computer
      const localRaw = localStorage.getItem(draftStorageKey);
      if (!localRaw && cloudDraft && cloudDraft.answerKeys && Object.keys(cloudDraft.answerKeys).length > 0) {
        setConfig(cloudDraft);
      }

      setIsCloudSynced(true);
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

  // Generate Mobile Handoff QR Code
  const handleOpenMobileHandoff = async () => {
    setShowMobileHandoffModal(true);
    setHasCopiedMobileLink(false);
    try {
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

  const hydratedResultsKeyRef = useRef<string>('');

  // Hydrate persisted scan history whenever active exam changes
  useEffect(() => {
    try {
      const saved = localStorage.getItem(resultsStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          hydratedResultsKeyRef.current = resultsStorageKey;
          setSessionResults(parsed);
          return;
        }
      }
    } catch {
      // ignore storage read error
    }
    hydratedResultsKeyRef.current = resultsStorageKey;
    setSessionResults([]);
  }, [resultsStorageKey]);

  // Persist scan history safely (fallback stripping large base64 images if quota hits limit)
  useEffect(() => {
    if (hydratedResultsKeyRef.current !== resultsStorageKey) return;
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
            const matchedRoomId =
              urlClassroomId && clsData.some((c) => c.id === urlClassroomId)
                ? urlClassroomId
                : clsData[0].id;
            setSelectedClassroomId(matchedRoomId);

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
        const demoRoomId =
          urlClassroomId && DEMO_PRIMARY_CLASSROOMS.some((c) => c.id === urlClassroomId)
            ? urlClassroomId
            : DEMO_PRIMARY_CLASSROOMS[1].id; // ป.5
        setSelectedClassroomId(demoRoomId);
        setStudents(DEMO_PRIMARY_STUDENTS);
      }
    }

    loadData();
    return () => {
      isMounted = false;
    };
  }, [session, urlClassroomId]);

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
        setSelectedAssessmentId((prev) => prev || demoAssessments[0].id);
      }
    }

    loadAssessments();
    return () => {
      isMounted = false;
    };
  }, [session, selectedClassroomId, config.assessmentId, config.title, config.subjectName, config.totalScore]);

  const activeStudents = useMemo(() => {
    if (!selectedClassroomId) return students;
    return students.filter((s) => s.classroom_id === selectedClassroomId);
  }, [students, selectedClassroomId]);

  const activeClassroomName = useMemo(
    () => classrooms.find((c) => c.id === selectedClassroomId)?.name || undefined,
    [classrooms, selectedClassroomId]
  );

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
  }): Promise<string | null> => {
    if (!selectedClassroomId) {
      setToastMessage('กรุณาเลือกห้องเรียนเป้าหมายก่อนสร้างช่องคะแนน');
      setTimeout(() => setToastMessage(null), 3500);
      return null;
    }

    if (!session?.workspace?.id || !isSupabaseReady || !supabase || isDemoSession(session)) {
      const demoId = `demo_omr_assess_${Date.now()}`;
      const newOpt: OmrAssessmentOption = {
        id: demoId,
        title: params.title,
        subject_name: params.subjectName,
        max_score: params.maxScore,
        category: 'exam',
      };
      setAssessments((prev) => [newOpt, ...prev]);
      handleSelectAssessment(demoId);
      setToastMessage(`สร้างช่องคะแนนใหม่ "${params.title}" สำเร็จ (โหมดทดลอง)`);
      setTimeout(() => setToastMessage(null), 3500);
      return demoId;
    }

    try {
      const { data, error } = await supabase
        .from('score_assessments')
        .insert({
          workspace_id: session.workspace.id,
          classroom_id: selectedClassroomId,
          title: params.title,
          subject_name: params.subjectName,
          category: 'exam',
          max_score: Math.max(1, params.maxScore),
          weight: Math.max(1, params.maxScore),
          assessment_date: config.examDate || new Date().toISOString().slice(0, 10),
          status: 'published',
          created_by: session.profile?.id || null,
          metadata: {
            source: 'omr_scanner',
            omr_exam_id: config.id,
          },
        })
        .select('id, title, subject_name, max_score, category')
        .single();

      if (error || !data) {
        setToastMessage(`สร้างช่องคะแนนไม่สำเร็จ: ${error?.message || 'Unknown error'}`);
        setTimeout(() => setToastMessage(null), 4000);
        return null;
      }

      const newOpt: OmrAssessmentOption = {
        id: data.id,
        title: data.title,
        subject_name: data.subject_name,
        max_score: Number(data.max_score || params.maxScore),
        category: data.category || 'exam',
      };
      setAssessments((prev) => [newOpt, ...prev]);
      handleSelectAssessment(data.id);
      setToastMessage(`สร้างและเชื่อมช่องคะแนน "${data.title}" เรียบร้อยแล้ว`);
      setTimeout(() => setToastMessage(null), 3500);
      return data.id;
    } catch (err) {
      console.warn('Failed to create assessment:', err);
      setToastMessage('เกิดข้อผิดพลาดในการสร้างช่องคะแนน');
      setTimeout(() => setToastMessage(null), 3500);
      return null;
    }
  };

  // Handle Commit Score Entry to Gradebook
  const handleCommitScoreEntry = async (
    studentId: string,
    score: number,
    assessmentId?: string
  ): Promise<boolean> => {
    const student = students.find((s) => s.id === studentId);
    const studentName = student ? `${student.first_name} ${student.last_name}` : studentId;
    const effectiveAssessmentId = assessmentId || selectedAssessmentId || config.assessmentId || null;

    if (!session || !session.workspace?.id || isDemoSession(session) || !isSupabaseReady || !supabase) {
      setToastMessage(
        `บันทึกคะแนน ${studentName} (${score}/${config.totalScore} คะแนน) เรียบร้อยแล้ว`
      );
      setTimeout(() => setToastMessage(null), 3500);
      return true;
    }

    if (!effectiveAssessmentId) {
      setToastMessage(
        `ตรวจคะแนน ${studentName} (${score}/${config.totalScore}) แล้ว • กรุณาเลือกหรือสร้างช่องคะแนน ปพ.5 เพื่อส่งขึ้นระบบ`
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
            score,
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
          score,
          source: 'omr_scanner',
          student_id: studentId,
        },
        riskLevel: 'low',
        source: 'omr_scanner',
      });

      setToastMessage(
        `บันทึกคะแนน ${studentName} (${score}/${config.totalScore} คะแนน) ลงสมุดคะแนนเรียบร้อย`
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
    const effectiveAssessmentId = selectedAssessmentId || config.assessmentId || null;
    if (!effectiveAssessmentId) {
      setToastMessage('กรุณาเลือกหรือสร้างช่องคะแนน ปพ.5 ก่อนกดส่งคะแนนทั้งหมด');
      setTimeout(() => setToastMessage(null), 3500);
      return;
    }

    // Deduplicate latest result per studentId
    const latestByStudent = new Map<string, ScannedExamResult>();
    sessionResults.forEach((r) => {
      if (r.studentId && !r.isSimulation && r.status === 'confirmed' && !latestByStudent.has(r.studentId)) {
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
          score: r.totalScore,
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
      score: entry.score,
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
      setBankTemplates(getExamBankTemplates());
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
    const remaining = await deleteCloudExamTemplate(tplId, session);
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
        handleSelectTemplate(remaining[0], { silent: true });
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
    if (config.id && bankTemplatesRef.current.some((t) => t.id === config.id)) {
      const updated = syncActiveExamIntoBankLocal(config, session);
      setBankTemplates(updated);
    }

    const clonedId = `omr-exam-${Date.now()}`;
    const clonedConfig: AnswerSheetConfig = {
      ...config,
      id: clonedId,
      title: `${tpl.title} (สำเนา)`,
      subjectName: tpl.subjectName,
      schoolName: tpl.schoolName || config.schoolName,
      teacherId: session?.profile?.id || tpl.teacherId || config.teacherId,
      teacherName: session?.profile?.displayName || tpl.teacherName || config.teacherName,
      academicYear: tpl.academicYear || config.academicYear,
      term: tpl.term || config.term,
      isUniversalRoom: tpl.isUniversalRoom !== false,
      roomName: tpl.roomName || '',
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
        schoolName: clonedConfig.schoolName || session?.workspace?.name,
        teacherId: session?.profile?.id,
        teacherName: session?.profile?.displayName,
        workspaceId: session?.workspace?.id,
      },
      session,
    );
    setBankTemplates(getExamBankTemplates());
    setSessionResults([]);
    setSelectedAssessmentId(null);
    handleSelectTemplate(saved, { silent: true });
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

  const handleCreateNewExam = async (
    startMode: StudioEditorMode,
    customMeta?: { title?: string; subjectName?: string; totalQuestions?: number; choicesCount?: 4 | 5 },
  ) => {
    if (config.id && bankTemplatesRef.current.some((t) => t.id === config.id)) {
      const updated = syncActiveExamIntoBankLocal(config, session);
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
    const subjectName = customMeta?.subjectName?.trim() || config.subjectName || 'วิชาทั่วไป';

    const defaultKeys: Record<number, string> = {};
    const defaultPoints: Record<number, number> = {};
    for (let i = 1; i <= totalQ; i++) {
      defaultKeys[i] = 'A';
      defaultPoints[i] = 1;
    }
    const newId = `omr-exam-${Date.now()}`;
    const newConfig: AnswerSheetConfig = {
      ...config,
      id: newId,
      title: examTitle,
      subjectName,
      examDate: new Date().toISOString().slice(0, 10),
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
      assessmentId: null,
      questions: [],
      totalScore: totalQ,
    };

    setSessionResults([]);
    setSelectedAssessmentId(null);
    setConfig(newConfig);

    await saveCloudExamTemplate(
      newConfig,
      {
        id: newId,
        title: examTitle,
        subjectName,
        schoolName: newConfig.schoolName || session?.workspace?.name,
        teacherId: session?.profile?.id,
        teacherName: session?.profile?.displayName,
        workspaceId: session?.workspace?.id,
      },
      session,
    );
    setBankTemplates(getExamBankTemplates());

    setStudioInitialMode(startMode);
    setIsExamPickerOpen(false);
    setOmrTab('studio');
    setToastMessage(`สร้าง "${examTitle}" และบันทึกลงคลังข้อสอบเรียบร้อยแล้ว!`);
    setTimeout(() => setToastMessage(null), 3500);
  };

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

  const isRunStage = currentTab === 'designer' || currentTab === 'scanner' || currentTab === 'live';
  const strictness: ShortAnswerStrictness = config.shortAnswerStrictness || 'normal';
  const isCurrentExamInBank = useMemo(
    () => bankTemplates.some((tpl) => tpl.id === config.id),
    [bankTemplates, config.id],
  );
  const filteredBankTemplates = useMemo(() => {
    const q = bankSearchQuery.trim().toLowerCase();
    if (!q) return bankTemplates;
    return bankTemplates.filter((tpl) =>
      `${tpl.title} ${tpl.subjectName} ${tpl.totalQuestions}`.toLowerCase().includes(q),
    );
  }, [bankTemplates, bankSearchQuery]);
  const examSetCount = Math.max(1, Object.keys(config.examSets || {}).length);

  return (
    <main className="app-page exam-workspace-root mx-auto max-w-[1140px] space-y-3.5 pb-24">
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
        <div className="exam-pill-nav" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === 'hub'}
            onClick={() => setOmrTab('hub')}
            className={`exam-pill-tab ${currentTab === 'hub' ? 'is-active' : ''}`}
          >
            <Home size={14} aria-hidden="true" />
            <span>ภาพรวม</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === 'studio'}
            onClick={() => setOmrTab('studio')}
            className={`exam-pill-tab ${currentTab === 'studio' ? 'is-active' : ''}`}
          >
            <FileEdit size={14} aria-hidden="true" />
            <span>1. เตรียมข้อสอบ</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRunStage}
            onClick={() => setOmrTab(isRunStage ? currentTab : 'scanner')}
            className={`exam-pill-tab ${isRunStage ? 'is-active' : ''}`}
          >
            <Camera size={14} aria-hidden="true" />
            <span>2. จัดสอบ &amp; ตรวจ</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === 'analysis'}
            onClick={() => setOmrTab('analysis')}
            className={`exam-pill-tab ${currentTab === 'analysis' ? 'is-active' : ''}`}
          >
            <BarChart3 size={14} aria-hidden="true" />
            <span>3. ผล &amp; วิเคราะห์</span>
            {confirmedResults.length > 0 ? (
              <span className="rounded-full bg-[#2f7d5b] px-1.5 py-0.2 text-[10px] font-extrabold text-white">
                {confirmedResults.length}
              </span>
            ) : null}
          </button>
        </div>

        {/* Right Quick Selector Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openExamPickerModal}
            title="เปลี่ยนชุดข้อสอบ ทำสำเนา ลบ หรือสร้างชุดใหม่"
            className="inline-flex h-9 max-w-[240px] items-center gap-1.5 rounded-full border border-[#e5e8e1] bg-white px-3.5 text-xs font-extrabold text-[#1f2924] shadow-2xs transition hover:border-[#bfe0cd] hover:bg-[#f7fbf8]"
          >
            <FolderOpen size={14} className="shrink-0 text-[#c7741a]" aria-hidden="true" />
            <span className="truncate">{config.title || 'เลือกชุดข้อสอบ'}</span>
            <ChevronDown size={13} className="shrink-0 text-[#75827a]" aria-hidden="true" />
          </button>

          {classrooms.length > 0 ? (
            <label className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#f2dc9b] bg-[#fffaf0] px-3 text-xs font-extrabold text-[#7d5207] shadow-2xs">
              <span aria-hidden="true">★</span>
              <select
                aria-label="เลือกห้องเรียน"
                value={selectedClassroomId}
                onChange={(e) => setSelectedClassroomId(e.target.value)}
                className="bg-transparent font-extrabold text-[#1f2924] outline-none"
              >
                {classrooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <button
            type="button"
            onClick={() => setIsSettingsDrawerOpen(true)}
            title="ตั้งค่าชุดข้อสอบทั้งฉบับ"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#e5e8e1] bg-white px-3 text-xs font-bold text-[#4c5751] shadow-2xs transition hover:bg-[#f5f7f3]"
          >
            <Settings2 size={14} aria-hidden="true" />
            <span className="hidden sm:inline">ตั้งค่า</span>
          </button>
        </div>
      </nav>

      {/* ===================================================================== */}
      {/* TAB: HUB — SOFT BENTO OVERVIEW (Same adorable vibe as "วันนี้" page!) */}
      {/* ===================================================================== */}
      {currentTab === 'hub' ? (
        <div className="space-y-3.5">
          {/* ROW 1: Dual Bento Hero (Active Exam Spotlight 7 cols + My Exam Bank 5 cols) */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
            {/* Left Hero Card: Current Exam Spotlight */}
            <section className="exam-bento-card flex min-h-[250px] flex-col items-center justify-center p-6 text-center lg:col-span-7">
              <CuteExamNotebookIllustration className="mb-1.5" />
              <h1 className="font-display text-xl font-extrabold tracking-tight text-[#1f2924] sm:text-[22px]">
                {config.title || 'ชุดข้อสอบของคุณครู'}
              </h1>
              <p className="mt-1 text-xs font-semibold text-[#75827a]">
                วิชา{config.subjectName || 'ทั่วไป'} · ห้อง {activeClassroomName || 'ทุกห้อง'} ·{' '}
                {config.totalQuestions} ข้อ · {readiness.points} คะแนน
              </p>

              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                    readiness.ready
                      ? 'border-[#bfe0cd] bg-[#eaf5ef] text-[#1c573d]'
                      : 'border-[#f2dc9b] bg-[#fffaf0] text-[#946208]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      readiness.ready ? 'bg-[#2f7d5b]' : 'bg-[#d98b26]'
                    }`}
                  />
                  {readiness.ready
                    ? `เฉลยครบ ${readiness.keyedCount}/${config.totalQuestions} ข้อ · พร้อมใช้งาน`
                    : `ตั้งเฉลยแล้ว ${readiness.keyedCount}/${config.totalQuestions} ข้อ`}
                </span>
                <button
                  type="button"
                  onClick={() => setIsSettingsDrawerOpen(true)}
                  title="คลิกเพื่อเปลี่ยนรหัสชุดกันลอก 01–04 หรือตั้งค่า"
                  className="inline-flex items-center gap-1 rounded-full border border-[#e5e8e1] bg-[#fafbf9] px-3 py-1 text-xs font-bold text-[#4c5751] transition hover:border-[#bfe0cd] hover:bg-[#eaf5ef]"
                >
                  <span>ชุด {config.examSet || '01'}</span>
                  {examSetCount > 1 ? <span className="text-[#1c573d]">({examSetCount} ชุดกันลอก)</span> : null}
                </button>
                {selectedAssessmentId ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cfe4fc] bg-[#eaf4ff] px-3 py-1 text-xs font-bold text-[#1d4ed8]">
                    เชื่อมช่องคะแนน ปพ.๕ แล้ว
                  </span>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStudioInitialMode('quick_key');
                    setOmrTab('studio');
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#eaf5ef] px-4 text-xs font-extrabold text-[#1c573d] transition hover:brightness-95"
                >
                  <Zap size={14} aria-hidden="true" />
                  <span>ตั้งเฉลย / แก้โจทย์</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setOmrTab('scanner')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-4.5 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105"
                >
                  <Camera size={14} aria-hidden="true" />
                  <span>เริ่มสแกนตรวจ OMR</span>
                </button>
                {isCurrentExamInBank ? (
                  <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#bfe0cd] bg-[#f4faf6] px-3.5 text-xs font-bold text-[#1c573d]">
                    <CheckCircle2 size={13} aria-hidden="true" />
                    <span>{autoSaveStatus === 'saving' ? 'กำลังซิงก์คลัง...' : 'บันทึกในคลังอัตโนมัติ'}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={isSavingToBank}
                    onClick={() => void handleSaveCurrentExamToBank()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#dce3d7] bg-white px-3.5 text-xs font-bold text-[#4c5751] transition hover:bg-[#f5f7f3] disabled:opacity-50"
                  >
                    <Save size={13} aria-hidden="true" />
                    <span>{isSavingToBank ? 'กำลังบันทึก...' : 'บันทึกลงคลัง'}</span>
                  </button>
                )}
              </div>
            </section>

            {/* Right Hero Card: My Exam Bank (Quick Switcher) */}
            <section className="exam-bento-card flex min-h-[250px] flex-col justify-between p-5 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#f5dfc0] bg-[#fff5e6] text-[#c7741a]">
                    <BookOpen size={14} aria-hidden="true" />
                  </span>
                  <span className="truncate text-[14px] font-extrabold text-[#1f2924]">
                    คลังข้อสอบของฉัน ({bankTemplates.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={openExamPickerModal}
                  className="inline-flex items-center gap-1 rounded-full bg-[#2f7d5b] px-3 py-1 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105"
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>สร้างชุดใหม่</span>
                </button>
              </div>

              {bankTemplates.length > 3 ? (
                <label className="relative mt-2.5 block">
                  <Search
                    size={13}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9aa59e]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={bankSearchQuery}
                    onChange={(e) => setBankSearchQuery(e.target.value)}
                    placeholder="ค้นหาชื่อข้อสอบ หรือวิชา..."
                    className="h-8 w-full rounded-xl border border-[#e5e8e1] bg-[#fafbf9] pl-8 pr-3 text-xs font-semibold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                  />
                </label>
              ) : null}

              <div className="my-2.5 max-h-[210px] space-y-1 overflow-y-auto pr-0.5">
                {filteredBankTemplates.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#dce3d7] bg-[#fafbf9] p-4 text-center">
                    <p className="text-xs font-bold text-[#5c6861]">
                      {bankTemplates.length === 0 ? 'ยังไม่มีชุดข้อสอบในคลัง' : 'ไม่พบชุดข้อสอบที่ค้นหา'}
                    </p>
                    <button
                      type="button"
                      onClick={openExamPickerModal}
                      className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#eaf5ef] px-3 py-1 text-xs font-extrabold text-[#1c573d] hover:brightness-95"
                    >
                      <Plus size={12} aria-hidden="true" />
                      <span>สร้างชุดข้อสอบแรก</span>
                    </button>
                  </div>
                ) : (
                  filteredBankTemplates.slice(0, 6).map((tpl) => {
                    const isCurrent = tpl.id === config.id;
                    return (
                      <div
                        key={tpl.id}
                        className={`group flex w-full items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 transition ${
                          isCurrent ? 'bg-[#eaf5ef]/85 ring-1 ring-[#bfe0cd]' : 'hover:bg-[#fafbf9]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectTemplate(tpl)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-extrabold text-[#1f2924]">{tpl.title}</p>
                          <p className="mt-0.5 truncate text-[11px] font-medium text-[#75827a]">
                            {tpl.subjectName} · {tpl.totalQuestions} ข้อ · {tpl.totalScore} คะแนน
                          </p>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          {isCurrent ? (
                            <span className="rounded-full bg-[#2f7d5b] px-2 py-0.5 text-[10px] font-extrabold text-white">
                              กำลังใช้
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSelectTemplate(tpl)}
                              className="rounded-full px-2 py-0.5 text-[11px] font-bold text-[#1c573d] hover:bg-[#eaf5ef]"
                            >
                              เปิด ›
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDuplicateTemplate(tpl)}
                            title="ทำสำเนาชุดข้อสอบนี้ (เช่น ใช้กับอีกห้อง)"
                            aria-label={`ทำสำเนา ${tpl.title}`}
                            className="grid h-6 w-6 place-items-center rounded-full text-[#8b9690] transition hover:bg-[#eaf5ef] hover:text-[#1c573d]"
                          >
                            <Copy size={12} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteTemplateFromBank(tpl.id, tpl.title)}
                            title="ลบชุดข้อสอบนี้ถาวร"
                            aria-label={`ลบชุดข้อสอบ ${tpl.title}`}
                            className="grid h-6 w-6 place-items-center rounded-full text-[#8b9690] transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-between border-t border-[#eff1ec] pt-2.5 text-[11px] font-semibold text-[#75827a]">
                <button
                  type="button"
                  onClick={() => void refreshCloudExams()}
                  disabled={isSyncingCloud}
                  title="รีเฟรชข้อมูลคลังข้อสอบจากคลาวด์"
                  className="inline-flex items-center gap-1.5 hover:text-[#1c573d]"
                >
                  <Cloud size={13} className="text-[#2f7d5b]" aria-hidden="true" />
                  <span>{isCloudSynced ? 'ซิงก์คลาวด์แล้ว' : 'บันทึกอัตโนมัติในเครื่อง'}</span>
                  <RefreshCw size={10} className={isSyncingCloud ? 'animate-spin' : ''} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={openExamPickerModal}
                  className="inline-flex items-center gap-1 font-extrabold text-[#1c573d] hover:underline"
                >
                  <span>จัดการทั้งหมด ({bankTemplates.length}) ›</span>
                </button>
              </div>
            </section>
          </div>

          {/* ROW 2: 4 Pastel Quick-Action Bento Cards (Same visual rhythm as TodayBentoDashboard!) */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* Card 1: Quick Answer Key */}
            <button
              type="button"
              onClick={() => {
                setStudioInitialMode('quick_key');
                setOmrTab('studio');
              }}
              className="exam-bento-card group flex flex-col justify-between p-4 text-left transition hover:-translate-y-0.5 hover:border-[#f2dc9b]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#f5dfc0] bg-[#fff5e6] text-[#c7741a]">
                    <KeyRound size={14} aria-hidden="true" />
                  </span>
                  <span className="text-[13.5px] font-extrabold text-[#1f2924]">1. ตั้งเฉลยด่วน</span>
                </div>
                <ChevronRight size={15} className="text-[#9aa59e] transition group-hover:translate-x-0.5 group-hover:text-[#1f2924]" />
              </div>
              <div className="my-3 flex items-center gap-1.5">
                {['ก', 'ข', 'ค', 'ง'].map((ch, i) => (
                  <span
                    key={ch}
                    className={`grid h-7 w-7 place-items-center rounded-full text-[11px] font-extrabold ${
                      i === 0
                        ? 'bg-[#2f7d5b] text-white'
                        : 'border border-[#e5e8e1] bg-[#fafbf9] text-[#5c6861]'
                    }`}
                  >
                    {ch}
                  </span>
                ))}
              </div>
              <p className="text-[11px] font-semibold text-[#75827a]">
                เฉลยแล้ว {readiness.keyedCount}/{config.totalQuestions} ข้อ · เสร็จใน 30 วิ
              </p>
            </button>

            {/* Card 2: Print Paper OMR */}
            <button
              type="button"
              onClick={() => {
                setDesignerSubTab('preview');
                setOmrTab('designer');
              }}
              className="exam-bento-card group flex flex-col justify-between p-4 text-left transition hover:-translate-y-0.5 hover:border-[#cfe4fc]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#cfe4fc] bg-[#eaf4ff] text-[#2563eb]">
                    <Printer size={14} aria-hidden="true" />
                  </span>
                  <span className="text-[13.5px] font-extrabold text-[#1f2924]">2. พิมพ์กระดาษ OMR</span>
                </div>
                <ChevronRight size={15} className="text-[#9aa59e] transition group-hover:translate-x-0.5 group-hover:text-[#1f2924]" />
              </div>
              <div className="my-3">
                <span className="inline-flex rounded-full bg-[#eaf4ff] px-2.5 py-1 text-xs font-extrabold text-[#1d4ed8]">
                  {config.layout === 'eco_half' ? 'ครึ่งแผ่น A4 (2 แผ่น/ใบ)' : 'เต็มแผ่น A4 มาตรฐาน'}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-[#75827a]">
                ปรับรูปแบบกระดาษ &amp; พิมพ์แจกนักเรียน
              </p>
            </button>

            {/* Card 3: Camera Scanner */}
            <button
              type="button"
              onClick={() => setOmrTab('scanner')}
              className="exam-bento-card group flex flex-col justify-between p-4 text-left transition hover:-translate-y-0.5 hover:border-[#bfe0cd]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#bfe0cd] bg-[#eaf5ef] text-[#1c573d]">
                    <Camera size={14} aria-hidden="true" />
                  </span>
                  <span className="text-[13.5px] font-extrabold text-[#1f2924]">3. สแกนตรวจกล้อง</span>
                </div>
                <ChevronRight size={15} className="text-[#9aa59e] transition group-hover:translate-x-0.5 group-hover:text-[#1f2924]" />
              </div>
              <div className="my-3 flex items-baseline gap-1.5">
                <span className="text-2xl font-extrabold tabular-nums text-[#1f2924]">
                  {confirmedResults.length}
                </span>
                <span className="text-xs font-bold text-[#75827a]">แผ่นที่ตรวจแล้ว</span>
              </div>
              <p className="text-[11px] font-semibold text-[#75827a]">
                ส่องกล้องหรือส่งลิงก์ไปตรวจบนมือถือ
              </p>
            </button>

            {/* Card 4: Online Exam & Live Quiz */}
            <button
              type="button"
              onClick={() => {
                setLivePreferredMode('live_quiz');
                setOmrTab('live');
              }}
              className="exam-bento-card group flex flex-col justify-between p-4 text-left transition hover:-translate-y-0.5 hover:border-[#dfd3fb]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#dfd3fb] bg-[#f3eeff] text-[#7c3aed]">
                    <MonitorPlay size={14} aria-hidden="true" />
                  </span>
                  <span className="text-[13.5px] font-extrabold text-[#1f2924]">4. สอบมือถือ &amp; ควิซสด</span>
                </div>
                <ChevronRight size={15} className="text-[#9aa59e] transition group-hover:translate-x-0.5 group-hover:text-[#1f2924]" />
              </div>
              <div className="my-3">
                <span className="inline-flex rounded-full bg-[#f3eeff] px-2.5 py-1 text-xs font-extrabold text-[#6d28d9]">
                  PIN 6 หลัก · QR Code
                </span>
              </div>
              <p className="text-[11px] font-semibold text-[#75827a]">
                เปิดสอบออนไลน์หรือเล่นเกมควิซสดหน้าห้อง
              </p>
            </button>
          </div>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* STEP 1: PREPARE EXAM & ANSWER KEY (Quick OMR Key + Full Question Editor) */}
      {/* ===================================================================== */}
      {currentTab === 'studio' && (
        <ExamAuthoringStudio
          config={config}
          onChangeConfig={(nextCfg) => setConfig(nextCfg)}
          onPrintOmr={() => {
            setDesignerSubTab('preview');
            setOmrTab('designer');
          }}
          onLaunchMobileExam={() => {
            setLivePreferredMode('mobile_exam');
            setOmrTab('live');
          }}
          onLaunchLiveQuiz={() => {
            setLivePreferredMode('live_quiz');
            setOmrTab('live');
          }}
          onProceedToRun={() => setOmrTab('scanner')}
          onOpenSettings={() => setIsSettingsDrawerOpen(true)}
          initialMode={studioInitialMode}
          session={session}
        />
      )}

      {/* ===================================================================== */}
      {/* STEP 2: RUN & GRADE — Unified 3-Mode Bar (Print OMR | Scan | Mobile/Live) */}
      {/* ===================================================================== */}
      {isRunStage ? (
        <div className="space-y-3.5">
          <div className="exam-bento-card flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 print:hidden omr-no-print">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-full bg-[#f2f4ef] p-1">
              <button
                type="button"
                onClick={() => {
                  setDesignerSubTab('preview');
                  setOmrTab('designer');
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  currentTab === 'designer'
                    ? 'bg-white text-[#1d4ed8] shadow-2xs ring-1 ring-[#cfe4fc]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <Printer size={13} aria-hidden="true" />
                <span>พิมพ์กระดาษ OMR</span>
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

          {currentTab === 'live' && (
            <LiveQuizHostPanel
              embeddedInUnifiedShell
              config={config}
              session={session}
              classrooms={classrooms}
              activeClassroomId={selectedClassroomId}
              onSelectClassroom={(id) => setSelectedClassroomId(id)}
              studentsInActiveRoom={activeStudents}
              assessments={assessments}
              selectedAssessmentId={selectedAssessmentId}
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
              onSelectClassroom={(id) => setSelectedClassroomId(id)}
              studentsInActiveRoom={activeStudents}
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
              selectedAssessmentId={selectedAssessmentId}
              onSelectAssessment={handleSelectAssessment}
              onCreateAssessment={handleCreateAssessmentFromExam}
              onBatchSyncToGradebook={handleBatchSyncToGradebook}
              isBatchSyncing={isBatchSyncing}
            />
          )}

          {currentTab === 'designer' && (
            <AnswerSheetDesigner
              embeddedInUnifiedShell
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
                  <span className="text-xs font-extrabold text-[#4c5751]">รายวิชา</span>
                  <input
                    type="text"
                    value={config.subjectName}
                    onChange={(e) => setConfig({ ...config, subjectName: e.target.value })}
                    className="mt-1 h-10 w-full rounded-2xl border border-[#dce3d7] bg-[#fafbf9] px-3.5 text-sm font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                  />
                </label>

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
      {/* MODAL: 📂 เลือกหรือสร้างชุดข้อสอบใหม่ (Exam Bank Switcher) */}
      {/* ===================================================================== */}
      {isExamPickerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="เลือกหรือสร้างชุดข้อสอบ"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] animate-in fade-in duration-150"
          onClick={() => setIsExamPickerOpen(false)}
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
                  <h3 className="text-sm font-extrabold text-[#1f2924]">คลังชุดข้อสอบของคุณครู</h3>
                  <p className="text-[11px] font-medium text-[#75827a]">
                    เลือกชุดข้อสอบเดิม หรือเริ่มสร้างชุดใหม่ได้ทันที
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsExamPickerOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-full text-[#75827a] hover:bg-[#f2f4ef]"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {/* Quick Create Form (5-Second New Exam) */}
              <div className="space-y-3 rounded-2xl border border-[#dce3d7] bg-[#fafbf9] p-4">
                <p className="text-xs font-extrabold text-[#1f2924]">+ สร้างชุดข้อสอบใหม่</p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[11px] font-bold text-[#5c6861]">ชื่อชุดข้อสอบ</span>
                    <input
                      type="text"
                      value={newExamTitle}
                      onChange={(e) => setNewExamTitle(e.target.value)}
                      placeholder="เช่น สอบย่อยบทที่ 1 / กลางภาค คณิต ป.4"
                      className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-bold text-[#5c6861]">รายวิชา</span>
                    <input
                      type="text"
                      value={newExamSubject}
                      onChange={(e) => setNewExamSubject(e.target.value)}
                      placeholder="เช่น คณิตศาสตร์พื้นฐาน"
                      className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                    />
                  </label>
                </div>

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
                      value={newExamQuestionsCount}
                      onChange={(e) =>
                        setNewExamQuestionsCount(Math.min(100, Math.max(1, Number(e.target.value) || 20)))
                      }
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

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCreateNewExam('quick_key', {
                        title: newExamTitle,
                        subjectName: newExamSubject,
                        totalQuestions: newExamQuestionsCount,
                        choicesCount: newExamChoicesCount,
                      })
                    }
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[#f5dfc0] bg-[#fff5e6] py-2.5 text-xs font-extrabold text-[#946208] transition hover:bg-[#ffecd1]"
                  >
                    <Zap size={14} aria-hidden="true" />
                    <span>สร้าง &amp; ตั้งเฉลยด่วน OMR</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void handleCreateNewExam('write', {
                        title: newExamTitle,
                        subjectName: newExamSubject,
                        totalQuestions: newExamQuestionsCount,
                        choicesCount: newExamChoicesCount,
                      })
                    }
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[#2f7d5b] py-2.5 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105"
                  >
                    <FileEdit size={14} aria-hidden="true" />
                    <span>สร้าง &amp; พิมพ์โจทย์ / AI</span>
                  </button>
                </div>
              </div>

              {/* Saved Templates List */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#4c5751]">
                    ชุดข้อสอบที่บันทึกไว้ ({bankTemplates.length})
                  </p>
                  <div className="flex items-center gap-2">
                    {!isCurrentExamInBank ? (
                      <button
                        type="button"
                        disabled={isSavingToBank}
                        onClick={() => void handleSaveCurrentExamToBank()}
                        className="inline-flex h-7 items-center gap-1 rounded-full bg-[#eaf5ef] px-2.5 text-[11px] font-extrabold text-[#1c573d] transition hover:brightness-95 disabled:opacity-50"
                      >
                        <Save size={11} aria-hidden="true" />
                        <span>{isSavingToBank ? 'กำลังบันทึก...' : 'บันทึกชุดปัจจุบัน'}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void refreshCloudExams()}
                      disabled={isSyncingCloud}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1c573d] hover:underline"
                    >
                      <RefreshCw size={11} className={isSyncingCloud ? 'animate-spin' : ''} aria-hidden="true" />
                      <span>รีเฟรช</span>
                    </button>
                  </div>
                </div>

                {bankTemplates.length > 0 ? (
                  <label className="relative block">
                    <Search
                      size={13}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9aa59e]"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={bankSearchQuery}
                      onChange={(e) => setBankSearchQuery(e.target.value)}
                      placeholder="ค้นหาชื่อข้อสอบหรือรายวิชา..."
                      className="h-9 w-full rounded-xl border border-[#e5e8e1] bg-[#fafbf9] pl-8 pr-3 text-xs font-semibold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                    />
                  </label>
                ) : null}

                <div className="space-y-1.5">
                  {filteredBankTemplates.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#dce3d7] bg-[#fafbf9] p-5 text-center text-xs font-bold text-[#75827a]">
                      {bankTemplates.length === 0
                        ? 'ยังไม่มีชุดข้อสอบในคลัง กรอกฟอร์มด้านบนเพื่อสร้างชุดแรกได้เลย'
                        : 'ไม่พบชุดข้อสอบที่ตรงกับคำค้นหา'}
                    </div>
                  ) : (
                    filteredBankTemplates.map((tpl) => {
                      const isCurrent = tpl.id === config.id;
                      return (
                        <div
                          key={tpl.id}
                          className={`flex w-full items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 transition ${
                            isCurrent
                              ? 'border-[#bfe0cd] bg-[#eaf5ef]/75'
                              : 'border-[#eff1ec] bg-[#fafbf9] hover:border-[#dce3d7] hover:bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              handleSelectTemplate(tpl);
                              setIsExamPickerOpen(false);
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="truncate text-xs font-extrabold text-[#1f2924]">{tpl.title}</p>
                            <p className="mt-0.5 text-[11px] font-medium text-[#75827a]">
                              {tpl.subjectName} · {tpl.totalQuestions} ข้อ · {tpl.totalScore} คะแนน
                            </p>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            {isCurrent ? (
                              <span className="rounded-full bg-[#2f7d5b] px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                                กำลังใช้
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  handleSelectTemplate(tpl);
                                  setIsExamPickerOpen(false);
                                }}
                                className="rounded-full px-2 py-1 text-xs font-bold text-[#1c573d] hover:bg-[#eaf5ef]"
                              >
                                เลือก ›
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                void handleDuplicateTemplate(tpl);
                                setIsExamPickerOpen(false);
                              }}
                              title="ทำสำเนาชุดข้อสอบนี้"
                              aria-label={`ทำสำเนา ${tpl.title}`}
                              className="grid h-7 w-7 place-items-center rounded-full text-[#75827a] transition hover:bg-[#eaf5ef] hover:text-[#1c573d]"
                            >
                              <Copy size={13} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteTemplateFromBank(tpl.id, tpl.title)}
                              title="ลบชุดข้อสอบนี้ออกจากคลังถาวร"
                              aria-label={`ลบชุดข้อสอบ ${tpl.title}`}
                              className="grid h-7 w-7 place-items-center rounded-full text-[#9aa59e] transition hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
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
    </main>
  );
}
