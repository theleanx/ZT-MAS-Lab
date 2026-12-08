import http from 'node:http';
import {readFileSync} from 'node:fs';
import {verifier} from './identity.mjs';
import {makeAssertion} from './assertion.mjs';
import {pathToFileURL} from 'node:url';
export function gateway(config){
 const authenticate=verifier(config),allowed=new Set(['/','/app.js','/style.css','/health','/api/state','/api/requests','/api/audit','/api/benchmark','/api/enterprise','/api/erp','/api/delegate','/api/propose','/api/approve','/api/commit','/api/agent','/api/scenario']);
 const backends=new Map(Object.entries(config.backends).map(([tenant,b])=>{const u=new URL(b.url);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/'||u.username||u.password||u.search||u.hash||[b.operator,b.approver,b.assertion].some(k=>typeof k!=='string'||k.length<32)||new Set([b.operator,b.approver,b.assertion]).size!==3)throw Error('Invalid isolated backend');return [tenant,{...b,url:u.origin}]}));
 if(new Set([...backends.values()].map(b=>b.url)).size!==backends.size||new Set([...backends.values()].flatMap(b=>[b.operator,b.approver,b.assertion])).size!==backends.size*3)throw Error('Each tenant requires unique backend and credentials');
 const first=backends.values().next().value;if(!first)throw Error('No tenant backends');
 return http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost');
 if(!allowed.has(url.pathname)||!['GET','POST'].includes(req.method))return res.writeHead(404).end();
 const asset=['/','/app.js','/style.css','/health'].includes(url.pathname)&&req.method==='GET';
 let b=first,headers={},principal;
 if(!asset){try{principal=authenticate((req.headers.authorization||'').replace(/^Bearer /,''))}catch{return res.writeHead(401,{'Content-Type':'application/json'}).end('{"error":"Invalid identity or tenant membership"}')}
 b=backends.get(principal.tenant);if(!b)return res.writeHead(403).end();headers.Authorization='Bearer '+b[principal.role];}
 let body;if(req.method==='POST'){let n=0;const parts=[];for await(const chunk of req){n+=chunk.length;if(n>16384)return res.writeHead(413).end();parts.push(chunk)}body=Buffer.concat(parts);headers['Content-Type']='application/json'}
 const target=new URL(b.url);target.pathname=url.pathname;target.search=url.search;
 if(principal)headers['X-ZT-Assertion']=makeAssertion(b.assertion,principal,req.method,target.pathname+target.search);
 const upstream=await fetch(target,{method:req.method,headers,body,redirect:'error',signal:AbortSignal.timeout(90000)});
 const responseHeaders={};for(const name of ['content-type','cache-control','content-security-policy','x-content-type-options','x-frame-options','referrer-policy','permissions-policy','cross-origin-opener-policy','cross-origin-embedder-policy','cross-origin-resource-policy']){const value=upstream.headers.get(name);if(value)responseHeaders[name]=value}
 res.writeHead(upstream.status,responseHeaders);res.end(Buffer.from(await upstream.arrayBuffer()));
 }catch{if(!res.headersSent)res.writeHead(502);res.end()}})
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const config=JSON.parse(readFileSync(process.env.ZT_GATEWAY_CONFIG,'utf8'));gateway(config).listen(Number(process.env.ZT_GATEWAY_PORT||8081),'127.0.0.1')}
