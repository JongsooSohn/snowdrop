
  const esc = (value='') => String(value ?? '').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
  const heading = (title,description='') => `<div class="heading"><h1>${esc(title)}</h1>${description?`<p>${esc(description)}</p>`:''}</div>`;
  const button = (label,action,value='',klass='secondary') => `<button type="button" class="${klass}" data-action="${action}" data-value="${esc(value)}">${esc(label)}</button>`;
  const field = (name,label,options='') => `<label class="field">${esc(label)}<input name="${name}" ${options}></label>`;
  const select = (name,label,options) => `<label class="field">${esc(label)}<select name="${name}">${options.map(([v,t])=>`<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label>`;
  const checks = (name,values) => `<div class="checks">${values.map(v=>`<label><input name="${name}" type="checkbox" value="${esc(v)}"><span>${esc(v)}</span></label>`).join('')}</div>`;
  const empty = (text) => `<p class="empty">${esc(text)}</p>`;
  const hour = (n) => String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  const fmt = (date) => new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'}).format(new Date(date.replace(' ','T')+'Z'));
  function publicHome(info) {
    const {settings:s,recruitment=[]}=info;
    return `<header class="mast public-mast"><a class="brand" href="#/">Snowdrop</a><nav aria-label="홈페이지"><a href="#about">소개</a><a href="#facts">기본정보</a><a href="#recruitment">팀 모집</a><a href="#location">오시는 길</a></nav><a class="inline" href="#/login">로그인</a></header>
      <main class="wrap landing" id="main">
      <section id="about" class="hero"><div><h1>수원에서, 퇴근 후<br>함께하는 합주.</h1><p class="intro">${esc(s.about)}</p><div class="actions"><a class="primary" href="#/apply">회원가입 신청</a><a class="secondary" href="#recruitment">모집 중인 팀</a></div></div><figure class="fact-media"><img src="/daylight.webp" width="1200" height="800" fetchpriority="high" alt="창이 큰 합주실에서 기타와 드럼을 연주하는 밴드"></figure></section>
      <section id="facts" class="landing-section"><div class="fact-copy"><h2>숫자로 보는 스노우드롭</h2><dl class="facts"><div><dt>함께하는 회원</dt><dd>${esc(s.publicMembers)}</dd></div><div><dt>밴드 팀</dt><dd>${esc(s.publicTeams)}</dd></div><div><dt>합주 공간</dt><dd>3개</dd></div></dl></div></section>
      <section id="recruitment" class="landing-section"><h2>모집 중인 팀</h2>${recruitment.length?`<ul class="recruit-list">${recruitment.map(r=>`<li><div><strong>${esc(r.name)}</strong>${r.practice?.length?`<p>${r.practice.map(t=>['일','월','화','수','목','금','토'][t.weekday]+' '+hour(t.start)+(t.fixed_room?' · '+esc(t.fixed_room):'')).join(' / ')}</p>`:''}${r.description?`<p>${esc(r.description)}</p>`:''}</div><div class="pills">${r.parts.map(x=>`<span>${esc(x)}</span>`).join('')}</div><a class="inline" href="#/apply/${r.id}">지원하기 →</a></li>`).join('')}</ul>`:'<p class="empty">현재 공개된 팀 모집이 없습니다.</p><a class="secondary" href="#/apply">일반 가입 신청</a>'}</section>
      <section id="location" class="landing-section"><h2>찾아오시는 길</h2><div class="location"><div><strong>${esc(s.location)}</strong><p>합주 공간 홀(H) · 룸(R) · 2F</p></div>${s.siteMap?`<a class="secondary" href="${esc(s.siteMap)}" target="_blank" rel="noopener">길찾기 ↗</a>`:''}</div></section>
      <section class="landing-section join"><h2>다음 합주, 함께할까요?</h2><p>가입 신청 후 운영진의 승인을 거쳐 활동할 수 있습니다.</p><div class="actions"><a class="primary" href="#/apply">회원가입 신청</a><a class="inline" href="#/login">회원 로그인</a></div></section>
      </main><footer class="wrap footer"><strong>Snowdrop</strong><span>수원 · 인계동</span></footer>`;
  }
  function publicForm(view,info,hire,ownerInvite=false) {
    if(view==='recover') return `<header class="mast public-form-mast"><a class="brand" href="#/">Snowdrop</a></header><main class="form-page public-form"><h1>비밀번호 재설정</h1><p>내 정보·설정에서 보관한 복구 코드를 입력하세요. 코드가 없으면 운영진에게 본인 확인 후 임시 코드 발급을 요청하세요.</p><form class="panel form" data-form="recover">${field('email','가입 이메일','type="email" autocomplete="username" required')}${field('code','복구 코드','autocomplete="off" maxlength="32" required')}${field('password','새 비밀번호','type="password" minlength="10" maxlength="128" autocomplete="new-password" required')}<button class="primary">비밀번호 변경</button></form><a class="inline" href="#/login">로그인으로 돌아가기</a></main>`;
    const login=view==='login';
    return `<header class="mast public-form-mast"><a class="brand" href="#/">Snowdrop</a><a href="#/" class="inline">홈페이지</a></header>
    <main class="form-page public-form">${heading(ownerInvite?'운영진 계정 활성화':login?'로그인':'회원가입 신청',ownerInvite?'초대받은 이메일 주소를 입력해 주세요.':hire?`${hire.name} 팀 지원`:'')}
    <form class="panel form" data-form="${login?'login':'apply'}">
    ${hire?`<p class="notice-inline"><strong>${esc(hire.name)}</strong> · ${esc(hire.parts.join(' / '))}<br>${esc((hire.practice??[]).map(p=>'일월화수목금토'[p.weekday]+' '+hour(p.start)+'–'+hour(p.start+120)).join(' · ')||'일정 협의')}</p>`:''}
    ${hire?`<input type="hidden" name="recruitment" value="${hire.id}">`:''}
    ${login?'':'<h2>1. 계정과 연락처</h2><p>이메일·비밀번호·이름·생년월일·연락처·거주지역은 필수입니다.</p>'}
    ${field('email','이메일','type="email" autocomplete="email" maxlength="254" required')}
    ${field('password','비밀번호',`type="password" autocomplete="${login?'current-password':'new-password'}" ${login?'':'minlength="10"'} maxlength="128" required`)}
    ${login?'':`${field('name','이름','autocomplete="name" maxlength="60" required')}
      <div class="row">${select('sex','성별',[['응답하지 않음','응답하지 않음'],['여성','여성'],['남성','남성'],['기타','기타']])}${field('birth','생년월일','type="date" required')}</div>
      ${field('phone','연락처','type="tel" autocomplete="tel" maxlength="24" required')}${field('region','거주지역','maxlength="80" placeholder="예: 수원 인계동" required')}
      <h2>2. 파트와 합주 가능 요일</h2><p>각 항목을 한 개 이상 선택해 주세요.</p>
      <fieldset><legend>지원 파트</legend>${checks('parts',hire?.parts??info.parts)}<div data-conditional="otherPart" hidden>${field('otherPart','악기 이름','maxlength="120" disabled')}</div></fieldset>
      <fieldset><legend>활동 가능 요일</legend>${checks('days',info.days)}</fieldset>
      <h2>3. 음악 경험과 취향</h2><div class="row">${select('experience','밴드 활동 경험',[['no','없음'],['yes','있음']])}<div data-conditional="years" hidden>${select('years','활동 기간',[['1년 이내','1년 이내'],['1~3년','1~3년'],['3~5년','3~5년'],['5년 이상','5년 이상']]).replace('<select ','<select disabled ')}</div></div>
      <fieldset><legend>선호 음악 장르</legend>${checks('genres',info.genres)}<div data-conditional="otherGenre" hidden>${field('otherGenre','장르 이름','maxlength="80" disabled')}</div></fieldset>
      <label class="consent"><input name="consent" type="checkbox" required>가입 심사와 회원 관리를 위한 신청 정보 제공에 동의합니다.</label>`}
    <button class="primary" type="submit">${ownerInvite?'운영진 계정 활성화':login?'로그인':'가입 신청 보내기'}</button></form>
    ${login&&!ownerInvite?'<a class="inline" href="#/recover">비밀번호를 잊으셨나요?</a>':''}
    <p><a class="inline" href="#/${login?'apply':'login'}">${login?'가입 신청하기':'이미 신청하셨나요? 로그인'}</a></p></main>`;
  }
  const navIcon = (to) => `<span class="nav-icon nav-${to}" aria-hidden="true"></span>`;
  const gear='<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m9 3-1 2-2 .9-2.2-.1-1.5 2.7 1.3 1.9v3.2l-1.3 1.9 1.5 2.7 2.2-.1 2 .9 1 2h5l1-2 2-.9 2.2.1 1.5-2.7-1.3-1.9v-3.2l1.3-1.9-1.5-2.7-2.2.1-2-.9-1-2z"/><circle cx="11.5" cy="12" r="3"/></svg>';
  function shell(user,view,channels,content,channel=0) {
    const active=user.status==='active', channelPage=view==='home'||view==='channel';
    const currentChannel=channels.find(c=>c.id===channel);
    const home=view==='home'||currentChannel?.kind==='main';
    const link=(path,name,current,icon)=>`<a href="#/${path}"${current?' aria-current="page"':''}>
      ${icon==='admin'?gear:navIcon(icon)}<span>${esc(name)}</span>${current?'<svg class="menu-check" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="m4 10 4 4 8-9"/></svg>':''}</a>`;
    const group=(name,links)=>links.length?`<div class="menu-group" role="group" aria-label="${name}"><strong>${name}</strong>${links.join('')}</div>`:'';
    const joined=kind=>channels.filter(c=>c.kind===kind&&c.membership).map(c=>link('channels/'+c.id,c.name,c.id===channel,'channels'));
    const menu=[
      active?link('home','전체 피드',home,'home'):'',
      active?group('내 팀',joined('team')):'',
      active?group('참여 채널',joined('other')):'',
      active?group('합주 준비',[link('calendar','합주 시간표',view==='calendar','calendar'),link('songs','선곡 도우미',view==='songs','songs')]):'',
      group('내 계정',[link('account','내 정보·설정',view==='account','account'),
        ...(active&&user.role==='admin'?[link('admin','운영 관리',view==='admin','admin')]:[])]),
    ].join('');
    const label=view==='channel'&&!home&&currentChannel?currentChannel.name:'메뉴';
    return `<div class="member-shell">
      <header class="mast member-mast">
        <a class="brand" href="#/home">Snowdrop</a>
        <div class="site-menu">
          <button type="button" class="menu-trigger" aria-label="주 메뉴 · ${esc(label)}" aria-controls="primary-menu" aria-expanded="false"><b>${esc(label)}</b><span aria-hidden="true">⌄</span></button>
          <nav id="primary-menu" aria-label="주 메뉴">${menu}</nav>
        </div>
      </header>
      <div class="member-layout wrap${channelPage?' channel-page':''}"><main class="member-content" id="main">${content}</main></div>
    </div>`;
  }
  const glyphs={
    like:'<path d="M20 5c-2.3-2-5.4-1.3-8 1.4C9.4 3.7 6.3 3 4 5c-3 2.8-2.1 6 .3 8.6L12 21l7.7-7.4C22.1 11 23 7.8 20 5Z"/>',
    cheer:'<path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/>',
    thread:'<path d="M21 11a8.8 8.8 0 0 1-9 8.7 12 12 0 0 1-4.1-.8L3 21l1.3-5A8.6 8.6 0 0 1 3 11a9 9 0 0 1 18 0Z"/>',
    note:'<path d="M10 17V6l10-2v11M10 9l10-2"/><ellipse cx="7" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="16" rx="3" ry="2.5"/>',
    edit:'<path d="m5 16-1 4 4-1L20 7l-3-3L5 16ZM14 7l3 3"/>'
  };
  const glyph=k=>`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${glyphs[k]}</svg>`;
  function media(item,archive=0,feed=false,count=1) {
    const src='/api/media/'+item.id+(archive?'?archive='+archive:'');
    const marker=archive?' data-archive-media="'+item.id+'"':'';
    if(item.mime==='application/octet-stream')return `<a class="chat-file" href="${src}" download="${esc(item.name)}"${marker}><span aria-hidden="true">⇩</span>${esc(item.name)}</a>`;
    if(!item.mime.startsWith('image/')) return `<video class="post-media" src="${src}"${marker} controls playsinline preload="none" aria-label="${esc(item.name)}"></video>`;
    // Keep gallery and chat light. Avoid loading large legacy originals in the feed.
    const preview=item.preview&&!archive&&(!feed||!(item.length<=5*1024*1024));
    const image=`<img class="post-media" ${archive?'data-src':'src'}="${src+(preview?'?preview=1':'')}"${!archive?' data-original="'+src+'"':''}${marker} alt="${esc(item.name)}" loading="lazy" decoding="async">`;
    return archive?image:`<button type="button" class="photo-open" data-count="${count}" data-action="photo-open" aria-label="${esc(item.name)} 크게 보기">${image}</button>`;
  }
  function replyRow(r){
    return `<li class="comment-row"><span class="comment-avatar" aria-hidden="true">${esc(r.author?.slice(0,1))}</span><div><strong>${esc(r.author)}</strong><time>${fmt(r.created)}</time><p>${esc(r.body)}</p></div></li>`;
  }
  function feedPost(p,{archive=0,manager=false}={}) {
    const count=p.replyCount??p.replies.length, last=p.replies.at(-1);
    const group=p.media.length>1;
    const body=p.body??'';
    const cut=Math.min(220,body.split('\n').slice(0,5).join('\n').length);
    const fold=body.length>cut+15;
    return `<article class="panel post" id="post-${p.id}" data-manager="${manager?'1':'0'}"><header class="author"><span class="avatar" aria-hidden="true">${esc(p.author?.slice(0,1))}</span><div><strong>${esc(p.author)}</strong>${p.channel_name?`<small class="post-source">${esc(p.channel_name)}</small>`:''}<time>${fmt(p.created)}</time></div>
      ${manager&&!archive?`<details class="post-menu"><summary aria-label="게시글 관리">···</summary>${button(p.pinned?'고정 해제':'공지 고정','pin',p.id+','+(p.pinned?'off':'on'),'secondary')}</details>`:''}</header>
      ${body?`<p class="post-text">${esc(fold?body.slice(0,cut):body)}${fold?`<span class="text-tail" hidden>${esc(body.slice(cut))}</span><button type="button" data-action="text-more" aria-expanded="false">더보기</button>`:''}</p>`:''}
      ${p.media.length?`<div class="post-album${group?' is-multiple':''}${p.media.every(m=>m.mime.startsWith('image/'))?' photo-set':''}" role="group" aria-label="첨부 ${p.media.length}개">${p.media.map(item=>media(item,archive,true,p.media.length)).join('')}</div>`:''}
      ${p.poll?pollCard(p.poll,Boolean(archive)):''}
      ${p.song_id?`<div class="song-card"><span class="song-note">${glyph('note')}</span><div><strong>${esc(p.song_title)}</strong><span>${esc(p.song_artist)}</span></div>${p.song_url?`<a class="inline" href="${esc(p.song_url)}" target="_blank" rel="noopener">곡 듣기 ↗</a>`:''}${!archive?`<a class="inline" href="#/channels/${p.channel}/polls/${p.feed}">선곡 투표 →</a>`:''}</div>`:''}
      <div class="actions reactions">${['like','cheer'].map(k=>{const r=p.reactions.find(x=>x.kind===k);const label=k==='like'?'좋아요':'응원', n=r?.count??0;return archive?`<span>${label} ${n}</span>`:`<button type="button" title="${label}" aria-label="${label} ${n}" data-action="react" data-value="${p.id},${k},${r?.mine?'off':'on'}" aria-pressed="${!!r?.mine}">${glyph(k)}<span>${n}</span></button>`;}).join('')}
      ${archive?`<span>댓글 ${count}</span>`:`<button type="button" title="댓글" aria-label="댓글 ${count}" data-action="thread" data-value="${p.id}" aria-controls="thread-${p.id}" aria-expanded="false">${glyph('thread')}<span>${count}</span></button>`}</div>
      ${!archive&&last?`<button type="button" class="comment-preview" data-action="thread" data-value="${p.id}" aria-controls="thread-${p.id}" aria-expanded="false"><span class="comment-avatar" aria-hidden="true">${esc(last.author?.slice(0,1))}</span><span><strong>${esc(last.author)}</strong> ${esc(last.body)}</span><span class="preview-arrow" aria-hidden="true">›</span></button><button type="button" class="view-comments" data-action="thread" data-value="${p.id}" aria-controls="thread-${p.id}" aria-expanded="false">댓글 ${count}개 전체보기</button>`:''}
      ${archive?`<ul class="comment-list">${p.replies.map(replyRow).join('')}</ul>`:`<section class="post-thread" id="thread-${p.id}" aria-label="댓글" hidden><button type="button" class="older-replies" data-action="older-replies" hidden>이전 댓글 보기</button><ul class="comment-list"></ul><form class="reply" data-form="reply" data-value="${p.id}"><input name="text" maxlength="1200" required aria-label="댓글" placeholder="댓글 남기기"><button type="submit" class="secondary">등록</button></form></section>`}</article>`;
  }
  function channelView(c,tab,feed,manager,home=false) {
    const route=home?'#/home':'#/channels/'+c.id;
    const title=c.kind==='main'?'메인 채널':c.name;
    const tabs=[['feed','피드'],['chat','채팅'],['gallery','갤러리'],['calendar',c.kind==='main'?'동호회 일정':c.kind==='team'?'팀 일정':'채널 일정'],['polls','투표']];
    const first=c.feeds[0]?.id;
    const suffix=feed&&feed!==first?'/'+feed:'';
    const switcher=c.feeds.length>1?`<select id="feed-switch" aria-label="피드 선택">${c.feeds.map(f=>`<option value="${f.id}" ${f.id===feed?'selected':''}>${esc(f.name)}</option>`).join('')}</select>`:'';
    return `<h1 class="accessible-title">${esc(title)}</h1>
      <nav class="stream-tabs channel-tabs" aria-label="채널 메뉴">${tabs.map(([t,label])=>`<a href="${route}/${t}${suffix}"${tab===t?' aria-current="page"':''}>${label}</a>`).join('')}
      ${manager?`<a class="manage-gear" href="${route}/manage" aria-label="채널 관리" title="채널 관리"${tab==='manage'?' aria-current="page"':''}>${gear}</a>`:''}</nav>
      ${tab==='feed'?`<section class="timeline"><div class="timeline-tools"><div><h2>${c.kind==='main'?'전체 피드':esc(c.name)+' 피드'}</h2>${c.kind==='main'?'':switcher}</div>${feed?`<a class="song-proposal" href="#/songs/share/${feed}">${navIcon('songs')}곡 제안</a>`:''}</div>
        <div id="next-rehearsal"></div><div id="pinned"></div><section id="feed-results" aria-label="게시글"></section><div id="next" class="page-sentinel"></div></section>`
      :tab==='chat'?`<section class="chat-pane"><header><h2>${c.kind==='main'?'전체 회원 채팅':esc(c.name)+' 채팅'}</h2>${switcher}</header>
        <div class="chat-scroll"><button hidden type="button" id="older-chat" class="secondary">이전 대화 보기</button><div id="chat-log" aria-label="채팅 메시지"></div><div id="album-outbox" data-feed="${feed}" aria-live="polite"></div></div>
        <form class="chat-form" data-form="chat" data-value="${feed}">
          <ul class="upload-preview" aria-label="첨부 미리보기"></ul><p class="compose-error" role="alert"></p>
          <div class="chat-compose-row">
            <button class="chat-plus" type="button" data-action="chat-tools" aria-label="첨부 메뉴" aria-expanded="false" aria-controls="chat-tools">＋</button>
          <div id="chat-tools" class="chat-tools" inert><div class="chat-tool-sheet">
            <div class="attach-choices">${[['visual','▧','사진·동영상'],['document','▤','파일'],['emoji','☺','이모티콘'],['poll','☑','투표']].map(([kind,icon,label])=>`<button type="button" data-action="chat-pick" data-value="${kind}"${kind==='emoji'?' aria-expanded="false" aria-controls="emoji-picker"':''}><span aria-hidden="true">${icon}</span>${label}</button>`).join('')}</div>
            <small>사진 최대 100장 · 장당 64MB · 긴 변 1080px로 제한<br>파일·동영상 포함 시 최대 10개 · 합계 12MB</small>
            <div id="emoji-picker" class="emoji-picker" hidden>${[['🎸','기타'],['🥁','드럼'],['🎤','마이크'],['🎵','음표'],['👏','박수'],['👍','좋아요'],['😊','미소'],['💚','초록 하트'],['🔥','불꽃'],['🎉','축하'],['🙌','환호'],['🤘','록']].map(([emoji,label])=>`<button type="button" data-action="insert-emoji" data-value="${emoji}" aria-label="${label}">${emoji}</button>`).join('')}</div>
          </div></div>
            <div class="chat-entry"><textarea name="text" aria-label="메시지" enterkeyhint="send" rows="1" maxlength="3000" placeholder="메시지 입력"></textarea>
            <label class="feed-toggle" title="피드로 보내기"><input type="checkbox" name="shared" aria-label="피드로 보내기" aria-describedby="audience"><span aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 18V6m-6 6 6-6 6 6"/></svg></span></label></div>
            <button class="primary chat-submit" type="submit">전송</button>
          </div><small class="chat-audience" id="audience" aria-live="polite">${c.kind==='main'?'전체 회원':esc(c.name)} <span class="chat-only">채팅</span><strong class="also-share sharing-hint">채팅과 피드에 공유</strong><span class="album-scope"> · 사진·영상은 ${c.kind==='main'?'전체':esc(c.name)} 갤러리에 저장</span></small>
          <input hidden type="file" name="file" data-picker="visual" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm">
          <input hidden type="file" name="file" data-picker="document" multiple>
        </form>${newPollForm(true)}</section>`
      :`${tab==='polls'?switcher:''}<section id="channel-content"></section>`}`;
  }
  function chatMessage(p,archive=0) {
    const name=esc(p.author), stamp=fmt(p.created);
    return `<article class="chat-message ${p.mine?'outgoing':'incoming'}" aria-label="${p.mine?'내 메시지':name+'의 메시지'}">
      ${p.mine?'':`<span class="chat-avatar" aria-hidden="true">${esc(p.author?.trim().slice(0,1))}</span>`}
      <div class="chat-letter">${p.mine?'':`<strong class="chat-sender">${name}</strong>`}
        <div class="chat-bubble">${p.media.length?`<div class="post-album${p.media.length>1?' is-multiple':''}${p.media.every(m=>m.mime.startsWith('image/'))?' photo-set':''}">${p.media.map(m=>media(m,archive,false,p.media.length)).join('')}</div>`:''}
        ${p.body?`<p>${esc(p.body)}</p>`:''}${p.poll?pollCard(p.poll,Boolean(archive)):''}</div>
        <footer>${p.shared?'<small>↑ 피드에 공유됨</small>':''}<time title="${esc(stamp)}">${esc(stamp)}</time></footer>
      </div></article>`;
  }
  function recoveryCodeForm(person='') {
    return `<details class="panel padded"><summary>${person?'복구 코드 발급':'비밀번호 복구 코드'}</summary>
      <p>${person?'가입 때 등록된 연락처로 본인을 확인한 뒤 15분 동안 유효한 코드를 전달하세요.':'복구 코드는 한 번만 표시됩니다. 새로 발급하면 이전 코드는 만료됩니다.'}</p>
      <form class="form" data-form="issue-code" data-value="${esc(person)}">${field('password','내 현재 비밀번호','type="password" autocomplete="current-password" required')}<button class="secondary">새 코드 발급</button><output aria-live="polite"></output></form></details>`;
  }
  function rangeNav(mode,from,until,channel,mine) {
    return `<div class="actions calendar-nav">
    ${button('이전','cal-move','-1')}${button('이번 주','cal-today')}${button('다음','cal-move','1')}
    <span class="range">${esc(from)} ~ ${esc(until)}</span><div class="tabs compact">${button('주간','cal-mode','week',mode==='week'?'selected':'')}${button('월간','cal-mode','month',mode==='month'?'selected':'')}</div>
    ${!channel?`<label class="toggle"><input type="checkbox" id="mine" ${mine?'checked':''}>내 팀만</label>`:''}</div>`;
  }
  function calendarGrid(days,events,remove=false) {
    return `<div class="calendar-grid">${days.map(d=>`<section class="calendar-day"><h3>${esc(d.label)}</h3>${events.filter(e=>e.day===d.key).map(e=>`<article><strong>${esc(e.title)}</strong><span>${hour(e.start)}–${hour(e.finish)} ${e.room?'· '+esc(e.room):''}</span>${remove?button('삭제','event-remove',e.id,'inline'):''}</article>`).join('')}</section>`).join('')}</div>`;
  }
  function pollCard(p,frozen=false) {
    const closed=frozen||p.chosen!=null||Boolean(p.closes&&p.closes<new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date()));
    return `<section class="panel padded poll-card"><h3>${esc(p.question)}</h3>${p.closes?`<p>마감 ${esc(p.closes)}</p>`:''}
      <form data-form="vote" data-value="${p.id}" class="form">${p.options.map((op,i)=>`<label class="vote"><input type="radio" name="choice" value="${i}" ${p.mine===i?'checked':''} ${closed?'disabled':'required'}>${esc(op)} <span>${p.votes.find(v=>v.choice===i)?.count??0}표</span></label>`).join('')}${closed?'':'<button class="secondary">투표 저장</button>'}</form>
      ${p.chosen!=null?`<p>확정곡 · ${esc(p.options[p.chosen])}</p>${!frozen&&p.event?`<a class="inline" href="#/rehearsal/${p.event}">합주 연습곡 보기 →</a>`:''}`:''}</section>`;
  }
  function newPollForm(chat=false){
    const form=`<form class="form" data-form="poll">${field('question','질문','maxlength="160" required')}<label class="field">선택지 (줄마다 하나)<textarea name="options" rows="4" required></textarea></label>${field('closes','마감일','type="date"')}<button class="primary">투표 열기</button></form>`;
    if(chat)return `<dialog id="chat-poll-dialog" aria-labelledby="chat-poll-title"><header><h2 id="chat-poll-title">새 투표 만들기</h2>${button('닫기','close-chat-poll')}</header>${form}</dialog>`;
    return `<details class="panel padded"><summary>새 투표 만들기</summary>${form}</details>`;
  }
  function pollView(polls,practice,manager,feed) {
    const {rounds,candidates,events}=practice;
    const vote=candidates.length>=2?`<details class="panel padded"><summary>제안곡으로 투표 만들기</summary>
      <form class="form" data-form="song-vote">
        <label class="field">질문<input name="question" maxlength="160" value="다음 합주에서 어떤 곡을 연주할까요?" required></label>
        <fieldset><legend>최근 제안에서 2~8곡 선택</legend>${candidates.map(s=>`<label class="vote"><input type="checkbox" name="proposals" value="${s.post}">${esc(s.title)} · ${esc(s.artist)}</label>`).join('')}</fieldset>
        ${field('closes','마감일','type="date"')}<button class="primary">선곡 투표 시작</button>
        <p class="compose-error" role="alert"></p></form></details>`:`<a class="secondary" href="#/songs/share/${feed}">곡 제안하기 · 2곡부터 투표 가능</a>`;
    function decision(p){
      const round=rounds.find(r=>r.poll===p.id);
      if(!round||!manager||round.chosen!=null)return '';
      return `<details class="panel padded"><summary>결과 확인 후 연습곡 확정</summary>
        ${events.length?`<form class="form" data-form="confirm-track" data-value="${p.id}">
        ${select('choice','확정할 곡',[['','곡 선택'],...p.options.map((op,i)=>[i,op])]).replace('<select','<select required')}
        ${select('event','합주 일정',events.map(e=>[e.id,e.day+' · '+hour(e.start)+' · '+e.room]))}
        <div class="row">${field('key','키','maxlength="16" placeholder="예: D"')}${field('bpm','BPM','type="number" min="20" max="400"')}</div>
        ${field('url','참고 링크','type="url" placeholder="https://"')}${field('notes','담당 파트와 연습 메모','maxlength="500"')}
        <button class="primary">투표 종료 및 연습곡 확정</button><p class="compose-error" role="alert"></p></form>`:'<p>운영진이 이 채널의 합주를 먼저 편성해야 합니다.</p>'}</details>`;
    }
    return `<div class="stack">${vote}${newPollForm()}${polls.map(p=>pollCard(p)+decision(p)).join('')||empty('등록된 투표가 없습니다.')}</div>`;
  }
  export function rehearsalPage(e,kind){
    const route=kind==='main'?'#/home':'#/channels/'+e.channel;
    const chatLabel=kind==='main'?'전체 회원 채팅':kind==='team'?'팀 채팅':'채널 채팅';
    return `${heading(e.name+' 합주',e.day+' · '+hour(e.start)+'–'+hour(e.finish)+' · '+e.room)}
      <div class="stack"><div class="actions"><a class="primary" href="${route}/chat">${chatLabel}</a>
      <a class="secondary" href="${route}/polls">선곡 투표</a><a class="inline" href="#/calendar">합주 시간표</a></div>
      <h2>연습곡 ${e.tracks.length}곡</h2>${e.tracks.map(t=>`<section class="panel padded">
        <h3>${esc(t.title)} · ${esc(t.artist)}</h3><p>${esc([t.music_key,t.bpm?t.bpm+' BPM':''].filter(Boolean).join(' · '))}</p>
        <p>${esc(t.notes)}</p><div class="actions">${t.reference?`<a class="inline" href="${esc(t.reference)}" target="_blank" rel="noopener noreferrer">참고 자료 ↗</a>`:''}
        <a class="inline" href="#/post/${t.post}">투표 결과</a></div></section>`).join('')||empty('아직 확정된 연습곡이 없습니다. 선곡 투표에서 후보곡을 확인하세요.')}</div>`;
  }
  function songItem(s,feed) {
    return `<article class="panel padded"><h3>${esc(s.title)}</h3><p>${esc(s.artist)} ${s.genre?'· '+esc(s.genre):''} ${s.difficulty?'· '+esc(s.difficulty):''}</p>${s.metadata?.parts?.length?`<p>악보 · ${esc(s.metadata.parts.join(', '))}</p>`:''}${s.metadata?.summary?`<p>${esc(s.metadata.summary)}</p>`:''}<div class="actions">
      ${button(s.starred?'찜 해제':'찜하기','star',s.id+','+(s.starred?'off':'on'))}${button('추천평','reviews',s.id)}
      ${feed?button('피드에 제안','song-share',s.id,'primary'):''}${s.url?`<a href="${esc(s.url)}" class="inline" target="_blank" rel="noopener">곡 듣기 ↗</a>`:''}</div>
      <div id="review-${s.id}"></div></article>`;
  }


export { chatMessage, replyRow, recoveryCodeForm, esc, heading, button, field, select, checks, empty, hour, fmt, publicHome, publicForm, shell, media, feedPost, channelView, rangeNav, calendarGrid, pollView, songItem };
