import { getExamUnitFromTitle, openQuestionPaper } from '../../lib/examQuestionPaper';
import { parseAiExamQuestions, roundScoreTo2Decimals } from '../../lib/examReadiness';
import { ExamImageEditorModal } from './ExamImageEditorModal';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Cloud,
  Copy,
  Crop,
  Eye,
  FileText,
  Gift,
  ImagePlus,
  KeyRound,
  Loader2,
  Plus,
  Printer,
  Settings2,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { getEffectiveAiConfig } from '../../lib/aiSettings';
import { isDemoSession } from '../../lib/auth';
import { callGeminiPrompt } from '../../lib/geminiClient';
import {
  resolveQuestionImageUrl,
  uploadExamQuestionImage,
} from '../../lib/examQuestionImages';
import { formatFileBytes } from '../../lib/imageOptimizer';
import {
  cleanupReplacedWorkspaceFile,
  deleteWorkspaceFile,
} from '../../lib/storageGateway';
import { isSupabaseReady } from '../../lib/supabaseClient';
import {
  buildDefaultQuestionsFromOmrConfig,
  getChoiceDisplayLabel,
  normalizeChoiceKey,
  parseQuickPasteAnswerKeys,
  syncQuestionsToOmrConfig,
} from '../../lib/hybridExamService';
import type { AppSessionContext } from '../../types/core';
import type {
  AnswerSheetConfig,
  ChoiceLabelType,
  ExamQuestionItem,
  ExamQuestionType,
  ExamPaperDetails,
} from '../../types/omr';

export type StudioEditorMode = 'quick_key' | 'write';

interface ExamAuthoringStudioProps {
  config: AnswerSheetConfig;
  onChangeConfig: (next: AnswerSheetConfig) => void;
  onPrintOmr: () => void;
  onLaunchMobileExam: () => void;
  onLaunchLiveQuiz: () => void;
  onProceedToRun?: () => void;
  onOpenSettings?: () => void;
  initialMode?: StudioEditorMode;
  session: AppSessionContext | null;
  availableSubjects?: Array<{
    key: string;
    name: string;
    code: string;
    gradeLevel: string;
  }>;
  activeClassroomName?: string;
}

const SECTION_DEFS: Array<{
  sectionIndex: 1 | 2 | 3 | 4;
  type: ExamQuestionType;
  label: string;
  shortLabel: string;
  badgeClass: string;
}> = [
  {
    sectionIndex: 1,
    type: 'single_choice',
    label: 'ปรนัย 1 คำตอบ',
    shortLabel: 'ปรนัย 1 คำตอบ',
    badgeClass: 'bg-[#eaf5ef] text-[#1c573d]',
  },
  {
    sectionIndex: 2,
    type: 'multiple_choice',
    label: 'เลือกหลายคำตอบ',
    shortLabel: 'เลือกหลายข้อ',
    badgeClass: 'bg-[#eaf4ff] text-[#2563eb]',
  },
  {
    sectionIndex: 3,
    type: 'short_answer',
    label: 'ตอบสั้น (ตรวจอัตโนมัติ)',
    shortLabel: 'ตอบสั้น',
    badgeClass: 'bg-[#fff5e6] text-[#c7741a]',
  },
  {
    sectionIndex: 4,
    type: 'essay',
    label: 'อัตนัย / ข้อเขียน',
    shortLabel: 'อัตนัย',
    badgeClass: 'bg-[#f3eeff] text-[#7c3aed]',
  },
];

function renumberQuestions(items: ExamQuestionItem[]): ExamQuestionItem[] {
  return [...items]
    .sort((a, b) => a.sectionIndex - b.sectionIndex)
    .map((item, idx) => ({
      ...item,
      number: idx + 1,
    }));
}

function isQuestionKeyed(q: ExamQuestionItem): boolean {
  if (q.type === 'single_choice') return Boolean(q.correctChoice);
  if (q.type === 'multiple_choice') return Boolean(q.correctChoices && q.correctChoices.length > 0);
  if (q.type === 'short_answer') return Boolean(q.acceptedTextAnswers && q.acceptedTextAnswers.length > 0);
  return true;
}

export function ExamAuthoringStudio({
  config,
  onChangeConfig,
  onPrintOmr,
  onProceedToRun,
  onOpenSettings,
  initialMode = 'quick_key',
  session,
  availableSubjects = [],
  activeClassroomName,
}: ExamAuthoringStudioProps) {
  const [editorMode, setEditorMode] = useState<StudioEditorMode>(initialMode);
  const [activeQuestionId, setActiveQuestionId] = useState<string>('');
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState('');
  const [aiCount, setAiCount] = useState(() => Math.max(1, Math.min(60, config.totalQuestions || 20)));
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [shortAnswerDraft, setShortAnswerDraft] = useState<Record<string, string>>({});
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const [isQuickPasteOpen, setIsQuickPasteOpen] = useState(false);
  const [quickPasteText, setQuickPasteText] = useState('');
  const [pointDrafts, setPointDrafts] = useState<Record<string, string>>({});
  const [scaledDraft, setScaledDraft] = useState<string | null>(null);
  const [resolvedImageUrls, setResolvedImageUrls] = useState<Record<string, string>>({});
  const [uploadingImageQuestionId, setUploadingImageQuestionId] = useState<string | null>(null);
  const [editingImageQuestionId, setEditingImageQuestionId] = useState<string | null>(null);

  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const imageInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    setEditorMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setAiCount(Math.max(1, Math.min(60, config.totalQuestions || 20)));
  }, [config.id, config.totalQuestions]);

  const questions = useMemo<ExamQuestionItem[]>(
    () => buildDefaultQuestionsFromOmrConfig(config),
    [config],
  );

  const imageLookupSignature = useMemo(
    () =>
      questions
        .filter((q) => Boolean(q.imageFileId) && !q.imageUrl)
        .map((q) => `${q.id}::${q.imageFileId}`)
        .join('|'),
    [questions],
  );

  useEffect(() => {
    const workspaceId = session?.workspace?.id;
    if (!imageLookupSignature || !workspaceId) return;
    let isCancelled = false;

    const pairs = imageLookupSignature
      .split('|')
      .map((entry) => {
        const sepIdx = entry.indexOf('::');
        if (sepIdx <= 0) return null;
        return {
          questionId: entry.slice(0, sepIdx),
          fileId: entry.slice(sepIdx + 2),
        };
      })
      .filter((item): item is { questionId: string; fileId: string } => Boolean(item));

    Promise.all(
      pairs.map(async ({ questionId, fileId }) => {
        const url = await resolveQuestionImageUrl(workspaceId, { imageFileId: fileId });
        return url ? ([questionId, url] as const) : null;
      }),
    )
      .then((resolvedPairs) => {
        if (isCancelled) return;
        const updates: Record<string, string> = {};
        resolvedPairs.forEach((pair) => {
          if (pair) updates[pair[0]] = pair[1];
        });
        if (Object.keys(updates).length > 0) {
          setResolvedImageUrls((prev) => ({ ...prev, ...updates }));
        }
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
    };
  }, [imageLookupSignature, session?.workspace?.id]);

  const commitQuestions = (nextItems: ExamQuestionItem[], configPatch?: Partial<AnswerSheetConfig>) => {
    const bonusIdSet = new Set(
      questions.filter((q) => config.bonusQuestions?.[q.number]).map((q) => q.id),
    );
    const normalized = renumberQuestions(nextItems);
    const remappedBonus: Record<number, boolean> = {};
    normalized.forEach((q) => {
      if (bonusIdSet.has(q.id)) {
        remappedBonus[q.number] = true;
      }
    });
    const synced = syncQuestionsToOmrConfig(
      {
        ...config,
        ...configPatch,
        bonusQuestions: configPatch?.bonusQuestions ?? remappedBonus,
      },
      normalized,
    );
    onChangeConfig(synced);
  };

  // Keyboard shortcuts: Esc blurs active field
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (event.key === 'Escape' && isEditingText) {
        target.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const scrollToQuestion = (qId: string) => {
    setActiveQuestionId(qId);
    const el = questionRefs.current[qId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSetQuestionCount = (targetCount: number) => {
    const safeCount = Math.max(1, Math.min(100, targetCount));
    const choicesLen = config.choicesCount || 4;
    if (safeCount === questions.length) return;

    if (safeCount < questions.length) {
      const removedAuthored = questions
        .slice(safeCount)
        .filter((q) => Boolean(q.prompt?.trim()) && !/^ข้อที่\s+\d+\s*\(/.test(q.prompt.trim()));
      if (
        removedAuthored.length > 0 &&
        !window.confirm(
          `การลดจำนวนข้อจาก ${questions.length} เหลือ ${safeCount} ข้อ จะลบโจทย์ที่พิมพ์ไว้แล้ว ${removedAuthored.length} ข้อท้ายชุด ยืนยันหรือไม่?`,
        )
      ) {
        return;
      }
      commitQuestions(questions.slice(0, safeCount));
      return;
    }

    const extra: ExamQuestionItem[] = Array.from({ length: safeCount - questions.length }, (_, idx) => {
      const num = questions.length + idx + 1;
      return {
        id: `q-${Date.now()}-${num}-${Math.random().toString(36).slice(2, 5)}`,
        number: num,
        sectionIndex: 1,
        type: 'single_choice',
        prompt: `ข้อที่ ${num} (${config.subjectName || 'แบบทดสอบ'})`,
        choices: Array.from(
          { length: choicesLen },
          (_, cIdx) => `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, cIdx)}`,
        ),
        correctChoice: 'A',
        points: 1,
      };
    });
    commitQuestions([...questions, ...extra]);
  };

  const handleSetChoicesCount = (nextChoicesCount: 3 | 4 | 5) => {
    const updated = questions.map((q) => {
      if (q.type !== 'single_choice' && q.type !== 'multiple_choice') return q;
      const prevChoices = q.choices || [];
      const nextChoices = Array.from({ length: nextChoicesCount }, (_, idx) => {
        return prevChoices[idx] || `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, idx)}`;
      });
      const validKeys = new Set(Array.from({ length: nextChoicesCount }, (_, i) => normalizeChoiceKey(i)));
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
    commitQuestions(updated, { choicesCount: nextChoicesCount });
  };

  const handleSetAllPoints = (pts: number) => {
    const safePts = Math.max(0.05, Math.round(pts * 100) / 100);
    commitQuestions(questions.map((q) => ({ ...q, points: safePts })));
  };

  const handleSetScaledMaxScore = (target: number | null) => {
    const normalizedTarget =
      target !== null && Number.isFinite(target) && target > 0
        ? Math.max(0.05, Math.min(500, roundScoreTo2Decimals(target)))
        : null;
    commitQuestions(questions, { scaledMaxScore: normalizedTarget });
  };

  const handleAddQuestion = (sectionIndex: 1 | 2 | 3 | 4) => {
    const def = SECTION_DEFS.find((s) => s.sectionIndex === sectionIndex) || SECTION_DEFS[0];
    const choicesLen = config.choicesCount || 4;
    const newId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextNum = questions.length + 1;
    const newItem: ExamQuestionItem = {
      id: newId,
      number: nextNum,
      sectionIndex,
      type: def.type,
      prompt: '',
      ...(def.type === 'single_choice' || def.type === 'multiple_choice'
        ? {
            choices: Array.from(
              { length: choicesLen },
              (_, idx) => `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, idx)}`,
            ),
            correctChoice: def.type === 'single_choice' ? 'A' : undefined,
            correctChoices: def.type === 'multiple_choice' ? ['A'] : undefined,
          }
        : {}),
      ...(def.type === 'short_answer' ? { acceptedTextAnswers: [] } : {}),
      points: 1,
    };

    commitQuestions([...questions, newItem]);
    setIsAddMenuOpen(false);
    window.setTimeout(() => scrollToQuestion(newId), 60);
  };

  const handleDuplicateQuestion = (item: ExamQuestionItem) => {
    const newId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const copy: ExamQuestionItem = {
      ...item,
      id: newId,
      choices: item.choices ? [...item.choices] : undefined,
      correctChoices: item.correctChoices ? [...item.correctChoices] : undefined,
      acceptedTextAnswers: item.acceptedTextAnswers ? [...item.acceptedTextAnswers] : undefined,
    };
    const idx = questions.findIndex((q) => q.id === item.id);
    const next = [...questions];
    next.splice(idx + 1, 0, copy);
    commitQuestions(next);
    window.setTimeout(() => scrollToQuestion(newId), 60);
  };

  const handleDeleteQuestion = (id: string) => {
    if (questions.length <= 1) return;
    commitQuestions(questions.filter((q) => q.id !== id));
  };

  const handleUpdateQuestion = (id: string, patch: Partial<ExamQuestionItem>) => {
    commitQuestions(questions.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const handleAttachQuestionImage = async (question: ExamQuestionItem, file: File) => {
    if (!file) return;
    const previousFileId = question.imageFileId;
    setUploadingImageQuestionId(question.id);
    try {
      const result = await uploadExamQuestionImage({
        file,
        examId: config.id,
        questionNumber: question.number,
        session,
      });
      setResolvedImageUrls((prev) => ({ ...prev, [question.id]: result.previewUrl }));
      handleUpdateQuestion(question.id, {
        ...result.patch,
        imageWidthPercent: question.imageWidthPercent ?? result.patch.imageWidthPercent,
      });

      const wsId = session?.workspace?.id;
      const newFileId = result.patch.imageFileId;
      const stillUsedElsewhere = Boolean(
        previousFileId && questions.some((q) => q.id !== question.id && q.imageFileId === previousFileId),
      );
      if (
        wsId &&
        isSupabaseReady &&
        !isDemoSession(session) &&
        newFileId &&
        previousFileId &&
        previousFileId !== newFileId &&
        !stillUsedElsewhere
      ) {
        void cleanupReplacedWorkspaceFile({
          category: 'omr_score_scan',
          keepFileId: newFileId,
          previousFileId,
          reason: 'replaced_exam_figure',
          replaceKey: `exam_figure:${config.id}:${question.number}`,
          workspaceId: wsId,
        });
      }

      const sizeText = formatFileBytes(result.optimizedBytes);
      const savedText = result.savedPercent > 0 ? ` ประหยัดพื้นที่ ${result.savedPercent}%` : '';
      if (result.storageProvider === 'google_drive') {
        setAiMessage(
          `บันทึกรูปข้อ ${question.number} (.webp ${sizeText}${savedText}) ลง Google Drive สำเร็จ`,
        );
      } else if (result.storageProvider === 'supabase') {
        setAiMessage(
          `บันทึกรูปข้อ ${question.number} (.webp ${sizeText}${savedText}) บนคลาวด์สำรองแล้ว (เชื่อมต่อ Google Drive ในตั้งค่าโรงเรียนเพื่อเก็บลง Drive อัตโนมัติ)`,
        );
      } else {
        setAiMessage(`แนบรูปข้อ ${question.number} (.webp ${sizeText}${savedText}) สำเร็จ`);
      }
    } catch (err) {
      setAiMessage(
        err instanceof Error ? err.message : 'ไม่สามารถแนบหรือแปลงไฟล์ภาพ .webp ได้',
      );
    } finally {
      setUploadingImageQuestionId(null);
    }
  };

  const handleRemoveQuestionImage = (questionId: string) => {
    const targetQuestion = questions.find((q) => q.id === questionId);
    const oldFileId = targetQuestion?.imageFileId;
    const stillUsedElsewhere = Boolean(
      oldFileId && questions.some((q) => q.id !== questionId && q.imageFileId === oldFileId),
    );
    const wsId = session?.workspace?.id;

    setResolvedImageUrls((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    handleUpdateQuestion(questionId, {
      imageFileId: undefined,
      imageUrl: undefined,
      imageWidthPercent: undefined,
      imageCaption: undefined,
      imageStorageProvider: undefined,
      imageFileName: undefined,
      imageSizeBytes: undefined,
    });

    if (wsId && oldFileId && !stillUsedElsewhere && isSupabaseReady && !isDemoSession(session)) {
      void deleteWorkspaceFile(wsId, oldFileId, {
        force: true,
        reason: 'removed_exam_figure',
      });
    }
  };

  const handleApplyQuickPaste = () => {
    const parsed = parseQuickPasteAnswerKeys(
      quickPasteText,
      questions.length,
      config.choicesCount || 4,
    );
    const matchedCount = Object.keys(parsed).length;
    if (matchedCount === 0) {
      setAiMessage('ไม่พบรูปแบบเฉลยที่รองรับ ลองพิมพ์เช่น "1.ก 2.ข 3.ค" หรือ "กขคง"');
      return;
    }
    const updated = questions.map((q) => {
      const nextKey = parsed[q.number];
      if (!nextKey || (q.type !== 'single_choice' && q.type !== 'multiple_choice')) return q;
      if (q.type === 'single_choice') {
        return { ...q, correctChoice: nextKey };
      }
      return { ...q, correctChoices: [nextKey] };
    });
    commitQuestions(updated);
    setQuickPasteText('');
    setIsQuickPasteOpen(false);
    setAiMessage(`วางเฉลยด่วนสำเร็จ ${matchedCount} ข้อเรียบร้อยแล้ว`);
  };

  const handleToggleBonusQuestion = (questionNumber: number) => {
    const nextBonus = { ...(config.bonusQuestions || {}) };
    if (nextBonus[questionNumber]) {
      delete nextBonus[questionNumber];
    } else {
      nextBonus[questionNumber] = true;
    }
    onChangeConfig({
      ...config,
      bonusQuestions: nextBonus,
    });
  };

  const updatePaperDetails = (details: Partial<ExamPaperDetails>) => {
    onChangeConfig({ ...config, paperDetails: { ...config.paperDetails, ...details } });
  };

  const handlePrintQuestionPaper = (includeAnswerKey: boolean) => {
    if (!openQuestionPaper(config, questions, includeAnswerKey, session?.workspace?.id)) {
      setAiMessage('กรุณาอนุญาตหน้าต่างป๊อปอัปเพื่อพิมพ์ชุดข้อสอบ');
    }
  };

  const handleGenerateWithAi = async () => {
    const topicText = aiTopic.trim() || config.subjectName || 'ความรู้ทั่วไป';
    const count = Math.max(1, Math.min(60, Math.trunc(aiCount) || config.totalQuestions || 10));
    const targetChoiceCount = (config.choicesCount === 3 || config.choicesCount === 5 ? config.choicesCount : 4) as 3 | 4 | 5;
    const choiceLabelArray = ['ก', 'ข', 'ค', 'ง', 'จ'].slice(0, targetChoiceCount);
    setIsGeneratingAi(true);
    setAiMessage(null);

    try {
      const aiCfg = await getEffectiveAiConfig(session);
      if (aiCfg.apiKey) {
        const allGenerated: ExamQuestionItem[] = [];
        const batchSize = 20;
        const batchCountTotal = Math.ceil(count / batchSize);

        for (let batchIdx = 0; batchIdx < batchCountTotal; batchIdx += 1) {
          const remaining = count - allGenerated.length;
          const batchTarget = Math.min(batchSize, remaining);
          const avoidContext =
            allGenerated.length > 0
              ? `\nห้ามซ้ำกับโจทย์ที่ผ่านมา: ${allGenerated
                  .slice(-10)
                  .map((q) => q.prompt)
                  .join(' | ')}`
              : '';
          const raw = await callGeminiPrompt({
            apiKey: aiCfg.apiKey,
            model: aiCfg.model,
            responseJson: true,
            prompt: `สร้างข้อสอบปรนัย ${targetChoiceCount} ตัวเลือก จำนวน ${batchTarget} ข้อ สำหรับวิชา "${config.subjectName}" หัวข้อ "${topicText}" ระดับประถม-มัธยม${avoidContext}
ตอบเป็น JSON array เท่านั้น รูปแบบ:
[{"prompt":"คำถาม","choices":${JSON.stringify(choiceLabelArray)},"correctIndex":0,"points":1}]
โดย choices ต้องมีครบ ${targetChoiceCount} ตัวเลือก และไม่ต้องใส่ ก. ข. นำหน้า ส่วน correctIndex เป็นเลข 0-${targetChoiceCount - 1}`,
          });

          const jsonMatch = raw.match(/\[[\s\S]*\]/);
          const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw) as Array<{
            prompt?: string;
            choices?: string[];
            correctIndex?: number;
            points?: number;
          }>;

          const parsedBatch = parseAiExamQuestions(
            parsed,
            batchTarget,
            Date.now() + batchIdx * 100,
            targetChoiceCount,
          );
          allGenerated.push(...parsedBatch);
        }

        const renumbered = allGenerated.map((item, idx) => ({
          ...item,
          number: idx + 1,
        }));
        commitQuestions(renumbered, {
          title: config.title || `แบบทดสอบเรื่อง ${topicText}`,
        });
        setAiMessage(`สร้างข้อสอบเรื่อง "${topicText}" จำนวน ${renumbered.length} ข้อสำเร็จ!`);
        setIsAiDrawerOpen(false);
        setEditorMode('write');
        return;
      }

      const fallbackItems: ExamQuestionItem[] = Array.from({ length: count }, (_, idx) => ({
        id: `tpl-${Date.now()}-${idx}`,
        number: idx + 1,
        sectionIndex: 1,
        type: 'single_choice',
        prompt: `ข้อที่ ${idx + 1}: จงเลือกคำตอบที่ถูกต้องเกี่ยวกับ "${topicText}"`,
        choices: Array.from({ length: targetChoiceCount }, (_, cIdx) => `คำตอบที่ ${cIdx + 1}`),
        correctChoice: 'A',
        points: 1,
      }));
      commitQuestions(fallbackItems);
      setAiMessage(
        `สร้างโครงสร้างข้อสอบเบื้องต้น ${count} ข้อให้เรียบร้อย (ตั้งค่า Gemini API Key ในหน้าตั้งค่าเพื่อให้ AI คิดโจทย์อัตโนมัติ)`,
      );
      setIsAiDrawerOpen(false);
      setEditorMode('write');
    } catch (err) {
      setAiMessage(err instanceof Error ? err.message : 'ไม่สามารถสร้างโจทย์อัตโนมัติได้');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const totalPoints = useMemo(
    () => Math.round(questions.reduce((sum, q) => sum + (Number.isFinite(q.points) ? q.points : 1), 0) * 100) / 100,
    [questions],
  );
  const hasScaledScore =
    config.scaledMaxScore !== null &&
    config.scaledMaxScore !== undefined &&
    Number.isFinite(config.scaledMaxScore) &&
    config.scaledMaxScore > 0;
  const effectiveTotalPoints = hasScaledScore
    ? Math.round(Number(config.scaledMaxScore) * 100) / 100
    : totalPoints;
  const unkeyedCount = useMemo(
    () => questions.filter((q) => !isQuestionKeyed(q)).length,
    [questions],
  );
  const singleChoiceQuestions = useMemo(
    () => questions.filter((q) => q.type === 'single_choice' || q.type === 'multiple_choice'),
    [questions],
  );
  const choiceCount = config.choicesCount || 4;
  const activeSections = useMemo(
    () => SECTION_DEFS.filter((sec) => questions.some((q) => q.sectionIndex === sec.sectionIndex)),
    [questions],
  );

  return (
    <div className="space-y-3.5">
      {/* Compact Soft Bento Mode Bar (No duplicated navigation buttons!) */}
      <div className="exam-bento-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* 2-Mode Switcher: Quick OMR Answer Key vs Full Question Editor */}
          <div className="inline-flex rounded-full bg-[#f2f4ef] p-1">
            <button
              type="button"
              onClick={() => setEditorMode('quick_key')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                editorMode === 'quick_key'
                  ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                  : 'text-[#5c6861] hover:text-[#1f2924]'
              }`}
            >
              <Zap size={13} className="text-[#d98b26]" aria-hidden="true" />
              <span>ตั้งเฉลยด่วน OMR</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorMode('write')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                editorMode === 'write'
                  ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                  : 'text-[#5c6861] hover:text-[#1f2924]'
              }`}
            >
              <FileText size={13} className="text-[#2f7d5b]" aria-hidden="true" />
              <span>พิมพ์โจทย์เต็ม</span>
            </button>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              unkeyedCount === 0
                ? 'bg-[#eaf5ef] text-[#1c573d]'
                : 'bg-[#fff5e6] text-[#c7741a]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                unkeyedCount === 0 ? 'bg-[#2f7d5b]' : 'bg-[#d98b26]'
              }`}
            />
            {questions.length} ข้อ ·{' '}
            {hasScaledScore
              ? `ดิบ ${totalPoints} → ลดทอนเต็ม ${effectiveTotalPoints} ค.`
              : `${effectiveTotalPoints} คะแนน`}
            {unkeyedCount > 0 ? ` · รอเฉลย ${unkeyedCount} ข้อ` : ' · เฉลยครบแล้ว'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsAiDrawerOpen((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#dfd3fb] bg-[#f5f0ff] px-3.5 text-xs font-extrabold text-[#6d28d9] transition hover:bg-[#ebe1ff]"
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>AI สร้างโจทย์</span>
          </button>

          <button
            type="button"
            onClick={onPrintOmr}
            title="ออกแบบและพิมพ์กระดาษคำตอบ OMR (แบบแม่แบบว่างหรือรายคนทั้งห้อง/เฉพาะบางคน)"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#bfe0cd] bg-[#eaf5ef] px-3.5 text-xs font-extrabold text-[#1c573d] transition hover:bg-[#dceee4]"
          >
            <Printer size={14} aria-hidden="true" />
            <span>พิมพ์กระดาษคำตอบ OMR</span>
          </button>

          {editorMode === 'write' ? (
            <>
              <button
                type="button"
                onClick={() => handlePrintQuestionPaper(false)}
                title="พิมพ์กระดาษโจทย์ข้อสอบ A4 แจกนักเรียน"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#cfe4fc] bg-[#eaf4ff] px-3.5 text-xs font-extrabold text-[#1d4ed8] transition hover:bg-[#dcebff]"
              >
                <Printer size={14} aria-hidden="true" />
                <span>พิมพ์ชุดข้อสอบ</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintQuestionPaper(true)}
                title="พิมพ์ชุดข้อสอบพร้อมตารางเฉลยสำหรับครู"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#4c5751] transition hover:bg-[#f5f7f3]"
              >
                <KeyRound size={13} aria-hidden="true" />
                <span>พิมพ์เฉลยครู</span>
              </button>
            </>
          ) : null}

          {onOpenSettings ? (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#dce3d7] bg-white px-3.5 text-xs font-bold text-[#4c5751] transition hover:bg-[#f5f7f3]"
            >
              <Settings2 size={14} aria-hidden="true" />
              <span>ตั้งค่าชุดสอบ</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => (onProceedToRun ? onProceedToRun() : onPrintOmr())}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-4 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105"
          >
            <span>ไปจัดสอบ / ตรวจ</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Inline Exam Title & Subject Bar (directly editable in Prepare Exam) */}
      <div className="exam-bento-card px-4 py-3">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <label className="block md:col-span-5">
            <span className="text-[11px] font-extrabold text-[#5c6861]">ชื่อชุดข้อสอบ</span>
            <input
              type="text"
              value={config.title}
              onChange={(e) => onChangeConfig({ ...config, title: e.target.value })}
              placeholder="พิมพ์ชื่อชุดข้อสอบ เช่น สอบหน่วยที่ 1 / กลางภาค"
              className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs font-extrabold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
            />
          </label>

          <div className="md:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-[#5c6861]">
                ชื่อวิชา{activeClassroomName ? ` (${activeClassroomName})` : ''}
              </span>
              {config.subjectCode ? (
                <span className="rounded-full bg-[#eaf5ef] px-2 py-0.5 text-[10px] font-extrabold text-[#1c573d]">
                  รหัสวิชา {config.subjectCode}
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex flex-wrap gap-1.5 sm:flex-nowrap">
              {availableSubjects.length > 0 ? (
                <select
                  aria-label="เลือกรหัสวิชาหรือรายวิชาในชั้น"
                  value={
                    config.subjectSource !== 'custom'
                      ? availableSubjects.find(
                          (s) =>
                            s.name === config.subjectName &&
                            (!config.subjectCode || s.code === config.subjectCode),
                        )?.key || '__custom__'
                      : '__custom__'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      onChangeConfig({
                        ...config,
                        subjectSource: 'custom',
                        subjectCode: undefined,
                      });
                      return;
                    }
                    const matched = availableSubjects.find((s) => s.key === val);
                    if (!matched) return;
                    onChangeConfig({
                      ...config,
                      subjectName: matched.name,
                      subjectCode: matched.code || undefined,
                      subjectSource: 'schedule',
                    });
                  }}
                  className="h-9 min-w-[175px] flex-1 rounded-xl border border-[#bfe0cd] bg-[#f4faf6] px-2.5 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                >
                  {availableSubjects.map((sub) => (
                    <option key={sub.key} value={sub.key}>
                      {sub.code ? `${sub.code} · ${sub.name}` : sub.name}
                    </option>
                  ))}
                  <option value="__custom__">กำหนดชื่อวิชาเอง</option>
                </select>
              ) : null}

              <input
                type="text"
                aria-label="กำหนดชื่อวิชาในหน้าเตรียมข้อสอบ"
                value={config.subjectName}
                onChange={(e) => {
                  const nextName = e.target.value;
                  const matched = availableSubjects.find(
                    (s) => s.name.trim().toLowerCase() === nextName.trim().toLowerCase(),
                  );
                  onChangeConfig({
                    ...config,
                    subjectName: nextName,
                    subjectSource: matched ? 'schedule' : 'custom',
                    subjectCode: matched ? matched.code || undefined : undefined,
                  });
                }}
                placeholder="พิมพ์หรือแก้ไขชื่อวิชา..."
                className="h-9 min-w-[180px] flex-1 rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-[#dce3d7] pt-3 sm:grid-cols-2 lg:grid-cols-12">
          <label className="block lg:col-span-5">
            <span className="text-[11px] font-extrabold text-[#5c6861]">เรื่องที่สอบ</span>
            <input
              type="text"
              value={config.paperDetails?.topic ?? ''}
              placeholder="เช่น โจทย์ปัญหาการบวกและการลบ"
              onChange={(event) => updatePaperDetails({ topic: event.currentTarget.value })}
              className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
            />
          </label>
          <label className="block lg:col-span-3">
            <span className="text-[11px] font-extrabold text-[#5c6861]">หน่วยที่สอบ</span>
            <input
              type="text"
              value={config.paperDetails?.unit ?? getExamUnitFromTitle(config.title)}
              placeholder="เช่น หน่วยที่ 1"
              onChange={(event) => updatePaperDetails({ unit: event.currentTarget.value })}
              className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
            />
          </label>
          <label className="block lg:col-span-2">
            <span className="text-[11px] font-extrabold text-[#5c6861]">เวลาสอบ (นาที)</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={config.paperDetails?.durationMinutes ?? ''}
              placeholder="เช่น 40"
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                updatePaperDetails({ durationMinutes: Number.isSafeInteger(value) && value > 0 ? value : undefined });
              }}
              className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
            />
          </label>
          <label className="block lg:col-span-2">
            <span className="text-[11px] font-extrabold text-[#5c6861]">คอลัมน์ข้อสอบ</span>
            <select
              value={config.paperDetails?.columns === 2 ? '2' : '1'}
              onChange={(event) => updatePaperDetails({ columns: event.currentTarget.value === '2' ? 2 : 1 })}
              className="mt-1 h-9 w-full rounded-xl border border-[#dce3d7] bg-[#fafbf9] px-3 text-xs text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
            >
              <option value="1">1 คอลัมน์</option>
              <option value="2">2 คอลัมน์</option>
            </select>
          </label>
        </div>
      </div>

      {/* Collapsible Cute AI Prompt Strip */}
      {isAiDrawerOpen ? (
        <div className="exam-bento-card border-[#dfd3fb]! bg-gradient-to-r from-[#faf7ff] to-white p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="flex items-center gap-1.5 text-xs font-extrabold text-[#5b21b6]">
                <Sparkles size={13} aria-hidden="true" />
                <span>ให้ AI ช่วยออกข้อสอบพร้อมเฉลยอัตโนมัติ</span>
              </label>
              <input
                type="text"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder="พิมพ์เรื่องที่ต้องการออกสอบ เช่น เศษส่วน ป.5, แรงและการเคลื่อนที่, คำราชาศัพท์..."
                className="mt-1.5 h-10 w-full rounded-full border border-[#dfd3fb] bg-white px-4 text-xs font-semibold text-[#1f2924] outline-none focus:border-[#7c3aed]"
              />
            </div>
            <div className="w-40">
              <label className="block text-[11px] font-bold text-[#6d28d9]">
                จำนวนข้อ (ชุดนี้ {config.totalQuestions} ข้อ)
              </label>
              <select
                value={aiCount}
                onChange={(e) => setAiCount(Number(e.target.value))}
                className="mt-1.5 h-10 w-full rounded-full border border-[#dfd3fb] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none"
              >
                {Array.from(
                  new Set([
                    5,
                    10,
                    15,
                    20,
                    25,
                    30,
                    40,
                    50,
                    Math.max(1, Math.min(60, config.totalQuestions || 20)),
                  ]),
                )
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} ข้อ{n === config.totalQuestions ? ' (ตามชุดสอบ)' : ''}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="button"
              disabled={isGeneratingAi}
              onClick={() => void handleGenerateWithAi()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-[#7c3aed] px-5 text-xs font-extrabold text-white transition hover:bg-[#6d28d9] disabled:opacity-50"
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>{isGeneratingAi ? 'กำลังสร้าง...' : 'สร้างเลย'}</span>
            </button>
          </div>
        </div>
      ) : null}

      {aiMessage ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#bfe0cd] bg-[#eaf5ef] px-4 py-2.5 text-xs font-bold text-[#1c573d]">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 size={15} aria-hidden="true" />
            {aiMessage}
          </span>
          <button type="button" onClick={() => setAiMessage(null)} className="underline">
            ปิด
          </button>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* MODE A: QUICK OMR ANSWER KEY (ตั้งเฉลยด่วน 30 วินาที สำหรับครูที่มีไฟล์โจทย์แล้ว) */}
      {/* ===================================================================== */}
      {editorMode === 'quick_key' ? (
        <div className="exam-bento-card p-5 space-y-4">
          <div className="flex flex-col gap-3 border-b border-[#eff1ec] pb-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#f5dfc0] bg-[#fff5e6] text-[#c7741a]">
                <KeyRound size={15} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[15px] font-extrabold text-[#1f2924]">
                  กระดานตั้งเฉลยด่วน OMR
                </h2>
                <p className="text-xs font-medium text-[#75827a]">
                  สำหรับครูที่มีไฟล์ข้อสอบ Word/PDF อยู่แล้ว — แตะวงกลมเพื่อตั้งเฉลยได้เลย ไม่ต้องพิมพ์โจทย์
                </p>
              </div>
            </div>

            {/* Compact Quick Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-full border border-[#e5e8e1] bg-[#fafbf9] px-2.5 py-1 text-xs font-bold text-[#4c5751]">
                <span>จำนวนข้อ:</span>
                <select
                  value={[10, 15, 20, 25, 30, 40, 50, 60].includes(questions.length) ? questions.length : 'custom'}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) handleSetQuestionCount(v);
                  }}
                  className="bg-transparent font-extrabold text-[#1c573d] outline-none"
                >
                  {[10, 15, 20, 25, 30, 40, 50, 60].map((n) => (
                    <option key={n} value={n}>
                      {n} ข้อ
                    </option>
                  ))}
                  {![10, 15, 20, 25, 30, 40, 50, 60].includes(questions.length) ? (
                    <option value="custom">{questions.length} ข้อ</option>
                  ) : null}
                </select>
              </div>

              <div className="inline-flex items-center rounded-full border border-[#e5e8e1] bg-[#fafbf9] p-0.5 text-xs font-bold">
                {([3, 4, 5] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleSetChoicesCount(cnt)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition ${
                      choiceCount === cnt
                        ? 'bg-[#2f7d5b] text-white'
                        : 'text-[#5c6861] hover:text-[#1f2924]'
                    }`}
                  >
                    {cnt} ตัวเลือก
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center rounded-full border border-[#e5e8e1] bg-[#fafbf9] p-0.5 text-xs font-bold">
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
                    onClick={() => onChangeConfig({ ...config, choiceLabelType: opt.value })}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition ${
                      (config.choiceLabelType || 'THAI') === opt.value
                        ? 'bg-[#eaf5ef] text-[#1c573d]'
                        : 'text-[#5c6861] hover:text-[#1f2924]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 rounded-full border border-[#e5e8e1] bg-[#fafbf9] px-2.5 py-1 text-[11px] font-bold text-[#5c6861]">
                <span>คะแนนทุกข้อ:</span>
                {[0.25, 0.5, 1, 2].map((pts) => (
                  <button
                    key={pts}
                    type="button"
                    onClick={() => handleSetAllPoints(pts)}
                    className="rounded-full bg-white px-2 py-0.5 font-extrabold text-[#1f2924] ring-1 ring-[#dce3d7] hover:bg-[#eaf5ef] hover:text-[#1c573d]"
                  >
                    {pts}
                  </button>
                ))}
              </div>

              <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[#cfe4fc] bg-[#f4f9ff] px-2.5 py-1 text-[11px] font-bold text-[#1e3a8a]">
                <span>ลดทอนคะแนนเต็ม:</span>
                <button
                  type="button"
                  onClick={() => handleSetScaledMaxScore(null)}
                  className={`rounded-full px-2 py-0.5 font-extrabold transition ${
                    !hasScaledScore
                      ? 'bg-[#2563eb] text-white'
                      : 'bg-white text-[#4c5751] ring-1 ring-[#dbeafe] hover:bg-[#eaf4ff]'
                  }`}
                >
                  ไม่ลดทอน ({totalPoints})
                </button>
                {[5, 10, 15, 20].map((targetPts) => (
                  <button
                    key={targetPts}
                    type="button"
                    onClick={() => handleSetScaledMaxScore(targetPts)}
                    className={`rounded-full px-2 py-0.5 font-extrabold transition ${
                      hasScaledScore && Number(config.scaledMaxScore) === targetPts
                        ? 'bg-[#2563eb] text-white'
                        : 'bg-white text-[#1d4ed8] ring-1 ring-[#cfe4fc] hover:bg-[#eaf4ff]'
                    }`}
                  >
                    {targetPts} ค.
                  </button>
                ))}
                <input
                  aria-label="กำหนดคะแนนเต็มหลังลดทอน"
                  type="number"
                  min={0.05}
                  max={500}
                  step="any"
                  placeholder="กำหนดเอง"
                  value={scaledDraft ?? (hasScaledScore ? String(Number(config.scaledMaxScore)) : '')}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setScaledDraft(raw);
                    const trimmed = raw.trim();
                    if (!trimmed) {
                      handleSetScaledMaxScore(null);
                      return;
                    }
                    const num = Number(trimmed);
                    if (Number.isFinite(num) && num >= 0.05) {
                      handleSetScaledMaxScore(num);
                    }
                  }}
                  onBlur={() => setScaledDraft(null)}
                  className="h-6 w-16 rounded-full border border-[#cfe4fc] bg-white px-2 text-center text-[11px] font-extrabold text-[#1e3a8a] outline-none focus:border-[#2563eb]"
                />
              </div>

              <button
                type="button"
                onClick={() => setIsQuickPasteOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#f5dfc0] bg-[#fff5e6] px-3 text-[11px] font-extrabold text-[#c7741a] transition hover:bg-[#ffecd1]"
              >
                <ClipboardList size={13} aria-hidden="true" />
                <span>วางเฉลยรวดเดียว</span>
              </button>
            </div>
          </div>

          {/* 2-Column Tactile Bubble Answer Grid */}
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2">
            {singleChoiceQuestions.map((q) => {
              const currentKey = (q.correctChoice || '').toUpperCase();
              const isBonus = Boolean(config.bonusQuestions?.[q.number]);
              return (
                <div
                  key={q.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 transition ${
                    isBonus
                      ? 'border-[#cfe4fc] bg-[#f4f9ff]'
                      : 'border-[#eff1ec] bg-[#fafbf9] hover:border-[#d5e5db] hover:bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-7 w-9 place-items-center rounded-xl bg-white text-xs font-extrabold tabular-nums text-[#1f2924] ring-1 ring-[#e5e8e1]">
                      {q.number}
                    </span>

                    <div className="flex items-center gap-1.5">
                      {Array.from({ length: choiceCount }, (_, cIdx) => {
                        const code = normalizeChoiceKey(cIdx);
                        const label = getChoiceDisplayLabel(config.choiceLabelType, cIdx);
                        const isSelected =
                          q.type === 'single_choice'
                            ? currentKey === code
                            : (q.correctChoices || []).includes(code);

                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => {
                              if (q.type === 'single_choice') {
                                handleUpdateQuestion(q.id, { correctChoice: code });
                              } else {
                                const set = new Set(q.correctChoices || []);
                                if (set.has(code)) set.delete(code);
                                else set.add(code);
                                handleUpdateQuestion(q.id, { correctChoices: Array.from(set).sort() });
                              }
                            }}
                            aria-label={`ข้อ ${q.number} เฉลย ${label}`}
                            aria-pressed={isSelected}
                            className={`exam-bubble-btn ${isSelected ? 'is-selected' : ''}`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleBonusQuestion(q.number)}
                      title={isBonus ? 'ยกเลิกแจกฟรีข้อนี้' : 'ตั้งเป็นข้อแจกฟรี (ตอบอะไรก็ได้คะแนน)'}
                      className={`inline-flex h-7 items-center gap-1 rounded-full px-2 text-[10.5px] font-extrabold transition ${
                        isBonus
                          ? 'bg-[#2563eb] text-white shadow-2xs'
                          : 'bg-white text-[#75827a] ring-1 ring-[#e5e8e1] hover:bg-[#eaf4ff] hover:text-[#1d4ed8]'
                      }`}
                    >
                      <Gift size={11} aria-hidden="true" />
                      <span>ฟรี</span>
                    </button>

                    <label className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#75827a] ring-1 ring-[#e5e8e1]">
                      <input
                        type="number"
                        min="0"
                        max="500"
                        step="any"
                        value={pointDrafts[q.id] ?? String(q.points)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setPointDrafts((prev) => ({ ...prev, [q.id]: raw }));
                          if (raw.trim() === '') return;
                          const n = Number(raw);
                          if (Number.isFinite(n) && n >= 0) {
                            handleUpdateQuestion(q.id, {
                              points: Math.min(500, roundScoreTo2Decimals(n)),
                            });
                          }
                        }}
                        onBlur={() =>
                          setPointDrafts((prev) => {
                            const next = { ...prev };
                            delete next[q.id];
                            return next;
                          })
                        }
                        className="w-11 bg-transparent text-center font-extrabold text-[#1f2924] outline-none"
                      />
                      <span>ค.</span>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eff1ec] pt-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleAddQuestion(1)}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-3 text-xs font-bold text-[#1c573d] hover:bg-[#eaf5ef]"
              >
                <Plus size={13} aria-hidden="true" />
                <span>เพิ่ม +1 ข้อ</span>
              </button>
              <button
                type="button"
                onClick={() => setEditorMode('write')}
                className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-bold text-[#5c6861] hover:bg-[#f2f4ef]"
              >
                <FileText size={13} aria-hidden="true" />
                <span>สลับไปพิมพ์โจทย์/เพิ่มข้ออัตนัย</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => (onProceedToRun ? onProceedToRun() : onPrintOmr())}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-4 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105"
            >
              <span>เสร็จแล้ว ไปพิมพ์กระดาษ / สแกนตรวจ</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        /* ===================================================================== */
        /* MODE B: FULL QUESTION EDITOR (2-Column Airy Soft Bento — No Right Clutter!) */
        /* ===================================================================== */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* LEFT COLUMN: Compact Question Navigator (3 cols) */}
          <aside className="exam-bento-card p-4 lg:col-span-3 lg:sticky lg:top-20 lg:self-start">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-extrabold text-[#1f2924]">สารบัญข้อสอบ</p>
                <p className="text-[11px] font-medium text-[#75827a]">
                  คลิกเลขข้อเพื่อกระโดดไปแก้ไข
                </p>
              </div>
              <select
                aria-label="เปลี่ยนจำนวนข้อสอบ"
                value={[10, 15, 20, 25, 30, 40, 50, 60].includes(questions.length) ? questions.length : 'custom'}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0) handleSetQuestionCount(v);
                }}
                className="h-7 cursor-pointer rounded-full bg-[#eaf5ef] px-2.5 text-[11px] font-extrabold text-[#1c573d] outline-none"
              >
                {[10, 15, 20, 25, 30, 40, 50, 60].map((n) => (
                  <option key={n} value={n}>
                    {n} ข้อ
                  </option>
                ))}
                {![10, 15, 20, 25, 30, 40, 50, 60].includes(questions.length) ? (
                  <option value="custom">{questions.length} ข้อ</option>
                ) : null}
              </select>
            </div>

            <div className="mt-3.5 space-y-3.5">
              {activeSections.map((section) => {
                const sectionItems = questions.filter((q) => q.sectionIndex === section.sectionIndex);
                return (
                  <div key={section.sectionIndex} className="space-y-1.5">
                    <span className="block text-[11px] font-bold text-[#6e7b73]">
                      {section.shortLabel} ({sectionItems.length})
                    </span>
                    <div className="grid grid-cols-5 gap-1.5">
                      {sectionItems.map((q) => {
                        const isActive = activeQuestionId === q.id;
                        const keyed = isQuestionKeyed(q);
                        return (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => scrollToQuestion(q.id)}
                            className={`relative h-8 rounded-xl border text-xs font-extrabold transition ${
                              isActive
                                ? 'border-[#2f7d5b] bg-[#2f7d5b] text-white shadow-2xs'
                                : 'border-[#e5e8e1] bg-[#fafbf9] text-[#1f2924] hover:border-[#2f7d5b] hover:bg-[#eaf5ef]'
                            }`}
                          >
                            {q.number}
                            <span
                              className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${
                                isActive
                                  ? 'bg-white/80'
                                  : keyed
                                    ? 'bg-[#2f7d5b]'
                                    : 'bg-[#d98b26]'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Clean Add Question Menu */}
            <div className="mt-4 space-y-2 border-t border-[#eff1ec] pt-3">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#1e3a8a]">
                <span>ลดทอนคะแนนเต็ม</span>
                <span className="font-extrabold">
                  {hasScaledScore ? `เต็ม ${effectiveTotalPoints} ค.` : `ดิบ ${totalPoints} ค.`}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => handleSetScaledMaxScore(null)}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold transition ${
                    !hasScaledScore
                      ? 'bg-[#2563eb] text-white'
                      : 'bg-[#fafbf9] text-[#5c6861] ring-1 ring-[#e5e8e1]'
                  }`}
                >
                  ไม่ลดทอน
                </button>
                {[5, 10, 15, 20].map((targetPts) => (
                  <button
                    key={targetPts}
                    type="button"
                    onClick={() => handleSetScaledMaxScore(targetPts)}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold transition ${
                      hasScaledScore && Number(config.scaledMaxScore) === targetPts
                        ? 'bg-[#2563eb] text-white'
                        : 'bg-[#f4f9ff] text-[#1d4ed8] ring-1 ring-[#cfe4fc]'
                    }`}
                  >
                    {targetPts} ค.
                  </button>
                ))}
                <input
                  aria-label="กำหนดคะแนนเต็มหลังลดทอนในโหมดพิมพ์โจทย์"
                  type="number"
                  min={0.05}
                  max={500}
                  step="any"
                  placeholder="เอง"
                  value={scaledDraft ?? (hasScaledScore ? String(Number(config.scaledMaxScore)) : '')}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setScaledDraft(raw);
                    const trimmed = raw.trim();
                    if (!trimmed) {
                      handleSetScaledMaxScore(null);
                      return;
                    }
                    const num = Number(trimmed);
                    if (Number.isFinite(num) && num >= 0.05) {
                      handleSetScaledMaxScore(num);
                    }
                  }}
                  onBlur={() => setScaledDraft(null)}
                  className="h-6 w-12 rounded-full border border-[#cfe4fc] bg-white px-1.5 text-center text-[10px] font-extrabold text-[#1e3a8a] outline-none focus:border-[#2563eb]"
                />
              </div>
            </div>

            <div className="relative mt-3 border-t border-[#eff1ec] pt-3">
              <button
                type="button"
                onClick={() => setIsAddMenuOpen((o) => !o)}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#eaf5ef] text-xs font-extrabold text-[#1c573d] transition hover:bg-[#dceee4]"
              >
                <Plus size={14} aria-hidden="true" />
                <span>เพิ่มข้อสอบใหม่</span>
              </button>

              {isAddMenuOpen ? (
                <div className="mt-2 space-y-1 rounded-2xl border border-[#e5e8e1] bg-[#fafbf9] p-1.5">
                  {SECTION_DEFS.map((sec) => (
                    <button
                      key={sec.sectionIndex}
                      type="button"
                      onClick={() => handleAddQuestion(sec.sectionIndex)}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-bold text-[#1f2924] hover:bg-white"
                    >
                      <span>+ {sec.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </aside>

          {/* MAIN COLUMN: Spacious Question Editor Cards (9 cols — 3-4 questions visible at once!) */}
          <section className="space-y-3 lg:col-span-9" aria-label="ตัวแก้ไขข้อสอบ">
            {questions.map((q) => {
              const sectionMeta = SECTION_DEFS.find((s) => s.sectionIndex === q.sectionIndex) || SECTION_DEFS[0];
              return (
                <div
                  key={q.id}
                  ref={(el) => {
                    questionRefs.current[q.id] = el;
                  }}
                  onFocus={() => setActiveQuestionId(q.id)}
                  className={`exam-bento-card p-4 transition ${
                    activeQuestionId === q.id ? 'border-[#2f7d5b]! ring-2 ring-[#2f7d5b]/10' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-xl bg-[#f2f4ef] px-2.5 py-1 text-xs font-extrabold text-[#1f2924]">
                        ข้อ {q.number}
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${sectionMeta.badgeClass}`}>
                        {sectionMeta.shortLabel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        ref={(el) => {
                          imageInputRefs.current[q.id] = el;
                        }}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const pickedFile = e.target.files?.[0];
                          e.target.value = '';
                          if (pickedFile) {
                            void handleAttachQuestionImage(q, pickedFile);
                          }
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploadingImageQuestionId === q.id}
                        onClick={() => imageInputRefs.current[q.id]?.click()}
                        title="แนบภาพประกอบข้อสอบ (แปลง .webp อัตโนมัติและเก็บขึ้น Google Drive)"
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-[#d6e7db] bg-[#f4faf6] px-2.5 text-[11px] font-bold text-[#1c573d] transition hover:bg-[#eaf5ef] disabled:opacity-50"
                      >
                        {uploadingImageQuestionId === q.id ? (
                          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <ImagePlus size={12} aria-hidden="true" />
                        )}
                        <span>
                          {uploadingImageQuestionId === q.id
                            ? 'กำลังอัปโหลด...'
                            : q.imageFileId || q.imageUrl
                              ? 'เปลี่ยนภาพ'
                              : 'แนบภาพ'}
                        </span>
                      </button>
                      <label className="inline-flex items-center gap-1 rounded-full border border-[#e5e8e1] bg-[#fafbf9] px-2.5 py-1 text-[11px] font-bold text-[#5c6861]">
                        <span>คะแนน</span>
                        <input
                          type="number"
                          min="0"
                          max="500"
                          step="any"
                          value={pointDrafts[q.id] ?? String(q.points)}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setPointDrafts((prev) => ({ ...prev, [q.id]: raw }));
                            if (raw.trim() === '') return;
                            const n = Number(raw);
                            if (Number.isFinite(n) && n >= 0) {
                              handleUpdateQuestion(q.id, {
                                points: Math.min(500, roundScoreTo2Decimals(n)),
                              });
                            }
                          }}
                          onBlur={() =>
                            setPointDrafts((prev) => {
                              const next = { ...prev };
                              delete next[q.id];
                              return next;
                            })
                          }
                          className="w-12 bg-transparent text-center font-extrabold text-[#1f2924] outline-none"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => handleDuplicateQuestion(q)}
                        title="ทำสำเนาข้อนี้"
                        className="grid h-7 w-7 place-items-center rounded-full text-[#75827a] hover:bg-[#f2f4ef] hover:text-[#1f2924]"
                      >
                        <Copy size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={questions.length <= 1}
                        onClick={() => handleDeleteQuestion(q.id)}
                        title="ลบข้อนี้"
                        className="grid h-7 w-7 place-items-center rounded-full text-[#75827a] hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Question Prompt (supports Ctrl+V / Cmd+V pasted image) */}
                  <input
                    type="text"
                    value={q.prompt}
                    onChange={(e) => handleUpdateQuestion(q.id, { prompt: e.target.value })}
                    onPaste={(e) => {
                      const imgItem = Array.from(e.clipboardData?.items || []).find((item) =>
                        item.type.startsWith('image/'),
                      );
                      const pastedFile = imgItem?.getAsFile();
                      if (pastedFile) {
                        e.preventDefault();
                        void handleAttachQuestionImage(q, pastedFile);
                      }
                    }}
                    placeholder={`พิมพ์คำถามข้อที่ ${q.number}... (หรือวางภาพ Ctrl+V)`}
                    className="mt-2.5 h-10 w-full rounded-2xl border border-[#e5e8e1] bg-[#fafbf9] px-3.5 text-sm font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                  />

                  {/* Question Image Attachment Preview & Print-Size Controls */}
                  {uploadingImageQuestionId === q.id && !q.imageFileId && !q.imageUrl ? (
                    <div className="mt-2.5 flex items-center gap-2 rounded-2xl border border-[#d6e7db] bg-[#f4faf6] px-3.5 py-3 text-xs font-bold text-[#1c573d]">
                      <Loader2 size={15} className="animate-spin shrink-0" aria-hidden="true" />
                      <span>กำลังบีบอัดเป็นไฟล์ .webp และบันทึกลง Google Drive…</span>
                    </div>
                  ) : null}

                  {(q.imageFileId || q.imageUrl) && (() => {
                    const previewSrc = resolvedImageUrls[q.id] || q.imageUrl || '';
                    const widthPct = Math.max(25, Math.min(100, Math.round(q.imageWidthPercent ?? 65)));
                    return (
                      <div className="mt-2.5 space-y-2.5 rounded-2xl border border-[#dce6dc] bg-[#f9fbf8] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-extrabold ${
                                q.imageStorageProvider === 'google_drive'
                                  ? 'bg-[#eaf5ef] text-[#1c573d]'
                                  : 'bg-[#f1f4f0] text-[#4c5751]'
                              }`}
                            >
                              <Cloud size={11} aria-hidden="true" />
                              {q.imageStorageProvider === 'google_drive'
                                ? 'Google Drive'
                                : q.imageStorageProvider === 'supabase'
                                  ? 'คลาวด์สำรอง'
                                  : 'ในเครื่อง'}
                            </span>
                            <span className="rounded-full bg-white px-2 py-0.5 font-bold text-[#5c6861] ring-1 ring-[#e5e8e1]">
                              .webp{q.imageSizeBytes ? ` · ${formatFileBytes(q.imageSizeBytes)}` : ''}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!previewSrc || uploadingImageQuestionId === q.id}
                              onClick={() => setEditingImageQuestionId(q.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-full border border-[#cfe2d5] bg-white px-2.5 text-[11px] font-bold text-[#1c573d] transition hover:bg-[#eaf5ef] disabled:opacity-45"
                            >
                              <Crop size={11} aria-hidden="true" />
                              <span>ครอบตัด / ตกแต่ง</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveQuestionImage(q.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 text-[11px] font-bold text-rose-600 transition hover:bg-rose-50"
                            >
                              <Trash2 size={11} aria-hidden="true" />
                              <span>ลบภาพ</span>
                            </button>
                          </div>
                        </div>

                        {/* Paper-Proportional Live Preview */}
                        <div className="rounded-xl border border-[#e3e9e0] bg-white p-3">
                          {previewSrc ? (
                            <img
                              src={previewSrc}
                              alt={`ภาพประกอบข้อ ${q.number}`}
                              style={{ width: `${widthPct}%` }}
                              className="mx-auto block max-h-[340px] max-w-full rounded border border-[#e7ece5] object-contain"
                            />
                          ) : (
                            <div className="flex h-24 items-center justify-center gap-2 text-xs font-semibold text-[#6e7b73]">
                              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                              <span>กำลังโหลดภาพจาก Google Drive…</span>
                            </div>
                          )}
                        </div>

                        {/* Print Size Presets, Fine Slider & Optional Caption */}
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-extrabold text-[#4c5751]">ขนาดเวลาพิมพ์:</span>
                          <div className="flex flex-wrap items-center gap-1">
                            {(
                              [
                                { label: 'เล็ก 35%', value: 35 },
                                { label: 'กลาง 60%', value: 60 },
                                { label: 'ใหญ่ 80%', value: 80 },
                                { label: 'เต็ม 100%', value: 100 },
                              ] as const
                            ).map((preset) => (
                              <button
                                key={preset.value}
                                type="button"
                                onClick={() =>
                                  handleUpdateQuestion(q.id, { imageWidthPercent: preset.value })
                                }
                                className={`h-7 rounded-full px-2.5 text-[11px] font-extrabold transition ${
                                  widthPct === preset.value
                                    ? 'bg-[#2f7d5b] text-white'
                                    : 'bg-white text-[#4c5751] ring-1 ring-[#dce3d7] hover:bg-[#eaf5ef]'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex min-w-[140px] flex-1 items-center gap-2">
                            <input
                              type="range"
                              min={25}
                              max={100}
                              step={5}
                              aria-label={`ปรับขนาดภาพประกอบข้อ ${q.number}`}
                              value={widthPct}
                              onChange={(e) =>
                                handleUpdateQuestion(q.id, {
                                  imageWidthPercent: Number(e.target.value),
                                })
                              }
                              className="h-1.5 flex-1 cursor-pointer accent-[#2f7d5b]"
                            />
                            <span className="w-10 text-right text-[11px] font-extrabold tabular-nums text-[#1c573d]">
                              {widthPct}%
                            </span>
                          </div>
                        </div>

                        <input
                          type="text"
                          value={q.imageCaption || ''}
                          onChange={(e) =>
                            handleUpdateQuestion(q.id, { imageCaption: e.target.value })
                          }
                          placeholder="คำอธิบายใต้ภาพ (ไม่บังคับ) เช่น รูปที่ 1 แสดงวงจรไฟฟ้า"
                          className="h-8 w-full rounded-xl border border-[#dce5db] bg-white px-3 text-xs font-medium text-[#1f2924] outline-none focus:border-[#2f7d5b]"
                        />
                      </div>
                    );
                  })()}

                  {/* Choices (Single or Multiple) */}
                  {(q.type === 'single_choice' || q.type === 'multiple_choice') && (
                    <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                      {(q.choices || []).map((choiceText, cIdx) => {
                        const choiceCode = normalizeChoiceKey(cIdx);
                        const isCorrect =
                          q.type === 'single_choice'
                            ? (q.correctChoice || '').toUpperCase() === choiceCode
                            : (q.correctChoices || []).includes(choiceCode);
                        const choiceLabel = getChoiceDisplayLabel(config.choiceLabelType, cIdx);

                        const toggleCorrect = () => {
                          if (q.type === 'single_choice') {
                            handleUpdateQuestion(q.id, { correctChoice: choiceCode });
                          } else {
                            const current = new Set(q.correctChoices || []);
                            if (current.has(choiceCode)) current.delete(choiceCode);
                            else current.add(choiceCode);
                            handleUpdateQuestion(q.id, { correctChoices: Array.from(current).sort() });
                          }
                        };

                        return (
                          <div
                            key={`${q.id}-c-${cIdx}`}
                            className={`flex items-center gap-2 rounded-2xl border px-2.5 py-1.5 transition ${
                              isCorrect
                                ? 'border-[#bfe0cd] bg-[#eaf5ef]/75'
                                : 'border-[#eff1ec] bg-[#fafbf9]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={toggleCorrect}
                              title={isCorrect ? 'เฉลยที่ถูกต้อง' : 'คลิกเพื่อตั้งเป็นคำตอบที่ถูก'}
                              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-extrabold transition ${
                                isCorrect
                                  ? 'bg-[#2f7d5b] text-white shadow-2xs'
                                  : 'border border-[#dce3d7] bg-white text-[#5c6861] hover:border-[#2f7d5b]'
                              }`}
                            >
                              {isCorrect ? <Check size={13} aria-hidden="true" /> : choiceLabel}
                            </button>
                            <input
                              type="text"
                              value={choiceText}
                              onChange={(e) => {
                                const nextChoices = [...(q.choices || [])];
                                nextChoices[cIdx] = e.target.value;
                                handleUpdateQuestion(q.id, { choices: nextChoices });
                              }}
                              onKeyDown={(e) => {
                                if (
                                  e.key === 'Enter' &&
                                  cIdx === (q.choices?.length || 0) - 1 &&
                                  (q.choices?.length || 0) < 5
                                ) {
                                  e.preventDefault();
                                  const nextChoices = [
                                    ...(q.choices || []),
                                    `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, q.choices?.length || 0)}`,
                                  ];
                                  const nextQuestions = questions.map((item) =>
                                    item.id === q.id ? { ...item, choices: nextChoices } : item,
                                  );
                                  commitQuestions(
                                    nextQuestions,
                                    nextChoices.length > (config.choicesCount || 4) && nextChoices.length <= 5
                                      ? { choicesCount: nextChoices.length as 3 | 4 | 5 }
                                      : undefined,
                                  );
                                }
                              }}
                              placeholder={`ตัวเลือก ${choiceLabel}`}
                              className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-[#1f2924] outline-none"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Short Answer Accepted Responses */}
                  {q.type === 'short_answer' && (
                    <div className="mt-2.5 rounded-2xl border border-[#eff1ec] bg-[#fafbf9] p-3">
                      <p className="text-[11px] font-bold text-[#5c6861]">
                        คำตอบที่ตรวจให้ผ่านอัตโนมัติ ({q.acceptedTextAnswers?.length || 0} คำตอบ):
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(q.acceptedTextAnswers || []).map((ans, idx) => (
                          <span
                            key={`${q.id}-ans-${idx}`}
                            className="inline-flex items-center gap-1 rounded-full border border-[#bfe0cd] bg-[#eaf5ef] px-2.5 py-0.5 text-xs font-bold text-[#1c573d]"
                          >
                            <CheckCircle2 size={12} aria-hidden="true" />
                            <span>{ans}</span>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateQuestion(q.id, {
                                  acceptedTextAnswers: (q.acceptedTextAnswers || []).filter((_, i) => i !== idx),
                                })
                              }
                              className="ml-0.5 text-[#2f7d5b] hover:text-rose-600"
                              aria-label="ลบคำตอบนี้"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={shortAnswerDraft[q.id] || ''}
                          onChange={(e) => setShortAnswerDraft((d) => ({ ...d, [q.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const val = (shortAnswerDraft[q.id] || '').trim();
                              if (!val) return;
                              handleUpdateQuestion(q.id, {
                                acceptedTextAnswers: [...(q.acceptedTextAnswers || []), val],
                              });
                              setShortAnswerDraft((d) => ({ ...d, [q.id]: '' }));
                            }
                          }}
                          placeholder="พิมพ์คำตอบที่ถูกต้องแล้วกด Enter (เช่น H2O)"
                          className="h-9 flex-1 rounded-full border border-[#dce3d7] bg-white px-3.5 text-xs font-medium outline-none focus:border-[#2f7d5b]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = (shortAnswerDraft[q.id] || '').trim();
                            if (!val) return;
                            handleUpdateQuestion(q.id, {
                              acceptedTextAnswers: [...(q.acceptedTextAnswers || []), val],
                            });
                            setShortAnswerDraft((d) => ({ ...d, [q.id]: '' }));
                          }}
                          className="rounded-full bg-[#2f7d5b] px-4 text-xs font-extrabold text-white"
                        >
                          เพิ่ม
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Essay Info */}
                  {q.type === 'essay' && (
                    <p className="mt-2.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#75827a]">
                      <Eye size={13} aria-hidden="true" />
                      ข้อสอบอัตนัย — นักเรียนพิมพ์ตอบบนมือถือได้ และครูตรวจให้คะแนนภายหลัง
                    </p>
                  )}
                </div>
              );
            })}

            {/* Bottom Add Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {SECTION_DEFS.map((sec) => (
                <button
                  key={sec.sectionIndex}
                  type="button"
                  onClick={() => handleAddQuestion(sec.sectionIndex)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-dashed border-[#c7d2ca] bg-white px-3.5 text-xs font-bold text-[#1c573d] hover:border-[#2f7d5b] hover:bg-[#eaf5ef]/60"
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>เพิ่ม{sec.shortLabel}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Quick Paste Answer Keys Modal */}
      {isQuickPasteOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="วางเฉลยรวดเดียว"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          onClick={() => setIsQuickPasteOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f5dfc0] bg-[#fff5e6] text-[#c7741a]">
                  <ClipboardList size={17} aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-[#1f2924]">วางเฉลยรวดเดียว (Quick Paste)</h3>
                  <p className="text-[11px] font-medium text-[#75827a]">
                    รองรับทั้ง ก ข ค ง, A B C D หรือแบบใส่เลขข้อ (1.ก 2.ข 3.ค)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickPasteOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-full text-[#75827a] hover:bg-[#f2f4ef]"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <textarea
              rows={5}
              value={quickPasteText}
              onChange={(e) => setQuickPasteText(e.target.value)}
              placeholder={'ตัวอย่าง:\n1.ก 2.ข 3.ค 4.ง 5.ก\nหรือพิมพ์เรียงตัวอักษร: กขคงกขคง...'}
              className="w-full rounded-2xl border border-[#dce3d7] bg-[#fafbf9] p-3.5 text-xs font-semibold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsQuickPasteOpen(false)}
                className="h-9 rounded-full border border-[#dce3d7] bg-white px-4 text-xs font-bold text-[#5c6861] hover:bg-[#f5f7f3]"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleApplyQuickPaste}
                className="h-9 rounded-full bg-[#2f7d5b] px-5 text-xs font-extrabold text-white shadow-2xs hover:brightness-105"
              >
                นำเฉลยไปใช้ทันที
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Question Image Crop & Enhance Modal */}
      {(() => {
        if (!editingImageQuestionId) return null;
        const editingQuestion = questions.find((q) => q.id === editingImageQuestionId);
        if (!editingQuestion) return null;
        const modalSrc = resolvedImageUrls[editingQuestion.id] || editingQuestion.imageUrl || '';
        if (!modalSrc) return null;
        return (
          <ExamImageEditorModal
            key={`${editingQuestion.id}:${editingQuestion.imageFileId || editingQuestion.imageUrl || ''}`}
            open
            imageSrc={modalSrc}
            questionNumber={editingQuestion.number}
            fileName={editingQuestion.imageFileName}
            saving={uploadingImageQuestionId === editingQuestion.id}
            onClose={() => {
              if (uploadingImageQuestionId !== editingQuestion.id) {
                setEditingImageQuestionId(null);
              }
            }}
            onSave={async (editedFile) => {
              await handleAttachQuestionImage(editingQuestion, editedFile);
              setEditingImageQuestionId(null);
            }}
          />
        );
      })()}
    </div>
  );
}
