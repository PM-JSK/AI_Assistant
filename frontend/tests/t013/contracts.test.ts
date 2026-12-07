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
const cases = ['正式建单筛选','范围与输入','临时核实','顺序推进','关闭三条件','恢复关闭','转派','取消','终态只读','设备重置','项目修改','幂等','版本冲突','原子故障','真实刷新','读取分页','三专家办公分流','附件元信息与旧库'];
for (const [index, title] of cases.entries()) {
  const which = String(index + 1).padStart(2, '0');
  test(`T013-${which} ${title}`, async () => {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles' });
    const forbidden: string[] = [], errors: string[] = [];
    try {
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(origin).origin || /^\/(api|ws)(\/|$)/.test(url.pathname)) { forbidden.push(url.origin + url.pathname); return route.abort(); }
        if (url.pathname === '/__t013_blank') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>T013</title>' });
        return route.continue();
      });
      const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
      await page.goto(new URL('/__t013_blank', origin).href);
      const databaseName = `t013-${which}-${crypto.randomUUID()}`;
      const execute = (phase: string) => page.evaluate(async ({ which, phase, databaseName }) => {
        const load = new Function('p', 'return import(p)');
        try { return await (await load('/tests/t013/ticket-cases.ts')).runTicketCase(which, { phase, databaseName }); }
        catch (error) { return { ok: false, error: error instanceof Error ? error.stack : String(error) }; }
      }, { which, phase, databaseName });
      const result = await execute(which === '15' ? 'before-reload' : 'run');
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (which === '15') { await page.reload(); const after = await execute('after-reload'); expect(after.ok, JSON.stringify(after)).toBe(true); }
      expect(forbidden).toEqual([]); expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 60000);
}
