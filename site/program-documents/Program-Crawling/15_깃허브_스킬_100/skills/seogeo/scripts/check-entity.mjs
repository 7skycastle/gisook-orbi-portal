#!/usr/bin/env node
/**
 * 브랜드가 핵심 키워드 **옆에** 있는지 센다 — 엔티티 연결.
 *
 * AI는 글을 의미 단위(엔티티)로 쪼개고 서로 붙어 있는 것끼리 관계를 맺는다. "의대 기숙학원"을
 * 설명하는 문장에 우리 이름이 없으면 그 설명은 우리 것이 아니라 그냥 일반론이 된다 — 학원명이
 * 글 어딘가에 세 번 나오는 것과, **키워드가 나오는 문장에** 나오는 것은 다르다. 후자를 센다.
 * (2026-09 엘리펀트컴퍼니 인터뷰의 "브랜드가 있어야 할 엔티티 옆에 브랜드명이 계속 붙어 있어야
 * AI가 '이걸 설명하는 브랜드는 여기구나'로 이해한다"를 세는 형태로 옮긴 것.)
 *
 * 이것은 측정이지 판정이 아니다. 문장마다 학원명을 넣으면 광고문이 된다 — 키워드마다 **한 문장
 * 이상**, 그리고 첫 문단·소제목 중 하나에는 있어야 한다는 최소 기준만 본다.
 *
 * 사용법:
 *   node check-entity.mjs <글 파일> --keyword "의대 기숙학원,선택 수업제" [--brand "이름1,이름2"] [--brief]
 *
 * --brand를 생략하면 seogeo.profile.json(brand + aliases). --keyword를 생략하면 프로필의 keywords 중
 * 글에 실제로 나오는 것만 본다.
 * 결과는 JSON: { brand: { mentions, inFirstParagraph, inHeading }, keywords[], issues[], note }
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { profileBrands } from './tally-mentions.mjs';

const squash = (s) => s.replace(/\s+/g, '').toLowerCase();

function profileKeywords() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const path of [join(here, '..', 'seogeo.profile.json'), join(here, '..', '..', '..', '..', 'seogeo.profile.json')]) {
    try {
      const profile = JSON.parse(readFileSync(path, 'utf8'));
      return (profile.keywords ?? []).filter((s) => typeof s === 'string' && s.trim());
    } catch {
      // 다음 후보
    }
  }
  return [];
}

/** 마침표·물음표·느낌표·줄바꿈으로 문장을 가른다. 소수점(1.5)은 자르지 않는다. */
function sentences(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/(?<=[.!?。！？])\s+|(?<!\d)\.(?!\d)\s*|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function paragraphs(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

const includesAny = (haystack, needles) => needles.some((n) => squash(haystack).includes(squash(n)));

export function checkEntity(text, { brands = [], keywords = [], explicit = true } = {}) {
  const names = brands.filter(Boolean);
  const sents = sentences(text);
  const paras = paragraphs(text);
  const headings = paras.filter((p) => /^#{1,6}\s/.test(p)).map((h) => h.replace(/^#{1,6}\s*/, ''));
  const firstBody = paras.find((p) => !/^#{1,6}\s/.test(p)) ?? '';

  const brand = {
    mentions: sents.filter((s) => includesAny(s, names)).length,
    inFirstParagraph: includesAny(firstBody, names),
    inHeading: headings.some((h) => includesAny(h, names)),
  };

  const issues = [];
  if (names.length && brand.mentions === 0) {
    issues.push({ kind: 'BRAND_ABSENT', message: '글에 브랜드 이름이 한 번도 없다. AI가 이 글을 우리 것으로 묶을 근거가 없다.' });
  } else if (names.length && !brand.inFirstParagraph) {
    issues.push({ kind: 'BRAND_NOT_UP_FRONT', message: '첫 문단에 브랜드가 없다. 첫 문단은 떼어 인용될 확률이 가장 높은 곳이다.' });
  }

  const rows = keywords
    .filter((k) => squash(text).includes(squash(k)))
    .map((keyword) => {
      const withKeyword = sents.filter((s) => squash(s).includes(squash(keyword)));
      const together = withKeyword.filter((s) => includesAny(s, names));
      return {
        keyword,
        sentences: withKeyword.length,
        withBrand: together.length,
        inHeading: headings.some((h) => squash(h).includes(squash(keyword))),
        example: together[0] ?? null,
      };
    });
  for (const row of rows) {
    if (names.length && row.withBrand === 0) {
      issues.push({
        kind: 'KEYWORD_WITHOUT_BRAND',
        keyword: row.keyword,
        message: `「${row.keyword}」가 ${row.sentences}문장에 나오지만 그중 브랜드와 같은 문장은 없다. 그 설명이 우리 것으로 읽히지 않는다.`,
      });
    }
  }
  // 프로필 키워드를 기본값으로 쓸 때는 글에 없는 것을 지적하지 않는다 — 한 글에 프로필 키워드 아홉 개가 다 들어갈 리 없다.
  const missing = explicit ? keywords.filter((k) => !squash(text).includes(squash(k))) : [];
  for (const keyword of missing) {
    issues.push({ kind: 'KEYWORD_ABSENT', keyword, message: `「${keyword}」가 글에 없다.` });
  }

  return {
    brand,
    keywords: rows,
    issues,
    note: '문장 단위 동시 출현을 센 것이다. 키워드마다 브랜드가 붙은 문장이 최소 하나면 된다 — 모든 문장에 넣으면 광고문이 된다.',
  };
}

// ── CLI ────────────────────────────────────────────────
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const file = args.find((a) => !a.startsWith('--') && a !== opt('--keyword') && a !== opt('--brand'));
  if (!file) {
    console.error('사용법: node check-entity.mjs <글 파일> --keyword "a,b" [--brand "이름1,이름2"] [--brief]');
    process.exit(2);
  }
  const brands = opt('--brand') ? opt('--brand').split(',').map((s) => s.trim()) : profileBrands();
  if (!brands.length) {
    console.error('--brand가 없고 seogeo.profile.json도 못 찾았다.');
    process.exit(2);
  }
  const keywords = opt('--keyword') ? opt('--keyword').split(',').map((s) => s.trim()).filter(Boolean) : profileKeywords();
  const result = checkEntity(readFileSync(file, 'utf8'), { brands, keywords, explicit: Boolean(opt('--keyword')) });
  if (args.includes('--brief')) {
    result.keywords = result.keywords.map(({ example, ...rest }) => rest);
  }
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.issues.length ? 1 : 0);
}
