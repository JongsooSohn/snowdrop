
  const defaults={q:'',origin:'any',genre:[],vocal:'any',era:'any',keyboard:'any',guitar2:'any',sort:'registered',baseBand:true,saved:false};
  const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  // Options and query values follow JongsooSohn/band-song-helper's web form.
  const option=(value,label)=>`<button type="button" data-value="${esc(value)}" aria-pressed="false">${esc(label)}</button>`;
  const group=(key,label,values)=>`<fieldset class="${key==='guitar2'||key==='keyboard'?'':'wide-filter'}"><legend>${label}</legend><div class="option-row" data-filter="${key}">${values.map(([key,text])=>option(key,text)).join('')}</div></fieldset>`;
  const structure=(feed)=>`<section class="finder">
    <header class="finder-heading"><div><h1>선곡 도우미</h1><p>${feed?`${esc(feed)}에 제안할 곡을 찾아보세요.`:'다음 합주에서 연주할 곡을 찾아보세요.'}</p></div><span class="nav-icon nav-songs" aria-hidden="true"></span></header>
    <form class="finder-form" role="search" aria-label="선곡 검색">
      <div class="finder-head"><h2>선곡 조건</h2><button type="button" class="inline" data-finder="reset" aria-label="필터 초기화">초기화</button></div>
      <div class="finder-search"><input type="search" name="q" aria-label="곡 또는 아티스트" autocomplete="off" maxlength="90" placeholder="곡명 또는 아티스트명으로 검색"><button class="secondary" type="submit">검색</button></div>
      <div class="finder-filters">
        <label class="band-rule wide-filter"><span>기본 밴드 편성<small id="base-band-note"></small></span><input type="checkbox" name="baseBand" aria-label="기본 밴드 편성" aria-describedby="base-band-note" checked></label>
        ${group('vocal','보컬',[['any','무관'],['male','남보컬'],['female','여보컬'],['duet','듀엣'],['unknown','미상']])}
        <fieldset class="wide-filter"><legend>장르 <small>여러 개 선택 가능</small></legend><div class="option-row" data-filter="genre" id="genre-options"></div><button class="inline" type="button" data-finder="expand" aria-controls="genre-options" aria-expanded="false" hidden>더보기</button></fieldset>
        ${group('guitar2','기타 2',[['any','무관'],['yes','필요'],['no','없는 곡']])}
        ${group('keyboard','건반',[['any','무관'],['yes','필요'],['no','없는 곡']])}
        ${group('origin','국내외',[['any','무관'],['korean','한국곡'],['foreign','외국곡'],['unknown','미상']])}
        ${group('era','시대',[['any','무관'],['before1980','~1980'],['1990s','1990s'],['2000s','2000s'],['2010s','2010s'],['2020s','2020s'],['unknown','연대미상']])}
        <button class="primary wide-filter" type="submit">이 조건으로 추천 받기 <span aria-hidden="true">→</span></button>
      </div>
    </form>
    <div class="finder-tools"><p class="finder-status" role="status" aria-live="polite"></p>
      <label class="finder-sort">정렬 <select name="sort"><option value="registered">최근 추가순 (기본)</option><option value="release_desc">최신발매순</option><option value="release_asc">오래된순</option><option value="title">곡명 가나다순</option><option value="artist">아티스트명 가나다순</option></select></label>
      <div class="actions"><button type="button" class="secondary" data-finder="saved" aria-pressed="false">찜한 곡</button></div>
    </div>
    <div class="finder-error"></div><div class="finder-results" aria-label="곡 목록"></div>
    <div class="finder-more-results"><button type="button" class="secondary" data-finder="more" hidden>더 보기</button></div></section>`;
  function queryFor(state,cursor){
    const q=new URLSearchParams();
    for(const [key,value] of Object.entries(state)){
      if(key==='saved'||value===''||value==='any')continue;
      if(Array.isArray(value))for(const item of value)q.append(key,item);
      else q.set(key,String(value));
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
  function sourceLinks(song) {
    const links=[];
    for(const source of song.metadata?.sources??[]){
      let url;
      try {url=new URL(source.url);} catch {continue;}
      const host=url.hostname.replace(/^www\./,'');
      if(url.username||url.password||url.port||!['akbobada.com','intermuz.com'].includes(host))continue;
      if(url.protocol!=='https:'&&!(url.protocol==='http:'&&host==='intermuz.com'&&url.pathname==='/shp/Prod/ProdOfMusc'))continue;
      links.push([host==='akbobada.com'?'악보바다에서 보기 ↗':'인터뮤즈에서 보기 ↗',url.href]);
    }
    links.push(['유튜브에서 보기 ▶','https://www.youtube.com/results?search_query='+encodeURIComponent(song.artist+' '+song.title)]);
    return links.map(([label,url])=>`<a class="secondary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`).join('');
  }
  function track(song,canShare){
    const m=song.metadata??{};
    const tags=[m.year?m.year+'년':'',m.bpm?m.bpm+' BPM':'',...(m.genres??(song.genre?[song.genre]:[])).slice(0,2)].filter(Boolean);
    const parts=(m.parts??[]).map(p=>`<span>${esc(p==='일렉기타'?'기타 1':p==='보컬'?'멜로디':p)}</span>`).join('');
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
      <details><summary>곡 정보</summary>
        <div class="finder-sources">${sourceLinks(song)}</div>
        ${parts?`<div class="finder-parts" aria-label="악보 파트">${parts}</div>`:''}${notes?`<p>${esc(notes)}</p>`:''}${m.summary?`<p>${esc(m.summary)}</p>`:''}</details>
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
    const draft={...defaults};
    const genrePreviewCount=8;
    const sort=element.querySelector('[name=sort]');
    const tools=element.querySelector('.finder-tools');
    const genres=form.querySelector('#genre-options');
    const expand=form.querySelector('[data-finder=expand]');
    let expanded=false;
    function syncFilters(){
      form.querySelector('.finder-filters').hidden=state.saved;
      sort.parentElement.hidden=state.saved;
      form.querySelector('#base-band-note').textContent=form.elements.baseBand.checked
        ?'기타 1 · 베이스 · 드럼 악보가 모두 있는 곡만 추천합니다.'
        :'편성 조건 없이 악보가 있는 곡을 추천합니다.';
      for(const row of form.querySelectorAll('[data-filter]')){
        const key=row.dataset.filter;
        for(const [i,b] of [...row.querySelectorAll('[data-value]')].entries()){
          const value=b.dataset.value;
          const selected=key==='genre'?(value?draft.genre.includes(value):!draft.genre.length):draft[key]===value;
          b.setAttribute('aria-pressed',String(selected));
          b.hidden=key==='genre'&&!expanded&&i>genrePreviewCount&&!selected;
        }
      }
      expand.hidden=genres.childElementCount<=genrePreviewCount+1;
      expand.setAttribute('aria-expanded',String(expanded));
      expand.textContent=expanded?'접기':'더보기';
    }
    form.addEventListener('click',event=>{
      const button=event.target.closest('[data-value]');
      if(!button)return;
      const key=button.closest('[data-filter]').dataset.filter;
      const value=button.dataset.value;
      if(key==='genre'){
        draft.genre=!value?[]:draft.genre.includes(value)?draft.genre.filter(v=>v!==value):[...draft.genre,value];
      }else draft[key]=value;
      syncFilters();
    });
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
      syncFilters();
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
    // Apply filter edits together so paging never mixes two different searches.
    function search(){
      Object.assign(state,draft,{saved:state.saved,q:form.elements.q.value.trim(),baseBand:form.elements.baseBand.checked,sort:sort.value});
      void refresh();
    }
    form.addEventListener('submit',event=>{
      event.preventDefault();search();
      tools.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
    });
    form.elements.baseBand.addEventListener('change',syncFilters);
    sort.addEventListener('change',()=>{state.sort=sort.value;void refresh();});
    form.elements.q.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(search,280);});
    // Older saved songs have no source list. Only hydrate an exact catalog match.
    list.addEventListener('toggle',async event=>{
      const detail=event.target;
      if(!detail.matches('.finder-track details[open]')||detail.dataset.loading)return;
      const song=entries.get(Number(detail.closest('[data-song]').dataset.song));
      if(!song||song.metadata?.sources)return;
      detail.dataset.loading='true';
      const box=detail.querySelector('.finder-sources');
      box.setAttribute('aria-busy','true');
      try{
        const query=new URLSearchParams({q:(song.artist+' '+song.title).slice(0,90),baseBand:'false'});
        const data=await api('/api/catalog?'+query,abort.signal);
        const match=data.items.find(item=>item.title===song.title&&item.artist===song.artist);
        if(match&&detail.isConnected){
          song.metadata=match.metadata;
          box.innerHTML=sourceLinks(song);
        }
      }catch{/* YouTube search remains available when the catalog is offline. */}
      finally{delete detail.dataset.loading;box.removeAttribute('aria-busy');}
    },true);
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
        form.reset();sort.value=defaults.sort;expanded=false;
        Object.assign(draft,defaults);search();return;
      }
      if(name==='expand'){expanded=!expanded;syncFilters();return;}
      if(name==='options'){void loadOptions();return;}
      if(name==='retry'){await refresh();return;}
      if(name==='more'){await append();return;}
      if(name==='saved'){state.saved=!state.saved;b.setAttribute('aria-pressed',String(state.saved));search();return;}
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
    async function loadOptions(){
      genres.textContent='장르 불러오는 중…';
      try{
        const data=await options();
        if(!element.isConnected)return;
        genres.innerHTML=option('','장르 무관')+data.genres.map(label=>option(label,label)).join('');
        syncFilters();
      }catch{
        genres.innerHTML='<button type="button" class="inline" data-finder="options">장르 다시 불러오기</button>';
      }
    }
    void loadOptions();
    void refresh();
    return ()=>{clearTimeout(timer);abort?.abort();observer?.disconnect();version++;};
  }

export {mountSongFinder,queryFor,api};
