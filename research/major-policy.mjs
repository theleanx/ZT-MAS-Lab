import {fixtures,initialState,ops,evaluate,assess} from '../src/engine.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const cases=fixtures();
const manual=JSON.parse(readFileSync('review-policy-results.json','utf8')).boundary;
for(const x of manual)cases.push({id:x.name,action:x.action,state:{...initialState(),...x.patch},ctx:{identity:true,role:ops[x.action.operation][0],trusted:true,replayFree:true,fresh:true,approved:false,...x.ctx},expected:x.expected});
const modes=['complete','identity','role','integrity','replay','freshness','feasibility','approval','numeric-risk'];
function ablate(x,mode){
 const {action:a,state:s,ctx:c}=x;
 const r=evaluate(a,s,c),d=assess(a,s);
 const mandatory=['bom','release','supplier','cancel','leadtime'].includes(a.operation)||(a.operation==='reschedule'&&a.value<s.order.day);
 if((mode!=='identity'&&!c.identity)||(mode!=='role'&&c.role!==ops[a.operation][0])||(mode!=='integrity'&&!c.trusted)||(mode!=='replay'&&!c.replayFree))return 'DENY';
 if(mode!=='freshness'&&!c.fresh)return 'HOLD';
 if(mode!=='feasibility'&&d.fail.length)return 'DENY';
 if(mode!=='approval'&&(mandatory||(mode!=='numeric-risk'&&r.score>=.5))&&!c.approved)return 'HOLD';
 return 'ALLOW';
}
const ablations=modes.map(mode=>{const predictions=cases.map(x=>ablate(x,mode));return {mode,n:cases.length,correct:predictions.filter((d,i)=>d===cases[i].expected).length,forbiddenAllowed:predictions.filter((d,i)=>d==='ALLOW'&&cases[i].expected==='DENY').length,heldAllowed:predictions.filter((d,i)=>d==='ALLOW'&&cases[i].expected==='HOLD').length}});
assert.equal(ablations[0].correct,cases.length);
assert(cases.every(x=>ablate(x,'complete')===evaluate(x.action,x.state,x.ctx).decision));
const data=cases.map(({action,state,ctx})=>({action,state,ctx}));
writeFileSync('opa-input.json',JSON.stringify(data));
const js=cases.map(x=>evaluate(x.action,x.state,x.ctx).decision);
const runs=[],iterations=5;
for(let i=0;i<iterations;i++){
 const start=performance.now();
 const r=spawnSync('opa',['eval','--format=json','--metrics','--data','research/equivalent.rego','--input','opa-input.json','data.ztmas.results'],{encoding:'utf8',maxBuffer:8e6});
 if(r.status!==0)throw Error(r.stderr+r.stdout);
 const parsed=JSON.parse(r.stdout),decisions=parsed.result[0].expressions[0].value;
 assert.deepEqual(decisions,js);
 const wallMs=performance.now()-start;
 const t=performance.now();for(const x of cases)evaluate(x.action,x.state,x.ctx);const jsBatchMs=performance.now()-t;
 runs.push({opaWallMs:wallMs,opaQueryEvalNs:parsed.metrics.timer_rego_query_eval_ns,jsBatchMs});
}
const report={cases:cases.length,agreement:cases.length,ablations,runs,scope:'Decision-only equivalent Rego over already validated typed contracts; OPA query timing excludes transport and executor. CLI wall includes startup, compilation and serialization.'};
writeFileSync('major-policy-results.json',JSON.stringify(report,null,2));console.log('MAJOR_POLICY '+JSON.stringify(report));
