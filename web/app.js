import { read,send,page,setCacheScope,archiveCache,archiveBlob,restoreBlob } from './cache.js';
import { esc,heading,button,field,select,empty,hour,fmt,publicHome,publicForm,shell,media,feedPost,channelView,rangeNav,calendarGrid,pollView,songItem,upcomingPanel } from './views.js';
import { adminView,memberTools,states } from './admin.js';

  const root=document.querySelector('#app');
  const message=document.querySelector('#feedback');
  const byId=(id)=>document.getElementById(id);
  let account={user:null,channels:[],archives:[]};
  let publicInfo;
  let adminData;
  let view={};
  let renderVersion=0;
  let pagerObserver;
  let pagerTrigger;
  let archiveObserver;
  const archiveUrls=new Set();
  let feedbackTimer;
  let cal={mode:'week',shift:0,mine:false};
  let songFilter={q:'',only:''};
  let schedulePreview;
  const defaultInfo={settings:{about:'스노우드롭은 수원에서 함께 합주하고 무대에 오르는 직장인 밴드 동호회입니다.',location:'경기도 수원시 인계동',publicMembers:'약 80명',publicTeams:'16개'},recruitment:[],parts:[],days:[],genres:[]};
  const notify=(text)=>{
    message.textContent=text;
    clearTimeout(feedbackTimer);
    feedbackTimer=setTimeout(()=>{message.textContent='';},4800);
  };
  function failView(error) {
    if(error.name==='AbortError') return;
    if(error.status===401||error.status===403) void syncSession(true).catch(()=>{});
    notify(error.message);
  }
  const info=async(force=false)=>publicInfo&&!force?publicInfo:(publicInfo=await read('/public'));
  function settingsOf(user) {
    let saved={};
    try { saved=JSON.parse(localStorage.getItem('snowdrop-appearance')??'{}'); } catch {}
    const settings=user?.settings??saved;
    document.documentElement.dataset.theme=settings.theme??'system';
    document.documentElement.dataset.size=settings.font??'normal';
    if(user) try {localStorage.setItem('snowdrop-appearance',JSON.stringify(settings));} catch {}
  }
  async function syncSession(refresh=false) {
    const current=await read('/session');
    const previous=account.user;
    const changed=!previous!==!current.user || previous?.revision!==current.user?.revision || previous?.id!==current.user?.id;
    account=current;
    await setCacheScope(current.user);
    settingsOf(current.user);
    if(changed&&refresh) await render();
    if(changed && current.archives.length) {
      void (async()=>{
        for(const a of current.archives) {
          if(!await archiveCache(a.id)) await archiveCache(a.id,await read('/archives/'+a.id));
        }
      })().catch(()=>{});
    }
    return changed;
  }
  function memberContent(user,name,content,channel) {
    root.innerHTML=shell(user,name,account.channels,content,channel);
  }
  function resetPager(){
    pagerObserver?.disconnect();
    pagerObserver=null;
    pagerTrigger=null;
    archiveObserver?.disconnect();
    archiveObserver=null;
    archiveUrls.forEach(url=>URL.revokeObjectURL(url));
    archiveUrls.clear();
  }
  function attachPager({path,make,results,kind,token}) {
    let next=null;
    let prefetched;
    let consuming=false;
    let pinned;
    const first=()=>document.getElementById(results);
    const marker=byId('next');
    const forCursor=(cursor)=>path+(cursor?(path.includes('?')?'&':'?')+(kind==='songs'?'after':'before')+'='+cursor:'');
    function setPinned(data) {
      if(!byId('pinned')) return;
      pinned=data.pinned;
      byId('pinned').innerHTML=pinned?`<a class="pin" href="#post-${pinned.id}" data-action="pinned"><span>고정 공지</span>${esc(pinned.body||'합주·채널 공지')}</a>`:'';
    }
    function replace(data) {
      if(token!==renderVersion||!first()) return;
      first().innerHTML=data.items.map(make).join('')||empty('아직 등록된 내용이 없습니다.');
      next=data.next;
      setPinned(data);
    }
    function prefetch() {
      if(!next||prefetched?.cursor===next) return;
      // One page ahead, even before the reader reaches the loading boundary.
      const promise=page(forCursor(next),{ttl:90_000}).catch(error=>({error}));
      prefetched={cursor:next,promise};
    }
    async function append() {
      if(consuming||!next||token!==renderVersion) return;
      consuming=true;
      const cursor=next;
      prefetch();
      try {
        const data=await prefetched.promise;
        if(token!==renderVersion||cursor!==next) return;
        if(data.error) throw data.error;
        first().insertAdjacentHTML('beforeend',data.items.map(make).join(''));
        next=data.next;
        prefetched=null;
        prefetch();
        displayPager();
      } catch(error) {
        prefetched=null;
        failView(error);
      } finally {
        consuming=false;
      }
    }
    function displayPager() {
      if(!marker) return;
      marker.innerHTML=next?button('더 보기','page-more'):'';
      if(pagerObserver) {
        pagerObserver.unobserve(marker);
        if(next) pagerObserver.observe(marker);
      }
    }
    if(marker&&'IntersectionObserver' in window) {
      pagerObserver=new IntersectionObserver((changes)=>{
        if(changes.some(change=>change.isIntersecting)) void append();
      },{rootMargin:'0px 0px 650px 0px'});
    }
    pagerTrigger=append;
    const initial=page(path,{showCached:replace,ttl:0}).then((data)=>{
      if(token!==renderVersion) return;
      replace(data);
      prefetch();
      displayPager();
    });
    initial.catch((error)=>{
      if(token===renderVersion) failView(error);
    });
    return initial;
  }
  const dateKey=(d)=>d.toISOString().slice(0,10);
  const dateToday=()=>new Date(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())+'T00:00:00Z');
  function dates() {
    const current=dateToday();
    const span=[];
    const label=(d)=>new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',weekday:'short',timeZone:'UTC'}).format(d);
    if(cal.mode==='month') {
      const year=current.getUTCFullYear(), month=current.getUTCMonth()+cal.shift;
      const start=new Date(Date.UTC(year,month,1));
      const end=new Date(Date.UTC(year,month+1,0));
      const offset=(start.getUTCDay()+6)%7;
      for(let i=offset;i>0;i--) span.push({key:'',label:''});
      for(let d=1;d<=end.getUTCDate();d++){
        const day=new Date(Date.UTC(year,month,d));
        span.push({key:dateKey(day),label:label(day)});
      }
    } else {
      current.setUTCDate(current.getUTCDate()-((current.getUTCDay()+6)%7)+cal.shift*7);
      for(let i=0;i<7;i++){
        span.push({key:dateKey(current),label:label(current)});
        current.setUTCDate(current.getUTCDate()+1);
      }
    }
    return {days:span,from:span.find(d=>d.key).key,until:span.at(-1).key};
  }
  async function showUpcoming(token) {
    const from=dateToday();
    const end=new Date(from);
    end.setUTCDate(end.getUTCDate()+8);
    const events=await page('/calendar?from='+dateKey(from)+'&until='+dateKey(end),{ttl:30_000});
    if(token===renderVersion&&byId('feed-context')) byId('feed-context').innerHTML=upcomingPanel(events.filter(e=>e.kind==='rehearsal'));
  }
  async function renderCalendar(target,channel,token) {
    const {days,from,until}=dates();
    const path='/calendar?from='+from+'&until='+until+(channel?'&channel='+channel:'');
    const show=(raw)=>{
      if(token!==renderVersion || !byId(target)) return;
      const events=cal.mine&&!channel?raw.filter(e=>account.channels.some(c=>c.id===e.channel&&c.kind==='team'&&c.membership)):raw;
      byId(target).innerHTML=rangeNav(cal.mode,from,until,channel,cal.mine)+calendarGrid(days,events,account.user.role==='admin');
    };
    show(await page(path,{showCached:show,ttl:20_000}));
  }
  function menuList(channels) {
    return `<div class="stack">${channels.map(c=>`<a class="panel padded" href="#/channels/${c.id}"><h3>${esc(c.name)}</h3><p>${c.kind==='main'?'스노우드롭 전체':c.kind==='team'?'팀 채널':'채널'}</p></a>`).join('')}</div>`;
  }
  function accountPage(user) {
    const form=`<form class="form" data-form="preferences">
      ${select('theme','화면 모드',[['system','시스템 설정 따르기'],['light','라이트'],['dark','다크']]).replace('value="'+user.settings.theme+'"','value="'+user.settings.theme+'" selected')}
      ${select('font','글자 크기',[['small','작게'],['normal','기본'],['large','크게'],['largest','아주 크게']]).replace('value="'+user.settings.font+'"','value="'+user.settings.font+'" selected')}
      <p class="panel padded">미리보기 · 이번 주 합주는 오후 8시입니다.</p><button class="primary">설정 저장</button></form>`;
    return `${heading(user.status==='pending'?'가입 승인 대기':'내 정보',user.name+' · '+(states[user.status]??''))}<div class="stack">${user.status==='pending'?'<p class="panel padded">가입 신청을 받았습니다. 운영진이 승인하면 메인 채널과 배정된 팀 채널을 이용할 수 있습니다.</p>':''}
      <details class="panel padded" open><summary>보관함</summary>
        ${account.archives.map(a=>`<p><a class="inline" href="#/archive/${a.id}">${esc(a.name)} · ${esc(fmt(a.frozen))}</a></p>`).join('')||empty('보관한 채널 기록이 없습니다.')}
        <form class="form" data-form="restore">${field('backup','기록 백업 복원','type="file" accept=".json,application/json" required')}<button class="secondary">백업 열기</button></form>
      </details>
      <details class="panel padded"><summary>환경설정</summary>${form}</details>
      <details class="panel padded"><summary>회비 납부</summary><p>온라인 납부 준비 중</p><div id="dues"></div></details>
      ${user.role==='admin'&&user.status==='active'?'<a class="secondary" href="#/admin">운영진 화면 열기</a>':''}
      ${button('로그아웃','logout')}
      </div>`;
  }
  function archiveView(a) {
    return `${heading(a.name,'읽기 전용 · '+fmt(a.frozen)+'에 보관한 기록')}
      ${button('기록 백업 다운로드','archive-export',a.id)}
      ${a.feeds.map(f=>`<section class="stack padded"><h2>${esc(f.name)}</h2>${f.items.map(p=>feedPost(p,{archive:a.id})).join('')||empty('이 피드에 보관할 글이 없습니다.')}</section>`).join('')}`;
  }
  function loadView() {
    const parts=location.hash.replace(/^#\/?/,'').split('/');
    const [name,id,tab,feed]=parts;
    if(!account.user && ['about','facts','recruitment','location'].includes(name)) return {name:'landing',anchor:name};
    if(name==='login'||name==='apply') return {name,id:Number(id)};
    if(!account.user) return {name:'landing'};
    if(name==='home'&&account.user.status==='active') return {name:'home',tab:id||'feed',feed:Number(tab)};
    if(name==='archive') return {name,id:Number(id)};
    if(name==='account'||account.user.status!=='active') return {name:'account'};
    if(name==='channels'&&id) return {name:'channel',id:Number(id),tab:tab||'feed',feed:Number(feed)};
    if(name==='songs') return {name:'songs',feed:id==='share'?Number(tab):0};
    if(['calendar','channels','admin'].includes(name)) return {name};
    return {name:'home'};
  }
  async function render() {
    const token=++renderVersion;
    resetPager();
    view=loadView();
    if(!account.user) {
      if(view.name==='landing') {
        root.innerHTML=publicHome(publicInfo??defaultInfo);
        try {
          const data=await info();
          if(token!==renderVersion)return;
          root.innerHTML=publicHome(data);
          if(view.anchor) byId(view.anchor)?.scrollIntoView();
        } catch(error) { failView(error); }
      } else {
        const data=await info();
        if(token!==renderVersion)return;
        const hire=data.recruitment.find(x=>x.id===view.id);
        root.innerHTML=publicForm(view.name,data,hire);
        if(view.id&&!hire) notify('이 모집은 종료되었습니다. 일반 가입 신청서를 열었습니다.');
      }
      return;
    }
    const user=account.user;
    const channels=account.channels;
    const main=channels.find(c=>c.kind==='main');
    const home=view.name==='home';
    if(view.name==='channel'||home&&main) {
      const channel=home?main:channels.find(c=>c.id===view.id);
      const tab=view.tab||'feed';
      if(!channel){location.hash='#/channels';return;}
      const feed=channel.feeds.find(f=>f.id===view.feed)?.id??channel.feeds[0]?.id;
      view.feed=feed;
      view.id=channel.id;
      const manager=user.role==='admin'||channel.membership==='manager';
      memberContent(user,home?'home':'channel',channelView(channel,tab,feed,manager,home),channel.id);
      if(tab==='feed') {
        void attachPager({path:'/feed/'+feed,make:p=>feedPost(p,{manager}),results:'feed-results',kind:'feed',token});
        if(home&&matchMedia('(min-width: 69rem)').matches) void showUpcoming(token).catch(()=>{});
      } else if(tab==='gallery'){
        byId('channel-content').innerHTML='<div id="gallery" class="gallery"></div><div id="next" class="page-sentinel"></div>';
        void attachPager({path:'/channels/'+channel.id+'/gallery',make:item=>media(item),results:'gallery',kind:'gallery',token});
      } else if(tab==='calendar') await renderCalendar('channel-content',channel.id,token);
      else if(tab==='polls'){
        const polls=await page('/channels/'+channel.id+'/polls',{ttl:0});
        if(token===renderVersion) byId('channel-content').innerHTML=pollView(polls);
      } else if(tab==='manage'&&manager){
        const data=await read('/channels/'+channel.id+'/members');
        if(token===renderVersion) byId('channel-content').innerHTML=memberTools(channel.id,data);
      } else if(token===renderVersion) byId('channel-content').innerHTML=empty('이 메뉴를 이용할 수 없습니다.');
    } else if(view.name==='account'||['login','apply'].includes(view.name)) {
      memberContent(user,'account',accountPage(user));
      const entries=await read('/dues');
      if(token===renderVersion) byId('dues').innerHTML=entries.map(x=>`<p>${esc(x.month)} · ${x.amount.toLocaleString('ko-KR')}원 · ${x.paid?'납부':'미납'}</p>`).join('');
    } else if(view.name==='archive') {
      const id=view.id;
      const archive=await archiveCache(id)??await read('/archives/'+id);
      if(token!==renderVersion)return;
      await archiveCache(id,archive);
      if(token===renderVersion) {
        memberContent(user,'account',archiveView(archive));
        showArchiveMedia(archive,token);
      }
    } else if(view.name==='channels') memberContent(user,'channels',heading('채널')+menuList(channels));
    else if(view.name==='calendar'){
      memberContent(user,'calendar',heading('합주 일정')+'<div id="calendar"></div>');
      await renderCalendar('calendar',0,token);
    } else if(view.name==='songs'){
      const currentFeed=view.feed;
      memberContent(user,'songs',heading('선곡 도우미',currentFeed?'팀 피드에 제안할 곡을 찾아보세요.':'합주할 곡을 찾아보고 추천평을 남겨보세요.')+
        `<form class="actions" data-form="song-filter">${field('q','곡 검색',`value="${esc(songFilter.q)}" placeholder="곡 제목 · 아티스트 · 장르" maxlength="100"`)}${select('part','악보 파트',[['','전체'],...['일렉기타','통기타','베이스','보컬','건반','드럼'].map(p=>[p,p])]).replace('value="'+(songFilter.part??'')+'"','value="'+(songFilter.part??'')+'" selected')}${select('origin','곡 분류',[['','전체'],['K','국내곡'],['F','해외곡']]).replace('value="'+(songFilter.origin??'')+'"','value="'+(songFilter.origin??'')+'" selected')}<label class="toggle"><input type="checkbox" name="starred" ${songFilter.only?'checked':''}>찜한 곡</label><button class="secondary">검색</button></form><div class="stack padded" id="songs"></div><div class="page-sentinel" id="next"></div>`);
      void attachPager({path:'/songs?'+new URLSearchParams(songFilter),make:s=>songItem(s,currentFeed),results:'songs',kind:'songs',token});
    } else if(view.name==='admin'&&user.role==='admin') {
      const [data,publicData]=await Promise.all([read('/admin'),info()]);
      if(token===renderVersion){
        adminData=data;
        memberContent(user,'admin',adminView(data,publicData));
      }
    } else {
      const main=channels.find(c=>c.kind==='main');
      memberContent(user,'home',heading(user.name+'님, 안녕하세요.')+
        `<div class="stack"><a href="#/calendar" class="panel padded"><h2>이번 주 합주</h2><p>합주시간표 확인 →</p></a>${main?`<a href="#/channels/${main.id}" class="panel padded"><h2>스노우드롭 메인 채널</h2><p>공지와 피드 열기 →</p></a>`:''}${menuList(channels.filter(c=>c.kind!=='main'))}</div>`);
    }
  }
  function refresh() { return render().catch(failView); }
  const readData = (file)=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
  const minutes=(s)=>{const [hh,mm]=s.split(':').map(Number);return hh*60+mm;};
  async function update(path,body,notice='저장했습니다.') {
    const scroll=window.scrollY;
    await send(path,body);
    if(notice) notify(notice);
    await refresh();
    window.scrollTo({top:scroll});
  }
  function showArchiveMedia(archive,token){
    const mediaItems=archive.feeds.flatMap(f=>f.items.flatMap(p=>p.media));
    const lookup=new Map(mediaItems.map(item=>[String(item.id),item]));
    async function reveal(element,fetchMissing) {
      const item=lookup.get(element.dataset.archiveMedia);
      const file=await archiveBlob(archive.id,item,fetchMissing);
      if(file && token===renderVersion && element.isConnected) {
        const url=URL.createObjectURL(file);
        archiveUrls.add(url);
        element.src=url;
      }
    }
    if('IntersectionObserver' in window) {
      archiveObserver=new IntersectionObserver(events=>{
        for(const {target,isIntersecting} of events) if(isIntersecting){
          archiveObserver?.unobserve(target);
          void reveal(target,target.matches('img')).catch(failView);
        }
      },{rootMargin:'300px'});
    }
    for(const element of root.querySelectorAll('[data-archive-media]')){
      if(archiveObserver) archiveObserver.observe(element);
      else void reveal(element,element.matches('img')).catch(failView);
      if(element.matches('video')) {
        element.addEventListener('play',()=>{void archiveBlob(archive.id,lookup.get(element.dataset.archiveMedia)).catch(()=>{});},{once:true});
      }
    }
  }
  async function submit(form){
    const mode=form.dataset.form, value=form.dataset.value;
    const data=new FormData(form), b=Object.fromEntries(data);
    const list=(key)=>data.getAll(key);
    const checked=(key)=>data.has(key);
    if(mode==='login'||mode==='apply'){
      if(mode==='apply') Object.assign(b,{parts:list('parts'),days:list('days'),genres:list('genres'),consent:checked('consent')});
      await send(mode==='login'?'/login':'/apply',b);
      await syncSession();
      location.hash=account.user?.status==='active'?'#/home':'#/account';
      if(mode==='apply') notify('가입 신청을 보냈습니다. 운영진 승인 후 활동할 수 있습니다.');
      await refresh();
    }
    else if(mode==='post'){
      const file=b.file?.size?b.file:null;
      if(file?.size>12*1024*1024) throw new Error('첨부는 최대 12MB입니다.');
      const content={text:b.text,file:file?{mime:file.type,name:file.name,data:await readData(file)}:null};
      await send('/feed/'+value,content);await refresh();window.scrollTo({top:0});notify('게시했습니다.');
    }
    else if(mode==='reply') await update('/posts/'+value+'/reply',b,'댓글을 등록했습니다.');
    else if(mode==='vote') await update('/polls/'+value+'/vote',b);
    else if(mode==='poll') await update('/channels/'+view.id+'/polls',{...b,options:b.options.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)});
    else if(mode==='preferences') {
      account.user.settings=await send('/preferences',b);settingsOf(account.user);notify('화면 설정을 저장했습니다.');
    }
    else if(mode==='restore'){
      if(!b.backup.size || b.backup.size>200*1024*1024) throw new Error('Snowdrop 백업 파일을 선택해 주세요.');
      let backup;
      try {backup=JSON.parse(await b.backup.text());} catch {throw new Error('백업 파일을 확인해 주세요.');}
      const archive=await send('/archives/restore',{id:backup?.id,proof:backup?.proof});
      const files=new Map(archive.feeds.flatMap(f=>f.items.flatMap(p=>p.media)).map(item=>[item.id,item]));
      for(const record of Array.isArray(backup.media)?backup.media:[]){
        const item=files.get(record?.id);
        if(!item||typeof record.data!=='string'||!(/^[a-zA-Z0-9+/]+={0,2}$/).test(record.data)||record.data.length>16*1024*1024) continue;
        const str=atob(record.data);
        if(str.length>12*1024*1024) continue;
        const bytes=Uint8Array.from(str,c=>c.charCodeAt(0));
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
        if(digest!==item.digest) continue;
        await restoreBlob(archive.id,item.id,new Blob([bytes],{type:item.mime}));
      }
      await archiveCache(archive.id,archive);location.hash='#/archive/'+archive.id;
    }
    else if(mode==='song-filter') {songFilter={q:b.q,only:checked('starred')?'starred':'',...(b.part?{part:b.part}:{}),...(b.origin?{origin:b.origin}:{})};await refresh();}
    else if(mode==='song-review') {await send('/songs/'+value+'/reviews',b);await showReviews(value);notify('추천평을 저장했습니다.');}
    else if(mode==='person') {await send('/admin/people/'+value,{...b,assignRequested:checked('assignRequested')});await syncSession();await refresh();notify('회원 상태를 저장했습니다.');}
    else if(mode==='channel-new') {await send('/admin/channels',b);await syncSession();await refresh();notify('채널을 생성했습니다.');}
    else if(mode==='member') {await send('/channels/'+value+'/members',b);await syncSession();await refresh();notify('멤버를 추가했습니다.');}
    else if(mode==='feed-new') {await send('/channels/'+value+'/feeds',b);await syncSession();await refresh();notify('피드를 생성했습니다.');}
    else if(mode==='site'){await send('/admin/settings',b);await info(true);await refresh();notify('공개 홈페이지 정보를 저장했습니다.');}
    else if(mode==='recruitment'){await send('/admin/recruitment',{...b,parts:list('parts'),published:checked('published')});await info(true);await refresh();notify('모집을 저장했습니다.');}
    else if(mode==='template') await update('/admin/template',b);
    else if(mode==='autofill'){
      schedulePreview=b;
      const result=await send('/admin/autofill',b);
      byId('schedule-preview').innerHTML=`<p>${result.entries.length}개 일정 추가 예정</p><ul class="admin-list">
        ${result.entries.map(r=>`<li>${esc(r.day)} · ${esc(r.title)} · ${hour(r.start)} · ${esc(r.room)}</li>`).join('')}
        ${result.conflicts.map(r=>`<li>${esc(r.day)} · ${hour(r.start)} · ${esc(r.team??'')} ${esc(r.reason)}</li>`).join('')}</ul>${result.entries.length?button('편성 적용','autofill-apply','','primary'):''}`;
    }
    else if(mode==='event') await update('/events',{...b,start:minutes(b.start),finish:checked('midnight')?1440:minutes(b.finish)});
    else if(mode==='dues') await update('/admin/dues',{...b,paid:checked('paid')});
    else if(mode==='ledger') await update('/admin/ledger',b);
    else if(mode==='song-new') await update('/songs',b);
  }
  async function showReviews(id){
    const reviews=await read('/songs/'+id+'/reviews');
    const box=byId('review-'+id);
    if(!box) return;
    box.innerHTML=`<ul class="replies">${reviews.map(x=>`<li><strong>${esc(x.name)}</strong>${esc(x.body)}</li>`).join('')}</ul>
      <form class="reply" data-form="song-review" data-value="${Number(id)}">${field('text','추천평','maxlength="1000" required')}<button class="secondary">저장</button></form>`;
  }
  async function action(action,value){
    const [id,second,third]=(value??'').split(',');
    if(action==='logout'){
      await send('/logout',{});await syncSession();location.hash='#/';await refresh();
    }
    if(action==='react') await update('/posts/'+id+'/react',{kind:second,enabled:third==='on'},'');
    if(action==='pin') await update('/posts/'+id+'/pin',{enabled:second==='on'});
    if(action==='star') {
      await send('/songs/'+id+'/star',{enabled:second==='on'});
      const fresh=await page('/songs?'+new URLSearchParams(songFilter),{ttl:0}); // Refresh stored list before repaint.
      if(fresh) await refresh();
    }
    if(action==='reviews') await showReviews(id);
    if(action==='song-share'){
      await send('/feed/'+view.feed,{song:id,text:'이 곡을 합주곡으로 제안합니다.'});
      const channel=account.channels.find(c=>c.feeds.some(f=>f.id===view.feed));
      location.hash='#/channels/'+channel.id+'/feed/'+view.feed;notify('곡을 공유했습니다.');
    }
    if(action==='archive-export'){
      const a=await archiveCache(Number(id))??await read('/archives/'+id);
      const attachments=a.feeds.flatMap(f=>f.items.flatMap(p=>p.media));
      const attachmentsSize=attachments.reduce((sum,item)=>sum+item.length,0);
      if(attachmentsSize>135*1024*1024)throw new Error('첨부가 135MB를 넘어 한 파일로 내보낼 수 없습니다. 보관함에서는 계속 볼 수 있습니다.');
      const media=[];
      for(const item of attachments) media.push({id:item.id,data:await readData(await archiveBlob(a.id,item))});
      const payload=JSON.stringify({...a,media});
      const filename='snowdrop-archive-'+id+'.json';
      if(window.SnowdropAndroid?.saveBackup) window.SnowdropAndroid.saveBackup(filename,payload);
      else {
        const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));
        const link=document.createElement('a');link.href=url;link.download=filename;link.click();
        setTimeout(()=>URL.revokeObjectURL(url),2000);
      }
    }
    if(action==='cal-move') {cal.shift+=Number(id);await refresh();}
    if(action==='cal-today'){cal.shift=0;cal.mode='week';await refresh();}
    if(action==='cal-mode'){cal.mode=id;cal.shift=0;await refresh();}
    if(action==='event-remove'&&confirm('이 일정을 삭제할까요?')) await update('/admin/events/'+id+'/remove',{});
    if(action==='member-remove'&&confirm('이전 피드를 보관하고 채널에서 제외할까요?')) {
      await send('/channels/'+id+'/members',{person:second,action:'remove'});
      await syncSession();await refresh();notify('이전 피드를 보관하고 멤버를 제외했습니다.');
    }
    if(action==='template-remove'&&confirm('반복 합주 규칙을 삭제할까요?')) await update('/admin/template',{channel:id,weekday:second,start:third,remove:true});
    if(action==='recruit-toggle'){
      const r=adminData.recruitment.find(item=>item.id===Number(id));
      await send('/admin/recruitment',{...r,published:!r.published});
      await info(true);await refresh();notify('모집 상태를 변경했습니다.');
    }
    if(action==='autofill-apply'&&schedulePreview){await update('/admin/autofill',{...schedulePreview,apply:true},'자동 편성을 완료했습니다.');}
    if(action==='page-more') await pagerTrigger?.();
  }
  root.addEventListener('submit',(event)=>{
    const {target}=event;
    if(!target.matches('form[data-form]')) return;
    event.preventDefault();
    const control=event.submitter;
    if(control) control.disabled=true;
    void submit(target).catch(failView).finally(()=>{if(control)control.disabled=false;});
  });
  root.addEventListener('click',(event)=>{
    const clicked=event.target.closest('[data-action]');
    if(!clicked)return;
    event.preventDefault();
    if(clicked.dataset.action==='pinned'){
      const target=byId(clicked.getAttribute('href').slice(1));
      if(target) target.scrollIntoView({behavior:'smooth'});else notify('공지 원문은 이전 글을 더 불러오면 볼 수 있습니다.');
      return;
    }
    clicked.disabled=true;
    void action(clicked.dataset.action,clicked.dataset.value).catch(failView).finally(()=>clicked.disabled=false);
  });
  root.addEventListener('change',(event)=>{
    const {target}=event;
    if(target.id==='mine'){cal.mine=target.checked;void refresh();}
    if(target.id==='feed-switch')location.hash=(view.name==='home'?'#/home':'#/channels/'+view.id)+'/feed/'+target.value;
    if(target.closest('[data-form="preferences"]')){
      document.documentElement.dataset.theme=target.form.elements.theme.value;
      document.documentElement.dataset.size=target.form.elements.font.value;
    }
    if(target.type==='file' && target.name==='file' && target.files[0])notify('첨부 선택 · '+target.files[0].name);
  });
  window.addEventListener('hashchange',()=>{
    if(!['#about','#facts','#recruitment','#location'].includes(location.hash)) window.scrollTo({top:0});
    void refresh();
  });
  const check=()=>{if(account.user) void syncSession(true).catch(()=>{});};
  window.addEventListener('focus',check);
  setInterval(()=>{if(!document.hidden)check();},30_000);
  settingsOf();
  if(!location.hash||location.hash==='#/')root.innerHTML=publicHome(defaultInfo);
  void syncSession().then(refresh,refresh);

