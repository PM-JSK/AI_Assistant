import {test,expect} from 'vitest';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {createServer as probePort,type AddressInfo} from 'node:net';
import {fileURLToPath} from 'node:url';
// Independent first acceptance: FLOW105/110 requires a visible error when both terminal writes abort.
test('T012 TC2 完成与失败记录写入都失败时显示保存错误',async()=>{
 const probe=probePort();await new Promise<void>(r=>probe.listen(0,'127.0.0.1',r));const port=(probe.address() as AddressInfo).port;await new Promise<void>(r=>probe.close(()=>r()));
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),cacheDir:'node_modules/.vite-t012-storage-repro',plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true}});
 await server.listen();const browser=await chromium.launch({channel:'chrome',headless:true});const context=await browser.newContext();
 try{
  const page=await context.newPage();await page.goto(server.resolvedUrls!.local[0]+'tests/t012/ui-host.html');
  await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码').fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();
  await page.getByRole('heading',{name:'定时任务',exact:true}).waitFor();await page.getByRole('button',{name:'新建定时任务',exact:true}).first().click();
  await page.locator('[name=schedule-name]').fill('双重持久失败复现');await page.locator('[name=schedule-prompt]').fill('预订明天的会议室');await page.getByRole('button',{name:'保存任务',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.evaluate(()=>{
   const w=window as any;w.__failedCommits=0;const original=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(value:any,...args:any[]){
    if(this.name==='state'&&Object.values(value?.runs??{}).some((r:any)=>r.origin==='schedule'&&r.status!=='processing')){w.__failedCommits++;throw new DOMException('持续配额不足','QuotaExceededError')}
    return Reflect.apply(original,this,[value,...args]);
   };
  });
  await page.locator('tbody tr').filter({hasText:'双重持久失败复现'}).getByRole('button',{name:'模拟运行',exact:true}).click();
  await page.waitForFunction(()=>(window as any).__failedCommits>=2);
  const reads=await page.evaluate(()=>(window as any).__t012.calls.filter((c:any)=>c.method==='listScheduleRuns').length);
  await page.waitForFunction(reads=>(window as any).__t012.calls.filter((c:any)=>c.method==='listScheduleRuns').length>reads,reads);
  const actual=await page.getByRole('dialog').innerText();
  expect(actual,'完成事务和失败记录事务均abort后，必须提示保存失败并提供恢复指引').toMatch(/存储空间|保存失败/);

 }finally{await context.close();await browser.close();await server.close()}
},60000);
