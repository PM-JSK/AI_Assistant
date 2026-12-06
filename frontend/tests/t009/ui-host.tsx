// UI-04 only. Never imported by production. Open in a NEW browser context.
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import V2Page from '../../src/pages/V2Page';
import { createV2Services } from '../../src/services/v2';
import { openV2Repository } from '../../src/mocks/v2/repository';
import { defaultV2Fixtures } from '../../src/mocks/v2/fixtures';
import { createV2FaultController } from '../../src/mocks/v2/faults';
import '../../src/pages/v2.css';

const fixtures = structuredClone(defaultV2Fixtures);
const projectId = fixtures.projects.find(p => p.name.includes('黄龙'))!.id;
fixtures.knowledge = [];
fixtures.knowledgeV2 = {
  libraries: [{ id: 't009-host-library', name: '独立验收资料库' }],
  documents: new URLSearchParams(location.search).has('empty') ? [] : [{
    id: 't009-host-document', libraryId: 't009-host-library', name: '宿主示例.md',
    scope: { company: false, projectIds: [projectId] }, enabled: true,
    text: '# 内置示例原文\n\n门禁设备离线先检查供电与网络。\n\n## 恢复验证\n\n门禁恢复后持续观察。',
  }],
  uploadText: '预设预览：门禁设备检查供电和网络；未提取上传文件内容。', parseFailures: [],
};
const repository = await openV2Repository({ databaseName: 't009-ui-host-' + crypto.randomUUID() });
const faults = createV2FaultController();
const services = createV2Services({ repository, fixtures, faults, clock: { now: () => Date.now(), sleep: () => Promise.resolve() } });
const armed = new Set<string>();
// Only arms the declared one-shot fault using the REAL requestId, then forwards
// the unmodified request to the same formal service. No fake response or UI.
const injected = new Proxy(services, {
  get(target, key: keyof typeof services) {
    const method = target[key];
    if (!['send', 'retryRun', 'readVersion', 'downloadKnowledgeOriginal'].includes(String(key))) return method;
    return (p: { requestId: string }) => {
      const group = key === 'send' || key === 'retryRun' ? 'knowledgeSearch' : String(key);
      if (armed.delete(group)) faults.failNext({ requestId: p.requestId, point: group === 'knowledgeSearch' ? 'knowledgeSearch' : 'versionRead', error: 'OperationError' });
      return (method as (input: unknown) => unknown)(p);
    };
  },
});
await services.initializeKnowledge({ requestId: crypto.randomUUID() });
createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={['/v2']}>
  <div aria-label="独立验收控制" style={{ position: 'fixed', bottom: 0, right: 0, zIndex: 10000, background: 'white', padding: 8 }}>
    <button onClick={() => armed.add('knowledgeSearch')}>下次检索失败</button>
    <button onClick={() => armed.add('readVersion')}>下次原文不可用</button>
    <button onClick={() => armed.add('downloadKnowledgeOriginal')}>下次下载失败</button>
  </div>
  <V2Page services={injected} />
</MemoryRouter>);
addEventListener('pagehide', () => { void repository.close(); }, { once: true });
