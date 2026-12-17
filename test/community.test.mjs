import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../server/index.mjs';
import { planSchedule } from '../server/schedule.mjs';

const origin='http://snowdrop.test';
const server=await startServer({port:0,origin,path:':memory:',secret:'ci-test-only-not-a-production-secret',
  adminEmail:'ops@example.test',adminPassword:'test-only-operations-password'});
after(()=>new Promise((accept)=>{server.close(accept);server.closeAllConnections();}));
const base='http://127.0.0.1:'+server.address().port;
function client(){
  let cookie='';
  return async(path,options={})=>{
    const { data, headers={}, status=200 }=options;
    const result=await fetch(base+'/api'+path,{
      method:data===undefined?'GET':'POST',
      body:data===undefined?undefined:JSON.stringify(data),
      headers:{...headers,Origin:origin,...(cookie?{Cookie:cookie}:{}),...(data===undefined?{}:{'Content-Type':'application/json'})},
    });
    const issued=result.headers.get('set-cookie');
    if(issued)cookie=issued.split(';')[0];
    const body=result.status===304?null:await result.json();
    assert.equal(result.status,status,JSON.stringify(body));
    return {body,etag:result.headers.get('etag')};
  };
}
const application=(email,name,recruitment=null)=>({email,name,password:'test-only-user-password',recruitment,
  sex:'응답하지 않음',birth:'1990-01-01',phone:'010-0000-0000',region:'수원',parts:['보컬'],days:['수'],
  experience:'no',genres:['락'],consent:true});
test('approval, keyset feed caching, channel exclusion, and archive ownership',async()=>{
  const admin=client(), user=client(), other=client(), guest=client();
  await admin('/login',{data:{email:'ops@example.test',password:'test-only-operations-password'}});
  const {body:{id:team}}=await admin('/admin/channels',{data:{name:'테스트 팀',kind:'team'}});
  const {body:{id:hire}}=await admin('/admin/recruitment',{data:{channel:team,parts:['보컬'],published:true}});
  assert.equal((await guest('/public')).body.recruitment[0].id,hire);
  await user('/apply',{data:application('member@example.test','테스트 회원',hire)});
  const pending=(await user('/session')).body.user;
  assert.equal(pending.status,'pending');
  await user('/calendar?from=2026-12-07&until=2026-12-13',{status:403});
  await admin('/admin/people/'+pending.id,{data:{status:'active',assignRequested:true}});
  const active=(await user('/session')).body;
  assert.equal(active.user.status,'active');
  const feed=active.channels.find(c=>c.id===team).feeds[0].id;
  for(let i=0;i<21;i++)await user('/feed/'+feed,{data:{text:'게시물 '+i}});
  const first=await user('/feed/'+feed);
  assert.equal(first.body.items.length,20);
  assert.ok(first.body.next);
  const page2=(await user('/feed/'+feed+'?before='+first.body.next)).body;
  assert.equal(page2.items.length,1);
  assert.ok(!first.body.items.some(p=>p.id===page2.items[0].id));
  assert.equal(page2.next,null);
  await user('/feed/'+feed,{headers:{'If-None-Match':first.etag},status:304});
  const post=first.body.items[0].id;
  await user('/posts/'+post+'/react',{data:{kind:'like',enabled:true}});
  const updated=await user('/feed/'+feed,{headers:{'If-None-Match':first.etag}});
  assert.equal(updated.body.items[0].reactions[0].count,1);
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXkAAAAASUVORK5CYII=';
  const withMedia=(await user('/feed/'+feed,{data:{file:{name:'pixel.png',mime:'image/png',data:png}}})).body.id;
  const item=(await user('/channels/'+team+'/gallery')).body.items[0];
  assert.equal(item.post,withMedia);
  await admin('/channels/'+team+'/members',{data:{person:pending.id,action:'remove'}});
  await admin('/posts/'+post+'/reply',{data:{text:'제외 이후 댓글'}});
  await admin('/posts/'+post+'/react',{data:{kind:'cheer',enabled:true}});
  await user('/feed/'+feed,{headers:{'If-None-Match':updated.etag},status:403});
  await user('/media/'+item.id,{status:403});
  const session=(await user('/session')).body;
  const id=session.archives.find(a=>a.channel===team).id;
  assert.ok(session.user.revision>active.user.revision);
  const archive=(await user('/archives/'+id)).body;
  const frozen=archive.feeds[0].items.find(p=>p.id===post);
  assert.equal(frozen.reactions.length,1);
  assert.equal(frozen.replies.length,0);
  await user('/archives/restore',{data:{id,proof:archive.proof}});
  await user('/archives/restore',{data:{id,proof:'0'.repeat(64)},status:400});
  await other('/apply',{data:application('another@example.test','다른 회원')});
  await other('/archives/'+id,{status:404});
  await other('/media/'+item.id+'?archive='+id,{status:404});
  assert.equal((await user('/songs')).body.items.length,0);
  await admin('/admin/people/'+pending.id,{data:{status:'suspended'}});
  await user('/songs',{status:403});
  assert.ok((await user('/session')).body.archives.length>=2);
});

test('room rotation across weeks, two-team slots and manual bookings',()=>{
  const teams=[1,2,3].map((channel)=>({channel,title:'팀 '+channel,weekday:3,start:1200,priority:channel}));
  const result=planSchedule(teams,[],'2026-12-02','2026-12-16');
  const assigned=result.entries.filter(e=>e.channel===1).map(e=>e.room);
  assert.equal(new Set(assigned).size,3);
  for(const date of ['2026-12-02','2026-12-09','2026-12-16']){
    assert.equal(new Set(result.entries.filter(e=>e.day===date).map(e=>e.room)).size,3);
  }
  const filtered=planSchedule(teams.slice(0,2),[],'2026-12-02','2026-12-16');
  assert.ok(filtered.entries.every(e=>e.room!=='2F'));
  assert.notEqual(filtered.entries[0].room,filtered.entries[2].room);
  const busy=planSchedule(teams,[{day:'2026-12-02',channel:4,start:1200,finish:1320,room:'H'}],'2026-12-02','2026-12-02');
  assert.equal(busy.entries.length,2);
  assert.equal(busy.conflicts.length,1);
  assert.ok(busy.entries.every(e=>e.room!=='H'));
});

test('practice decisions, membership overlaps and linked receipts',async()=>{
  const admin=client(),member=client();
  await admin('/login',{data:{email:'ops@example.test',password:'test-only-operations-password'}});
  const create=async name=>(await admin('/admin/channels',{data:{name,kind:'team'}})).body.id;
  const team=await create('연습 팀'),other=await create('다른 팀');
  await member('/apply',{data:application('duo@example.test','복수팀 회원')});
  const person=(await member('/session')).body.user.id;
  await admin('/admin/people/'+person,{data:{status:'active'}});
  for(const id of [team,other])await admin('/channels/'+id+'/members',{data:{person}});
  const feed=(await member('/session')).body.channels.find(c=>c.id===team).feeds[0].id;
  const propose=async title=>(await member('/feed/'+feed,{data:{proposal:{title,artist:'연습 밴드'}}})).body.id;
  const proposals=[await propose('노래 A'),await propose('노래 B')];
  assert.equal(await propose('노래 A'),proposals[0]);
  const ballot={feed,proposals,question:'합주 후보'};
  const poll=(await member('/channels/'+team+'/polls',{data:ballot})).body.id;
  await member('/polls/'+poll+'/vote',{data:{choice:1}});
  const slot={title:'리허설',kind:'rehearsal',day:'2099-12-08',start:1200,finish:1320,channel:team,room:'H'};
  const event=(await admin('/events',{data:slot})).body.id;
  await admin('/events',{data:{...slot,channel:other,room:'R'},status:400});
  const plan={choice:1,event,key:'D',bpm:120};
  await member('/polls/'+poll+'/confirm',{data:plan,status:403});
  await admin('/polls/'+poll+'/confirm',{data:plan});
  await member('/polls/'+poll+'/vote',{data:{choice:0},status:400});
  assert.equal((await member('/rehearsals/'+event)).body.tracks[0].title,'노래 B');
  assert.equal((await member('/channels/'+team+'/polls')).body[0].chosen,1);
  assert.equal((await member('/feed/'+feed)).body.items[0].poll.event,event);
  const receipt={person,month:'2099-12',amount:30000,paid:true,link:true};
  for(const amount of [30000,30000,25000])await admin('/admin/dues',{data:{...receipt,amount}});
  const entries=async()=>(await admin('/admin')).body.ledger.filter(l=>l.description.includes('복수팀 회원'));
  assert.deepEqual((await entries()).map(l=>l.amount),[-5000,30000]);
  await admin('/admin/dues',{data:{...receipt,paid:false,link:false}});
  assert.equal((await entries()).reduce((s,l)=>s+l.amount,0),0);
});

test('catalog forwards repeated filters and updates sources without replacing a saved song',async t=>{
  const admin=client();
  await admin('/login',{data:{email:'ops@example.test',password:'test-only-operations-password'}});
  const song={title:'별빛',artist:'테스트 밴드'};
  const {body:{id}}=await admin('/songs',{data:song});
  await admin('/songs/'+id+'/star',{data:{enabled:true}});
  await admin('/songs/'+id+'/reviews',{data:{text:'합주 후보'}});
  const akbo='https://www.akbobada.com/musicDetail.html?musicID=10039';
  const intermuz='http://www.intermuz.com/shp/Prod/ProdOfMusc?muscId=1002970';
  const sources=[{name:'Akbobada',url:akbo},{url:'javascript:alert(1)'},{url:'https://www.intermuz.com.invalid/'}];
  const fetchLocal=globalThis.fetch;
  let params;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const target=new URL(url);
    if(target.origin!=='https://band-song-helper.pages.dev')return fetchLocal(url,init);
    params=target.searchParams;
    return Response.json({songs:[{...song,id:10039,sources}],total:1});
  });
  const result=(await admin('/catalog?genre=rock&genre=pop&genre=rock&keyboard=no&vocal=unknown')).body;
  assert.deepEqual(params.getAll('genre'),['rock','pop']);
  assert.equal(params.get('baseBand'),'true');
  assert.equal(params.get('keyboard'),'no');
  assert.equal(params.get('vocal'),'unknown');
  assert.deepEqual(result.items[0].metadata.sources,[{name:'악보바다',url:akbo}]);
  sources.push({name:'Intermuz',url:intermuz});
  await admin('/catalog?baseBand=false');
  assert.equal(params.get('baseBand'),'false');
  const [saved]=(await admin('/songs?only=starred')).body.items;
  assert.equal(saved.id,id);
  assert.deepEqual(saved.metadata.sources,[{name:'악보바다',url:akbo},{name:'인터뮤즈',url:intermuz}]);
  assert.equal((await admin('/songs/'+id+'/reviews')).body[0].body,'합주 후보');
});
