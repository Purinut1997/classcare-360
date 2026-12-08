import { supabase } from './supabaseClient';
import { getBangkokDate } from './date';
import { computeEffectiveExamScore, roundScoreTo2Decimals } from './examReadiness';
import { isSafeExamImageUrl, resolveQuestionImagesForOnlineExam } from './examQuestionImages';
import {
  AVATAR_ANSWER_META_KEY,
  DEFAULT_LIVE_QUIZ_SETTINGS,
  LIVE_QUIZ_AVATAR_IDS,
  LIVE_QUIZ_TIME_PRESETS,
  calculateLiveQuizQuestionPoints,
  getChoiceDisplayOrder,
  getQuestionDisplayOrder,
  isValidLiveQuizAvatar,
  resolveDisplayNameForLiveQuiz,
  resolveLiveQuizSettings,
  resolveStudentMascot,
  withAvatarMetadata,
  type LiveQuizAvatarId,
  type LiveQuizIdentityMode,
  type LiveQuizPointBreakdown,
  type LiveQuizScoringMode,
  type LiveQuizSettings,
} from './liveQuizSettings';
import {
  DEFAULT_EXAM_SECURITY_CONFIG,
  PROCTOR_ANSWER_META_KEY,
  buildExamWatermarkText,
  classifyExamShortcutViolation,
  computeRemainingExamSeconds,
  computeStudentIdentityKey,
  evaluateExamScheduleWindow,
  extractSubmissionProctorState,
  formatCountdownDuration,
  formatThaiDateTimeShort,
  formatViolationEventLabel,
  isExamViolationEvent,
  matchesExamSetSession,
  mergeResumeAnswers,
  resolveExamSecurityConfig,
  stripInternalAnswerMeta,
  summarizeSessionHistoryMetrics,
  withProctorMetadata,
  type ExamProctorLogEntry,
  type ExamProctorStatus,
  type ExamScheduleStatus,
  type ExamSecurityConfig,
  type ExamUnlockToken,
  type ExamViolationEventType,
  type SessionHistorySummaryMetrics,
  type ShortcutClassification,
  type SubmissionProctorState,
} from './onlineExamSecurity';
import type {
  AnswerSheetConfig,
  ChoiceLabelType,
  ExamQuestionItem,
  ShortAnswerStrictness,
} from '../types/omr';

export {
  AVATAR_ANSWER_META_KEY,
  DEFAULT_EXAM_SECURITY_CONFIG,
  DEFAULT_LIVE_QUIZ_SETTINGS,
  LIVE_QUIZ_AVATAR_IDS,
  LIVE_QUIZ_TIME_PRESETS,
  PROCTOR_ANSWER_META_KEY,
  buildExamWatermarkText,
  calculateLiveQuizQuestionPoints,
  classifyExamShortcutViolation,
  computeRemainingExamSeconds,
  computeStudentIdentityKey,
  evaluateExamScheduleWindow,
  extractSubmissionProctorState,
  formatCountdownDuration,
  formatThaiDateTimeShort,
  formatViolationEventLabel,
  getChoiceDisplayOrder,
  getQuestionDisplayOrder,
  isExamViolationEvent,
  isValidLiveQuizAvatar,
  matchesExamSetSession,
  mergeResumeAnswers,
  resolveDisplayNameForLiveQuiz,
  resolveExamSecurityConfig,
  resolveLiveQuizSettings,
  resolveStudentMascot,
  stripInternalAnswerMeta,
  summarizeSessionHistoryMetrics,
  withAvatarMetadata,
  withProctorMetadata,
};
export type {
  ExamProctorLogEntry,
  ExamProctorStatus,
  ExamScheduleStatus,
  ExamSecurityConfig,
  ExamUnlockToken,
  ExamViolationEventType,
  LiveQuizAvatarId,
  LiveQuizIdentityMode,
  LiveQuizPointBreakdown,
  LiveQuizScoringMode,
  LiveQuizSettings,
  SessionHistorySummaryMetrics,
  ShortcutClassification,
  SubmissionProctorState,
};

export type OnlineExamMode = 'mobile_exam' | 'live_quiz';
export type OnlineExamStatus = 'lobby' | 'active' | 'revealed' | 'closed';

export interface PublicExamQuestion {
  id: string;
  number: number;
  sectionIndex: 1 | 2 | 3 | 4;
  type: ExamQuestionItem['type'];
  prompt: string;
  choices?: string[];
  points: number;
  imageUrl?: string;
  imageCaption?: string;
}

export interface OnlineExamPayload {
  examTemplateId?: string | null;
  title: string;
  subjectName: string;
  instructions: string;
  postSubmitMessage: string;
  choiceLabelType: ChoiceLabelType;
  choicesCount: 3 | 4 | 5;
  totalScore: number;
  questions: PublicExamQuestion[];
  liveQuizSettings?: LiveQuizSettings;
  examSecurity?: ExamSecurityConfig;
}

export interface OnlineExamSessionRecord {
  id: string;
  workspace_id: string;
  classroom_id: string | null;
  assessment_id: string | null;
  pin_code: string;
  mode: OnlineExamMode;
  status: OnlineExamStatus;
  current_question_index: number;
  title: string;
  subject_name: string;
  exam_payload: OnlineExamPayload;
  time_limit_minutes: number;
  show_score_immediately: boolean;
  available_from?: string | null;
  available_until?: string | null;
  anti_cheat_enabled?: boolean;
  max_violations?: number;
  created_at: string;
}

export interface OnlineExamSessionSummary extends OnlineExamSessionRecord {
  participant_count: number;
  submitted_count: number;
  synced_count: number;
  unsynced_eligible_count: number;
  suspended_count: number;
  warned_count: number;
  unlocked_count: number;
  total_unlock_actions: number;
  avg_score: number | null;
  max_score: number;
  is_local_fallback?: boolean;
}

export interface OnlineExamSubmissionRecord {
  id: string;
  workspace_id: string;
  session_id: string;
  student_id: string | null;
  student_code: string | null;
  student_name: string;
  nickname: string | null;
  answers: Record<string, string | string[]>;
  flagged_questions: number[];
  score: number;
  max_score: number;
  live_points: number;
  synced_to_gradebook: boolean;
  submitted_at: string | null;
  created_at: string;
  started_at?: string | null;
  last_question_index?: number;
  proctor_status?: ExamProctorStatus;
  violation_count?: number;
  unlock_count?: number;
  unlocked_at?: string | null;
  proctor_logs?: ExamProctorLogEntry[];
  teacher_note?: string | null;
  synced_behavior_record_id?: string | null;
}

export interface LiveQuizLeaderboardEntry {
  submission_id: string;
  display_name: string;
  live_points: number;
  score: number;
}

export interface JoinExamResult {
  found: boolean;
  error?: string;
  session?: {
    id: string;
    pin_code: string;
    mode: OnlineExamMode;
    status: OnlineExamStatus;
    current_question_index: number;
    title: string;
    subject_name: string;
    classroom_name: string | null;
    exam_payload: OnlineExamPayload;
    time_limit_minutes: number;
    show_score_immediately: boolean;
    available_from?: string | null;
    available_until?: string | null;
    anti_cheat_enabled?: boolean;
    max_violations?: number;
    schedule_status?: ExamScheduleStatus;
    server_now?: string | null;
  };
  students: Array<{
    id: string;
    student_code: string;
    first_name: string;
    last_name: string;
  }>;
}

export interface LiveQuizPublicState {
  found: boolean;
  status: OnlineExamStatus;
  mode: OnlineExamMode;
  current_question_index: number;
  participant_count: number;
  answered_count: number;
  revealed_correct: {
    number: string;
    correctChoice?: string;
    correctChoices?: string[];
    acceptedTextAnswers?: string[];
    isBonus?: boolean;
  } | null;
  leaderboard: LiveQuizLeaderboardEntry[];
}

const LOCAL_SESSIONS_KEY = 'classcare_hybrid_exam_local_sessions_v1';
const LOCAL_SUBMISSIONS_KEY = 'classcare_hybrid_exam_local_submissions_v1';
export const HYBRID_EXAM_CHANNEL_NAME = 'classcare_hybrid_exam';

const CUTE_THAI_NICKNAMES = [
  'เต่าทองตาโต',
  'กบเขียวร่าเริง',
  'เพนกวินขี้สงสัย',
  'แมวส้มสายฟ้า',
  'กระต่ายนักคิด',
  'โลมาแสนรู้',
  'แพนด้าขยันเรียน',
  'ช้างน้อยใจดี',
  'นกฮูกตื่นเช้า',
  'หมีพูห์ชิมน้ำผึ้ง',
  'สุนัขจิ้งจอกว่องไว',
  'ผีเสื้อสีรุ้ง',
  'ปลาวาฬยิ้มแฉ่ง',
  'เป็ดเหลืองลุยสอบ',
  'ลิงน้อยยอดนักคำนวณ',
  'สิงโตใจกล้า',
];

export function generateCuteThaiNickname(): string {
  const base = CUTE_THAI_NICKNAMES[Math.floor(Math.random() * CUTE_THAI_NICKNAMES.length)] || 'เพื่อนใหม่';
  return base;
}

export function getChoiceDisplayLabel(labelType: ChoiceLabelType | undefined, index: number): string {
  const thai = ['ก', 'ข', 'ค', 'ง', 'จ'];
  const abcd = ['A', 'B', 'C', 'D', 'E'];
  if (labelType === 'THAI') return thai[index] || String(index + 1);
  if (labelType === 'NUMERIC') return String(index + 1);
  return abcd[index] || String(index + 1);
}

export function normalizeChoiceKey(index: number): string {
  return ['A', 'B', 'C', 'D', 'E'][index] || 'A';
}

/** Shared parser for Quick Paste answer keys (supports "1.ก 2.ข", "1:A 2:B", or sequential "กขคง"). */
export function parseQuickPasteAnswerKeys(
  input: string,
  totalQuestions: number,
  choicesCount: 3 | 4 | 5 = 5,
): Record<number, string> {
  const result: Record<number, string> = {};
  if (!input || !input.trim()) return result;

  const allowedKeys = new Set(['A', 'B', 'C', 'D', 'E'].slice(0, Math.max(3, Math.min(5, choicesCount))));
  const thaiMap: Record<string, string> = { ก: 'A', ข: 'B', ค: 'C', ง: 'D', จ: 'E' };
  const engMap: Record<string, string> = { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' };
  const numMap: Record<string, string> = { '1': 'A', '2': 'B', '3': 'C', '4': 'D', '5': 'E' };

  const indexedMatches = Array.from(
    input.matchAll(/(?:^|[^\d])(\d{1,3})\s*[:.)\-=]\s*([ก-จa-eA-E1-5])/gi),
  );
  if (indexedMatches.length > 0) {
    for (const match of indexedMatches) {
      const qNum = parseInt(match[1], 10);
      const rawChoice = match[2];
      const mapped = thaiMap[rawChoice] || engMap[rawChoice.toUpperCase()] || numMap[rawChoice];
      if (qNum >= 1 && qNum <= totalQuestions && mapped && allowedKeys.has(mapped)) {
        result[qNum] = mapped;
      }
    }
    if (Object.keys(result).length > 0) return result;
  }

  let q = 1;
  for (const ch of input) {
    if (q > totalQuestions) break;
    const mapped = thaiMap[ch] || engMap[ch.toUpperCase()];
    if (mapped && allowedKeys.has(mapped)) {
      result[q] = mapped;
      q += 1;
    }
  }
  return result;
}

export function normalizeAnswerText(raw: string, strictness: ShortAnswerStrictness): string {
  if (strictness === 'strict') {
    return raw.trim();
  }
  let cleaned = raw.trim().replace(/\s+/g, ' ').toLocaleLowerCase('th');
  if (strictness === 'lenient') {
    const thaiDigits = '๐๑๒๓๔๕๖๗๘๙';
    cleaned = cleaned
      .replace(/[๐-๙]/g, (ch) => String(thaiDigits.indexOf(ch)))
      .replace(/\s+/g, '');
  }
  return cleaned;
}

export function gradeExamAnswers(
  questions: Array<ExamQuestionItem & { isBonus?: boolean }>,
  answers: Record<string, string | string[]>,
  strictness: ShortAnswerStrictness = 'normal',
  bonusQuestions?: Record<number, boolean>,
  scaledMaxScore?: number | null,
): { score: number; maxScore: number; correctCount: number } {
  let rawScore = 0;
  let rawMaxScore = 0;
  let correctCount = 0;

  for (const q of questions) {
    const pts = Number.isFinite(q.points) && q.points >= 0 ? q.points : 1;
    rawMaxScore += pts;
    const isBonus = Boolean(q.isBonus || bonusQuestions?.[q.number]);
    if (isBonus) {
      rawScore += pts;
      correctCount += 1;
      continue;
    }

    const rawAns = answers[String(q.number)];
    if (rawAns === undefined || rawAns === null) continue;

    if (q.type === 'single_choice') {
      const actual = typeof rawAns === 'string' ? rawAns.trim().toUpperCase() : '';
      const expected = (q.correctChoice || '').trim().toUpperCase();
      if (expected && actual === expected) {
        rawScore += pts;
        correctCount += 1;
      }
    } else if (q.type === 'multiple_choice') {
      const expectedList = (q.correctChoices || [])
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean)
        .sort();
      const actualList = (Array.isArray(rawAns) ? rawAns : [String(rawAns)])
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean)
        .sort();
      if (
        expectedList.length > 0 &&
        expectedList.length === actualList.length &&
        expectedList.every((val, idx) => val === actualList[idx])
      ) {
        rawScore += pts;
        correctCount += 1;
      }
    } else if (q.type === 'short_answer') {
      const actualStr = normalizeAnswerText(Array.isArray(rawAns) ? rawAns.join(' ') : String(rawAns), strictness);
      if (!actualStr) continue;
      const accepted = (q.acceptedTextAnswers || [])
        .map((item) => normalizeAnswerText(item, strictness))
        .filter(Boolean);
      if (accepted.includes(actualStr)) {
        rawScore += pts;
        correctCount += 1;
      }
    }
  }

  const effective = computeEffectiveExamScore(rawScore, rawMaxScore, scaledMaxScore);
  return { score: effective.totalScore, maxScore: effective.maxScore, correctCount };
}

export function buildDefaultQuestionsFromOmrConfig(config: AnswerSheetConfig): ExamQuestionItem[] {
  const count = Math.max(1, Math.min(100, Number(config.totalQuestions || 10)));
  const choicesLen = config.choicesCount || 4;

  const makeDefaultChoiceQuestion = (num: number): ExamQuestionItem => {
    const idx = num - 1;
    const multi = (config.multiAnswerKeys?.[num] || []).map((k) => k.trim().toUpperCase()).filter(Boolean);
    const key = (multi[0] || config.answerKeys?.[num] || normalizeChoiceKey(idx % choicesLen)).toUpperCase();
    const rawPt = config.pointsPerQuestion?.[num];
    const pts = rawPt !== undefined && Number.isFinite(Number(rawPt)) && Number(rawPt) >= 0 ? Number(rawPt) : 1;
    if (multi.length > 1) {
      return {
        id: `q-${num}`,
        number: num,
        sectionIndex: 1,
        type: 'multiple_choice',
        prompt: `ข้อที่ ${num} (${config.subjectName || 'วิชาทั่วไป'})`,
        choices: Array.from({ length: choicesLen }, (__, cIdx) => `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, cIdx)}`),
        correctChoices: multi,
        points: pts,
      };
    }
    return {
      id: `q-${num}`,
      number: num,
      sectionIndex: 1,
      type: 'single_choice',
      prompt: `ข้อที่ ${num} (${config.subjectName || 'วิชาทั่วไป'})`,
      choices: Array.from({ length: choicesLen }, (__, cIdx) => `ตัวเลือก ${getChoiceDisplayLabel(config.choiceLabelType, cIdx)}`),
      correctChoice: key,
      points: pts,
    };
  };

  if (Array.isArray(config.questions) && config.questions.length > 0) {
    const choiceQs = config.questions.filter(
      (q) => q.type === 'single_choice' || q.type === 'multiple_choice',
    );
    const nonChoiceQs = config.questions.filter(
      (q) => q.type !== 'single_choice' && q.type !== 'multiple_choice',
    );
    if (choiceQs.length === count) {
      return config.questions;
    }

    let reconciledChoiceQs: ExamQuestionItem[];
    if (choiceQs.length > count) {
      reconciledChoiceQs = choiceQs.slice(0, count);
    } else {
      const extra = Array.from({ length: count - choiceQs.length }, (_, idx) =>
        makeDefaultChoiceQuestion(choiceQs.length + idx + 1),
      );
      reconciledChoiceQs = [...choiceQs, ...extra];
    }

    return [...reconciledChoiceQs, ...nonChoiceQs].map((q, idx) => ({
      ...q,
      number: idx + 1,
    }));
  }

  return Array.from({ length: count }, (_, idx) => makeDefaultChoiceQuestion(idx + 1));
}

export function syncQuestionsToOmrConfig(
  config: AnswerSheetConfig,
  questions: ExamQuestionItem[],
): AnswerSheetConfig {
  const nextKeys: Record<number, string> = {};
  const nextPoints: Record<number, number> = {};
  const nextMulti: Record<number, string[]> = {};
  const nextBonus: Record<number, boolean> = {};

  const choiceQuestions = questions.filter(
    (q) => q.type === 'single_choice' || q.type === 'multiple_choice',
  );

  let totalScore = 0;
  questions.forEach((q) => {
    const pts = Number.isFinite(q.points) && q.points >= 0 ? q.points : 1;
    totalScore += pts;
    nextPoints[q.number] = pts;
    if (config.bonusQuestions?.[q.number]) {
      nextBonus[q.number] = true;
    }
    if (q.type === 'single_choice' && q.correctChoice) {
      nextKeys[q.number] = q.correctChoice.toUpperCase();
    } else if (q.type === 'multiple_choice' && q.correctChoices && q.correctChoices.length > 0) {
      nextKeys[q.number] = q.correctChoices[0].toUpperCase();
      nextMulti[q.number] = q.correctChoices.map((c) => c.toUpperCase());
    }
  });

  // Keep OMR totalQuestions strictly aligned with choice question count (1..100) so shrinking 20 -> 10 works!
  const omrQuestionCount = Math.max(
    1,
    Math.min(100, choiceQuestions.length > 0 ? choiceQuestions.length : questions.length || config.totalQuestions || 10),
  );

  // CRITICAL: Keep active examSets[currentSet] synchronized so omrEngine.resolveEffectiveAnswerKeys never reads stale keys!
  const currentSet = config.examSet || '01';
  const nextExamSets: Record<string, Record<number, string>> = {
    ...(config.examSets || {}),
    [currentSet]: { ...nextKeys },
  };

  const nextLayout =
    omrQuestionCount > 60 && config.layout === 'eco_half' ? 'single_full' : config.layout;

  const hasScaledTarget =
    config.scaledMaxScore !== null &&
    config.scaledMaxScore !== undefined &&
    Number.isFinite(config.scaledMaxScore) &&
    config.scaledMaxScore > 0;
  const effectiveTotalScore = hasScaledTarget
    ? roundScoreTo2Decimals(Number(config.scaledMaxScore))
    : Math.max(0.05, roundScoreTo2Decimals(totalScore));

  return {
    ...config,
    layout: nextLayout,
    questions,
    totalQuestions: omrQuestionCount,
    totalScore: effectiveTotalScore,
    answerKeys: nextKeys,
    examSets: nextExamSets,
    pointsPerQuestion: nextPoints,
    multiAnswerKeys: nextMulti,
    bonusQuestions: nextBonus,
  };
}

function buildPublicAndKeyPayloads(
  config: AnswerSheetConfig,
  questions: ExamQuestionItem[],
  resolvedImages?: Record<string, string>,
  liveQuizSettings?: LiveQuizSettings,
  examSecurity?: ExamSecurityConfig,
) {
  const rawTotal = questions.reduce((s, q) => s + (Number.isFinite(q.points) && q.points >= 0 ? q.points : 1), 0);
  const hasScaledTarget =
    config.scaledMaxScore !== null &&
    config.scaledMaxScore !== undefined &&
    Number.isFinite(config.scaledMaxScore) &&
    config.scaledMaxScore > 0 &&
    rawTotal > 0;
  const scaleFactor = hasScaledTarget ? Number(config.scaledMaxScore) / rawTotal : 1;

  const publicQuestions: PublicExamQuestion[] = questions.map((q) => {
    const rawPts = Number.isFinite(q.points) && q.points >= 0 ? q.points : 1;
    const rawImg = resolvedImages?.[q.id] || q.imageUrl;
    const safeImgUrl = isSafeExamImageUrl(rawImg) ? rawImg!.trim() : undefined;
    const trimmedCaption = q.imageCaption?.trim() || undefined;
    return {
      id: q.id,
      number: q.number,
      sectionIndex: q.sectionIndex,
      type: q.type,
      prompt: q.prompt,
      choices: q.choices,
      points: hasScaledTarget ? roundScoreTo2Decimals(rawPts * scaleFactor) : roundScoreTo2Decimals(rawPts),
      ...(safeImgUrl ? { imageUrl: safeImgUrl } : {}),
      ...(trimmedCaption ? { imageCaption: trimmedCaption } : {}),
    };
  });

  const examPayload: OnlineExamPayload = {
    examTemplateId: config.id || null,
    title: config.title || 'แบบทดสอบ',
    subjectName: config.subjectName || 'วิชาทั่วไป',
    instructions: config.instructions || 'เลือกคำตอบที่ถูกต้องที่สุด',
    postSubmitMessage: config.postSubmitMessage || 'ส่งคำตอบเรียบร้อยแล้ว ขอบคุณที่ตั้งใจทำแบบทดสอบ!',
    choiceLabelType: config.choiceLabelType || 'THAI',
    choicesCount: config.choicesCount || 4,
    totalScore: hasScaledTarget ? roundScoreTo2Decimals(Number(config.scaledMaxScore)) : roundScoreTo2Decimals(rawTotal),
    questions: publicQuestions,
    ...(liveQuizSettings ? { liveQuizSettings } : {}),
    ...(examSecurity ? { examSecurity } : {}),
  };

  const answerKeyPayload = {
    strictness: config.shortAnswerStrictness || 'normal',
    scaledMaxScore: hasScaledTarget ? roundScoreTo2Decimals(Number(config.scaledMaxScore)) : null,
    questions: questions.map((q) => {
      const rawPts = Number.isFinite(q.points) && q.points >= 0 ? q.points : 1;
      return {
        number: q.number,
        type: q.type,
        rawPoints: rawPts,
        points: hasScaledTarget ? Math.round(rawPts * scaleFactor * 10000) / 10000 : rawPts,
        correctChoice: q.correctChoice || '',
        correctChoices: q.correctChoices || [],
        acceptedTextAnswers: q.acceptedTextAnswers || [],
        isBonus: Boolean(config.bonusQuestions?.[q.number]),
      };
    }),
  };

  return { examPayload, answerKeyPayload };
}

function generateSixDigitPin(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

function broadcastExamEvent(pin: string) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(HYBRID_EXAM_CHANNEL_NAME);
      ch.postMessage({ type: 'sync', pin });
      ch.close();
    }
  } catch {
    // Ignore unsupported BroadcastChannel environments
  }
}

interface LocalStoredSession extends OnlineExamSessionRecord {
  answer_key_payload: {
    strictness: ShortAnswerStrictness;
    scaledMaxScore?: number | null;
    questions: Array<{
      number: number;
      type: ExamQuestionItem['type'];
      rawPoints?: number;
      points: number;
      correctChoice?: string;
      correctChoices?: string[];
      acceptedTextAnswers?: string[];
      isBonus?: boolean;
    }>;
  };
  classroom_name?: string | null;
  students?: Array<{ id: string; student_code: string; first_name: string; last_name: string }>;
}

function readLocalSessions(): Record<string, LocalStoredSession> {
  try {
    const raw = window.localStorage.getItem(LOCAL_SESSIONS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, LocalStoredSession>) : {};
  } catch {
    return {};
  }
}

function writeLocalSessions(map: Record<string, LocalStoredSession>) {
  try {
    window.localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

function readLocalSubmissions(): Record<string, OnlineExamSubmissionRecord[]> {
  try {
    const raw = window.localStorage.getItem(LOCAL_SUBMISSIONS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, OnlineExamSubmissionRecord[]>) : {};
  } catch {
    return {};
  }
}

function writeLocalSubmissions(map: Record<string, OnlineExamSubmissionRecord[]>) {
  try {
    window.localStorage.setItem(LOCAL_SUBMISSIONS_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

function isMissingSchemaFeature(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = error.message || '';
  return (
    error.code === '42P01' ||
    error.code === '42703' ||
    error.code === 'PGRST202' ||
    error.code === 'PGRST204' ||
    error.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('Could not find')
  );
}

function shouldFallbackToLocal(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = error.message || '';
  return isMissingSchemaFeature(error) || msg.includes('Failed to fetch');
}

export interface LocalExamDraft {
  answers: Record<string, string | string[]>;
  flaggedQuestions: number[];
  lastQuestionIndex: number;
  livePoints: number;
  startedAt: string;
  proctorState: SubmissionProctorState;
  submittedAt: string | null;
  updatedAt: string;
}

function getExamDraftStorageKey(pin: string, identityKey: string): string {
  return `classcare_exam_resume_v1:${pin.trim()}:${identityKey.trim().toLowerCase()}`;
}

export function saveLocalExamDraft(
  pin: string,
  identityKey: string,
  draft: LocalExamDraft,
): void {
  if (!pin.trim() || !identityKey.trim()) return;
  try {
    window.localStorage.setItem(getExamDraftStorageKey(pin, identityKey), JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalExamDraft(pin: string, identityKey: string): LocalExamDraft | null {
  if (!pin.trim() || !identityKey.trim()) return null;
  try {
    const raw = window.localStorage.getItem(getExamDraftStorageKey(pin, identityKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalExamDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      answers: stripInternalAnswerMeta(parsed.answers as Record<string, unknown>),
      flaggedQuestions: Array.isArray(parsed.flaggedQuestions)
        ? parsed.flaggedQuestions.filter((n): n is number => typeof n === 'number')
        : [],
      lastQuestionIndex:
        typeof parsed.lastQuestionIndex === 'number' && Number.isFinite(parsed.lastQuestionIndex)
          ? Math.max(0, parsed.lastQuestionIndex)
          : 0,
      livePoints:
        typeof parsed.livePoints === 'number' && Number.isFinite(parsed.livePoints)
          ? Math.max(0, parsed.livePoints)
          : 0,
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : new Date().toISOString(),
      proctorState: extractSubmissionProctorState({
        answers: parsed.proctorState ? { [PROCTOR_ANSWER_META_KEY]: parsed.proctorState } : undefined,
      }),
      submittedAt: typeof parsed.submittedAt === 'string' ? parsed.submittedAt : null,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearLocalExamDraft(pin: string, identityKey: string): void {
  if (!pin.trim() || !identityKey.trim()) return;
  try {
    window.localStorage.removeItem(getExamDraftStorageKey(pin, identityKey));
  } catch {
    // Ignore storage errors
  }
}

export async function createOnlineExamSession(params: {
  workspaceId: string;
  classroomId?: string | null;
  classroomName?: string | null;
  assessmentId?: string | null;
  createdBy?: string | null;
  mode: OnlineExamMode;
  config: AnswerSheetConfig;
  questions: ExamQuestionItem[];
  students?: Array<{ id: string; student_code: string; first_name: string; last_name: string }>;
  isDemo?: boolean;
  timeLimitMinutes?: number;
  showScoreImmediately?: boolean;
  liveQuizSettings?: Partial<LiveQuizSettings>;
  examSecurity?: Partial<ExamSecurityConfig>;
}): Promise<{ session: OnlineExamSessionRecord | null; error?: string; isLocalFallback?: boolean }> {
  const pinCode = generateSixDigitPin();
  let resolvedImages: Record<string, string> | undefined;
  if (params.questions.some((q) => Boolean(q.imageFileId || q.imageUrl))) {
    try {
      resolvedImages = await resolveQuestionImagesForOnlineExam(
        params.workspaceId || null,
        params.questions,
      );
    } catch {
      resolvedImages = undefined;
    }
  }
  const normalizedSettings = params.liveQuizSettings
    ? resolveLiveQuizSettings(params.liveQuizSettings)
    : undefined;
  const normalizedSecurity = resolveExamSecurityConfig(
    params.examSecurity,
    params.timeLimitMinutes ?? 0,
  );
  const effectiveTimeLimit = normalizedSecurity.timeLimitMinutes;

  const { examPayload, answerKeyPayload } = buildPublicAndKeyPayloads(
    params.config,
    params.questions,
    resolvedImages,
    normalizedSettings,
    normalizedSecurity,
  );
  const nowIso = new Date().toISOString();

  const localFallbackSession: LocalStoredSession = {
    id: `local-exam-${Date.now()}`,
    workspace_id: params.workspaceId || 'demo',
    classroom_id: params.classroomId || null,
    classroom_name: params.classroomName || null,
    assessment_id: params.assessmentId || null,
    pin_code: pinCode,
    mode: params.mode,
    status: params.mode === 'live_quiz' ? 'lobby' : 'active',
    current_question_index: 0,
    title: params.config.title || 'แบบทดสอบ',
    subject_name: params.config.subjectName || 'วิชาทั่วไป',
    exam_payload: examPayload,
    answer_key_payload: answerKeyPayload,
    time_limit_minutes: effectiveTimeLimit,
    show_score_immediately: params.showScoreImmediately ?? true,
    available_from: normalizedSecurity.availableFrom,
    available_until: normalizedSecurity.availableUntil,
    anti_cheat_enabled: normalizedSecurity.antiCheatEnabled,
    max_violations: normalizedSecurity.maxViolations,
    created_at: nowIso,
    students: params.students || [],
  };

  if (params.isDemo || !supabase || !params.workspaceId) {
    const sessions = readLocalSessions();
    sessions[pinCode] = localFallbackSession;
    writeLocalSessions(sessions);
    broadcastExamEvent(pinCode);
    return { session: localFallbackSession, isLocalFallback: true };
  }

  const baseInsertPayload = {
    workspace_id: params.workspaceId,
    classroom_id: params.classroomId || null,
    assessment_id: params.assessmentId || null,
    pin_code: pinCode,
    mode: params.mode,
    status: params.mode === 'live_quiz' ? 'lobby' : 'active',
    current_question_index: 0,
    title: params.config.title || 'แบบทดสอบ',
    subject_name: params.config.subjectName || 'วิชาทั่วไป',
    exam_payload: examPayload,
    answer_key_payload: answerKeyPayload,
    time_limit_minutes: effectiveTimeLimit,
    show_score_immediately: params.showScoreImmediately ?? true,
    created_by: params.createdBy || null,
  };

  try {
    let { data, error } = await supabase
      .from('online_exam_sessions')
      .insert({
        ...baseInsertPayload,
        available_from: normalizedSecurity.availableFrom,
        available_until: normalizedSecurity.availableUntil,
        anti_cheat_enabled: normalizedSecurity.antiCheatEnabled,
        max_violations: normalizedSecurity.maxViolations,
      })
      .select(
        'id, workspace_id, classroom_id, assessment_id, pin_code, mode, status, current_question_index, title, subject_name, exam_payload, time_limit_minutes, show_score_immediately, available_from, available_until, anti_cheat_enabled, max_violations, created_at',
      )
      .single();

    if (error && isMissingSchemaFeature(error)) {
      const legacyRes = await supabase
        .from('online_exam_sessions')
        .insert(baseInsertPayload)
        .select(
          'id, workspace_id, classroom_id, assessment_id, pin_code, mode, status, current_question_index, title, subject_name, exam_payload, time_limit_minutes, show_score_immediately, created_at',
        )
        .single();
      data = legacyRes.data as typeof data;
      error = legacyRes.error;
    }

    if (error || !data) {
      if (shouldFallbackToLocal(error)) {
        const sessions = readLocalSessions();
        sessions[pinCode] = localFallbackSession;
        writeLocalSessions(sessions);
        broadcastExamEvent(pinCode);
        return { session: localFallbackSession, isLocalFallback: true };
      }
      return { session: null, error: error?.message || 'ไม่สามารถสร้างห้องสอบได้' };
    }

    return { session: data as OnlineExamSessionRecord };
  } catch (err) {
    const sessions = readLocalSessions();
    sessions[pinCode] = localFallbackSession;
    writeLocalSessions(sessions);
    broadcastExamEvent(pinCode);
    return {
      session: localFallbackSession,
      isLocalFallback: true,
      error: err instanceof Error ? err.message : undefined,
    };
  }
}

export async function updateOnlineExamSessionState(params: {
  sessionId: string;
  workspaceId: string;
  pinCode: string;
  status?: OnlineExamStatus;
  currentQuestionIndex?: number;
  isLocalFallback?: boolean;
}): Promise<void> {
  const localSessions = readLocalSessions();
  if (localSessions[params.pinCode]) {
    localSessions[params.pinCode] = {
      ...localSessions[params.pinCode],
      ...(params.status ? { status: params.status } : {}),
      ...(typeof params.currentQuestionIndex === 'number'
        ? { current_question_index: params.currentQuestionIndex }
        : {}),
    };
    writeLocalSessions(localSessions);
    broadcastExamEvent(params.pinCode);
  }

  if (params.isLocalFallback || !supabase || !params.workspaceId) return;

  const patch: Record<string, unknown> = {};
  if (params.status) patch.status = params.status;
  if (typeof params.currentQuestionIndex === 'number') {
    patch.current_question_index = params.currentQuestionIndex;
  }
  if (Object.keys(patch).length === 0) return;

  await supabase
    .from('online_exam_sessions')
    .update(patch)
    .eq('workspace_id', params.workspaceId)
    .eq('id', params.sessionId);

  broadcastExamEvent(params.pinCode);
}

function normalizeSubmissionRecord(
  sub: OnlineExamSubmissionRecord,
  logsBySubmission?: Map<string, ExamProctorLogEntry[]>,
): OnlineExamSubmissionRecord {
  const proctor = extractSubmissionProctorState(sub);
  const dbLogs = logsBySubmission?.get(sub.id) || [];
  const mergedLogs = dbLogs.length > 0 ? dbLogs : proctor.logs;
  const noteFromLogs =
    mergedLogs.find((l) => l.teacherNote && l.teacherNote.trim())?.teacherNote || null;
  const syncedFromLogs =
    mergedLogs.find((l) => l.syncedBehaviorRecordId)?.syncedBehaviorRecordId || null;

  return {
    ...sub,
    started_at: sub.started_at ?? proctor.startedAt,
    last_question_index: sub.last_question_index ?? proctor.lastQuestionIndex,
    proctor_status: proctor.status,
    violation_count: proctor.violationCount,
    unlock_count: proctor.unlockCount,
    unlocked_at: sub.unlocked_at ?? proctor.unlockedAt,
    proctor_logs: mergedLogs,
    teacher_note: proctor.teacherNote ?? noteFromLogs,
    synced_behavior_record_id: proctor.syncedBehaviorRecordId ?? syncedFromLogs,
  };
}

const ACTIVE_EXAM_PIN_STORAGE_PREFIX = 'classcare_active_exam_pin_v1:';

export function rememberActiveExamPin(workspaceId: string, pinCode: string): void {
  try {
    window.sessionStorage.setItem(
      `${ACTIVE_EXAM_PIN_STORAGE_PREFIX}${workspaceId || 'demo'}`,
      pinCode,
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadRememberedExamPin(workspaceId: string): string | null {
  try {
    return window.sessionStorage.getItem(
      `${ACTIVE_EXAM_PIN_STORAGE_PREFIX}${workspaceId || 'demo'}`,
    );
  } catch {
    return null;
  }
}

export function clearRememberedExamPin(workspaceId: string, onlyIfPin?: string): void {
  try {
    const key = `${ACTIVE_EXAM_PIN_STORAGE_PREFIX}${workspaceId || 'demo'}`;
    if (!onlyIfPin || window.sessionStorage.getItem(key) === onlyIfPin) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function removeLocalExamSessionsByPins(workspaceId: string, pinCodes: string[]): void {
  if (pinCodes.length === 0) return;
  const localSessions = readLocalSessions();
  const localSubs = readLocalSubmissions();
  let sessionsChanged = false;
  let subsChanged = false;

  for (const pin of pinCodes) {
    if (localSessions[pin]) {
      delete localSessions[pin];
      sessionsChanged = true;
    }
    if (localSubs[pin]) {
      delete localSubs[pin];
      subsChanged = true;
    }
    clearRememberedExamPin(workspaceId, pin);
    broadcastExamEvent(pin);
  }

  if (sessionsChanged) writeLocalSessions(localSessions);
  if (subsChanged) writeLocalSubmissions(localSubs);
}

/** Deletes multiple exam/quiz sessions cleanly while leaving already-synced PaP5 gradebook scores intact. */
export async function bulkDeleteOnlineExamSessions(params: {
  workspaceId: string;
  sessions: Array<{ id: string; pin_code: string; is_local_fallback?: boolean }>;
}): Promise<{ ok: boolean; deletedCount: number; error?: string }> {
  if (params.sessions.length === 0) {
    return { ok: true, deletedCount: 0 };
  }

  removeLocalExamSessionsByPins(
    params.workspaceId,
    params.sessions.map((s) => s.pin_code),
  );

  const remoteIds = params.sessions
    .filter((s) => !s.is_local_fallback && !s.id.startsWith('local-exam-'))
    .map((s) => s.id);

  if (remoteIds.length > 0 && supabase && params.workspaceId) {
    const { error } = await supabase
      .from('online_exam_sessions')
      .delete()
      .eq('workspace_id', params.workspaceId)
      .in('id', remoteIds);

    if (error) {
      return { ok: false, deletedCount: 0, error: error.message };
    }
  }

  return { ok: true, deletedCount: params.sessions.length };
}

/** Deletes a single exam/quiz session cleanly (already-synced PaP5 scores remain untouched). */
export async function deleteOnlineExamSession(params: {
  sessionId: string;
  workspaceId: string;
  pinCode: string;
  isLocalFallback?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const res = await bulkDeleteOnlineExamSessions({
    workspaceId: params.workspaceId,
    sessions: [
      {
        id: params.sessionId,
        pin_code: params.pinCode,
        is_local_fallback: params.isLocalFallback,
      },
    ],
  });
  return { ok: res.ok, error: res.error };
}

function summarizeSessionSubmissions(
  sess: OnlineExamSessionRecord,
  subs: Array<{
    student_id?: string | null;
    score?: number | null;
    max_score?: number | null;
    synced_to_gradebook?: boolean | null;
    submitted_at?: string | null;
    answers?: Record<string, unknown> | null;
    proctor_status?: string | null;
    violation_count?: number | null;
    unlock_count?: number | null;
  }>,
  isLocal: boolean,
): OnlineExamSessionSummary {
  let submittedCount = 0;
  let syncedCount = 0;
  let unsyncedEligibleCount = 0;
  let suspendedCount = 0;
  let warnedCount = 0;
  let unlockedCount = 0;
  let totalUnlockActions = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  let maxScore = Number(sess.exam_payload?.totalScore || 0);

  for (const sub of subs) {
    const proctor = extractSubmissionProctorState(sub);
    if (proctor.status === 'suspended') suspendedCount += 1;
    else if (proctor.status === 'warned') warnedCount += 1;
    if (proctor.unlockCount > 0) {
      unlockedCount += 1;
      totalUnlockActions += proctor.unlockCount;
    }

    const isSubmitted = Boolean(sub.submitted_at) || sess.mode === 'live_quiz';
    if (isSubmitted) submittedCount += 1;
    if (sub.synced_to_gradebook) syncedCount += 1;

    const isEligible =
      Boolean(sub.student_id) &&
      !sub.synced_to_gradebook &&
      proctor.status !== 'suspended' &&
      (sess.mode === 'live_quiz' || Boolean(sub.submitted_at) || sess.status === 'closed');
    if (isEligible) unsyncedEligibleCount += 1;

    if (typeof sub.score === 'number' && Number.isFinite(sub.score)) {
      scoreSum += sub.score;
      scoreCount += 1;
    }
    if (typeof sub.max_score === 'number' && Number.isFinite(sub.max_score) && sub.max_score > maxScore) {
      maxScore = sub.max_score;
    }
  }

  return {
    ...sess,
    participant_count: subs.length,
    submitted_count: submittedCount,
    synced_count: syncedCount,
    unsynced_eligible_count: unsyncedEligibleCount,
    suspended_count: suspendedCount,
    warned_count: warnedCount,
    unlocked_count: unlockedCount,
    total_unlock_actions: totalUnlockActions,
    avg_score: scoreCount > 0 ? roundScoreTo2Decimals(scoreSum / scoreCount) : null,
    max_score: roundScoreTo2Decimals(maxScore),
    is_local_fallback: isLocal,
  };
}

/** Fetches recent exam/quiz sessions for the workspace with gradebook & integrity summary metrics. */
export async function fetchRecentOnlineExamSessions(params: {
  workspaceId: string;
  isDemo?: boolean;
  limit?: number;
}): Promise<OnlineExamSessionSummary[]> {
  const limit = Math.max(1, Math.min(50, params.limit ?? 30));

  const readLocalSummaries = (): OnlineExamSessionSummary[] => {
    const localSessions = Object.values(readLocalSessions());
    const localSubsMap = readLocalSubmissions();
    return localSessions
      .filter((s) => !params.workspaceId || s.workspace_id === params.workspaceId || s.workspace_id === 'demo')
      .map((s) => summarizeSessionSubmissions(s, localSubsMap[s.pin_code] || [], true))
      .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0))
      .slice(0, limit);
  };

  if (params.isDemo || !supabase || !params.workspaceId) {
    return readLocalSummaries();
  }

  let { data, error } = await supabase
    .from('online_exam_sessions')
    .select(
      'id, workspace_id, classroom_id, assessment_id, pin_code, mode, status, current_question_index, title, subject_name, exam_payload, time_limit_minutes, show_score_immediately, available_from, available_until, anti_cheat_enabled, max_violations, created_at',
    )
    .eq('workspace_id', params.workspaceId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error && isMissingSchemaFeature(error)) {
    const legacyRes = await supabase
      .from('online_exam_sessions')
      .select(
        'id, workspace_id, classroom_id, assessment_id, pin_code, mode, status, current_question_index, title, subject_name, exam_payload, time_limit_minutes, show_score_immediately, created_at',
      )
      .eq('workspace_id', params.workspaceId)
      .order('created_at', { ascending: false })
      .limit(limit);
    data = legacyRes.data as typeof data;
    error = legacyRes.error;
  }

  if (error || !data) {
    return shouldFallbackToLocal(error) ? readLocalSummaries() : [];
  }

  const sessions = data as OnlineExamSessionRecord[];
  const sessionIds = sessions.map((s) => s.id);
  const subsBySession = new Map<
    string,
    Array<{
      id: string;
      session_id: string;
      student_id?: string | null;
      score?: number | null;
      max_score?: number | null;
      synced_to_gradebook?: boolean | null;
      submitted_at?: string | null;
      answers?: Record<string, unknown> | null;
      proctor_status?: string | null;
      violation_count?: number | null;
      unlock_count?: number | null;
    }>
  >();

  if (sessionIds.length > 0) {
    let { data: subRows, error: subErr } = await supabase
      .from('online_exam_submissions')
      .select(
        'id, session_id, student_id, score, max_score, synced_to_gradebook, submitted_at, answers, proctor_status, violation_count, unlock_count',
      )
      .eq('workspace_id', params.workspaceId)
      .in('session_id', sessionIds);

    if (subErr && isMissingSchemaFeature(subErr)) {
      const legacySubRes = await supabase
        .from('online_exam_submissions')
        .select('id, session_id, student_id, score, max_score, synced_to_gradebook, submitted_at, answers')
        .eq('workspace_id', params.workspaceId)
        .in('session_id', sessionIds);
      subRows = legacySubRes.data as typeof subRows;
      subErr = legacySubRes.error;
    }

    if (!subErr && Array.isArray(subRows)) {
      for (const row of subRows as Array<{
        id: string;
        session_id: string;
        student_id?: string | null;
        score?: number | null;
        max_score?: number | null;
        synced_to_gradebook?: boolean | null;
        submitted_at?: string | null;
        answers?: Record<string, unknown> | null;
        proctor_status?: string | null;
        violation_count?: number | null;
        unlock_count?: number | null;
      }>) {
        const list = subsBySession.get(row.session_id) || [];
        list.push(row);
        subsBySession.set(row.session_id, list);
      }
    }
  }

  return sessions.map((sess) =>
    summarizeSessionSubmissions(sess, subsBySession.get(sess.id) || [], false),
  );
}

export async function fetchOnlineExamSubmissions(params: {
  sessionId: string;
  workspaceId: string;
  pinCode: string;
  isLocalFallback?: boolean;
}): Promise<OnlineExamSubmissionRecord[]> {
  if (params.isLocalFallback || !supabase || !params.workspaceId) {
    const subs = readLocalSubmissions();
    return [...(subs[params.pinCode] || [])]
      .map((s) => normalizeSubmissionRecord(s))
      .sort((a, b) => b.live_points - a.live_points || b.score - a.score);
  }

  let { data, error } = await supabase
    .from('online_exam_submissions')
    .select(
      'id, workspace_id, session_id, student_id, student_code, student_name, nickname, answers, flagged_questions, score, max_score, live_points, synced_to_gradebook, submitted_at, created_at, started_at, last_question_index, proctor_status, violation_count, unlock_count, unlocked_at',
    )
    .eq('workspace_id', params.workspaceId)
    .eq('session_id', params.sessionId)
    .order('live_points', { ascending: false })
    .order('score', { ascending: false });

  if (error && isMissingSchemaFeature(error)) {
    const legacyRes = await supabase
      .from('online_exam_submissions')
      .select(
        'id, workspace_id, session_id, student_id, student_code, student_name, nickname, answers, flagged_questions, score, max_score, live_points, synced_to_gradebook, submitted_at, created_at',
      )
      .eq('workspace_id', params.workspaceId)
      .eq('session_id', params.sessionId)
      .order('live_points', { ascending: false })
      .order('score', { ascending: false });
    data = legacyRes.data as typeof data;
    error = legacyRes.error;
  }

  if (error || !data) {
    const subs = readLocalSubmissions();
    return (subs[params.pinCode] || []).map((s) => normalizeSubmissionRecord(s));
  }

  const logsBySubmission = new Map<string, ExamProctorLogEntry[]>();
  try {
    const { data: logRows, error: logErr } = await supabase
      .from('online_exam_proctor_logs')
      .select(
        'id, submission_id, event_type, question_number, question_prompt, violation_index, teacher_note, synced_behavior_record_id, created_at',
      )
      .eq('workspace_id', params.workspaceId)
      .eq('session_id', params.sessionId)
      .order('created_at', { ascending: false })
      .limit(200);

    if (!logErr && Array.isArray(logRows)) {
      for (const row of logRows as Array<{
        id: string;
        submission_id: string;
        event_type: ExamViolationEventType;
        question_number: number | null;
        question_prompt: string | null;
        violation_index: number;
        teacher_note: string | null;
        synced_behavior_record_id: string | null;
        created_at: string;
      }>) {
        const list = logsBySubmission.get(row.submission_id) || [];
        list.push({
          id: row.id,
          eventType: row.event_type,
          questionNumber: row.question_number,
          questionPrompt: row.question_prompt,
          violationIndex: row.violation_index,
          teacherNote: row.teacher_note,
          syncedBehaviorRecordId: row.synced_behavior_record_id,
          createdAt: row.created_at,
        });
        logsBySubmission.set(row.submission_id, list);
      }
    }
  } catch {
    // Table may not exist yet prior to migration 0107
  }

  return (data as OnlineExamSubmissionRecord[]).map((sub) =>
    normalizeSubmissionRecord(sub, logsBySubmission),
  );
}

export async function markSubmissionsSynced(params: {
  workspaceId: string;
  sessionId: string;
  pinCode: string;
  submissionIds: string[];
  isLocalFallback?: boolean;
}): Promise<void> {
  const subs = readLocalSubmissions();
  if (subs[params.pinCode]) {
    const idSet = new Set(params.submissionIds);
    subs[params.pinCode] = subs[params.pinCode].map((item) =>
      idSet.has(item.id) ? { ...item, synced_to_gradebook: true } : item,
    );
    writeLocalSubmissions(subs);
  }

  if (params.isLocalFallback || !supabase || !params.workspaceId || params.submissionIds.length === 0) {
    return;
  }

  await supabase
    .from('online_exam_submissions')
    .update({ synced_to_gradebook: true })
    .eq('workspace_id', params.workspaceId)
    .eq('session_id', params.sessionId)
    .in('id', params.submissionIds);
}

function applyScheduleGateToJoinResult(res: JoinExamResult): JoinExamResult {
  if (!res.found || !res.session) return res;
  const security = resolveExamSecurityConfig(
    res.session.exam_payload?.examSecurity,
    res.session.time_limit_minutes,
  );
  const availableFrom = res.session.available_from ?? security.availableFrom;
  const availableUntil = res.session.available_until ?? security.availableUntil;
  const nowMs = res.session.server_now ? Date.parse(res.session.server_now) : Date.now();
  const evalWindow = evaluateExamScheduleWindow({
    status: res.session.status,
    availableFrom,
    availableUntil,
    nowMs: Number.isFinite(nowMs) ? nowMs : Date.now(),
  });

  const guardedPayload = evalWindow.allowed
    ? res.session.exam_payload
    : { ...res.session.exam_payload, questions: [] };

  return {
    ...res,
    session: {
      ...res.session,
      exam_payload: guardedPayload,
      available_from: availableFrom,
      available_until: availableUntil,
      anti_cheat_enabled: res.session.anti_cheat_enabled ?? security.antiCheatEnabled,
      max_violations: res.session.max_violations ?? security.maxViolations,
      schedule_status: res.session.schedule_status ?? evalWindow.status,
    },
    students: evalWindow.allowed ? res.students || [] : [],
  };
}

export async function joinOnlineExamByPin(pin: string): Promise<JoinExamResult> {
  const cleanPin = pin.trim();
  if (!cleanPin) return { found: false, error: 'กรุณากรอกรหัส PIN 6 หลัก', students: [] };

  const localSessions = readLocalSessions();
  const localSess = localSessions[cleanPin];

  if (supabase) {
    try {
      const { data, error } = await supabase.rpc('join_online_exam_by_pin', { p_pin: cleanPin });
      if (!error && data && typeof data === 'object') {
        const res = data as JoinExamResult;
        if (res.found) return applyScheduleGateToJoinResult(res);
        if (!localSess) return { ...res, students: res.students || [] };
      } else if (error && !shouldFallbackToLocal(error) && !localSess) {
        return { found: false, error: error.message, students: [] };
      }
    } catch {
      // Fallback to local session when offline
    }
  }

  if (!localSess) {
    return { found: false, error: 'ไม่พบห้องสอบจากรหัส PIN นี้ (หรือห้องสอบถูกปิดไปแล้ว)', students: [] };
  }

  return applyScheduleGateToJoinResult({
    found: true,
    session: {
      id: localSess.id,
      pin_code: localSess.pin_code,
      mode: localSess.mode,
      status: localSess.status,
      current_question_index: localSess.current_question_index,
      title: localSess.title,
      subject_name: localSess.subject_name,
      classroom_name: localSess.classroom_name || null,
      exam_payload: localSess.exam_payload,
      time_limit_minutes: localSess.time_limit_minutes,
      show_score_immediately: localSess.show_score_immediately,
      available_from: localSess.available_from ?? localSess.exam_payload?.examSecurity?.availableFrom ?? null,
      available_until: localSess.available_until ?? localSess.exam_payload?.examSecurity?.availableUntil ?? null,
      anti_cheat_enabled: localSess.anti_cheat_enabled ?? localSess.exam_payload?.examSecurity?.antiCheatEnabled ?? true,
      max_violations: localSess.max_violations ?? localSess.exam_payload?.examSecurity?.maxViolations ?? 2,
      server_now: new Date().toISOString(),
    },
    students: localSess.students || [],
  });
}

export async function submitOnlineExamAttempt(params: {
  pin: string;
  studentName: string;
  studentCode?: string | null;
  studentId?: string | null;
  nickname?: string | null;
  answers: Record<string, unknown>;
  flaggedQuestions: number[];
  livePoints?: number;
  finalize?: boolean;
}): Promise<{
  submissionId: string;
  score: number | null;
  maxScore: number;
  livePoints: number;
  leaderboard: LiveQuizLeaderboardEntry[];
  suspended?: boolean;
  error?: string;
}> {
  const cleanPin = params.pin.trim();
  const localSessions = readLocalSessions();
  const localSess = localSessions[cleanPin];

  if (supabase && !localSess) {
    try {
      const { data, error } = await supabase.rpc('submit_online_exam_attempt', {
        p_pin: cleanPin,
        p_student_name: params.studentName.trim(),
        p_student_code: params.studentCode || null,
        p_student_id: params.studentId || null,
        p_nickname: params.nickname || null,
        p_answers: params.answers,
        p_flagged: params.flaggedQuestions,
        p_live_points: params.livePoints || 0,
        p_finalize: params.finalize ?? true,
      });
      if (!error && data && typeof data === 'object') {
        const res = data as {
          submission_id: string;
          score: number | null;
          max_score: number;
          live_points: number;
          leaderboard: LiveQuizLeaderboardEntry[];
        };
        broadcastExamEvent(cleanPin);
        return {
          submissionId: res.submission_id,
          score: res.score,
          maxScore: Number(res.max_score || 0),
          livePoints: Number(res.live_points || 0),
          leaderboard: res.leaderboard || [],
        };
      }
      if (error) {
        const msg = error.message || '';
        if (msg.includes('exam_submission_suspended')) {
          return {
            submissionId: '',
            score: null,
            maxScore: 0,
            livePoints: 0,
            leaderboard: [],
            suspended: true,
            error: 'คุณถูกระงับสิทธิ์การสอบ กรุณาติดต่อคุณครูเพื่อเปิดสิทธิ์',
          };
        }
        if (
          msg.includes('exam_session_closed') ||
          msg.includes('exam_session_expired') ||
          msg.includes('exam_session_not_started')
        ) {
          return {
            submissionId: '',
            score: null,
            maxScore: 0,
            livePoints: 0,
            leaderboard: [],
            error: msg,
          };
        }
      }
    } catch {
      // Fallback below when offline or RPC unavailable
    }
  }

  // Local grading fallback (also active in demo/local preview sessions)
  const cleanAnswers = stripInternalAnswerMeta(params.answers);
  const keyQuestions: Array<ExamQuestionItem & { isBonus?: boolean }> = (localSess?.answer_key_payload?.questions || []).map(
    (kq, idx) => ({
      id: `k-${idx}`,
      number: kq.number,
      sectionIndex: 1,
      type: kq.type,
      prompt: '',
      points:
        typeof kq.rawPoints === 'number' && Number.isFinite(kq.rawPoints) && kq.rawPoints >= 0
          ? kq.rawPoints
          : kq.points,
      correctChoice: kq.correctChoice,
      correctChoices: kq.correctChoices,
      acceptedTextAnswers: kq.acceptedTextAnswers,
      isBonus: Boolean(kq.isBonus),
    }),
  );
  const strictness = localSess?.answer_key_payload?.strictness || 'normal';
  const scaledMaxScore = localSess?.answer_key_payload?.scaledMaxScore ?? null;
  const graded = gradeExamAnswers(keyQuestions, cleanAnswers, strictness, undefined, scaledMaxScore);

  const allSubs = readLocalSubmissions();
  const list = allSubs[cleanPin] || [];
  const identityKey = (params.studentCode?.trim() || params.studentName.trim()).toLowerCase();
  const existingIdx = list.findIndex(
    (s) => ((s.student_code?.trim() || s.student_name.trim()).toLowerCase() === identityKey),
  );
  if (existingIdx >= 0 && list[existingIdx].proctor_status === 'suspended') {
    return {
      submissionId: list[existingIdx].id,
      score: null,
      maxScore: graded.maxScore,
      livePoints: list[existingIdx].live_points,
      leaderboard: [],
      suspended: true,
      error: 'คุณถูกระงับสิทธิ์การสอบ กรุณาติดต่อคุณครูเพื่อเปิดสิทธิ์',
    };
  }
  const nowIso = new Date().toISOString();
  const subId = existingIdx >= 0 ? list[existingIdx].id : `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nextPoints = Math.max(
    existingIdx >= 0 ? list[existingIdx].live_points : 0,
    params.livePoints || 0,
  );
  const incomingProctor = extractSubmissionProctorState({ answers: params.answers });

  const nextRecord: OnlineExamSubmissionRecord = {
    id: subId,
    workspace_id: localSess?.workspace_id || 'demo',
    session_id: localSess?.id || 'local',
    student_id: params.studentId || null,
    student_code: params.studentCode || null,
    student_name: params.studentName.trim(),
    nickname: params.nickname || null,
    answers: params.answers as Record<string, string | string[]>,
    flagged_questions: params.flaggedQuestions,
    score: graded.score,
    max_score: graded.maxScore,
    live_points: nextPoints,
    synced_to_gradebook: existingIdx >= 0 ? list[existingIdx].synced_to_gradebook : false,
    submitted_at: params.finalize !== false ? nowIso : existingIdx >= 0 ? list[existingIdx].submitted_at : null,
    created_at: existingIdx >= 0 ? list[existingIdx].created_at : nowIso,
    started_at: existingIdx >= 0 ? list[existingIdx].started_at ?? nowIso : nowIso,
    proctor_status: incomingProctor.status,
    violation_count: incomingProctor.violationCount,
    unlock_count: incomingProctor.unlockCount,
    unlocked_at: incomingProctor.unlockedAt,
  };

  if (existingIdx >= 0) list[existingIdx] = nextRecord;
  else list.push(nextRecord);
  allSubs[cleanPin] = list;
  writeLocalSubmissions(allSubs);
  broadcastExamEvent(cleanPin);

  const localIdentityMode = resolveLiveQuizSettings(
    localSess?.exam_payload?.liveQuizSettings,
  ).identityDisplayMode;

  const leaderboard: LiveQuizLeaderboardEntry[] = [...list]
    .sort((a, b) => b.live_points - a.live_points || b.score - a.score)
    .slice(0, 10)
    .map((s) => ({
      submission_id: s.id,
      display_name: resolveDisplayNameForLiveQuiz(s, localIdentityMode),
      live_points: s.live_points,
      score: s.score,
    }));

  return {
    submissionId: subId,
    score: localSess?.show_score_immediately === false ? null : graded.score,
    maxScore: graded.maxScore,
    livePoints: nextPoints,
    leaderboard,
  };
}

export async function getLiveQuizPublicState(pin: string): Promise<LiveQuizPublicState> {
  const cleanPin = pin.trim();
  const localSessions = readLocalSessions();
  const localSess = localSessions[cleanPin];

  if (supabase && !localSess) {
    try {
      const { data, error } = await supabase.rpc('get_live_quiz_public_state', { p_pin: cleanPin });
      if (!error && data && typeof data === 'object') {
        return data as LiveQuizPublicState;
      }
    } catch {
      // Fallback below
    }
  }

  if (!localSess) {
    return {
      found: false,
      status: 'closed',
      mode: 'live_quiz',
      current_question_index: 0,
      participant_count: 0,
      answered_count: 0,
      revealed_correct: null,
      leaderboard: [],
    };
  }

  const allSubs = readLocalSubmissions();
  const list = allSubs[cleanPin] || [];
  const qItem = localSess.exam_payload.questions[localSess.current_question_index];
  const qKey = qItem ? String(qItem.number) : '';
  const answeredCount = qKey ? list.filter((s) => s.answers[qKey] !== undefined).length : 0;

  let revealedCorrect: LiveQuizPublicState['revealed_correct'] = null;
  if (localSess.status === 'revealed' && qKey) {
    const matchKey = localSess.answer_key_payload.questions.find((k) => String(k.number) === qKey);
    if (matchKey) {
      revealedCorrect = {
        number: qKey,
        correctChoice: matchKey.correctChoice,
        correctChoices: matchKey.correctChoices,
        acceptedTextAnswers: matchKey.acceptedTextAnswers,
        isBonus: Boolean(matchKey.isBonus),
      };
    }
  }

  const localIdentityMode = resolveLiveQuizSettings(
    localSess?.exam_payload?.liveQuizSettings,
  ).identityDisplayMode;

  const leaderboard: LiveQuizLeaderboardEntry[] = [...list]
    .sort((a, b) => b.live_points - a.live_points || b.score - a.score)
    .slice(0, 10)
    .map((s) => ({
      submission_id: s.id,
      display_name: resolveDisplayNameForLiveQuiz(s, localIdentityMode),
      live_points: s.live_points,
      score: s.score,
    }));

  return {
    found: true,
    status: localSess.status,
    mode: localSess.mode,
    current_question_index: localSess.current_question_index,
    participant_count: list.length,
    answered_count: answeredCount,
    revealed_correct: revealedCorrect,
    leaderboard,
  };
}

/** Syncs in-progress mobile/live answers and proctor metadata without finalizing submission. */
export async function syncOnlineExamProgress(params: {
  pin: string;
  studentName: string;
  studentCode?: string | null;
  studentId?: string | null;
  nickname?: string | null;
  answers: Record<string, string | string[]>;
  flaggedQuestions: number[];
  livePoints?: number;
  lastQuestionIndex?: number;
  proctorState?: SubmissionProctorState;
  avatar?: LiveQuizAvatarId;
}) {
  const identityKey = computeStudentIdentityKey(params.studentCode, params.studentName);
  const existingDraft = loadLocalExamDraft(params.pin, identityKey);
  const nextProctor: SubmissionProctorState = {
    ...(existingDraft?.proctorState ?? {
      status: 'active',
      violationCount: 0,
      unlockCount: 0,
      unlockedAt: null,
      startedAt: new Date().toISOString(),
      lastQuestionIndex: 0,
      teacherNote: null,
      syncedBehaviorRecordId: null,
      logs: [],
    }),
    ...(params.proctorState ?? {}),
    unlockedAt: params.proctorState?.unlockedAt ?? existingDraft?.proctorState.unlockedAt ?? null,
    teacherNote: params.proctorState?.teacherNote ?? existingDraft?.proctorState.teacherNote ?? null,
    syncedBehaviorRecordId:
      params.proctorState?.syncedBehaviorRecordId ??
      existingDraft?.proctorState.syncedBehaviorRecordId ??
      null,
    lastQuestionIndex: params.lastQuestionIndex ?? params.proctorState?.lastQuestionIndex ?? 0,
  };

  let payloadAnswers: Record<string, unknown> = params.avatar
    ? withAvatarMetadata(params.answers, params.avatar)
    : { ...params.answers };
  payloadAnswers = withProctorMetadata(payloadAnswers, nextProctor);

  saveLocalExamDraft(params.pin, identityKey, {
    answers: stripInternalAnswerMeta(params.answers),
    flaggedQuestions: params.flaggedQuestions,
    lastQuestionIndex: nextProctor.lastQuestionIndex,
    livePoints: params.livePoints ?? existingDraft?.livePoints ?? 0,
    startedAt: nextProctor.startedAt ?? existingDraft?.startedAt ?? new Date().toISOString(),
    proctorState: nextProctor,
    submittedAt: existingDraft?.submittedAt ?? null,
    updatedAt: new Date().toISOString(),
  });

  return submitOnlineExamAttempt({
    pin: params.pin,
    studentName: params.studentName,
    studentCode: params.studentCode,
    studentId: params.studentId,
    nickname: params.nickname,
    answers: payloadAnswers,
    flaggedQuestions: params.flaggedQuestions,
    livePoints: params.livePoints,
    finalize: false,
  });
}

/** Starts a new attempt or restores an interrupted exam/quiz attempt seamlessly. */
export async function resumeOrStartOnlineExamAttempt(params: {
  pin: string;
  studentName: string;
  studentCode?: string | null;
  studentId?: string | null;
  nickname?: string | null;
  avatar?: LiveQuizAvatarId;
  sessionSecurity?: ExamSecurityConfig | null;
  unlockOverride?: {
    unlockCount: number;
    unlockedAt: string | null;
    resetAnswers?: boolean;
    teacherNote?: string | null;
  };
}): Promise<{
  submissionId: string;
  answers: Record<string, string | string[]>;
  flaggedQuestions: number[];
  livePoints: number;
  startedAt: string;
  lastQuestionIndex: number;
  proctorStatus: ExamProctorStatus;
  violationCount: number;
  unlockCount: number;
  unlockedAt: string | null;
  proctorLogs: ExamProctorLogEntry[];
  submittedAt: string | null;
  score: number | null;
  maxScore: number;
  isResumed: boolean;
  blockedStatus?: ExamScheduleStatus;
  error?: string;
}> {
  const cleanPin = params.pin.trim();
  const identityKey = computeStudentIdentityKey(params.studentCode, params.studentName);
  const localDraft = loadLocalExamDraft(cleanPin, identityKey);
  const localSessions = readLocalSessions();
  const localSess = localSessions[cleanPin];
  const nowIso = new Date().toISOString();

  if (supabase && !localSess) {
    try {
      const { data, error } = await supabase.rpc('resume_or_start_online_exam_attempt', {
        p_pin: cleanPin,
        p_student_name: params.studentName.trim(),
        p_student_code: params.studentCode || null,
        p_student_id: params.studentId || null,
        p_nickname: params.nickname || null,
        p_avatar: params.avatar || null,
      });

      if (error) {
        const msg = error.message || '';
        const blockedStatus: ExamScheduleStatus | undefined = msg.includes('exam_session_closed')
          ? 'closed'
          : msg.includes('exam_session_expired')
            ? 'expired'
            : msg.includes('exam_session_not_started')
              ? 'not_started'
              : undefined;
        if (blockedStatus) {
          return {
            submissionId: '',
            answers: {},
            flaggedQuestions: [],
            livePoints: 0,
            startedAt: nowIso,
            lastQuestionIndex: 0,
            proctorStatus: 'active',
            violationCount: 0,
            unlockCount: 0,
            unlockedAt: null,
            proctorLogs: [],
            submittedAt: null,
            score: null,
            maxScore: 0,
            isResumed: false,
            blockedStatus,
            error:
              blockedStatus === 'closed'
                ? 'คุณครูปิดการสอบ / ห้องควิซนี้แล้ว'
                : blockedStatus === 'expired'
                  ? 'หมดเวลาการสอบตามกำหนดแล้ว'
                  : 'ยังไม่ถึงเวลาเปิดสอบ',
          };
        }
      }

      if (!error && data && typeof data === 'object') {
        const res = data as {
          submission_id: string;
          answers: Record<string, unknown>;
          flagged_questions: number[];
          live_points: number;
          started_at: string;
          last_question_index: number;
          proctor_status: ExamProctorStatus;
          violation_count: number;
          unlock_count: number;
          unlocked_at: string | null;
          submitted_at: string | null;
          score: number | null;
          max_score: number;
          is_resumed: boolean;
        };

        const serverAnswers = stripInternalAnswerMeta(res.answers);
        const serverProctor = extractSubmissionProctorState({
          answers: res.answers,
          proctor_status: res.proctor_status,
          violation_count: res.violation_count,
          unlock_count: res.unlock_count,
          unlocked_at: res.unlocked_at,
          started_at: res.started_at,
          last_question_index: res.last_question_index,
        });
        const unlockToken = params.sessionSecurity?.unlocks?.[identityKey];
        const unlockedReset = Boolean(
          params.unlockOverride?.resetAnswers ||
            (unlockToken?.resetAnswers &&
              unlockToken.unlockCount > (localDraft?.proctorState.unlockCount ?? 0)) ||
            (serverProctor.unlockCount > (localDraft?.proctorState.unlockCount ?? 0) &&
              Object.keys(serverAnswers).length === 0),
        );
        const mergedAnswers = unlockedReset
          ? serverAnswers
          : mergeResumeAnswers(serverAnswers, localDraft?.answers ?? {});
        const resolvedLastIdx = Math.max(
          serverProctor.lastQuestionIndex,
          unlockedReset ? 0 : localDraft?.lastQuestionIndex ?? 0,
        );
        const resolvedPoints = Math.max(
          Number(res.live_points || 0),
          unlockedReset ? 0 : localDraft?.livePoints ?? 0,
        );

        saveLocalExamDraft(cleanPin, identityKey, {
          answers: mergedAnswers,
          flaggedQuestions: Array.isArray(res.flagged_questions)
            ? res.flagged_questions
            : localDraft?.flaggedQuestions ?? [],
          lastQuestionIndex: resolvedLastIdx,
          livePoints: resolvedPoints,
          startedAt: res.started_at || localDraft?.startedAt || nowIso,
          proctorState: serverProctor,
          submittedAt: res.submitted_at,
          updatedAt: nowIso,
        });

        return {
          submissionId: res.submission_id,
          answers: mergedAnswers,
          flaggedQuestions: Array.isArray(res.flagged_questions)
            ? res.flagged_questions
            : localDraft?.flaggedQuestions ?? [],
          livePoints: resolvedPoints,
          startedAt: res.started_at || localDraft?.startedAt || nowIso,
          lastQuestionIndex: resolvedLastIdx,
          proctorStatus: serverProctor.status,
          violationCount: serverProctor.violationCount,
          unlockCount: serverProctor.unlockCount,
          unlockedAt: serverProctor.unlockedAt,
          proctorLogs: serverProctor.logs,
          submittedAt: res.submitted_at,
          score: res.score,
          maxScore: Number(res.max_score || 0),
          isResumed: Boolean(
            res.is_resumed && (Object.keys(mergedAnswers).length > 0 || resolvedPoints > 0),
          ),
        };
      }
    } catch {
      // Fall back to pre-0107 compatibility mode below
    }
  }

  // Fallback path (Demo mode OR pre-0107 live Supabase)
  const localProctor = localDraft?.proctorState ?? {
    status: 'active' as ExamProctorStatus,
    violationCount: 0,
    unlockCount: 0,
    unlockedAt: null,
    startedAt: nowIso,
    lastQuestionIndex: 0,
    teacherNote: null,
    syncedBehaviorRecordId: null,
    logs: [],
  };
  const effectiveUnlockToken =
    params.unlockOverride && params.unlockOverride.unlockCount > localProctor.unlockCount
      ? {
          unlockCount: params.unlockOverride.unlockCount,
          unlockedAt: params.unlockOverride.unlockedAt || nowIso,
          resetAnswers: Boolean(params.unlockOverride.resetAnswers),
          teacherNote: params.unlockOverride.teacherNote ?? null,
        }
      : params.sessionSecurity?.unlocks?.[identityKey];

  let effectiveProctor = localProctor;
  let effectiveAnswers = localDraft?.answers ?? {};
  let effectiveFlagged = localDraft?.flaggedQuestions ?? [];
  let effectiveLastIdx = localDraft?.lastQuestionIndex ?? 0;
  let effectivePoints = localDraft?.livePoints ?? 0;
  let effectiveStartedAt = localDraft?.startedAt ?? nowIso;

  if (effectiveUnlockToken && effectiveUnlockToken.unlockCount > localProctor.unlockCount) {
    effectiveProctor = {
      ...localProctor,
      status: 'active',
      violationCount: 0,
      unlockCount: effectiveUnlockToken.unlockCount,
      unlockedAt: effectiveUnlockToken.unlockedAt,
      startedAt: effectiveUnlockToken.resetAnswers ? nowIso : effectiveStartedAt,
      logs: [
        {
          id: `unlock-${Date.now()}`,
          eventType: 'teacher_unlock',
          violationIndex: 0,
          teacherNote: effectiveUnlockToken.teacherNote ?? 'ครูเปิดสิทธิ์ให้สอบต่อ',
          createdAt: effectiveUnlockToken.unlockedAt,
        },
        ...localProctor.logs,
      ],
    };
    if (effectiveUnlockToken.resetAnswers) {
      effectiveAnswers = {};
      effectiveFlagged = [];
      effectiveLastIdx = 0;
      effectivePoints = 0;
      effectiveStartedAt = nowIso;
    }
  }

  saveLocalExamDraft(cleanPin, identityKey, {
    answers: effectiveAnswers,
    flaggedQuestions: effectiveFlagged,
    lastQuestionIndex: effectiveLastIdx,
    livePoints: effectivePoints,
    startedAt: effectiveStartedAt,
    proctorState: effectiveProctor,
    submittedAt: localDraft?.submittedAt ?? null,
    updatedAt: nowIso,
  });

  // Register/sync initial entry unless already suspended
  let submissionId = `local-${identityKey}`;
  if (effectiveProctor.status !== 'suspended') {
    const syncRes = await syncOnlineExamProgress({
      pin: cleanPin,
      studentName: params.studentName,
      studentCode: params.studentCode,
      studentId: params.studentId,
      nickname: params.nickname,
      answers: effectiveAnswers,
      flaggedQuestions: effectiveFlagged,
      livePoints: effectivePoints,
      lastQuestionIndex: effectiveLastIdx,
      proctorState: effectiveProctor,
      avatar: params.avatar,
    });
    if (syncRes.submissionId) {
      submissionId = syncRes.submissionId;
    }
    if (syncRes.suspended) {
      effectiveProctor = { ...effectiveProctor, status: 'suspended' };
    }
  }

  const allSubs = readLocalSubmissions();
  const localMatch = (allSubs[cleanPin] || []).find(
    (s) => computeStudentIdentityKey(s.student_code, s.student_name) === identityKey,
  );
  if (localMatch && Object.keys(effectiveAnswers).length === 0) {
    effectiveAnswers = stripInternalAnswerMeta(localMatch.answers);
  }

  return {
    submissionId,
    answers: effectiveAnswers,
    flaggedQuestions: effectiveFlagged,
    livePoints: Math.max(effectivePoints, localMatch?.live_points ?? 0),
    startedAt: effectiveStartedAt,
    lastQuestionIndex: effectiveLastIdx,
    proctorStatus: effectiveProctor.status,
    violationCount: effectiveProctor.violationCount,
    unlockCount: effectiveProctor.unlockCount,
    unlockedAt: effectiveProctor.unlockedAt,
    proctorLogs: effectiveProctor.logs,
    submittedAt: localDraft?.submittedAt ?? localMatch?.submitted_at ?? null,
    score: localMatch?.score ?? null,
    maxScore: localMatch?.max_score ?? 0,
    isResumed: Boolean(
      localDraft &&
        (Object.keys(effectiveAnswers).length > 0 ||
          effectivePoints > 0 ||
          effectiveProctor.violationCount > 0),
    ),
  };
}

/** Reports a screen-switch / background violation and applies 1st-warning / 2nd-suspension escalation. */
export async function reportOnlineExamViolation(params: {
  pin: string;
  studentName: string;
  studentCode?: string | null;
  studentId?: string | null;
  nickname?: string | null;
  avatar?: LiveQuizAvatarId;
  answers?: Record<string, string | string[]>;
  flaggedQuestions?: number[];
  livePoints?: number;
  lastQuestionIndex?: number;
  eventType: ExamViolationEventType;
  questionNumber?: number | null;
  questionPrompt?: string | null;
  maxViolations?: number;
}): Promise<{
  proctorStatus: ExamProctorStatus;
  violationCount: number;
  maxViolations: number;
  logEntry: ExamProctorLogEntry;
}> {
  const cleanPin = params.pin.trim();
  const identityKey = computeStudentIdentityKey(params.studentCode, params.studentName);
  const localDraft = loadLocalExamDraft(cleanPin, identityKey);
  const maxViolations = Math.max(1, params.maxViolations ?? 2);
  const nowIso = new Date().toISOString();
  const localSessions = readLocalSessions();
  const localSess = localSessions[cleanPin];

  if (supabase && !localSess) {
    try {
      const { data, error } = await supabase.rpc('report_online_exam_violation', {
        p_pin: cleanPin,
        p_student_name: params.studentName.trim(),
        p_student_code: params.studentCode || null,
        p_event_type: params.eventType,
        p_question_number: params.questionNumber ?? null,
        p_question_prompt: params.questionPrompt ? params.questionPrompt.slice(0, 180) : null,
      });

      if (!error && data && typeof data === 'object') {
        const res = data as {
          proctor_status: ExamProctorStatus;
          violation_count: number;
          max_violations: number;
          log_id: string | null;
        };
        const logEntry: ExamProctorLogEntry = {
          id: res.log_id || `vlog-${Date.now()}`,
          eventType: params.eventType,
          questionNumber: params.questionNumber ?? null,
          questionPrompt: params.questionPrompt ? params.questionPrompt.slice(0, 180) : null,
          violationIndex: res.violation_count,
          createdAt: nowIso,
        };
        const prevProctor = localDraft?.proctorState ?? {
          status: 'active' as ExamProctorStatus,
          violationCount: 0,
          unlockCount: 0,
          unlockedAt: null,
          startedAt: nowIso,
          lastQuestionIndex: params.lastQuestionIndex ?? 0,
          teacherNote: null,
          syncedBehaviorRecordId: null,
          logs: [],
        };
        saveLocalExamDraft(cleanPin, identityKey, {
          answers: stripInternalAnswerMeta(params.answers ?? localDraft?.answers),
          flaggedQuestions: params.flaggedQuestions ?? localDraft?.flaggedQuestions ?? [],
          lastQuestionIndex: params.lastQuestionIndex ?? localDraft?.lastQuestionIndex ?? 0,
          livePoints: params.livePoints ?? localDraft?.livePoints ?? 0,
          startedAt: prevProctor.startedAt ?? nowIso,
          proctorState: {
            ...prevProctor,
            status: res.proctor_status,
            violationCount: res.violation_count,
            logs: [logEntry, ...prevProctor.logs].slice(0, 30),
          },
          submittedAt: localDraft?.submittedAt ?? null,
          updatedAt: nowIso,
        });
        broadcastExamEvent(cleanPin);
        return {
          proctorStatus: res.proctor_status,
          violationCount: res.violation_count,
          maxViolations: res.max_violations || maxViolations,
          logEntry,
        };
      }
    } catch {
      // Fallback below
    }
  }

  // Fallback path (pre-0107 Supabase or local demo)
  const prevProctor = localDraft?.proctorState ?? {
    status: 'active' as ExamProctorStatus,
    violationCount: 0,
    unlockCount: 0,
    unlockedAt: null,
    startedAt: nowIso,
    lastQuestionIndex: params.lastQuestionIndex ?? 0,
    teacherNote: null,
    syncedBehaviorRecordId: null,
    logs: [],
  };
  const nextCount =
    prevProctor.status === 'suspended' ? prevProctor.violationCount : prevProctor.violationCount + 1;
  const nextStatus: ExamProctorStatus = nextCount >= maxViolations ? 'suspended' : 'warned';
  const logEntry: ExamProctorLogEntry = {
    id: `vlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    eventType: params.eventType,
    questionNumber: params.questionNumber ?? null,
    questionPrompt: params.questionPrompt ? params.questionPrompt.slice(0, 180) : null,
    violationIndex: nextCount,
    createdAt: nowIso,
  };
  const nextProctor: SubmissionProctorState = {
    ...prevProctor,
    status: nextStatus,
    violationCount: nextCount,
    lastQuestionIndex: params.lastQuestionIndex ?? prevProctor.lastQuestionIndex,
    logs: [logEntry, ...prevProctor.logs].slice(0, 30),
  };

  await syncOnlineExamProgress({
    pin: cleanPin,
    studentName: params.studentName,
    studentCode: params.studentCode,
    studentId: params.studentId,
    nickname: params.nickname,
    answers: params.answers ?? localDraft?.answers ?? {},
    flaggedQuestions: params.flaggedQuestions ?? localDraft?.flaggedQuestions ?? [],
    livePoints: params.livePoints ?? localDraft?.livePoints ?? 0,
    lastQuestionIndex: params.lastQuestionIndex ?? localDraft?.lastQuestionIndex ?? 0,
    proctorState: nextProctor,
    avatar: params.avatar,
  });

  return {
    proctorStatus: nextStatus,
    violationCount: nextCount,
    maxViolations,
    logEntry,
  };
}

/** Polls server proctor & schedule state so suspended students automatically unlock when teacher approves. */
export async function checkOnlineExamProctorStatus(params: {
  pin: string;
  studentName: string;
  studentCode?: string | null;
}): Promise<{
  found: boolean;
  proctorStatus: ExamProctorStatus;
  violationCount: number;
  unlockCount: number;
  unlockedAt: string | null;
  resetAnswers?: boolean;
  sessionStatus: OnlineExamStatus;
  scheduleStatus: ExamScheduleStatus;
}> {
  const cleanPin = params.pin.trim();
  const identityKey = computeStudentIdentityKey(params.studentCode, params.studentName);
  const localSessions = readLocalSessions();
  const localSess = localSessions[cleanPin];

  if (supabase && !localSess) {
    try {
      const { data, error } = await supabase.rpc('check_online_exam_proctor_status', {
        p_pin: cleanPin,
        p_student_name: params.studentName.trim(),
        p_student_code: params.studentCode || null,
      });

      if (!error && data && typeof data === 'object') {
        const res = data as {
          found: boolean;
          proctor_status?: ExamProctorStatus;
          violation_count?: number;
          unlock_count?: number;
          unlocked_at?: string | null;
          reset_answers?: boolean;
          session_status?: OnlineExamStatus;
          schedule_status?: ExamScheduleStatus;
        };
        if (res.found) {
          return {
            found: true,
            proctorStatus: res.proctor_status ?? 'active',
            violationCount: res.violation_count ?? 0,
            unlockCount: res.unlock_count ?? 0,
            unlockedAt: res.unlocked_at ?? null,
            resetAnswers: Boolean(res.reset_answers),
            sessionStatus: res.session_status ?? 'active',
            scheduleStatus: res.schedule_status ?? 'open',
          };
        }
      }
    } catch {
      // Fallback below
    }
  }

  const joined = await joinOnlineExamByPin(cleanPin);
  const unlockToken = joined.session?.exam_payload?.examSecurity?.unlocks?.[identityKey];
  const localDraft = loadLocalExamDraft(cleanPin, identityKey);
  const localProctor = localDraft?.proctorState;

  if (unlockToken && unlockToken.unlockCount > (localProctor?.unlockCount ?? 0)) {
    return {
      found: joined.found,
      proctorStatus: 'active',
      violationCount: 0,
      unlockCount: unlockToken.unlockCount,
      unlockedAt: unlockToken.unlockedAt,
      resetAnswers: unlockToken.resetAnswers,
      sessionStatus: joined.session?.status ?? 'active',
      scheduleStatus: joined.session?.schedule_status ?? 'open',
    };
  }

  return {
    found: joined.found,
    proctorStatus: localProctor?.status ?? 'active',
    violationCount: localProctor?.violationCount ?? 0,
    unlockCount: localProctor?.unlockCount ?? 0,
    unlockedAt: localProctor?.unlockedAt ?? null,
    sessionStatus: joined.session?.status ?? 'active',
    scheduleStatus: joined.session?.schedule_status ?? 'open',
  };
}

/** Unlocks a suspended/warned student submission from the teacher console. */
export async function teacherUnlockExamSubmission(params: {
  workspaceId: string;
  sessionId: string;
  pinCode: string;
  submission: OnlineExamSubmissionRecord;
  resetAnswers: boolean;
  teacherNote?: string | null;
  isLocalFallback?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanPin = params.pinCode.trim();
  const identityKey = computeStudentIdentityKey(
    params.submission.student_code,
    params.submission.student_name,
  );
  const nowIso = new Date().toISOString();
  const prevProctor = extractSubmissionProctorState(params.submission);
  const nextUnlockCount = prevProctor.unlockCount + 1;
  const noteText =
    params.teacherNote?.trim() ||
    (params.resetAnswers
      ? 'ครูเปิดสิทธิ์ให้เริ่มทำข้อสอบใหม่'
      : 'ครูเปิดสิทธิ์ให้ทำข้อสอบต่อจากเดิม');

  const unlockLog: ExamProctorLogEntry = {
    id: `unlock-${Date.now()}`,
    eventType: 'teacher_unlock',
    violationIndex: 0,
    teacherNote: noteText,
    createdAt: nowIso,
  };

  const nextProctor: SubmissionProctorState = {
    ...prevProctor,
    status: 'active',
    violationCount: 0,
    unlockCount: nextUnlockCount,
    unlockedAt: nowIso,
    startedAt: params.resetAnswers ? nowIso : prevProctor.startedAt,
    teacherNote: params.teacherNote?.trim() || prevProctor.teacherNote,
    logs: [unlockLog, ...prevProctor.logs].slice(0, 30),
  };

  const avatar = resolveStudentMascot(params.submission.answers);
  const baseAnswers = params.resetAnswers
    ? withAvatarMetadata({}, avatar)
    : params.submission.answers;
  const updatedAnswers = withProctorMetadata(baseAnswers, nextProctor);

  // Sync local demo stores if present
  const localSessions = readLocalSessions();
  if (localSessions[cleanPin]) {
    const prevSec = resolveExamSecurityConfig(localSessions[cleanPin].exam_payload?.examSecurity);
    localSessions[cleanPin] = {
      ...localSessions[cleanPin],
      exam_payload: {
        ...localSessions[cleanPin].exam_payload,
        examSecurity: {
          ...prevSec,
          unlocks: {
            ...(prevSec.unlocks || {}),
            [identityKey]: {
              unlockCount: nextUnlockCount,
              unlockedAt: nowIso,
              resetAnswers: params.resetAnswers,
              teacherNote: noteText,
            },
          },
        },
      },
    };
    writeLocalSessions(localSessions);
  }

  const allSubs = readLocalSubmissions();
  if (allSubs[cleanPin]) {
    allSubs[cleanPin] = allSubs[cleanPin].map((s) =>
      s.id === params.submission.id
        ? {
            ...s,
            answers: updatedAnswers as Record<string, string | string[]>,
            flagged_questions: params.resetAnswers ? [] : s.flagged_questions,
            score: params.resetAnswers ? 0 : s.score,
            live_points: params.resetAnswers ? 0 : s.live_points,
            submitted_at: params.resetAnswers ? null : s.submitted_at,
            proctor_status: 'active',
            violation_count: 0,
            unlock_count: nextUnlockCount,
            unlocked_at: nowIso,
            proctor_logs: nextProctor.logs,
          }
        : s,
    );
    writeLocalSubmissions(allSubs);
  }

  broadcastExamEvent(cleanPin);

  if (params.isLocalFallback || !supabase || !params.workspaceId) {
    return { ok: true };
  }

  try {
    const { error: rpcError } = await supabase.rpc('teacher_unlock_exam_submission', {
      p_workspace_id: params.workspaceId,
      p_session_id: params.sessionId,
      p_submission_id: params.submission.id,
      p_reset_answers: params.resetAnswers,
      p_teacher_note: params.teacherNote?.trim() || null,
    });

    if (!rpcError) {
      broadcastExamEvent(cleanPin);
      return { ok: true };
    }

    if (!isMissingSchemaFeature(rpcError)) {
      return { ok: false, error: rpcError.message };
    }
  } catch {
    // Fall back to direct update below prior to migration 0107
  }

  // Pre-0107 fallback: update submission answers.__proctor AND session exam_payload.examSecurity.unlocks
  const subPatch: Record<string, unknown> = {
    answers: updatedAnswers,
  };
  if (params.resetAnswers) {
    subPatch.flagged_questions = [];
    subPatch.score = 0;
    subPatch.live_points = 0;
    subPatch.submitted_at = null;
  }

  const { error: subErr } = await supabase
    .from('online_exam_submissions')
    .update(subPatch)
    .eq('workspace_id', params.workspaceId)
    .eq('id', params.submission.id);

  if (subErr) {
    return { ok: false, error: subErr.message };
  }

  const { data: sessRow } = await supabase
    .from('online_exam_sessions')
    .select('exam_payload, time_limit_minutes')
    .eq('workspace_id', params.workspaceId)
    .eq('id', params.sessionId)
    .single();

  if (sessRow) {
    const curPayload = (sessRow.exam_payload || {}) as OnlineExamPayload;
    const prevSec = resolveExamSecurityConfig(
      curPayload.examSecurity,
      sessRow.time_limit_minutes || 0,
    );
    await supabase
      .from('online_exam_sessions')
      .update({
        exam_payload: {
          ...curPayload,
          examSecurity: {
            ...prevSec,
            unlocks: {
              ...(prevSec.unlocks || {}),
              [identityKey]: {
                unlockCount: nextUnlockCount,
                unlockedAt: nowIso,
                resetAnswers: params.resetAnswers,
                teacherNote: noteText,
              },
            },
          },
        },
      })
      .eq('workspace_id', params.workspaceId)
      .eq('id', params.sessionId);
  }

  broadcastExamEvent(cleanPin);
  return { ok: true };
}

/** Saves a teacher behavior note on an exam submission and its proctor log. */
export async function saveTeacherProctorNote(params: {
  workspaceId: string;
  sessionId: string;
  pinCode: string;
  submission: OnlineExamSubmissionRecord;
  teacherNote: string;
  isLocalFallback?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanNote = params.teacherNote.trim();
  if (!cleanNote) return { ok: false, error: 'กรุณาระบุรายละเอียดพฤติกรรม' };

  const nowIso = new Date().toISOString();
  const prevProctor = extractSubmissionProctorState(params.submission);
  const noteLog: ExamProctorLogEntry = {
    id: `note-${Date.now()}`,
    eventType: 'teacher_note',
    violationIndex: prevProctor.violationCount,
    teacherNote: cleanNote,
    createdAt: nowIso,
  };
  const nextProctor: SubmissionProctorState = {
    ...prevProctor,
    teacherNote: cleanNote,
    logs: [noteLog, ...(params.submission.proctor_logs || prevProctor.logs)].slice(0, 30),
  };
  const updatedAnswers = withProctorMetadata(params.submission.answers, nextProctor);

  const allSubs = readLocalSubmissions();
  if (allSubs[params.pinCode]) {
    allSubs[params.pinCode] = allSubs[params.pinCode].map((s) =>
      s.id === params.submission.id
        ? {
            ...s,
            answers: updatedAnswers as Record<string, string | string[]>,
            proctor_logs: nextProctor.logs,
            teacher_note: cleanNote,
          }
        : s,
    );
    writeLocalSubmissions(allSubs);
  }

  if (params.isLocalFallback || !supabase || !params.workspaceId) {
    return { ok: true };
  }

  try {
    await supabase.from('online_exam_proctor_logs').insert({
      workspace_id: params.workspaceId,
      session_id: params.sessionId,
      submission_id: params.submission.id,
      student_id: params.submission.student_id || null,
      event_type: 'teacher_note',
      violation_index: prevProctor.violationCount,
      teacher_note: cleanNote,
    });
  } catch {
    // Ignore when table 0107 isn't deployed yet
  }

  const { error } = await supabase
    .from('online_exam_submissions')
    .update({ answers: updatedAnswers })
    .eq('workspace_id', params.workspaceId)
    .eq('id', params.submission.id);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Pushes a proctoring / integrity incident directly into the student's behavior_records board. */
export async function pushProctorToBehaviorRecords(params: {
  workspaceId: string;
  sessionId: string;
  pinCode: string;
  sessionTitle: string;
  recordedBy: string | null;
  submission: OnlineExamSubmissionRecord;
  customDescription?: string;
  isLocalFallback?: boolean;
}): Promise<{ ok: boolean; recordId?: string; error?: string }> {
  if (!params.submission.student_id) {
    return { ok: false, error: 'นักเรียนคนนี้ไม่ได้เลือกชื่อจากรายชื่อห้อง จึงยังบันทึกเข้าสมุดพฤติกรรมไม่ได้' };
  }

  const logs = (params.submission.proctor_logs || []).filter((l) =>
    isExamViolationEvent(l.eventType),
  );
  const questionSummary = logs
    .map((l) =>
      `${formatViolationEventLabel(l.eventType)}${l.questionNumber ? ` (ข้อ ${l.questionNumber})` : ''}`,
    )
    .join(', ');
  const teacherNotePart = params.submission.teacher_note
    ? ` · หมายเหตุครู: ${params.submission.teacher_note}`
    : '';
  const description =
    params.customDescription?.trim() ||
    `การสอบออนไลน์ "${params.sessionTitle}" (PIN ${params.pinCode}): พบพฤติกรรมเสี่ยง ${params.submission.violation_count || logs.length} ครั้ง${questionSummary ? ` — ${questionSummary}` : ''}${teacherNotePart}`;

  if (params.isLocalFallback || !supabase || !params.workspaceId) {
    return { ok: true, recordId: `local-behavior-${Date.now()}` };
  }

  const { data: inserted, error } = await supabase
    .from('behavior_records')
    .insert({
      workspace_id: params.workspaceId,
      student_id: params.submission.student_id,
      tone: 'discipline',
      category: 'ความซื่อสัตย์ในการสอบ',
      description,
      points: 0,
      follow_up_status: 'watch',
      behavior_date: getBangkokDate(),
      recorded_by: params.recordedBy,
      metadata: {
        source: 'online_exam_proctor',
        session_id: params.sessionId,
        pin_code: params.pinCode,
        violation_count: params.submission.violation_count || logs.length,
        logs: logs.slice(0, 10),
      },
    })
    .select('id')
    .single();

  if (error || !inserted) {
    return { ok: false, error: error?.message || 'ไม่สามารถบันทึกลงสมุดพฤติกรรมได้' };
  }

  const recordId = String((inserted as { id: string }).id);
  const prevProctor = extractSubmissionProctorState(params.submission);
  const nextProctor: SubmissionProctorState = {
    ...prevProctor,
    syncedBehaviorRecordId: recordId,
    logs: (params.submission.proctor_logs || prevProctor.logs).map((l) => ({
      ...l,
      syncedBehaviorRecordId: recordId,
    })),
  };
  const updatedAnswers = withProctorMetadata(params.submission.answers, nextProctor);

  await supabase
    .from('online_exam_submissions')
    .update({ answers: updatedAnswers })
    .eq('workspace_id', params.workspaceId)
    .eq('id', params.submission.id);

  try {
    await supabase
      .from('online_exam_proctor_logs')
      .update({ synced_behavior_record_id: recordId })
      .eq('workspace_id', params.workspaceId)
      .eq('submission_id', params.submission.id);
  } catch {
    // Ignore prior to migration 0107
  }

  return { ok: true, recordId };
}
