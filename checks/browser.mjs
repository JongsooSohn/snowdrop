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
  await desktop.goto(origin+'/#/login');
  await desktop.getByRole('heading',{name:'로그인'}).waitFor();
  await desktop.getByRole('link',{name:'본문으로 건너뛰기'}).press('Enter');
  assert.equal(new URL(desktop.url()).hash,'#/login');
  assert.ok(await desktop.locator('main').evaluate(m=>document.activeElement===m));
  await desktop.getByRole('link',{name:'비밀번호를 잊으셨나요?'}).click();
  await desktop.getByRole('heading',{name:'비밀번호 재설정'}).waitFor();
  await desktop.goto(origin+'/#/invite/'+'a'.repeat(64));
  await desktop.getByRole('heading',{name:'운영진 계정 활성화'}).waitFor();
  assert.equal(new URL(desktop.url()).hash,'#/apply');
  await desktop.getByRole('link',{name:'이미 신청하셨나요? 로그인'}).click();
  await desktop.getByRole('heading',{name:'운영진 계정 활성화'}).waitFor();
  assert.equal(new URL(desktop.url()).hash,'#/login');
  await desktop.close();

  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'light'});
  async function navigate(label){
    await mobile.locator('.site-menu .menu-trigger').click();
    await mobile.locator('.site-menu nav').getByRole('link',{name:label,exact:true}).click();
  }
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
  assert.equal(await mobile.getByLabel('활동 기간').isVisible(),false);
  await mobile.getByLabel('밴드 활동 경험').selectOption('yes');
  await mobile.getByLabel('활동 기간').waitFor();
  await mobile.getByLabel('밴드 활동 경험').selectOption('no');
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
  const makePhoto=async(width,height,type='image/webp')=>Buffer.from(await mobile.evaluate(async({width,height,type})=>{
    const img=new Image();img.src='/band.webp';await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    canvas.getContext('2d').drawImage(img,0,0,width,height);
    return canvas.toDataURL(type,.9).split(',')[1];
  },{width,height,type}),'base64');
  const firstPhoto=await makePhoto(900,600);
  const largePhoto=await makePhoto(2160,1440);
  const oversized=await admin.post('/api/feed/'+feed,{data:{text:'크기 제한',file:{
    name:'large.webp',mime:'image/webp',data:largePhoto.toString('base64')
  }}});
  assert.equal(oversized.status(),413);
  await post('/feed/'+feed,{text:'다음 합주 때는 엔딩부터 맞춰봐요.',file:{name:'합주 사진',mime:'image/webp',data:firstPhoto.toString('base64')}});
  const prefetched=mobile.waitForRequest(req=>req.url().includes('/api/feed/'+feed+'?')&&new URL(req.url()).searchParams.has('before'));
  await mobile.goto(origin+'/#/channels/'+team);
  await mobile.getByRole('heading',{name:'어라운드',exact:true}).waitFor();
  await mobile.getByRole('link',{name:'팀 일정',exact:true}).waitFor();
  await mobile.getByText('다음 합주 때는 엔딩부터 맞춰봐요.').waitFor();
  await prefetched;
  await mobile.getByRole('img',{name:'합주 사진'}).waitFor();
  assert.equal(await mobile.locator('.channel-banner').count(),0);
  assert.equal(await mobile.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await mobile.getByRole('link',{name:'곡 제안'}).getAttribute('href'),'#/songs/share/'+feed);
  await mobile.screenshot({path:shots+'/team-mobile.png',animations:'disabled'});
  const topPost=mobile.locator('#feed-results article').first();
  await topPost.getByRole('button',{name:'댓글 0'}).click();
  await topPost.getByRole('textbox',{name:'댓글'}).fill('합주에서 만나요!');
  await topPost.getByRole('button',{name:'등록'}).click();
  await topPost.locator('.comment-list').getByText('합주에서 만나요!',{exact:true}).waitFor();
  await topPost.getByRole('button',{name:'댓글 1',exact:true}).click();
  await topPost.locator('.comment-preview').getByText('합주에서 만나요!',{exact:false}).waitFor();
  assert.equal(await mobile.locator('.member-dock,.channel-title').count(),0);
  await mobile.getByRole('link',{name:'채팅',exact:true}).click();
  async function checkChatFit(page){
    await page.waitForFunction(()=>{
      const bottom=document.querySelector('.chat-form')?.getBoundingClientRect().bottom;
      return bottom<=visualViewport.height && visualViewport.height-bottom<26;
    },null,{timeout:5000});
    const history=await page.locator('.chat-scroll').boundingBox();
    const composer=await page.locator('.chat-form').boundingBox();
    assert.ok(history.height>70 && Math.abs(history.y+history.height-composer.y)<1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),'Only chat history should scroll');
    return history.height;
  }
  const dialog=mobile.locator('form[data-form="chat"]');
  const phoneHeight=await checkChatFit(mobile);
  await dialog.getByLabel('메시지',{exact:true}).focus();
  await mobile.setViewportSize({width:390,height:430});
  assert.ok(await checkChatFit(mobile)<phoneHeight-300);
  await mobile.setViewportSize({width:390,height:844});
  await checkChatFit(mobile);
  await dialog.getByRole('button',{name:'전송'}).click();
  await dialog.getByText('내용을 입력하거나 첨부 파일을 선택해 주세요.').waitFor();
  await dialog.getByLabel('메시지').fill('다음 주 선곡 의견을 받습니다.');
  const sharingHint=dialog.getByText('채팅과 피드에 공유',{exact:true});
  await sharingHint.waitFor({state:'hidden'});
  await dialog.getByLabel('피드로 보내기').check();
  await sharingHint.waitFor({state:'visible'});
  await dialog.getByRole('alert').waitFor({state:'hidden'});
  assert.equal(await dialog.locator('input[type=file]:visible').count(),0);
  const plus=dialog.getByRole('button',{name:'첨부 메뉴'});
  const beforeTools=await plus.boundingBox();
  await plus.click();
  const tray=dialog.locator('#chat-tools');
  await tray.getByRole('button',{name:'투표',exact:true}).waitFor();
  const placement=await tray.evaluate(el=>{
    const sheet=el.firstElementChild;
    return {top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,
      easing:getComputedStyle(sheet).transitionTimingFunction};
  });
  assert.ok(placement.top<placement.bottom&&placement.bottom<=beforeTools.y+1);
  assert.match(placement.easing,/cubic-bezier/);
  assert.equal(await plus.getAttribute('aria-expanded'),'true');
  assert.equal(await tray.getByRole('button',{name:'GIF',exact:true}).count(),0);
  assert.ok(Math.abs((await plus.boundingBox()).y-beforeTools.y)<1);
  await tray.getByRole('button',{name:'투표',exact:true}).click();
  const chatPoll=mobile.getByRole('dialog',{name:'새 투표 만들기'});
  await chatPoll.getByRole('button',{name:'닫기'}).click();
  assert.equal(await dialog.getByLabel('메시지',{exact:true}).inputValue(),'다음 주 선곡 의견을 받습니다.');
  await mobile.emulateMedia({reducedMotion:'reduce'});
  await plus.click();
  assert.equal(await tray.locator('.chat-tool-sheet').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
  await mobile.keyboard.press('Escape');
  assert.equal(await tray.evaluate(el=>el.inert),true);
  await mobile.emulateMedia({reducedMotion:'no-preference'});
  const pick=async(label,files)=>{
    await plus.click();
    const chooser=mobile.waitForEvent('filechooser');
    await dialog.getByRole('button',{name:label,exact:true}).click();
    await (await chooser).setFiles(files);
  };
  const upload=dialog.locator('[data-picker=visual]');
  const stagePhoto=await readFile('web/channel-cover.webp'),roomPhoto=await readFile('web/daylight.webp');
  await pick('사진·동영상',[{name:'기타.webp',mimeType:'image/webp',buffer:largePhoto},{name:'무대.webp',mimeType:'image/webp',buffer:stagePhoto}]);
  await upload.setInputFiles({name:'합주실.webp',mimeType:'image/webp',buffer:roomPhoto});
  await dialog.getByRole('button',{name:'무대.webp 제외'}).click();
  await upload.setInputFiles({name:'무대.webp',mimeType:'image/webp',buffer:stagePhoto});
  assert.equal(await dialog.locator('.upload-preview li').count(),3);
  await mobile.screenshot({path:shots+'/compose-mobile.png',animations:'disabled'});
  let releaseParts;
  const uploadGate=new Promise(resolve=>{releaseParts=resolve;});
  await mobile.route('**/api/albums/*/data/**',async route=>{await uploadGate;await route.continue().catch(()=>{});});
  await dialog.getByRole('button',{name:'전송'}).click();
  await mobile.locator('#album-outbox progress').waitFor();
  await mobile.getByRole('button',{name:'전송 취소'}).waitFor();
  await sharingHint.waitFor({state:'hidden'});
  const chatInput=dialog.getByLabel('메시지',{exact:true});
  await chatInput.fill('사진 업로드 중에도 대화합니다');
  for(const flags of [{isComposing:true},{keyCode:229},{repeat:true}]){
    await chatInput.evaluate((el,flags)=>el.dispatchEvent(new KeyboardEvent('keydown',{
      key:'Enter',code:'Enter',bubbles:true,cancelable:true,...flags
    })),flags);
  }
  await chatInput.press('Shift+Enter');
  await chatInput.pressSequentially('OK');
  const multiline='사진 업로드 중에도 대화합니다\nOK';
  assert.equal(await chatInput.inputValue(),multiline);
  await chatInput.press('Enter');
  const sentText=mobile.locator('#chat-log .outgoing .chat-bubble p').filter({hasText:'사진 업로드 중에도 대화합니다'});
  await sentText.waitFor();
  assert.equal(await sentText.textContent(),multiline);
  await mobile.waitForFunction(()=>!document.querySelector('.chat-entry textarea').readOnly);
  assert.ok(await chatInput.evaluate(el=>document.activeElement===el && el.value===''));
  await mobile.reload();
  await mobile.locator('#album-outbox progress').waitFor();
  releaseParts();
  const sentAlbum=mobile.locator('#chat-log .outgoing').filter({hasText:'다음 주 선곡 의견을 받습니다.'});
  await sentAlbum.waitFor();
  assert.equal(await sentAlbum.locator('img.post-media').count(),3);
  const storedSize=img=>img.evaluate(async el=>{
    const saved=new Image();saved.src=el.dataset.original;await saved.decode();
    return [saved.naturalWidth,saved.naturalHeight];
  });
  assert.deepEqual(await storedSize(sentAlbum.getByRole('img',{name:'기타.webp',exact:true})),[1080,720]);
  await post('/chat/'+feed,{text:'받은 메시지 확인'});
  const incoming=mobile.locator('#chat-log .incoming').filter({hasText:'받은 메시지 확인'});
  await incoming.waitFor();
  const incomingBox=await incoming.locator('.chat-bubble').boundingBox();
  const outgoingBox=await sentAlbum.locator('.chat-bubble').boundingBox();
  assert.ok(incomingBox.x<outgoingBox.x);
  // The latest album stays in view when the keyboard shrinks the message area.
  await mobile.setViewportSize({width:390,height:380});
  await checkChatFit(mobile);
  await mobile.waitForFunction(()=>{
    const list=document.querySelector('.chat-scroll');
    return list.scrollHeight>list.clientHeight+80 && list.scrollHeight-list.clientHeight-list.scrollTop<=1;
  },null,{timeout:5000});
  const historyList=mobile.locator('.chat-scroll');
  await historyList.evaluate(el=>new Promise(resolve=>{
    el.addEventListener('scroll',()=>resolve(),{once:true});
    el.scrollTop=0;
  }));
  await mobile.setViewportSize({width:390,height:340});
  await checkChatFit(mobile);
  assert.equal(await historyList.evaluate(el=>el.scrollTop),0,'Preserve older messages while reading');
  await mobile.setViewportSize({width:390,height:844});
  await checkChatFit(mobile);
  assert.equal(await dialog.getByLabel('피드로 보내기').isChecked(),false);
  await dialog.getByLabel('메시지',{exact:true}).fill('합주 자료');
  await plus.click();
  await dialog.getByRole('button',{name:'이모티콘',exact:true}).click();
  await dialog.getByRole('button',{name:'기타',exact:true}).click();
  assert.equal(await dialog.getByLabel('메시지',{exact:true}).inputValue(),'합주 자료🎸');
  const fileBytes=Buffer.from('setlist');
  await pick('파일',{name:'합주.txt',mimeType:'text/plain',buffer:fileBytes});
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64');
  await pick('사진·동영상',[{name:'무대.gif',mimeType:'image/gif',buffer:gif},
    {name:'세로.jpg',mimeType:'image/jpeg',buffer:await makePhoto(1200,1600,'image/jpeg')}]);
  await chatInput.focus();
  await chatInput.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{
    inputType:'insertLineBreak',bubbles:true,cancelable:true
  })));
  const mixed=mobile.locator('#chat-log .outgoing').filter({hasText:'합주 자료🎸'});
  await mixed.getByRole('img',{name:'무대.gif'}).waitFor();
  assert.deepEqual(await storedSize(mixed.getByRole('img',{name:'세로.jpg'})),[810,1080]);
  const fileUrl=await mixed.getByRole('link',{name:/합주.txt/}).getAttribute('href');
  const download=await mobile.request.get(origin+fileUrl);
  assert.match(download.headers()['content-disposition'],/^attachment/);
  assert.deepEqual(await download.body(),fileBytes);
  const teamGallery=await (await mobile.request.get(origin+'/api/channels/'+team+'/gallery')).json();
  assert.ok(teamGallery.items.some(x=>x.name==='무대.gif'));
  assert.ok(!teamGallery.items.some(x=>x.name==='합주.txt'));
  const receiver=await browser.newPage({storageState:await admin.storageState()});
  await receiver.goto(origin+'/#/channels/'+team+'/chat');
  await receiver.locator('.incoming').getByText('합주 자료🎸',{exact:true}).waitFor();
  await receiver.close();
  await mobile.screenshot({path:shots+'/chat-bubbles-mobile.png',animations:'disabled'});
  await mobile.getByRole('link',{name:'피드',exact:true}).click();
  await mobile.locator('#feed-results').getByText('다음 주 선곡 의견을 받습니다.',{exact:true}).waitFor();
  const album=mobile.locator('#feed-results article').first();
  assert.equal(await album.locator('.post-album .photo-open').count(),3);
  const postId=(await album.getAttribute('id')).slice(5);
  for(let i=1;i<=26;i++)await post('/posts/'+postId+'/reply',{text:'리허설 메모 '+i});
  await mobile.reload();
  await album.locator('.comment-preview').getByText(/리허설 메모 26/).waitFor();
  assert.equal(await album.locator('.post-text').evaluate(el=>getComputedStyle(el).fontSize),'14px');
  await mobile.screenshot({path:shots+'/album-mobile.png',animations:'disabled'});
  const rail=album.locator('.post-album.is-multiple');
  const bounds=await rail.evaluate(el=>{
    el.scrollIntoView({block:'center'});
    const box=el.getBoundingClientRect();
    return {x:Math.floor(box.left+box.width/2),y:Math.floor(box.top+box.height/2),max:el.scrollWidth-el.clientWidth};
  });
  assert.ok(bounds.max>100);
  const touch=await mobile.context().newCDPSession(mobile);
  async function slide(dx,dy){
    const dispatch=(type,points)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    await dispatch('touchStart',[{x:bounds.x,y:bounds.y}]);
    for(let i=1;i<=8;i++)await dispatch('touchMove',[{x:bounds.x+dx*i/8,y:bounds.y+dy*i/8}]);
    await dispatch('touchEnd',[]);
  }
  const near=async value=>mobile.waitForFunction(({id,value})=>{
    const row=document.querySelector('#post-'+id+' .post-album');
    return Math.abs(row.scrollLeft-value)<2;
  },{id:postId,value});
  await slide(-110,3);
  await near(bounds.max/2);
  await slide(-115,2);
  await near(bounds.max);
  assert.equal(await mobile.locator('.photo-viewer[open]').count(),0);
  for(let i=0;i<2;i++){
    await mobile.mouse.move(bounds.x,bounds.y);
    await mobile.mouse.down();
    await mobile.mouse.move(bounds.x+135,bounds.y+2,{steps:12});
    await mobile.mouse.up();
    if(i===0)await near(bounds.max/2);
  }
  await near(0);
  const scrollBefore=await mobile.evaluate(()=>window.scrollY);
  await slide(2,-110);
  await mobile.waitForFunction(y=>window.scrollY>y+35,scrollBefore);
  await near(0);
  assert.equal(await mobile.locator('.photo-viewer[open]').count(),0);
  await album.getByRole('button',{name:'기타.webp 크게 보기',exact:true}).tap();
  const viewer=mobile.getByRole('dialog',{name:'사진 크게 보기'});
  await viewer.getByRole('button',{name:'다음 사진'}).click();
  await viewer.getByRole('img',{name:'합주실.webp'}).waitFor();
  const viewerImage=viewer.getByRole('img');
  await viewerImage.click();
  assert.ok(await viewer.isVisible());
  await mobile.mouse.wheel(0,110);
  await viewer.getByRole('img',{name:'무대.webp'}).waitFor();
  await mobile.mouse.wheel(-110,0);
  await viewer.getByRole('img',{name:'합주실.webp'}).waitFor();
  async function viewerDrag(locator,dx,dy){
    const box=await locator.boundingBox();
    const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
    const dispatch=(type,points)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    await dispatch('touchStart',[{x,y}]);
    for(let i=1;i<=6;i++)await dispatch('touchMove',[{x:x+dx*i/6,y:y+dy*i/6}]);
    await dispatch('touchEnd',[]);
  }
  await viewerDrag(viewerImage,95,2);
  await viewer.getByRole('img',{name:'기타.webp'}).waitFor();
  const handle=viewer.getByRole('button',{name:'아래로 끌어 닫기'});
  await viewerDrag(handle,0,12);
  assert.ok(await viewer.isVisible());
  await viewerDrag(handle,0,50);
  await viewer.waitFor({state:'hidden'});
  await touch.detach();
  await album.getByRole('button',{name:'기타.webp 크게 보기',exact:true}).tap();
  await viewer.locator('.photo-stage').click({position:{x:4,y:4}});
  await viewer.waitFor({state:'hidden'});
  await album.getByRole('button',{name:'기타.webp 크게 보기',exact:true}).tap();
  await viewer.press('Escape');
  await viewer.waitFor({state:'hidden'});
  await album.getByRole('button',{name:'댓글 26개 전체보기'}).click();
  await album.locator('.comment-list').getByText('리허설 메모 26',{exact:true}).waitFor();
  assert.equal(await album.locator('.comment-row').count(),24);
  await album.getByRole('button',{name:'이전 댓글 보기'}).click();
  await album.locator('.comment-list').getByText('리허설 메모 1',{exact:true}).waitFor();
  assert.equal(await album.locator('.comment-row').count(),26);
  await album.getByRole('button',{name:'댓글 26',exact:true}).click();
  const wide=await browser.newPage({viewport:{width:1366,height:900},storageState:await mobile.context().storageState()});
  await wide.goto(origin+'/#/channels/'+team);
  await wide.getByText('다음 주 선곡 의견을 받습니다.',{exact:true}).waitFor();
  async function checkRail(page){
    const nav=page.getByRole('navigation',{name:'주 메뉴',exact:true});
    await nav.waitFor();
    assert.equal(await page.locator('.menu-trigger').isVisible(),false);
    const rail=await nav.boundingBox(),body=await page.locator('#main').boundingBox();
    assert.ok(rail.width>120&&rail.x+rail.width<=body.x,'Menu should be left of the content');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No page overflow');
    assert.equal(await nav.locator('[aria-current=page]').count(),1);
  }
  async function checkFeedPhotoScale(scale){
    for(const name of ['합주 사진','기타.webp']){
      const frame=await wide.getByRole('img',{name,exact:true}).evaluate(async img=>{
        await img.decode();
        const post=img.closest('article');
        const content=post.querySelector('.post-text').getBoundingClientRect().width;
        const {width,height}=img.getBoundingClientRect();
        return {width,height,content};
      });
      // Both 3:2 fixtures fit the content width at these viewport sizes.
      assert.ok(Math.abs(frame.height-frame.content*2/3*scale)<1,name+' height '+JSON.stringify(frame));
      assert.ok(Math.abs(frame.width-frame.height*1.5)<1,name+' keeps its aspect ratio');
    }
  }
  await checkRail(wide);
  await checkFeedPhotoScale(.36);
  await wide.screenshot({path:shots+'/team-desktop.png',animations:'disabled'});
  const wideAlbum=wide.locator('#post-'+postId);
  await wideAlbum.getByRole('button',{name:'합주실.webp 크게 보기'}).click();
  const wideViewer=wide.locator('.photo-viewer[open]');
  await wideViewer.getByRole('img',{name:'합주실.webp'}).waitFor();
  const bar=await wideViewer.locator('.photo-handle').boundingBox();
  await wide.mouse.move(bar.x+bar.width/2,bar.y+10);
  await wide.mouse.down();
  await wide.mouse.move(bar.x+bar.width/2,bar.y+68,{steps:6});
  await wide.mouse.up();
  await wideViewer.waitFor({state:'hidden'});
  const primary=wide.getByRole('navigation',{name:'주 메뉴',exact:true});
  await wide.setViewportSize({width:768,height:1024});
  await checkFeedPhotoScale(1);
  await wide.evaluate(()=>window.scrollTo(0,420));
  await checkRail(wide);
  assert.ok((await primary.boundingBox()).y<125);
  await wide.screenshot({path:shots+'/team-tablet.png',animations:'disabled'});
  // Tab containers can be mounted empty or replaced during the async route change.
  // Wait for layout and take the measurement in the same animation frame.
  async function renderedEdges(selector){
    const measurement=await wide.waitForFunction(selector=>{
      const element=document.querySelector(selector);
      if(!element||getComputedStyle(element).visibility!=='visible')return false;
      const {x,width,height}=element.getBoundingClientRect();
      return width>0&&height>0?{x,width}:false;
    },selector);
    try{return await measurement.jsonValue();}
    finally{await measurement.dispose();}
  }
  // Compare rendered content edges with the member timetable, including wide screens.
  for(const width of [768,1366]){
    await wide.setViewportSize({width,height:900});
    await primary.getByRole('link',{name:'합주 시간표',exact:true}).click();
    await wide.locator('#calendar .calendar-nav').waitFor();
    const schedule=await renderedEdges('#calendar');
    await wide.goto(origin+'/#/channels/'+team);
    const tabs=wide.getByRole('navigation',{name:'채널 메뉴'});
    for(const [label,selector] of [['피드','.timeline'],['갤러리','#gallery'],['팀 일정','#channel-content .calendar-grid'],['투표','#channel-content>.stack'],['채팅','.chat-pane']]){
      await tabs.getByRole('link',{name:label,exact:true}).click();
      if(label==='갤러리')await wide.locator('#gallery .gallery-item').first().waitFor();
      const box=await renderedEdges(selector);
      assert.ok(Math.abs(box.x-schedule.x)<1 && Math.abs(box.width-schedule.width)<1,label+' edges at '+width);
    }
    const initialHeight=await checkChatFit(wide);
    await wide.setViewportSize({width,height:1180});
    assert.ok(Math.abs(await checkChatFit(wide)-initialHeight-280)<2);
  }
  await wide.setViewportSize({width:768,height:1024});
  await primary.getByRole('link',{name:'전체 피드'}).click();
  await wide.getByRole('heading',{name:'전체 피드'}).waitFor();
  await wide.getByRole('link',{name:'채팅',exact:true}).click();
  const draft=wide.getByRole('textbox',{name:'메시지',exact:true});
  await draft.fill('회전해도 남아야 하는 메시지');
  await wide.setViewportSize({width:599,height:844});
  await primary.waitFor({state:'hidden'});
  await wide.locator('.menu-trigger').click();
  await primary.waitFor();
  await wide.setViewportSize({width:600,height:900});
  await checkRail(wide);
  await wide.setViewportSize({width:390,height:844});
  await primary.waitFor({state:'hidden'});
  await checkChatFit(wide);
  assert.equal(await draft.inputValue(),'회전해도 남아야 하는 메시지');
  await wide.close();
  await mobile.locator('#next').scrollIntoViewIfNeeded();
  await mobile.getByText('합주 이야기 1',{exact:true}).waitFor();
  const mainFeed=session.channels.find(c=>c.kind==='main').feeds[0].id;
  const landscape=await mobile.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=450;canvas.height=300;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await post('/feed/'+mainFeed,{text:'가로 사진 크기 확인',file:{name:'가로 합주 사진',mime:'image/png',data:landscape}});
  const portrait=await mobile.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=300;canvas.height=450;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await post('/feed/'+mainFeed,{text:'여러 장 가로 스크롤 검증',files:Array.from({length:4},(_,i)=>({
    name:'연속 사진 '+(i+1),mime:'image/png',data:landscape
  }))});
  await post('/feed/'+mainFeed,{text:'사진 묶음 크롭 검증',files:[{name:'묶음 세로',mime:'image/png',data:portrait},{name:'묶음 가로',mime:'image/png',data:landscape}]});
  await post('/feed/'+mainFeed,{text:'이번 주 합주 사진입니다. 모두 수고하셨어요!',file:{name:'합주 기록',mime:'image/png',data:portrait}});
  await navigate('전체 피드');
  await mobile.getByRole('heading',{name:'메인 채널',exact:true}).waitFor();
  assert.equal(await mobile.locator('html').getAttribute('data-theme'),'light');
  assert.equal(await mobile.locator('body').evaluate(element=>getComputedStyle(element).backgroundColor),'rgb(255, 255, 255)');
  await mobile.getByText('이번 주 합주 사진입니다. 모두 수고하셨어요!',{exact:true}).waitFor();
  const thumbnail=async name=>mobile.getByRole('img',{name,exact:true}).evaluate(async img=>{
    await img.decode();
    return {width:img.width,height:img.height,available:img.closest('.post-album').clientWidth,fit:getComputedStyle(img).objectFit,position:getComputedStyle(img).objectPosition};
  });
  const landscapeBox=await thumbnail('가로 합주 사진');
  const portraitBox=await thumbnail('합주 기록');
  assert.ok(Math.abs(landscapeBox.height-landscapeBox.available*2/3)<=1);
  assert.ok(Math.abs(portraitBox.height-portraitBox.available*4/3)<=1);
  assert.equal(portraitBox.fit,'cover');
  assert.equal(portraitBox.position,'50% 0%');
  const setPortrait=await thumbnail('묶음 세로'),setLandscape=await thumbnail('묶음 가로');
  assert.ok(Math.abs(setPortrait.height-setPortrait.width*4/3)<=1);
  assert.equal(setPortrait.height,setLandscape.height);
  assert.equal(setPortrait.width,setLandscape.width);
  assert.equal(setLandscape.fit,'cover');
  await mobile.setViewportSize({width:1366,height:900});
  const desktopLandscape=await thumbnail('가로 합주 사진');
  for(const name of ['합주 기록','묶음 세로','묶음 가로','가로 합주 사진']){
    const frame=await thumbnail(name);
    assert.ok(Math.abs(frame.height-desktopLandscape.height)<=1,name+' shares the desktop height');
    if(name==='합주 기록'||name==='묶음 세로'){
      assert.equal(frame.width,frame.height);
      assert.equal(frame.position,'50% 0%');
      assert.equal(frame.fit,'cover');
    }else assert.ok(Math.abs(frame.width-frame.height*1.5)<=1);
    const offset=await mobile.getByRole('img',{name,exact:true}).evaluate(img=>{
      const rail=img.closest('.post-album');
      const text=rail.closest('article').querySelector('.post-text');
      return rail.getBoundingClientRect().left-text.getBoundingClientRect().left;
    });
    assert.ok(Math.abs(offset)<1,name+' aligns with the text');
  }
  async function checkPhotoRow(name,overflow){
    const row=mobile.locator('.post-album').filter({has:mobile.getByRole('img',{name,exact:true})});
    await row.scrollIntoViewIfNeeded();
    const result=await row.evaluate(async rail=>{
      await Promise.all(Array.from(rail.querySelectorAll('img'),img=>img.decode()));
      const photos=Array.from(rail.children,button=>button.getBoundingClientRect());
      const gap=parseFloat(getComputedStyle(rail).columnGap);
      const text=rail.closest('article').querySelector('.post-text').getBoundingClientRect();
      const adjacent=photos.every((box,i)=>!i||(Math.abs(box.top-photos[0].top)<1&&
        Math.abs(box.left-photos[i-1].right-gap)<1&&Math.abs(box.height-photos[0].height)<1));
      return {adjacent,gap,fullWidth:Math.abs(rail.clientWidth-text.width)<1,
        overflow:rail.scrollWidth>rail.clientWidth+1,scroll:getComputedStyle(rail).overflowX};
    });
    assert.ok(result.adjacent&&result.fullWidth&&result.gap>0&&result.gap<16,JSON.stringify(result));
    assert.equal(result.overflow,overflow,name);
    assert.equal(result.scroll,'auto');
    if(overflow){
      await row.evaluate(el=>el.scrollTo({left:el.scrollWidth,behavior:'instant'}));
      assert.ok(await row.evaluate(el=>el.scrollLeft>0&&el.lastElementChild.getBoundingClientRect().right<=el.getBoundingClientRect().right+1));
    }
  }
  await checkPhotoRow('묶음 세로',false);
  await checkPhotoRow('연속 사진 1',true);
  await mobile.setViewportSize({width:390,height:844});
  console.log('Photo sizes verified: desktop single-row albums with conditional overflow, mobile shared frames.');
  await mobile.getByRole('link',{name:'동호회 일정',exact:true}).waitFor();
  await mobile.locator('.site-menu .menu-trigger').click();
  const menu=mobile.getByRole('navigation',{name:'주 메뉴'});
  assert.equal((await menu.locator('[aria-current=page]').innerText()).trim(),'전체 피드');
  assert.equal(await menu.getByRole('link',{name:'운영 관리'}).count(),0);
  await menu.getByRole('group',{name:'내 팀'}).getByRole('link',{name:'어라운드'}).waitFor();
  await menu.getByRole('group',{name:'합주 준비'}).getByRole('link',{name:'합주 시간표'}).waitFor();
  await mobile.screenshot({path:shots+'/member-menu.png',animations:'disabled'});
  await mobile.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
  await mobile.getByRole('button',{name:'합주 기록 크게 보기',exact:true}).click();
  await viewer.getByRole('img').evaluate(img=>img.decode());
  const original=await viewer.getByRole('img').boundingBox();
  assert.ok(Math.abs(original.height/original.width-1.5)<.02);
  await viewer.press('Escape');
  await viewer.waitFor({state:'hidden'});
  await mobile.getByText('다음 주 선곡 의견을 받습니다.',{exact:true}).waitFor();
  await mobile.screenshot({path:shots+'/home-light-mobile.png',animations:'disabled'});
  await mobile.locator('.channel-tabs').getByRole('link',{name:'갤러리',exact:true}).click();
  await mobile.waitForURL('**/#/home/gallery');
  await mobile.locator('.channel-tabs').getByRole('link',{name:'피드',exact:true}).click();
  await mobile.waitForURL('**/#/home/feed');
  await navigate('내 정보·설정');
  await mobile.getByText('환경설정',{exact:true}).click();
  const palette=()=>mobile.evaluate(()=>{
    const style=getComputedStyle(document.body);
    return [style.backgroundColor,style.color,style.colorScheme];
  });
  assert.equal((await palette())[0],'rgb(255, 255, 255)');
  const themeChoice=name=>mobile.getByRole('radio',{name,exact:true});
  assert.ok(await themeChoice('화이트').isChecked());
  for(const [name,color] of [['샌드','rgb(250, 246, 239)'],['로즈','rgb(255, 246, 247)'],['시스템','rgb(255, 255, 255)'],['스카이','rgb(243, 247, 255)']]){
    await themeChoice(name).check();
    assert.equal((await palette())[0],color);
  }
  await mobile.getByRole('button',{name:'설정 저장'}).click();
  await mobile.getByText('화면 설정을 저장했습니다.').waitFor();
  await mobile.reload();
  await mobile.getByText('환경설정',{exact:true}).click();
  assert.ok(await themeChoice('스카이').isChecked());
  await themeChoice('차콜').check();
  await mobile.getByRole('button',{name:'설정 저장'}).click();
  await mobile.getByText('화면 설정을 저장했습니다.').waitFor();
  const darkPalette=await palette();
  assert.equal(darkPalette[2],'dark');
  assert.equal(darkPalette[0],'rgb(20, 21, 25)');
  await navigate('전체 피드');
  await mobile.getByRole('heading',{name:'메인 채널'}).waitFor();
  assert.deepEqual(await palette(),darkPalette);
  await navigate('선곡 도우미');
  await mobile.locator('.finder-heading').waitFor();
  assert.deepEqual(await palette(),darkPalette);
  await navigate('내 정보·설정');
  await mobile.getByText('환경설정',{exact:true}).click();
  await themeChoice('화이트').check();
  await mobile.getByLabel('글자 크기').selectOption('largest');
  await mobile.getByRole('button',{name:'설정 저장'}).click();
  assert.equal(await mobile.locator('html').getAttribute('data-theme'),'light');
  assert.equal(await mobile.locator('html').getAttribute('data-size'),'largest');
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.deepEqual(errors,[]);
  await mobile.screenshot({path:shots+'/preferences-mobile.png'});
  const {id:songId}=await post('/songs',{title:'테스트 곡',artist:'테스트 밴드'});
  const sheetLinks=['https://www.akbobada.com/musicDetail.html?musicID=10039','http://www.intermuz.com/shp/Prod/ProdOfMusc?muscId=1002970'];
  const finderQueries=[];
  await mobile.route('**/api/catalog/options',route=>route.fulfill({json:{genres:['인디 록','팝','록','발라드','댄스','재즈','R&B','포크','기타']}}));
  await mobile.route('**/api/catalog?*',route=>{
    const query=new URL(route.request().url()).searchParams;
    finderQueries.push(query);
    if(query.get('q')==='테스트 밴드')return route.fulfill({status:503,json:{error:'unavailable'}});
    const song={id:songId,title:'테스트 곡',artist:'테스트 밴드',metadata:{genres:['인디 록'],parts:['드럼'],sources:sheetLinks.map(url=>({url}))}};
    const items=query.get('q')==='검색 결과 없음'?[]:[song];
    return route.fulfill({json:{items,total:items.length,next:null}});
  });
  await navigate('선곡 도우미');
  await mobile.getByRole('heading',{name:'테스트 곡',exact:true}).waitFor();
  const finderForm=mobile.locator('.finder-form');
  assert.equal(finderQueries.at(-1).get('baseBand'),'true');
  await finderForm.getByLabel('기본 밴드 편성').uncheck();
  await finderForm.getByRole('button',{name:'여보컬',exact:true}).click();
  await finderForm.getByRole('button',{name:'인디 록',exact:true}).click();
  await finderForm.getByRole('button',{name:'더보기',exact:true}).click();
  await finderForm.getByRole('button',{name:'기타',exact:true}).click();
  await finderForm.getByRole('button',{name:'접기',exact:true}).click();
  await finderForm.locator('[data-filter=keyboard] [data-value=yes]').click();
  await mobile.screenshot({path:shots+'/song-filters.png',animations:'disabled'});
  const filteredRequest=mobile.waitForResponse(r=>r.url().includes('/api/catalog?')&&r.url().includes('keyboard=yes'));
  await finderForm.getByRole('button',{name:'이 조건으로 추천 받기'}).click();
  await filteredRequest;
  await mobile.locator('.finder-results:not([aria-busy]) .finder-track summary').click();
  const applied=finderQueries.at(-1);
  assert.deepEqual(applied.getAll('genre'),['인디 록','기타']);
  assert.equal(applied.get('baseBand'),'false');
  assert.equal(applied.get('vocal'),'female');
  const songLinks=mobile.locator('.finder-track details[open] a');
  await songLinks.first().waitFor();
  assert.deepEqual(await songLinks.evaluateAll(links=>links.map(a=>a.href)),[...sheetLinks,
    'https://www.youtube.com/results?search_query='+encodeURIComponent('테스트 밴드 테스트 곡')]);
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await mobile.screenshot({path:shots+'/song-sources.png',animations:'disabled'});
  const query=mobile.getByRole('searchbox',{name:'곡 또는 아티스트'});
  await query.fill('테스트 밴드');
  await mobile.getByText(/저장된 곡에서 검색 중/).waitFor();
  await mobile.getByRole('heading',{name:'테스트 곡',exact:true}).waitFor();
  await query.fill('검색 결과 없음');
  await mobile.getByText('조건에 맞는 곡이 없습니다.',{exact:false}).waitFor();
  await mobile.getByRole('button',{name:'필터 초기화'}).click();
  await mobile.getByRole('heading',{name:'테스트 곡',exact:true}).waitFor();
  assert.equal(finderQueries.at(-1).get('baseBand'),'true');
  assert.deepEqual(finderQueries.at(-1).getAll('genre'),[]);
  await mobile.getByRole('button',{name:'피드에 제안'}).click();
  const share=mobile.getByRole('dialog',{name:'피드에 곡 제안'});
  await share.getByLabel('게시할 피드').selectOption(String(feed));
  await mobile.screenshot({path:shots+'/song-destination.png',animations:'disabled'});
  await share.getByRole('button',{name:'제안 게시'}).click();
  await mobile.waitForURL('**/#/channels/'+team+'/feed/'+feed);
  await mobile.getByText('이 곡을 합주곡으로 제안합니다.').waitFor();
  const staffMobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,storageState:await admin.storageState()});
  await staffMobile.goto(origin+'/#/admin');
  const directory=staffMobile.getByRole('navigation',{name:'운영 메뉴'});
  await staffMobile.getByRole('heading',{name:'운영 관리',exact:true}).waitFor();
  assert.deepEqual(await directory.getByRole('link').evaluateAll(nodes=>nodes.map(node=>node.textContent.trim())),['가입·회원','팀·채널','소개·모집','합주 편성','곡 관리','회비 관리','입출금 장부']);
  assert.equal(await directory.getByRole('group').count(),3);
  await staffMobile.screenshot({path:shots+'/operations-menu.png',animations:'disabled'});
  await directory.getByRole('link',{name:'가입·회원'}).click();
  await staffMobile.getByRole('heading',{name:'가입·회원'}).waitFor();
  await staffMobile.getByText('디자인 검증 회원',{exact:true}).waitFor();
  await staffMobile.getByRole('link',{name:'운영 관리',exact:true}).click();
  await directory.getByRole('link',{name:'합주 편성'}).click();
  await staffMobile.getByRole('heading',{name:'합주 편성'}).waitFor();
  await staffMobile.getByRole('button',{name:'자동 채우기 미리보기'}).waitFor();
  assert.ok(await staffMobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  const board=staffMobile.getByRole('table',{name:'주간 합주실 배정'});
  await board.waitFor();
  for(const width of [600,768,1024,1280]){
    await staffMobile.setViewportSize({width,height:900});
    await checkRail(staffMobile);
    assert.ok(await board.isVisible());
    if(width===768)await staffMobile.screenshot({path:shots+'/staff-tablet.png',animations:'disabled'});
  }
  await staffMobile.setViewportSize({width:390,height:844});
  await board.getByRole('button',{name:/빈칸에 합주 추가/}).first().click();
  const slot=staffMobile.getByRole('dialog',{name:'빈칸에 합주 추가'});
  await slot.getByLabel('합주 팀').selectOption(String(team));
  await slot.getByRole('button',{name:'합주 저장'}).click();
  await board.getByText('수동 일정').waitFor();
  const {id:partner}=await post('/admin/channels',{name:'도파민즈',kind:'team'});
  const {id:third}=await post('/admin/channels',{name:'모노그램',kind:'team'});
  const memberGet=async path=>{
    const response=await mobile.request.get(origin+'/api'+path);assert.ok(response.ok());return response.json();
  };
  const privateChat=await post('/chat/'+feed,{text:'팀 채팅 전용',file:{mime:'image/webp',name:'채팅 전용 사진',data:firstPhoto.toString('base64')}});
  const gallery=await memberGet('/channels/'+team+'/gallery');
  assert.ok(gallery.items.some(x=>x.post===privateChat.id&&x.chat));
  assert.equal((await memberGet('/messages/'+privateChat.id)).body,'팀 채팅 전용');
  assert.ok((await memberGet('/chat/'+feed)).items.some(x=>x.id===privateChat.id));
  const partnerFeed=(await (await admin.get('/api/session')).json()).channels.find(c=>c.id===partner).feeds[0].id;
  const outside=await post('/chat/'+partnerFeed,{text:'다른 팀 대화',shared:true});
  const sharedMain=await post('/chat/'+mainFeed,{text:'전체 회원 대화',shared:true});
  const poll=await post('/channels/'+team+'/polls',{feed,question:'합주 요일',options:['토','일']});
  const timeline=await memberGet('/timeline');
  assert.equal(timeline.items[0].poll.id,poll.id);
  assert.ok(timeline.items.some(x=>x.id===sharedMain.id));
  assert.ok(!timeline.items.some(x=>[outside.id,privateChat.id].includes(x.id)));
  assert.ok(!(await memberGet('/feed/'+feed)).items.some(x=>x.id===privateChat.id));
  assert.equal((await mobile.request.get(origin+'/api/chat/'+partnerFeed)).status(),403);
  await mobile.goto(origin+'/#/home');
  const ballot=mobile.locator('#post-'+poll.post);
  await ballot.getByRole('radio',{name:/토/}).check();
  await ballot.getByRole('button',{name:'투표 저장'}).click();
  await ballot.getByText('1표',{exact:true}).waitFor();
  await mobile.locator('.site-menu .menu-trigger').click();
  assert.equal(await mobile.locator('.site-menu nav').getByRole('link',{name:'어라운드'}).count(),1);
  assert.equal(await mobile.locator('.site-menu nav').getByRole('link',{name:'도파민즈'}).count(),0);
  await post('/channels/'+partner+'/members',{person:person.id});
  await post('/channels/'+third+'/members',{person:person.id});
  await mobile.reload();
  await mobile.locator('.site-menu .menu-trigger').click();
  for(const name of ['어라운드','도파민즈','모노그램'])await mobile.locator('.site-menu nav').getByRole('link',{name,exact:true}).waitFor();
  const joined=await post('/chat/'+partnerFeed,{text:'가입 후 팀 피드',shared:true});
  const joinedTimeline=await memberGet('/timeline');
  assert.ok(joinedTimeline.items.some(x=>x.id===joined.id));
  assert.ok(!joinedTimeline.items.some(x=>x.id===outside.id));
  await post('/channels/'+partner+'/members',{person:person.id,action:'remove'});
  assert.ok(!(await memberGet('/timeline')).items.some(x=>x.id===joined.id));
  await mobile.goto(origin+'/#/home/chat');
  await mobile.getByRole('button',{name:'첨부 메뉴'}).click();
  await mobile.locator('#chat-tools').getByRole('button',{name:'투표',exact:true}).click();
  await mobile.getByLabel('질문',{exact:true}).fill('다음 전체 합주');
  await mobile.getByLabel('선택지 (줄마다 하나)').fill('토요일\n일요일');
  await mobile.getByRole('button',{name:'투표 열기'}).click();
  await mobile.locator('#chat-log').getByRole('heading',{name:'다음 전체 합주'}).waitFor();
  await mobile.getByRole('link',{name:'피드',exact:true}).click();
  await mobile.locator('#feed-results').getByRole('heading',{name:'다음 전체 합주'}).waitFor();
  for(const [index,channel] of [team,partner,third].entries()){
    await post('/admin/template',{channel,weekday:2,start:1200,priority:index});
    if(index<2)await post('/admin/template',{channel,weekday:3,start:1200,priority:index});
  }
  // The third team shares the member with the first. Preview must flag the overlap.
  await staffMobile.getByRole('button',{name:'자동 채우기 미리보기'}).click();
  await staffMobile.getByText(/같은 회원이 있습니다/).first().waitFor();
  assert.equal(await board.locator('tbody').nth(1).locator('.proposed').count(),2);
  await staffMobile.getByRole('button',{name:'미리보기 닫기'}).click();
  await post('/channels/'+third+'/members',{person:person.id,action:'remove'});
  await staffMobile.getByRole('button',{name:'자동 채우기 미리보기'}).click();
  await board.getByText('편성 예정',{exact:true}).first().waitFor();
  const tuesday=board.locator('tbody').nth(1);
  const wednesday=board.locator('tbody').nth(2);
  assert.equal(await tuesday.locator('.proposed').count(),3);
  assert.equal(await wednesday.locator('.proposed').count(),2);
  assert.equal(await wednesday.locator('tr').nth(1).locator('td').last().locator('.proposed').count(),0);
  await staffMobile.screenshot({path:shots+'/admin-mobile.png',animations:'disabled'});
  await staffMobile.getByRole('button',{name:'편성 적용'}).click();
  await board.getByText('자동 편성',{exact:true}).first().waitFor();
  assert.equal(await board.getByText('수동 일정').count(),1);
  await staffMobile.getByRole('button',{name:'다음 주'}).click();
  await board.getByRole('button',{name:/빈칸에 합주 추가/}).first().waitFor();
  await staffMobile.getByRole('link',{name:'운영 관리',exact:true}).click();
  await directory.getByRole('link',{name:'입출금 장부'}).click();
  await staffMobile.getByRole('heading',{name:'입출금 장부'}).waitFor();
  await staffMobile.getByLabel('날짜').fill('2026-12-08');
  await staffMobile.getByLabel('내용').fill('관리 화면 검증');
  await staffMobile.getByLabel('금액 (지출은 음수)').fill('-1000');
  await staffMobile.getByRole('button',{name:'장부 기록'}).click();
  await staffMobile.getByText('관리 화면 검증',{exact:false}).waitFor();
  await post('/events',{channel:team,title:'곡 확정 검증',day:'2099-11-01',kind:'rehearsal',start:1200,finish:1320,room:'R'});
  await mobile.goto(origin+'/#/songs/share/'+feed);
  await mobile.getByRole('button',{name:'곡 직접 제안'}).click();
  await share.getByLabel('곡 제목',{exact:true}).fill('직접 고른 곡');
  await share.getByLabel('아티스트',{exact:true}).fill('연습 밴드');
  await share.getByRole('button',{name:'제안 게시'}).click();
  await mobile.getByText('직접 고른 곡',{exact:true}).waitFor();
  await mobile.getByRole('link',{name:'투표',exact:true}).click();
  await mobile.getByText('제안곡으로 투표 만들기').click();
  await mobile.getByRole('checkbox',{name:/직접 고른 곡/}).check();
  await mobile.getByRole('checkbox',{name:/테스트 곡/}).check();
  await mobile.getByRole('button',{name:'선곡 투표 시작'}).click();
  await mobile.getByRole('heading',{name:'다음 합주에서 어떤 곡을 연주할까요?'}).waitFor();
  await staffMobile.goto(origin+'/#/channels/'+team+'/polls');
  await staffMobile.getByText('결과 확인 후 연습곡 확정').click();
  await staffMobile.getByLabel('확정할 곡').selectOption('0');
  await staffMobile.getByLabel('키',{exact:true}).fill('D');
  await staffMobile.screenshot({path:shots+'/confirm-track.png',animations:'disabled'});
  staffMobile.once('dialog',d=>d.accept());
  await staffMobile.getByRole('button',{name:'투표 종료 및 연습곡 확정'}).click();
  await staffMobile.getByRole('heading',{name:'연습곡 1곡'}).waitFor();
  assert.equal(await staffMobile.getByRole('link',{name:'팀 채팅',exact:true}).getAttribute('href'),'#/channels/'+team+'/chat');
  const clubEvent=await post('/events',{channel:session.channels.find(c=>c.kind==='main').id,title:'동호회 리허설',day:'2099-11-08',kind:'rehearsal',start:1200,finish:1320,room:'H'});
  await staffMobile.goto(origin+'/#/rehearsal/'+clubEvent.id);
  const clubChat=staffMobile.getByRole('link',{name:'전체 회원 채팅',exact:true});
  await clubChat.waitFor();
  assert.equal(await clubChat.getAttribute('href'),'#/home/chat');
  await staffMobile.close();
  // Interrupt the 44th original once. Verified files must not be sent again.
  const batchTeam=(await post('/admin/channels',{name:'보관 검증팀',kind:'team'})).id;
  await post('/channels/'+batchTeam+'/members',{person:person.id});
  const batchFeed=(await memberGet('/session')).channels.find(c=>c.id===batchTeam).feeds[0].id;
  const counts=new Map();
  await mobile.route('**/api/albums/*/data/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    const parts=path.split('/');
    if(parts.at(-1)==='1'){
      const index=Number(parts.at(-2));
      counts.set(index,(counts.get(index)??0)+1);
      if(index===43&&counts.get(index)===1)return route.fulfill({status:503,json:{error:'재시도 검증'}});
    }
    await route.continue();
  });
  await mobile.goto(origin+'/?batch-test#/channels/'+batchTeam+'/chat');
  await dialog.getByLabel('메시지',{exact:true}).fill('합주 100장 검증');
  const originals=Array.from({length:100},(_,i)=>Buffer.concat([gif.subarray(0,-1),Buffer.from([0x21,0xfe,1,i,0,0x3b])]));
  await dialog.locator('[data-picker=visual]').setInputFiles(originals.map((buffer,i)=>({name:'합주-'+i+'.gif',mimeType:'image/gif',buffer})));
  await dialog.getByText(/갤러리에 저장/).waitFor();
  await dialog.getByLabel('피드로 보내기').check();
  await dialog.getByRole('button',{name:'전송'}).click();
  await mobile.locator('#chat-log').getByText('합주 100장 검증',{exact:true}).waitFor({timeout:90000});
  assert.equal(counts.size,100);
  assert.equal(counts.get(43),2);
  assert.equal([...counts.values()].reduce((x,y)=>x+y,0),101);
  const batch=(await memberGet('/feed/'+batchFeed)).items;
  assert.equal(batch.length,1);
  assert.deepEqual(batch[0].media.map(m=>m.name),Array.from({length:100},(_,i)=>'합주-'+i+'.gif'));
  await post('/channels/'+batchTeam+'/members',{person:person.id,action:'remove'});
  await mobile.goto(origin+'/#/account');await mobile.reload();
  await mobile.getByText('기기에 기록과 원본 100개 저장 완료',{exact:true}).waitFor({timeout:60000});
  await mobile.context().setOffline(true);
  try{
    await mobile.getByRole('link',{name:/보관 검증팀/}).click();
    await mobile.getByRole('button',{name:'기록 백업 다운로드'}).waitFor();
    const checkArchiveSlide=async name=>{
      const slide=mobile.getByRole('img',{name,exact:true});
      await slide.scrollIntoViewIfNeeded();
      await mobile.waitForFunction(name=>document.querySelector('img[alt="'+name+'"]')?.src.startsWith('blob:'),name,{timeout:10000});
      assert.equal(await slide.evaluate(async el=>{await el.decode();return el.naturalWidth;}),1);
    };
    // Exercise the actual image and offline export, without fetching blob URLs via connect-src.
    await checkArchiveSlide('합주-0.gif');
    await checkArchiveSlide('합주-1.gif');
    const download=mobile.waitForEvent('download');
    await mobile.getByRole('button',{name:'기록 백업 다운로드'}).click();
    const file=await download;
    const backup=JSON.parse(await readFile(await file.path(),'utf8'));
    assert.equal(backup.media.length,100);
    for(const [index,m] of backup.media.entries())assert.deepEqual(Buffer.from(m.data,'base64'),originals[index]);
  }finally{await mobile.context().setOffline(false);}
  console.log('Archive verified: 100 originals, one forced retry, one published album and offline byte comparison.');
  const {code}=await post('/recovery-code',{password:'test-only-operations-password',person:person.id});
  await post('/recover',{email:person.email,code,password:'new-test-only-password'});
  const replay=await admin.post('/api/recover',{data:{email:person.email,code,password:'replayed-test-password'}});
  assert.equal(replay.status(),400);
  const oldSession=await (await mobile.request.get(origin+'/api/session')).json();
  assert.equal(oldSession.user,null);
  console.log('Browser passed: recruitment → application → approval, channel prefetch and scroll, theme/text settings.');
} finally {
  await admin.dispose();
  await browser.close();
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
}
