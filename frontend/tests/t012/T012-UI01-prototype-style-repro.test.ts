import {test,expect} from 'vitest';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {createServer as probePort,type AddressInfo} from 'node:net';
import {fileURLToPath} from 'node:url';
// Independent first acceptance: UI01 requires the confirmed prototype status radius and overview surfaces.
test('T012 UI01 定时页概览背景与状态圆角保持原型',async()=>{
 const probe=probePort();await new Promise<void>(r=>probe.listen(0,'127.0.0.1',r));const port=(probe.address() as AddressInfo).port;await new Promise<void>(r=>probe.close(()=>r()));
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),cacheDir:'node_modules/.vite-t012-visual-repro',plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true}});
 await server.listen();const browser=await chromium.launch({channel:'chrome',headless:true});const context=await browser.newContext();
 try{
  const page=await context.newPage();await page.goto(server.resolvedUrls!.local[0]+'tests/t012/ui-host.html');
  await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码').fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();
  await page.getByRole('heading',{name:'定时任务',exact:true}).waitFor();await page.getByRole('button',{name:'新建定时任务',exact:true}).first().click();
  await page.locator('[name=schedule-name]').fill('原型样式复现');await page.locator('[name=schedule-prompt]').fill('考勤制度怎么规定？');await page.getByRole('button',{name:'保存任务',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  const actual=await page.evaluate(()=>({badgeRadius:getComputedStyle(document.querySelector('.v2-sch-badge')!).borderRadius,stats:[...document.querySelectorAll('.v2-sch-stats>div')].map(e=>getComputedStyle(e).backgroundImage)}));
  expect(actual,'已确认prototypes/v2/style.css .badge与.stat，不存在定时页覆盖授权').toEqual({badgeRadius:'6px',stats:['linear-gradient(125deg, rgb(240, 245, 255), rgb(255, 255, 255))','linear-gradient(125deg, rgb(244, 241, 253), rgb(255, 255, 255))','linear-gradient(125deg, rgb(238, 248, 247), rgb(255, 255, 255))']});

 }finally{await context.close();await browser.close();await server.close()}
},60000);
