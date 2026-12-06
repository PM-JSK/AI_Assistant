import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Independent transient contexts: never reads/clears a user's browser storage.
const baseURL = process.env.VISUAL_ALIGNMENT_BASE_URL ?? 'http://127.0.0.1:5202';
async function withHome(run) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${baseURL}/v2`);
    await page.getByLabel('用户名').fill('admin');
    await page.getByLabel('密码').fill('admin');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('heading', { name: '今天，从哪里开始？' }).waitFor();
    await run(page);
  } finally { await browser.close(); }
}

test('visual-alignment VA-02: project choice follows the confirmed region → city → project dialog', async () => {
  await withHome(async page => {
    const opener = page.getByRole('button', { name: '选择项目', exact: true });
    assert.equal(await opener.count(), 1, '原型的“选择项目”按钮和层级选择入口必须存在；直接项目 select 不满足该交互');
    await opener.click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('combobox').count(), 3, '选择弹窗应包含省份、市/州、项目三个级联选择');
    await dialog.getByRole('button', { name: '选择此项目', exact: true }).click();
    assert.equal(await dialog.count(), 0, '选择后应关闭弹窗');
    assert.equal(await page.getByLabel('任务内容').inputValue(), '', '仅选择项目不得发送或填入任务');
  });
});

test('visual-alignment VA-11: SOP replacement keeps keyboard focus in its modal', async () => {
  await withHome(async page => {
    await page.getByLabel('任务内容').fill('请保留我的草稿');
    await page.getByRole('button', { name: /入职流程查询/ }).click();
    const dialog = page.getByRole('dialog', { name: '替换当前内容？' });
    await dialog.waitFor();
    for (let press = 1; press <= 3; press++) {
      await page.keyboard.press('Tab');
      assert.equal(await dialog.evaluate(el => el.contains(document.activeElement)), true,
        `第 ${press} 次 Tab 不应离开替换确认弹窗`);
    }
    await page.keyboard.press('Escape');
    assert.equal(await dialog.count(), 0, 'Escape 应关闭弹窗');
    assert.equal(await page.getByLabel('任务内容').inputValue(), '请保留我的草稿', '取消应保留原草稿');
  });
});
