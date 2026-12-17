import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { sheetSources } from './catalog-source.mjs';
import { openDatabase } from './db.mjs';

const [source, destination] = process.argv.slice(2);
if(!source||!destination||resolve(source)===resolve(destination)) {
  throw new Error('Usage: node server/import-catalog.mjs SOURCE_DB SNOWDROP_DB');
}
const sourceDb = new DatabaseSync(source,{readOnly:true});
const target = openDatabase(destination);
let imported = 0;
const schema = ['일렉기타','일렉기타','보컬','베이스','드럼','건반'];
try {
  const songs = sourceDb.prepare(`SELECT artist,title,genres_json,parts_json,vocals_json,origin,
    release_year,mood,instrument_notes_json,sources_json,profile_json FROM song_catalog`);
  target.transaction(()=>{
    for(const row of songs.iterate()){
      if(!row.title?.trim()||!row.artist?.trim()) continue;
      const profile=JSON.parse(row.profile_json);
      const sources=JSON.parse(row.sources_json);
      const url = sources.map(s=>s?.url).find(value=>{
        try {const candidate=new URL(value);return candidate.protocol==='https:'&&!candidate.username&&!candidate.password;}
        catch {return false;}
      })??'';
      const metadata={
        sources:sheetSources(sources),
        parts:[...new Set(JSON.parse(row.parts_json).flatMap((available,index)=>available&&schema[index]?[schema[index]]:[]))],
        origin:row.origin,year:row.release_year,mood:row.mood,summary:String(profile.summary??''),
        notes:JSON.parse(row.instrument_notes_json),vocals:JSON.parse(row.vocals_json),
      };
      target.run(`INSERT INTO songs(title,artist,genre,difficulty,url,metadata) VALUES(?,?,?,?,?,?)
        ON CONFLICT(title,artist) DO UPDATE SET genre=excluded.genre,difficulty=excluded.difficulty,
        url=excluded.url,metadata=excluded.metadata`,row.title.trim(),row.artist.trim(),JSON.parse(row.genres_json).join(', '),
        String(profile.difficulty??''),url,JSON.stringify(metadata));
      imported++;
    }
  });
} finally { sourceDb.close(); target.close(); }
console.log('Imported catalog records: '+imported);
