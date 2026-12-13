import assert from 'node:assert/strict';
import {gateway} from '../src/gateway.mjs';
import {verifier} from '../src/identity.mjs';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
const issuer='http://127.0.0.1:18081/realms/ztmas-ci';
const discovery=await fetch(issuer+'/.well-known/openid-configuration').then(r=>r.json());assert.equal(discovery.issuer,issuer);
assert(new URL(discovery.jwks_uri).origin===new URL(issuer).origin);
const jwks=await fetch(discovery.jwks_uri).then(r=>r.json());
async function token(client){const r=await fetch(discovery.token_endpoint,{method:'POST',body:new URLSearchParams({grant_type:'client_credentials',client_id:client,client_secret:process.env.KC_TEST_SECRET})});assert.equal(r.status,200);return (await r.json()).access_token}
const a=await token('tenant-a'),b=await token('tenant-b'),claims=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url'));
const ca=claims(a),cb=claims(b);assert.equal(ca.tenant,'A');assert.equal(cb.tenant,'B');assert.notEqual(ca.sub,cb.sub);
const keys=jwks.keys.filter(k=>k.kty==='RSA'&&k.alg==='RS256'&&k.use==='sig'),config={issuer,audience:'ztmas',keys,memberships:{[ca.sub]:{A:'operator'},[cb.sub]:{B:'operator'}}};
assert.equal(verifier(config)(a).tenant,'A');assert.equal(verifier(config)(b).tenant,'B');assert.throws(()=>verifier({...config,audience:'wrong'})(a));assert.throws(()=>verifier({...config,memberships:{[ca.sub]:{B:'operator'}}})(a));
const dir=mkdtempSync(join(tmpdir(),'ztmas-keycloak-')),ps=[];
let proxy;
try{
 async function backend(tenant){const k=()=>randomBytes(32).toString('hex'),operator=k(),approver=k(),assertion=k(),signing=k();
 const p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,ZT_OPERATOR_KEY:operator,ZT_APPROVER_KEY:approver,ZT_SIGNING_KEY:signing,ZT_GATEWAY_ASSERTION_KEY:assertion,ZT_TENANT:tenant,ZT_DB:join(dir,tenant+'.sqlite'),ZT_HOST:'127.0.0.1',ZT_PORT:'0',ZT_LLM_URL:'',ZT_ERP_BASE:''},stdio:['ignore','pipe','inherit']});ps.push(p);
 const port=await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Startup timeout')),10000);p.stdout.on('data',x=>{const m=x.toString().match(/port:\s*(\d+)/);if(m){clearTimeout(t);resolve(m[1])}});p.once('exit',reject)});
 return {url:'http://127.0.0.1:'+port,operator,approver,assertion}}
 config.backends={A:await backend('A'),B:await backend('B')};proxy=gateway(config);proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
 const base='http://127.0.0.1:'+proxy.address().port;
 async function api(path,t,body,status=200){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+t,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});assert.equal(r.status,status);return r.json()}
 assert.equal((await api('/api/state',a)).subject,ca.sub);assert.equal((await api('/api/state',b)).subject,cb.sub);
 const {token:delegation}=await api('/api/delegate',a,{role:'inventory'}),req=await api('/api/propose',a,{token:delegation,action:{operation:'transfer',target:'MAT-100',value:10}},201);
 assert((await api('/api/commit',a,{id:req.id})).executed);await api('/api/commit',b,{id:req.id},404);
 assert.equal((await api('/api/state',a)).state.stockA,790);assert.equal((await api('/api/state',b)).state.stockA,800);
 console.log('KEYCLOAK_IDP verified actual OAuth service-account access tokens, discovery/JWKS, subject attribution and two-tenant isolated transaction');
}finally{if(proxy)await new Promise(r=>proxy.close(r));for(const p of ps)if(p.exitCode===null){p.kill('SIGTERM');await once(p,'exit')}rmSync(dir,{recursive:true,force:true})}
