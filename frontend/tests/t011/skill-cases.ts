import { createV2Services } from '../../src/services/v2';
import { openV2Repository } from '../../src/mocks/v2/repository';
import { defaultV2Fixtures } from '../../src/mocks/v2/fixtures';
import { createV2FaultController } from '../../src/mocks/v2/faults';

const RAW = '---\nname: "设备巡检测试"\ndescription: "检查后记录，不执行脚本"\nx-owner: "保留值" # 保留注释\n---\n\n## 执行指引\n先记录设备编号，再输出检查清单。\n\n## 自定义章节\n原样保留 **附加说明** 与 [模板](references/模板.txt)。\n';
const NAMES = ['入职跟踪','物料申请','内存适配申请','系统权限申请','会议室预订','设备异常与故障分析','告警排查','排障 SOP 生成','运维与分析报告生成'];
const MIB = 1048576;
type Harness = { phase: string; databaseName: string; manifest: Record<string, any> };

// Deliberately dynamic until the separately confirmed T-011 DTOs are implemented.
// Every call below asserts observable business results, not implementation internals.
export async function runSkillCase(which: string, env: Harness) {
  const fail = (message: string): never => { throw new Error(`T011-${which}: ${message}`); };
  const assert = (value: unknown, message: string) => { if (!value) fail(message); };
  const stable = (v: any) => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x);
  const equal = (actual: any, expected: any, label: string) => assert(stable(actual) === stable(expected), `${label}\nactual=${stable(actual)}\nexpected=${stable(expected)}`);
  const id = () => crypto.randomUUID();
  const fixtures: any = structuredClone(defaultV2Fixtures);
  let repository = await openV2Repository({ databaseName: env.databaseName });
  const others: typeof repository[] = [];
  const faults = createV2FaultController();
  const clock = { now: () => Date.now(), sleep: async () => {} };
  let service: any = createV2Services({ repository, fixtures, faults, clock });
  const invoke = async (method: string, params: any = {}, target = service) => {
    const input = { requestId: id(), ...params };
    assert(typeof target[method] === 'function', `尚未实现正式服务 ${method}`);
    const r = await target[method](input);
    assert(r.request_id === input.requestId && r.metadata?.simulation === true, `${method} 请求关联或模拟信封错误`);
    assert(typeof r.timestamp === 'string' && Number.isFinite(Date.parse(r.timestamp)), `${method} 时间非法`);
    return r;
  };
  const ok = async (method: string, params: any = {}, target = service) => {
    const r = await invoke(method, params, target);
    assert(r.success === true && r.data !== null && r.error === null && r.error_code === null, `${method} 应成功: ${stable(r)}`);
    return r.data;
  };
  const bad = async (method: string, params: any, code = 'VALIDATION', target = service) => {
    const r = await invoke(method, params, target);
    assert(r.success === false && r.data === null && r.error_code === code && r.error?.code === code && r.error.message, `${method} 应拒绝 ${code}: ${stable(r)}`);
    return r;
  };
  const read = (skillId: string, target = service) => ok('readSkill', { skillId }, target);
  const list = (extra: any = {}) => ok('listSkills', { page: 1, page_size: 100, ...extra });
  const content = (raw = RAW) => ({ displayName: '设备巡检测试', category: 'operations', raw, resources: [] as any[] });
  const create = (c = content(), extra: any = {}) => ok('createSkill', { content: c, ...extra });
  const mutate = (method: string, d: any, extra: any = {}, target = service) => ok(method, { skillId: d.skill.id, expectedRevision: d.skill.revision, ...extra }, target);
  const save = (d: any, c: any) => mutate('saveSkill', d, { content: c });
  const apply = (d: any, c: any) => mutate('applySkill', d, { content: c });
  const enabled = async () => { const d = await create(); return mutate('enableSkill', d); };
  const reopen = async () => {
    await repository.close();
    repository = await openV2Repository({ databaseName: env.databaseName });
    service = createV2Services({ repository, fixtures, faults, clock });
  };
  const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))).map(x => x.toString(16).padStart(2, '0')).join('');
  const canonical = async (value: any): Promise<any> => {
    if (value instanceof Blob) return { bytes: value.size, sha256: await hash(value) };
    if (Array.isArray(value)) return Promise.all(value.map(canonical));
    if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await canonical(v)])));
    return value;
  };
  const same = async (a: any, b: any, label: string) => equal(await canonical(a), await canonical(b), label);
  const packageFile = async (name: string) => new File([await (await fetch('/__t011_fixture/' + name)).blob()], name + '.zip', { type: 'application/zip' });
  const preview = async (name: string) => ok('importSkillPreview', { file: await packageFile(name) });
  const exported = (d: any, target?: 'valid' | 'draft') => ok('exportSkill', { skillId: d.skill.id, ...(target ? { target } : {}) });
  const inspect = async (blob: Blob) => {
    assert(blob instanceof Blob && blob.size > 0, '应返回真实非空ZIP Blob');
    const r = await fetch('/__t011_inspect', { method: 'POST', body: blob });
    assert(r.ok, '独立ZIP解码失败');
    return r.json();
  };
  const byteEntries = async (c: any) => [
    { path: 'SKILL.md', directory: false, bytes: new Blob([c.raw]).size, sha256: await hash(new Blob([c.raw])) },
    ...await Promise.all(c.resources.map(async (r: any) => ({ path: r.path, directory: r.kind === 'directory', bytes: r.kind === 'directory' ? 0 : r.blob.size, sha256: await hash(r.kind === 'directory' ? new Blob([]) : r.blob) }))),
  ];
  const compareZip = async (blob: Blob, c: any) => {
    const expected = await byteEntries(c);
    // ZIP encoders may emit nonempty parent directories explicitly. They cannot
    // change files or drop an originally explicit directory, especially empty ones.
    const actual = (await inspect(blob)).map(({ path, directory, bytes, sha256 }: any) => ({ path, directory, bytes, sha256 })).filter((entry: any) => !(entry.directory && !expected.some(e => e.path === entry.path) && expected.some(e => !e.directory && e.path.startsWith(entry.path))));
    equal(actual.sort((a: any, b: any) => a.path.localeCompare(b.path)), expected.sort((a, b) => a.path.localeCompare(b.path)), '导出路径/目录/原始字节独立校验');
  };
  const verifyFiles = async (d: any, c: any, target: any) => {
    for (const entry of await byteEntries(c)) {
      if (entry.directory) continue;
      const file = await ok('readSkillFile', { skillId: d.skill.id, target, path: entry.path });
      assert(file.blob instanceof Blob, '下载文件不是Blob');
      equal(file.path, entry.path, '下载路径'); equal(file.bytes, entry.bytes, '下载元信息长度');
      equal(file.blob.size, entry.bytes, `文件长度 ${entry.path}`);
      equal(await hash(file.blob), entry.sha256, `文件字节 ${entry.path}`);
    }
  };
  const valid = (v: any) => assert(v.valid === true && Array.isArray(v.issues) && !v.issues.some((i: any) => i.severity === 'error'), `应校验通过: ${stable(v)}`);
  const invalid = (v: any) => {
    assert(v.valid === false && Array.isArray(v.issues) && v.issues.length > 0, '缺少不合格校验原因');
    for (const issue of v.issues) assert(typeof issue.path === 'string' && issue.code && issue.message, 'issue路径/码/原因不完整');
  };
  try {
    if (which === '01') {
      const first = await list();
      equal(first.items.map((s: any) => s.displayName).sort(), [...NAMES].sort(), '九项预置技能');
      equal(new Set(first.items.map((s: any) => s.id)).size, 9, '预置ID唯一');
      for (const s of first.items) { const d = await read(s.id); equal(d.skill, s, '列表/详情一致'); }
      const filtered = await list({ query: '告警' });
      equal(filtered.items.map((s: any) => s.displayName), ['告警排查'], '名称查询');
      const ops = await list({ category: 'operations' });
      assert(ops.items.length > 0 && ops.items.every((s: any) => s.category === 'operations'), '分类查询');
      await reopen(); equal(await list(), first, '取消/读操作和重开不能修改记录');
    }
    if (which === '02') {
      const c = content();
      c.resources = [{ path: 'references/部门/清单.txt', kind: 'file', blob: new Blob(['第一行\r\n中文第二行\r\n']) }, { path: 'assets/字节.bin', kind: 'file', blob: new Blob([new Uint8Array([0, 255, 128, 10])]) }];
      let d = await create(c); assert(d.skill.state === 'draft' && d.validVersion === null, '新建不能自动启用或发布');
      valid(d.draft.validation);
      c.displayName = '巡检新版'; c.raw = c.raw.replace('设备巡检测试', '巡检新版');
      d = await save(d, c); equal(d.skill.displayName, c.displayName, '列表展示名称未同步');
      await compareZip((await exported(d)).blob, c);
      await reopen(); await same(await read(d.skill.id), d, '新建/编辑持久化');
      await verifyFiles(d, c, { kind: 'draft' });
    }
    if (which === '03') {
      const before = await list(); const storage = await repository.read(); const p = await preview('rich'); valid(p.validation);
      equal(await list(), before, '预览/取消不能写管理记录');
      await same(await repository.read(), storage, 'preview连request/初始化标志也不得写入');
      assert(p.content.resources.some((x: any) => x.kind === 'directory'), '丢失目录');
      const d = await create(p.content); assert(d.skill.state === 'draft', '导入不应启用');
      await verifyFiles(d, p.content, { kind: 'draft' });
      const partial = await preview('missing-description'); invalid(partial.validation);
      const incomplete = await create(partial.content); invalid(incomplete.draft.validation);
      await bad('enableSkill', { skillId: incomplete.skill.id, expectedRevision: incomplete.skill.revision });
      equal((await read(incomplete.skill.id)).skill.state, 'draft', '坏包导入后误启用');
    }
    if (['04','05','06','07','13'].includes(which)) {
      const load = new Function('p', 'return import(p)') as (path: string) => Promise<any>;
      const editor = await load('/src/services/skillEditor.ts');
      if (which === '04') {
        const d = await create(); const before = await read(d.skill.id);
        equal(editor.patchSkillForm(RAW, {}).raw, RAW, '空切换不得重写原文');
        equal(editor.patchSkillForm(RAW, { name: '设备巡检测试', description: '检查后记录，不执行脚本' }).raw, RAW, '等值字段不应改引号或空白');
        const patch = { name: '表单新名称', description: '表单新描述', instructions: '先收集编号，再输出结果。' };
        const formEdit = editor.patchSkillForm(RAW, patch);
        equal(formEdit.issues.filter((i: any) => i.severity === 'error'), [], '有效表单编辑不应失败');
        const first = editor.projectSkillForm(formEdit.raw);
        for (const field of ['name','description','instructions']) equal(first[field].trim(), (patch as any)[field], `表单→原文→表单 ${field}`);
        const rawEdit = formEdit.raw.replace('表单新名称', '原文新名称').replace('表单新描述', '原文新描述').replace('先收集编号，再输出结果。','记录温度并给出检查清单。');
        const second = editor.projectSkillForm(rawEdit);
        equal(second.name, '原文新名称', '原文→表单名称'); equal(second.description, '原文新描述', '原文→表单描述'); equal(second.instructions.trim(), '记录温度并给出检查清单。', '原文→表单执行指引');
        await same(await read(d.skill.id), before, '模式切换/纯映射不保存');
        await reopen(); await same(await read(d.skill.id), before, '取消未保存编辑后重开');
        const platformOnly = await save(d, { ...content(), displayName: '单独显示名' });
        equal(platformOnly.draft.content.raw, RAW, '显示名称不能改SKILL.md包标识');
        const packageOnly = await save(platformOnly, { ...platformOnly.draft.content, raw: editor.patchSkillForm(RAW, { name: 'package-id' }).raw });
        equal(packageOnly.skill.displayName, '单独显示名', '包标识不能改显示名称');
      }
      if (which === '05') {
        const p = await preview('rich'); const d = await create(p.content);
        const edit = editor.patchSkillForm(p.content.raw, { description: '更新的巡检说明' });
        const unknown = 'x-owner: "保留值" # 保留注释'; const extra = RAW.slice(RAW.indexOf('## 自定义章节'));
        assert(edit.raw.includes(unknown) && edit.raw.endsWith(extra), '表单重写了未知YAML/注释/章节');
        equal(edit.raw.replace('更新的巡检说明','检查后记录，不执行脚本'), RAW, '未编辑原文逐字节保留');
        const updated = { ...p.content, raw: edit.raw }; const saved = await save(d, updated);
        const zip = (await exported(saved, 'draft')).blob; await compareZip(zip, updated);
        const again = await ok('importSkillPreview', { file: new File([zip], 'roundtrip.zip') }); valid(again.validation);
        equal((await byteEntries(again.content)).sort((a,b)=>a.path.localeCompare(b.path)), (await byteEntries(updated)).sort((a,b)=>a.path.localeCompare(b.path)), '下载重导入资源/空目录保真');
        equal(again.content.raw, edit.raw, '下载重导入原文');
        const copied = await create(again.content); await reopen(); await verifyFiles(copied, again.content, { kind: 'draft' });
      }
      if (which === '06') {
        const ambiguous = RAW + '\n## 执行指引\n第二个执行指引，不得静默合并。\n';
        const d = await create(content(ambiguous)); const projected = editor.projectSkillForm(ambiguous);
        assert(projected.locked.includes('instructions'), '重复同名执行指引应锁定对应区域');
        const patch = editor.patchSkillForm(ambiguous, { instructions: '不得覆盖', name: '也不得半写' });
        equal(patch.raw, ambiguous, '含锁定字段的patch应原子拒绝');
        assert(patch.issues.some((i: any) => i.code === 'FORM_MAPPING_LOCKED'), '应明确映射锁定原因');
        const malformed = '---\nname: [broken\n---\n原文必须保留';
        equal(editor.patchSkillForm(malformed, { description: '替换' }).raw, malformed, '错误YAML不应强行重建');
        const fixed = editor.projectSkillForm(RAW); assert(!fixed.locked.includes('instructions'), '原文修正后恢复映射');
        await same(await read(d.skill.id), d, '映射失败不写库');
        const crlf = '\ufeff---\r\nname: "巡检" # 原注释\r\ndescription: |\r\n  说明第一行\r\n  说明第二行\r\nmetadata:\r\n  owner: "测试"\r\n---\r\n\r\n# 执行指引\r\n步骤\r\n\r\n## 子步骤\r\n仍属于指引\r\n\r\n# 未知附加\r\n不能丢。\r\n';
        equal(editor.patchSkillForm(crlf, {}).raw, crlf, '空patch保留BOM/CRLF/块标量');
        const projected2 = editor.projectSkillForm(crlf);
        assert(projected2.description.includes('说明第一行') && projected2.instructions.includes('仍属于指引') && !projected2.instructions.includes('不能丢。'), '块标量与标题层级映射');
        const edited = editor.patchSkillForm(crlf, { name: '新巡检', description: '说明含 "引号" 与冒号: 正文' });
        assert(edited.raw.startsWith('\ufeff') && !/(?<!\r)\n/.test(edited.raw), 'BOM/CRLF不得丢');
        assert(edited.raw.includes('# 原注释') && edited.raw.includes('metadata:\r\n  owner: "测试"') && edited.raw.endsWith('# 未知附加\r\n不能丢。\r\n'), '不能整篇重生成');
        equal(editor.projectSkillForm(edited.raw).description, '说明含 "引号" 与冒号: 正文', '安全引号转义');
        const fenced = RAW + '\n```md\n## 执行指引\n这不是标题\n```\n';
        assert(!editor.projectSkillForm(fenced).locked.includes('instructions'), '代码围栏内标题不能误认为重复');
      }
      if (which === '07') {
        const rawWith = (name: string, description = 'd', optional = '') => `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n${optional}---\n\n# 执行指引\n检查并记录。\n`;
        for (const name of ['a'.repeat(64), '巡'.repeat(64), '巡检-1']) valid(editor.validateSkillContent(content(rawWith(name))));
        for (const name of ['', 'a'.repeat(65), 'A', '-a', 'a-', 'a--b', 'a b', 'a/b']) invalid(editor.validateSkillContent(content(rawWith(name))));
        valid(editor.validateSkillContent(content(rawWith('valid', '📦'.repeat(1024)))));
        invalid(editor.validateSkillContent(content(rawWith('valid', '📦'.repeat(1025)))));
        valid(editor.validateSkillContent(content(rawWith('valid', 'd', `compatibility: ${JSON.stringify('a'.repeat(500))}\n`))));
        invalid(editor.validateSkillContent(content(rawWith('valid', 'd', `compatibility: ${JSON.stringify('a'.repeat(501))}\n`))));
        for (const optional of ['metadata: {owner: 1}\n','license: 1\n','allowed-tools: [shell]\n']) invalid(editor.validateSkillContent(content(rawWith('valid', 'd', optional))));
        for (const raw of ['---\nname: one\nname: two\ndescription: x\n---\nbody','---\nname: &n valid\ndescription: *n\n---\nbody','---\nname: !unsafe valid\ndescription: x\n---\nbody']) invalid(editor.validateSkillContent(content(raw)));
        const warnings = editor.validateSkillContent(content()); valid(warnings); assert(warnings.issues.some((i: any) => i.code === 'UNKNOWN_FIELD' && i.severity === 'warning'), '未知字段应警告但不失效');
        invalid(editor.validateSkillContent({ ...content(), displayName: '' }));
        invalid(editor.validateSkillContent({ ...content(), category: 'invented' }));
        const blank = content(''); blank.displayName = '';
        const added = editor.addSkillResources(blank, [{ path: 'note.txt', kind: 'file', blob: new Blob([]) }]);
        equal(added.issues, [], '空内容草稿仍允许添加零字节资源');
      }
      if (which === '13') {
        let c: any = content();
        const incoming = [{ path: 'references/部门/', kind: 'directory' }, { path: 'references/部门/清单.txt', kind: 'file', blob: new Blob(['原始清单\r\n']) }, { path: 'assets/字节.bin', kind: 'file', blob: new Blob([new Uint8Array([0, 128, 255])]) }];
        let a = editor.addSkillResources(c, incoming); equal(a.issues, [], '有效文件夹添加'); c = a.content;
        const before = await canonical(c);
        a = editor.addSkillResources(c, [{ path: 'references/部门/清单.txt', kind: 'file', blob: new Blob(['不允许覆盖']) }]);
        assert(a.issues.length > 0, '重名必须提示先移除'); equal(await canonical(a.content), before, '重复不能覆盖原字节');
        for (const path of ['SKILL.md','archive.zip','../escape.txt','/absolute.txt']) {
          const result = editor.addSkillResources(c, [{ path, kind: 'file', blob: new Blob(['invalid']) }]);
          assert(result.issues.length > 0, `${path}应拒绝`); await same(result.content, c, `${path}不修改既有内容`);
        }
        c = editor.removeSkillResource(c, 'references/部门/'); assert(!c.resources.some((r: any) => r.path.startsWith('references/部门/')), '目录移除须移除后代');
        equal(editor.removeSkillResource(c, 'SKILL.md').raw, c.raw, '不能移除核心原文');
        c = editor.addSkillResources(c, incoming.slice(0,2)).content;
        const d = await create(c); await reopen(); await verifyFiles(d, c, { kind: 'draft' });
        for (const delta of [-1, 0, 1]) {
          const empty = content(); const capacity = 50 * MIB + delta - new Blob([empty.raw]).size;
          const result = editor.addSkillResources(empty, [{ path: 'assets/large.bin', kind: 'file', blob: new Blob([new Uint8Array(capacity)]) }]);
          assert(delta > 0 ? result.issues.length > 0 && result.content.resources.length === 0 : result.issues.length === 0 && result.content.resources.length === 1, '附属文件50MiB总字节边界');
          const files = Array.from({ length: 199 + delta }, (_, n) => ({ path: `f${n}.txt`, kind: 'file', blob: new Blob(['x']) }));
          const count = editor.addSkillResources(empty, files);
          equal(count.content.resources.length, Math.min(199, files.length), '附属文件逐项边界不得回滚有效选择');
          assert(delta > 0 ? count.issues.length > 0 : count.issues.length === 0, '附属文件计数边界错误');
        }
        const partial = editor.addSkillResources(content(), [{ path: '../bad', kind: 'file', blob: new Blob(['x']) }, { path: 'good.txt', kind: 'file', blob: new Blob(['keep']) }]);
        assert(partial.issues.length > 0 && partial.content.resources.some((r: any) => r.path === 'good.txt'), '单项拒绝须保留同批合法文件');
        const beforeInvalidSave = await read(d.skill.id);
        const oversized = { ...c, resources: [{ path: 'large.bin', kind: 'file', blob: new Blob([new Uint8Array(50 * MIB)]) }] };
        await bad('saveSkill', { skillId: d.skill.id, expectedRevision: d.skill.revision, content: oversized });
        await bad('applySkill', { skillId: d.skill.id, expectedRevision: d.skill.revision, content: oversized });
        await same(await read(d.skill.id), beforeInvalidSave, '不能绕过资源编辑器直接持久超限');
      }
    }
    if (which === '07') {
      for (const sample of ['missing-description', 'numeric-name', 'null-description', 'no-body', 'bad-yaml','empty-skill']) {
        const p = await preview(sample); invalid(p.validation);
        const d = await create(p.content); invalid(d.draft.validation);
        await reopen(); await same((await read(d.skill.id)).draft.content, p.content, '无效原文必须可暂存刷新');
        await bad('enableSkill', { skillId: d.skill.id, expectedRevision: d.skill.revision });
        await bad('exportSkill', { skillId: d.skill.id, target: 'draft' });
        await bad('applySkill', { skillId: d.skill.id, expectedRevision: d.skill.revision, content: p.content });
        await same(await read(d.skill.id), d, '无效启用/导出/应用不得变更');
        const fixed = await apply(d, content()); valid(fixed.validVersion.validation);
        const on = await mutate('enableSkill', fixed); equal(on.skill.state, 'enabled', '修正后启用');
        await compareZip((await exported(on)).blob, content());
      }
    }
    if (which === '08') {
      const draft = await create(); await bad('disableSkill', { skillId: draft.skill.id, expectedRevision: draft.skill.revision }, 'INVALID_STATE');
      await bad('exportSkill', { skillId: draft.skill.id, target: 'valid' }, 'NOT_FOUND');
      let d = await enabled(); const v1 = d.validVersion; const invalidContent = content('---\nname: broken\n---\nbody');
      d = await save(d, invalidContent); equal(d.skill.state, 'enabled', '暂存坏草稿不得停用有效版');
      await same(d.validVersion, v1, '坏草稿不能覆盖有效版');
      const currentDownload = await exported(d); equal(currentDownload.target, 'valid', '坏草稿存在时默认下载有效版'); equal(currentDownload.versionId, v1.id, '导出版本明确');
      await compareZip(currentDownload.blob, v1.content);
      await bad('exportSkill', { skillId: d.skill.id, target: 'draft' });
      const sameEnabled = await mutate('enableSkill', d); await same(sameEnabled, d, '已启用再启用不发布坏草稿或增加版本');
      d = await mutate('disableSkill', d); d = await mutate('enableSkill', d);
      equal(d.draft.content.raw, invalidContent.raw, '重新启用当前有效版不丢坏草稿'); await same(d.validVersion, v1, '重新启用不发布待修改草稿');
      const c2 = content(RAW.replace('检查后记录，不执行脚本', '更新后的巡检说明'));
      d = await save(d, c2); await same(d.validVersion, v1, '好草稿只暂存不得发布');
      d = await apply(d, c2); equal(d.skill.state, 'enabled', '已启用应用后保持启用');
      assert(d.validVersion.id !== v1.id && d.draft === null, '应用应固化新版本并清草稿');
      equal(d.validVersion.content.raw, c2.raw, '应用内容');
      const v2 = d.validVersion; d = await mutate('disableSkill', d); equal(d.skill.state, 'disabled', '停用状态'); await same(d.validVersion, v2, '停用保内容');
      const c3 = content(RAW.replace('设备巡检测试', '第三版本'));
      d = await save(d, c3); d = await apply(d, c3); equal(d.skill.state, 'disabled', '停用应用不能自动启用');
      d = await mutate('enableSkill', d); equal(d.skill.state, 'enabled', '再次启用');
      await same(await ok('readSkillVersion', { versionId: v1.id }), v1, '旧有效版不可变');
      await reopen(); await same(await read(d.skill.id), d, '状态矩阵持久化');
    }
    if (which === '09') {
      const keep = await enabled();
      for (const name of ['parent','nested-parent','absolute','windows-drive','backslash','dot-segment','empty-segment','duplicate','duplicate-core','symlink','special-file','nfc-collision','file-directory-collision','ancestor-file','directory-content','unicode-extra-path','nul-path']) {
        const before = await list(); await bad('importSkillPreview', { file: await packageFile(name) });
        equal(await list(), before, `${name}失败不新增`); await same(await read(keep.skill.id), keep, `${name}不影响已保存项`);
      }
      const safe = await preview('case-sensitive'); valid(safe.validation);
      assert(safe.content.resources.some((x: any) => x.path === 'assets/A.txt') && safe.content.resources.some((x: any) => x.path === 'assets/a.txt'), '不得自加路径大小写不敏感限制');
    }
    if (which === '10' || which === '11' || which === '12') {
      const key = which === '10' ? 'compressed' : which === '11' ? 'expanded' : 'count';
      const field = which === '10' ? 'compressedBytes' : which === '11' ? 'expandedBytes' : 'count';
      const limit = which === '10' ? 10 * MIB : which === '11' ? 50 * MIB : 200;
      const keep = await create();
      for (const delta of [-1, 0, 1]) {
        const name = `${key}-${delta}`; equal(env.manifest[name][field], limit + delta, '独立夹具边界实际值');
        if (delta > 0) await bad('importSkillPreview', { file: await packageFile(name) });
        else { const p = await preview(name); valid(p.validation); const d = await create(p.content); await reopen(); await verifyFiles(d, p.content, { kind: 'draft' }); }
      }
      if (which === '12') for (const name of ['directories-200','directories-201']) {
        const p = await preview(name); valid(p.validation); equal(p.content.resources.filter((x: any) => x.kind === 'file').length, 0, '空目录不算文件');
        const d = await create(p.content); await compareZip((await exported(d)).blob, p.content);
      }
      await same(await read(keep.skill.id), keep, '边界失败不得破坏其他项');
    }
    if (which === '14') {
      const keep = await create();
      for (const name of ['truncated','crc-mismatch','local-central-mismatch','bad-utf8']) await bad('importSkillPreview', { file: await packageFile(name) }, 'PARSE_FAILED');
      for (const name of ['missing-skill','mixed-root']) await bad('importSkillPreview', { file: await packageFile(name) });
      for (const name of ['encrypted','unsupported-method','multivolume']) await bad('importSkillPreview', { file: await packageFile(name) });
      await bad('importSkillPreview', { file: new File(['not ZIP'], 'fake.zip') }, 'PARSE_FAILED');
      for (const file of [new File([], 'empty.zip'), new File([await packageFile('rich')], 'rich.txt')]) await bad('importSkillPreview', { file });
      const p = await preview('wrapped'); valid(p.validation); equal(p.wrapper, 'outer', '唯一外层目录识别');
      assert(p.content.resources.every((r: any) => !r.path.startsWith('outer/')), '仅去掉共同外层');
      const d = await create(p.content); await compareZip((await exported(d)).blob, p.content);
      const nested = await preview('nested-zip'); valid(nested.validation); const embedded = nested.content.resources.find((r: any) => r.path === 'assets/archive.zip');
      assert(embedded?.blob instanceof Blob && !nested.content.resources.some((r: any) => r.path.endsWith('inside.txt')), '包内ZIP只作为资源不递归解压');
      await same(await read(keep.skill.id), keep, '损坏包不影响旧项');
    }
    if (which === '15') {
      const p = await preview('rich'); let d = await create(p.content); d = await mutate('enableSkill', d); const old = d.validVersion;
      const snapshot = { id: id(), skillId: d.skill.id, versionId: old.id, displayName: d.skill.displayName, createdAt: '2026-12-06T00:00:00.000Z', simulation: true };
      await repository.transact(s => { (s as any).skillHistorySnapshots = { ...(s as any).skillHistorySnapshots, [snapshot.id]: snapshot }; });
      const otherModulesBefore: any = await repository.read();
      const newContent = { ...p.content, displayName: '历史之后的新名称', raw: p.content.raw.replace('检查后记录，不执行脚本','新版本说明') };
      d = await apply(d, newContent);
      await bad('deleteSkill', { skillId: d.skill.id, expectedRevision: d.skill.revision, confirmed: false });
      await same(await read(d.skill.id), d, '取消删除记录保留');
      const result = await mutate('deleteSkill', d, { confirmed: true }); equal(result, { skillId: d.skill.id, deleted: true }, '删除结果DTO');
      await reopen(); await bad('readSkill', { skillId: d.skill.id }, 'NOT_FOUND');
      assert(!(await list()).items.some((s: any) => s.id === d.skill.id), '删除仍出现在管理列表');
      equal(await ok('readSkillHistorySnapshot', { snapshotId: snapshot.id }), snapshot, '历史名称/版本快照不能联查当前值');
      await same(await ok('readSkillVersion', { versionId: old.id }), old, '删除不能抹历史版本');
      await verifyFiles(d, old.content, { kind: 'version', versionId: old.id });
      await bad('readSkillFile', { skillId: 'wrong-skill', target: { kind: 'version', versionId: old.id }, path: 'SKILL.md' }, 'NOT_FOUND');
      await bad('readSkillFile', { skillId: d.skill.id, target: { kind: 'version', versionId: old.id }, path: 'references/' }, 'INVALID_STATE');
      const after: any = await repository.read();
      for (const key of Object.keys(otherModulesBefore).filter(k => !['skills','skillVersions','skillHistorySnapshots','requests','skillsInitialized'].includes(k))) await same(after[key], otherModulesBefore[key], `删除技能不能影响其他模块 ${key}`);
      const builtin = (await list()).items.find((s: any) => s.displayName === '告警排查');
      await mutate('deleteSkill', await read(builtin.id), { confirmed: true }); await reopen();
      assert(!(await list()).items.some((s: any) => s.id === builtin.id), '删除预置技能不能初始化复活');
    }
    if (which === '16') {
      (globalThis as any).__t011_script_ran = false;
      localStorage.removeItem('t011-script');
      const p = await preview('rich'); let d = await create(p.content);
      await verifyFiles(d, p.content, { kind: 'draft' });
      d = await apply(d, p.content); d = await mutate('enableSkill', d); d = await mutate('disableSkill', d);
      const zip = (await exported(d)).blob; await compareZip(zip, p.content);
      await ok('importSkillPreview', { file: new File([zip], 'roundtrip.zip') });
      equal((globalThis as any).__t011_script_ran, false, '包脚本不允许执行');
      equal(localStorage.getItem('t011-script'), null, '包脚本不允许写存储');
    }
    if (which === '17') {
      const requestId = id(); const params = { requestId, content: content() };
      const created = await ok('createSkill', params); await same(await ok('createSkill', params), created, 'create同键结果');
      await bad('createSkill', { requestId, content: { ...content(), displayName: '异参' } });
      const byteRequest = id(); const withBytes = (byte: number) => ({ ...content(), resources: [{ path: 'same.bin', kind: 'file', blob: new Blob([new Uint8Array([byte])]) }] });
      const bytesCreated = await create(withBytes(1), { requestId: byteRequest });
      await same(await create(withBytes(1), { requestId: byteRequest }), bytesCreated, '新的Blob对象相同字节应幂等');
      await bad('createSkill', { requestId: byteRequest, content: withBytes(2) });
      for (const method of ['saveSkill','applySkill','enableSkill','disableSkill','deleteSkill']) {
        let d = await create(); if (method === 'disableSkill') d = await mutate('enableSkill', d);
        const requestId = id(); const p = { requestId, skillId: d.skill.id, expectedRevision: d.skill.revision, ...(['saveSkill','applySkill'].includes(method) ? { content: content(RAW.replace('设备巡检测试', '幂等新版')) } : {}), ...(method === 'deleteSkill' ? { confirmed: true } : {}) };
        const result = await ok(method, p); await same(await ok(method, p), result, `${method}同键重放应先于旧revision检查`);
        await bad(method, { ...p, expectedRevision: d.skill.revision + 99 });
        if (method !== 'deleteSkill') { const state = await read(d.skill.id); equal(state.skill.revision, result.skill.revision, `${method}重放不增revision`); }
      }
      const a = await enabled();
      const other = await openV2Repository({ databaseName: env.databaseName }); others.push(other);
      const second: any = createV2Services({ repository: other, fixtures, faults, clock }); const stale = await read(a.skill.id, second);
      const current = await save(a, content(RAW.replace('设备巡检测试','第一连接')));
      await bad('saveSkill', { skillId: a.skill.id, expectedRevision: stale.skill.revision, content: content(RAW.replace('设备巡检测试','第二连接')) }, 'REVISION_CONFLICT', second);
      await bad('saveSkill', { skillId: a.skill.id, content: content() }, 'REVISION_CONFLICT');
      await same(await read(a.skill.id), current, '过期/缺revision不覆盖');
      const recovered = await read(a.skill.id, second); const retry = await mutate('saveSkill', recovered, { content: content(RAW.replace('设备巡检测试','读取后重试')) }, second);
      equal(retry.draft.content.raw, RAW.replace('设备巡检测试','读取后重试'), '冲突可恢复');
      await bad('deleteSkill', { skillId: retry.skill.id, expectedRevision: retry.skill.revision, confirmed: false });
      await same(await read(retry.skill.id), retry, '取消删除不写入');
    }
    if (which === '18') {
      for (const error of ['OperationError','QuotaExceededError'] as const) {
        const code = error === 'OperationError' ? 'INVALID_STATE' : 'STORAGE_FULL';
        const req = id(); const before = await list();
        faults.failNext({ requestId: req, point: 'beforeCommit', error });
        await bad('createSkill', { requestId: req, content: content() }, code); equal(await list(), before, '新建事务失败无半记录');
        await ok('createSkill', { requestId: req, content: content() });
        for (const method of ['saveSkill','applySkill','disableSkill','enableSkill','deleteSkill']) {
          let d = await enabled(); if (method === 'enableSkill') d = await mutate('disableSkill', d);
          const requestId = id(); const params = { requestId, skillId: d.skill.id, expectedRevision: d.skill.revision, ...(['saveSkill','applySkill'].includes(method) ? { content: content(RAW.replace('设备巡检测试','原子更新')) } : {}), ...(method === 'deleteSkill' ? { confirmed: true } : {}) };
          faults.failNext({ requestId, point: 'beforeCommit', error });
          await bad(method, params, code); await reopen(); await same(await read(d.skill.id), d, `${method}提交失败无半状态`);
          await ok(method, params);
          if (method === 'deleteSkill') await bad('readSkill', { skillId: d.skill.id }, 'NOT_FOUND');
          else assert((await read(d.skill.id)).skill.revision > d.skill.revision, `${method}重试应提交一次`);
        }
      }
    }
    if (which === '19') {
      if (env.phase === 'before-reload') {
        const p = await preview('rich'); const d = await create(p.content);
        sessionStorage.setItem('t011-saved', JSON.stringify({ skillId: d.skill.id, summary: d.skill }));
      } else {
        const saved = JSON.parse(sessionStorage.getItem('t011-saved')!);
        const d = await read(saved.skillId); equal(d.skill, saved.summary, '页面reload后摘要'); equal(d.draft.content.raw, RAW, '页面reload后原文');
        await verifyFiles(d, d.draft.content, { kind: 'draft' });
        const expected = env.manifest.rich.entries.map(({ text: _text, ...rest }: any) => rest).sort((a: any, b: any) => a.path.localeCompare(b.path));
        equal((await byteEntries(d.draft.content)).sort((a, b) => a.path.localeCompare(b.path)), expected, '不能以损坏持久内容作为自身oracle');
      }
    }
    return { ok: true, which };
  } catch (error) { return { ok: false, which, error: error instanceof Error ? error.stack : String(error) }; }
  finally { await repository.close(); for (const other of others) await other.close(); }
}
