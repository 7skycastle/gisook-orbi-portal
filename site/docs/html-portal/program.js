(() => {
  const el = id => document.getElementById(id);
  const results=el('results'), status=el('status'), repo=el('repo'), search=el('search');
  const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const collator = new Intl.Collator('ko',{numeric:true});
  const hiddenKey='program-portal-hidden-v1', bookmarkKey='program-portal-bookmarks-v1';
  const read = key => { try { const x=JSON.parse(localStorage.getItem(key)||'[]'); return new Set(Array.isArray(x)?x:[]); } catch { return new Set(); } };
  const save = (key,value) => { try { localStorage.setItem(key,JSON.stringify([...value])); } catch { toast('브라우저 저장 공간을 사용할 수 없어 현재 화면에서만 유지됩니다.'); } };
  const hidden=read(hiddenKey), bookmarks=read(bookmarkKey), checked=new Set();
  let data=[], category='', showingHidden=false, onlyBookmarks=false, view='card', showAllCategories=false, lastRemoved=[], timer;
  const key = item => `${item.repo}/${item.path}`;
  const url = item => new URL(item.url,location.href).href;
  function toast(text,undo=false) { const box=el('program-toast'); box.querySelector('span').textContent=text; el('undo').hidden=!undo;box.hidden=false;clearTimeout(timer);timer=setTimeout(()=>box.hidden=true,undo?6500:2600); }
  function latestItems() {
    const groups=new Map();
    data.forEach(item=>{ const m=item.path.match(/^(.*?)(?:[_ .-]v)(\d+)(\.html?)$/i); if(!m) return; const group=item.repo+'/'+m[1].toLowerCase()+m[3].toLowerCase();const v=Number(m[2]);if(!groups.has(group)||groups.get(group).version<v)groups.set(group,{version:v,item}); });
    data.forEach(item=>{const m=item.path.match(/^(.*?)(?:[_ .-]v)(\d+)(\.html?)$/i); item.latest=m ? groups.get(item.repo+'/'+m[1].toLowerCase()+m[3].toLowerCase()).item : item;});
  }
  function chips() {
    const counts=new Map(); data.filter(x=>!hidden.has(key(x))&&(!repo.value||x.repo===repo.value)).forEach(x=>counts.set(x.category,(counts.get(x.category)||0)+1));
    const categories=[...counts.keys()].sort(collator.compare); const shown=showAllCategories?categories:categories.slice(0,10);
    let html=`<button type="button" data-category="" class="${!category&&!showingHidden?'active':''}" aria-pressed="${!category&&!showingHidden}">전체 ${[...counts.values()].reduce((a,b)=>a+b,0)}</button>`;
    for(const cat of shown) html+=`<button type="button" data-category="${escape(cat)}" class="${category===cat&&!showingHidden?'active':''}" aria-pressed="${category===cat&&!showingHidden}">${escape(cat)} ${counts.get(cat)}</button>`;
    if(categories.length>10) html+=`<button type="button" id="categories-more">${showAllCategories?'접기':'카테고리 더 보기 ('+(categories.length-10)+')'}</button>`;
    el('category-chips').innerHTML=html;
  }
  function filtered() {
    const q=search.value.trim().toLowerCase(); const list=data.filter(x=>hidden.has(key(x))===showingHidden&&(!repo.value||x.repo===repo.value)&&(!category||x.category===category)&&(!onlyBookmarks||bookmarks.has(key(x)))&&(!q||[x.number,x.title,x.category,x.repo,x.path].join(' ').toLowerCase().includes(q)));
    const sort=el('sort').value;
    if(sort==='recent')list.sort((a,b)=>(b.updated||0)-(a.updated||0));
    else if(sort==='title')list.sort((a,b)=>collator.compare(a.title,b.title));
    else if(sort==='size')list.sort((a,b)=>b.size-a.size);
    else list.sort((a,b)=>collator.compare(a.category,b.category)||collator.compare(a.path,b.path)||collator.compare(a.repo,b.repo));
    return list;
  }
  function actions(x) { const i=x.number,marked=bookmarks.has(key(x)); return `<button type="button" class="icon-button" data-bookmark="${i}" aria-label="${escape(x.title)} 즐겨찾기" aria-pressed="${marked}" title="즐겨찾기">${marked?'★':'☆'}</button><button type="button" class="icon-button danger" data-remove="${i}" aria-label="${escape(x.title)} ${showingHidden?'복원':'삭제'}" title="${showingHidden?'복원':'삭제'}">${showingHidden?'↶':'▤'}</button>`; }
  function checkbox(x) { return `<input type="checkbox" data-check="${x.number}" aria-label="${escape(x.title)} 선택" ${checked.has(key(x))?'checked':''}>`; }
  function links(x) { const target=x.latest;const note=target!==x?' title="같은 이름의 더 높은 버전을 엽니다"':'';return `<button type="button" class="outline-button" data-copy="${x.number}">▢ URL 복사</button><a class="open-button" href="${escape(target.url)}" target="_blank" rel="noopener noreferrer"${note}>최신본 열기 ↗</a>`; }
  function card(x) { return `<article class="program-card"><div class="card-top"><label>${checkbox(x)} <strong>#${String(x.number).padStart(2,'0')} · ${escape(x.category)}</strong></label><div>${actions(x)}</div></div><h2>${escape(x.title)}</h2><div class="meta">${escape(x.repo)} <span>· ${Math.max(1,Math.round(x.size/1024)).toLocaleString('ko-KR')} KB${x.updated?' · '+new Date(x.updated*1000).toLocaleDateString('ko-KR'):''}</span></div><div class="path" title="${escape(x.path)}">${escape(x.path)}</div><div class="card-actions">${links(x)}</div></article>`; }
  function row(x) { return `<tr><td><label>${checkbox(x)} #${String(x.number).padStart(2,'0')}</label></td><td>${escape(x.category)}</td><td><strong>${escape(x.title)}</strong><div class="path">${escape(x.path)}</div></td><td>${escape(x.repo)}<div>${Math.max(1,Math.round(x.size/1024))} KB</div></td><td><div class="table-actions">${actions(x)}${links(x)}</div></td></tr>`; }
  function bookmarkDialog(){ const items=data.filter(x=>bookmarks.has(key(x))&&!hidden.has(key(x))); el('bookmark-list').innerHTML=items.length?items.map(x=>`<div class="bookmark-entry"><strong>${escape(x.title)}</strong><div><a class="open-button" href="${escape(x.latest.url)}" target="_blank" rel="noopener noreferrer">열기 ↗</a> <button type="button" class="outline-button" data-bookmark="${x.number}">즐겨찾기 해제</button></div></div>`).join(''):'<p class="program-empty">저장한 자료가 없습니다.</p>'; }
  function render() {
    const list=filtered(); const active=data.filter(x=>!hidden.has(key(x))).length; const selected=list.filter(x=>checked.has(key(x))).length;
    el('total').textContent=active.toLocaleString('ko-KR'); status.textContent=`표시 중 ${list.length}종 / 전체 ${showingHidden?hidden.size:active}종`;
    results.hidden=view!=='card';el('table-container').hidden=view!=='list';results.innerHTML=view==='card'?(list.length?list.map(card).join(''):`<p class="program-empty">${showingHidden?'삭제한 자료가 없습니다.':'조건에 맞는 자료가 없습니다. 검색어나 필터를 바꿔 보세요.'}</p>`):'';
    el('table-body').innerHTML=view==='list'?(list.length?list.map(row).join(''):`<tr><td colspan="5" class="program-empty">조건에 맞는 자료가 없습니다.</td></tr>`):'';
    const all=el('select-visible');all.checked=list.length>0&&selected===list.length;all.indeterminate=selected>0&&selected<list.length;all.disabled=!list.length;
    el('selection-count').textContent=`${selected}종 선택`;el('remove-selection').disabled=!selected;el('remove-selection').textContent=showingHidden?'선택 복원':'선택 삭제';el('browse-hidden').textContent=showingHidden?'전체 목록으로':`삭제한 자료 (${hidden.size})`;el('browse-hidden').setAttribute('aria-pressed',String(showingHidden));
    el('only-bookmarks').setAttribute('aria-pressed',String(onlyBookmarks)); el('card-view').setAttribute('aria-pressed',String(view==='card'));el('list-view').setAttribute('aria-pressed',String(view==='list'));
    chips(); bookmarkDialog();
  }
  function remove(items,restore) {const keys=items.map(key);keys.forEach(k=>{if(restore)hidden.delete(k);else hidden.add(k);checked.delete(k)});lastRemoved=restore?[]:keys;save(hiddenKey,hidden);render();toast(`${keys.length}종을 ${restore?'복원':'목록에서 삭제'}했습니다.`,!restore);}
  document.addEventListener('click',event=>{const b=event.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-category')){category=b.dataset.category;showingHidden=false;checked.clear();render();}
    if(b.id==='categories-more'){showAllCategories=!showAllCategories;chips();}
    if(b.dataset.bookmark){const x=data[Number(b.dataset.bookmark)-1],k=key(x);if(bookmarks.has(k))bookmarks.delete(k);else bookmarks.add(k);save(bookmarkKey,bookmarks);render();}
    if(b.dataset.remove)remove([data[Number(b.dataset.remove)-1]],showingHidden);
    if(b.dataset.copy){const x=data[Number(b.dataset.copy)-1];navigator.clipboard.writeText(url(x.latest)).then(()=>toast('URL을 복사했습니다.')).catch(()=>window.prompt('URL 복사',url(x.latest)));}
    if(b.id==='remove-selection')remove(filtered().filter(x=>checked.has(key(x))),showingHidden);
    if(b.id==='undo'){const items=data.filter(x=>lastRemoved.includes(key(x)));remove(items,true);}
    if(b.id==='browse-hidden'){showingHidden=!showingHidden;category='';onlyBookmarks=false;checked.clear();render();}
    if(b.id==='only-bookmarks'){onlyBookmarks=!onlyBookmarks;checked.clear();render();}
    if(b.id==='card-view'||b.id==='list-view'){view=b.id==='card-view'?'card':'list';render();}
    if(b.id==='bookmarks-open')el('bookmark-dialog').showModal();
    if(b.id==='bookmarks-close')el('bookmark-dialog').close();
    if(b.id==='bookmarks-clear'){bookmarks.clear();save(bookmarkKey,bookmarks);render();toast('보관함을 비웠습니다.');}
  });
  document.addEventListener('change',event=>{const x=event.target;if(x.dataset.check){const k=key(data[Number(x.dataset.check)-1]);if(x.checked)checked.add(k);else checked.delete(k);render();}if(x.id==='select-visible'){filtered().forEach(i=>x.checked?checked.add(key(i)):checked.delete(key(i)));render();}});
  search.addEventListener('input',render);el('sort').addEventListener('change',render);repo.addEventListener('change',()=>{category='';showAllCategories=false;checked.clear();render();});
  async function load(){try{status.textContent='자료를 불러오고 있습니다.';const res=await fetch('./program-catalog.json');if(!res.ok)throw Error();data=(await res.json()).map((x,i)=>({...x,number:i+1}));latestItems();const valid=new Set(data.map(key));for(const k of hidden)if(!valid.has(k))hidden.delete(k);for(const k of bookmarks)if(!valid.has(k))bookmarks.delete(k);[...new Set(data.map(x=>x.repo))].forEach(x=>repo.add(new Option(x,x)));render();}catch{status.textContent='자료를 불러오지 못했습니다.';results.innerHTML='<div class="program-empty">목록을 불러오지 못했습니다. <button type="button" id="retry">다시 시도</button></div>';el('retry').addEventListener('click',load);}}
  load();
})();
