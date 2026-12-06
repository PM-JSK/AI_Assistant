// Run only AFTER implementation, from frontend:
// PATH=/opt/homebrew/opt/node@24/bin:$PATH node tests/t009/ui.acceptance.mjs
// Automated portion of UI-01/02/03/05. UI-04 fault paths and visual judgement remain in T-009.md.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const output = new URL('../../../.sdd/test-reports/t009/independent/ui/', import.meta.url);
await mkdir(output, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, mode: 'test' });
let browser;
const report = [];
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
    const errors = [], requests = [];
    const entry = { width, height, checks: [], errors, requests };
    report.push(entry);
    try {
      const page = await context.newPage();
      page.on('pageerror', e => errors.push(e.message));
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        requests.push({ method: route.request().method(), origin: url.origin, path: url.pathname });
        if (url.origin !== new URL(origin).origin || url.pathname.startsWith('/api')) {
          errors.push('Unexpected service request: ' + url.origin + url.pathname);
          await route.abort();
        } else await route.continue();
      });
      await page.route('**/__t009_setup', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>isolated UI setup</title>' }));
      await page.goto(new URL('/__t009_setup', origin).href);
      await page.evaluate(async () => {
        const { createV2Services } = await import('/src/services/v2.ts');
        const { openV2Repository } = await import('/src/mocks/v2/repository.ts');
        const { defaultV2Fixtures } = await import('/src/mocks/v2/fixtures.ts');
        const fixtures = structuredClone(defaultV2Fixtures), project = fixtures.projects.find(p => p.name.includes('黄龙')).id;
        fixtures.knowledge = [];
        fixtures.knowledgeV2 = {
          libraries: [{ id: 'ui-t009', name: '设备验收库' }],
          documents: Array.from({ length: 6 }, (_, i) => ({ id: 'ui-t009-' + i, libraryId: 'ui-t009', name: `设备说明${i + 1}.md`, scope: { company: false, projectIds: [project] }, enabled: true, text: '# 设备说明\n\n' + '门禁设备：先检查供电、网络。📘\n'.repeat(40) + '\n## 末章\n\n门禁设备恢复后持续观察。文档末尾。' })),
          uploadText: '门禁设备预设预览；不代表上传文件全文。', parseFailures: [],
        };
        const repository = await openV2Repository({ databaseName: 'ai-assistant-v2' });
        try {
          const svc = createV2Services({ repository, fixtures, clock: { now: () => Date.now(), sleep: () => Promise.resolve() } });
          const r = await svc.initializeKnowledge({ requestId: crypto.randomUUID() });
          if (!r.success) throw Error(JSON.stringify(r));
        } finally { await repository.close(); }
      });
      await page.goto(new URL('/v2', origin).href);
      await page.getByLabel('用户名').fill('admin');
      await page.getByLabel('密码', { exact: true }).fill('admin');
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await page.locator('.v2-experts').hover();
      await page.getByRole('button', { name: /设备分析专家/ }).first().click();
      await page.getByRole('button', { name: '选择项目', exact: true }).click();
      const projectDialog = page.getByRole('dialog', { name: '选择项目', exact: true });
      assert.equal(await projectDialog.getByRole('combobox').count(), 3, '三级项目选择不能回退');
      await projectDialog.getByRole('button', { name: '选择此项目', exact: true }).click();
      const compose = page.getByRole('textbox', { name: '任务内容', exact: true });
      for (const [index, mode] of [[0, 'quick'], [1, 'deep']]) {
        await page.getByRole('combobox', { name: /分析模式|处理模式/ }).selectOption(mode);
        await compose.fill('门禁设备离线问题怎么解决');
        await page.getByRole('button', { name: '发送', exact: true }).click();
        await page.getByRole('button', { name: '打开知识库', exact: true }).nth(index).waitFor({ state: 'visible', timeout: 10000 });
        const article = page.getByRole('button', { name: '打开知识库', exact: true }).nth(index).locator('xpath=ancestor::article[1]');
        const details = article.locator('details');
        assert.equal(await details.evaluate(el => el.open), mode === 'deep', '处理摘要默认折叠状态错误');
        await details.locator('summary').press('Enter');
        assert.equal(await details.evaluate(el => el.open), mode !== 'deep', '摘要不可键盘展开/收起');
      }
      entry.checks.push('UI-01 quick/deep + keyboard');
      const taskUrl = page.url();
      for (const index of [0, 1, 0]) {
        const open = page.getByRole('button', { name: '打开知识库', exact: true }).nth(index);
        await open.click();
        const close = page.getByRole('button', { name: /关闭.*(知识|来源|检索)/ });
        await close.waitFor({ state: 'visible' });
        const panel = close.locator('xpath=ancestor::aside[1]');
        const hit = panel.getByRole('button', { name: /设备说明/ }).last();
        await hit.waitFor({ state: 'visible', timeout: 10000 });
        assert(await panel.getByText('未重排', { exact: false }).count() > 0, '关闭重排必须明确未重排');
        const bounds = await panel.boundingBox();
        if (width >= 1024) assert(Math.abs(bounds.width - (width === 1440 ? 420 : 360)) <= 1, '来源宽度与原型不符');
        await hit.scrollIntoViewIfNeeded();
        const listTop = await hit.evaluate(el => { for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p.scrollTop; return 0; });
        await hit.click();
        const mark = panel.locator('mark').first();
        await mark.waitFor({ state: 'visible' });
        const located = await mark.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.top < innerHeight && r.bottom > 0 && el.textContent.trim().length > 0;
        });
        assert(located, '分块高亮没有进入可视区');
        assert(await panel.getByText('文档末尾。', { exact: false }).count() > 0, '只返回摘要而非完整原文');
        await page.screenshot({ path: fileURLToPath(new URL(`${width}-answer-${index}-full.png`, output)) });
        await panel.getByRole('button', { name: /返回.*(检索|来源)/ }).click();
        await hit.waitFor({ state: 'visible' });
        const restoredTop = await hit.evaluate(el => { for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p.scrollTop; return 0; });
        assert(Math.abs(restoredTop - listTop) <= 1, '返回来源列表丢失滚动位置');
        await close.click();
        await close.waitFor({ state: 'hidden' });
        assert.equal(page.url(), taskUrl, '关闭来源跳离原会话');
        assert.equal(await page.getByRole('button', { name: '打开知识库', exact: true }).count(), 2, '开关面板重复发送/丢失回答');
      }
      entry.checks.push('TC1/2/3/5/8 sources + complete text + close');
      await page.reload();
      await page.getByRole('button', { name: '打开知识库', exact: true }).nth(1).waitFor({ state: 'visible' });
      assert.equal(page.url(), taskUrl, '历史刷新丢失原会话');
      assert(await page.locator('body').evaluate(el => !el.innerText.includes('模拟')), '结果请用示例数据/预设预览保留真实性');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '页面横向溢出');
      assert.deepEqual(errors, [], '页面错误或真实外部请求');
      await page.screenshot({ path: fileURLToPath(new URL(`${width}-history.png`, output)) });
      entry.checks.push('history + no overflow + network');
      entry.result = 'automated portion passed; remaining manual checks in T-009.md';
    } catch (error) { entry.result = 'failed'; entry.failure = String(error); throw error; }
    finally { await context.close(); }
  }
} finally {
  await writeFile(new URL('checks.json', output), JSON.stringify(report, null, 2));
  await browser?.close(); await server.close();
}
