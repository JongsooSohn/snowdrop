import {practiceRoutes,proposalOptions,reconcileDues,sharedPlayers,playerConflict} from './practice.mjs';
import {albumService,albumUploadPath,receivePart,sqliteAlbumStore} from './albums.mjs';
import { getCatalog, getCatalogOptions } from './catalog-source.mjs';
import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { hashPassword, authenticate, emailAddress, session, createSession, clearSession } from './auth.mjs';
import { addMember, channelAccess, feedPage, timelinePage, chatUpdates, freezeChannel, visiblePost } from './community.mjs';
import { choice, day, fail, httpsUrl, integer, list, text } from './validation.mjs';
import { planSchedule, rooms, slots } from './schedule.mjs';
import { archivePayload, mediaBytes, saveMedia } from './attachments.mjs';

const PARTS = ['일렉기타','통기타','베이스','보컬','건반','드럼','우쿨렐레 동아리','통기타 동아리','기타 악기'];
const DAYS = ['월','화','수','목','금','토','일'];
const GENRES = ['락','메탈','트로트','인디밴드','7080','K-POP','기타'];
const attachmentLimit = 12 * 1024 * 1024;
const mediaTypes = ['image/jpeg','image/png','image/webp','image/gif','application/octet-stream','video/mp4','video/webm'];
const changedId = (result) => Number(result.lastInsertRowid);
const seoulDate = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());

async function readJSON(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') fail(415,'지원하지 않는 요청 형식입니다.');
  const content = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > Math.ceil(attachmentLimit * 4/3) + 64_000) fail(413,'첨부 파일이 너무 큽니다.');
    content.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(content).toString('utf8')); }
  catch { fail(400,'요청 형식을 확인해 주세요.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400,'요청 형식을 확인해 주세요.');
  return body;
}
const idOf = (s) => integer(s);
function fileFrom(body) {
  if (!body) return null;
  const mime = choice(body.mime,mediaTypes);
  const data = text(body.data,Math.ceil(attachmentLimit * 4/3)+4);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) fail(400,'올바른 첨부 파일을 선택해 주세요.');
  const bytes = Buffer.from(data,'base64');
  const hex = bytes.subarray(0,16).toString('hex');
  const magic = {
    'image/jpeg':hex.startsWith('ffd8ff'),
    'image/png':hex.startsWith('89504e470d0a1a0a'),
    'image/webp':hex.startsWith('52494646') && hex.slice(16,24)==='57454250',
    'image/gif':['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii')),
    'application/octet-stream':bytes.length>0,
    'video/mp4':hex.slice(8,16)==='66747970',
    'video/webm':hex.startsWith('1a45dfa3'),
  };
  if (!magic[mime] || bytes.length > attachmentLimit) fail(400,'첨부 형식과 파일 크기(최대 12MB)를 확인해 주세요.');
  return {mime,name:text(body.name,180),bytes};
}
function listChannels(db, user) {
  const sql = `SELECT c.*,m.role AS membership FROM channels c
    LEFT JOIN memberships m ON m.channel=c.id AND m.person=?
    WHERE m.person IS NOT NULL OR ? = 'admin' ORDER BY c.kind<>'main',c.name`;
  return db.all(sql,user.id,user.role).map(c => ({...c, feeds:db.all('SELECT id,name FROM feeds WHERE channel=? ORDER BY id',c.id)}));
}
function currentArchive(db,id,person) {
  const archive = db.one('SELECT * FROM archives WHERE id=? AND person=?',id,person);
  if (!archive) fail(404,'보관 기록을 찾을 수 없습니다.');
  return {id:archive.id,channel:archive.channel,name:archive.name,frozen:archive.frozen,...archivePayload(db,archive)};
}
function sealArchive(secret, person, archive) {
  return createHmac('sha256',secret).update(person+':'+archive.id+':'+archive.frozen).digest('hex');
}
function availability(db, entry) {
  if (!entry.room && entry.kind === 'event') return;
  const collision = db.one(`SELECT id FROM events WHERE day=? AND start<? AND finish>? AND (room=? OR channel=?)`,
    entry.day,entry.finish,entry.start,entry.room,entry.channel);
  if (collision) fail(409,'이 시간에 같은 팀 또는 합주실 일정이 있습니다.');
}
function insertEvent(db,e,generated=0) {
  return changedId(db.run(`INSERT INTO events(channel,day,start,finish,room,title,kind,generated) VALUES(?,?,?,?,?,?,?,?)`,
    e.channel,e.day,e.start,e.finish,e.room,e.title,e.kind,generated));
}
function serveMedia(response,request,metadata,bytes) {
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
  const headers = {'Content-Type':metadata.mime,'Accept-Ranges':'bytes','Cache-Control':'private, no-cache'};
  if(metadata.mime==='application/octet-stream'){
    const filename=encodeURIComponent(metadata.name.toWellFormed()).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
    headers['Content-Disposition']="attachment; filename*=UTF-8''"+filename;
    headers['X-Content-Type-Options']='nosniff';
  }
  if (!range) {
    response.writeHead(200,{...headers,'Content-Length':bytes.length});
    response.end(bytes);
    return;
  }
  const begin = range[1] ? Number(range[1]) : Math.max(0,bytes.length-Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]),bytes.length-1) : bytes.length-1;
  if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || begin>end || begin>=bytes.length) {
    response.writeHead(416,{'Content-Range':'bytes */'+bytes.length}).end();
    return;
  }
  response.writeHead(206,{...headers,'Content-Range':`bytes ${begin}-${end}/${bytes.length}`,'Content-Length':end-begin+1});
  response.end(bytes.subarray(begin,end+1));
}

function checkOwnerInvite(config,token,email) {
  const [expires,digest]=(config.ownerInvite??'').split('.');
  if (typeof token!=='string' || !/^[a-f0-9]{64}$/.test(token) ||
      !/^[a-f0-9]{64}$/.test(digest??'') || !/^\d{13}$/.test(expires) || Date.now()>=Number(expires)) {
    fail(403,'유효한 운영진 초대 링크를 열어 주세요.');
  }
  const supplied=createHash('sha256').update(token+':'+email).digest();
  if (!timingSafeEqual(supplied,Buffer.from(digest,'hex'))) fail(403,'초대받은 이메일과 링크를 확인해 주세요.');
}

function activateOwner(db,person) {
  if (db.one('SELECT id FROM owner_bootstrap WHERE id=1') || db.one("SELECT id FROM people WHERE role='admin'")) {
    fail(409,'첫 운영진 설정이 완료되었습니다. 일반 로그인 화면을 이용해 주세요.');
  }
  db.run("UPDATE people SET status='active',role='admin' WHERE id=?",person);
  addMember(db,person,db.one("SELECT id FROM channels WHERE kind='main'").id,'manager');
  db.run('INSERT INTO owner_bootstrap(id) VALUES (1)');
}

export function createApi(db, config) {
  const routes = [];
  const add = (method,pattern,access,handle) => routes.push({method,pattern,access,handle});
  const get = (p,a,h) => add('GET',new RegExp('^'+p+'$'),a,h);
  const post = (p,a,h) => add('POST',new RegExp('^'+p+'$'),a,h);
  const id = '/([1-9][0-9]*)';
  const objects=config.objects??sqliteAlbumStore(db);
  const albums=albumService(db,{...config,objects});
  albums.routes(get,post);
  practiceRoutes({get,post,id,db});
  const authAttempts = new Map();

  function limitAuth(address) {
    const now = Date.now();
    if (authAttempts.size >= 2048) for (const [key,value] of authAttempts) {
      if (value.until < now) authAttempts.delete(key);
    }
    if (!authAttempts.has(address) && authAttempts.size >= 2048) fail(429,'잠시 뒤에 다시 시도해 주세요.');
    const record = authAttempts.get(address);
    if (!record || record.until < now) authAttempts.set(address,{count:1,until:now+5*60*1000});
    else if (++record.count > 40) fail(429,'잠시 뒤에 다시 시도해 주세요.');
  }

  get('/public','public',() => ({
    settings:Object.fromEntries(db.all('SELECT key,value FROM settings').map(({key,value})=>[key,value])),
    recruitment:db.all(`SELECT r.id,c.name,c.id AS channel,r.parts,r.description FROM recruitment r
      JOIN channels c ON c.id=r.channel WHERE r.published=1 ORDER BY r.id DESC LIMIT 50`)
      .map(row=>({...row,parts:JSON.parse(row.parts),practice:db.all('SELECT weekday,start,fixed_room FROM templates WHERE channel=? ORDER BY weekday,start',row.channel)})),
    parts:PARTS, days:DAYS, genres:GENRES,
  }));
  get('/session','public',({user}) => user ? {
    user:{...user,settings:JSON.parse(user.settings)},
    channels:user.status==='active'?listChannels(db,user):[],
    archives:db.all('SELECT id,channel,name,frozen FROM archives WHERE person=? ORDER BY id DESC',user.id),
  } : {user:null,channels:[],archives:[]});
  post('/apply','public',async ({body:b,request,response}) => {
    limitAuth(request.socket.remoteAddress ?? '');
    const selected = b.recruitment ? db.one('SELECT id,channel,parts FROM recruitment WHERE id=? AND published=1',idOf(b.recruitment)) : null;
    if (b.recruitment && !selected) fail(409,'이 모집은 종료되었습니다. 일반 가입 신청을 이용해 주세요.');
    const application = {
      sex:choice(b.sex,['남성','여성','기타','응답하지 않음']),
      birth:day(b.birth),phone:text(b.phone,24),region:text(b.region,80),
      parts:list(b.parts,12,p=>choice(p,PARTS)),
      otherPart:text(b.otherPart??'',120,false),
      days:list(b.days,7,d=>choice(d,DAYS)), experience:choice(b.experience,['yes','no']),
      years:b.experience==='yes'?choice(b.years,['1년 이내','1~3년','3~5년','5년 이상']):'',
      genres:list(b.genres,7,g=>choice(g,GENRES)),otherGenre:text(b.otherGenre??'',80,false),
      recruitment:selected?.id??null,requestedChannel:selected?.channel??null,
    };
    if (!application.parts.length || !application.days.length ||
      (selected && !application.parts.some(p=>JSON.parse(selected.parts).includes(p)))) fail(400,'모집 파트와 활동 가능 요일을 확인해 주세요.');
    const email = emailAddress(b.email);
    const invited=Object.hasOwn(b,'ownerInvite');
    if (invited) checkOwnerInvite(config,b.ownerInvite,email);
    const name = text(b.name,60);
    if(b.consent!==true || application.birth>seoulDate()) fail(400,'가입 신청 항목을 확인해 주세요.');
    const password = await hashPassword(b.password);
    const person = db.transaction(()=>{
      if (selected && !db.one('SELECT id FROM recruitment WHERE id=? AND published=1',selected.id)) fail(409,'이 모집은 종료되었습니다.');
      if (db.one('SELECT id FROM people WHERE email=?',email)) fail(409,'이미 등록된 이메일입니다.');
      const id=changedId(db.run('INSERT INTO people(email,name,password,application,settings) VALUES(?,?,?,?,?)',
        email,name,password,JSON.stringify(application),JSON.stringify({theme:'light',font:'normal'})));
      if (invited) activateOwner(db,id);
      return id;
    });
    createSession(db,response,person,config.secure);
    return {status:invited?'active':'pending'};
  });
  post('/login','public',async ({body,request,response}) => {
    limitAuth(request.socket.remoteAddress ?? '');
    const invited=Object.hasOwn(body,'ownerInvite');
    if (invited) checkOwnerInvite(config,body.ownerInvite,emailAddress(body.email));
    const person=await authenticate(db,body.email,body.password);
    if (invited) db.transaction(()=>activateOwner(db,person));
    createSession(db,response,person,config.secure);
    return {okay:true};
  });
  post('/recovery-code','signed',async ({user,body,request})=>{
    limitAuth(request.socket.remoteAddress??'');
    const person=db.one('SELECT email FROM people WHERE id=?',user.id);
    await authenticate(db,person.email,body.password);
    const target=body.person?idOf(body.person):user.id;
    const assisted=target!==user.id;
    const current=session(db,request);
    if(current?.id!==user.id)fail(401,'다시 로그인해 주세요.');
    if(assisted && (current.role!=='admin'||current.status!=='active'||db.one('SELECT role FROM people WHERE id=?',target)?.role!=='member')) fail(403,'이 회원의 코드를 발급할 수 없습니다.');
    const code=randomBytes(16).toString('hex');
    db.run('INSERT OR REPLACE INTO recovery_codes(person,digest,expires) VALUES(?,?,?)',target,createHash('sha256').update(code).digest('hex'),assisted?Date.now()+15*60_000:null);
    return {code};
  });
  post('/recover','public',async ({body,request})=>{
    limitAuth(request.socket.remoteAddress??'');
    const email=emailAddress(body.email);
    const code=String(body.code??'').trim().toLowerCase();
    const digest=createHash('sha256').update(code).digest('hex');
    const lookup=()=>db.one('SELECT r.person FROM recovery_codes r JOIN people p ON p.id=r.person WHERE p.email=? AND r.digest=? AND (r.expires IS NULL OR r.expires>?)',email,digest,Date.now());
    if(!lookup()) fail(400,'이메일과 복구 코드를 확인해 주세요.');
    const password=await hashPassword(body.password);
    return db.transaction(()=>{
      const row=lookup();
      if(!row) fail(400,'이미 사용했거나 만료된 코드입니다.');
      db.run('DELETE FROM recovery_codes WHERE person=?',row.person);
      db.run('UPDATE people SET password=?,revision=revision+1 WHERE id=?',password,row.person);
      db.run('DELETE FROM sessions WHERE person=?',row.person);
      return {okay:true};
    });
  });
  post('/logout','public',({request,response}) => {
    clearSession(db,request,response,config.secure);
    return {okay:true};
  });
  post('/preferences','signed',({body,user}) => {
    const settings = {
      theme:choice(body.theme,['light','dark','sky','sand','rose','system']),
      font:choice(body.font,['small','normal','large','largest'])
    };
    db.run('UPDATE people SET settings=? WHERE id=?',JSON.stringify(settings),user.id);
    return settings;
  });
  get('/feed'+id,'active',({args,user,query,request,response}) => {
    const feed = db.one('SELECT * FROM feeds WHERE id=?',idOf(args[0]));
    if (!feed) fail(404,'피드를 찾을 수 없습니다.');
    const {after_post} = channelAccess(db,user,feed.channel);
    const before = query.has('before')?idOf(query.get('before')):Number.MAX_SAFE_INTEGER;
    const preview=query.get('preview')==='1';
    const tag = `"feed-${preview?'brief-':''}${feed.id}-${user.id}-${user.revision}-${feed.revision}-${before}"`;
    response.setHeader('ETag',tag);
    if (request.headers['if-none-match']===tag) { response.writeHead(304).end(); return; }
    const page = feedPage(db,feed.id,after_post,before,20,user.id,preview);
    return {...page, pinned:before===Number.MAX_SAFE_INTEGER?
      db.one('SELECT id,body FROM posts WHERE feed=? AND id>? AND pinned=1 ORDER BY id DESC LIMIT 1',feed.id,after_post)??null:null};
  });
  get('/timeline','active',({user,query,request,response})=>{
    const before=query.has('before')?idOf(query.get('before')):Number.MAX_SAFE_INTEGER;
    const feeds=db.all(`SELECT f.id,f.revision,m.after_post FROM feeds f JOIN channels c ON c.id=f.channel
      LEFT JOIN memberships m ON m.channel=c.id AND m.person=? WHERE c.kind='main' OR (c.kind='team' AND m.person IS NOT NULL) ORDER BY f.id`,user.id);
    const tag='"timeline-'+createHash('sha256').update(JSON.stringify([user.id,user.revision,before,feeds])).digest('hex')+'"';
    response.setHeader('ETag',tag);
    if(request.headers['if-none-match']===tag){response.writeHead(304).end();return;}
    return timelinePage(db,user.id,before,20);
  });
  get('/chat'+id,'active',({args,user,query})=>{
    const feed=db.one('SELECT id,channel FROM feeds WHERE id=?',idOf(args[0]));
    if(!feed) fail(404,'피드를 찾을 수 없습니다.');
    const {after_post}=channelAccess(db,user,feed.channel);
    if(query.has('after')) return chatUpdates(db,feed.id,Math.max(after_post,integer(query.get('after'),0,Number.MAX_SAFE_INTEGER)),30,user.id);
    return feedPage(db,feed.id,after_post,query.has('before')?idOf(query.get('before')):Number.MAX_SAFE_INTEGER,30,user.id,true,'chat');
  });
  function writePost({args,user,body},chat) {
    const feed = db.one('SELECT * FROM feeds WHERE id=?',idOf(args[0]));
    if(!feed) fail(404,'피드를 찾을 수 없습니다.');
    channelAccess(db,user,feed.channel);
    const attachments=body.files??(body.file?[body.file]:[]);
    if(!Array.isArray(attachments)||attachments.length>10) fail(400,'한 게시글에 최대 10개까지 첨부할 수 있습니다.');
    const files=attachments.map(item=>{
      const file=fileFrom(item);
      if(!file) fail(400,'첨부 파일을 확인해 주세요.');
      return file;
    });
    if(files.reduce((total,file)=>total+file.bytes.length,0)>attachmentLimit) fail(413,'첨부 파일의 합계는 최대 12MB입니다.');
    let song = body.song ? idOf(body.song):null;
    if(song && !db.one('SELECT id FROM songs WHERE id=?',song)) fail(404,'곡을 찾을 수 없습니다.');
    const reference=body.proposal?httpsUrl(body.proposal.url):'';
    const content = text(body.text??'',body.proposal?1800:3000,!files.length&&!song&&!body.proposal)+(reference?'\n'+reference:'');
    return db.transaction(()=>{
      if(!chat && body.proposal){
        const title=text(body.proposal.title,180),artist=text(body.proposal.artist,180);
        db.run('INSERT INTO songs(title,artist) VALUES(?,?) ON CONFLICT(title,artist) DO NOTHING',title,artist);
        song=db.one('SELECT id FROM songs WHERE title=? AND artist=?',title,artist).id;
      }
      if(song&&!chat){
        const prior=db.one(`SELECT p.id FROM posts p JOIN song_posts s ON s.post=p.id
          WHERE p.author=? AND p.feed=? AND s.song=? AND p.created>=datetime('now','-5 minutes') ORDER BY p.id DESC LIMIT 1`,user.id,feed.id,song);
        if(prior&&prior.id>channelAccess(db,user,feed.channel).after_post)return {id:prior.id};
      }
      const postId = changedId(db.run('INSERT INTO posts(feed,author,body) VALUES(?,?,?)',feed.id,user.id,content));
      if(chat) db.run('INSERT INTO chat_posts(post,shared) VALUES(?,?)',postId,body.shared===true?1:0);
      for(const file of files) saveMedia(db,postId,file,createHash('sha256').update(file.bytes).digest('hex'));
      if(song) db.run('INSERT INTO song_posts VALUES(?,?)',postId,song);
      return {id:postId};
    });
  }
  post('/feed'+id,'active',ctx=>writePost(ctx,false));
  post('/chat'+id,'active',ctx=>writePost(ctx,true));
  get('/messages'+id,'active',({args,user})=>{
    const post=visiblePost(db,user,idOf(args[0]),true);
    const item=feedPage(db,post.feed,post.id-1,post.id+1,1,user.id,true,'chat').items[0];
    if(!item)fail(404,'채팅 원문을 찾을 수 없습니다.');
    return item;
  });
  get('/posts'+id,'active',({args,user,query})=>{
    const post=visiblePost(db,user,idOf(args[0]));
    return {...feedPage(db,post.feed,post.id-1,post.id+1,1,user.id,query.get('preview')==='1').items[0],feed:post.feed,channel:post.channel};
  });
  get('/posts'+id+'/replies','active',({args,user,query})=>{
    const post=visiblePost(db,user,idOf(args[0]));
    const before=query.has('before')?idOf(query.get('before')):Number.MAX_SAFE_INTEGER;
    const rows=db.all(`SELECT r.id,r.body,r.created,u.name AS author FROM replies r JOIN people u ON u.id=r.author
      WHERE r.post=? AND r.id<? ORDER BY r.id DESC LIMIT 25`,post.id,before);
    const next=rows.length>24?rows[23].id:null;
    return {items:rows.slice(0,24).reverse(),next};
  });
  post('/posts'+id+'/reply','active',({args,user,body}) => {
    const p = visiblePost(db,user,idOf(args[0]));
    db.run('INSERT INTO replies(post,author,body) VALUES(?,?,?)',p.id,user.id,text(body.text,1200));
    return {okay:true};
  });
  post('/posts'+id+'/react','active',({args,user,body}) => {
    const p = visiblePost(db,user,idOf(args[0]));
    const kind = choice(body.kind,['like','cheer']);
    if(body.enabled===false) db.run('DELETE FROM reactions WHERE post=? AND person=? AND kind=?',p.id,user.id,kind);
    else db.run('INSERT OR IGNORE INTO reactions VALUES(?,?,?)',p.id,user.id,kind);
    return {okay:true};
  });
  post('/posts'+id+'/pin','active',({args,user,body}) => {
    const p = visiblePost(db,user,idOf(args[0]));
    channelAccess(db,user,p.channel,true);
    db.run('UPDATE posts SET pinned=? WHERE id=?',body.enabled===false?0:1,p.id);
    return {okay:true};
  });
  get('/channels'+id+'/gallery','active',({args,user,query}) => {
    const channel = idOf(args[0]);
    const scope = channelAccess(db,user,channel);
    const items = db.all(`SELECT m.id,m.mime,m.name,m.post,af.preview,EXISTS(SELECT 1 FROM chat_posts ch WHERE ch.post=p.id) AS chat FROM media m LEFT JOIN album_files af ON af.media=m.id JOIN posts p ON p.id=m.post
      JOIN feeds f ON f.id=p.feed WHERE f.channel=? AND p.id>? AND m.id<? AND (m.mime LIKE 'image/%' OR m.mime LIKE 'video/%') ORDER BY m.id DESC LIMIT 25`,
      channel,scope.after_post,query.has('before')?idOf(query.get('before')):Number.MAX_SAFE_INTEGER);
    const next = items.length===25?items[23].id:null;
    if(next) items.pop();
    return {items,next};
  });
  get('/media'+id,'signed',async({args,query,user,request,response}) => {
    const media = idOf(args[0]);
    const metadata=db.one('SELECT id,post,mime,name FROM media WHERE id=?',media);
    if(!metadata) fail(404,'첨부 파일이 없습니다.');
    if(query.has('archive')) {
      if(!db.one('SELECT a.id FROM archives a JOIN archive_media am ON am.archive=a.id WHERE a.person=? AND a.id=? AND am.media=?',
        user.id,idOf(query.get('archive')),media)) fail(404,'첨부 파일이 없습니다.');
    } else visiblePost(db,user,metadata.post,true);
    const preview=query.has('preview')&&!query.has('archive');
    const tag = '"media-'+media+(preview?'-preview':'')+'"';
    response.setHeader('ETag',tag);
    if(!request.headers.range && request.headers['if-none-match']===tag) {response.writeHead(304).end();return;}
    if(await albums.serve(metadata,preview,response))return;
    serveMedia(response,request,metadata,mediaBytes(db,media));
  });
  get('/archives'+id,'signed',({args,user}) => {
    const a = currentArchive(db,idOf(args[0]),user.id);
    return {...a,proof:sealArchive(config.secret,user.id,a)};
  });
  post('/archives/restore','signed',({body,user})=>{
    const a = currentArchive(db,idOf(body.id),user.id);
    const proof = typeof body.proof==='string' && /^[a-f0-9]{64}$/.test(body.proof) ? body.proof : '';
    if(!proof||!timingSafeEqual(Buffer.from(proof,'hex'),Buffer.from(sealArchive(config.secret,user.id,a),'hex'))) fail(400,'이 계정의 백업 파일을 선택해 주세요.');
    return {...a,proof};
  });
  get('/calendar/upcoming','active',({user})=>{
    const now=new Date();
    const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(now).split(':').map(Number);
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(now);
    return db.all(`SELECT c.id AS channel,c.name,e.id AS event,e.day,e.start,e.finish,e.room
      FROM memberships m JOIN channels c ON c.id=m.channel
      LEFT JOIN events e ON e.id=(SELECT id FROM events WHERE channel=c.id AND kind='rehearsal'
        AND (day>? OR (day=? AND finish>?)) ORDER BY day,start,id LIMIT 1)
      WHERE m.person=? AND c.kind='team' ORDER BY e.day IS NULL,e.day,e.start,c.name`,today,today,clock[0]*60+clock[1],user.id);
  });
  get('/calendar','active',({user,query}) => {
    const from=day(query.get('from')), until=day(query.get('until'));
    if(until<from || (Date.parse(until)-Date.parse(from))/86400000>62) fail(400,'날짜 범위를 확인해 주세요.');
    const channel = query.has('channel')?idOf(query.get('channel')):null;
    if(channel) channelAccess(db,user,channel);
    return db.all(`SELECT e.*,c.name FROM events e JOIN channels c ON c.id=e.channel
      WHERE e.day BETWEEN ? AND ? AND (? IS NULL OR e.channel=?)
        AND (e.kind='rehearsal' OR c.kind='main' OR ?='admin' OR EXISTS(SELECT 1 FROM memberships m WHERE m.person=? AND m.channel=e.channel))
      ORDER BY e.day,e.start,e.room`,from,until,channel,channel,user.role,user.id);
  });
  post('/events','active',({user,body:b})=>{
    const channel=idOf(b.channel);
    channelAccess(db,user,channel,true);
    const kind=choice(b.kind,['rehearsal','event']);
    if(kind==='rehearsal'&&user.role!=='admin') fail(403,'운영진만 합주 시간을 편성할 수 있습니다.');
    const event={channel,day:day(b.day),start:integer(b.start,0,1439),finish:integer(b.finish,1,1440),
      room:b.room?choice(b.room,rooms):null,title:text(b.title,120),kind};
    if(event.finish<=event.start || (kind==='rehearsal'&&!event.room)) fail(400,'시간과 합주실을 확인해 주세요.');
    return db.transaction(()=>{availability(db,event);
      if(kind==='rehearsal'){
        const existing=db.all("SELECT * FROM events WHERE day=?",event.day);
        const clash=playerConflict(sharedPlayers(db,event),event,existing);
        if(clash)fail(400,clash.reason);
        if([1,2,3,4,5].includes(new Date(event.day).getUTCDay())&&new Set([...existing.filter(e=>e.kind==='rehearsal').map(e=>e.channel),channel]).size>3)
          fail(400,'평일은 하루 최대 3팀까지 편성할 수 있습니다.');
      }
      return {id:insertEvent(db,event)};});
  });
  get('/channels'+id+'/polls','active',({args,user})=>{
    const channel=idOf(args[0]);channelAccess(db,user,channel);
    return db.all(`SELECT p.*,r.chosen,t.event FROM polls p LEFT JOIN rehearsal_polls r ON p.id=r.poll
      LEFT JOIN rehearsal_tracks t ON p.id=t.poll LEFT JOIN poll_posts pp ON pp.poll=p.id
      WHERE p.channel=? AND COALESCE(pp.post,0)>=? ORDER BY p.id DESC LIMIT 40`,channel,channelAccess(db,user,channel).after_post?channelAccess(db,user,channel).after_post+1:0).map(p=>({
      ...p,options:JSON.parse(p.options), votes:db.all('SELECT choice, COUNT(*) AS count FROM votes WHERE poll=? GROUP BY choice',p.id),
      mine:db.one('SELECT choice FROM votes WHERE poll=? AND person=?',p.id,user.id)?.choice??null,
    }));
  });
  post('/channels'+id+'/polls','active',({args,user,body:b}) => {
    const channel=idOf(args[0]);channelAccess(db,user,channel);
    const candidates=b.proposals?proposalOptions(db,user,channel,b.proposals):null;
    const options=candidates?candidates.map(s=>s.title+' · '+s.artist):list(b.options,8,x=>text(x,80));
    if(options.length<2) fail(400,'서로 다른 선택지를 두 개 이상 입력해 주세요.');
    const feed=b.feed?db.one('SELECT id FROM feeds WHERE channel=? AND id=?',channel,idOf(b.feed)):db.one('SELECT id FROM feeds WHERE channel=? ORDER BY id LIMIT 1',channel);
    if(!feed) fail(400,'투표를 게시할 피드를 확인해 주세요.');
    return db.transaction(()=>{
      const question=text(b.question,160);
      const poll=changedId(db.run('INSERT INTO polls(channel,author,question,options,closes) VALUES(?,?,?,?,?)',channel,user.id,question,JSON.stringify(options),b.closes?day(b.closes):null));
      if(candidates)db.run('INSERT INTO rehearsal_polls(poll,proposals) VALUES(?,?)',poll,JSON.stringify(candidates));
      const post=changedId(db.run("INSERT INTO posts(feed,author,body) VALUES(?,?,'')",feed.id,user.id));
      if(b.fromChat===true)db.run('INSERT INTO chat_posts(post,shared) VALUES(?,1)',post);
      db.run('INSERT INTO poll_posts(post,poll) VALUES(?,?)',post,poll);
      return {id:poll,post};
    });
  });
  post('/polls'+id+'/vote','active',({args,user,body})=>{
    const p=db.one('SELECT * FROM polls WHERE id=?',idOf(args[0]));
    if(!p) fail(404,'투표를 찾을 수 없습니다.');
    channelAccess(db,user,p.channel);
    if(db.one('SELECT poll FROM rehearsal_polls WHERE poll=? AND chosen IS NOT NULL',p.id))fail(400,'확정된 선곡 투표입니다.');
    if(p.closes && p.closes<seoulDate()) fail(409,'마감된 투표입니다.');
    const pick=integer(body.choice,0,JSON.parse(p.options).length-1);
    db.transaction(()=>{
      db.run('INSERT INTO votes VALUES(?,?,?) ON CONFLICT(poll,person) DO UPDATE SET choice=excluded.choice',p.id,user.id,pick);
      db.run('UPDATE feeds SET revision=revision+1 WHERE id=(SELECT p.feed FROM posts p JOIN poll_posts pp ON pp.post=p.id WHERE pp.poll=?)',p.id);
    });
    return {okay:true};
  });
  get('/catalog/options','active',async()=>{
    try {return await getCatalogOptions();}
    catch {fail(503,'선곡 필터를 불러오지 못했습니다. 다시 시도해 주세요.');}
  });
  get('/catalog','active',async({query,user,request})=>{
    let result;
    try {result=await getCatalog(query);}
    catch {fail(503,'선곡 카탈로그에 연결할 수 없습니다. 잠시 뒤 다시 시도해 주세요.');}
    const current=session(db,request);
    if(current?.id!==user.id||current.status!=='active')fail(403,'활동 중인 회원만 이용할 수 있습니다.');
    const items=db.transaction(()=>result.items.map(item=>{
      db.run(`INSERT INTO songs(title,artist,genre,difficulty,url,metadata) VALUES(?,?,?,?,?,?)
        ON CONFLICT(title,artist) DO UPDATE SET metadata=excluded.metadata WHERE songs.metadata='{}'`,item.title,item.artist,item.genre,item.difficulty,'',JSON.stringify(item.metadata));
      const saved=db.one(`SELECT s.id, EXISTS(SELECT 1 FROM song_stars st WHERE st.song=s.id AND st.person=?) AS starred
        FROM songs s WHERE s.title=? AND s.artist=?`,user.id,item.title,item.artist);
      return {...item,...saved};
    }));
    return {...result,items};
  });
  get('/songs','active',({query,user})=>{
    const term=text(query.get('q')??'',100,false).toLowerCase();
    const last=query.has('after')?idOf(query.get('after')):0;
    const only=query.get('only')==='starred';
    const part=query.has('part')?choice(query.get('part'),PARTS.slice(0,6)):null;
    const origin=query.has('origin')?choice(query.get('origin'),['K','F']):null;
    const rows=db.all(`SELECT s.*, EXISTS(SELECT 1 FROM song_stars WHERE song=s.id AND person=?) AS starred
      FROM songs s WHERE s.id>? AND (?='' OR instr(lower(title),?)>0 OR instr(lower(artist),?)>0 OR instr(lower(genre),?)>0)
      AND (?=0 OR EXISTS(SELECT 1 FROM song_stars WHERE song=s.id AND person=?))
      AND (? IS NULL OR EXISTS(SELECT 1 FROM json_each(s.metadata,'$.parts') WHERE value=?))
      AND (? IS NULL OR json_extract(s.metadata,'$.origin')=?)
      ORDER BY s.id LIMIT 21`,user.id,last,term,term,term,term,Number(only),user.id,part,part,origin,origin);
    const next=rows.length===21?rows[19].id:null;
    if(next) rows.pop();
    return {items:rows.map(r=>({...r,metadata:JSON.parse(r.metadata)})),next};
  });
  get('/songs'+id+'/reviews','active',({args})=>db.all(`SELECT u.name,r.body FROM song_reviews r
    JOIN people u ON u.id=r.person WHERE song=? ORDER BY u.name LIMIT 100`,idOf(args[0])));
  post('/songs','admin',({body:b})=>({id:changedId(db.run('INSERT INTO songs(title,artist,genre,difficulty,url) VALUES(?,?,?,?,?)',
    text(b.title,180),text(b.artist,180),text(b.genre??'',80,false),text(b.difficulty??'',80,false),httpsUrl(b.url)))}));
  post('/songs'+id+'/star','active',({args,body,user})=>{
    const song = idOf(args[0]);
    if(!db.one('SELECT id FROM songs WHERE id=?',song)) fail(404,'곡을 찾을 수 없습니다.');
    if(body.enabled===false) db.run('DELETE FROM song_stars WHERE song=? AND person=?',song,user.id);
    else db.run('INSERT OR IGNORE INTO song_stars VALUES(?,?)',song,user.id);
    return {okay:true};
  });
  post('/songs'+id+'/reviews','active',({args,user,body})=>{
    const song=idOf(args[0]);
    if(!db.one('SELECT id FROM songs WHERE id=?',song)) fail(404,'곡을 찾을 수 없습니다.');
    db.run('INSERT INTO song_reviews VALUES(?,?,?) ON CONFLICT(song,person) DO UPDATE SET body=excluded.body',song,user.id,text(body.text,1000));
    return {okay:true};
  });
  get('/dues','signed',({user})=>db.all('SELECT month,amount,paid FROM dues WHERE person=? ORDER BY month DESC LIMIT 36',user.id));
  registerAdmin({get,post,id,db});
  return async function api(request,response,url) {
    if(request.method==='PUT'&&albumUploadPath.test(url.pathname)){
      const lease=albums.authorize(url,request.headers);
      await receivePart(request,lease,objects);
      albums.record(lease.id,lease.slot,lease.part,lease.hash);
      return {ok:true};
    }
    const path=url.pathname.slice(4);
    const match = routes.map(r=>({r,m:r.method===request.method?r.pattern.exec(path):null})).find(x=>x.m);
    if(!match) fail(404,'요청을 찾을 수 없습니다.');
    const user=session(db,request);
    const access=match.r.access;
    if(access!=='public'&&!user) fail(401,'로그인이 필요합니다.');
    if(access==='active'&&user.status!=='active') fail(403,'활동 중인 회원만 이용할 수 있습니다.');
    if(access==='admin'&&(user.status!=='active'||user.role!=='admin')) fail(403,'운영진 권한이 필요합니다.');
    if(request.method==='POST' && request.headers.origin!==(config.origin??url.origin)) fail(403,'허용된 페이지에서 요청해 주세요.');
    const body=request.method==='POST'?await readJSON(request):undefined;
    // A slow upload must not retain authorization captured before a concurrent membership change.
    const current=request.method==='POST'?session(db,request):user;
    if(access!=='public'&&(!current||current.id!==user.id)) fail(401,'로그인이 필요합니다.');
    if(access==='active'&&current.status!=='active') fail(403,'활동 중인 회원만 이용할 수 있습니다.');
    if(access==='admin'&&(current.status!=='active'||current.role!=='admin')) fail(403,'운영진 권한이 필요합니다.');
    return match.r.handle({args:match.m.slice(1),user:current,query:url.searchParams,request,response,body});
  };
}

function registerAdmin({get,post,id,db}) {
  get('/admin','admin',() => ({
    people:db.all('SELECT id,email,name,role,status,application,created FROM people ORDER BY status<>\'pending\',id DESC')
      .map(row=>({...row,application:JSON.parse(row.application)})),
    channels:db.all('SELECT * FROM channels ORDER BY kind,name'),
    members:db.all('SELECT person,channel,role FROM memberships ORDER BY channel,person'),
    recruitment:db.all('SELECT * FROM recruitment ORDER BY id DESC').map(r=>({...r,parts:JSON.parse(r.parts)})),
    templates:db.all('SELECT * FROM templates ORDER BY weekday,start,priority'),
    ledger:db.all('SELECT id,day,description,amount FROM ledger ORDER BY day DESC,id DESC LIMIT 200'),
    dues:db.all('SELECT d.*,EXISTS(SELECT 1 FROM dues_entries x WHERE x.person=d.person AND x.month=d.month) AS linked FROM dues d ORDER BY month DESC,person LIMIT 250'),
  }));
  post('/admin/people'+id,'admin',({args,body:b,user})=>{
    const person=idOf(args[0]);
    const status=choice(b.status,['active','suspended','withdrawn','rejected']);
    if(person===user.id) fail(409,'본인의 운영진 계정 상태는 변경할 수 없습니다.');
    return db.transaction(()=>{
      const old=db.one('SELECT * FROM people WHERE id=?',person);
      if(!old) fail(404,'회원을 찾을 수 없습니다.');
      if(status===old.status) return {okay:true};
      if(status!=='active') for(const {channel} of db.all('SELECT channel FROM memberships WHERE person=?',person)) freezeChannel(db,person,channel);
      db.run('UPDATE people SET status=?,revision=revision+1 WHERE id=?',status,person);
      if(status==='active') {
        addMember(db,person,db.one("SELECT id FROM channels WHERE kind='main'").id);
        const requested=JSON.parse(old.application).requestedChannel;
        if(old.status==='pending'&&b.assignRequested===true&&requested&&db.one("SELECT id FROM channels WHERE id=? AND kind='team'",requested)){
          addMember(db,person,requested);
        }
      }
      return {okay:true};
    });
  });
  post('/admin/channels','admin',({body:b})=>db.transaction(()=>{
    const channel=changedId(db.run('INSERT INTO channels(name,kind) VALUES(?,?)',text(b.name,80),choice(b.kind,['team','other'])));
    db.run("INSERT INTO feeds(channel,name) VALUES(?,'기본 피드')",channel);
    return {id:channel};
  }));
  get('/channels'+id+'/members','active',({args,user})=>{
    const channel=idOf(args[0]);channelAccess(db,user,channel,true);
    const people=db.all("SELECT id,name FROM people WHERE status='active' ORDER BY name");
    const members=db.all('SELECT person,role FROM memberships WHERE channel=? ORDER BY person',channel);
    return {people,members};
  });
  post('/channels'+id+'/members','active',({args,user,body:b})=>{
    const channel=idOf(args[0]);channelAccess(db,user,channel,true);
    const person=idOf(b.person);
    const kind=db.one('SELECT kind FROM channels WHERE id=?',channel)?.kind;
    if(!kind) fail(404,'채널을 찾을 수 없습니다.');
    if(person===user.id && user.role!=='admin') fail(409,'자신의 채널 권한은 변경할 수 없습니다.');
    return db.transaction(()=>{
      if(b.action==='remove') {
        if(kind==='main') fail(409,'메인 채널은 회원 상태 메뉴에서 관리해 주세요.');
        freezeChannel(db,person,channel);
      }
      else addMember(db,person,channel,b.role==='manager'&&user.role==='admin'?'manager':'member');
      return {okay:true};
    });
  });
  post('/channels'+id+'/feeds','active',({args,user,body})=>{
    const channel=idOf(args[0]);channelAccess(db,user,channel,true);
    return {id:changedId(db.run('INSERT INTO feeds(channel,name) VALUES(?,?)',channel,text(body.name,70)))};
  });
  post('/admin/recruitment','admin',({body:b})=>{
    const channel=idOf(b.channel);
    if(!db.one("SELECT id FROM channels WHERE id=? AND kind='team'",channel)) fail(400,'팀 채널을 선택해 주세요.');
    const parts=list(b.parts,12,p=>choice(p,PARTS));
    if(!parts.length) fail(400,'모집 파트를 선택해 주세요.');
    const description=text(b.description??'',350,false);
    if(b.id) {
      const existing=idOf(b.id);
      if(!db.one('SELECT id FROM recruitment WHERE id=?',existing)) fail(404,'모집 공고를 찾을 수 없습니다.');
      db.run('UPDATE recruitment SET channel=?,parts=?,description=?,published=? WHERE id=?',
        channel,JSON.stringify(parts),description,Number(b.published===true),existing);
      return {id:existing};
    }
    return {id:changedId(db.run('INSERT INTO recruitment(channel,parts,description,published) VALUES(?,?,?,?)',
      channel,JSON.stringify(parts),description,Number(b.published===true)))};
  });
  post('/admin/template','admin',({body:b})=>{
    const channel=idOf(b.channel), weekday=integer(b.weekday,0,6), start=integer(b.start,0,1439);
    if(!db.one("SELECT id FROM channels WHERE id=? AND kind='team'",channel)||!slots(weekday).includes(start)) fail(400,'팀, 요일, 시간대를 확인해 주세요.');
    if(b.remove===true) db.run('DELETE FROM templates WHERE channel=? AND weekday=? AND start=?',channel,weekday,start);
    else db.run(`INSERT INTO templates VALUES(?,?,?,?,?) ON CONFLICT(channel,weekday,start)
      DO UPDATE SET priority=excluded.priority,fixed_room=excluded.fixed_room`,channel,weekday,start,integer(b.priority??0,0,99),b.room?choice(b.room,rooms):null);
    return {okay:true};
  });
  post('/admin/autofill','admin',({body:b})=>db.transaction(()=>{
    const from=day(b.from), until=day(b.until);
    const templates=db.all('SELECT t.*,c.name AS title FROM templates t JOIN channels c ON c.id=t.channel');
    const events=db.all('SELECT * FROM events WHERE day BETWEEN ? AND ?',from,until);
    const result=planSchedule(templates,events,from,until);
    const groups=new Map(),accepted=[];
    for(const e of result.entries){
      if(!groups.has(e.channel))groups.set(e.channel,sharedPlayers(db,e));
      const conflict=playerConflict(groups.get(e.channel),e,[...events,...accepted,...result.entries.filter(x=>x.day===e.day&&x.start!==e.start)]);
      if(conflict)result.conflicts.push(conflict);
      else accepted.push(e);
    }
    result.entries=accepted;
    const signature=createHash('sha256').update(JSON.stringify(result)).digest('hex');
    if(b.apply===true && b.signature!==undefined && b.signature!==signature) fail(409,'일정이 바뀌었습니다. 미리보기를 다시 확인해 주세요.');
    if(b.apply===true) for(const entry of result.entries) {
      availability(db,{...entry,kind:'rehearsal'});
      insertEvent(db,{...entry,kind:'rehearsal'},1);
    }
    return {...result,signature};
  }));
  post('/admin/events'+id+'/remove','admin',({args})=>{
    db.run('DELETE FROM events WHERE id=?',idOf(args[0]));
    return {okay:true};
  });
  post('/admin/dues','admin',({body:b,user})=>db.transaction(()=>{
    const month=text(b.month,7);day(month+'-01');
    const person=idOf(b.person),amount=integer(b.amount,0,10000000),paid=b.paid===true;
    if(!db.one('SELECT id FROM people WHERE id=?',person))fail(404,'회원을 찾을 수 없습니다.');
    db.run(`INSERT INTO dues VALUES(?,?,?,?) ON CONFLICT(person,month) DO UPDATE SET amount=excluded.amount,paid=excluded.paid`,
      person,month,amount,Number(paid));
    reconcileDues(db,person,month,paid?amount:0,user.id,seoulDate(),b.link===true);
    return {okay:true};
  }));
  post('/admin/ledger','admin',({body:b,user})=>{
    return {id:changedId(db.run('INSERT INTO ledger(day,description,amount,actor) VALUES(?,?,?,?)',
      day(b.day),text(b.description,180),integer(b.amount,-1000000000,1000000000),user.id))};
  });
  post('/admin/settings','admin',({body:b})=>db.transaction(()=>{
    const keys=['about','location','siteMap','publicMembers','publicTeams'];
    for(const k of keys) if(k in b) db.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      k,k==='siteMap'?httpsUrl(b[k]):text(b[k],k==='about'?500:120,false));
    return {okay:true};
  }));
}
