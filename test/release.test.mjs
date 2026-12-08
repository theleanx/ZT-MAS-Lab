import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {generateKeyPairSync,sign} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import http from 'node:http';
import {enterprise,counts} from '../src/enterprise.mjs';
import {createERP} from '../src/erp.mjs';
import {gateway} from '../src/gateway.mjs';
import {verifier} from '../src/identity.mjs';
import {backup,checkpoint,verifyCheckpoint,inspect} from '../src/recovery.mjs';
import {witness,contactWitness} from '../src/witness.mjs';

const folder=mkdtempSync(join(tmpdir(),'zt-release-'));
const start=async(name,existingFile)=>{
 const keys={operator:'o'+name.repeat(40),approver:'a'+name.repeat(40),signing:'s'+name.repeat(40),assertion:'g'+name.repeat(40)},file=existingFile||join(folder,name+'.sqlite');
 const p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,ZT_OPERATOR_KEY:keys.operator,ZT_APPROVER_KEY:keys.approver,ZT_SIGNING_KEY:keys.signing,ZT_GATEWAY_ASSERTION_KEY:keys.assertion,ZT_TENANT:name,ZT_DB:file,ZT_HOST:'127.0.0.1',ZT_PORT:'0',ZT_LLM_URL:'',ZT_ERP_BASE:''},stdio:['ignore','pipe','pipe']});
 const port=await new Promise((resolve,reject)=>{let out='';const t=setTimeout(()=>reject(Error('Startup timeout')),10000);p.stdout.on('data',d=>{out+=d;const m=out.match(/port:\s*(\d+)/);if(m){clearTimeout(t);resolve(m[1])}});p.once('exit',c=>{clearTimeout(t);reject(Error('Server exited '+c))});p.stderr.on('data',d=>process.stderr.write(d))});
 return {p,file,keys,url:'http://127.0.0.1:'+port};
};
async function stop(s){if(s?.p.exitCode===null){s.p.kill('SIGTERM');await once(s.p,'exit')}}
async function request(base,path,key,body,status=200){const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(res.status,status);const t=await res.text();return t?JSON.parse(t):null}
async function listen(server){server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port}
async function close(server){if(server?.listening)await new Promise(r=>server.close(r))}
test('large deterministic catalog: all keys and relationships valid',()=>{
 const d=enterprise();assert.deepEqual(d,enterprise());assert.notDeepEqual(d,enterprise(42));
 assert.deepEqual(counts(d),{plants:3,centers:2,suppliers:20,customers:50,materials:500,boms:50,workCenters:30,inventory:1500,sales:1000,production:1000,purchases:1000,inspections:500});
 const ids=a=>new Set(a.map(x=>x.id));const m=ids(d.materials),p=ids(d.plants),sup=ids(d.suppliers),c=ids(d.customers),w=ids(d.workCenters),so=ids(d.sales),po=ids(d.purchases);
 for(const a of [d.materials,d.suppliers,d.customers,d.sales,d.production,d.purchases,d.inspections])assert.equal(ids(a).size,a.length);
 for(const x of d.materials)assert(sup.has(x.supplier));
 for(const x of d.boms){assert(m.has(x.product));for(const y of x.components)assert(m.has(y.material)&&y.qty>0)}
 for(const x of d.inventory)assert(p.has(x.plant)&&m.has(x.material)&&x.qty>=0);
 for(const x of d.sales)assert(c.has(x.customer)&&m.has(x.product));
 for(const x of d.production)assert(so.has(x.sale)&&p.has(x.plant)&&w.has(x.workCenter)&&m.has(x.product));
 for(const x of d.purchases)assert(sup.has(x.supplier)&&m.has(x.material)&&p.has(x.plant));
 for(const x of d.inspections)assert(po.has(x.purchase));
});
test('SAP OData and generic REST adapters: read-only contracts and validation',async()=>{
 const seen=[];const mock=http.createServer((q,r)=>{seen.push({method:q.method,url:q.url,auth:q.headers.authorization});r.setHeader('Content-Type','application/json');r.end(JSON.stringify(q.url.startsWith('/sap/')?{d:{results:[{Product:'MAT-1'}]}}:{items:[{id:'MAT-1'}]}))});
 const url=await listen(mock);
 try{for(const kind of ['sap','rest']){const a=createERP({kind,base:url,token:'test',allowLoopback:true});for(const resource of ['products','orders'])assert.equal((await a.read(resource,5)).rows.length,1);await assert.rejects(a.read('../secret'));await assert.rejects(a.read('products',101))}
 assert.equal(seen.length,4);assert(seen.every(x=>x.method==='GET'&&x.auth==='Bearer test'));assert(seen[0].url.includes('API_PRODUCT_SRV/A_Product'));assert(seen[1].url.includes('API_PRODUCTION_ORDER_2_SRV/A_ProductionOrder_2'));assert.throws(()=>createERP({kind:'sap',base:url}));
 }finally{await close(mock)}
});
test('signed JWT authorization, tenant isolation, recovery, security regressions and concurrent commits',async()=>{
 let a,b,g;
 try{
 a=await start('A');b=await start('B');
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});const jwk={...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256'};
 const config={issuer:'https://id.example.test',audience:'ztmas',keys:[jwk],memberships:{alice:{A:'operator'},charlie:{A:'operator'},bob:{B:'operator'},reviewer:{A:'approver'}},backends:{A:{url:a.url,operator:a.keys.operator,approver:a.keys.approver,assertion:a.keys.assertion},B:{url:b.url,operator:b.keys.operator,approver:b.keys.approver,assertion:b.keys.assertion}}};
 const jwt=(sub,tenant,extra={},head={alg:'RS256',kid:'test'})=>{const t=Math.floor(Date.now()/1000),h=Buffer.from(JSON.stringify(head)).toString('base64url'),p=Buffer.from(JSON.stringify({iss:config.issuer,aud:config.audience,sub,tenant,iat:t,exp:t+300,...extra})).toString('base64url');return h+'.'+p+'.'+sign('RSA-SHA256',Buffer.from(h+'.'+p),privateKey).toString('base64url')};
 const alice=jwt('alice','A'),charlie=jwt('charlie','A'),bob=jwt('bob','B'),reviewer=jwt('reviewer','A');
 const v=verifier(config);assert.equal(v(alice).tenant,'A');
 for(const bad of [jwt('alice','B'),jwt('alice','A',{aud:'wrong'}),jwt('alice','A',{iss:'wrong'}),jwt('alice','A',{exp:0}),jwt('alice','A',{}, {alg:'none',kid:'test'}),alice.slice(0,-10)+'aaaaaaaaaa'])assert.throws(()=>v(bad));
 g=gateway(config);const base=await listen(g);
 const page=await fetch(base+'/');assert.equal(page.status,200);assert.equal(page.headers.get('cross-origin-opener-policy'),'same-origin');assert.equal(page.headers.get('cross-origin-embedder-policy'),'require-corp');assert.equal(page.headers.get('cross-origin-resource-policy'),'same-origin');assert(page.headers.get('permissions-policy').includes('camera=()'));assert(page.headers.get('content-security-policy').includes("form-action 'none'"));
 await request(base,'/api/state',jwt('alice','B'),undefined,401);
 await request(a.url,'/api/state',a.keys.operator,undefined,401);
 const action={operation:'transfer',target:'MAT-100',value:1};
 const token=(await request(base,'/api/delegate',alice,{role:'inventory'})).token;
 await request(base,'/api/propose',alice,{token:token.slice(0,-10)+'aaaaaaaaaa',action},401);
 await request(base,'/api/propose',charlie,{token,action},403);
 const r=await request(base,'/api/propose',alice,{token,action},201);
 await request(base,'/api/commit',charlie,{id:r.id},403);
 await request(base,'/api/propose',alice,{token,action},409);
 await request(base,'/api/commit',bob,{id:r.id},404);
 await request(base,'/api/commit',reviewer,{id:r.id},403);
 assert((await request(base,'/api/commit',alice,{id:r.id})).executed);
 assert.equal((await request(base,'/api/state',bob)).state.stockA,800);
 assert.equal((await request(base,'/api/state',alice)).state.stockA,799);
 const anchor=join(folder,'anchor.json'),snapshot=join(folder,'snapshot.sqlite'),older=join(folder,'older.sqlite'),anchorKey='external-anchor-key-'.repeat(3);
 backup(a.file,older);
 const times=[];const before=performance.now();
 const requests=await Promise.all(Array.from({length:64},async()=>{const t=(await request(base,'/api/delegate',alice,{role:'inventory'})).token;return request(base,'/api/propose',alice,{token:t,action},201)}));
 const commits=await Promise.all(requests.map(async r=>{const t=performance.now();const q=await request(base,'/api/commit',alice,{id:r.id});times.push(performance.now()-t);return q}));
 const elapsed=performance.now()-before;assert.equal(commits.filter(r=>r.executed).length,1);assert.equal(commits.filter(r=>!r.executed&&r.result.decision==='HOLD').length,63);
 times.sort((a,b)=>a-b);const q=p=>Number(times[Math.ceil(p*times.length)-1].toFixed(2));
 console.log('STRESS '+JSON.stringify({concurrent:64,proposals:64,commitAttempts:64,committed:1,staleBlocked:63,elapsedMs:Number(elapsed.toFixed(2)),commitP50Ms:q(.5),commitP95Ms:q(.95),commitP99Ms:q(.99),httpOperationsPerSecond:Number((192/(elapsed/1000)).toFixed(2))}));
 assert.equal((await request(base,'/api/state',alice)).state.stockA,798);
 checkpoint(a.file,a.keys.signing,anchorKey,'A',anchor);backup(a.file,snapshot);
 assert(verifyCheckpoint(snapshot,a.keys.signing,anchorKey,'A',anchor).valid);
 assert.deepEqual(inspect(snapshot,a.keys.signing).stateHash,inspect(a.file,a.keys.signing).stateHash);
 assert.throws(()=>verifyCheckpoint(older,a.keys.signing,anchorKey,'A',anchor),/rollback/);
 const wk=generateKeyPairSync('ed25519'),w=witness({directory:join(folder,'separate-witness'),privateKey:wk.privateKey,tenants:{A:'witness-token-a'}});const witnessBase=await listen(w);try{const config={base:witnessBase,tenant:'A',token:'witness-token-a',publicKey:wk.publicKey,allowLoopback:true};const anchored=await contactWitness({...config,inspection:inspect(snapshot,a.keys.signing),submit:true});assert(anchored.verified.valid);await assert.rejects(contactWitness({...config,inspection:inspect(older,a.keys.signing),submit:true}),/rollback/);await assert.rejects(contactWitness({...config,token:'wrong',inspection:inspect(snapshot,a.keys.signing)}),/read failed/);console.log('WITNESS_CHECK verified signed separate-service receipt and rejected rollback');}finally{await close(w)}
 const tampered=join(folder,'tampered.sqlite');copyFileSync(snapshot,tampered);const db=new DatabaseSync(tampered);db.exec("UPDATE audit SET data='{}' WHERE seq=1");db.close();assert.throws(()=>inspect(tampered,a.keys.signing),/Audit integrity/);
 const audit=await request(base,'/api/audit',alice);assert(audit.verification.valid);assert(audit.events.some(e=>e.data.actor==='alice'&&e.data.type==='COMMIT'));
 assert.equal((await request(base,'/api/enterprise',alice)).counts.materials,500);
 await request(base,'/api/erp?resource=products',alice,undefined,503);
 const catalog=await request(base,'/api/enterprise?resource=materials&offset=490&limit=25',alice);assert.equal(catalog.rows.length,10);assert.equal(catalog.total,500);
 await close(g);g=null;await stop(a);const restored=await start('A',snapshot);a=restored;config.backends.A.url=a.url;g=gateway(config);const restoredBase=await listen(g);assert.equal((await request(restoredBase,'/api/state',alice)).state.stockA,798);assert((await request(restoredBase,'/api/audit',alice)).verification.valid);console.log('RECOVERY_RESTART verified restored service and state');
 console.log('SECURITY_CHECKS '+JSON.stringify({jwtInvalidCases:6,tenantIsolation:true,roleSeparation:true,tokenTamper:true,replay:true,rollbackDetection:true,auditTamper:true,backupVerified:true}));
 }finally{await close(g);await stop(a);await stop(b)}
});
test.after(()=>rmSync(folder,{recursive:true,force:true}));
