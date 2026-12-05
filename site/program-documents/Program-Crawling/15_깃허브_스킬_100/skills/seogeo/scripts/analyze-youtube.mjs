#!/usr/bin/env node
/**
 * 유튜브 영상을 진단한다.
 *
 * 웹페이지 룰(h1·canonical·JSON-LD)은 여기서 의미가 없다. 영상 올린 사람이 고칠 수 있는 것은
 * 제목·설명·챕터·자막·해시태그뿐이라, 그 다섯 가지만 본다.
 *
 * **자막 본문은 받아올 수 없다.** captionTracks는 페이지에 보이지만 그 baseUrl에는 유튜브가
 * 서명과 만료시간을 걸어둬서 부르면 빈 응답이 온다. 그래서 자막의 **존재와 종류**까지만 본다.
 * 그것만으로도 진단거리가 된다 — 자동 생성 자막만 있으면 인식 오류로 AI가 내용을 잘못 읽는다.
 *
 * 유튜브 HTML은 1.4MB가 넘고 구조가 예고 없이 바뀐다. 그래서 통째로 파싱하지 않고 필요한 JSON 키
 * 주변만 좁게 오려내며, 필드 하나가 깨져도 나머지 진단이 죽지 않도록 전부 실패 시 null/빈 배열로 떨어진다.
 *
 * 사용법:
 *   node analyze-youtube.mjs <영상 URL 또는 videoId>
 *
 * 원본: packages/pipeline의 channels/youtube.ts, youtube-diagnosis.ts
 */

import { attachPrescriptions } from './analyze-site.mjs';
import { safeGet } from './safe-get.mjs';

const UA = 'Mozilla/5.0 (compatible; SEOGEO-Skill/1.0; +https://github.com/7skycastle/seogeo)';
const TIMEOUT_MS = 20_000;

/** 제목 표시폭 상한. 검색 결과와 추천 카드에서 잘리는 지점이다. */
const YT_TITLE_MAX_WIDTH = 70;
/** 설명 최소 글자 수. 표시폭 보정 없이 글자 수 그대로 쓰는 게 관례다. */
const YT_DESC_MIN_CHARS = 200;

const safe = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

const decodeEntities = (v) =>
  v
    .replace(/&(?:amp|#38|#x26);/gi, '&')
    .replace(/&(?:quot|#34|#x22);/gi, '"')
    .replace(/&(?:apos|#39|#x27);/gi, "'")
    .replace(/&(?:lt|#60|#x3c);/gi, '<')
    .replace(/&(?:gt|#62|#x3e);/gi, '>');

/** 한글은 라틴 문자의 약 2배 폭을 차지한다. 글자 수로 재면 한국어 제목을 잘못 판정한다. */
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

// ── JSON 오려내기 ───────────────────────────────────────────

/**
 * `"key":"..."` 값을 이스케이프 상태 그대로 오려낸다.
 * 이스케이프된 따옴표(\")에서 멈추지 않도록 백슬래시를 만나면 다음 한 글자를 통째로 건너뛴다.
 */
function extractJsonStringAfterKey(html, key) {
  const marker = `"${key}":"`;
  const start = html.indexOf(marker);
  if (start === -1) return null;

  let i = start + marker.length;
  let result = '';
  while (i < html.length) {
    const ch = html[i];
    if (ch === '\\') {
      result += ch + (html[i + 1] ?? '');
      i += 2;
      continue;
    }
    if (ch === '"') break;
    result += ch;
    i++;
  }
  return result;
}

const jsonUnescape = (raw) => safe(() => JSON.parse(`"${raw}"`), raw);

/**
 * `"key":[...]` 배열을 괄호 균형을 맞춰 오려낸다.
 * 배열 안 객체가 다시 배열을 품는 경우(captionTracks의 name.runs)가 있어 첫 `]`에서 멈추면 잘린다.
 */
function extractJsonArrayAfterKey(html, key) {
  const marker = `"${key}":[`;
  const start = html.indexOf(marker);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let result = '';

  for (let i = start + marker.length - 1; i < html.length; i++) {
    const ch = html[i];
    result += ch;

    if (inString) {
      if (ch === '\\') {
        i++;
        result += html[i] ?? '';
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }

    if (ch === '"') inString = true;
    else if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) break;
    }
  }
  return result;
}

// ── 필드 추출 ───────────────────────────────────────────────

function extractVideoId(html) {
  // canonical이 가장 깨끗하다 — 페이지 곳곳의 "videoId"는 추천 영상을 가리킬 수 있다.
  const canonical = html.match(/<link rel="canonical" href="([^"]+)">/i);
  if (canonical?.[1]) {
    const v = safe(() => new URL(canonical[1]).searchParams.get('v'), null);
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
  }
  const itemprop = html.match(/<meta itemprop="identifier" content="([A-Za-z0-9_-]{11})">/);
  if (itemprop?.[1]) return itemprop[1];
  return html.match(/"videoId":"([A-Za-z0-9_-]{11})"/)?.[1] ?? null;
}

function extractTitle(html) {
  // <title>에는 " - YouTube"가 붙는다. itemprop="name"이 더 깨끗한 원본이라 우선한다.
  for (const re of [
    /<meta itemprop="name" content="([^"]*)">/,
    /<meta property="og:title" content="([^"]*)">/,
  ]) {
    const v = html.match(re)?.[1];
    if (v) {
      const value = decodeEntities(v).trim();
      if (value) return value;
    }
  }
  const titleTag = html.match(/<title>([^<]*)<\/title>/i)?.[1];
  if (titleTag) {
    const value = decodeEntities(titleTag).replace(/\s*-\s*YouTube$/, '').trim();
    if (value) return value;
  }
  return null;
}

function extractDescription(html) {
  // og:description은 검색결과용으로 잘려 있다. shortDescription이 전체 설명이다.
  const raw = extractJsonStringAfterKey(html, 'shortDescription');
  if (raw) {
    const value = jsonUnescape(raw).trim();
    if (value) return value;
  }
  const og = html.match(/<meta property="og:description" content="([^"]*)">/)?.[1];
  return og ? decodeEntities(og).trim() || null : null;
}

const extractChannelName = (html) => {
  const raw = extractJsonStringAfterKey(html, 'author');
  return raw ? jsonUnescape(raw).trim() || null : null;
};

function extractUploadDate(html) {
  const raw = extractJsonStringAfterKey(html, 'uploadDate');
  if (raw) {
    const value = jsonUnescape(raw).trim();
    if (value) return value;
  }
  return html.match(/<meta itemprop="datePublished" content="([^"]*)">/)?.[1]?.trim() || null;
}

function extractDurationSeconds(html) {
  // ISO 8601(PT45M57S)이 lengthSeconds보다 검색엔진이 실제로 참고하는 값이다.
  const meta = html.match(/<meta itemprop="duration" content="PT([^"]*)">/)?.[1];
  if (meta) {
    const p = meta.match(/^(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
    if (p) return Number(p[1] ?? 0) * 3600 + Number(p[2] ?? 0) * 60 + Number(p[3] ?? 0);
  }
  const len = html.match(/"lengthSeconds":"(\d+)"/)?.[1];
  return len ? Number(len) : null;
}

/** 태그 없는 영상에도 유튜브가 넣는 기본 문구. 이게 나오면 영상 태그가 아니다. */
const DEFAULT_KEYWORDS = [
  ['동영상', '공유', '카메라폰', '동영상폰', '무료', '올리기'].join(','),
  ['video', 'sharing', 'camera phone', 'video phone', 'free', 'upload'].join(','),
];

function extractKeywords(html) {
  const jsonRaw = extractJsonArrayAfterKey(html, 'keywords');
  if (jsonRaw) {
    const tags = safe(() => {
      const parsed = JSON.parse(jsonRaw);
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()) : [];
    }, []);
    if (tags.length) return tags;
  }
  const meta = html.match(/<meta name="keywords" content="([^"]*)">/)?.[1];
  if (meta) {
    const tokens = decodeEntities(meta).split(',').map((s) => s.trim()).filter(Boolean);
    if (tokens.length && !DEFAULT_KEYWORDS.includes(tokens.join(','))) return tokens;
  }
  return [];
}

function captionTrackName(nameField) {
  if (!nameField || typeof nameField !== 'object') return '';
  if (typeof nameField.simpleText === 'string') return nameField.simpleText;
  if (Array.isArray(nameField.runs)) {
    return nameField.runs.map((r) => (typeof r?.text === 'string' ? r.text : '')).join('');
  }
  return '';
}

function extractCaptionTracks(html) {
  const raw = extractJsonArrayAfterKey(html, 'captionTracks');
  if (!raw) return [];
  return safe(() => {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t) => t && typeof t === 'object')
      .map((t) => {
        const kind = typeof t.kind === 'string' && t.kind !== '' ? t.kind : undefined;
        // baseUrl은 담지 않는다 — 서명·만료가 걸려 있어 불러도 빈 응답이 온다.
        return {
          languageCode: typeof t.languageCode === 'string' ? t.languageCode : '',
          name: captionTrackName(t.name),
          kind,
          isAutoGenerated: kind === 'asr',
        };
      });
  }, []);
}

// "0:00 인트로", "0:00 - 인트로", "1:23:45 마무리" 모두 지원.
const CHAPTER_LINE_RE = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s*[-–—:]?\s*(.+)$/;

function extractChapters(description) {
  if (!description) return [];
  const chapters = [];
  for (const rawLine of description.split(/\r?\n/)) {
    const m = CHAPTER_LINE_RE.exec(rawLine.trim());
    const label = m?.[4]?.trim();
    if (!label) continue;
    chapters.push({
      startSeconds: (m[1] ? Number(m[1]) : 0) * 3600 + Number(m[2]) * 60 + Number(m[3]),
      label,
    });
  }
  return chapters;
}

/** URL의 #fragment와 헷갈리지 않도록 공백/줄 시작 뒤의 것만 잡는다. */
function extractHashtags(text) {
  if (!text) return [];
  const found = new Set();
  for (const m of text.matchAll(/(?:^|\s)(#[\p{L}\p{N}_]+)/gu)) found.add(m[1]);
  return [...found];
}

function parseYoutubeVideoHtml(html) {
  const description = safe(() => extractDescription(html), null);
  return {
    videoId: safe(() => extractVideoId(html), null),
    title: safe(() => extractTitle(html), null),
    description,
    channelName: safe(() => extractChannelName(html), null),
    uploadDate: safe(() => extractUploadDate(html), null),
    durationSeconds: safe(() => extractDurationSeconds(html), null),
    keywords: safe(() => extractKeywords(html), []),
    hashtags: description ? safe(() => extractHashtags(description), []) : [],
    captionTracks: safe(() => extractCaptionTracks(html), []),
    chapters: description ? safe(() => extractChapters(description), []) : [],
  };
}

// ── 진단 ────────────────────────────────────────────────────

/** 유튜브는 첫 항목이 0:00일 때만 챕터로 인식한다. 타임스탬프가 있어도 그게 아니면 소용없다. */
const hasRecognizedChapters = (meta) =>
  meta.chapters.length > 0 && meta.chapters[0]?.startSeconds === 0;

function diagnose(meta) {
  const issues = [];
  const add = (rule, detail) => issues.push({ rule, detail });

  if (meta.captionTracks.length === 0) {
    add('YT_NO_CAPTION', '자막이 하나도 없습니다.');
  } else if (meta.captionTracks.every((t) => t.isAutoGenerated)) {
    const langs = [...new Set(meta.captionTracks.map((t) => t.languageCode))].join(', ');
    add(
      'YT_AUTO_CAPTION_ONLY',
      `자막이 자동 생성(${langs || '알 수 없음'}) ${meta.captionTracks.length}개뿐이고 사람이 검수한 자막이 없습니다.`,
    );
  }

  if (!hasRecognizedChapters(meta)) {
    add(
      'YT_NO_CHAPTERS',
      meta.chapters.length === 0
        ? '챕터(타임스탬프)가 없습니다.'
        : `타임스탬프가 ${meta.chapters.length}개 있지만 첫 항목이 0:00이 아니어서 유튜브가 챕터로 인식하지 않습니다.`,
    );
  }

  const descLength = meta.description?.length ?? 0;
  if (descLength < YT_DESC_MIN_CHARS) {
    add('YT_DESC_TOO_SHORT', `설명이 ${descLength}자로 짧습니다.`);
  }

  if (meta.title) {
    const width = displayWidth(meta.title);
    if (width > YT_TITLE_MAX_WIDTH) {
      add('YT_TITLE_TOO_LONG', `제목이 표시폭 ${width}(약 ${Math.round(width / 2)}자 분량)로 잘릴 수 있습니다.`);
    }
  }

  return issues;
}

// ── 본체 ────────────────────────────────────────────────────

function toWatchUrl(input) {
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) return `https://www.youtube.com/watch?v=${input}`;
  const url = new URL(input);
  if (url.hostname === 'youtu.be') {
    return `https://www.youtube.com/watch?v=${url.pathname.slice(1)}`;
  }
  const v = url.searchParams.get('v');
  if (v) return `https://www.youtube.com/watch?v=${v}`;
  // /shorts/<id> 형태
  const shorts = url.pathname.match(/^\/shorts\/([A-Za-z0-9_-]{11})/);
  if (shorts) return `https://www.youtube.com/watch?v=${shorts[1]}`;
  throw new Error(`영상 주소로 보이지 않습니다: ${input}`);
}

export async function analyzeYoutube(input) {
  const watchUrl = toWatchUrl(input);

  // 유튜브 주소로 정규화된 뒤라 사설망일 리는 없지만, 가져오는 경로는 한 곳으로 둔다.
  const res = await safeGet(watchUrl, {
    timeoutMs: TIMEOUT_MS,
    // 한국어 페이지를 받아야 기본 keywords 문구 판별이 맞는다.
    headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.5' },
  });
  if (res.error) return { url: watchUrl, error: res.error };
  if (!res.ok) return { url: watchUrl, error: `페이지를 가져오지 못했습니다 (HTTP ${res.status})` };
  const html = res.body;

  const meta = parseYoutubeVideoHtml(html);
  if (!meta.title && !meta.description) {
    return {
      url: watchUrl,
      error:
        '영상 정보를 읽지 못했습니다. 유튜브가 페이지 구조를 바꿨거나 비공개·삭제된 영상일 수 있습니다. 제목과 설명을 직접 붙여넣어 주세요.',
    };
  }

  return {
    url: watchUrl,
    channel: 'youtube-video',
    meta: {
      ...meta,
      descriptionChars: meta.description?.length ?? 0,
      titleWidth: meta.title ? displayWidth(meta.title) : null,
      captionSummary:
        meta.captionTracks.length === 0
          ? '없음'
          : meta.captionTracks.every((t) => t.isAutoGenerated)
            ? `자동 생성만 ${meta.captionTracks.length}개`
            : `사람이 올린 자막 포함 ${meta.captionTracks.length}개`,
    },
    // 처방(why·how)을 붙여 준다. rules.md를 통째로 읽지 않아도 된다.
    issues: attachPrescriptions(diagnose(meta)),
    notAnalyzed: [
      {
        what: '자막 본문',
        reason:
          '유튜브가 자막 URL에 서명과 만료시간을 걸어둬서 본문을 받아올 수 없습니다. 자막의 존재와 종류까지만 판정했습니다.',
      },
    ],
  };
}

// 직접 실행할 때만 CLI로 동작한다 (analyze-site.mjs와 같은 이유).
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const input = process.argv[2];
  if (!input) {
    console.error('사용법: node analyze-youtube.mjs <영상 URL 또는 videoId>');
    process.exit(2);
  }

  analyzeYoutube(input)
    .then((r) => console.log(JSON.stringify(r, null, 2)))
    .catch((err) => {
      console.error(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }, null, 2));
      process.exit(1);
    });
}
