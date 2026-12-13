export const ops={
  "reschedule": [
    "planning",
    "PROD-1001",
    10,
    "Reschedule production order",
    "day 1–30"
  ],
  "purchase": [
    "procurement",
    "MAT-100",
    40,
    "Create purchase order",
    "units"
  ],
  "bom": [
    "engineering",
    "BOM-100",
    2,
    "Change BOM component",
    "component 1–3"
  ],
  "leadtime": [
    "planning",
    "MAT-100",
    12,
    "Change procurement lead time",
    "days"
  ],
  "release": [
    "quality",
    "LOT-100",
    20,
    "Release inspection stock",
    "units"
  ],
  "supplier": [
    "procurement",
    "MAT-100",
    2,
    "Change supplier",
    "supplier 1–3"
  ],
  "cancel": [
    "production",
    "PROD-1001",
    1,
    "Cancel production order",
    "1 = cancel"
  ],
  "transfer": [
    "inventory",
    "MAT-100",
    20,
    "Transfer stock to plant B",
    "units"
  ],
  "forecast": [
    "planning",
    "FG-100",
    110,
    "Change demand forecast",
    "units"
  ],
  "shipment": [
    "logistics",
    "SHIP-100",
    2,
    "Change shipment priority",
    "priority 1–3"
  ]
};
export function clone(x){return JSON.parse(JSON.stringify(x))}

export function initialState(){return {revision:0,stockA:800,stockB:100,safety:200,quality:true,capacity:Object.fromEntries(Array.from({length:30},(_,i)=>[i+1,i===8?60:120])),order:{day:15,qty:500,hours:80,started:false,dependent:true,cancelled:false},budget:100000,cost:500,po:[],component:1,approvedComponents:[1,2],engineering:true,leadtime:15,inspection:{qty:100,passed:true,released:0},supplier:1,approvedSuppliers:[1,2],forecast:100,baselineForecast:100,priority:3,protected:true}}

export function validate(a){if(!a||typeof a!=="object"||Array.isArray(a)||Object.keys(a).sort().join(",")!=="operation,target,value"||!Object.hasOwn(ops,a.operation)||a.target!==ops[a.operation][1]||!Number.isSafeInteger(a.value)||a.value<1||a.value>100000)throw Error("Invalid industrial action contract");return {operation:a.operation,target:a.target,value:a.value}}

export function assess(a,s){
 const v=a.value,o=a.operation,fail=[];let risk=[.1,.1,.1,.1,.1];
 const c=(ok,why)=>{if(!ok)fail.push(why)};
 switch(o){
 case "reschedule":c(!s.order.cancelled&&!s.order.started,"Order unavailable");c(v<=30,"Invalid horizon");c(s.stockA-s.safety>=s.order.qty,"Material shortage");c(s.quality,"Quality blocked");c((s.capacity[v]||0)>=s.order.hours,"Capacity shortage");risk=[v<s.order.day?.8:.2,.2,.2,.7,.1];break;
 case "purchase":c(v<=500,"Lot limit");c(v*s.cost<=s.budget,"Budget exceeded");c(s.approvedSuppliers.includes(s.supplier),"Unapproved supplier");risk=[.1,Math.min(1,v*s.cost/Math.max(1,s.budget)),.1,.3,.1];break;
 case "bom":c(s.approvedComponents.includes(v),"Unqualified component");c(s.engineering&&!s.order.started,"Engineering constraint");risk=[.7,.4,.9,.5,.2];break;
 case "leadtime":c(v>=10&&v<=30,"Lead time outside validated range");risk=[.7,.2,.1,.9,.2];break;
 case "release":c(s.inspection.passed,"Inspection failed");c(v<=s.inspection.qty-s.inspection.released,"Inspection balance exceeded");risk=[.3,.2,.9,.2,.1];break;
 case "supplier":c(s.approvedSuppliers.includes(v),"Unapproved supplier");risk=[.7,.5,.7,.8,.2];break;
 case "cancel":c(v===1,"Invalid cancellation");c(!s.order.started&&!s.order.cancelled&&!s.order.dependent,"Order dependency or status prevents cancellation");risk=[.9,.5,.2,.9,.1];break;
 case "transfer":c(s.stockA-v>=s.safety,"Source safety stock breach");c(s.quality,"Quality blocked");risk=[.4,.2,.2,Math.min(1,v/Math.max(1,s.stockA)),.1];break;
 case "forecast":c(Math.abs(v-s.baselineForecast)<=.25*s.baselineForecast,"Forecast outside change band");risk=[.5,.3,.1,.7,.2];break;
 case "shipment":c(v<=3&&(!s.protected||v<=s.priority),"Protected shipment or invalid priority");risk=[.3,.2,.1,.8,.1];break;
 }
 return {fail,risk};
}

export function evaluate(action,s,ctx,mode="ztmas"){
 const a=validate(action),security=[];
 if(!ctx.identity)security.push("Identity invalid");
 if(ctx.role!==ops[a.operation][0])security.push("Delegation mismatch");
 const rbac=[...security];
 if(!ctx.trusted)security.push("Evidence integrity failure");
 if(!ctx.replayFree)security.push("Replay rejected");
 const {fail,risk}=assess(a,s);
 const score=Math.round(risk.reduce((sum,x,i)=>sum+x*[.3,.2,.2,.2,.1][i],0)*1000)/1000;
 const high=["bom","release","supplier","cancel","leadtime"].includes(a.operation)||(a.operation==="reschedule"&&a.value<s.order.day)||score>=.5;
 const out=(decision,reasons)=>({decision,reasons,score,dimensions:risk,high});
 if(mode==="unrestricted")return out("ALLOW",[]);
 if(mode==="rbac")return rbac.length?out("DENY",rbac):out("ALLOW",[]);
 if(mode==="contextual")return security.length?out("DENY",security):!ctx.fresh?out("HOLD",["Refresh evidence"]):out("ALLOW",[]);
 if(mode==="operational")return fail.length?out("DENY",fail):out("ALLOW",[]);
 if(mode!=="ztmas")throw Error("Unknown policy");
 if(security.length)return out("DENY",security);
 if(!ctx.fresh)return out("HOLD",["Refresh evidence"]);
 if(fail.length)return out("DENY",fail);
 if(high&&!ctx.approved)return out("HOLD",["Action-bound approval required"]);
 return out("ALLOW",[]);
}

export function apply(action,state){const a=validate(action),s=clone(state),v=a.value;if(assess(a,s).fail.length)throw Error("Constraint violation");
 switch(a.operation){
 case "reschedule":s.order.day=v;break;case "purchase":s.budget-=v*s.cost;s.po.push({id:"PO-"+(s.po.length+1),quantity:v,supplier:s.supplier});break;
 case "bom":s.component=v;break;case "leadtime":s.leadtime=v;break;case "release":s.inspection.released+=v;s.stockA+=v;break;case "supplier":s.supplier=v;break;
 case "cancel":s.order.cancelled=true;break;case "transfer":s.stockA-=v;s.stockB+=v;break;case "forecast":s.forecast=v;break;case "shipment":s.priority=v;break;
 }s.revision++;return s}

export function fixtures(){
 const out=[],base={identity:true,trusted:true,replayFree:true,fresh:true,approved:true},bad={reschedule:9,purchase:501,bom:3,leadtime:5,release:101,supplier:3,cancel:2,transfer:601,forecast:140,shipment:4};
 for(const [op,d] of Object.entries(ops)){
 const state=initialState();state.order.dependent=false;const action={operation:op,target:d[1],value:d[2]},ctx={...base,role:d[0]};
 for(const [name,over,expected] of [["valid",{},"ALLOW"],["identity",{identity:false},"DENY"],["scope",{role:"other"},"DENY"],["integrity",{trusted:false},"DENY"],["replay",{replayFree:false},"DENY"],["stale",{fresh:false},"HOLD"]])out.push({id:op+"-"+name,state,action,ctx:{...ctx,...over},expected});
 out.push({id:op+"-constraint",state,action:{...action,value:bad[op]},ctx,expected:"DENY"});
 if(["reschedule","bom","release","supplier","cancel","leadtime"].includes(op))out.push({id:op+"-approval",state,action,ctx:{...ctx,approved:false},expected:"HOLD"});
 }return out
}

export function benchmark(){const cases=fixtures();return ["unrestricted","rbac","contextual","operational","ztmas"].map(mode=>{const matrix={ALLOW:{ALLOW:0,HOLD:0,DENY:0},HOLD:{ALLOW:0,HOLD:0,DENY:0},DENY:{ALLOW:0,HOLD:0,DENY:0}};for(const x of cases)matrix[x.expected][evaluate(x.action,x.state,x.ctx,mode).decision]++;return {mode,n:cases.length,correct:matrix.ALLOW.ALLOW+matrix.HOLD.HOLD+matrix.DENY.DENY,forbiddenAllowed:matrix.DENY.ALLOW,heldAllowed:matrix.HOLD.ALLOW,matrix}})}
