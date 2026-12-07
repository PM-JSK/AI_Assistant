import {test,expect} from 'vitest';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {createServer as probePort,type AddressInfo} from 'node:net';
import {fileURLToPath} from 'node:url';
// T014 UI-K: after explicitly returning to latest, a new answer must keep the mobile conversation at bottom.
test('T014 UI-K 手机点击最新后下一次回答仍应跟随底部',async()=>{
 const probe=probePort();await new Promise<void>(r=>probe.listen(0,'127.0.0.1',r));const port=(probe.address() as AddressInfo).port;await new Promise<void>(r=>probe.close(()=>r()));
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true}});await server.listen();const browser=await chromium.launch({channel:'chrome',headless:true}),context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
 try{const p=await context.newPage();await p.goto(server.resolvedUrls!.local[0]+'tests/t012/ui-host.html');await p.getByLabel('用户名').fill('admin');await p.getByLabel('密码').fill('admin');await p.getByRole('button',{name:'登录',exact:true}).click();await p.locator('.v2-breadcrumb').waitFor();await p.getByRole('button',{name:'展开导航'}).click();await p.getByRole('button',{name:'新任务',exact:true}).click();await p.getByLabel('任务内容',{exact:true}).waitFor();
 const send=async(n:number)=>{await p.getByLabel('任务内容',{exact:true}).fill('考勤制度怎么规定？');await p.getByRole('button',{name:'发送',exact:true}).click();await p.waitForFunction(n=>document.querySelectorAll('.v2-answer-text').length===n,n)};
 for(let i=1;i<=6;i++)await send(i);const conversation=p.locator('.v2-conversation');await conversation.evaluate(el=>{el.scrollTop=0;el.dispatchEvent(new Event('scroll',{bubbles:true}))});await send(7);await p.getByRole('button',{name:'查看最新回复',exact:true}).click();await expect.poll(()=>conversation.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop),{timeout:5000}).toBeLessThan(40);await send(8);
 await expect.poll(()=>conversation.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop),{timeout:10000}).toBeLessThan(40);
 }finally{await context.close();await browser.close();await server.close()}
},60000);
