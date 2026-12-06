import { afterAll, beforeAll, expect, test } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';

// Formal service factory + Chrome IndexedDB; no fake-indexeddb or production database.
let server: ViteDevServer, browser: Browser, origin: string;
beforeAll(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, mode: 'test' });
  await server.listen();
  origin = server.resolvedUrls!.local[0];
  browser = await chromium.launch({ channel: 'chrome', headless: true });
}, 30000);
afterAll(async () => { await browser?.close(); await server?.close(); });

const cases = {
  '01': 'AC064/069 快速阶段事件与模式冻结',
  '02': 'AC064/070 深度阶段和公开分析依据建议',
  '03': 'AC065/067 TC1/3 跨库来源配置快照不重检索',
  '05': 'AC067 TC1/4 两回答版本隔离与历史停用',
  '06': 'AC068 无命中保留检索状态和入口依据',
  '07': 'AC068 检索失败快照与重试恢复',
  '08': 'AC067/068 TC4 原版本读取下载不可用不替换',
  '09': 'AC068 TC3 未重排不伪造分数',
  '15': 'AC068 非检索与空RAG区分',
  '16': 'AC064/067 完成失败无半条成功、只读无副作用',
  '04': 'AC066/127 TC5/8 完整版本及 UTF-16 分块定位',
  '10': 'AC071 知识及设备回答先隔离项目再排序',
  '11': 'AC071 A 无资料不借 B',
  '12': 'AC127 内置资料人工预览启用后参与回答',
  '13': 'AC127 TC6/8 原文件字节与预设预览分离并刷新读回',
  '14': 'AC067/071 提交前范围门禁拒绝旧来源',
};
for (const [which, title] of Object.entries(cases).sort(([a], [b]) => a.localeCompare(b))) test(`T009-${which} ${title}`, async () => {
  const context = await browser.newContext();
  const forbidden: string[] = [];
  try {
    const page = await context.newPage();
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin || url.pathname.startsWith('/api')) {
        forbidden.push(url.origin + url.pathname); await route.abort(); return;
      }
      await route.continue();
    });
    await page.route('**/__t009_blank', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>T009 isolated contracts</title>' }));
    await page.goto(new URL('/__t009_blank', origin).href);
    const result = await page.evaluate(async which => {
      const load = new Function('p', 'return import(p)') as (p: string) => Promise<any>;
      const { createV2Services } = await load('/src/services/v2.ts');
      const { openV2Repository } = await load('/src/mocks/v2/repository.ts');
      const { defaultV2Fixtures } = await load('/src/mocks/v2/fixtures.ts');
      const { createV2FaultController } = await load('/src/mocks/v2/faults.ts');
      const assert = (value: unknown, message: string) => { if (!value) throw new Error(`T009-${which}: ${message}`); };
      const equal = (a: unknown, b: unknown, message: string) => assert(JSON.stringify(a) === JSON.stringify(b), message);
      const rid = () => crypto.randomUUID();
      const fixtures = structuredClone(defaultV2Fixtures);
      const A = fixtures.projects.find((p: any) => p.name.includes('黄龙')).id;
      const B = fixtures.projects.find((p: any) => p.name.includes('海鹰')).id;
      const bodyA = '# 黄龙排查指南\n\n门禁：先检查供电和网络。\n\n' + '阅读前文📘\n'.repeat(80) + '\n## 离线处理\n\n门禁离线：逐项核对控制器并保留记录。\n\n## 结束\n\n文档结尾：复核恢复状态。';
      const bodyCompany = '# 公司设备规则\n\n设备维护须保留处理记录。';
      const bodyB = '# 海鹰专属方案\n\n门禁 设备 摄像头 海鹰独占数据-B-不得泄漏。';
      fixtures.knowledge = [];
      fixtures.knowledgeV2 = {
        libraries: [{ id: 't009-lib-a', name: '设备库' }, { id: 't009-lib-c', name: '公司库' }],
        documents: [
          { id: 't009-a', libraryId: 't009-lib-a', name: '黄龙指南.md', scope: { company: false, projectIds: [A] }, text: bodyA, enabled: which !== '12' },
          { id: 't009-company', libraryId: 't009-lib-c', name: '通用规范.md', scope: { company: true, projectIds: [] }, text: bodyCompany, enabled: which !== '12' },
          { id: 't009-b', libraryId: 't009-lib-a', name: '海鹰指南.md', scope: { company: false, projectIds: [B] }, text: bodyB, enabled: true },
        ], uploadText: '预设预览：门禁设备检查供电和网络。这不是上传文件全文。', parseFailures: [],
      };
      if (which === '06') fixtures.knowledgeV2.documents = [];
      if (which === '11') fixtures.knowledgeV2.documents = fixtures.knowledgeV2.documents.filter((d: any) => d.id === 't009-b');
      const name = 't009-' + rid();
      let repository = await openV2Repository({ databaseName: name });
      const faults = createV2FaultController();
      let held = which === '14';
      const gates: (() => void)[] = [];
      const clock = { now: () => Date.now(), sleep: () => held ? new Promise<void>(resolve => gates.push(resolve)) : Promise.resolve() };
      const stageWaiters: any[] = [];
      const runProgress = ['01', '02'].includes(which) ? { beforeStage: (p: any) => new Promise<void>(release => stageWaiters.push({ ...p, release })) } : undefined;
      let svc = createV2Services({ repository, fixtures, faults, clock, runProgress });
      const call = async (method: string, params: any = {}) => {
        assert(typeof svc[method] === 'function', `正式契约入口缺失 ${method}`);
        return svc[method]({ requestId: rid(), ...params });
      };
      const ok = async (method: string, params: any = {}) => {
        const r = await call(method, params);
        assert(r.success && r.error === null && r.error_code === null && r.metadata.simulation, `${method}: ${JSON.stringify(r)}`);
        return r.data;
      };
      const poll = async (read: () => Promise<any>, done: (value: any) => boolean, label: string) => {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) { const value = await read(); if (done(value)) return value; }
        throw new Error(`T009-${which}: timed out waiting for ${label}`);
      };
      const terminal = (runId: string) => poll(() => ok('readRun', { runId }), r => r.status !== 'processing', 'terminal run');
      const send = async (mode = 'quick', kind = 'device', draft?: any, requestId?: string) => {
        const scenario = fixtures.scenarios.find((s: any) => s.kind === kind);
        const d = draft || await ok('createDraft', { expertId: scenario.expertId, projectId: A, mode });
        return ok('send', { ...(requestId ? { requestId } : {}), draftId: d.id, expectedRevision: d.revision, ...(d.taskId ? { taskId: d.taskId } : {}), text: kind === 'device' ? '门禁设备离线问题怎么解决' : '门禁 设备', expertId: d.expertId, projectId: A, mode, attachmentIds: [], scenarioId: scenario.id });
      };
      const enable = async (docId: string) => {
        const d = await ok('readDocument', { docId });
        const p = await ok('previewKnowledge', { docId, expectedRevision: d.document.revision });
        return ok('enableKnowledge', { docId, expectedRevision: p.document.revision, previewRevision: p.version.previewRevision });
      };
      const reopen = async () => {
        await repository.close();
        repository = await openV2Repository({ databaseName: name });
        svc = createV2Services({ repository, fixtures, faults, clock, runProgress });
      };
      try {
        await ok('initializeKnowledge');
        if (which === '01' || which === '02') {
          const mode = which === '01' ? 'quick' : 'deep';
          const sent = await send(mode);
          const ids = ['scope', 'retrieve', 'compose'];
          for (let i = 0; i < ids.length; i++) {
            const phase = await poll(async () => { await ok('readRun', { runId: sent.runId }); return stageWaiters.find((s: any) => s.stageId === ids[i]); }, Boolean, `stage ${ids[i]}`);
            assert(phase.requestId && phase.runId === sent.runId, '阶段回调关联错误');
            const running = await ok('readRun', { runId: sent.runId });
            equal(running.steps.map((s: any) => s.id), ids, '步骤顺序或适用节点错误');
            equal(running.steps.map((s: any) => s.status), ids.map((_, j) => j < i ? 'completed' : j === i ? 'running' : 'pending'), '未执行步骤显示成功/阶段未持久');
            assert(running.status === 'processing' && running.answer === null, '阶段完成前出现最终成功');
            phase.release();
          }
          const run = await terminal(sent.runId);
          assert(run.status === 'completed' && run.answer.retrieval?.kind === 'knowledge', '知识运行未完成');
          assert(run.steps.every((s: any) => s.status === 'completed'), '实际完成步骤未保存');
          assert(stageWaiters.length === 3, '重复执行阶段');
          if (mode === 'deep') for (const heading of ['分析', '依据', '建议']) assert(run.answer.text.includes(heading), '缺公开内容段：' + heading);
          const task = await ok('readTask', { taskId: sent.taskId });
          assert(task.messages[0].mode === mode, '模式未按消息冻结');
          await ok('saveDraft', { draftId: task.draft.id, expectedRevision: task.draft.revision, text: '', mode: mode === 'deep' ? 'quick' : 'deep' });
          const unchanged = await ok('readTask', { taskId: sent.taskId });
          assert(unchanged.messages[0].mode === mode, '改变输入模式回写旧消息');
          equal(unchanged.runs[0].answer, run.answer, '改变输入模式重写旧答案');
        }
        if (which === '03') {
          const libraries = (await ok('listLibraries')).items;
          const configs = [];
          for (const l of libraries) configs.push(await ok('saveRetrievalConfig', { libraryId: l.id, expectedRevision: l.revision, config: { ...l.config, topK: l.id === 't009-lib-a' ? 1 : 3, rerank: l.id === 't009-lib-c', threshold: 0.4 } }));
          const sent = await send(), run = await terminal(sent.runId);
          const snap = await ok('readSources', { answerId: run.answer.id });
          assert(snap.answerId === run.answer.id && snap.taskId === sent.taskId && snap.runId === sent.runId && snap.kind === 'knowledge' && snap.status === 'hit' && snap.error === null, '来源快照关联/分类错误');
          assert(snap.hits.length === 2 && snap.query === '门禁 设备' && snap.queryId, '跨库命中或实际查询错误');
          for (const lib of configs) {
            const config = snap.configs.find((c: any) => c.libraryId === lib.id);
            assert(config && config.libraryName === lib.name && config.revision === lib.revision, '缺库名称/版本快照');
            equal(config.config, lib.config, '未保存当时库配置');
            const h = snap.hits.find((h: any) => h.libraryId === lib.id);
            assert(h && h.libraryName === lib.name && h.documentName && h.start >= 0 && h.end > h.start && h.contentKind === 'builtin', '缺来源展示字段');
            assert(h.score === 0.625 && h.rank === 1, '确定性混合分数/库内排名错误');
          }
          const before = await repository.inspectCounts();
          for (const lib of configs) await ok('saveRetrievalConfig', { libraryId: lib.id, expectedRevision: lib.revision, config: { ...lib.config, threshold: 1, rerank: !lib.config.rerank } });
          const now = await ok('search', { projectId: A, query: snap.query });
          assert(now.hits.length === 0, '反例必须能证明当前重检索与旧快照不同');
          equal(await ok('readSources', { answerId: run.answer.id }), snap, '读来源重新检索或使用当前配置');
          equal(await repository.inspectCounts(), before, '读取/配置修改意外新增任务或消息');
          const wrong = await call('readSources', { answerId: 'missing-' + rid() });
          assert(!wrong.success && wrong.data === null && wrong.error_code === 'NOT_FOUND', '不存在回答应NOT_FOUND');
        }
        if (which === '05') {
          const s1 = await send(), r1 = await terminal(s1.runId);
          const snap1 = await ok('readSources', { answerId: r1.answer.id });
          const oldHit = snap1.hits.find((h: any) => h.docId === 't009-a');
          assert(oldHit && oldHit.contentKind === 'builtin', '第一轮需非空内置来源');
          const original = await ok('readVersion', { versionId: oldHit.versionId });
          const replacement = (await ok('uploadKnowledge', { libraryId: 't009-lib-a', files: [new File(['第二版上传字节'], '黄龙指南.md')] })).items[0];
          assert(replacement.docId === 't009-a' && replacement.versionId !== oldHit.versionId, '同名替换未产生新版本');
          const published = await enable('t009-a');
          const task = await ok('readTask', { taskId: s1.taskId });
          const s2 = await send('deep', 'device', task.draft), r2 = await terminal(s2.runId);
          const snap2 = await ok('readSources', { answerId: r2.answer.id });
          const newHit = snap2.hits.find((h: any) => h.docId === 't009-a');
          assert(s2.taskId === s1.taskId && r1.answer.id !== r2.answer.id && newHit.versionId === published.document.activeVersionId && newHit.versionId !== oldHit.versionId, '两回答串了版本/任务');
          assert(newHit.contentKind === 'upload_preview', '上传替换内置后仍被误标内置全文');
          const current = await ok('readDocument', { docId: 't009-a' });
          await ok('disableKnowledge', { docId: 't009-a', expectedRevision: current.document.revision });
          for (let pass = 0; pass < 2; pass++) {
            for (const snap of [snap2, snap1, snap2]) equal(await ok('readSources', { answerId: snap.answerId }), snap, '历史回答快照被覆盖');
            equal(await ok('readVersion', { versionId: oldHit.versionId }), original, '历史版本被新版或停用覆盖');
            const history = await ok('readTask', { taskId: s1.taskId });
            assert(history.messages.length === 2 && history.runs.length === 2, '历史读取新增或丢失轮次');
            if (!pass) await reopen();
          }
        }
        if (which === '06') {
          const run = await terminal((await send()).runId);
          assert(run.status === 'completed' && run.answer.retrieval?.kind === 'knowledge' && run.answer.retrieval?.status === 'empty', '空RAG被当作非检索/失败');
          const snap = await ok('readSources', { answerId: run.answer.id });
          assert(snap.kind === 'knowledge' && snap.status === 'empty' && snap.queryId && snap.query && snap.error === null && snap.hits.length === 0 && snap.configs.length === 2, '无命中不保留检索尝试或伪造来源');
        }
        if (which === '07') {
          const requestId = rid();
          faults.failNext({ requestId, point: 'knowledgeSearch', error: 'OperationError' });
          const sent = await send('deep', 'device', undefined, requestId), run = await terminal(sent.runId);
          assert(run.status === 'failed' && run.error_code === 'RETRIEVAL_FAILED' && run.retryable && run.answer?.id, '检索失败须保存可打开来源的失败回答');
          assert(run.answer.retrieval?.kind === 'knowledge' && run.answer.retrieval?.status === 'failed' && run.answer.sources.length === 0, '检索失败被当成空结果/成功来源');
          equal(run.steps.map((s: any) => s.status), ['completed', 'failed', 'skipped'], '检索失败后伪造完成整理');
          const snap = await ok('readSources', { answerId: run.answer.id });
          assert(snap.status === 'failed' && snap.error?.code === 'RETRIEVAL_FAILED' && snap.error.message && snap.hits.length === 0 && snap.queryId && snap.configs.length === 2, '失败快照不完整');
          await reopen();
          equal(await ok('readSources', { answerId: run.answer.id }), snap, '刷新丢失失败快照');
          const retry = await ok('retryRun', { runId: run.id, expectedRevision: run.revision });
          const recovered = await terminal(retry.runId);
          assert(recovered.status === 'completed' && recovered.answer.id !== run.answer.id && recovered.answer.sources.length > 0, '一次性故障未恢复或复用了旧answerId');
          equal(await ok('readSources', { answerId: run.answer.id }), snap, '重试覆盖旧失败快照');
        }
        if (which === '08') {
          const run = await terminal((await send()).runId), snap = await ok('readSources', { answerId: run.answer.id });
          assert(snap.hits.length > 0, '不可用测试需先命中');
          const versionId = snap.hits[0].versionId, original = await ok('readVersion', { versionId });
          for (const method of ['readVersion', 'downloadKnowledgeOriginal']) {
            const requestId = rid(); faults.failNext({ requestId, point: 'versionRead', error: 'OperationError' });
            const bad = await call(method, { requestId, versionId });
            assert(!bad.success && bad.error_code === 'SOURCE_UNAVAILABLE' && bad.data === null, '不可用返回了伪全文/文件');
            assert((await call(method, { requestId, versionId })).success, '故障没有一次性消费');
            equal(await ok('readSources', { answerId: run.answer.id }), snap, '读取失败篡改快照');
          }
          equal(await ok('readVersion', { versionId }), original, '恢复后不是对应历史版本');
          const missing = await call('readVersion', { versionId: 'missing-' + rid() });
          assert(!missing.success && missing.error_code === 'NOT_FOUND' && missing.data === null, '未知版本返回最新版');
        }
        if (which === '09') {
          for (const enabled of [false, true]) {
            for (const lib of (await ok('listLibraries')).items) await ok('saveRetrievalConfig', { libraryId: lib.id, expectedRevision: lib.revision, config: { ...lib.config, rerank: enabled } });
            const r = await terminal((await send()).runId), snap = await ok('readSources', { answerId: r.answer.id });
            assert(snap.hits.length > 0, '必须先有命中才证明重排行为');
            for (const h of snap.hits) {
              const tokens = [...new Set(snap.query.trim().toLowerCase().split(/\s+/))];
              const F = tokens.filter((t: any) => h.text.toLowerCase().includes(t)).length / tokens.length;
              assert(h.score === 0.5 * F + 0.5 * (1 + F) / 2, '初排不是契约确定性分数');
              if (enabled) assert(h.rerankScore === F && Number.isInteger(h.rerankRank) && h.rerankRank > 0, '重排未返回实际F和库内排名');
              else assert(!Object.hasOwn(h, 'rerankScore') && !Object.hasOwn(h, 'rerankRank'), '未重排伪造分数');
            }
          }
        }
        if (which === '15') {
          const scenario = fixtures.scenarios.find((s: any) => s.kind === 'business');
          const d = await ok('createDraft', { expertId: scenario.expertId, projectId: A, mode: 'quick' });
          const requestId = rid(); faults.failNext({ requestId, point: 'knowledgeSearch', error: 'OperationError' });
          const sent = await ok('send', { requestId, draftId: d.id, expectedRevision: d.revision, expertId: d.expertId, projectId: A, mode: 'quick', text: '查询本月销售额', scenarioId: scenario.id, attachmentIds: [] });
          const r = await terminal(sent.runId);
          assert(r.status === 'completed' && r.answer.retrieval?.kind === 'none', '非检索误执行检索');
          assert(r.steps.find((s: any) => s.id === 'retrieve')?.status === 'skipped', '非检索把检索标成功');
          const snap = await ok('readSources', { answerId: r.answer.id });
          assert(snap.kind === 'none' && snap.query === null && snap.queryId === null && snap.error === null && snap.hits.length === 0 && snap.configs.length === 0, 'none 快照字段不符合联合类型');
          const untouched = await call('search', { requestId, query: '门禁 设备', projectId: A });
          assert(!untouched.success && untouched.error_code === 'RETRIEVAL_FAILED', 'none 分支提前消费检索故障');
        }
        if (which === '16') {
          const requestId = rid(); faults.failNext({ requestId, point: 'runBeforeComplete', error: 'OperationError' });
          const sent = await send('deep', 'device', undefined, requestId), r = await terminal(sent.runId);
          assert(r.status === 'failed' && r.answer === null && r.retryable && r.error_code === 'INVALID_STATE', '完成故障保存了半条成功');
          assert(r.steps.find((s: any) => s.id === 'compose')?.status === 'failed', '故障整理阶段伪显示完成');
          await reopen();
          const history = await ok('readTask', { taskId: sent.taskId });
          assert(history.messages.length === 1 && history.runs[0].answer === null, '故障丢输入或残留回答');
          await ok('retryRun', { runId: sent.runId, expectedRevision: r.revision });
          const recovered = await terminal(sent.runId);
          assert(recovered.status === 'completed' && recovered.messageId === sent.messageId, '重试改变消息或未恢复');
          const snap = await ok('readSources', { answerId: recovered.answer.id });
          assert(snap.hits.length > 0, '恢复后缺来源');
          const counts = await repository.inspectCounts();
          for (let i = 0; i < 3; i++) { equal(await ok('readSources', { answerId: snap.answerId }), snap, '只读快照改变'); await ok('readVersion', { versionId: snap.hits[0].versionId }); }
          equal(await repository.inspectCounts(), counts, '只读产生新业务记录');
          assert((await ok('readTask', { taskId: sent.taskId })).messages.length === 1, '重试重复用户消息');
        }
        if (which === '04') {
          const doc = await ok('readDocument', { docId: 't009-a' });
          const version = await ok('readVersion', { versionId: doc.document.activeVersionId });
          assert(version.contentKind === 'builtin', '内置来源类型缺失');
          assert(version.fullText === bodyA, '内置全文被截断或替换');
          assert(version.chunks.length > 1, 'fixture 必须有多块才能证明全文不是摘要');
          for (const chunk of version.chunks) {
            assert(Number.isInteger(chunk.start) && chunk.start >= 0 && chunk.end > chunk.start && chunk.end <= bodyA.length, '范围不是 UTF-16 左闭右开');
            assert(chunk.text === bodyA.slice(chunk.start, chunk.end), '分块定位文字不一致');
          }
          const run = await terminal((await send()).runId);
          assert(run.answer.sources.length > 0, '先证明真实命中，不能以空集合验定位');
          for (const hit of run.answer.sources.filter((h: any) => h.docId === 't009-a')) {
            assert(hit.versionId === version.id, '不是回答当时版本');
            const c = version.chunks.find((x: any) => x.id === hit.chunkId);
            assert(c && c.text === hit.text, '回答块无法定位');
          }
        }
        if (which === '10') {
          const lib = (await ok('listLibraries')).items.find((l: any) => l.id === 't009-lib-a');
          await ok('saveRetrievalConfig', { libraryId: lib.id, expectedRevision: lib.revision, config: { ...lib.config, topK: 1 } });
          for (const kind of ['knowledge', 'device']) {
            const r = await terminal((await send('quick', kind)).runId);
            assert(r.status === 'completed' && r.answer.sources.length > 0, 'A 范围应有命中');
            equal(r.answer.scope, { company: false, projectIds: [A] }, '回答范围错误');
            assert(r.answer.sources.some((h: any) => h.docId === 't009-a'), 'topK 在范围过滤前截断导致 A 丢失');
            assert(r.answer.sources.some((h: any) => h.docId === 't009-company'), '公司资料未跨库合并');
            for (const h of r.answer.sources) assert(['t009-a', 't009-company'].includes(h.docId), 'B 项目来源泄漏');
            assert(!JSON.stringify(r.answer).includes('海鹰独占数据-B-不得泄漏'), '回答内容包含 B 业务数据');
          }
        }
        if (which === '11') {
          for (const kind of ['knowledge', 'device']) {
            const r = await terminal((await send('quick', kind)).runId);
            assert(r.status === 'completed' && r.answer.sources.length === 0 && r.answer.data === null, 'A 无资料却补入 B 来源/分析');
            assert(r.answer.text.trim().length > 0 && !r.answer.text.includes('海鹰独占数据'), '无资料缺提示或泄漏 B');
          }
        }
        if (which === '12') {
          const before = await terminal((await send()).runId);
          assert(before.answer.sources.length === 0, '人工启用前已引用内置待检查资料');
          const enabled = await enable('t009-a');
          const after = await terminal((await send()).runId);
          assert(after.answer.sources.some((h: any) => h.docId === 't009-a' && h.versionId === enabled.document.activeVersionId), '人工启用版本未进入回答');
          equal(before.answer.sources, [], '新回答污染旧空快照');
        }
        if (which === '13') {
          const bytes = new Uint8Array([37,80,68,70,45,49,46,55,10,0,255,128,13,10,69,79,70]);
          const file = new File([bytes], '用户原始材料.pdf', { type: 'application/pdf' });
          const item = (await ok('uploadKnowledge', { libraryId: 't009-lib-a', files: [file] })).items[0];
          assert(item.status === 'pending', '上传未进入待检查');
          const enabled = await enable(item.docId);
          const versionId = enabled.document.activeVersionId;
          for (let pass = 0; pass < 2; pass++) {
            const version = await ok('readVersion', { versionId });
            assert(version.contentKind === 'upload_preview', '上传预览被标为内置/实际全文');
            assert(version.fullText === fixtures.knowledgeV2.uploadText, '预览不应伪称读取 PDF 字节');
            const original = await ok('downloadKnowledgeOriginal', { versionId });
            assert(original.name === file.name && original.type === version.original.type, '原文件元数据被改');
            equal(Array.from(new Uint8Array(await original.blob.arrayBuffer())), Array.from(bytes), '下载原文件字节不同');
            if (pass === 0) await reopen();
          }
          const run = await terminal((await send()).runId);
          const snapshot = await ok('readSources', { answerId: run.answer.id });
          const hit = snapshot.hits.find((h: any) => h.docId === item.docId);
          assert(hit && hit.versionId === versionId && hit.contentKind === 'upload_preview' && hit.text.includes('预设预览'), '回答上传来源类型/版本错误');
        }
        if (which === '14') {
          const initial = await ok('search', { query: '门禁 设备', projectId: A });
          assert(initial.hits.length > 0, '门禁测试必须先命中来源');
          const sent = await send('deep');
          await poll(async () => { await ok('readRun', { runId: sent.runId }); return gates.length; }, n => n > 0, 'execution checkpoint');
          for (const docId of [...new Set(initial.hits.map((h: any) => h.docId))]) {
            const doc = await ok('readDocument', { docId });
            await ok('saveKnowledgeScope', { docId, expectedRevision: doc.document.revision, scope: { company: false, projectIds: [B] } });
          }
          held = false; gates.splice(0).forEach(release => release());
          const r = await terminal(sent.runId);
          assert(r.status === 'failed' && r.error_code === 'SOURCE_UNAVAILABLE' && r.retryable && r.answer === null, '失效来源提交了回答');
          await reopen();
          const task = await ok('readTask', { taskId: sent.taskId });
          assert(task.messages.length === 1 && task.runs[0].answer === null && task.runs[0].error_code === 'SOURCE_UNAVAILABLE', '刷新出现半条成功或丢失用户消息');
        }
        return { executed: which };
      } finally {
        held = false; gates.splice(0).forEach(release => release());
        stageWaiters.forEach(phase => phase.release());
        await repository.close();
        await new Promise<void>((resolve, reject) => { const req = indexedDB.deleteDatabase(name); req.onsuccess = () => resolve(); req.onerror = () => reject(req.error); req.onblocked = () => reject(Error('isolated database still open')); });
      }
    }, which);
    expect(result.executed).toBe(which);
    expect(forbidden, 'V2 must not call models, parsing or business HTTP services').toEqual([]);
  } finally { await context.close(); }
}, 20000);
