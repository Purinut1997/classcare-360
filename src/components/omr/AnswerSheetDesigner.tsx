import { useState, useEffect, useRef } from 'react';
import {
  Award,
  Check,
  ChevronRight,
  Download,
  FileText,
  Globe,
  Lightbulb,
  Printer,
  RotateCcw,
  Save,
  School,
  Sparkles,
  Sliders,
  Play,
  Layers,
  FolderArchive,
  Gift,
  Target,
  Upload,
  Plus,
  Trash2,
  QrCode,
  Copy,
  Shuffle,
  Users,
  X,
  Search,
  CheckCircle2,
  Calendar,
  Layers3,
  User,
  Share2,
  Lock,
  BookOpen,
  ClipboardList,
  Zap,
} from 'lucide-react';
import type { AppSessionContext } from '../../types/core';
import type { AnswerSheetConfig, AnswerSheetLayout, ChoiceLabelType, StudentIdFormat, ExamBankTemplate } from '../../types/omr';
import { computeEffectiveExamScore, roundScoreTo2Decimals } from '../../lib/examReadiness';
import { CHOICE_KEYS_ABCD, generateSyntheticFilledSheet, getChoiceLabel } from '../../lib/omrEngine';
import {
  buildDefaultQuestionsFromOmrConfig,
  getChoiceDisplayLabel,
  normalizeChoiceKey,
  parseQuickPasteAnswerKeys as parseQuickPasteKeys,
  syncQuestionsToOmrConfig,
} from '../../lib/hybridExamService';
import {
  getExamBankTemplates,
  toggleShareExamBankTemplate,
  exportExamBankToJson,
  importExamBankFromJson,
  fetchCloudExamTemplates,
  saveCloudExamTemplate,
  deleteCloudExamTemplate,
} from '../../lib/omrExamBankStorage';
import { PrintableAnswerSheet } from './PrintableAnswerSheet';
import { ThaiDatePicker } from '../shared/ThaiDatePicker';

interface AnswerSheetDesignerProps {
  config: AnswerSheetConfig;
  onChangeConfig: (newConfig: AnswerSheetConfig) => void;
  onStartScanning: () => void;
  workspaceName?: string;
  teacherId?: string;
  teacherName?: string;
  workspaceId?: string;
  initialSubTab?: 'settings' | 'answer_key' | 'preview';
  studentsInActiveRoom?: Array<{
    id: string;
    student_code: string;
    first_name: string;
    last_name: string;
  }>;
  activeClassroomName?: string;
  scannedResultsCount?: number;
  onRegradeScanned?: () => void;
  embeddedInUnifiedShell?: boolean;
  session?: AppSessionContext | null;
  onTemplatesChanged?: () => void;
}

export function AnswerSheetDesigner({
  config,
  onChangeConfig,
  onStartScanning,
  workspaceName = 'โรงเรียนต้นแบบ ClassCare 360',
  teacherId,
  teacherName,
  workspaceId,
  initialSubTab = 'settings',
  studentsInActiveRoom = [],
  activeClassroomName,
  scannedResultsCount = 0,
  onRegradeScanned,
  embeddedInUnifiedShell = false,
  session,
  onTemplatesChanged,
}: AnswerSheetDesignerProps) {
  const [activeSubTab, setActiveSubTab] = useState<'settings' | 'answer_key' | 'preview'>(initialSubTab);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  // Exam Bank & Modal State
  const [showExamBankModal, setShowExamBankModal] = useState(false);
  const [bankTemplates, setBankTemplates] = useState<ExamBankTemplate[]>(() =>
    getExamBankTemplates(workspaceId),
  );

  const effectiveTeacherId = teacherId || config.teacherId || 'teacher_demo_01';
  const effectiveTeacherName = teacherName || config.teacherName || 'ครูผู้สอน';

  useEffect(() => {
    fetchCloudExamTemplates(workspaceId, effectiveTeacherId)
      .then((templates) => {
        if (templates && templates.length > 0) {
          setBankTemplates(templates);
        }
      })
      .catch(() => {});
  }, [workspaceId, effectiveTeacherId]);
  const [bankSearch, setBankSearch] = useState('');
  const [bankYearFilter, setBankYearFilter] = useState<string>('all');
  const [bankSubjectFilter, setBankSubjectFilter] = useState<string>('all');
  const [saveTitle, setSaveTitle] = useState(config.title || '');
  const [saveYear, setSaveYear] = useState(config.academicYear || '2568');
  const saveTerm = config.term || '1';
  const [bankScope, setBankScope] = useState<'my_exams' | 'school_shared'>('my_exams');
  const [saveSharedToSchool, setSaveSharedToSchool] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Quick Paste & Auto-save state
  const [showQuickPasteModal, setShowQuickPasteModal] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [lastSavedTime, setLastSavedTime] = useState<string>(() =>
    new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  );

  // Multi-Set & Batch Pre-fill Print Mode in Tab 3
  const [previewAllSets, setPreviewAllSets] = useState(false);
  const [printBatchMode, setPrintBatchMode] = useState<'master' | 'batch_prefill'>('master');
  const [selectedPrintStudentIds, setSelectedPrintStudentIds] = useState<string[] | null>(null);
  const [showStudentPrintPicker, setShowStudentPrintPicker] = useState(false);
  const [studentPrintSearch, setStudentPrintSearch] = useState('');
  const [multiKeyEnabledQuestions, setMultiKeyEnabledQuestions] = useState<Record<number, boolean>>({});
  const [customCountDraft, setCustomCountDraft] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectedPrintStudentIds(null);
    setShowStudentPrintPicker(false);
    setStudentPrintSearch('');
  }, [studentsInActiveRoom]);

  // Load templates on mount & open
  useEffect(() => {
    setBankTemplates(getExamBankTemplates(workspaceId));
  }, [workspaceId]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const updateConfig = (updates: Partial<AnswerSheetConfig>) => {
    setLastSavedTime(new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }));
    const updated = { ...config, ...updates };

    // Ensure examSets contains current set's keys
    const currentSet = updated.examSet || '01';
    const currentExamSets = { ...(updated.examSets || {}) };
    if (!currentExamSets[currentSet] || updates.answerKeys) {
      currentExamSets[currentSet] = { ...(updated.answerKeys || config.answerKeys) };
    }
    updated.examSets = currentExamSets;

    // Recalculate effective total score while respecting scaledMaxScore & 2-decimal precision
    let rawTotalScore = 0;
    for (let q = 1; q <= updated.totalQuestions; q++) {
      rawTotalScore += updated.pointsPerQuestion[q] ?? 1;
    }
    updated.totalScore = computeEffectiveExamScore(
      rawTotalScore,
      rawTotalScore,
      updated.scaledMaxScore,
    ).maxScore;

    // Keep authored questions synchronized whenever keys, points, question count, or choices count change
    if (
      updates.answerKeys !== undefined ||
      updates.totalQuestions !== undefined ||
      updates.pointsPerQuestion !== undefined ||
      updates.choicesCount !== undefined
    ) {
      const targetCount = Math.max(1, Math.min(100, updated.totalQuestions || 20));
      const choicesLen = updated.choicesCount || 4;
      const validKeys = new Set(Array.from({ length: choicesLen }, (_, i) => normalizeChoiceKey(i)));
      let baseQuestions = buildDefaultQuestionsFromOmrConfig(updated);

      if (updates.totalQuestions !== undefined) {
        if (baseQuestions.length > targetCount) {
          baseQuestions = baseQuestions.slice(0, targetCount);
        } else if (baseQuestions.length < targetCount) {
          const extra = Array.from({ length: targetCount - baseQuestions.length }, (_, idx) => {
            const num = baseQuestions.length + idx + 1;
            const key = (updated.answerKeys[num] || normalizeChoiceKey((num - 1) % choicesLen)).toUpperCase();
            return {
              id: `q-${num}`,
              number: num,
              sectionIndex: 1 as const,
              type: 'single_choice' as const,
              prompt: `ข้อที่ ${num} (${updated.subjectName || 'วิชาทั่วไป'})`,
              choices: Array.from(
                { length: choicesLen },
                (__, cIdx) => `ตัวเลือก ${getChoiceDisplayLabel(updated.choiceLabelType, cIdx)}`,
              ),
              correctChoice: validKeys.has(key) ? key : 'A',
              points: updated.pointsPerQuestion[num] ?? 1,
            };
          });
          baseQuestions = [...baseQuestions, ...extra];
        }
      }

      const syncedQuestions = baseQuestions.map((q) => {
        const key = updated.answerKeys[q.number];
        const pts = updated.pointsPerQuestion[q.number];
        const nextChoices =
          q.type === 'single_choice' || q.type === 'multiple_choice'
            ? Array.from(
                { length: choicesLen },
                (_, cIdx) => q.choices?.[cIdx] || `ตัวเลือก ${getChoiceDisplayLabel(updated.choiceLabelType, cIdx)}`,
              )
            : q.choices;
        const nextCorrect =
          q.type === 'single_choice'
            ? validKeys.has((key || q.correctChoice || '').toUpperCase())
              ? (key || q.correctChoice || 'A').toUpperCase()
              : 'A'
            : q.correctChoice;
        return {
          ...q,
          choices: nextChoices,
          correctChoice: nextCorrect,
          ...(q.type === 'multiple_choice'
            ? { correctChoices: (q.correctChoices || []).filter((k) => validKeys.has(k.toUpperCase())) }
            : {}),
          ...(typeof pts === 'number' ? { points: pts } : {}),
        };
      });
      onChangeConfig(syncQuestionsToOmrConfig(updated, syncedQuestions));
      return;
    }

    onChangeConfig(updated);
  };

  // Current active set key & available sets list
  const currentSet = config.examSet || '01';
  const availableSets = Object.keys(config.examSets || { [currentSet]: config.answerKeys });
  if (!availableSets.includes(currentSet)) {
    availableSets.push(currentSet);
  }
  availableSets.sort();

  // Multi-set operations
  const handleSwitchSet = (targetSet: string) => {
    // 1. Sync current keys into current set map
    const nextExamSets = { ...(config.examSets || {}) };
    nextExamSets[currentSet] = { ...config.answerKeys };

    // 2. Fetch or create keys for target set
    let targetKeys = nextExamSets[targetSet];
    if (!targetKeys) {
      targetKeys = { ...config.answerKeys };
      nextExamSets[targetSet] = targetKeys;
    }

    updateConfig({
      examSet: targetSet,
      answerKeys: targetKeys,
      examSets: nextExamSets,
    });
  };

  const handleAddSet = () => {
    // Auto-generate next set code e.g. 01 -> 02 -> 03
    const nextNum = availableSets.length + 1;
    const nextSetCode = String(nextNum).padStart(2, '0');

    const nextExamSets = { ...(config.examSets || {}) };
    nextExamSets[currentSet] = { ...config.answerKeys };
    // Clone keys from set 01 or current set
    nextExamSets[nextSetCode] = { ...config.answerKeys };

    updateConfig({
      examSet: nextSetCode,
      answerKeys: { ...config.answerKeys },
      examSets: nextExamSets,
    });
    showToast(`เพิ่มชุดข้อสอบ "${nextSetCode}" เรียบร้อยแล้ว`);
  };

  const handleDeleteSet = (setToDelete: string) => {
    if (availableSets.length <= 1) {
      alert('ต้องมีชุดข้อสอบอย่างน้อย 1 ชุด');
      return;
    }
    if (!confirm(`คุณต้องการลบชุดข้อสอบ "${setToDelete}" หรือไม่?`)) return;

    const nextExamSets = { ...(config.examSets || {}) };
    delete nextExamSets[setToDelete];

    const remaining = Object.keys(nextExamSets);
    const fallbackSet = remaining[0] || '01';

    updateConfig({
      examSet: fallbackSet,
      answerKeys: nextExamSets[fallbackSet] || { ...config.answerKeys },
      examSets: nextExamSets,
    });
    showToast(`ลบชุดข้อสอบ "${setToDelete}" เรียบร้อย`);
  };

  const handleCopyFromBaseSet = (sourceSet: string = '01') => {
    const sourceKeys = config.examSets?.[sourceSet] || config.answerKeys;
    const nextExamSets = { ...(config.examSets || {}) };
    nextExamSets[currentSet] = { ...sourceKeys };

    updateConfig({
      answerKeys: { ...sourceKeys },
      examSets: nextExamSets,
    });
    showToast(`คัดลอกเฉลยจากชุด "${sourceSet}" มายังชุด "${currentSet}" แล้ว`);
  };

  const handleShuffleChoices = () => {
    // Scramble / permute choices for anti-cheating variant
    const choices = CHOICE_KEYS_ABCD.slice(0, config.choicesCount);
    const newKeys: Record<number, string> = {};

    for (let q = 1; q <= config.totalQuestions; q++) {
      const originalKey = config.answerKeys[q] || 'A';
      const origIdx = choices.indexOf(originalKey);
      // Shift choice index cyclically + 1
      const newIdx = origIdx >= 0 ? (origIdx + 1) % choices.length : 0;
      newKeys[q] = choices[newIdx];
    }

    const nextExamSets = { ...(config.examSets || {}) };
    nextExamSets[currentSet] = newKeys;

    updateConfig({
      answerKeys: newKeys,
      examSets: nextExamSets,
    });
    showToast(`สลับช้อยส์คำตอบสำหรับชุด "${currentSet}" เพื่อป้องกันการลอกข้อสอบแล้ว`);
  };

  const handleTotalQuestionsChange = (count: number) => {
    const safeCount = Math.max(1, Math.min(100, Math.round(count)));
    if (safeCount === config.totalQuestions) return;

    if (safeCount < config.totalQuestions && Array.isArray(config.questions)) {
      const removedAuthored = config.questions
        .filter((q) => q.number > safeCount)
        .filter((q) => Boolean(q.prompt?.trim()) && !/^ข้อที่\s+\d+\s*\(/.test(q.prompt.trim()));
      if (
        removedAuthored.length > 0 &&
        !window.confirm(
          `การลดจำนวนข้อจาก ${config.totalQuestions} เหลือ ${safeCount} ข้อ จะลบโจทย์ที่พิมพ์ไว้แล้ว ${removedAuthored.length} ข้อท้ายชุด ยืนยันหรือไม่?`,
        )
      ) {
        return;
      }
    }

    const currentKeys = { ...config.answerKeys };
    const currentPoints = { ...config.pointsPerQuestion };
    const choices = CHOICE_KEYS_ABCD.slice(0, config.choicesCount);

    for (let q = 1; q <= safeCount; q++) {
      if (!currentKeys[q]) {
        currentKeys[q] = choices[(q - 1) % choices.length];
      }
      if (currentPoints[q] === undefined) {
        currentPoints[q] = 1;
      }
    }

    updateConfig({
      totalQuestions: safeCount,
      answerKeys: currentKeys,
      pointsPerQuestion: currentPoints,
      layout: safeCount <= 60 ? config.layout : 'single_full',
    });
  };

  const handleAnswerKeySelect = (questionNumber: number, choice: string) => {
    const isMultiMode = Boolean(
      multiKeyEnabledQuestions[questionNumber] ||
      (config.multiAnswerKeys?.[questionNumber] && config.multiAnswerKeys[questionNumber].length > 1)
    );

    if (isMultiMode) {
      const prevMulti = config.multiAnswerKeys?.[questionNumber] || [config.answerKeys[questionNumber] || 'A'];
      let nextMulti: string[];
      if (prevMulti.includes(choice)) {
        nextMulti = prevMulti.length > 1 ? prevMulti.filter((c) => c !== choice) : prevMulti;
      } else {
        nextMulti = [...prevMulti, choice].sort();
      }
      const nextKeys = { ...config.answerKeys, [questionNumber]: nextMulti[0] };
      const nextExamSets = { ...(config.examSets || {}), [currentSet]: nextKeys };
      updateConfig({
        answerKeys: nextKeys,
        examSets: nextExamSets,
        multiAnswerKeys: {
          ...(config.multiAnswerKeys || {}),
          [questionNumber]: nextMulti,
        },
      });
      return;
    }

    const nextKeys = {
      ...config.answerKeys,
      [questionNumber]: choice,
    };
    const nextExamSets = { ...(config.examSets || {}) };
    nextExamSets[currentSet] = nextKeys;
    const nextMultiMap = { ...(config.multiAnswerKeys || {}) };
    delete nextMultiMap[questionNumber];

    updateConfig({
      answerKeys: nextKeys,
      examSets: nextExamSets,
      multiAnswerKeys: nextMultiMap,
    });
  };

  const handleToggleBonusQuestion = (questionNumber: number) => {
    const nextBonus = { ...(config.bonusQuestions || {}) };
    nextBonus[questionNumber] = !nextBonus[questionNumber];
    if (!nextBonus[questionNumber]) delete nextBonus[questionNumber];
    updateConfig({ bonusQuestions: nextBonus });
    showToast(
      nextBonus[questionNumber]
        ? `ตั้งข้อ ${questionNumber} เป็นข้อฟรี (นักเรียนทุกคนได้คะแนนเต็ม)`
        : `ยกเลิกข้อฟรีข้อ ${questionNumber} แล้ว`
    );
  };

  const handleToggleMultiKeyMode = (questionNumber: number) => {
    const currentMulti = config.multiAnswerKeys?.[questionNumber] || [];
    const currentlyActive = Boolean(multiKeyEnabledQuestions[questionNumber] || currentMulti.length > 1);
    if (currentlyActive) {
      setMultiKeyEnabledQuestions((prev) => ({ ...prev, [questionNumber]: false }));
      const nextMultiMap = { ...(config.multiAnswerKeys || {}) };
      delete nextMultiMap[questionNumber];
      updateConfig({ multiAnswerKeys: nextMultiMap });
    } else {
      setMultiKeyEnabledQuestions((prev) => ({ ...prev, [questionNumber]: true }));
      const baseChoice = config.answerKeys[questionNumber] || 'A';
      updateConfig({
        multiAnswerKeys: {
          ...(config.multiAnswerKeys || {}),
          [questionNumber]: [baseChoice],
        },
      });
    }
  };

  const handlePointWeightChange = (questionNumber: number, point: number) => {
    updateConfig({
      pointsPerQuestion: {
        ...config.pointsPerQuestion,
        [questionNumber]: Math.max(0.05, roundScoreTo2Decimals(point)),
      },
    });
  };

  const setAllPointsEqual = (pts: number) => {
    const newPoints: Record<number, number> = {};
    for (let q = 1; q <= config.totalQuestions; q++) {
      newPoints[q] = pts;
    }
    updateConfig({ pointsPerQuestion: newPoints });
    showToast(`ตั้งค่าให้ทุกข้อมีคะแนนเต็ม ${pts} คะแนนเท่ากันแล้ว`);
  };

  const randomizeSampleAnswerKeys = () => {
    const choices = CHOICE_KEYS_ABCD.slice(0, config.choicesCount);
    const newKeys: Record<number, string> = {};
    for (let q = 1; q <= config.totalQuestions; q++) {
      newKeys[q] = choices[Math.floor(Math.random() * choices.length)];
    }
    const nextExamSets = { ...(config.examSets || {}) };
    nextExamSets[currentSet] = newKeys;

    updateConfig({
      answerKeys: newKeys,
      examSets: nextExamSets,
    });
    showToast(`สุ่มเฉลยตัวอย่างสำหรับชุด "${currentSet}" แล้ว`);
  };

  // Exam Bank Modal Handlers
  const handleSaveCurrentToBank = async () => {
    const saved = await saveCloudExamTemplate(
      config,
      {
        title: saveTitle.trim() || config.title,
        academicYear: saveYear,
        term: saveTerm,
        teacherId: effectiveTeacherId,
        teacherName: config.teacherName || effectiveTeacherName,
        workspaceId: workspaceId,
        isSharedToSchool: saveSharedToSchool,
      },
      session,
    );
    const updated = await fetchCloudExamTemplates(workspaceId, effectiveTeacherId);
    setBankTemplates(updated);
    onTemplatesChanged?.();
    showToast(`บันทึกชุดข้อสอบ "${saved.title}" เข้าคลังและซิงค์คลาวด์เรียบร้อยแล้ว`);
  };

  const handleToggleShare = (templateId: string) => {
    const updated = toggleShareExamBankTemplate(templateId, workspaceId);
    setBankTemplates(updated);
    onTemplatesChanged?.();
    showToast('ปรับสถานะการแชร์ข้อสอบเข้าคลังส่วนกลางแล้ว');
  };

  const handleLoadFromBank = (template: ExamBankTemplate) => {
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
      classroomId: template.classroomId ?? null,
      schoolName: template.schoolName || config.schoolName,
      teacherId: template.teacherId || effectiveTeacherId,
      teacherName: template.teacherName || effectiveTeacherName,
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
      shortAnswerStrictness: template.shortAnswerStrictness || config.shortAnswerStrictness,
      postSubmitMessage: template.postSubmitMessage || config.postSubmitMessage,
    };

    updateConfig(loadedConfig);
    setShowExamBankModal(false);
    showToast(`โหลดชุดข้อสอบ "${template.title}" มาใช้งานเรียบร้อยแล้ว`);
  };

  const handleDeleteFromBank = async (templateId: string, title: string) => {
    if (!confirm(`คุณต้องการลบชุดข้อสอบ "${title}" ออกจากคลังใช่หรือไม่?`)) return;
    const remaining = await deleteCloudExamTemplate(templateId, session ?? (workspaceId ? ({ workspace: { id: workspaceId } } as AppSessionContext) : undefined));
    setBankTemplates(remaining);
    onTemplatesChanged?.();
    showToast(`ลบชุดข้อสอบออกจากคลังแล้ว`);
  };

  const handleExportBankFile = () => {
    exportExamBankToJson();
    showToast('ดาวน์โหลดไฟล์สำรองคลังชุดข้อสอบ (.json) สำเร็จ');
  };

  const handleImportBankFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      const res = importExamBankFromJson(content, effectiveTeacherId, config.teacherName || effectiveTeacherName);
      if (res.success) {
        setBankTemplates(getExamBankTemplates());
        showToast(`นำเข้าชุดข้อสอบสำเร็จ ${res.count} รายการ`);
      } else {
        alert(res.error || 'นำเข้าไฟล์ไม่สำเร็จ');
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadSampleSheet = () => {
    const canvas = generateSyntheticFilledSheet(config, {
      rollNumber: Math.floor(1 + Math.random() * 25),
      accuracyRate: 0.85,
    });
    const link = document.createElement('a');
    link.download = `OMR-Sample-${config.subjectName || 'Exam'}-Set${config.examSet || '01'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const choiceKeys = CHOICE_KEYS_ABCD.slice(0, config.choicesCount);

  // Filter templates for Exam Bank Modal
  const filteredTemplates = bankTemplates.filter((t) => {
    const matchSearch =
      t.title.toLowerCase().includes(bankSearch.toLowerCase()) ||
      t.subjectName.toLowerCase().includes(bankSearch.toLowerCase()) ||
      (t.teacherName && t.teacherName.toLowerCase().includes(bankSearch.toLowerCase())) ||
      (t.schoolName && t.schoolName.toLowerCase().includes(bankSearch.toLowerCase()));
    const matchYear = bankYearFilter === 'all' || t.academicYear === bankYearFilter;
    const matchSubject =
      bankSubjectFilter === 'all' ||
      t.subjectName.toLowerCase().includes(bankSubjectFilter.toLowerCase());
    const matchScope =
      bankScope === 'my_exams'
        ? t.teacherId === effectiveTeacherId || !t.teacherId
        : t.isSharedToSchool === true;
    return matchSearch && matchYear && matchSubject && matchScope;
  });

  const uniqueYears = Array.from(new Set(bankTemplates.map((t) => t.academicYear || '2568'))).sort().reverse();

  const applyQuickPreset = (preset: {
    totalQuestions: number;
    layout: AnswerSheetLayout;
    choicesCount: 3 | 4 | 5;
    choiceLabelType: ChoiceLabelType;
    label: string;
  }) => {
    const choices = CHOICE_KEYS_ABCD.slice(0, preset.choicesCount);
    const newKeys: Record<number, string> = {};
    const newPoints: Record<number, number> = {};
    for (let q = 1; q <= preset.totalQuestions; q++) {
      newKeys[q] = config.answerKeys[q] || choices[(q - 1) % choices.length];
      newPoints[q] = config.pointsPerQuestion[q] ?? 1;
    }

    const currentSet = config.examSet || '01';
    const nextExamSets = { ...(config.examSets || {}) };
    nextExamSets[currentSet] = newKeys;

    updateConfig({
      totalQuestions: preset.totalQuestions,
      layout: preset.layout,
      choicesCount: preset.choicesCount,
      choiceLabelType: preset.choiceLabelType,
      answerKeys: newKeys,
      pointsPerQuestion: newPoints,
      examSets: nextExamSets,
    });

    setActiveSubTab('preview');
    showToast(`ปรับเป็นแม่แบบ "${preset.label}" เรียบร้อย พร้อมสั่งพิมพ์ได้ทันที`);
  };

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="no-print print:hidden omr-no-print fixed top-4 right-4 z-50 flex items-center gap-2 rounded-2xl bg-[#1C342B] px-4 py-3 text-xs font-bold text-white shadow-xl animate-in slide-in-from-top-2">
          <CheckCircle2 size={16} className="text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Compact Soft Bento Preset & Subtab Bar when embedded in Unified Shell */}
      {embeddedInUnifiedShell ? (
        <div className="print:hidden omr-no-print exam-bento-card p-3.5 space-y-3">
          {/* Linked Question Count + Non-Destructive Paper Size Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div
                title="ซิงก์ตรงกับจำนวนข้อในแท็บ 1. เตรียมข้อสอบ"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#bfe0cd] bg-[#eaf5ef] px-3 text-xs font-extrabold text-[#1c573d]"
              >
                <span>จำนวนข้อตามชุดสอบ:</span>
                <select
                  aria-label="จำนวนข้อสอบของกระดาษคำตอบ"
                  value={
                    [10, 15, 20, 25, 30, 40, 50, 60, 100].includes(config.totalQuestions)
                      ? config.totalQuestions
                      : 'custom'
                  }
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) handleTotalQuestionsChange(v);
                  }}
                  className="cursor-pointer bg-transparent font-extrabold text-[#1c573d] outline-none"
                >
                  {[10, 15, 20, 25, 30, 40, 50, 60, 100].map((n) => (
                    <option key={n} value={n}>
                      {n} ข้อ
                    </option>
                  ))}
                  {![10, 15, 20, 25, 30, 40, 50, 60, 100].includes(config.totalQuestions) ? (
                    <option value="custom">{config.totalQuestions} ข้อ</option>
                  ) : null}
                </select>
              </div>

              <div className="inline-flex items-center gap-1 rounded-full border border-[#e5e8e1] bg-[#fafbf9] p-0.5 text-xs font-bold">
                <span className="pl-2.5 pr-1 text-[11px] font-bold text-[#5c6861]">ขนาดกระดาษ:</span>
                <button
                  type="button"
                  disabled={config.totalQuestions > 60}
                  title={
                    config.totalQuestions > 60
                      ? 'กระดาษครึ่ง A4 รองรับได้สูงสุด 60 ข้อ'
                      : 'ประหยัดกระดาษ 2 ชุดต่อ A4 1 แผ่น (จำนวนข้อไม่เปลี่ยน)'
                  }
                  onClick={() => updateConfig({ layout: 'eco_half' })}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    config.layout === 'eco_half'
                      ? 'bg-[#2f7d5b] text-white'
                      : 'text-[#5c6861] hover:text-[#1f2924]'
                  }`}
                >
                  ครึ่งแผ่น A4 (2 ใบ/แผ่น)
                </button>
                <button
                  type="button"
                  title="กระดาษคำตอบเต็มแผ่น A4 (จำนวนข้อไม่เปลี่ยน)"
                  onClick={() => updateConfig({ layout: 'single_full' })}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition ${
                    config.layout !== 'eco_half'
                      ? 'bg-[#2f7d5b] text-white'
                      : 'text-[#5c6861] hover:text-[#1f2924]'
                  }`}
                >
                  เต็มแผ่น A4 (1 ใบ/แผ่น)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownloadSampleSheet}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#4c5751] hover:bg-[#f4f6f1]"
                title="ดาวน์โหลดภาพตัวอย่างกระดาษที่ฝนแล้วเพื่อนำไปทดลองสแกน"
              >
                <Download size={13} aria-hidden="true" />
                <span>ตัวอย่างฝน</span>
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-4 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105"
              >
                <Printer size={13} aria-hidden="true" />
                <span>พิมพ์กระดาษ A4</span>
              </button>
            </div>
          </div>

          {/* Clean Subtab Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eff1ec] pt-2.5">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-full bg-[#f2f4ef] p-1">
              <button
                type="button"
                onClick={() => setActiveSubTab('preview')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold transition ${
                  activeSubTab === 'preview'
                    ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <FileText size={13} aria-hidden="true" />
                <span>ตัวอย่าง &amp; พิมพ์ A4</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('settings')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold transition ${
                  activeSubTab === 'settings'
                    ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <Sliders size={13} aria-hidden="true" />
                <span>ปรับหัวกระดาษ &amp; QR</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('answer_key')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold transition ${
                  activeSubTab === 'answer_key'
                    ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <Check size={13} aria-hidden="true" />
                <span>ชุดข้อสอบหลายชุด ({availableSets.length} ชุด) &amp; ข้อฟรี</span>
              </button>
            </div>

            <span className="text-[11px] font-semibold text-[#75827a]">
              {config.totalQuestions} ข้อ · {config.totalScore} คะแนน · บันทึกล่าสุด {lastSavedTime}
            </span>
          </div>
        </div>
      ) : (
      <>
      {/* 1-Click Express Presets Bar for Non-Tech Teachers */}
      <div className="rounded-3xl border-2 border-[#DCE3D7] bg-gradient-to-r from-[#E9F0EA]/80 via-[#FAFBF8] to-[#E9F0EA]/60 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#2F7D5B] text-white shadow-xs">
              <Sparkles size={16} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-[#1C342B]">
                  แม่แบบกระดาษคำตอบสำเร็จรูป (1 คลิกพร้อมพิมพ์ทันที)
                </h3>
                <span className="rounded-full bg-[#E9F0EA] px-2.5 py-0.5 text-[10px] font-black text-[#2F7D5B] border border-[#DCE3D7]">
                  สำหรับคุณครู
                </span>
              </div>
              <p className="text-xs font-bold text-[#5A6F64] mt-0.5">
                เลือกจำนวนข้อที่ต้องการ ระบบจะปรับขนาดและเตรียมกระดาษให้พร้อมสั่งพิมพ์ทันที
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Preset 20 Q */}
          <button
            type="button"
            onClick={() => applyQuickPreset({
              totalQuestions: 20,
              layout: 'eco_half',
              choicesCount: 4,
              choiceLabelType: 'THAI',
              label: '20 ข้อ ก-ง (ครึ่ง A4 ยอดนิยม)',
            })}
            className="group relative flex flex-col justify-between rounded-2xl border-2 border-[#DCE3D7] bg-white p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-[#2F7D5B] hover:shadow-md active:scale-[0.98]"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-[#2F7D5B] border border-emerald-200">
                  ครึ่ง A4 (1 แผ่นได้ 2 ชุด)
                </span>
                <span className="text-xs font-black text-[#5A6F64] group-hover:text-[#2F7D5B]">20 ข้อ</span>
              </div>
              <p className="font-black text-sm text-[#1C342B] mt-2 group-hover:text-[#2F7D5B] inline-flex items-center gap-1.5">
                <Layers size={14} className="text-[#2F7D5B]" aria-hidden="true" />
                <span>20 ข้อ (ประหยัดกระดาษ)</span>
              </p>
              <p className="text-[11px] font-medium text-[#5A6F64] mt-1">
                ก ข ค ง · ตัวหนังสือใหญ่ ประหยัดงบถ่ายเอกสาร
              </p>
            </div>
            <div className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE3D7] bg-[#E9F0EA]/70 py-1.5 text-xs font-black text-[#1C342B] group-hover:bg-[#2F7D5B] group-hover:text-white group-hover:border-[#2F7D5B] transition shadow-2xs">
              <Zap size={13} aria-hidden="true" />
              <span>เลือกแม่แบบนี้</span>
              <ChevronRight size={13} />
            </div>
          </button>

          {/* Preset 30 Q */}
          <button
            type="button"
            onClick={() => applyQuickPreset({
              totalQuestions: 30,
              layout: 'single_full',
              choicesCount: 4,
              choiceLabelType: 'THAI',
              label: '30 ข้อ ก-ง (กลางภาคมาตรฐาน)',
            })}
            className="group relative flex flex-col justify-between rounded-2xl border-2 border-[#DCE3D7] bg-white p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-[#2F7D5B] hover:shadow-md active:scale-[0.98]"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-sky-50 px-2 py-0.5 text-[10px] font-black text-[#2D72A3] border border-sky-200">
                  มาตรฐานกลางภาค
                </span>
                <span className="text-xs font-black text-[#5A6F64] group-hover:text-[#2F7D5B]">30 ข้อ</span>
              </div>
              <p className="font-black text-sm text-[#1C342B] mt-2 group-hover:text-[#2F7D5B] inline-flex items-center gap-1.5">
                <BookOpen size={14} className="text-[#2D72A3]" aria-hidden="true" />
                <span>30 ข้อ (กลางภาค)</span>
              </p>
              <p className="text-[11px] font-medium text-[#5A6F64] mt-1">
                ก ข ค ง · วงกลมใหญ่ ฝนง่าย ตรวจแม่นยำสูง
              </p>
            </div>
            <div className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE3D7] bg-[#E9F0EA]/70 py-1.5 text-xs font-black text-[#1C342B] group-hover:bg-[#2F7D5B] group-hover:text-white group-hover:border-[#2F7D5B] transition shadow-2xs">
              <Zap size={13} aria-hidden="true" />
              <span>เลือกแม่แบบนี้</span>
              <ChevronRight size={13} />
            </div>
          </button>

          {/* Preset 60 Q */}
          <button
            type="button"
            onClick={() => applyQuickPreset({
              totalQuestions: 60,
              layout: 'single_full',
              choicesCount: 4,
              choiceLabelType: 'THAI',
              label: '60 ข้อ ก-ง (ปลายภาค 2 คอลัมน์)',
            })}
            className="group relative flex flex-col justify-between rounded-2xl border-2 border-[#DCE3D7] bg-white p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-[#2F7D5B] hover:shadow-md active:scale-[0.98]"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-violet-50 px-2 py-0.5 text-[10px] font-black text-[#6B63B5] border border-violet-200">
                  ปลายภาค 2 คอลัมน์
                </span>
                <span className="text-xs font-black text-[#5A6F64] group-hover:text-[#2F7D5B]">60 ข้อ</span>
              </div>
              <p className="font-black text-sm text-[#1C342B] mt-2 group-hover:text-[#2F7D5B] inline-flex items-center gap-1.5">
                <Target size={14} className="text-[#6B63B5]" aria-hidden="true" />
                <span>60 ข้อ (ปลายภาค)</span>
              </p>
              <p className="text-[11px] font-medium text-[#5A6F64] mt-1">
                ก ข ค ง · แบ่ง 2 คอลัมน์ ครบจบใน A4 1 แผ่น
              </p>
            </div>
            <div className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE3D7] bg-[#E9F0EA]/70 py-1.5 text-xs font-black text-[#1C342B] group-hover:bg-[#2F7D5B] group-hover:text-white group-hover:border-[#2F7D5B] transition shadow-2xs">
              <Zap size={13} aria-hidden="true" />
              <span>เลือกแม่แบบนี้</span>
              <ChevronRight size={13} />
            </div>
          </button>

          {/* Preset 100 Q */}
          <button
            type="button"
            onClick={() => applyQuickPreset({
              totalQuestions: 100,
              layout: 'single_full',
              choicesCount: 4,
              choiceLabelType: 'THAI',
              label: '100 ข้อ ก-ง (สอบระดับชั้น 4 คอลัมน์)',
            })}
            className="group relative flex flex-col justify-between rounded-2xl border-2 border-[#DCE3D7] bg-white p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-[#2F7D5B] hover:shadow-md active:scale-[0.98]"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-amber-50 px-2 py-0.5 text-[10px] font-black text-[#D98B26] border border-amber-200">
                  วัดผลใหญ่ 4 คอลัมน์
                </span>
                <span className="text-xs font-black text-[#5A6F64] group-hover:text-[#2F7D5B]">100 ข้อ</span>
              </div>
              <p className="font-black text-sm text-[#1C342B] mt-2 group-hover:text-[#2F7D5B] inline-flex items-center gap-1.5">
                <Award size={14} className="text-[#D98B26]" aria-hidden="true" />
                <span>100 ข้อ (วัดผลใหญ่)</span>
              </p>
              <p className="text-[11px] font-medium text-[#5A6F64] mt-1">
                ก ข ค ง · 4 คอลัมน์ มาตรฐานสอบรวม/ระดับชั้น
              </p>
            </div>
            <div className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE3D7] bg-[#E9F0EA]/70 py-1.5 text-xs font-black text-[#1C342B] group-hover:bg-[#2F7D5B] group-hover:text-white group-hover:border-[#2F7D5B] transition shadow-2xs">
              <Zap size={13} aria-hidden="true" />
              <span>เลือกแม่แบบนี้</span>
              <ChevronRight size={13} />
            </div>
          </button>
        </div>
      </div>

      {/* Subtab Navigation & Quick Action Bar */}
      <div className="print:hidden omr-no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-3xl border-2 border-slate-200/90 bg-white p-3 sm:p-4 shadow-sm">
        {/* Left: Step Subtabs */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 px-1">
            <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-500">
              โหมดการตั้งค่ากระดาษคำตอบ:
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSubTab('settings')}
              className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-black transition-all active:scale-95 ${
                activeSubTab === 'settings'
                  ? 'border-2 border-slate-900 bg-slate-950 text-white shadow-md ring-2 ring-cyan-500/20'
                  : 'border-2 border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-cyan-400 hover:text-cyan-800 hover:bg-cyan-50/30 hover:shadow-xs'
              }`}
            >
              <Sliders size={15} className={activeSubTab === 'settings' ? 'text-cyan-400' : 'text-slate-400'} />
              <span>1. ตั้งค่าหัวกระดาษ & QR</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('answer_key')}
              className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-black transition-all active:scale-95 ${
                activeSubTab === 'answer_key'
                  ? 'border-2 border-slate-900 bg-slate-950 text-white shadow-md ring-2 ring-cyan-500/20'
                  : 'border-2 border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-cyan-400 hover:text-cyan-800 hover:bg-cyan-50/30 hover:shadow-xs'
              }`}
            >
              <Check size={15} className={activeSubTab === 'answer_key' ? 'text-cyan-400' : 'text-slate-400'} />
              <span>2. เฉลย & ชุดข้อสอบ ({availableSets.length} ชุด)</span>
              <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                activeSubTab === 'answer_key' ? 'bg-cyan-500/20 text-cyan-300' : 'bg-slate-100 text-slate-700'
              }`}>
                {config.totalQuestions} ข้อ
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('preview')}
              className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-black transition-all active:scale-95 ${
                activeSubTab === 'preview'
                  ? 'border-2 border-slate-900 bg-slate-950 text-white shadow-md ring-2 ring-cyan-500/20'
                  : 'border-2 border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-cyan-400 hover:text-cyan-800 hover:bg-cyan-50/30 hover:shadow-xs'
              }`}
            >
              <FileText size={15} className={activeSubTab === 'preview' ? 'text-cyan-400' : 'text-slate-400'} />
              <span>3. ดูตัวอย่าง & สั่งพิมพ์ A4</span>
            </button>
          </div>
        </div>

        {/* Right: Action Buttons Group */}
        <div className="space-y-1.5 lg:border-l lg:border-slate-200 lg:pl-4">
          <div className="flex items-center gap-2 px-1">
            <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-500">
              ปุ่มคำสั่งด่วน:
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Exam Bank Archive Button */}
            <button
              type="button"
              onClick={() => {
                setBankTemplates(getExamBankTemplates());
                setSaveTitle(config.title || '');
                setShowExamBankModal(true);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border-2 border-indigo-200 bg-indigo-50/90 px-3.5 text-xs font-black text-indigo-800 shadow-2xs hover:bg-indigo-100 hover:border-indigo-300 transition active:scale-95"
              title="เปิดคลังชุดข้อสอบ จัดเก็บหรือนำชุดข้อสอบปีเก่ามาใช้ใหม่"
            >
              <FolderArchive size={15} className="text-indigo-600" />
              <span>คลังชุดข้อสอบ ({bankTemplates.length})</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadSampleSheet}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border-2 border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 hover:border-slate-300 transition active:scale-95"
              title="ดาวน์โหลดภาพตัวอย่างกระดาษที่ฝนแล้วเพื่อนำไปทดลองสแกน"
            >
              <Download size={14} className="text-slate-500" />
              <span>ดาวน์โหลดตัวอย่างฝน</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-slate-900 px-4 text-xs font-black text-white shadow-xs hover:bg-slate-800 transition active:scale-95"
            >
              <Printer size={14} className="text-amber-400" />
              <span>สั่งพิมพ์ (Print A4)</span>
            </button>

            <button
              type="button"
              onClick={onStartScanning}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border-2 border-emerald-600 bg-gradient-to-r from-emerald-600 to-teal-600 px-4 text-xs font-black text-white shadow-md hover:from-emerald-500 hover:to-teal-500 transition active:scale-95"
            >
              <Play size={14} />
              <span>สแกนตรวจข้อสอบ</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>
      </>
      )}

      {/* Subtab 1: Settings Form */}
      {activeSubTab === 'settings' && (
        <div className="print:hidden omr-no-print grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            {/* Exam Information Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <FileText size={16} className="text-cyan-600" />
                ข้อมูลหัวกระดาษคำตอบ & รหัสข้อสอบ
              </h3>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
                <div>
                  <span className="block text-xs font-extrabold text-[#1c573d]">
                    โหมดกระดาษคำตอบเปล่ากลาง (ไม่ระบุวิชา / วันที่ / เทอม)
                  </span>
                  <span className="mt-0.5 block text-[11px] font-medium text-[#4c6255]">
                    เว้นว่างช่องวิชา วันที่ ภาคเรียน ห้องเรียน และคะแนนเต็ม เพื่อพิมพ์สำรองใช้ได้ทุกวิชา
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(config.blankHeader)}
                  onChange={(e) =>
                    updateConfig({
                      blankHeader: e.target.checked,
                      ...(e.target.checked ? { showQrCode: false } : { showQrCode: true }),
                    })
                  }
                  className="h-4 w-4 shrink-0 accent-[#2f7d5b]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ชื่อการสอบ / แบบทดสอบ
                  </label>
                  <input
                    type="text"
                    value={config.title}
                    onChange={(e) => updateConfig({ title: e.target.value })}
                    className="w-full rounded-xl border-2 border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-bold text-slate-800 transition focus:border-cyan-500 focus:bg-white focus:ring-2 focus:ring-cyan-100 outline-none shadow-2xs"
                    placeholder="เช่น แบบทดสอบวัดผลสัมฤทธิ์ปลายภาคเรียนที่ 1/2568"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ชื่อรายวิชา</label>
                  <input
                    type="text"
                    value={config.subjectName}
                    onChange={(e) => updateConfig({ subjectName: e.target.value })}
                    className="w-full rounded-xl border-2 border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-bold text-slate-800 transition focus:border-cyan-500 focus:bg-white focus:ring-2 focus:ring-cyan-100 outline-none shadow-2xs"
                    placeholder="เช่น วิทยาศาสตร์และเทคโนโลยี"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">วันที่สอบ</label>
                  <ThaiDatePicker
                    value={config.examDate}
                    onValueChange={(value) => updateConfig({ examDate: value })}
                    className="h-10 px-3 text-xs font-bold"
                  />
                </div>

                {/* Academic Year & Semester for Archive */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ปีการศึกษา (Academic Year)</label>
                  <input
                    type="text"
                    value={config.academicYear || '2568'}
                    onChange={(e) => updateConfig({ academicYear: e.target.value })}
                    className="w-full rounded-xl border-2 border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-bold text-slate-800 transition focus:border-cyan-500 focus:bg-white focus:ring-2 focus:ring-cyan-100 outline-none shadow-2xs"
                    placeholder="เช่น 2568"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ภาคเรียน (Term / Semester)</label>
                  <select
                    value={config.term || '1'}
                    onChange={(e) => updateConfig({ term: e.target.value })}
                    className="w-full rounded-xl border-2 border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-bold text-slate-800 transition focus:border-cyan-500 focus:bg-white focus:ring-2 focus:ring-cyan-100 outline-none shadow-2xs"
                  >
                    <option value="1">ภาคเรียนที่ 1</option>
                    <option value="2">ภาคเรียนที่ 2</option>
                    <option value="summer">ภาคฤดูร้อน (Summer)</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ชื่อโรงเรียน / สถานศึกษา (School Name)
                  </label>
                  <input
                    type="text"
                    value={config.schoolName || ''}
                    onChange={(e) => updateConfig({ schoolName: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-800 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 outline-none"
                    placeholder="เช่น โรงเรียน ClassCare 360 (หรือเว้นว่างเพื่อใช้ชื่อสถานศึกษามาตรฐาน)"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ครูผู้สอน / ผู้ออกข้อสอบ (Teacher ID & Name)
                  </label>
                  <div className="relative">
                    <User size={14} className="absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={config.teacherName ?? effectiveTeacherName}
                      onChange={(e) => updateConfig({ teacherName: e.target.value, teacherId: effectiveTeacherId })}
                      className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-2 text-xs font-bold text-slate-800 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 outline-none"
                      placeholder="เช่น ครูภูรินัฐ กุลพบุรี"
                    />
                  </div>
                </div>

                {/* Universal Room vs Specific Room */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    การระบุห้องเรียนบนหัวกระดาษคำตอบ
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => updateConfig({ isUniversalRoom: true, roomName: '' })}
                      className={`flex flex-col text-left rounded-xl p-3 border transition ${
                        config.isUniversalRoom !== false
                          ? 'border-2 border-cyan-600 bg-cyan-50/80 shadow-2xs font-bold text-cyan-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-xs font-black flex items-center gap-1.5">
                        <Globe size={13} className="text-[#2F7D5B]" aria-hidden="true" />
                        <span>กระดาษคำตอบกลาง (ใช้ได้ทุกห้อง)</span>
                      </span>
                      <span className="text-[11px] text-slate-500 font-normal mt-0.5">
                        ไม่พิมพ์ชื่อห้องลงบนหัวกระดาษ ให้นักเรียนกรอกห้องและเลขที่ด้วยตนเอง (แนะนำสำหรับพิมพ์แจกทุกชั้น)
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => updateConfig({ isUniversalRoom: false })}
                      className={`flex flex-col text-left rounded-xl p-3 border transition ${
                        config.isUniversalRoom === false
                          ? 'border-2 border-cyan-600 bg-cyan-50/80 shadow-2xs font-bold text-cyan-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-xs font-black flex items-center gap-1.5">
                        <School size={13} className="text-[#2D72A3]" aria-hidden="true" />
                        <span>ระบุห้องเรียนเฉพาะ</span>
                      </span>
                      <span className="text-[11px] text-slate-500 font-normal mt-0.5">
                        พิมพ์ชื่อห้องเรียนลงบนหัวกระดาษ เหมาะสำหรับการสอบเฉพาะห้อง
                      </span>
                    </button>
                  </div>

                  {config.isUniversalRoom === false && (
                    <div className="mt-2.5">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        ระบุชื่อชั้น / ห้องเรียนที่จะพิมพ์ลงกระดาษ
                      </label>
                      <input
                        type="text"
                        value={config.roomName || ''}
                        onChange={(e) => updateConfig({ roomName: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-800 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 outline-none"
                        placeholder="เช่น ประถมศึกษาปีที่ 5/1 หรือ ม.3/2"
                      />
                    </div>
                  )}
                </div>

                {/* QR Code Machine Recognition Box */}
                <div className="sm:col-span-2 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <QrCode size={16} className="text-indigo-600" />
                      <span className="text-xs font-black text-indigo-950">
                        QR Code หัวกระดาษสำหรับระบบตรวจอัตโนมัติ
                      </span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showQrCode !== false}
                        onChange={(e) => updateConfig({ showQrCode: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                    </label>
                  </div>
                  <p className="text-[11px] text-indigo-800 leading-relaxed font-normal">
                    ระบบจะสร้าง QR Code เฉพาะของข้อสอบชุดนี้ (เข้ารหัส: รหัสการสอบ, ชุดข้อสอบ เช่น <strong>ชุด {currentSet}</strong>, วิชา, และจำนวนข้อ)
                    เพื่อให้กล้องสแกนตรวจจับชุดข้อสอบได้อัตโนมัติ 100% ไม่ต้องเลือกชุดด้วยมือ
                  </p>
                </div>

                {/* Official Theme Color Selector */}
                <div className="sm:col-span-2 pt-1 border-t border-slate-100">
                  <label className="block text-xs font-bold text-slate-700 mb-2">
                    ธีมสีกระดาษคำตอบแบบมาตรฐานทางการ
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      {
                        key: 'slate' as const,
                        name: 'มินิมอล ขาว-ดำ (แนะนำ)',
                        desc: 'เรียบง่าย สะอาดตา ประหยัดหมึก',
                        color: 'bg-slate-900',
                        border: 'border-slate-900',
                      },
                      {
                        key: 'navy' as const,
                        name: 'น้ำเงินสุภาพ (Navy)',
                        desc: 'โทนสีน้ำเงิน เรียบร้อย สบายตา',
                        color: 'bg-blue-900',
                        border: 'border-blue-900',
                      },
                      {
                        key: 'burgundy' as const,
                        name: 'แดงเลือดหมู (Burgundy)',
                        desc: 'สีคลาสสิก สไตล์ข้อสอบวัดผล',
                        color: 'bg-[#701a2b]',
                        border: 'border-[#701a2b]',
                      },
                      {
                        key: 'emerald' as const,
                        name: 'เขียวธรรมชาติ (Emerald)',
                        desc: 'โทนเขียว สบายตา ไม่ฉูดฉาด',
                        color: 'bg-emerald-800',
                        border: 'border-emerald-800',
                      },
                    ].map((t) => {
                      const isSelected = (config.themeColor || 'slate') === t.key;
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => updateConfig({ themeColor: t.key })}
                          className={`flex flex-col text-left rounded-xl p-2.5 border transition ${
                            isSelected
                              ? `border-2 ${t.border} bg-slate-50 shadow-2xs font-black`
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className={`inline-block h-3.5 w-3.5 rounded-full ${t.color}`} />
                            <span className="text-xs text-slate-900 font-bold">{t.name}</span>
                          </div>
                          <span className="text-[10px] text-slate-500">{t.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Layout & Format Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <Sliders size={16} className="text-cyan-600" />
                โครงสร้างกระดาษคำตอบ
              </h3>

              {/* Total Questions Preset Buttons */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  จำนวนข้อสอบ (ซิงก์กับหน้าเตรียมข้อสอบอัตโนมัติ)
                </label>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                  {[10, 15, 20, 30, 40, 50, 60].map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => handleTotalQuestionsChange(count)}
                      className={`flex flex-col items-center justify-center rounded-xl p-2 text-xs font-black transition ${
                        config.totalQuestions === count
                          ? 'border-2 border-cyan-600 bg-cyan-50 text-cyan-900 shadow-2xs'
                          : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-base font-black">{count}</span>
                      <span className="text-[10px] font-semibold text-slate-500">ข้อ</span>
                    </button>
                  ))}
                  <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-1.5">
                    <input
                      aria-label="ระบุจำนวนข้อสอบกำหนดเอง"
                      type="number"
                      min={1}
                      max={100}
                      value={customCountDraft ?? String(config.totalQuestions)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setCustomCountDraft(raw);
                        const num = Number(raw);
                        if (raw.trim() && Number.isFinite(num) && num >= 1) {
                          handleTotalQuestionsChange(num);
                        }
                      }}
                      onBlur={() => setCustomCountDraft(null)}
                      className="w-full rounded-lg border border-slate-200 bg-white py-1 text-center text-sm font-black text-slate-900 outline-none focus:border-cyan-600"
                    />
                    <span className="mt-0.5 text-[10px] font-semibold text-slate-500">กำหนดเอง</span>
                  </div>
                </div>
              </div>

              {/* Choice Count & Label Format */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-2">
                    จำนวนตัวเลือกต่อข้อ
                  </label>
                  <div className="flex gap-2">
                    {[
                      { count: 4, label: '4 ตัวเลือก (มาตรฐาน)' },
                      { count: 5, label: '5 ตัวเลือก' },
                    ].map((item) => (
                      <button
                        key={item.count}
                        type="button"
                        onClick={() => updateConfig({ choicesCount: item.count as 4 | 5 })}
                        className={`flex-1 rounded-xl p-2.5 text-xs font-black transition text-center ${
                          config.choicesCount === item.count
                            ? 'border-2 border-cyan-600 bg-cyan-50 text-cyan-900 shadow-2xs'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-2">
                    รูปแบบตัวอักษรในวงกลม
                  </label>
                  <div className="flex gap-2">
                    {[
                      { type: 'ABCD' as ChoiceLabelType, label: 'A B C D' },
                      { type: 'THAI' as ChoiceLabelType, label: 'ก ข ค ง' },
                    ].map((item) => (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => updateConfig({ choiceLabelType: item.type })}
                        className={`flex-1 rounded-xl p-2.5 text-xs font-black transition text-center ${
                          config.choiceLabelType === item.type
                            ? 'border-2 border-cyan-600 bg-cyan-50 text-cyan-900 shadow-2xs'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Student Identification Style */}
              <div className="pt-2">
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  การระบุตัวตนบนกระดาษคำตอบ
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      format: 'roll_number' as StudentIdFormat,
                      title: 'มีช่องฝนเลขที่ (01 - 99)',
                      desc: 'แนะนำสำหรับนักเรียนในห้อง ตรวจจับและจับคู่รายชื่ออัตโนมัติ',
                    },
                    {
                      format: 'student_code' as StudentIdFormat,
                      title: 'รหัสประจำตัว 5 หลัก',
                      desc: 'ช่องฝนเลข 5 หลัก สำหรับระบบทะเบียนโรงเรียนทางการ',
                    },
                    {
                      format: 'none' as StudentIdFormat,
                      title: 'ไม่มีช่องฝนรหัส',
                      desc: 'เหมาะสำหรับแบบทดสอบนิรนาม สอบควิซ หรือกรอกชื่อด้วยลายมือ',
                    },
                  ].map((item) => (
                    <button
                      key={item.format}
                      type="button"
                      onClick={() => updateConfig({ studentIdFormat: item.format })}
                      className={`flex flex-col text-left rounded-xl p-3 border transition ${
                        config.studentIdFormat === item.format
                          ? 'border-2 border-cyan-600 bg-cyan-50/70 shadow-2xs'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-xs font-black text-slate-900">{item.title}</span>
                      <span className="text-[11px] text-slate-500 mt-1">{item.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Eco Half Page Layout Option */}
              {config.totalQuestions <= 60 && (
                <div className="pt-2">
                  <label className="block text-xs font-bold text-slate-700 mb-2">
                    รูปแบบการจัดวางหน้าพิมพ์
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => updateConfig({ layout: 'single_full' })}
                      className={`p-3 rounded-xl border text-left transition ${
                        config.layout === 'single_full'
                          ? 'border-2 border-cyan-600 bg-cyan-50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <span className="text-xs font-black text-slate-900 block">เต็มแผ่น A4 (Standard)</span>
                      <span className="text-[11px] text-slate-500">1 ชุดต่อ 1 แผ่น ตัวหนังสือใหญ่ชัดเจน</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateConfig({ layout: 'eco_half' })}
                      className={`p-3 rounded-xl border text-left transition ${
                        config.layout === 'eco_half'
                          ? 'border-2 border-emerald-600 bg-emerald-50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <span className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                        <Layers size={13} className="text-emerald-600" />
                        ประหยัดกระดาษ 2-in-1 (Eco Saver)
                      </span>
                      <span className="text-[11px] text-slate-500">ปริ้นต์ 1 แผ่น A4 ได้ 2 ชุด ประหยัดงบ 50%</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Quick Preview Thumbnail */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  ภาพจำลองกระดาษคำตอบ (ชุด {currentSet})
                </h3>
                <span className="text-[11px] font-bold text-cyan-700 bg-cyan-50 px-2 py-0.5 rounded">
                  {config.totalQuestions} ข้อ • รวม {config.totalScore} คะแนน
                </span>
              </div>

              {/* Scaled Mini Preview */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 p-2 shadow-inner">
                <div className="origin-top scale-[0.45] w-[210mm] pointer-events-none mb-[-140%]">
                  <PrintableAnswerSheet config={config} schoolName={workspaceName} isMiniPreview={true} />
                </div>
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('preview')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2 text-xs font-black text-slate-700 hover:bg-slate-50 transition"
                >
                  <FileText size={13} />
                  เปิดดูขนาดเต็ม & พิมพ์
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('answer_key')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2 text-xs font-black text-white hover:bg-slate-800 transition"
                >
                  <Check size={13} />
                  ไปกำหนดเฉลยต่อ
                  <ChevronRight size={13} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subtab 2: Answer Key & Multi-Set Management */}
      {activeSubTab === 'answer_key' && (
        <div className="print:hidden omr-no-print space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            {/* Auto-save Status Banner & Quick Help */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-emerald-50 via-teal-50 to-cyan-50 border border-emerald-200/80 p-3.5 shadow-2xs">
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white shadow-2xs">
                  <CheckCircle2 size={18} />
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs sm:text-sm font-black text-emerald-950">
                      บันทึกเฉลยอัตโนมัติแล้ว (Auto-Saved)
                    </h4>
                    <span className="rounded-full bg-emerald-200/70 px-2 py-0.5 text-[10px] font-black text-emerald-900 border border-emerald-300">
                      จำค่าล่าสุด {lastSavedTime} น.
                    </span>
                  </div>
                  <p className="text-[11px] font-bold text-emerald-800 mt-0.5">
                    ทุกครั้งที่คุณครูกดเลือกวงกลม ก ข ค ง หรือปรับคะแนน ระบบจะบันทึกทันที ปิดหน้าต่างก็ไม่หาย
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickPasteModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE3D7] bg-white px-3 py-1.5 text-xs font-black text-[#1C342B] shadow-2xs hover:bg-[#F6F7F3] transition active:scale-95"
                  title="ก๊อปปี้เฉลยมาวางรวดเดียว เช่น ก ข ค ง หรือ ABCD"
                >
                  <ClipboardList size={14} className="text-[#2F7D5B]" />
                  <span>วางเฉลยรวดเดียว (เช่น กขคง...)</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    await saveCloudExamTemplate(
                      config,
                      {
                        workspaceId,
                        teacherId: effectiveTeacherId,
                        teacherName: effectiveTeacherName,
                      },
                      session,
                    );
                    const updated = await fetchCloudExamTemplates(workspaceId, effectiveTeacherId);
                    setBankTemplates(updated);
                    onTemplatesChanged?.();
                    showToast(`บันทึกชุดข้อสอบและเฉลย "${config.title}" ลงคลังข้อสอบและคลาวด์เรียบร้อยแล้ว`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C342B] px-3.5 py-1.5 text-xs font-black text-white shadow-2xs hover:bg-[#152821] transition active:scale-95"
                  title="บันทึกเก็บไว้ในคลังเพื่อนำกลับมาใช้ซ้ำในเทอมถัดไป หรือแชร์ให้ครูท่านอื่น"
                >
                  <Save size={14} />
                  <span>บันทึกลงคลังข้อสอบ</span>
                </button>
              </div>
            </div>

            {/* Multi-Set Tab Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
                  <Layers3 size={14} className="text-indigo-600" />
                  ชุดข้อสอบ (Exam Sets):
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {availableSets.map((s) => (
                    <div key={s} className="inline-flex items-center rounded-xl overflow-hidden border border-slate-200">
                      <button
                        type="button"
                        onClick={() => handleSwitchSet(s)}
                        className={`px-3 py-1 text-xs font-black transition ${
                          currentSet === s
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        ชุด {s}
                      </button>
                      {availableSets.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSet(s)}
                          className="px-1.5 py-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition border-l border-slate-200"
                          title={`ลบชุด ${s}`}
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleAddSet}
                    className="inline-flex items-center gap-1 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition"
                  >
                    <Plus size={13} />
                    เพิ่มชุดข้อสอบใหม่
                  </button>
                </div>
              </div>

              {/* Quick Actions for Current Set */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickPasteModal(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-cyan-200 bg-cyan-50/70 px-2.5 py-1 text-xs font-bold text-cyan-800 shadow-2xs hover:bg-cyan-100 transition"
                  title="วางเฉลยรวดเดียว เช่น ก ข ค ง หรือ ABCD"
                >
                  <ClipboardList size={12} className="text-cyan-600" />
                  วางเฉลยรวดเดียว
                </button>

                {currentSet !== '01' && availableSets.includes('01') && (
                  <button
                    type="button"
                    onClick={() => handleCopyFromBaseSet('01')}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50"
                    title="คัดลอกเฉลยจากชุด 01"
                  >
                    <Copy size={12} className="text-slate-400" />
                    คัดลอกจากชุด 01
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleShuffleChoices}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50"
                  title="สลับช้อยส์เพื่อทำเป็นชุดคู่ขนานป้องกันการลอกข้อสอบ"
                >
                  <Shuffle size={12} className="text-indigo-500" />
                  สลับช้อยส์ป้องกันการลอก
                </button>

                <button
                  type="button"
                  onClick={randomizeSampleAnswerKeys}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50"
                >
                  <Sparkles size={12} className="text-amber-500" />
                  สุ่มเฉลยตัวอย่าง
                </button>

                <button
                  type="button"
                  onClick={() => setAllPointsEqual(1)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50"
                >
                  <RotateCcw size={12} className="text-slate-400" />
                  ข้อละ 1 คะแนน
                </button>

                {scannedResultsCount > 0 && onRegradeScanned && (
                  <button
                    type="button"
                    onClick={() => {
                      onRegradeScanned();
                      showToast(`อัปเดตและตรวจซ้ำกระดาษคำตอบ ${scannedResultsCount} แผ่นตามเฉลยใหม่แล้ว`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1 text-xs font-black text-white shadow-xs hover:bg-amber-600 transition"
                  >
                    <Zap size={12} />
                    ตรวจซ้ำ {scannedResultsCount} แผ่นตามเฉลยใหม่ทันที
                  </button>
                )}
              </div>
            </div>

            {/* Questions Grid with Interactive Answer Keys, Bonus & Multi-Answer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 max-h-[580px] overflow-y-auto pr-1">
              {Array.from({ length: config.totalQuestions }).map((_, idx) => {
                const qNum = idx + 1;
                const selectedKey = config.answerKeys[qNum] || 'A';
                const point = config.pointsPerQuestion[qNum] ?? 1;
                const isBonus = Boolean(config.bonusQuestions?.[qNum]);
                const multiChoices = config.multiAnswerKeys?.[qNum];
                const isMultiActive = Boolean(
                  multiKeyEnabledQuestions[qNum] || (multiChoices && multiChoices.length > 1)
                );
                const acceptedList =
                  multiChoices && multiChoices.length > 0 ? multiChoices : [selectedKey];

                return (
                  <div
                    key={qNum}
                    className={`flex flex-col gap-2 rounded-xl border p-2.5 transition ${
                      isBonus
                        ? 'border-sky-300 bg-sky-50/70'
                        : isMultiActive
                          ? 'border-teal-300 bg-teal-50/40'
                          : 'border-slate-200 bg-slate-50/70 hover:border-cyan-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-900 text-xs font-mono font-black text-white">
                          {qNum}
                        </span>

                        {/* Bubble choices */}
                        <div className="flex gap-1">
                          {choiceKeys.map((cKey, cIdx) => {
                            const isSelected = acceptedList.includes(cKey);
                            const label = getChoiceLabel(cIdx, config.choiceLabelType);
                            return (
                              <button
                                key={cKey}
                                type="button"
                                disabled={isBonus}
                                onClick={() => handleAnswerKeySelect(qNum, cKey)}
                                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-black transition ${
                                  isBonus
                                    ? 'border border-sky-200 bg-sky-100/70 text-sky-600 cursor-not-allowed'
                                    : isSelected
                                      ? isMultiActive
                                        ? 'bg-teal-600 text-white shadow-xs ring-2 ring-teal-300 scale-105'
                                        : 'bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-300 scale-105'
                                      : 'border border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Point input */}
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0.05"
                          max="100"
                          step="0.05"
                          value={point}
                          onChange={(e) => {
                            const n = parseFloat(e.target.value);
                            if (Number.isFinite(n) && n >= 0.05) {
                              handlePointWeightChange(qNum, n);
                            }
                          }}
                          className="w-12 rounded-lg border border-slate-200 bg-white px-1 py-1 text-center text-xs font-bold text-slate-800 outline-none focus:border-cyan-500"
                          title="คะแนนเต็มของข้อนี้"
                        />
                        <span className="text-[10px] text-slate-500">ค.</span>
                      </div>
                    </div>

                    {/* Bonus & Multi-Key Toggle Row */}
                    <div className="flex items-center justify-between gap-1.5 border-t border-slate-200/70 pt-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleBonusQuestion(qNum)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-black transition ${
                          isBonus
                            ? 'bg-sky-600 text-white shadow-2xs'
                            : 'bg-white border border-slate-200 text-slate-600 hover:border-sky-300 hover:text-sky-700'
                        }`}
                        title="ให้คะแนนเต็มทุกคนสำหรับข้อนี้ (ข้อแจกฟรี / โจทย์ผิด)"
                      >
                        <Gift size={10} />
                        {isBonus ? 'ข้อฟรี (ทุกคนถูก)' : 'ให้ฟรี'}
                      </button>

                      {!isBonus && (
                        <button
                          type="button"
                          onClick={() => handleToggleMultiKeyMode(qNum)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold transition ${
                            isMultiActive
                              ? 'bg-teal-600 text-white shadow-2xs'
                              : 'bg-white border border-slate-200 text-slate-500 hover:border-teal-300 hover:text-teal-700'
                          }`}
                          title="อนุญาตให้ข้อนี้มีคำตอบที่ถูกต้องได้มากกว่า 1 ตัวเลือก"
                        >
                          {isMultiActive ? `ถูกได้ ${acceptedList.length} ข้อ` : '+หลายคำตอบ'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Subtab 3: Printable High Resolution Preview & Batch Pre-fill Print */}
      {(() => {
        const indexedRoomStudents = studentsInActiveRoom.map((s, idx) => ({
          ...s,
          rollNumber: idx + 1,
        }));
        const selectedPrintIdSet = selectedPrintStudentIds
          ? new Set(selectedPrintStudentIds)
          : null;
        const effectiveBatchStudents = selectedPrintIdSet
          ? indexedRoomStudents.filter((s) => selectedPrintIdSet.has(s.id))
          : indexedRoomStudents;
        const filteredPickerStudents = studentPrintSearch.trim()
          ? indexedRoomStudents.filter((s) =>
              `${s.rollNumber} ${s.first_name} ${s.last_name} ${s.student_code}`
                .toLowerCase()
                .includes(studentPrintSearch.trim().toLowerCase()),
            )
          : indexedRoomStudents;

        const togglePrintStudent = (studentId: string) => {
          setSelectedPrintStudentIds((prev) => {
            const base = prev ?? indexedRoomStudents.map((s) => s.id);
            const exists = base.includes(studentId);
            const next = exists ? base.filter((id) => id !== studentId) : [...base, studentId];
            return next.length === indexedRoomStudents.length ? null : next;
          });
        };

        if (activeSubTab === 'preview') {
          return (
            <div className="space-y-4 print:space-y-0">
              <div className="print:hidden omr-no-print flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cyan-50 border border-cyan-200 p-3 text-xs text-cyan-900">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div>
                    <span className="font-black">พร้อมพิมพ์ A4 ตรงสัดส่วน 100%:</span> ระบบใช้ Vector SVG ตรงพิกัดกล้อง + QR Code
                  </div>

                  {/* Master vs Pre-filled Classroom Batch Switch */}
                  <div className="inline-flex rounded-lg border border-cyan-300 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPrintBatchMode('master');
                        setShowStudentPrintPicker(false);
                      }}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-black transition ${
                        printBatchMode === 'master'
                          ? 'bg-slate-900 text-white shadow-2xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      แผ่นแม่แบบว่าง (Master)
                    </button>
                    <button
                      type="button"
                      disabled={studentsInActiveRoom.length === 0}
                      onClick={() => {
                        setPrintBatchMode('batch_prefill');
                        setPreviewAllSets(false);
                      }}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-black transition disabled:opacity-45 ${
                        printBatchMode === 'batch_prefill'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-700 hover:bg-emerald-50'
                      }`}
                      title="พิมพ์ชื่อนักเรียน รหัส QR ส่วนตัว และฝนรหัสประจำตัวล่วงหน้าทั้งห้องหรือรายคน"
                    >
                      <Users size={12} />
                      พิมพ์รายคน ({effectiveBatchStudents.length}/{studentsInActiveRoom.length} คน)
                    </button>
                  </div>

                  {printBatchMode === 'batch_prefill' && studentsInActiveRoom.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowStudentPrintPicker((v) => !v)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-black transition ${
                          showStudentPrintPicker || selectedPrintIdSet !== null
                            ? 'border-emerald-500 bg-emerald-600 text-white'
                            : 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        <CheckCircle2 size={12} />
                        {selectedPrintIdSet !== null
                          ? `เลือกอยู่ ${effectiveBatchStudents.length} คน`
                          : 'เลือกเฉพาะบางคน'}
                      </button>

                      <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">
                        {activeClassroomName ? `${activeClassroomName} • ` : ''}
                        ใช้กระดาษ A4:{' '}
                        {config.layout === 'eco_half'
                          ? Math.ceil(effectiveBatchStudents.length / 2)
                          : effectiveBatchStudents.length}{' '}
                        แผ่น
                      </span>
                    </>
                  )}

                  {availableSets.length > 1 && printBatchMode === 'master' && (
                    <div className="flex items-center gap-1.5 bg-white/80 px-2 py-1 rounded-lg border border-cyan-300">
                      <span className="font-bold text-slate-700">กำลังดู:</span>
                      <select
                        value={config.examSet || '01'}
                        onChange={(e) => handleSwitchSet(e.target.value)}
                        className="font-black text-indigo-700 bg-transparent outline-none cursor-pointer"
                      >
                        {availableSets.map((s) => (
                          <option key={s} value={s}>
                            ชุดที่ {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {availableSets.length > 1 && printBatchMode === 'master' && (
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-white px-2.5 py-1.5 rounded-lg border border-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={previewAllSets}
                        onChange={(e) => setPreviewAllSets(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      พิมพ์ทุกชุดต่อเนื่อง ({availableSets.length} ชุด)
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={printBatchMode === 'batch_prefill' && effectiveBatchStudents.length === 0}
                    onClick={handlePrint}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950 px-3.5 py-1.5 text-xs font-black text-white hover:bg-slate-800 disabled:opacity-45"
                  >
                    <Printer size={13} />
                    สั่งพิมพ์เดี๋ยวนี้ (Print A4)
                  </button>
                </div>
              </div>

              {/* Individual Student Print Picker Drawer */}
              {printBatchMode === 'batch_prefill' && showStudentPrintPicker && studentsInActiveRoom.length > 0 && (
                <div className="print:hidden omr-no-print rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-emerald-950">
                        เลือกรายชื่อนักเรียนที่ต้องการพิมพ์ ({effectiveBatchStudents.length}/{indexedRoomStudents.length} คน)
                      </span>
                      <span className="text-[11px] font-medium text-emerald-800">
                        ระบบยังคงเลขที่และ QR ประจำตัวจริงของนักเรียนแต่ละคนไว้ครบถ้วน
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={studentPrintSearch}
                        onChange={(e) => setStudentPrintSearch(e.target.value)}
                        placeholder="ค้นหาชื่อ / เลขที่..."
                        className="h-7 w-40 rounded-lg border border-emerald-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setSelectedPrintStudentIds(null)}
                        className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        เลือกทั้งหมด
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedPrintStudentIds([])}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                      >
                        ล้างทั้งหมด
                      </button>
                    </div>
                  </div>

                  <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4">
                    {filteredPickerStudents.map((s) => {
                      const isChecked = selectedPrintIdSet ? selectedPrintIdSet.has(s.id) : true;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => togglePrintStudent(s.id)}
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition ${
                            isChecked
                              ? 'border-emerald-500 bg-white font-extrabold text-emerald-950 shadow-2xs'
                              : 'border-slate-200 bg-slate-50 font-semibold text-slate-500 hover:bg-white'
                          }`}
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                              isChecked
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : 'border-slate-300 bg-white text-transparent'
                            }`}
                          >
                            <Check size={10} />
                          </span>
                          <span className="truncate">
                            {s.rollNumber}. {s.first_name} {s.last_name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Render Batch Student Sheets, One Set, or All Sets */}
              <div className="overflow-x-auto rounded-2xl border border-slate-300 bg-slate-200 p-6 flex flex-col items-center gap-8 print:overflow-visible print:m-0 print:gap-0 print:border-0 print:bg-white print:p-0 print:block">
                {printBatchMode === 'batch_prefill' && studentsInActiveRoom.length > 0 ? (
                  effectiveBatchStudents.length > 0 ? (
                    <PrintableAnswerSheet
                      config={config}
                      schoolName={workspaceName}
                      batchStudents={effectiveBatchStudents}
                    />
                  ) : (
                    <div className="rounded-2xl border border-dashed border-slate-400 bg-white px-8 py-12 text-center text-xs font-bold text-slate-600">
                      กรุณาเลือกนักเรียนอย่างน้อย 1 คนเพื่อแสดงตัวอย่างกระดาษคำตอบและสั่งพิมพ์
                    </div>
                  )
                ) : previewAllSets ? (
                  availableSets.map((s, setIdx) => (
                    <div key={s} className="space-y-1 print:space-y-0">
                      <div className="print:hidden text-center font-bold text-xs text-slate-600">
                        กระดาษคำตอบ ชุดที่ {s}
                      </div>
                      <PrintableAnswerSheet
                        config={{
                          ...config,
                          examSet: s,
                          answerKeys: config.examSets?.[s] || config.answerKeys,
                        }}
                        schoolName={workspaceName}
                        omitPrintStyle={setIdx > 0}
                        forcePageBreakAfter={setIdx < availableSets.length - 1}
                      />
                    </div>
                  ))
                ) : (
                  <PrintableAnswerSheet config={config} schoolName={workspaceName} />
                )}
              </div>
            </div>
          );
        }

        /* Hidden from screen, but available when user triggers print from top action bar */
        return (
          <div className="hidden print:block">
            {printBatchMode === 'batch_prefill' && effectiveBatchStudents.length > 0 ? (
              <PrintableAnswerSheet
                config={config}
                schoolName={workspaceName}
                batchStudents={effectiveBatchStudents}
              />
            ) : previewAllSets ? (
              availableSets.map((s, setIdx) => (
                <div key={s}>
                  <PrintableAnswerSheet
                    config={{
                      ...config,
                      examSet: s,
                      answerKeys: config.examSets?.[s] || config.answerKeys,
                    }}
                    schoolName={workspaceName}
                    omitPrintStyle={setIdx > 0}
                    forcePageBreakAfter={setIdx < availableSets.length - 1}
                  />
                </div>
              ))
            ) : (
              <PrintableAnswerSheet config={config} schoolName={workspaceName} />
            )}
          </div>
        );
      })()}

      {/* --- EXAM BANK ARCHIVE MODAL --- */}
      {showExamBankModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs animate-in fade-in">
          <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-slate-900 to-indigo-950 p-5 text-white">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                  <FolderArchive size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black tracking-tight">คลังชุดข้อสอบและกระดาษคำตอบ (Exam Bank)</h3>
                  <p className="text-xs text-indigo-200">
                    บันทึกชุดข้อสอบ จัดการเฉลยทุกชุด และนำกลับมาใช้ใหม่ในปีการศึกษาถัดไปได้ทันที
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportBankFile}
                  className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 transition"
                  title="ส่งออกไฟล์คลังข้อสอบเป็น JSON สำหรับสำรองข้อมูลหรือย้ายเครื่อง"
                >
                  <Download size={13} />
                  ส่งออกไฟล์ JSON
                </button>

                <label className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 transition cursor-pointer">
                  <Upload size={13} />
                  นำเข้าไฟล์ JSON
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleImportBankFile}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowExamBankModal(false)}
                  className="rounded-xl p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition ml-2"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto p-6 space-y-6">
              {/* Teacher Scope Switcher Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBankScope('my_exams')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition ${
                      bankScope === 'my_exams'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <User size={13} />
                    คลังข้อสอบของฉัน ({bankTemplates.filter((t) => t.teacherId === effectiveTeacherId || !t.teacherId).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBankScope('school_shared')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition ${
                      bankScope === 'school_shared'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <Share2 size={13} />
                    คลังส่วนกลางโรงเรียน ({bankTemplates.filter((t) => t.isSharedToSchool).length})
                  </button>
                </div>

                <div className="text-[11px] text-slate-500 font-bold">
                  ครูปัจจุบัน: <strong className="text-slate-800">{config.teacherName || effectiveTeacherName}</strong> (ID: {effectiveTeacherId.slice(0, 10)})
                </div>
              </div>

              {/* Save Current Exam Section */}
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-indigo-950 uppercase tracking-wide flex items-center gap-1.5">
                    <Sparkles size={14} className="text-indigo-600" />
                    บันทึกชุดข้อสอบที่กำลังออกแบบนี้เข้าคลัง (Save Current Exam)
                  </h4>
                  <span className="text-[11px] font-bold text-indigo-700">
                    {config.totalQuestions} ข้อ • {availableSets.length} ชุด ({availableSets.join(', ')}) • รวม {config.totalScore} คะแนน
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      value={saveTitle}
                      onChange={(e) => setSaveTitle(e.target.value)}
                      placeholder="ชื่อชุดข้อสอบ เช่น แบบทดสอบวัดผลปลายภาค วิทยาศาสตร์ ป.5"
                      className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <input
                      type="text"
                      value={saveYear}
                      onChange={(e) => setSaveYear(e.target.value)}
                      placeholder="ปีการศึกษา เช่น 2568"
                      className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={handleSaveCurrentToBank}
                      className="w-full h-full rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white hover:bg-indigo-500 shadow-xs transition"
                    >
                      บันทึกเข้าคลังทันที
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <label className="flex items-center gap-1.5 font-bold text-indigo-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveSharedToSchool}
                      onChange={(e) => setSaveSharedToSchool(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    แชร์เข้าคลังส่วนกลางโรงเรียน (ให้ครูท่านอื่นในโรงเรียนสามารถนำไปใช้งานต่อได้)
                  </label>
                  <span className="text-[11px] text-indigo-600 font-semibold">
                    บันทึกในชื่อ: {config.teacherName || effectiveTeacherName}
                  </span>
                </div>
              </div>

              {/* Search & Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={bankSearch}
                    onChange={(e) => setBankSearch(e.target.value)}
                    placeholder="ค้นหาชื่อชุดข้อสอบ, รายวิชา, ชื่อครูผู้ออกข้อสอบ..."
                    className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs text-slate-800 outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-500 flex items-center gap-1">
                      <BookOpen size={13} />
                      กลุ่มสาระ/วิชา:
                    </span>
                    <select
                      value={bankSubjectFilter}
                      onChange={(e) => setBankSubjectFilter(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 outline-none"
                    >
                      <option value="all">ทั้งหมด ทุกกลุ่มสาระ</option>
                      <option value="วิทยาศาสตร์">วิทยาศาสตร์และเทคโนโลยี</option>
                      <option value="คณิตศาสตร์">คณิตศาสตร์</option>
                      <option value="ภาษาไทย">ภาษาไทย</option>
                      <option value="ภาษา">ภาษาต่างประเทศ / ภาษาอังกฤษ</option>
                      <option value="สังคม">สังคมศึกษา ศาสนา และวัฒนธรรม</option>
                      <option value="สุขศึกษา">สุขศึกษาและพลศึกษา</option>
                      <option value="ศิลปะ">ศิลปะ</option>
                      <option value="การงาน">การงานอาชีพ</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-500 flex items-center gap-1">
                      <Calendar size={13} />
                      ปีการศึกษา:
                    </span>
                    <select
                      value={bankYearFilter}
                      onChange={(e) => setBankYearFilter(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 outline-none"
                    >
                      <option value="all">ทั้งหมด ทุกปีการศึกษา</option>
                      {uniqueYears.map((yr) => (
                        <option key={yr} value={yr}>
                          ปีการศึกษา {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Saved Templates List */}
              <div className="space-y-3">
                <h4 className="text-xs font-black text-slate-500 uppercase tracking-wide">
                  ชุดข้อสอบที่บันทึกไว้ในคลัง ({filteredTemplates.length} รายการ)
                </h4>

                {filteredTemplates.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-slate-400">
                    <FolderArchive size={32} className="mx-auto mb-2 text-slate-300" />
                    <p className="text-xs font-bold">ไม่พบชุดข้อสอบในคลังตามคำค้นหา</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredTemplates.map((t) => {
                      const setsList = t.examSets ? Object.keys(t.examSets).sort() : [t.examSet || '01'];
                      const isCurrentActive = config.title === t.title && config.totalQuestions === t.totalQuestions;
                      const isOwner = t.teacherId === effectiveTeacherId || !t.teacherId;

                      return (
                        <div
                          key={t.id}
                          className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-indigo-300 transition space-y-3"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h5 className="text-xs font-black text-slate-900 leading-snug">{t.title}</h5>
                              <span className="shrink-0 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-black text-indigo-700 border border-indigo-200">
                                ปี {t.academicYear || '2568'} / เทอม {t.term || '1'}
                              </span>
                            </div>

                            <p className="text-[11px] font-semibold text-slate-500 mt-1">
                              วิชา: <strong className="text-slate-700">{t.subjectName}</strong>
                              {t.teacherName ? (
                                <span> • ครูผู้ออกข้อสอบ: <strong className="text-indigo-800">{t.teacherName}</strong></span>
                              ) : null}
                              {t.schoolName ? ` • ${t.schoolName}` : ''}
                            </p>

                            <div className="flex flex-wrap items-center gap-1.5 mt-2">
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                {t.totalQuestions} ข้อ
                              </span>
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                รวม {t.totalScore} คะแนน
                              </span>
                              <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                {setsList.length} ชุด ({setsList.map((s) => `ชุด ${s}`).join(', ')})
                              </span>
                              {t.isSharedToSchool ? (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                  <Share2 size={10} /> แชร์ส่วนกลาง
                                </span>
                              ) : (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 flex items-center gap-1">
                                  <Lock size={10} /> ส่วนตัว
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                            <span className="text-[10px] text-slate-400">
                              บันทึกเมื่อ: {new Date(t.savedAt).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}
                            </span>

                            <div className="flex items-center gap-1.5">
                              {isOwner && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleShare(t.id)}
                                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold border transition ${
                                    t.isSharedToSchool
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                                  }`}
                                  title={t.isSharedToSchool ? 'แชร์สู่ส่วนกลางแล้ว (คลิกเพื่อยกเลิก)' : 'ส่วนตัว (คลิกเพื่อแชร์เข้าส่วนกลาง)'}
                                >
                                  {t.isSharedToSchool ? <Share2 size={11} className="text-emerald-600" /> : <Lock size={11} className="text-slate-400" />}
                                  {t.isSharedToSchool ? 'แชร์ส่วนกลาง' : 'ส่วนตัว'}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleDeleteFromBank(t.id, t.title)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                                title="ลบออกจากคลัง"
                              >
                                <Trash2 size={13} />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleLoadFromBank(t)}
                                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black transition ${
                                  isCurrentActive
                                    ? 'bg-emerald-600 text-white shadow-2xs'
                                    : 'bg-slate-900 text-white hover:bg-indigo-600'
                                }`}
                              >
                                {isCurrentActive ? (
                                  <>
                                    <Check size={12} />
                                    กำลังเปิดใช้งาน
                                  </>
                                ) : (
                                  <>
                                    <FolderArchive size={12} />
                                    โหลดมาใช้งาน
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- QUICK PASTE ANSWER KEYS MODAL --- */}
      {showQuickPasteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs animate-in fade-in">
          <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-slate-900 via-cyan-950 to-slate-900 p-5 text-white">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-400/30">
                  <ClipboardList size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black tracking-tight">วางเฉลยรวดเดียว (Quick Paste)</h3>
                  <p className="text-xs text-cyan-200">
                    สำหรับชุด {currentSet} • รองรับทั้ง ก ข ค ง, A B C D หรือพิมพ์ข้อความรวดเดียว
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowQuickPasteModal(false);
                  setPasteText('');
                }}
                className="rounded-xl p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="rounded-xl bg-[#F6F7F3] p-3 border border-[#DCE3D7] text-xs text-[#5A6F64] space-y-1">
                <span className="font-bold text-[#1C342B] inline-flex items-center gap-1.5">
                  <Lightbulb size={13} className="text-[#D98B26]" aria-hidden="true" />
                  <span>รูปแบบข้อความที่รองรับ (คัดลอกมาวางได้เลย):</span>
                </span>
                <p>• ตัวเลือกเรียงต่อกัน: <code className="bg-white px-1.5 py-0.5 rounded border border-slate-200 font-bold text-cyan-700">กขคงกขคง...</code> หรือ <code className="bg-white px-1.5 py-0.5 rounded border border-slate-200 font-bold text-cyan-700">ABCDABCD...</code></p>
                <p>• เว้นวรรค: <code className="bg-white px-1.5 py-0.5 rounded border border-slate-200 font-bold text-cyan-700">ก ข ค ง ก ก ข ค...</code></p>
                <p>• มีเลขข้อกำกับ: <code className="bg-white px-1.5 py-0.5 rounded border border-slate-200 font-bold text-cyan-700">1.ก 2.ข 3.ค 4.ง...</code> หรือ <code className="bg-white px-1.5 py-0.5 rounded border border-slate-200 font-bold text-cyan-700">1:A, 2:B, 3:C...</code></p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  กล่องวางข้อความเฉลย (Paste Answer Keys)
                </label>
                <textarea
                  rows={5}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="วางข้อความเฉลยที่นี่ เช่น ก ข ค ง ก ข ค ง..."
                  className="w-full rounded-2xl border border-slate-200 p-3 text-sm font-mono focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 outline-none"
                />
              </div>

              {/* Parsed Preview */}
              {pasteText.trim().length > 0 && (() => {
                const parsed = parseQuickPasteKeys(pasteText, config.totalQuestions);
                const parsedCount = Object.keys(parsed).length;
                return (
                  <div
                    className={`p-3 rounded-xl border text-xs ${
                      parsedCount > 0
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold mb-1">
                      <span>{parsedCount > 0 ? `ตรวจพบ ${parsedCount} ข้อ (จากทั้งหมด ${config.totalQuestions} ข้อ)` : 'ยังตรวจไม่พบตัวเลือกเฉลยที่ถูกต้อง'}</span>
                      {parsedCount > 0 && <span className="text-[10px] text-emerald-700 font-normal">พร้อมนำเข้าทันที</span>}
                    </div>
                    {parsedCount > 0 && (
                      <div className="font-mono text-[11px] text-emerald-800 line-clamp-2 mt-1">
                        {Object.entries(parsed)
                          .slice(0, 20)
                          .map(([q, k]) => `${q}:${config.choiceLabelType === 'THAI' ? (k === 'A' ? 'ก' : k === 'B' ? 'ข' : k === 'C' ? 'ค' : k === 'D' ? 'ง' : 'จ') : k}`)
                          .join(' ')}
                        {parsedCount > 20 && ` ...และอีก ${parsedCount - 20} ข้อ`}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 p-4">
              <button
                type="button"
                onClick={() => {
                  setShowQuickPasteModal(false);
                  setPasteText('');
                }}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={Object.keys(parseQuickPasteKeys(pasteText, config.totalQuestions)).length === 0}
                onClick={() => {
                  const parsed = parseQuickPasteKeys(pasteText, config.totalQuestions);
                  const count = Object.keys(parsed).length;
                  if (count === 0) return;
                  const nextKeys = { ...config.answerKeys, ...parsed };
                  const nextExamSets = { ...(config.examSets || {}) };
                  nextExamSets[currentSet] = nextKeys;
                  updateConfig({
                    answerKeys: nextKeys,
                    examSets: nextExamSets,
                  });
                  setShowQuickPasteModal(false);
                  setPasteText('');
                  showToast(`นำเข้าและบันทึกเฉลย ${count} ข้อ สำหรับชุด ${currentSet} สำเร็จแล้ว`);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2F7D5B] px-5 py-2 text-xs font-black text-white hover:bg-[#1C342B] disabled:opacity-50 disabled:pointer-events-none transition shadow-xs"
              >
                <Check size={14} />
                นำเข้าและบันทึกเฉลยทันที
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
