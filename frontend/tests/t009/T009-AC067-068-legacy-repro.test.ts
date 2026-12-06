import { afterAll, beforeAll, expect, test } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
let server: ViteDevServer, browser: Browser, origin: string;
beforeAll(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: false }, mode: 'test' });
  await server.listen(); origin = server.resolvedUrls!.local[0];
  browser = await chromium.launch({ channel: 'chrome', headless: true });
}, 30000);
afterAll(async () => { await browser?.close(); await server?.close(); });

for (const retrieval of [false, true]) test(`T009 AC-${retrieval ? '067' : '068'} legacy ${retrieval ? '有有效版本必须可打开' : '空来源不得显示来源入口'}`, async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.route('**/__legacy_setup', r => r.fulfill({ contentType: 'text/html', body: '<title>legacy isolated setup</title>' }));
    await page.goto(new URL('/__legacy_setup', origin).href);
    const taskId = await page.evaluate(async retrieval => {
      const load = new Function('p', 'return import(p)') as (p: string) => Promise<any>;
      const { createV2Services } = await load('/src/services/v2.ts');
      const { openV2Repository } = await load('/src/mocks/v2/repository.ts');
      const { defaultV2Fixtures } = await load('/src/mocks/v2/fixtures.ts');
      const repository = await openV2Repository({ databaseName: 'ai-assistant-v2' });
      try {
        const svc = createV2Services({ repository, fixtures: structuredClone(defaultV2Fixtures), clock: { now: Date.now, sleep: () => Promise.resolve() } });
        const call = async (method: string, input: any = {}) => { const r = await svc[method]({ requestId: crypto.randomUUID(), ...input }); if (!r.success) throw Error(JSON.stringify(r)); return r.data; };
        const scenario = defaultV2Fixtures.scenarios.find((s: any) => s.kind === (retrieval ? 'knowledge' : 'business'));
        const draft = await call('createDraft', { expertId: scenario.expertId, mode: 'quick' });
        const sent = await call('send', { draftId: draft.id, expectedRevision: draft.revision, expertId: draft.expertId, mode: 'quick', text: retrieval ? '考勤制度查询' : '查询本月销售额', attachmentIds: [], scenarioId: scenario.id });
        let run: any; const deadline = Date.now() + 5000;
        do { run = await call('readRun', { runId: sent.runId }); } while (run.status === 'processing' && Date.now() < deadline);
        if (run.status !== 'completed' || (run.answer.sources.length > 0) !== retrieval) throw Error('legacy fixture must first have a completed, correctly classified formal answer');
        // A pre-T009 record had no retrieval/answerSources. Preserve the actual
        // generated answer, KnowledgeHits, immutable versions and original bytes.
        await repository.transact((state: any) => {
          delete state.runs[sent.runId].answer.retrieval;
          delete state.answerSources[run.answer.id];
          for (const hit of run.answer.sources) if (!state.versions[hit.versionId]) throw Error('old source version must exist');
        });
        return sent.taskId;
      } finally { await repository.close(); }
    }, retrieval);
    await page.goto(new URL('/v2/tasks/' + taskId, origin).href);
    await page.getByLabel('用户名').fill('admin');
    await page.getByLabel('密码', { exact: true }).fill('admin');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.locator('.v2-answer-text').waitFor();
    const button = page.getByRole('button', { name: '打开知识库', exact: true });
    if (!retrieval) {
      expect(await button.count(), 'tech-spec T009 §5: legacy empty must not imply retrieval').toBe(0);
    } else {
      await button.click();
      await page.getByRole('complementary', { name: '回答知识来源' }).waitFor();
      await page.getByText('正在读取知识来源…', { exact: true }).waitFor({ state: 'hidden' });
      expect(await page.locator('.v2-source-hit').count(), 'AC067: valid persisted version references must remain readable without re-search').toBeGreaterThan(0);
      await page.locator('.v2-source-hit').first().click();
      await page.locator('mark').waitFor();
      expect((await page.locator('mark').innerText()).trim().length).toBeGreaterThan(0);
    }
  } finally { await context.close(); }
}, 15000);
