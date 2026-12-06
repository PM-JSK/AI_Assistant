import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer as netServer} from 'node:net';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../',import.meta.url)),project=fileURLToPath(new URL('../../../',import.meta.url)),output=join(project,'.sdd/test-reports/t011/independent-20261206-first');
const probe=netServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));const server=await createServer({configFile:false,root,plugins:[react()],mode:'test',server:{host:'127.0.0.1',port,strictPort:true,fs:{allow:[project]}}});await server.listen();const origin=server.resolvedUrls.local[0],browser=await chromium.launch({channel:'chrome',headless:true});
const raw="---\nname: inspect\ndescription: 'original'\nx-extra: preserved\n---\n# 执行指引\nbody\n";
let result;
try{
 const prototypeContext=await browser.newContext({viewport:{width:1440,height:900}}),prototype=await prototypeContext.newPage();await prototypeContext.route('**/*',route=>new URL(route.request().url()).origin===new URL(origin).origin?route.continue():route.abort());await prototype.goto(origin+'@fs'+join(project,'docs/prototypes/v2.html')+'#skills');await prototype.getByRole('button',{name:'进入工作台',exact:true}).click();await prototype.goto(origin+'@fs'+join(project,'docs/prototypes/v2.html')+'#skills');await prototype.locator('.skillcard').first().waitFor();await prototype.screenshot({path:join(output,'prototype-skills-1440.png'),fullPage:true});await prototypeContext.close();
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(origin).origin?route.continue():route.abort());await page.goto(origin+'v2');await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码',{exact:true}).fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();await page.getByRole('textbox',{name:'任务内容',exact:true}).waitFor();await page.getByRole('link',{name:'技能',exact:true}).click();await page.getByRole('button',{name:'新建技能',exact:true}).click();await page.getByLabel('显示名称',{exact:true}).fill('多行描述复现');await page.getByRole('button',{name:'原文编辑',exact:true}).click();await page.getByLabel('SKILL.md 原文').fill(raw);await page.getByRole('button',{name:'表单编辑',exact:true}).click();await page.locator('[name="skill-description"]').fill('第一行\n第二行');
 result={input:raw,formInput:'第一行\n第二行',actualDescription:await page.locator('[name="skill-description"]').inputValue(),disabled:await page.locator('[name="skill-description"]').isDisabled(),body:await page.getByRole('dialog').innerText()};await page.screenshot({path:join(output,'single-quote-multiline-ui.png'),fullPage:true});await writeFile(join(output,'single-quote-multiline-ui.json'),JSON.stringify(result,null,2));await context.close();assert.equal(result.actualDescription,result.formInput);assert.equal(result.disabled,false);
}finally{await browser.close();await server.close()}
