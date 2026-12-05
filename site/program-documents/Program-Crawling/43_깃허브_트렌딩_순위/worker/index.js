const MONTH = /^(20\d{2})-(0[1-9]|1[0-2])$/;
const REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const VIDEO = /^https:\/\/www\.youtube\.com\/(?:shorts\/[\w-]{11}|watch\?v=[\w-]{11}(?:&t=\d+s?)?)$/;
const CHANNEL = /^https:\/\/www\.youtube\.com\/(?:channel\/UC[\w-]{22}|@[\w.-]+)$/;
const PREFIX = 'months/';
const knownCategories = new Set(seed.categories.map(item => item.name));
const text = (value, max = 300) => typeof value === 'string' && value.trim() && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const projectFields = ['title', 'title_en', 'repo', 'repo_url', 'stars_num', 'parent_cat', 'sub_cat', 'channel',
  'channel_url', 'video_type', 'video_timestamp_url', 'description', 'ai_analysis', 'week', 'publishedAt'];

const projectSchema = {
  type: 'object',
  required: projectFields,
  additionalProperties: false,
  properties: {
    title: { type: 'string' }, title_en: { type: 'string' }, repo: { type: 'string' }, repo_url: { type: 'string' },
    stars_num: { type: ['integer', 'null'] }, parent_cat: { enum: [...knownCategories] }, sub_cat: { type: 'string' },
    channel: { type: 'string' }, channel_url: { type: 'string' }, video_type: { enum: ['쇼츠', '동영상'] },
    video_timestamp_url: { type: 'string' }, description: { type: 'string' },
    ai_analysis: { type: 'array', minItems: 3, maxItems: 5, items: { type: 'string' } },
    week: { type: 'integer', minimum: 1, maximum: 4 }, publishedAt: { type: 'string' }
  }
};
const toolList = [
  {
    name: 'read_github_trending_month',
    description: 'Read the published archive for a YYYY-MM month. Includes projects, date, weekly summaries and storage revision.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['month'], properties: { month: { type: 'string' } } }
  },
  {
    name: 'update_github_trending_month',
    description: 'Owner-only. Merge verified projects into the month and update the selected weekly summaries. Previous projects and months are retained. Dates use Asia/Seoul and weeks are days 1–7, 8–14, 15–21, 22–month end. Returns persisted project and video counts.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['month', 'starDate', 'sourceNote', 'weeks', 'projects'],
      properties: {
        month: { type: 'string' }, starDate: { type: 'string' }, sourceNote: { type: 'string' },
        weeks: {
          type: 'array', maxItems: 4, items: {
            type: 'object', required: ['week', 'title', 'lines'], additionalProperties: false,
            properties: {
              week: { type: 'integer', minimum: 1, maximum: 4 }, title: { type: 'string' },
              lines: { type: 'array', minItems: 5, maxItems: 5, items: { type: 'string' } }
            }
          }
        },
        projects: { type: 'array', maxItems: 150, items: projectSchema }
      }
    }
  }
];

function validate(input) {
  if (!input || !MONTH.test(input.month) || !date(input.starDate) || !text(input.sourceNote, 500) ||
      !Array.isArray(input.projects) || input.projects.length > 150 || !Array.isArray(input.weeks) || input.weeks.length > 4) {
    throw new Error('월, 스타 기준일, 출처 안내, 주차별 요약, 프로젝트 목록을 확인하세요.');
  }
  const weeks = new Set();
  for (const item of input.weeks) {
    if (!item || ![1, 2, 3, 4].includes(item.week) || weeks.has(item.week) || !text(item.title, 100) ||
        !Array.isArray(item.lines) || item.lines.length !== 5 || !item.lines.every(line => text(line))) {
      throw new Error('주차별 요약에는 주차당 제목 하나와 요점 다섯 개가 필요합니다.');
    }
    weeks.add(item.week);
  }
  const repos = new Set();
  for (const item of input.projects) {
    if (!item || !REPO.test(item.repo) || repos.has(item.repo.toLowerCase()) || item.repo_url !== 'https://github.com/' + item.repo ||
        !knownCategories.has(item.parent_cat) || !['쇼츠', '동영상'].includes(item.video_type) ||
        !VIDEO.test(item.video_timestamp_url) || !CHANNEL.test(item.channel_url) ||
        !date(item.publishedAt) || !item.publishedAt.startsWith(input.month + '-') ||
        item.week !== Math.min(4, Math.ceil(Number(item.publishedAt.slice(8)) / 7)) ||
        (item.stars_num !== null && (!Number.isSafeInteger(item.stars_num) || item.stars_num < 0)) ||
        !['title', 'title_en', 'channel', 'sub_cat', 'description'].every(field => text(item[field])) ||
        !Array.isArray(item.ai_analysis) || item.ai_analysis.length < 3 || item.ai_analysis.length > 5 ||
        !item.ai_analysis.every(line => text(line))) {
      throw new Error('프로젝트의 저장소, 영상, 날짜 또는 설명을 확인하세요. ' + (text(item?.repo, 200) ? item.repo : ''));
    }
    repos.add(item.repo.toLowerCase());
  }
  return {
    month: input.month, starDate: input.starDate, sourceNote: input.sourceNote,
    weeks: input.weeks.map(({ week, title, lines }) => ({ week, title, lines })),
    projects: input.projects.map(item => Object.fromEntries(projectFields.map(field => [field, item[field]]))).map(item => ({ ...item, starDate: input.starDate }))
  };
}

const monthKey = month => PREFIX + month + '.json';

async function readMonth(bucket, month) {
  const object = await bucket?.get(monthKey(month));
  return object ? { bucketObject: object, content: await object.json() } : { bucketObject: null, content: seed.months[month] };
}

async function archive(bucket) {
  const months = { ...seed.months };
  if (!bucket) return months;
  let cursor;
  do {
    const page = await bucket.list({ prefix: PREFIX, cursor });
    const keys = page.objects.map(item => item.key.slice(PREFIX.length, -5)).filter(key => MONTH.test(key));
    for (let start = 0; start < keys.length; start += 12) {
      const entries = await Promise.all(keys.slice(start, start + 12).map(async key => [key, (await readMonth(bucket, key)).content]));
      for (const [key, data] of entries) if (data) months[key] = data;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return months;
}

const seoulDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());

async function updateMonth(bucket, payload) {
  if (!bucket) throw new Error('Archive storage is unavailable.');
  const input = validate(payload);
  if (input.starDate > seoulDate() || input.month > seoulDate().slice(0, 7)) throw new Error('미래 날짜의 자료를 등록할 수 없습니다.');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { bucketObject, content } = await readMonth(bucket, input.month);
    if (content && input.starDate < content.starDate) throw new Error('별 기준일이 저장된 자료보다 이전입니다.');
    if (!content && !input.projects.length) throw new Error('새 월에는 확인한 프로젝트가 필요합니다.');
    const projects = new Map((content?.projects ?? []).map(item => [item.repo.toLowerCase(), item]));
    const weeks = new Map((content?.weeks ?? []).map(item => [item.week, item]));
    for (const item of input.projects) projects.set(item.repo.toLowerCase(), item);
    for (const item of input.weeks) weeks.set(item.week, item);
    if ([...projects.values()].some(item => !weeks.has(item.week))) throw new Error('프로젝트가 있는 모든 주차의 요약이 필요합니다.');
    const next = {
      month: input.month, starDate: input.starDate, sourceNote: input.sourceNote, updatedAt: seoulDate(),
      weeks: [...weeks.values()].sort((a, b) => a.week - b.week), projects: [...projects.values()]
    };
    const condition = bucketObject ? new Headers({ 'If-Match': bucketObject.httpEtag }) : new Headers({ 'If-None-Match': '*' });
    const saved = await bucket.put(monthKey(input.month), JSON.stringify(next), { onlyIf: condition });
    if (saved) {
      const { content: persisted } = await readMonth(bucket, input.month);
      return { month: persisted.month, updatedAt: persisted.updatedAt, projects: persisted.projects.length,
        videos: new Set(persisted.projects.map(item => item.video_timestamp_url.split('&')[0])).size };
    }
  }
  throw new Error('동시에 자료가 갱신되었습니다. 최근 월별 자료를 읽은 뒤 다시 시도하세요.');
}

function isOwner(request, env) {
  const email = request.headers.get('oai-authenticated-user-email');
  return Boolean(env.ARCHIVE_OWNER_EMAIL && email && email.toLowerCase() === env.ARCHIVE_OWNER_EMAIL.toLowerCase());
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('JSON body is required.');
  const decoder = new TextDecoder();
  let size = 0;
  let raw = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 512_000) {
      await reader.cancel();
      throw new Error('자료 크기는 512KB 이하여야 합니다.');
    }
    raw += decoder.decode(value, { stream: true });
  }
  return JSON.parse(raw + decoder.decode());
}

function mcpContent(value, error = false) {
  return { content: [{ type: 'text', text: error ? String(value) : JSON.stringify(value) }], isError: error };
}

async function mcp(request, env) {
  let call;
  try { call = await readJson(request); }
  catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid request body' } }, 400); }
  if (!call || typeof call.method !== 'string') return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }, 400);
  const response = (result, error) => json({ jsonrpc: '2.0', id: call.id ?? null, ...(error ? { error } : { result }) });
  const serverInfo = { name: 'github-trending-archive-kr', version: '1.0.0' };
  switch (call.method) {
    case 'server/discover': return response({ supportedVersions: ['2026-07-28'], serverInfo, capabilities: { tools: {} } });
    case 'initialize': return response({ protocolVersion: call.params?.protocolVersion ?? '2025-03-26', serverInfo, capabilities: { tools: {} } });
    case 'notifications/initialized': return new Response(null, { status: 202 });
    case 'tools/list': return response({ tools: toolList });
    case 'ping': return response({});
    case 'tools/call': break;
    default: return response(null, { code: -32601, message: 'Method not found' });
  }
  try {
    const args = call.params?.arguments;
    if (call.params?.name === toolList[0].name) {
      if (!MONTH.test(args?.month)) throw new Error('YYYY-MM 형식으로 월을 지정하세요.');
      const result = await readMonth(env.BUCKET, args.month);
      return response(mcpContent({ month: args.month, revision: result.bucketObject?.etag ?? null, data: result.content ?? null }));
    }
    if (call.params?.name === toolList[1].name) {
      // Dispatch supplies authenticated identity on the Site MCP route.
      if (!isOwner(request, env)) throw new Error('사이트 소유자만 자료를 갱신할 수 있습니다.');
      return response(mcpContent(await updateMonth(env.BUCKET, args)));
    }
    throw new Error('Unknown tool');
  } catch (error) {
    return response(mcpContent(error.message, true));
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/mcp' && request.method === 'POST') return mcp(request, env);
    if (pathname === '/api/archive' && request.method === 'POST') {
      const token = request.headers.get('Authorization');
      if (!env.ARCHIVE_WRITE_TOKEN || token !== 'Bearer ' + env.ARCHIVE_WRITE_TOKEN) return json({ error: 'Forbidden' }, 403);
      try { return json(await updateMonth(env.BUCKET, await readJson(request))); }
      catch (error) { return json({ error: error.message }, 400); }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    if (pathname === '/') return new Response(request.method === 'HEAD' ? null : html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' }
    });
    if (pathname === '/app.js') return new Response(request.method === 'HEAD' ? null : client, {
      headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }
    });
    if (pathname === '/api/archive') return json({ months: await archive(env.BUCKET) });
    if (pathname === '/api/archive/status') return json({ persistentStorage: Boolean(env.BUCKET), ownerWriteConfigured: Boolean(env.ARCHIVE_OWNER_EMAIL) });
    return new Response('Not found', { status: 404 });
  }
};
