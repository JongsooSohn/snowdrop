const CATALOG_ORIGIN = 'https://band-song-helper.pages.dev';
const TEXT_KEYS = ['q','mood'];
const OPTIONS = {
  origin: ['any','korean','foreign','unknown'],
  vocal: ['any','male','female','duet','unknown'],
  era: ['any','before1980','1990s','2000s','2010s','2020s','unknown'],
  guitar2: ['any','yes','no'],
  keyboard: ['any','yes','no'],
  sort: ['registered','release_desc','release_asc','title','artist'],
};
const partLabels = ['일렉기타','기타 2','보컬','베이스','드럼','건반'];
const boundedString = (value, max) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const boundedList = (value, count = 12) => Array.isArray(value) ? value.filter(x=>typeof x==='string').slice(0,count).map(x=>boundedString(x,70)).filter(Boolean) : [];
const positive = (value,max) => Number.isInteger(value)&&value>0&&value<=max?value:null;

// Preserve the original catalog's per-provider IDs. Intermuz also publishes HTTP links.
function sheetSources(values) {
  const sources = new Map();
  for (const source of Array.isArray(values) ? values.slice(0,20) : []) {
    if (typeof source?.url !== 'string'||source.url.length>2048) continue;
    let url;
    try { url=new URL(source.url); } catch { continue; }
    if (url.username||url.password||url.port) continue;
    const host=url.hostname.replace(/^www\./,'');
    const name=host==='akbobada.com'?'악보바다':host==='intermuz.com'?'인터뮤즈':'';
    if (!name || !(url.protocol==='https:' || (url.protocol==='http:' && host==='intermuz.com' && url.pathname==='/shp/Prod/ProdOfMusc'))) continue;
    sources.set(url.href,{name,url:url.href});
  }
  return [...sources.values()];
}

function cleanSong(raw) {
  if (!positive(raw?.id,Number.MAX_SAFE_INTEGER)) return null;
  const title = boundedString(raw.title,180), artist = boundedString(raw.artist,180);
  if (!title || !artist) return null;
  const genres = boundedList(raw.genres);
  const parts = Array.isArray(raw.parts) ? partLabels.filter((_,i)=>raw.parts[i]===true||raw.parts[i]===1) : [];
  const difficulty = typeof raw.profile?.difficulty==='number'?String(raw.profile.difficulty):boundedString(raw.profile?.difficulty,55);
  return {id:raw.id,title,artist,genre:genres.join(' · '),difficulty,
    metadata:{catalogId:raw.id,genres,parts,sources:sheetSources(raw.sources),origin:raw.origin==='K'||raw.origin==='F'?raw.origin:'',
      year:positive(raw.releaseYear,2100),bpm:positive(raw.bpm,350),moods:boundedList(raw.moodTags,5),
      summary:boundedString(raw.profile?.summary,280)}};
}
function catalogRequest(input) {
  const u = new URL('/api/songs',CATALOG_ORIGIN);
  for(const key of TEXT_KEYS){
    const value=boundedString(input.get(key),key==='q'?90:60);
    if(value)u.searchParams.set(key,value);
  }
  const genres = new Set(boundedList(input.getAll('genre'),140));
  for(const genre of genres)u.searchParams.append('genre',genre);
  for(const [key,allowed] of Object.entries(OPTIONS)){
    const value=input.get(key);
    if(allowed.includes(value))u.searchParams.set(key,value);
  }
  u.searchParams.set('page',String(positive(Number(input.get('page')),4000)??1));
  u.searchParams.set('limit','20');
  u.searchParams.set('baseBand',input.get('baseBand')==='false'?'false':'true');
  return u;
}
async function catalogFetch(u,timeout){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try{
    const response=await fetch(u.href,{method:'GET',headers:{Accept:'application/json'},signal:controller.signal,redirect:'manual'});
    if(!response.ok)throw new Error('HTTP '+response.status);
    const data=await response.json();
    return data;
  }catch(error){
    console.warn('Catalog request failed',u.pathname,error.name,String(error.message).replace(/https?:\/\/[^ ]+/g,'[source]').slice(0,80));
    throw error;
  }finally{clearTimeout(timer);}
}
// Read the entire library, including songs outside the default band lineup.
// The upstream limit is 100. Never treat a truncated response as the last page.
async function getSyncPage(page,expectedTotal) {
  const size=100;
  const url=new URL('/api/songs',CATALOG_ORIGIN);
  url.search=new URLSearchParams({sort:'registered',baseBand:'false',page,limit:size}).toString();
  const data=await catalogFetch(url,15000);
  if(expectedTotal!=null&&Number.isSafeInteger(data.total)&&data.total>0&&expectedTotal!==data.total){
    return {total:data.total};
  }
  const remaining=data.total-(page-1)*size;
  if(!Number.isSafeInteger(data.total)||remaining<=0||data.page!==page||data.limit!==size||
     !Array.isArray(data.songs)||data.songs.length!==Math.min(size,remaining)){
    throw new Error('Incomplete catalog page '+page);
  }
  const items=data.songs.map(cleanSong).filter(Boolean);
  if(!items.length)throw new Error('No valid songs on page '+page);
  return {items,total:data.total,skipped:data.songs.length-items.length,last:remaining<=size};
}

async function getCatalog(input) {
  const u=catalogRequest(input);
  const data=await catalogFetch(u,6500);
  if(!Array.isArray(data.songs)||!Number.isSafeInteger(data.total)||data.total<0)throw new Error('Song catalog returned an unexpected result');
  const songs=data.songs.slice(0,20).map(cleanSong).filter(Boolean);
  const page=Number(u.searchParams.get('page'));
  return {items:songs,total:data.total,next:page*20<data.total&&page<4000?page+1:null};
}
let catalogOptions;
async function getCatalogOptions(){
  if(catalogOptions&&Date.now()-catalogOptions.updated<300000) return catalogOptions.data;
  const raw=await catalogFetch(new URL('/api/meta',CATALOG_ORIGIN),5000);
  const data={genres:boundedList(raw.genres,140),moods:boundedList(raw.moods,120)};
  catalogOptions={updated:Date.now(),data};
  return data;
}
export { getCatalog, getCatalogOptions, getSyncPage, sheetSources };
