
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
      <section id="about" class="hero"><div><h1>함께 연주하는<br>즐거움.</h1><p class="intro">${esc(s.about)}</p><div class="actions"><a class="primary" href="#/apply">회원가입 신청</a><a class="secondary" href="#recruitment">모집 중인 팀</a></div></div></section>
      <section id="facts" class="landing-section"><div class="fact-copy"><h2>숫자로 보는 스노우드롭</h2><dl class="facts"><div><dt>함께하는 회원</dt><dd>${esc(s.publicMembers)}</dd></div><div><dt>밴드 팀</dt><dd>${esc(s.publicTeams)}</dd></div><div><dt>합주 공간</dt><dd>3개</dd></div></dl></div><figure class="fact-media"><img src="/daylight.webp" width="1200" height="800" fetchpriority="high" alt="창이 큰 합주실에서 기타와 드럼을 연주하는 밴드"></figure></section>
      <section id="recruitment" class="landing-section"><h2>모집 중인 팀</h2>${recruitment.length?`<ul class="recruit-list">${recruitment.map(r=>`<li><div><strong>${esc(r.name)}</strong>${r.description?`<p>${esc(r.description)}</p>`:''}</div><div class="pills">${r.parts.map(x=>`<span>${esc(x)}</span>`).join('')}</div><a class="inline" href="#/apply/${r.id}">지원하기 →</a></li>`).join('')}</ul>`:empty('현재 공개된 모집 공고가 없습니다. 일반 회원으로 가입을 신청할 수 있습니다.')}</section>
      <section id="location" class="landing-section"><h2>찾아오시는 길</h2><div class="location"><div><strong>${esc(s.location)}</strong><p>합주 공간 H · R · 2F</p></div>${s.siteMap?`<a class="secondary" href="${esc(s.siteMap)}" target="_blank" rel="noopener">길찾기 ↗</a>`:''}</div></section>
      <section class="landing-section join"><h2>다음 합주, 함께할까요?</h2><p>가입 신청 후 운영진의 승인을 거쳐 활동할 수 있습니다.</p><div class="actions"><a class="primary" href="#/apply">회원가입 신청</a><a class="inline" href="#/login">회원 로그인</a></div></section>
      </main><footer class="wrap footer"><strong>Snowdrop</strong><span>수원 · 인계동</span></footer>`;
  }
  function publicForm(view,info,hire,ownerInvite=false) {
    const login=view==='login';
    return `<header class="mast public-form-mast"><a class="brand" href="#/">Snowdrop</a><a href="#/" class="inline">홈페이지</a></header>
    <main class="form-page public-form">${heading(ownerInvite?'운영진 계정 활성화':login?'로그인':'회원가입 신청',ownerInvite?'초대받은 이메일 주소를 입력해 주세요.':hire?`${hire.name} 팀 지원`:'')}
    <form class="panel form" data-form="${login?'login':'apply'}">
    ${hire?`<input type="hidden" name="recruitment" value="${hire.id}">`:''}
    ${field('email','이메일','type="email" autocomplete="email" maxlength="254" required')}
    ${field('password','비밀번호',`type="password" autocomplete="${login?'current-password':'new-password'}" ${login?'':'minlength="10"'} maxlength="128" required`)}
    ${login?'':`${field('name','이름','autocomplete="name" maxlength="60" required')}
      <div class="row">${select('sex','성별',[['응답하지 않음','응답하지 않음'],['여성','여성'],['남성','남성'],['기타','기타']])}${field('birth','생년월일','type="date" required')}</div>
      ${field('phone','연락처','type="tel" autocomplete="tel" maxlength="24" required')}${field('region','거주지역','maxlength="80" placeholder="예: 수원 인계동" required')}
      <fieldset><legend>지원 파트</legend>${checks('parts',hire?.parts??info.parts)}${field('otherPart','기타 악기','maxlength="120"')}</fieldset>
      <fieldset><legend>활동 가능 요일</legend>${checks('days',info.days)}</fieldset>
      <div class="row">${select('experience','밴드 활동 경험',[['no','없음'],['yes','있음']])}${select('years','활동 기간',[['1년 이내','1년 이내'],['1~3년','1~3년'],['3~5년','3~5년'],['5년 이상','5년 이상']])}</div>
      <fieldset><legend>선호 음악 장르</legend>${checks('genres',info.genres)}${field('otherGenre','기타 장르','maxlength="80"')}</fieldset>
      <label class="consent"><input name="consent" type="checkbox" required>가입 심사와 회원 관리를 위한 신청 정보 제공에 동의합니다.</label>`}
    <button class="primary" type="submit">${ownerInvite?'운영진 계정 활성화':login?'로그인':'가입 신청 보내기'}</button></form>
    <p><a class="inline" href="#/${login?'apply':'login'}">${login?'가입 신청하기':'이미 신청하셨나요? 로그인'}</a></p></main>`;
  }
  const navIcon = (to) => `<span class="nav-icon nav-${to}" aria-hidden="true"></span>`;
  const destinations=[['home','홈'],['channels','채널'],['calendar','합주 일정'],['songs','선곡']];
  function shell(user,view,channels,content,channel=0) {
    const active=user.status==='active';
    const channelPage=view==='home'||view==='channel';
    const link=(to,label,current)=>`<a href="#/${to}"${current?' class="selected" aria-current="page"':''}>${navIcon(to.split('/')[0])}<span>${label}</span></a>`;
    const navigation=destinations.map(([to,label])=>link(to,label,view===to||to==='channels'&&view==='channel')).join('');
    const teams=channels.filter(c=>c.kind!=='main');
    return `<header class="mast member-mast"><a class="brand" href="#/home">Snowdrop</a><a class="profile-link" href="#/account" aria-label="내 정보"${view==='account'?' aria-current="page"':''}>${navIcon('account')}<span>${esc(user.name)}</span></a></header>
      <div class="member-layout wrap${channelPage?' channel-page':''}"${channelPage?` data-appearance="${user.settings?.channelTheme==='inherit'?'inherit':'light'}"`:''}>${active?`<aside class="sidebar"><nav aria-label="주 메뉴">${navigation}</nav>${teams.length?`<nav aria-label="내 채널"><h2>내 채널</h2>${teams.map(c=>link('channels/'+c.id,esc(c.name),c.id===channel)).join('')}</nav>`:''}${user.role==='admin'?`<nav aria-label="운영"><a href="#/admin"${view==='admin'?' aria-current="page" class="selected"':''}>운영진</a></nav>`:''}</aside>`:''}
      <main class="member-content" id="main">${content}</main></div>
      ${active?`<nav class="bottom-nav member-dock" aria-label="주 메뉴">${navigation}</nav>`:''}`;
  }
  function media(item,archive=0) {
    const src='/api/media/'+item.id+(archive?'?archive='+archive:'');
    const marker=archive?' data-archive-media="'+item.id+'"':'';
    return item.mime.startsWith('image/')?`<img class="post-media" ${archive?'data-src':'src'}="${src}"${marker} alt="${esc(item.name)}" loading="lazy" decoding="async">`:
      `<video class="post-media" src="${src}"${marker} controls playsinline preload="none" aria-label="${esc(item.name)}"></video>`;
  }
  function feedPost(p,{archive=0,manager=false}={}) {
    return `<article class="panel post" id="post-${p.id}"><div class="author"><span class="avatar" aria-hidden="true">${esc(p.author?.slice(0,1))}</span><div><strong>${esc(p.author)}</strong><time>${fmt(p.created)}</time></div></div>
      ${p.body?`<p class="post-text">${esc(p.body)}</p>`:''}
      ${p.song_id?`<div class="song-card"><strong>${esc(p.song_title)}</strong><span>${esc(p.song_artist)}</span>${p.song_url?`<a class="inline" href="${esc(p.song_url)}" target="_blank" rel="noopener">곡 듣기 ↗</a>`:''}</div>`:''}
      ${p.media.map(item=>media(item,archive)).join('')}
      <div class="actions reactions">${['like','cheer'].map(k=>{const r=p.reactions.find(x=>x.kind===k);const label=(k==='like'?'좋아요':'응원')+' '+(r?.count??0);return archive?`<span>${label}</span>`:`<button type="button" class="${r?.mine?'selected':''}" data-action="react" data-value="${p.id},${k},${r?.mine?'off':'on'}" aria-pressed="${!!r?.mine}">${label}</button>`;}).join('')}
      ${archive?`<span>댓글 ${p.replies.length}</span>`:`<button type="button" data-action="thread" data-value="${p.id}" aria-controls="thread-${p.id}" aria-expanded="false">댓글 ${p.replies.length}</button>`}
      ${manager&&!archive?button(p.pinned?'고정 해제':'공지 고정','pin',p.id+','+(p.pinned?'off':'on'),'inline'):''}</div>
      ${archive && !p.replies.length?'':`<div class="post-thread" id="thread-${p.id}"${archive?'':' hidden'}>
        ${p.replies.length?`<ul class="replies">${p.replies.map(r=>`<li><strong>${esc(r.author)}</strong> ${esc(r.body)}</li>`).join('')}</ul>`:''}
        ${archive?'':`<form class="reply" data-form="reply" data-value="${p.id}"><input name="text" maxlength="1200" required aria-label="댓글" placeholder="댓글 남기기"><button type="submit" class="secondary">등록</button></form>`}</div>`}</article>`;
  }
  function channelView(c,tab,feed,manager,home=false) {
    const route=home?'#/home':'#/channels/'+c.id;
    const title=c.kind==='main'?'메인 채널':c.name;
    const tabs=[['feed','피드'],['gallery','갤러리'],['calendar','채널 일정'],['polls','투표']];
    const switcher=c.feeds.length>1?`<select id="feed-switch" aria-label="피드 선택">${c.feeds.map(f=>`<option value="${f.id}" ${f.id===feed?'selected':''}>${esc(f.name)}</option>`).join('')}</select>`:'';
    const write=tab==='feed' && feed;
    return `<header class="channel-title"><h1>${esc(title)}</h1><div class="channel-actions">
        ${manager?`<a class="channel-manage" href="${route}/manage"${tab==='manage'?' aria-current="page"':''}>채널 관리</a>`:''}
        ${write?'<button type="button" class="primary write-post" data-action="compose"><span aria-hidden="true">+</span>글쓰기</button>':''}</div></header>
      <nav class="stream-tabs channel-tabs" aria-label="채널 메뉴">${tabs.map(([t,label])=>`<a href="${route}/${t}"${tab===t?' aria-current="page"':''}>${label}</a>`).join('')}</nav>
      ${tab==='feed'?`<section class="timeline"><div class="timeline-tools"><div><h2>최근 글</h2>${switcher}</div>${feed?`<a class="song-proposal" href="#/songs/share/${feed}">${navIcon('songs')}곡 제안</a>`:''}</div>
        <div id="pinned"></div><section id="feed-results" aria-label="게시글"></section><div id="next" class="page-sentinel"></div></section>
        ${write?`<dialog id="post-dialog" aria-labelledby="compose-title"><form data-form="post" data-value="${feed}">
          <header><h2 id="compose-title">글쓰기</h2>${button('닫기','close-composer')}</header>
          <label class="field">게시글<textarea autofocus name="text" maxlength="3000" rows="4" placeholder="${esc(title)}에 공유할 이야기를 적어 주세요"></textarea></label>
          <label class="field">사진·동영상 첨부<input name="file" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"></label>
          <p class="compose-error" role="alert"></p><button class="primary" type="submit">게시하기</button></form></dialog>`:''}`:'<section id="channel-content"></section>'}`;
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
  function pollView(polls) {
    return `<div class="stack">${polls.map(p=>`<article class="panel padded"><h3>${esc(p.question)}</h3>${p.closes?`<p>마감 ${esc(p.closes)}</p>`:''}
      <form data-form="vote" data-value="${p.id}" class="form">${p.options.map((op,i)=>`<label class="vote"><input type="radio" name="choice" value="${i}" ${p.mine===i?'checked':''} required>${esc(op)} <span>${p.votes.find(v=>v.choice===i)?.count??0}표</span></label>`).join('')}<button class="secondary">투표 저장</button></form></article>`).join('')||empty('등록된 투표가 없습니다.')}
      <details class="panel padded"><summary>새 투표 만들기</summary><form class="form" data-form="poll">${field('question','질문','maxlength="160" required')}<label class="field">선택지 (줄마다 하나)<textarea name="options" rows="4" required></textarea></label>${field('closes','마감일','type="date"')}<button class="primary">투표 열기</button></form></details></div>`;
  }
  function songItem(s,feed) {
    return `<article class="panel padded"><h3>${esc(s.title)}</h3><p>${esc(s.artist)} ${s.genre?'· '+esc(s.genre):''} ${s.difficulty?'· '+esc(s.difficulty):''}</p>${s.metadata?.parts?.length?`<p>악보 · ${esc(s.metadata.parts.join(', '))}</p>`:''}${s.metadata?.summary?`<p>${esc(s.metadata.summary)}</p>`:''}<div class="actions">
      ${button(s.starred?'찜 해제':'찜하기','star',s.id+','+(s.starred?'off':'on'))}${button('추천평','reviews',s.id)}
      ${feed?button('피드에 제안','song-share',s.id,'primary'):''}${s.url?`<a href="${esc(s.url)}" class="inline" target="_blank" rel="noopener">곡 듣기 ↗</a>`:''}</div>
      <div id="review-${s.id}"></div></article>`;
  }


export { esc, heading, button, field, select, checks, empty, hour, fmt, publicHome, publicForm, shell, media, feedPost, channelView, rangeNav, calendarGrid, pollView, songItem };
