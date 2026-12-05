(() => {
  const panel = document.getElementById("portal-ask");
  if (!panel) return;

  const form = panel.querySelector("form");
  const input = panel.querySelector("input");
  const submit = form.querySelector("button");
  const messages = panel.querySelector(".ask-thread");
  const assistantStatus = panel.querySelector(".ask-status");
  const reset = panel.querySelector(".ask-reset");
  const archive = document.querySelector(".ask-history");
  const historyList = archive.querySelector(".ask-history-list");
  const historyEmpty = archive.querySelector(".ask-history-empty");
  const storageStatus = archive.querySelector(".ask-history-storage");
  const settings = JSON.parse(document.getElementById("portal-chat-settings").textContent);
  const prefix = settings.storagePrefix || "gisook-portal-chat-v1:";
  const activeKey = prefix + "active";
  const dateFormat = new Intl.DateTimeFormat("ko-KR", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
  });

  const portalUrl = new URL(settings.portal);
  const live = location.origin === portalUrl.origin;
  const conversations = new Map();
  let activeId = null;
  let request = null;
  let indexPromise;
  let storage = true;

  function useMemoryOnly() {
    storage = false;
    storageStatus.textContent = "현재 탭에서만 보관";
  }

  function storedConversation(value) {
    const item = JSON.parse(value || "null");
    return item && typeof item.id === "string" && typeof item.title === "string"
      && Number.isFinite(item.updated) && Array.isArray(item.turns) ? item : null;
  }

  function loadConversations() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix) || key === activeKey) continue;
        try {
          const item = storedConversation(localStorage.getItem(key));
          if (item) conversations.set(item.id, item);
        } catch {
          // A malformed record should not hide the other conversations.
        }
      }
      const previous = localStorage.getItem(activeKey);
      if (conversations.has(previous)) activeId = previous;
    } catch {
      useMemoryOnly();
    }
  }

  function saveActive() {
    if (!storage) return;
    try {
      if (activeId) localStorage.setItem(activeKey, activeId);
      else localStorage.removeItem(activeKey);
    } catch {
      useMemoryOnly();
    }
  }

  function saveTurn(conversation, turn) {
    if (storage) {
      try {
        const key = prefix + conversation.id;
        const latest = storedConversation(localStorage.getItem(key));
        if (latest) {
          const turns = new Map(conversation.turns.map(item => [item.id, item]));
          for (const item of latest.turns) turns.set(item.id, item);
          conversation.turns = [...turns.values()];
        }
        updateTurn(conversation, turn);
        localStorage.setItem(key, JSON.stringify(conversation));
        return;
      } catch {
        useMemoryOnly();
      }
    }
    updateTurn(conversation, turn);
  }

  function updateTurn(conversation, turn) {
    const existing = conversation.turns.findIndex(item => item.id === turn.id);
    if (existing >= 0) conversation.turns[existing] = turn;
    else conversation.turns.push(turn);
    conversation.turns.sort((a, b) => a.time - b.time);
    conversation.updated = Date.now();
    conversations.set(conversation.id, conversation);
  }

  const stop = new Set(["어떻게", "무엇", "있는", "얼마", "얼마나", "몇개", "알려줘", "해주세요", "설명해", "설명", "대한", "때문", "대해서", "에서", "무슨", "자료", "얼마인가요"]);
  const related = [
    ["통과", "통합과학"], ["통사", "통합사회"], ["수능최저", "최저학력기준", "최저"],
    ["입결", "합격선", "70%컷"], ["n수", "재수", "졸업생", "n수생"],
    ["학종", "학생부종합"], ["교과전형", "학생부교과"], ["순공", "자습", "자습시간"],
    ["등록금", "학비", "비용", "교습비"], ["2028", "28학년도"], ["2027", "27학년도"]
  ];

  function normalize(text) {
    return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function terms(text) {
    const words = normalize(text).replace(/(20\d{2})(?:학년도|년도|년)/g, "$1 ").match(/[a-z0-9가-힣]+(?:[.%][0-9]+)?/g) || [];
    return [...new Set(words.map(word => related.some(list => list.includes(word)) ? word : word.replace(/(?:에서는|에서도|에서|까지|인가요|인가|으로|에는|은|는|이|가|을|를|도|와|과|의)$/u, "") || word)
      .filter(word => (word.length > 1 || /\d/.test(word)) && !stop.has(word)))];
  }

  function expand(word) {
    const alternatives = related.find(list => list.includes(word));
    return alternatives ? [word, ...alternatives.filter(item => item !== word)] : [word];
  }

  function currentIndex() {
    if (!indexPromise) {
      const indexUrl = (live || location.hostname === "localhost" || location.hostname === "127.0.0.1") ? settings.index : new URL(settings.index, portalUrl).href;
      indexPromise = fetch(indexUrl, { credentials: "omit" }).then(res => {
        if (!res.ok) throw new Error("index");
        return res.json();
      }).then(data => data.documents.map(doc => ({
        ...doc,
        nameText: normalize(doc.title + " " + doc.category),
        passages: doc.sections.map(([heading, anchor, text]) => ({
          heading, anchor, text, search: normalize(heading + " " + text)
        })),
      }))).catch(error => {
        indexPromise = undefined;
        throw error;
      });
    }
    return indexPromise;
  }

  const includesAny = (text, words) => words.some(word => text.includes(word));
  const weight = word => /^\d{4}$/.test(word) ? 1.6 : /\d/.test(word) ? 1.2 : Math.min(2.2, 1 + word.length * .18);

  function findPassages(docs, question, previous) {
    const words = terms(question);
    const years = words.filter(word => /^20\d{2}$/.test(word));
    if (!words.length) return [];
    const variants = words.map(word => [word, expand(word)]);
    const previousTerms = terms(previous || "").filter(word => !words.includes(word)).slice(0, 6).map(expand);
    const ranked = [];
    for (const doc of docs) {
      const named = variants.reduce((total, [word, group]) => total + (includesAny(doc.nameText, group) ? weight(word) : 0), 0);
      const passages = [{ heading: "", anchor: "", text: doc.summary, search: normalize(doc.summary) }, ...doc.passages];
      for (const part of passages) {
        if (!part.text) continue;
        const matched = variants.filter(([, group]) => includesAny(part.search, group));
        if (!matched.length && (!named || part.heading || part.text !== doc.summary)) continue;
        let score = matched.reduce((sum, [word, group]) => sum + weight(word) * (part.search.includes(group[0]) ? 2 : 1.5), named * 2.7);
        if (years.some(year => part.text.includes(year))) {
          score += 2;
          if (part.text.split("\n").some(line => years.some(year => line.includes(year)) && /\|/.test(line)
            && /\b\d[\d.,]*\s*(?:만 원|명|건|개월|문항|%)/.test(line.slice(4)))) score += 4;
        }
        if (words.length > 1) score *= .55 + .45 * matched.length / words.length;
        score += previousTerms.filter(group => includesAny(doc.nameText + " " + part.search, group)).length * .65;
        if (part.text.length < 55) score *= .75;
        if (score >= 2) ranked.push({ doc, ...part, score });
      }
    }
    ranked.sort((a, b) => b.score - a.score);
    const used = new Map();
    const seen = new Set();
    const results = [];
    for (const item of ranked) {
      if (item.score < ranked[0].score * .30 || results.length >= 12) break;
      const key = item.doc.url;
      if ((used.get(key) || 0) >= 3 || seen.has(item.text)) continue;
      results.push(item);
      seen.add(item.text);
      used.set(key, (used.get(key) || 0) + 1);
    }
    return results;
  }

  function addMessage(role, content) {
    const row = document.createElement("div");
    row.className = "ask-row " + role;
    if (role === "bot") {
      const mark = document.createElement("span");
      mark.className = "ask-ai";
      mark.textContent = "AI";
      row.append(mark);
    }
    const bubble = document.createElement("div");
    bubble.className = "ask-msg " + role;
    bubble.textContent = content;
    row.append(bubble);
    messages.append(row);
    return bubble;
  }

  function selectSources(passages, answer) {
    const hits = [...(answer || "").matchAll(/\[(\d{1,2})\]/g)].map(match => Number(match[1]) - 1);
    const indexed = passages.map((part, i) => ({ ...part, i }));
    const cited = hits.map(i => indexed[i]).filter(Boolean);
    const shown = [...new Set(cited.length ? cited : indexed.slice(0, 4))].slice(0, 6);
    return shown.flatMap(part => {
      const address = new URL(part.doc.url, portalUrl);
      if (address.protocol !== "https:") return [];
      if (/^[a-zA-Z0-9_.:-]+$/.test(part.anchor)) address.hash = part.anchor;
      return [{
        title: "[" + (part.i + 1) + "] " + part.doc.title + (part.heading ? " · " + part.heading : ""),
        url: address.href,
        excerpt: part.text.slice(0, 420),
      }];
    });
  }

  function addSources(bubble, saved, fallback) {
    if (!Array.isArray(saved) || !saved.length) return;
    const details = document.createElement("details");
    details.className = "ask-src";
    details.open = fallback;
    const title = document.createElement("summary");
    title.textContent = "근거 자료 보기 (" + saved.length + "건)";
    details.append(title);
    for (const source of saved) {
      let address;
      try { address = new URL(source.url); } catch { continue; }
      if (address.protocol !== "https:") continue;
      const item = document.createElement("div");
      const link = document.createElement("a");
      link.href = address.href;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = source.title;
      const excerpt = document.createElement("p");
      excerpt.textContent = source.excerpt;
      item.append(link, excerpt);
      details.append(item);
    }
    bubble.append(details);
  }

  function renderThread() {
    const turns = conversations.get(activeId)?.turns || [];
    messages.replaceChildren();
    messages.hidden = turns.length === 0;
    for (const turn of turns) {
      addMessage("user", turn.question);
      if (turn.reply) {
        const bubble = addMessage("bot", turn.reply.replace(/\*\*/g, ""));
        addSources(bubble, turn.sources, !turn.generated);
      }
    }
    messages.scrollTop = messages.scrollHeight;
  }

  function renderHistory() {
    const entries = [...conversations.values()].sort((a, b) => b.updated - a.updated);
    historyEmpty.hidden = entries.length > 0;
    historyList.replaceChildren();
    for (const item of entries) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.conversation = item.id;
      button.setAttribute("aria-current", String(item.id === activeId));
      const title = document.createElement("span");
      title.className = "ask-history-title";
      title.textContent = item.title;
      title.title = item.title;
      const time = document.createElement("time");
      const date = new Date(item.updated);
      time.dateTime = date.toISOString();
      time.textContent = dateFormat.format(date);
      button.append(title, time);
      li.append(button);
      historyList.append(li);
    }
  }

  function renderStatus() {
    submit.disabled = Boolean(request);
    assistantStatus.textContent = !request ? "" : request.id === activeId
      ? "공개 자료에서 근거를 찾고 있습니다."
      : "다른 대화의 답변을 준비하고 있습니다.";
  }

  async function askRelay(question, context, history, signal) {
    const payload = JSON.stringify({ q: question, ctx: context, hist: history });
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(settings.relay, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        signal,
        body: payload,
      });
      if (attempt === 0 && [502, 503, 504].includes(response.status)) {
        await response.body?.cancel();
        continue;
      }
      const data = await response.json();
      if (!response.ok || !data.text) throw new Error("relay");
      return data.text;
    }
  }

  async function ask(question) {
    question = question.trim().slice(0, 300);
    if (!question || request) return;
    const now = Date.now();
    const conversation = conversations.get(activeId) || {
      id: crypto.randomUUID(), title: question, updated: now, turns: [],
    };
    const history = conversation.turns.filter(turn => turn.generated).slice(-3)
      .map(turn => ({ q: turn.question, a: turn.reply }));
    const turn = { id: crypto.randomUUID(), time: now, question, reply: "", generated: false, sources: [] };
    const controller = new AbortController();
    activeId = conversation.id;
    request = { id: conversation.id };
    saveTurn(conversation, turn);
    saveActive();
    renderThread();
    renderHistory();
    renderStatus();
    input.value = "";

    let passages = [];
    try {
      const docs = await currentIndex();
      passages = findPassages(docs, question, history.at(-1)?.q);
      if (!passages.length) {
        turn.reply = settings.emptyMessage || "공개 자료에서 관련 근거를 찾지 못했습니다. 대학명, 입시 학년도나 전형명을 함께 적어 주세요.";
        return;
      }
      if (!live) {
        turn.reply = "공개 자료에서 찾은 근거입니다. AI 답변은 공개 포털에서 이용할 수 있습니다.";
        return;
      }
      const context = passages.map((part, i) => "[" + (i + 1) + "] " + part.doc.title + "\n" + part.heading + "\n" + part.text).join("\n\n").slice(0, 11800);
      const timer = setTimeout(() => controller.abort(), 42000);
      try {
        turn.reply = await askRelay(question, context, history, controller.signal);
        turn.generated = true;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      turn.reply = passages.length
        ? "AI 답변을 받지 못했습니다. 관련 공개 자료에서 찾은 근거를 아래에서 확인할 수 있습니다."
        : "검색 자료를 불러오지 못했습니다. 잠시 뒤 다시 질문해 주세요.";
    } finally {
      turn.sources = selectSources(passages, turn.generated ? turn.reply : "");
      saveTurn(conversation, turn);
      request = null;
      if (activeId === conversation.id) renderThread();
      renderHistory();
      renderStatus();
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    ask(input.value);
  });
  historyList.addEventListener("click", event => {
    const button = event.target.closest("[data-conversation]");
    if (!button) return;
    activeId = button.dataset.conversation;
    input.value = "";
    saveActive();
    renderThread();
    for (const option of historyList.querySelectorAll("button")) {
      option.setAttribute("aria-current", String(option === button));
    }
    renderStatus();
  });
  reset.addEventListener("click", () => {
    activeId = null;
    input.value = "";
    saveActive();
    renderThread();
    renderHistory();
    renderStatus();
    input.focus();
  });

  loadConversations();
  renderHistory();
  renderThread();
})();
