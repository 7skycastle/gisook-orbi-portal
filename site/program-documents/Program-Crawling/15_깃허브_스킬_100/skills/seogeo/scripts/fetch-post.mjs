#!/usr/bin/env node
/**
 * 네이버 블로그 글을 주소만으로 가져온다.
 *
 * `blog.naver.com/아이디/글번호`를 열면 껍데기 페이지가 오고, 본문은 그 안의 iframe이
 * `PostView.naver`에서 따로 받아온다. 그래서 주소 그대로 읽으면 글이 없다. iframe이 받는
 * 주소를 직접 열면 본문이 서버에서 통째로 내려온다 — 이 스크립트는 그걸 열어 글만 골라낸다.
 * 오래 "PostView 주소로 바꿔 열어 복사해 달라"고 사용자에게 시키던 일이다.
 *
 * 사진은 세기만 한다. 사진 속 글자는 읽을 수 없고, 그 사실을 숨기면 카드뉴스형 글이
 * "본문이 없다"가 아니라 "본문이 짧다"로 잘못 판정된다. 결과의 imageCount를 사용자에게 말하라.
 *
 * 사용법:
 *   node fetch-post.mjs <네이버 블로그 글 URL>
 *
 * 결과는 JSON: { channel, sourceUrl, fetchedUrl, title, body, imageCount }
 * body는 줄 단위이고 소제목은 `## `로 시작한다. 가져온 글은 B(글 고치기)로 간다 —
 * 채널은 naver-blog다. 실패하면 { error } 와 종료 코드 1.
 *
 * 원본: packages/pipeline의 channels/naver-blog.ts / article/import.ts
 */

import { safeGet } from './safe-get.mjs';

const UA = 'Mozilla/5.0 (compatible; SEOGEO-Skill/1.0; +https://github.com/7skycastle/seogeo)';
const TIMEOUT_MS = 15_000;

// ── 주소 ────────────────────────────────────────────────────

const BLOG_ID_RE = /^[A-Za-z0-9_-]+$/;
const LOG_NO_RE = /^\d+$/;

function makeRef(blogId, logNo) {
  if (!blogId || !logNo) return null;
  if (!BLOG_ID_RE.test(blogId) || !LOG_NO_RE.test(logNo)) return null;
  return { blogId, logNo };
}

/**
 * 세 가지 꼴이 돌아다닌다:
 *   blog.naver.com/{아이디}/{글번호}                  신형 permalink. 모바일(m.)도 같다
 *   blog.naver.com/PostView.naver?blogId=&logNo=       iframe이 받는 주소. 옛 PostView.nhn도 같다
 *   blog.naver.com/{아이디}?Redirect=Log&logNo=         구형 permalink
 * 글번호가 없으면(블로그 홈) null.
 */
export function parseNaverPostUrl(rawUrl) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (host !== 'blog.naver.com' && host !== 'm.blog.naver.com') return null;

  const segments = u.pathname.split('/').filter(Boolean);
  const first = segments[0] ?? '';
  if (/^PostView\.(naver|nhn)$/i.test(first)) {
    return makeRef(u.searchParams.get('blogId'), u.searchParams.get('logNo'));
  }
  const logNoParam = u.searchParams.get('logNo');
  if (logNoParam) return makeRef(first, logNoParam);
  return makeRef(first, segments[1]);
}

export function naverPostViewUrl(ref) {
  return `https://blog.naver.com/PostView.naver?blogId=${encodeURIComponent(ref.blogId)}&logNo=${encodeURIComponent(ref.logNo)}`;
}

// ── HTML → 글 ────────────────────────────────────────────────

function decodeEntities(value) {
  return value
    .replace(/&(?:amp|#38|#x26);/gi, '&')
    .replace(/&(?:quot|#34|#x22);/gi, '"')
    .replace(/&(?:apos|#39|#x27);/gi, "'")
    .replace(/&(?:lt|#60|#x3c);/gi, '<')
    .replace(/&(?:gt|#62|#x3e);/gi, '>');
}

/** `<div`로 시작하는 요소의 안쪽 HTML을 짝이 맞는 `</div>`까지. 본문 안에 div가 수백 개 중첩돼 있다. */
function sliceDivInner(html, openIndex) {
  const re = /<\/?div\b/g;
  re.lastIndex = openIndex;
  let depth = 0;
  let m;
  while ((m = re.exec(html))) {
    depth += m[0] === '<div' ? 1 : -1;
    if (depth === 0) return html.slice(html.indexOf('>', openIndex) + 1, m.index);
  }
  return null;
}

function findDivByClass(html, className) {
  const m = new RegExp(`<div\\b[^>]*\\bclass="[^"]*\\b${className}\\b[^"]*"`).exec(html);
  return m ? sliceDivInner(html, m.index) : null;
}

const ZWSP = String.fromCharCode(0x200b);
const NBSP = String.fromCharCode(0xa0);

/** 태그를 벗기고 글자만. 편집기가 빈 줄에 넣는 U+200B는 글자가 아니라 지운다. */
function textOf(fragment) {
  return decodeEntities(
    fragment
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&(?:nbsp|#160|#xa0);/gi, ' ')
      .replace(/&(?:#8203|#x200b);/gi, ''),
  )
    .split(ZWSP)
    .join('')
    .split(NBSP)
    .join(' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .trim();
}

/** SmartEditor ONE은 글자가 있는 자리마다 `se-text-paragraph`를 쓴다. 빈 문단은 빈 문자열로 남긴다. */
function paragraphsOf(fragment) {
  return [...fragment.matchAll(/<p\b[^>]*\bclass="[^"]*\bse-text-paragraph\b[^"]*"[^>]*>([\s\S]*?)<\/p>/g)]
    .flatMap((m) => textOf(m[1] ?? '').split('\n'));
}

const nonEmpty = (lines) => lines.filter((line) => line.length > 0);

function textByClass(fragment, className) {
  const m = new RegExp(`<[a-z]+\\b[^>]*\\bclass="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/[a-z]+>`).exec(fragment);
  const text = m ? textOf(m[1] ?? '') : '';
  return text || null;
}

/** 블록 하나를 줄들로. 종류별로 글이 들어 있는 자리가 다르다. */
function linesOfComponent(type, chunk) {
  switch (type) {
    case 'sectionTitle':
      return { lines: nonEmpty(paragraphsOf(chunk)).map((line) => `## ${line}`), images: 0 };
    case 'text':
    case 'quotation':
      return { lines: paragraphsOf(chunk), images: 0 };
    case 'table': {
      const rows = [...chunk.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((row) =>
        [...row[0].matchAll(/<t[dh]\b[\s\S]*?<\/t[dh]>/g)]
          .map((cell) => nonEmpty(paragraphsOf(cell[0])).join(' '))
          .join(' | '),
      );
      return { lines: nonEmpty(rows), images: 0 };
    }
    case 'oglink': {
      const title = textByClass(chunk, 'se-oglink-title');
      const url = textByClass(chunk, 'se-oglink-url');
      const line = [title, url ? `(${url})` : null].filter(Boolean).join(' ');
      return { lines: line ? [line] : [], images: 0 };
    }
    case 'placesMap':
    case 'map': {
      const line = [textByClass(chunk, 'se-map-title'), textByClass(chunk, 'se-map-address')].filter(Boolean).join(' ');
      return { lines: line ? [`지도: ${line}`] : [], images: 0 };
    }
    case 'code':
      return { lines: textOf(textByClass(chunk, 'se-code-source') ?? '').split('\n'), images: 0 };
    case 'image':
    case 'imageGroup':
    case 'imageStrip':
      // 사진마다 se-image-resource img가 하나. se-module-image로 세면 링크 래퍼까지 잡혀 두 배가 된다.
      return {
        lines: nonEmpty(paragraphsOf(chunk)),
        images: (chunk.match(/<img\b[^>]*\bse-image-resource\b/g) ?? []).length,
      };
    default:
      return { lines: nonEmpty(paragraphsOf(chunk)), images: 0 };
  }
}

function tidyLines(lines) {
  const out = [];
  for (const line of lines) {
    if (line === '' && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(line);
  }
  while (out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

function parseSmartEditorOne(main) {
  const marks = [...main.matchAll(/<div\b[^>]*\bclass="se-component se-([A-Za-z]+)\b[^"]*"/g)].map((m) => ({
    type: m[1] ?? '',
    at: m.index ?? 0,
  }));
  const lines = [];
  let imageCount = 0;
  for (let i = 0; i < marks.length; i++) {
    const chunk = main.slice(marks[i].at, marks[i + 1]?.at ?? main.length);
    const parsed = linesOfComponent(marks[i].type, chunk);
    imageCount += parsed.images;
    if (parsed.lines.length === 0) continue;
    if (lines.length > 0) lines.push('');
    lines.push(...parsed.lines);
  }
  return { body: tidyLines(lines), imageCount };
}

/** 옛 편집기(2018년 이전) 글. 구조 표기 없이 글자만. */
function parseLegacy(area) {
  const imageCount = (area.match(/<img\b/gi) ?? []).length;
  const text = textOf(
    area
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n'),
  );
  return { body: tidyLines(text.split('\n').map((line) => line.trim())), imageCount };
}

function extractTitle(html) {
  const titleArea = findDivByClass(html, 'se-title-text');
  const fromEditor = titleArea ? nonEmpty(paragraphsOf(titleArea))[0] : undefined;
  if (fromEditor) return fromEditor;
  const og = /<meta\b[^>]*\bproperty="og:title"[^>]*\bcontent="([^"]*)"/i.exec(html);
  return (og && textOf(og[1] ?? '')) || null;
}

/** 본문 영역을 못 찾으면 null — 비공개·삭제·모르는 편집기. 빈 글과 못 읽은 글은 다르다. */
export function parseNaverPostHtml(html) {
  const title = extractTitle(html);
  const main = findDivByClass(html, 'se-main-container');
  if (main !== null) return { title, ...parseSmartEditorOne(main) };
  const legacy = /<div\b[^>]*\bid="postViewArea"/.exec(html);
  if (legacy) {
    const area = sliceDivInner(html, legacy.index);
    if (area !== null) return { title, ...parseLegacy(area) };
  }
  return null;
}

// ── 가져오기 ────────────────────────────────────────────────

/** analyze-site.mjs와 같은 이유로 safeGet을 쓴다. 반환 모양 { status, body, error? }는 그대로다. */
async function get(url) {
  const res = await safeGet(url, {
    timeoutMs: TIMEOUT_MS,
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*' },
  });
  return res.error ? { status: 0, body: '', error: res.error } : { status: res.status, body: res.body };
}

export async function fetchPost(rawUrl, fetchHtml = get) {
  let u;
  try {
    u = new URL(String(rawUrl).trim());
  } catch {
    return { error: '주소 형식이 올바르지 않습니다.' };
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'blog.naver.com' && host !== 'm.blog.naver.com') {
    return { error: '주소로 가져올 수 있는 것은 네이버 블로그 글뿐입니다. 다른 곳의 글은 본문을 받아라.' };
  }
  const ref = parseNaverPostUrl(u.href);
  if (!ref) {
    return { error: '글 주소가 아니라 블로그 주소다. 글을 열고 그 주소(blog.naver.com/아이디/글번호)를 받아라.' };
  }

  const fetchedUrl = naverPostViewUrl(ref);
  const res = await fetchHtml(fetchedUrl);
  if (res.error) return { error: `가져오지 못했다: ${res.error}` };
  if (res.status === 404) return { error: '네이버에 그 글이 없다(404). 지워졌거나 비공개 글일 수 있다.' };
  if (res.status >= 400) return { error: `네이버가 ${res.status}로 응답했다. 본문을 받아라.` };

  const post = parseNaverPostHtml(res.body);
  if (!post) return { error: '본문 영역을 찾지 못했다. 비공개 글이거나 모르는 편집기다. 본문을 받아라.' };
  if (post.body.replace(/\s/g, '').length === 0) {
    return {
      error:
        post.imageCount > 0
          ? `글자가 없는 글이다 — 사진 ${post.imageCount}장뿐. 사진 속 글은 읽을 수 없으니 글로 옮겨 달라고 하라.`
          : '글자가 없는 글이다.',
    };
  }

  return {
    channel: 'naver-blog',
    sourceUrl: u.href,
    fetchedUrl,
    title: post.title,
    body: post.body,
    imageCount: post.imageCount,
  };
}

// ── CLI ─────────────────────────────────────────────────────

// analyze-site.mjs와 같은 판별. MCP 서버가 import할 때는 CLI 부분이 돌면 안 된다.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const url = process.argv[2];
  if (!url) {
    console.error('사용법: node fetch-post.mjs <네이버 블로그 글 URL>');
    process.exit(2);
  }
  const result = await fetchPost(url);
  console.log(JSON.stringify(result, null, 2));
  if (result.error) process.exit(1);
}
