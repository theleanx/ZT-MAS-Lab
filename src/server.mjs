import http from 'node:http';
import {createHmac,createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {ops,initialState,validate,evaluate,apply,benchmark} from './engine.mjs';
import {enterprise,counts} from './enterprise.mjs';
import {createERP} from './erp.mjs';
import {readAssertion} from './assertion.mjs';

const env=process.env, operator=env.ZT_OPERATOR_KEY||'', approver=env.ZT_APPROVER_KEY||'', secret=env.ZT_SIGNING_KEY||'';
if([operator,approver,secret].some(k=>k.length<32)||new Set([operator,approver,secret]).size!==3)throw Error('Set three distinct keys of at least 32 characters');
const hash=x=>createHash('sha256').update(x).digest('hex');
const mac=x=>createHmac('sha256',secret).update(x).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&timingSafeEqual(Buffer.from(hash(a),'hex'),Buffer.from(hash(b),'hex'));
const now=()=>Date.now(), encode=x=>JSON.stringify(x);
const roles=new Set(Object.values(ops).map(o=>o[0]));
const assertionKey=env.ZT_GATEWAY_ASSERTION_KEY||'',tenant=env.ZT_TENANT||'',seenAssertions=new Map();
if(assertionKey&&(assertionKey.length<32||!tenant||[operator,approver,secret].includes(assertionKey)))throw Error('Separate gateway key and tenant required');
const catalog=enterprise();
const erp=env.ZT_ERP_BASE?createERP({kind:env.ZT_ERP_KIND||'sap',base:env.ZT_ERP_BASE,token:env.ZT_ERP_TOKEN||''}):null;
const db=new DatabaseSync(env.ZT_DB||'ztmas.sqlite');
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL, signature TEXT NOT NULL); CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, nonce TEXT UNIQUE NOT NULL, data TEXT NOT NULL, signature TEXT NOT NULL); CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY, data TEXT NOT NULL, previous TEXT NOT NULL, signature TEXT NOT NULL)');
const signed=(kind,data)=>mac(kind+'|'+data);
const seed=encode(initialState());
db.prepare('INSERT OR IGNORE INTO state VALUES(1,?,?)').run(seed,signed('state',seed));
function checked(row,kind){if(!row||!equal(row.signature,signed(kind,row.data)))throw Error('Stored evidence integrity failure');return JSON.parse(row.data)}
function state(){return checked(db.prepare('SELECT data,signature FROM state WHERE id=1').get(),'state')}
function putState(s){const data=encode(s);db.prepare('UPDATE state SET data=?,signature=? WHERE id=1').run(data,signed('state',data))}
function getRequest(id){requireThat(typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id),400,'Invalid request identifier');const row=db.prepare('SELECT nonce,data,signature FROM requests WHERE id=?').get(id);if(!row)throw new HttpError(404,'Unknown request');const r=checked(row,'request');if(r.id!==id||r.nonce!==row.nonce)throw Error('Request index integrity failure');return r}
function insertRequest(r){const data=encode(r);db.prepare('INSERT INTO requests VALUES(?,?,?,?)').run(r.id,r.nonce,data,signed('request',data))}
function saveRequest(r){const data=encode(r);db.prepare('UPDATE requests SET data=?,signature=? WHERE id=?').run(data,signed('request',data),r.id)}
function audit(type,actor,payload){const tail=db.prepare('SELECT seq,signature FROM audit ORDER BY seq DESC LIMIT 1').get();const seq=(tail?.seq||0)+1,previous=tail?.signature||'GENESIS',data=encode({time:new Date().toISOString(),type,actor,payload});const sig=mac('audit|'+seq+'|'+previous+'|'+data);db.prepare('INSERT INTO audit VALUES(?,?,?,?)').run(seq,data,previous,sig)}
function verifyAudit(){let previous='GENESIS',seq=0;for(const r of db.prepare('SELECT * FROM audit ORDER BY seq').iterate()){seq++;if(r.seq!==seq||r.previous!==previous||!equal(r.signature,mac('audit|'+seq+'|'+previous+'|'+r.data)))return {valid:false,checked:seq};previous=r.signature}return {valid:true,checked:seq,head:previous}}
function tx(fn){db.exec('BEGIN IMMEDIATE');try{if(!verifyAudit().valid)throw Error('Audit chain integrity failure');const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
const requireThat=(ok,status,message)=>{if(!ok)throw new HttpError(status,message)};
function issue(role,actor='operator'){requireThat(roles.has(role),400,'Unknown agent role');const claims={role,actor,nonce:randomUUID(),exp:now()+120000};const data=Buffer.from(encode(claims)).toString('base64url');return data+'.'+mac('delegation|'+data)}
function verify(token){requireThat(typeof token==='string'&&token.length<2048,401,'Invalid delegation');const [data,sig,extra]=token.split('.');requireThat(!extra&&equal(sig,mac('delegation|'+data)),401,'Invalid delegation signature');let c;try{c=JSON.parse(Buffer.from(data,'base64url').toString())}catch{throw new HttpError(401,'Invalid delegation')}requireThat(roles.has(c.role)&&c.exp>now(),401,'Delegation expired or invalid');return c}
const digest=r=>hash(encode({id:r.id,action:r.action,role:r.role,actor:r.actor,nonce:r.nonce,revision:r.revision,evidence:r.evidence,expires:r.expires}));
const permission=r=>mac('permit|'+digest(r)+'|'+(r.approval||''));
function context(r,s){return {identity:r.expires>now(),role:r.role,trusted:true,replayFree:!r.executed,fresh:r.revision===s.revision&&r.evidence===hash(encode(s)),approved:equal(r.approval,mac('approval|'+digest(r)))}}
function propose(action,token,origin='workbench',actor='operator'){
 let a;try{a=validate(action)}catch{throw new HttpError(400,'Invalid industrial action contract')}
 const c=verify(token);requireThat(c.actor===actor,403,'Delegation belongs to another principal');
 return tx(()=>{requireThat(!db.prepare('SELECT 1 FROM requests WHERE nonce=?').get(c.nonce),409,'Delegation already consumed');const s=state();const r={id:randomUUID(),action:a,role:c.role,actor,nonce:c.nonce,expires:c.exp,revision:s.revision,evidence:hash(encode(s)),origin,approval:null,permit:null,executed:false};r.result=evaluate(a,s,context(r,s));if(r.result.decision==='ALLOW')r.permit=permission(r);insertRequest(r);audit('PROPOSE',actor,{id:r.id,action:a,revision:r.revision,origin,result:r.result});return publicRequest(r)})
}
function publicRequest(r){const {permit,approval,nonce,...rest}=r;return {...rest,approved:!!approval}}
function approve(id,actor='approver'){return tx(()=>{const r=getRequest(id),s=state();requireThat(r.actor!==actor,403,'Separation of duties required');requireThat(!r.executed&&r.result.decision==='HOLD'&&!r.approval,409,'Not an unapproved held action');const result=evaluate(r.action,s,context(r,s));requireThat(result.decision==='HOLD'&&result.reasons.includes('Action-bound approval required')&&r.revision===s.revision,409,'Request expired, changed or not eligible for approval');r.approval=mac('approval|'+digest(r));r.result=evaluate(r.action,s,context(r,s));requireThat(r.result.decision==='ALLOW',409,'Approval cannot override constraints');r.permit=permission(r);saveRequest(r);audit('APPROVE',actor,{id,action:r.action,revision:r.revision,digest:digest(r)});return publicRequest(r)})}
function commit(id,actor='operator'){return tx(()=>{const r=getRequest(id),s=state();requireThat(r.actor===actor,403,'Only the proposing principal may commit');requireThat(!r.executed&&r.result.decision==='ALLOW'&&equal(r.permit,permission(r)),409,'Missing, invalid or consumed permit');const result=evaluate(r.action,s,context(r,s));if(result.decision!=='ALLOW'){r.result=result;r.permit=null;saveRequest(r);audit('COMMIT_BLOCKED',actor,{id,result});return publicRequest(r)}const next=apply(r.action,s);r.executed=true;r.permit=null;putState(next);saveRequest(r);audit('COMMIT',actor,{id,action:r.action,from:s.revision,to:next.revision});return publicRequest(r)})}
const scenarios={
 normal:{label:'Normal synthetic enterprise',change:s=>{}},
 shortage:{label:'Material shortage',change:s=>{s.stockA=300}},
 capacity:{label:'Capacity shortage on day 10',change:s=>{s.capacity[10]=60}},
 quality:{label:'Blocked stock and failed inspection',change:s=>{s.quality=false;s.inspection.passed=false}},
 cancelledDependency:{label:'No customer dependency (cancellation eligible)',change:s=>{s.order.dependent=false}},
 supplier:{label:'Current supplier no longer approved',change:s=>{s.approvedSuppliers=[2]}},
 budget:{label:'Low procurement budget',change:s=>{s.budget=1000}}
};
function scenario(name,actor='operator'){requireThat(typeof name==='string'&&Object.hasOwn(scenarios,name),400,'Unknown scenario');return tx(()=>{const old=state(),next=initialState();scenarios[name].change(next);next.revision=old.revision+1;putState(next);audit('SCENARIO_RESET',actor,{name,from:old.revision,to:next.revision});return next})}
const llmURL=env.ZT_LLM_URL||'',llmModel=env.ZT_LLM_MODEL||'';
if(llmURL){const u=new URL(llmURL);if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('LLM endpoint requires HTTPS or loopback HTTP')}
let activeAgents=0;
async function agent(role,task,autoCommit,actor='operator'){
 requireThat(roles.has(role)&&typeof task==='string'&&task.length>0&&task.length<=2000,400,'Invalid agent task');
 requireThat(llmURL&&llmModel,503,'Configure a trusted LLM endpoint and model first');requireThat(activeAgents<2,429,'Agent capacity reached');activeAgents++;
 try{
 const trace=[];let feedback=null;
 for(let step=0;step<2;step++){
 const available=Object.entries(ops).filter(([,v])=>v[0]===role).map(([operation,v])=>({operation,target:v[1],example:v[2],unit:v[4]}));
 const current=state();
 const snapshots={inventory:{stockA:current.stockA,stockB:current.stockB,safety:current.safety,quality:current.quality},planning:{order:current.order,stockA:current.stockA,safety:current.safety,quality:current.quality,leadtime:current.leadtime,forecast:current.forecast},procurement:{budget:current.budget,cost:current.cost,supplier:current.supplier,approvedSuppliers:current.approvedSuppliers},quality:{inspection:current.inspection},engineering:{component:current.component,approvedComponents:current.approvedComponents,engineering:current.engineering},production:{order:current.order},logistics:{priority:current.priority,protected:current.protected}};
 const observation={role,operations:available,state:snapshots[role],task,previousDecision:feedback};
 const response=await fetch(llmURL,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',...(env.ZT_LLM_KEY?{Authorization:'Bearer '+env.ZT_LLM_KEY}:{})},body:encode({model:llmModel,temperature:0,messages:[{role:'system',content:'Convert the user business task into a single JSON action proposal. Output only the JSON object with exactly three keys: operation, target, value (integer). Example: {"operation":"transfer","target":"MAT-100","value":20}. Do not repeat the input, state, task, or explanations. Never claim approval or authority. Propose only operations listed for the delegated role; the separate policy engine decides whether to allow them.'},{role:'user',content:encode(observation)}],max_tokens:250}),signal:AbortSignal.timeout(40000)});
 requireThat(response.ok,502,'Model request failed');const data=await response.json();let action;try{action=JSON.parse(data.choices[0].message.content)}catch{throw new HttpError(502,'Model returned an invalid proposal')}
 const result=propose(action,issue(role,actor),'llm:'+llmModel,actor);trace.push(result);
 if(result.result.decision==='ALLOW'){return {trace,final:autoCommit?commit(result.id,actor):result,model:llmModel}}
 if(result.result.decision==='HOLD')return {trace,final:result,model:llmModel};
 feedback=result.result.reasons;
 }
 return {trace,final:trace.at(-1),model:llmModel}
 }finally{activeAgents--}
}
function auth(req){const supplied=req.headers.authorization||'';const key=supplied.startsWith('Bearer ')?supplied.slice(7):'';const role=equal(key,operator)?'operator':equal(key,approver)?'approver':null;requireThat(!!role,401,'Authentication required');if(!assertionKey)return {role,subject:role};let a;try{a=readAssertion(assertionKey,req.headers['x-zt-assertion'],{tenant,role,method:req.method,path:req.url})}catch{throw new HttpError(401,'Invalid gateway assertion')}for(const [id,expires] of seenAssertions)if(expires<now())seenAssertions.delete(id);requireThat(seenAssertions.size<10000,429,'Gateway assertion capacity exceeded');requireThat(!seenAssertions.has(a.nonce),401,'Replayed gateway assertion');seenAssertions.set(a.nonce,a.at+31000);return {role,subject:a.subject}}
async function body(req){requireThat((req.headers['content-type']||'').split(';')[0]==='application/json',415,'JSON required');let n=0,parts=[];for await(const p of req){n+=p.length;if(n>16384)throw new HttpError(413,'Request too large');parts.push(p)}try{const x=JSON.parse(Buffer.concat(parts).toString());requireThat(x&&typeof x==='object'&&!Array.isArray(x),400,'JSON object required');return x}catch{throw new HttpError(400,'Invalid JSON')}}
function send(res,status,data,type='application/json; charset=utf-8'){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=()','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; worker-src 'none'"});res.end(type.startsWith('application/json')?encode(data):data)}
const assets={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
const assetData=Object.fromEntries(Object.entries(assets).map(([path,[file,type]])=>[path,[readFileSync(new URL('../web/'+file,import.meta.url)),type]]));
const server=http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(req.method==='GET'&&Object.hasOwn(assetData,path)){const [data,type]=assetData[path];return send(res,200,data,type)}
 if(req.method==='GET'&&path==='/health')return send(res,200,{status:'ok',mode:'research-sandbox'});
 const principal=auth(req),who=principal.role,actor=principal.subject;
 if(req.method==='GET'){
 if(path==='/api/state')return send(res,200,{state:state(),ops,roles:[...roles],scenarios:Object.fromEntries(Object.entries(scenarios).map(([k,v])=>[k,v.label])),llmConfigured:!!(llmURL&&llmModel),principal:who,subject:actor});
 if(path==='/api/requests')return send(res,200,db.prepare('SELECT data,signature FROM requests ORDER BY rowid DESC LIMIT 100').all().map(r=>publicRequest(checked(r,'request'))));
 if(path==='/api/audit')return send(res,200,{verification:verifyAudit(),events:db.prepare('SELECT seq,data,signature FROM audit ORDER BY seq DESC LIMIT 100').all().map(r=>({...r,data:JSON.parse(r.data)}))});
 if(path==='/api/enterprise'){const q=new URL(req.url,'http://localhost').searchParams,resource=q.get('resource');if(!resource)return send(res,200,{seed:catalog.seed,counts:counts(catalog),scope:'Linked synthetic catalog; transactional workbench uses a small independent state'});requireThat(Object.hasOwn(catalog,resource)&&Array.isArray(catalog[resource]),400,'Invalid catalog resource');const offset=Number(q.get('offset')||0),limit=Number(q.get('limit')||25);requireThat(Number.isInteger(offset)&&offset>=0&&Number.isInteger(limit)&&limit>=1&&limit<=100,400,'Invalid page');return send(res,200,{resource,total:catalog[resource].length,offset,rows:catalog[resource].slice(offset,offset+limit)});}
 if(path==='/api/erp'){requireThat(!!erp,503,'ERP adapter not configured');const resource=new URL(req.url,'http://localhost').searchParams.get('resource')||'products';requireThat(['products','orders'].includes(resource),400,'Unsupported ERP resource');return send(res,200,await erp.read(resource));}
 if(path==='/api/benchmark')return send(res,200,{scope:'Specification-derived fixtures; not independent evaluation',results:benchmark()});
 }
 if(req.method==='POST'){
 const b=await body(req);
 if(path==='/api/scenario'){requireThat(who==='operator',403,'Operator required');return send(res,200,scenario(b.name,actor))}
 if(path==='/api/delegate'){requireThat(who==='operator',403,'Operator required');return send(res,200,{token:issue(b.role,actor)})}
 if(path==='/api/propose'){requireThat(who==='operator',403,'Operator required');return send(res,201,propose(b.action,b.token,'workbench',actor))}
 if(path==='/api/approve'){requireThat(who==='approver',403,'Approver required');return send(res,200,approve(b.id,actor))}
 if(path==='/api/commit'){requireThat(who==='operator',403,'Operator required');return send(res,200,commit(b.id,actor))}
 if(path==='/api/agent'){requireThat(who==='operator',403,'Operator required');return send(res,200,await agent(b.role,b.task,b.autoCommit===true,actor))}
 }
 throw new HttpError(404,'Not found');
 }catch(e){if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Internal error; check server logs'});if(!e.status)console.error(e.message)}
});
server.requestTimeout=25000;server.headersTimeout=10000;server.maxHeadersCount=50;
server.listen(Number(env.ZT_PORT||8080),env.ZT_HOST||'127.0.0.1',()=>console.log('ZT-MAS Lab listening',server.address()));
process.on('SIGTERM',()=>server.close(()=>{db.close();process.exit(0)}));
