import { afterAll, beforeAll, expect, test } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
let server: ViteDevServer;
let browser: Browser;
let origin: string;
beforeAll(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: true }, mode: 'test' });
  await server.listen();
  origin = server.resolvedUrls!.local[0];
  browser = await chromium.launch({ channel: 'chrome', headless: true });
}, 30000);
afterAll(async () => { await browser?.close(); await server?.close(); });

// Each case executes the production factory against an isolated real browser database.
async function check(which: string) {
 const context = await browser.newContext();
 try {
  const page = await context.newPage();
  await page.route('**/__t007_blank', route => route.fulfill({contentType:'text/html',body:'<!doctype html><title>T007 isolated service tests</title>'}));
  await page.goto(new URL('/__t007_blank', origin).href);
  return await page.evaluate(async (which) => {
   const moduleAt = new Function('path', 'return import(path)') as (path: string) => Promise<any>;
   const { createV2Services } = await moduleAt('/src/services/v2.ts');
   const { openV2Repository } = await moduleAt('/src/mocks/v2/repository.ts');
   const { defaultV2Fixtures, demoCredentials } = await moduleAt('/src/mocks/v2/fixtures.ts');
   const { createV2FaultController } = await moduleAt('/src/mocks/v2/faults.ts');
   const databaseName = `t007-${crypto.randomUUID()}`;
   const repository = await openV2Repository({ databaseName });
   const faults = createV2FaultController();
   const fixtures = structuredClone(defaultV2Fixtures);
   if(which==='scope') fixtures.knowledge=fixtures.knowledge.filter((k:any)=>!k.company&&k.projectIds.includes(fixtures.projects[1].id));
   let holdRuns=false;
   const clock={now:()=>Date.now(),sleep:()=>holdRuns?new Promise<void>(()=>{}):Promise.resolve()};
   const svc = createV2Services({repository, fixtures, faults, clock});
   const id = () => crypto.randomUUID();
   const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
   const data = (r: any) => { assert(r.success && r.error === null && r.metadata.simulation, JSON.stringify(r)); return r.data; };
   const completed=async(runId:string)=>{
    const deadline=Date.now()+5000;
    while(Date.now()<deadline) {
     const run=data(await svc.readRun({requestId:id(),runId}));
     if(run.status!=='processing')return run;
    }
    throw new Error('run did not settle before deadline');
   };
   const expertId = fixtures.experts[0].id;
   let draft = data(await svc.createDraft({requestId:id(),expertId,mode:'quick'}));
   const count = () => repository.inspectCounts();
   const send = (text: string, requestId = id()) => svc.send({requestId,draftId:draft.id,expectedRevision:draft.revision,text,expertId:draft.expertId,projectId:draft.projectId ?? undefined,mode:draft.mode,attachmentIds:draft.attachmentIds});
   try {
    if(which==='login') {
     assert(!(await svc.login({requestId:id(),...demoCredentials,password:'incorrect'})).success,'wrong credentials accepted');
     assert(data(await svc.login({requestId:id(),...demoCredentials})).simulation,'missing demo identity');
    }
    if(which==='empty') {
     for(let i=0;i<5;i++) data(await svc.createDraft({requestId:id(),expertId,mode:'quick'}));
     assert(!(await send(' \n ')).success,'blank accepted');
     assert(!(await send('中'.repeat(2001))).success,'overlength accepted');
     assert((await count()).tasks===0,'empty history');
     data(await send('中'.repeat(2000)));assert((await count()).tasks===1,'boundary rejected');
    }
    if(which==='idempotency') {
     const key=id(); const a=data(await send('未知场景测试',key)); const b=data(await send('未知场景测试',key));
     assert(JSON.stringify(a)===JSON.stringify(b),'duplicate IDs differ');
     assert(!(await send('不同文字',key)).success,'same key changed payload accepted');
     const c=await count();assert(c.tasks===1&&c.messages===1&&c.runs===1,'duplicate records');
     const task=data(await svc.readTask({requestId:id(),taskId:a.taskId}));
     assert(task.messages[0].text==='未知场景测试','message lost');
    }
    if(which==='draft') {
     draft=data(await svc.saveDraft({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,text:'尚未发送的设备日志',mode:'deep'}));
     const old=draft;const switched=data(await svc.switchContext({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,expertId:fixtures.experts[1].id,projectId:null}));
     assert(switched.changed&&switched.draft.text===''&&switched.draft.attachmentIds.length===0,'context leaked');
     assert(data(await svc.readDraft({requestId:id(),draftId:old.id})).text===old.text,'draft lost');
     assert((await count()).tasks===0,'draft created history');
     const same=data(await svc.switchContext({requestId:id(),draftId:switched.draft.id,expectedRevision:switched.draft.revision,expertId:switched.draft.expertId,projectId:null}));
     assert(!same.changed&&same.draft.id===switched.draft.id,'same selection switched');
    }
    if(which==='attachment') {
     // T008 initializes seed knowledge on send; establish that same baseline first.
     data(await svc.initializeKnowledge({requestId:id()}));
     const before=await count();
     for(let i=0;i<5;i++) {const r=data(await svc.uploadAttachment({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,file:new File(['日志原字节'],`log${i}.txt`,{type:'text/plain'})}));draft=r.draft;
      const download=data(await svc.downloadAttachment({requestId:id(),attachmentId:r.attachment.id}));assert(await download.blob.text()==='日志原字节','bytes changed');}
     assert(!(await svc.uploadAttachment({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,file:new File(['six'],'six.txt')})).success,'sixth allowed');
     const removed=draft.attachmentIds[0];draft=data(await svc.removeAttachment({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,attachmentId:removed}));
     assert(!draft.attachmentIds.includes(removed),'remove failed');data(await send('日志分析'));
     assert((await count()).knowledgeDocuments===before.knowledgeDocuments,'attachment entered knowledge');
    }
    if(which==='transaction') {
     const before=await count();const key=id();faults.failNext({requestId:key,point:'beforeCommit',error:'QuotaExceededError'});
     const fail=await send('提交失败测试',key);assert(!fail.success&&fail.error_code==='STORAGE_FULL','quota not reported');
     const after=await count();for(const field of ['tasks','messages','runs'])assert(after[field]===before[field],`partial ${field}`);
     data(await send('提交失败测试',key));assert((await count()).tasks===1,'retry failed');
    }
    if(which==='revision') {
     const old=draft.revision;draft=data(await svc.saveDraft({requestId:id(),draftId:draft.id,expectedRevision:old,text:'新值',mode:'quick'}));
     const r=await svc.saveDraft({requestId:id(),draftId:draft.id,expectedRevision:old,text:'过期值',mode:'quick'});
     assert(!r.success&&r.error_code==='REVISION_CONFLICT','stale revision accepted');
     assert(data(await svc.readDraft({requestId:id(),draftId:draft.id})).text==='新值','new value overwritten');
    }
    if(which==='history') {
     const first=data(await send('考勤制度查询'));
     draft=data(await svc.readDraft({requestId:id(),draftId:draft.id}));
     const next=data(await svc.send({requestId:id(),taskId:first.taskId,draftId:draft.id,expectedRevision:draft.revision,text:'请补充说明',expertId:draft.expertId,projectId:draft.projectId??undefined,mode:'deep',attachmentIds:[]}));
     assert(next.taskId===first.taskId,'follow-up created another task');
     await repository.close();
     const reopened=await openV2Repository({databaseName});
     try {
      const restored=createV2Services({repository:reopened,fixtures,faults,clock});
      const snapshot=data(await restored.readTask({requestId:id(),taskId:first.taskId}));
      assert(snapshot.messages.length===2&&snapshot.messages[0].text==='考勤制度查询'&&snapshot.messages[1].text==='请补充说明','history changed across reopen');
      const list=await restored.listTasks({requestId:id(),page:1,page_size:100});
      assert(data(list).items.length===1&&list.pagination.total===1,'history pagination counts drafts');
     } finally {await reopened.close();}
    }
    if(which==='recovery') {
     holdRuns=true;
     const sent=data(await send('考勤制度查询'));
     assert(data(await svc.readRun({requestId:id(),runId:sent.runId})).status==='processing','run not processing before reload');
     await repository.close();
     const reopened=await openV2Repository({databaseName});
     try {
      const restored=createV2Services({repository:reopened,fixtures,faults,clock:{now:()=>Date.now(),sleep:()=>Promise.resolve()}});
      const interrupted=data(await restored.resumePending({requestId:id()}));
      assert(interrupted.interruptedRunIds.includes(sent.runId),'reload did not interrupt orphan');
      const old=data(await restored.readRun({requestId:id(),runId:sent.runId}));
      assert(old.status==='interrupted'&&old.retryable,'no recoverable state');
      const retry=data(await restored.retryRun({requestId:id(),runId:old.id,expectedRevision:old.revision}));
      assert(retry.taskId===sent.taskId&&retry.messageId===sent.messageId&&retry.runId===sent.runId,'retry duplicated IDs');
      const counts=await reopened.inspectCounts();assert(counts.tasks===1&&counts.messages===1&&counts.runs===1,'retry duplicated history');
     } finally {await reopened.close();}
    }
    if(which==='scope') {
     const scenario=fixtures.scenarios.find((s:any)=>s.kind==='device');assert(scenario,'device fixture missing');
     const runScenario=async(projectId?:string)=>{
      const d=data(await svc.createDraft({requestId:id(),expertId:scenario.expertId,projectId,mode:'quick'}));
      const sent=data(await svc.send({requestId:id(),draftId:d.id,expectedRevision:d.revision,text:scenario.prompt,expertId:d.expertId,projectId,mode:d.mode,attachmentIds:[],scenarioId:scenario.id}));
      return await completed(sent.runId);
     };
     const noProject=await runScenario();assert(noProject.answer&&noProject.answer.data===null&&noProject.answer.text.includes('项目'),'missing project generated analysis');
     const absent=await runScenario(fixtures.projects[0].id);
     assert(absent.answer&&absent.answer.data===null&&absent.answer.text.length>0,'no-data project fabricated data');
     assert(!absent.answer.scope.projectIds.includes(fixtures.projects[1].id),'borrowed B scope');
     assert(absent.answer.sources.length===0,'borrowed B source');
    }
    if(which==='business') {
     for(const scenario of fixtures.scenarios.filter((s:any)=>s.kind==='business')) {
      for(const projectId of [undefined,fixtures.projects[0].id]) {
       const d=data(await svc.createDraft({requestId:id(),expertId:scenario.expertId,projectId,mode:'quick'}));
       const first=data(await svc.send({requestId:id(),draftId:d.id,expectedRevision:d.revision,text:scenario.prompt,expertId:d.expertId,projectId,mode:d.mode,attachmentIds:[],scenarioId:scenario.id}));
       const initial=await completed(first.runId);
       // Recommendations containing both an explicit metric and period may answer immediately.
       const hasPeriod=/本月|上月|季度|近六个月|\d{4}年/.test(scenario.prompt);
       const hasMetric=/销售额|销量|出货量/.test(scenario.prompt);
       if(!hasPeriod||!hasMetric)assert(initial.answer.data===null,'data shown before metric/period clarified');
       const fresh=data(await svc.readDraft({requestId:id(),draftId:d.id}));
       const last=data(await svc.send({requestId:id(),taskId:first.taskId,draftId:d.id,expectedRevision:fresh.revision,text:'按销量，2026年11月',expertId:d.expertId,projectId,mode:d.mode,attachmentIds:[],scenarioId:scenario.id}));
       const final=await completed(last.runId);
       assert(final.answer.simulation===true&&final.answer.data!==null,'clarified business query missing simulated result');
       assert(final.answer.scope.company===!projectId,'company scope wrong');
       if(projectId)assert(JSON.stringify(final.answer.scope.projectIds)===JSON.stringify([projectId]),'project scope mixed');
      }
     }
    }
    if(which==='uploadBoundary') {
     const limit=20*1024*1024;
     const before=await count();
     for(const file of [new File([' '],'blank.txt'),new File([new Uint8Array([255])],'bad.txt'),new File([],'zero.pdf'),new File(['wrong'],'signature.pdf'),new File(['x'],'bad.exe'),new File(['x'.repeat(limit+1)],'large.txt')]) {
      const result=await svc.uploadAttachment({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,file});
      assert(!result.success&&result.error_code==='VALIDATION','invalid upload accepted: '+file.name);
     }
     assert((await count()).attachments===before.attachments,'failed uploads persisted');
     const accepted=data(await svc.uploadAttachment({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,file:new File(['x'.repeat(limit)],'limit.txt')}));
     draft=accepted.draft;
     assert(accepted.attachment.bytes===limit,'20 MiB rejected');
     await repository.close();
     const reopened=await openV2Repository({databaseName});
     try {
      const restored=createV2Services({repository:reopened,fixtures,faults,clock});
      const file=data(await restored.downloadAttachment({requestId:id(),attachmentId:accepted.attachment.id}));
      assert(file.blob.size===limit&&await file.blob.text()==='x'.repeat(limit),'persisted bytes changed');
     } finally {await reopened.close();}
    }
    if(which==='formats') {
     const samples={"pdf": "JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZz4+ZW5kb2JqCiUlRU9G", "doc": "0M8R4KGxGuEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", "xls": "0M8R4KGxGuEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", "jpg": "/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==", "jpeg": "/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==", "png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5f8AAAAASUVORK5CYII=", "webp": "UklGRhIAAABXRUJQVlA4IAYAAAAAAAAAAAA=", "docx": "UEsDBBQAAAAAAECFhF19j8M5TQAAAE0AAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbDxUeXBlcyB4bWxucz0iaHR0cDovL3NjaGVtYXMub3BlbnhtbGZvcm1hdHMub3JnL3BhY2thZ2UvMjAwNi9jb250ZW50LXR5cGVzIi8+UEsDBBQAAAAAAECFhF1fW9FMCwAAAAsAAAARAAAAd29yZC9kb2N1bWVudC54bWw8ZG9jdW1lbnQvPlBLAQIUAxQAAAAAAECFhF19j8M5TQAAAE0AAAATAAAAAAAAAAAAAACAAQAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAhQDFAAAAAAAQIWEXV9b0UwLAAAACwAAABEAAAAAAAAAAAAAAIABfgAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAACAAIAgAAAALgAAAAAAA==", "xlsx": "UEsDBBQAAAAAAECFhF19j8M5TQAAAE0AAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbDxUeXBlcyB4bWxucz0iaHR0cDovL3NjaGVtYXMub3BlbnhtbGZvcm1hdHMub3JnL3BhY2thZ2UvMjAwNi9jb250ZW50LXR5cGVzIi8+UEsDBBQAAAAAAECFhF1fW9FMCwAAAAsAAAAPAAAAeGwvd29ya2Jvb2sueG1sPGRvY3VtZW50Lz5QSwECFAMUAAAAAABAhYRdfY/DOU0AAABNAAAAEwAAAAAAAAAAAAAAgAEAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUAxQAAAAAAECFhF1fW9FMCwAAAAsAAAAPAAAAAAAAAAAAAACAAX4AAAB4bC93b3JrYm9vay54bWxQSwUGAAAAAAIAAgB+AAAAtgAAAAAA", "csv": "5rWL6K+V5YaF5a65", "txt": "5rWL6K+V5YaF5a65", "md": "5rWL6K+V5YaF5a65"};
     for(const [ext,encoded] of Object.entries(samples)) {
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const uploaded=data(await svc.uploadAttachment({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,file:new File([bytes],`sample.${ext}`)}));
      draft=uploaded.draft;
      assert(uploaded.attachment.status==='ready'&&uploaded.attachment.name===`sample.${ext}`,'format rejected '+ext);
      const downloaded=data(await svc.downloadAttachment({requestId:id(),attachmentId:uploaded.attachment.id}));
      assert(JSON.stringify(Array.from(new Uint8Array(await downloaded.blob.arrayBuffer())))===JSON.stringify(Array.from(bytes)),'format bytes changed '+ext);
      draft=data(await svc.removeAttachment({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,attachmentId:uploaded.attachment.id}));
     }
    }
    if(which==='runFailure') {
     const key=id();faults.failNext({requestId:key,point:'runBeforeComplete',error:'OperationError'});
     const sent=data(await send('考勤制度查询',key));const failed=await completed(sent.runId);
     assert(failed.status==='failed'&&failed.retryable&&failed.error_code==='INVALID_STATE','run failure not recoverable');
     assert((await count()).messages===1,'run failure lost user message');
     const retried=data(await svc.retryRun({requestId:id(),runId:failed.id,expectedRevision:failed.revision}));
     assert(retried.runId===sent.runId&&retried.messageId===sent.messageId,'retry duplicated failed run');
     assert((await completed(sent.runId)).status==='completed','retry failed');
    }
    if(which==='sop') {
     const scenario=fixtures.scenarios.find((s:any)=>s.expertId===draft.expertId);assert(scenario,'SOP fixture missing');
     draft=data(await svc.saveDraft({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,text:'保留这段草稿',mode:'deep'}));
     const original=structuredClone(draft);
     // UI cancellation calls no mutation; persistence must retain the prior value.
     assert(data(await svc.readDraft({requestId:id(),draftId:draft.id})).text===original.text,'cancel lost draft');
     draft=data(await svc.saveDraft({requestId:id(),draftId:draft.id,expectedRevision:draft.revision,text:scenario.prompt,mode:draft.mode}));
     assert(draft.text===scenario.prompt&&draft.mode===original.mode&&draft.expertId===original.expertId&&draft.projectId===original.projectId&&JSON.stringify(draft.attachmentIds)===JSON.stringify(original.attachmentIds),'SOP changed config');
     assert((await count()).tasks===0,'SOP sent automatically');
    }
    return true;
   } finally { await repository.close(); }
  }, which);
 } finally {await context.close();}
}
test.each([
 ['T007-10 AC-128 all permitted extensions', 'formats'],
 ['T007-03 AC-027/028 history reopen', 'history'],
 ['T007-12 FLOW-102-TC2 recovery', 'recovery'],
 ['T007-04 FLOW-102-TC3 scope isolation', 'scope'],
 ['T007-05 FLOW-102-TC5 business clarification', 'business'],
 ['T007-10 AC-128 byte boundaries and reopen', 'uploadBoundary'],
 ['T007-12 run failure retry', 'runFailure'],
 ['T007-08 AC-078/079 SOP persistence', 'sop'],
 ['T007-01 AC-001/002', 'login'],
 ['T007-02/13 AC-026/027 text boundaries', 'empty'],
 ['T007-11 FLOW-102-TC1', 'idempotency'],
 ['T007-07/09 AC-076/077/129', 'draft'],
 ['T007-06/10 AC-074/075/128', 'attachment'],
 ['T007-11 transaction rollback', 'transaction'],
 ['T007-11 revision conflict', 'revision'],
])('%s', async (_name, which) => {expect(await check(which)).toBe(true);}, 30000);
