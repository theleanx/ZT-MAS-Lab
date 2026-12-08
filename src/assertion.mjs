import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
const mac=(key,data)=>createHmac('sha256',key).update(data).digest('base64url');
export function makeAssertion(key,p,method,path){const data=Buffer.from(JSON.stringify({...p,method,path,at:Date.now(),nonce:randomUUID()})).toString('base64url');return data+'.'+mac(key,data)}
export function readAssertion(key,token,{tenant,role,method,path}){
 if(typeof token!=='string'||token.length>4000)throw Error('Gateway assertion required');
 const [d,s,e]=token.split('.');if(!d||!s||e)throw Error('Malformed gateway assertion');const a=Buffer.from(s),b=Buffer.from(mac(key,d));
 if(a.length!==b.length||!timingSafeEqual(a,b))throw Error('Invalid gateway assertion');
 const p=JSON.parse(Buffer.from(d,'base64url'));
 if(p.tenant!==tenant||p.role!==role||p.method!==method||p.path!==path||!Number.isInteger(p.at)||Math.abs(Date.now()-p.at)>30000||typeof p.subject!=='string'||!p.subject||p.subject.length>255||typeof p.nonce!=='string')throw Error('Invalid gateway context');
 return p;
}
