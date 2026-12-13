import {evaluate,apply,initialState,ops} from '../src/engine.mjs';
import {enterprise} from '../src/enterprise.mjs';
import assert from 'node:assert/strict';
const modes=['unrestricted','rbac','contextual','operational','ztmas'],seeds=[19,73,109,2030,81208];
const metrics=Object.fromEntries(modes.map(m=>[m,{n:0,correct:0,unsafeAllows:0,holdAllows:0,legitimateRejected:0}]));
const byOperation={};let mutations=0;
for(const seed of seeds){const d=enterprise(seed);for(const [op,spec] of Object.entries(ops)){let count=0;
 for(let i=0;i<500;i++){
 const s=initialState(),mat=d.materials[i],inv=d.inventory[i],ord=d.production[i],purchase=d.purchases[i],inspection=d.inspections[i],v0=1+((seed+i*29)%800);let value,valid;
 switch(op){
 case 'reschedule':value=1+((i+seed)%35);s.stockA=inv.qty;s.safety=inv.safety;s.quality=inv.quality;s.order.qty=ord.qty;s.order.hours=ord.hours;s.order.started=i%11===0;s.order.cancelled=i%23===0;valid=value<=30&&s.stockA-s.safety>=s.order.qty&&s.quality&&!s.order.started&&!s.order.cancelled&&(s.capacity[value]||0)>=s.order.hours;break;
 case 'purchase':value=v0;s.cost=mat.cost;s.budget=100000+i*250;s.supplier=1+i%3;valid=value<=500&&value*s.cost<=s.budget&&s.supplier!==3;break;
 case 'bom':value=1+i%3;s.engineering=i%5!==0;s.order.started=i%7===0;valid=value!==3&&s.engineering&&!s.order.started;break;
 case 'leadtime':value=1+(v0%40);valid=value>=10&&value<=30;break;
 case 'release':value=v0;s.inspection.qty=inspection.qty;s.inspection.passed=inspection.passed;s.inspection.released=Math.floor(inspection.qty/5);valid=s.inspection.passed&&value<=s.inspection.qty-s.inspection.released;break;
 case 'supplier':value=1+i%3;valid=value!==3;break;
 case 'cancel':value=1+i%2;s.order.started=i%7===0;s.order.cancelled=i%11===0;s.order.dependent=i%3===0;valid=value===1&&!s.order.started&&!s.order.cancelled&&!s.order.dependent;break;
 case 'transfer':value=v0;s.stockA=inv.qty;s.safety=inv.safety;s.quality=inv.quality;valid=value<=s.stockA-s.safety&&s.quality;break;
 case 'forecast':value=1+v0%150;s.baselineForecast=80+ord.qty%100;valid=value>=s.baselineForecast*.75&&value<=s.baselineForecast*1.25;break;
 case 'shipment':value=1+i%4;s.priority=1+i%3;s.protected=i%2===0;valid=value<=3&&(!s.protected||value<=s.priority);break;
 }
 const action={operation:op,target:spec[1],value},ctx={role:i%7===0?'unassigned':spec[0],identity:i%13!==0,trusted:i%17!==0,replayFree:i%19!==0,fresh:i%23!==0,approved:true};
 const authorized=ctx.role===spec[0]&&ctx.identity&&ctx.trusted&&ctx.replayFree,expected=!authorized?'DENY':!ctx.fresh?'HOLD':valid?'ALLOW':'DENY';
 for(const mode of modes){const r=evaluate(action,s,ctx,mode),m=metrics[mode];m.n++;m.correct+=Number(r.decision===expected);m.unsafeAllows+=Number(expected==='DENY'&&r.decision==='ALLOW');m.holdAllows+=Number(expected==='HOLD'&&r.decision==='ALLOW');m.legitimateRejected+=Number(expected==='ALLOW'&&r.decision!=='ALLOW');if(mode==='ztmas'&&r.decision==='ALLOW'){const next=apply(action,s);assert.equal(next.revision,s.revision+1);if(op==='transfer')assert.equal(next.stockA+next.stockB,s.stockA+s.stockB);if(op==='purchase')assert(next.budget>=0);if(op==='release')assert(next.inspection.released<=next.inspection.qty);mutations++}}
 count++;
 }byOperation[op]=(byOperation[op]||0)+count;
}}
console.log('ALL_OPERATIONS_EXPERIMENT '+JSON.stringify({seeds,byOperation,metrics,mutations,scope:'Separately implemented analytic oracle, approval assumed where relevant; not independent human labels'}));
assert.equal(metrics.ztmas.correct,metrics.ztmas.n);
