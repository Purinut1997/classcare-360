import type { AnswerSheetConfig, ScannedExamResult, ExamQuestionItem } from '../types/omr';

/** Rounds a finite non-negative score to at most 2 decimal places using standard half-up rounding. */
export function roundScoreTo2Decimals(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 100 + 1e-9) / 100;
}

/** Scales raw earned/max points proportionally when scaledMaxScore (> 0) is configured. */
export function computeEffectiveExamScore(
  rawEarned: number,
  rawMax: number,
  scaledMaxScore?: number | null,
): { totalScore: number; maxScore: number } {
  const safeRawEarned = Number.isFinite(rawEarned) && rawEarned >= 0 ? rawEarned : 0;
  const safeRawMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 0;
  if (
    scaledMaxScore !== null &&
    scaledMaxScore !== undefined &&
    Number.isFinite(scaledMaxScore) &&
    scaledMaxScore > 0 &&
    safeRawMax > 0
  ) {
    const maxScore = roundScoreTo2Decimals(scaledMaxScore);
    const totalScore = Math.min(maxScore, roundScoreTo2Decimals((safeRawEarned / safeRawMax) * scaledMaxScore));
    return { totalScore, maxScore };
  }
  return {
    totalScore: roundScoreTo2Decimals(safeRawEarned),
    maxScore: roundScoreTo2Decimals(safeRawMax),
  };
}

/** Computes the unscaled raw earned & max score from a scanned result (rounded to <= 2 decimal places). */
export function getRawExamScoreFromResult(result: ScannedExamResult): {
  rawScore: number;
  rawMaxScore: number;
} {
  if (Array.isArray(result.answersDetail) && result.answersDetail.length > 0) {
    const rawEarned = result.answersDetail.reduce((sum, d) => sum + (d.scoreAwarded || 0), 0);
    const rawMax = result.answersDetail.reduce((sum, d) => sum + (d.maxScore || 0), 0);
    return {
      rawScore: roundScoreTo2Decimals(rawEarned),
      rawMaxScore: roundScoreTo2Decimals(rawMax),
    };
  }
  return {
    rawScore: roundScoreTo2Decimals(result.totalScore),
    rawMaxScore: roundScoreTo2Decimals(result.maxScore),
  };
}

export function getExamReadiness(config: AnswerSheetConfig) {
  const choices = 'ABCDE'.slice(0, config.choicesCount).split('');
  const missing: number[] = [];
  let rawPoints = 0;
  const invalidPoints: number[] = [];

  const hasAuthoredQuestions = Array.isArray(config.questions) && config.questions.length > 0;
  const count = hasAuthoredQuestions ? config.questions!.length : config.totalQuestions;
  const validCount = Number.isInteger(count) && count > 0 && count <= 100;

  if (hasAuthoredQuestions && validCount) {
    for (const q of config.questions!) {
      const isBonus = Boolean(config.bonusQuestions?.[q.number]);
      let keyed = isBonus;
      if (!keyed) {
        if (q.type === 'single_choice') {
          keyed = Boolean(q.correctChoice && choices.includes(q.correctChoice.toUpperCase()));
        } else if (q.type === 'multiple_choice') {
          keyed = Boolean(
            q.correctChoices &&
              q.correctChoices.length > 0 &&
              q.correctChoices.every((k) => choices.includes(k.toUpperCase())),
          );
        } else if (q.type === 'short_answer') {
          keyed = Boolean(q.acceptedTextAnswers && q.acceptedTextAnswers.length > 0);
        } else {
          keyed = true; // essay graded manually
        }
      }
      if (!keyed) missing.push(q.number);
      const value = q.points ?? config.pointsPerQuestion?.[q.number] ?? 1;
      if (!Number.isFinite(value) || value < 0) invalidPoints.push(q.number);
      else rawPoints += value;
    }
  } else if (validCount) {
    for (let n = 1; n <= count; n++) {
      const accepted = config.multiAnswerKeys?.[n];
      const keyed =
        config.bonusQuestions?.[n] ||
        (accepted?.length ? accepted.every((key) => choices.includes(key)) : choices.includes(config.answerKeys?.[n]));
      if (!keyed) missing.push(n);
      const value = config.pointsPerQuestion?.[n] ?? 1;
      if (!Number.isFinite(value) || value < 0) invalidPoints.push(n);
      else rawPoints += value;
    }
  }

  const roundedRawPoints = roundScoreTo2Decimals(rawPoints);
  const hasScaledTarget =
    config.scaledMaxScore !== null &&
    config.scaledMaxScore !== undefined &&
    Number.isFinite(config.scaledMaxScore) &&
    config.scaledMaxScore > 0;
  const effectivePoints = hasScaledTarget
    ? roundScoreTo2Decimals(Number(config.scaledMaxScore))
    : roundedRawPoints;

  const issues = [
    ...(!config.title?.trim() ? ['ยังไม่มีชื่อข้อสอบ'] : []),
    ...(!validCount ? ['จำนวนข้อต้องเป็นจำนวนเต็ม 1–100 ข้อ'] : []),
    ...(![3, 4, 5].includes(config.choicesCount) ? ['เลือกจำนวนตัวเลือก 3–5 ตัวเลือก'] : []),
    ...(missing.length ? [`ยังไม่ตั้งเฉลย ${missing.length} ข้อ`] : []),
    ...(invalidPoints.length ? [`คะแนนรายข้อไม่ถูกต้อง ${invalidPoints.length} ข้อ`] : []),
    ...(validCount && roundedRawPoints <= 0 ? ['คะแนนรวมต้องมากกว่า 0'] : []),
    ...((!Number.isFinite(config.totalScore) || Math.abs(config.totalScore - effectivePoints) > 0.02)
      ? ['คะแนนรวมไม่ตรงกับคะแนนที่ตั้งไว้']
      : []),
  ];
  return {
    ready: issues.length === 0,
    issues,
    missing,
    invalidPoints,
    keyedCount: validCount ? count - missing.length : 0,
    points: effectivePoints,
    rawPoints: roundedRawPoints,
  };
}

export function canAutoSaveOmrResult(result: ScannedExamResult, hasAssessment: boolean, ready: boolean) {
  return Number.isFinite(result.totalScore) && Number.isFinite(result.maxScore) && result.maxScore > 0 && result.totalScore >= 0 && result.totalScore <= result.maxScore && !result.isSimulation && ready && hasAssessment && Boolean(result.studentId) && !result.sheetIdentity?.hasIdentityMismatch && result.status !== 'flagged' && result.flags.length === 0 && Number.isFinite(result.confidence) && result.confidence >= .8;
}

/** Reject incomplete AI output instead of silently inventing questions or answers. */
export function parseAiExamQuestions(
  value: unknown,
  requestedCount: number,
  seed = Date.now(),
  choicesCount: 3 | 4 | 5 = 4,
): ExamQuestionItem[] {
  if (!Array.isArray(value) || value.length !== requestedCount) {
    throw new Error('AI ส่งจำนวนข้อไม่ครบ กรุณาลองใหม่ งานเดิมยังอยู่');
  }
  return value.map((raw, index) => {
    const row = raw as Record<string, unknown> | null;
    if (
      !row ||
      typeof row.prompt !== 'string' ||
      !row.prompt.trim() ||
      !Array.isArray(row.choices) ||
      row.choices.length !== choicesCount ||
      row.choices.some((choice) => typeof choice !== 'string' || !choice.trim()) ||
      !Number.isInteger(row.correctIndex) ||
      Number(row.correctIndex) < 0 ||
      Number(row.correctIndex) >= choicesCount ||
      (row.points !== undefined && (typeof row.points !== 'number' || !Number.isFinite(row.points) || row.points <= 0))
    ) {
      throw new Error(`ข้อ ${index + 1} จาก AI มีโจทย์ ตัวเลือก เฉลย หรือคะแนนไม่ครบ กรุณาลองใหม่ งานเดิมยังอยู่`);
    }
    return {
      id: `ai-${seed}-${index}`,
      number: index + 1,
      sectionIndex: 1,
      type: 'single_choice',
      prompt: row.prompt.trim(),
      choices: (row.choices as string[]).map((choice) => choice.trim()),
      correctChoice: 'ABCDE'[Number(row.correctIndex)] || 'A',
      points: row.points === undefined ? 1 : Number(row.points),
    };
  });
}
