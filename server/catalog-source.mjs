const CATALOG_ORIGIN = 'https://band-song-helper.pages.dev';
const TEXT_KEYS = ['q','genre','mood'];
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

function cleanSong(raw) {
  if (!positive(raw?.id,Number.MAX_SAFE_INTEGER)) return null;
  const title = boundedString(raw.title,180), artist = boundedString(raw.artist,180);
  if (!title || !artist) return null;
  const genres = boundedList(raw.genres);
  const parts = Array.isArray(raw.parts) ? partLabels.filter((_,i)=>raw.parts[i]===true||raw.parts[i]===1) : [];
  const difficulty = typeof raw.profile?.difficulty==='number'?String(raw.profile.difficulty):boundedString(raw.profile?.difficulty,55);
  return {id:raw.id,title,artist,genre:genres.join(' · '),difficulty,
    metadata:{genres,parts,origin:raw.origin==='K'||raw.origin==='F'?raw.origin:'',
      year:positive(raw.releaseYear,2100),bpm:positive(raw.bpm,350),moods:boundedList(raw.moodTags,5),
      summary:boundedString(raw.profile?.summary,280)}};
}
function catalogRequest(input) {
  const u = new URL('/api/songs',CATALOG_ORIGIN);
  for(const key of TEXT_KEYS){
    const value=boundedString(input.get(key),key==='q'?90:60);
    if(value)u.searchParams.set(key,value);
  }
  for(const [key,allowed] of Object.entries(OPTIONS)){
    const value=input.get(key);
    if(allowed.includes(value))u.searchParams.set(key,value);
  }
  u.searchParams.set('page',String(positive(Number(input.get('page')),4000)??1));
  u.searchParams.set('limit','20');
  u.searchParams.set('baseBand',input.get('baseBand')==='true'?'true':'false');
  return u;
}
async function getCatalog(input) {
  const u=catalogRequest(input);
  const response=await fetch(u,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(6500),redirect:'error'});
  if(!response.ok)throw new Error('Song catalog failed with HTTP '+response.status);
  const data=await response.json();
  if(!Array.isArray(data.songs)||!Number.isSafeInteger(data.total)||data.total<0)throw new Error('Song catalog returned an unexpected result');
  const songs=data.songs.slice(0,20).map(cleanSong).filter(Boolean);
  const page=Number(u.searchParams.get('page'));
  return {items:songs,total:data.total,next:page*20<data.total&&page<4000?page+1:null};
}
let catalogOptions;
async function getCatalogOptions(){
  if(catalogOptions&&Date.now()-catalogOptions.updated<300000) return catalogOptions.data;
  const response=await fetch(new URL('/api/meta',CATALOG_ORIGIN),{headers:{Accept:'application/json'},signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!response.ok)throw new Error('Song filters are temporarily unavailable');
  const raw=await response.json();
  const data={genres:boundedList(raw.genres,140),moods:boundedList(raw.moods,120)};
  catalogOptions={updated:Date.now(),data};
  return data;
}
export { getCatalog, getCatalogOptions };
