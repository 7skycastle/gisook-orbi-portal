// 2028 대입 사이트 안내 도우미 채팅 화면. index.html 에 <script src="./chat.js" defer></script> 한 줄로 붙인다.
// 답은 /api/ask(SSE)에서 받는다. 본문은 굵게·목록만 렌더하고 HTML 은 넣지 않는다(textContent 만 쓴다).
(() => {
  if (window.__admissionsChat) return;
  window.__admissionsChat = true;

  const API = './api/ask';
  const MAX_LEN = 300;
  const HISTORY_TURNS = 4;
  const SUGGESTIONS = [
    '통과·통사는 어떻게 보나요?',
    '2028 수능은 언제인가요?',
    '5등급제 1등급 비율은?',
    '울산대 의대 수능 최저는?',
  ];
  const NOTICE = '이름, 학교, 성적표 등 개인을 알아볼 수 있는 정보는 입력하지 마세요. 전형은 대학별 모집요강에서 확인하세요.';

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = './chat.css';
  document.head.append(css);

  const inlineSlot = document.getElementById('unified-ask');
  const STORAGE_KEY = 'admissions-2028.saved-answers.v1';
  const WEB_SAVE_AGE = 730 * 24 * 60 * 60 * 1000;
  const turns = [];
  let busy = false;
  let lastFocus = null;

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children) if (c) node.append(c);
    return node;
  }

  function icon(path, size = 20) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const d of path) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    }
    return svg;
  }
  const ICONS = {
    chat: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'],
    close: ['M18 6 6 18', 'M6 6l12 12'],
    expand: ['M15 3h6v6', 'M9 21H3v-6', 'M21 3l-7 7', 'M3 21l7-7'],
    shrink: ['M4 14h6v6', 'M20 10h-6V4', 'M14 10l7-7', 'M3 21l7-7'],
    send: ['M22 2 11 13', 'M22 2l-7 20-4-9-9-4 20-7z'],
    arrow: ['M12 19V5', 'm5 12 7-7 7 7'],
    link: ['M9 18l6-6-6-6'],
  };

  // ── 화면 만들기 ──
  const launcher = el('button', { class: 'ac-launcher', type: 'button', 'aria-label': '2028 대입 질문', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'ac-panel' },
    icon(ICONS.chat, 20), el('span', { class: 'ac-launcher-label', text: '2028 대입 질문' }));

  const log = el('div', { class: 'ac-log', role: 'log', 'aria-live': 'polite', 'aria-relevant': 'additions text', tabindex: '0', 'aria-label': '대화 내용' });
  const input = el(inlineSlot ? 'input' : 'textarea', {
    class: 'ac-input', ...(inlineSlot ? { type: 'text', autocomplete: 'off', 'aria-describedby': 'ac-inline-notice' } : { rows: '1' }),
    maxlength: String(MAX_LEN), placeholder: inlineSlot ? '대학·전형을 검색하거나 질문하세요' : '사이트 내용에 대해 물어보세요',
    'aria-label': inlineSlot ? '입시 검색과 질문' : '질문 입력',
  });
  const counter = el('span', { class: 'ac-counter', 'aria-hidden': 'true', text: `0/${MAX_LEN}` });
  const sendBtn = el('button', { class: 'ac-send', type: 'submit', 'aria-label': '질문 보내기' },
    inlineSlot ? el('span', { text: '질문' }) : null, icon(inlineSlot ? ICONS.arrow : ICONS.send, 17));
  const form = el('form', { class: 'ac-form', ...(inlineSlot ? { role: 'search', 'aria-label': '입시 검색과 질문' } : {}) },
    el('div', { class: 'ac-field' }, input, inlineSlot ? null : counter), sendBtn);
  const sizeBtn = el('button', { class: 'ac-icon-btn', type: 'button', 'aria-label': '크게 보기', title: '크게 보기', 'aria-pressed': 'false' }, icon(ICONS.expand, 18));
  const closeBtn = el('button', { class: 'ac-icon-btn', type: 'button', 'aria-label': '도우미 닫기', title: '닫기 (Esc)' }, icon(ICONS.close, 18));
  const title = el('h2', { class: 'ac-title', id: 'ac-title', text: '2028 대입 도우미' });
  const panel = inlineSlot ? el('section', { class: 'ac-panel ac-inline', 'aria-label': '입시 도우미' }) : el('section', { class: 'ac-panel', id: 'ac-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'ac-title', hidden: '' },
    el('header', { class: 'ac-head' }, el('div', {}, title, el('p', { class: 'ac-sub', text: '사이트에 실린 내용으로만 답합니다' })), el('div', { class: 'ac-head-btns' }, sizeBtn, closeBtn)),
    log,
    form,
    el('p', { class: 'ac-notice', text: NOTICE }));

  const findings = el('details', { class: 'ac-findings', hidden: '' });
  const saved = el('section', { class: 'ac-saved', id: 'ac-saved', 'aria-label': '저장한 문답', hidden: '' });
  const saveBtn = el('button', { type: 'button', 'aria-controls': 'ac-saved', 'aria-expanded': 'false', text: '저장한 문답' });
  const saveStatus = el('span', { class: 'ac-notice', role: 'status' });
  if (inlineSlot) {
    log.hidden = true;
    panel.append(form,
      el('div', { class: 'ac-toolbar' }, saveBtn,
        el('p', { class: 'ac-notice', id: 'ac-inline-notice', text: '사이트 자료를 먼저 확인합니다. 개인정보는 입력하지 마세요.' }),
        saveStatus),
      log, findings, saved);
    inlineSlot.append(panel);
    saveBtn.addEventListener('click', () => {
      saved.hidden = !saved.hidden;
      saveBtn.setAttribute('aria-expanded', String(!saved.hidden));
      if (!saved.hidden) renderSaved();
    });
  } else {
    (document.getElementById('release-chat-slot') || document.body).append(launcher);
    document.body.append(panel);
  }

  function welcome() {
    const box = el('div', { class: 'ac-welcome' },
      el('p', { class: 'ac-welcome-text', text: '2028 대입 개편, 의대 전형, 통사·통과, 의대관 3사 비교처럼 이 사이트에 정리된 내용을 물어보세요. 답 아래 링크를 누르면 해당 위치로 이동합니다.' }));
    const chips = el('div', { class: 'ac-chips', role: 'list', 'aria-label': '추천 질문' });
    for (const s of SUGGESTIONS) chips.append(el('button', { class: 'ac-chip', type: 'button', role: 'listitem', text: s, onclick: () => ask(s) }));
    box.append(chips);
    log.append(box);
  }
  if (!inlineSlot) welcome();

  // ── 열기·닫기·크게 보기 ──
  function open() {
    if (!panel.hidden) return;
    lastFocus = document.activeElement;
    panel.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    launcher.classList.add('is-hidden');
    document.documentElement.classList.toggle('ac-lock', isMobile());
    input.focus();
    requestAnimationFrame(() => { if (!panel.hidden && document.activeElement !== input) input.focus(); });
  }
  function close(returnFocus = true) {
    if (panel.hidden) return;
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    launcher.classList.remove('is-hidden');
    document.documentElement.classList.remove('ac-lock');
    if (returnFocus) (lastFocus && document.contains(lastFocus) ? lastFocus : launcher).focus();
  }
  function isMobile() { return window.matchMedia('(max-width: 640px)').matches; }

  launcher.addEventListener('click', open);
  closeBtn.addEventListener('click', () => close());
  sizeBtn.addEventListener('click', () => {
    const large = panel.classList.toggle('is-large');
    sizeBtn.setAttribute('aria-pressed', String(large));
    sizeBtn.setAttribute('aria-label', large ? '작게 보기' : '크게 보기');
    sizeBtn.title = large ? '작게 보기' : '크게 보기';
    sizeBtn.replaceChildren(icon(large ? ICONS.shrink : ICONS.expand, 18));
  });
  panel.addEventListener('keydown', e => {
    if (inlineSlot) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    // 패널 안에서 포커스가 돈다
    const focusables = [...panel.querySelectorAll('button:not([disabled]), textarea, [tabindex="0"], a[href]')].filter(n => n.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  input.addEventListener('input', () => {
    if (inlineSlot) return;
    counter.textContent = `${input.value.length}/${MAX_LEN}`;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) { e.preventDefault(); return; }
    if (!inlineSlot && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const q = input.value.trim();
    if (q) ask(q);
  });

  // ── 간단한 마크다운: **굵게**, "- " 목록, "1. " 목록. 글은 모두 textContent 로 넣는다 ──
  function inline(parent, text) {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (!part) continue;
      if (/^\*\*[^*]+\*\*$/.test(part)) parent.append(el('strong', { text: part.slice(2, -2) }));
      else parent.append(document.createTextNode(part.replace(/\*\*/g, '')));
    }
  }
  function renderMarkdown(target, text) {
    const frag = document.createDocumentFragment();
    let list = null;
    let para = null;
    for (const raw of text.split('\n')) {
      const line = raw.trimEnd();
      const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
      const num = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
      if (bullet || num) {
        const tag = bullet ? 'ul' : 'ol';
        if (!list || list.tagName.toLowerCase() !== tag) { list = el(tag); frag.append(list); }
        const li = el('li');
        inline(li, bullet ? bullet[1] : num[2]);
        list.append(li);
        para = null;
        continue;
      }
      list = null;
      if (!line.trim()) { para = null; continue; }
      if (!para) { para = el('p'); frag.append(para); } else para.append(el('br'));
      inline(para, line.replace(/^#+\s*/, ''));
    }
    target.replaceChildren(frag);
  }

  function comparisonView(data) {
    if (!Array.isArray(data?.columns) || data.columns.length < 2 || data.columns.length > 8 ||
        !data.columns.every(value => typeof value === 'string') || !Array.isArray(data.rows)) return null;
    const rows = data.rows.slice(0, 12).filter(row => Array.isArray(row) && row.length === data.columns.length &&
      row.every(value => typeof value === 'string'));
    if (!rows.length) return null;
    const title = typeof data.title === 'string' ? data.title : '전형 비교';
    const table = el('table', {},
      el('caption', { text: title }),
      el('thead', {}, el('tr', {}, ...data.columns.map(column => el('th', { scope: 'col', text: column })))),
      el('tbody', {}, ...rows.map(row => el('tr', {},
        ...row.map((value, index) => index ? el('td', { text: value }) : el('th', { scope: 'row', text: value }))))));
    return el('div', { class: 'ac-comparison' },
      el('div', { class: 'ac-comparison-scroll', tabindex: '0', role: 'region', 'aria-label': title }, table),
      typeof data.note === 'string' && data.note ? el('p', { class: 'ac-notice', text: data.note }) : null);
  }

  // ── 근거 칩: 패널을 접고 해당 위치로 부드럽게 이동, 접힌 <details> 는 펼친다 ──
  function anchorOffset() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--codex-anchor');
    const n = parseFloat(v);
    if (Number.isFinite(n)) return n;
    const header = document.querySelector('header');
    return (header ? header.offsetHeight : 0) + 60;
  }
  function openDetails(node) {
    for (let n = node; n; n = n.parentElement) if (n.tagName === 'DETAILS') n.open = true;
  }
  function findFocus(root, focus) {
    if (!focus) return null;
    const want = focus.replace(/\s+/g, ' ').trim();
    // 펼침 제목 → 제목 → 표 머리 → 나머지 순서로 찾는다
    for (const sel of ['summary', 'h2, h3, h4', 'th', 'strong, .font-black', 'span, td']) {
      for (const n of root.querySelectorAll(sel)) {
        const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && (t === want || (t.startsWith(want) && t.length < want.length + 40))) return n;
      }
    }
    return null;
  }
  function goTo(source) {
    const target = document.getElementById(source.anchor.replace(/^#/, ''));
    if (!target) return;
    if (!inlineSlot && (isMobile() || !panel.classList.contains('is-large'))) close(false);
    openDetails(target);
    if (target.tagName === 'DETAILS') target.open = true;
    let dest = target;
    const hit = findFocus(target, source.focus);
    if (hit) {
      openDetails(hit);
      const details = hit.closest('details');
      if (details && hit.tagName === 'SUMMARY') details.open = true;
      dest = hit.closest('details, tr, article, .rounded-xl, .rounded-lg') || hit;
    }
    requestAnimationFrame(() => {
      const top = dest.getBoundingClientRect().top + window.scrollY - anchorOffset();
      window.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      dest.classList.remove('ac-flash');
      void dest.offsetWidth;
      dest.classList.add('ac-flash');
      setTimeout(() => dest.classList.remove('ac-flash'), 2200);
      window.history.replaceState(null, '', source.anchor);
      if (!dest.hasAttribute('tabindex')) dest.setAttribute('tabindex', '-1');
      dest.focus({ preventScroll: true });
    });
  }

  function safeHttps(raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    } catch { /* 잘못된 링크는 표시하지 않는다. */ }
    return null;
  }

  function sourcesView(sources, mode) {
    if (!Array.isArray(sources) || !sources.length) return null;
    const hasExternal = sources.some(s => safeHttps(s?.url));
    const hasInternal = sources.some(s => s?.anchor?.startsWith?.('#'));
    const label = hasExternal && hasInternal ? '사이트 자료와 공식 문서 보기' : hasExternal || mode === 'web' ? '공식 문서 보기' : '사이트에서 보기';
    const wrap = el('div', { class: 'ac-sources' }, el('span', { class: 'ac-sources-label', text: label }));
    for (const s of sources) {
      if (!s || typeof s.section !== 'string') continue;
      const url = safeHttps(s.url);
      if (url) {
        wrap.append(el('a', { class: 'ac-source', href: url, target: '_blank', rel: 'noopener noreferrer', text: s.section }));
      } else if (typeof s.anchor === 'string' && s.anchor.startsWith('#')) {
        const short = s.section.length > 46 ? s.section.slice(0, 45) + '…' : s.section;
        wrap.append(el('button', { class: 'ac-source', type: 'button', title: s.section, onclick: () => goTo(s) },
          s.kind === 'AI 전망' ? el('span', { class: 'ac-tag ac-tag-forecast', text: 'AI 전망' }) : null,
          s.kind === '학원 비교' ? el('span', { class: 'ac-tag ac-tag-internal', text: '학원 비교' }) : null,
          el('span', { class: 'ac-source-text', text: short }), icon(ICONS.link, 14)));
      }
    }
    return wrap;
  }

  function renderFindings(query) {
    findings.replaceChildren();
    const local = window.admissionsLookup?.(query) ?? [];
    findings.hidden = !local.length;
    if (!local.length) return;
    findings.open = true;
    const list = el('ul');
    for (const item of local) {
      const href = item.page || '#' + encodeURIComponent(item.id);
      const label = item.name + (item.kind ? ' · ' + item.kind : '');
      list.append(el('li', {}, el('a', {
        class: 'ac-source', href, text: label, onclick: event => {
          if (item.page) return;
          event.preventDefault();
          if (location.hash === href) window.dispatchEvent(new Event('hashchange'));
          else location.hash = href;
        },
      })));
    }
    findings.append(el('summary', { text: `사이트 자료 ${local.length}개` }), list);
  }

  function savedAnswers() {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    const records = value.filter(entry => entry && typeof entry.question === 'string' &&
      typeof entry.answer === 'string' && typeof entry.savedAt === 'number');
    const current = records.filter(entry => entry.mode !== 'web' || Date.now() - entry.savedAt < WEB_SAVE_AGE);
    if (current.length !== records.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    return current;
  }

  function renderSaved() {
    const heading = el('h2', { text: '이 브라우저의 저장한 문답' });
    saved.replaceChildren(heading);
    let entries;
    try { entries = savedAnswers(); }
    catch { saved.append(el('p', { text: '저장한 문답을 불러올 수 없습니다.' })); return; }
    if (!entries.length) saved.append(el('p', { text: '저장한 문답이 없습니다. 답변 아래에서 저장할 수 있습니다.' }));
    for (const entry of entries) {
      const body = el('div', { class: 'ac-body' });
      if (entry.mode === 'web') body.textContent = entry.answer;
      else renderMarkdown(body, entry.answer);
      saved.append(el('details', { class: 'ac-saved-entry' },
        el('summary', { text: entry.question }),
        entry.mode === 'web' ? el('p', { class: 'ac-notice', text: 'Google 검색 답변' }) : null,
        body, comparisonView(entry.table), sourcesView(entry.sources, entry.mode)));
    }
  }

  function saveAnswer(entry, button) {
    try {
      const entries = savedAnswers();
      if (!entries.some(saved => saved.question === entry.question && saved.answer === entry.answer)) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify([entry, ...entries]));
      }
      button.textContent = '저장됨';
      button.disabled = true;
      saveStatus.textContent = '이 브라우저에 저장했습니다.';
      if (!saved.hidden) renderSaved();
    } catch { saveStatus.textContent = '브라우저에서 문답을 저장할 수 없습니다.'; }
  }

  function bubble(role, text = '') {
    const b = el('div', { class: `ac-msg ac-${role}` });
    const body = el('div', { class: 'ac-body' });
    if (role === 'user') body.textContent = text; else if (text) renderMarkdown(body, text);
    b.append(body);
    log.append(b);
    log.scrollTop = log.scrollHeight;
    return { b, body };
  }

  function parseSse(buffer, onEvent) {
    let i;
    while ((i = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      let event = 'message';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (!data) continue;
      let parsed;
      try { parsed = JSON.parse(data); } catch { continue; }
      onEvent(event, parsed);
    }
    return buffer;
  }

  async function ask(question) {
    if (busy) return;
    const q = question.trim().slice(0, MAX_LEN);
    if (!q) return;
    if (inlineSlot) {
      log.hidden = false;
      saved.hidden = true;
      saveBtn.setAttribute('aria-expanded', 'false');
      saveStatus.textContent = '';
      renderFindings(q);
    } else open();
    busy = true;
    sendBtn.disabled = true;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    log.querySelector('.ac-welcome .ac-chips')?.remove();
    bubble('user', q);
    const { b, body } = bubble('bot');
    b.classList.add('is-loading');
    if (inlineSlot) body.textContent = '사이트 자료를 확인하는 중입니다.';
    else body.append(el('span', { class: 'ac-typing', 'aria-label': '답변을 찾는 중' }, el('i'), el('i'), el('i')));
    log.scrollTop = log.scrollHeight;

    let text = '';
    let done = null;
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, history: turns.slice(-HISTORY_TURNS * 2), ...(inlineSlot ? { webSearch: true } : {}) }),
      });
      if (!res.ok || !res.body) {
        let message = '지금은 답변할 수 없습니다. 잠시 뒤 다시 물어봐 주세요.';
        try { message = (await res.json()).message || message; } catch { /* 기본 문구 */ }
        throw Object.assign(new Error(message), { friendly: true });
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buf += dec.decode(value, { stream: true }).replace(/\r/g, '');
        buf = parseSse(buf, (event, data) => {
          if (event === 'progress' && data.stage === 'web' && inlineSlot) {
            body.textContent = 'Google에서 추가 근거를 찾는 중입니다.';
          }
          if (event === 'delta' && data.t) {
            if (!text) b.classList.remove('is-loading');
            text += data.t;
            renderMarkdown(body, text);
            const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
            if (nearBottom) log.scrollTop = log.scrollHeight;
          } else if (event === 'done') {
            done = data;
          } else if (event === 'error') {
            throw Object.assign(new Error(data.message), { friendly: true });
          }
        });
      }
      if (!text || !done) throw Object.assign(new Error('답변을 받지 못했습니다. 다시 물어봐 주세요.'), { friendly: true });
      b.classList.remove('is-loading');
      text = text.trim();
      renderMarkdown(body, text);
      const comparison = comparisonView(done.table);
      if (comparison) b.append(comparison);
      const sv = sourcesView(done.sources, done.mode);
      if (sv) b.append(sv);
      if (done.status === 'fallback') b.classList.add('is-fallback');
      if (inlineSlot) {
        renderFindings(q);
        const record = { question: q, answer: text, mode: done.mode, sources: done.sources,
          ...(comparison ? { table: done.table } : {}) };
        const button = el('button', { type: 'button', class: 'ac-save', text: '문답 저장' });
        button.addEventListener('click', () => saveAnswer({ ...record, savedAt: Date.now() }, button));
        b.append(button);
      }
      turns.push({ role: 'user', content: q });
      if (!inlineSlot) turns.push({ role: 'assistant', content: text.slice(0, 600) });
    } catch (err) {
      b.classList.remove('is-loading');
      b.classList.add('is-error');
      body.textContent = err.friendly ? err.message : '연결이 끊겼습니다. 네트워크를 확인하고 다시 물어봐 주세요.';
    } finally {
      busy = false;
      sendBtn.disabled = false;
      log.scrollTop = log.scrollHeight;
      if (!panel.hidden && !inlineSlot) input.focus();
    }
  }
})();
