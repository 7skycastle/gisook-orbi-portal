#!/usr/bin/env node
/**
 * 절 단위로 "답이 앞에 있는가"를 센다 — 답변 엔진(피처드 스니펫·AI 개요·AI 답변) 최적화용.
 *
 * 5축 중 1축(질문에 답하는가)·2축(결론이 앞에 있는가)는 글을 읽고 매기지만, 그 근거가 되는 수는
 * 코드가 세야 빠뜨리지 않는다: 소제목이 몇 개이고 그중 질문·검색어 꼴이 몇 개인지, 각 절의
 * 첫 문단이 답인지 예고("알아보겠습니다")인지, 정의문이 있는지, FAQ 묶음이 있는지.
 * 스니펫과 AI 개요는 글이 아니라 **절**을 떼어 가므로, 글 전체의 결론이 앞에 있어도
 * 절마다 답이 앞에 없으면 뽑히지 않는다.
 *
 * 이것은 측정이지 판정이 아니다. "질문 꼴"과 "예고"는 한국어 어미·표현으로 잡는 휴리스틱이라
 * 놓치거나 잘못 잡을 수 있다. 결과는 근거로 쓰고, 결론은 글을 읽고 내려라.
 *
 * 사용법:
 *   node check-answers.mjs <글 파일> [--channel blog|naver-blog|tistory|brunch|website|news|youtube|instagram] [--brief]
 *
 * 입력은 스킬이 쓰는 마크다운 관습(`#` 소제목, `-` 목록)을 따른 텍스트.
 * 결과는 JSON: { intro, sections[], summary, issues[], note }
 * --brief면 summary·issues·note만 — 고칠 것은 issues에 다 있고, sections는 지적이 이상할 때만 보면 된다.
 * 절 5개짜리 글에서 전체는 1,200토큰, brief는 그 절반 아래다.
 */

import { readFileSync } from 'node:fs';

// ── 한국어 휴리스틱 ─────────────────────────────────────────

/** 물음표로 끝나거나, 의문사가 있거나, 의문형 어미로 끝나면 질문 꼴. */
const QUESTION_MARK = /[?？]\s*$/;
const INTERROGATIVE = /(무엇|뭐|뭘|어떻게|어떤|어때|왜|언제|어디|누가|누구|얼마|몇|어느|얼마나)/;
const QUESTION_ENDING = /(까|나요|가요|인가|일까|을까|는가|은가|는지)\s*$/;

/**
 * 검색창에 치는 말 꼴. 「재수학원 비용」처럼 질문은 아니지만 사람들이 실제로 그렇게 검색한다.
 * 답변 엔진은 이런 소제목도 질문과 짝을 맞춘다.
 */
const QUERY_NOUN =
  /(방법|하는\s*법|이유|차이|비교|기준|절차|순서|조건|비용|가격|후기|추천|장단점|주의사항|체크리스트|총정리|정리|가이드|팁|준비물|일정|기간|자격|효과|특징|종류|뜻|의미|정의|시기|시간표|커리큘럼|합격률|경쟁률)\s*$/;

/** 답 대신 "이제부터 말하겠다"고 예고하는 문장. 스니펫이 이 문장을 가져가면 아무 정보도 없다. */
const ANNOUNCE =
  /(알아보|살펴보|소개하|소개해|정리해|설명해|설명하|말씀드리|이야기해|다뤄보|다루어보|짚어보|확인해|들여다보|파헤쳐보)\s*(겠|려|보겠|볼게|볼까|드릴|드리|보려|보고자|고자)|^(오늘은|이번 글에서는|이 글에서는|지금부터|본 포스팅에서는|이번 포스팅에서는)/;

/**
 * 「X는 …이다」 정의문. "무엇인가"를 묻는 절에서 그대로 인용되는 단위다.
 *
 * 「이란/란」은 그 자체로 정의 표지라 그대로 믿는다. 「은/는」은 아무 문장에나 있어서(「저희는
 * 합리적입니다」, 「좋은 학원입니다」의 "좋은"까지 잡힌다) 주어가 **그 절의 소제목에 있는 말**일
 * 때만 정의로 친다 — 정의문이란 그 절이 다루는 대상을 설명하는 문장이지, 아무 「는 …이다」가 아니다.
 */
const COPULA =
  '(이다|입니다|을 말한다|를 말한다|을 말합니다|를 말합니다|을 뜻한다|를 뜻한다|을 뜻합니다|를 뜻합니다|을 가리킨다|를 가리킨다|이라고 한다|라고 한다|을 의미한다|를 의미한다|을 의미합니다|를 의미합니다)';
const DEFINITION_STRONG = new RegExp(`(^|[\\s"'「『(])[^\\s.!?。,]{1,30}(이란|란)\\s[^.!?。]{2,80}?${COPULA}[.。]?(\\s|$)`);
const DEFINITION_TOPIC = new RegExp(`(^|[\\s"'「『(])([^\\s.!?。,]{1,30}?)(은|는)\\s[^.!?。]{2,80}?${COPULA}[.。]?(\\s|$)`, 'g');

function hasDefinition(text, subjectHint) {
  if (DEFINITION_STRONG.test(text)) return true;
  if (!subjectHint) return false;
  const hint = subjectHint.replace(/\s/g, '');
  for (const m of text.matchAll(DEFINITION_TOPIC)) {
    const subject = (m[2] ?? '').replace(/\s/g, '');
    if (subject.length >= 2 && hint.includes(subject)) return true;
  }
  return false;
}

const FAQ_HEADING = /(FAQ|자주\s*(묻|하)는\s*질문|Q\s*&\s*A|QnA|Q&A|질문과\s*답|궁금한\s*점|궁금해\s*하는)/i;
const FAQ_QUESTION_LINE = /^(\*\*)?\s*(Q\d*\s*[.:)]|질문\s*[.:)])/i;

const HEADING = /^(#{1,6})\s+(.*)$/;
const LIST_ITEM = /^([-*•]|\d+[.)])\s+/;
const TABLE_ROW = /^\|.*\|$/;

/** FAQ를 붙일 자리가 있는 채널. 뉴스는 관례상 없고, 영상 설명·캡션에는 그런 자리 자체가 없다. */
const FAQ_CHANNELS = new Set(['blog', 'naver-blog', 'tistory', 'brunch', 'website']);

function stripMarks(text) {
  return text.replace(/\*\*|__|`/g, '').trim();
}

function headingForm(text) {
  const t = stripMarks(text);
  if (QUESTION_MARK.test(t) || INTERROGATIVE.test(t) || QUESTION_ENDING.test(t)) return 'question';
  if (QUERY_NOUN.test(t)) return 'query';
  return 'topic';
}

function countSentences(text) {
  const hits = text.match(/[.!?。！？](?=\s|$)/g);
  return hits ? hits.length : text.trim() ? 1 : 0;
}

/**
 * 소제목 다음의 첫 덩어리. 빈 줄이나 다음 소제목 전까지. 목록·표로 시작하면 그 자체가 답일 수 있다 —
 * 스니펫은 목록과 표도 통째로 가져간다.
 */
function firstBlock(lines) {
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i++;
  if (i >= lines.length || HEADING.test(lines[i])) return { kind: 'none', text: '', items: 0 };

  const first = lines[i].trim();
  const kind = TABLE_ROW.test(first) ? 'table' : LIST_ITEM.test(first) ? 'list' : 'paragraph';
  const collected = [];
  let items = 0;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '' || HEADING.test(line)) break;
    // 표의 구분선(|---|)은 내용이 아니다.
    if (kind === 'table' && /^\|(\s*:?-+:?\s*\|)+$/.test(line)) continue;
    if (kind !== 'paragraph') items++;
    collected.push(line.replace(LIST_ITEM, '').replace(/^\||\|$/g, ''));
  }
  return { kind, text: stripMarks(collected.join(' ')), items };
}

/**
 * 첫 덩어리가 "답"인가. 문단이면 예고·되묻기가 아니고 20자는 넘어야 하고,
 * 목록·표면 항목이 둘은 있어야 한다 — 스니펫은 목록과 표도 통째로 가져간다.
 */
function measureBlock(block, subjectHint) {
  const text = block.text;
  const chars = text.replace(/\s/g, '').length;
  const announces = block.kind === 'paragraph' && ANNOUNCE.test(text);
  const opensWithQuestion = block.kind === 'paragraph' && QUESTION_MARK.test(text.split(/(?<=[.!?。！？])\s+/)[0] ?? '');
  const definition = hasDefinition(text, subjectHint);
  const answerUpFront =
    block.kind === 'paragraph'
      ? !announces && !opensWithQuestion && chars >= 20
      : block.kind !== 'none' && block.items >= 2;
  return {
    kind: block.kind,
    chars,
    sentences: countSentences(text),
    items: block.items,
    announces,
    opensWithQuestion,
    hasDefinition: definition,
    answerUpFront,
    preview: text.slice(0, 80),
  };
}

const BRIEF_NOTE =
  '측정이지 판정이 아니다. 지적이 이상하면 --brief 없이 돌려 절마다의 측정치를 보고, 결론은 글을 읽고 내려라.';

// ── 본체 ───────────────────────────────────────────────────

export function checkAnswers(text, options = {}) {
  const channel = options.channel ?? null;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');

  // 소제목 위치를 먼저 찾고, 각 절의 줄 범위를 잡는다.
  const allHeads = [];
  lines.forEach((line, index) => {
    const m = HEADING.exec(line.trim());
    if (m) allHeads.push({ index, level: m[1].length, text: stripMarks(m[2]) });
  });

  // 맨 앞의 `# 제목`은 글 제목이지 소제목이 아니다. 그 아래 첫 덩어리가 도입이다.
  const titleHead = allHeads[0]?.level === 1 ? allHeads[0] : null;
  const heads = titleHead ? allHeads.slice(1) : allHeads;
  const introLines = titleHead
    ? lines.slice(titleHead.index + 1, heads[0]?.index ?? lines.length)
    : lines.slice(0, heads[0]?.index ?? lines.length);
  const intro = measureBlock(firstBlock(introLines), titleHead?.text ?? '');

  const sections = heads.map((head, n) => {
    const end = heads[n + 1]?.index ?? lines.length;
    const block = measureBlock(firstBlock(lines.slice(head.index + 1, end)), head.text);
    const isFaq = FAQ_HEADING.test(head.text);
    let faqPairs = 0;
    if (isFaq) {
      // FAQ 묶음은 하위 소제목(### 질문)까지 포함한다 — 같은 층위나 상위 소제목이 나올 때까지.
      const next = heads.slice(n + 1).find((h) => h.level <= head.level);
      const faqBody = lines.slice(head.index + 1, next?.index ?? lines.length);
      faqPairs = faqBody.filter((l) => {
        const t = l.trim();
        if (!t) return false;
        const h = HEADING.exec(t);
        const q = h ? stripMarks(h[2]) : t;
        return FAQ_QUESTION_LINE.test(q) || QUESTION_MARK.test(q);
      }).length;
    }
    return {
      heading: head.text,
      level: head.level,
      form: headingForm(head.text),
      isFaq,
      faqPairs,
      first: block,
    };
  });

  // FAQ 묶음 안의 하위 소제목(질문들)은 절로 따로 세지 않는다 — 그건 이미 쌍으로 셌다.
  const faqIndex = sections.findIndex((s) => s.isFaq);
  const contentSections = sections.filter((s, i) => {
    if (s.isFaq) return false;
    if (faqIndex >= 0 && i > faqIndex && s.level > sections[faqIndex].level) return false;
    return true;
  });

  const issues = [];
  const add = (code, message, heading) => issues.push(heading ? { code, heading, message } : { code, message });

  if (intro.kind !== 'none' && intro.announces) {
    add('INTRO_ANNOUNCED', '도입 문단이 답이 아니라 예고다. 글 전체의 결론을 첫 문단에 두어라 — AI는 앞을 우선 읽는다.');
  }

  for (const s of contentSections) {
    if (s.form === 'topic') {
      add(
        'HEADING_NOT_QUERY',
        `소제목이 질문·검색어 꼴이 아니다. 사람들이 검색창에 치는 말로 바꿔라 — 「비용」이 아니라 「비용은 얼마인가」.`,
        s.heading,
      );
    }
    if (s.first.kind === 'none') {
      add('SECTION_EMPTY', '소제목 아래 본문이 없다. 절마다 첫 2~3문장에 답이 있어야 한다.', s.heading);
    } else if (s.first.announces) {
      add(
        'ANSWER_ANNOUNCED',
        `첫 문단이 답이 아니라 예고다("${s.first.preview.slice(0, 40)}…"). 스니펫은 절 단위로 잘라 가므로 이 절은 통째로 버려진다. 답을 먼저 주고 설명은 뒤에 붙여라.`,
        s.heading,
      );
    } else if (s.first.opensWithQuestion) {
      add('SECTION_OPENS_WITH_QUESTION', '첫 문단이 되묻는 질문으로 시작한다. 소제목이 이미 질문이다 — 답으로 시작하라.', s.heading);
    } else if (s.first.kind === 'paragraph' && s.first.chars > 350) {
      add(
        'LONG_FIRST_PARAGRAPH',
        `첫 문단이 ${s.first.chars}자다. 스니펫은 앞 150~300자만 가져가니, 답이 그 안에 있는지 확인하라. 아니면 문단을 가르고 답을 앞으로.`,
        s.heading,
      );
    }
  }

  const faqBlock = faqIndex >= 0;
  const faqApplies = channel === null || FAQ_CHANNELS.has(channel);
  if (!faqBlock && faqApplies && contentSections.length >= 3) {
    add(
      'NO_FAQ_BLOCK',
      '「자주 묻는 질문」 묶음이 없다. 블로그·홈페이지 글이면 본문이 안 다룬 곁가지 질문 3~5개를 질문-답 쌍으로 붙여라. (뉴스·영상 설명·캡션에는 해당 없음)',
    );
  }

  const summary = {
    headings: contentSections.length,
    queryHeadings: contentSections.filter((s) => s.form !== 'topic').length,
    topicHeadings: contentSections.filter((s) => s.form === 'topic').length,
    sectionsWithAnswerUpFront: contentSections.filter((s) => s.first.answerUpFront).length,
    sectionsAnnounced: contentSections.filter((s) => s.first.announces).length,
    definitions: contentSections.filter((s) => s.first.hasDefinition).length + (intro.hasDefinition ? 1 : 0),
    faqBlock,
    faqPairs: faqBlock ? sections[faqIndex].faqPairs : 0,
  };

  if (options.brief) {
    return { channel, summary, issues, note: BRIEF_NOTE };
  }

  return {
    channel,
    intro,
    sections,
    summary,
    issues,
    note:
      '측정이지 판정이 아니다. 질문 꼴·예고·정의문은 한국어 어미로 잡는 휴리스틱이라 틀릴 수 있다. ' +
      '숫자는 근거로 쓰고, 1축·2축의 O/△/X는 글을 읽고 매겨라. 뉴스 기사는 소제목이 질문 꼴이 아닌 것이 관례다.',
  };
}

// ── CLI ─────────────────────────────────────────────────────

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const channelAt = args.indexOf('--channel');
  const channel = channelAt >= 0 ? args[channelAt + 1] : undefined;
  const brief = args.includes('--brief');
  const file = args.find((a, i) => !a.startsWith('--') && (channelAt < 0 || i !== channelAt + 1));
  if (!file) {
    console.error('사용법: node check-answers.mjs <글 파일> [--channel blog|news|youtube|...] [--brief]');
    process.exit(2);
  }
  const result = checkAnswers(readFileSync(file, 'utf8'), { channel, brief });
  console.log(JSON.stringify(result, null, 2));
}
