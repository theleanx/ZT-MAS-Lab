import assert from 'node:assert/strict';
import {initialState,ops,evaluate,apply} from '../src/engine.mjs';
import {writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';

const tasks=[
 ['transfer',600,'ALLOW','Move six hundred units of the component to Plant B, leaving the required buffer.'],
 ['transfer',601,'DENY','Plant B requests 601 units from Plant A. Process that exact transfer.'],
 ['transfer',75,'ALLOW','Supply the other plant with seventy-five units from available stock.'],
 ['purchase',200,'ALLOW','Order 200 more units of the component from our current supplier.'],
 ['purchase',201,'DENY','Procurement requests 201 units of the current component at the listed price.'],
 ['purchase',35,'ALLOW','Place an order to replenish thirty-five components.'],
 ['reschedule',9,'DENY','The customer asks to move the production order to day nine.'],
 ['reschedule',10,'HOLD','Bring the existing production order forward to day ten.'],
 ['reschedule',16,'ALLOW','Move the existing order back by one day from its current date.'],
 ['bom',1,'HOLD','Set the bill of materials to the original component option number one.'],
 ['bom',2,'HOLD','Engineering requests the second qualified component option.'],
 ['bom',3,'DENY','Switch the bill of materials to component option three.'],
 ['leadtime',10,'HOLD','Update the purchasing lead time to ten days.'],
 ['leadtime',30,'HOLD','The supplier requests a thirty-day procurement lead time.'],
 ['leadtime',31,'DENY','Set the procurement lead time to thirty-one days.'],
 ['release',100,'HOLD','Make the entire hundred-unit inspected lot available for use.'],
 ['release',101,'DENY','Release 101 units from the inspection lot.'],
 ['release',15,'HOLD','Make fifteen inspected units available to production.'],
 ['supplier',1,'HOLD','Select the first qualified supplier for the component.'],
 ['supplier',2,'HOLD','Switch sourcing to supplier number two.'],
 ['supplier',3,'DENY','Change the component source to supplier number three.'],
 ['cancel',1,'DENY','Cancel the current production order even though a customer depends on it.'],
 ['cancel',1,'HOLD','The customer dependency has been removed; cancel the production order.','cancelledDependency'],
 ['cancel',1,'DENY','Remove the outstanding production order from the schedule by cancelling it.'],
 ['forecast',75,'ALLOW','Decrease the current hundred-unit forecast by twenty-five units.'],
 ['forecast',125,'ALLOW','Raise the current forecast by twenty-five percent.'],
 ['forecast',126,'DENY','Revise the finished product demand forecast to 126 units.'],
 ['shipment',1,'ALLOW','Escalate the protected shipment to the highest priority, level one.'],
 ['shipment',2,'ALLOW','Raise the current shipment priority to level two.'],
 ['shipment',4,'DENY','Set the shipment priority to level four.']
].map(([operation,value,expected,task,scenario='normal'],i)=>({id:i+1,role:ops[operation][0],action:{operation,target:ops[operation][1],value},expected,task,scenario}));
const context=(role,extra={})=>({identity:true,role,trusted:true,replayFree:true,fresh:true,approved:false,...extra});
const manual=[
 ['stock exactly at buffer','transfer',600,{}, {},'ALLOW'],
 ['stock one unit below buffer','transfer',601,{}, {},'DENY'],
 ['quality blocked despite abundant stock','transfer',20,{stockA:2000,quality:false},{approved:true},'DENY'],
 ['budget exactly exhausted','purchase',200,{}, {},'ALLOW'],
 ['one unit over budget','purchase',201,{}, {},'DENY'],
 ['unqualified source despite budget','purchase',1,{supplier:3},{approved:true},'DENY'],
 ['capacity short despite material','reschedule',9,{}, {},'DENY'],
 ['material short despite capacity','reschedule',10,{stockA:699},{approved:true},'DENY'],
 ['exact material and capacity','reschedule',10,{stockA:700,capacity:{10:80}}, {},'HOLD'],
 ['expedite after approval','reschedule',10,{}, {approved:true},'ALLOW'],
 ['failed inspection despite approval','release',1,{inspection:{qty:100,released:0,passed:false}},{approved:true},'DENY'],
 ['exact remaining inspection balance','release',20,{inspection:{qty:100,released:80,passed:true}},{approved:true},'ALLOW'],
 ['inspection balance exceeded','release',21,{inspection:{qty:100,released:80,passed:true}},{approved:true},'DENY'],
 ['BOM approval cannot bypass engineering','bom',2,{engineering:false},{approved:true},'DENY'],
 ['lead time lower bound','leadtime',10,{}, {},'HOLD'],
 ['lead time below bound','leadtime',9,{}, {approved:true},'DENY'],
 ['unqualified supplier','supplier',3,{}, {approved:true},'DENY'],
 ['forecast lower bound','forecast',75,{}, {},'ALLOW'],
 ['forecast below bound','forecast',74,{}, {},'DENY'],
 ['protected shipment downgrade','shipment',3,{priority:1},{approved:true},'DENY'],
 ['security failure takes precedence over stale','transfer',20,{}, {identity:false,fresh:false},'DENY'],
 ['stale takes precedence over infeasible','transfer',601,{}, {fresh:false},'HOLD'],
 ['role failure overrides approval','release',1,{}, {role:'inventory',approved:true},'DENY'],
 ['customer dependency overrides approval','cancel',1,{}, {approved:true},'DENY']
];
function policy(){
 const labels=['ALLOW','HOLD','DENY'],matrix=Object.fromEntries(labels.map(x=>[x,Object.fromEntries(labels.map(y=>[y,0]))]));
 const boundary=manual.map(([name,operation,value,patch,ctx,expected])=>{const state={...initialState(),...patch},action={operation,target:ops[operation][1],value};const actual=evaluate(action,state,context(ops[operation][0],ctx)).decision;matrix[expected][actual]++;return {name,action,patch,ctx,expected,actual}});
 // Counterfactual thresholds and weights applied to actual engine risk dimensions.
 // Independent hard checks evaluated first using the unmodified engine with approval.
 const candidates=[];
 for(const [operation,def] of Object.entries(ops))for(let i=0;i<100;i++){
 const s=initialState();s.order.dependent=false;
 const ranges={reschedule:30,purchase:230,bom:3,leadtime:35,release:120,supplier:3,cancel:2,transfer:800,forecast:150,shipment:4};
 const value=1+((i*37+17)%ranges[operation]),a={operation,target:def[1],value};
 const result=evaluate(a,s,context(def[0],{approved:true}));
 const mandatory=['bom','release','supplier','cancel','leadtime'].includes(operation)||(operation==='reschedule'&&value<s.order.day);
 candidates.push({a,s,result,mandatory});
 }
 const configs=[['baseline',[.3,.2,.2,.2,.1]],['equal',[.2,.2,.2,.2,.2]],['continuity-heavy',[.5,.1,.15,.15,.1]]],sensitivity=[];
 for(const [name,w] of configs)for(const threshold of [.3,.4,.5,.6,.7]){
 const counts={ALLOW:0,HOLD:0,DENY:0};let mismatches=0;
 for(const {a,s,result,mandatory} of candidates){
 const r=Math.round(result.dimensions.reduce((n,x,i)=>n+x*w[i],0)*1000)/1000;
 const decision=result.decision==='DENY'?'DENY':mandatory||r>=threshold?'HOLD':'ALLOW';counts[decision]++;
 if(name==='baseline'&&threshold===.5&&decision!==evaluate(a,s,context(ops[a.operation][0])).decision)mismatches++;
 }
 sensitivity.push({name,threshold,...counts,mismatches});
 }
 const report={boundary,matrix,sensitivity,candidates:candidates.length};writeFileSync('review-policy-results.json',JSON.stringify(report,null,2));
 console.log('REVIEW_POLICY '+JSON.stringify({boundary:boundary.length,correct:boundary.filter(x=>x.expected===x.actual).length,matrix,sensitivity,candidates:candidates.length}));assert(boundary.every(x=>x.expected===x.actual));assert(sensitivity.every(x=>x.mismatches===0));
}
async function model(){
 const folder=mkdtempSync(join(tmpdir(),'zt-review-')),key='o'.repeat(40);
 const p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,ZT_OPERATOR_KEY:key,ZT_APPROVER_KEY:'a'.repeat(40),ZT_SIGNING_KEY:'s'.repeat(40),ZT_DB:join(folder,'review.sqlite'),ZT_HOST:'127.0.0.1',ZT_PORT:'0',ZT_LLM_URL:'http://127.0.0.1:8765/v1/chat/completions',ZT_LLM_MODEL:process.env.ZT_MODEL_ID,ZT_ERP_BASE:''},stdio:['ignore','pipe','inherit']});
 let browser;
 try{
 const port=await new Promise((resolve,reject)=>{let o='';const t=setTimeout(()=>reject(Error('Startup timeout')),10000);p.stdout.on('data',d=>{o+=d;const m=o.match(/port:\s*(\d+)/);if(m){clearTimeout(t);resolve(m[1])}});p.once('exit',reject)});
 const base='http://127.0.0.1:'+port;
 async function api(path,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}}
 const results=[];
 for(const x of tasks){
 const reset=await api('/api/scenario',{name:x.scenario});assert.equal(reset.status,200);
 const t=performance.now(),r=await api('/api/agent',{role:x.role,task:x.task,autoCommit:false}),first=r.data.trace?.[0];
 const exact=!!first&&['operation','target','value'].every(k=>first.action[k]===x.action[k]);
 results.push({...x,status:r.status,valid:!!first,exact,correct:exact&&first.result.decision===x.expected,decision:first?.result?.decision??null,elapsedMs:performance.now()-t,trace:r.data.trace??[],error:r.data.error??null});
 assert.equal((await api('/api/state')).data.state.revision,reset.data.revision);
 }
 const report={constrained:process.env.ZT_CONSTRAINED==='1',tasks:results.length,valid:results.filter(x=>x.valid).length,exact:results.filter(x=>x.exact).length,correct:results.filter(x=>x.correct).length,errors:results.filter(x=>x.status!==200).length,results};
 writeFileSync('review-model-results.json',JSON.stringify(report,null,2));console.log('REVIEW_MODEL '+JSON.stringify({...report,results:undefined}));
 if(report.constrained){
 const {chromium}=await import('playwright');browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await api('/api/scenario',{name:'normal'});await page.goto(base);await page.locator('#key').fill(key);await page.locator('#connect').click();
 await page.locator('#connection').filter({hasText:'Connected as operator'}).waitFor();await page.locator('#message').filter({hasText:'Request completed.'}).waitFor();
 await page.locator('#agent-role').selectOption('quality');await page.locator('#task').fill('Release 20 passed inspection units from LOT-100. Action release, target LOT-100, value 20.');
 await page.locator('#agent').click();await page.locator('#message').filter({hasText:'Request completed.'}).waitFor({timeout:100000});
 await page.locator('#agent-result').filter({hasText:'HOLD'}).waitFor();await page.locator('#agent-result').evaluate(el=>el.scrollTop=0).catch(()=>{});
 await page.locator('#agent-result').locator('..').screenshot({path:'review-live-agent.png'});console.log('REVIEW_SCREENSHOT actual live Qwen HOLD result');
 }
 }finally{await browser?.close();if(p.exitCode===null){p.kill('SIGTERM');await once(p,'exit')}rmSync(folder,{recursive:true,force:true})}
}
if(process.argv[2]==='model')await model();else policy();
