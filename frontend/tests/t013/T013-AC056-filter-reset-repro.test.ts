import {beforeAll,afterAll,test,expect} from 'vitest';
import {chromium,type Browser}from'playwright';
import {createServer,type ViteDevServer}from'vite';
import react from'@vitejs/plugin-react';
import{createServer as net,type AddressInfo}from'node:net';
import{fileURLToPath}from'node:url';
let server:ViteDevServer,browser:Browser,origin:string;
beforeAll(async()=>{const p=net();await new Promise<void>(r=>p.listen(0,'127.0.0.1',r));const port=(p.address() as AddressInfo).port;await new Promise<void>(r=>p.close(()=>r()));server=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true}});await server.listen();origin=server.resolvedUrls!.local[0];browser=await chromium.launch({channel:'chrome',headless:true})},60000);
afterAll(async()=>{await browser?.close();await server?.close()});
for(const variant of ['project','reset-status','reset-priority'])test(`T013 AC056 ${variant} 合法筛选与清除不能显示错误`,async()=>{
 const context=await browser.newContext();try{const page=await context.newPage();await page.goto(origin+'tests/t013/ui-host.html');await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码').fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();await page.getByRole('heading',{name:'工单',exact:true}).waitFor();await page.locator('.v2-tk-empty').waitFor();
 if(variant==='project')await page.getByLabel('工单项目',{exact:true}).selectOption('project-0');
 if(variant==='reset-status'){await page.getByLabel('工单状态',{exact:true}).selectOption('closed');await page.getByLabel('工单状态',{exact:true}).selectOption('')}
 if(variant==='reset-priority'){await page.getByText('更多筛选',{exact:true}).click();await page.getByLabel('优先级',{exact:true}).selectOption('normal');await page.getByLabel('优先级',{exact:true}).selectOption('')}
 await page.waitForFunction(()=>!document.querySelector('.v2-tickets [role=status]')&&(window as any).__t013.calls.filter((c:any)=>c.method==='listTickets').length>=2);
 const actual=await page.locator('.v2-tickets [role=alert]').allTextContents();expect(actual,`合法${variant}应显示空列表/匹配结果，不应报错；实际：${actual.join('\n')}`).toEqual([]);
 }finally{await context.close()}
},60000);
