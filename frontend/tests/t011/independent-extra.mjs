import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {mkdir,mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {createServer as netServer} from 'node:net';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../',import.meta.url)),project=fileURLToPath(new URL('../../../',import.meta.url)),output=join(project,'.sdd/test-reports/t011/independent-20261206-first');
const temp=await mkdtemp(join(tmpdir(),'t011-extra-'));await promisify(execFile)('python3',[fileURLToPath(new URL('./zip-fixtures.py',import.meta.url)),'generate',temp]);
const probe=netServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));const server=await createServer({configFile:false,root,plugins:[react()],mode:'test',server:{host:'127.0.0.1',port,strictPort:true,fs:{allow:[project]}}});await server.listen();const origin=server.resolvedUrls.local[0],browser=await chromium.launch({channel:'chrome',headless:true}),report=[];
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
const poll=async(fn,msg)=>{const end=Date.now()+12000;while(Date.now()<end){if(await fn())return}throw Error(msg)};
const shot=(page,name)=>page.screenshot({path:join(output,name+'.png'),fullPage:true});
async function navigate(page,width,name){if(width<600)await click(page,'展开导航');if(name==='新任务')await click(page,name);else await page.getByRole('link',{name,exact:true}).click()}
async function send(page,text){await page.getByRole('textbox',{name:'任务内容',exact:true}).fill(text);await click(page,'发送');await poll(async()=>!(await page.getByRole('button',{name:'发送',exact:true}).isEnabled())&&await page.locator('.v2-answer').count()>0,'send response');}
try{
 for(const [width,height]of [[1440,900],[1024,768],[390,844]]){if(process.env.T011_EXTRA_WIDTHS&&!process.env.T011_EXTRA_WIDTHS.split(',').includes(String(width)))continue;
  const context=await browser.newContext({viewport:{width,height},acceptDownloads:true});const page=await context.newPage(),row={width,checks:[],errors:[]};report.push(row);page.setDefaultTimeout(10000);
  await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==new URL(origin).origin||/^\/(api|ws)(\/|$)/.test(u.pathname)){row.errors.push(u.href);return route.abort()}return route.continue()});page.on('pageerror',e=>row.errors.push(e.message));
  try{
   await page.goto(origin+'v2');await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码',{exact:true}).fill('admin');await click(page,'登录');await page.getByRole('textbox',{name:'任务内容',exact:true}).waitFor();
   await send(page,'帮我申请一台显示器');const office=page.getByRole('region',{name:'物料申请',exact:true});await office.waitFor();await send(page,'办公');await office.getByRole('button',{name:'确认办理',exact:true}).click();await office.locator('.v2-office-result').waitFor();const receipt=await office.locator('.v2-office-receipt').innerText();
   await navigate(page,width,'技能');await poll(async()=>await page.locator('.v2-sk-card').count()===9,'nine skills');await page.reload();await poll(async()=>await page.locator('.v2-sk-card').count()===9,'refresh skills');await navigate(page,width,'新任务');
   if(width<600)await click(page,'展开导航');await page.locator('.v2-history button').first().click();await office.locator('.v2-office-result').waitFor();assert.equal(await office.locator('.v2-office-receipt').innerText(),receipt);await shot(page,'old-office-history-'+width);row.checks.push('F006办公办理→技能导航刷新→原历史编号保留');
   await navigate(page,width,'知识库');await poll(async()=>await page.locator('.v2-kb-card').count()===8,'eight libraries');await page.locator('.v2-kb-card').filter({hasText:'公司制度库'}).click();
   const original=Buffer.from('# 验收记录\n考勤需要登记。\n');await page.getByLabel('上传知识资料').setInputFiles({name:'独立回归.md',mimeType:'text/markdown',buffer:original});const tr=page.locator('tr').filter({hasText:'独立回归.md'});await tr.getByRole('button',{name:'查看与配置',exact:true}).click();const doc=page.getByRole('dialog',{name:'文档检查与分块预览',exact:true});await doc.waitFor();await page.locator('[name="document-tags"]').fill('独立回归');await page.keyboard.press('Escape');await click(page,'继续编辑');assert.equal(await page.locator('[name="document-tags"]').inputValue(),'独立回归');await click(page,'保存待检查');await click(page,'更新预览');await page.getByRole('button',{name:'确认并启用',exact:true}).waitFor();await click(page,'确认并启用');await page.getByText('检查完成，整套版本已启用',{exact:true}).waitFor();
   const download=page.waitForEvent('download');await click(page,'下载原文件');const f=await download,path=join(output,'old-knowledge-'+width+'.md');await f.saveAs(path);assert.deepEqual(await readFile(path),original);await shot(page,'old-knowledge-'+width);await page.keyboard.press('Escape');await doc.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'查看与配置');row.checks.push('F007八库、上传MD、dirty继续编辑、保存预览启用、原字节下载、Escape还焦');
   await navigate(page,width,'技能');await click(page,'导入技能包');await page.getByLabel('选择技能 ZIP 文件').setInputFiles(join(temp,'compressed-1.zip'));await page.getByRole('alert').waitFor();assert((await page.getByRole('alert').innerText()).includes('10 MiB'));assert(await page.getByRole('button',{name:'确认导入为草稿'}).isDisabled());await shot(page,'upload-over-limit-'+width);await page.getByLabel('选择技能 ZIP 文件').setInputFiles(join(temp,'duplicate.zip'));await page.getByRole('alert').filter({hasText:/重复|冲突/}).waitFor();await click(page,'取消');assert.equal(await page.locator('.v2-sk-card').count(),9);row.checks.push('ZIP超10MiB/原始重复路径UI拒绝且不新增');
   await page.emulateMedia({reducedMotion:'reduce'});await click(page,'新建技能');const edit=page.getByRole('dialog',{name:'新建技能',exact:true});const upload=page.getByLabel('添加附属文件',{exact:true});await upload.focus();row.uploadFocus=await upload.evaluate(el=>({focused:document.activeElement===el,shadow:getComputedStyle(el.closest('label')).boxShadow}));assert(row.uploadFocus.focused&&row.uploadFocus.shadow!=='none');await shot(page,'upload-focus-'+width);await page.keyboard.press('Escape');await edit.waitFor({state:'hidden'});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(row.errors,[]);row.result='PASS';
  }catch(e){row.result='FAIL';row.error=e.stack;await shot(page,'extras-'+width+'-FAIL')}
  finally{await context.close();await writeFile(join(output,'extra-results-'+(process.env.T011_EXTRA_WIDTHS??'all')+'.json'),JSON.stringify(report,null,2))}
  const prototypeContext=await browser.newContext({viewport:{width,height}});const prototype=await prototypeContext.newPage();await prototypeContext.route('**/*',route=>new URL(route.request().url()).origin!==new URL(origin).origin?route.abort():route.continue());await prototype.goto(origin+'@fs'+join(project,'docs/prototypes/v2.html')+'#skills');await prototype.getByRole('button',{name:'进入工作台',exact:true}).click();await prototype.goto(origin+'@fs'+join(project,'docs/prototypes/v2.html')+'#skills');await prototype.locator('.skillcard').first().waitFor();await shot(prototype,'prototype-skills-'+width);await prototypeContext.close();
 }
}finally{await browser.close();await server.close();await rm(temp,{recursive:true,force:true});await writeFile(join(output,'extra-results-'+(process.env.T011_EXTRA_WIDTHS??'all')+'.json'),JSON.stringify(report,null,2))}
console.log(JSON.stringify(report,null,2));if(report.some(r=>r.result!=='PASS'))process.exitCode=1;
