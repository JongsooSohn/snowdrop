// Persist the transfer manifest separately so resuming never loads a whole album into memory.
const chunkSize=4*1024*1024;
const database=new Promise(resolve=>{
  if(!window.indexedDB)return resolve(null);
  const open=indexedDB.open('snowdrop-photo-uploads',1);
  open.onupgradeneeded=()=>{
    open.result.createObjectStore('jobs',{keyPath:'id'}).createIndex('owner','owner');
    open.result.createObjectStore('photos');
  };
  open.onsuccess=()=>resolve(open.result);
  open.onerror=open.onblocked=()=>resolve(null);
});
async function dbCall(store,mode,fn){
  const db=await database;
  if(!db)throw new Error('이 기기에 전송 목록을 저장할 수 없습니다.');
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(store,mode),result=fn(tx.objectStore(store));
    tx.oncomplete=()=>resolve(result?.result);
    tx.onabort=tx.onerror=()=>reject(tx.error??new Error('저장 공간을 확인해 주세요.'));
  });
}
const jobs=new Map(), memory=new Map();
let owner=null,epoch=0,controller=new AbortController(),busy=false;
const emit=()=>window.dispatchEvent(new Event('album-progress'));
const key=(job,slot)=>job.id+'/'+slot;
const describe=f=>({name:f.name,type:f.type,size:f.size});
function assertActive(job){
  if(job.cancelled||job.owner!==owner||job.epoch!==epoch)throw new DOMException('Session changed','AbortError');
}
export async function setAlbumUser(id){
  if(owner===id)return;
  controller.abort();controller=new AbortController();
  owner=id;const version=++epoch;
  jobs.clear();memory.clear();emit();
  if(!id)return;
  const saved=await dbCall('jobs','readonly',s=>s.index('owner').getAll(id)).catch(()=>[]);
  if(version!==epoch)return;
  for(const job of saved)if(!jobs.has(job.id))jobs.set(job.id,{...job,epoch,ready:true,done:0});
  emit();pump();
}
export function enqueuePhotos(feed,text,shared,files){
  if(!owner)throw new Error('로그인이 필요합니다.');
  const job={id:crypto.randomUUID(),owner,feed:Number(feed),text,shared,files:files.map(describe),preparing:true,created:Date.now()};
  const entry={...job,epoch,done:0,ready:false};
  files.forEach((file,slot)=>memory.set(key(job,slot),file));
  jobs.set(job.id,entry);emit();
  entry.staging=(async()=>{
    try{
      await dbCall('jobs','readwrite',s=>s.put(job));
      entry.ready=true;emit();pump();
      for(let i=0;i<files.length;i++){
        assertActive(entry);
        await dbCall('photos','readwrite',s=>s.put(files[i],key(job,i)));
        memory.delete(key(job,i));
      }
    }catch(error){
      if(error.name==='AbortError')return;
      entry.volatile=true;
    }
    entry.ready=true;emit();pump();
  })();
}
const hex=buffer=>Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('');
const hash=async data=>hex(await crypto.subtle.digest('SHA-256',data));
let previewTail=Promise.resolve();
const previews=new WeakMap();
export function photoPreview(file){
  if(!previews.has(file)){
    const task=previewTail.then(()=>thumbnail(file));
    previewTail=task.catch(()=>{});
    previews.set(file,task);
  }
  return previews.get(file);
}
// Keep small files byte-for-byte. Decode one large photo at a time, in display
// orientation, before computing the server manifest and any checksums.
export async function fitPhoto(file){
  if(!file.type.startsWith('image/'))return file;
  const image=new Image(),url=URL.createObjectURL(file);
  try{
    image.src=url;
    await image.decode();
    const scale=1080/Math.max(image.naturalWidth,image.naturalHeight);
    if(scale>=1)return file;
    // Never turn a large animation into one still frame without notice.
    if(file.type==='image/gif'||(file.type==='image/webp'&&(new Uint8Array(await file.slice(20,21).arrayBuffer())[0]&2)&&
      await file.slice(12,16).text()==='VP8X')||(file.type==='image/png'&&(await file.slice(0,4096).text()).includes('acTL')))
      throw new Error('GIF 및 애니메이션은 긴 변 1080px 이하만 지원합니다.');
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,file.type,.94));
    if(!blob)throw new Error('사진을 변환할 수 없습니다.');
    const name=blob.type===file.type?file.name:file.name.replace(/\.[^.]*$/,'')+'.png';
    return new File([blob],name,{type:blob.type,lastModified:file.lastModified});
  }catch(error){
    throw Object.assign(new Error(file.name+' · '+(error.name==='EncodingError'?'사진을 열 수 없습니다.':error.message)),{status:400});
  }finally{image.removeAttribute('src');URL.revokeObjectURL(url);}
}
async function thumbnail(file){
  let bitmap;
  try{
    const url=URL.createObjectURL(file),image=new Image();
    try{
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});
      const ratio=Math.min(1,480/Math.max(image.naturalWidth,image.naturalHeight));
      const width=Math.max(1,Math.round(image.naturalWidth*ratio)),height=Math.max(1,Math.round(image.naturalHeight*ratio));
      bitmap=await createImageBitmap(file,{resizeWidth:width,resizeHeight:height,resizeQuality:'medium'});
    }finally{image.removeAttribute('src');URL.revokeObjectURL(url);}
    const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.8));
  }catch{return null;}finally{bitmap?.close();}
}
async function request(job,path,data,put=false){
  assertActive(job);
  const result=await fetch('/api/albums/'+job.id+path,{
    method:put?'PUT':'POST',credentials:'same-origin',signal:job.stop?AbortSignal.any([controller.signal,job.stop.signal]):controller.signal,
    headers:{'Content-Type':put?'application/octet-stream':'application/json'},
    body:put?data:JSON.stringify(data)
  });
  const json=await result.json().catch(()=>({}));
  if(!result.ok)throw Object.assign(new Error(json.error??'사진 전송에 실패했습니다.'),{status:result.status});
  return json;
}
// Serialize full-file hashing so three large originals never occupy the JS heap together.
let hashTail=Promise.resolve();
function digestFile(file){
  const pending=hashTail.then(async()=>{
    const bytes=await file.arrayBuffer(),parts=[];
    for(let offset=0;offset<bytes.byteLength;offset+=chunkSize){
      parts.push(await hash(new Uint8Array(bytes,offset,Math.min(chunkSize,bytes.byteLength-offset))));
    }
    return {parts,checksum:parts.length===1?parts[0]:await hash(bytes)};
  });
  hashTail=pending.catch(()=>{});
  return pending;
}
async function stagedFile(job,slot){
  const file=memory.get(key(job,slot))??await dbCall('photos','readonly',s=>s.get(key(job,slot))).catch(()=>null);
  if(!file)throw Object.assign(new Error('이어서 보낼 원본 사진을 다시 선택해 주세요.'),{reselect:true});
  return file;
}
async function preparePhotos(job){
  await job.staging;
  for(let slot=0;slot<job.files.length;slot++){
    assertActive(job);
    job.failedSlot=slot;
    const file=await stagedFile(job,slot);
    const photo=await fitPhoto(file);
    assertActive(job);
    if(photo!==file){
      memory.set(key(job,slot),photo);
      try{
        await dbCall('photos','readwrite',s=>s.put(photo,key(job,slot)));
        memory.delete(key(job,slot));
      }catch{job.volatile=true;}
    }
    job.files[slot]=describe(photo);
    job.done=slot+1;emit();
  }
  const {id,owner,feed,text,shared,files,created}=job;
  await dbCall('jobs','readwrite',s=>s.put({id,owner,feed,text,shared,files,created})).catch(()=>{job.volatile=true;});
  job.preparing=false;job.done=0;job.failedSlot=null;emit();
}
async function uploadFile(job,slot){
  const file=await stagedFile(job,slot);
  const {parts,checksum}=await digestFile(file);
  const preview=await photoPreview(file),thumb=preview?{hash:await hash(await preview.arrayBuffer()),size:preview.size}:null;
  const plan=await request(job,'/file/'+slot,{parts,hash:checksum,thumb});
  if(plan.verified)return;
  const put=(part,blob)=>request(job,'/data/'+slot+'/'+part+plan.query,blob,true);
  if(thumb&&!plan.parts.includes(0))await put(0,preview);
  for(let i=0;i<parts.length;i++){
    if(!plan.parts.includes(i+1))await put(i+1,file.slice(i*chunkSize,(i+1)*chunkSize));
  }
  await request(job,'/verify/'+slot,{});
}
async function transfer(job){
  job.stop=new AbortController();
  job.failedSlot=null;
  if(job.preparing)await preparePhotos(job);
  const state=await request(job,'',{feed:job.feed,text:job.text,shared:job.shared,files:job.files});
  if(!state.post){
    const complete=new Set(state.files.filter(f=>f.verified).map(f=>f.slot));
    const remaining=job.files.map((_,i)=>i).filter(i=>!complete.has(i));
    job.done=complete.size;emit();
    let cursor=0,failure;
    async function worker(){
      while(cursor<remaining.length&&!failure){
        const slot=remaining[cursor++];
        try{await uploadFile(job,slot);job.done++;emit();}
        catch(error){if(!failure)job.failedSlot=slot;failure??=error;}
      }
    }
    await Promise.all(Array.from({length:Math.min(remaining.length,3)},worker));
    if(failure)throw failure;
    assertActive(job);
    job.publishing=true;emit();
    await request(job,'/publish',{});
  }
  assertActive(job);
  await dispose(job);
  window.dispatchEvent(new CustomEvent('album-published',{detail:{feed:job.feed}}));
}
async function dispose(job){
  await job.staging;
  await dbCall('photos','readwrite',s=>job.files.forEach((_,i)=>s.delete(key(job,i)))).catch(()=>{});
  await dbCall('jobs','readwrite',s=>s.delete(job.id)).catch(()=>{});
  job.files.forEach((_,i)=>memory.delete(key(job,i)));
  if(jobs.get(job.id)===job)jobs.delete(job.id);emit();
}
async function pump(){
  if(busy)return;
  busy=true;
  try{
    for(;;){
      const job=Array.from(jobs.values()).find(j=>j.ready&&!j.error&&!j.cancelled);
      if(!job)break;
      try{
        if(navigator.locks)await navigator.locks.request('snowdrop-album-'+job.id,()=>transfer(job));
        else await transfer(job);
      }catch(error){
        if(job.epoch!==epoch||job.cancelled)continue;
        job.publishing=false;
        job.error=error.message;job.reselect=error.reselect;emit();
        if(!error.reselect&&(!error.status||error.status>=500)&&(job.retries??0)<3){
          job.retries=(job.retries??0)+1;
          setTimeout(()=>{if(jobs.get(job.id)===job){job.error='';emit();pump();}},1000*2**job.retries);
        }
      }
    }
  }finally{busy=false;}
}
window.addEventListener('online',()=>{for(const job of jobs.values())if(!job.reselect)job.error='';emit();pump();});
export function paintAlbumJobs(){
  const box=document.querySelector('#album-outbox');if(!box)return;
  box.replaceChildren();
  for(const job of jobs.values()){
    if(job.feed!==Number(box.dataset.feed))continue;
    const row=document.createElement('div'),text=document.createElement('span'),progress=document.createElement('progress');
    row.className='album-transfer';progress.max=job.files.length;progress.value=job.done;
    text.textContent=(job.text?job.text+' · ':'')+'사진 '+job.done+'/'+job.files.length+'장 '+(job.error?'전송 대기':job.ready&&!job.preparing?'전송 중':'준비 중');
    row.append(text,progress);
    if(!job.publishing){
      const cancel=document.createElement('button');
      cancel.type='button';cancel.className='inline';cancel.textContent='전송 취소';
      cancel.onclick=()=>{
        if(job.publishing||!confirm('이 사진 묶음의 전송을 취소할까요? 기기의 원본은 유지됩니다.'))return;
        job.cancelled=true;job.stop?.abort();jobs.delete(job.id);emit();void dispose(job);
      };
      row.append(cancel);
    }
    if(job.volatile){const note=document.createElement('small');note.textContent='기기 저장 공간이 부족합니다. 전송이 끝날 때까지 이 창을 열어 두세요.';row.append(note);}
    if(job.error){
      if(job.failedSlot!=null){
        const slot=job.failedSlot;
        const file=memory.get(key(job,slot))??dbCall('photos','readonly',s=>s.get(key(job,slot)));
        void Promise.resolve(file).then(photo=>photo&&photoPreview(photo)).then(thumb=>{
          if(!row.isConnected||!thumb)return;
          const img=new Image(),src=URL.createObjectURL(thumb);
          img.alt=job.files[slot].name;
          img.onload=img.onerror=()=>URL.revokeObjectURL(src);
          img.src=src;row.prepend(img);
        }).catch(()=>{});
      }
      const detail=document.createElement('small');detail.textContent=(job.failedSlot!=null?(job.failedSlot+1)+'번 '+job.files[job.failedSlot].name+' · ':'')+job.error;row.append(detail);
      if(job.reselect){
        const input=document.createElement('input');input.type='file';input.multiple=true;input.accept='image/*';input.setAttribute('aria-label','전송할 원본 다시 선택');
        input.onchange=async()=>{
          const chosen=Array.from(input.files);
          for(const [i,f] of job.files.entries()){
            const at=chosen.findIndex(b=>b.name===f.name&&b.size===f.size&&(!b.type||b.type===f.type));
            if(at<0)continue;
            const [blob]=chosen.splice(at,1);memory.set(key(job,i),blob);
            await dbCall('photos','readwrite',s=>s.put(blob,key(job,i))).catch(()=>{});
          }
          job.error='';job.reselect=false;emit();pump();
        };
        row.append(input);
      }else{
        const retry=document.createElement('button');retry.type='button';retry.textContent='미완료 사진 다시 시도';
        retry.onclick=()=>{job.error='';job.retries=0;emit();pump();};row.append(retry);
      }
    }
    box.append(row);
  }
}
window.addEventListener('album-progress',paintAlbumJobs);
