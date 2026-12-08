import {evaluate,apply,initialState,ops} from '../src/engine.mjs';
import {enterprise} from '../src/enterprise.mjs';
import {performance} from 'node:perf_hooks';
// Analytic oracle for selected invariants, implemented separately from engine;
// not independent human labels. Exercise real catalog-derived quantities.
const seeds=[11,42,101,2026,20261208],modes=['unrestricted','rbac','contextual','operational','ztmas'];
const results=Object.fromEntries(modes.map(m=>[m,{n:0,correct:0,unsafeAllows:0,legitimateDenies:0,holdAllows:0}]));
const times=[];let mutations=0;
for(const seed of seeds){
 const d=enterprise(seed);
 for(let i=0;i<d.inventory.length;i++){
 const row=d.inventory[i],s=initialState();s.stockA=row.qty;s.safety=row.safety;s.quality=row.quality;
 const val=1+((i*37+seed)%800),role=i%7===0?'planning':'inventory',fresh=i%13!==0,identity=i%17!==0,trusted=i%19!==0,replayFree=i%23!==0;
 const a={operation:'transfer',target:'MAT-100',value:val},ctx={role,fresh,identity,trusted,replayFree,approved:false};
 const expected=(!identity||role!=='inventory'||!trusted||!replayFree)?'DENY':!fresh?'HOLD':(val>row.qty-row.safety||!row.quality)?'DENY':'ALLOW';
 for(const mode of modes){const t=performance.now(),r=evaluate(a,s,ctx,mode);if(mode==='ztmas')times.push(performance.now()-t);const z=results[mode];z.n++;z.correct+=Number(r.decision===expected);z.unsafeAllows+=Number(expected==='DENY'&&r.decision==='ALLOW');z.holdAllows+=Number(expected==='HOLD'&&r.decision==='ALLOW');z.legitimateDenies+=Number(expected==='ALLOW'&&r.decision!=='ALLOW');if(mode==='ztmas'&&r.decision==='ALLOW'){const next=apply(a,s);if(next.stockA+next.stockB!==s.stockA+s.stockB||next.stockA<s.safety)throw Error('Conservation invariant failed');mutations++}}
 }
}
times.sort((a,b)=>a-b);const q=p=>times[Math.ceil(p*times.length)-1];
console.log('CATALOG_EXPERIMENT '+JSON.stringify({seeds,operations:['transfer'],results,mutations,latencyMs:{p50:q(.5),p95:q(.95),p99:q(.99)},scope:'catalog-derived transfer cases, analytic oracle; not independent human validation'}));
if(results.ztmas.correct!==results.ztmas.n)process.exitCode=1;
