// Independent retry1: only the repaired editing path, no unrelated upload replay.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {createServer as netServer} from 'node:net';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../',import.meta.url)),project=fileURLToPath(new URL('../../../',import.meta.url));
const output=join(project,'.sdd/test-reports/t011/independent-20261206-retry1'),rows=[];
const probe=netServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const server=await createServer({configFile:false,root,plugins:[react()],mode:'test',server:{host:'127.0.0.1',port,strictPort:true}});await server.listen();const origin=server.resolvedUrls.local[0],browser=await chromium.launch({channel:'chrome',headless:true});
const original="---\nname: inspect\ndescription: 'original'\nx-extra: preserved\n---\n# 执行指引\nbody\n";
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
try{
 for(const [width,height]of [[1440,900],[1024,768],[390,844]]){
  const context=await browser.newContext({viewport:{width,height}}),page=await context.newPage(),row={width,height,checks:[],errors:[]};rows.push(row);page.setDefaultTimeout(10000);page.on('pageerror',e=>row.errors.push(e.message));
  await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==new URL(origin).origin||/^\/(api|ws)(\/|$)/.test(u.pathname)){row.errors.push(u.href);return route.abort()}return route.continue()});
  try{
   await page.goto(origin+'v2');await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码',{exact:true}).fill('admin');await click(page,'登录');await page.getByRole('textbox',{name:'任务内容',exact:true}).waitFor();if(width<600)await click(page,'展开导航');await page.getByRole('link',{name:'技能',exact:true}).click();await page.locator('.v2-sk-card').first().waitFor();assert.equal(await page.locator('.v2-sk-card').count(),9);
   await click(page,'新建技能');await page.getByLabel('显示名称',{exact:true}).fill('多行描述复验 '+width);await click(page,'原文编辑');await page.getByLabel('SKILL.md 原文').fill(original);await click(page,'表单编辑');await page.locator('[name="skill-description"]').fill('第一行\n第二行');
   assert.equal(await page.locator('[name="skill-description"]').inputValue(),'第一行\n第二行');assert.equal(await page.locator('[name="skill-description"]').isDisabled(),false);assert.equal(await page.locator('[name="skill-package-name"]').inputValue(),'inspect');assert.equal((await page.locator('[name="skill-instructions"]').inputValue()).trim(),'body');await page.screenshot({path:join(output,'multiline-form-'+width+'.png'),fullPage:true});
   await click(page,'原文编辑');row.raw=await page.getByLabel('SKILL.md 原文').inputValue();assert(row.raw.includes('x-extra: preserved\n---\n# 执行指引\nbody\n'));await click(page,'表单编辑');assert.equal(await page.locator('[name="skill-description"]').inputValue(),'第一行\n第二行');assert.equal(await page.locator('.v2-sk-card').count(),9,'切换不能自动保存');
   await click(page,'原文编辑');const fromRaw=original.replace("'original'",'"原文第一行\\n原文第二行"');await page.getByLabel('SKILL.md 原文').fill(fromRaw);await click(page,'表单编辑');assert.equal(await page.locator('[name="skill-description"]').inputValue(),'原文第一行\n原文第二行');
   await click(page,'暂存草稿');await page.getByRole('status').filter({hasText:'草稿已保存'}).waitFor();await click(page,'关闭技能编辑');await page.reload();await page.locator('.v2-sk-card').filter({hasText:'多行描述复验 '+width}).click();assert.equal(await page.locator('[name="skill-description"]').inputValue(),'原文第一行\n原文第二行');assert.equal(await page.locator('[name="skill-description"]').isDisabled(),false);await page.screenshot({path:join(output,'multiline-refresh-'+width+'.png'),fullPage:true});
   row.checks.push('原FAIL两行输入保持且可编辑','form→raw→form不保存','raw→form保持两行','未知字段/其他正文保留','显式保存刷新一致');
   if(width===1440){row.scalarBoundaries=await page.evaluate(async original=>{const m=await import('/src/services/skillEditor.ts');return ['单行包含\'引号','第一行\r第二行','第一行\r\n第二行'].map(description=>{const result=m.patchSkillForm(original,{description});return{input:description,value:result.form.description,locked:result.form.locked,raw:result.raw}})},original);for(const item of row.scalarBoundaries){assert.equal(item.value,item.input);assert.deepEqual(item.locked,[]);assert(item.raw.includes('x-extra: preserved'))}}
   assert.deepEqual(row.errors,[]);row.result='PASS';
  }catch(error){row.result='FAIL';row.error=error.stack;await page.screenshot({path:join(output,'failure-'+width+'.png'),fullPage:true})}
  finally{await context.close();await writeFile(join(output,'ui-results.json'),JSON.stringify({origin,rows},null,2))}
 }
}finally{await browser.close();await server.close();await writeFile(join(output,'ui-results.json'),JSON.stringify({origin,rows},null,2))}
console.log(JSON.stringify(rows,null,2));if(rows.some(r=>r.result!=='PASS'))process.exitCode=1;
