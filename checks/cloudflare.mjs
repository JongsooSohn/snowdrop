import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';

const scratch = await mkdtemp(join(tmpdir(),'snowdrop-workers-'));
const email = 'ops@example.test';
const password = 'test-only-operations-password';
const childWorkers = new Set();

async function start(environment) {
  const finder = createServer();
  finder.listen(0,'127.0.0.1');
  await once(finder,'listening');
  const {port} = finder.address();
  await new Promise(resolve=>finder.close(resolve));
  const origin = 'http://127.0.0.1:'+port;
  const options = [
    'node_modules/wrangler/bin/wrangler.js','dev','--local','--ip','127.0.0.1','--port',String(port),
    '--persist-to',join(scratch,environment),
    ...(environment==='production'?['--var','SNOWDROP_SECRET:test-only-runtime-secret-0000000000']:[]),
    '--var','SNOWDROP_ADMIN_EMAIL:'+email,'--var','SNOWDROP_ADMIN_PASSWORD:'+password,
    ...(environment==='development'?['--env',environment]:[]),
  ];
  const child = spawn(process.execPath,options,{stdio:'inherit',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
  childWorkers.add(child);
  for (let attempt=0; attempt<140 && child.exitCode===null; attempt++) {
    const response = await fetch(origin+'/health',{signal:AbortSignal.timeout(1000)}).catch(()=>null);
    if (response?.ok) {
      assert.equal(await response.text(),'ok');
      return {child,origin};
    }
    await delay(250);
  }
  throw new Error(environment+' Worker did not become healthy.');
}

async function stop(child) {
  if (child.exitCode===null) {
    const exited = once(child,'exit');
    child.kill();
    await exited;
  }
  childWorkers.delete(child);
}

function api(origin) {
  let cookie = '';
  return async (path,data,options={}) => {
    const header = new Headers(options.headers);
    if (cookie) header.set('Cookie',cookie);
    if (data) {
      header.set('Origin',origin);
      header.set('Content-Type','application/json');
    }
    const response = await fetch(origin+'/api'+path,{
      method:data?'POST':'GET',headers:header,body:data?JSON.stringify(data):undefined,
    });
    const issued = response.headers.get('Set-Cookie');
    if (issued) cookie = issued.split(';')[0];
    if (response.status !== (options.status??200)) throw new Error(path+' '+response.status+' '+await response.text());
    return options.bytes?Buffer.from(await response.arrayBuffer()):response.json();
  };
}

try {
  const dev = await start('development');
  const guest = api(dev.origin);
  const page = await fetch(dev.origin+'/');
  assert.equal(page.status,200);
  assert.match(await page.text(),/Snowdrop/);
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.ok((await guest('/public')).settings.about);
  await guest('/admin',undefined,{status:401});
  const ops = api(dev.origin);
  await ops('/login',{email,password});
  const main = (await ops('/session')).channels.find(channel=>channel.kind==='main');
  assert.ok(main);
  const chatPath='/chat/'+main.feeds[0].id;
  const chat=await ops(chatPath,{text:'메시지와 파일',files:[{name:'악보.txt',mime:'application/octet-stream',data:Buffer.from('setlist').toString('base64')}]});
  const sent=(await ops(chatPath)).items.find(row=>row.id===chat.id);
  assert.equal(sent.mine,true);
  assert.equal((await ops('/media/'+sent.media[0].id,undefined,{bytes:true})).toString(),'setlist');
  const clip = Buffer.alloc(9*1024*1024,0x2d);
  clip.write('ftyp',4);
  await ops('/feed/'+main.feeds[0].id,{text:'Cloudflare 저장 확인',file:{name:'fixture.mp4',mime:'video/mp4',data:clip.toString('base64')}});
  const feed = await ops('/feed/'+main.feeds[0].id);
  const media = feed.items[0].media[0];
  assert.equal(media.length,clip.length);
  const part = await ops('/media/'+media.id,undefined,{status:206,bytes:true,headers:{Range:'bytes=4-7'}});
  assert.equal(part.toString(),'ftyp');
  await ops('/admin/settings',{about:'개발 전용 데이터'});
  await stop(dev.child);

  const restart = await start('development');
  assert.equal((await api(restart.origin)('/public')).settings.about,'개발 전용 데이터');
  const restartOps = api(restart.origin);
  await restartOps('/login',{email,password});
  assert.equal((await restartOps('/feed/'+main.feeds[0].id)).items[0].body,'Cloudflare 저장 확인');
  await stop(restart.child);

  const prod = await start('production');
  assert.notEqual((await api(prod.origin)('/public')).settings.about,'개발 전용 데이터');
  console.log('Worker API, SQLite persistence, media ranges and environment isolation verified.');
} finally {
  await Promise.all([...childWorkers].map(stop));
  await rm(scratch,{recursive:true,force:true});
}
