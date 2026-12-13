function normalizedLookup(value) {
  return value.toLowerCase().normalize("NFKC").replaceAll("대학교", "대")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function lookupTokens(value) {
  return value.trim().split(/\s+/u).map(normalizedLookup).filter(Boolean);
}

const lookupTopics = [
  ["section-summary", "2028 개편 한눈에 보기", "내신 5등급제 통합수능 2027 비교 수시 정시 변화 설명회"],
  ["summary2029", "2029 입시", "2029 고1 일정 수능 접수 성적 통지 기본사항 발표 예정"],
  ["section-unis", "주요대학 수시 비교", "대학 시행계획 수시 교과 학종 논술 추천 졸업생"],
  ["section-unis-regular", "주요대학 정시 비교", "대학 시행계획 정시 수능 학생부 반영"],
  ["section-career-courses", "진로·융합선택과목", "권장과목 과목선택 개설 공동교육과정 미적분 기하 세특"],
  ["course-guide-grade-paths", "고1 내신과 고2·고3 준비 방향", "고1 2029 성적대 내신 수시 정시 학종 준비"],
  ["course-guide-school-types", "중3 고교 선택과 입학 준비", "중3 2030 예비고1 고입 고교 비교 겨울방학 12주"],
  ["section-top15-med-admissions", "주요대학·의대 학생부 반영", "교과 내신 반영 수시 정시 출결 서류"],
  ["section-gpa-calculator", "내신 5·9등급 비교와 계산", "석차등급 계산 환산 5등급제 9등급제 학점 부산교육청 PEN"],
  ["section-subjects", "수능 과목별 출제범위", "국어 수학 영어 확통 확률과통계 미적분 대수 문학 예시문항"],
  ["section-integrated", "통합사회·통합과학", "통사 통과 탐구 평균 상위 1과목 수능최저 예시문항"],
  ["section-medical-special", "의대 39개교 전형 비교", "의대 의학 의예 대학별 수시 정시 지역인재 지역의사"],
  ["section-medical-series", "의대·치대·한의대·약대·수의대 전형", "의약학 약학과 치의예 한의예 수의예"],
  ["medical-regional-compare", "의대 지역인재와 지역의사선발", "모집인원 2027 2028 광역권 진료권 지역전형"],
  ["medical-senior-only", "의약학계열 고3 전용 전형", "재학생 졸업예정자 추천형 약학"],
  ["section-medical-admissions", "의대 지원 점검", "지원자격 최저 서류 면접 지역인재 지역의사 N수생 검정고시"],
  ["section-medical-academies", "의대 재수 과정 3사 비교", "의대관 시대인재 강남대성 강남하이퍼 기숙"],
  ["section-admission-scores", "대학별 과거 수시 입결", "입결 합격선 50% 70% 수도권 지방거점국립대 의학계열 어디가"],
  ["questions2028", "2028 대입 주요 질문", "faq 내신 수시 정시 최저 통사 통과 국어 수학 영어 일정 N수 재수 검정고시"],
  ["school-types-2028", "특목고·일반고 전형 비교", "자사고 외고 국제고 과학고 영재학교 일반고"],
];

function findLookup(raw, entries) {
  const tokens = lookupTokens(raw);
  if (!tokens.length) return [];
  const compact = normalizedLookup(raw);
  const byId = new Map();
  for (const [id, name, keywords, kind, page] of entries) {
    const label = normalizedLookup(name);
    const hay = label + " " + normalizedLookup(keywords || "");
    if (!tokens.every(word => hay.includes(word))) continue;
    const score = label === compact ? 4 : label.includes(compact) ? 3 :
      tokens.every(word => label.includes(word)) ? 2 : 1;
    if (!byId.has(id) || byId.get(id).score < score) byId.set(id, { id, name, score, kind, page });
  }
  return [...byId.values()].sort((a, b) => b.score - a.score);
}

function lookupPageEntries() {
  const kind = node => node?.closest("[data-result-kind]")?.dataset.resultKind;
  const menus = [...document.querySelectorAll("#dashboard-nav a, .release-shortcuts a, .unified-other-links a")].map(link => {
    if (link.dataset.resource || !link.hash) {
      const href = link.getAttribute("href");
      return [link.dataset.resource || href, link.textContent.trim(), link.dataset.lookup, "자료", href];
    }
    const id = decodeURIComponent(link.hash.slice(1));
    const section = document.getElementById(id);
    const keywords = [section?.querySelector("h2")?.textContent, link.dataset.lookup].filter(Boolean).join(" ");
    return [id, link.textContent.trim(), keywords, kind(section)];
  });
  const questions = [...document.querySelectorAll(
    '#questions2028 details[id^="faq-"], #admissions-faq-depth details[id^="faq-"], #admissions-application-checks article[id], #admissions-calendar'
  )].map(node => [
    node.id, node.querySelector(":scope > summary, h2, h3").textContent.trim(),
    node.dataset.lookup || "", kind(node)
  ]);
  const cards = [...document.querySelectorAll("#unisCardsContainer details[id], #med-list details[id]")]
    .map(card => {
      const medical = card.closest("#med-list");
      return [card.id, card.querySelector("summary")?.firstChild?.textContent?.trim() || card.id,
        (card.dataset.lookup || "") + (medical ? " 의대 의예과" : " 수시 정시"),
        medical ? "2027·2028 전형 비교" : kind(card)];
    });
  return [...cards, ...menus, ...questions, ...lookupTopics.map(entry => [
    ...entry, kind(document.getElementById(entry[0]))
  ])];
}

function setupLookup(openLinkedNote) {
  const form = document.getElementById("section-lookup");
  const field = document.getElementById("globalSearchInput");
  const panel = document.getElementById("lookup-panel");
  const status = document.getElementById("lookup-status");
  const list = document.getElementById("lookup-results");
  if (!form) {
    window.admissionsLookup = query => findLookup(query, lookupPageEntries()).slice(0, 8);
    return;
  }
  const close = () => { panel.hidden = true; list.replaceChildren(); status.textContent = ""; };
  form.addEventListener("submit", event => {
    event.preventDefault();
    list.replaceChildren();
    const query = field.value.trim();
    panel.hidden = false;
    if (!lookupTokens(query).length) {
      status.textContent = "대학명이나 주제를 입력해 주세요.";
      return;
    }
    const found = findLookup(query, lookupPageEntries());
    const displayed = found.slice(0, 8);
    status.textContent = found.length
      ? displayed.length + "개 위치" + (found.length > displayed.length ? " 표시 · 더 구체적인 검색어로 좁혀 보세요." : "를 찾았습니다. 결과를 눌러 이동하세요.")
      : "해당 주제를 찾지 못했습니다. 대학명 또는 ‘통사’, ‘입결’처럼 짧게 입력해 보세요.";
    for (const item of displayed) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = item.page || "#" + encodeURIComponent(item.id);
      a.textContent = item.name + (item.id.startsWith("med-school-") ? " · 의대 비교" : "");
      if (item.kind) {
        const type = document.createElement("small");
        type.className = "result-kind";
        type.textContent = item.kind;
        a.append(type);
      }
      a.addEventListener("click", () => {
        close();
        if (item.page) return;
        const sameAnchor = decodedHash() === item.id;
        if (sameAnchor) openLinkedNote();
        const target = document.getElementById(item.id);
        const focus = target?.querySelector("summary, h2, h3") || target;
        if (focus && !focus.matches("summary")) focus.tabIndex = -1;
        requestAnimationFrame(() => focus?.focus({ preventScroll: true }));
      });
      li.append(a); list.append(li);
    }
  });
  field.addEventListener("input", close);
  form.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden) { close(); field.focus(); }
  });
  document.addEventListener("click", event => {
    if (!form.contains(event.target)) close();
  });
}

function decodedHash() {
  try { return decodeURIComponent(location.hash.slice(1)); } catch { return ""; }
}

(() => {
  const versioned = document.body.hasAttribute("data-dashboard-version");
  const pageItems = document.querySelectorAll(":is(#summary, #changes, #policy) :is([data-track], [data-cohort], [data-school])");
  const medical = document.getElementById("med-list");
  const medicalStatus = document.getElementById("med-status");
  const medicalFilter = document.getElementById("med-filter");
  const doctorFilter = document.getElementById("med-doctor-year");
  const medicalTrack = document.getElementById("medical-track");
  const aliases = { 한국외국어대: "한국외대", 서울과학기술대: "서울과기대", 서울교육대학교: "서울교대", 한국체육대학교: "한국체대", 경상국립대: "경상대", 동국대: "와이즈", 건국대: "글로컬" };
  const fields = [
    ["early", "수시 전형", "early"],
    ["regular", "정시 전형", "regular"],
    ["minimum", "수능 최저", ""],
    ["student", "학생부 반영", ""],
    ["regional", "지역인재 지원자격", ""],
    ["doctor", "지역의사 지원자격", ""]
  ];
  const years = ["2027", "2028"];
  let schoolTables = [];

  function normalize(text) {
    return text.toLowerCase().replaceAll("대학교", "대").replace(/[\s()·-]+/g, "");
  }

  function update() {
    const selectedTrack = versioned ? medicalTrack.value : { susi: "early", jeongsi: "regular" }[currentMainTab];
    if (!versioned) {
      const selectedCohort = { g3: "h", n: "n" }[currentTargetTab];
      for (const item of pageItems) {
        const { track, cohort } = item.dataset;
        item.hidden = Boolean(track && selectedTrack && track !== selectedTrack ||
          cohort && selectedCohort && cohort !== selectedCohort);
      }
      document.getElementById("changes-empty").hidden = Boolean(document.querySelector("#change-table tbody tr:not([hidden])"));
    }

    if (!schoolTables.length) return;
    let visible = 0;
    let lastVisible;
    const doctorYear = doctorFilter.value;
    for (const { details, rows, pending, doctorYears } of schoolTables) {
      details.hidden = (medicalFilter.checked && !pending) || Boolean(doctorYear && !doctorYears.includes(doctorYear));
      if (!details.hidden) {
        visible++;
        lastVisible = details;
      }
      for (const row of rows) {
        const track = row.dataset.track;
        row.hidden = Boolean(track && selectedTrack && track !== selectedTrack);
      }
    }
    if (visible === 1) lastVisible.open = true;
    const scope = doctorYear ? doctorYear + "학년도 지역의사 · " : "";
    medicalStatus.textContent = visible
      ? scope + visible + "개교 표시 · 대학명을 눌러 비교표 열기"
      : "검색과 필터 조건에 맞는 의대가 없습니다.";
  }

  if (versioned) {
    const summary = document.getElementById("summary-track");
    const changeTrack = document.getElementById("changes-track");
    const changeCohort = document.getElementById("changes-cohort");
    const apply = (selector, key, value) => document.querySelectorAll(selector).forEach(item => {
      item.hidden = Boolean(value && item.dataset[key] !== value);
    });
    summary?.addEventListener("change", () => apply("#summary [data-track]", "track", summary.value));
    changeTrack.addEventListener("change", () => apply("#change-table [data-track]", "track", changeTrack.value));
    changeCohort.addEventListener("change", () => apply("#change-table [data-cohort]", "cohort", changeCohort.value));
    medicalTrack.addEventListener("change", update);
  } else {
    document.querySelectorAll('button[id^="tab-main-"], button[id^="tab-target-"]').forEach(button => {
      button.addEventListener("click", update);
    });
  }
  medicalFilter.addEventListener("change", update);
  doctorFilter.addEventListener("change", update);
  for (const link of document.querySelectorAll("[data-doctor-year]")) {
    link.addEventListener("click", () => {
      doctorFilter.value = link.dataset.doctorYear;
      medicalFilter.checked = false;
      update();
    });
  }
  update();

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function bulletList(text) {
    const citations = /\s*\(([^()]*(?:PDF\s*\d|재확인 원문|시행령 별표)[^()]*)\)\.?(?=\s|$)/gu;
    const lines = text.replace(citations, "\n$1\n").split(/\n+|(?<=[.!?])\s+/u);
    const list = element("ul", "", "admissions-points");
    for (const line of lines) {
      const point = line.trim();
      if (point) list.append(element("li", point));
    }
    return list;
  }

  function pendingCell(cell) {
    return cell.status === "미확인" || cell.status === "부분 확인";
  }

  function rowHeader(label) {
    const th = element("th", label);
    th.scope = "row";
    return th;
  }

  function sourceCell(sources, year) {
    const td = element("td");
    td.dataset.label = year + "학년도";
    for (const [index, source] of sources.entries()) {
      const url = new URL(source.url);
      if (!["https:", "http:"].includes(url.protocol)) continue;
      const line = element("span", "", "med-source");
      const a = element("a", `[${index + 1}] ${source.title}`);
      a.href = url.href;
      if (document.body.dataset.dashboardVersion === "4") {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
      line.append(a);
      td.append(line);
    }
    if (!td.childElementCount) td.textContent = "원문 미확인";
    return td;
  }

  function schoolTable(record) {
    const { school } = record;
    const details = element("details", "", "med-school");
    details.id = "med-school-" + school;
    details.dataset.lookup = Object.entries(aliases).filter(([name]) => school.includes(name)).map(([, alias]) => alias).join(" ");
    if (school.includes("연세대") && /미래|\(미\)|원주/.test(school)) details.dataset.lookup += " 연세대 미래캠퍼스 원주";
    const summary = element("summary", school);
    const pending = years.some(year => fields.some(([key]) => pendingCell(record.years[year].cells[key])));
    if (pending) summary.append(element("span", "미확인 항목 있음", "flag"));
    details.append(summary);

    const wrap = element("div", "", "scroll");
    const table = element("table", "", "long med-table");
    table.setAttribute("aria-label", school + " 의대 전형 비교");
    const header = table.createTHead().insertRow();
    for (const label of ["비교 항목", "2027학년도", "2028학년도"]) {
      const cell = element("th", label);
      cell.scope = "col";
      header.append(cell);
    }

    const body = table.createTBody();
    const rows = [];
    for (const [key, label, track] of fields) {
      const row = body.insertRow();
      row.dataset.track = track;
      rows.push(row);
      row.append(rowHeader(label));
      for (const year of years) {
        const value = record.years[year].cells[key];
        const td = row.insertCell();
        td.dataset.label = year + "학년도";
        if (pendingCell(value)) {
          td.classList.add("pending");
          td.append(element("span", value.status, "flag"));
        }
        td.append(bulletList(value.text));
      }
    }

    const sources = body.insertRow();
    sources.append(rowHeader("근거 원문"));
    for (const year of years) sources.append(sourceCell(record.years[year].sources, year));
    wrap.append(table);
    details.append(wrap);
    const doctorYears = years.filter(year => {
      const status = record.years[year].cells.doctor.status;
      return status === "확인" || status === "부분 확인";
    });
    return { details, school, rows, pending, doctorYears };
  }

  const reflectionTable = document.getElementById("reflection-table");
  const reflectionCards = document.getElementById("reflection-cards");
  const reflectionControls = document.getElementById("reflection-controls");
  const reflectionStatus = document.getElementById("reflection-status");
  const reflectionSearch = document.getElementById("top15MedSearch");
  const graduationControl = document.getElementById("reflection-graduation-control");
  const graduation = document.getElementById("reflection-graduation");
  const reflectionTrack = { susi: "early", jeongsi: "regular" };
  const mainTrack = { early: "susi", regular: "jeongsi", major: "all" };
  const reflectionSchoolAliases = new Map([
    ["한국외대", "한국외국어대"], ["서울과학기술대", "서울과기대"],
  ]);
  const majorRows = [...document.querySelectorAll("#change-table tbody tr")];
  const medicalReflectionColumns = [
    ["early", "2028 수시"], ["regular", "2028 정시"],
    ["student", "학생부 반영"], ["minimum", "수능 최저"],
  ];
  const matrixLabels = {
    early: ["전형", "교과", "서류·출결·면접", "수능 최저", "졸업연도·추천"],
    regular: ["전형", "총점·배점 기준", "수능", "학생부", "면접·예외"],
  };
  let reflectionMatrix = null;
  let reflectionMatrixFailed = false;
  const reflectionLabels = ["대학", "수시 변경", "정시 변경", "지원 조건", "출처"];
  let reflectionMode = reflectionTrack[currentMainTab] || "early";
  let medicalRecords = null;
  let medicalFailed = false;


  function reflectionCard(row) {
    const card = element("article", null, "reflection-card");
    card.append(element("h3", row.cells[0].textContent));
    if (versioned) card.append(element("span", "2028 시행계획", "source-caption"));
    const grid = element("div", null, "reflection-card-grid");
    for (const cell of [...row.cells].slice(1, 4)) {
      const panel = element("div", null, "overview-card");
      panel.append(element("h4", cell.dataset.label), ...cell.childNodes);
      grid.append(panel);
    }
    const sources = element("p", null, "refs");
    sources.append(...row.cells[4].childNodes);
    card.append(grid, sources);
    return card;
  }


  function reflectionCells(labels, values) {
    return labels.map((label, index) => {
      const td = element("td", "");
      td.dataset.label = label;
      td.append(bulletList(values[index] ?? "세부 기준 미확인"));
      return td;
    });
  }

  function medicalColumns() {
    if (!versioned && currentMainTab === "susi") return medicalReflectionColumns.filter(([key]) => key === "early" || key === "minimum");
    if (!versioned && currentMainTab === "jeongsi") return medicalReflectionColumns.filter(([key]) => key === "regular");
    return medicalReflectionColumns;
  }

  function reflectionRows(columns) {
    if (reflectionMode === "medical") {
      return medicalRecords.map(({ school, years: byYear }) => {
        const { cells, sources } = byYear["2028"];
        const row = element("tr");
        const details = columns.map(([key, label]) => {
          const cell = element("td");
          cell.dataset.label = label;
          if (pendingCell(cells[key])) cell.append(element("span", cells[key].status, "flag"));
          cell.append(bulletList(cells[key].text));
          return cell;
        });
        const references = sourceCell(sources, "2028");
        references.dataset.label = "출처";
        row.append(rowHeader(school), ...details, references);
        return row;
      });
    }
    return majorRows.map(source => {
      const school = source.cells[0].textContent.trim();
      const row = element("tr");
      row.append(rowHeader(school));
      if (reflectionMode !== "major") {
        const labels = matrixLabels[reflectionMode];
        const values = reflectionMatrix[reflectionMode][school] || [];
        const references = reflectionMatrix.sources?.[school]?.[reflectionMode];
        const evidence = references?.length ? sourceCell(references, "2028") : source.cells[4].cloneNode(true);
        evidence.dataset.label = "출처";
        row.append(...reflectionCells(labels, values), evidence);
        return row;
      }
      for (const index of [1, 2, 3, 4]) {
        const cell = source.cells[index].cloneNode(true);
        cell.removeAttribute("hidden");
        cell.removeAttribute("data-track");
        cell.dataset.label = reflectionLabels[index];
        row.append(cell);
      }
      return row;
    });
  }

  function renderReflection() {
    const medicalMode = reflectionMode === "medical";
    const cardMode = reflectionMode === "major";
    graduationControl.hidden = reflectionMode !== "early";
    for (const button of reflectionControls.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.reflection === reflectionMode));
    }
    reflectionCards.hidden = !cardMode;
    reflectionCards.replaceChildren();
    reflectionTable.parentElement.hidden = cardMode;
    const columns = medicalMode ? medicalColumns() : [];
    const headings = medicalMode ? columns.map(([, label]) => label) : matrixLabels[reflectionMode];
    const labels = cardMode ? reflectionLabels : ["대학", ...headings, "출처"];
    const header = element("tr");
    for (const label of labels) {
      const th = element("th", label);
      th.scope = "col";
      header.append(th);
    }
    reflectionTable.tHead.replaceChildren(header);
    const tbody = reflectionTable.tBodies[0];
    tbody.replaceChildren();
    if (medicalMode && !medicalRecords) {
      reflectionStatus.textContent = medicalFailed
        ? "의대 비교를 불러오지 못했습니다. 페이지를 새로 고쳐 주세요."
        : "의대 학생부 비교를 불러오는 중입니다.";
      return;
    }
    if (!medicalMode && !cardMode && !reflectionMatrix) {
      reflectionStatus.textContent = reflectionMatrixFailed
        ? "세부 표를 불러오지 못했습니다. 주요대학 탭이나 공식 원문에서 확인하세요."
        : "세부 비교를 불러오는 중입니다.";
      return;
    }

    const terms = reflectionSearch.value.trim().split(/\s+/).map(normalize).filter(Boolean)
      .map(term => reflectionSchoolAliases.get(term) || term);
    const rows = reflectionRows(columns);
    const schoolNames = new Set(rows.map(row => normalize(row.cells[0].textContent)));
    const selectedGraduation = reflectionMode === "early" ? graduation.value : "";
    const matches = rows.filter(row => {
      const school = row.cells[0].textContent;
      const text = normalize(row.textContent);
      const eligibility = reflectionMatrix?.earlyEligibility?.[school];
      return (!selectedGraduation || eligibility === selectedGraduation) &&
        terms.every(term => schoolNames.has(term) ? normalize(school) === term : text.includes(term));
    });
    if (cardMode) reflectionCards.append(...matches.map(reflectionCard));
    else tbody.append(...matches);
    const scope = medicalMode ? ((!versioned && { susi: "의대 수시", jeongsi: "의대 정시" }[currentMainTab]) || "의대 수시·정시")
      : ({early: "수시", regular: "정시", major: "변경 요약"})[reflectionMode];
    reflectionStatus.textContent = matches.length
      ? scope + " · " + matches.length + "개교 표시"
      : "검색이나 졸업 조건에 맞는 대학이 없습니다.";
  }

  async function loadReflectionMatrix() {
    try {
      const response = await fetch("./reflection-2028.json");
      if (!response.ok) throw new Error("전형 요소 자료 오류");
      const data = await response.json();
      if (!data.early || !data.regular) throw new Error("전형 요소 자료 구조 오류");
      reflectionMatrix = data;
    } catch {
      reflectionMatrixFailed = true;
    }
    if (reflectionMode === "early" || reflectionMode === "regular") renderReflection();
  }

  function setReflectionMode(mode) {
    reflectionMode = mode;
    const tab = mainTrack[reflectionMode];
    if (!versioned && tab && tab !== currentMainTab) {
      setMainTab(tab);
      update();
    }
    renderReflection();
  }

  reflectionControls.addEventListener("click", event => {
    const selected = event.target.closest("[data-reflection]");
    if (selected) setReflectionMode(selected.dataset.reflection);
  });
  document.getElementById("nsu-check-result")?.addEventListener("click", event => {
    const link = event.target.closest("a[data-reflection-view]");
    if (!link) return;
    reflectionSearch.value = "";
    graduation.value = "";
    setReflectionMode(link.dataset.reflectionView);
  });
  if (!versioned) {
    for (const button of document.querySelectorAll('button[id^="tab-main-"]')) {
      button.addEventListener("click", () => {
        if (reflectionMode !== "medical") reflectionMode = reflectionTrack[currentMainTab] || "early";
        renderReflection();
      });
    }
  }
  for (const button of document.querySelectorAll('button[id^="tab-target-"]')) {
    button.addEventListener("click", () => {
      if (reflectionMode === "major") renderReflection();
    });
  }
  reflectionSearch.addEventListener("input", renderReflection);
  graduation.addEventListener("change", renderReflection);

  function renderMedicalStudentYears(records) {
    const comparison = document.querySelector('[data-comparison="medical-student"]');
    if (!comparison) return;
    const status = comparison.querySelector('[role="status"]');
    const body = comparison.querySelector("tbody");
    const input = comparison.querySelector("input");
    if (!records.length) {
      status.textContent = "비교 자료를 불러오지 못했습니다. 아래 39개교 전형 원문에서 확인해 주세요.";
      input.disabled = true;
      return;
    }
    const rows = records.map(({ school, years }) => {
      const row = element("tr");
      const name = rowHeader("");
      const link = element("a", school);
      link.href = "#med-school-" + encodeURIComponent(school);
      name.append(link);
      row.append(name);
      for (const year of ["2027", "2028"]) {
        const cell = element("td");
        cell.dataset.label = year + "학년도 학생부";
        const student = years?.[year]?.cells?.student;
        cell.append(element("span", student?.status || "미확인", "source-caption"));
        cell.append(bulletList(student?.text || "학생부 반영 자료를 확인하지 못했습니다."));
        row.append(cell);
      }
      return { row, school: normalize(school) };
    });
    body.replaceChildren(...rows.map(({ row }) => row));
    const filter = () => {
      const term = normalize(input.value);
      let count = 0;
      for (const { row, school } of rows) {
        row.hidden = !school.includes(term);
        if (!row.hidden) count++;
      }
      status.textContent = count ? count + "개교 표시" : "일치하는 의대가 없습니다.";
    };
    input.addEventListener("input", filter);
    filter();
  }

  async function loadMedical() {
    try {
      const response = await fetch("./의대_전형_검증현황.json");
      if (!response.ok) throw new Error("HTTP " + response.status);
      const records = await response.json();
      if (!Array.isArray(records)) throw new Error("Invalid medical comparison data");
      medicalRecords = records;
      renderMedicalStudentYears(records);
      if (reflectionMode === "medical") renderReflection();
      if (!records.length) {
        medicalStatus.textContent = "등록된 의대 자료가 없습니다.";
        return;
      }
      schoolTables = records.map(schoolTable);
      medical.append(...schoolTables.map(school => school.details));
      schoolTables[0].details.open = true;
      medicalFilter.disabled = false;
      doctorFilter.disabled = false;
      update();
      if (decodedHash().startsWith("med-school-")) openLinkedNote();
    } catch {
      medicalRecords = null;
      medicalFailed = true;
      renderMedicalStudentYears([]);
      if (reflectionMode === "medical") renderReflection();
      medicalStatus.textContent = "비교표를 불러오지 못했습니다. 페이지를 새로 고치거나 위의 CSV 파일을 열어 주세요.";
    }
  }


  const seriesControls = document.getElementById("medical-series-controls");
  const seriesRows = [...document.querySelectorAll("#medical-series-table tbody tr")];
  const seriesStatus = document.getElementById("medical-series-status");
  seriesControls.addEventListener("click", event => {
    const button = event.target.closest("button[data-series]");
    if (!button) return;
    const selected = button.dataset.series;
    for (const item of seriesControls.querySelectorAll("button")) {
      item.setAttribute("aria-pressed", String(item === button));
    }
    for (const row of seriesRows) {
      row.hidden = Boolean(selected) && !row.dataset.series.split(" ").includes(selected);
    }
    seriesStatus.textContent = "전형 비교 " + seriesRows.filter(row => !row.hidden).length + "건";
  });

  const header = document.querySelector("header");
  const nav = header.querySelector(".dashboard-nav");
  const navLinks = [...header.querySelectorAll(".dashboard-nav a, .release-shortcuts a, .release-v2-tools a[href^='#']")];
  const menu = nav.closest("details");
  if (menu) {
    const toggle = menu.querySelector("summary");
    nav.addEventListener("click", event => {
      if (event.target.closest("a")) { menu.open = false; toggle.focus({ preventScroll: true }); }
    });
    menu.addEventListener("keydown", event => {
      if (event.key === "Escape" && menu.open) {
        menu.open = false;
        toggle.focus();
      }
    });
    document.addEventListener("click", event => {
      if (!menu.contains(event.target)) menu.open = false;
    });
  }

  function openLinkedNote() {
    const panel = document.getElementById(decodedHash());
    if (panel?.classList.contains("med-school") && panel.hidden) {
      medicalFilter.checked = false;
      doctorFilter.value = "";
      update();
    }
    if (!panel && location.hash) return;
    for (let current = panel; current; current = current.parentElement) {
      if (current.tagName === "DETAILS") current.open = true;
    }
    const section = panel?.closest(".dashboard-section");
    for (const link of navLinks) {
      if (link.hash === "#" + panel?.id || link.hash === "#" + section?.id || (!location.hash && link.hash === "#section-summary")) {
        link.setAttribute("aria-current", "location");
      }
      else link.removeAttribute("aria-current");
    }
    const activeTopic = nav.querySelector('[aria-current="location"]');
    if (activeTopic && nav.scrollWidth > nav.clientWidth) {
      const link = activeTopic.getBoundingClientRect();
      const strip = nav.getBoundingClientRect();
      if (link.left < strip.left) nav.scrollLeft += link.left - strip.left;
      else if (link.right > strip.right) nav.scrollLeft += link.right - strip.right;
    }
    if (panel) requestAnimationFrame(() => {
      updateAnchorOffset();
      panel.scrollIntoView({ block: "start" });
    });
  }

  const stickyFilters = versioned ? null : header.nextElementSibling;
  function updateAnchorOffset() {
    document.documentElement.style.setProperty("--codex-header", header.offsetHeight + "px");
    const extraHeight = stickyFilters && getComputedStyle(stickyFilters).position === "sticky" ? stickyFilters.offsetHeight : 0;
    document.documentElement.style.setProperty("--codex-anchor", header.offsetHeight + extraHeight + 12 + "px");
  }
  const stickyLayout = new ResizeObserver(updateAnchorOffset);
  stickyLayout.observe(header);
  if (stickyFilters) stickyLayout.observe(stickyFilters);

  window.addEventListener("hashchange", openLinkedNote);
  openLinkedNote();
  setupLookup(openLinkedNote);
  window.addEventListener("DOMContentLoaded", openLinkedNote);
  document.querySelectorAll("#change-table td[data-track], #change-table td[data-label='지원 조건'] > span").forEach(cell => {
    cell.replaceChildren(bulletList(cell.textContent));
  });
  renderReflection();
  loadReflectionMatrix();
  loadMedical();

  const mobileComparison = document.querySelector(".comparison-mobile");
  if (mobileComparison) {
    const entries = document.querySelectorAll(".admissions-comparison-table tbody tr");
    for (const { cells } of entries) {
      const card = element("article", "", "comparison-mobile-card");
      const old = element("details");
      const oldContent = element("p");
      oldContent.replaceChildren(...[...cells[1].childNodes].map(node => node.cloneNode(true)));
      old.append(element("summary", "2027학년도 내용"), oldContent);
      const pairs = element("dl");
      for (const [index, title] of [[2, "2028학년도 변경점"], [3, "지원할 때 확인할 점"]]) {
        const value = element("dd");
        value.replaceChildren(...[...cells[index].childNodes].map(node => node.cloneNode(true)));
        pairs.append(element("dt", title), value);
      }
      card.append(element("h4", cells[0].textContent), pairs, old);
      mobileComparison.append(card);
    }
  }

  const printButton = document.getElementById("print-admissions-summary");
  printButton.addEventListener("click", () => {
    document.body.classList.add("print-admissions-summary");
    window.print();
  });
  window.addEventListener("afterprint", () => {
    document.body.classList.remove("print-admissions-summary");
  });
})();
