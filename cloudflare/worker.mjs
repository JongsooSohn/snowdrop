import {albumUploadPath,albumService,receivePart,sqliteAlbumStore} from '../server/albums.mjs';
import { DurableObject } from 'cloudflare:workers';
import { randomBytes } from 'node:crypto';
import { beginCatalogSync, syncCatalogPage } from '../server/catalog-sync.mjs';
import { createApi } from '../server/api.mjs';
import { bootstrapAdmin } from '../server/bootstrap-admin.mjs';
import { RequestError } from '../server/validation.mjs';
import { errorStatus, securityHeaders } from '../server/http-policy.mjs';
import { openCloudDatabase } from './database.mjs';

const dbName = 'snowdrop-community';
const privateHeaders = {...securityHeaders,'Cache-Control':'no-store'};

function bucketStore(bucket){
  return {
    put:(key,bytes)=>bucket.put(key,bytes),
    async read(key){
      const object=await bucket.get(key);
      if(!object)throw new Error('Missing album object');
      return new Uint8Array(await object.arrayBuffer());
    }
  };
}
function uploadError(error){
  const status=errorStatus(error);
  return Response.json({error:status<500?error.message:'사진 저장소에 연결하지 못했습니다.'},{status,headers:privateHeaders});
}
function archiveSecret(storage,configured) {
  if (configured!==undefined) {
    if (new TextEncoder().encode(configured).length<32) throw new Error('SNOWDROP_SECRET must be at least 32 bytes.');
    return configured;
  }
  // Keep the signing key stable across deployments and unique to this database.
  return storage.transactionSync(()=>{
    const key='archive-signing-key';
    const existing=storage.kv.get(key);
    if (existing) return existing;
    const generated=randomBytes(32).toString('hex');
    storage.kv.put(key,generated);
    return generated;
  });
}

function responseAdapter(url) {
  const headers = new Headers({...privateHeaders,'Content-Type':'application/json; charset=utf-8'});
  if (url.pathname.startsWith('/api/feed/') || url.pathname.startsWith('/api/media/')) {
    headers.set('Cache-Control','private, no-cache');
  }
  let status = 200;
  return {
    result: null,
    setHeader(key,value) { headers.set(key,value); },
    writeHead(code,values) {
      status = code;
      for (const [key,value] of Object.entries(values??{})) headers.set(key,value);
      return this;
    },
    stream(body){this.end(body);},
    end(body) { this.result = new Response(body??null,{status,headers}); },
  };
}

export class SnowdropCommunity extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.db = openCloudDatabase(ctx.storage);
    const config={
      objects:env.ALBUM_FILES?bucketStore(env.ALBUM_FILES):sqliteAlbumStore(this.db),
      secret:archiveSecret(ctx.storage,env.SNOWDROP_SECRET),
      secure:true,
      ownerInvite:env.SNOWDROP_OWNER_INVITE,
    };
    this.api=createApi(this.db,config);
    this.albums=albumService(this.db,config);
    this.env = env;
  }

  async startCatalogSync(scheduledTime){
    const job=beginCatalogSync(this.db,scheduledTime);
    if(job.scheduled===scheduledTime&&!job.completed){
      await this.ctx.storage.setAlarm(Date.now()+1000);
      console.log('Catalog sync scheduled',job.scheduled,job.page);
    }
  }

  async alarm(){
    // Let Cloudflare retry a failed fetch or transaction at the saved page.
    const job=await syncCatalogPage(this.db);
    if(!job)return;
    if(job.completed)console.log('Catalog sync complete',job);
    else await this.ctx.storage.setAlarm(Date.now()+3000);
  }

  authorizeAlbum(request){
    try{return Response.json(this.albums.authorize(new URL(request.url),Object.fromEntries(request.headers)));}
    catch(error){return uploadError(error);}
  }
  confirmAlbum(id,slot,part,hash){
    this.albums.record(id,slot,part,hash);
  }
  async dispatch(request) {
    const url = new URL(request.url);
    try {
      await bootstrapAdmin(this.db,this.env.SNOWDROP_ADMIN_EMAIL,this.env.SNOWDROP_ADMIN_PASSWORD);
      if (url.pathname === '/health') {
        if (!['GET','HEAD'].includes(request.method)) throw new RequestError(405,'허용되지 않는 요청입니다.');
        this.db.one('SELECT 1');
        return new Response(request.method==='HEAD'?null:'ok',{headers:privateHeaders});
      }

      const input = {
        method: request.method,
        headers: Object.fromEntries(request.headers),
        socket: {remoteAddress:request.headers.get('CF-Connecting-IP')},
        async *[Symbol.asyncIterator]() {
          if (request.body) yield* request.body;
        },
      };
      const output = responseAdapter(url);
      const result = await this.api(input,output,url);
      if (!output.result) output.end(JSON.stringify(result));
      return output.result;
    } catch (error) {
      const status = errorStatus(error);
      if (status === 500) console.error('Snowdrop API error',error?.name,error?.message);
      const message = status===409?'이미 등록된 항목입니다.':status<500?error.message:'일시적인 오류가 발생했습니다.';
      return Response.json({error:message},{status,headers:privateHeaders});
    }
  }
}

export default {
  async scheduled(controller,env){
    await env.SNOWDROP_COMMUNITY.getByName(dbName).startCatalogSync(controller.scheduledTime);
  },
  async fetch(request,env) {
    const {pathname} = new URL(request.url);
    if(request.method==='PUT'&&env.ALBUM_FILES&&albumUploadPath.test(pathname)){
      try{
        const community=env.SNOWDROP_COMMUNITY.getByName(dbName);
        const auth=await community.authorizeAlbum(new Request(request.url,{headers:request.headers}));
        if(!auth.ok)return auth;
        const lease=await auth.json();
        await receivePart(request.body,lease,bucketStore(env.ALBUM_FILES));
        await community.confirmAlbum(lease.id,lease.slot,lease.part,lease.hash);
        return Response.json({ok:true},{headers:privateHeaders});
      }catch(error){return uploadError(error);}
    }
    if (pathname === '/health' || pathname.startsWith('/api/')) {
      return env.SNOWDROP_COMMUNITY.getByName(dbName).dispatch(request);
    }

    if (!['GET','HEAD'].includes(request.method)) {
      return new Response('허용되지 않는 요청입니다.',{status:405,headers:privateHeaders});
    }
    const asset = await env.ASSETS.fetch(request);
    const headers = new Headers(asset.headers);
    for (const [key,value] of Object.entries(securityHeaders)) headers.set(key,value);
    return new Response(asset.body,{status:asset.status,headers});
  },
};
