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
let scopedIdentity;
let scopeSignal = new AbortController();
const loading = new Map();
export async function setCacheScope(user) {
  const scope=user?user.id+':'+user.revision:'';
  if(scope===scopedIdentity) return;
  scopeSignal.abort();
  scopeSignal=new AbortController();
  scopedIdentity=scope;
  await transaction('readwrite',store=>{
    const cursor=store.openCursor();
    cursor.onsuccess=()=>{
      const row=cursor.result;
      if(!row) return;
      if(!scope || !row.key.startsWith(scope+'|') || (row.value.saved && Date.now()-row.value.saved>14*86400000 && !row.key.includes('|archive:'))) row.delete();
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
  const key=scopedIdentity+'|archive:'+id;
  if(!scopedIdentity) return;
  if(value===undefined) return get(key).then(row=>row?.payload);
  return put({key,saved:Date.now(),payload:value});
};

export async function archiveBlob(archive,item,fetchMissing=true){
  const scope=scopedIdentity;
  if(!scope)return null;
  const key=scope+'|archive:'+archive+':media:'+item.id;
  const cached=await get(key);
  if(cached?.payload) return cached.payload;
  if(!fetchMissing)return null;
  const signal=scopeSignal.signal;
  const response=await fetch('/api/media/'+item.id+'?archive='+archive,{credentials:'same-origin',signal});
  if(!response.ok) throw new Error('보관 첨부 파일을 불러오지 못했습니다.');
  const blob=await response.blob();
  if(!signal.aborted&&scope===scopedIdentity)await put({key,saved:Date.now(),payload:blob});
  return blob;
}
export function restoreBlob(archive,id,blob) {
  if (!scopedIdentity) return;
  return put({key:scopedIdentity+'|archive:'+archive+':media:'+id,saved:Date.now(),payload:blob});
}
