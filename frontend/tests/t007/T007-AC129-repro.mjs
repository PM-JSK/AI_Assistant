// Independent browser reproduction. Start Vite at 5201; no real API access.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome'});
try {
const page=await browser.newPage();
await page.goto('http://127.0.0.1:5201/v2');
await page.getByLabel('用户名').fill('admin');await page.getByLabel('密码',{exact:true}).fill('admin');await page.getByRole('button',{name:'登录',exact:true}).click();
const input=page.getByRole('textbox',{name:'任务内容'});await input.waitFor();
await input.fill('保留这段草稿');
await page.getByRole('button',{name:'考勤制度查询 ↗',exact:true}).click();
await page.getByRole('button',{name:'确认替换',exact:true}).click();
assert.equal(await input.inputValue(),'考勤制度查询');
await page.reload();await input.waitFor();
console.log('After reload:',await input.inputValue());
await page.screenshot({path:'../.sdd/test-reports/t007/sop-reload.png'});
assert.equal(await input.inputValue(),'考勤制度查询','AC129: confirmed SOP draft must survive reload');
} finally {await browser.close()}
