import { createV2Services } from '../../src/services/v2';
import { openV2Repository } from '../../src/mocks/v2/repository';
import { defaultV2Fixtures } from '../../src/mocks/v2/fixtures';
import { createV2FaultController } from '../../src/mocks/v2/faults';

// The API below is the T-010 tech-spec contract, not a testing substitute.
// Dynamic DTO assertions let the deliberately red suite collect before implementation.
export async function runOfficeCase(which: string) {
  const fail = (message: string): never => { throw new Error(`T010-${which}: ${message}`); };
  const assert = (value: unknown, message: string) => { if (!value) fail(message); };
  const stable = (v: any): string => JSON.stringify(v, (_k, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
  const equal = (a: unknown, b: unknown, message: string) => assert(stable(a) === stable(b), `${message}\nactual=${stable(a)}\nexpected=${stable(b)}`);
  const id = () => crypto.randomUUID();
  const fixtures = structuredClone(defaultV2Fixtures);
  const expertId = fixtures.experts.find(e => e.name === '知识与办公助手')!.id;
  const databaseName = `t010-${which}-${id()}`;
  let repository = await openV2Repository({ databaseName });
  const others: typeof repository[] = [];
  const faults = createV2FaultController();
  const clock = { now: () => Date.now(), sleep: async () => {} };
  let service: any = createV2Services({ repository, fixtures, faults, clock });
  const invoke = async (method: string, input: any = {}, target = service) => {
    assert(typeof target[method] === 'function', `未实现正式 V2Services.${method}`);
    const p = { requestId: id(), ...input };
    const response = await target[method](p);
    assert(response && response.request_id === p.requestId && response.metadata?.simulation === true, `${method} 响应关联/示例标记错误`);
    assert(typeof response.timestamp === 'string' && Number.isFinite(Date.parse(response.timestamp)), `${method} 时间不是ISO时间`);
    return response;
  };
  const ok = async (method: string, input: any = {}, target = service): Promise<any> => {
    const r = await invoke(method, input, target);
    assert(r.success === true && r.data !== null && r.error === null && r.error_code === null, `${method} 应成功: ${stable(r)}`);
    return r.data;
  };
  const bad = async (method: string, input: any, code: string, target = service) => {
    const r = await invoke(method, input, target);
    assert(r.success === false && r.data === null && r.error?.code === code && r.error_code === code && !!r.error.message, `${method} 应拒绝 ${code}: ${stable(r)}`);
  };
  const terminal = async (runId: string) => {
    const deadline = performance.now() + 8000;
    while (performance.now() < deadline) {
      const run = await ok('readRun', { runId });
      if (run.status !== 'processing') return run;
    }
    return fail('运行状态等待超时');
  };
  const send = async (text: string, taskId?: string, extra: any = {}) => {
    const draft = taskId ? (await ok('readTask', { taskId })).draft : await ok('createDraft', { expertId, mode: 'quick' });
    const sent = await ok('send', { draftId: draft.id, expectedRevision: draft.revision, ...(taskId ? { taskId } : {}), text, expertId, mode: 'quick', attachmentIds: [], ...extra });
    const run = await terminal(sent.runId);
    assert(run.status === 'completed' && run.answer, '发送应有完整回答');
    return { ...sent, run };
  };
  const task = async () => (await send('办公测试：请选择示例')).taskId;
  const read = (itemId: string, target = service) => ok('readOfficeAction', { itemId }, target);
  const create = async (scenario: string, fields: any = {}, taskId?: string) => ok('createOfficeAction', { taskId: taskId ?? await task(), scenario, fields });
  const update = (action: any, patch: any, extra: any = {}, target = service) => ok('updateOfficeAction', { itemId: action.id, expectedRevision: action.revision, patch, ...extra }, target);
  const confirm = (action: any, extra: any = {}, target = service) => ok('confirmOfficeAction', { itemId: action.id, expectedRevision: action.confirmationRevision, ...extra }, target);
  const cancel = (action: any, extra: any = {}) => ok('cancelOfficeAction', { itemId: action.id, expectedRevision: action.revision, ...extra });
  const fields: Record<string, any> = {
    material: { materialName: '显示器', quantity: 1, purpose: '办公' },
    onboarding: { employeeName: '张三', startDate: '2026-12-07' },
    policy: { topic: '考勤制度' },
    permission: { systemName: '财务系统', permission: '报表只读', reason: '月报核对' },
    memory: { computerModel: 'ThinkPad T14', currentMemoryGB: 8, targetMemoryGB: 16, purpose: '开发环境' },
    meeting: { date: '2026-12-08', startTime: '09:00', endTime: '10:00', attendees: 4, location: '北京 3 楼会议室' },
  };
  const pending = (a: any) => {
    assert(a.state === 'awaiting_confirmation' && a.receipt === null && a.result === null, '信息齐全必须只待确认且无结果/编号');
    assert(a.confirmationRevision === a.revision && Number.isInteger(a.revision) && a.revision > 0, '确认令牌不是当前版本');
    equal(a.missingFields, [], '完整事项仍缺字段');
  };
  const completed = (a: any, kind: 'query' | 'receipt') => {
    assert(a.state === 'completed' && a.result?.kind === kind && typeof a.result.text === 'string' && a.result.text.trim(), '缺场景完成结果');
    assert(a.simulation === true, '丢失示例标记');
    assert(kind === 'query' ? a.receipt === null && a.confirmationRevision === null : typeof a.receipt === 'string' && a.receipt.length > 0, '查询/办理编号或令牌边界错误');
  };
  const mutation = (m: any, kind?: string) => {
    assert(m.action?.id && m.event?.id && m.event.itemId === m.action.id && m.event.taskId === m.action.taskId, '事项/事件未关联');
    if (kind) assert(m.event.kind === kind, `事件应为${kind}`);
    equal(m.event.snapshot, m.action, '事项与消息事件快照不一致');
  };
  const snapshot = async (action: any) => ({ action: await read(action.id), task: await ok('readTask', { taskId: action.taskId }), counts: await repository.inspectCounts() });
  const reopen = async () => {
    await repository.close();
    repository = await openV2Repository({ databaseName });
    service = createV2Services({ repository, fixtures, faults, clock });
  };
  try {
    // Seed opaque pre-existing ticket sentinels, NOT office outcomes. A constant
    // zero counter or destructive office write must not pass the no-ticket check.
    await repository.transact(s => {
      (s as any).tickets = { sentinel: { id: 'sentinel', marker: 'existing-device-ticket' } };
      (s as any).ticketEvents = { sentinel: { id: 'sentinel', marker: 'existing-device-history' } };
    });
    const ticketSnapshot = { tickets: (await repository.read() as any).tickets, ticketEvents: (await repository.read() as any).ticketEvents };

    if (which === '01') {
      const first = await send('帮我申请一台显示器');
      assert(first.run.answer.officeActionId, '首轮未关联办公事项');
      const a = await read(first.run.answer.officeActionId);
      equal(a.fields, { materialName: '显示器', quantity: 1, purpose: null }, '一台显示器原话抽取错误');
      equal(a.missingFields, ['purpose'], '只应缺用途');
      assert(a.state === 'collecting' && a.receipt === null && a.result === null && a.confirmationRevision === null, '缺字段不能办理');
      await bad('confirmOfficeAction', { itemId: a.id, expectedRevision: a.revision }, 'INVALID_STATE');
      const second = await send('办公', first.taskId);
      assert(second.run.answer.officeActionId === a.id, '补用途创建了第二个事项');
      const b = await read(a.id); pending(b); equal(b.fields, fields.material, '用途未补齐');
      const history = await ok('readTask', { taskId: first.taskId });
      equal(history.messages.map((m: any) => m.text), ['帮我申请一台显示器', '办公'], '多轮消息丢失');
      assert(history.officeActions.length === 1 && history.officeEvents.length === 2, '补充未复用事项或缺事件');
    }
    if (which === '02') {
      const { action: a } = await create('material', fields.material); pending(a);
      const m = await update(a, { quantity: 2 }); mutation(m, 'updated'); pending(m.action);
      assert(m.action.revision === a.revision + 1, '实际修改必须递增版本');
      const before = await snapshot(m.action);
      await bad('confirmOfficeAction', { itemId: a.id, expectedRevision: a.confirmationRevision }, 'REVISION_CONFLICT');
      equal(await snapshot(m.action), before, '旧确认产生副作用');
      const first = await confirm(m.action); mutation(first, 'completed'); completed(first.action, 'receipt');
      assert(first.action.fields.quantity === 2 && first.action.revision === m.action.revision + 1, '确认错误版本/字段');
      const once = await snapshot(first.action);
      equal(await confirm(m.action), first, '新requestId重复确认不是原结果');
      equal(await snapshot(first.action), once, '重复确认多写一笔');
      assert(once.counts.officeReceipts === 1 && once.counts.officeEvents === 3, '成功数量或事件不唯一');
      equal(once.task.officeEvents.map((e: any) => [e.kind, e.snapshot.fields.quantity, e.snapshot.receipt !== null]), [['created', 1, false], ['updated', 2, false], ['completed', 2, true]], '旧事件快照被当前值覆盖/时序错误');
    }
    if (which === '03') {
      for (const input of [{ materialName: '显示器', quantity: 1 }, fields.material]) {
        const { action: a } = await create('material', input);
        const m = await cancel(a); mutation(m, 'cancelled');
        assert(m.action.state === 'cancelled' && m.action.receipt === null && m.action.result === null && m.action.confirmationRevision === null && m.action.cancelledFromRevision === a.revision, '取消仍有办理结果/错误版本');
        const before = await snapshot(m.action);
        equal(await cancel(a), m, '原取消版本新键未幂等');
        equal(await cancel(m.action), m, '当前取消版本新键未幂等');
        await bad('confirmOfficeAction', { itemId: a.id, expectedRevision: a.confirmationRevision ?? a.revision }, 'INVALID_STATE');
        await bad('updateOfficeAction', { itemId: a.id, expectedRevision: m.action.revision, patch: { purpose: '重新办理' } }, 'INVALID_STATE');
        equal(await snapshot(m.action), before, '取消后的非法动作改写历史');
      }
    }
    if (which === '04') {
      const options = await ok('listOptions');
      for (const expert of fixtures.experts) assert(options.scenarios.filter((s: any) => s.expertId === expert.id && s.recommendation !== false).length === 5, '新办公选择破坏首页每专家5条推荐');
      const choices = options.scenarios.filter((s: any) => s.kind === 'office' && s.recommendation === false);
      equal(choices.map((s: any) => s.officeScenario).sort(), Object.keys(fields).sort(), '六类办公选择缺失/重复');
      const receipts = new Set();
      for (const scenario of ['material', 'permission', 'memory', 'meeting']) {
        const choice = choices.find((s: any) => s.officeScenario === scenario);
        const sent = await send(choice.prompt, undefined, { scenarioId: choice.id });
        assert(sent.run.answer.officeActionId && sent.run.answer.retrieval.kind === 'none' && sent.run.answer.data === null, '办公选项回答未关联事项/误作知识');
        assert((await ok('readSources', { answerId: sent.run.answer.id })).kind === 'none', '办公伪造知识来源');
        const empty = await read(sent.run.answer.officeActionId);
        assert(empty.sourceRunId === sent.runId, 'send创建未保存sourceRunId');
        const m = await update(empty, fields[scenario]); mutation(m, 'updated'); pending(m.action);
        equal(m.action.fields, fields[scenario], '完整场景字段被改写');
        const done = await confirm(m.action); mutation(done, 'completed'); completed(done.action, 'receipt');
        assert(done.action.scenario === scenario, '结果串场景');
        equal(done.action.fields, fields[scenario], '办理结果丢字段');
        receipts.add(done.action.receipt);
      }
      assert(receipts.size === 4 && (await repository.inspectCounts()).officeReceipts === 4, '四个独立事项编号不唯一');
    }
    if (which === '05') {
      const choices = (await ok('listOptions')).scenarios.filter((s: any) => s.kind === 'office' && s.recommendation === false);
      for (const scenario of ['onboarding', 'policy']) {
        const choice = choices.find((s: any) => s.officeScenario === scenario);
        assert(choice, '缺只读办公选择：' + scenario);
        const sent = await send(choice.prompt, undefined, { scenarioId: choice.id });
        assert(sent.run.answer.officeActionId && sent.run.answer.retrieval.kind === 'none', '办公查询被误路由知识');
        const a = await read(sent.run.answer.officeActionId);
        assert(a.state === 'collecting' && a.receipt === null && a.result === null, '空查询未追问');
        equal([...a.missingFields].sort(), Object.keys(fields[scenario]).sort(), '查询缺字段不全');
        const m = await update(a, fields[scenario]); mutation(m, 'updated'); completed(m.action, 'query');
        equal(m.action.fields, fields[scenario], '查询字段不对应输入');
        for (const value of Object.values(fields[scenario])) assert(m.action.result.text.includes(String(value)), '查询结果没有用户输入的主题/姓名日期');
        const before = await snapshot(m.action);
        await bad('confirmOfficeAction', { itemId: a.id, expectedRevision: m.action.revision }, 'INVALID_STATE');
        equal(await snapshot(m.action), before, '查询被确认为办理');
        const direct = await create(scenario, fields[scenario]); mutation(direct, 'created'); completed(direct.action, 'query');
      }
      assert((await repository.inspectCounts()).officeReceipts === 0, '查询生成了办理编号');
    }
    if (which === '06') {
      const invalid: Record<string, any[]> = {
        material: [{ quantity: 0 }, { quantity: -1 }, { quantity: 1.5 }, { quantity: '1' }, { materialName: 42 }],
        onboarding: [{ startDate: '2026-02-30' }, { startDate: '2026-2-01' }, { employeeName: 5 }],
        policy: [{ topic: ['考勤制度'] }],
        permission: [{ permission: false }, { reason: 1 }],
        memory: [{ currentMemoryGB: 0 }, { targetMemoryGB: -1 }, { currentMemoryGB: Infinity }, { targetMemoryGB: NaN }, { targetMemoryGB: '16' }],
        meeting: [{ attendees: 0 }, { attendees: 1.2 }, { date: '2026-02-30' }, { startTime: '24:00' }, { endTime: '09:60' }, { endTime: '09:00' }, { endTime: '08:59' }],
      };
      for (const [scenario, patches] of Object.entries(invalid)) {
        for (const patch of patches) {
          // Queries with complete fields are terminal; use create to validate them.
          if (['onboarding', 'policy'].includes(scenario)) {
            const taskId = await task(), before = await repository.inspectCounts();
            await bad('createOfficeAction', { taskId, scenario, fields: { ...fields[scenario], ...patch } }, 'VALIDATION');
            equal(await repository.inspectCounts(), before, '非法查询创建半条事项');
          } else {
            const { action: a } = await create(scenario, fields[scenario]);
            const before = await snapshot(a);
            await bad('updateOfficeAction', { itemId: a.id, expectedRevision: a.revision, patch }, 'VALIDATION');
            equal(await snapshot(a), before, `非法${scenario}字段覆盖原值`);
          }
        }
      }
      for (const [scenario, input] of Object.entries(fields)) {
        const cleared = Object.fromEntries(Object.keys(input).map(k => [k, null]));
        const { action: a } = await create(scenario, cleared);
        assert(a.state === 'collecting' && a.confirmationRevision === null, '空字段不得查询/确认');
        equal([...a.missingFields].sort(), Object.keys(input).sort(), '未列齐必填缺失');
      }
      const legal = { ...fields.memory, currentMemoryGB: 0.5, targetMemoryGB: 0.5 };
      pending((await create('memory', legal)).action); // no invented target>current rule
      pending((await create('meeting', { ...fields.meeting, date: '2028-02-29', startTime: '00:00', endTime: '00:01', attendees: 1 })).action);
      const blank = (await create('material', { ...fields.material, purpose: '   ' })).action;
      assert(blank.fields.purpose === null && blank.state === 'collecting', '空白用途未归一为缺失');
    }
    if (which === '07') {
      const first = await create('material', { ...fields.material, purpose: '  办公  ' });
      equal(first.action.fields, fields.material, '文字没有trim');
      const m = await update(first.action, { quantity: 2, purpose: undefined }); mutation(m, 'updated');
      equal(m.action.fields, { ...fields.material, quantity: 2 }, 'patch省略/undefined覆盖其他字段');
      const before = await snapshot(m.action);
      equal(await update(m.action, {}), m, '空patch不返回现存结果');
      equal(await update(m.action, { purpose: '办公', quantity: 2 }), m, '相同值仍产生事件');
      equal(await snapshot(m.action), before, '无变化更新写业务状态');
      for (const patch of [{ unknown: 'x' }, { employeeName: '张三' }]) {
        await bad('updateOfficeAction', { itemId: m.action.id, expectedRevision: m.action.revision, patch }, 'VALIDATION');
        equal(await snapshot(m.action), before, '未知/异场景字段被接受');
      }
      const cleared = await update(m.action, { purpose: null });
      assert(cleared.action.state === 'collecting' && cleared.action.confirmationRevision === null && cleared.action.fields.purpose === null, '清空未撤销确认');
      await bad('confirmOfficeAction', { itemId: m.action.id, expectedRevision: m.action.confirmationRevision }, 'REVISION_CONFLICT');
      pending((await update(cleared.action, { purpose: '办公' })).action);
    }
    if (which === '08') {
      const taskId = await task();
      const p = { requestId: id(), taskId, scenario: 'material', fields: fields.material };
      const created = await ok('createOfficeAction', p), c = await snapshot(created.action);
      equal(await ok('createOfficeAction', p), created, '重复创建不是原结果');
      equal(await ok('createOfficeAction', { fields: { purpose: '办公', quantity: 1, materialName: '显示器' }, scenario: p.scenario, taskId: p.taskId, requestId: p.requestId }), created, '对象键顺序影响幂等');
      await bad('createOfficeAction', { ...p, fields: { ...p.fields, quantity: 2 } }, 'VALIDATION');
      equal(await snapshot(created.action), c, '创建幂等破坏状态');
      const u = { requestId: id(), itemId: created.action.id, expectedRevision: created.action.revision, patch: { quantity: 2 } };
      const updated = await ok('updateOfficeAction', u), us = await snapshot(updated.action);
      equal(await ok('updateOfficeAction', u), updated, '更新同键应先幂等再revision');
      equal(await ok('updateOfficeAction', { ...u, patch: { quantity: 2, purpose: undefined } }), updated, 'undefined与省略未按同参处理');
      await bad('updateOfficeAction', { ...u, patch: { quantity: 3 } }, 'VALIDATION');
      equal(await snapshot(updated.action), us, '更新异参写入');
      const f = { requestId: id(), itemId: updated.action.id, expectedRevision: updated.action.confirmationRevision };
      const done = await ok('confirmOfficeAction', f), ds = await snapshot(done.action);
      equal(await ok('confirmOfficeAction', f), done, '确认同键不幂等');
      await bad('cancelOfficeAction', f, 'VALIDATION');
      await bad('confirmOfficeAction', { ...f, expectedRevision: f.expectedRevision + 1 }, 'VALIDATION');
      equal(await snapshot(done.action), ds, '确认异参写入');
      const a = (await create('material', fields.material)).action;
      const x = { requestId: id(), itemId: a.id, expectedRevision: a.revision };
      const cancelled = await ok('cancelOfficeAction', x), xs = await snapshot(cancelled.action);
      equal(await ok('cancelOfficeAction', x), cancelled, '取消同键不幂等');
      await bad('cancelOfficeAction', { ...x, expectedRevision: a.revision + 1 }, 'VALIDATION');
      equal(await snapshot(cancelled.action), xs, '取消异参写入');
    }
    if (which === '09') {
      const a = (await create('material', fields.material)).action;
      const second = await openV2Repository({ databaseName }); others.push(second);
      const remote: any = createV2Services({ repository: second, fixtures, clock });
      const stale = await read(a.id, remote);
      const changed = await update(a, { quantity: 2 });
      const before = await snapshot(changed.action);
      await bad('updateOfficeAction', { itemId: a.id, expectedRevision: stale.revision, patch: { purpose: '旧用途' } }, 'REVISION_CONFLICT', remote);
      await bad('confirmOfficeAction', { itemId: a.id, expectedRevision: stale.confirmationRevision }, 'REVISION_CONFLICT', remote);
      await bad('cancelOfficeAction', { itemId: a.id, expectedRevision: stale.revision }, 'REVISION_CONFLICT', remote);
      equal(await snapshot(changed.action), before, '陈旧连接覆盖最新内容');
      const fresh = await read(a.id, remote);
      const [left, right] = await Promise.all([confirm(fresh), confirm(fresh, {}, remote)]);
      equal(left, right, '并发重确认生成多个结果');
      assert((await repository.inspectCounts()).officeReceipts === 1, '并发办理不唯一');
      const race = (await create('material', fields.material)).action;
      const results = await Promise.all([
        invoke('confirmOfficeAction', { itemId: race.id, expectedRevision: race.confirmationRevision }),
        invoke('cancelOfficeAction', { itemId: race.id, expectedRevision: race.revision }, remote),
      ]);
      assert(results.filter(r => r.success).length === 1 && results.filter(r => r.error_code === 'INVALID_STATE').length === 1, '确认取消竞争没有唯一终态');
      const final = await read(race.id), history = await ok('readTask', { taskId: race.taskId });
      assert(['completed', 'cancelled'].includes(final.state) && history.officeEvents.length === 2, '确认取消竞争生成两个终态事件');
      assert(final.state === 'completed' ? !!final.receipt : final.receipt === null, '竞争终态结果不一致');
    }
    if (which === '10' || which === '11') {
      const error = which === '10' ? 'OperationError' : 'QuotaExceededError';
      const code = which === '10' ? 'INVALID_STATE' : 'STORAGE_FULL';
      for (const method of ['createOfficeAction', 'updateOfficeAction', 'confirmOfficeAction', 'cancelOfficeAction']) {
        const a = (await create('material', fields.material)).action;
        const input: any = method === 'createOfficeAction' ? { taskId: a.taskId, scenario: 'meeting', fields: fields.meeting }
          : { itemId: a.id, expectedRevision: a.revision, ...(method === 'updateOfficeAction' ? { patch: { quantity: 2 } } : {}) };
        input.requestId = id();
        const before = await snapshot(a);
        faults.failNext({ requestId: input.requestId, point: 'beforeCommit', error });
        // An unrelated readonly request must not consume the armed request fault.
        equal(await read(a.id), a, '故障污染其他请求');
        await bad(method, input, code);
        equal(await snapshot(a), before, `${method} abort留下半条结果`);
        const second = await openV2Repository({ databaseName }); others.push(second);
        const external: any = createV2Services({ repository: second, fixtures, clock });
        equal(await read(a.id, external), before.action, '第二连接看到失败写入');
        equal(await ok('readTask', { taskId: a.taskId }, external), before.task, '第二连接看到半条事件');
        await reopen();
        equal(await snapshot(a), before, '重开库出现失败成功态');
        const retried = await ok(method, input); mutation(retried);
        equal(await ok(method, input), retried, '失败后重试又重复写入');
        if (method === 'confirmOfficeAction') completed(retried.action, 'receipt');
      }
    }
    if (which === '12') {
      const a = (await create('material', fields.material)).action;
      const b = (await create('meeting', { date: fields.meeting.date })).action;
      const bSnapshot = await snapshot(b);
      const done = await confirm(a); completed(done.action, 'receipt');
      equal(await ok('readTask', { taskId: b.taskId }), bSnapshot.task, 'A办理污染B');
      const historyA = await ok('readTask', { taskId: a.taskId });
      const historyB = await ok('readTask', { taskId: b.taskId });
      await reopen();
      const before = await repository.inspectCounts();
      equal(await ok('readTask', { taskId: a.taskId }), historyA, 'A刷新历史变化');
      equal(await ok('readTask', { taskId: b.taskId }), historyB, 'B待补充刷新丢失');
      equal(await read(a.id), done.action, '成功字段/编号/结果刷新不一致');
      equal(await confirm(a), done, '重建工厂后重确认不幂等');
      equal(await repository.inspectCounts(), before, '读取/重确认新增记录');
      assert(historyA.officeActions.length === 1 && historyA.officeActions[0].id === a.id && historyA.officeEvents.every((e: any) => e.taskId === a.taskId), '历史跨任务混入');
      pending((await update(await read(b.id), fields.meeting)).action);
    }
    if (which === '13') {
      for (const text of ['帮我安排一个未定义的事情', '申请量子传送服务']) {
        const before = await repository.inspectCounts(), sent = await send(text);
        assert(!sent.run.answer.officeActionId && sent.run.answer.data === null && /场景|示例|推荐/.test(sent.run.answer.text), '未知文字未给场景选择/编造结果');
        assert((await repository.inspectCounts()).officeActions === before.officeActions, '未知文字生成办公事项');
      }
      for (const text of ['入职流程查询', '考勤制度查询', '系统权限申请流程是什么']) {
        const before = await repository.inspectCounts(), sent = await send(text);
        assert(sent.run.answer.retrieval.kind === 'knowledge' && !sent.run.answer.officeActionId, '知识问答被路由成办理');
        assert((await repository.inspectCounts()).officeActions === before.officeActions, '知识问答创建办公事项');
      }
    }
    if (which === '14') {
      const first = await send('帮我申请一台显示器');
      assert(first.run.answer.officeActionId, '明确申请没有办公项');
      const a = await read(first.run.answer.officeActionId);
      const b = (await create('material', { materialName: '键盘', quantity: 1 }, first.taskId)).action;
      const beforeAmbiguous = await ok('readTask', { taskId: first.taskId });
      const unclear = await send('办公', first.taskId);
      assert(!unclear.run.answer.officeActionId && unclear.run.answer.data === null, '多事项时自动猜了用途归属');
      equal((await ok('readTask', { taskId: first.taskId })).officeActions, beforeAmbiguous.officeActions, '歧义消息修改了事项');
      const patched = await send('用途：办公', first.taskId, { office: { itemId: a.id, expectedRevision: a.revision, patch: { purpose: '办公' } } });
      assert(patched.run.answer.officeActionId === a.id, '显式office补充关联错误');
      const ready = await read(a.id); pending(ready); equal(await read(b.id), b, '显式补充改了另一事项');
      const unchanged = await snapshot(ready);
      const typedConfirm = await send('确认', first.taskId);
      assert(!typedConfirm.run.answer.officeActionId && (await read(a.id)).receipt === null, '文字确认绕过确认卡');
      equal((await snapshot(ready)).action, unchanged.action, '模糊确认修改事项');
      const newScene = await send('帮我预订会议室', first.taskId);
      assert(newScene.run.answer.officeActionId && ![a.id, b.id].includes(newScene.run.answer.officeActionId), '明确新场景误补旧事项');
      assert((await read(newScene.run.answer.officeActionId)).scenario === 'meeting', '新场景不匹配');
      // Explicit ownership/revision/field checks happen BEFORE message persistence.
      const foreign = (await create('material', fields.material)).action;
      for (const [office, code] of [
        [{ itemId: foreign.id, expectedRevision: foreign.revision, patch: { quantity: 2 } }, 'VALIDATION'],
        [{ itemId: ready.id, expectedRevision: a.revision, patch: { quantity: 2 } }, 'REVISION_CONFLICT'],
        [{ itemId: ready.id, expectedRevision: ready.revision, patch: { quantity: 0 } }, 'VALIDATION'],
      ] as const) {
        const h = await ok('readTask', { taskId: first.taskId }), counts = await repository.inspectCounts();
        await bad('send', { draftId: h.draft.id, expectedRevision: h.draft.revision, taskId: first.taskId, text: '修改申请', expertId, mode: 'quick', attachmentIds: [], office }, code);
        equal(await repository.inspectCounts(), counts, '非法office.send留下用户消息或事项');
        equal(await ok('readTask', { taskId: first.taskId }), h, '非法office.send改写历史');
      }
      const done = await confirm(ready);
      const after = await send('办公', first.taskId);
      assert(!after.run.answer.officeActionId, '结束后/多待办把模糊用途再次办理');
      equal(await read(a.id), done.action, '成功事项被后续用途改写');
    }
    if (which === '15') {
      const a = (await create('material', fields.material)).action;
      const before = await snapshot(a);
      await bad('readOfficeAction', { itemId: 'not-an-item' }, 'NOT_FOUND');
      await bad('createOfficeAction', { taskId: 'not-a-task', scenario: 'material', fields: fields.material }, 'NOT_FOUND');
      await bad('createOfficeAction', { taskId: a.taskId, scenario: 'invented', fields: {} }, 'VALIDATION');
      await bad('updateOfficeAction', { itemId: a.id, patch: { purpose: 'x' } }, 'REVISION_CONFLICT');
      await bad('cancelOfficeAction', { itemId: a.id }, 'REVISION_CONFLICT');
      await bad('confirmOfficeAction', { itemId: a.id }, 'REVISION_CONFLICT');
      await bad('confirmOfficeAction', { itemId: a.id, expectedRevision: a.confirmationRevision + 10 }, 'REVISION_CONFLICT');
      equal(await snapshot(a), before, '非法对象/令牌污染数据');
      const done = await confirm(a);
      const after = await snapshot(done.action);
      await bad('updateOfficeAction', { itemId: a.id, expectedRevision: done.action.revision, patch: { quantity: 5 } }, 'INVALID_STATE');
      await bad('cancelOfficeAction', { itemId: a.id, expectedRevision: done.action.revision }, 'INVALID_STATE');
      await bad('confirmOfficeAction', { itemId: a.id, expectedRevision: done.action.revision }, 'REVISION_CONFLICT');
      equal(await snapshot(a), after, '已办理终态被修改');
    }
    if (which === '16') {
      const old = await send('考勤制度查询');
      const oldHistory = await ok('readTask', { taskId: old.taskId });
      const placeholder = await send('旧办公占位');
      // A historical input fixture, not fabricated new office success. Strip only
      // the newly introduced keys to exercise loading an actual T009-shaped state.
      await repository.transact(s => {
        delete (s as any).officeActions; delete (s as any).officeEvents;
        for (const r of Object.values(s.runs)) if (r.answer) delete (r.answer as any).officeActionId;
        s.runs[placeholder.runId].answer!.text = '办公办理暂未开放，当前没有提交申请或预订。';
      });
      await reopen();
      const loaded = await ok('readTask', { taskId: old.taskId });
      equal(loaded.messages, oldHistory.messages, '旧消息丢失'); equal(loaded.draft, oldHistory.draft, '旧草稿丢失');
      equal(loaded.runs, oldHistory.runs, '旧回答/来源变化');
      equal(loaded.officeActions, [], '旧历史编造事项'); equal(loaded.officeEvents, [], '旧历史编造办理事件');
      const source = await ok('readSources', { answerId: old.run.answer.id });
      assert(source.kind === 'knowledge', '旧知识来源被办公迁移覆盖');
      const oldOffice = await ok('readTask', { taskId: placeholder.taskId });
      assert(oldOffice.runs[0].answer.text === '办公办理暂未开放，当前没有提交申请或预订。' && !oldOffice.runs[0].answer.officeActionId, '旧占位被改为已办理');
      equal(oldOffice.officeActions, [], '旧占位编造办理事项');
      const before = await repository.inspectCounts();
      await ok('readTask', { taskId: old.taskId });
      equal(await repository.inspectCounts(), before, '兼容读取生成记录');
    }
    if (which === '17') {
      const waitGate = async (gate: Promise<void>) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try { await Promise.race([gate, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('compose事件超时')), 8000); })]); }
        finally { clearTimeout(timer); }
      };
      for (const error of ['OperationError', 'QuotaExceededError'] as const) {
        let arrive!: () => void, release!: () => void, hold = true;
        const reached = new Promise<void>(resolve => { arrive = resolve; });
        const gate = new Promise<void>(resolve => { release = resolve; });
        service = createV2Services({ repository, fixtures, faults, clock, runProgress: { beforeStage: async ({ stageId }) => {
          if (stageId === 'compose' && hold) { hold = false; arrive(); await gate; }
        } } });
        const draft = await ok('createDraft', { expertId, mode: 'quick' });
        const requestId = id();
        const sent = await ok('send', { requestId, draftId: draft.id, expectedRevision: draft.revision, text: '帮我申请一台显示器', expertId, mode: 'quick', attachmentIds: [] });
        await waitGate(reached);
        const before = await repository.inspectCounts();
        // send's initial task/message transaction is already committed. Only its
        // compose write is aborted; user messages must remain retryable.
        faults.failNext({ requestId, point: 'beforeCommit', error });
        release();
        const failed = await terminal(sent.runId);
        assert(failed.status === 'failed' && failed.retryable && failed.answer === null && failed.error_code === (error === 'QuotaExceededError' ? 'STORAGE_FULL' : 'INVALID_STATE'), '完成事务失败未封口为可重试失败');
        equal(await repository.inspectCounts(), before, 'compose abort留下办公事项/事件/编号');
        const h = await ok('readTask', { taskId: sent.taskId });
        assert(h.messages.length === 1 && h.messages[0].text === '帮我申请一台显示器' && h.runs[0].answer === null, '失败丢用户消息或留下成功回答');
        equal(h.officeActions, [], 'compose失败留下事项'); equal(h.officeEvents, [], 'compose失败留下事件');
        const retry = await ok('retryRun', { runId: sent.runId, expectedRevision: failed.revision });
        const recovered = await terminal(retry.runId);
        assert(recovered.status === 'completed' && recovered.answer?.officeActionId, '故障未能恢复成待补充');
        const after = await ok('readTask', { taskId: sent.taskId });
        assert(after.officeActions.length === 1 && after.officeEvents.length === 1 && after.messages.length === 1 && after.runs.length === 1, '重试造成重复事项/事件/消息');
        assert(after.officeActions[0].receipt === null, '重试自动办理');
      }
      // Existing runBeforeComplete remains BEFORE any office mutation.
      service = createV2Services({ repository, fixtures, faults, clock });
      const draft = await ok('createDraft', { expertId, mode: 'quick' }), requestId = id();
      faults.failNext({ requestId, point: 'runBeforeComplete', error: 'OperationError' });
      const sent = await ok('send', { requestId, draftId: draft.id, expectedRevision: draft.revision, text: '帮我申请一台显示器', expertId, mode: 'quick', attachmentIds: [] });
      const run = await terminal(sent.runId), history = await ok('readTask', { taskId: sent.taskId });
      assert(run.status === 'failed' && run.answer === null, '运行完成故障仍保存回答');
      equal(history.officeActions, [], '运行故障写了事项'); equal(history.officeEvents, [], '运行故障写了事件');

      // send preflight is not enough: a second editor can change the action
      // while compose is suspended; the late run must not overwrite that edit.
      const a = (await create('material', fields.material)).action;
      let arrive!: () => void, release!: () => void, hold = true;
      const reached = new Promise<void>(resolve => { arrive = resolve; });
      const gate = new Promise<void>(resolve => { release = resolve; });
      service = createV2Services({ repository, fixtures, faults, clock, runProgress: { beforeStage: async ({ stageId }) => {
        if (stageId === 'compose' && hold) { hold = false; arrive(); await gate; }
      } } });
      const existing = await ok('readTask', { taskId: a.taskId });
      const pendingSend = await ok('send', { draftId: existing.draft.id, expectedRevision: existing.draft.revision, taskId: a.taskId, text: '数量改为2', expertId, mode: 'quick', attachmentIds: [], office: { itemId: a.id, expectedRevision: a.revision, patch: { quantity: 2 } } });
      await waitGate(reached);
      const changed = await update(a, { quantity: 3 });
      const events = (await ok('readTask', { taskId: a.taskId })).officeEvents;
      release();
      const conflict = await terminal(pendingSend.runId);
      assert(conflict.status === 'failed' && conflict.error_code === 'REVISION_CONFLICT' && conflict.retryable && conflict.answer === null, 'compose未二次校验办公版本');
      equal(await read(a.id), changed.action, '迟到结果覆盖了新数量');
      equal((await ok('readTask', { taskId: a.taskId })).officeEvents, events, '版本冲突留下办公事件');
      const staleRetry = await ok('retryRun', { runId: conflict.id, expectedRevision: conflict.revision });
      assert((await terminal(staleRetry.runId)).error_code === 'REVISION_CONFLICT', '重试偷偷套用新版本');
      equal(await read(a.id), changed.action, '旧显式补充重试覆盖最新值');
    }
    const final = await repository.inspectCounts();
    assert(final.tickets === 1 && final.ticketEvents === 1, '工单计数缺失/恒为0/办公写了工单');
    const state: any = await repository.read();
    equal({ tickets: state.tickets, ticketEvents: state.ticketEvents }, ticketSnapshot, '办公操作改写已有设备工单或时间线');
    for (const key of ['officeActions', 'officeEvents', 'officeReceipts']) assert(Number.isInteger(final[key]) && final[key] >= 0, `缺少可观察${key}计数`);
    return { ok: true, which, counts: final };
  } catch (error) {
    return { ok: false, which, error: error instanceof Error ? error.stack : String(error) };
  } finally {
    for (const other of others) await other.close();
    await repository.close();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(databaseName);
      request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('隔离测试库未释放连接'));
    });
  }
}
