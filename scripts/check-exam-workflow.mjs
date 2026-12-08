import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const js = ts.transpileModule(fs.readFileSync('src/lib/examReadiness.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { getExamReadiness, canAutoSaveOmrResult, parseAiExamQuestions } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const config = { title: 'คณิตศาสตร์', totalQuestions: 2, choicesCount: 4, answerKeys: {1:'A',2:'B'}, pointsPerQuestion:{1:1,2:2},totalScore:3 };
assert.equal(getExamReadiness(config).ready,true);
assert.deepEqual(getExamReadiness({...config,answerKeys:{1:'A'}}).missing,[2]);
assert.equal(getExamReadiness({...config,answerKeys:{1:'A'},bonusQuestions:{2:true}}).ready,true);
assert.equal(getExamReadiness({...config,answerKeys:{1:'A'},multiAnswerKeys:{2:['B','C']}}).ready,true);
assert.equal(getExamReadiness({...config,totalScore:NaN}).ready,false);
assert.equal(getExamReadiness({...config,pointsPerQuestion:{1:NaN,2:2}}).ready,false);
assert.equal(getExamReadiness({...config,totalScore:4}).ready,false);
const result={ studentId:'student-1', status:'confirmed', flags:[],confidence:.95,totalScore:3,maxScore:5 };
assert.equal(canAutoSaveOmrResult(result,true,true),true);
assert.equal(canAutoSaveOmrResult({...result,flags:['สแกนซ้ำ']},true,true),false);
assert.equal(canAutoSaveOmrResult({...result,isSimulation:true},true,true),false);
assert.equal(canAutoSaveOmrResult({...result,confidence:.5},true,true),false);
assert.equal(canAutoSaveOmrResult(result,false,true),false);
assert.equal(canAutoSaveOmrResult(result,true,false),false);
assert.equal(canAutoSaveOmrResult({...result,totalScore:NaN},true,true),false);
assert.equal(canAutoSaveOmrResult({...result,totalScore:9},true,true),false);
const generated={prompt:'1 + 1 เท่ากับเท่าไร',choices:['1','2','3','4'],correctIndex:1,points:1};
assert.equal(parseAiExamQuestions([generated],1)[0].correctChoice,'B');
for (const bad of [{...generated,correctIndex:4},{...generated,correctIndex:1.2},{...generated,choices:['1','','3','4']},{...generated,points:Infinity},{...generated,prompt:''}]) assert.throws(()=>parseAiExamQuestions([bad],1));
assert.throws(()=>parseAiExamQuestions([generated],2));
// Integration guards: simulated sheets cannot pass the review or batch gradebook paths.
const scanner=fs.readFileSync('src/components/omr/OmrScanner.tsx','utf8');
const page=fs.readFileSync('src/pages/app/OmrAssessmentPage.tsx','utf8');
assert.match(scanner,/onCommitScoreEntry && !activeReviewResult.isSimulation/);
assert.match(page,/r\.studentId\s*&&\s*\(!selectedClassroomId\s*\|\|\s*activeRoomStudentIds\.has\(r\.studentId\)\)\s*&&\s*!r\.isSimulation\s*&&\s*r\.status\s*===\s*'confirmed'/);
assert.match(scanner,/Boolean\(r.isSimulation\) === Boolean\(incoming.isSimulation\)/);
assert.match(page,/questions: template.questions \|\| \[\]/);

// Live Quiz settings, scoring, shuffle, and identity assertions
const liveQuizJs = ts.transpileModule(fs.readFileSync('src/lib/liveQuizSettings.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const {
  resolveLiveQuizSettings,
  calculateLiveQuizQuestionPoints,
  getChoiceDisplayOrder,
  getQuestionDisplayOrder,
  resolveDisplayNameForLiveQuiz,
  isValidLiveQuizAvatar,
  resolveStudentMascot,
  withAvatarMetadata,
  AVATAR_ANSWER_META_KEY,
} = await import(`data:text/javascript;base64,${Buffer.from(liveQuizJs).toString('base64')}`);

const defaultLq = resolveLiveQuizSettings(undefined);
assert.deepEqual(defaultLq, {
  secondsPerQuestion: 25,
  autoRevealOnTimeout: false,
  scoringMode: 'speed_bonus',
  streakBonusEnabled: true,
  identityDisplayMode: 'nickname',
  allowCustomNickname: true,
  showLeaderboardBetweenQuestions: true,
  shuffleChoices: false,
  shuffleQuestions: false,
});
assert.equal(resolveLiveQuizSettings({ shuffleQuestions: true }).shuffleQuestions, true);
assert.equal(resolveLiveQuizSettings({ secondsPerQuestion: 0, autoRevealOnTimeout: true }).autoRevealOnTimeout, false);
assert.equal(resolveLiveQuizSettings({ secondsPerQuestion: 999 }).secondsPerQuestion, 300);

// Speed bonus scoring
assert.deepEqual(
  calculateLiveQuizQuestionPoints({ isCorrect: false, elapsedMs: 100, settings: defaultLq, nextStreak: 0 }),
  { totalEarned: 0, basePoints: 0, speedPoints: 0, streakBonus: 0 },
);
assert.deepEqual(
  calculateLiveQuizQuestionPoints({ isCorrect: true, elapsedMs: 0, settings: defaultLq, nextStreak: 1 }),
  { totalEarned: 1000, basePoints: 550, speedPoints: 450, streakBonus: 0 },
);
assert.deepEqual(
  calculateLiveQuizQuestionPoints({ isCorrect: true, elapsedMs: 25000, settings: defaultLq, nextStreak: 2 }),
  { totalEarned: 650, basePoints: 550, speedPoints: 0, streakBonus: 100 },
);
// Streak cap at +500 and fixed points mode
const fixedSettings = resolveLiveQuizSettings({ scoringMode: 'fixed_points', streakBonusEnabled: true });
assert.deepEqual(
  calculateLiveQuizQuestionPoints({ isCorrect: true, elapsedMs: 18000, settings: fixedSettings, nextStreak: 8 }),
  { totalEarned: 1500, basePoints: 1000, speedPoints: 0, streakBonus: 500 },
);
const noStreakSettings = resolveLiveQuizSettings({ scoringMode: 'fixed_points', streakBonusEnabled: false });
assert.deepEqual(
  calculateLiveQuizQuestionPoints({ isCorrect: true, elapsedMs: 18000, settings: noStreakSettings, nextStreak: 5 }),
  { totalEarned: 1000, basePoints: 1000, speedPoints: 0, streakBonus: 0 },
);

// Deterministic choice shuffle
assert.deepEqual(getChoiceDisplayOrder('123456', 1, 4, false), [0, 1, 2, 3]);
const shuffledA = getChoiceDisplayOrder('219831', 1, 4, true);
const shuffledB = getChoiceDisplayOrder('219831', 1, 4, true);
assert.deepEqual(shuffledA, shuffledB);
assert.deepEqual([...shuffledA].sort((a, b) => a - b), [0, 1, 2, 3]);

// Deterministic per-student question shuffle
assert.deepEqual(getQuestionDisplayOrder('482910', '001', 10, false), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const qOrderA1 = getQuestionDisplayOrder('482910', '001', 10, true);
const qOrderA2 = getQuestionDisplayOrder('482910', '001', 10, true);
const qOrderB = getQuestionDisplayOrder('482910', '002', 10, true);
assert.deepEqual(qOrderA1, qOrderA2);
assert.deepEqual([...qOrderA1].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
assert.notDeepEqual(qOrderA1, qOrderB);

// Identity display mode
assert.equal(resolveDisplayNameForLiveQuiz({ student_name: 'ด.ช.สมชาย ใจดี', nickname: 'แมวส้มสายฟ้า' }, 'nickname'), 'แมวส้มสายฟ้า');
assert.equal(resolveDisplayNameForLiveQuiz({ student_name: 'ด.ช.สมชาย ใจดี', nickname: 'แมวส้มสายฟ้า' }, 'real_name'), 'ด.ช.สมชาย ใจดี');
assert.equal(resolveDisplayNameForLiveQuiz({ student_name: 'ด.ช.สมชาย ใจดี', nickname: 'แมวส้มสายฟ้า' }, 'nickname', true), 'ด.ช.สมชาย ใจดี');

// Student mascot metadata & deterministic fallback
assert.equal(isValidLiveQuizAvatar('bunny'), true);
assert.equal(isValidLiveQuizAvatar('dragon'), false);
const enrichedAnswers = withAvatarMetadata({ '1': 'A' }, 'cat');
assert.equal(enrichedAnswers['1'], 'A');
assert.equal(enrichedAnswers[AVATAR_ANSWER_META_KEY], 'cat');
assert.equal(resolveStudentMascot(enrichedAnswers, 'sub-1'), 'cat');
assert.equal(resolveStudentMascot({ [AVATAR_ANSWER_META_KEY]: 'invalid' }, 'sub-1'), resolveStudentMascot(null, 'sub-1'));
assert.equal(resolveStudentMascot(null), 'shiba');

// Online exam schedule, proctoring, and resume helpers
const secJs = ts.transpileModule(fs.readFileSync('src/lib/onlineExamSecurity.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const {
  buildExamWatermarkText,
  classifyExamShortcutViolation,
  evaluateExamScheduleWindow,
  computeRemainingExamSeconds,
  computeStudentIdentityKey,
  formatViolationEventLabel,
  isExamViolationEvent,
  resolveExamSecurityConfig,
  stripInternalAnswerMeta,
  extractSubmissionProctorState,
  matchesExamSetSession,
  mergeResumeAnswers,
  summarizeSessionHistoryMetrics,
  withProctorMetadata,
} = await import(`data:text/javascript;base64,${Buffer.from(secJs).toString('base64')}`);

const baseTime = Date.parse('2026-12-04T10:00:00.000Z');
assert.equal(
  evaluateExamScheduleWindow({
    status: 'active',
    availableFrom: '2026-12-04T10:30:00.000Z',
    availableUntil: '2026-12-04T11:30:00.000Z',
    nowMs: baseTime,
  }).status,
  'not_started',
);
assert.equal(
  evaluateExamScheduleWindow({
    status: 'active',
    availableFrom: '2026-12-04T09:30:00.000Z',
    availableUntil: '2026-12-04T11:30:00.000Z',
    nowMs: baseTime,
  }).allowed,
  true,
);
assert.equal(
  evaluateExamScheduleWindow({
    status: 'active',
    availableFrom: '2026-12-04T08:00:00.000Z',
    availableUntil: '2026-12-04T09:00:00.000Z',
    nowMs: baseTime,
  }).status,
  'expired',
);
assert.equal(
  evaluateExamScheduleWindow({
    status: 'closed',
    availableFrom: '2026-12-04T08:00:00.000Z',
    availableUntil: '2026-12-04T12:00:00.000Z',
    nowMs: baseTime,
  }).status,
  'closed',
);

assert.equal(computeRemainingExamSeconds(null, 0, null, baseTime), null);
assert.equal(computeRemainingExamSeconds('2026-12-04T09:50:00.000Z', 30, null, baseTime), 1200);
assert.equal(
  computeRemainingExamSeconds('2026-12-04T09:50:00.000Z', 30, '2026-12-04T10:05:00.000Z', baseTime),
  300,
);
assert.equal(computeStudentIdentityKey(' 012 ', 'Test Name'), '012');
assert.equal(computeStudentIdentityKey('', '  Somchai  '), 'somchai');

const noisyAnswers = withProctorMetadata(
  { '1': 'A', __avatar: 'cat' },
  {
    status: 'suspended',
    violationCount: 2,
    unlockCount: 0,
    unlockedAt: null,
    startedAt: '2026-12-04T09:50:00.000Z',
    lastQuestionIndex: 3,
    teacherNote: null,
    syncedBehaviorRecordId: null,
    logs: [],
  },
);
assert.deepEqual(stripInternalAnswerMeta(noisyAnswers), { '1': 'A' });
assert.equal(extractSubmissionProctorState({ answers: noisyAnswers }).status, 'suspended');
assert.equal(extractSubmissionProctorState({ answers: noisyAnswers }).violationCount, 2);

const unlockedAnswers = withProctorMetadata(
  { '1': 'A' },
  {
    status: 'warned',
    violationCount: 1,
    unlockCount: 0,
    unlockedAt: null,
    startedAt: '2026-12-04T09:50:00.000Z',
    lastQuestionIndex: 1,
    teacherNote: 'ตักเตือนครั้งที่ 1',
    syncedBehaviorRecordId: 'beh-123',
    logs: [],
  },
);
const unlockedState = extractSubmissionProctorState({
  answers: unlockedAnswers,
  proctor_status: 'active',
  violation_count: 0,
  unlock_count: 1,
  unlocked_at: '2026-12-04T10:02:00.000Z',
});
assert.equal(unlockedState.status, 'active');
assert.equal(unlockedState.unlockCount, 1);
assert.equal(unlockedState.teacherNote, 'ตักเตือนครั้งที่ 1');
assert.equal(unlockedState.syncedBehaviorRecordId, 'beh-123');

assert.deepEqual(
  mergeResumeAnswers({ '1': 'A', __avatar: 'bear' }, { '2': 'B', __proctor: '{}' }),
  { '1': 'A', '2': 'B' },
);

// Exam session history matching & KPI aggregation assertions
assert.equal(
  matchesExamSetSession(
    { exam_payload: { examTemplateId: 'tpl-1' }, title: 'ชุดเก่า', subject_name: 'คณิต' },
    { templateId: 'tpl-1', title: 'ชุดเก่า', subjectName: 'คณิต' },
  ),
  true,
);
assert.equal(
  matchesExamSetSession(
    { exam_payload: { examTemplateId: 'tpl-2' }, title: 'ชุดเก่า', subject_name: 'คณิต' },
    { templateId: 'tpl-1', title: 'ชุดเก่า', subjectName: 'คณิต' },
  ),
  false,
);
assert.equal(
  matchesExamSetSession(
    { assessment_id: 'assess-9', title: 'สอบท้ายบท', subject_name: 'วิทย์' },
    { assessmentId: 'assess-9', title: 'อื่น', subjectName: 'วิทย์' },
  ),
  true,
);
assert.equal(
  matchesExamSetSession(
    { title: '  แบบทดสอบ 1 ', subject_name: 'คณิตศาสตร์' },
    { title: 'แบบทดสอบ 1', subjectName: 'คณิตศาสตร์' },
  ),
  true,
);

const historyMetrics = summarizeSessionHistoryMetrics([
  {
    mode: 'mobile_exam',
    status: 'active',
    participant_count: 25,
    synced_count: 10,
    unsynced_eligible_count: 12,
    suspended_count: 2,
    warned_count: 3,
    unlocked_count: 1,
  },
  {
    mode: 'live_quiz',
    status: 'closed',
    participant_count: 30,
    synced_count: 30,
    unsynced_eligible_count: 0,
    suspended_count: 0,
    warned_count: 1,
    unlocked_count: 1,
  },
]);
assert.deepEqual(historyMetrics, {
  totalSessions: 2,
  mobileCount: 1,
  liveQuizCount: 1,
  openCount: 1,
  unsyncedSessionsCount: 1,
  totalParticipants: 55,
  totalSynced: 40,
  totalSuspended: 2,
  totalWarned: 4,
  totalUnlockedStudents: 2,
});

// Anti-cheat content protection, shortcut classification, and watermark assertions
const defaultSec = resolveExamSecurityConfig(undefined);
assert.equal(defaultSec.antiCheatEnabled, true);
assert.equal(defaultSec.blockCopyPaste, true);
assert.equal(defaultSec.antiScreenshotShield, true);
assert.equal(defaultSec.dynamicWatermark, true);
assert.equal(defaultSec.requireFullscreen, false);

// Legacy compatibility: when antiCheatEnabled is false and new flags are absent, shields follow antiCheatEnabled
const legacyDisabledSec = resolveExamSecurityConfig({ antiCheatEnabled: false });
assert.equal(legacyDisabledSec.blockCopyPaste, false);
assert.equal(legacyDisabledSec.antiScreenshotShield, false);
assert.equal(legacyDisabledSec.dynamicWatermark, false);
assert.equal(legacyDisabledSec.requireFullscreen, false);

// Explicit overrides remain independent of antiCheatEnabled
const customSec = resolveExamSecurityConfig({
  antiCheatEnabled: false,
  blockCopyPaste: true,
  antiScreenshotShield: false,
  dynamicWatermark: true,
  requireFullscreen: true,
});
assert.equal(customSec.blockCopyPaste, true);
assert.equal(customSec.antiScreenshotShield, false);
assert.equal(customSec.dynamicWatermark, true);
assert.equal(customSec.requireFullscreen, true);

for (const vType of [
  'tab_switch',
  'app_background',
  'window_blur',
  'page_leave',
  'copy_attempt',
  'screenshot_attempt',
  'devtools_attempt',
  'fullscreen_exit',
]) {
  assert.equal(isExamViolationEvent(vType), true);
  assert.ok(formatViolationEventLabel(vType).length > 0);
}
for (const nonV of ['teacher_unlock', 'teacher_note', 'reconnect_resume', 'unknown']) {
  assert.equal(isExamViolationEvent(nonV), false);
}

assert.deepEqual(classifyExamShortcutViolation({ key: 'PrintScreen' }), {
  action: 'violation',
  eventType: 'screenshot_attempt',
  triggerCurtain: true,
  reason: 'ไม่อนุญาตให้แคปหน้าจอข้อสอบ',
});
assert.equal(
  classifyExamShortcutViolation({ key: '4', code: 'Digit4', metaKey: true, shiftKey: true }).eventType,
  'screenshot_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 's', metaKey: true, shiftKey: true }).eventType,
  'screenshot_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'p', ctrlKey: true }).eventType,
  'screenshot_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 's', metaKey: true }).eventType,
  'screenshot_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'F12' }).eventType,
  'devtools_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'I', ctrlKey: true, shiftKey: true }).eventType,
  'devtools_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'i', metaKey: true, altKey: true }).eventType,
  'devtools_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'u', ctrlKey: true }).eventType,
  'devtools_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'c', ctrlKey: true }).eventType,
  'copy_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'v', metaKey: true }).eventType,
  'copy_attempt',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'a', ctrlKey: true, isEditableTarget: false }).action,
  'block_only',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'a', ctrlKey: true, isEditableTarget: true }).action,
  'allow',
);
assert.equal(
  classifyExamShortcutViolation({ key: 'k' }).action,
  'allow',
);

const wmWithCode = buildExamWatermarkText({
  studentName: 'ด.ช.สมชาย ใจดี',
  studentCode: '012',
  pinCode: '482910',
  nowDate: new Date('2026-12-08T09:25:10.000Z'),
});
assert.match(wmWithCode, /^ด\.ช\.สมชาย ใจดี \(#012\) · PIN 482910 · \d{2}:\d{2}:\d{2}$/);
const wmNoCode = buildExamWatermarkText({
  studentName: 'ด.ญ.มานี มีใจ',
  pinCode: '482910',
  nowDate: new Date('2026-12-08T09:25:10.000Z'),
});
assert.match(wmNoCode, /^ด\.ญ\.มานี มีใจ · PIN 482910 · \d{2}:\d{2}:\d{2}$/);

console.log('PASS: exam readiness, AI payload validation, duplicate/low-confidence routing, simulation gradebook isolation, live quiz settings, and online exam security');
