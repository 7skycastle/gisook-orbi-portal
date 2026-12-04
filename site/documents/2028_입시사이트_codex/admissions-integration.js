function normalize(value) {
  return value.toLowerCase().normalize("NFKC").replaceAll("대학교", "대")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const admissionViews = new Map();

for (const panel of document.querySelectorAll("[data-admission-filter]")) {
  const search = panel.querySelector('input[type="search"]');
  const select = panel.querySelector("select");
  const status = panel.querySelector('[role="status"]');
  const reset = panel.querySelector("[data-filter-reset]");
  const categoryTerms = new Map(Array.from(select?.options ?? [], option => [option.value, option.dataset.search ?? ""]));
  const rows = [...panel.querySelectorAll("tbody tr")].map(row => ({
    row,
    text: normalize(row.textContent + " " + (categoryTerms.get(row.dataset.category) ?? "")),
  }));

  function update() {
    const terms = search.value.trim().split(/\s+/u).map(normalize).filter(Boolean);
    let count = 0;
    for (const { row, text } of rows) {
      row.hidden = !(terms.every(term => text.includes(term))
        && (!select?.value || row.dataset.category === select.value));
      if (!row.hidden) count += 1;
    }
    status.textContent = count ? `검색 결과 ${count}건` : "조건에 맞는 항목이 없습니다.";
    if (reset) reset.disabled = !search.value && !select?.value;
  }

  function showView(category = "") {
    search.value = "";
    if (select) select.value = category;
    update();
  }

  search.addEventListener("input", update);
  select?.addEventListener("change", update);
  reset?.addEventListener("click", () => {
    showView();
    search.focus({ preventScroll: true });
  });
  admissionViews.set("#" + panel.id, showView);
  update();
}

document.addEventListener("click", event => {
  const link = event.target.closest("a[data-admission-view]");
  if (!link) return;
  admissionViews.get(link.hash)?.(link.dataset.admissionView === "all" ? "" : link.dataset.admissionView);
});

const chart = document.getElementById("grade-scale-visual-panel");
if (chart) {
  const buttons = [...chart.querySelectorAll("button[aria-controls]")];
  for (const button of buttons) {
    button.addEventListener("click", () => {
      for (const item of buttons) {
        const active = item === button;
        item.setAttribute("aria-pressed", String(active));
        document.getElementById(item.getAttribute("aria-controls")).hidden = !active;
      }
    });
  }
}

const diagnosis = document.getElementById("nsu-check-form");
if (diagnosis) {
  const result = document.getElementById("nsu-check-result");
  const prompts = document.getElementById("nsu-check-prompts");

  diagnosis.addEventListener("change", () => {
    if (!result.querySelector("a")) return;
    const message = document.createElement("li");
    message.textContent = "조건이 바뀌었습니다. ‘확인 항목 보기’를 다시 눌러 주세요.";
    result.replaceChildren(message);
  });

  diagnosis.addEventListener("submit", event => {
    event.preventDefault();
    const choices = new FormData(diagnosis);
    const checked = new Set(["status", "school", "track"].map(name => choices.get(name)));
    const items = [...prompts.content.children].filter(item => checked.has(item.dataset.choice));
    result.replaceChildren(...items.map(item => {
      const copy = item.cloneNode(true);
      copy.removeAttribute("data-choice");
      return copy;
    }));
  });
}
