import { esc,button,field,select,checks,empty,hour } from './views.js';

  const row = (name,body) => `<details class="panel padded"><summary>${esc(name)}</summary>${body}</details>`;
  const on = (dataForm,label,body,value='') => `<form class="form" data-form="${dataForm}" data-value="${esc(value)}">${body}<button class="primary">${esc(label)}</button></form>`;
  const channelOptions = (channels) => channels.map(c=>[c.id,c.name]);
  const peopleOptions = (people) => people.map(p=>[p.id,p.name]);
  const roomOptions = [['','자동 또는 지정 없음'],['H','홀 (H)'],['R','룸 (R)'],['2F','2F']];
  const weekdayOptions = ['일요일','월요일','화요일','수요일','목요일','금요일','토요일'].map((x,i)=>[i,x]);
  const startOptions = [660,780,900,1200,1320].map(x=>[x,hour(x)]);
  const states = {active:'활동 중',pending:'승인 대기',rejected:'반려',suspended:'일시정지',withdrawn:'탈퇴'};
  const appLabels={sex:'성별',birth:'생년월일',phone:'연락처',region:'거주지역',parts:'지원 파트',otherPart:'기타 악기',days:'가능 요일',experience:'밴드 경험',years:'활동 기간',genres:'선호 장르',otherGenre:'기타 장르'};
  function memberTools(channel, data) {
    const active=data.people;
    const members=data.members;
    return `<div class="stack">
    ${row('멤버 추가',on('member','추가',select('person','회원',peopleOptions(active))+
      '<input type="hidden" name="action" value="add">'+select('role','역할',[['member','회원'],['manager','채널 관리자 (운영진만)']]),channel))}
    ${row('채널 멤버',`<ul class="admin-list">${members.map(m=>`<li class="actions"><strong>${esc(active.find(x=>x.id===m.person)?.name??m.person)}</strong><span>${m.role==='manager'?'채널 관리자':'회원'}</span>${button('채널에서 제외','member-remove',channel+','+m.person,'inline')}</li>`).join('')}</ul>`)}
    ${row('새 피드 추가',on('feed-new','피드 생성',field('name','피드 이름','maxlength="70" required'),channel))}
    ${row('채널 일정 추가',eventForm([[channel,'현재 채널']],false))}
    </div>`;
  }
  function eventForm(options,admin=false) {
    return on('event','일정 추가',select('channel','채널',options)+field('title','일정 제목','required maxlength="120"')+
      field('day','날짜','type="date" required')+`<div class="row">${field('start','시작','type="time" required')}${field('finish','종료','type="time" placeholder="24:00" required')}</div>`+
      `<label class="consent"><input type="checkbox" name="midnight">종료 시간이 자정(24:00)입니다</label>`+
      select('room','합주실',roomOptions)+select('kind','종류',[['event','행사'],...(admin?[['rehearsal','합주']]:[])]));
  }
  const adminSections = [
    ['members','가입 신청과 회원'],['channels','팀과 채널'],['public','홈페이지와 팀 모집'],
    ['practice','합주 편성'],['dues','회비'],['ledger','장부'],['songs','선곡 카탈로그'],
  ];
  function administration(section,people,teams,panels) {
    const active = adminSections.find(([id])=>id===section)??adminSections[0];
    const metrics = [
      ['승인 대기',people.filter(person=>person.status==='pending').length],
      ['활동 중',people.filter(person=>person.status==='active').length],
      ['밴드 팀',teams.length],
    ];
    const menu = adminSections.map(([id,label])=>`<a href="#/admin/${id}"${id===active[0]?' aria-current="page"':''}>${label}</a>`).join('');
    const counts = metrics.map(([label,count])=>`<div><dt>${label}</dt><dd>${count.toLocaleString('ko-KR')}</dd></div>`).join('');
    return `<section class="operations">
      <header class="ops-heading"><h1>운영진</h1><p>회원 승인, 팀 운영, 합주와 회계를 관리합니다.</p></header>
      <dl class="ops-metrics">${counts}</dl>
      <div class="ops-layout"><nav class="ops-menu" aria-label="운영 메뉴">${menu}</nav>
        <div class="ops-body"><section aria-labelledby="ops-section-title"><h2 id="ops-section-title">${active[1]}</h2>${panels[active[0]]}</section></div>
      </div>
    </section>`;
  }
  function adminView(data,info,section) {
    const {people,channels,members,recruitment,templates,ledger,dues}=data;
    const teams=channelOptions(channels.filter(c=>c.kind==='team')), all=channelOptions(channels), users=peopleOptions(people);
    const memberRows = people.map(p=>{
      const a=p.application, requested=channels.find(c=>c.id===a.requestedChannel);
      return `<li><details><summary><strong>${esc(p.name)}</strong><span class="ops-status" data-state="${esc(p.status)}">${esc(states[p.status])}</span></summary><p>${esc(p.email)}</p>
        ${requested?`<p>지원 팀 ${esc(requested.name)}</p>`:''}
        <dl>${Object.entries(appLabels).filter(([k])=>a[k]?.length).map(([k,label])=>`<dt>${label}</dt><dd>${esc(k==='experience'?(a[k]==='yes'?'있음':'없음'):Array.isArray(a[k])?a[k].join(', '):a[k])}</dd>`).join('')}</dl>
        ${on('person','상태 저장',select('status','새 상태',Object.entries(states).filter(([s])=>s!=='pending').sort(([s],[t])=>Number(t===p.status)-Number(s===p.status)))+
          (p.status==='pending'&&requested?'<label class="consent"><input type="checkbox" name="assignRequested" checked>지원한 팀에도 추가</label>':''),p.id)}
        </details></li>`;
    }).join('');
    const recruiting = recruitment.map(r=>`<li class="actions"><strong>${esc(channels.find(c=>c.id===r.channel)?.name)}</strong><span>${esc(r.parts.join(', '))}</span>${button(r.published?'모집 종료':'공개하기','recruit-toggle',r.id)}</li>`).join('');
    const panels = {
      members: `<ul class="admin-list ops-members">${memberRows||'<li>신청한 회원이 없습니다.</li>'}</ul>`,
      channels: `<ul class="admin-list">${channels.map(c=>`<li><a class="inline" href="#/channels/${c.id}/manage">${esc(c.name)}</a> · ${members.filter(m=>m.channel===c.id).length}명</li>`).join('')}</ul>`+
        on('channel-new','채널 생성',field('name','채널 이름','maxlength="80" required')+select('kind','종류',[['team','팀'],['other','기타']])),
      public: on('site','기본정보 저장',field('about','소개',`maxlength="500" value="${esc(info.settings.about)}" required`)+
        field('location','주소',`maxlength="120" value="${esc(info.settings.location)}" required`)+
        field('siteMap','길찾기 링크',`type="url" value="${esc(info.settings.siteMap)}"`)+
        field('publicMembers','회원 수 표기',`value="${esc(info.settings.publicMembers)}" required`)+
        field('publicTeams','팀 수 표기',`value="${esc(info.settings.publicTeams)}" required`))+
        `<ul class="admin-list">${recruiting}</ul>`+
        (teams.length?on('recruitment','모집 등록',select('channel','팀',teams)+`<fieldset><legend>모집 파트</legend>${checks('parts',info.parts)}</fieldset>`+
          field('description','간단한 소개','maxlength="350"')+'<label class="consent"><input name="published" type="checkbox" checked>홈페이지에 공개</label>'):empty('팀을 생성한 뒤 모집을 등록할 수 있습니다.')),
      practice: `<ul class="admin-list">${templates.map(t=>`<li class="actions">${esc(channels.find(c=>c.id===t.channel)?.name)} · ${weekdayOptions[t.weekday][1]} ${hour(t.start)} ${esc(t.fixed_room??'')}${button('삭제','template-remove',[t.channel,t.weekday,t.start].join(','),'inline')}</li>`).join('')}</ul>`+
        (teams.length?on('template','반복 합주 등록',select('channel','팀',teams)+select('weekday','요일',weekdayOptions)+
         select('start','시작 시간',startOptions)+field('priority','같은 시간대의 편성 순서','type="number" value="0" min="0" max="99" required')+select('room','고정 합주실 (선택)',roomOptions)):'')+
        on('autofill','자동 채우기 미리보기',`<div class="row">${field('from','시작일','type="date" required')}${field('until','종료일','type="date" required')}</div>`)+
        '<div id="schedule-preview"></div>'+eventForm(all,true)+'<a class="inline" href="#/calendar">합주시간표 열기</a>',
      dues: `<ul class="admin-list">${dues.map(d=>`<li>${esc(d.month)} · ${esc(people.find(p=>p.id===d.person)?.name)} · ${d.amount.toLocaleString('ko-KR')}원 · ${d.paid?'납부':'미납'}</li>`).join('')}</ul>`+
        on('dues','회비 저장',select('person','회원',users)+field('month','귀속 월','type="month" required')+field('amount','금액','type="number" min="0" required')+
        '<label class="consent"><input name="paid" type="checkbox">납부 완료</label>'),
      ledger: `<ul class="admin-list">${ledger.map(l=>`<li>${esc(l.day)} · ${esc(l.description)} · ${l.amount.toLocaleString('ko-KR')}원</li>`).join('')}</ul>`+
        on('ledger','장부 기록',field('day','날짜','type="date" required')+field('description','내용','maxlength="180" required')+
        field('amount','금액 (지출은 음수)','type="number" required')),
      songs: on('song-new','곡 등록',field('title','곡 제목','maxlength="180" required')+field('artist','아티스트','maxlength="180" required')+
        field('genre','장르','maxlength="80"')+field('difficulty','난이도','maxlength="80"')+field('url','음원 링크','type="url"')),
    };
    return administration(section,people,teams,panels);
  }

export { adminView, memberTools, states };
