import type { AnswerSheetConfig, ExamBankTemplate } from '../types/omr';
import type { AppSessionContext } from '../types/core';
import { isSupabaseReady, supabase } from './supabaseClient';

const STORAGE_KEY = 'classcare_omr_exam_bank';
const STORAGE_DRAFT_KEY = 'classcare_omr_active_draft';
const DISMISSED_STORAGE_KEY = 'classcare_omr_dismissed_ids';

let omrExtendedColumnsSupported: boolean | null = null;

async function supportsOmrExtendedColumns(): Promise<boolean> {
  if (omrExtendedColumnsSupported !== null) return omrExtendedColumnsSupported;
  if (!isSupabaseReady || !supabase) return false;
  try {
    const { error } = await supabase
      .from('omr_exam_templates')
      .select('assessment_id, scaled_max_score')
      .limit(1);
    omrExtendedColumnsSupported = !error;
    return omrExtendedColumnsSupported;
  } catch {
    omrExtendedColumnsSupported = false;
    return false;
  }
}

let omrPaperDetailsColumnSupported: boolean | null = null;

async function supportsOmrPaperDetailsColumn(): Promise<boolean> {
  if (omrPaperDetailsColumnSupported !== null) return omrPaperDetailsColumnSupported;
  if (!isSupabaseReady || !supabase) return false;
  try {
    const { error } = await supabase
      .from('omr_exam_templates')
      .select('paper_details')
      .limit(1);
    omrPaperDetailsColumnSupported = !error;
    return omrPaperDetailsColumnSupported;
  } catch {
    omrPaperDetailsColumnSupported = false;
    return false;
  }
}

export function getOmrActiveDraftStorageKey(workspaceId?: string): string {
  return workspaceId ? `${STORAGE_DRAFT_KEY}:${workspaceId}` : STORAGE_DRAFT_KEY;
}

function getScopedBankKey(workspaceId?: string): string {
  return workspaceId ? `${STORAGE_KEY}:${workspaceId}` : STORAGE_KEY;
}

function getScopedDismissedKey(workspaceId?: string): string {
  return workspaceId ? `${DISMISSED_STORAGE_KEY}:${workspaceId}` : DISMISSED_STORAGE_KEY;
}

export function getDismissedExamIds(workspaceId?: string): string[] {
  try {
    const scopedKey = getScopedDismissedKey(workspaceId);
    let raw = localStorage.getItem(scopedKey);
    if (raw === null && workspaceId) {
      raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveDismissedExamIds(ids: string[], workspaceId?: string): string[] {
  const unique = Array.from(new Set(ids)).slice(0, 100);
  try {
    localStorage.setItem(getScopedDismissedKey(workspaceId), JSON.stringify(unique));
  } catch {
    // ignore storage quota error
  }
  return unique;
}

function markExamDismissed(id: string, workspaceId?: string): string[] {
  return saveDismissedExamIds([...getDismissedExamIds(workspaceId), id], workspaceId);
}

function unmarkExamDismissed(id: string, workspaceId?: string): string[] {
  return saveDismissedExamIds(
    getDismissedExamIds(workspaceId).filter((entry) => entry !== id),
    workspaceId,
  );
}

const DEFAULT_TEMPLATES: ExamBankTemplate[] = [
  {
    id: 'bank_standard_midterm',
    title: 'แบบทดสอบวัดผลกลางภาคเรียน (30 ข้อ 4 ตัวเลือก)',
    subjectName: 'วิทยาศาสตร์และเทคโนโลยี',
    schoolName: 'โรงเรียน ClassCare 360',
    teacherId: 'teacher_master_demo',
    teacherName: 'ครูประจำวิชาวิทยาศาสตร์',
    isSharedToSchool: true,
    academicYear: '2568',
    term: '1',
    isUniversalRoom: true,
    totalQuestions: 30,
    choicesCount: 4,
    choiceLabelType: 'THAI',
    layout: 'single_full',
    studentIdFormat: 'roll_number',
    totalScore: 30,
    themeColor: 'slate',
    examSet: '01',
    examSets: {
      '01': {
        1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'A',
        6: 'B', 7: 'C', 8: 'D', 9: 'A', 10: 'B',
        11: 'C', 12: 'D', 13: 'A', 14: 'B', 15: 'C',
        16: 'D', 17: 'A', 18: 'B', 19: 'C', 20: 'D',
        21: 'A', 22: 'B', 23: 'C', 24: 'D', 25: 'A',
        26: 'B', 27: 'C', 28: 'D', 29: 'A', 30: 'B',
      },
      '02': {
        1: 'D', 2: 'C', 3: 'B', 4: 'A', 5: 'D',
        6: 'C', 7: 'B', 8: 'A', 9: 'D', 10: 'C',
        11: 'B', 12: 'A', 13: 'D', 14: 'C', 15: 'B',
        16: 'A', 17: 'D', 18: 'C', 19: 'B', 20: 'A',
        21: 'D', 22: 'C', 23: 'B', 24: 'A', 25: 'D',
        26: 'C', 27: 'B', 28: 'A', 29: 'D', 30: 'C',
      },
    },
    answerKeys: {
      1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'A',
      6: 'B', 7: 'C', 8: 'D', 9: 'A', 10: 'B',
      11: 'C', 12: 'D', 13: 'A', 14: 'B', 15: 'C',
      16: 'D', 17: 'A', 18: 'B', 19: 'C', 20: 'D',
      21: 'A', 22: 'B', 23: 'C', 24: 'D', 25: 'A',
      26: 'B', 27: 'C', 28: 'D', 29: 'A', 30: 'B',
    },
    pointsPerQuestion: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 1])),
    savedAt: new Date().toISOString(),
  },
  {
    id: 'bank_standard_quiz_20',
    title: 'แบบทดสอบย่อยประจำหน่วย (20 ข้อ ประหยัดกระดาษ 2-in-1)',
    subjectName: 'คณิตศาสตร์พื้นฐาน',
    schoolName: 'โรงเรียน ClassCare 360',
    teacherId: 'teacher_master_demo',
    teacherName: 'ครูประจำวิชาคณิตศาสตร์',
    isSharedToSchool: true,
    academicYear: '2568',
    term: '1',
    isUniversalRoom: true,
    totalQuestions: 20,
    choicesCount: 4,
    choiceLabelType: 'THAI',
    layout: 'eco_half',
    studentIdFormat: 'roll_number',
    totalScore: 20,
    themeColor: 'navy',
    examSet: '01',
    examSets: {
      '01': {
        1: 'B', 2: 'A', 3: 'C', 4: 'D', 5: 'B',
        6: 'A', 7: 'C', 8: 'D', 9: 'B', 10: 'A',
        11: 'C', 12: 'D', 13: 'B', 14: 'A', 15: 'C',
        16: 'D', 17: 'B', 18: 'A', 19: 'C', 20: 'D',
      },
    },
    answerKeys: {
      1: 'B', 2: 'A', 3: 'C', 4: 'D', 5: 'B',
      6: 'A', 7: 'C', 8: 'D', 9: 'B', 10: 'A',
      11: 'C', 12: 'D', 13: 'B', 14: 'A', 15: 'C',
      16: 'D', 17: 'B', 18: 'A', 19: 'C', 20: 'D',
    },
    pointsPerQuestion: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, 1])),
    savedAt: new Date().toISOString(),
  },
];

/**
 * Synchronously get cached templates from LocalStorage for instant rendering.
 */
export function getExamBankTemplates(workspaceId?: string): ExamBankTemplate[] {
  const dismissed = new Set(getDismissedExamIds(workspaceId));
  const scopedKey = getScopedBankKey(workspaceId);
  try {
    const raw = localStorage.getItem(scopedKey);
    if (raw === null && workspaceId) {
      const legacyRaw = localStorage.getItem(STORAGE_KEY);
      if (legacyRaw) {
        const legacyParsed = JSON.parse(legacyRaw);
        if (Array.isArray(legacyParsed)) {
          const scopedSeed = legacyParsed.filter(
            (t: ExamBankTemplate) =>
              t && !dismissed.has(t.id) && (!t.workspaceId || t.workspaceId === workspaceId),
          );
          localStorage.setItem(scopedKey, JSON.stringify(scopedSeed));
          return scopedSeed;
        }
      }
    }
    if (raw === null) {
      const seeded = DEFAULT_TEMPLATES.filter((t) => !dismissed.has(t.id));
      localStorage.setItem(scopedKey, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((t: ExamBankTemplate) => t && !dismissed.has(t.id));
    }
    return DEFAULT_TEMPLATES.filter((t) => !dismissed.has(t.id));
  } catch (e) {
    console.warn('[ExamBank] Failed to read from localStorage:', e);
    return DEFAULT_TEMPLATES.filter((t) => !dismissed.has(t.id));
  }
}

interface DbExamTemplateRow {
  id: string;
  title: string;
  subject_name?: string | null;
  paper_details?: ExamBankTemplate['paperDetails'] | null;
  subject_code?: string | null;
  subject_source?: ExamBankTemplate['subjectSource'] | null;
  score_category?: ExamBankTemplate['scoreCategory'] | null;
  scaled_max_score?: number | null;
  assessment_id?: string | null;
  classroom_id?: string | null;
  school_name?: string | null;
  teacher_id?: string | null;
  teacher_name?: string | null;
  workspace_id?: string | null;
  is_shared_to_school?: boolean | null;
  academic_year?: string | null;
  term?: string | null;
  room_name?: string | null;
  is_universal_room?: boolean | null;
  total_questions?: number | null;
  choices_count?: number | null;
  choice_label_type?: ExamBankTemplate['choiceLabelType'] | null;
  layout?: ExamBankTemplate['layout'] | null;
  student_id_format?: ExamBankTemplate['studentIdFormat'] | null;
  total_score?: number | null;
  theme_color?: ExamBankTemplate['themeColor'] | null;
  exam_set?: string | null;
  exam_sets?: Record<string, Record<number, string>> | null;
  answer_keys?: Record<number, string> | null;
  points_per_question?: Record<number, number> | null;
  bonus_questions?: Record<number, boolean> | null;
  multi_answer_keys?: Record<number, string[]> | null;
  questions?: ExamBankTemplate['questions'] | null;
  short_answer_strictness?: ExamBankTemplate['shortAnswerStrictness'] | null;
  post_submit_message?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

/**
 * Merge two versions of the same ExamBankTemplate safely without letting an older
 * metadata `questions` array overwrite a newer record with a different `totalQuestions`.
 */
function mergeTemplateRecords(primary: ExamBankTemplate, secondary: ExamBankTemplate): ExamBankTemplate {
  const primaryTime = Date.parse(primary.savedAt || '') || 0;
  const secondaryTime = Date.parse(secondary.savedAt || '') || 0;
  const newer = secondaryTime > primaryTime ? secondary : primary;
  const older = newer === primary ? secondary : primary;

  const olderChoiceCount = Array.isArray(older.questions)
    ? older.questions.filter((q) => q.type === 'single_choice' || q.type === 'multiple_choice').length
    : 0;
  const olderQuestionsMatchCount =
    Array.isArray(older.questions) &&
    older.questions.length > 0 &&
    (older.totalQuestions === newer.totalQuestions ||
      olderChoiceCount === newer.totalQuestions ||
      older.questions.length === newer.totalQuestions);

  return {
    ...newer,
    paperDetails: newer.paperDetails ?? older.paperDetails,
    questions: newer.questions?.length
      ? newer.questions
      : olderQuestionsMatchCount
        ? older.questions
        : undefined,
    bonusQuestions: newer.bonusQuestions || older.bonusQuestions,
    multiAnswerKeys: newer.multiAnswerKeys || older.multiAnswerKeys,
    shortAnswerStrictness: newer.shortAnswerStrictness || older.shortAnswerStrictness,
    postSubmitMessage: newer.postSubmitMessage || older.postSubmitMessage,
    subjectCode: newer.subjectCode || older.subjectCode,
    subjectSource: newer.subjectSource || older.subjectSource,
    scoreCategory: newer.scoreCategory || older.scoreCategory,
    scaledMaxScore: newer.scaledMaxScore !== undefined ? newer.scaledMaxScore : older.scaledMaxScore,
    assessmentId: newer.assessmentId !== undefined ? newer.assessmentId : older.assessmentId,
    classroomId: newer.classroomId !== undefined ? newer.classroomId : older.classroomId,
    roomName: newer.roomName !== undefined ? newer.roomName : older.roomName,
  };
}

/**
 * Transform DB row from omr_exam_templates into frontend ExamBankTemplate.
 */
function mapDbRowToTemplate(row: DbExamTemplateRow): ExamBankTemplate {
  return {
    id: row.id,
    title: row.title,
    paperDetails: row.paper_details ?? undefined,
    subjectName: row.subject_name || 'วิชาทั่วไป',
    subjectCode: row.subject_code || undefined,
    subjectSource: row.subject_source || undefined,
    scoreCategory: row.score_category || undefined,
    scaledMaxScore:
      row.scaled_max_score !== null && row.scaled_max_score !== undefined
        ? Number(row.scaled_max_score)
        : undefined,
    assessmentId: row.assessment_id !== undefined ? row.assessment_id : undefined,
    classroomId: row.classroom_id !== undefined ? row.classroom_id : undefined,
    schoolName: row.school_name || undefined,
    teacherId: row.teacher_id || undefined,
    teacherName: row.teacher_name || undefined,
    workspaceId: row.workspace_id || undefined,
    isSharedToSchool: row.is_shared_to_school ?? true,
    academicYear: row.academic_year || '2568',
    term: row.term || '1',
    roomName: row.room_name || undefined,
    isUniversalRoom: row.is_universal_room !== false,
    totalQuestions: row.total_questions || 20,
    choicesCount: (row.choices_count as 3 | 4 | 5) || 4,
    choiceLabelType: row.choice_label_type || 'THAI',
    layout: row.layout || 'eco_half',
    studentIdFormat: row.student_id_format || 'roll_number',
    totalScore: Number(row.total_score || row.total_questions || 20),
    themeColor: row.theme_color || 'slate',
    examSet: row.exam_set || '01',
    examSets: row.exam_sets || {},
    answerKeys: row.answer_keys || {},
    pointsPerQuestion: row.points_per_question || {},
    bonusQuestions: row.bonus_questions || undefined,
    multiAnswerKeys: row.multi_answer_keys || undefined,
    questions: Array.isArray(row.questions) && row.questions.length > 0 ? row.questions : undefined,
    shortAnswerStrictness: row.short_answer_strictness || undefined,
    postSubmitMessage: row.post_submit_message || undefined,
    savedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

/**
 * Fetch all exam templates from Supabase Cloud.
 * Syncs and merges with LocalStorage so both PC and Mobile have identical lists.
 */
export async function fetchCloudExamTemplates(
  workspaceId?: string,
  profileId?: string
): Promise<ExamBankTemplate[]> {
  const localTemplates = getExamBankTemplates(workspaceId);
  if (!isSupabaseReady || !supabase) {
    return localTemplates;
  }

  const cloudTemplates: ExamBankTemplate[] = [];
  let dismissedIds = getDismissedExamIds(workspaceId);

  // Strategy 1: Dedicated omr_exam_templates table (filtered to teacher's own exams or shared exams)
  if (workspaceId) {
    try {
      let query = supabase
        .from('omr_exam_templates')
        .select('*')
        .eq('workspace_id', workspaceId);

      if (profileId) {
        query = query.or(`teacher_id.eq.${profileId},is_shared_to_school.eq.true`);
      }

      const { data, error } = await query.order('updated_at', { ascending: false });

      if (!error && Array.isArray(data) && data.length > 0) {
        omrExtendedColumnsSupported =
          'assessment_id' in data[0] && 'scaled_max_score' in data[0];
        omrPaperDetailsColumnSupported = 'paper_details' in data[0];
        data.forEach((r) => cloudTemplates.push(mapDbRowToTemplate(r)));
      }
    } catch {
      // Table might not exist yet on remote instance; continue to fallback
    }
  }

  // Strategy 2: Profile metadata fallback (available immediately on any Supabase schema)
  if (profileId) {
    try {
      const { data: prof } = await supabase
        .from('profiles')
        .select('metadata')
        .eq('id', profileId)
        .maybeSingle();

      const meta = (prof?.metadata as Record<string, unknown>) || {};
      if (Array.isArray(meta.omr_dismissed_ids)) {
        const cloudDismissed = meta.omr_dismissed_ids.filter((id): id is string => typeof id === 'string');
        dismissedIds = saveDismissedExamIds([...dismissedIds, ...cloudDismissed], workspaceId);
      }
      if (Array.isArray(meta.omr_exam_bank) && meta.omr_exam_bank.length > 0) {
        (meta.omr_exam_bank as ExamBankTemplate[]).forEach((item: ExamBankTemplate) => {
          const existingIdx = cloudTemplates.findIndex((c) => c.id === item.id);
          if (existingIdx < 0) {
            cloudTemplates.push(item);
          } else {
            // Preserve rich authored fields safely without stale count mismatch
            cloudTemplates[existingIdx] = mergeTemplateRecords(cloudTemplates[existingIdx], item);
          }
        });
      }
    } catch {
      // ignore
    }
  }

  const dismissedSet = new Set(dismissedIds);

  // Merge cloud templates with local templates (cloud takes precedence, preserving rich authored fields)
  const templateMap = new Map<string, ExamBankTemplate>();
  DEFAULT_TEMPLATES.forEach((t) => {
    if (!dismissedSet.has(t.id)) {
      templateMap.set(t.id, t);
    }
  });
  localTemplates.forEach((t) => {
    if (!dismissedSet.has(t.id)) {
      templateMap.set(t.id, t);
    }
  });
  cloudTemplates.forEach((t) => {
    if (dismissedSet.has(t.id)) return;
    const prev = templateMap.get(t.id);
    templateMap.set(t.id, prev ? mergeTemplateRecords(t, prev) : t);
  });

  const merged = Array.from(templateMap.values()).sort(
    (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
  );

  // Update local cache
  try {
    localStorage.setItem(getScopedBankKey(workspaceId), JSON.stringify(merged));
  } catch {
    // ignore quota error
  }

  return merged;
}

/**
 * Save an exam template to both LocalStorage AND Supabase Cloud.
 */
export async function saveCloudExamTemplate(
  config: AnswerSheetConfig,
  overrides?: Partial<ExamBankTemplate>,
  session?: AppSessionContext | null
): Promise<ExamBankTemplate> {
  const effectiveWorkspaceId = overrides?.workspaceId || session?.workspace?.id || undefined;
  const currentTemplates = getExamBankTemplates(effectiveWorkspaceId);
  const templateId = overrides?.id || config.id || `bank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const nextDismissedIds = unmarkExamDismissed(templateId, effectiveWorkspaceId);

  const examSets = { ...(config.examSets || {}) };
  const currentSet = config.examSet || '01';
  examSets[currentSet] = { ...config.answerKeys };

  const effectiveTeacherId = overrides?.teacherId || session?.profile?.id || config.teacherId || undefined;
  const effectiveTeacherName = overrides?.teacherName || session?.profile?.displayName || config.teacherName || 'ครูผู้สอน';

  const newTemplate: ExamBankTemplate = {
    id: templateId,
    title: overrides?.title || config.title || 'ชุดข้อสอบบันทึกใหม่',
    paperDetails: overrides?.paperDetails ?? config.paperDetails,
    subjectName: overrides?.subjectName || config.subjectName || 'วิชาทั่วไป',
    subjectCode: overrides?.subjectCode ?? config.subjectCode,
    subjectSource: overrides?.subjectSource ?? config.subjectSource,
    scoreCategory: overrides?.scoreCategory ?? config.scoreCategory,
    scaledMaxScore: overrides?.scaledMaxScore !== undefined ? overrides.scaledMaxScore : config.scaledMaxScore,
    assessmentId: overrides?.assessmentId !== undefined ? overrides.assessmentId : config.assessmentId,
    classroomId: overrides?.classroomId !== undefined ? overrides.classroomId : config.classroomId,
    schoolName: overrides?.schoolName || config.schoolName || session?.workspace?.name,
    teacherId: effectiveTeacherId,
    teacherName: effectiveTeacherName,
    workspaceId: effectiveWorkspaceId,
    isSharedToSchool: overrides?.isSharedToSchool ?? true,
    academicYear: overrides?.academicYear || config.academicYear || '2568',
    term: overrides?.term || config.term || '1',
    roomName: overrides?.roomName !== undefined ? overrides.roomName : config.roomName,
    isUniversalRoom: config.isUniversalRoom !== false,
    totalQuestions: config.totalQuestions,
    choicesCount: config.choicesCount,
    choiceLabelType: config.choiceLabelType,
    layout: config.layout,
    studentIdFormat: config.studentIdFormat,
    totalScore: config.totalScore,
    themeColor: config.themeColor || 'slate',
    examSet: currentSet,
    examSets,
    answerKeys: { ...config.answerKeys },
    pointsPerQuestion: { ...config.pointsPerQuestion },
    questions: config.questions ? [...config.questions] : undefined,
    bonusQuestions: config.bonusQuestions ? { ...config.bonusQuestions } : undefined,
    multiAnswerKeys: config.multiAnswerKeys ? { ...config.multiAnswerKeys } : undefined,
    shortAnswerStrictness: config.shortAnswerStrictness,
    postSubmitMessage: config.postSubmitMessage,
    savedAt: new Date().toISOString(),
  };

  // 1. Immediate local save for responsiveness
  const existingIdx = currentTemplates.findIndex((t) => t.id === templateId);
  let updatedList: ExamBankTemplate[];
  if (existingIdx >= 0) {
    updatedList = [...currentTemplates];
    updatedList[existingIdx] = newTemplate;
  } else {
    updatedList = [newTemplate, ...currentTemplates];
  }
  try {
    localStorage.setItem(getScopedBankKey(effectiveWorkspaceId), JSON.stringify(updatedList));
  } catch (e) {
    console.warn('[ExamBank] Failed to persist template to localStorage:', e);
  }

  // 2. Cloud Persistence (Supabase)
  if (isSupabaseReady && supabase) {
    // 2.1 Insert/Upsert into omr_exam_templates table
    if (effectiveWorkspaceId) {
      try {
        const legacyPayload = {
          id: templateId,
          workspace_id: effectiveWorkspaceId,
          teacher_id: effectiveTeacherId || null,
          classroom_id: newTemplate.classroomId || null,
          title: newTemplate.title,
          subject_name: newTemplate.subjectName,
          academic_year: newTemplate.academicYear,
          term: newTemplate.term,
          room_name: newTemplate.roomName || null,
          school_name: newTemplate.schoolName || null,
          is_universal_room: newTemplate.isUniversalRoom,
          total_questions: newTemplate.totalQuestions,
          choices_count: newTemplate.choicesCount,
          choice_label_type: newTemplate.choiceLabelType,
          layout: newTemplate.layout,
          student_id_format: newTemplate.studentIdFormat,
          total_score: newTemplate.totalScore,
          theme_color: newTemplate.themeColor,
          exam_set: newTemplate.examSet,
          exam_sets: newTemplate.examSets,
          answer_keys: newTemplate.answerKeys,
          points_per_question: newTemplate.pointsPerQuestion,
          is_shared_to_school: newTemplate.isSharedToSchool,
          updated_at: new Date().toISOString(),
        };

        const fullPayload = {
          ...legacyPayload,
          subject_code: newTemplate.subjectCode || null,
          subject_source: newTemplate.subjectSource || null,
          score_category: newTemplate.scoreCategory || null,
          scaled_max_score:
            newTemplate.scaledMaxScore !== undefined && newTemplate.scaledMaxScore !== null
              ? newTemplate.scaledMaxScore
              : null,
          assessment_id:
            newTemplate.assessmentId && /^[0-9a-f]{8}-/i.test(newTemplate.assessmentId)
              ? newTemplate.assessmentId
              : null,
          bonus_questions: newTemplate.bonusQuestions || {},
          multi_answer_keys: newTemplate.multiAnswerKeys || {},
          questions: newTemplate.questions || [],
          short_answer_strictness: newTemplate.shortAnswerStrictness || 'normal',
          post_submit_message: newTemplate.postSubmitMessage || null,
        };

        const [canWriteExtended, canWritePaperDetails] = await Promise.all([
          supportsOmrExtendedColumns(),
          supportsOmrPaperDetailsColumn(),
        ]);
        const payload = canWriteExtended ? fullPayload : legacyPayload;
        const paperDetails = newTemplate.paperDetails;
        const payloadWithPaperDetails =
          canWritePaperDetails && paperDetails !== undefined
            ? { ...payload, paper_details: paperDetails }
            : payload;
        let upsertRes = await supabase.from('omr_exam_templates').upsert(payloadWithPaperDetails);
        if (
          canWritePaperDetails &&
          paperDetails !== undefined &&
          upsertRes.error?.message.includes('paper_details') &&
          (upsertRes.error.code === 'PGRST204' || upsertRes.error.code === '42703')
        ) {
          omrPaperDetailsColumnSupported = false;
          upsertRes = await supabase.from('omr_exam_templates').upsert(payload);
        }
        if (upsertRes.error && canWriteExtended) {
          // Graceful Expand-and-Contract fallback if schema cache isn't updated yet
          omrExtendedColumnsSupported = false;
          await supabase.from('omr_exam_templates').upsert(legacyPayload);
        }
      } catch {
        // Table might not be pushed yet
      }
    }

    // 2.2 Profile metadata backup sync
    if (effectiveTeacherId) {
      try {
        const { data: prof } = await supabase
          .from('profiles')
          .select('metadata')
          .eq('id', effectiveTeacherId)
          .maybeSingle();

        const currentMeta = (prof?.metadata as Record<string, unknown>) || {};
        const metaBank: ExamBankTemplate[] = Array.isArray(currentMeta.omr_exam_bank)
          ? [...currentMeta.omr_exam_bank]
          : [];

        const metaIdx = metaBank.findIndex((m) => m.id === templateId);
        if (metaIdx >= 0) metaBank[metaIdx] = newTemplate;
        else metaBank.unshift(newTemplate);

        await supabase
          .from('profiles')
          .update({
            metadata: {
              ...currentMeta,
              omr_exam_bank: metaBank.slice(0, 50),
              omr_dismissed_ids: nextDismissedIds,
              omr_active_draft: {
                ...config,
                id: templateId,
                title: newTemplate.title,
                paperDetails: newTemplate.paperDetails,
                subjectName: newTemplate.subjectName,
                subjectCode: newTemplate.subjectCode,
                subjectSource: newTemplate.subjectSource,
                scoreCategory: newTemplate.scoreCategory,
                scaledMaxScore: newTemplate.scaledMaxScore,
                assessmentId: newTemplate.assessmentId,
                classroomId: newTemplate.classroomId,
                answerKeys: newTemplate.answerKeys,
                examSets: newTemplate.examSets,
              },
            },
          })
          .eq('id', effectiveTeacherId);
      } catch {
        // ignore
      }
    }
  }

  return newTemplate;
}

/**
 * Backward compatible synchronous save function.
 */
export function saveExamBankTemplate(
  config: AnswerSheetConfig,
  overrides?: Partial<ExamBankTemplate>,
  session?: AppSessionContext | null
): ExamBankTemplate {
  // Trigger cloud sync in background
  saveCloudExamTemplate(config, overrides, session).catch((err) =>
    console.warn('[ExamBank] Cloud sync warning:', err)
  );

  // Return synchronous result immediately for UI responsiveness
  const effectiveWorkspaceId = overrides?.workspaceId || session?.workspace?.id || undefined;
  const currentTemplates = getExamBankTemplates(effectiveWorkspaceId);
  const templateId = overrides?.id || `bank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const examSets = { ...(config.examSets || {}) };
  const currentSet = config.examSet || '01';
  examSets[currentSet] = { ...config.answerKeys };

  const newTemplate: ExamBankTemplate = {
    id: templateId,
    title: overrides?.title || config.title || 'ชุดข้อสอบบันทึกใหม่',
    paperDetails: overrides?.paperDetails ?? config.paperDetails,
    subjectName: overrides?.subjectName || config.subjectName || 'วิชาทั่วไป',
    subjectCode: overrides?.subjectCode ?? config.subjectCode,
    subjectSource: overrides?.subjectSource ?? config.subjectSource,
    scoreCategory: overrides?.scoreCategory ?? config.scoreCategory,
    scaledMaxScore: overrides?.scaledMaxScore !== undefined ? overrides.scaledMaxScore : config.scaledMaxScore,
    assessmentId: overrides?.assessmentId !== undefined ? overrides.assessmentId : config.assessmentId,
    classroomId: overrides?.classroomId !== undefined ? overrides.classroomId : config.classroomId,
    schoolName: overrides?.schoolName || config.schoolName,
    teacherId: overrides?.teacherId || config.teacherId,
    teacherName: overrides?.teacherName || config.teacherName || 'ครูผู้สอน',
    workspaceId: effectiveWorkspaceId,
    isSharedToSchool: overrides?.isSharedToSchool ?? true,
    academicYear: overrides?.academicYear || config.academicYear || '2568',
    term: overrides?.term || config.term || '1',
    roomName: overrides?.roomName !== undefined ? overrides.roomName : config.roomName,
    isUniversalRoom: config.isUniversalRoom !== false,
    totalQuestions: config.totalQuestions,
    choicesCount: config.choicesCount,
    choiceLabelType: config.choiceLabelType,
    layout: config.layout,
    studentIdFormat: config.studentIdFormat,
    totalScore: config.totalScore,
    themeColor: config.themeColor || 'slate',
    examSet: currentSet,
    examSets,
    answerKeys: { ...config.answerKeys },
    pointsPerQuestion: { ...config.pointsPerQuestion },
    questions: config.questions ? [...config.questions] : undefined,
    bonusQuestions: config.bonusQuestions ? { ...config.bonusQuestions } : undefined,
    multiAnswerKeys: config.multiAnswerKeys ? { ...config.multiAnswerKeys } : undefined,
    shortAnswerStrictness: config.shortAnswerStrictness,
    postSubmitMessage: config.postSubmitMessage,
    savedAt: new Date().toISOString(),
  };

  const existingIdx = currentTemplates.findIndex((t) => t.id === templateId);
  let updatedList: ExamBankTemplate[];
  if (existingIdx >= 0) {
    updatedList = [...currentTemplates];
    updatedList[existingIdx] = newTemplate;
  } else {
    updatedList = [newTemplate, ...currentTemplates];
  }
  try {
    localStorage.setItem(getScopedBankKey(effectiveWorkspaceId), JSON.stringify(updatedList));
  } catch (e) {
    console.error('[ExamBank] Failed to persist template:', e);
  }
  return newTemplate;
}

/**
 * Synchronously update an already-banked active exam in LocalStorage when edited.
 */
export function syncActiveExamIntoBankLocal(
  config: AnswerSheetConfig,
  session?: AppSessionContext | null
): ExamBankTemplate[] {
  const effectiveWorkspaceId = session?.workspace?.id || undefined;
  const currentTemplates = getExamBankTemplates(effectiveWorkspaceId);
  const existingIdx = currentTemplates.findIndex((t) => t.id === config.id);
  if (existingIdx < 0) return currentTemplates;

  const existing = currentTemplates[existingIdx];
  const examSets = { ...(config.examSets || existing.examSets || {}) };
  const currentSet = config.examSet || existing.examSet || '01';
  examSets[currentSet] = { ...config.answerKeys };

  const updatedTemplate: ExamBankTemplate = {
    ...existing,
    title: config.title || existing.title,
    paperDetails: config.paperDetails ?? existing.paperDetails,
    subjectName: config.subjectName || existing.subjectName,
    subjectCode: config.subjectCode !== undefined ? config.subjectCode : existing.subjectCode,
    subjectSource: config.subjectSource !== undefined ? config.subjectSource : existing.subjectSource,
    scoreCategory: config.scoreCategory !== undefined ? config.scoreCategory : existing.scoreCategory,
    scaledMaxScore: config.scaledMaxScore !== undefined ? config.scaledMaxScore : existing.scaledMaxScore,
    assessmentId: config.assessmentId !== undefined ? config.assessmentId : existing.assessmentId,
    classroomId: config.classroomId !== undefined ? config.classroomId : existing.classroomId,
    schoolName: config.schoolName || existing.schoolName || session?.workspace?.name,
    teacherId: config.teacherId || existing.teacherId || session?.profile?.id,
    teacherName: config.teacherName || existing.teacherName || session?.profile?.displayName,
    workspaceId: existing.workspaceId || effectiveWorkspaceId,
    academicYear: config.academicYear || existing.academicYear || '2568',
    term: config.term || existing.term || '1',
    roomName: config.roomName ?? existing.roomName,
    isUniversalRoom: config.isUniversalRoom !== false,
    totalQuestions: config.totalQuestions,
    choicesCount: config.choicesCount,
    choiceLabelType: config.choiceLabelType,
    layout: config.layout,
    studentIdFormat: config.studentIdFormat,
    totalScore: config.totalScore,
    themeColor: config.themeColor || existing.themeColor || 'slate',
    examSet: currentSet,
    examSets,
    answerKeys: { ...config.answerKeys },
    pointsPerQuestion: { ...config.pointsPerQuestion },
    questions: config.questions ? [...config.questions] : undefined,
    bonusQuestions: config.bonusQuestions ? { ...config.bonusQuestions } : undefined,
    multiAnswerKeys: config.multiAnswerKeys ? { ...config.multiAnswerKeys } : undefined,
    shortAnswerStrictness: config.shortAnswerStrictness,
    postSubmitMessage: config.postSubmitMessage,
    savedAt: new Date().toISOString(),
  };

  const nextList = [...currentTemplates];
  nextList[existingIdx] = updatedTemplate;
  try {
    localStorage.setItem(getScopedBankKey(effectiveWorkspaceId), JSON.stringify(nextList));
  } catch (e) {
    console.warn('[ExamBank] Failed to auto-sync exam to localStorage:', e);
  }
  return nextList;
}

/**
 * Delete a template from LocalStorage AND Supabase Cloud permanently.
 */
export async function deleteCloudExamTemplate(
  id: string,
  session?: AppSessionContext | null
): Promise<ExamBankTemplate[]> {
  const effectiveWorkspaceId = session?.workspace?.id || undefined;
  const nextDismissedIds = markExamDismissed(id, effectiveWorkspaceId);
  const current = getExamBankTemplates(effectiveWorkspaceId);
  const filtered = current.filter((t) => t.id !== id);
  try {
    localStorage.setItem(getScopedBankKey(effectiveWorkspaceId), JSON.stringify(filtered));
  } catch (e) {
    console.error('[ExamBank] Failed to save after delete:', e);
  }

  if (isSupabaseReady && supabase) {
    // Delete from table (with workspace scope guard)
    try {
      let query = supabase.from('omr_exam_templates').delete().eq('id', id);
      if (effectiveWorkspaceId) {
        query = query.eq('workspace_id', effectiveWorkspaceId);
      }
      await query;
    } catch {
      // ignore
    }

    // Delete from profile metadata and store dismissed IDs
    const profileId = session?.profile?.id;
    if (profileId) {
      try {
        const { data: prof } = await supabase
          .from('profiles')
          .select('metadata')
          .eq('id', profileId)
          .maybeSingle();

        const currentMeta = (prof?.metadata as Record<string, unknown>) || {};
        const nextMetaBank = Array.isArray(currentMeta.omr_exam_bank)
          ? currentMeta.omr_exam_bank.filter((m: ExamBankTemplate) => m.id !== id)
          : [];

        await supabase
          .from('profiles')
          .update({
            metadata: {
              ...currentMeta,
              omr_exam_bank: nextMetaBank,
              omr_dismissed_ids: nextDismissedIds,
            },
          })
          .eq('id', profileId);
      } catch {
        // ignore
      }
    }
  }

  return filtered;
}

export function deleteExamBankTemplate(
  id: string,
  session?: AppSessionContext | null
): ExamBankTemplate[] {
  const effectiveWorkspaceId = session?.workspace?.id || undefined;
  deleteCloudExamTemplate(id, session).catch(() => {});
  const current = getExamBankTemplates(effectiveWorkspaceId);
  const filtered = current.filter((t) => t.id !== id);
  try {
    localStorage.setItem(getScopedBankKey(effectiveWorkspaceId), JSON.stringify(filtered));
  } catch (e) {
    console.error('[ExamBank] Failed to save after delete:', e);
  }
  return filtered;
}

export function toggleShareExamBankTemplate(id: string, workspaceId?: string): ExamBankTemplate[] {
  const current = getExamBankTemplates(workspaceId);
  const updated = current.map((item) => {
    if (item.id === id) {
      return { ...item, isSharedToSchool: !item.isSharedToSchool };
    }
    return item;
  });
  try {
    localStorage.setItem(getScopedBankKey(workspaceId), JSON.stringify(updated));
  } catch (e) {
    console.error('[ExamBank] Failed to update share status:', e);
  }
  return updated;
}

/**
 * Save the teacher's active OMR draft to cloud so when they switch to mobile phone,
 * the mobile phone automatically loads the exact same exam draft.
 */
export async function saveCloudActiveDraft(
  config: AnswerSheetConfig,
  session?: AppSessionContext | null
): Promise<void> {
  const effectiveWorkspaceId = session?.workspace?.id || undefined;
  // 1. Local storage
  try {
    localStorage.setItem(getOmrActiveDraftStorageKey(effectiveWorkspaceId), JSON.stringify(config));
  } catch {
    // ignore
  }

  // 2. Cloud profile metadata
  const profileId = session?.profile?.id;
  if (!profileId || !isSupabaseReady || !supabase) return;

  try {
    const { data: prof } = await supabase
      .from('profiles')
      .select('metadata')
      .eq('id', profileId)
      .maybeSingle();

    const currentMeta = (prof?.metadata as Record<string, unknown>) || {};
    await supabase
      .from('profiles')
      .update({
        metadata: {
          ...currentMeta,
          omr_active_draft: config,
          omr_active_draft_updated_at: new Date().toISOString(),
        },
      })
      .eq('id', profileId);
  } catch {
    // ignore
  }
}

/**
 * Fetch the active OMR draft from Cloud.
 */
export async function fetchCloudActiveDraft(
  session?: AppSessionContext | null
): Promise<AnswerSheetConfig | null> {
  const profileId = session?.profile?.id;
  if (!profileId || !isSupabaseReady || !supabase) return null;

  try {
    const { data: prof } = await supabase
      .from('profiles')
      .select('metadata')
      .eq('id', profileId)
      .maybeSingle();

    const meta = (prof?.metadata as Record<string, unknown>) || {};
    const draft = meta.omr_active_draft as AnswerSheetConfig | undefined;
    if (draft && draft.answerKeys) {
      return draft;
    }
  } catch {
    // ignore
  }
  return null;
}

export function exportExamBankToJson(templatesToExport?: ExamBankTemplate[]): void {
  const templates = templatesToExport || getExamBankTemplates();
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(templates, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  const dateStr = new Date().toISOString().slice(0, 10);
  downloadAnchor.setAttribute('download', `ClassCare360_ExamBank_${dateStr}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

export function importExamBankFromJson(
  jsonString: string,
  teacherId?: string,
  teacherName?: string,
  workspaceId?: string
): { success: boolean; count: number; error?: string } {
  try {
    const parsed = JSON.parse(jsonString);
    if (!Array.isArray(parsed)) {
      return { success: false, count: 0, error: 'รูปแบบไฟล์ไม่ถูกต้อง (ต้องเป็นรายการชุดข้อสอบ JSON Array)' };
    }

    const current = getExamBankTemplates(workspaceId);
    const existingIds = new Set(current.map((t) => t.id));
    let addedCount = 0;

    const merged = [...current];
    for (const item of parsed) {
      if (item && item.title && item.totalQuestions) {
        if (!item.id || existingIds.has(item.id)) {
          item.id = `bank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        }
        item.savedAt = item.savedAt || new Date().toISOString();
        if (workspaceId && !item.workspaceId) item.workspaceId = workspaceId;
        if (teacherId && !item.teacherId) {
          item.teacherId = teacherId;
          item.teacherName = teacherName || item.teacherName;
        }
        merged.unshift(item);
        existingIds.add(item.id);
        addedCount++;
      }
    }

    localStorage.setItem(getScopedBankKey(workspaceId), JSON.stringify(merged));
    return { success: true, count: addedCount };
  } catch (e: unknown) {
    return {
      success: false,
      count: 0,
      error: e instanceof Error ? e.message : 'ไม่สามารถอ่านไฟล์ JSON ได้',
    };
  }
}
