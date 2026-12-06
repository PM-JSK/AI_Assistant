// Stable reproduction for UI-05 + the confirmed "no 模拟 in UI" copy constraint.
// Uses the formal page/service/IndexedDB and declared one-shot fault injection.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer as netServer} from 'node:net';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../',import.meta.url));
const output=fileURLToPath(new URL('../../../.sdd/test-reports/t010/copy-repro/',import.meta.url));
await mkdir(output,{recursive:true});
const probe=netServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const server=await createServer({configFile:false,root,plugins:[react()],mode:'test',server:{host:'127.0.0.1',port,strictPort:true}});
await server.listen();const origin=server.resolvedUrls.local[0];
const browser=await chromium.launch({channel:'chrome',headless:true}),results=[];
try{
 for(const method of ['updateOfficeAction','confirmOfficeAction','cancelOfficeAction']){
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  try{
   const page=await context.newPage();page.setDefaultTimeout(8000);
   const external=[];await context.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==new URL(origin).origin||u.pathname.startsWith('/api')){external.push(u.href);await route.abort()}else await route.continue()});
   await page.goto(origin+'tests/t010/ui-host.html');await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码',{exact:true}).fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();
   const send=async text=>{await page.getByRole('textbox',{name:'任务内容',exact:true}).fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();await page.locator('.v2-answer').last().locator('.v2-answer-text').waitFor()};
   await send('帮我申请一台显示器');const card=page.getByRole('region',{name:'物料申请',exact:true});await card.waitFor();
   if(method==='confirmOfficeAction'){await send('办公');await card.getByRole('button',{name:'确认办理',exact:true}).waitFor()}
   if(method==='updateOfficeAction')await card.getByLabel(/申请用途/).fill('办公');
   if(method==='cancelOfficeAction')await card.getByRole('button',{name:'取消办理',exact:true}).click();
   await page.evaluate(method=>window.__t010.arm(method,'OperationError'),method);
   const scope=method==='cancelOfficeAction'?page.getByRole('dialog',{name:'取消本次办理？',exact:true}):card;
   await scope.getByRole('button',{name:method==='updateOfficeAction'?'保存信息':method==='confirmOfficeAction'?'确认办理':'确认取消办理',exact:true}).click();await scope.locator('[role="alert"]').waitFor();
   const actual=await scope.locator('[role="alert"]').innerText();
   const calls=await page.evaluate(()=>window.__t010.calls);
   results.push({method,actual,fullOutput:await scope.innerText(),call:calls.at(-1),external,passed:!actual.includes('模拟')});
   await page.screenshot({path:output+method+'.png',fullPage:true});assert.deepEqual(external,[]);
  }finally{await context.close()}
 }
}finally{await browser.close();await server.close();await writeFile(output+'results.json',JSON.stringify(results,null,2))}
console.log(JSON.stringify(results.map(({method,actual,passed})=>({method,actual,passed})),null,2));
assert(results.length===3&&results.every(r=>r.passed),'办公失败提示必须使用可理解的业务错误中文，不能泄漏“模拟保存失败”；保留示例数据范围提示。');
