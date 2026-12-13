// Separate checkpoint witness. Holds no manufacturing DB credentials.
import http from 'node:http';
import {sign,verify,createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const hash=s=>createHash('sha256').update(s).digest();
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&timingSafeEqual(hash(a),hash(b));
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export function witness({directory,privateKey,tenants}){
 mkdirSync(directory,{recursive:true,mode:0o700});
 function latest(tenant){const files=readdirSync(directory).filter(x=>x.startsWith(tenant+'.')&&x.endsWith('.json')).sort((a,b)=>Number(b.split('.')[1])-Number(a.split('.')[1]));return files.length?JSON.parse(readFileSync(join(directory,files[0]),'utf8')):null}
 const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body))};
 return http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost'),m=url.pathname.match(/^\/v1\/checkpoints\/([A-Za-z0-9_-]{1,64})$/);
 if(!m||!Object.hasOwn(tenants,m[1]))return send(res,404,{error:'Unknown tenant'});const tenant=m[1];
 if(!equal(req.headers.authorization,'Bearer '+tenants[tenant]))return send(res,401,{error:'Authentication required'});
 if(req.method==='GET')return send(res,200,{receipt:latest(tenant)});
 if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
 let size=0,chunks=[];for await(const c of req){size+=c.length;if(size>4096)return send(res,413,{error:'Too large'});chunks.push(c)}
 let x;try{x=JSON.parse(Buffer.concat(chunks).toString())}catch{return send(res,400,{error:'Invalid JSON'})}
 if(!x||Object.keys(x).sort().join(',')!=='head,seq,stateHash'||!Number.isSafeInteger(x.seq)||x.seq<0||!hex(x.stateHash)||!(x.seq===0?x.head==='GENESIS':hex(x.head)))return send(res,400,{error:'Invalid checkpoint'});
 const prior=latest(tenant),old=prior?JSON.parse(prior.data):null;
 if(old&&x.seq<=old.seq){if(x.seq===old.seq&&x.head===old.head&&x.stateHash===old.stateHash)return send(res,200,{receipt:prior});return send(res,409,{error:'Non-monotonic or conflicting checkpoint'})}
 const data=JSON.stringify({tenant,...x,issuedAt:new Date().toISOString(),previous:prior?hash(prior.data).toString('hex'):'GENESIS'}),receipt={data,signature:sign(null,Buffer.from(data),privateKey).toString('base64url')};
 writeFileSync(join(directory,tenant+'.'+x.seq+'.json'),JSON.stringify(receipt),{flag:'wx',mode:0o600,flush:true});
 return send(res,201,{receipt});
 }catch{return send(res,500,{error:'Witness unavailable'})}});
}
export function verifyReceipt(receipt,publicKey,tenant,inspection){
 if(!receipt||typeof receipt.data!=='string'||typeof receipt.signature!=='string'||!verify(null,Buffer.from(receipt.data),publicKey,Buffer.from(receipt.signature,'base64url')))throw Error('Invalid witness receipt');
 const c=JSON.parse(receipt.data);if(c.tenant!==tenant||inspection.seq<c.seq||inspection.heads.get(c.seq)!==c.head||(inspection.seq===c.seq&&inspection.stateHash!==c.stateHash))throw Error('Witness detected rollback or fork');
 return {valid:true,seq:c.seq};
}
export async function contactWitness({base,tenant,token,publicKey,inspection,submit=false,allowLoopback=false}){
 const u=new URL(base);if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||(allowLoopback&&u.protocol==='http:'&&u.hostname==='127.0.0.1'))||!/^[A-Za-z0-9_-]{1,64}$/.test(tenant))throw Error('Invalid witness endpoint');
 const url=new URL('/v1/checkpoints/'+tenant,u),headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
 // Verify newest remote checkpoint before publishing; never overwrite a newer witness.
 const get=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(5000)});if(!get.ok)throw Error('Witness read failed');let {receipt}=await get.json();
 if(receipt)verifyReceipt(receipt,publicKey,tenant,inspection);
 if(submit){const {seq,head,stateHash}=inspection;const r=await fetch(url,{method:'POST',headers,body:JSON.stringify({seq,head,stateHash}),redirect:'error',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Witness checkpoint rejected');({receipt}=await r.json());verifyReceipt(receipt,publicKey,tenant,inspection)}
 if(!receipt)throw Error('No trusted witness checkpoint');
 return {receipt,verified:verifyReceipt(receipt,publicKey,tenant,inspection)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const c=JSON.parse(readFileSync(process.env.ZT_WITNESS_CONFIG,'utf8'));witness({...c,privateKey:readFileSync(c.privateKeyFile)}).listen(Number(process.env.ZT_WITNESS_PORT||8090),'127.0.0.1')}
