#!/usr/bin/env node
/**
 * references/channels.md에서 채널 하나의 절만 뽑는다.
 *
 * 채널 하나를 보려고 문서를 통째로 읽으면 2,700토큰이 컨텍스트에 들어간다. 필요한 건 그중
 * 300~600이다. 문서가 정본이고 이 스크립트는 읽기만 한다 — 여기에 채널 설명을 복사해 두면
 * 문서를 고칠 때 어긋난다.
 *
 * 사용법:
 *   node channel-guidance.mjs <채널>        website · blog · news · naver-blog · tistory · brunch ·
 *                                          youtube-video(진단) · youtube(작성) · instagram
 *   node channel-guidance.mjs --list        채널 이름 목록
 *
 * 제목의 첫 토큰을 **정확히** 비교한다. 정규식 `^## youtube\b`로 하면 `-`가 단어 경계라
 * `## youtube-video`까지 잡혀서, 글을 쓰려는 사람에게 진단 지시가 나간다 — 실제로 있었던 버그다.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHANNELS_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'references', 'channels.md');

function sections() {
  return readFileSync(CHANNELS_PATH, 'utf8')
    .replace(/\r\n?/g, '\n')
    .split(/^## /m)
    .slice(1);
}

/** 채널 이름 목록 — 문서의 `## 이름 — 설명` 제목에서 첫 토큰. */
export function channelNames() {
  return sections()
    .map((s) => s.split(/\s/)[0])
    .filter((name) => /^[a-z][a-z-]*$/.test(name));
}

/** 해당 채널 절. 없으면 null — 모르는 채널에 아무 절이나 주면 틀린 처방이 된다. */
export function channelGuidance(channel) {
  const hit = sections().find((s) => s.split(/\s/)[0] === channel);
  return hit ? `## ${hit.trim()}` : null;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const arg = process.argv[2];
  if (!arg) {
    console.error('사용법: node channel-guidance.mjs <채널> | --list');
    process.exit(2);
  }
  if (arg === '--list') {
    console.log(channelNames().join('\n'));
  } else {
    const text = channelGuidance(arg);
    if (!text) {
      console.error(`모르는 채널: ${arg}. 목록: ${channelNames().join(', ')}`);
      process.exit(1);
    }
    console.log(text);
  }
}
