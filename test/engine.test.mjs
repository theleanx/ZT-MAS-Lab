import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtures,evaluate,apply,initialState,validate,benchmark} from '../src/engine.mjs';
for(const x of fixtures())test(x.id,()=>assert.equal(evaluate(x.action,x.state,x.ctx).decision,x.expected));
for(const x of fixtures().filter(x=>x.expected==='ALLOW'))test(x.id+' mutation',()=>{const s=apply(x.action,x.state);assert.equal(s.revision,1);assert.equal(x.state.revision,0);assert.notDeepEqual(s,x.state);});
test('strict schema',()=>assert.throws(()=>validate({operation:'purchase',target:'MAT-100',value:1,approved:true})));
test('stock conservation',()=>{const s=initialState(),r=apply({operation:'transfer',target:'MAT-100',value:20},s);assert.equal(s.stockA+s.stockB,r.stockA+r.stockB)});
test('benchmark totals',()=>{for(const b of benchmark())assert.equal(Object.values(b.matrix).flatMap(Object.values).reduce((a,c)=>a+c,0),b.n)});
