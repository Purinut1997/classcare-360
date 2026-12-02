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
// Parse and execute the actual guards so whitespace and extra room checks remain valid.
function guard(source, includes, bindings) {
  const file = ts.createSourceFile('component.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let condition;
  function visit(node) {
    if (ts.isIfStatement(node) && includes.every((part) => node.expression.getText(file).includes(part))) condition = node.expression.getText(file);
    ts.forEachChild(node, visit);
  }
  visit(file);
  assert.ok(condition, `Missing integration guard: ${includes.join(', ')}`);
  return Function(...Object.keys(bindings), `return Boolean(${condition})`)(...Object.values(bindings));
}
for (const isSimulation of [true, false]) {
  assert.equal(guard(scanner, ['onCommitScoreEntry', '!activeReviewResult.isSimulation'], {
    finalStudentId: 's1', onCommitScoreEntry: () => {}, activeReviewResult: { isSimulation },
  }), !isSimulation);
  assert.equal(guard(page, ['!r.isSimulation', 'latestByStudent.has'], {
    r: { studentId: 's1', isSimulation, status: 'confirmed' }, selectedClassroomId: 'room1',
    activeRoomStudentIds: new Set(['s1']), latestByStudent: new Map(),
  }), !isSimulation);
}
assert.equal(guard(page, ['!r.isSimulation', 'latestByStudent.has'], {
  r: { studentId: 'other-room', status: 'confirmed' }, selectedClassroomId: 'room1',
  activeRoomStudentIds: new Set(['s1']), latestByStudent: new Map(),
}), false);
assert.match(scanner,/Boolean\(r.isSimulation\) === Boolean\(incoming.isSimulation\)/);
assert.match(page,/questions: template.questions \|\| \[\]/);
console.log('PASS: exam readiness, AI payload validation, duplicate/low-confidence routing, and simulation gradebook isolation');
