
  const defaults={q:'',origin:'any',genre:'',vocal:'any',mood:'',era:'any',keyboard:'any',guitar2:'any',sort:'registered',baseBand:false,saved:false};
  const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const opt=(name,label,values)=>`<label class="field">${label}<select name="${name}">${values.map(([key,text])=>`<option value="${key}">${text}</option>`).join('')}</select></label>`;
  const all=['any','전체'];
  const yes=[all,['yes','있음'],['no','없음']];
  const structure=(feed)=>`<section class="finder">
    <header class="finder-heading"><div><h1>선곡 도우미</h1><p>${feed?`${esc(feed)} 피드에 제안할 곡을 찾아보세요.`:'다음 합주에서 연주할 곡을 찾아보세요.'}</p></div><span class="nav-icon nav-songs" aria-hidden="true"></span></header>
    <form class="finder-form" role="search" aria-label="선곡 검색">
      <div class="finder-search"><label class="field">곡 또는 아티스트<input type="search" name="q" autocomplete="off" maxlength="90" placeholder="곡 제목이나 아티스트를 입력하세요"></label><button class="primary">검색</button></div>
      <details class="finder-more"><summary>필터</summary><div class="finder-filters">${opt('origin','곡 분류',[all,['korean','국내곡'],['foreign','해외곡']])}${opt('genre','장르',[['','전체']])}${opt('vocal','보컬 구성',[all,['male','남성'],['female','여성'],['duet','듀엣']])}</div>
      <div class="finder-filters padded">
        ${opt('mood','분위기',[['','전체']])}${opt('era','발매 시기',[all,['before1980','1989년 이전'],['1990s','1990년대'],['2000s','2000년대'],['2010s','2010년대'],['2020s','2020년대']])}
        ${opt('sort','정렬',[['registered','최근 등록'],['release_desc','최신 발매'],['release_asc','오래된 발매'],['title','곡 제목'],['artist','아티스트']])}
        ${opt('guitar2','기타 2 악보',yes)}${opt('keyboard','건반 악보',yes)}
        <label class="toggle"><input type="checkbox" name="baseBand"> 기타·베이스·드럼 악보</label>
      </div></details>
    </form><div class="filter-selection" aria-live="polite"></div>
    <div class="finder-tools"><p class="finder-status" role="status" aria-live="polite"></p><div class="actions"><button type="button" class="secondary" data-finder="saved" aria-pressed="false">찜한 곡</button><button type="button" class="inline" data-finder="reset">필터 초기화</button></div></div>
    <div class="finder-error"></div><div class="finder-results" aria-label="곡 목록"></div>
    <div class="finder-more-results"><button type="button" class="secondary" data-finder="more" hidden>더 보기</button></div></section>`;
  function queryFor(state,cursor){
    const q=new URLSearchParams();
    for(const [key,value] of Object.entries(state)){
      if(key!=='saved'&&value!==false&&value!==''&&value!=='any')q.set(key,String(value));
    }
    if(cursor) q.set('page',String(cursor));
    return q;
  }
  async function api(url,signal){
    const response=await fetch(url,{signal});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error??'카탈로그 연결에 실패했습니다.');
    return data;
  }
  function track(song,canShare){
    const m=song.metadata??{};
    const tags=[m.year?m.year+'년':'',m.bpm?m.bpm+' BPM':'',...(m.genres??(song.genre?[song.genre]:[])).slice(0,2)].filter(Boolean);
    const parts=(m.parts??[]).map(p=>`<span>${esc(p)}</span>`).join('');
    const notes=[song.difficulty,...(m.moods??[])].filter(Boolean).join(' · ');
    const action=song.starred?'찜 해제':'찜하기';
    return `<article class="finder-track" data-song="${song.id}">
      <span class="finder-cover" aria-hidden="true"><span class="nav-icon nav-songs"></span></span>
      <div><h3>${esc(song.title)}</h3><p>${esc([song.artist,...tags].join(' · '))}</p></div>
      <div class="track-actions">
        <button type="button" class="secondary" data-finder="star" aria-label="${esc(song.title)} ${action}" aria-pressed="${Boolean(song.starred)}">${action}</button>
        <button type="button" class="secondary" data-finder="reviews" aria-expanded="false" aria-controls="reviews-${song.id}">추천평</button>
        ${canShare?'<button type="button" class="primary" data-finder="share">피드에 제안</button>':''}
      </div>
      ${parts||notes||m.summary?`<details><summary>곡 정보</summary>${parts?`<div class="finder-parts" aria-label="악보 파트">${parts}</div>`:''}${notes?`<p>${esc(notes)}</p>`:''}${m.summary?`<p>${esc(m.summary)}</p>`:''}</details>`:''}
      <section id="reviews-${song.id}" class="finder-review" hidden></section>
    </article>`;
  }
  function mountSongFinder(element,services){
    const state={...defaults};
    let abort=null, next=null, version=0, timer, opening=false, nextPromise=null, observer;
    const entries=new Map();
    element.innerHTML=structure(services.feedName);
    const form=element.querySelector('form');
    const list=element.querySelector('.finder-results');
    const status=element.querySelector('.finder-status');
    const error=element.querySelector('.finder-error');
    const more=element.querySelector('[data-finder=more]');
    const load=services.load??((current,cursor,signal)=>api('/api/catalog?'+queryFor(current,cursor),signal));
    function selectedFilters(){
      const box=element.querySelector('.filter-selection');box.replaceChildren();
      for(const key of Object.keys(defaults)){
        if(key==='q'||key==='saved'||state[key]===defaults[key]||state.saved)continue;
        const control=form.elements[key];
        const chip=document.createElement('button');
        chip.type='button';chip.className='secondary';
        const value=control.selectedOptions?.[0]?.textContent??'기본 밴드 악보';
        chip.textContent=value+' ×';chip.setAttribute('aria-label',value+' 필터 해제');
        chip.onclick=()=>{if(control.type==='checkbox')control.checked=false;else control.value=defaults[key];capture();void refresh();};
        box.append(chip);
      }
      form.querySelector('.finder-more').hidden=state.saved;
    }
    function controls(){more.hidden=!next;more.disabled=opening;}
    function preload(){
      if(!next||nextPromise)return;
      nextPromise=Promise.resolve(load({...state},next,abort.signal)).then(data=>({data}),error=>({error}));
    }
    function mountPage(data,append){
      const fresh=[];
      if(!append)entries.clear();
      for(const song of data.items)if(!entries.has(song.id)){entries.set(song.id,song);fresh.push(song);}
      const cards=fresh.map(song=>track(song,Boolean(services.share))).join('');
      if(append)list.insertAdjacentHTML('beforeend',cards);else list.innerHTML=cards;
      next=data.next??null;
      controls();
      preload();
      if(!append&&list.animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        list.animate([{opacity:.65},{opacity:1}],{duration:140,easing:'ease-out'});
      }
      const count=Number.isSafeInteger(data.total)?`${data.total.toLocaleString('ko-KR')}곡`:`${entries.size}곡 표시`;
      const scope=data.partial?'저장된 곡에서 검색 중 · ':'';
      status.textContent=scope+(entries.size?count:'검색 결과 없음');
      error.innerHTML=entries.size?'':`<div class="finder-empty"><p>${state.saved?'찜한 곡이 없습니다.':'조건에 맞는 곡이 없습니다. 검색어를 줄이거나 필터를 바꿔 보세요.'}</p></div>`;
      if(data.partial)error.insertAdjacentHTML('afterbegin','<p class="notice-inline">외부 검색이 지연되어 저장된 곡만 표시합니다. 제목과 아티스트로 검색하세요. <button class="inline" type="button" data-finder="retry">다시 검색</button></p>');
    }
    async function refresh(){
      selectedFilters();
      clearTimeout(timer);
      abort?.abort();
      abort=new AbortController();
      const id=++version;
      next=null;nextPromise=null;opening=false;controls();
      status.textContent='곡을 찾는 중…';
      error.textContent='';
      list.setAttribute('aria-busy','true');
      try {
        const data=await load({...state},null,abort.signal);
        if(element.isConnected&&id===version)mountPage(data,false);
      } catch(e) {
        if(e.name==='AbortError'||id!==version||!element.isConnected)return;
        list.innerHTML='';
        status.textContent='곡을 불러오지 못했습니다.';
        error.innerHTML='<div class="finder-empty"><p>선곡도우미 연결을 확인한 뒤 다시 검색해 주세요.</p><button type="button" class="inline" data-finder="retry">다시 검색</button></div>';
      } finally {if(id===version)list.removeAttribute('aria-busy');}
    }
    async function append(){
      if(opening||!next)return;
      const id=version;
      opening=true;controls();preload();
      const value=await nextPromise;
      if(!element.isConnected||id!==version)return;
      opening=false;nextPromise=null;
      if(value.error){status.textContent='다음 곡을 불러오지 못했습니다. 더 보기를 다시 눌러 주세요.';controls();return;}
      mountPage(value.data,true);
    }
    function capture(){
      const data=new FormData(form);
      for(const key of Object.keys(defaults))if(key!=='saved')state[key]=key==='baseBand'?data.has(key):String(data.get(key)??defaults[key]);
    }
    form.addEventListener('submit',event=>{event.preventDefault();capture();void refresh();});
    form.addEventListener('change',event=>{capture();if(event.target.name!=='q')void refresh();});
    form.elements.q.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>{capture();void refresh();},280);});
    async function openReviews(song,button,box){
      const data=await services.reviews(song);
      const rows=data.map(review=>`<li><strong>${esc(review.name)}</strong> ${esc(review.body)}</li>`).join('');
      box.innerHTML=(rows?`<ul class="replies">${rows}</ul>`:'<p>아직 추천평이 없습니다.</p>')+`<form class="reply"><input name="body" aria-label="추천평" required maxlength="1000" placeholder="합주에 어울리는 이유"><button class="secondary">등록</button></form>`;
      box.hidden=false;button.setAttribute('aria-expanded','true');
      box.querySelector('form').addEventListener('submit',async event=>{
        event.preventDefault();
        try {await services.addReview(song,event.currentTarget.elements.body.value);await openReviews(song,button,box);}
        catch {status.textContent='추천평을 저장하지 못했습니다.';}
      });
    }
    element.addEventListener('click',async event=>{
      const b=event.target.closest('[data-finder]');
      if(!b)return;
      const name=b.dataset.finder;
      if(name==='reset'){
        form.reset();const saved=state.saved;Object.assign(state,defaults,{saved});await refresh();return;
      }
      if(name==='retry'){await refresh();return;}
      if(name==='more'){await append();return;}
      if(name==='saved'){state.saved=!state.saved;b.setAttribute('aria-pressed',String(state.saved));await refresh();return;}
      const song=entries.get(Number(b.closest('[data-song]')?.dataset.song));
      if(!song)return;
      b.disabled=true;
      try{
        if(name==='star'){
          const value=!song.starred;
          await services.toggleStar(song,value);
          song.starred=value;
          b.setAttribute('aria-pressed',String(value));
          b.setAttribute('aria-label',song.title+' '+(value?'찜 해제':'찜하기'));
          b.textContent=value?'찜 해제':'찜하기';
          if(state.saved&&!value)await refresh();
        }else if(name==='reviews'){
          const box=element.querySelector('#reviews-'+song.id);
          if(!box.hidden){box.hidden=true;b.setAttribute('aria-expanded','false');}
          else await openReviews(song,b,box);
        }else if(name==='share'){
          await services.share(song);
        }
      }catch{status.textContent='변경을 저장하지 못했습니다. 다시 시도해 주세요.';}
      finally{b.disabled=false;}
    });
    if('IntersectionObserver' in window){
      observer=new IntersectionObserver(events=>{
        if(events.some(event=>event.isIntersecting)&&!more.hidden)void append();
      },{rootMargin:'0px 0px 350px 0px'});
      observer.observe(more.parentElement);
    }
    const options=services.options??(()=>api('/api/catalog/options'));
    void options().then(data=>{
      if(!element.isConnected)return;
      for(const [name,values] of [['genre',data.genres],['mood',data.moods]]){
        for(const label of Array.isArray(values)?values:[])form.elements[name].add(new Option(label,label));
      }
    }).catch(()=>{});
    void refresh();
    return ()=>{clearTimeout(timer);abort?.abort();observer?.disconnect();version++;};
  }

export {mountSongFinder,queryFor,api};
