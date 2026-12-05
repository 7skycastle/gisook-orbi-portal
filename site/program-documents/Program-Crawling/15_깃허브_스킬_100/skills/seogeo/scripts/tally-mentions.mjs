#!/usr/bin/env node
/**
 * AI 답변 모음에서 우리 브랜드가 몇 번 나왔는지, 어느 사이트가 자주 인용됐는지 센다.
 *
 * "AI 답변에 우리가 얼마나 언급되는가"가 검색 순위를 대신하는 KPI인데, 자동으로 재려면 검색
 * 그라운딩 API가 필요하고 그건 유료다. 이 도구는 무료로만 쓴다. 그래서 사용자가 ChatGPT·Gemini
 * 임시 채팅에서 같은 질문을 여러 번 하고 답변을 파일에 모으면, 세는 일만 코드가 한다 —
 * 눈으로 세면 열 개만 넘어도 빠뜨린다. 절차는 references/off-page.md.
 *
 * 사용법:
 *   node tally-mentions.mjs <답변 모음 파일> [--brand "이름1,이름2"] [--site 주소] [--competitor "A,B"] [--brief]
 *
 * --brand·--site를 생략하면 저장소 루트의 seogeo.profile.json(brand + aliases, site)을 쓴다 — 혼자 쓰는
 * 도구라 브랜드는 정해져 있고, 매번 별칭까지 다시 치는 것이 곧 빠뜨리는 길이다.
 *
 * 파일 형식: 답변 사이를 `---` 줄(또는 `## 제목` 줄)로 나눈다. 답에 붙은 출처 링크와 사고 과정에
 * 보인 사이트 주소도 그대로 붙여 넣으면 도메인 빈도에 잡힌다. 구글 AI 개요를 관찰했으면 그 본문과
 * 출처 링크도 같은 형식으로 붙인다 — 세는 방식이 같다.
 *
 * 두 비율은 다른 것을 잰다. 언급률(mentionRate)은 답 문장에 브랜드 **이름**이 나온 비율이고,
 * 도메인률(siteRate)은 우리 **주소**가 출처·링크로 나온 비율이다. 이름은 나오는데 주소가 안 나오면
 * AI가 우리를 알긴 하지만 우리 사이트를 근거로 쓰지는 않는 것이다.
 *
 * 결과는 JSON: { answers, brandMentions, mentionRate, site, siteMentions, siteRate, competitors, domains, perAnswer, note }
 * --brief면 perAnswer(답변별 결과)를 뺀다. 답변이 열 개를 넘으면 그 배열이 결과의 대부분이다.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 브랜드 프로필. 저장소 안에서는 루트의 seogeo.profile.json, 패키지로 떼어 설치한 스킬(Codex·ChatGPT)에서는
 * 스킬 폴더에 같이 넣어 둔 스냅숏을 읽는다. 스킬 폴더가 정션으로 연결돼 있어도 import.meta.url은 실제 경로다.
 */
function readProfile() {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, '..', 'seogeo.profile.json'),
    join(here, '..', '..', '..', '..', 'seogeo.profile.json'),
  ];
  for (const path of candidates) {
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      // 다음 후보
    }
  }
  return null;
}

export function profileBrands() {
  const profile = readProfile();
  if (!profile) return [];
  return [profile.brand, ...(profile.aliases ?? [])].filter((s) => typeof s === 'string' && s.trim());
}

/** 프로필의 site(우리 사이트 주소). 없으면 null — 도메인률은 세지 않는다. */
export function profileSite() {
  const site = readProfile()?.site;
  return typeof site === 'string' && site.trim() ? site.trim() : null;
}

const SEPARATOR = /^(-{3,}|={3,}|\*{3,}|#{1,3}\s.*)$/;
const URL_RE = /https?:\/\/[^\s)\]>"'」』]+/gi;
/** 링크 없이 도메인만 적힌 것(예: gocamping.or.kr). 파일 확장자·버전 번호 같은 오탐은 TLD 목록으로 거른다. */
const BARE_DOMAIN_RE = /(?:^|[\s(「『"'])((?:[a-z0-9-]+\.)+(?:com|net|org|co\.kr|or\.kr|go\.kr|kr|io|ai|me|info|biz|app|dev|blog|site|shop|store|edu|ac\.kr|re\.kr|pe\.kr|ne\.kr))(?=[\s.,)」』"']|$)/gi;

/** 공백·대소문자를 무시하고 비교한다 — 「강남 하이퍼」와 「강남하이퍼」는 같은 브랜드다. */
const squash = (text) => text.replace(/\s+/g, '').toLowerCase();

function splitAnswers(text) {
  const chunks = [];
  let current = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (SEPARATOR.test(line.trim())) {
      if (current.join('').trim()) chunks.push(current.join('\n').trim());
      current = [];
      continue;
    }
    current.push(line);
  }
  if (current.join('').trim()) chunks.push(current.join('\n').trim());
  return chunks;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/** "https://www.a.com/x"든 "a.com"이든 비교용 호스트명 하나로. */
function normalizeHost(input) {
  const text = String(input ?? '').trim();
  if (!text) return null;
  return hostOf(/^https?:\/\//i.test(text) ? text : `https://${text}`);
}

/** 우리 도메인 자체이거나 그 서브도메인(blog.a.com)이면 우리 것으로 본다. */
const isOurDomain = (domain, site) => domain === site || domain.endsWith(`.${site}`);

function domainsIn(answer) {
  const found = new Set();
  for (const m of answer.matchAll(URL_RE)) {
    const host = hostOf(m[0]);
    if (host) found.add(host);
  }
  for (const m of answer.matchAll(BARE_DOMAIN_RE)) {
    found.add(m[1].replace(/^www\./, '').toLowerCase());
  }
  return [...found];
}

function mentions(answer, names) {
  const body = squash(answer);
  return names.filter((name) => name && body.includes(squash(name)));
}

export function tallyMentions(text, options = {}) {
  const brands = (options.brands ?? []).map((s) => s.trim()).filter(Boolean);
  const competitors = (options.competitors ?? []).map((s) => s.trim()).filter(Boolean);
  const site = normalizeHost(options.site);
  const answers = splitAnswers(text);

  const domainCount = new Map();
  const competitorCount = new Map(competitors.map((c) => [c, 0]));
  let brandMentions = 0;
  let siteMentions = 0;

  const perAnswer = answers.map((answer, index) => {
    const brandHits = mentions(answer, brands);
    const competitorHits = mentions(answer, competitors);
    const domains = domainsIn(answer);
    const siteHit = site ? domains.some((d) => isOurDomain(d, site)) : false;
    if (brandHits.length > 0) brandMentions++;
    if (siteHit) siteMentions++;
    for (const c of competitorHits) competitorCount.set(c, (competitorCount.get(c) ?? 0) + 1);
    for (const d of domains) domainCount.set(d, (domainCount.get(d) ?? 0) + 1);
    return {
      index: index + 1,
      brand: brandHits.length > 0,
      brandNames: brandHits,
      site: siteHit,
      competitors: competitorHits,
      domains,
      preview: answer.replace(/\s+/g, ' ').slice(0, 80),
    };
  });

  const domains = [...domainCount.entries()]
    .map(([domain, count]) => ({ domain, count, share: answers.length ? Math.round((count / answers.length) * 100) : 0 }))
    .sort((a, b) => b.count - a.count);

  const rate = (n) => (answers.length ? Math.round((n / answers.length) * 100) : 0);
  const noteParts = [
    answers.length < 5
      ? '답변이 5개 미만이다. 같은 질문에도 답이 매번 달라서, 5~10회는 모아야 언급률이 뜻을 가진다.'
      : '언급률은 이 질문 묶음·이 시점의 값이다. 한 달 뒤 같은 조건으로 다시 재서 비교하라. 도메인 빈도 위쪽에 우리가 없는 곳이 다음 과제다.',
  ];
  if (site && brandMentions > siteMentions) {
    noteParts.push('이름은 나오는데 우리 주소는 덜 나온다 — AI가 우리를 알지만 우리 사이트를 근거로 쓰지는 않는다는 뜻이다. 사이트의 원출처 글(정의·수치·비교표)이 먼저다.');
  }

  return {
    brands,
    site,
    answers: answers.length,
    brandMentions,
    mentionRate: rate(brandMentions),
    siteMentions: site ? siteMentions : null,
    siteRate: site ? rate(siteMentions) : null,
    competitors: [...competitorCount.entries()].map(([name, count]) => ({ name, count })),
    domains,
    ...(options.brief ? {} : { perAnswer }),
    note: noteParts.join(' '),
  };
}

// ── CLI ─────────────────────────────────────────────────────

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const optionIndexes = new Set(['--brand', '--site', '--competitor'].flatMap((n) => {
    const at = args.indexOf(n);
    return at >= 0 ? [at, at + 1] : [];
  }));
  const file = args.find((a, i) => !optionIndexes.has(i) && !a.startsWith('--'));
  const brands = opt('--brand') ? opt('--brand').split(',') : profileBrands();
  if (!file || brands.length === 0) {
    console.error('사용법: node tally-mentions.mjs <답변 모음 파일> [--brand "이름1,이름2"] [--site 주소] [--competitor "A,B"] [--brief]');
    if (file) console.error('--brand가 없고 seogeo.profile.json도 못 찾았다.');
    process.exit(2);
  }
  const result = tallyMentions(readFileSync(file, 'utf8'), {
    brands,
    site: opt('--site') ?? profileSite(),
    competitors: (opt('--competitor') ?? '').split(',').filter(Boolean),
    brief: args.includes('--brief'),
  });
  console.log(JSON.stringify(result, null, 2));
}
