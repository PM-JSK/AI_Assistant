import {beforeAll,afterAll,test,expect} from 'vitest';
import {chromium,type Browser} from 'playwright';
import {createServer,type ViteDevServer} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {createServer as probePort,type AddressInfo} from 'node:net';
import {mkdir,writeFile} from 'node:fs/promises';
let server:ViteDevServer,browser:Browser,origin:string;
beforeAll(async()=>{const probe=probePort();await new Promise<void>((resolve,reject)=>{probe.on('error',reject);probe.listen(0,'127.0.0.1',resolve)});const port=(probe.address() as AddressInfo).port;await new Promise<void>((resolve,reject)=>probe.close(e=>e?reject(e):resolve()));server=await createServer({configFile:false,root:fileURLToPath(new URL('../../',import.meta.url)),plugins:[react()],server:{host:'127.0.0.1',port,strictPort:true}});await server.listen();origin=server.resolvedUrls!.local[0];browser=await chromium.launch({channel:'chrome',headless:true})},60000);
afterAll(async()=>{await browser?.close();await server?.close()});
async function isolated(viewport={width:1440,height:900}) {
 const context=await browser.newContext({viewport}),forbidden:string[]=[],errors:string[]=[],requests:string[]=[];
 await context.route('**/*',async r=>{const u=new URL(r.request().url());requests.push(u.origin+u.pathname);if(u.origin!==new URL(origin).origin||/^\/(api|ws)(\/|$)/.test(u.pathname)){forbidden.push(u.href);return r.abort()}if(u.pathname==='/__t014_blank')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>T014</title>'});return r.continue()});
 context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
 return {context,forbidden,errors,requests};
}
for(const [which,title]of [['01','完整链与刷新'],['02','真实双标签冲突恢复'],['03','跨模块配额原子性'],['04','处理中刷新中断'],['05','草稿附件跨模块'],['06','隔离清库初始状态']])test(`T014-${which} ${title}`,async()=>{
 const {context,forbidden,errors}=await isolated();try{
  const page=await context.newPage();await page.goto(origin+'__t014_blank');const databaseName='t014-'+crypto.randomUUID();
  const execute=async(phase:string,payload?:any,target=page)=>{const r=await target.evaluate(async e=>{const load=new Function('p','return import(p)');return(await load('/tests/t014/integration-cases.ts')).runIntegrationCase(e.which,e)}, {which,databaseName,phase,payload});expect(r.ok,JSON.stringify(r)).toBe(true);return r};
  if(which==='02'){const seed=await execute('seed');const second=await context.newPage();await second.goto(origin+'__t014_blank');await execute('first-tab',seed.payload);await execute('second-tab',seed.payload,second)}
  else if(['01','04','05'].includes(which)){const first=await execute('before-reload');await page.reload();await execute('after-reload',first.payload)}
  else if(which==='06'){await execute('run');await page.evaluate(async databaseName=>{const load=new Function('p','return import(p)');const {openV2Repository}=await load('/src/mocks/v2/repository.ts');const r=await openV2Repository({databaseName});await r.transact((s:any)=>{s.tasks['cleanup-sentinel']={id:'cleanup-sentinel'}});await r.close();await new Promise<void>((resolve,reject)=>{const d=indexedDB.deleteDatabase(databaseName);d.onsuccess=()=>resolve();d.onerror=()=>reject(d.error);d.onblocked=()=>reject(new Error('isolated cleanup blocked'))})},databaseName);await page.reload();await execute('run')}
  else await execute('run');
  expect(forbidden).toEqual([]);expect(errors).toEqual([]);
 }finally{await context.close()}
},60000);
for(const [width,height]of [[1440,900],[1024,768],[390,844]])test(`T014-UI ${width}x${height} 五模块直达刷新与边界`,async()=>{
 const {context,forbidden,errors,requests}=await isolated({width,height});try{
  const page=await context.newPage();await page.goto(origin+'v2#task');await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码').fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();await page.locator('.v2-experts button').first().waitFor();
  expect(await page.locator('.v2-experts button').count()).toBe(3);expect(await page.locator('.v2-experts [aria-pressed=true]').innerText()).toContain('知识与办公助手');expect(await page.locator('body').innerText()).not.toMatch(/模拟演示 · 仅本机保存|演示管理员/);
  const dir=fileURLToPath(new URL(`../../../.sdd/test-reports/t014/${width}/`,import.meta.url));await mkdir(dir,{recursive:true});
  for(const [hash,title]of [['task','新任务'],['skills','技能'],['scheduled','定时任务'],['knowledge','知识库'],['tickets','工单']]){
   await page.goto(origin+'v2#'+hash);for(const phase of ['direct','refresh']){if(phase==='refresh')await page.reload();await page.waitForFunction(title=>document.querySelector('.v2-breadcrumb')?.textContent?.includes(title),title);await page.locator(hash==='task'?'.v2-experts':`h1`).first().waitFor();expect(new URL(page.url()).hash).toBe('#'+hash);if(width===390){await page.getByRole('button',{name:'展开导航'}).click();await page.locator('aside.expanded .v2-nav.selected').waitFor({state:'visible'})}expect(await page.locator('.v2-nav.selected').innerText()).toContain(title);expect(await page.locator('.v2-nav').allTextContents()).toEqual(['新任务','技能','定时任务','知识库','工单']);expect(await page.locator('body').innerText()).not.toMatch(/专家管理|编辑专家|绑定专家|预留页面/);if(width===390)await page.getByRole('button',{name:'关闭导航'}).click({position:{x:width-16,y:height-16}});
    const dimensions=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width+1);
   }
   await page.screenshot({path:dir+hash+'.png',fullPage:true});
  }
  await page.goto(origin+'v2#scheduled');await page.getByRole('button',{name:'新建定时任务',exact:true}).first().click();const expert=page.getByRole('combobox',{name:/^专家/});await expert.waitFor({state:'visible'});expect(await expert.evaluate(el=>Array.from((el as HTMLSelectElement).labels??[]).map(l=>l.textContent).join(' '))).toMatch(/^专家/);await page.waitForFunction(()=>document.querySelectorAll('select[name="schedule-expert"] option[value]:not([value=""])').length===3);expect(await expert.locator('option:not([value=""])').allTextContents()).toEqual(['知识与办公助手','设备分析专家','运营分析专家']);await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'新建定时任务',exact:true}).first().click();await page.getByLabel('任务名称',{exact:true}).fill('跨页保存配置');await page.getByRole('combobox',{name:/^专家/}).selectOption('expert-0');await page.getByLabel('提示词',{exact:true}).fill('考勤制度怎么规定？');await page.getByRole('combobox',{name:/^调度方式/}).selectOption('weekly');await page.getByRole('button',{name:'保存任务',exact:true}).click();await page.getByText('跨页保存配置',{exact:true}).waitFor();
  await page.getByRole('button',{name:'编辑',exact:true}).click();await page.getByLabel('任务名称',{exact:true}).fill('取消不应保存');await page.getByRole('button',{name:'取消',exact:true}).click();await page.getByRole('button',{name:'放弃修改',exact:true}).click();await page.goto(origin+'v2#tickets');await page.waitForFunction(()=>document.querySelector('.v2-breadcrumb')?.textContent?.includes('工单'));await page.goto(origin+'v2#scheduled');await page.waitForFunction(()=>document.querySelector('.v2-breadcrumb')?.textContent?.includes('定时任务'));await page.reload();await page.getByText('跨页保存配置',{exact:true}).waitFor();expect(await page.getByText('取消不应保存',{exact:true}).count()).toBe(0);
  await page.goto(origin+'v2#task');const input=page.locator('textarea');await input.fill('保留这段中文草稿');await input.dispatchEvent('compositionstart');await input.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true});expect(await input.inputValue()).toBe('保留这段中文草稿');await input.dispatchEvent('compositionend');await input.press('Enter');expect((await input.inputValue()).trim()).toBe('保留这段中文草稿');expect(await page.locator('.v2-history button').count()).toBe(0);expect(await page.locator('.v2-experts button').count()).toBe(3);const beforeNewline=await input.inputValue();await input.press('Shift+Enter');expect(await input.inputValue()).toBe(beforeNewline+'\n');
  // Closed drawers/sidebars must not admit focus; opener-Escape is tracked separately.
  if(width===390){await page.getByRole('button',{name:'展开导航'}).click();await page.getByRole('button',{name:'关闭导航'}).click({position:{x:width-16,y:height-16}})}else await page.getByRole('button',{name:'收起侧栏'}).click();
  for(let i=0;i<12;i++){await page.keyboard.press('Tab');expect(await page.evaluate(()=>!!document.activeElement?.closest('aside'))).toBe(false)}
  expect(forbidden).toEqual([]);expect(errors).toEqual([]);await writeFile(dir+'network.json',JSON.stringify({requests,forbidden,errors},null,2));
 }finally{await context.close()}
},60000);
