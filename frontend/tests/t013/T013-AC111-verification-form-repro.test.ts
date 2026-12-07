import {beforeAll,afterAll,test,expect} from 'vitest';
import {chromium,type Browser}from'playwright';
import {createServer,type ViteDevServer}from'vite';
import react from'@vitejs/plugin-react';
import{createServer as net,type AddressInfo}from'node:net';
import{fileURLToPath}from'node:url';
let server:ViteDevServer,browser:Browser,origin:string;
beforeAll(async()=>{const p=net();await new Promise<void>(r=>p.listen(0,'127.0.0.1',r));const port=(p.address() as AddressInfo).port;await new Promise<void>(r=>p.close(()=>r()));server=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true}});await server.listen();origin=server.resolvedUrls!.local[0];browser=await chromium.launch({channel:'chrome',headless:true})},60000);
afterAll(async()=>{await browser?.close();await server?.close()});
test('T013 AC111/130 核实表单支持修正临时名称编号或关联目录设备',async()=>{
 const context=await browser.newContext();try{const page=await context.newPage();await page.goto(origin+'tests/t013/ui-host.html');await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码').fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();await page.getByRole('heading',{name:'工单',exact:true}).waitFor();
 const tid=await page.evaluate(async()=>{const r=await (window as any).__t013.services.createTicket({requestId:crypto.randomUUID(),input:{title:'核实前修正名称',projectId:'project-0',device:{kind:'temporary',name:'临时摄像头',number:'TEMP-9'},issue:'离线',priority:'normal',files:[]}});if(!r.success)throw Error(r.error.message);return r.data.id});await page.reload();await page.locator('#v2-ticket-'+tid).click();await page.getByRole('button',{name:'核实设备',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('heading',{name:'核实设备',exact:true}).waitFor();
 const actual=await dialog.innerText();expect(await dialog.locator('input:not([type=hidden]),select,textarea').count(),`tech-spec T013要求核实表单支持修正临时名称/编号或关联本项目目录设备；当前全文：${actual}`).toBeGreaterThan(0);
 }finally{await context.close()}
},60000);
