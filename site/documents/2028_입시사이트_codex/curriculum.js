const guides = [...document.querySelectorAll("#course-guides button")];
const panels = guides.map(button => document.getElementById(button.getAttribute("aria-controls")));

function showGuide(section) {
  for (const [index, panel] of panels.entries()) {
    panel.hidden = panel !== section;
    guides[index].setAttribute("aria-pressed", String(panel === section));
  }
}

function showLinkedGuide() {
  let target;
  try {
    target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  } catch {
    return;
  }
  const panel = panels.find(section => section.contains(target));
  if (panel) showGuide(panel);
}

showGuide(panels[0]);
showLinkedGuide();
window.addEventListener("hashchange", showLinkedGuide);
for (const [index, button] of guides.entries()) {
  button.addEventListener("click", () => showGuide(panels[index]));
}

const filters = document.getElementById("course-filters");
const search = document.getElementById("course-search");
const area = document.getElementById("course-area");
const mode = document.getElementById("course-mode");
const coverage = document.getElementById("course-coverage");
const checks = document.getElementById("course-multi-check");
const cards = document.getElementById("course-cards");
const count = document.getElementById("course-cards-status");
const checkStatus = document.getElementById("course-multi-status");
const normalize = value => value.toLowerCase().normalize("NFKC").replaceAll("대학교", "대").replace(/\s+/g, "");
const aliases = { 약대: "약학", 의대: "의예", 치대: "치의예", 한의대: "한의예", 수의대: "수의예" };
const expanded = checks.dataset.coursePicker === "expanded";
const subjectGroups = {
  "수학 일반·진로": ["대수", "확률과 통계", "미적분Ⅰ", "미적분Ⅱ", "기하", "경제 수학", "인공지능 수학", "직무 수학"],
  "과학 일반선택": ["물리학", "화학", "생명과학", "지구과학"],
  "과학 진로선택": ["역학과 에너지", "전자기와 양자", "물질과 에너지", "화학 반응의 세계",
    "세포와 물질대사", "생물의 유전", "지구시스템과학", "행성우주과학"],
  "사회 진로선택": ["한국지리 탐구", "도시의 미래 탐구", "동아시아 역사 기행", "정치", "법과 사회",
    "경제", "윤리와 사상", "인문학과 윤리", "국제 관계의 이해"],
  "사회 융합선택": ["여행지리", "역사로 탐구하는 현대 세계", "사회문제 탐구", "금융과 경제생활",
    "윤리문제 탐구", "기후변화와 지속가능한 세계"],
  "과학 융합선택": ["과학의 역사와 문화", "기후변화와 환경생태", "융합과학 탐구"],
};
let universities = [];

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function reference(item) {
  const link = element("a", item.label);
  link.href = item.url;
  if (expanded) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  return link;
}

function addSubjectChoices() {
  const container = document.getElementById("course-subject-groups");
  const query = document.getElementById("course-subject-search");
  const reset = document.getElementById("course-reset");
  const listed = new Set(Object.values(subjectGroups).flat());
  const publicFields = [...new Set(universities.flatMap(university =>
    university.courses.flatMap(row => row.subjects)))];
  const extra = publicFields.filter(subject => !listed.has(subject)).sort((a, b) => a.localeCompare(b, "ko"));
  const groups = { ...subjectGroups, "그 밖의 공개표 과목·교과군": extra };
  for (const [title, subjects] of Object.entries(groups)) {
    const group = element("div");
    group.append(element("strong", title));
    for (const subject of subjects) {
      const label = element("label");
      const input = element("input");
      input.type = "checkbox";
      input.value = subject;
      label.append(input, " " + subject);
      group.append(label);
    }
    container.append(group);
  }
  query.addEventListener("input", () => {
    const term = normalize(query.value);
    let hasMatches = false;
    for (const group of container.children) {
      const labels = [...group.querySelectorAll("label")];
      for (const label of labels) label.hidden = !normalize(label.textContent).includes(term);
      group.hidden = labels.every(label => label.hidden);
      hasMatches ||= !group.hidden;
    }
    document.getElementById("course-subject-empty").hidden = hasMatches;
  });
  reset.disabled = false;
  reset.addEventListener("click", () => {
    for (const checked of container.querySelectorAll("input:checked")) checked.checked = false;
    query.value = "";
    query.dispatchEvent(new Event("input"));
    render();
  });
  document.getElementById("course-profile").addEventListener("change", render);
}

function updateProfile(selected) {
  const profile = document.getElementById("course-profile").value;
  const result = document.getElementById("course-check-result");
  const missing = [];
  if (profile === "humanities") {
    if (!["제2외국어·한문", "제2외국어", "한문"].some(subject => selected.has(subject))) {
      missing.push("제2외국어 또는 한문 교과군 1과목");
    }
  } else {
    const general = profile === "medical" ? ["생명과학"] : ["화학", "생명과학"];
    if (!general.some(subject => selected.has(subject))) missing.push(general.join(" 또는 "));
    for (const subject of ["기하", "미적분Ⅱ"]) if (!selected.has(subject)) missing.push(subject);
    if (profile === "medical") {
      for (const subject of ["세포와 물질대사", "생물의 유전"]) if (!selected.has(subject)) missing.push(subject);
    }
    const advanced = subjectGroups["과학 진로선택"].filter(subject => selected.has(subject)).length;
    if (advanced < 3) missing.push("과학 진로선택 3과목 중 " + advanced + "과목 선택");
  }
  result.textContent = missing.length
    ? "추가로 확인할 내용 · " + missing.join(" / ")
    : "선택한 과목이 이 모집단위의 권장 조합에 맞습니다.";
}

function info(label, text) {
  const p = element("p");
  p.append(element("strong", label + " "), text);
  return p;
}

function card(university, selected, visibleCourses, opened) {
  const panel = element("details", "", "course-card");
  panel.dataset.school = university.school;
  panel.open = opened;
  const summary = element("summary");
  summary.append(element("strong", university.school), element("span", university.campus, "course-campus"));
  panel.append(summary);

  const body = element("div", "", "course-card-body");
  body.append(info(university.track, university.method));
  body.append(info("필수 이수", university.requirement || "미확인. 전형별 대학 요강 확인."));
  const heading = element("h4", "공개표에 표시된 과목");
  body.append(heading);

  if (!visibleCourses.length) {
    body.append(element("p", "이 조건에서 대학 공개표와 연결된 모집단위별 과목이 없습니다.", "note"));
  }
  const list = element("ul", "", "course-unit-list");
  for (const row of visibleCourses) {
    const li = element("li");
    const headline = element("strong", row.major);
    const matching = row.subjects.filter(subject => selected.has(subject));
    li.append(headline, " · " + row.subjects.join(" · "));
    if (selected.size) li.append(element("span", matching.length ? "선택 과목 " + matching.join(" · ") : "일치 과목 없음", "course-match-line"));
    if (row.note) li.append(element("span", row.note, "note course-match-line"));
    if (row.source && row.url) li.append(reference({ label: row.source, url: row.url }));
    else if (row.sheetRow) li.append(element("small", "어디가 반영과목 시트 " + row.sheetRow + "행", "note course-match-line"));
    list.append(li);
  }
  if (list.childElementCount) body.append(list);
  const sources = element("p", "", "refs course-card-references");
  sources.append(...university.refs.map(reference));
  body.append(sources);
  panel.append(body);

  if (selected.size && visibleCourses.length) {
    const best = Math.max(...visibleCourses.map(row => row.subjects.filter(subject => selected.has(subject)).length));
    summary.append(element("span", "최대 " + best + "과목 일치", "course-match-count"));
  }
  return panel;
}

function render() {
  const activeArea = area.value;
  const activeMode = mode.value;
  const selected = new Set([...checks.querySelectorAll("input:checked")].map(input => input.value));
  const terms = search.value.trim().split(/\s+/).map(term => normalize(Object.hasOwn(aliases, term) ? aliases[term] : term)).filter(Boolean);
  const opened = new Set([...cards.querySelectorAll("details[open]")].map(item => item.dataset.school));
  const matches = universities.filter(university => {
    const content = normalize([university.school, university.campus, university.track, university.method,
      university.categories.join(" "), ...university.courses.flatMap(row => [row.major, ...row.subjects])].join(" "));
    const withinCoverage = !coverage?.value ||
      (coverage.value === "reviewed" ? !university.publicOnly : university.courses.some(row => row.sheetRow));
    return withinCoverage && (!activeArea || university.categories.includes(activeArea)) &&
      (!activeMode || university.mode === activeMode) && terms.every(term => content.includes(term));
  });
  cards.replaceChildren(...matches.map(university => card(university, selected,
    university.courses.filter(row => !activeArea || row.area === activeArea), opened.has(university.school))));
  count.textContent = matches.length
    ? matches.length + (expanded ? "개 대학·캠퍼스 항목 · 대학명을 눌러 세부 기준 보기" : "개 대학 · 대학명을 눌러 세부 기준 보기")
    : "검색 조건에 맞는 대학이 없습니다.";
  checkStatus.textContent = selected.size
    ? selected.size + "과목 선택 · 카드에 공개 목록과 겹치는 과목이 표시됩니다."
    : "대조할 과목을 선택해 주세요.";
  if (expanded) updateProfile(selected);
}

async function load() {
  try {
    const response = await fetch(expanded ? "./curriculum-2028_codex_V4.json" : "./curriculum-2028.json");
    if (!response.ok) throw new Error("교과 자료 요청 오류");
    const data = await response.json();
    if (!Array.isArray(data.universities) || !data.universities.length) {
      count.textContent = "등록된 대학별 자료가 없습니다. 아래 공식 자료를 확인하세요.";
      return;
    }
    universities = data.universities;
    if (expanded) addSubjectChoices();
    filters.addEventListener("submit", event => event.preventDefault());
    search.addEventListener("input", render);
    area.addEventListener("change", render);
    mode.addEventListener("change", render);
    coverage?.addEventListener("change", render);
    checks.addEventListener("change", render);
    render();
  } catch {
    count.textContent = "대학별 비교를 불러오지 못했습니다. 페이지를 새로 고치거나 아래 공식 자료를 열어 주세요.";
  }
}

load();
