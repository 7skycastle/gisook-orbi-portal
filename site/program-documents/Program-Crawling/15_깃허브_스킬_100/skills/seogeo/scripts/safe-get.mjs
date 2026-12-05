/**
 * 공개 웹만 읽는 GET.
 *
 * 이 스킬의 스크립트는 사용자가 준 임의의 주소를 가져온다. 호스트명만 보고 막으면
 * 세 가지가 뚫린다.
 *
 *  1. DNS 리바인딩 — `evil.example`이 `10.0.0.1`로 풀리면 이름은 공개 같아도 사설망이다.
 *     그래서 이름이 아니라 **풀린 IP**를 검사한다.
 *  2. 검사와 연결 사이의 틈 — 검사할 때는 공개 IP였다가 연결할 때 다른 IP로 바뀔 수 있다.
 *     그래서 검사한 그 주소로 **연결을 고정**한다(`lookup` 훅).
 *  3. 리다이렉트 — 공개 주소가 `Location: http://169.254.169.254/`로 넘길 수 있다.
 *     그래서 한 홉마다 처음부터 다시 검사한다.
 *
 * 앱 쪽(`packages/safe-fetch`)에는 같은 방어가 이미 있었다. 스킬은 저장소 없이도 돌아야 해서
 * 그 패키지를 import할 수 없고, 여기 따로 둔다. 로직이 바뀌면 양쪽을 같이 본다.
 *
 * 설계는 SGA 통합 스킬 2.0의 `safe-get.mjs`를 검토해 가져왔다. 그 패키지의 검사 로직
 * 대부분은 우리 것보다 못했지만(실측), 이것만은 우리에게 없던 방어였다.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';

/** 사설·예약·문서용 대역이면 false. 공개 인터넷 주소만 true. */
export function isPublicIp(address) {
  const ip = String(address).replace(/^\[|\]$/g, '').toLowerCase();

  if (isIP(ip) === 4) {
    const [a, b, c] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return false; // 0/8, 10/8, 루프백
    if (a >= 224) return false; // 멀티캐스트·예약
    if (a === 169 && b === 254) return false; // 링크 로컬 (클라우드 메타데이터 169.254.169.254 포함)
    if (a === 172 && b >= 16 && b <= 31) return false; // 172.16/12 (도커 브리지대)
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // IETF 예약, 문서용
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64/10
    if (a === 198 && (b === 18 || b === 19)) return false; // 벤치마크용
    if (a === 198 && b === 51 && c === 100) return false; // 문서용
    if (a === 203 && b === 0 && c === 113) return false; // 문서용
    return true;
  }

  if (isIP(ip) === 6) {
    // 전역 유니캐스트(2000::/3)만 공개로 본다. ::1, fc00::/7, fe80::/10, ::ffff:10.0.0.1 같은
    // IPv4 매핑 주소는 전부 여기서 걸러진다.
    if (!/^[23]/.test(ip)) return false;
    if (/^2001:(?:0*:|db8:)/.test(ip)) return false; // Teredo, 문서용
    if (ip.startsWith('2002:')) return false; // 6to4
    return true;
  }

  return false;
}

/**
 * 주소 형식 검사. 통과하면 URL 객체를 돌려준다.
 * DNS를 풀기 전에 걸러낼 수 있는 것은 여기서 다 걸러낸다 — 스킴, 자격증명, 포트, 뻔한 내부 이름.
 */
export function publicUrl(raw) {
  const url = new URL(String(raw).trim());
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('공개 HTTP(S) 주소만 읽을 수 있습니다.');
  }
  if (url.username || url.password) {
    throw new Error('주소에 아이디·비밀번호가 든 형태는 읽지 않습니다.');
  }
  if (url.port && !['80', '443', '8080', '8443'].includes(url.port)) {
    throw new Error('웹 포트(80·443·8080·8443)만 읽습니다.');
  }

  const obviouslyInternal =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    (!host.includes('.') && !isIP(host)) || // 'intranet' 같은 단일 라벨
    (isIP(host) && !isPublicIp(host));

  if (obviouslyInternal) {
    throw new Error(`사설망 주소는 분석하지 않습니다: ${host}`);
  }
  return url;
}

/**
 * DNS를 풀어 **모든** 결과가 공개 IP인지 확인한다. 하나라도 사설이면 거부한다 —
 * 공격자는 답 하나만 사설로 섞어도 된다.
 * `resolver`는 테스트에서 갈아끼우기 위한 것이다.
 */
export async function resolvePublic(raw, resolver = lookup) {
  const url = publicUrl(raw);
  const host = url.hostname.replace(/^\[|\]$/g, '');

  if (isIP(host)) return { url, address: { address: host, family: isIP(host) } };

  let timer;
  const addresses = await Promise.race([
    resolver(host, { all: true }),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('주소 확인 시간 초과')), 5000);
    }),
  ]).finally(() => clearTimeout(timer));

  if (!addresses.length || addresses.some((entry) => !isPublicIp(entry.address))) {
    throw new Error(`공개 주소로 확인되지 않았습니다: ${host}`);
  }
  return { url, address: addresses[0] };
}

/**
 * GET. 실패해도 던지지 않고 `{ ok:false, status:0, body:'', error }`를 돌려준다 —
 * 부르는 쪽 스크립트들이 원래 fetch 실패를 그 모양으로 다뤘다.
 */
export async function safeGet(
  raw,
  { timeoutMs = 15000, maxBytes = 4_000_000, redirects = 3, headers = {}, resolver = lookup } = {},
) {
  try {
    let next = raw;
    for (let hop = 0; hop <= redirects; hop++) {
      const { url, address } = await resolvePublic(next, resolver);

      const result = await new Promise((resolve, reject) => {
        const transport = url.protocol === 'https:' ? https : http;
        const request = transport.request(
          url,
          {
            method: 'GET',
            agent: false,
            headers: { 'User-Agent': 'seogeo-skill', 'Accept-Encoding': 'identity', ...headers },
            // 검사한 주소로 연결을 고정한다. TLS의 SNI·인증서 검증은 원래 호스트명으로 된다.
            lookup: (_host, opts, cb) =>
              opts.all ? cb(null, [address]) : cb(null, address.address, address.family),
          },
          (res) => {
            const chunks = [];
            let size = 0;
            res.on('data', (chunk) => {
              size += chunk.length;
              if (size > maxBytes) request.destroy(new Error('응답 크기 제한을 넘었습니다.'));
              else chunks.push(chunk);
            });
            res.on('error', reject);
            res.on('end', () =>
              resolve({
                status: res.statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf8'),
              }),
            );
          },
        );
        const timer = setTimeout(() => request.destroy(new Error('응답 시간 초과')), timeoutMs);
        request.on('error', reject);
        request.on('close', () => clearTimeout(timer));
        request.end();
      });

      if ([301, 302, 303, 307, 308].includes(result.status) && result.headers.location) {
        if (hop === redirects) throw new Error('이동 횟수 제한을 넘었습니다.');
        next = new URL(result.headers.location, url).href;
        continue; // 다음 홉에서 resolvePublic이 처음부터 다시 검사한다
      }

      return { ...result, ok: result.status >= 200 && result.status < 300, url: url.href };
    }
    throw new Error('이동 횟수 제한을 넘었습니다.');
  } catch (err) {
    return { ok: false, status: 0, body: '', error: err instanceof Error ? err.message : String(err) };
  }
}
