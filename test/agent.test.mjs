import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
test('mock model retries denied action, commits allowed action, and scenarios invalidate permits',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'ztmas-model-'));const op='o'.repeat(40),ap='a'.repeat(40),sig='s'.repeat(40);let modelCalls=0;
 const model=http.createServer(async(req,res)=>{for await(const _ of req){}modelCalls++;const value=modelCalls===1?601:20;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({operation:'transfer',target:'MAT-100',value})}}]}))});
 model.listen(0,'127.0.0.1');await once(model,'listening');
 const p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,ZT_OPERATOR_KEY:op,ZT_APPROVER_KEY:ap,ZT_SIGNING_KEY:sig,ZT_DB:join(folder,'test.sqlite'),ZT_HOST:'127.0.0.1',ZT_PORT:'0',ZT_LLM_URL:'http://127.0.0.1:'+model.address().port+'/v1/chat/completions',ZT_LLM_MODEL:'mock-model',ZT_LLM_KEY:''},stdio:['ignore','pipe','pipe']});
 try{
 const port=await new Promise((resolve,reject)=>{let output='';const timeout=setTimeout(()=>reject(Error('Server startup timeout')),10000);p.stdout.on('data',x=>{output+=x;const m=output.match(/port:\s*(\d+)/);if(m){clearTimeout(timeout);resolve(m[1])}});p.once('exit',c=>{clearTimeout(timeout);reject(Error('Server exited '+c))});p.stderr.on('data',x=>process.stderr.write(x))});
 const base='http://127.0.0.1:'+port;
 async function api(path,body,key=op,status=200){const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(res.status,status);return res.json()}
 const a=await api('/api/agent',{role:'inventory',task:'Transfer 20 units',autoCommit:true});assert.equal(modelCalls,2);assert.equal(a.trace[0].result.decision,'DENY');assert.equal(a.final.executed,true);
 const token=(await api('/api/delegate',{role:'inventory'})).token;
 const r=await api('/api/propose',{token,action:{operation:'transfer',target:'MAT-100',value:20}},op,201);assert.equal(r.result.decision,'ALLOW');
 await api('/api/scenario',{name:'shortage'},ap,403);const state=await api('/api/scenario',{name:'shortage'});assert.equal(state.stockA,300);
 const blocked=await api('/api/commit',{id:r.id});assert.equal(blocked.executed,false);assert.equal(blocked.result.decision,'HOLD');
 const z=await api('/api/propose',{token:(await api('/api/delegate',{role:'planning'})).token,action:{operation:'reschedule',target:'PROD-1001',value:10}},op,201);assert.equal(z.result.decision,'DENY');
 await api('/api/scenario',{name:'cancelledDependency'});const c=await api('/api/propose',{token:(await api('/api/delegate',{role:'production'})).token,action:{operation:'cancel',target:'PROD-1001',value:1}},op,201);assert.equal(c.result.decision,'HOLD');await api('/api/approve',{id:c.id},ap);assert.equal((await api('/api/commit',{id:c.id})).executed,true);assert.equal((await api('/api/state')).state.order.cancelled,true);
 assert.equal((await api('/api/audit')).verification.valid,true);
 }finally{if(p.exitCode===null){p.kill('SIGTERM');await once(p,'exit')}await new Promise(resolve=>model.close(resolve));rmSync(folder,{recursive:true,force:true})}
});
