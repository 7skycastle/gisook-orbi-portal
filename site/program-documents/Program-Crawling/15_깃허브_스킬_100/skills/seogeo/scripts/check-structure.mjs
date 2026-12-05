#!/usr/bin/env node
/**
 * 문체를 다듬은 글이 GEO에 필요한 구조를 잃었는지 검사한다.
 *
 * 다듬기와 GEO 최적화는 서로 반대로 당긴다. GEO는 소제목·목록·구체적 수치를 원하는데,
 * "사람처럼 쓰기"는 바로 그 균일한 구조를 AI 티로 보고 지운다. 그래서 다듬은 글이 원본보다
 * 나빠질 수 있다 — 읽기는 자연스러운데 인용은 안 되는 글.
 *
 * 다듬은 쪽에게 "구조 잘 지켰나?"를 묻지 않는다. 자기 채점이라 믿을 수 없다.
 * 두 글을 직접 세어서 비교한다.
 *
 * 사용법:
 *   node check-structure.mjs <초안 파일> <다듬은 파일>
 *
 * shouldRevert가 true면 다듬기를 버리고 초안을 쓴다. 자연스러움보다 인용 가능성이 먼저다.
 *
 * 원본: packages/pipeline/src/article/structure-guard.ts
 */
import { readFileSync } from 'node:fs';

/** 마크다운 소제목. 본문 중간의 #를 세지 않도록 줄 앞만 본다. */
function countHeadings(text) {
  return (text.match(/^#{1,6}\s+\S/gm) ?? []).length;
}

function countListItems(text) {
  return (text.match(/^\s*(?:[-*+]|\d+\.)\s+\S/gm) ?? []).length;
}

/** `[확인 필요: ...]` 표식. 이걸 문장으로 풀어쓰면 사용자가 채워야 할 빈칸을 놓친다. */
function countMarkers(text) {
  return (text.match(/\[확인\s*필요\s*[:：][^\]]*\]/g) ?? []).length;
}

/** 수치를 값 단위로 뽑아 숫자만 남긴다. check-facts.mjs와 같은 방식이다. */
function extractFactDigits(text) {
  const pattern =
    /(?<phone>\d{2,4}-\d{3,4}-\d{4})|(?<year>\d{4}(?:학년도|년))|(?<percent>\d+(?:\.\d+)?%)|(?<number>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g;
  const out = new Set();
  for (const match of text.matchAll(pattern)) {
    const digits = match[0].replace(/\D/g, '');
    // 한 자리는 목록 번호나 조사에 섞여 잡음이 많다.
    if (digits.length >= 2) out.add(digits);
  }
  return out;
}

/**
 * 소제목·목록은 절반 넘게 사라졌을 때만 심각으로 본다.
 * 중복된 항목을 문장으로 합치는 것은 정상적인 개선이고, 그것까지 막으면 다듬을 이유가 없다.
 */
const STRUCTURE_LOSS_THRESHOLD = 0.5;
/** 본문이 이보다 짧아지면 내용이 통째로 잘린 것으로 본다. */
const MIN_LENGTH_RATIO = 0.6;

export function compareStructure(draft, humanized) {
  const losses = [];

  const headingsBefore = countHeadings(draft);
  const headingsAfter = countHeadings(humanized);
  if (headingsBefore > 0 && headingsAfter < headingsBefore * STRUCTURE_LOSS_THRESHOLD) {
    losses.push({
      kind: 'heading',
      detail: `소제목이 ${headingsBefore}개에서 ${headingsAfter}개로 줄었습니다.`,
      severe: true,
    });
  }

  const listsBefore = countListItems(draft);
  const listsAfter = countListItems(humanized);
  if (listsBefore > 0 && listsAfter < listsBefore * STRUCTURE_LOSS_THRESHOLD) {
    losses.push({
      kind: 'list',
      detail: `목록 항목이 ${listsBefore}개에서 ${listsAfter}개로 줄었습니다.`,
      severe: true,
    });
  }

  // 수치가 사라지거나 바뀌면 사실이 틀린 글이 된다. 하나만 사라져도 심각하다.
  const factsBefore = extractFactDigits(draft);
  const factsAfter = extractFactDigits(humanized);
  const lostFacts = [...factsBefore].filter((f) => !factsAfter.has(f));
  if (lostFacts.length > 0) {
    losses.push({
      kind: 'fact',
      detail: `수치가 사라졌습니다: ${lostFacts.slice(0, 5).join(', ')}${lostFacts.length > 5 ? ' 외' : ''}`,
      severe: true,
    });
  }

  const markersBefore = countMarkers(draft);
  const markersAfter = countMarkers(humanized);
  if (markersAfter < markersBefore) {
    losses.push({
      kind: 'marker',
      detail: `[확인 필요] 표식이 ${markersBefore}개에서 ${markersAfter}개로 줄었습니다.`,
      severe: true,
    });
  }

  if (humanized.length < draft.length * MIN_LENGTH_RATIO) {
    losses.push({
      kind: 'length',
      detail: `본문이 ${draft.length}자에서 ${humanized.length}자로 줄었습니다.`,
      severe: true,
    });
  }

  return { losses, shouldRevert: losses.some((l) => l.severe) };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const [draftPath, humanizedPath] = process.argv.slice(2);
  if (!draftPath || !humanizedPath) {
    console.error('사용법: node check-structure.mjs <초안 파일> <다듬은 파일>');
    process.exit(2);
  }
  const draft = readFileSync(draftPath, 'utf-8');
  const humanized = readFileSync(humanizedPath, 'utf-8');
  const result = compareStructure(draft, humanized);

  console.log(
    JSON.stringify(
      {
        ...result,
        verdict: result.shouldRevert
          ? '구조가 손상됨 — 다듬기를 버리고 초안을 사용하라'
          : '구조 유지됨 — 다듬은 글을 사용해도 된다',
      },
      null,
      2,
    ),
  );
}
