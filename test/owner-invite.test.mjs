import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { startServer } from '../server/index.mjs';

const email='owner@example.test';
const key='1'.repeat(64);
const password='test-only-owner-password';
const origin='http://snowdrop.test';

async function serverWithInvite(t,expires=Date.now()+60000) {
  const digest=createHash('sha256').update(key+':'+email).digest('hex');
  const server=await startServer({port:0,origin,path:':memory:',secret:'test-only-secret-for-owner-activation',
    ownerInvite:expires+'.'+digest});
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  return server.address().port;
}

const application=(address)=>({email:address,name:'초대 테스트',password,sex:'응답하지 않음',
  birth:'1990-01-01',phone:'010-0000-0000',region:'수원',parts:['보컬'],days:['수'],
  experience:'no',genres:['락'],consent:true});

function client(port) {
  let cookie='';
  return async (route,body)=>{
    const response=await fetch('http://127.0.0.1:'+port+'/api'+route,{
      method:body?'POST':'GET',
      headers:{Origin:origin,Cookie:cookie,...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined,
    });
    cookie=response.headers.get('Set-Cookie')?.split(';')[0]??cookie;
    return {status:response.status,body:await response.json()};
  };
}

test('the owner invitation is restricted to one address and creates a single first admin',async t=>{
  const port=await serverWithInvite(t);
  const other=client(port), owner=client(port);
  assert.equal((await other('/apply',{...application('other@example.test'),ownerInvite:key})).status,403);
  assert.equal((await owner('/apply',{...application(email),ownerInvite:'2'.repeat(64)})).status,403);
  assert.equal((await owner('/apply',{...application(email),ownerInvite:key})).body.status,'active');
  const session=(await owner('/session')).body;
  assert.equal(session.user.role,'admin');
  assert.equal(session.channels.find(channel=>channel.kind==='main').membership,'manager');
  assert.equal((await owner('/login',{email,password,ownerInvite:key})).status,409);
  assert.equal((await owner('/login',{email,password})).status,200);
  assert.equal((await owner('/admin')).status,200);
});

test('plain signup for the address is pending until the invitation is used on login',async t=>{
  const owner=client(await serverWithInvite(t));
  assert.equal((await owner('/apply',application(email))).body.status,'pending');
  assert.equal((await owner('/login',{email,password})).status,200);
  assert.equal((await owner('/session')).body.user.role,'member');
  assert.equal((await owner('/admin')).status,403);
  assert.equal((await owner('/login',{email,password:'wrong password',ownerInvite:key})).status,401);
  assert.equal((await owner('/login',{email,password,ownerInvite:key})).status,200);
  assert.equal((await owner('/session')).body.user.role,'admin');
});

test('the first owner invitation expires',async t=>{
  const owner=client(await serverWithInvite(t,Date.now()-1000));
  assert.equal((await owner('/apply',{...application(email),ownerInvite:key})).status,403);
});
