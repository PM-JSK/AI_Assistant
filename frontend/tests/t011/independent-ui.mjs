import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {mkdir,readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {createServer as netServer} from 'node:net';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../',import.meta.url));
const project=fileURLToPath(new URL('../../../',import.meta.url));
const output=join(project,'.sdd/test-reports/t011/independent-20261206-first');
const run=promisify(execFile),temp=await mkdtemp(join(tmpdir(),'t011-independent-ui-'));
await mkdir(output,{recursive:true});
await run('python3',[fileURLToPath(new URL('./zip-fixtures.py',import.meta.url)),'generate',temp]);
const folder=join(temp,'资料文件夹');await mkdir(join(folder,'部门'),{recursive:true});await writeFile(join(folder,'部门','清单.txt'),'目录原始内容\r\n');
const probe=netServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const server=await createServer({configFile:false,root,plugins:[react()],mode:'test',server:{host:'127.0.0.1',port,strictPort:true,fs:{allow:[project]}}});await server.listen();
const origin=server.resolvedUrls.local[0],browser=await chromium.launch({channel:'chrome',headless:true});
const report=[];
const poll=async(fn,message)=>{const end=Date.now()+10000;while(Date.now()<end){if(await fn())return}throw Error(message)};
const shot=(page,name)=>page.screenshot({path:join(output,name+'.png'),fullPage:true});
const dialog=p=>p.getByRole('dialog',{name:'技能详情与编辑',exact:true});
const click=async(p,name)=>p.getByRole('button',{name,exact:true}).click();
async function login(page){await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码',{exact:true}).fill('admin');await click(page,'登录');await page.getByRole('textbox',{name:'任务内容',exact:true}).or(page.locator('.v2-sk-page')).first().waitFor()}
async function skills(page,width){if(!page.url().endsWith('#skills')){if(width<600)await click(page,'展开导航');await page.getByRole('link',{name:'技能',exact:true}).click()}await poll(async()=>await page.locator('.v2-sk-card').count()>0,'skills not ready')}
async function closeClean(page){await click(page,'关闭技能编辑');await page.getByRole('dialog').waitFor({state:'hidden'})}
async function save(page){await click(page,'暂存草稿');await page.getByRole('status').filter({hasText:'草稿已保存'}).waitFor()}
async function createFilled(page,name){await click(page,'新建技能');await page.getByLabel('显示名称',{exact:true}).fill(name);await page.locator('[name="skill-package-name"]').fill('inspection-test');await page.locator('[name="skill-description"]').fill('检查后记录，不执行脚本');await page.getByLabel('执行指引',{exact:true}).fill('先记录设备编号，再输出检查清单。')}
async function one(name,width,height,fn,host=false){
 if(process.env.T011_UI_GROUPS&&!process.env.T011_UI_GROUPS.split(',').includes(name))return;
 const context=await browser.newContext({viewport:{width,height},acceptDownloads:true});const row={name,width,height,checks:[],requests:[],errors:[]};report.push(row);
 try{const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>row.errors.push(e.message));page.on('dialog',d=>{row.errors.push('unexpected browser dialog '+d.type());void d.dismiss()});
 await context.route('**/*',async route=>{const u=new URL(route.request().url());if(!['http:','https:'].includes(u.protocol))return route.continue();row.requests.push({method:route.request().method(),path:u.pathname});if(u.origin!==new URL(origin).origin||/^\/(api|ws)(\/|$)/.test(u.pathname)){row.errors.push('external '+u.href);return route.abort()}return route.continue()});
 await page.goto(origin+(host?'tests/t011/independent-ui-host.html':'v2'));await login(page);await skills(page,width);await fn(page,row,context);assert.deepEqual(row.errors,[]);row.result='PASS';
 }catch(e){row.result='FAIL';row.error=e.stack;await shot(context.pages()[0],name+'-'+width+'-FAIL').catch(()=>{})}
 finally{await context.close();await writeFile(join(output,'ui-'+(process.env.T011_UI_GROUPS??'all')+'.json'),JSON.stringify({origin,report},null,2))}
}
try{
 for(const [width,height]of [[1440,900],[1024,768],[390,844]]){
  await one('UI01-layout-keyboard',width,height,async(page,row)=>{
   assert.equal(await page.locator('.v2-sk-card').count(),9);
   row.layout=await page.locator('.v2-sk-page').evaluate(el=>{const s=getComputedStyle(el),h=getComputedStyle(el.querySelector('h1')),g=getComputedStyle(el.querySelector('.v2-sk-grid'));return{padding:s.paddingLeft,h1:h.fontSize,columns:g.gridTemplateColumns.split(' ').length,overflow:document.documentElement.scrollWidth>innerWidth+1,background:s.backgroundColor}});
   assert.deepEqual(row.layout,{padding:width===1440?'40px':width===1024?'24px':'16px',h1:'28px',columns:width===1440?3:width===1024?2:1,overflow:false,background:'rgb(248, 250, 252)'});
   await shot(page,'skills-list-'+width);
   await page.getByLabel('搜索技能名称或描述').fill('告警');await poll(async()=>await page.locator('.v2-sk-card').count()===1,'search filter');await page.getByLabel('搜索技能名称或描述').fill('没有匹配abcdef');await page.getByText('没有匹配的技能',{exact:true}).waitFor();await click(page,'清空筛选');await click(page,'办公服务');await poll(async()=>await page.locator('.v2-sk-card').count()===5,'office 5');await click(page,'设备运维');await poll(async()=>await page.locator('.v2-sk-card').count()===4,'ops 4');await click(page,'全部');
   const card=page.locator('.v2-sk-card').first();await card.focus();await page.keyboard.press('Enter');await dialog(page).waitFor();
   for(let i=0;i<32;i++){await page.keyboard.press(i<16?'Tab':'Shift+Tab');assert(await page.evaluate(()=>document.activeElement?.closest('dialog[open]')!==null),'Tab escaped modal')}
   await page.keyboard.press('Escape');await dialog(page).waitFor({state:'hidden'});assert(await page.evaluate(()=>document.activeElement?.classList.contains('v2-sk-card')),'Escape did not return card focus');
   await createFilled(page,'未保存中文');await page.locator('[name="skill-display-name"]').dispatchEvent('compositionstart');await page.keyboard.press('Enter');await page.locator('[name="skill-display-name"]').dispatchEvent('compositionend',{data:'中文'});assert.equal(await page.getByRole('status').filter({hasText:'草稿已保存'}).count(),0,'IME Enter auto saved');
   await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'放弃未保存的修改？',exact:true}).waitFor();await click(page,'继续编辑');assert.equal(await page.getByLabel('显示名称',{exact:true}).inputValue(),'未保存中文');await page.keyboard.press('Escape');await click(page,'放弃修改');await poll(async()=>await page.getByRole('dialog').count()===0,'dirty cancel');
   row.checks.push('九项、3/2/1列、搜索分类空态、Tab/ShiftTab/Escape/还焦、dirty确认、合成IME未提交');
  });
  await one('UI02-create-directory-refresh',width,height,async(page,row)=>{
   await createFilled(page,'独立巡检 '+width);
   await page.getByLabel('添加文件夹（保留目录结构）').setInputFiles(folder);await page.getByRole('button',{name:'资料文件夹/部门/清单.txt',exact:true}).waitFor();
   await page.getByLabel('添加附属文件',{exact:true}).setInputFiles({name:'bytes.bin',mimeType:'application/octet-stream',buffer:Buffer.from([0,255,128,10])});await page.getByRole('button',{name:'references/bytes.bin',exact:true}).waitFor();
   await page.getByLabel('添加附属文件',{exact:true}).setInputFiles({name:'bytes.bin',mimeType:'application/octet-stream',buffer:Buffer.from([1,2])});await page.getByText(/路径重复/).first().waitFor();await page.getByRole('button',{name:'移除 references/bytes.bin',exact:true}).click();
   await page.getByLabel('添加附属文件',{exact:true}).setInputFiles({name:'bytes.bin',mimeType:'application/octet-stream',buffer:Buffer.from([0,255,128,10])});
   await click(page,'原文编辑');let raw=await page.getByLabel('SKILL.md 原文').inputValue();assert(raw.includes('先记录设备编号'));raw=raw.replace('检查后记录，不执行脚本','原文修改说明');await page.getByLabel('SKILL.md 原文').fill(raw);await click(page,'表单编辑');assert.equal(await page.locator('[name="skill-description"]').inputValue(),'原文修改说明');await save(page);await shot(page,'skill-editor-saved-'+width);
   const downloadPromise=page.waitForEvent('download');await click(page,'下载 ZIP（草稿）');const download=await downloadPromise;const filename=join(output,'created-'+width+'.zip');await download.saveAs(filename);const entries=JSON.parse((await run('python3',[fileURLToPath(new URL('./zip-fixtures.py',import.meta.url)),'inspect',filename])).stdout);assert(entries.some(e=>e.path==='资料文件夹/部门/清单.txt'));assert.equal(entries.find(e=>e.path==='references/bytes.bin').bytes,4);
   await closeClean(page);await page.reload();await page.locator('.v2-sk-card').filter({hasText:'独立巡检 '+width}).click();assert.equal(await page.locator('[name="skill-description"]').inputValue(),'原文修改说明');await page.getByRole('button',{name:'references/bytes.bin',exact:true}).click();await page.getByText('此文件不是可读取的 UTF-8 文本，请下载原文件查看。',{exact:true}).waitFor();const f=page.waitForEvent('download');await click(page,'下载原文件');const blob=await f;const file=join(output,'bytes-'+width+'.bin');await blob.saveAs(file);assert.deepEqual(await readFile(file),Buffer.from([0,255,128,10]));await click(page,'返回');await closeClean(page);
   row.checks.push('真实文件夹webkitRelativePath、资源冲突/移除重加、双模式、保存刷新、ZIP与二进制真实下载');
  });
  await one('UI03-import-preview-version',width,height,async(page,row)=>{
   await click(page,'导入技能包');await page.getByLabel('选择技能 ZIP 文件').setInputFiles(join(temp,'rich.zip'));await page.getByText(/校验通过，可以保存为草稿/).waitFor();await page.getByRole('button',{name:'references/preview.html',exact:true}).click();const preview=page.getByRole('dialog',{name:'文件内容',exact:true});assert((await preview.locator('pre').innerText()).includes('<script>'));assert.equal(await preview.locator('script,img,iframe').count(),0);await click(page,'返回');await shot(page,'skill-import-'+width);await click(page,'取消');assert.equal(await page.locator('.v2-sk-card').count(),9);
   await click(page,'导入技能包');await page.getByLabel('选择技能 ZIP 文件').setInputFiles(join(temp,'rich.zip'));await page.getByText(/校验通过，可以保存为草稿/).waitFor();await page.getByLabel('选择技能 ZIP 文件').setInputFiles(join(temp,'missing-skill.zip'));await page.getByRole('alert').waitFor();assert(await page.getByRole('button',{name:'确认导入为草稿'}).isDisabled(),'old preview remained actionable');await page.getByLabel('选择技能 ZIP 文件').setInputFiles(join(temp,'rich.zip'));await page.getByText(/校验通过，可以保存为草稿/).waitFor();await click(page,'确认导入为草稿');await dialog(page).waitFor();assert((await dialog(page).innerText()).includes('草稿'));
   await click(page,'启用技能');await page.getByText('技能已启用；附属脚本不会执行。',{exact:true}).waitFor();await click(page,'原文编辑');const valid=await page.getByLabel('SKILL.md 原文').inputValue();await page.getByLabel('SKILL.md 原文').fill('---\nname: bad\n---\n不完整草稿');await save(page);await page.getByText(/草稿尚未应用/).waitFor();await click(page,'下载草稿 ZIP');await page.getByRole('alert').waitFor();await shot(page,'skill-invalid-draft-'+width);assert((await dialog(page).innerText()).includes('已启用'));
   await page.getByLabel('SKILL.md 原文').fill(valid.replace('检查后记录，不执行脚本','修正后的说明'));await click(page,'校验并应用');await page.getByText('修改已应用；技能状态保持不变。',{exact:true}).waitFor();assert((await dialog(page).innerText()).includes('当前有效版本 v2'));await click(page,'停用技能');await page.getByText('技能已停用，内容保留。',{exact:true}).waitFor();await click(page,'启用当前有效版本');await page.getByText('技能已启用；附属脚本不会执行。',{exact:true}).waitFor();await page.keyboard.press('Escape');await dialog(page).waitFor({state:'hidden'});assert.equal(await page.locator('.v2-sk-card').count(),10);row.checks.push('预览取消/换包失效、HTML转义、确认草稿、坏草稿与有效版隔离、修正应用v2、停用/再启用、异步后Escape');
  });
  await one('UI04-fault-conflict-delete',width,height,async(page,row)=>{
   await createFilled(page,'故障巡检');await save(page);
   await page.locator('[name="skill-description"]').fill('失败后保留输入');await page.evaluate(()=>window.__t011.arm('saveSkill','QuotaExceededError'));await click(page,'暂存草稿');await page.getByRole('alert').filter({hasText:'本机存储空间不足'}).waitFor();assert.equal(await page.locator('[name="skill-description"]').inputValue(),'失败后保留输入');await shot(page,'skill-quota-'+width);await save(page);
   await page.evaluate(()=>window.__t011.arm('applySkill','OperationError'));await click(page,'校验并应用');await page.getByRole('alert').filter({hasText:'本次保存失败'}).waitFor();await click(page,'校验并应用');await page.getByText(/修改已应用/).waitFor();
   for(const [method,button,notice]of [['enableSkill','启用当前有效版本','技能已启用'],['disableSkill','停用技能','技能已停用']]){await page.evaluate(method=>window.__t011.arm(method,'OperationError'),method);await click(page,button);await page.getByRole('alert').filter({hasText:'本次保存失败'}).waitFor();await click(page,button);await page.getByRole('status').filter({hasText:notice}).waitFor()}
   await page.locator('[name="skill-description"]').fill('我正在编辑的内容');await page.evaluate(async()=>{const b=window.__t011;const s=await b.read();const x=Object.values(s.skills).find(x=>x.skill.displayName==='故障巡检');const d=(await b.services.readSkill({requestId:crypto.randomUUID(),skillId:x.skill.id})).data;await b.services.saveSkill({requestId:crypto.randomUUID(),skillId:x.skill.id,expectedRevision:d.skill.revision,content:{...(d.draft?.content??d.validVersion.content),displayName:'他页名称'}})});await click(page,'暂存草稿');await page.getByRole('alert').filter({hasText:'其他页面更新'}).waitFor();assert.equal(await page.locator('[name="skill-description"]').inputValue(),'我正在编辑的内容');await click(page,'重新读取版本（保留输入）');assert.equal(await page.locator('[name="skill-description"]').inputValue(),'我正在编辑的内容');await save(page);
   await click(page,'删除技能');await page.getByRole('dialog',{name:'删除技能？',exact:true}).getByRole('button',{name:'取消',exact:true}).click();await dialog(page).waitFor();await click(page,'删除技能');await page.evaluate(()=>window.__t011.arm('deleteSkill','OperationError'));await click(page,'确认删除');await page.getByRole('dialog',{name:'删除技能？',exact:true}).getByRole('alert').waitFor();await click(page,'确认删除');await poll(async()=>await page.getByRole('dialog').count()===0,'delete closed');await poll(async()=>await page.locator('.v2-sk-card').count()===9,'deleted list refresh');assert.equal(await page.locator('.v2-sk-card').count(),9);row.checks.push('配额保存保输入、应用/启停/删除事务失败重试、并发冲突读取保输入、删除取消与确认');
  },true);
 }
 // Extra mapping inputs stay within confirmed TC1/AC088/089, independent from
 // the implementation's test data. Record complete outputs for diagnosis.
 if(!process.env.T011_UI_GROUPS){const context=await browser.newContext();const page=await context.newPage();await page.goto(origin+'tests/t011/independent-ui-host.html');
 const mapping=await page.evaluate(async()=>{const m=await import('/src/services/skillEditor.ts');const inputs=[{name:'block-header-comment',raw:'---\nname: inspect\ndescription: |- # keep this comment\n  original\nx-extra: preserved\n---\n# 执行指引\nbody\n',patch:{description:'edited'}},{name:'single-quoted-multiline',raw:"---\nname: inspect\ndescription: 'original'\nx-extra: preserved\n---\n# 执行指引\nbody\n",patch:{description:'第一行\n第二行'}}];return inputs.map(i=>({...i,result:m.patchSkillForm(i.raw,i.patch)}))});
 await writeFile(join(output,'mapping-probes.json'),JSON.stringify(mapping,null,2));for(const m of mapping){report.push({name:'mapping-'+m.name,width:0,result:m.result.form.description===m.patch.description&&(m.name!=='block-header-comment'||m.result.raw.includes('# keep this comment'))?'PASS':'FAIL',input:m.raw,patch:m.patch,actual:m.result})}await context.close();}
}finally{await browser.close();await server.close();await rm(temp,{recursive:true,force:true});await writeFile(join(output,'ui-'+(process.env.T011_UI_GROUPS??'all')+'.json'),JSON.stringify({origin,report},null,2))}
console.log(JSON.stringify(report.map(({name,width,result,error})=>({name,width,result,error})),null,2));if(report.some(r=>r.result!=='PASS'))process.exitCode=1;
