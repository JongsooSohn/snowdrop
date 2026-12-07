import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium, request } from 'playwright';
import { startServer } from '../server/index.mjs';

const origin='http://127.0.0.1:3000';
const server=await startServer({port:3000,host:'127.0.0.1',origin,path:':memory:',
  secret:'browser-test-only-not-a-production-secret',adminEmail:'ops@example.test',adminPassword:'test-only-operations-password'});
const browser=await chromium.launch();
const admin=await request.newContext({baseURL:origin,extraHTTPHeaders:{Origin:origin}});
const post=async (path,data)=>{
  const response=await admin.post('/api'+path,{data});
  assert.ok(response.ok(),path+' '+response.status()+' '+await response.text());
  return response.json();
};
const shots='screenshots';
await mkdir(shots,{recursive:true});
try {
  await post('/login',{email:'ops@example.test',password:'test-only-operations-password'});
  const {id:team}=await post('/admin/channels',{name:'어라운드',kind:'team'});
  await post('/admin/recruitment',{channel:team,parts:['보컬','베이스'],published:true});
  const desktop=await browser.newPage({viewport:{width:1440,height:960},colorScheme:'dark'});
  await desktop.addInitScript(()=>{
    localStorage.setItem('snowdrop-appearance',JSON.stringify({theme:'dark',font:'normal'}));
  });
  await desktop.goto(origin);
  await desktop.getByRole('heading',{name:'모집 중인 팀'}).waitFor();
  await desktop.getByText('어라운드',{exact:true}).waitFor();
  await desktop.waitForFunction(()=>{const img=document.querySelector('.fact-media img');return Boolean(img?.complete&&img.naturalWidth);});
  assert.equal(await desktop.locator('.landing .hero').evaluate(element=>getComputedStyle(element).backgroundColor),'rgb(255, 255, 255)');
  const publicColors=await desktop.evaluate(()=>{
    const selectors=['#facts h2','#recruitment h2','#recruitment li strong','#location h2','.location strong','.join h2'];
    return {
      colors:selectors.map(selector=>getComputedStyle(document.querySelector(selector)).color),
      scheme:getComputedStyle(document.documentElement).colorScheme,
    };
  });
  assert.equal(publicColors.scheme,'light');
  assert.ok(publicColors.colors.every(color=>color==='rgb(29, 32, 41)'),JSON.stringify(publicColors.colors));
  await desktop.screenshot({path:shots+'/public-desktop.png',fullPage:true});
  const gutter=await desktop.evaluate(()=>{
    const page=document.querySelector('.public-mast');
    const original=page.getBoundingClientRect().left;
    const body=document.querySelector('.landing');
    body.hidden=true;
    const short=page.getBoundingClientRect().left;
    body.hidden=false;
    return {original,short,policy:getComputedStyle(document.documentElement).scrollbarGutter};
  });
  assert.equal(gutter.policy,'stable both-edges');
  assert.ok(Math.abs(gutter.original-gutter.short)<1);
  await desktop.close();

  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'light'});
  const errors=[];
  mobile.on('pageerror',error=>errors.push(error.message));
  await mobile.goto(origin);
  await mobile.getByRole('link',{name:'지원하기 →'}).click();
  await mobile.getByRole('heading',{name:'회원가입 신청'}).waitFor();
  await mobile.getByLabel('이메일').fill('member@example.test');
  await mobile.getByLabel('비밀번호').fill('test-only-user-password');
  await mobile.getByLabel('이름',{exact:true}).fill('디자인 검증 회원');
  await mobile.getByLabel('생년월일').fill('1990-01-01');
  await mobile.getByLabel('연락처').fill('010-0000-0000');
  await mobile.getByLabel('거주지역').fill('수원');
  await mobile.getByLabel('보컬',{exact:true}).check();
  await mobile.getByLabel('수',{exact:true}).check();
  await mobile.getByLabel('가입 심사와 회원 관리를 위한 신청 정보 제공에 동의합니다.').check();
  await mobile.getByRole('button',{name:'가입 신청 보내기'}).click();
  await mobile.getByRole('heading',{name:'가입 승인 대기'}).waitFor();
  const staff=await (await admin.get('/api/admin')).json();
  const person=staff.people.find(p=>p.email==='member@example.test');
  await post('/admin/people/'+person.id,{status:'active',assignRequested:true});
  const session=await (await admin.get('/api/session')).json();
  const feed=session.channels.find(c=>c.id===team).feeds[0].id;
  for(let i=1;i<=24;i++) await post('/feed/'+feed,{text:'합주 이야기 '+i});
  await post('/posts/24/pin',{enabled:true});
  const firstPhoto=await readFile('web/band.webp');
  await post('/feed/'+feed,{text:'다음 합주 때는 엔딩부터 맞춰봐요.',file:{name:'합주 사진',mime:'image/webp',data:firstPhoto.toString('base64')}});
  const prefetched=mobile.waitForRequest(req=>req.url().includes('/api/feed/'+feed+'?before='));
  await mobile.goto(origin+'/#/channels/'+team);
  await mobile.getByRole('heading',{name:'어라운드'}).waitFor();
  await mobile.getByText('다음 합주 때는 엔딩부터 맞춰봐요.').waitFor();
  await prefetched;
  await mobile.getByRole('img',{name:'합주 사진'}).waitFor();
  await mobile.screenshot({path:shots+'/team-mobile.png'});
  await mobile.locator('#next').scrollIntoViewIfNeeded();
  await mobile.getByText('합주 이야기 1',{exact:true}).waitFor();
  await mobile.getByRole('link',{name:'홈',exact:true}).last().click();
  await mobile.getByRole('heading',{name:'스노우드롭',exact:true}).waitFor();
  assert.equal(await mobile.locator('html').getAttribute('data-theme'),'dark');
  assert.equal(await mobile.locator('body').evaluate(element=>getComputedStyle(element).backgroundColor),'rgb(22, 23, 29)');
  await mobile.screenshot({path:shots+'/home-dark-mobile.png'});
  await mobile.locator('.channel-tabs').getByRole('link',{name:'갤러리',exact:true}).click();
  await mobile.waitForURL('**/#/home/gallery');
  await mobile.locator('.channel-tabs').getByRole('link',{name:'피드',exact:true}).click();
  await mobile.waitForURL('**/#/home/feed');
  await mobile.getByRole('link',{name:'내 정보',exact:true}).last().click();
  await mobile.getByText('환경설정',{exact:true}).click();
  await mobile.getByLabel('화면 모드').selectOption('light');
  await mobile.getByLabel('글자 크기').selectOption('largest');
  await mobile.getByRole('button',{name:'설정 저장'}).click();
  assert.equal(await mobile.locator('html').getAttribute('data-theme'),'light');
  assert.equal(await mobile.locator('html').getAttribute('data-size'),'largest');
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.deepEqual(errors,[]);
  await mobile.screenshot({path:shots+'/preferences-mobile.png'});
  await mobile.route('**/api/catalog/options',route=>route.fulfill({json:{genres:['인디 록'],moods:['경쾌한']}}));
  await mobile.route('**/api/catalog?*',route=>{
    const query=new URL(route.request().url()).searchParams;
    const song={id:7,title:'테스트 곡',artist:'테스트 밴드',metadata:{genres:['인디 록'],parts:['드럼']}};
    const items=query.get('q')==='검색 결과 없음'?[]:[song];
    return route.fulfill({json:{items,total:items.length,next:null}});
  });
  await mobile.getByRole('link',{name:'선곡',exact:true}).last().click();
  await mobile.getByRole('heading',{name:'테스트 곡',exact:true}).waitFor();
  const query=mobile.getByRole('searchbox',{name:'곡 또는 아티스트'});
  await query.fill('검색 결과 없음');
  await mobile.getByText('조건에 맞는 곡이 없습니다.',{exact:false}).waitFor();
  await mobile.getByRole('button',{name:'필터 초기화'}).click();
  await mobile.getByRole('heading',{name:'테스트 곡',exact:true}).waitFor();
  const staffMobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,storageState:await admin.storageState()});
  await staffMobile.goto(origin+'/#/admin');
  await staffMobile.getByRole('heading',{name:'가입 신청과 회원'}).waitFor();
  await staffMobile.getByText('디자인 검증 회원',{exact:true}).waitFor();
  await staffMobile.getByRole('navigation',{name:'운영 메뉴'}).getByRole('link',{name:'합주 편성'}).click();
  await staffMobile.getByRole('heading',{name:'합주 편성'}).waitFor();
  await staffMobile.getByRole('button',{name:'자동 채우기 미리보기'}).waitFor();
  assert.ok(await staffMobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await staffMobile.screenshot({path:shots+'/admin-mobile.png'});
  await staffMobile.getByRole('navigation',{name:'운영 메뉴'}).getByRole('link',{name:'장부'}).click();
  await staffMobile.getByRole('heading',{name:'장부'}).waitFor();
  await staffMobile.getByLabel('날짜').fill('2026-12-08');
  await staffMobile.getByLabel('내용').fill('관리 화면 검증');
  await staffMobile.getByLabel('금액 (지출은 음수)').fill('-1000');
  await staffMobile.getByRole('button',{name:'장부 기록'}).click();
  await staffMobile.getByText('관리 화면 검증',{exact:false}).waitFor();
  await staffMobile.close();
  console.log('Browser passed: recruitment → application → approval, channel prefetch and scroll, theme/text settings.');
} finally {
  await admin.dispose();
  await browser.close();
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
}
