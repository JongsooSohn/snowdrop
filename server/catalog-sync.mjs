import { getSyncPage } from './catalog-source.mjs';

// Older rows have only a title/artist pair. Once matched, follow the upstream
// ID through corrections without replacing the local ID or the member's URL.
export function saveCatalogSong(db,item){
  const {title,artist,genre,difficulty,metadata}=item;
  const matches=db.all(`SELECT id,title,artist,genre,difficulty,metadata FROM songs
    WHERE json_extract(metadata,'$.catalogId')=? OR (title=? AND artist=?)`,item.id,title,artist);
  const exact=matches.find(row=>row.title===title&&row.artist===artist);
  if(matches.length>1)return {id:exact?.id??matches[0].id,skipped:true};
  const row=matches[0];
  if(!row){
    const inserted=db.run('INSERT INTO songs(title,artist,genre,difficulty,metadata) VALUES(?,?,?,?,?)',
      title,artist,genre,difficulty,JSON.stringify(metadata));
    return {id:Number(inserted.lastInsertRowid),changed:true};
  }
  const old=JSON.parse(row.metadata);
  // Two different catalog IDs may share a title and artist. Do not reassign favorites.
  if(old.catalogId&&old.catalogId!==item.id)return {id:row.id,skipped:true};
  const merged=JSON.stringify({...old,...metadata});
  if(!exact||row.genre!==genre||row.difficulty!==difficulty||row.metadata!==merged){
    db.run('UPDATE songs SET title=?,artist=?,genre=?,difficulty=?,metadata=? WHERE id=?',
      title,artist,genre,difficulty,merged,row.id);
    return {id:row.id,changed:true};
  }
  return {id:row.id};
}

export function beginCatalogSync(db,scheduled){
  db.run(`INSERT INTO catalog_sync(id,scheduled) VALUES(1,?)
    ON CONFLICT(id) DO UPDATE SET scheduled=excluded.scheduled,page=1,total=NULL,
    changed=0,skipped=0,restarts=0,completed=NULL WHERE excluded.scheduled>catalog_sync.scheduled`,scheduled);
  return db.one('SELECT * FROM catalog_sync WHERE id=1');
}

// One alarm per page keeps network I/O out of SQLite transactions. The cursor
// commits with the songs, so an alarm retry can safely resume after a restart.
export async function syncCatalogPage(db){
  const job=db.one('SELECT * FROM catalog_sync WHERE id=1 AND completed IS NULL');
  if(!job)return;
  const data=await getSyncPage(job.page,job.total);
  return db.transaction(()=>{
    if(!db.one('SELECT 1 FROM catalog_sync WHERE scheduled=? AND page=? AND completed IS NULL',job.scheduled,job.page))return;
    if(job.total!==null&&job.total!==data.total){
      // The upstream API uses offset pagination. Re-read if rows shifted.
      if(job.restarts>=2)throw new Error('Catalog size changed repeatedly during sync');
      db.run('UPDATE catalog_sync SET page=1,total=NULL,skipped=0,restarts=restarts+1 WHERE id=1');
    }else{
      let changed=0,skipped=data.skipped;
      for(const item of data.items){
        const result=saveCatalogSong(db,item);
        if(result.changed)changed++;
        if(result.skipped)skipped++;
      }
      db.run(`UPDATE catalog_sync SET page=?,total=?,changed=changed+?,skipped=skipped+?,completed=? WHERE id=1`,
        data.last?job.page:job.page+1,data.total,changed,skipped,data.last?Date.now():null);
    }
    return db.one('SELECT * FROM catalog_sync WHERE id=1');
  });
}
