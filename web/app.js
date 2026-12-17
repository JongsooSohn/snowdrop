import {setAlbumUser,enqueuePhotos,paintAlbumJobs,fitPhoto} from './albums.js';
import {bindAlbumGestures,addFiles,removeFile,clearAttachments,selectedFiles,openPhoto,thread,olderReplies,refreshPost} from './feed-ui.js';
import {mountSongFinder,queryFor,api as finderApi} from './song-finder.js';
import { read,send,page,setCacheScope,archiveCache,archiveBlob,restoreBlob,preserve,progress } from './cache.js';
import { chatMessage,recoveryCodeForm,esc,heading,button,field,select,empty,hour,fmt,publicHome,publicForm,shell,media,feedPost,channelView,rangeNav,calendarGrid,pollView,rehearsalPage } from './views.js';
import { roomBoard,practiceWeek,adminView,memberTools,states } from './admin.js';

  const root=document.querySelector('#app');
  bindAlbumGestures(root);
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
  let unmountFinder;
  let renderedRoute='';
  let schedulePreview;
  let practiceShift=0;
  let practiceData;
  let weekPreview;
  let ownerInvite;
  let afterLogin='';
  function readOwnerInvite() {
    const invite=/^#\/invite\/([a-f0-9]{64})$/.exec(location.hash);
    if (!invite) return;
    ownerInvite=invite[1];
    history.replaceState(null,'','#/apply');
  }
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
    document.documentElement.dataset.theme=settings.theme??'light';
    document.documentElement.dataset.size=settings.font??'normal';
    if(user) try {localStorage.setItem('snowdrop-appearance',JSON.stringify(settings));} catch {}
  }
  async function syncSession(refresh=false) {
    const current=await read('/session');
    const previous=account.user;
    const changed=!previous!==!current.user || previous?.revision!==current.user?.revision || previous?.id!==current.user?.id;
    account=current;
    void setAlbumUser(current.user?.status==='active'?current.user.id:null);
    await setCacheScope(current.user);
    if(changed||!root.querySelector('[data-form="preferences"][data-preview]'))settingsOf(current.user);
    if(changed&&refresh) await render();
    if(changed)current.archives.forEach(preserve);
    return changed;
  }
  function memberContent(user,name,content,channel) {
    root.innerHTML=shell(user,name,account.channels,content,channel);
    const route=location.hash.split('/').slice(0,2).join('/');
    if(route!==renderedRoute) document.getElementById('main')?.classList.add('content-enter');
    renderedRoute=route;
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
      byId('pinned').innerHTML=pinned?`<details class="pinned-note"><summary><strong>공지</strong><span>${esc(pinned.body||'채널 공지')}</span></summary><p>${esc(pinned.body||'첨부된 공지입니다.')}</p><a class="inline" href="#post-${pinned.id}" data-action="pinned">게시글로 이동</a></details>`:'';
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
  function dates(mode=cal.mode,shift=cal.shift) {
    const current=dateToday();
    const span=[];
    const label=(d)=>new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',weekday:'short',timeZone:'UTC'}).format(d);
    if(mode==='month') {
      const year=current.getUTCFullYear(), month=current.getUTCMonth()+shift;
      const start=new Date(Date.UTC(year,month,1));
      const end=new Date(Date.UTC(year,month+1,0));
      const offset=(start.getUTCDay()+6)%7;
      for(let i=offset;i>0;i--) span.push({key:'',label:''});
      for(let d=1;d<=end.getUTCDate();d++){
        const day=new Date(Date.UTC(year,month,d));
        span.push({key:dateKey(day),label:label(day)});
      }
    } else {
      current.setUTCDate(current.getUTCDate()-((current.getUTCDay()+6)%7)+shift*7);
      for(let i=0;i<7;i++){
        span.push({key:dateKey(current),label:label(current)});
        current.setUTCDate(current.getUTCDate()+1);
      }
    }
    return {days:span,from:span.find(d=>d.key).key,until:span.at(-1).key};
  }
  function practiceLink(e,label){
    const day=new Date(e.day+'T00:00:00Z');
    return `<a class="practice-link" href="#/rehearsal/${e.event??e.id}"><span>${esc(label)}</span>
      <strong>${esc(e.name)}</strong><span>${day.getUTCMonth()+1}/${day.getUTCDate()}(${'일월화수목금토'[day.getUTCDay()]}) ${hour(e.start)} · ${esc(e.room)}</span><b aria-hidden="true">›</b></a>`;
  }
  async function renderCalendar(target,channel,token) {
    const {days,from,until}=dates();
    const path='/calendar?from='+from+'&until='+until+(channel?'&channel='+channel:'');
    const show=(raw)=>{
      if(token!==renderVersion || !byId(target)) return;
      const events=cal.mine&&!channel?raw.filter(e=>account.channels.some(c=>c.id===e.channel&&c.kind==='team'&&c.membership)):raw;
      const mine=events.filter(e=>e.kind==='rehearsal'&&account.channels.some(c=>c.membership&&c.id===e.channel));
      const agenda=mine.length&&cal.mode==='week'?mine.map(e=>practiceLink(e,'합주')).join(''):'';
      byId(target).innerHTML=rangeNav(cal.mode,from,until,channel,cal.mine)+agenda+(cal.mode==='week'&&!channel?(agenda?'<details class="board-choice"'+(matchMedia('(min-width:850px)').matches?' open':'')+'><summary>'+(cal.mine?'내 팀 주간표':'전체 주간표')+'</summary>'+roomBoard(days,events)+'</details>':roomBoard(days,events))+(account.user.role==='admin'?'<details><summary>등록 일정 관리</summary>'+calendarGrid(days,events,true)+'</details>':''):calendarGrid(days,events,account.user.role==='admin'));
    };
    show(await page(path,{showCached:show,ttl:20_000}));
  }
  function menuList(channels) {
    return `<div class="stack">${channels.map(c=>`<a class="panel padded" href="#/channels/${c.id}"><h3>${esc(c.name)}</h3><p>${c.kind==='main'?'스노우드롭 전체':c.kind==='team'?'팀 채널':'채널'}</p></a>`).join('')}</div>`;
  }
  const themes=[
    ['light','화이트'],['dark','차콜'],['sky','스카이'],
    ['sand','샌드'],['rose','로즈'],['system','시스템']
  ];
  function storageStatus(id){
    return `<div class="archive-status"><small data-archive-status="${id}" role="status">${esc(progress.get(id)??'활동 기록 확정')}</small>${button('저장 확인 및 이어받기','resume-archive',id,'inline')}</div>`;
  }
  window.addEventListener('archive-status',({detail})=>{
    for(const node of root.querySelectorAll('[data-archive-status]'))if(Number(node.dataset.archiveStatus)===detail)node.textContent=progress.get(detail);
  });
  window.addEventListener('online',()=>{void syncSession(true).then(()=>account.archives.forEach(preserve)).catch(()=>{});});
  function accountPage(user) {
    const form=`<form class="form" data-form="preferences">
      <fieldset class="theme-options"><legend>화면 테마</legend><div class="theme-grid">
        ${themes.map(([value,label])=>`<label class="theme-choice">
          <span class="theme-sample" data-theme="${value}" aria-hidden="true"></span>${label}
          <input type="radio" name="theme" value="${value}" ${(user.settings.theme??'light')===value?'checked':''}>
        </label>`).join('')}
      </div></fieldset>
      ${select('font','글자 크기',[['small','작게'],['normal','기본'],['large','크게'],['largest','아주 크게']]).replace('value="'+user.settings.font+'"','value="'+user.settings.font+'" selected')}
      <p class="panel padded theme-example">미리보기 · 이번 주 합주는 오후 8시입니다.</p><button class="primary">설정 저장</button><output aria-live="polite"></output></form>`;
    return `${heading(user.status==='pending'?'가입 승인 대기':'내 정보·설정',user.name+' · '+(states[user.status]??''))}<div class="stack">${user.status==='pending'?'<p class="panel padded">가입 신청을 받았습니다. 운영진이 승인하면 메인 채널과 배정된 팀 채널을 이용할 수 있습니다.</p>':''}
      ${user.status==='active'?account.channels.filter(c=>c.kind==='team'&&c.membership).map(c=>`<div class="actions"><strong>${esc(c.name)}</strong><a class="inline" href="#/channels/${c.id}/chat">팀 채팅</a><a class="inline" href="#/channels/${c.id}/calendar">팀 일정</a></div>`).join(''):''}
      <details class="panel padded"><summary>환경설정</summary>${form}</details>
      <details class="panel padded" ${account.archives.length?'open':''}><summary>보관함</summary>
        ${account.archives.map(a=>`<p><a class="inline" href="#/archive/${a.id}">${esc(a.name)} · ${esc(fmt(a.frozen))}</a></p>${storageStatus(a.id)}`).join('')||empty('보관한 채널 기록이 없습니다.')}
        <form class="form" data-form="restore">${field('backup','기록 백업 복원','type="file" accept=".json,application/json" multiple required')}<button class="secondary">백업 열기</button></form>
      </details>
      <details class="panel padded"><summary>회비 납부</summary><p>온라인 납부 준비 중</p><div id="dues"></div></details>
      ${user.role==='admin'&&user.status==='active'?'<a class="secondary" href="#/admin">운영 관리 열기</a>':''}
      ${recoveryCodeForm()}
      ${button('로그아웃','logout')}
      </div>`;
  }
  function archiveView(a) {
    return `${heading(a.name,'읽기 전용 · '+fmt(a.frozen)+'에 보관한 기록')}
      ${storageStatus(a.id)}${button('기록 백업 다운로드','archive-export',a.id)}
      ${a.feeds.map(f=>`<section class="stack padded archive-feed"><h2>${esc(f.name)}</h2>${f.items.filter(p=>p.shared!==0).map(p=>feedPost(p,{archive:a.id})).join('')||empty('이 피드에 보관할 글이 없습니다.')}${f.items.some(p=>p.shared===0)?`<details><summary>채팅 기록</summary>${f.items.filter(p=>p.shared===0).map(p=>chatMessage(p,a.id)).join('')}</details>`:''}</section>`).join('')}`;
  }
  function loadView() {
    const parts=location.hash.replace(/^#\/?/,'').split('/');
    const [name,id,tab,feed]=parts;
    if(!account.user && ['about','facts','recruitment','location'].includes(name)) return {name:'landing',anchor:name};
    if(['login','apply','recover'].includes(name)) return {name,id:Number(id)};
    if(!account.user){
      if(['home','channels','calendar','songs','admin','archive','post','account','rehearsal','message'].includes(name)){
        afterLogin=location.hash;
        return {name:'login'};
      }
      return {name:'landing'};
    }
    if(name==='home'&&account.user.status==='active') return {name:'home',tab:id||'feed',feed:Number(tab)};
    if(['post','rehearsal','message'].includes(name) && account.user.status==='active') return {name,id:Number(id)};
    if(name==='archive') return {name,id:Number(id)};
    if(name==='account'||account.user.status!=='active') return {name:'account'};
    if(name==='channels'&&id) return {name:'channel',id:Number(id),tab:tab||'feed',feed:Number(feed)};
    if(name==='songs') return {name:'songs',feed:id==='share'?Number(tab):0};
    if(name==='admin') return {name,section:id};
    if(['calendar','channels'].includes(name)) return {name};
    return {name:'home'};
  }
  let chatTimer,updateChat,releaseChatLayout;
  function fitChat(scroll,log){
    const shell=scroll.closest('.member-shell'), viewport=window.visualViewport;
    shell.classList.add('chat-screen');
    // Mobile keyboards can resize only the visual viewport. Leave pinch zoom alone.
    function fit(){
      if(!viewport||Math.abs(viewport.scale-1)>.01)return;
      shell.style.setProperty('--chat-height',Math.floor(viewport.height)+'px');
    }
    fit();
    viewport?.addEventListener('resize',fit);
    let follow=true, end=0;
    function track(){
      // A pending scroll event may fire after a photo expands, before ResizeObserver.
      // Only update the reader's position against the last settled layout.
      if(end===scroll.scrollHeight-scroll.clientHeight)follow=end-scroll.scrollTop<80;
    }
    scroll.addEventListener('scroll',track,{passive:true});
    const resize=new ResizeObserver(()=>{
      end=scroll.scrollHeight-scroll.clientHeight;
      if(follow)scroll.scrollTop=end;
    });
    // Cover composer growth, delayed image decoding and changes to pending uploads.
    for(const element of [scroll,log,byId('album-outbox')])resize.observe(element);
    return ()=>{
      resize.disconnect();
      scroll.removeEventListener('scroll',track);
      viewport?.removeEventListener('resize',fit);
    };
  }
  window.addEventListener('album-published',()=>{if(updateChat)void updateChat(true).catch(failView);});
  function bindChatKeys(form){
    const input=form.elements.text;
    let shiftEnter=false;
    function sendOnEnter(event){
      if(event.defaultPrevented||!event.cancelable||event.isComposing||shiftEnter)return;
      event.preventDefault();
      if(!event.repeat&&!form.dataset.sending)form.requestSubmit(form.querySelector('.chat-submit'));
    }
    input.addEventListener('keydown',event=>{
      shiftEnter=event.key==='Enter'&&event.shiftKey;
      // Some IMEs report 229 even when isComposing has already become false.
      if(event.key==='Enter'&&event.keyCode!==229)sendOnEnter(event);
    });
    input.addEventListener('keyup',()=>{shiftEnter=false;});
    input.addEventListener('blur',()=>{shiftEnter=false;});
    // Some on-screen keyboards only emit beforeinput for their return key.
    input.addEventListener('beforeinput',event=>{
      if(event.inputType==='insertLineBreak'||event.inputType==='insertParagraph')sendOnEnter(event);
    });
  }
  async function openChat(feed,token){
    paintAlbumJobs();
    const path='/chat/'+feed, log=byId('chat-log'), older=byId('older-chat'), scroll=log.parentElement;
    releaseChatLayout=fitChat(scroll,log);
    bindChatKeys(root.querySelector('form[data-form="chat"]'));
    let newest=0,before=null,inFlight=null;
    const active=()=>token===renderVersion&&log.isConnected;
    const initial=await page(path,{ttl:0});
    if(!active())return;
    newest=initial.items[0]?.id??0;
    before=initial.next;older.hidden=!before;
    log.innerHTML=initial.items.length?initial.items.reverse().map(p=>chatMessage(p)).join(''):empty('아직 대화가 없습니다.');
    scroll.scrollTop=scroll.scrollHeight;
    older.onclick=async()=>{
      if(!before)return;
      older.disabled=true;
      try{
        const data=await page(path+'?before='+before);
        if(!active())return;
        const height=scroll.scrollHeight;
        log.insertAdjacentHTML('afterbegin',data.items.reverse().map(p=>chatMessage(p)).join(''));
        before=data.next;older.hidden=!before;
        scroll.scrollTop+=scroll.scrollHeight-height;
      }catch(error){failView(error);}finally{older.disabled=false;}
    };
    async function append(){
      let data;
      do{
        data=await read(path+'?after='+newest);
        if(!active()||!data.items.length)return;
        const nearBottom=scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop<80;
        if(!newest)log.replaceChildren();
        newest=data.items.at(-1).id;
        log.insertAdjacentHTML('beforeend',data.items.map(p=>chatMessage(p)).join(''));
        if(nearBottom)scroll.scrollTop=scroll.scrollHeight;
      }while(data.next);
    }
    updateChat=async(force=false)=>{
      if(inFlight){await inFlight;if(!force||!active())return;}
      if(!inFlight)inFlight=append().finally(()=>{inFlight=null;});
      await inFlight;
    };
    chatTimer=setInterval(()=>{if(!document.hidden)void updateChat?.().catch(failView);},5000);
  }
  async function render() {
    if(root.querySelector('[data-form="preferences"][data-preview]'))settingsOf(account.user);
    clearInterval(chatTimer);updateChat=null;
    releaseChatLayout?.();releaseChatLayout=null;
    const token=++renderVersion;
    clearAttachments();
    unmountFinder?.();unmountFinder=null;
    resetPager();
    view=loadView();
    practiceData=null;weekPreview=null;schedulePreview=null;
    if(!account.user || ownerInvite&&['apply','login'].includes(view.name)) {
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
        root.innerHTML=publicForm(view.name,data,hire,Boolean(ownerInvite));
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
        void page('/calendar/upcoming',{ttl:20_000}).then(rows=>{
          if(token!==renderVersion)return;
          const upcoming=rows.filter(e=>e.day&&(home||channel.id===e.channel));
          if(!upcoming.length)return;
          byId('next-rehearsal').innerHTML=upcoming.filter(e=>e.day===upcoming[0].day&&e.start<upcoming[0].finish)
            .map(e=>practiceLink(e,'다음 합주')).join('');
        }).catch(()=>{});
        void attachPager({path:channel.kind==='main'?'/timeline':'/feed/'+feed+'?preview=1',make:p=>feedPost(p,{manager:user.role==='admin'||channels.find(c=>c.id===p.channel)?.membership==='manager'}),results:'feed-results',kind:'feed',token});
      } else if(tab==='chat') await openChat(feed,token);
      else if(tab==='gallery'){
        byId('channel-content').innerHTML='<div id="gallery" class="gallery"></div><div id="next" class="page-sentinel"></div>';
        void attachPager({path:'/channels/'+channel.id+'/gallery',make:item=>`<figure class="gallery-item">${media(item)}<a href="#/${item.chat?'message':'post'}/${item.post}">${item.chat?'대화 원문':'게시글'} ›</a></figure>`,results:'gallery',kind:'gallery',token});
      } else if(tab==='calendar') await renderCalendar('channel-content',channel.id,token);
      else if(tab==='polls'){
        const [polls,practice]=await Promise.all([read('/channels/'+channel.id+'/polls'),read('/channels/'+channel.id+'/practice')]);
        if(token===renderVersion) byId('channel-content').innerHTML=pollView(polls,practice,manager,feed);
      } else if(tab==='manage'&&manager){
        const data=await read('/channels/'+channel.id+'/members');
        if(token===renderVersion) byId('channel-content').innerHTML=memberTools(channel.id,data);
      } else if(token===renderVersion) byId('channel-content').innerHTML=empty('이 메뉴를 이용할 수 없습니다.');
    } else if(view.name==='message'){
      const item=await read('/messages/'+view.id);
      if(token!==renderVersion)return;
      const current=channels.find(c=>c.id===item.channel);
      const base=current?.kind==='main'?'#/home':'#/channels/'+item.channel;
      memberContent(user,'channel',heading('대화 원문',current?.name)+`<section class="source-chat">${chatMessage(item)}</section>
        <div class="actions"><a class="secondary" href="${base}/gallery">갤러리</a><a class="primary" href="${base}/chat/${item.feed}">채팅 이어가기</a></div>`,item.channel);
    } else if(view.name==='rehearsal'){
      const e=await read('/rehearsals/'+view.id);
      if(token===renderVersion)memberContent(user,'calendar',rehearsalPage(e,channels.find(c=>c.id===e.channel)?.kind));
    } else if(view.name==='post'){
      const post=await read('/posts/'+view.id+'?preview=1');
      if(token!==renderVersion)return;
      const channel=channels.find(c=>c.id===post.channel);
      const href=channel?.kind==='main'?'#/home/feed/'+post.feed:'#/channels/'+post.channel+'/feed/'+post.feed;
      memberContent(user,channel?.kind==='main'?'home':'channel',`<a class="inline" href="${href}">← ${esc(channel?.name)} 피드</a><h1>${post.poll?'투표 결과':post.pinned?'공지 원문':'게시글'}</h1><section class="timeline">${feedPost(post,{manager:user.role==='admin'||channel?.membership==='manager'})}</section>`,post.channel);
    } else if(view.name==='account'||['login','apply'].includes(view.name)) {
      memberContent(user,'account',accountPage(user));
      const entries=await read('/dues').catch(()=>null);
      if(!entries){if(token===renderVersion)byId('dues').textContent='회비 내역을 불러오지 못했습니다.';return;}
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
      memberContent(user,'calendar',heading('합주 시간표')+'<section id="my-practice"></section><div id="calendar"></div>');
      await Promise.all([renderCalendar('calendar',0,token),page('/calendar/upcoming',{ttl:30_000}).then(events=>{
        const {from,until}=dates();
        const upcoming=events.filter(e=>e.day&&(cal.mode!=='week'||e.day<from||e.day>until));
        if(token===renderVersion&&upcoming.length)byId('my-practice').innerHTML='<h2>다음 내 합주</h2>'+upcoming.map(e=>practiceLink(e,'예정')).join('');
      })]);
    } else if(view.name==='songs'){
      const currentFeed=view.feed;
      const channel=channels.find(c=>c.feeds.some(f=>f.id===currentFeed));
      const destinations=channels.flatMap(c=>c.feeds.map(f=>({channel:c,feed:f})));
      const options=destinations.map(({channel:c,feed:f})=>`<option value="${f.id}"${f.id===currentFeed?' selected':''}>${esc(c.name)} › ${esc(f.name)}</option>`).join('');
      let storedOnly=false;
      memberContent(user,'songs',`<section id="finder-page" aria-label="선곡"></section>
        <dialog id="share-dialog" aria-labelledby="share-title"><h2 id="share-title">피드에 곡 제안</h2><p id="share-song"></p><form data-form="share-song" class="form">
        <label class="field">게시할 피드<select required name="feed"><option value="">팀과 피드 선택</option>${options}</select></label><input type="hidden" name="song">
        <fieldset id="custom-track" hidden disabled><legend>직접 입력</legend>${field('title','곡 제목','required maxlength="180"')}${field('artist','아티스트','required maxlength="180"')}${field('url','참고 링크 (선택)','type="url" placeholder="https://"')}</fieldset><p class="compose-error" role="alert"></p>
        <div class="actions">${button('취소','close-share')}<button class="primary">제안 게시</button></div></form></dialog>`);
      unmountFinder=mountSongFinder(byId('finder-page'),{
        feedName:channel?channel.name+' › '+channel.feeds.find(f=>f.id===currentFeed).name:undefined,
        load:async(filters,cursor,signal)=>{
          if(!filters.saved&&(!cursor||!storedOnly)){
            try{
              const result=await finderApi('/api/catalog?'+queryFor(filters,cursor),signal);
              if(!signal.aborted)storedOnly=false;
              return result;
            }catch(error){
              if(signal.aborted||cursor)throw error;
              storedOnly=true;
            }
          }
          const query=new URLSearchParams({q:filters.q});
          if(filters.saved)query.set('only','starred');
          if(cursor)query.set('after',cursor);
          const result=await finderApi('/api/songs?'+query,signal);
          return {...result,partial:!filters.saved};
        },
        toggleStar:(song,enabled)=>send('/songs/'+song.id+'/star',{enabled}),
        reviews:song=>read('/songs/'+song.id+'/reviews'),
        addReview:(song,body)=>send('/songs/'+song.id+'/reviews',{text:body}),
        share:destinations.length?song=>{
          const dialog=byId('share-dialog'),form=dialog.querySelector('form');
          byId('custom-track').disabled=byId('custom-track').hidden=true;
          form.reset();form.elements.song.value=song.id;form.querySelector('.compose-error').textContent='';
          byId('share-song').textContent=song.title+' · '+song.artist;dialog.showModal();
        }:undefined,
      });
      if(destinations.length)byId('finder-page').querySelector('.finder-tools .actions').insertAdjacentHTML('afterbegin',button('곡 직접 제안','manual-song','','inline direct-proposal'));
    } else if(view.name==='admin'&&user.role==='admin') {
      const [data,publicData]=await Promise.all([read('/admin'),info()]);
      if(token===renderVersion){
        adminData=data;
        memberContent(user,'admin',adminView(data,publicData,view.section));
        if(view.section==='practice'){
          const week=dates('week',practiceShift);
          const previous=dates('week',practiceShift-1);
          const events=await read('/calendar?from='+previous.from+'&until='+week.until);
          if(token!==renderVersion)return;
          practiceData={week,events:events.filter(e=>e.day>=week.from),previous:events.filter(e=>e.day<week.from)};
          showPractice();
        }
      }
    } else {
      const main=channels.find(c=>c.kind==='main');
      memberContent(user,'home',heading(user.name+'님, 안녕하세요.')+
        `<div class="stack"><a href="#/calendar" class="panel padded"><h2>이번 주 합주</h2><p>합주 시간표 확인 →</p></a>${main?`<a href="#/channels/${main.id}" class="panel padded"><h2>스노우드롭 메인 채널</h2><p>공지와 피드 열기 →</p></a>`:''}${menuList(channels.filter(c=>c.kind!=='main'))}</div>`);
    }
  }
  function showPractice(){
    const {week,events,previous}=practiceData;
    byId('practice-week').innerHTML=practiceWeek(adminData,week,events,previous,weekPreview);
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
        if(element.matches('a[download]'))element.href=url;
        else element.src=url;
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
    // The cover determines the first carousel's size. Bootstrap it from the
    // local archive before relying on intersection geometry for the other slides.
    const cover=root.querySelector('.archive-feed .post img[data-archive-media]');
    for(const element of root.querySelectorAll('[data-archive-media]')){
      if(element===cover){
        element.loading='eager';
        void reveal(element,true).catch(failView);
      }else if(archiveObserver) archiveObserver.observe(element);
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
      const activating=Boolean(ownerInvite);
      if (activating) b.ownerInvite=ownerInvite;
      await send(mode==='login'?'/login':'/apply',b);
      ownerInvite=undefined;
      await syncSession();
      location.hash=activating?'#/admin':account.user?.status==='active'?(afterLogin.startsWith('#/admin')&&account.user.role!=='admin'?'#/home':afterLogin||'#/home'):'#/account';
      afterLogin='';
      if (activating) notify('운영진 계정을 활성화했습니다.');
      else if(mode==='apply') notify('가입 신청을 보냈습니다. 운영진 승인 후 활동할 수 있습니다.');
      await refresh();
    }
    else if(mode==='recover'){
      await send('/recover',b);location.hash='#/login';notify('새 비밀번호로 로그인하세요.');
    }
    else if(mode==='issue-code'){
      const {code}=await send('/recovery-code',{password:b.password,person:value||undefined});
      form.reset();form.querySelector('output').textContent='복구 코드 · '+code;
    }
    else if(mode==='share-song'){
      const channel=account.channels.find(c=>c.feeds.some(f=>f.id===Number(b.feed)));
      if(!channel)throw new Error('게시할 피드를 선택해 주세요.');
      await send('/feed/'+b.feed,{...(b.song?{song:Number(b.song)}:{proposal:{title:b.title,artist:b.artist,url:b.url}}),text:'이 곡을 합주곡으로 제안합니다.'});
      byId('share-dialog').close();
      location.hash=(channel.kind==='main'?'#/home':'#/channels/'+channel.id)+'/feed/'+b.feed;
      notify(channel.name+'에 곡을 제안했습니다.');
    }
    else if(mode==='chat'){
      const files=selectedFiles();
      if(!files.length&&!String(b.text??'').trim()) throw new Error('내용을 입력하거나 첨부 파일을 선택해 주세요.');
      if(files.length&&files.every(file=>file.type.startsWith('image/'))){
        enqueuePhotos(value,String(b.text??''),checked('shared'),files);
        form.reset();clearAttachments();setChatTools(form,false);form.querySelector('.upload-preview').replaceChildren();
        const pane=root.querySelector('.chat-scroll');if(pane)pane.scrollTop=pane.scrollHeight;
        return;
      }
      const content={text:b.text,files:[]};
      let bytes=0;
      for(const source of files){
        const file=await fitPhoto(source);
        bytes+=file.size;
        if(bytes>12*1024*1024)throw new Error('변환 후 첨부 파일 합계가 12MB를 넘습니다.');
        content.files.push({mime:file.type,name:file.name,data:await readData(file)});
      }
      await send('/chat/'+value,{...content,shared:checked('shared')});
      if(!form.isConnected)return;
      form.reset();clearAttachments();setChatTools(form,false);form.querySelector('.upload-preview').replaceChildren();
      if(updateChat)await updateChat(true);else await refresh();
      const pane=root.querySelector('.chat-scroll');
      if(pane)pane.scrollTop=pane.scrollHeight;
      notify(content.files.length?'첨부 파일과 메시지를 전송했습니다.':'전송했습니다.');
    }
    else if(mode==='reply'){
      const post=form.closest('article');
      await send('/posts/'+value+'/reply',b);
      form.reset();
      const updated=await refreshPost(post,true);
      updated?.querySelector('.reply input')?.focus({preventScroll:true});
      notify('댓글을 등록했습니다.');
    }
    else if(mode==='song-vote'){
      await update('/channels/'+view.id+'/polls',{feed:view.feed,question:b.question,proposals:list('proposals'),closes:b.closes},'선곡 투표를 피드에 올렸습니다.');
    }
    else if(mode==='confirm-track'){
      if(!confirm('투표를 마감하고 선택한 곡을 합주 연습곡으로 확정할까요?'))return;
      const result=await send('/polls/'+value+'/confirm',b);
      location.hash='#/rehearsal/'+result.event;
    }
    else if(mode==='vote') await update('/polls/'+value+'/vote',b);
    else if(mode==='poll'){
      const body={...b,feed:view.feed,fromChat:view.tab==='chat',options:b.options.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)};
      const path='/channels/'+view.id+'/polls';
      if(!body.fromChat)await update(path,body);
      else{
        await send(path,body);
        if(!form.isConnected)return;
        form.reset();form.closest('dialog').close();
        if(updateChat)await updateChat(true);else await refresh();
        notify('투표를 채팅과 피드에 게시했습니다.');
      }
    }
    else if(mode==='preferences') {
      const saved=await send('/preferences',b);
      if(!form.isConnected)return;
      account.user.settings=saved;
      delete form.dataset.preview;
      settingsOf(account.user);
      form.querySelector('output').textContent='화면 설정을 저장했습니다.';
    }
    else if(mode==='restore'){
      let restoredId;
      for(const backupFile of data.getAll('backup')){
      if(!backupFile.size || backupFile.size>200*1024*1024) throw new Error('Snowdrop 백업 파일을 선택해 주세요.');
      let backup;
      try {backup=JSON.parse(await backupFile.text());} catch {throw new Error('백업 파일을 확인해 주세요.');}
      const archive=await send('/archives/restore',{id:backup?.id,proof:backup?.proof});
      const files=new Map(archive.feeds.flatMap(f=>f.items.flatMap(p=>p.media)).map(item=>[item.id,item]));
      for(const record of Array.isArray(backup.media)?backup.media:[]){
        const item=files.get(record?.id);
        if(!item||typeof record.data!=='string'||!(/^[a-zA-Z0-9+/]+={0,2}$/).test(record.data)||record.data.length!==4*Math.ceil(item.length/3)) throw new Error('백업 사진의 크기가 일치하지 않습니다.');
        const str=atob(record.data);
        if(str.length!==item.length)throw new Error('백업 파일의 길이가 다릅니다.');
        const bytes=Uint8Array.from(str,c=>c.charCodeAt(0));
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
        if(digest!==item.digest)throw new Error('백업 파일의 원본 검증에 실패했습니다.');
        if(!await restoreBlob(archive.id,item.id,new Blob([bytes],{type:item.mime})))throw new Error('저장 공간이 부족합니다.');
      }
      if(!await archiveCache(archive.id,archive))throw new Error('저장 공간이 부족합니다.');restoredId=archive.id;preserve(archive);
      }
      if(restoredId)location.hash='#/archive/'+restoredId;
    }
    else if(mode==='person') {
      if(['suspended','withdrawn'].includes(b.status)){
        const person=adminData.people.find(p=>p.id===Number(value));
        const channelNames=adminData.members.filter(m=>m.person===Number(value)).map(m=>adminData.channels.find(c=>c.id===m.channel)?.name).filter(Boolean);
        if(!confirm(person.name+' · '+states[b.status]+' 처리할까요?\n대상 채널: '+(channelNames.join(', ')||'없음')+'\n저장 시각까지의 기록을 보관하며 이후 게시글·반응은 볼 수 없습니다.'))return;
      }
      await send('/admin/people/'+value,{...b,assignRequested:checked('assignRequested')});await syncSession();await refresh();notify('회원 상태를 저장했습니다.');}
    else if(mode==='channel-new') {await send('/admin/channels',b);await syncSession();await refresh();notify('채널을 생성했습니다.');}
    else if(mode==='member') {await send('/channels/'+value+'/members',b);await syncSession();await refresh();notify('멤버를 추가했습니다.');}
    else if(mode==='feed-new') {await send('/channels/'+value+'/feeds',b);await syncSession();await refresh();notify('피드를 생성했습니다.');}
    else if(mode==='site'){await send('/admin/settings',b);await info(true);await refresh();notify('공개 홈페이지 정보를 저장했습니다.');}
    else if(mode==='recruitment'){await send('/admin/recruitment',{...b,parts:list('parts'),published:checked('published')});await info(true);await refresh();notify('모집을 저장했습니다.');}
    else if(mode==='template') await update('/admin/template',b);
    else if(mode==='autofill'){
      const version=renderVersion;
      const result=await send('/admin/autofill',b);
      if(version!==renderVersion||form.elements.from.value!==b.from||form.elements.until.value!==b.until)return;
      schedulePreview={...b,signature:result.signature};
      byId('schedule-preview').innerHTML=`<p>${result.entries.length}개 일정 추가 예정</p><ul class="admin-list">
        ${result.entries.map(r=>`<li>${esc(r.day)} · ${esc(r.title)} · ${hour(r.start)} · ${esc(r.room)}</li>`).join('')}
        ${result.conflicts.map(r=>`<li>${esc(r.day)} · ${hour(r.start)} · ${esc(r.team??'')} ${esc(r.reason)}</li>`).join('')}</ul>${result.entries.length?button('편성 적용','autofill-apply','','primary'):''}`;
    }
    else if(mode==='slot-event'){
      const team=adminData.channels.find(c=>c.id===Number(b.channel)&&c.kind==='team');
      if(!team)throw new Error('합주 팀을 선택해 주세요.');
      await send('/events',{...b,title:team.name,kind:'rehearsal',start:Number(b.start),finish:Number(b.start)+120});
      await refresh();notify('합주를 추가했습니다.');
    }
    else if(mode==='event') await update('/events',{...b,start:minutes(b.start),finish:checked('midnight')?1440:minutes(b.finish)});
    else if(mode==='dues') await update('/admin/dues',{...b,paid:checked('paid'),link:checked('link')});
    else if(mode==='ledger') await update('/admin/ledger',b);
    else if(mode==='song-new') await update('/songs',b);
  }
  async function action(action,value){
    const [id,second,third]=(value??'').split(',');
    if(action==='manual-song'){
      const dialog=byId('share-dialog'),form=dialog.querySelector('form');
      form.reset();form.elements.song.value='';form.querySelector('.compose-error').textContent='';
      byId('share-song').textContent='곡 제목과 아티스트는 회원 공용 곡 목록에 저장되고 링크는 선택한 피드에만 표시됩니다.';
      byId('custom-track').disabled=byId('custom-track').hidden=false;
      form.elements.title.value=byId('finder-page').querySelector('[name=q]').value;
      dialog.showModal();
    }
    if(action==='close-share')byId('share-dialog').close();
    if(action==='logout'){
      await send('/logout',{});await syncSession();location.hash='#/';await refresh();
    }
    if(action==='react'){
      const post=byId('post-'+id);
      await send('/posts/'+id+'/react',{kind:second,enabled:third==='on'});
      const updated=await refreshPost(post,!post.querySelector('.post-thread').hidden);
      updated?.querySelector('[data-action="react"][data-value*=",'+second+',"]')?.focus({preventScroll:true});
    }
    if(action==='pin') await update('/posts/'+id+'/pin',{enabled:second==='on'});
    if(action==='resume-archive'){
      const entry=account.archives.find(a=>a.id===Number(id));
      if(entry)preserve(entry);
    }
    if(action==='archive-export'){
      const a=await archiveCache(Number(id))??await read('/archives/'+id);
      const attachments=a.feeds.flatMap(f=>f.items.flatMap(p=>p.media));
      const groups=[[]];let size=0;
      for(const item of attachments){
        if(size&&size+item.length>48*1024*1024){groups.push([]);size=0;}
        groups.at(-1).push(item);size+=item.length;
      }
      if(groups.length>1&&second===undefined){
        const host=root.querySelector('[data-action="archive-export"]');
        if(!host)return;
        host.nextElementSibling?.classList.contains('backup-volumes')&&host.nextElementSibling.remove();
        const volumes=document.createElement('div');volumes.className='backup-volumes';
        volumes.innerHTML=groups.map((group,i)=>button('백업 '+(i+1)+'/'+groups.length+' 다운로드','archive-export',id+','+i)).join('');
        host.after(volumes);return;
      }
      const part=Number(second??0),media=[];
      for(const item of groups[part]) media.push({id:item.id,data:await readData(await archiveBlob(a.id,item))});
      const payload=JSON.stringify(groups.length>1?{id:a.id,proof:a.proof,part:part+1,count:groups.length,media}:{...a,media});
      const filename='snowdrop-archive-'+id+(groups.length>1?'-part-'+(part+1):'')+'.json';
      if(window.SnowdropAndroid?.saveBackup) window.SnowdropAndroid.saveBackup(filename,payload);
      else {
        const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));
        const link=document.createElement('a');link.href=url;link.download=filename;link.click();
        setTimeout(()=>URL.revokeObjectURL(url),2000);
      }
    }
    if(action==='practice-week'){practiceShift=Number(id)?practiceShift+Number(id):0;await refresh();}
    if(action==='preview-week'&&practiceData){
      const {from,until}=practiceData.week,version=renderVersion;
      const result=await send('/admin/autofill',{from,until});
      if(version===renderVersion){weekPreview=result;showPractice();}
    }
    if(action==='discard-week'){weekPreview=null;showPractice();}
    if(action==='slot'){
      const dialog=byId('slot-dialog'),form=dialog.querySelector('form');
      if(form){form.elements.day.value=id;form.elements.start.value=second;form.elements.room.value=third;form.querySelector('.compose-error').textContent='';}
      byId('slot-description').textContent=id+' · '+hour(Number(second))+'–'+hour(Number(second)+120)+' · '+third;
      dialog.showModal();
    }
    if(action==='close-slot')byId('slot-dialog').close();
    if(action==='apply-week'&&weekPreview){
      const {from,until}=practiceData.week;
      await update('/admin/autofill',{from,until,signature:weekPreview.signature,apply:true},'주간 편성을 저장했습니다.');
    }
    if(action==='cal-move') {cal.shift+=Number(id);await refresh();}
    if(action==='cal-today'){cal.shift=0;cal.mode='week';await refresh();}
    if(action==='cal-mode'){cal.mode=id;cal.shift=0;await refresh();}
    if(action==='event-remove'&&confirm('이 일정을 삭제할까요?')) await update('/admin/events/'+id+'/remove',{});
    if(action==='member-remove'&&confirm((account.channels.find(c=>c.id===Number(id))?.name??'채널')+'에서 이 회원을 제외할까요? 저장 시각까지의 글과 반응을 보관하며 이후 변경은 볼 수 없습니다.')) {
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
    if(target.dataset.sending)return;
    target.dataset.sending='1';
    const chatInput=target.dataset.form==='chat'?target.elements.text:null;
    const chatControls=chatInput?[...target.elements].filter(el=>!el.disabled&&el!==chatInput):[];
    const pending=submit(target);
    // Keep keyboard focus in the composer while protecting the pending message.
    if(chatInput)chatInput.readOnly=true;
    for(const input of chatControls)input.disabled=true;
    if(control) control.disabled=true;
    void pending.catch(async error=>{
      if(target.dataset.form==='apply'&&target.elements.recruitment&&error.status===409){
        const info=await read('/public').catch(()=>null);
        if(info&&!info.recruitment.some(r=>r.id===Number(target.elements.recruitment.value))){
          target.elements.recruitment.disabled=true;
          target.querySelector('button[type=submit]').textContent='일반 가입 신청 보내기';
          notify('모집이 마감됐습니다. 입력한 내용으로 일반 가입을 신청할 수 있습니다.');return;
        }
      }
      const inline=target.querySelector('.compose-error');
      if(inline) inline.textContent=error.message;
      else failView(error);
    }).finally(()=>{
      delete target.dataset.sending;
      if(chatInput)chatInput.readOnly=false;
      for(const input of chatControls)input.disabled=false;
      if(control)control.disabled=false;
    });
  });
  function setChatTools(form,open){
    form.querySelector('#chat-tools').inert=!open;
    form.querySelector('[data-action="chat-tools"]').setAttribute('aria-expanded',String(open));
    form.querySelector('#emoji-picker').hidden=true;
    form.querySelector('[data-value="emoji"]').setAttribute('aria-expanded','false');
  }
  root.addEventListener('click',(event)=>{
    const download=event.target.closest('.chat-file[download]');
    if(download&&window.SnowdropAndroid?.saveAttachment){
      event.preventDefault();
      void (async()=>{
        const response=await fetch(download.href,{credentials:'same-origin'});
        if(!response.ok)throw new Error('첨부 파일을 불러올 수 없습니다.');
        window.SnowdropAndroid.saveAttachment(download.download,await readData(await response.blob()));
      })().catch(failView);
      return;
    }
    const trigger=event.target.closest('.menu-trigger');
    if(trigger){
      trigger.setAttribute('aria-expanded',String(trigger.getAttribute('aria-expanded')!=='true'));
      return;
    }
    if(!event.target.closest('.site-menu')||event.target.closest('.site-menu nav a'))closeMenu();
    const clicked=event.target.closest('[data-action]');
    if(!clicked)return;
    event.preventDefault();
    const kind=clicked.dataset.action;
    if(kind==='chat-tools'){
      setChatTools(clicked.form,clicked.getAttribute('aria-expanded')==='false');return;
    }
    if(kind==='close-chat-poll'){clicked.closest('dialog').close();return;}
    if(kind==='chat-pick'){
      const form=clicked.form, value=clicked.dataset.value;
      if(value==='poll'){
        const dialog=byId('chat-poll-dialog');
        form.querySelector('.chat-plus').focus({preventScroll:true});
        setChatTools(form,false);
        dialog.showModal();dialog.querySelector('[name="question"]').focus();return;
      }
      if(value==='emoji'){
        const picker=form.querySelector('#emoji-picker');
        picker.hidden=!picker.hidden;clicked.setAttribute('aria-expanded',String(!picker.hidden));
      }else form.querySelector('[data-picker="'+value+'"]').click();
      return;
    }
    if(kind==='insert-emoji'){
      const input=clicked.form.elements.text,emoji=clicked.dataset.value;
      if(input.value.length-input.selectionEnd+input.selectionStart+emoji.length<=input.maxLength){
        input.setRangeText(emoji,input.selectionStart,input.selectionEnd,'end');
        input.dispatchEvent(new Event('input',{bubbles:true}));
      }
      setChatTools(clicked.form,false);input.focus();return;
    }
    if(kind==='photo-open'){openPhoto(clicked);return;}
    if(kind==='remove-file'){removeFile(clicked);return;}
    if(kind==='text-more'){
      const tail=clicked.previousElementSibling;
      tail.hidden=!tail.hidden;clicked.textContent=tail.hidden?'더보기':'접기';clicked.setAttribute('aria-expanded',String(!tail.hidden));return;
    }
    if(kind==='thread'||kind==='older-replies'){
      const post=clicked.closest('article');
      clicked.disabled=true;
      const task=kind==='thread'?thread(post,post.querySelector('.post-thread').hidden):olderReplies(clicked);
      void task.catch(failView).finally(()=>clicked.disabled=false);return;
    }
    if(clicked.dataset.action==='pinned'){
      const target=byId(clicked.getAttribute('href').slice(1));
      if(target) target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      else location.hash='#/post/'+clicked.getAttribute('href').slice('#post-'.length);
      return;
    }
    clicked.disabled=true;
    void action(clicked.dataset.action,clicked.dataset.value).catch(failView).finally(()=>clicked.disabled=false);
  });
  function closeMenu(restoreFocus=false){
    const trigger=root.querySelector('.menu-trigger[aria-expanded="true"]');
    if(!trigger)return;
    trigger.setAttribute('aria-expanded','false');
    if(restoreFocus)trigger.focus({preventScroll:true});
  }
  // Change the shell without remounting the active page or clearing drafts.
  matchMedia('(min-width:600px)').addEventListener('change',({matches})=>{
    const menu=root.querySelector('.site-menu');
    if(!menu)return;
    closeMenu();
    if(menu.contains(document.activeElement)){
      const focus=matches?menu.querySelector('[aria-current],a'):menu.querySelector('.menu-trigger');
      focus?.focus({preventScroll:true});
    }
  });
  document.addEventListener('focusin',event=>{
    if(!event.target.closest('.site-menu'))closeMenu();
  });
  document.addEventListener('pointerdown',event=>{
    if(!event.target.closest('.site-menu'))closeMenu();
    const tray=byId('chat-tools');
    if(tray&&!tray.inert&&!event.target.closest('#chat-tools,.chat-plus'))setChatTools(tray.closest('form'),false);
  });
  document.addEventListener('keydown',event=>{
    const tray=byId('chat-tools');
    if(event.key==='Escape'&&tray&&!tray.inert){
      const form=tray.closest('form');
      setChatTools(form,false);form.querySelector('.chat-plus').focus();return;
    }
    if(event.key==='Escape')closeMenu(true);
  });
  root.addEventListener('input',event=>{
    const form=event.target.closest('form[data-form="chat"]');
    if(form) form.querySelector('.compose-error').textContent='';
  });
  root.addEventListener('change',(event)=>{
    const {target}=event;
    if(target.closest('[data-form="apply"]')){
      const form=target.form;
      const state={years:form.elements.experience.value==='yes',otherPart:new FormData(form).getAll('parts').includes('기타 악기'),otherGenre:new FormData(form).getAll('genres').includes('기타')};
      for(const [name,visible] of Object.entries(state)){
        const group=form.querySelector('[data-conditional="'+name+'"]');
        group.hidden=!visible;form.elements[name].disabled=!visible;
      }
    }
    if(target.closest('[data-form="autofill"]')){schedulePreview=null;byId('schedule-preview').textContent='';}
    if(target.id==='mine'){cal.mine=target.checked;void refresh();}
    if(target.id==='feed-switch')location.hash=(view.name==='home'?'#/home':'#/channels/'+view.id)+'/'+(view.tab||'feed')+'/'+target.value;
    if(target.closest('[data-form="preferences"]')){
      target.form.dataset.preview='true';
      target.form.querySelector('output').textContent='';
      document.documentElement.dataset.theme=target.form.elements.theme.value;
      document.documentElement.dataset.size=target.form.elements.font.value;
    }
    if(target.type==='file'&&target.name==='file'){
      addFiles(target);
      if(!target.form.querySelector('.compose-error').textContent){
        setChatTools(target.form,false);target.form.elements.text.focus({preventScroll:true});
      }
    }
  });
  document.querySelector('.skip').addEventListener('click',event=>{
    event.preventDefault();
    const main=root.querySelector('main');
    if(main){main.tabIndex=-1;main.focus();}
  });
  window.addEventListener('hashchange',()=>{
    readOwnerInvite();
    if(!['#about','#facts','#recruitment','#location'].includes(location.hash)) window.scrollTo({top:0});
    void refresh();
  });
  const check=()=>{if(account.user) void syncSession(true).catch(()=>{});};
  window.addEventListener('focus',check);
  setInterval(()=>{if(!document.hidden)check();},30_000);
  readOwnerInvite();
  settingsOf();
  if(!location.hash||location.hash==='#/')root.innerHTML=publicHome(defaultInfo);
  void syncSession().then(refresh,refresh);

