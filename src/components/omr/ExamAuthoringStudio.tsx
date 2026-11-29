import { parseAiExamQuestions } from '../../lib/examReadiness';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FileText,
  KeyRound,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { getEffectiveAiConfig } from '../../lib/aiSettings';
import { callGeminiPrompt } from '../../lib/geminiClient';
import {
  buildDefaultQuestionsFromOmrConfig,
  getChoiceDisplayLabel,
  normalizeChoiceKey,
  syncQuestionsToOmrConfig,
} from '../../lib/hybridExamService';
import type { AppSessionContext } from '../../types/core';
import type {
  AnswerSheetConfig,
  ChoiceLabelType,
  ExamQuestionItem,
  ExamQuestionType,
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
}: ExamAuthoringStudioProps) {
  const [editorMode, setEditorMode] = useState<StudioEditorMode>(initialMode);
  const [activeQuestionId, setActiveQuestionId] = useState<string>('');
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState('');
  const [aiCount, setAiCount] = useState(10);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [shortAnswerDraft, setShortAnswerDraft] = useState<Record<string, string>>({});
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);

  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    setEditorMode(initialMode);
  }, [initialMode]);

  const questions = useMemo<ExamQuestionItem[]>(
    () => buildDefaultQuestionsFromOmrConfig(config),
    [config],
  );

  const commitQuestions = (nextItems: ExamQuestionItem[], configPatch?: Partial<AnswerSheetConfig>) => {
    const normalized = renumberQuestions(nextItems);
    const synced = syncQuestionsToOmrConfig({ ...config, ...configPatch }, normalized);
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
    const safePts = Math.max(0.5, pts);
    commitQuestions(questions.map((q) => ({ ...q, points: safePts })));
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

  const handleGenerateWithAi = async () => {
    const topicText = aiTopic.trim() || config.subjectName || 'ความรู้ทั่วไป';
    const count = Math.max(1, Math.min(20, Math.trunc(aiCount) || 5));
    setIsGeneratingAi(true);
    setAiMessage(null);

    try {
      const aiCfg = await getEffectiveAiConfig(session);
      if (aiCfg.apiKey) {
        const raw = await callGeminiPrompt({
          apiKey: aiCfg.apiKey,
          model: aiCfg.model,
          responseJson: true,
          prompt: `สร้างข้อสอบปรนัย 4 ตัวเลือก จำนวน ${count} ข้อ สำหรับวิชา "${config.subjectName}" หัวข้อ "${topicText}" ระดับประถม-มัธยม
ตอบเป็น JSON array เท่านั้น รูปแบบ:
[{"prompt":"คำถาม","choices":["ก","ข","ค","ง"],"correctIndex":0,"points":1}]
โดย choices ไม่ต้องใส่ ก. ข. นำหน้า และ correctIndex เป็นเลข 0-3`,
        });

        const jsonMatch = raw.match(/\[[\s\S]*\]/);
        const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw) as Array<{
          prompt?: string;
          choices?: string[];
          correctIndex?: number;
          points?: number;
        }>;

        if (Array.isArray(parsed) && parsed.length > 0) {
          const generated = parseAiExamQuestions(parsed, count);
          commitQuestions(generated, {
            title: config.title || `แบบทดสอบเรื่อง ${topicText}`,
          });
          setAiMessage(`สร้างข้อสอบเรื่อง "${topicText}" จำนวน ${generated.length} ข้อสำเร็จ!`);
          setIsAiDrawerOpen(false);
          setEditorMode('write');
          return;
        }
        throw new Error('AI ส่งรูปแบบข้อสอบไม่ครบ กรุณาลองใหม่ งานเดิมยังอยู่');
      }

      const fallbackItems: ExamQuestionItem[] = Array.from({ length: count }, (_, idx) => ({
        id: `tpl-${Date.now()}-${idx}`,
        number: idx + 1,
        sectionIndex: 1,
        type: 'single_choice',
        prompt: `ข้อที่ ${idx + 1}: จงเลือกคำตอบที่ถูกต้องเกี่ยวกับ "${topicText}"`,
        choices: ['คำตอบที่ 1', 'คำตอบที่ 2', 'คำตอบที่ 3', 'คำตอบที่ 4'],
        correctChoice: 'A',
        points: 1,
      }));
      commitQuestions(fallbackItems);
      setAiMessage(
        'สร้างโครงสร้างข้อสอบเบื้องต้นให้เรียบร้อย (ตั้งค่า Gemini API Key ในหน้าตั้งค่าเพื่อให้ AI คิดโจทย์อัตโนมัติ)',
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
    () => questions.reduce((sum, q) => sum + (Number.isFinite(q.points) ? q.points : 1), 0),
    [questions],
  );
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
            {questions.length} ข้อ · {totalPoints} คะแนน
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
            <div className="w-28">
              <label className="block text-[11px] font-bold text-[#6d28d9]">จำนวนข้อ</label>
              <select
                value={aiCount}
                onChange={(e) => setAiCount(Number(e.target.value))}
                className="mt-1.5 h-10 w-full rounded-full border border-[#dfd3fb] bg-white px-3 text-xs font-bold text-[#1f2924] outline-none"
              >
                {[5, 10, 15, 20].map((n) => (
                  <option key={n} value={n}>
                    {n} ข้อ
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
                {[0.5, 1, 2].map((pts) => (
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
            </div>
          </div>

          {/* 2-Column Tactile Bubble Answer Grid */}
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2">
            {singleChoiceQuestions.map((q) => {
              const currentKey = (q.correctChoice || '').toUpperCase();
              return (
                <div
                  key={q.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[#eff1ec] bg-[#fafbf9] px-3 py-2 transition hover:border-[#d5e5db] hover:bg-white"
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

                  <label className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#75827a] ring-1 ring-[#e5e8e1]">
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={q.points}
                      onChange={(e) =>
                        handleUpdateQuestion(q.id, { points: Math.max(0.5, Number(e.target.value) || 1) })
                      }
                      className="w-8 bg-transparent text-center font-extrabold text-[#1f2924] outline-none"
                    />
                    <span>ค.</span>
                  </label>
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
              <span className="rounded-full bg-[#eaf5ef] px-2 py-0.5 text-[11px] font-extrabold text-[#1c573d]">
                {questions.length} ข้อ
              </span>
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
            <div className="relative mt-4 border-t border-[#eff1ec] pt-3">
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

                    <div className="flex items-center gap-1.5">
                      <label className="inline-flex items-center gap-1 rounded-full border border-[#e5e8e1] bg-[#fafbf9] px-2.5 py-1 text-[11px] font-bold text-[#5c6861]">
                        <span>คะแนน</span>
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={q.points}
                          onChange={(e) =>
                            handleUpdateQuestion(q.id, { points: Math.max(0.5, Number(e.target.value) || 1) })
                          }
                          className="w-10 bg-transparent text-center font-extrabold text-[#1f2924] outline-none"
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

                  {/* Question Prompt */}
                  <input
                    type="text"
                    value={q.prompt}
                    onChange={(e) => handleUpdateQuestion(q.id, { prompt: e.target.value })}
                    placeholder={`พิมพ์คำถามข้อที่ ${q.number}...`}
                    className="mt-2.5 h-10 w-full rounded-2xl border border-[#e5e8e1] bg-[#fafbf9] px-3.5 text-sm font-bold text-[#1f2924] outline-none focus:border-[#2f7d5b] focus:bg-white"
                  />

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
                                  handleUpdateQuestion(q.id, {
                                    choices: [
                                      ...(q.choices || []),
                                      `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, q.choices?.length || 0)}`,
                                    ],
                                  });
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
    </div>
  );
}
