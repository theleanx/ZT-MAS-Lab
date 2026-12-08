import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const folder=mkdtempSync(join(tmpdir(),'zt-browser-')),op='o'.repeat(40),ap='a'.repeat(40);
const p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,ZT_OPERATOR_KEY:op,ZT_APPROVER_KEY:ap,ZT_SIGNING_KEY:'s'.repeat(40),ZT_DB:join(folder,'browser.sqlite'),ZT_PORT:'0',ZT_HOST:'127.0.0.1',ZT_LLM_URL:'',ZT_ERP_BASE:''},stdio:['ignore','pipe','inherit']});
let browser;
try{
 const port=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Startup timeout')),10000);p.stdout.on('data',x=>{const m=x.toString().match(/port:\s*(\d+)/);if(m){clearTimeout(timeout);resolve(m[1])}});p.once('exit',reject)});
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+port);
 const wait=async(id,needle)=>page.waitForFunction(([id,needle])=>document.getElementById(id).textContent.includes(needle),[id,needle]);
 const connect=async(key,role)=>{await page.locator('#key').fill(key);await page.locator('#connect').click();await wait('connection','Connected as '+role);await wait('message','Request completed.')};
 const click=async(id)=>{await page.locator('#'+id).click();await wait('message','Request completed.')};
 await connect(op,'operator');
 await page.locator('#operation').selectOption('transfer');await page.locator('#value').fill('20');await click('propose');await wait('result','ALLOW');
 await page.getByRole('button',{name:'Commit',exact:true}).click();await wait('requests','COMMITTED');await wait('message','Request completed.');
 await page.locator('#operation').selectOption('release');await click('propose');await wait('result','HOLD');
 await connect(ap,'approver');await page.getByRole('button',{name:'Approve',exact:true}).click();await wait('result','"approved": true');await wait('message','Request completed.');
 await connect(op,'operator');await page.getByRole('button',{name:'Commit',exact:true}).click();await wait('result','"executed": true');await wait('message','Request completed.');
 await click('benchmark');await wait('bench-results','ztmas');await click('catalog');await wait('catalog-result','500');await click('audit');await wait('audit-results','"valid": true');
 await page.screenshot({path:'browser-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'browser-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('BROWSER_E2E passed: login, propose, commit, hold, approval, benchmark, catalog, audit, responsive screenshots; no page errors');
}finally{await browser?.close();if(p.exitCode===null){p.kill('SIGTERM');await once(p,'exit')}rmSync(folder,{recursive:true,force:true})}
