import {session} from './auth.mjs';
import {createHash,timingSafeEqual,createHmac} from 'node:crypto';
import {channelAccess} from './community.mjs';
import {fail,text,integer} from './validation.mjs';

const chunk=4*1024*1024, maxFile=64*1024*1024;
const uuid='/([a-f0-9-]{36})', index='/([0-9]+)';
const digest=data=>createHash('sha256').update(data).digest('hex');
const hash=value=>{if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))fail(400,'체크섬을 확인해 주세요.');return value;};
const types=['image/jpeg','image/png','image/webp','image/gif'];
function checkImage(bytes,mime){
  const h=Buffer.from(bytes.subarray(0,16)).toString('hex');
  const ok={'image/jpeg':h.startsWith('ffd8ff'),'image/png':h.startsWith('89504e470d0a1a0a'),'image/gif':/^474946383[79]61/.test(h),'image/webp':h.startsWith('52494646')&&h.slice(16,24)==='57454250'};
  if(!ok[mime])fail(400,'사진 형식을 확인해 주세요.');
}
function segment(plan,part,size){
  if(part===0&&plan.thumb)return plan.thumb;
  if(part<1||part>plan.parts.length)fail(400,'잘못된 파일 조각입니다.');
  return {hash:plan.parts[part-1],size:Math.min(chunk,size-(part-1)*chunk)};
}
const partKey=(id,slot,part,checksum)=>'albums/'+id+'/'+slot+'/'+part+'-'+checksum;
export function albumService(db,config){
  function access(id,user){
    const a=db.one('SELECT a.*,f.channel FROM albums a JOIN feeds f ON f.id=a.feed WHERE a.id=? AND a.owner=?',id,user.id);
    if(!a)fail(404,'앨범을 찾을 수 없습니다.');
    channelAccess(db,user,a.channel);
    return a;
  }
  function status(a){
    const files=db.all('SELECT slot,verified FROM album_files WHERE album=? ORDER BY slot',a.id);
    const parts=db.all('SELECT slot,part FROM album_parts WHERE album=? ORDER BY slot,part',a.id);
    return {post:a.post,files:files.map(f=>({...f,parts:parts.filter(p=>p.slot===f.slot).map(p=>p.part)}))};
  }
  function info(id,slot){
    const row=db.one('SELECT * FROM album_files WHERE album=? AND slot=?',id,slot);
    if(!row)fail(404,'사진 정보를 찾을 수 없습니다.');
    return {...row,plan:JSON.parse(row.plan)};
  }
  function ticket(id,slot,expires){
    return createHmac('sha256',config.secret).update('album:'+id+':'+slot+':'+expires).digest('hex');
  }
  function lease(id,slot,part,query,user){
    const a=access(id,user);
    if(a.post)fail(409,'이미 게시한 앨범입니다.');
    const expires=Number(query.get('expires')), token=query.get('token')??'';
    if(!Number.isSafeInteger(expires)||expires<Date.now()||!/^[0-9a-f]{64}$/.test(token)||!timingSafeEqual(Buffer.from(token),Buffer.from(ticket(id,slot,expires))))fail(403,'업로드 주소가 만료되었습니다.');
    const f=info(id,slot), piece=segment(f.plan,part,f.size);
    return {...piece,key:partKey(id,slot,part,piece.hash),mime:part===0?'image/jpeg':part===1?JSON.parse(a.manifest)[slot].type:null};
  }
  function record(id,slot,part,checksum){
    const f=info(id,slot);
    if(segment(f.plan,part,f.size).hash!==checksum)fail(409,'미리보기를 다시 전송해 주세요.');
    db.run('INSERT OR IGNORE INTO album_parts(album,slot,part) VALUES(?,?,?)',id,slot,part);
  }
  function routes(get,post){
    post('/albums'+uuid,'active',({args:[id],body:b,user})=>{
      const feed=integer(b.feed), channel=db.one('SELECT channel FROM feeds WHERE id=?',feed);
      if(!channel)fail(404,'피드를 찾을 수 없습니다.');
      channelAccess(db,user,channel.channel);
      if(!Array.isArray(b.files)||!b.files.length||b.files.length>100)fail(400,'사진은 한 번에 100장까지 보낼 수 있습니다.');
      const manifest=JSON.stringify(b.files.map(f=>{
        if(!f||!types.includes(f.type))fail(400,'지원하는 사진 형식을 확인해 주세요.');
        return {name:text(f.name,180),type:f.type,size:integer(f.size,1,maxFile)};
      }));
      const caption=text(b.text??'',3000,false), shared=b.shared===true?1:0;
      db.run('INSERT OR IGNORE INTO albums(id,owner,feed,caption,shared,manifest,created) VALUES(?,?,?,?,?,?,?)',id,user.id,feed,caption,shared,manifest,Date.now());
      const a=access(id,user);
      if(a.feed!==feed||a.manifest!==manifest||a.caption!==caption||a.shared!==shared)fail(409,'앨범 정보가 변경되었습니다.');
      return status(a);
    });
    post('/albums'+uuid+'/file'+index,'active',({args:[id,s],body:b,user})=>{
      const a=access(id,user),slot=Number(s),file=JSON.parse(a.manifest)[slot];
      if(!file||a.post)fail(409,'업로드할 사진을 확인해 주세요.');
      if(!Array.isArray(b.parts)||b.parts.length!==Math.ceil(file.size/chunk))fail(400,'파일 조각 수를 확인해 주세요.');
      const plan={hash:hash(b.hash),parts:b.parts.map(hash),thumb:b.thumb?{hash:hash(b.thumb.hash),size:integer(b.thumb.size,1,512*1024)}:null};
      if(plan.parts.length===1&&plan.parts[0]!==plan.hash)fail(400,'원본 체크섬을 확인해 주세요.');
      db.run('INSERT OR IGNORE INTO album_files(album,slot,plan,size,preview) VALUES(?,?,?,?,?)',id,slot,JSON.stringify(plan),file.size,plan.thumb?1:0);
      const saved=info(id,slot);
      if(saved.plan.hash!==plan.hash||JSON.stringify(saved.plan.parts)!==JSON.stringify(plan.parts))fail(409,'처음 선택한 원본 사진이 필요합니다.');
      const parts=db.all('SELECT part FROM album_parts WHERE album=? AND slot=?',id,slot).map(r=>r.part);
      // A browser may recreate a thumbnail differently after reload. It can replace an unsealed preview.
      if(!saved.verified&&!parts.includes(0)&&JSON.stringify(saved.plan.thumb)!==JSON.stringify(plan.thumb)){
        db.run('UPDATE album_files SET plan=?,preview=? WHERE album=? AND slot=?',JSON.stringify(plan),plan.thumb?1:0,id,slot);
      }
      const expires=Date.now()+3600000;
      return {verified:saved.verified,parts,query:'?expires='+expires+'&token='+ticket(id,slot,expires)};
    });
    post('/albums'+uuid+'/verify'+index,'active',async({args:[id,s],user})=>{
      const a=access(id,user),slot=Number(s),f=info(id,slot);
      if(f.verified)return {ok:true};
      const n=db.one('SELECT COUNT(*) AS n FROM album_parts WHERE album=? AND slot=?',id,slot).n;
      if(n!==f.plan.parts.length+(f.preview?1:0))fail(409,'전송할 조각이 남았습니다.');
      if(f.plan.parts.length>1){
        const sum=createHash('sha256');
        for(const [i,h] of f.plan.parts.entries())sum.update(await config.objects.read(partKey(a.id,slot,i+1,h)));
        if(sum.digest('hex')!==f.plan.hash)fail(400,'원본 바이트가 일치하지 않습니다.');
      }
      db.run('UPDATE album_files SET verified=1 WHERE album=? AND slot=?',id,slot);
      return {ok:true};
    });
    post('/albums'+uuid+'/publish','active',({args:[id],user})=>db.transaction(()=>{
      const a=access(id,user);
      if(a.post)return {id:a.post};
      const files=JSON.parse(a.manifest),ready=db.all('SELECT slot,plan FROM album_files WHERE album=? AND verified=1 ORDER BY slot',id);
      if(ready.length!==files.length)fail(409,'사진 전송이 끝나지 않았습니다.');
      const post=Number(db.run('INSERT INTO posts(feed,author,body) VALUES(?,?,?)',a.feed,user.id,a.caption).lastInsertRowid);
      db.run('INSERT INTO chat_posts VALUES(?,?)',post,a.shared);
      for(const {slot,plan} of ready){
        const f=files[slot], m=db.run('INSERT INTO media(post,mime,name,digest,bytes) VALUES(?,?,?,?,?)',post,f.type,f.name,JSON.parse(plan).hash,Buffer.alloc(0));
        db.run('UPDATE album_files SET media=? WHERE album=? AND slot=?',Number(m.lastInsertRowid),id,slot);
      }
      db.run('UPDATE albums SET post=? WHERE id=?',post,id);
      return {id:post};
    }));
  }
  async function serve(media,preview,response){
    const f=db.one('SELECT * FROM album_files WHERE media=?',media.id);
    if(!f)return false;
    const plan=JSON.parse(f.plan),thumb=preview&&plan.thumb;
    const keys=thumb?[partKey(f.album,f.slot,0,thumb.hash)]:plan.parts.map((h,i)=>partKey(f.album,f.slot,i+1,h));
    let i=0;
    const stream=new ReadableStream({async pull(c){try{c.enqueue(await config.objects.read(keys[i++]));if(i===keys.length)c.close();}catch(e){c.error(e);}}});
    response.writeHead(200,{'Content-Type':thumb?'image/jpeg':media.mime,'Content-Length':thumb?thumb.size:f.size,'Cache-Control':'private, no-cache'});
    await response.stream(stream);
    return true;
  }
  function authorize(url,headers){
    const match=albumUploadPath.exec(url.pathname);
    if(!match)fail(404,'사진 전송 주소를 확인해 주세요.');
    if(headers.origin!==(config.origin??url.origin))fail(403,'허용된 페이지에서 요청해 주세요.');
    const user=session(db,{headers});
    if(!user||user.status!=='active')fail(403,'활동 중인 회원만 이용할 수 있습니다.');
    const [,id,s,p]=match,slot=Number(s),part=Number(p);
    return {...lease(id,slot,part,url.searchParams,user),id,slot,part};
  }
  return {authorize,record,routes,serve};
}

export async function receivePart(body,lease,store){
  let size=0;const blocks=[];
  for await(const block of body){
    size+=block.byteLength;if(size>lease.size)fail(413,'파일 크기가 다릅니다.');
    blocks.push(block);
  }
  const bytes=Buffer.concat(blocks,size);
  if(size!==lease.size||digest(bytes)!==lease.hash)fail(400,'파일 체크섬이 일치하지 않습니다.');
  if(lease.mime)checkImage(bytes,lease.mime);
  await store.put(lease.key,bytes);
}

export const albumUploadPath=/^\/api\/albums\/([a-f0-9-]{36})\/data\/(\d{1,2})\/(\d{1,2})$/;

export function sqliteAlbumStore(db){
  return {
    put(key,bytes){
      db.transaction(()=>{
        for(let offset=0;offset<bytes.length;offset+=512*1024){
          db.run('INSERT OR REPLACE INTO album_chunks(key,offset,bytes) VALUES(?,?,?)',key,offset,bytes.subarray(offset,offset+512*1024));
        }
      });
    },
    read(key){
      const rows=db.all('SELECT bytes FROM album_chunks WHERE key=? ORDER BY offset',key);
      if(!rows.length)throw new Error('Missing album data');
      return Buffer.concat(rows.map(row=>Buffer.from(row.bytes)));
    }
  };
}
