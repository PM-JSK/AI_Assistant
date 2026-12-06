import { afterAll, beforeAll, expect, test } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { createServer as createPortProbe, type AddressInfo } from 'node:net';

// Self-owned ephemeral server + isolated Chrome context/database for every case.
// configFile:false avoids the project's fixed development port (5199).
let server: ViteDevServer;
let browser: Browser;
let origin: string;
beforeAll(async () => {
  // Vite treats port:0 as its default (5173); obtain an OS-assigned port first.
  const probe = createPortProbe();
  await new Promise<void>((resolve, reject) => { probe.on('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  server = await createServer({ configFile: false, root: process.cwd(), mode: 'test', server: { host: '127.0.0.1', port, strictPort: true } });
  await server.listen();
  origin = server.resolvedUrls!.local[0];
  browser = await chromium.launch({ channel: 'chrome', headless: true });
}, 30000);
afterAll(async () => { await browser?.close(); await server?.close(); });

const cases = {
  '01': 'AC040 TC1 显示器缺用途→办公→只待确认',
  '02': 'AC040/041/042 TC2/3 修改旧确认拒绝与重确认幂等',
  '03': 'AC041 TC5 待补充/待确认取消且终态保护',
  '04': 'AC041/043 四写入完整确认矩阵',
  '05': 'AC043 两查询补齐即查且不生成办理编号',
  '06': 'AC040/043 TC1 数量容量日期时段校验矩阵',
  '07': 'AC040 TC2 patch清空/省略/无变化/非法字段',
  '08': 'AC042 TC3 所有办公写操作requestId幂等与异参',
  '09': 'AC042 TC2 两连接陈旧版本拒绝',
  '10': 'AC041/042 TC4 OperationError事务回滚和重试',
  '11': 'AC041/042 TC4 QuotaExceededError事务回滚和重试',
  '12': 'AC042/043 历史重开逐字段一致且任务隔离',
  '13': 'AC043 未知场景/知识问题不误办理',
  '14': 'AC040/043 对话补充与明确场景/歧义边界',
  '15': 'AC041/042 非法对象/版本/令牌与终态保护',
  '16': 'AC042 存量历史无办公字段兼容',
  '17': 'AC040/041 TC4 对话完成事务失败无半条事项且可重试',
};

for (const [which, title] of Object.entries(cases).sort(([a], [b]) => a.localeCompare(b))) {
  test(`T010-${which} ${title}`, async () => {
    const context = await browser.newContext();
    const forbidden: string[] = [];
    const pageErrors: string[] = [];
    try {
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(origin).origin || /^\/(api|ws)(\/|$)/.test(url.pathname)) {
          forbidden.push(url.origin + url.pathname);
          await route.abort();
          return;
        }
        await route.continue();
      });
      const page = await context.newPage();
      page.on('pageerror', error => pageErrors.push(error.message));
      await page.route('**/__t010_blank', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>T010 isolated contracts</title>' }));
      await page.goto(new URL('/__t010_blank', origin).href);
      const result = await page.evaluate(async which => {
        const load = new Function('p', 'return import(p)') as (path: string) => Promise<any>;
        try {
          const tests = await load('/tests/t010/office-cases.ts');
          return await tests.runOfficeCase(which);
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.stack : String(error) };
        }
      }, which);
      expect(forbidden, '不得发起真实模型/解析/OA/业务服务请求').toEqual([]);
      expect(pageErrors, '不得有页面脚本错误').toEqual([]);
      expect(result.ok, `T010-${which} 正式业务断言\n${JSON.stringify(result)}`).toBe(true);
    } finally {
      await context.close();
    }
  }, 60000);
}
