import { penGradeRanges2026 as penGradeRanges } from "./pen-grade-ranges-2026.js";

export function findPenGradeRanges(input, scale) {
  if (![5, 9].includes(scale)) return null;
  const text = input.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) return null;
  const grade = Math.round(Number(text.replace(",", ".")) * 100);
  if (grade < 100 || grade > scale * 100) return null;
  if (scale === 5) return [penGradeRanges[grade - 100]];

  const matches = [];
  for (const [index, [low, high]] of penGradeRanges.entries()) {
    if (grade < low || grade > high) continue;
    const source = index + 100;
    const last = matches.at(-1);
    if (last && last[1] === source - 1) last[1] = source;
    else matches.push([source, source]);
  }
  return matches;
}

function formatPenRanges(ranges) {
  const format = value => (value / 100).toFixed(2);
  return ranges.map(([low, high]) =>
    low === high ? format(low) : format(low) + "~" + format(high)
  ).join(", ");
}

function setupPenComparison() {
  const panels = [...document.querySelectorAll("#pen-comparison form")].map(form => ({
    form,
    scale: Number(form.dataset.gradeScale),
    input: form.querySelector("input"),
  }));
  const status = document.getElementById("pen-grade-status");

  function convert(source) {
    const target = panels.find(panel => panel !== source);
    source.input.removeAttribute("data-peer");
    source.input.removeAttribute("aria-invalid");
    target.input.removeAttribute("aria-invalid");
    target.input.dataset.peer = "true";
    const empty = !source.input.value.trim();
    const matches = findPenGradeRanges(source.input.value, source.scale);
    target.input.value = matches ? formatPenRanges(matches) : "";
    target.input.placeholder = "대응 범위";
    if (empty) {
      status.textContent = source.scale + "등급제 평균 내신을 입력해 주세요.";
    } else if (!matches) {
      source.input.setAttribute("aria-invalid", "true");
      status.textContent = "1.00~" + source.scale.toFixed(2) + " 사이의 값을 소수점 둘째 자리까지 입력해 주세요.";
    } else if (!matches.length) {
      status.textContent = "이 값이 포함된 교육청 공개 범위가 없습니다.";
    } else {
      status.textContent = "부산교육청 기준 참고 범위 · " + source.scale + "등급제 " + source.input.value.trim() + " → " +
        target.scale + "등급제 " + target.input.value;
    }
  }

  for (const panel of panels) {
    const selectPeer = () => {
      if (panel.input.dataset.peer) panel.input.select();
    };
    panel.input.addEventListener("focus", selectPeer);
    panel.input.addEventListener("click", selectPeer);
    panel.input.addEventListener("input", () => convert(panel));
    panel.form.addEventListener("submit", event => {
      event.preventDefault();
      if (!panel.input.dataset.peer) convert(panel);
    });
    for (const button of panel.form.querySelectorAll("[data-grade]")) {
      button.addEventListener("click", () => {
        panel.input.value = button.dataset.grade;
        convert(panel);
      });
    }
  }
  if (panels.length === 2) convert(panels[0]);

  const rulerTable = document.querySelector("#pen-ruler-table tbody");
  if (rulerTable) {
    for (let tick = 10; tick <= 40; tick++) {
      const value = (tick / 10).toFixed(1);
      const row = rulerTable.insertRow();
      const grade = document.createElement("th");
      grade.scope = "row";
      grade.textContent = value;
      row.append(grade);
      const ranges = findPenGradeRanges(value, 9);
      row.insertCell().textContent = ranges?.length ? formatPenRanges(ranges) : "—";
    }
  }
}

function setupCourseCheck() {
  const fieldset = document.getElementById("course-check");
  if (!fieldset) return;
  const result = document.getElementById("course-check-result");
  const labels = {
    biology: "생명과학",
    geometry: "기하",
    calculus: "미적분Ⅱ",
    cells: "세포와 물질대사",
    genetics: "생물의 유전",
    science: "그 밖의 과학 진로선택 1과목 이상",
  };

  function update() {
    const remaining = Object.entries(labels)
      .filter(([name]) => !fieldset.querySelector('input[name="' + name + '"]').checked)
      .map(([, label]) => label);
    result.textContent = remaining.length
      ? "추가로 확인할 과목 · " + remaining.join(", ")
      : "서울대 의과대학 전공 연계 권장과목을 모두 선택했습니다.";
  }

  fieldset.hidden = false;
  fieldset.addEventListener("change", update);
  update();
}

export function weightedGrade(rows, scale) {
  if (![5, 9].includes(scale) || !rows.length) return null;
  let sum = 0;
  let credits = 0;
  for (const { grade, credit } of rows) {
    if (!Number.isInteger(grade) || grade < 1 || grade > scale ||
        !Number.isSafeInteger(credit) || credit < 1) return null;
    sum += grade * credit;
    credits += credit;
  }
  return Number.isSafeInteger(sum) && Number.isSafeInteger(credits)
    ? { average: sum / credits, credits } : null;
}

export function inspectGpaRows(rows, scale) {
  const entered = [];
  for (const [index, row] of rows.entries()) {
    const { grade, credit, badGrade, badCredit } = row;
    if (!grade && !credit && !badGrade && !badCredit) continue;
    const prefix = "과목 " + (index + 1) + ": ";
    if (badGrade || !Number.isInteger(Number(grade)) || Number(grade) < 1 || Number(grade) > scale) {
      return { index, field: "grade", message: prefix + "석차등급을 1~" + scale + "의 정수로 입력해 주세요." };
    }
    if (badCredit || !Number.isSafeInteger(Number(credit)) || Number(credit) < 1) {
      return { index, field: "credit", message: prefix + "학점을 1 이상의 정수로 입력해 주세요." };
    }
    entered.push({ grade: Number(grade), credit: Number(credit) });
  }
  if (!entered.length) return { message: "계산할 과목의 석차등급과 학점을 먼저 입력해 주세요." };
  const calculated = weightedGrade(entered, scale);
  return calculated ? { ...calculated, count: entered.length } : { message: "총 학점 범위를 확인해 주세요." };
}

function setupGpa() {
  const form = document.getElementById("gpa-form");
  if (!form) return;
  const tbody = form.querySelector("tbody");
  const scale = document.getElementById("gpa-scale");
  const result = document.getElementById("gpa-result");
  const resetResult = () => {
    form.querySelectorAll('[aria-invalid="true"]').forEach(input => {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    });
    delete result.dataset.error;
    result.textContent = "석차등급과 학점을 입력한 뒤 평균 계산을 누르세요.";
  };

  function relabel() {
    [...tbody.rows].forEach((row, index) => {
      row.cells[0].textContent = '과목 ' + (index + 1);
      row.cells[1].firstElementChild.setAttribute("aria-label", '과목 ' + (index + 1) + ' 석차등급');
      row.cells[2].firstElementChild.setAttribute("aria-label", '과목 ' + (index + 1) + ' 학점');
      row.cells[3].firstElementChild.setAttribute("aria-label", '과목 ' + (index + 1) + ' 삭제');
      row.cells[3].firstElementChild.disabled = tbody.rows.length === 1;
    });
  }

  function addRow(focus = false) {
    const row = tbody.insertRow();
    row.insertCell();
    const grade = document.createElement("input");
    grade.type = "number";
    grade.name = "grade";
    grade.min = "1";
    grade.max = scale.value;
    grade.inputMode = "numeric";
    row.insertCell().append(grade);
    const credit = document.createElement("input");
    credit.type = "number";
    credit.name = "credit";
    credit.min = "1";
    credit.inputMode = "numeric";
    row.insertCell().append(credit);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "삭제";
    remove.addEventListener("click", () => {
      row.remove();
      relabel();
      resetResult();
      document.getElementById("gpa-add").focus();
    });
    row.insertCell().append(remove);
    relabel();
    if (focus) grade.focus();
  }

  addRow();
  addRow();
  addRow();
  document.getElementById("gpa-add").addEventListener("click", () => { addRow(true); resetResult(); });
  form.addEventListener("input", resetResult);
  scale.addEventListener("change", () => {
    for (const grade of tbody.querySelectorAll('input[name="grade"]')) grade.max = scale.value;
    resetResult();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const inputs = [...tbody.rows].map(row => [...row.querySelectorAll("input")]);
    resetResult();
    const calculated = inspectGpaRows(inputs.map(([grade, credit]) => ({
      grade: grade.value, credit: credit.value, badGrade: grade.validity.badInput, badCredit: credit.validity.badInput,
    })), Number(scale.value));
    if (calculated.message) {
      result.dataset.error = "true";
      result.textContent = calculated.message;
      if (calculated.field) {
        const input = inputs[calculated.index][calculated.field === "grade" ? 0 : 1];
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", "gpa-result");
        input.focus();
      }
      return;
    }
    result.textContent = '가중평균 ' + calculated.average.toFixed(2) + '등급 · ' + calculated.count + '과목 · ' + calculated.credits + '학점';
  });
}

const historyGroups = {
  medical: { file: "raw_ipgyeol_med.json", title: "의학계열", years: [2025, 2024, 2023] },
  major: { file: "raw_ipgyeol_top15.json", title: "주요대학", years: [2025, 2024, 2023, 2022] },
  capital: { file: "raw_ipgyeol_group2.json", title: "수도권 2그룹", years: [2025, 2024, 2023, 2022] },
  local: { file: "raw_ipgyeol_local.json", title: "지방거점국립대", years: [2026, 2025, 2024, 2023] },
};
const gradeValue = value => typeof value === "number" && value >= 1 && value <= 9 ? value : null;

const medicalTrackCorrections = [
  // Exact cross-match: adiga official results for Wonkwang (0000159) and Chosun (0000172); Konyang 2026 admission guide.
  ["원광대", 2025, "의예과", "교과(지역)", 16, 16.88, 1.23, 1.26, "교과", "지역인재교과(호남)"],
  ["원광대", 2025, "의예과", "교과(지역)", 32, 16.25, 1.27, 1.30, "교과", "지역인재교과(전북)"],
  ["조선대", 2023, "치의예과", "교과(일반)", 16, 38.8, 1.18, 1.20, "교과", "일반전형"],
  ["조선대", 2023, "치의예과", "교과(일반)", 24, 21.3, 1.20, 1.25, "교과", "지역인재전형"],
  ["건양대", 2025, "의학과", "교과(지역-면접)", 15, 8.9, 1.09, 1.11, "교과", "지역인재전형[면접]"],
  ["건양대", 2025, "의학과", "교과(지역-면접)", 50, 16.9, 1.54, 1.66, "교과", "지역인재전형[최저]"],
  // Mokpo official 2023 outcome spreadsheet (8 seats) and adiga (3 seats).
  ["국립목포대", 2023, "약학과", "종합(지역)", 3, 37.67, 1.63, null, "종합", "지역인재전형"],
  ["국립목포대", 2023, "약학과", "종합(지역)", 8, 24.63, 1.34, 1.37, "교과", "지역인재-일반전형"],
];
const correctionKey = record => [record.대학, Number(record.연도), record.학과, record.전형명, record.모집인원, record.경쟁률, record.최종50컷, record.최종70컷];
const correctedMedicalTrack = new Map(medicalTrackCorrections.map(item => [JSON.stringify(item.slice(0, 8)), item.slice(8)]));

export function fitHistoryPage(total, requested, pageSize = 30) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(pages, requested));
  return { pages, page, start: (page - 1) * pageSize, end: Math.min(page * pageSize, total) };
}

export function historyRows(records, group) {
  if (group !== "medical") {
    return records.map(record => ({
      school: record.대학, area: record.계열, type: record.전형유형, track: record.전형명 || "미기재",
      values: historyGroups[group].years.map(year => gradeValue(record[year]?.평균)),
    }));
  }
  const seen = new Set();
  return records.flatMap(record => {
    if (!historyGroups.medical.years.includes(Number(record.연도)) || record.수시정시 !== "수시") return [];
    // Hanyang official 2024 guide (2023 results), p.16: 2023 의예 50% 1.48 / 70% 1.57.
    if (JSON.stringify(correctionKey(record)) === JSON.stringify(["한양대", 2023, "의예과", "종합(학생부)", 39, 24.4, null, 1.48])
        && record.추합 === 57) return [];
    // Deduplicate only full identical source records, not similar labels or equal grades.
    const key = JSON.stringify(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
    if (seen.has(key)) return [];
    seen.add(key);
    const [type, track] = correctedMedicalTrack.get(JSON.stringify(correctionKey(record))) ?? [record.전형유형, record.전형명];
    return [{
      school: record.대학, area: record.학과, type, track, year: Number(record.연도),
      values: [gradeValue(record.최종50컷), gradeValue(record.최종70컷)],
    }];
  });
}

const medicalAreas = [
  ["약대", /^(?:약대|약학|제약학)/],
  ["치대", /^(?:치대|치의)/],
  ["한의대", /^한의/],
  ["수의대", /^수의/],
  ["의대", /^(?:의대|의예|의학|의과대학)/],
];

export function historyArea(area) {
  const compact = area?.replace(/\s+/g, "") || "";
  return medicalAreas.find(([, pattern]) => pattern.test(compact))?.[0] ?? (area || "미기재");
}

export function medicalHistoryByYear(rows, years, metric) {
  const grouped = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.school, row.area, row.type, row.track]);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  const toSeries = group => ({
    ...group[0],
    values: years.map(year => group.find(row => row.year === year)?.values[metric] ?? null),
  });
  return [...grouped.values()].flatMap(group => {
    // Source rows can share a track label in a single year. Keep those records separate.
    if (new Set(group.map(row => row.year)).size < group.length) {
      return group.map(row => toSeries([row]));
    }
    return [toSeries(group)];
  });
}

export function historyCoverage(rows) {
  const known = rows.filter(row => row.values.some(value => value !== null)).length;
  return { known, missing: rows.length - known };
}

function setupHistory() {
  const controls = document.getElementById("history-controls");
  const area = document.getElementById("history-area");
  const type = document.getElementById("history-type");
  const metric = document.getElementById("history-metric");
  const search = document.getElementById("history-search");
  const status = document.getElementById("history-status");
  const table = document.getElementById("history-table");
  if (!controls || !table) return;
  const tbody = table.tBodies[0];
  const pagination = document.getElementById("history-pagination");
  const pageStatus = document.getElementById("history-page-status");
  const back = document.getElementById("history-prev");
  const next = document.getElementById("history-next");
  const retry = document.getElementById("history-retry");
  const cache = new Map();
  const requests = new Map();
  let group = "medical";
  let data = [];
  let page = 1;
  let loadId = 0;
  let loaded = false;

  function filters(container, label, values) {
    const buttons = [["", label], ...values.map(value => [value, value])].map(([value, text]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.value = value;
      button.textContent = text;
      button.setAttribute("aria-pressed", String(value === ""));
      return button;
    });
    container.replaceChildren(...buttons);
  }

  const selected = container => container.querySelector('button[aria-pressed="true"]')?.dataset.value || "";
  const format = value => value === null ? "—" : value.toFixed(2);

  function render() {
    const { years, title } = historyGroups[group];
    const medical = group === "medical";
    const cutoff = selected(metric) === "70" ? 70 : 50;
    const activeArea = selected(area);
    const activeType = selected(type);
    const basis = medical ? "최종등록 " + cutoff + "% 지점" : "계열별 70% 지점 자료";
    const headers = ["No", "대학명", "계열", "전형", "입결 평균 (9등급제)", "5등급제 참고 범위", ...years];
    const head = document.createElement("tr");
    for (const label of headers) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      head.append(th);
    }
    table.tHead.replaceChildren(head);
    tbody.replaceChildren();
    const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const series = medical ? medicalHistoryByYear(data, years, cutoff === 50 ? 0 : 1) : data;
    const matches = series.filter(row => {
      const searchable = [row.school, historyArea(row.area), row.area, row.type, row.track].join("").toLowerCase().replace(/\s/g, "");
      return (!activeArea || historyArea(row.area) === activeArea) &&
        (!activeType || row.type === activeType) && terms.every(term => searchable.includes(term));
    }).map(row => {
      const known = row.values.filter(value => value !== null);
      const average = known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
      return { ...row, average, knownYears: known.length };
    }).sort((a, b) => (a.average ?? Infinity) - (b.average ?? Infinity) || a.school.localeCompare(b.school, "ko"));

    const range = fitHistoryPage(matches.length, page);
    page = range.page;
    pagination.hidden = range.pages === 1;
    pageStatus.textContent = page + " / " + range.pages + "쪽";
    back.disabled = page === 1;
    next.disabled = page === range.pages;

    const fragment = document.createDocumentFragment();
    matches.slice(range.start, range.end).forEach((record, index) => {
      const row = document.createElement("tr");
      const average = format(record.average);
      const conversion = record.average === null ? [] : findPenGradeRanges(average, 9);
      const fields = [
        range.start + index + 1, record.school, historyArea(record.area), record.track || record.type || "미기재",
        average, conversion.length ? formatPenRanges(conversion) : "—", ...record.values.map(format),
      ];
      fields.forEach((value, cellIndex) => {
        const cell = document.createElement(cellIndex === 1 ? "th" : "td");
        if (cellIndex === 1) cell.scope = "row";
        if (cellIndex === 2) cell.title = record.area || "";
        if (cellIndex === 3) {
          const badge = document.createElement("span");
          badge.className = "history-track";
          badge.dataset.trackType = record.type || "";
          badge.textContent = record.type === "교과" ? "학생부교과" : record.type === "종합" ? "학생부종합" : record.type || "전형";
          cell.append(badge, document.createElement("br"));
        }
        cell.append(String(value));
        if (cellIndex === 4 && record.knownYears) {
          const count = document.createElement("small");
          count.textContent = (medical ? "과거 최종등록 입결" : "과거 계열별 입결") + " · " + record.knownYears + "개년";
          cell.append(count);
        }
        if (cellIndex === 5 && conversion.length) {
          const caption = document.createElement("small");
          caption.textContent = "부산교육청 기준 참고 범위";
          cell.append(caption);
        }
        row.append(cell);
      });
      fragment.append(row);
    });
    tbody.append(fragment);
    const { known, missing } = historyCoverage(matches);
    status.textContent = matches.length
      ? title + " " + matches.length + "개 행 · " + basis + " · 공개값 " + known + "행" +
        (missing ? " · 자료 없음 " + missing + "행" : "") + " · " + (range.start + 1) + "–" + range.end + "행 표시"
      : "검색 조건과 일치하는 입결 자료가 없습니다.";
  }

  async function requestRecords(key) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch("./입결/" + historyGroups[key].file, { signal: controller.signal });
      if (!response.ok) throw new Error("입결 자료 응답 오류");
      const { records } = await response.json();
      if (!Array.isArray(records)) throw new Error("입결 자료 형식 오류");
      cache.set(key, records);
      return records;
    } finally {
      clearTimeout(timer);
      requests.delete(key);
    }
  }

  async function load(nextGroup) {
    const activeRequest = ++loadId;
    group = nextGroup;
    loaded = false;
    if (retry) retry.hidden = true;
    table.setAttribute("aria-busy", "true");
    page = 1;
    data = [];
    pagination.hidden = true;
    table.tHead.replaceChildren();
    tbody.replaceChildren();
    area.replaceChildren();
    type.replaceChildren();
    metric.hidden = group !== "medical";
    for (const button of controls.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.history === group));
    }
    status.textContent = historyGroups[group].title + " 입결을 불러오는 중입니다.";
    try {
      if (!cache.has(nextGroup) && !requests.has(nextGroup)) {
        requests.set(nextGroup, requestRecords(nextGroup));
      }
      const records = cache.get(nextGroup) ?? await requests.get(nextGroup);
      if (activeRequest !== loadId) return;
      data = historyRows(records, nextGroup);
      const areaKeys = [...new Set(data.map(row => historyArea(row.area)))];
      const medicalOrder = ["의대", "치대", "한의대", "약대", "수의대"];
      filters(area, "전체", group === "medical" ? medicalOrder.filter(key => areaKeys.includes(key)) : areaKeys.sort());
      filters(type, "전체", [...new Set(data.map(row => row.type).filter(Boolean))].sort());
      render();
      loaded = true;
    } catch {
      if (activeRequest === loadId) {
        status.textContent = historyGroups[group].title + " 입결을 불러오지 못했습니다. 다시 불러오거나 다른 분류를 선택하세요.";
        if (retry) retry.hidden = false;
      }
    } finally {
      if (activeRequest === loadId) table.removeAttribute("aria-busy");
    }
  }

  controls.addEventListener("click", event => {
    const key = event.target.closest("[data-history]")?.dataset.history;
    if (key && (key !== group || (!loaded && !requests.has(key)))) load(key);
  });
  search.disabled = false;
  retry?.addEventListener("click", () => load(group));
  function refilter() {
    if (!loaded) return;
    page = 1;
    render();
  }
  for (const filter of [area, type, metric]) {
    filter.addEventListener("click", event => {
      const current = event.target.closest("button[data-value]");
      if (!current || !loaded) return;
      for (const button of filter.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", String(button === current));
      }
      refilter();
    });
  }
  search.addEventListener("input", refilter);
  for (const [button, direction] of [[back, -1], [next, 1]]) {
    button.addEventListener("click", () => {
      page += direction;
      render();
      table.parentElement.scrollTo({ top: 0 });
      if (button.disabled) (direction > 0 ? back : next).focus();
    });
  }
  load(group);
}

if (typeof document !== "undefined") {
  setupHistory();
  setupPenComparison();
  setupCourseCheck();
  setupGpa();
}
