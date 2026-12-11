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
  const instructions = escapePrintHtml(
    config.instructions?.trim() ||
      (questions.every((question) => question.type === 'single_choice')
        ? 'จงเลือกคำตอบที่ถูกต้องที่สุดเพียงข้อเดียว'
        : 'อ่านโจทย์แต่ละข้อและตอบตามรูปแบบของคำถาม'),
  );
  const isTwoCol = config.paperDetails?.columns === 2;
  const blank = '<span class="blank" aria-label="เว้นว่าง"></span>';
  const rawTotalPts = roundScoreTo2Decimals(
    questions.reduce((s, q) => s + (Number.isFinite(q.points) && q.points >= 0 ? q.points : 1), 0),
  );
  const effectiveMaxPts = computeEffectiveExamScore(
    rawTotalPts,
    rawTotalPts,
    config.scaledMaxScore,
  ).maxScore;
  const scoreSummaryText =
    effectiveMaxPts !== rawTotalPts
      ? `${effectiveMaxPts} คะแนน (คะแนนดิบ ${rawTotalPts})`
      : `${effectiveMaxPts} คะแนน`;

  const questionsHtml = questions
    .map((q) => {
      const isBonus = Boolean(config.bonusQuestions?.[q.number]);
      const promptText = escapePrintHtml(q.prompt || `ข้อที่ ${q.number}`);
      const choices = q.choices ?? [];
      const hasNewlineInChoices = choices.some((choice) => /[\r\n]/.test(choice));
      const maxChoiceLen = choices.reduce(
        (max, choice) => Math.max(max, choice.trim().length),
        0,
      );

      let choiceGridClass = 'choices--1';
      if (
        !includeAnswerKey &&
        !hasNewlineInChoices &&
        choices.length > 0 &&
        choices.length <= 4 &&
        maxChoiceLen <= (isTwoCol ? 8 : 14)
      ) {
        choiceGridClass = 'choices--4';
      } else if (!hasNewlineInChoices && maxChoiceLen <= (isTwoCol ? 18 : 36)) {
        choiceGridClass = 'choices--2';
      }

      const choicesHtml =
        (q.type === 'single_choice' || q.type === 'multiple_choice') && choices.length > 0
          ? `<div class="choices ${choiceGridClass}">${choices
              .map((c, cIdx) => {
                const lbl = escapePrintHtml(getChoiceDisplayLabel(config.choiceLabelType, cIdx));
                const code = normalizeChoiceKey(cIdx);
                const isAns =
                  includeAnswerKey &&
                  (q.type === 'single_choice'
                    ? (q.correctChoice || '').toUpperCase() === code
                    : (q.correctChoices || []).includes(code));
                return `<div class="choice${isAns ? ' is-correct' : ''}"><span class="lbl">${lbl}.</span><span class="choice-txt">${escapePrintHtml(c)}${isAns ? ' <strong class="tag">[เฉลย]</strong>' : ''}</span></div>`;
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
          <span class="q-prompt">${promptText} <span class="q-pts">(${Number.isFinite(q.points) && q.points >= 0 ? q.points : 1} คะแนน${isBonus && includeAnswerKey ? ' · แจกฟรี' : ''})</span></span>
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

  const continuationHeaderHtml = `<header class="continuation-header"><span><strong>${title}</strong> · ${subjectName}${unit ? ` · ${unit}` : ''}</span><span class="cont-tag">หน้าต่อ</span></header>`;
  const pageFooterHtml = `<footer class="page-footer"><span>${schoolName} · ${title}</span><span class="page-num"></span></footer>`;
  const fontOrigin =
    typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
      ? window.location.origin
      : '';

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}${includeAnswerKey ? ' (เฉลยครู)' : ''}</title>
<style>
  @font-face { font-family: 'TH Sarabun New'; font-style: normal; font-weight: 400; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun.ttf') format('truetype'); }
  @font-face { font-family: 'TH Sarabun New'; font-style: normal; font-weight: 700; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-Bold.ttf') format('truetype'); }
  @font-face { font-family: 'TH Sarabun New'; font-style: italic; font-weight: 400; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-Italic.ttf') format('truetype'); }
  @font-face { font-family: 'TH Sarabun New'; font-style: italic; font-weight: 700; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-BoldItalic.ttf') format('truetype'); }
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #fff;
    color: #151515;
    font: 15.5pt/1.28 'TH Sarabun New', 'TH SarabunPSK', 'Sarabun', Tahoma, sans-serif;
    word-break: normal;
    overflow-wrap: break-word;
    line-break: strict;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .screen-controls {
    position: sticky;
    top: 8px;
    z-index: 20;
    max-width: 210mm;
    margin: 0 auto 12px;
    padding: 8px 12px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.94);
    border: 1px solid #d7e0d8;
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.08);
    backdrop-filter: blur(6px);
    font-family: system-ui, -apple-system, 'Anuphan', sans-serif;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .page-status {
    font-size: 12.5px;
    font-weight: 700;
    color: #1f2924;
  }
  .screen-controls button {
    background: #2f7d5b;
    color: #fff;
    border: 0;
    border-radius: 9px;
    padding: 8px 16px;
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
  }
  .screen-controls button:hover { filter: brightness(1.06); }

  #q-source-pool {
    position: fixed;
    left: -99999px;
    top: 0;
    width: 180mm;
    visibility: hidden;
    pointer-events: none;
  }

  .pages-root {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    overflow-x: auto;
  }

  .a4-sheet {
    width: 210mm;
    height: 297mm;
    padding: 13mm 15mm 12mm;
    background: #fff;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    break-after: page;
    page-break-after: always;
    position: relative;
    flex-shrink: 0;
  }
  .a4-sheet:last-child {
    break-after: auto;
    page-break-after: auto;
  }

  .paper-header {
    margin-bottom: 3.5mm;
    padding-bottom: 2.5mm;
    border-bottom: 1px solid #666;
    flex-shrink: 0;
  }
  .heading {
    text-align: center;
    border-bottom: 1px solid #222;
    padding-bottom: 2.5mm;
    margin-bottom: 2.5mm;
  }
  .school { margin: 0 0 0.8mm; font-size: 18pt; font-weight: 700; }
  .title { margin: 0; font-size: 22pt; line-height: 1.15; font-weight: 700; }
  .paper-kind { margin: 1mm 0 0; font-size: 14.5pt; color: #334155; font-weight: 700; }

  .meta { display: flex; flex-direction: column; gap: 1mm; margin: 0; font-size: 14.5pt; line-height: 1.24; }
  .meta-row-top {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
    gap: 1mm 5mm;
  }
  .meta-row-topic {
    display: flex;
    gap: 2mm;
    align-items: baseline;
    min-width: 0;
  }
  .meta-stats {
    display: grid;
    grid-template-columns: auto minmax(28mm, 1fr) auto;
    gap: 1.5mm 5mm;
    align-items: baseline;
  }
  .meta-pair {
    display: flex;
    gap: 2mm;
    align-items: baseline;
    min-width: 0;
  }
  .meta-nowrap { white-space: nowrap; }
  .meta dt, .field strong { flex-shrink: 0; font-weight: 700; }
  .meta dd { flex: 1; margin: 0; min-width: 0; }
  .blank {
    display: block;
    width: 100%;
    height: 1em;
    border-bottom: 0.75pt dotted #555;
    transform: translateY(-0.08em);
  }
  .student-bar {
    display: grid;
    grid-template-columns: minmax(0, 2.7fr) minmax(0, 1.2fr) minmax(0, 0.9fr);
    gap: 3mm;
    margin-top: 2.2mm;
    padding: 1.5mm 0;
    border-block: 0.8pt solid #777;
    font-size: 14.5pt;
    line-height: 1.24;
  }
  .field { display: flex; gap: 2mm; align-items: baseline; min-width: 0; }
  .field .blank { flex: 1; }
  .instructions { margin: 2mm 0 0; white-space: pre-line; font-size: 14.5pt; line-height: 1.24; }

  .continuation-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 4mm;
    padding-bottom: 1.8mm;
    margin-bottom: 3mm;
    border-bottom: 0.75pt solid #888;
    font-size: 13.5pt;
    color: #334155;
    flex-shrink: 0;
  }
  .cont-tag {
    font-size: 12.5pt;
    font-weight: 700;
    color: #475569;
    white-space: nowrap;
  }

  .page-body {
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
    position: relative;
  }
  .page-body--one {
    display: flex;
    flex-direction: column;
  }
  .page-body--two {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: minmax(0, 1fr);
    column-gap: 9mm;
  }
  .page-body--two::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 0.5pt;
    background: #cbd5e1;
    transform: translateX(-0.25pt);
    pointer-events: none;
  }
  .page-body--single-filled::before { display: none; }

  .page-col {
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  .page-body--one .page-col {
    flex: 1 1 0;
  }

  .page-footer {
    margin-top: 2.5mm;
    padding-top: 1.5mm;
    border-top: 0.5pt solid #cbd5e1;
    font-size: 12.5pt;
    color: #555;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 4mm;
    flex-shrink: 0;
  }
  .page-footer .page-num { white-space: nowrap; font-weight: 700; }

  .q-item {
    break-inside: avoid;
    page-break-inside: avoid;
    padding-bottom: 3mm;
  }
  .page-body--two .q-item {
    font-size: 14.5pt;
    line-height: 1.24;
    padding-bottom: 2.2mm;
  }
  .q-head {
    display: grid;
    grid-template-columns: 7mm minmax(0, 1fr);
    font-weight: 700;
  }
  .q-prompt { white-space: pre-line; min-width: 0; }
  .q-pts {
    display: inline-block;
    font-weight: 400;
    font-size: 13pt;
    white-space: nowrap;
    color: #334155;
  }
  .q-figure {
    margin: 2mm 0 2.5mm;
    text-align: center;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .q-figure img {
    display: block;
    margin: 0 auto;
    max-width: 100%;
    max-height: 86mm;
    height: auto;
    object-fit: contain;
    border-radius: 3px;
    border: 0.4pt solid #dce3dc;
    background: #fff;
  }
  .page-body--two .q-figure img { max-height: 54mm; }
  .q-figure figcaption {
    margin-top: 1mm;
    font-size: 13pt;
    color: #475569;
    text-align: center;
  }

  .choices {
    display: grid;
    gap: 0.5mm 4mm;
    margin: 0.8mm 0 0 7mm;
  }
  .choices--4 { grid-template-columns: repeat(4, minmax(0, 1fr)); column-gap: 2.5mm; }
  .choices--2 { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 4mm; }
  .choices--1 { grid-template-columns: minmax(0, 1fr); }
  .page-body--two .choices { column-gap: 2.5mm; }
  .page-body--two .choices--4 { column-gap: 1.5mm; }

  .choice {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 1.2mm;
    align-items: baseline;
    min-width: 0;
  }
  .choice-txt { min-width: 0; }
  .choice.is-correct, .lbl, .key-note { font-weight: 700; }
  .tag, .key-note { font-size: 13.5pt; }
  .lines { margin: 0.8mm 0 0 7mm; }
  .answer-line { min-height: 8mm; border-bottom: 0.7px dotted #555; padding-top: 1mm; }

  .answer-summary { width: 100%; }
  .answer-summary h3 {
    font-size: 17pt;
    margin: 0 0 2.5mm;
    padding-bottom: 1.5mm;
    border-bottom: 1px solid #555;
  }
  .key-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 1.5mm;
  }
  .key-cell {
    display: flex;
    justify-content: space-between;
    gap: 1mm;
    border: 1px solid #aaa;
    padding: 1mm 2mm;
    font-size: 13.5pt;
    break-inside: avoid;
  }
  .key-cell > span { white-space: nowrap; }

  @media screen {
    body { padding: 14px 12px 28px; background: #e6ebe7; }
    .a4-sheet {
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.14);
      border-radius: 2px;
    }
  }
  @media print {
    body { background: #fff; padding: 0; }
    .screen-controls, #q-source-pool { display: none !important; }
    .pages-root { display: block; gap: 0; overflow: visible; }
    .a4-sheet {
      height: 296.5mm;
      margin: 0;
      box-shadow: none;
      border-radius: 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
  }
</style>
</head>
<body>
<div class="screen-controls">
  <span id="page-status" class="page-status">กำลังจัดหน้า A4 อัตโนมัติ…</span>
  <button type="button" onclick="window.print()">สั่งพิมพ์ / บันทึกเป็น PDF</button>
</div>

<div id="pages-root" class="pages-root"></div>

<div id="q-source-pool" aria-hidden="true">
  <header class="paper-header">
    <div class="heading">
      <p class="school">${schoolName}</p>
      <h1 class="title">${title}</h1>
      ${includeAnswerKey ? '<p class="paper-kind">ฉบับเฉลยสำหรับครูผู้สอน</p>' : ''}
    </div>
    <dl class="meta">
      <div class="meta-row-top">
        <div class="meta-pair"><dt>รายวิชา</dt><dd>${subjectName}</dd></div>
        <div class="meta-pair"><dt>หน่วยที่สอบ</dt><dd>${unit || blank}</dd></div>
      </div>
      <div class="meta-row-topic"><dt>เรื่อง</dt><dd>${topic || blank}</dd></div>
      <div class="meta-stats">
        <div class="meta-pair meta-nowrap"><dt>จำนวนข้อ</dt><dd>${questions.length} ข้อ</dd></div>
        <div class="meta-pair"><dt>เวลาสอบ</dt><dd>${time || blank}</dd></div>
        <div class="meta-pair meta-nowrap"><dt>คะแนนเต็ม</dt><dd>${scoreSummaryText}</dd></div>
      </div>
    </dl>
    ${
      includeAnswerKey
        ? ''
        : `<div class="student-bar">
      <span class="field"><strong>ชื่อ–สกุล</strong>${blank}</span>
      <span class="field"><strong>ชั้น/ห้อง</strong>${blank}</span>
      <span class="field"><strong>เลขที่</strong>${blank}</span>
    </div>`
    }
    <p class="instructions"><strong>คำชี้แจง</strong> ${instructions}</p>
  </header>
  <div id="q-source-items">${questionsHtml}</div>
  ${answerTableHtml}
</div>

<template id="tpl-cont-header">${continuationHeaderHtml}</template>
<template id="tpl-footer">${pageFooterHtml}</template>

<script>
(function () {
  var isTwoCol = ${isTwoCol ? 'true' : 'false'};
  var SAFETY_PX = 6;

  function waitWithTimeout(promise, ms) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = window.setTimeout(function () {
        if (!settled) { settled = true; resolve(); }
      }, ms);
      Promise.resolve(promise).then(function () {
        if (!settled) { settled = true; window.clearTimeout(timer); resolve(); }
      }).catch(function () {
        if (!settled) { settled = true; window.clearTimeout(timer); resolve(); }
      });
    });
  }

  function waitForImages(container) {
    var imgs = Array.prototype.slice.call(container.querySelectorAll('img'));
    if (!imgs.length) return Promise.resolve();
    return waitWithTimeout(
      Promise.all(imgs.map(function (img) {
        if (img.complete) return Promise.resolve();
        return new Promise(function (res) {
          img.addEventListener('load', res, { once: true });
          img.addEventListener('error', res, { once: true });
        });
      })),
      3500
    );
  }

  function createSheet(pagesRoot, firstHeaderEl, isFirstPage, forceSingleCol) {
    var sheet = document.createElement('section');
    sheet.className = 'a4-sheet';

    if (isFirstPage && firstHeaderEl) {
      sheet.appendChild(firstHeaderEl);
    } else {
      var contTpl = document.getElementById('tpl-cont-header');
      if (contTpl && contTpl.content) {
        sheet.appendChild(contTpl.content.cloneNode(true));
      }
    }

    var useTwo = isTwoCol && !forceSingleCol;
    var body = document.createElement('div');
    body.className = 'page-body ' + (useTwo ? 'page-body--two' : 'page-body--one');

    var cols = [];
    var colCount = useTwo ? 2 : 1;
    for (var i = 0; i < colCount; i += 1) {
      var col = document.createElement('div');
      col.className = 'page-col';
      body.appendChild(col);
      cols.push(col);
    }
    sheet.appendChild(body);

    var footerTpl = document.getElementById('tpl-footer');
    if (footerTpl && footerTpl.content) {
      sheet.appendChild(footerTpl.content.cloneNode(true));
    }

    pagesRoot.appendChild(sheet);
    return { sheet: sheet, body: body, cols: cols };
  }

  function paginateExamPaper() {
    var pool = document.getElementById('q-source-pool');
    var pagesRoot = document.getElementById('pages-root');
    if (!pool || !pagesRoot) return;

    var headerEl = pool.querySelector('.paper-header');
    var qContainer = document.getElementById('q-source-items');
    var qItems = qContainer ? Array.prototype.slice.call(qContainer.children) : [];
    var answerSummaryEl = pool.querySelector('.answer-summary');

    pagesRoot.innerHTML = '';
    var sheets = [];

    var current = createSheet(pagesRoot, headerEl, true, false);
    sheets.push(current);
    var activeColIdx = 0;
    var maxColHeight = Math.max(80, Math.floor(current.body.clientHeight) - SAFETY_PX);

    for (var i = 0; i < qItems.length; i += 1) {
      var item = qItems[i];
      var activeCol = current.cols[activeColIdx];
      activeCol.appendChild(item);

      if (activeCol.scrollHeight > maxColHeight && activeCol.children.length > 1) {
        activeCol.removeChild(item);

        if (isTwoCol && activeColIdx === 0 && current.cols[1]) {
          activeColIdx = 1;
          current.cols[1].appendChild(item);
          if (current.cols[1].scrollHeight > maxColHeight && current.cols[1].children.length > 1) {
            current.cols[1].removeChild(item);
            current = createSheet(pagesRoot, null, false, false);
            sheets.push(current);
            activeColIdx = 0;
            maxColHeight = Math.max(80, Math.floor(current.body.clientHeight) - SAFETY_PX);
            current.cols[0].appendChild(item);
          }
        } else {
          current = createSheet(pagesRoot, null, false, false);
          sheets.push(current);
          activeColIdx = 0;
          maxColHeight = Math.max(80, Math.floor(current.body.clientHeight) - SAFETY_PX);
          current.cols[0].appendChild(item);
        }
      }
    }

    // Hide center vertical divider if last 2-column page only used left column
    if (isTwoCol && current.cols[1] && current.cols[1].children.length === 0) {
      current.body.classList.add('page-body--single-filled');
    }

    // Append Teacher Answer Key summary on dedicated clean A4 page(s)
    if (answerSummaryEl) {
      var cells = Array.prototype.slice.call(answerSummaryEl.querySelectorAll('.key-cell'));
      var keySheet = createSheet(pagesRoot, null, false, true);
      sheets.push(keySheet);
      var keyMaxH = Math.max(80, Math.floor(keySheet.body.clientHeight) - SAFETY_PX);

      keySheet.cols[0].appendChild(answerSummaryEl);
      var currentGrid = answerSummaryEl.querySelector('.key-grid');

      if (keySheet.cols[0].scrollHeight > keyMaxH && currentGrid && cells.length > 1) {
        var overflowCells = [];
        while (keySheet.cols[0].scrollHeight > keyMaxH && currentGrid.children.length > 1) {
          var lastCell = currentGrid.lastElementChild;
          if (!lastCell) break;
          currentGrid.removeChild(lastCell);
          overflowCells.unshift(lastCell);
        }

        while (overflowCells.length > 0) {
          var extraSheet = createSheet(pagesRoot, null, false, true);
          sheets.push(extraSheet);
          var extraMaxH = Math.max(80, Math.floor(extraSheet.body.clientHeight) - SAFETY_PX);

          var wrap = document.createElement('div');
          wrap.className = 'answer-summary';
          var heading = document.createElement('h3');
          heading.textContent = 'ตารางเฉลยสำหรับครูผู้สอน (ต่อ)';
          var grid = document.createElement('div');
          grid.className = 'key-grid';
          wrap.appendChild(heading);
          wrap.appendChild(grid);
          extraSheet.cols[0].appendChild(wrap);

          while (overflowCells.length > 0) {
            var nextCell = overflowCells[0];
            grid.appendChild(nextCell);
            if (extraSheet.cols[0].scrollHeight > extraMaxH && grid.children.length > 1) {
              grid.removeChild(nextCell);
              break;
            }
            overflowCells.shift();
          }
        }
      }
    }

    var totalPages = sheets.length;
    for (var p = 0; p < totalPages; p += 1) {
      var pageNumEl = sheets[p].sheet.querySelector('.page-num');
      if (pageNumEl) {
        pageNumEl.textContent = 'หน้า ' + (p + 1) + ' / ' + totalPages;
      }
    }

    var statusEl = document.getElementById('page-status');
    if (statusEl) {
      statusEl.textContent = 'จัดหน้าอัตโนมัติ ' + totalPages + ' หน้า (A4) · ไม่ตัดแยกข้อ';
    }

    if (pool.parentNode) {
      pool.parentNode.removeChild(pool);
    }
  }

  function run() {
    var pool = document.getElementById('q-source-pool');
    if (!pool) return;
    var fontsReady = document.fonts
      ? waitWithTimeout(
          Promise.all([
            document.fonts.load('400 15pt "TH Sarabun New"'),
            document.fonts.load('700 15pt "TH Sarabun New"'),
            document.fonts.ready,
          ]),
          1800
        )
      : Promise.resolve();
    Promise.all([fontsReady, waitForImages(pool)]).then(function () {
      window.requestAnimationFrame(paginateExamPaper);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
</script>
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
    `<!doctype html><html lang="th"><head><meta charset="utf-8" /><title>กำลังเตรียมพิมพ์ชุดข้อสอบ...</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:'TH Sarabun New','TH SarabunPSK','Sarabun',Tahoma,sans-serif;font-size:16pt;background:#f4f7f5;color:#1f2924;}.box{padding:24px 32px;border-radius:16px;background:#fff;border:1px solid #dce5dc;text-align:center;font-weight:700;}</style></head><body><div class="box">กำลังโหลดภาพประกอบข้อสอบ (.webp) สำหรับพิมพ์…</div></body></html>`,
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
