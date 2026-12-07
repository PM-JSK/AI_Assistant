import {createV2Services} from '../../src/services/v2';
import {openV2Repository} from '../../src/mocks/v2/repository';
import {defaultV2Fixtures,defaultKnowledgeFixtures} from '../../src/mocks/v2/fixtures';
import {createV2FaultController} from '../../src/mocks/v2/faults';
// All business calls use the formal simulation adapter and real IndexedDB.
export async function runIntegrationCase(which:string,env:{databaseName:string;phase:string;payload?:any}) {
 const assert=(v:any,m:string)=>{if(!v)throw new Error(`T014-${which} ${m}`)};
 const stable=(v:any):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
 const eq=(a:any,b:any,m:string)=>assert(stable(a)===stable(b),`${m}: actual=${stable(a)} expected=${stable(b)}`);
 const id=()=>crypto.randomUUID(), fixtures=structuredClone(defaultV2Fixtures), faults=createV2FaultController();
 fixtures.knowledgeV2={...structuredClone(defaultKnowledgeFixtures),uploadText:'预设预览：考勤制度要求员工核对出勤记录。这是模拟资料，未提取上传全文。'};
 const repository=await openV2Repository({databaseName:env.databaseName});
 const hold=which==='04'&&env.phase==='before-reload';
 const service:any=createV2Services({repository,fixtures,faults,clock:{now:()=>Date.parse('2026-12-07T01:00:00Z'),sleep:()=>hold?new Promise<void>(()=>{}):Promise.resolve()}});
 const call=async(m:string,p:any={})=>{const input={requestId:id(),...p};const r=await service[m](input);assert(r.request_id===input.requestId&&r.metadata.simulation&&Number.isFinite(Date.parse(r.timestamp)),m+'信封');return r};
 const ok=async(m:string,p:any={})=>{const r=await call(m,p);assert(r.success&&r.error===null&&r.error_code===null&&r.data!==null,m+stable(r));return r.data};
 const bad=async(m:string,p:any,code:string)=>{const r=await call(m,p);assert(!r.success&&r.data===null&&r.error_code===code&&r.error.code===code&&r.error.message,m+stable(r));return r};
 const terminal=async(runId:string)=>{const end=performance.now()+8000;for(;;){const r=await ok('readRun',{runId});if(r.status!=='processing')return r;assert(performance.now()<end,'终态超时');await new Promise<void>(r=>requestAnimationFrame(()=>r()))}};
 const config={name:'跨模块考勤',expertId:fixtures.experts[0].id,projectId:null,prompt:'考勤制度怎么规定？',timezone:'Asia/Shanghai',timing:{kind:'weekly',weekdays:[1,5],time:'09:00'}};
 const ticketInput={title:'入口摄像头离线',projectId:'project-0',device:{kind:'catalog',catalogId:'device-0-0'},issue:'09:10起无画面',priority:'normal',files:[]};
 const send=async(text:string)=>{const d=await ok('createDraft',{expertId:fixtures.experts[0].id,mode:'quick'});const s=await ok('send',{draftId:d.id,expectedRevision:d.revision,text,expertId:d.expertId,mode:'quick',attachmentIds:[]});const run=await terminal(s.runId);eq(run.status,'completed','发送完成');assert(run.answer?.simulation,'回答示例标记');return {...s,run}};
 try {
  if(which==='01'){
   if(env.phase==='after-reload'){const p=env.payload;eq(await ok('readTicket',{ticketId:p.ticket.id}),p.ticket,'工单完整刷新');eq((await ok('readSchedule',{scheduleId:p.schedule.id})).config,config,'计划刷新');eq(await ok('readOfficeAction',{itemId:p.office.id}),p.office,'办公回执刷新');eq(await ok('readSources',{answerId:p.answerId}),p.sources,'来源快照刷新');return {ok:true};}
   await ok('initializeKnowledge');const lib=await ok('createLibrary',{name:'集成考勤资料'});
   const upload=await ok('uploadKnowledge',{libraryId:lib.id,files:[new File(['考勤资料测试原件'], '考勤.md',{type:'text/markdown'})]});assert(upload.items[0].docId,'上传成功');
   const doc=await ok('readDocument',{docId:upload.items[0].docId});const preview=await ok('previewKnowledge',{docId:doc.document.id,expectedRevision:doc.document.revision});
   const enabled=await ok('enableKnowledge',{docId:doc.document.id,expectedRevision:preview.document.revision,previewRevision:preview.version.previewRevision});assert(enabled.document.retrievalEnabled,'人工启用');
   const knowledge=await send('考勤制度怎么规定？');const sources=await ok('readSources',{answerId:knowledge.run.answer.id});assert(sources.hits.some((h:any)=>h.docId===doc.document.id),'必须命中刚启用的资料');for(const hit of sources.hits){const v=await ok('readVersion',{versionId:hit.versionId});eq(v.fullText.slice(hit.start,hit.end),hit.text,'来源版本原文');}
   const officeTask=await send('帮我申请一台显示器');const officeState=await ok('readTask',{taskId:officeTask.taskId});let office=officeState.officeActions[0];assert(office,'办公事项存在');office=(await ok('updateOfficeAction',{itemId:office.id,expectedRevision:office.revision,patch:{purpose:'办公'}})).action;office=(await ok('confirmOfficeAction',{itemId:office.id,expectedRevision:office.confirmationRevision})).action;assert(office.receipt&&office.state==='completed'&&office.simulation,'明确确认才有示例回执');
   eq((await ok('listTickets',{page:1,page_size:100})).items,[],'办公不建单');let ticket=await ok('createTicket',{input:ticketInput});ticket=await ok('assignTicket',{ticketId:ticket.id,expectedRevision:ticket.revision,ownerId:'person-0-0'});ticket=await ok('startTicket',{ticketId:ticket.id,expectedRevision:ticket.revision});ticket=await ok('closeTicket',{ticketId:ticket.id,expectedRevision:ticket.revision,recovery:'stable',result:'持续观察无掉线',files:[]});eq(ticket.status,'closed','手动关闭');
   const schedule=await ok('saveSchedule',{config});const accepted=await ok('runSchedule',{scheduleId:schedule.id,expectedRevision:schedule.revision});eq((await terminal(accepted.runId)).status,'completed','定时完成');assert(accepted.taskId!==knowledge.taskId&&accepted.taskId!==officeTask.taskId,'独立定时会话');eq((await ok('listTickets',{page:1,page_size:100})).items.map((x:any)=>x.id),[ticket.id],'定时不混工单');
   return {ok:true,payload:{ticket,schedule,office,answerId:knowledge.run.answer.id,sources}};
  }
  if(which==='02'){
   if(env.phase==='seed')return {ok:true,payload:await ok('saveSchedule',{config})};
   const d=env.payload;const input={scheduleId:d.id,expectedRevision:d.revision,config:{...config,name:env.phase==='first-tab'?'甲页保存':'乙页草稿'}};
   if(env.phase==='first-tab')await ok('saveSchedule',input);
   else{await bad('saveSchedule',input,'REVISION_CONFLICT');const latest=await ok('readSchedule',{scheduleId:d.id});eq(latest.config.name,'甲页保存','冲突不覆盖');const saved=await ok('saveSchedule',{...input,expectedRevision:latest.revision});eq(saved.config.name,'乙页草稿','重读后恢复');}
  }
  if(which==='03'){
   await ok('initializeKnowledge');await ok('saveSchedule',{config});await ok('createTicket',{input:ticketInput});
   const draft=await ok('createDraft',{expertId:fixtures.experts[0].id,mode:'quick'});
   const operations=[['saveSchedule',{config:{...config,name:'配额失败计划'}}],['createTicket',{input:{...ticketInput,title:'配额失败工单'}}],['send',{draftId:draft.id,expectedRevision:draft.revision,text:'查询2026年11月销量',expertId:draft.expertId,mode:'quick',attachmentIds:[]}]] as [string,any][];
   for(const [method,p]of operations){const requestId=id(),before=await repository.read();faults.failNext({requestId,point:'beforeCommit',error:'QuotaExceededError'});await bad(method,{...p,requestId},'STORAGE_FULL');eq(await repository.read(),before,'全部模块与请求账本原子回滚');const saved=await ok(method,{...p,requestId});if(method==='send')await terminal(saved.runId);eq(await ok(method,{...p,requestId}),saved,'同键恢复不重复');}
  }
  if(which==='04'){
   if(env.phase==='before-reload'){const schedule=await ok('saveSchedule',{config});const accepted=await ok('runSchedule',{scheduleId:schedule.id,expectedRevision:schedule.revision});eq((await ok('readRun',{runId:accepted.runId})).status,'processing','处理中刷新');return {ok:true,payload:{schedule,accepted}};}
   const {schedule,accepted}=env.payload;await ok('resumePending');const old=await ok('readRun',{runId:accepted.runId});eq(old.status,'interrupted','恢复标中断');eq(old.error_code,'INTERRUPTED','中断原因');eq(old.retryable,false,'定时旧run不支持原地重试');await bad('retryRun',{runId:old.id,expectedRevision:old.revision},'INVALID_STATE');const fresh=await ok('runSchedule',{scheduleId:schedule.id,expectedRevision:schedule.revision});assert(fresh.taskId!==accepted.taskId,'重新模拟独立会话');eq((await terminal(fresh.runId)).status,'completed','重新模拟完成');eq((await ok('readRun',{runId:accepted.runId})).status,'interrupted','不伪造旧成功');
  }
  if(which==='05'){
   if(env.phase==='after-reload'){const d=await ok('readDraft',{draftId:env.payload.id});eq(d,env.payload,'跨模块草稿完整刷新');return {ok:true};}
   let d=await ok('createDraft',{expertId:fixtures.experts[0].id,mode:'deep'});d=await ok('saveDraft',{draftId:d.id,expectedRevision:d.revision,text:'保留这段中文草稿',mode:'deep'});const a=await ok('uploadAttachment',{draftId:d.id,expectedRevision:d.revision,file:new File(['集成附件原字节'],'说明.md',{type:'text/markdown'})});d=a.draft;
   await ok('listSkills',{page:1,page_size:100});await ok('initializeKnowledge');await ok('listLibraries');await ok('listSchedules',{page:1,page_size:100});await ok('listTickets',{page:1,page_size:100});eq(await ok('readDraft',{draftId:d.id}),d,'跨模块不覆盖');eq((await ok('listTasks',{page:1,page_size:100})).items,[],'草稿不创建历史');eq(await (await ok('downloadAttachment',{attachmentId:a.attachment.id})).blob.text(),'集成附件原字节','附件仍可读');return {ok:true,payload:d};
  }
  if(which==='06'){
   eq((await ok('listTasks',{page:1,page_size:100})).items,[],'初始无历史');eq((await ok('listSchedules',{page:1,page_size:100})).stats,{total:0,enabled:0,paused:0},'初始无计划');eq((await ok('listTickets',{page:1,page_size:100})).items,[],'初始无工单');await ok('initializeKnowledge');eq((await ok('listLibraries')).items.length,8,'八预置库');eq((await ok('listSkills',{page:1,page_size:100})).items.length,9,'九预置技能');eq((await ok('listOptions')).experts.map((x:any)=>x.name),['知识与办公助手','设备分析专家','运营分析专家'],'三个预置');
  }
  return {ok:true};
 }finally{await repository.close()}
}
