import { afterAll, beforeAll, expect, test } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { createServer as probePort, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const oracle = fileURLToPath(new URL('./zip-fixtures.py', import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));
let server: ViteDevServer;
let browser: Browser;
let origin: string;
let directory: string;
let manifest: Record<string, unknown>;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'ai-assistant-t011-'));
  await run('python3', [oracle, 'generate', directory]);
  manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  const probe = probePort();
  await new Promise<void>((resolve, reject) => { probe.on('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  server = await createServer({ configFile: false, root, mode: 'test', server: { host: '127.0.0.1', port, strictPort: true } });
  await server.listen();
  origin = server.resolvedUrls!.local[0];
  browser = await chromium.launch({ channel: 'chrome', headless: true });
}, 60000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

const cases = {
  '01': 'AC044 九预置技能/查询/取消与刷新',
  '02': 'AC044/084/091 新建编辑导出字节与草稿',
  '03': 'AC085 导入只预览/确认草稿/缺内容',
  '04': 'AC088 TC1 双向映射不保存',
  '05': 'AC089 TC1 未知YAML章节资源/导出重导入逐字节',
  '06': 'AC089 TC1 不可映射区域不覆盖原文',
  '07': 'AC090/091 TC3 不合格草稿刷新/校验阻止',
  '08': 'AC092/093 已启用与已停用有效版本隔离',
  '09': 'AC128 TC2 ZIP恶意路径/重复/符号链接',
  '10': 'AC128 压缩10MiB减1/相等/加1',
  '11': 'AC128 展开50MiB减1/相等/加1',
  '12': 'AC128 199/200/201项含目录',
  '13': 'AC128 附属文件大小数量/目录/冲突/ZIP拒绝',
  '14': 'AC085/128 ZIP损坏/CRC/UTF8/格式/包根',
  '15': 'TC4 删除保留既有历史名称版本快照',
  '16': 'AC085/092 TC5 脚本HTML只存储无副作用',
  '17': 'AC044/093 请求幂等/异参/两连接冲突',
  '18': 'AC044/090/093 保存/应用/启停/删除事务回滚',
  '19': 'AC128 浏览器reload新实例读回原文件',
};

for (const [which, title] of Object.entries(cases)) {
  test(`T011-${which} ${title}`, async () => {
    const context = await browser.newContext();
    const forbidden: string[] = [];
    const pageErrors: string[] = [];
    try {
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(origin).origin || /^\/(api|ws)(\/|$)/.test(url.pathname)) {
          forbidden.push(url.origin + url.pathname);
          return route.abort();
        }
        if (url.pathname.startsWith('/__t011_fixture/')) {
          const name = url.pathname.slice('/__t011_fixture/'.length);
          if (!Object.hasOwn(manifest, name)) return route.abort();
          return route.fulfill({ contentType: 'application/zip', body: await readFile(join(directory, name + '.zip')) });
        }
        if (url.pathname === '/__t011_inspect') {
          const filename = join(directory, `${crypto.randomUUID()}.zip`);
          try {
            await writeFile(filename, route.request().postDataBuffer()!);
            const { stdout } = await run('python3', [oracle, 'inspect', filename], { maxBuffer: 2 * 1024 ** 2 });
            return await route.fulfill({ contentType: 'application/json', body: stdout });
          } finally { await rm(filename, { force: true }); }
        }
        await route.continue();
      });
      const page = await context.newPage();
      page.on('pageerror', error => pageErrors.push(error.message));
      await page.route('**/__t011_blank', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>T011 isolated contracts</title>' }));
      await page.goto(new URL('/__t011_blank', origin).href);
      const databaseName = `t011-${which}-${crypto.randomUUID()}`;
      const evaluate = async (phase: string) => page.evaluate(async ({ which, phase, databaseName, manifest }) => {
        const load = new Function('p', 'return import(p)') as (path: string) => Promise<any>;
        try {
          return await (await load('/tests/t011/skill-cases.ts')).runSkillCase(which, { phase, databaseName, manifest });
        } catch (error) { return { ok: false, error: error instanceof Error ? error.stack : String(error) }; }
      }, { which, phase, databaseName, manifest });
      const result = await evaluate(which === '19' ? 'before-reload' : 'run');
      expect(result.ok, `T011-${which} 完整业务断言\n${JSON.stringify(result)}`).toBe(true);
      if (which === '19') {
        await page.reload();
        const reloaded = await evaluate('after-reload');
        expect(reloaded.ok, `真实页面reload新JS实例读回\n${JSON.stringify(reloaded)}`).toBe(true);
      }
      expect(forbidden, '不得调用模型/解析/业务服务或包内网络探针').toEqual([]);
      expect(pageErrors, '不得有脚本执行或页面错误').toEqual([]);
    } finally { await context.close(); }
  }, 90000);
}
