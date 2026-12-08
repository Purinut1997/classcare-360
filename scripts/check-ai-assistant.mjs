import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

function transpileDataUrl(filePath, rewrite = (s) => s) {
  const source = rewrite(fs.readFileSync(filePath, 'utf8'));
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  return `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`;
}

const dateUrl = transpileDataUrl('src/lib/date.ts');
const rolesUrl = transpileDataUrl('src/lib/roles.ts');
const scopeUrl = transpileDataUrl('src/lib/aiAssistantScope.ts', (src) =>
  src
    .replace("from './date'", `from '${dateUrl}'`)
    .replace("from './roles'", `from '${rolesUrl}'`),
);

const stubSupabaseUrl = `data:text/javascript;base64,${Buffer.from(
  'export const supabase = null; export const isSupabaseReady = false;',
).toString('base64')}`;
const stubScheduleUrl = `data:text/javascript;base64,${Buffer.from(
  'export function buildSchedulePeriods(){return [];} export function loadScheduleSettings(){return {activeDays:[],cells:{}};} export function makeScheduleCellKey(){return "";}',
).toString('base64')}`;
const stubOnlineSecUrl = transpileDataUrl('src/lib/onlineExamSecurity.ts');

const queryEngineUrl = transpileDataUrl('src/lib/aiDataQueryEngine.ts', (src) =>
  src
    .replace("from './date'", `from '${dateUrl}'`)
    .replace("from './onlineExamSecurity'", `from '${stubOnlineSecUrl}'`)
    .replace("from './aiAssistantScope'", `from '${scopeUrl}'`)
    .replace("from './supabaseClient'", `from '${stubSupabaseUrl}'`),
);

const geminiClientUrl = transpileDataUrl('src/lib/geminiClient.ts', (src) =>
  src
    .replace("from './aiAssistantScope'", `from '${scopeUrl}'`)
    .replace("from './scheduleSettings'", `from '${stubScheduleUrl}'`)
    .replace("from './supabaseClient'", `from '${stubSupabaseUrl}'`),
);

const schoolContextUrl = transpileDataUrl('src/lib/schoolContextService.ts', (src) =>
  src
    .replace("from './supabaseClient'", `from '${stubSupabaseUrl}'`)
    .replace("from './date'", `from '${dateUrl}'`)
    .replace("from './aiAssistantScope'", `from '${scopeUrl}'`)
    .replace("from './scheduleSettings'", `from '${stubScheduleUrl}'`),
);

const { resolveAiAssistantScope, isActionAllowedByScope, parseThaiDateRangeIntent } = await import(
  scopeUrl
);
const { detectAiQueryIntents, matchMentionedEntities } = await import(queryEngineUrl);
const {
  buildCleanChatMessages,
  buildGeminiThinkingConfig,
  extractGeminiResponseText,
  parseAssistantResponse,
} = await import(geminiClientUrl);
const { computeAtRiskStudentRankings } = await import(schoolContextUrl);

function makeSession(role, permissions = {}) {
  return {
    permissions,
    profile: {
      id: `user-${role}`,
      email: `${role}@school.test`,
      displayName: `User ${role}`,
      accountStatus: 'active',
      role,
    },
    workspace: {
      id: 'ws-1',
      name: 'โรงเรียนตัวอย่าง',
      schoolName: 'โรงเรียนตัวอย่าง',
      academicYear: '2569',
      classroomName: 'ป.5/1',
    },
    subscription: {
      planCode: 'VIP_YEARLY',
      status: 'active',
      endsAt: null,
    },
  };
}

// 1. Role-scoped RBAC checks across all 6 roles
const superScope = resolveAiAssistantScope(makeSession('superadmin'));
assert.equal(superScope.isFullWorkspaceScope, true);
assert.equal(superScope.canReadSavings, true);
assert.equal(superScope.canReadSensitiveCare, true);
assert.equal(superScope.canWriteDailyBrief, true);
assert.equal(superScope.canWriteBehavior, true);
assert.equal(superScope.canWriteCalendar, true);

const ownerScope = resolveAiAssistantScope(makeSession('teacher_owner'));
assert.equal(ownerScope.isFullWorkspaceScope, true);
assert.equal(ownerScope.canReadGuardianContacts, true);
assert.equal(ownerScope.canWriteDailyBrief, true);
assert.equal(ownerScope.canWriteBehavior, true);

const memberDefaultScope = resolveAiAssistantScope(makeSession('teacher_member'));
assert.equal(memberDefaultScope.isFullWorkspaceScope, false);
assert.equal(memberDefaultScope.canReadSavings, false);
assert.equal(memberDefaultScope.canReadSensitiveCare, true);
assert.equal(memberDefaultScope.canReadLeaveRequests, true);
assert.equal(memberDefaultScope.canWriteDailyBrief, true);
assert.equal(memberDefaultScope.canWriteBehavior, true);

const memberRestrictedScope = resolveAiAssistantScope(
  makeSession('teacher_member', {
    'daily_brief.write': false,
    'behavior.write': false,
    'student_care.write': false,
    'home_visits.write': false,
    'savings.write': true,
  }),
);
assert.equal(memberRestrictedScope.canWriteDailyBrief, false);
assert.equal(memberRestrictedScope.canWriteBehavior, false);
assert.equal(memberRestrictedScope.canReadSensitiveCare, false);
assert.equal(memberRestrictedScope.canReadSavings, true);

const viewerScope = resolveAiAssistantScope(makeSession('viewer'));
assert.equal(viewerScope.canReadSchoolData, true);
assert.equal(viewerScope.canReadGuardianContacts, false);
assert.equal(viewerScope.canReadSavings, false);
assert.equal(viewerScope.canReadSensitiveCare, false);
assert.equal(viewerScope.canReadLeaveRequests, false);
assert.equal(viewerScope.canWriteDailyBrief, false);
assert.equal(viewerScope.canWriteBehavior, false);
assert.equal(viewerScope.canWriteCalendar, false);

for (const portalRole of ['parent', 'student']) {
  const portalScope = resolveAiAssistantScope(makeSession(portalRole));
  assert.equal(portalScope.isPortalUser, true);
  assert.equal(portalScope.canReadSchoolData, false);
  assert.equal(portalScope.canWriteDailyBrief, false);
  assert.equal(portalScope.canWriteBehavior, false);
  assert.equal(portalScope.canWriteCalendar, false);
  assert.equal(isActionAllowedByScope('daily_brief', portalScope), false);
  assert.equal(isActionAllowedByScope('behavior_log', portalScope), false);
  assert.equal(isActionAllowedByScope('calendar', portalScope), false);
  assert.equal(isActionAllowedByScope('copy', portalScope), true);
}

// 2. Thai date range parsing
assert.deepEqual(parseThaiDateRangeIntent('วันนี้มีใครขาดเรียนบ้าง', '2026-12-08'), {
  startDate: '2026-12-08',
  endDate: '2026-12-08',
  label: 'วันนี้',
});
assert.deepEqual(parseThaiDateRangeIntent('สรุปเช็กชื่อเมื่อวาน', '2026-12-08'), {
  startDate: '2026-12-07',
  endDate: '2026-12-07',
  label: 'เมื่อวาน',
});
assert.deepEqual(parseThaiDateRangeIntent('เวลาเรียนสัปดาห์นี้', '2026-12-08'), {
  startDate: '2026-12-02',
  endDate: '2026-12-08',
  label: '7 วันล่าสุด',
});
assert.deepEqual(parseThaiDateRangeIntent('รายงานเดือนนี้', '2026-12-08'), {
  startDate: '2026-12-01',
  endDate: '2026-12-08',
  label: 'เดือนนี้',
});
assert.deepEqual(parseThaiDateRangeIntent('เช็กข้อมูล 2026-11-25', '2026-12-08'), {
  startDate: '2026-11-25',
  endDate: '2026-11-25',
  label: 'วันที่ 2026-11-25',
});
assert.equal(parseThaiDateRangeIntent('อธิบายเกณฑ์ตัดเกรด', '2026-12-08'), null);

// 3. Intent detection & entity matching (authorized scope only)
const intentExam = detectAiQueryIntents('สรุปผลสอบออนไลน์ล่าสุดและคนถูกระงับสิทธิ์สลับจอ');
assert.equal(intentExam.needsExams, true);
assert.equal(intentExam.needsWorkSummary, false);

const intentBrief = detectAiQueryIntents('สรุปงานวันนี้และใบลาเรียนรออนุมัติ');
assert.equal(intentBrief.needsTodayFocus, true);
assert.equal(intentBrief.needsWorkSummary, true);
assert.equal(intentBrief.needsLeaveRequests, true);

const authorizedStudents = [
  {
    id: 'st-1',
    student_code: '012',
    first_name: 'สมชาย',
    last_name: 'ใจดี',
    nickname: 'บอส',
    classroom_id: 'rm-1',
    classroom_name: 'ป.5/1',
  },
  {
    id: 'st-2',
    student_code: '080',
    first_name: 'มานี',
    last_name: 'มีใจ',
    nickname: 'มีน',
    classroom_id: 'rm-1',
    classroom_name: 'ป.5/1',
  },
];
const authorizedClassrooms = [{ id: 'rm-1', name: 'ป.5/1' }];

assert.equal(
  matchMentionedEntities('สรุปข้อมูล ด.ช.สมชาย ใจดี ห้อง ป.5/1', authorizedStudents, authorizedClassrooms)
    .students[0]?.id,
  'st-1',
);
assert.equal(
  matchMentionedEntities('ดูคะแนนของน้องมีนหน่อย', authorizedStudents, authorizedClassrooms).students[0]?.id,
  'st-2',
);
assert.equal(
  matchMentionedEntities('ตรวจสอบรหัส #012', authorizedStudents, authorizedClassrooms).students[0]?.id,
  'st-1',
);
// Generic number 80% must NOT falsely match student code 080
assert.equal(
  matchMentionedEntities('เกณฑ์เวลาเรียน 80% ต้องคิดอย่างไร', authorizedStudents, authorizedClassrooms)
    .students.length,
  0,
);
assert.equal(
  matchMentionedEntities('สรุปห้อง ป.5/1', authorizedStudents, authorizedClassrooms).classrooms[0]?.id,
  'rm-1',
);

// 4. Response action parsing, Markdown stripping, and role filtering
const sampleRaw = `
**สรุปงานวันนี้**
• เช็กชื่อครบแล้ว
[NAVIGATE:daily-brief:เปิดสรุปประจำวัน]
[COPY:**ข้อความสุภาพ**]
[ACTION:DAILY_BRIEF]{"report_type":"daily","title":"สรุปประจำวัน","summary":"เรียบร้อย"}[/ACTION]
[ACTION:BEHAVIOR]{"student_id":"st-1","student_name":"สมชาย ใจดี","tone":"positive","category":"จิตอาสา","description":"ช่วยงานครู","points":5,"follow_up_status":"none"}[/ACTION]
[ACTION:DAILY_BRIEF]{bad json}[/ACTION]
`;

const parsedTeacher = parseAssistantResponse(sampleRaw, ownerScope);
assert.equal(parsedTeacher.cleanText.includes('**'), false);
assert.deepEqual(
  parsedTeacher.actions.map((a) => a.type),
  ['navigate', 'copy', 'daily_brief', 'behavior_log'],
);

const parsedViewer = parseAssistantResponse(sampleRaw, viewerScope);
assert.deepEqual(
  parsedViewer.actions.map((a) => a.type),
  ['navigate', 'copy'],
);

const parsedRestrictedMember = parseAssistantResponse(sampleRaw, memberRestrictedScope);
assert.deepEqual(
  parsedRestrictedMember.actions.map((a) => a.type),
  ['navigate', 'copy'],
);

// 5. Gemini 2.5 thinkingConfig, response extraction, and multi-turn chat cleaning
assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-flash'), { thinkingBudget: 0 });
assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-flash-lite'), { thinkingBudget: 0 });
assert.deepEqual(buildGeminiThinkingConfig('gemini-2.5-pro'), { thinkingBudget: 256 });
assert.equal(buildGeminiThinkingConfig('gemini-2.0-flash'), undefined);

const extracted = extractGeminiResponseText({
  candidates: [
    {
      content: {
        parts: [
          { thought: true, text: 'hidden internal reasoning' },
          { text: 'คำตอบสำหรับคุณครู' },
          { text: ' ครับ' },
        ],
      },
    },
  ],
});
assert.equal(extracted, 'คำตอบสำหรับคุณครู ครับ');

const cleanedHistory = buildCleanChatMessages([
  { id: 'welcome-1', role: 'assistant', content: 'สวัสดีค่ะ', timestamp: '17:00' },
  { id: 'user-1', role: 'user', content: 'วันนี้ใครขาดบ้าง', timestamp: '17:01' },
  { id: 'asst-1', role: 'assistant', content: 'วันนี้ขาด 2 คน', timestamp: '17:01' },
  { id: 'user-2', role: 'user', content: 'ใครน่าเป็นห่วงมากที่สุด', timestamp: '17:02' },
]);
assert.equal(cleanedHistory.length, 3);
assert.equal(cleanedHistory[0].role, 'user');
assert.equal(cleanedHistory[2].content, 'ใครน่าเป็นห่วงมากที่สุด');

// 6. Follow-up & risk-ranking intent detection
const followUpIntent = detectAiQueryIntents('ใครน่าเป็นห่วงมากที่สุด');
assert.equal(followUpIntent.isFollowUp, true);
assert.equal(followUpIntent.needsRiskRanking, true);

const otherFollowUp = detectAiQueryIntents('แล้วคนอื่นล่ะ');
assert.equal(otherFollowUp.isFollowUp, true);

// 7. Multi-factor at-risk student ranking + sensitive care scope enforcement
const riskInputs = {
  students: [
    { id: 's1', first_name: 'สมชาย', last_name: 'ใจดี', classroom_id: 'c1' },
    { id: 's2', first_name: 'มานี', last_name: 'มีใจ', classroom_id: 'c1' },
    { id: 's3', first_name: 'ปิติ', last_name: 'สุขใจ', classroom_id: 'c1' },
  ],
  classroomMap: new Map([['c1', 'ป.5/1']]),
  attendanceStatsMap: new Map([
    ['s1', { present: 2, late: 0, leave: 0, absent: 4 }],
    ['s2', { present: 9, late: 0, leave: 1, absent: 0 }],
    ['s3', { present: 10, late: 0, leave: 0, absent: 0 }],
  ]),
  scorePercentByStudent: new Map([
    ['s1', 42],
    ['s2', 85],
    ['s3', 92],
  ]),
  behaviorWatchByStudent: new Map([['s1', ['ไม่ส่งงานต่อเนื่อง']]]),
  netBehaviorPointsByStudent: new Map([
    ['s1', -5],
    ['s2', 10],
    ['s3', 15],
  ]),
  careCasesByStudent: new Map([
    ['s2', [{ case_type: 'ครอบครัว', risk_level: 'urgent', status: 'open' }]],
  ]),
  earlyWarningsByStudent: new Map(),
  examViolationByStudent: new Map([['s2', { status: 'suspended', count: 2 }]]),
};

const rankedWithCare = computeAtRiskStudentRankings({
  ...riskInputs,
  canReadSensitiveCare: true,
});
assert.equal(rankedWithCare[0].studentId, 's1');
assert.equal(rankedWithCare[1].studentId, 's2');
assert.equal(rankedWithCare.length, 2); // s3 has 0 risk

const rankedNoCare = computeAtRiskStudentRankings({
  ...riskInputs,
  canReadSensitiveCare: false,
});
assert.equal(
  rankedNoCare.find((r) => r.studentId === 's2')?.reasons.some((r) => r.includes('เคสดูแล')),
  false,
);

console.log('PASS: role-scoped AI assistant RBAC, date intents, entity matching, and action parsing');
