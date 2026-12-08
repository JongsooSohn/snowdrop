import { DurableObject } from 'cloudflare:workers';
import { randomBytes } from 'node:crypto';
import { createApi } from '../server/api.mjs';
import { bootstrapAdmin } from '../server/bootstrap-admin.mjs';
import { RequestError } from '../server/validation.mjs';
import { errorStatus, securityHeaders } from '../server/http-policy.mjs';
import { openCloudDatabase } from './database.mjs';

const dbName = 'snowdrop-community';
const privateHeaders = {...securityHeaders,'Cache-Control':'no-store'};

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
    end(body) { this.result = new Response(body??null,{status,headers}); },
  };
}

export class SnowdropCommunity extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.db = openCloudDatabase(ctx.storage);
    this.api = createApi(this.db,{
      secret:archiveSecret(ctx.storage,env.SNOWDROP_SECRET),
      secure:true,
      ownerInvite:env.SNOWDROP_OWNER_INVITE,
    });
    this.env = env;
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
  async fetch(request,env) {
    const {pathname} = new URL(request.url);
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
