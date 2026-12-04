export type LiveQuizScoringMode = 'speed_bonus' | 'fixed_points';
export type LiveQuizIdentityMode = 'nickname' | 'real_name';

export const LIVE_QUIZ_AVATAR_IDS = ['bear', 'cat', 'bunny', 'girl', 'shiba'] as const;
export type LiveQuizAvatarId = (typeof LIVE_QUIZ_AVATAR_IDS)[number];

/** Safe metadata key stored inside `answers` JSONB (ignored by numeric question graders). */
export const AVATAR_ANSWER_META_KEY = '__avatar';

export function isValidLiveQuizAvatar(value: unknown): value is LiveQuizAvatarId {
  return (
    typeof value === 'string' &&
    (LIVE_QUIZ_AVATAR_IDS as readonly string[]).includes(value)
  );
}

/** Resolves student's selected mascot from answer metadata or deterministic seed fallback. */
export function resolveStudentMascot(
  answers?: Record<string, string | string[]> | null,
  fallbackSeed?: string,
): LiveQuizAvatarId {
  const raw = answers?.[AVATAR_ANSWER_META_KEY];
  if (isValidLiveQuizAvatar(raw)) {
    return raw;
  }
  const seed = (fallbackSeed || '').trim();
  if (!seed) return 'shiba';
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return LIVE_QUIZ_AVATAR_IDS[(hash >>> 0) % LIVE_QUIZ_AVATAR_IDS.length];
}

/** Attaches chosen mascot metadata to an answers object without altering numeric answer keys. */
export function withAvatarMetadata(
  answers: Record<string, string | string[]>,
  avatar: LiveQuizAvatarId,
): Record<string, string | string[]> {
  return {
    ...answers,
    [AVATAR_ANSWER_META_KEY]: avatar,
  };
}

export interface LiveQuizSettings {
  secondsPerQuestion: number;
  autoRevealOnTimeout: boolean;
  scoringMode: LiveQuizScoringMode;
  streakBonusEnabled: boolean;
  identityDisplayMode: LiveQuizIdentityMode;
  allowCustomNickname: boolean;
  showLeaderboardBetweenQuestions: boolean;
  shuffleChoices: boolean;
  shuffleQuestions: boolean;
}

export interface LiveQuizPointBreakdown {
  totalEarned: number;
  basePoints: number;
  speedPoints: number;
  streakBonus: number;
}

export const LIVE_QUIZ_TIME_PRESETS = [10, 15, 20, 25, 30, 45, 60, 0] as const;

export const DEFAULT_LIVE_QUIZ_SETTINGS: LiveQuizSettings = {
  secondsPerQuestion: 25,
  autoRevealOnTimeout: false,
  scoringMode: 'speed_bonus',
  streakBonusEnabled: true,
  identityDisplayMode: 'nickname',
  allowCustomNickname: true,
  showLeaderboardBetweenQuestions: true,
  shuffleChoices: false,
  shuffleQuestions: false,
};

/** Normalizes and clamps partial/legacy live-quiz settings safely. */
export function resolveLiveQuizSettings(
  raw?: Partial<LiveQuizSettings> | null,
): LiveQuizSettings {
  const rawSeconds = raw?.secondsPerQuestion;
  const parsedSeconds =
    typeof rawSeconds === 'number' && Number.isFinite(rawSeconds)
      ? Math.round(rawSeconds)
      : DEFAULT_LIVE_QUIZ_SETTINGS.secondsPerQuestion;
  const secondsPerQuestion =
    parsedSeconds <= 0 ? 0 : Math.max(5, Math.min(300, parsedSeconds));

  const scoringMode: LiveQuizScoringMode =
    raw?.scoringMode === 'fixed_points' ? 'fixed_points' : 'speed_bonus';

  const identityDisplayMode: LiveQuizIdentityMode =
    raw?.identityDisplayMode === 'real_name' ? 'real_name' : 'nickname';

  const autoRevealOnTimeout =
    secondsPerQuestion === 0 ? false : Boolean(raw?.autoRevealOnTimeout);

  return {
    secondsPerQuestion,
    autoRevealOnTimeout,
    scoringMode,
    streakBonusEnabled:
      typeof raw?.streakBonusEnabled === 'boolean'
        ? raw.streakBonusEnabled
        : DEFAULT_LIVE_QUIZ_SETTINGS.streakBonusEnabled,
    identityDisplayMode,
    allowCustomNickname:
      typeof raw?.allowCustomNickname === 'boolean'
        ? raw.allowCustomNickname
        : DEFAULT_LIVE_QUIZ_SETTINGS.allowCustomNickname,
    showLeaderboardBetweenQuestions:
      typeof raw?.showLeaderboardBetweenQuestions === 'boolean'
        ? raw.showLeaderboardBetweenQuestions
        : DEFAULT_LIVE_QUIZ_SETTINGS.showLeaderboardBetweenQuestions,
    shuffleChoices:
      typeof raw?.shuffleChoices === 'boolean'
        ? raw.shuffleChoices
        : DEFAULT_LIVE_QUIZ_SETTINGS.shuffleChoices,
    shuffleQuestions:
      typeof raw?.shuffleQuestions === 'boolean'
        ? raw.shuffleQuestions
        : DEFAULT_LIVE_QUIZ_SETTINGS.shuffleQuestions,
  };
}

/** Calculates points earned for a single Live Quiz question based on teacher settings. */
export function calculateLiveQuizQuestionPoints(params: {
  isCorrect: boolean;
  elapsedMs: number;
  settings: LiveQuizSettings;
  nextStreak: number;
}): LiveQuizPointBreakdown {
  if (!params.isCorrect) {
    return {
      totalEarned: 0,
      basePoints: 0,
      speedPoints: 0,
      streakBonus: 0,
    };
  }

  let basePoints = 1000;
  let speedPoints = 0;

  if (params.settings.scoringMode === 'speed_bonus') {
    const windowMs = Math.max(5, params.settings.secondsPerQuestion || 25) * 1000;
    const clampedElapsed = Number.isFinite(params.elapsedMs) ? Math.max(0, params.elapsedMs) : windowMs;
    const ratio = Math.min(1, clampedElapsed / windowMs);
    basePoints = 550;
    speedPoints = Math.round((1 - ratio) * 450);
  }

  const cleanStreak = Number.isFinite(params.nextStreak) ? Math.max(0, Math.floor(params.nextStreak)) : 0;
  const streakBonus =
    params.settings.streakBonusEnabled && cleanStreak >= 2
      ? Math.min(500, (cleanStreak - 1) * 100)
      : 0;

  return {
    totalEarned: basePoints + speedPoints + streakBonus,
    basePoints,
    speedPoints,
    streakBonus,
  };
}

/**
 * Returns deterministic choice index permutation `[origIdx0, origIdx1, ...]`
 * so host projector and student devices share identical visual positions while preserving canonical keys.
 */
export function getChoiceDisplayOrder(
  seed: string,
  questionNumber: number,
  choiceCount: number,
  shuffle: boolean,
): number[] {
  const safeCount = Math.max(0, Math.floor(choiceCount));
  const order = Array.from({ length: safeCount }, (_, i) => i);
  if (!shuffle || safeCount <= 1) {
    return order;
  }

  const key = `${seed || 'classcare'}:${questionNumber}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  let state = hash >>> 0 || 1;
  const nextRand = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };

  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  return order;
}

/**
 * Returns deterministic per-student question index permutation `[origIdx0, origIdx1, ...]`
 * so each Mobile Exam student gets their own question order that stays identical on reload/resume.
 */
export function getQuestionDisplayOrder(
  pin: string,
  studentIdentityKey: string,
  questionCount: number,
  shuffle: boolean,
): number[] {
  const safeCount = Math.max(0, Math.floor(questionCount));
  const order = Array.from({ length: safeCount }, (_, i) => i);
  if (!shuffle || safeCount <= 1) {
    return order;
  }

  const key = `${pin || 'classcare'}:${studentIdentityKey || 'guest'}:questions`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  let state = hash >>> 0 || 1;
  const nextRand = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };

  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  return order;
}

/** Resolves the player display name according to Live Quiz identity settings or host override. */
export function resolveDisplayNameForLiveQuiz(
  entry: { student_name: string; nickname?: string | null },
  identityMode: LiveQuizIdentityMode,
  hostRevealRealNameOverride = false,
): string {
  if (identityMode === 'real_name' || hostRevealRealNameOverride) {
    return entry.student_name;
  }
  return entry.nickname?.trim() || entry.student_name;
}
