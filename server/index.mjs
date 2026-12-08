import {pipeline} from 'node:stream/promises';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.mjs';
import { createApi } from './api.mjs';
import { bootstrapAdmin } from './bootstrap-admin.mjs';
import { RequestError } from './validation.mjs';
import { securityHeaders } from './http-policy.mjs';

const assets = new Map();
for (const [file, type] of Object.entries({
  'index.html':'text/html', 'style.css':'text/css', 'app.js':'text/javascript',
  'band.webp':'image/webp', 'daylight.webp':'image/webp','channel-cover.webp':'image/webp',
  'icon-home.svg':'image/svg+xml','icon-channels.svg':'image/svg+xml','icon-calendar.svg':'image/svg+xml',
  'icon-songs.svg':'image/svg+xml','icon-account.svg':'image/svg+xml','solar-icons-license.txt':'text/plain', 'albums.js':'text/javascript','cache.js':'text/javascript','views.js':'text/javascript','feed-ui.js':'text/javascript', 'song-finder.js':'text/javascript','admin.js':'text/javascript',
})) {
  const raw = readFileSync(new URL('../web/'+file,import.meta.url));
  assets.set('/'+file,{raw,gzip:gzipSync(raw),type,tag:'"'+createHash('sha256').update(raw).digest('hex')+'"'});
}
export async function startServer(options = {}) {
  const port = Number(options.port ?? process.env.PORT ?? 3000);
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const origin = options.origin ?? process.env.SNOWDROP_ORIGIN ?? 'http://localhost:'+port;
  const url = new URL(origin);
  if (origin !== url.origin || !['http:','https:'].includes(url.protocol)) throw new Error('SNOWDROP_ORIGIN must be an origin without a trailing slash');
  const secret = options.secret ?? process.env.SNOWDROP_SECRET;
  if (!secret || Buffer.byteLength(secret)<32) throw new Error('Set SNOWDROP_SECRET to a stable random secret (at least 32 bytes).');
  if (process.env.NODE_ENV==='production' && url.protocol!=='https:') throw new Error('Production requires an HTTPS origin.');
  const db = openDatabase(options.path ?? process.env.SNOWDROP_DB ?? './data/snowdrop.sqlite');
  try {
    const email = options.adminEmail ?? process.env.SNOWDROP_ADMIN_EMAIL;
    const password = options.adminPassword ?? process.env.SNOWDROP_ADMIN_PASSWORD;
    await bootstrapAdmin(db,email,password);
    const api=createApi(db,{origin,secret,secure:url.protocol==='https:',ownerInvite:options.ownerInvite});
    const server=createServer(async (request,response)=>{
      for (const [key,value] of Object.entries(securityHeaders)) response.setHeader(key,value);
      try {
        const requestUrl=new URL(request.url,origin);
        if(requestUrl.pathname.startsWith('/api/')) {
          response.setHeader('Cache-Control','private, no-cache');
          if(!/^\/(api)\/(feed\/|media\/)/.test(requestUrl.pathname)) response.setHeader('Cache-Control','no-store');
          response.stream=stream=>pipeline(stream,response);
          const result=await api(request,response,requestUrl);
          if(!response.writableEnded) {
            response.setHeader('Content-Type','application/json; charset=utf-8');
            response.end(JSON.stringify(result));
          }
          return;
        }
        if(request.method!=='GET'&&request.method!=='HEAD') throw new RequestError(405,'허용되지 않는 요청입니다.');
        if(requestUrl.pathname==='/health') {
          db.one('SELECT 1');
          response.setHeader('Content-Type','text/plain; charset=utf-8');
          response.end('ok');
          return;
        }
        const file=assets.get(requestUrl.pathname==='/'?'/index.html':requestUrl.pathname);
        if(!file) throw new RequestError(404,'페이지를 찾을 수 없습니다.');
        if(request.headers['if-none-match']===file.tag) {response.writeHead(304).end();return;}
        const gzip=!file.type.startsWith('image/') && /\bgzip\b/.test(request.headers['accept-encoding']??'');
        const body=gzip?file.gzip:file.raw;
        response.setHeader('Cache-Control','public, no-cache');
        response.setHeader('ETag',file.tag);
        response.setHeader('Vary','Accept-Encoding');
        response.setHeader('Content-Type',file.type.startsWith('image/')?file.type:file.type+'; charset=utf-8');
        response.setHeader('Content-Length',body.length);
        if(gzip) response.setHeader('Content-Encoding','gzip');
        response.end(request.method==='HEAD'?undefined:body);
      } catch (error) {
        if(response.headersSent) {response.destroy();return;}
        const conflict=error.errcode===2067 || error.errcode===1555;
        const known=error instanceof RequestError;
        if(!known&&!conflict) console.error(error.code??error.name,error.message);
        response.writeHead(known?error.status:conflict?409:500,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
        response.end(JSON.stringify({error:known?error.message:conflict?'이미 등록된 항목입니다.':'일시적인 오류가 발생했습니다.'}));
      }
    });
    await new Promise((accept,reject)=>{
      server.once('error',reject);
      server.listen(port,host,accept);
    });
    server.once('close',()=>db.close());
    return server;
  } catch(error) {
    db.close();
    throw error;
  }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const server=await startServer();
  console.log('Snowdrop server listening on '+server.address().port);
}
