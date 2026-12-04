(() => {
  const source = document.querySelectorAll('#change-table tbody tr');
  for (const [track, id] of [['early', 'early'], ['regular', 'regular']]) {
    const root = document.querySelector(`[data-comparison="${id}"]`);
    const body = root.querySelector('tbody');
    const status = root.querySelector('[role="status"]');
    const input = root.querySelector('input');
    for (const original of body.rows.length ? [] : source) {
      const row = document.createElement('tr');
      row.dataset.school = original.dataset.school || '';
      const school = document.createElement('th');
      school.scope = 'row';
      school.textContent = original.querySelector('th').textContent.trim();
      row.append(school);
      for (const [selector, label] of [[`td[data-track="${track}"]`, '전형 변화'], ['td[data-label="지원 조건"]', '지원 전 확인 · 수시와 정시'], ['td[data-label="출처"]', '근거']]) {
        const cell = document.createElement('td');
        cell.dataset.label = label;
        const old = original.querySelector(selector);
        if (old) {
          for (const child of old.childNodes) cell.append(child.cloneNode(true));
          cell.querySelectorAll('[hidden]').forEach(element => element.removeAttribute('hidden'));
          if (label === '지원 전 확인 · 수시와 정시') {
            cell.querySelectorAll('[data-cohort]').forEach(element => {
              element.prepend(document.createTextNode(element.dataset.cohort === 'h' ? '재학생 · ' : '졸업생 · '));
            });
          }
        } else cell.textContent = '원문 확인 필요';
        row.append(cell);
      }
      body.append(row);
    }
    function filter() {
      const term = input.value.trim().replace(/\s+/g, '').toLowerCase();
      let visible = 0;
      for (const row of body.rows) {
        row.hidden = !(`${row.dataset.school} ${row.cells[0].textContent}`.replace(/\s+/g, '').toLowerCase().includes(term));
        if (!row.hidden) visible++;
      }
      status.textContent = visible ? `${visible}개 대학 표시` : '검색한 대학이 없습니다. 대학명을 다시 확인해 주세요.';
    }
    input.addEventListener('input', filter);
    filter();
  }
})();
