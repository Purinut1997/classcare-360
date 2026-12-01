import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Camera,
  CheckCircle2,
  ClipboardList,
  Download,
  Users,
} from 'lucide-react';
import type { AnswerSheetConfig, ScannedExamResult } from '../../types/omr';
import { getRawExamScoreFromResult, roundScoreTo2Decimals } from '../../lib/examReadiness';
import { calculateItemAnalysis, CHOICE_KEYS_ABCD, getChoiceLabel } from '../../lib/omrEngine';

interface OmrItemAnalysisProps {
  config: AnswerSheetConfig;
  results: ScannedExamResult[];
  embeddedInUnifiedShell?: boolean;
  onGoToScanner?: () => void;
}

function sanitizeCsvCell(raw: string | number | null | undefined): string {
  const str = String(raw ?? '');
  const trimmedStart = str.replace(/^[\s\uFEFF]+/, '');
  const neutralized = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${str}` : str;
  const escaped = neutralized.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

export function OmrItemAnalysis({
  config,
  results,
  embeddedInUnifiedShell = false,
  onGoToScanner,
}: OmrItemAnalysisProps) {
  const [activeView, setActiveView] = useState<'students' | 'items'>('students');
  const [scoreDisplayMode, setScoreDisplayMode] = useState<'scaled' | 'raw'>('scaled');
  const isScaledExam = Boolean(config.scaledMaxScore && config.scaledMaxScore > 0);
  const showRawScore = isScaledExam && scoreDisplayMode === 'raw';

  const itemStats = useMemo(() => {
    return calculateItemAnalysis(results, config);
  }, [results, config]);

  const rawExamMaxScore = useMemo(() => {
    if (results.length > 0) {
      return getRawExamScoreFromResult(results[0]).rawMaxScore;
    }
    let sum = 0;
    for (let q = 1; q <= config.totalQuestions; q++) {
      sum += config.pointsPerQuestion?.[q] ?? 1;
    }
    return roundScoreTo2Decimals(sum);
  }, [results, config.totalQuestions, config.pointsPerQuestion]);

  const displayMaxScore = showRawScore ? rawExamMaxScore : config.totalScore;

  const summary = useMemo(() => {
    if (results.length === 0) {
      return { total: 0, avgScore: 0, highest: 0, lowest: 0, passCount: 0, passRate: 0 };
    }
    const scores = results.map((r) =>
      showRawScore ? getRawExamScoreFromResult(r).rawScore : r.totalScore,
    );
    const total = results.length;
    const sum = scores.reduce((a, b) => a + b, 0);
    const avgScore = roundScoreTo2Decimals(sum / total);
    const highest = Math.max(...scores);
    const lowest = Math.min(...scores);
    const passCount = results.filter((r) => r.percentage >= 50).length;
    const passRate = Math.round((passCount / total) * 100);

    return { total, avgScore, highest, lowest, passCount, passRate };
  }, [results, showRawScore]);

  const choiceKeys = CHOICE_KEYS_ABCD.slice(0, config.choicesCount);

  const handleExportCsv = () => {
    if (results.length === 0) return;
    const headers = isScaledExam
      ? [
          'ลำดับ',
          'วันที่สแกน',
          'เลขที่/รหัส',
          'ชื่อ-สกุล',
          'คะแนนลดทอน',
          'คะแนนเต็มหลังลดทอน',
          'คะแนนดิบ',
          'คะแนนดิบเต็ม',
          'ร้อยละ',
          'ข้อที่ถูก',
          'ข้อที่ผิด',
          'ข้อที่เว้นว่าง',
          'สถานะตรวจ',
          'ส่งลง ปพ.5',
        ]
      : [
          'ลำดับ',
          'วันที่สแกน',
          'เลขที่/รหัส',
          'ชื่อ-สกุล',
          'คะแนนที่ได้',
          'คะแนนเต็ม',
          'ร้อยละ',
          'ข้อที่ถูก',
          'ข้อที่ผิด',
          'ข้อที่เว้นว่าง',
          'สถานะตรวจ',
          'ส่งลง ปพ.5',
        ];
    const rows = results.map((r, i) => {
      const rawInfo = getRawExamScoreFromResult(r);
      return [
        sanitizeCsvCell(i + 1),
        sanitizeCsvCell(new Date(r.scannedAt).toLocaleString('th-TH')),
        sanitizeCsvCell(r.studentRollNumber ?? r.studentCode ?? '-'),
        sanitizeCsvCell(r.studentName),
        sanitizeCsvCell(r.totalScore),
        sanitizeCsvCell(r.maxScore),
        ...(isScaledExam
          ? [sanitizeCsvCell(rawInfo.rawScore), sanitizeCsvCell(rawInfo.rawMaxScore)]
          : []),
        sanitizeCsvCell(`${r.percentage}%`),
        sanitizeCsvCell(r.correctCount),
        sanitizeCsvCell(r.incorrectCount),
        sanitizeCsvCell(r.blankCount),
        sanitizeCsvCell(r.status === 'confirmed' ? 'ยืนยันแล้ว' : 'รอตรวจทาน'),
        sanitizeCsvCell(r.isSavedToGradebook ? 'ส่งแล้ว' : 'ยังไม่ส่ง'),
      ];
    });

    const csvContent = '\uFEFF' + [headers.map(sanitizeCsvCell).join(','), ...rows.map((e) => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `OMR-Results-${config.subjectName || 'Exam'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (results.length === 0) {
    return (
      <div className="exam-bento-card p-10 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#bfe0cd] bg-[#eaf5ef] text-[#2f7d5b]">
          <BarChart3 size={28} aria-hidden="true" />
        </span>
        <h3 className="mt-3.5 text-base font-extrabold text-[#1f2924]">ยังไม่มีข้อมูลการสแกนตรวจข้อสอบ</h3>
        <p className="mx-auto mt-1 max-w-md text-xs font-medium text-[#75827a]">
          เมื่อคุณครูสแกนกระดาษคำตอบด้วยกล้องหรืออัปโหลดภาพ ระบบจะสรุปคะแนนนักเรียนรายคนและวิเคราะห์ความยากง่ายรายข้อให้ที่นี่ทันที
        </p>
        {onGoToScanner ? (
          <button
            type="button"
            onClick={onGoToScanner}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-5 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105"
          >
            <Camera size={14} aria-hidden="true" />
            <span>ไปหน้าสแกนตรวจ OMR</span>
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Standalone KPI Row (hidden when embedded in unified Step 3 shell to prevent KPI duplication) */}
      {!embeddedInUnifiedShell ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="exam-bento-card p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#5c6861]">
              <Users size={14} className="text-[#2f7d5b]" />
              ตรวจแล้วทั้งหมด
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#1f2924]">
              {summary.total} <span className="text-xs font-bold text-[#75827a]">คน</span>
            </div>
          </div>

          <div className="exam-bento-card p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#5c6861]">
              <BarChart3 size={14} className="text-[#2f7d5b]" />
              คะแนนเฉลี่ย
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#1c573d]">
              {summary.avgScore}{' '}
              <span className="text-xs font-bold text-[#75827a]">/ {displayMaxScore}</span>
            </div>
          </div>

          <div className="exam-bento-card p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#5c6861]">
              <Award size={14} className="text-[#d98b26]" />
              คะแนนสูงสุด
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#1f2924]">
              {summary.highest} <span className="text-xs font-bold text-[#75827a]">คะแนน</span>
            </div>
          </div>

          <div className="exam-bento-card p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#5c6861]">
              <AlertTriangle size={14} className="text-rose-500" />
              คะแนนต่ำสุด
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#1f2924]">
              {summary.lowest} <span className="text-xs font-bold text-[#75827a]">คะแนน</span>
            </div>
          </div>

          <div className="exam-bento-card p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#5c6861]">
              <Users size={14} className="text-[#2563eb]" />
              สอบผ่าน (≥ 50%)
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#1d4ed8]">
              {summary.passCount} <span className="text-xs font-bold text-[#75827a]">คน</span>
            </div>
          </div>

          <div className="exam-bento-card p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#5c6861]">
              <Award size={14} className="text-[#7c3aed]" />
              อัตราการผ่าน
            </div>
            <div className="mt-2 text-2xl font-extrabold text-[#6d28d9]">{summary.passRate}%</div>
          </div>
        </div>
      ) : null}

      {/* Main Soft Bento Analysis Card with 2 Sub-views (Student Scoreboard + Item Analysis) */}
      <div className="exam-bento-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eff1ec] pb-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-full bg-[#f2f4ef] p-1">
              <button
                type="button"
                onClick={() => setActiveView('students')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  activeView === 'students'
                    ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <ClipboardList size={13} aria-hidden="true" />
                <span>คะแนนนักเรียนรายคน ({results.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('items')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  activeView === 'items'
                    ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                    : 'text-[#5c6861] hover:text-[#1f2924]'
                }`}
              >
                <BarChart3 size={13} aria-hidden="true" />
                <span>วิเคราะห์รายข้อ ({itemStats.length} ข้อ)</span>
              </button>
            </div>

            {embeddedInUnifiedShell ? (
              <div className="hidden flex-wrap items-center gap-1.5 md:flex">
                <span className="rounded-full bg-[#eaf5ef] px-2.5 py-1 text-[11px] font-extrabold text-[#1c573d]">
                  สูงสุด {summary.highest}
                </span>
                <span className="rounded-full bg-[#fff5e6] px-2.5 py-1 text-[11px] font-extrabold text-[#c7741a]">
                  ต่ำสุด {summary.lowest}
                </span>
                <span className="rounded-full bg-[#eaf4ff] px-2.5 py-1 text-[11px] font-extrabold text-[#1d4ed8]">
                  ผ่าน {summary.passCount}/{summary.total} คน
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isScaledExam ? (
              <div className="inline-flex rounded-full border border-[#dce3d7] bg-[#f2f4ef] p-0.5 text-[11px] font-extrabold">
                <button
                  type="button"
                  onClick={() => setScoreDisplayMode('scaled')}
                  className={`rounded-full px-3 py-1 transition ${
                    !showRawScore
                      ? 'bg-white text-[#1c573d] shadow-2xs ring-1 ring-[#bfe0cd]'
                      : 'text-[#5c6861] hover:text-[#1f2924]'
                  }`}
                >
                  คะแนนลดทอน ({config.totalScore})
                </button>
                <button
                  type="button"
                  onClick={() => setScoreDisplayMode('raw')}
                  className={`rounded-full px-3 py-1 transition ${
                    showRawScore
                      ? 'bg-white text-[#1d4ed8] shadow-2xs ring-1 ring-[#cfe4fc]'
                      : 'text-[#5c6861] hover:text-[#1f2924]'
                  }`}
                >
                  คะแนนดิบ ({rawExamMaxScore})
                </button>
              </div>
            ) : null}

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#dce3d7] bg-white px-3.5 text-xs font-extrabold text-[#1f2924] shadow-2xs transition hover:bg-[#f5f7f3]"
            >
              <Download size={13} className="text-[#2f7d5b]" aria-hidden="true" />
              <span>ส่งออก CSV / Excel</span>
            </button>
          </div>
        </div>

        {/* VIEW A: Student-by-Student Scoreboard */}
        {activeView === 'students' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#eff1ec] bg-[#fafbf9] text-[11px] font-extrabold text-[#5c6861]">
                  <th className="py-2.5 px-3">ลำดับ</th>
                  <th className="py-2.5 px-3">เลขที่ / รหัส</th>
                  <th className="py-2.5 px-3">ชื่อ-สกุลนักเรียน</th>
                  <th className="py-2.5 px-3 text-center">คะแนน</th>
                  <th className="py-2.5 px-3 text-center">ร้อยละ</th>
                  <th className="py-2.5 px-3 text-center">ถูก / ผิด / ว่าง</th>
                  <th className="py-2.5 px-3 text-center">สถานะ ปพ.๕</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f2f4f0]">
                {results.map((r, idx) => {
                  const passed = r.percentage >= 50;
                  return (
                    <tr key={r.id} className="transition hover:bg-[#fafbf9]">
                      <td className="py-2.5 px-3 font-mono font-bold text-[#75827a]">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#1f2924]">
                        {r.studentRollNumber ?? r.studentCode ?? '-'}
                      </td>
                      <td className="py-2.5 px-3 font-extrabold text-[#1f2924]">{r.studentName}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-extrabold text-[#1f2924]">
                        {(() => {
                          const rawInfo = getRawExamScoreFromResult(r);
                          const mainScore = showRawScore ? rawInfo.rawScore : r.totalScore;
                          const mainMax = showRawScore ? rawInfo.rawMaxScore : r.maxScore;
                          return (
                            <>
                              <div>
                                {mainScore}{' '}
                                <span className="font-normal text-[#75827a]">/ {mainMax}</span>
                              </div>
                              {isScaledExam ? (
                                <div className="text-[10px] font-bold text-[#75827a]">
                                  {showRawScore
                                    ? `ลดทอน ${r.totalScore}/${r.maxScore}`
                                    : `ดิบ ${rawInfo.rawScore}/${rawInfo.rawMaxScore}`}
                                </div>
                              ) : null}
                            </>
                          );
                        })()}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                            passed
                              ? 'bg-[#eaf5ef] text-[#1c573d]'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {r.percentage}%
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-[11px] font-bold">
                        <span className="text-[#1c573d]">{r.correctCount}</span>
                        <span className="mx-1 text-[#cbd5e1]">/</span>
                        <span className="text-rose-600">{r.incorrectCount}</span>
                        <span className="mx-1 text-[#cbd5e1]">/</span>
                        <span className="text-[#75827a]">{r.blankCount}</span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {r.isSavedToGradebook ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf5ef] px-2.5 py-0.5 text-[11px] font-extrabold text-[#1c573d]">
                            <CheckCircle2 size={11} aria-hidden="true" />
                            <span>ส่งลง ปพ.๕ แล้ว</span>
                          </span>
                        ) : r.status === 'confirmed' ? (
                          <span className="inline-flex rounded-full bg-[#fff5e6] px-2.5 py-0.5 text-[11px] font-bold text-[#c7741a]">
                            รอส่ง ปพ.๕
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-[#f2f4ef] px-2.5 py-0.5 text-[11px] font-bold text-[#5c6861]">
                            รอตรวจทาน
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* VIEW B: Item Analysis Breakdown Table */
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#eff1ec] bg-[#fafbf9] text-[11px] font-extrabold text-[#5c6861]">
                  <th className="py-2.5 px-3">ข้อที่</th>
                  <th className="py-2.5 px-2 text-center">เฉลย</th>
                  <th className="py-2.5 px-3 text-center">ตอบถูก</th>
                  <th className="py-2.5 px-3 text-center">ตอบผิด</th>
                  <th className="py-2.5 px-3 text-center">การกระจายตัวเลือก</th>
                  <th className="py-2.5 px-3 text-center">ดัชนีความยาก (p)</th>
                  <th className="py-2.5 px-3 text-center">ระดับความยาก</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f2f4f0]">
                {itemStats.map((stat) => {
                  const isTough = stat.difficultyIndex < 0.3;
                  const isEasy = stat.difficultyIndex > 0.8;

                  return (
                    <tr key={stat.questionNumber} className="transition hover:bg-[#fafbf9]">
                      <td className="py-2.5 px-3 font-mono font-bold text-[#1f2924]">
                        ข้อ {stat.questionNumber}
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        {stat.correctChoice === 'FREE' ? (
                          <span className="inline-flex h-6 items-center justify-center rounded-full bg-[#2563eb] px-2 text-[10px] font-extrabold text-white">
                            ฟรี
                          </span>
                        ) : (
                          <span className="inline-flex min-h-6 min-w-6 items-center justify-center rounded-full bg-[#2f7d5b] px-1.5 text-xs font-extrabold text-white">
                            {stat.correctChoice
                              .split('/')
                              .map((k) => {
                                const idx = CHOICE_KEYS_ABCD.indexOf(k);
                                return idx >= 0 ? getChoiceLabel(idx, config.choiceLabelType) : k;
                              })
                              .join('/')}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-[#1c573d]">
                        {stat.correctCount}
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-rose-500">
                        {stat.incorrectCount}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center justify-center gap-2">
                          {choiceKeys.map((cKey, cIdx) => {
                            const count = stat.choiceDistribution[cKey] || 0;
                            const acceptedSet = stat.correctChoice.split('/');
                            const isCorrect = stat.correctChoice === 'FREE' || acceptedSet.includes(cKey);
                            return (
                              <div
                                key={cKey}
                                className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${
                                  isCorrect
                                    ? 'border border-[#bfe0cd] bg-[#eaf5ef] font-extrabold text-[#1c573d]'
                                    : count > 0
                                      ? 'bg-[#f2f4ef] font-semibold text-[#4c5751]'
                                      : 'text-[#cbd5e1]'
                                }`}
                              >
                                <span>{getChoiceLabel(cIdx, config.choiceLabelType)}:</span>
                                <span className="font-mono">{count}</span>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-[#1f2924]">
                        {stat.difficultyIndex.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                            isTough
                              ? 'bg-rose-50 text-rose-700'
                              : isEasy
                                ? 'bg-[#eaf4ff] text-[#1d4ed8]'
                                : 'bg-[#f2f4ef] text-[#4c5751]'
                          }`}
                        >
                          {stat.difficultyLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
