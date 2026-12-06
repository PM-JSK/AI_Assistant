import {test,expect} from 'vitest';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {createServer as probePort,type AddressInfo} from 'node:net';
import {fileURLToPath} from 'node:url';
// Independent first acceptance: UI06 requires return focus after async buttons re-enable.
test('T012 UI06 模拟运行完成后Escape必须回触发按钮',async()=>{
 const probe=probePort();await new Promise<void>(r=>probe.listen(0,'127.0.0.1',r));const port=(probe.address() as AddressInfo).port;await new Promise<void>(r=>probe.close(()=>r()));
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),cacheDir:'node_modules/.vite-t012-focus-repro',plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true}});
 await server.listen();const browser=await chromium.launch({channel:'chrome',headless:true});const context=await browser.newContext();
 try{
  const page=await context.newPage();await page.goto(server.resolvedUrls!.local[0]+'tests/t012/ui-host.html');
  await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码').fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();
  await page.getByRole('heading',{name:'定时任务',exact:true}).waitFor();await page.getByRole('button',{name:'新建定时任务',exact:true}).first().click();
  await page.locator('[name=schedule-name]').fill('键盘还焦复现');await page.locator('[name=schedule-prompt]').fill('考勤制度怎么规定？');await page.getByRole('button',{name:'保存任务',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  const trigger=page.locator('tbody tr').filter({hasText:'键盘还焦复现'}).getByRole('button',{name:'模拟运行',exact:true});await trigger.click();
  await page.getByRole('dialog').getByText('模拟成功',{exact:true}).waitFor();await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
  const actual=await page.evaluate(()=>({tag:document.activeElement?.tagName,text:document.activeElement?.tagName==='BODY'?'BODY':document.activeElement?.textContent}));
  expect(await trigger.evaluate(el=>el===document.activeElement),`UI06 expected 模拟运行 button; actual ${JSON.stringify(actual)}`).toBe(true);
 }finally{await context.close();await browser.close();await server.close()}
},60000);
