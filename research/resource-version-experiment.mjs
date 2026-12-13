import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
// Separate transfer-only experimental executor. Every permit reads/writes both stock rows.
// This tests deterministic contention schedules, not the v0.2 HTTP server or throughput.
const hash = x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function run(workload,mode,maxRetries){
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE stocks(id TEXT PRIMARY KEY, qty INTEGER NOT NULL, version INTEGER NOT NULL);CREATE TABLE global(id INTEGER PRIMARY KEY, version INTEGER NOT NULL);INSERT INTO global VALUES(1,0);CREATE TABLE done(id INTEGER PRIMARY KEY)');
 const ins=db.prepare('INSERT INTO stocks VALUES(?,?,0)');const requests=[];
 for(let i=0;i<64;i++){const src=workload==='shared'?'s0':workload==='groups'?'s'+Math.floor(i/8):'s'+i,dst='d'+i;if(!db.prepare('SELECT 1 FROM stocks WHERE id=?').get(src))ins.run(src,1000);ins.run(dst,0);requests.push({id:i,src,dst,qty:1});}
 const get=id=>db.prepare('SELECT id,qty,version FROM stocks WHERE id=?').get(id);
 const global=()=>db.prepare('SELECT version FROM global WHERE id=1').get().version;
 const rows=()=>db.prepare('SELECT id,qty,version FROM stocks ORDER BY id').all();
 const permit=a=>{const source=get(a.src),dest=get(a.dst),snapshot=[source,dest];if(source.qty-a.qty<200)return null;return {a,global:global(),snapshot,hash:hash(snapshot)};};
 const commit=p=>{db.exec('BEGIN IMMEDIATE');try{const a=p.a,source=get(a.src),dest=get(a.dst);if(db.prepare('SELECT 1 FROM done WHERE id=?').get(a.id)){db.exec('ROLLBACK');return 'replay';}const stale=mode==='global'?p.global!==global():hash([source,dest])!==p.hash;if(stale){db.exec('ROLLBACK');return 'stale';}if(source.qty-a.qty<200){db.exec('ROLLBACK');return 'deny';}const u=db.prepare('UPDATE stocks SET qty=?,version=version+1 WHERE id=? AND version=?');assert.equal(u.run(source.qty-a.qty,a.src,source.version).changes,1);assert.equal(u.run(dest.qty+a.qty,a.dst,dest.version).changes,1);db.prepare('INSERT INTO done VALUES(?)').run(a.id);db.exec('UPDATE global SET version=version+1 WHERE id=1;COMMIT');return 'commit';}catch(e){db.exec('ROLLBACK');throw e;}};
 const initial=rows().reduce((n,r)=>n+r.qty,0);let pending=requests,attempts=0,first=0,committed=0,stale=0;const rounds=[];
 for(let round=0;round<=maxRetries&&pending.length;round++){const permits=pending.map(permit),next=[];let successes=0;for(const p of permits){assert(p);attempts++;const status=commit(p);if(status==='commit'){successes++;committed++;assert.equal(commit(p),'replay');}else{assert.equal(status,'stale');stale++;next.push(p.a);}}if(round===0)first=successes;rounds.push({round,attempts:pending.length,committed:successes,stale:next.length});pending=next;}
 assert.equal(rows().reduce((n,r)=>n+r.qty,0),initial);assert(rows().filter(r=>r.id.startsWith('s')).every(r=>r.qty>=200));assert.equal(db.prepare('SELECT COUNT(*) n FROM done').get().n,committed);db.close();return {workload,mode,maxRetries,first,committed,attempts,stale,unfinished:pending.length,rounds};
}
const report={scope:'Separate transfer-only SQLite executor; deterministic batch snapshots and serialized commit order; no network throughput claim',results:[]};
for(const w of ['shared','groups','disjoint'])for(const m of ['global','resource'])for(const r of [0,3])report.results.push(run(w,m,r));
assert.deepEqual(report.results.filter(x=>x.maxRetries===0).map(x=>x.first),[1,1,1,8,1,64]);
writeFileSync('resource-version-results.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
