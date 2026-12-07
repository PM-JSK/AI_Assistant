import {test,expect} from 'vitest';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {createServer as probePort,type AddressInfo} from 'node:net';
import {fileURLToPath} from 'node:url';
// T014 UI-K: a completed ticket remains in an open modal; keyboard focus must stay inside.
test('T014 UI-K 工单关闭终态ShiftTab不得越出打开的模态',async()=>{
 const probe=probePort();await new Promise<void>(r=>probe.listen(0,'127.0.0.1',r));const port=(probe.address() as AddressInfo).port;await new Promise<void>(r=>probe.close(()=>r()));
 const server=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true}});await server.listen();const browser=await chromium.launch({channel:'chrome',headless:true}),context=await browser.newContext();
 try{const p=await context.newPage();await p.goto(server.resolvedUrls!.local[0]+'tests/t013/ui-host.html');await p.getByLabel('用户名').fill('admin');await p.getByLabel('密码').fill('admin');await p.getByRole('button',{name:'登录',exact:true}).click();await p.getByRole('heading',{name:'工单',exact:true}).waitFor();
 await p.evaluate(async()=>{const s=(window as any).__t013.services;const ok=async(m:string,v:any)=>{const r=await s[m]({requestId:crypto.randomUUID(),...v});if(!r.success)throw Error(JSON.stringify(r));return r.data};let t=await ok('createTicket',{input:{title:'终态焦点复现',projectId:'project-0',device:{kind:'catalog',catalogId:'device-0-0'},issue:'09:10起无画面',priority:'normal',files:[]}});t=await ok('assignTicket',{ticketId:t.id,expectedRevision:t.revision,ownerId:'person-0-0'});await ok('startTicket',{ticketId:t.id,expectedRevision:t.revision})});
 await p.reload();await p.getByRole('button',{name:'查看详情',exact:true}).click();await p.getByLabel('设备恢复状态',{exact:true}).selectOption('stable');await p.getByLabel('处理措施与结果',{exact:true}).fill('持续观察无掉线');await p.getByRole('button',{name:'检查并关闭',exact:true}).click();await p.getByRole('dialog').getByText('已关闭',{exact:true}).waitFor();await p.waitForFunction(()=>!document.querySelector('.v2-tk-controls')?.hasAttribute('disabled'));
 const trace=[];for(let i=0;i<4;i++){const key=i===0?'Shift+Tab':'Tab';await p.keyboard.press(key);const f=await p.evaluate(()=>({tag:document.activeElement?.tagName,text:document.activeElement?.textContent?.slice(0,100),inDialog:!!document.activeElement?.closest('dialog[open]')}));trace.push({key,...f});expect(f.inDialog,JSON.stringify(trace)).toBe(true)}
 }finally{await context.close();await browser.close();await server.close()}
},60000);
