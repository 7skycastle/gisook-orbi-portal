(() => {
  const el = id => document.getElementById(id);
  const results = el('results'), status = el('status'), repo = el('repo'), category = el('category'), search = el('search'), more = el('more');
  let data = [], shown = 24;
  const option = (select, value) => { const o = document.createElement('option'); o.value = o.textContent = value; select.append(o); };
  function categories() {
    const current = category.value;
    category.replaceChildren(new Option('전체 주제', ''));
    [...new Set(data.filter(x => !repo.value || x.repo === repo.value).map(x => x.category))].sort((a,b) => a.localeCompare(b,'ko')).forEach(x => option(category,x));
    if ([...category.options].some(x => x.value === current)) category.value = current;
  }
  function render() {
    const q = search.value.trim().toLowerCase();
    const filtered = data.filter(x => (!repo.value || x.repo === repo.value) && (!category.value || x.category === category.value) && (!q || [x.title,x.category,x.repo,x.path].join(' ').toLowerCase().includes(q)));
    status.textContent = `검색 결과 ${filtered.length}개`;
    results.replaceChildren();
    if (!filtered.length) { const p=document.createElement('p'); p.className='program-empty'; p.textContent='조건에 맞는 자료가 없습니다. 검색어나 필터를 바꿔 보세요.'; results.append(p); }
    filtered.slice(0,shown).forEach(item => {
      const card=document.createElement('article'); card.className='program-card';
      const meta=document.createElement('div'); meta.className='meta'; meta.textContent=item.repo+' · '+item.category;
      const title=document.createElement('h2'); title.textContent=item.title;
      const path=document.createElement('div'); path.className='path'; path.textContent=item.path;
      const link=document.createElement('a'); link.href=item.url; link.target='_blank'; link.rel='noopener'; link.textContent='자료 열기 ↗';
      card.append(meta,title,path,link); results.append(card);
    });
    more.hidden=shown>=filtered.length; more.textContent=`더 보기 (${Math.min(shown,filtered.length)} / ${filtered.length})`;
  }
  search.addEventListener('input',()=>{shown=24;render()});
  repo.addEventListener('change',()=>{shown=24;categories();render()});
  category.addEventListener('change',()=>{shown=24;render()});
  more.addEventListener('click',()=>{shown+=24;render()});
  async function load() { try { status.textContent='자료를 불러오고 있습니다.'; const res=await fetch('./program-catalog.json'); if(!res.ok) throw Error(); data=await res.json(); el('total').textContent=data.length.toLocaleString('ko-KR'); [...new Set(data.map(x=>x.repo))].forEach(x=>option(repo,x)); categories(); render(); } catch { status.textContent='자료를 불러오지 못했습니다.'; results.replaceChildren(); const box=document.createElement('div');box.className='program-empty';box.textContent='목록을 불러오지 못했습니다. ';const retry=document.createElement('button');retry.textContent='다시 시도';retry.addEventListener('click',load);box.append(retry);results.append(box); } }
  load();
})();
