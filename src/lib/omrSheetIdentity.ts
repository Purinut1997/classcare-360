import type { AnswerSheetConfig, ScannedSheetIdentity } from '../types/omr';

function clipText(value: string | undefined | null, maxLen: number): string {
  const trimmed = (value || '').trim();
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export function buildOmrQrPayload(
  config: AnswerSheetConfig,
  options?: {
    examSet?: string;
    studentId?: string;
    rollNumber?: number | null;
  },
): string {
  const examSet = options?.examSet || config.examSet || '01';
  const isPersonalized = Boolean(options?.studentId);
  const unitText = clipText(config.paperDetails?.unit, 12);
  const roomText = clipText(config.roomName, 10);

  const payload: Record<string, unknown> = {
    app: 'CC360',
    id: config.id || 'draft',
    set: examSet,
    tq: config.totalQuestions,
  };

  if (config.blankHeader) {
    payload.blk = 1;
  } else {
    if (config.isUniversalRoom && !isPersonalized) {
      payload.uni = 1;
    } else {
      if (config.classroomId) {
        payload.cid = config.classroomId;
      } else if (roomText) {
        payload.rm = roomText;
      }
    }
    if (unitText && (!isPersonalized || !config.id || config.id === 'draft')) {
      payload.u = unitText;
    }
  }

  if (options?.studentId) {
    payload.sid = options.studentId;
    if (options.rollNumber !== null && options.rollNumber !== undefined) {
      payload.roll = options.rollNumber;
    }
  }

  return JSON.stringify(payload);
}

export interface EvaluateSheetIdentityParams {
  config: AnswerSheetConfig;
  qrParsed: Record<string, unknown> | null;
  detectedExamSet: string;
  activeClassroomId?: string | null;
  activeClassroomName?: string | null;
  allClassrooms?: Array<{ id: string; name: string }>;
  allWorkspaceStudents?: Array<{
    id: string;
    student_code: string;
    first_name: string;
    last_name: string;
    classroom_id?: string | null;
  }>;
  savedTemplates?: Array<{
    id: string;
    title: string;
    subjectName?: string;
    roomName?: string;
    classroomId?: string | null;
    paperDetails?: { unit?: string };
  }>;
  matchedStudentInActiveRoom: boolean;
}

export interface EvaluateSheetIdentityResult {
  identity: ScannedSheetIdentity;
  otherRoomStudent: {
    id: string;
    name: string;
    classroomId: string | null;
    classroomName: string;
  } | null;
}

export function evaluateScannedSheetIdentity(
  params: EvaluateSheetIdentityParams,
): EvaluateSheetIdentityResult {
  const {
    config,
    qrParsed,
    detectedExamSet,
    activeClassroomId,
    activeClassroomName,
    allClassrooms = [],
    allWorkspaceStudents = [],
    savedTemplates = [],
    matchedStudentInActiveRoom,
  } = params;

  const targetExamId = config.id || 'draft';
  const targetExamTitle = config.title || 'แบบทดสอบ';
  const targetUnit = (config.paperDetails?.unit || '').trim();
  const targetSubjectName = (config.subjectName || '').trim();
  const targetClassroomId = activeClassroomId || config.classroomId || null;
  const resolvedRoomFromList = targetClassroomId
    ? allClassrooms.find((c) => c.id === targetClassroomId)?.name
    : undefined;
  const targetClassroomName =
    activeClassroomName ||
    resolvedRoomFromList ||
    config.roomName ||
    (config.isUniversalRoom ? 'รวมทุกห้อง' : 'ยังไม่ระบุห้อง');

  const qrDetected = Boolean(
    qrParsed && (qrParsed.app === 'CC360' || qrParsed.id || qrParsed.set || qrParsed.sid),
  );
  const isBlankQr = Boolean(qrParsed?.blk === 1) || !qrDetected;
  const sheetKind: ScannedSheetIdentity['sheetKind'] = isBlankQr
    ? 'universal_blank'
    : 'exam_linked';

  const qrExamId =
    typeof qrParsed?.id === 'string' && qrParsed.id.trim() ? qrParsed.id.trim() : null;
  const qrTq =
    typeof qrParsed?.tq === 'number' && Number.isFinite(qrParsed.tq) ? qrParsed.tq : null;
  const qrCid =
    typeof qrParsed?.cid === 'string' && qrParsed.cid.trim() ? qrParsed.cid.trim() : null;
  const qrRoom =
    typeof qrParsed?.rm === 'string' && qrParsed.rm.trim() ? qrParsed.rm.trim() : null;
  const qrUnit =
    typeof qrParsed?.u === 'string' && qrParsed.u.trim() ? qrParsed.u.trim() : null;
  const qrSid =
    typeof qrParsed?.sid === 'string' && qrParsed.sid.trim() ? qrParsed.sid.trim() : null;
  const isUniversalRoomSheet = qrParsed?.uni === 1;

  const matchedTemplate = qrExamId ? savedTemplates.find((t) => t.id === qrExamId) : undefined;
  const isSameAsTargetExam = Boolean(qrExamId && qrExamId === targetExamId);

  const detectedExamTitle =
    matchedTemplate?.title || (isSameAsTargetExam ? targetExamTitle : null);
  const detectedUnit =
    qrUnit ||
    matchedTemplate?.paperDetails?.unit?.trim() ||
    (isSameAsTargetExam ? targetUnit : null) ||
    null;
  const detectedSubjectName =
    matchedTemplate?.subjectName || (isSameAsTargetExam ? targetSubjectName : null) || null;
  const detectedClassroomName =
    (qrCid ? allClassrooms.find((c) => c.id === qrCid)?.name : null) ||
    qrRoom ||
    matchedTemplate?.roomName ||
    null;

  const mismatchReasons: string[] = [];
  let examMismatch = false;
  let questionCountMismatch = false;
  let classroomMismatch = false;
  let detectedStudentClassroomId: string | null = null;
  let detectedStudentClassroomName: string | null = null;
  let detectedOtherRoomStudentName: string | null = null;
  let otherRoomStudent: EvaluateSheetIdentityResult['otherRoomStudent'] = null;

  if (sheetKind === 'exam_linked') {
    if (
      qrExamId &&
      targetExamId &&
      qrExamId !== 'draft' &&
      targetExamId !== 'draft' &&
      qrExamId !== targetExamId
    ) {
      examMismatch = true;
      mismatchReasons.push(
        `กระดาษคำตอบมาจากข้อสอบคนละชุด (${detectedExamTitle || qrExamId}${detectedUnit ? ` · ${detectedUnit}` : ''}) ไม่ตรงกับชุดที่เปิดตรวจ (${targetExamTitle})`,
      );
    }

    if (qrTq !== null && qrTq > 0 && qrTq !== config.totalQuestions) {
      questionCountMismatch = true;
      mismatchReasons.push(
        `จำนวนข้อบนกระดาษ (${qrTq} ข้อ) ไม่ตรงกับชุดที่เปิดตรวจ (${config.totalQuestions} ข้อ)`,
      );
    }

    if (!isUniversalRoomSheet && qrCid && targetClassroomId && qrCid !== targetClassroomId) {
      classroomMismatch = true;
      mismatchReasons.push(
        `กระดาษคำตอบระบุห้อง ${detectedClassroomName || qrCid} ไม่ตรงกับห้องที่เปิดตรวจ (${targetClassroomName})`,
      );
    }

    if (qrSid && !matchedStudentInActiveRoom && allWorkspaceStudents.length > 0) {
      const foundOther = allWorkspaceStudents.find((s) => s.id === qrSid);
      if (foundOther) {
        const otherRoomId = foundOther.classroom_id || qrCid || null;
        const otherRoomName =
          (otherRoomId ? allClassrooms.find((c) => c.id === otherRoomId)?.name : null) ||
          qrRoom ||
          'ห้องเรียนอื่น';
        const otherName = `${foundOther.first_name} ${foundOther.last_name}`.trim();

        if (!targetClassroomId || (otherRoomId && otherRoomId !== targetClassroomId)) {
          classroomMismatch = true;
          detectedStudentClassroomId = otherRoomId;
          detectedStudentClassroomName = otherRoomName;
          detectedOtherRoomStudentName = otherName;
          otherRoomStudent = {
            id: foundOther.id,
            name: otherName,
            classroomId: otherRoomId,
            classroomName: otherRoomName,
          };
          mismatchReasons.push(
            `นักเรียนบนกระดาษ (${otherName}) อยู่ห้อง ${otherRoomName} ไม่ใช่ห้อง ${targetClassroomName}`,
          );
        }
      }
    }
  }

  const hasIdentityMismatch = examMismatch || questionCountMismatch || classroomMismatch;

  return {
    identity: {
      sheetKind,
      qrDetected,
      detectedExamId: qrExamId,
      detectedExamTitle,
      detectedUnit,
      detectedSubjectName,
      detectedExamSet,
      detectedTotalQuestions: qrTq,
      detectedClassroomId: qrCid,
      detectedClassroomName,
      detectedStudentClassroomId,
      detectedStudentClassroomName,
      detectedOtherRoomStudentName,
      isUniversalRoomSheet,
      examMismatch,
      questionCountMismatch,
      classroomMismatch,
      hasIdentityMismatch,
      mismatchReasons,
      targetExamId,
      targetExamTitle,
      targetUnit,
      targetSubjectName,
      targetClassroomId,
      targetClassroomName,
    },
    otherRoomStudent,
  };
}
