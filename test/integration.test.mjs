import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
test('authenticated workflow, replay, approvals, commit and stale state',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'ztmas-'));const op='o'.repeat(40),ap='a'.repeat(40),sig='s'.repeat(40);
 const p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,ZT_OPERATOR_KEY:op,ZT_APPROVER_KEY:ap,ZT_SIGNING_KEY:sig,ZT_DB:join(folder,'test.sqlite'),ZT_HOST:'127.0.0.1',ZT_PORT:'0',ZT_LLM_URL:''},stdio:['ignore','pipe','pipe']});
 try{
 const port=await new Promise((resolve,reject)=>{let output='';const timeout=setTimeout(()=>reject(Error('Server startup timeout')),10000);p.stdout.on('data',x=>{output+=x;const m=output.match(/port:\s*(\d+)/);if(m){clearTimeout(timeout);resolve(m[1])}});p.once('exit',c=>{clearTimeout(timeout);reject(Error('Server exited '+c))});p.stderr.on('data',x=>process.stderr.write(x))});
 const base='http://127.0.0.1:'+port;
 async function api(path,body,key=op,status=200){const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(res.status,status);return res.json()}
 assert.equal((await fetch(base+'/')).status,200);await api('/api/state',undefined,'bad',401);
 const token=(await api('/api/delegate',{role:'inventory'})).token;const action={operation:'transfer',target:'MAT-100',value:20};
 const a=await api('/api/propose',{token,action},op,201);assert.equal(a.result.decision,'ALLOW');
 await api('/api/propose',{token,action},op,409);
 const b=await api('/api/propose',{token:(await api('/api/delegate',{role:'inventory'})).token,action},op,201);
 assert.equal((await api('/api/commit',{id:a.id})).executed,true);await api('/api/commit',{id:a.id},op,409);
 const stale=await api('/api/commit',{id:b.id});assert.equal(stale.executed,false);assert.equal(stale.result.decision,'HOLD');
 const s=await api('/api/state');assert.equal(s.state.stockA,780);assert.equal(s.state.stockB,120);
 const c=await api('/api/propose',{token:(await api('/api/delegate',{role:'quality'})).token,action:{operation:'release',target:'LOT-100',value:20}},op,201);assert.equal(c.result.decision,'HOLD');
 await api('/api/approve',{id:c.id},op,403);assert.equal((await api('/api/approve',{id:c.id},ap)).approved,true);
 await api('/api/commit',{id:c.id},ap,403);assert.equal((await api('/api/commit',{id:c.id})).executed,true);
 assert.equal((await api('/api/audit')).verification.valid,true);
 const bad=await api('/api/propose',{token:(await api('/api/delegate',{role:'inventory'})).token,action:{operation:'purchase',target:'MAT-100',value:10}},op,201);assert.equal(bad.result.decision,'DENY');
 }finally{if(p.exitCode===null){p.kill('SIGTERM');await once(p,'exit')}rmSync(folder,{recursive:true,force:true})}
});
