#!/usr/bin/env node
/**
 * 웹페이지를 AI 크롤러의 눈으로 본다.
 *
 * 자바스크립트를 실행하지 않고 raw HTML만 가져와 검사한다. 이건 한계가 아니라 **의도**다 —
 * GPTBot·ClaudeBot 같은 AI 크롤러는 대부분 JS를 돌리지 않으므로, 여기서 보이는 것이
 * 곧 AI에게 보이는 전부다.
 *
 * 다만 그래서 못 하는 것이 하나 있다. **CSR/SSR 판별과 봇 수집율**은 raw와 렌더링 결과를
 * 비교해야 나오는데, 브라우저가 없으면 비교 대상이 없다. raw를 양쪽에 넣으면 수집율이
 * 100%로 계산돼 "SSR"이라는 자신 있는 오답이 나온다. 그래서 그 항목은 계산하지 않고
 * 건너뛴 사실을 결과에 명시한다. 모르는 것을 아는 척하지 않는 편이 쓸모 있다.
 *
 * 서버 응답 시간은 같은 페이지를 3번 받아 중앙값으로 잰다(요청 2회 추가). 한 번만 재면 네트워크가
 * 튄 순간이 곧 판정이 되기 때문이다. 앱(packages/pipeline/src/speed.ts)과 같은 방식이다.
 *
 * 사용법:
 *   node analyze-site.mjs <URL>
 *
 * 결과는 JSON. issues[]에 룰의 처방(why·how·impact)이 붙어 있으니 그대로 전달하라 —
 * references/rules.md를 통째로 읽을 필요가 없다(4,000토큰 남짓을 매번 아낀다).
 *
 * 원본: packages/pipeline의 checks.ts / analyze.ts / robots.ts
 */

import { readFileSync } from 'node:fs';
import { publicUrl, safeGet } from './safe-get.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = 'Mozilla/5.0 (compatible; SEOGEO-Skill/1.0; +https://github.com/7skycastle/seogeo)';
const TIMEOUT_MS = 15_000;

/**
 * 룰 카탈로그(rules.json — rules.ts에서 생성). 이슈에 처방을 붙이는 데 쓴다.
 * 예전에는 스크립트가 코드만 주고 에이전트가 rules.md 전체를 읽어 처방을 찾았다 —
 * 이슈 셋을 위해 문서 하나를 통째로 컨텍스트에 넣는 셈이었다.
 */
const RULES_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'references', 'rules.json');
let ruleByCode = null;
function rules() {
  if (!ruleByCode) {
    try {
      const parsed = JSON.parse(readFileSync(RULES_PATH, 'utf8'));
      ruleByCode = new Map(parsed.rules.map((r) => [r.code, r]));
    } catch {
      ruleByCode = new Map();
    }
  }
  return ruleByCode;
}

/** 이슈마다 룰의 처방을 붙이고 감점 폭이 큰 것부터 정렬한다. 사용자는 오늘 무엇을 할지 정해야 한다. */
export function attachPrescriptions(issues) {
  return issues
    .map((issue) => {
      const rule = rules().get(issue.rule);
      return rule
        ? { ...issue, impact: rule.impact, severity: rule.severity, why: rule.why, how: rule.how, effort: rule.effortLabel }
        : issue;
    })
    .sort((a, b) => (b.impact ?? 0) - (a.impact ?? 0));
}

const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'anthropic-ai',
  'PerplexityBot',
  'Google-Extended',
  'CCBot',
];
const SEARCH_CRAWLERS = ['Googlebot', 'bingbot', 'Yeti']; // Yeti = 네이버

const TITLE_MAX_WIDTH = 60;
const TITLE_MIN_WIDTH = 20;
const DESC_MAX_WIDTH = 160;
const DESC_MIN_WIDTH = 80;
const THIN_CONTENT_WORDS = 300;

// ── 가져오기 ────────────────────────────────────────────────

/**
 * fetch 대신 safeGet을 쓴다. 호스트명 검사만으로는 DNS 리바인딩과 리다이렉트로 사설망에
 * 닿을 수 있어서, 풀린 IP를 검사하고 그 주소로 연결을 고정한다(safe-get.mjs 주석 참고).
 * 반환 모양 { ok, status, body, error? }는 그대로다.
 */
async function get(url) {
  return safeGet(url, {
    timeoutMs: TIMEOUT_MS,
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*' },
  });
}

/**
 * 이 스크립트로 진단하면 안 되는 주소.
 *
 * 여기 있는 채널에 웹 룰을 그대로 적용하면 **자신 있게 틀린 답**이 나온다.
 * 유튜브 영상 페이지에 "h1이 없습니다"라고 하거나, 네이버 블로그의 껍데기를 재고
 * "본문이 짧습니다"라고 하는 식이다. 게다가 robots.txt·sitemap은 플랫폼 소관이라
 * 글쓴이가 손댈 수 없는 처방이 된다.
 *
 * 결과를 주는 대신 무엇을 해야 하는지 알려준다.
 */
const CHANNEL_NOTES = {
  youtube: {
    match: (h) => h === 'youtube.com' || h === 'www.youtube.com' || h === 'm.youtube.com' || h === 'youtu.be',
    note: '유튜브 영상은 웹페이지 룰(h1·canonical·JSON-LD 등)이 의미가 없습니다. 고칠 수 있는 것은 제목·설명·챕터·자막·해시태그뿐입니다.',
    todo: '영상 제목과 설명문을 그대로 붙여넣어 주세요. 자막이 있는지, 자동 생성인지 사람이 올린 것인지도 알려주시면 판정에 반영합니다. (references/channels.md의 youtube-video 참고)',
  },
  instagram: {
    match: (h) => h === 'instagram.com' || h === 'www.instagram.com',
    note: '인스타그램은 로그인 벽이 있어 URL로 내용을 읽을 수 없습니다. 우회하면 계정이 제한될 수 있어 시도하지 않습니다.',
    todo: '캡션 본문을 붙여넣어 주세요. 첫 줄만 접히지 않고 보이므로 그 부분을 중심으로 판정합니다.',
  },
  'naver-blog': {
    match: (h) => h === 'blog.naver.com' || h === 'm.blog.naver.com',
    note: '네이버 블로그는 본문이 iframe 안에 있어 URL로는 껍데기만 읽힙니다. robots.txt·sitemap·구조화 데이터도 네이버 소관이라 고칠 수 없는 처방이 나옵니다. 게다가 그 robots.txt가 AI 봇(GPTBot·OAI-SearchBot·PerplexityBot·ClaudeBot·Google-Extended)을 전부 막습니다(2026-09-11 확인) — 이 글의 도달 범위는 네이버 검색·구글 검색까지이고, ChatGPT·Gemini 노출이 목적이면 같은 글을 티스토리나 자체 사이트에도 실어야 합니다.',
    todo: '글 주소면 scripts/fetch-post.mjs <URL> 로 본문을 가져와 글 고치기(B, 채널 naver-blog)로 가세요. 사용자에게 복사해 달라고 하지 마세요. 도달 범위(네이버·구글 검색까지)를 사용자에게 말하세요.',
  },
  tistory: {
    match: (h) => h.endsWith('.tistory.com'),
    note: '티스토리는 robots.txt·sitemap·구조화 데이터가 플랫폼 소관이라, 웹 룰 진단 결과의 대부분을 글쓴이가 고칠 수 없습니다. 대신 AI 봇을 막지 않아(2026-09-11 확인) ChatGPT·Gemini·Perplexity가 그대로 읽는 채널입니다 — 글 자체를 고치는 것이 곧 GEO입니다.',
    todo: '본문을 붙여넣어 주세요.',
  },
  brunch: {
    match: (h) => h === 'brunch.co.kr',
    note: '브런치는 HTML을 손댈 수 없어 마크업 처방이 전부 무의미합니다. robots.txt는 AI 학습 봇은 막고 AI 검색 봇(OAI-SearchBot·PerplexityBot·Claude-SearchBot)은 허용합니다(2026-09-11 확인) — ChatGPT·Perplexity 검색에는 보이지만 Gemini 그라운딩에서는 빠집니다.',
    todo: '본문을 붙여넣어 주세요.',
  },
};

function detectSpecialChannel(hostname) {
  // www. 변형은 각 match 함수가 직접 받는다. 여기서는 대소문자만 맞춘다.
  const host = hostname.toLowerCase();
  for (const [kind, entry] of Object.entries(CHANNEL_NOTES)) {
    if (entry.match(host)) return { kind, ...entry };
  }
  return null;
}

/**
 * 사설망 주소를 막는다. 로컬에서 도는 도구라도 내부망을 훑을 이유는 없다.
 *
 * 형식 검사는 safe-get.mjs의 publicUrl이 한다(스킴·자격증명·포트·뻔한 내부 이름).
 * DNS를 풀어 실제 IP까지 보는 것은 get() 안의 safeGet이 맡는다 — 여기서 미리 풀면
 * 같은 이름을 두 번 풀게 되고, 그 사이 답이 바뀔 수 있다.
 */
function assertPublicUrl(url) {
  publicUrl(url.href);
}

// ── HTML 검사 (packages/pipeline/src/checks.ts 이식) ────────

const extractText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const extractMetaTitle = (html) => html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || null;

const extractMetaDescription = (html) =>
  html
    .match(/<meta[^>]+name\s*=\s*["']description["'][^>]*content\s*=\s*["']([\s\S]*?)["']/i)?.[1]
    ?.trim() || null;

/** <meta name|property="…" content="…">의 content. content가 앞에 오는 태그도 잡는다. */
function metaContent(html, attr, value) {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const attrRe = new RegExp(`\\b${attr}\\s*=\\s*["']${escaped}["']`, 'i');
  for (const tag of tags) {
    if (!attrRe.test(tag)) continue;
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.trim();
    if (content) return content;
  }
  return null;
}

/** og:site_name — 구글이 검색 결과의 "사이트 이름"을 정할 때 WebSite 스키마 다음으로 보는 값. */
const extractOgSiteName = (html) => metaContent(html, 'property', 'og:site_name');
/** <meta name="author">. 스키마 없이 작성자를 밝히는 옛 방식이지만 있으면 인정한다. */
const hasMetaAuthor = (html) => metaContent(html, 'name', 'author') !== null;

/**
 * 검색 결과 표시 폭 근사치. 한글·한자·가나는 라틴 문자의 약 2배를 차지한다.
 * 영문 글자 수로 재면 한국어 사이트를 잘못 판정한다.
 */
function displayWidth(text) {
  let width = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    const wide =
      (c >= 0x1100 && c <= 0x11ff) ||
      (c >= 0x2e80 && c <= 0x9fff) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xff00 && c <= 0xff60);
    width += wide ? 2 : 1;
  }
  return width;
}

const countH1 = (html) => (html.match(/<h1[\s>]/gi) ?? []).length;

function headingLevels(html) {
  const levels = [];
  const re = /<h([1-6])[\s>]/gi;
  let m;
  while ((m = re.exec(html)) !== null) levels.push(Number(m[1]));
  return levels;
}

function hasHeadingLevelSkip(html) {
  const levels = headingLevels(html);
  return levels.some((cur, i) => i > 0 && cur > levels[i - 1] + 1);
}

const hasImagesWithoutAlt = (html) =>
  (html.match(/<img[^>]*>/gi) ?? []).some((img) => !/\salt\s*=/i.test(img));

const metaRobotsNoindex = (html) => {
  const m = html.match(/<meta[^>]+name\s*=\s*["']robots["'][^>]*content\s*=\s*["']([^"']*)["']/i);
  return m ? /noindex/i.test(m[1] ?? '') : false;
};

// nosnippet·max-snippet:0 — 색인은 되지만 스니펫·AI 개요의 답변 후보에서 빠진다. googlebot 메타도 본다.
const metaRobotsNosnippet = (html) =>
  (html.match(/<meta[^>]+name\s*=\s*["'](?:robots|googlebot)["'][^>]*>/gi) ?? []).some((meta) => {
    const content = /content\s*=\s*["']([^"']*)["']/i.exec(meta)?.[1] ?? '';
    return /(^|[\s,])nosnippet(?=$|[\s,])/i.test(content) || /max-snippet\s*:\s*0(?=$|[\s,])/i.test(content);
  });

const hasCanonical = (html) => /<link[^>]+rel\s*=\s*["']canonical["']/i.test(html);
const hasFavicon = (html) => /<link[^>]+rel\s*=\s*["'][^"']*icon[^"']*["']/i.test(html);

function checkOpenGraph(html) {
  const required = ['og:title', 'og:description', 'og:image'];
  const missing = required.filter(
    (p) => !new RegExp(`<meta[^>]+property\\s*=\\s*["']${p}["']`, 'i').test(html),
  );
  return { missing };
}

const SITE_NAME_TYPES = new Set(['WebSite', 'Organization']);
const ARTICLE_TYPES = new Set(['Article', 'NewsArticle', 'BlogPosting', 'TechArticle', 'ScholarlyArticle', 'Report']);

function typesOf(node) {
  const t = node['@type'];
  if (typeof t === 'string') return [t];
  if (Array.isArray(t)) return t.filter((x) => typeof x === 'string');
  return [];
}

/** 노드 트리를 돌며 객체마다 visit — @graph 배열 안쪽도 같은 방식으로 닿는다. */
function walkObjects(node, visit) {
  if (Array.isArray(node)) return node.forEach((n) => walkObjects(n, visit));
  if (node && typeof node === 'object') {
    visit(node);
    for (const v of Object.values(node)) if (v && typeof v === 'object') walkObjects(v, visit);
  }
}

/**
 * author가 실질적으로 있는가. 이름이 있는 Person/Organization, 이름 문자열, 또는 @graph의 다른 노드를
 * 가리키는 @id 참조(Yoast 등이 쓰는 방식)면 인정한다. {"@type":"Person"}처럼 이름도 참조도 없으면 없는 것이다.
 */
function hasAuthor(value) {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasAuthor);
  if (value && typeof value === 'object') {
    if (typeof value.name === 'string' && value.name.trim()) return true;
    return typeof value['@id'] === 'string';
  }
  return false;
}

function checkJsonLd(html) {
  const blocks = html.match(
    /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  if (!blocks?.length) {
    const microdata = /itemscope/i.test(html);
    return { present: microdata, valid: microdata, empty: false, types: [], siteName: null, articleTypes: [], articleWithoutAuthor: false };
  }
  const types = [];
  const articleTypes = [];
  let siteName = null;
  let articleWithoutAuthor = false;
  let valid = false;
  let anyNonEmpty = false;
  for (const block of blocks) {
    const body = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    if (!body) continue;
    anyNonEmpty = true;
    try {
      const parsed = JSON.parse(body);
      valid = true;
      walkObjects(parsed, (obj) => {
        const t = typesOf(obj);
        types.push(...t);
        if (!siteName && t.some((x) => SITE_NAME_TYPES.has(x)) && typeof obj.name === 'string' && obj.name.trim()) {
          siteName = obj.name.trim();
        }
        const article = t.filter((x) => ARTICLE_TYPES.has(x));
        if (article.length > 0) {
          articleTypes.push(...article);
          if (!hasAuthor(obj.author)) articleWithoutAuthor = true;
        }
      });
    } catch {
      // 개별 블록 실패는 무시하고 나머지를 본다
    }
  }
  return { present: true, valid, empty: !anyNonEmpty, types, siteName, articleTypes, articleWithoutAuthor };
}

const countWords = (text) => (text ? text.split(/\s+/).filter(Boolean).length : 0);

// ── robots.txt ──────────────────────────────────────────────

function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const [rawKey, ...rest] = line.split(':');
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (key === 'user-agent') {
      if (!current || current.hasRules) {
        current = { agents: [], disallow: [], allow: [], hasRules: false };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if (key === 'disallow' && current) {
      current.disallow.push(value);
      current.hasRules = true;
    } else if (key === 'allow' && current) {
      current.allow.push(value);
      current.hasRules = true;
    } else if (key === 'sitemap') {
      sitemaps.push(value);
    }
  }
  return { groups, sitemaps };
}

/** 봇 이름에 맞는 그룹을 고른다. 구체적인 이름이 `*`보다 우선한다. */
function groupFor(robots, bot) {
  const name = bot.toLowerCase();
  return (
    robots.groups.find((g) => g.agents.includes(name)) ??
    robots.groups.find((g) => g.agents.includes('*')) ??
    null
  );
}

/** 가장 긴 규칙이 이긴다. 같은 길이면 Allow가 이긴다(표준 관례). */
function isPathAllowed(robots, bot, path) {
  const group = groupFor(robots, bot);
  if (!group) return true;
  const match = (rules) =>
    rules.filter((r) => r !== '' && path.startsWith(r)).reduce((max, r) => Math.max(max, r.length), -1);
  const disallow = match(group.disallow);
  const allow = match(group.allow);
  if (disallow === -1) return true;
  return allow >= disallow;
}

// ── 응답 시간 (packages/pipeline/src/speed.ts 이식) ─────────

/** 이보다 느리면 SLOW_RESPONSE. 설계서의 크롤 예산 위험 임계(TTFB 1,500ms). */
const SLOW_RESPONSE_MS = 1500;

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function measureResponseMs(fetchOnce, { samples = 3, now = Date.now } = {}) {
  const times = [];
  for (let i = 0; i < samples; i++) {
    const start = now();
    await fetchOnce();
    times.push(Math.round(now() - start));
  }
  return { samples: times, medianMs: median(times) };
}

export { checkJsonLd, extractOgSiteName, hasMetaAuthor, median, measureResponseMs, SLOW_RESPONSE_MS };

// ── 본체 ────────────────────────────────────────────────────

export async function analyzeSite(rawUrl) {
  const url = new URL(rawUrl);
  assertPublicUrl(url);

  const special = detectSpecialChannel(url.hostname);
  if (special) {
    return {
      url: url.href,
      channel: special.kind,
      analyzed: false,
      reason: special.note,
      whatToDo: special.todo,
    };
  }

  const origin = url.origin;
  const path = url.pathname || '/';

  const timed = async () => {
    const start = Date.now();
    const res = await get(url.href);
    return { res, ms: Date.now() - start };
  };
  const [first, robotsRes] = await Promise.all([timed(), get(`${origin}/robots.txt`)]);
  const page = first.res;

  if (!page.ok) {
    return {
      url: url.href,
      error: `페이지를 가져오지 못했습니다 (HTTP ${page.status}${page.error ? ` · ${page.error}` : ''})`,
    };
  }

  // 응답 시간: 위의 첫 요청에 2회를 더해 3회 중앙값. 한 번만 재면 네트워크가 튄 순간이 곧 판정이 된다.
  const more = await measureResponseMs(() => get(url.href), { samples: 2 });
  const responseSamples = [first.ms, ...more.samples];
  const responseMs = { samples: responseSamples, medianMs: median(responseSamples) };

  const html = page.body;
  const text = extractText(html);
  const issues = [];
  const add = (rule, detail) => issues.push({ rule, detail });

  // ── robots.txt ──
  const robotsExists = robotsRes.ok && robotsRes.body.trim().length > 0;
  const robots = robotsExists ? parseRobots(robotsRes.body) : { groups: [], sitemaps: [] };

  if (!robotsExists) {
    add('ROBOTS_TXT_MISSING', 'robots.txt가 없습니다.');
  } else {
    const blockedAi = AI_CRAWLERS.filter((bot) => !isPathAllowed(robots, bot, path));
    const blockedSearch = SEARCH_CRAWLERS.filter((bot) => !isPathAllowed(robots, bot, path));
    if (blockedAi.length) add('AI_CRAWLER_BLOCKED', `차단된 AI 크롤러: ${blockedAi.join(', ')}`);
    if (blockedSearch.length)
      add('SEARCH_CRAWLER_BLOCKED', `차단된 검색 크롤러: ${blockedSearch.join(', ')}`);
  }

  // ── sitemap ──
  let sitemapFound = robots.sitemaps.length > 0;
  if (!sitemapFound) {
    const probe = await get(`${origin}/sitemap.xml`);
    sitemapFound = probe.ok && /<(urlset|sitemapindex)/i.test(probe.body);
  }
  if (!sitemapFound) add('SITEMAP_MISSING', 'sitemap.xml을 찾지 못했습니다.');

  // ── 페이지 ──
  if (metaRobotsNoindex(html)) {
    add('META_ROBOTS_NOINDEX', 'robots 메타 태그에 noindex가 설정되어 있습니다.');
  }
  if (metaRobotsNosnippet(html)) {
    add('META_NOSNIPPET', 'robots 메타 태그에 nosnippet(또는 max-snippet:0)이 설정되어 있습니다. 답변 후보에서 빠집니다.');
  }

  const metaTitle = extractMetaTitle(html);
  if (!metaTitle) add('META_TITLE_MISSING', '페이지에 <title> 태그가 없습니다.');
  else {
    const w = displayWidth(metaTitle);
    if (w > TITLE_MAX_WIDTH)
      add('TITLE_TOO_LONG', `제목이 깁니다(한글 약 ${Math.round(w / 2)}자). 검색 결과에서 잘립니다.`);
    else if (w < TITLE_MIN_WIDTH) add('TITLE_TOO_SHORT', `제목이 짧습니다(한글 약 ${Math.round(w / 2)}자).`);
  }

  const metaDescription = extractMetaDescription(html);
  if (!metaDescription) add('META_DESC_MISSING', '메타 설명(meta description)이 없습니다.');
  else {
    const w = displayWidth(metaDescription);
    if (w > DESC_MAX_WIDTH)
      add('DESC_TOO_LONG', `메타 설명이 깁니다(한글 약 ${Math.round(w / 2)}자). 뒷부분이 잘립니다.`);
    else if (w < DESC_MIN_WIDTH)
      add('DESC_TOO_SHORT', `메타 설명이 짧습니다(한글 약 ${Math.round(w / 2)}자).`);
  }

  if (!hasCanonical(html)) add('CANONICAL_MISSING', 'canonical 태그가 없습니다.');

  const og = checkOpenGraph(html);
  if (og.missing.length) add('OG_TAGS_MISSING', `Open Graph 태그가 없습니다: ${og.missing.join(', ')}`);

  const h1Count = countH1(html);
  if (h1Count === 0) add('H1_MISSING', '<h1> 대제목이 없습니다.');
  else if (h1Count > 1) add('H1_MULTIPLE', `<h1>이 ${h1Count}개 있습니다(1개여야 합니다).`);
  if (hasHeadingLevelSkip(html))
    add('HEADING_LEVEL_SKIP', '제목 단계를 건너뛴 곳이 있습니다(예: H1 다음 H3).');

  if (hasImagesWithoutAlt(html)) add('IMG_ALT_MISSING', 'alt 속성이 없는 이미지가 있습니다.');
  if (!hasFavicon(html)) add('FAVICON_MISSING', '파비콘(<link rel="icon">)이 없습니다.');

  const jsonLd = checkJsonLd(html);
  if (!jsonLd.present) add('NO_STRUCTURED_DATA', 'JSON-LD 등 구조화 데이터가 없습니다.');
  else if (jsonLd.empty) add('EMPTY_JSON_LD', 'JSON-LD 태그는 있으나 내용이 비어 있습니다.');
  else if (!jsonLd.valid) add('INVALID_JSON_LD', 'JSON-LD가 문법 오류로 해석되지 않습니다.');

  // 스키마로 "이 페이지는 글"이라고 밝혀 놓고 작성자를 비운 경우만 본다. 홈·소개 페이지에 author를 요구하면 헛걸린다.
  if (jsonLd.articleWithoutAuthor && !hasMetaAuthor(html))
    add('ARTICLE_AUTHOR_MISSING', `글 스키마(${[...new Set(jsonLd.articleTypes)].join(', ')})는 있는데 author가 없습니다.`);

  // 앱은 진단한 페이지 전부를 보고 사이트 수준으로 한 번 판정한다. 여기는 한 페이지뿐이라
  // 홈이 아니면 "WebSite 스키마는 홈에 두는 것"이라는 유보를 붙인다.
  const siteName = extractOgSiteName(html) ?? jsonLd.siteName;
  if (!siteName)
    add(
      'SITE_NAME_MISSING',
      path === '/'
        ? '사이트 이름(og:site_name 또는 WebSite·Organization 스키마의 name)이 없습니다.'
        : '이 페이지에 사이트 이름(og:site_name·WebSite 스키마 name)이 없습니다. WebSite 스키마는 홈페이지(루트)에 두는 것이라, 홈 주소로도 한 번 돌려보세요.',
    );

  if (responseMs.medianMs > SLOW_RESPONSE_MS)
    add('SLOW_RESPONSE', `HTML 응답에 ${responseMs.medianMs}ms 걸립니다(3회 측정 ${responseMs.samples.join('·')}ms의 중앙값).`);

  const wordCount = countWords(text);
  if (wordCount < THIN_CONTENT_WORDS) add('THIN_CONTENT', `본문이 약 ${wordCount}단어로 짧습니다.`);

  return {
    url: url.href,
    fetchedAt: new Date().toISOString(),
    // AI 크롤러가 JS 없이 읽어낸 본문의 양. 이 값이 작으면 화면에 아무리 내용이 많아도
    // AI에게는 그만큼만 보인다.
    rawTextChars: text.length,
    wordCount,
    metaTitle,
    metaDescription,
    siteName,
    jsonLdTypes: jsonLd.types,
    // 같은 페이지를 3번 받은 시간(ms)과 중앙값. 진단하는 쪽 네트워크의 영향을 받는다.
    responseMs,
    robotsTxt: robotsExists ? 'found' : 'missing',
    sitemap: sitemapFound ? 'found' : 'missing',
    issues: attachPrescriptions(issues),
    skipped: [
      {
        rule: 'CSR_LOW_COVERAGE',
        reason:
          '브라우저가 없어 렌더링 결과와 비교할 수 없습니다. CSR/SSR 판별과 봇 수집율은 판정하지 않았습니다 — SSR이라고 단정하지 마세요.',
        hint: `raw HTML에서 뽑은 본문이 ${text.length}자입니다. 화면에 보이는 양보다 눈에 띄게 적다면 자바스크립트로 그리는 부분이 있다는 신호입니다.`,
      },
    ],
  };
}

// 직접 실행할 때만 CLI로 동작한다. MCP 서버가 analyzeSite를 import해 쓰므로,
// 이 가드가 없으면 import하는 순간 인자를 찾다가 프로세스를 죽인다.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const target = process.argv[2];
  if (!target) {
    console.error('사용법: node analyze-site.mjs <URL>');
    process.exit(2);
  }

  analyzeSite(target)
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((err) => {
      console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }, null, 2));
      process.exit(1);
    });
}
