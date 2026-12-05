#!/usr/bin/env node
/**
 * 작업 결과를 단독 HTML 리포트로 만든다.
 *
 * 대화창의 결과는 스크롤 위로 사라진다. 남에게 보내거나 나중에 다시 볼 것은 파일이어야 한다.
 * 그래서 외부 참조를 하나도 두지 않는다 — CSS도 안에 넣고, 폰트도 시스템 폰트만 쓴다.
 * 인터넷 없이 더블클릭만으로 열려야 하고, 그대로 첨부해 보낼 수 있어야 한다.
 *
 * 사용법:
 *   node build-report.mjs <입력 JSON> [출력 HTML]
 *
 * 입력 JSON은 아래 모양이며 전부 선택 사항이다. 있는 것만 렌더한다.
 *
 * {
 *   "title":    "리포트 제목",
 *   "kind":     "site" | "youtube" | "article",
 *   "summary":  "한 줄 요약",
 *   "scores":   [{ "label": "SEO 점수", "value": 79, "note": "B등급" }],
 *   "issues":   [{ "rule": "H1_MISSING", "detail": "...", "why": "...", "how": "...", "effort": "쉬움" }],
 *   "axes":     [{ "label": "질문에 답하는가", "verdict": "O|△|X", "evidence": "원문 인용" }],
 *   "body":     "작성하거나 고친 글 본문",
 *   "unverified": ["원비", "정원"],
 *   "checks":   [{ "name": "지어낸 수치", "result": "0건", "ok": true }],
 *   "skipped":  [{ "what": "CSR/SSR 판별", "reason": "브라우저 필요" }]
 * }
 *
 * 원본: apps/web의 jobs/[id]/export, articles/[id]/export 라우트
 */
import { readFileSync, writeFileSync } from 'node:fs';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const KIND_LABELS = {
  site: '사이트 진단',
  youtube: '유튜브 진단',
  article: '글 진단·작성',
};

/** 값이 없으면 그 절을 통째로 빼는 편이 낫다. 빈 상자가 늘어서면 결과가 부실해 보인다. */
const section = (heading, inner) => (inner ? `<section><h2>${esc(heading)}</h2>${inner}</section>` : '');

function scoresHtml(scores) {
  if (!scores?.length) return '';
  const cards = scores
    .map(
      (s) => `<div class="score-card">
      <div class="label">${esc(s.label)}</div>
      <div class="num">${esc(s.value)}</div>
      ${s.note ? `<div class="note">${esc(s.note)}</div>` : ''}
    </div>`,
    )
    .join('');
  return `<div class="scores">${cards}</div>`;
}

function issuesHtml(issues) {
  if (!issues?.length) return '';
  const rows = issues
    .map(
      (i) => `<li>
      <div class="issue-head"><code>${esc(i.rule)}</code>${i.effort ? `<span class="effort">난이도 ${esc(i.effort)}</span>` : ''}</div>
      ${i.detail ? `<p class="detail">${esc(i.detail)}</p>` : ''}
      ${i.why ? `<p><strong>왜</strong> ${esc(i.why)}</p>` : ''}
      ${i.how ? `<p><strong>어떻게</strong> ${esc(i.how)}</p>` : ''}
    </li>`,
    )
    .join('');
  return `<ol class="issues">${rows}</ol>`;
}

const VERDICT_CLASS = { O: 'ok', '△': 'warn', X: 'bad' };

function axesHtml(axes) {
  if (!axes?.length) return '';
  const rows = axes
    .map(
      (a) => `<li>
      <span class="mark ${VERDICT_CLASS[a.verdict] ?? ''}">${esc(a.verdict)}</span>
      <div>
        <strong>${esc(a.label)}</strong>
        ${a.evidence ? `<p class="detail">${esc(a.evidence)}</p>` : ''}
      </div>
    </li>`,
    )
    .join('');
  return `<ul class="axes">${rows}</ul>`;
}

function listHtml(items, className) {
  if (!items?.length) return '';
  return `<ul class="${className}">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
}

function checksHtml(checks) {
  if (!checks?.length) return '';
  const rows = checks
    .map(
      (c) => `<li class="${c.ok ? 'ok' : 'bad'}">
      <strong>${esc(c.name)}</strong> — ${esc(c.result)}
    </li>`,
    )
    .join('');
  return `<ul class="checks">${rows}</ul>`;
}

function skippedHtml(skipped) {
  if (!skipped?.length) return '';
  const rows = skipped
    .map((s) => `<li><strong>${esc(s.what)}</strong> — ${esc(s.reason)}</li>`)
    .join('');
  return `<ul class="skipped">${rows}</ul>`;
}

export function buildReport(data) {
  const title = data.title || 'SEOGEO 리포트';
  const kind = KIND_LABELS[data.kind] ?? 'SEOGEO';
  const when = new Date().toLocaleString('ko-KR');

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — SEOGEO 리포트</title>
<style>
  body { font-family: -apple-system, "Segoe UI", "Noto Sans KR", sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; color: #111827; line-height: 1.7; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  .meta { color: #6b7280; font-size: 13px; margin-bottom: 24px; }
  .summary { font-size: 16px; background: #f9fafb; border-left: 3px solid #2563eb; padding: 12px 16px; margin-bottom: 24px; }
  .scores { display: flex; gap: 16px; margin-bottom: 24px; flex-wrap: wrap; }
  .score-card { flex: 1; min-width: 140px; border: 1px solid #e5e7eb; border-radius: 12px; padding: 18px; text-align: center; }
  .score-card .label { font-size: 13px; color: #6b7280; }
  .score-card .num { font-size: 38px; font-weight: 700; margin: 4px 0; }
  .score-card .note { font-size: 13px; color: #4b5563; }
  section { border: 1px solid #e5e7eb; border-radius: 12px; padding: 20px; margin-bottom: 20px; }
  section h2 { font-size: 16px; margin-top: 0; }
  code { background: #f3f4f6; padding: 1px 6px; border-radius: 4px; font-size: 13px; }
  .issues { padding-left: 20px; }
  .issues li { margin-bottom: 18px; }
  .issue-head { display: flex; align-items: center; gap: 8px; }
  .effort { font-size: 12px; color: #6b7280; }
  .detail { color: #4b5563; font-size: 14px; margin: 4px 0; }
  .axes { list-style: none; padding: 0; }
  .axes li { display: flex; gap: 12px; margin-bottom: 14px; }
  .mark { font-weight: 700; width: 20px; text-align: center; flex-shrink: 0; }
  .mark.ok { color: #059669; } .mark.warn { color: #d97706; } .mark.bad { color: #dc2626; }
  .body-text { white-space: pre-wrap; font-size: 15px; }
  .unverified li { background: #fef3c7; display: inline-block; padding: 3px 10px; border-radius: 6px; margin: 0 6px 6px 0; font-size: 13px; }
  .unverified { list-style: none; padding: 0; }
  .checks { list-style: none; padding: 0; }
  .checks li { font-size: 14px; margin-bottom: 6px; }
  .checks li.ok::before { content: "✔ "; color: #059669; }
  .checks li.bad::before { content: "✘ "; color: #dc2626; }
  .skipped { color: #6b7280; font-size: 14px; }
  .footer-note { font-size: 12px; color: #9ca3af; text-align: center; margin-top: 24px; }
</style>
</head>
<body>
  <h1>${esc(title)}</h1>
  <p class="meta">SEOGEO ${esc(kind)} · ${esc(when)}</p>
  ${data.summary ? `<p class="summary">${esc(data.summary)}</p>` : ''}
  ${scoresHtml(data.scores)}
  ${section('지금 고칠 것', issuesHtml(data.issues))}
  ${section('콘텐츠 판정', axesHtml(data.axes))}
  ${section('결과물', data.body ? `<div class="body-text">${esc(data.body)}</div>` : '')}
  ${section('발행 전 확인할 것', listHtml(data.unverified, 'unverified'))}
  ${section('검증 결과', checksHtml(data.checks))}
  ${section('판정하지 않은 것', skippedHtml(data.skipped))}
  <p class="footer-note">SEOGEO 리포트 · 인터넷 연결 없이 이 파일만으로 열람할 수 있습니다.</p>
</body>
</html>`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath) {
    console.error('사용법: node build-report.mjs <입력 JSON> [출력 HTML]');
    process.exit(2);
  }
  const data = JSON.parse(readFileSync(inputPath, 'utf-8'));
  const html = buildReport(data);

  const safeTitle = (data.title || 'report').replace(/[^a-zA-Z0-9가-힣._-]/g, '_').slice(0, 60);
  const out = outputPath || `seogeo-${safeTitle}-${new Date().toISOString().slice(0, 10)}.html`;
  writeFileSync(out, html, 'utf-8');
  console.log(out);
}
