import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDatabase } from '../server/db.mjs';
import { beginCatalogSync, syncCatalogPage } from '../server/catalog-sync.mjs';

const tuesday=Date.parse('2026-12-22T09:00:00+09:00');
const week=7*24*3600*1000;
test('Cloudflare schedules Tuesday 09:00 Seoul in both environments',()=>{
  const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
  for(const env of [config,config.env.development])assert.deepEqual(env.triggers.crons,['0 0 * * TUE']);
});

test('catalog resumes at incomplete page, ignores duplicate triggers and retains song identity across weeks',async t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  db.run(`INSERT INTO songs (id,title,artist,url,metadata) VALUES(42,'곡 1','밴드','https://example.test/','{"custom":"keep"}')`);
  const library=Array.from({length:101},(_,i)=>({id:500+i,title:'곡 '+(i+1),artist:'밴드',genres:['록'],parts:[false]}));
  let truncated=true;
  const requests=[];
  t.mock.method(globalThis,'fetch',async href=>{
    const url=new URL(href);
    assert.equal(url.origin+url.pathname,'https://band-song-helper.pages.dev/api/songs');
    assert.equal(url.searchParams.get('baseBand'),'false');
    const page=Number(url.searchParams.get('page')),limit=Number(url.searchParams.get('limit'));
    requests.push(page);
    const songs=page===2&&truncated?[]:library.slice((page-1)*limit,page*limit);
    return Response.json({page,limit,total:library.length,songs});
  });
  beginCatalogSync(db,tuesday);
  assert.equal((await syncCatalogPage(db)).page,2);
  await assert.rejects(syncCatalogPage(db),/Incomplete catalog page 2/);
  assert.equal(beginCatalogSync(db,tuesday).page,2);
  assert.equal(db.one('SELECT count(*) AS n FROM songs').n,100);
  truncated=false;
  const completed=await syncCatalogPage(db);
  assert.ok(completed.completed);
  assert.equal(completed.changed,101);
  assert.equal(beginCatalogSync(db,tuesday).completed,completed.completed);
  assert.equal(await syncCatalogPage(db),undefined);
  assert.deepEqual(requests,[1,2,2]);

  Object.assign(library[0],{title:'새 제목',bpm:120,genres:['팝'],profile:{difficulty:3}});
  library.unshift({id:999,title:'신곡',artist:'밴드'});
  beginCatalogSync(db,tuesday+week);
  await syncCatalogPage(db);
  const next=await syncCatalogPage(db);
  assert.equal(next.changed,2);
  assert.equal(next.total,102);
  const saved=db.one('SELECT * FROM songs WHERE id=42');
  assert.equal(saved.title,'새 제목');
  assert.equal(saved.genre,'팝');
  assert.equal(saved.difficulty,'3');
  assert.equal(saved.url,'https://example.test/');
  assert.equal(JSON.parse(saved.metadata).custom,'keep');
  assert.equal(JSON.parse(saved.metadata).bpm,120);
  assert.equal(db.one('SELECT count(*) AS n FROM songs').n,102);
  assert.equal(beginCatalogSync(db,tuesday).scheduled,tuesday+week);
});

test('a new schedule supersedes an in-flight response',async t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  beginCatalogSync(db,tuesday);
  t.mock.method(globalThis,'fetch',async()=>{
    beginCatalogSync(db,tuesday+week);
    return Response.json({page:1,limit:100,total:1,songs:[{id:1,title:'이전 응답',artist:'밴드'}]});
  });
  assert.equal(await syncCatalogPage(db),undefined);
  assert.equal(db.one('SELECT count(*) AS n FROM songs').n,0);
  assert.equal(db.one('SELECT scheduled FROM catalog_sync').scheduled,tuesday+week);
});

test('catalog restarts pagination if songs are removed between pages',async t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  const songs=Array.from({length:100},(_,id)=>({id:id+1,title:'곡 '+id,artist:'팀'}));
  let total=101;
  t.mock.method(globalThis,'fetch',async href=>{
    const page=Number(new URL(href).searchParams.get('page'));
    return Response.json({page,limit:100,total,songs:page===1?songs:[]});
  });
  beginCatalogSync(db,tuesday);
  await syncCatalogPage(db);
  total=100;
  assert.equal((await syncCatalogPage(db)).page,1);
  const done=await syncCatalogPage(db);
  assert.ok(done.completed);
  assert.equal(done.restarts,1);
  assert.equal(done.changed,100);
});
