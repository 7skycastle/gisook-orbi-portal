#!/usr/bin/env node
/**
 * 글에서 "출처가 없는 수치"를 찾는다.
 *
 * 왜 스크립트인가: 글을 쓴 쪽에게 "지어낸 숫자 있나?"를 물으면 없다고 답한다.
 * 스스로 채점하는 셈이라 믿을 수 없다. 그래서 원문·답변에 실제로 등장하는 숫자를 모아
 * 집합으로 대조한다. 이건 세는 일이라 코드가 사람보다 정확하고, 무엇보다 **빠뜨리지 않는다.**
 *
 * 사용법:
 *   node check-facts.mjs <글 파일> <출처 파일...>
 *
 * 출처 파일에는 원문, 사용자 답변, 키워드 등 "글에 들어가도 되는 사실이 적힌 것"을 전부 넣는다.
 * 결과는 JSON으로 stdout에 나온다. facts 배열이 비어 있으면 지어낸 수치가 없다는 뜻이다.
 *
 * 원본: packages/pipeline/src/article/facts.ts
 */
import { readFileSync } from 'node:fs';

/** 숫자(쉼표 구분 포함) · 연도 · 백분율 · 전화번호. 구체적인 패턴을 앞에 둬서 겹치지 않게 한다. */
const FACT_PATTERN =
  /(?<phone>\d{2,4}-\d{3,4}-\d{4})|(?<year>\d{4}(?:학년도|년))|(?<percent>\d+(?:\.\d+)?%)|(?<number>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g;

const CONFIRM_MARKER_PATTERN = /\[확인\s*필요\s*[:：][^\]]*\]/g;

/** 표식 안은 이미 "모른다"고 밝힌 항목이라 지어낸 게 아니다. 길이를 유지해 인덱스를 맞춘다. */
function blankConfirmMarkers(text) {
  return text.replace(CONFIRM_MARKER_PATTERN, (m) => ' '.repeat(m.length));
}

/** 줄 앞머리의 "1. " 같은 목록 번호는 사실이 아니라 서식이다. 소수점은 뒤에 숫자가 와서 안 걸린다. */
function blankListMarkers(text) {
  return text.replace(/^(\s*)(\d+)(\.\s)/gm, (_m, ws, digits, rest) => ws + ' '.repeat(digits.length) + rest);
}

/**
 * 표기 차이를 흡수하려고 숫자만 남긴다.
 * "1,724"와 "1724", "2026학년도"와 "2026년"은 같은 사실을 가리킨다.
 */
function toDigits(value) {
  return value.replace(/\D/g, '');
}

/**
 * 출처에 등장하는 수치를 값 단위로 모은다.
 *
 * 부분 문자열로 비교하면 두 방향으로 틀린다. 원문에 "2026학년도"만 있는데 글이 "20명"이라고 하면
 * 통과해버리고(지어낸 수치가 그대로 나가는, 가장 나쁜 실패), 반대로 "2026학년도"와 "2026년"은
 * 같은 사실인데 문자열이 달라 잡아버린다. 값 단위 집합 비교로 둘 다 없앤다.
 */
function collectSourceDigits(sourceText) {
  const digits = new Set();
  for (const match of sourceText.matchAll(FACT_PATTERN)) {
    const normalized = toDigits(match[0]);
    if (normalized) digits.add(normalized);
  }
  return digits;
}

function extractContext(source, index, length) {
  return source.slice(Math.max(0, index - 25), Math.min(source.length, index + length + 25)).trim();
}

export function findUnsourcedFacts(draft, sources) {
  const scanText = blankListMarkers(blankConfirmMarkers(draft));
  const sourceDigits = collectSourceDigits(sources.join('\n'));

  const facts = [];
  const seen = new Set();

  for (const match of scanText.matchAll(FACT_PATTERN)) {
    const groups = match.groups ?? {};
    const index = match.index ?? 0;

    let kind, value;
    if (groups.phone) [kind, value] = ['phone', groups.phone];
    else if (groups.year) [kind, value] = ['year', groups.year];
    else if (groups.percent) [kind, value] = ['percent', groups.percent];
    else if (groups.number) {
      [kind, value] = ['number', groups.number];
      // 한 자리 숫자는 조사·서식에 섞여 잡음이 많다. 다만 "1위"처럼 순위를 주장하는 것은
      // 지어낼 여지가 있는 구체적 주장이라 잡는다.
      const isSingleDigit = /^\d$/.test(value);
      const followedByRank = scanText.slice(index + value.length, index + value.length + 1) === '위';
      if (isSingleDigit && !followedByRank) continue;
    } else continue;

    const digits = toDigits(value);
    if (digits && sourceDigits.has(digits)) continue;

    const dedupeKey = `${kind}:${digits}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    facts.push({ value, kind, context: extractContext(draft, index, value.length) });
  }

  return facts;
}

const KIND_LABELS = { phone: '전화번호', year: '연도', percent: '백분율', number: '숫자' };

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const [draftPath, ...sourcePaths] = process.argv.slice(2);
  if (!draftPath) {
    console.error('사용법: node check-facts.mjs <글 파일> <출처 파일...>');
    process.exit(2);
  }
  const draft = readFileSync(draftPath, 'utf-8');
  const sources = sourcePaths.map((p) => readFileSync(p, 'utf-8'));
  const facts = findUnsourcedFacts(draft, sources);

  console.log(
    JSON.stringify(
      {
        count: facts.length,
        facts: facts.map((f) => ({ ...f, kindLabel: KIND_LABELS[f.kind] ?? f.kind })),
        verdict: facts.length === 0 ? '출처 없는 수치 없음' : `출처 없는 수치 ${facts.length}건 — 확인 필요`,
      },
      null,
      2,
    ),
  );
}
