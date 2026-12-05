'use strict';

const byId = id => document.getElementById(id);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const icons = () => window.lucide?.createIcons();
const formatNumber = new Intl.NumberFormat('ko-KR');
const storageKey = 'kstudy_github_bookmarks_v8';
const all = '전체';
let { months, categories } = JSON.parse(byId('seed-data').textContent);
let month;
let week;
let category = all;
let subcategory = all;
let view = 'card';
let bookmarkOnly = false;
let bookmarks = new Set();
let toastTimeout;
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
  if (Array.isArray(saved)) bookmarks = new Set(saved.filter(value => typeof value === 'string'));
} catch { /* storage may be unavailable */ }

const monthNumber = () => Number(month.month.slice(5));
const weekLabel = number => monthNumber() + '월 ' + number + '주';
const monthKeys = () => Object.keys(months).sort().reverse();
const option = (value, label) => '<option value="' + escapeHtml(value) + '">' + escapeHtml(label) + '</option>';
const icon = (name, classes) => '<i data-lucide="' + name + '" class="' + classes + '" aria-hidden="true"></i>';
const setOptions = (id, options, value) => {
  const select = byId(id);
  select.innerHTML = options.map(([key, label]) => option(key, label)).join('');
  select.value = value;
};

function toast(message) {
  byId('toast-message').textContent = message;
  byId('toast').classList.replace('hide', 'show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => byId('toast').classList.replace('show', 'hide'), 2400);
}

function updateBookmarkCount() {
  byId('bookmark-count').textContent = formatNumber.format(bookmarks.size);
  const button = byId('bookmark-toggle-btn');
  button.setAttribute('aria-pressed', bookmarkOnly);
  ['bg-amber-50', 'border-amber-400', 'text-amber-800'].forEach(name => button.classList.toggle(name, bookmarkOnly));
}

function toggleBookmarkFilter() {
  bookmarkOnly = !bookmarkOnly;
  updateBookmarkCount();
  applyFilters();
}

function setPeriod(key, requestedWeek) {
  month = months[key];
  category = all;
  subcategory = all;
  const years = [...new Set(monthKeys().map(value => value.slice(0, 4)))];
  const year = key.slice(0, 4);
  const weeks = [...new Set([...month.weeks.map(w => w.week), ...month.projects.map(p => p.week)])].sort((a, b) => a - b);
  const defaultWeek = key === monthKeys()[0] ? String(weeks.at(-1) ?? all) : all;
  week = requestedWeek === all || weeks.includes(Number(requestedWeek)) ? requestedWeek : defaultWeek;
  setOptions('select-year', years.map(y => [y, y + '년']), year);
  setOptions('select-month', monthKeys().filter(m => m.startsWith(year)).map(m => [m, Number(m.slice(5)) + '월']), key);
  setOptions('select-week', [[all, '전체 주차'], ...weeks.map(w => [w, w + '주'])], week);
  byId('week-heading').textContent = monthNumber() + '월 주차별 AI 기술 동향';
  byId('category-heading').textContent = monthNumber() + '월 분야별 프로젝트 비중';
  byId('month-count').textContent = '프로젝트 ' + formatNumber.format(month.projects.length) + '개';
  byId('source-note').textContent = [month.sourceNote, '자료 갱신 ' + month.updatedAt, '누적 스타 기준 ' + month.starDate].filter(Boolean).join(' · ');
  renderWeeks();
  renderCategories();
  updateWeek();
}

function onDateFilterChange() {
  const year = byId('select-year').value;
  const selected = byId('select-month').value;
  setPeriod(selected.startsWith(year) ? selected : monthKeys().find(key => key.startsWith(year)));
}

function onWeekDropdownChange() {
  week = byId('select-week').value;
  updateWeek();
}

const weekColors = [
  'bg-blue-50 text-blue-700 border-blue-200', 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'bg-amber-50 text-amber-700 border-amber-200', 'bg-purple-50 text-purple-700 border-purple-200'
];

function renderWeeks() {
  byId('weekly-cards').innerHTML = month.weeks.map((entry, i) => {
    const count = month.projects.filter(project => project.week === entry.week).length;
    const points = entry.lines.map((line, n) =>
      '<li class="flex items-start gap-1.5"><span class="numeric font-extrabold text-blue-600 shrink-0">' + (n + 1) +
      '.</span><span class="leading-snug">' + escapeHtml(line) + '</span></li>').join('');
    return '<button type="button" class="weekly-card min-w-0 text-left bg-white rounded-2xl p-4 border border-slate-200 hover:border-blue-400 hover:shadow-md smooth-transition flex flex-col group" data-week="' + entry.week + '">' +
      '<div class="flex items-center justify-between gap-2 mb-2 w-full"><span class="numeric text-xs font-black px-2 py-0.5 rounded-lg border ' + weekColors[i % weekColors.length] +
      '">' + weekLabel(entry.week) + '</span><span class="numeric text-xs font-semibold text-slate-500">' + count + '개 프로젝트</span></div>' +
      '<h3 class="text-xs font-extrabold text-slate-900 mb-2.5 group-hover:text-blue-600">' + escapeHtml(entry.title) +
      '</h3><ol class="space-y-2 text-xs text-slate-700">' + points + '</ol></button>';
  }).join('');
}

function updateWeek() {
  byId('select-week').value = week;
  byId('current-week-label').textContent = week === all ? '전체 주차' : weekLabel(week);
  document.querySelectorAll('[data-week]').forEach(card => {
    const selected = card.dataset.week === week;
    card.setAttribute('aria-pressed', selected);
    ['ring-2', 'ring-blue-500', 'border-blue-500'].forEach(name => card.classList.toggle(name, selected));
  });
  if (location.protocol !== 'file:') {
    const url = new URL(location.href);
    url.searchParams.set('month', month.month);
    url.searchParams.set('week', week === all ? 'all' : week);
    history.replaceState(null, '', url);
  }
  applyFilters();
}

function renderCategories() {
  const counts = categories.map(item => ({
    ...item, count: month.projects.filter(project => project.parent_cat === item.name).length
  }));
  const total = month.projects.length;
  byId('category-bar').innerHTML = counts.filter(item => item.count).map(item => {
    const percentage = 100 * item.count / total;
    const label = item.name + ' ' + item.count + '개 (' + percentage.toFixed(1) + '%)';
    return '<button type="button" data-category="' + escapeHtml(item.name) + '" aria-label="' + escapeHtml(label) + '" title="' + escapeHtml(label) + '" style="width:' +
      percentage + '%;background-color:' + item.color + '" class="h-full hover:brightness-110"></button>';
  }).join('');
  byId('category-legend').innerHTML = counts.map(item =>
    '<button type="button" data-category="' + escapeHtml(item.name) + '" class="min-w-0 text-left flex items-center gap-2 p-1 rounded-lg hover:bg-slate-50">' +
    '<span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color:' + item.color + '"></span><span class="min-w-0">' + escapeHtml(item.name) +
    '</span><b class="numeric ml-auto shrink-0">' + item.count + '</b></button>').join('');
  byId('parent-cat-buttons').innerHTML = [{ name: all, count: total }, ...counts].map(item =>
    '<button type="button" data-category="' + escapeHtml(item.name) + '">' +
    (item.color ? '<span class="w-2 h-2 rounded-full shrink-0" style="background-color:' + item.color + '"></span>' : '') +
    '<span>' + escapeHtml(item.name === all ? '전체 분야' : item.name) + ' <span class="numeric">(' + item.count + ')</span></span>' +
    (item.color ? icon('chevron-down', 'w-3 h-3') : '') + '</button>').join('');
  renderSubcategories();
}

function renderSubcategories() {
  byId('parent-cat-buttons').querySelectorAll('button').forEach(button => {
    const selected = button.dataset.category === category;
    button.className = 'px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 ' +
      (selected ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100');
    button.setAttribute('aria-pressed', selected);
    if (button.dataset.category !== all) button.setAttribute('aria-expanded', selected);
    button.querySelector('svg,i')?.classList.toggle('rotate-180', selected);
  });
  const names = [...new Set(month.projects.filter(item => item.parent_cat === category).map(item => item.sub_cat))].sort((a, b) => a.localeCompare(b, 'ko'));
  const expanded = category !== all && names.length > 0;
  const accordion = byId('subcat-accordion');
  accordion.classList.toggle('collapsed', !expanded);
  accordion.classList.toggle('expanded', expanded);
  accordion.inert = !expanded;
  byId('accordion-title').textContent = category + ' 소분류';
  byId('subcat-container').innerHTML = expanded ? [all, ...names].map(name => {
    const selected = name === subcategory;
    return '<button type="button" data-subcategory="' + escapeHtml(name) + '" aria-pressed="' + selected + '" class="px-2.5 py-1 rounded-md text-xs font-semibold border ' +
      (selected ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400') + '">' +
      escapeHtml(name === all ? '소분류 전체' : name) + '</button>';
  }).join('') : '';
}

function resetCategoryFilter() {
  category = subcategory = all;
  renderSubcategories();
  applyFilters();
}

function resetAllFilters() {
  byId('search-input').value = '';
  bookmarkOnly = false;
  category = subcategory = week = all;
  updateBookmarkCount();
  renderSubcategories();
  updateWeek();
}

function setViewMode(mode) {
  view = mode;
  byId('projects-container').className = mode === 'card' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5' : 'flex flex-col gap-3';
  ['card', 'list'].forEach(name => {
    const button = byId('view-' + name + '-btn');
    button.className = mode === name ? 'p-1.5 bg-blue-50 text-blue-600' : 'p-1.5 text-slate-400 hover:text-slate-600';
    button.setAttribute('aria-pressed', mode === name);
  });
  applyFilters();
}

function projectHtml(item) {
  const h = escapeHtml;
  const saved = bookmarks.has(item.repo_url);
  const shorts = item.video_type === '쇼츠';
  const channel = '<a href="' + h(item.channel_url) + '" target="_blank" rel="noopener noreferrer" class="min-w-0 wrap-anywhere px-2 py-0.5 rounded text-xs font-semibold bg-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-700 flex gap-1 items-center border border-slate-200">' +
    icon('tv', 'w-3 h-3 shrink-0 text-slate-400') + h(item.channel) + '</a>';
  const videoBadge = '<span class="px-1.5 py-0.5 rounded text-xs font-semibold border ' +
    (shorts ? 'bg-rose-50 text-rose-600 border-rose-200">⚡ 쇼츠' : 'bg-indigo-50 text-indigo-600 border-indigo-200">🎬 동영상') + '</span>';
  const weekBadge = '<span class="numeric px-2 py-0.5 rounded text-xs bg-slate-100 text-slate-600 border border-slate-200">' + weekLabel(item.week) + '</span>';
  const tag = '<span class="min-w-0 truncate text-xs font-medium px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-200" title="' + h(item.sub_cat) + '">' + h(item.sub_cat) + '</span>';
  const stars = '<span class="numeric text-xs font-bold text-amber-700 whitespace-nowrap flex items-center gap-1 shrink-0" title="' + (item.stars_num == null ? '확인된 스타 수 없음' : formatNumber.format(item.stars_num) + ' 스타 · ' + (item.starDate ?? month.starDate)) + '">' +
    icon('star', 'w-3.5 h-3.5 fill-amber-400 text-amber-500') + (item.stars_num == null ? '미확인' : formatNumber.format(item.stars_num)) + '</span>';
  const title = '<h3 class="wrap-anywhere text-sm font-extrabold text-slate-900 group-hover:text-blue-600">' + h(item.title) +
    (item.title_en && item.title_en !== item.title ? ' <span class="text-xs font-normal text-slate-500">' + h(item.title_en) + '</span>' : '') + '</h3>';
  const bookmark = '<button type="button" data-bookmark="' + h(item.repo_url) + '" aria-pressed="' + saved + '" aria-label="' + (saved ? '보관함에서 제거' : '보관함에 저장') +
    '" class="shrink-0 text-slate-400 hover:text-amber-500 p-1">' + icon('bookmark', 'w-4 h-4 ' + (saved ? 'fill-amber-400 text-amber-500' : '')) + '</button>';
  const video = '<a href="' + h(item.video_timestamp_url) + '" target="_blank" rel="noopener noreferrer" class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200">' +
    icon('play-circle', 'w-3 h-3 shrink-0') + (view === 'card' ? '영상으로 이동' : '영상') + '</a>';
  const github = item.repoVerified === false ? '<span class="text-xs text-slate-500">GitHub 미확인</span>' : '<a href="' + h(item.repo_url) + '" data-copy target="_blank" rel="noopener noreferrer" class="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200">' +
    icon('external-link', 'w-3 h-3 shrink-0') + (view === 'card' ? 'GitHub 이동 &amp; 복사' : 'GitHub') + '</a>';
  const box = 'min-w-0 bg-white rounded-2xl p-4 border border-slate-200 hover:border-blue-400 hover:shadow-md smooth-transition group';
  const top = '<div class="flex items-center flex-wrap gap-1.5">' + channel + weekBadge + videoBadge;
  if (view === 'list') return '<article class="' + box + ' flex flex-wrap md:flex-nowrap items-center gap-3 justify-between">' +
    '<div class="min-w-0 space-y-1">' + top + tag + stars + '</div>' + title + '<p class="text-xs text-slate-600 line-clamp-1">' + h(item.description) +
    '</p></div><div class="flex items-center gap-1.5 shrink-0">' + bookmark + video + github + '</div></article>';
  const bullets = item.ai_analysis.map(line => '<li class="flex items-start gap-1.5"><span class="text-blue-500 font-bold" aria-hidden="true">•</span><span class="leading-snug">' + h(line) + '</span></li>').join('');
  return '<article class="' + box + ' flex flex-col justify-between"><div><div class="flex items-start justify-between gap-2 mb-2.5">' + top + '</div>' + bookmark + '</div>' +
    '<div class="mb-2.5">' + title + '</div><div class="flex items-center justify-between gap-2 mb-2.5 bg-slate-50 p-2 rounded-xl border border-slate-100">' + tag + stars + '</div>' +
    '<div class="bg-slate-50/70 p-2.5 rounded-xl border border-slate-100 mb-2.5"><div class="text-xs font-bold text-slate-500 mb-1 flex items-center gap-1">' +
    icon('info', 'w-3 h-3') + '영상에서 소개한 내용</div><p class="text-xs text-slate-700 leading-relaxed">' + h(item.description) + '</p></div>' +
    '<div class="bg-blue-50/40 p-2.5 rounded-xl border border-blue-100/70 mb-3"><div class="text-xs font-extrabold text-blue-700 mb-1.5 flex items-center gap-1">' +
    icon('cpu', 'w-3 h-3') + 'GitHub 분석 및 활용 가이드</div><ul class="space-y-1 text-xs text-slate-700">' + bullets +
    '</ul></div></div><div class="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">' + video + github + '</div></article>';
}

function applyFilters() {
  const keyword = byId('search-input').value.trim().toLowerCase();
  const sort = byId('sort-select').value;
  const projects = month.projects.filter(item =>
    (!bookmarkOnly || bookmarks.has(item.repo_url)) &&
    (category === all || category === item.parent_cat) && (subcategory === all || subcategory === item.sub_cat) &&
    (week === all || Number(week) === item.week) &&
    (!keyword || [item.title, item.title_en, item.repo, item.channel, item.description, item.sub_cat, ...item.ai_analysis].some(value => value.toLowerCase().includes(keyword))));
  const starOrder = (a, b) => (b.stars_num ?? -1) - (a.stars_num ?? -1) || a.title.localeCompare(b.title, 'ko');
  projects.sort(sort === 'title_asc' ? (a, b) => a.title.localeCompare(b.title, 'ko') :
    sort === 'video_type' ? (a, b) => Number(b.video_type === '쇼츠') - Number(a.video_type === '쇼츠') || starOrder(a, b) : starOrder);
  byId('filtered-count').textContent = formatNumber.format(projects.length);
  byId('projects-container').innerHTML = projects.map(projectHtml).join('');
  byId('no-results').classList.toggle('hidden', projects.length > 0);
  icons();
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button?.dataset.week) {
    week = week === button.dataset.week ? all : button.dataset.week;
    updateWeek();
  }
  if (button?.dataset.category) {
    category = category === button.dataset.category ? all : button.dataset.category;
    subcategory = all;
    renderSubcategories();
    applyFilters();
  }
  if (button?.dataset.subcategory) {
    subcategory = button.dataset.subcategory;
    renderSubcategories();
    applyFilters();
  }
  if (button?.dataset.bookmark) {
    const repo = button.dataset.bookmark;
    if (bookmarks.delete(repo)) toast('보관함에서 뺐습니다.');
    else { bookmarks.add(repo); toast('보관함에 담았습니다.'); }
    try { localStorage.setItem(storageKey, JSON.stringify([...bookmarks])); } catch { /* session remains usable */ }
    updateBookmarkCount();
    applyFilters();
    [...document.querySelectorAll('[data-bookmark]')].find(item => item.dataset.bookmark === repo)?.focus({ preventScroll: true });
  }
  const copy = event.target.closest('a[data-copy]');
  if (copy && navigator.clipboard) navigator.clipboard.writeText(copy.href).then(() => toast('저장소 주소를 복사했습니다.')).catch(() => {});
});

const query = new URLSearchParams(location.search);
const selectedMonth = query.get('month');
const selectedWeek = query.get('week') === 'all' ? all : query.get('week');

function renderCollectionDate() {
  const latest = Object.values(months)
    .map(period => period.updatedAt)
    .filter(date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort()
    .at(-1);
  if (!latest) return;
  const date = byId('last-collection-date');
  date.dateTime = latest;
  date.textContent = latest.replaceAll('-', '.');
  byId('last-collection').hidden = false;
}

function start() {
  renderCollectionDate();
  updateBookmarkCount();
  setPeriod(months[selectedMonth] ? selectedMonth : monthKeys()[0], selectedWeek);
  setViewMode('card');
}

if (location.protocol === 'file:') start();
else fetch('./api/archive', { cache: 'no-store' })
  .then(response => response.ok ? response.json() : Promise.reject())
  .then(archive => { if (archive.months) months = archive.months; })
  .catch(() => {})
  .finally(start);
