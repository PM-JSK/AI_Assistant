import { beforeAll, afterAll, test, expect } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { createServer as probePort, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
let server: ViteDevServer, browser: Browser, origin: string;
beforeAll(async () => {
  const probe = probePort();
  await new Promise<void>((resolve, reject) => { probe.on('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => probe.close(e => e ? reject(e) : resolve()));
  server = await createServer({ configFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), mode: 'test', server: { host: '127.0.0.1', port, strictPort: true } });
  await server.listen(); origin = server.resolvedUrls!.local[0];
  browser = await chromium.launch({ channel: 'chrome', headless: true });
}, 60000);
afterAll(async () => { await browser?.close(); await server?.close(); });
const cases = ['配置保存修改无空会话', '非法输入与修正', '北京时间下一次边界', '启停统计与拒绝', '独立会话与快照', '申请预订无自动办理', '幂等与并发冲突', '首事务原子回滚', '执行失败与新动作', '刷新中断与迟到结果', '真实刷新读回', '读取分页与三专家范围'];
for (const [index, title] of cases.entries()) {
  const which = String(index + 1).padStart(2, '0');
  test(`T012-${which} ${title}`, async () => {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles' });
    const forbidden: string[] = [], errors: string[] = [];
    try {
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(origin).origin || /^\/(api|ws)(\/|$)/.test(url.pathname)) { forbidden.push(url.origin + url.pathname); return route.abort(); }
        if (url.pathname === '/__t012_blank') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>T012</title>' });
        return route.continue();
      });
      const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
      await page.goto(new URL('/__t012_blank', origin).href);
      const databaseName = `t012-${which}-${crypto.randomUUID()}`;
      const execute = (phase: string) => page.evaluate(async ({ which, phase, databaseName }) => {
        const load = new Function('p', 'return import(p)');
        try { return await (await load('/tests/t012/schedule-cases.ts')).runScheduleCase(which, { phase, databaseName }); }
        catch (error) { return { ok: false, error: error instanceof Error ? error.stack : String(error) }; }
      }, { which, phase, databaseName });
      const result = await execute(which === '11' ? 'before-reload' : 'run');
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (which === '11') { await page.reload(); const after = await execute('after-reload'); expect(after.ok, JSON.stringify(after)).toBe(true); }
      expect(forbidden).toEqual([]); expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 60000);
}
