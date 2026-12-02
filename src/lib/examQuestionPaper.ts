import type { AnswerSheetConfig, ExamQuestionItem } from '../types/omr';
import { resolveQuestionImagesForPrint } from './examQuestionImages';
import { computeEffectiveExamScore, roundScoreTo2Decimals } from './examReadiness';
import { getChoiceDisplayLabel, normalizeChoiceKey } from './hybridExamService';

function escapePrintHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizePrintImageSrc(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  return '';
}

export function getExamUnitFromTitle(title: string): string {
  const unit = title?.match(/หน่วย(?:การเรียนรู้)?(?:ที่)?\s*([0-9๐-๙]+)(?=$|[^0-9๐-๙])/);
  return unit ? `หน่วยที่ ${unit[1]}` : '';
}

export function buildQuestionPaperHtml(
  config: AnswerSheetConfig,
  questions: ExamQuestionItem[],
  includeAnswerKey: boolean,
  resolvedImages?: Record<string, string>,
): string {
  const schoolName = escapePrintHtml(config.schoolName || 'โรงเรียน ClassCare 360');
  const title = escapePrintHtml(config.title?.trim() || 'แบบทดสอบ');
  const subjectName = escapePrintHtml(
    [config.subjectName?.trim() || 'รายวิชาทั่วไป', config.subjectCode?.trim()].filter(Boolean).join(' · '),
  );
  const topic = escapePrintHtml(config.paperDetails?.topic?.trim() || '');
  const unit = escapePrintHtml((config.paperDetails?.unit ?? getExamUnitFromTitle(config.title)).trim());
  const duration = config.paperDetails?.durationMinutes ?? 0;
  const time = Number.isSafeInteger(duration) && duration > 0 ? `${duration} นาที` : '';
  const instructions = escapePrintHtml(config.instructions?.trim() || (
    questions.every((question) => question.type === 'single_choice')
      ? 'จงเลือกคำตอบที่ถูกต้องที่สุดเพียงข้อเดียว'
      : 'อ่านโจทย์แต่ละข้อและตอบตามรูปแบบของคำถาม'
  ));
  const questionLayout = config.paperDetails?.columns === 2 ? ' question-list--two' : '';
  const blank = '<span class="blank" aria-label="เว้นว่าง"></span>';
  const rawTotalPts = roundScoreTo2Decimals(
    questions.reduce((s, q) => s + (Number.isFinite(q.points) && q.points >= 0 ? q.points : 1), 0),
  );
  const effectiveMaxPts = computeEffectiveExamScore(
    rawTotalPts,
    rawTotalPts,
    config.scaledMaxScore,
  ).maxScore;
  const scoreSummaryText = effectiveMaxPts !== rawTotalPts
    ? `${effectiveMaxPts} คะแนน (คะแนนดิบ ${rawTotalPts})`
    : `${effectiveMaxPts} คะแนน`;

  const questionsHtml = questions
    .map((q) => {
      const isBonus = Boolean(config.bonusQuestions?.[q.number]);
      const promptText = escapePrintHtml(q.prompt || `ข้อที่ ${q.number}`);
      const choices = q.choices ?? [];
      const compactChoices = !includeAnswerKey && choices.every((choice) => /^[0-9๐-๙.,%+−×÷ /-]{1,9}$/.test(choice.trim()));
      const choicesHtml =
        (q.type === 'single_choice' || q.type === 'multiple_choice') && choices.length > 0
          ? `<div class="choices${compactChoices ? ' choices--compact' : ''}">${choices
              .map((c, cIdx) => {
                const lbl = escapePrintHtml(getChoiceDisplayLabel(config.choiceLabelType, cIdx));
                const code = normalizeChoiceKey(cIdx);
                const isAns =
                  includeAnswerKey &&
                  (q.type === 'single_choice'
                    ? (q.correctChoice || '').toUpperCase() === code
                    : (q.correctChoices || []).includes(code));
                return `<div class="choice${isAns ? ' is-correct' : ''}"><span class="lbl">${lbl}.</span><span>${escapePrintHtml(c)}${isAns ? ' <strong class="tag">[เฉลย]</strong>' : ''}</span></div>`;
              })
              .join('')}</div>`
          : q.type === 'short_answer'
            ? `<div class="lines"><div class="answer-line">คำตอบ</div>${
                includeAnswerKey && q.acceptedTextAnswers?.length
                  ? `<div class="key-note">เฉลย: ${escapePrintHtml(q.acceptedTextAnswers.join(' / '))}</div>`
                  : ''
              }</div>`
            : `<div class="lines"><div class="answer-line"></div><div class="answer-line"></div></div>`;

      const imgSrc = sanitizePrintImageSrc(resolvedImages?.[q.id] || q.imageUrl);
      const widthPct = Math.max(25, Math.min(100, Math.round(q.imageWidthPercent ?? 65)));
      const captionText = q.imageCaption?.trim() || '';
      const figureHtml = imgSrc
        ? `<figure class="q-figure"><img src="${imgSrc}" style="width:${widthPct}%" alt="ภาพประกอบข้อ ${escapePrintHtml(String(q.number))}" />${
            captionText ? `<figcaption>${escapePrintHtml(captionText)}</figcaption>` : ''
          }</figure>`
        : '';

      return `<div class="q-item">
        <div class="q-head">
          <span class="q-num">${escapePrintHtml(String(q.number))}.</span>
          <span class="q-prompt">${promptText}<span class="q-pts">(${Number.isFinite(q.points) && q.points >= 0 ? q.points : 1} คะแนน${isBonus && includeAnswerKey ? ' · แจกฟรี' : ''})</span></span>
        </div>
        ${figureHtml}
        ${choicesHtml}
      </div>`;
    })
    .join('');

  const answerTableHtml = includeAnswerKey
    ? `<div class="answer-summary">
        <h3>ตารางเฉลยสำหรับครูผู้สอน</h3>
        <div class="key-grid">
          ${questions
            .map((q) => {
              const isBonus = Boolean(config.bonusQuestions?.[q.number]);
              let keyLabel = '-';
              if (isBonus) {
                keyLabel = 'ฟรี';
              } else if (q.type === 'single_choice' && q.correctChoice) {
                const idx = ['A', 'B', 'C', 'D', 'E'].indexOf(q.correctChoice.toUpperCase());
                keyLabel = idx >= 0 ? getChoiceDisplayLabel(config.choiceLabelType, idx) : q.correctChoice;
              } else if (q.type === 'multiple_choice' && q.correctChoices?.length) {
                keyLabel = q.correctChoices
                  .map((k) => {
                    const idx = ['A', 'B', 'C', 'D', 'E'].indexOf(k.toUpperCase());
                    return idx >= 0 ? getChoiceDisplayLabel(config.choiceLabelType, idx) : k;
                  })
                  .join(',');
              } else if (q.type === 'short_answer' && q.acceptedTextAnswers?.length) {
                keyLabel = q.acceptedTextAnswers[0];
              } else if (q.type === 'essay') {
                keyLabel = 'อัตนัย';
              }
              return `<div class="key-cell"><span>ข้อ ${escapePrintHtml(String(q.number))}</span><strong>${escapePrintHtml(keyLabel)}</strong></div>`;
            })
            .join('')}
        </div>
      </div>`
    : '';

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}${includeAnswerKey ? ' (เฉลยครู)' : ''}</title>
<style>
  @page { size: A4 portrait; margin: 15mm 16mm 17mm; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: #151515; font: 11pt/1.45 'Sarabun', 'Noto Sans Thai', Tahoma, sans-serif; }
  .paper { width: 100%; overflow-wrap: anywhere; }
  .paper-header { break-inside: avoid; margin-bottom: 4mm; padding-bottom: 2.5mm; border-bottom: 1px solid #777; }
  .heading { text-align: center; border-bottom: 1px solid #222; padding-bottom: 3mm; margin-bottom: 2.5mm; }
  .school { margin: 0 0 1mm; font-size: 13pt; font-weight: 700; }
  .title { margin: 0; font-size: 18pt; line-height: 1.35; }
  .paper-kind { margin: 1mm 0 0; font-size: 11pt; }
  .meta { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 1mm 4mm; margin: 0; }
  .meta div { grid-column: span 2; display: flex; gap: 2mm; align-items: baseline; min-width: 0; }
  .meta .half { grid-column: span 3; }
  .meta .wide { grid-column: 1 / -1; }
  .meta dt, .field strong { flex-shrink: 0; font-weight: 700; }
  .meta dd { flex: 1; margin: 0; min-width: 0; }
  .blank { display: block; width: 100%; height: 1.35em; border-bottom: 0.7px dotted #444; }
  .student-bar { display: grid; grid-template-columns: minmax(0, 2.8fr) minmax(0, 1.3fr) minmax(0, 1fr); gap: 3mm; margin-top: 3mm; padding: 2mm 0; border-block: 1px solid #777; }
  .field { display: flex; gap: 2mm; align-items: baseline; min-width: 0; }
  .field .blank { flex: 1; }
  .instructions { margin: 3mm 0 0; white-space: pre-line; }
  .question-list--two { column-count: 2; column-gap: 9mm; column-rule: 0.5pt solid #b0b0b0; column-fill: balance; }
  .q-item { break-inside: avoid; padding-bottom: 3.5mm; }
  .question-list:not(.question-list--two) .q-item { contain: paint; }
  .question-list--two .q-item { line-height: 1.34; padding-bottom: 2.3mm; }
  .q-head { display: grid; grid-template-columns: 7mm minmax(0, 1fr); break-after: avoid; font-weight: 700; }
  .q-prompt { white-space: pre-line; }
  .q-pts { font-weight: 400; font-size: 10pt; white-space: nowrap; margin-left: 1.5mm; }
  .q-figure { margin: 2mm 0 2.5mm 7mm; break-inside: avoid; page-break-inside: avoid; }
  .q-figure img { display: block; max-width: 100%; max-height: 92mm; height: auto; object-fit: contain; border-radius: 3px; border: 0.4pt solid #dce3dc; background: #fff; }
  .question-list--two .q-figure { margin-left: 0; }
  .question-list--two .q-figure img { max-height: 58mm; }
  .q-figure figcaption { margin-top: 1mm; font-size: 9.5pt; color: #475569; }
  .choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.5mm 5mm; margin: 1mm 0 0 7mm; }
  .question-list--two .choices { column-gap: 3mm; }
  .question-list--two .choices--compact { grid-template-columns: repeat(auto-fit, minmax(14mm, 1fr)); column-gap: 2mm; }
  .choice { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 1.5mm; }
  .choice.is-correct, .lbl, .key-note { font-weight: 700; }
  .tag, .key-note { font-size: 10pt; }
  .lines { margin: 1mm 0 0 7mm; }
  .answer-line { min-height: 8mm; border-bottom: 0.7px dotted #555; padding-top: 1mm; }
  .answer-summary { break-before: page; }
  .answer-summary h3 { font-size: 13pt; margin: 0 0 2.5mm; padding-bottom: 1.5mm; border-bottom: 1px solid #555; }
  .key-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 1.5mm; }
  .key-cell { display: flex; justify-content: space-between; gap: 1mm; border: 1px solid #aaa; padding: 1mm 2mm; font-size: 10pt; break-inside: avoid; }
  .key-cell > span { white-space: nowrap; }
  .screen-controls { text-align: right; max-width: 210mm; margin: 0 auto 10px; }
  .screen-controls button { background: #2f7d5b; color: #fff; border: 0; border-radius: 8px; padding: 9px 16px; font: inherit; font-weight: 700; cursor: pointer; }
  @media screen {
    body { padding: 12px; background: #edf0ee; }
    .paper { max-width: 210mm; min-height: 297mm; margin: 0 auto; padding: min(7vw, 15mm) min(6vw, 16mm) 17mm; background: #fff; box-shadow: 0 1px 5px #0002; }
  }
  @media screen and (max-width: 540px) {
    .meta, .key-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .meta div, .meta .half { grid-column: span 1; }
    .student-bar { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .student-bar .field:first-child { grid-column: 1 / -1; }
    .question-list--two { column-gap: 5mm; }
    .question-list--two .choices { grid-template-columns: minmax(0, 1fr); }
    .question-list--two .choices--compact { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media print { .screen-controls { display: none; } }
</style>
</head>
<body>
<div class="screen-controls"><button type="button" onclick="window.print()">สั่งพิมพ์ / บันทึกเป็น PDF</button></div>
<main class="paper">
  <header class="paper-header">
    <div class="heading">
      <p class="school">${schoolName}</p>
      <h1 class="title">${title}</h1>
      ${includeAnswerKey ? '<p class="paper-kind">ฉบับเฉลยสำหรับครูผู้สอน</p>' : ''}
    </div>
    <dl class="meta">
      <div class="half"><dt>รายวิชา</dt><dd>${subjectName}</dd></div>
      <div class="half"><dt>หน่วยที่สอบ</dt><dd>${unit || blank}</dd></div>
      <div class="wide"><dt>เรื่อง</dt><dd>${topic || blank}</dd></div>
      <div><dt>จำนวนข้อ</dt><dd>${questions.length} ข้อ</dd></div>
      <div><dt>เวลาสอบ</dt><dd>${time || blank}</dd></div>
      <div><dt>คะแนนเต็ม</dt><dd>${scoreSummaryText}</dd></div>
    </dl>
    ${includeAnswerKey ? '' : `<div class="student-bar">
      <span class="field"><strong>ชื่อ–สกุล</strong>${blank}</span>
      <span class="field"><strong>ชั้น/ห้อง</strong>${blank}</span>
      <span class="field"><strong>เลขที่</strong>${blank}</span>
    </div>`}
    <p class="instructions"><strong>คำชี้แจง</strong> ${instructions}</p>
  </header>
  <div class="question-list${questionLayout}">${questionsHtml}</div>
  ${answerTableHtml}
</main>
</body>
</html>`;
}

export function openQuestionPaper(
  config: AnswerSheetConfig,
  questions: ExamQuestionItem[],
  includeAnswerKey: boolean,
  workspaceId?: string | null,
): boolean {
  const printWindow = window.open('', '_blank', 'width=900,height=1040');
  if (!printWindow) return false;

  const hasCloudImages = questions.some((q) => Boolean(q.imageFileId));
  if (!hasCloudImages) {
    printWindow.document.open();
    printWindow.document.write(buildQuestionPaperHtml(config, questions, includeAnswerKey));
    printWindow.document.close();
    return true;
  }

  printWindow.document.open();
  printWindow.document.write(
    `<!doctype html><html lang="th"><head><meta charset="utf-8" /><title>กำลังเตรียมพิมพ์ชุดข้อสอบ...</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:'Sarabun',sans-serif;background:#f4f7f5;color:#1f2924;}.box{padding:24px 32px;border-radius:16px;background:#fff;border:1px solid #dce5dc;text-align:center;font-weight:700;}</style></head><body><div class="box">กำลังโหลดภาพประกอบข้อสอบ (.webp) สำหรับพิมพ์…</div></body></html>`,
  );
  printWindow.document.close();

  void resolveQuestionImagesForPrint(workspaceId, questions)
    .then((resolvedImages) => {
      if (printWindow.closed) return;
      printWindow.document.open();
      printWindow.document.write(
        buildQuestionPaperHtml(config, questions, includeAnswerKey, resolvedImages),
      );
      printWindow.document.close();
    })
    .catch(() => {
      if (printWindow.closed) return;
      printWindow.document.open();
      printWindow.document.write(buildQuestionPaperHtml(config, questions, includeAnswerKey));
      printWindow.document.close();
    });

  return true;
}
