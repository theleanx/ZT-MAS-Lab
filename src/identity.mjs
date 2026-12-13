// JWT resource-server validation for a configured OIDC issuer. No trust in client-supplied roles.
import {createPublicKey,verify} from 'node:crypto';
export function verifier({issuer,audience,keys,memberships}){
 if(!issuer||!audience||!Array.isArray(keys)||!memberships)throw Error('Incomplete identity configuration');
 const publicKeys=new Map(keys.map(k=>{if(k.kty!=='RSA'||!k.kid||k.alg&&k.alg!=='RS256')throw Error('Only pinned RSA RS256 JWKs supported');return [k.kid,createPublicKey({key:k,format:'jwk'})]}));
 return function(token){
  if(typeof token!=='string'||token.length>12000)throw Error('Invalid token');
  const parts=token.split('.');if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw Error('Invalid JWT');
  const [h,p,s]=parts;const header=JSON.parse(Buffer.from(h,'base64url')),claims=JSON.parse(Buffer.from(p,'base64url'));
  const key=publicKeys.get(header.kid);
  if(header.alg!=='RS256'||header.crit||!key||!verify('RSA-SHA256',Buffer.from(h+'.'+p),key,Buffer.from(s,'base64url')))throw Error('Invalid JWT signature');
  const t=Math.floor(Date.now()/1000);
  if(claims.iss!==issuer||!(Array.isArray(claims.aud)?claims.aud.includes(audience):claims.aud===audience)||!Number.isInteger(claims.exp)||claims.exp<=t||!Number.isInteger(claims.iat)||claims.iat>t+30||claims.exp-claims.iat>3600||(claims.nbf!==undefined&&(!Number.isInteger(claims.nbf)||claims.nbf>t))||typeof claims.sub!=='string')throw Error('Invalid JWT claims');
  const member=Object.hasOwn(memberships,claims.sub)?memberships[claims.sub]:null;
  if(!member||!Object.hasOwn(member,claims.tenant)||!['operator','approver'].includes(member[claims.tenant]))throw Error('Tenant membership denied');
  return {subject:claims.sub,tenant:claims.tenant,role:member[claims.tenant]};
 };
}
