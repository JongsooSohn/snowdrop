// Keep cached responses account-scoped. Every app start checks the session before reading member data.
const database = new Promise((resolve) => {
  if (!globalThis.indexedDB) return resolve(null);
  const request = indexedDB.open('snowdrop-cache',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('pages',{keyPath:'key'});
  request.onsuccess=()=>resolve(request.result);
  request.onerror=request.onblocked=()=>resolve(null);
});
async function transaction(mode, callback) {
  const db=await database;
  if(!db) return;
  return new Promise((resolve)=>{
    try {
      const work=db.transaction('pages',mode);
      const request=callback(work.objectStore('pages'));
      work.oncomplete=()=>resolve(request?.result);
      work.onerror=work.onabort=()=>resolve(undefined);
    } catch { resolve(undefined); }
  });
}
const get=(key)=>transaction('readonly',store=>store.get(key));
const put=(item)=>transaction('readwrite',store=>store.put(item));
let scopedIdentity,archiveOwner='';
const transfers=new Map();
export const progress=new Map();
let scopeSignal = new AbortController();
const loading = new Map();
export async function setCacheScope(user) {
  const scope=user?user.id+':'+user.revision:'';
  if(scope===scopedIdentity) return;
  scopeSignal.abort();
  scopeSignal=new AbortController();
  scopedIdentity=scope;
  archiveOwner=user?'archive:'+user.id+'|':'';
  progress.clear();
  transfers.clear();
  await transaction('readwrite',store=>{
    const cursor=store.openCursor();
    cursor.onsuccess=()=>{
      const row=cursor.result;
      if(!row) return;
      if(!scope || (!row.key.startsWith(archiveOwner) && (!row.key.startsWith(scope+'|') || Date.now()-row.value.saved>14*86400000)))row.delete();;
      row.continue();
    };
  });
}
export async function api(path,{data,signal,headers={}}={}) {
  const response=await fetch('/api'+path,{
    method:data===undefined?'GET':'POST',
    headers:data===undefined?headers:{...headers,'Content-Type':'application/json'},
    body:data===undefined?undefined:JSON.stringify(data), signal,
    credentials:'same-origin',cache:'no-store',
  });
  if(response.status===304) return {etag:response.headers.get('ETag'),unchanged:true};
  const payload=await response.json();
  if(!response.ok) throw Object.assign(new Error(payload.error??'데이터를 불러오지 못했습니다.'),{status:response.status});
  return {payload,etag:response.headers.get('ETag')};
}
export const send=(path,data)=>api(path,{data}).then(x=>x.payload);
export const read=(path)=>api(path).then(x=>x.payload);

export async function page(path,{showCached,refresh=true,ttl=35_000}={}) {
  const scope=scopedIdentity;
  const signal=scopeSignal.signal;
  if(!scope) return read(path);
  const key=scope+'|'+path;
  const cached=await get(key);
  if (signal.aborted) throw new DOMException('권한이 변경되었습니다.','AbortError');
  if(cached) {
    showCached?.(cached.payload);
    if(!refresh || Date.now()-cached.saved<ttl) return cached.payload;
  }
  let job=loading.get(key);
  if(!job) {
    job=(async()=>{
      const result=await api(path,{signal,headers:cached?.etag?{'If-None-Match':cached.etag}:{}});
      if(signal.aborted) throw new DOMException('권한이 변경되었습니다.','AbortError');
      const payload=result.unchanged?cached.payload:result.payload;
      await put({key,saved:Date.now(),payload,etag:result.etag});
      return payload;
    })();
    loading.set(key,job);
    void job.finally(()=>loading.delete(key)).catch(()=>{});
  }
  return job;
}
export const archiveCache=(id,value)=>{
  const key=archiveOwner+id;
  if(!scopedIdentity) return;
  if(value===undefined) return get(key).then(row=>row?.payload);
  return put({key,saved:Date.now(),payload:value});
};

export async function archiveBlob(archive,item,fetchMissing=true){
  const scope=scopedIdentity;
  if(!scope)return null;
  const key=archiveOwner+archive+':media:'+item.id;
  const signal=scopeSignal.signal;
  const cached=await get(key);
  signal.throwIfAborted();
  if(cached?.payload) return cached.payload;
  if(!fetchMissing)return null;
  const response=await fetch('/api/media/'+item.id+'?archive='+archive,{credentials:'same-origin',signal});
  if(!response.ok) throw new Error('보관 첨부 파일을 불러오지 못했습니다.');
  const blob=await response.blob();
  signal.throwIfAborted();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
  signal.throwIfAborted();
  if(digest!==item.digest||blob.size!==item.length)throw new Error('원본 검증 실패');
  await put({key,saved:Date.now(),payload:blob});
  return blob;
}
export function restoreBlob(archive,id,blob) {
  if (!scopedIdentity) return;
  return put({key:archiveOwner+archive+':media:'+id,saved:Date.now(),payload:blob});
}

export function preserve(record) {
  const id=record.id,signal=scopeSignal.signal;
  if(!archiveOwner||transfers.has(id))return;
  const update=message=>{
    if(signal.aborted)return;
    progress.set(id,message);
    window.dispatchEvent(new CustomEvent('archive-status',{detail:id}));
  };
  transfers.set(id,true);
  update('활동 기록 확정 · 기기 저장 확인 중');
  void (async()=>{
    const a=await archiveCache(id)??await read('/archives/'+id);
    signal.throwIfAborted();
    if(a.frozen!==record.frozen)throw new Error('보관 일시 불일치');
    if(!await archiveCache(id,a))throw new Error('저장 공간 부족');
    const files=a.feeds.flatMap(f=>f.items.flatMap(p=>p.media));
    let saved=0,missing=0;
    for(const file of files){
      signal.throwIfAborted();
      try{
        await archiveBlob(id,file);
        signal.throwIfAborted();
        if(await archiveBlob(id,file,false))saved++;
        else {missing+=file.length;break;}
      }catch(error){
        if(signal.aborted)return;
        missing+=file.length;
        if(!navigator.onLine)break;
      }
      update('활동 기록 확정 · 기기에 원본 '+saved+'/'+files.length+'개 저장');
    }
    update(saved===files.length?'기기에 기록과 원본 '+saved+'개 저장 완료':
      '원본 '+saved+'/'+files.length+'개 저장 · 연결과 여유 공간을 확인하고 이어받으세요. 미저장 용량 최소 '+Math.ceil(missing/1048576)+'MB');
  })().catch(()=>update('활동 기록 확정 · 기기 저장 대기 중입니다. 연결과 저장 공간을 확인하세요.'))
    .finally(()=>{if(!signal.aborted)transfers.delete(id);});
}
