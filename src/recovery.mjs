// Offline backup and external checkpoint verification. Keep checkpoints in a separate trust domain.
import {DatabaseSync} from 'node:sqlite';
import {createHmac,createHash} from 'node:crypto';
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
const mac=(key,data)=>createHmac('sha256',key).update(data).digest('hex');
const sha=data=>createHash('sha256').update(data).digest('hex');
export function inspect(dbPath,key){
 const db=new DatabaseSync(dbPath,{readOnly:true});try{db.exec('BEGIN');
  if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Database integrity failure');
  const state=db.prepare('SELECT data,signature FROM state WHERE id=1').get();
  if(!state||state.signature!==mac(key,'state|'+state.data))throw Error('State integrity failure');
  let seq=0,head='GENESIS';const heads=new Map([[0,head]]);
  for(const row of db.prepare('SELECT * FROM audit ORDER BY seq').iterate()){if(row.seq!==++seq||row.previous!==head||row.signature!==mac(key,'audit|'+seq+'|'+head+'|'+row.data))throw Error('Audit integrity failure');head=row.signature;heads.set(seq,head)}
  for(const row of db.prepare('SELECT id,nonce,data,signature FROM requests').iterate()){const r=JSON.parse(row.data);if(r.id!==row.id||r.nonce!==row.nonce||row.signature!==mac(key,'request|'+row.data))throw Error('Request integrity failure')}
  return {seq,head,stateHash:sha(state.data),heads};
 }finally{db.close()}
}
export function checkpoint(dbPath,dbKey,anchorKey,tenant,file){if(dbKey===anchorKey||anchorKey.length<32)throw Error('Distinct anchor key required');const {seq,head,stateHash}=inspect(dbPath,dbKey);const data=JSON.stringify({tenant,seq,head,stateHash,created:new Date().toISOString()});writeFileSync(file,JSON.stringify({data,signature:mac(anchorKey,data)}),{flag:'wx',mode:0o600});}
export function verifyCheckpoint(dbPath,dbKey,anchorKey,tenant,file){const a=JSON.parse(readFileSync(file,'utf8'));if(a.signature!==mac(anchorKey,a.data))throw Error('Invalid checkpoint signature');const c=JSON.parse(a.data),s=inspect(dbPath,dbKey);if(c.tenant!==tenant||s.seq<c.seq||s.heads.get(c.seq)!==c.head||(s.seq===c.seq&&s.stateHash!==c.stateHash))throw Error('Database rollback or checkpoint mismatch');return {valid:true,checkpointSeq:c.seq,currentSeq:s.seq}}
export function backup(source,destination){if(existsSync(destination)||resolve(source)===resolve(destination))throw Error('Backup destination must be new');const db=new DatabaseSync(source);try{db.prepare('VACUUM INTO ?').run(resolve(destination))}finally{db.close()}}
