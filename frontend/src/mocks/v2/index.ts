import {createTicketAdapter} from './tickets';
import {createScheduleAdapter,syncScheduleRun} from './schedules';
import {createSkillAdapter} from './skills';
import {createOfficeOperations,officeSignature,isOfficeKnowledgeQuestion} from './office';
import {createKnowledgeAdapter,searchState,inScope} from './knowledge';
import type {V2Dependencies,V2Services,Result,Request,State,Draft,Mode,Attachment,Run,Answer,AnswerSources,AnswerSource,KnowledgeHit,RunStageId,SchedulePersistenceError} from '../../types/v2';
import {demoCredentials} from './fixtures';
const fail=(code:string,message:string):never=>{throw Object.assign(new Error(message),{code})};
const need=<T,>(value:T|undefined):T=>value??fail('NOT_FOUND','记录不存在，请重新读取');
const revision=(value:{revision:number},expected:number)=>{if(value.revision!==expected)fail('REVISION_CONFLICT','内容已更新，请重新读取后重试')};
const attachmentDto=(a:Attachment):Attachment=>({id:a.id,name:a.name,type:a.type,bytes:a.bytes,status:a.status,ownerTaskId:a.ownerTaskId,draftId:a.draftId});
const runDto=(r:Run):Run=>({id:r.id,taskId:r.taskId,messageId:r.messageId,status:r.status,steps:r.steps,answer:r.answer,error_code:r.error_code,retryable:r.retryable,revision:r.revision});
const knowledgeHit=(h:KnowledgeHit):KnowledgeHit=>({libraryId:h.libraryId,docId:h.docId,versionId:h.versionId,chunkId:h.chunkId,text:h.text,score:h.score,rank:h.rank,...(h.rerankScore===undefined?{}:{rerankScore:h.rerankScore}),...(h.rerankRank===undefined?{}:{rerankRank:h.rerankRank})});
const isKnowledgeHit=(value:unknown):value is KnowledgeHit=>{
 if(!value||typeof value!=='object')return false;const h=value as Record<string,unknown>;
 return ['libraryId','docId','versionId','chunkId','text'].every(key=>typeof h[key]==='string')&&typeof h.score==='number'&&Number.isFinite(h.score)&&typeof h.rank==='number'&&Number.isInteger(h.rank)&&h.rank>0&&
  (h.rerankScore===undefined||typeof h.rerankScore==='number'&&Number.isFinite(h.rerankScore))&&(h.rerankRank===undefined||typeof h.rerankRank==='number'&&Number.isInteger(h.rerankRank)&&h.rerankRank>0);
};
export function createSimulationAdapter({repository,fixtures,clock,faults,runProgress}:V2Dependencies):V2Services{
 const knowledge=createKnowledgeAdapter({repository,fixtures,clock,faults});
 const owner=crypto.randomUUID(),id=()=>crypto.randomUUID(),time=()=>new Date(clock.now()).toISOString();
 const officeExpertId=fixtures.experts.find(e=>e.name==='知识与办公助手')?.id??'';
 const office=createOfficeOperations({expertId:officeExpertId,id,time});
 const wrap=async<T,>(p:Request,operation:()=>Promise<T>):Promise<Result<T>>=>{
  try{return {success:true,data:await operation(),error:null,error_code:null,message:'成功',timestamp:time(),request_id:p.requestId,metadata:{simulation:true}}}
  catch(e){const error=e as {code?:string;name?:string;message?:string};const code=typeof error.code==='string'?error.code:error.name==='QuotaExceededError'?'STORAGE_FULL':'INVALID_STATE';return {success:false,data:null,error:{code,message:error.message??'保存失败，请重试'},error_code:code,message:null,timestamp:time(),request_id:p.requestId,metadata:{simulation:true}}}
 };
 const write=<P extends Request,T,>(p:P,fn:(s:State)=>T,signature=JSON.stringify(p))=>wrap(p,()=>repository.transact(s=>{
  const old=s.requests[p.requestId];if(old){if(old.signature!==signature)fail('VALIDATION','请求键已用于不同内容');return old.data as T}
  const data=fn(s);s.requests[p.requestId]={signature,data:structuredClone(data)};return data;
 },()=>faults?.consume(p.requestId,'beforeCommit')));
 const config=(expertId:string,projectId:string|null,mode:Mode)=>{if(!fixtures.experts.some(e=>e.id===expertId)||(projectId&&!fixtures.projects.some(p=>p.id===projectId))||!['quick','deep'].includes(mode))fail('VALIDATION','请选择有效专家、项目和模式')};
 const draft=(s:State,expertId:string,projectId:string|null,mode:Mode)=>{config(expertId,projectId,mode);const d:Draft={id:id(),taskId:null,expertId,projectId,mode,text:'',attachmentIds:[],revision:1};s.drafts[d.id]=d;return d};
 const steps=():Run['steps']=>[
  {id:'scope',label:'检查问题与范围',status:'running'},
  {id:'retrieve',label:'检索与排序',status:'pending'},
  {id:'compose',label:'整理结果',status:'pending'},
 ];
 // Keep execution ownership separate from request deduplication: replaying a committed
 // send/retry must never launch the same stages a second time.
 const started=new Set<string>();
 // A failed failure-write cannot be reported through persisted run state. Keep
 // delivery warnings local to this service owner until reload/recovery.
 const persistenceErrors=new Map<string,SchedulePersistenceError>();
 const execute=async(runId:string,requestId:string)=>{
  const executionKey=runId+':'+requestId;if(started.has(executionKey))return;started.add(executionKey);
  let expectedRevision:number|undefined;
  let scheduleOrigin=false,lastRunTime=0,recovering=false;
  const advance=async(change:(s:State,r:State['runs'][string])=>void,beforeCommit?:()=>void)=>{
   const next=await repository.transact(s=>{
    const r=s.runs[runId];
    if(!r||r.status!=='processing'||r.owner!==owner||r.requestId!==requestId||r.revision!==expectedRevision)return null;
    if(r.origin==='schedule'&&!recovering){const n=clock.now();if(!Number.isFinite(n)||!Number.isFinite(new Date(n).getTime()))fail('INVALID_STATE','当前时间不可用');lastRunTime=n;}
    change(s,r);if(r.origin==='schedule')syncScheduleRun(s,r,lastRunTime);r.revision++;return r.revision;
   },beforeCommit);
   if(next===null)return false;expectedRevision=next;return true;
  };
  const stage=async(stageId:RunStageId)=>{await runProgress?.beforeStage({requestId,runId,stageId})};
  const markFailed=(r:Run,code:string,stageId:RunStageId)=>{
   r.status='failed';r.error_code=code;r.retryable=!scheduleOrigin;r.answer=null;
   r.steps=r.steps.map(step=>({...step,status:step.id===stageId?'failed':step.status==='pending'||step.status==='running'?'skipped':step.status}));
  };
  try {
   const initial=await repository.read(),run=initial.runs[runId];
   if(!run||run.status!=='processing'||run.owner!==owner||run.requestId!==requestId)return;
   expectedRevision=run.revision;
   scheduleOrigin=run.origin==='schedule';lastRunTime=Date.parse(initial.scheduleRuns[runId]?.startedAt??'1970-01-01T00:00:00.000Z');
   await stage('scope');
   const message=need(initial.messages[run.messageId]),task=need(initial.tasks[run.taskId]);
   const history=Object.values(initial.messages).filter(x=>x.taskId===task.id).map(x=>x.text).join(' ');
   const scenario=fixtures.scenarios.find(x=>x.id===run.scenarioId)??fixtures.scenarios.find(x=>x.prompt===message.text);
   const kind=scenario?.kind??(task.expertId===officeExpertId&&isOfficeKnowledgeQuestion(message.text)?'knowledge':/销量|销售|出货/.test(history)?'business':/设备|门禁|摄像头|项目/.test(message.text)?'device':/考勤|入职|制度/.test(message.text)?'knowledge':null);
   const officeIntent=run.officeIntent;
   const scheduleConfirmation=scheduleOrigin&&/申请|预订|预约|订会议|创建工单|建单/.test(message.text);
   const usesKnowledge=!scheduleConfirmation&&!officeIntent&&(kind==='knowledge'||kind==='device'&&!!task.projectId);
   const answerId=id(),scope={company:!task.projectId,projectIds:task.projectId?[task.projectId]:[]};
   const base={answerId,taskId:task.id,runId,scope};
   let snapshot:AnswerSources={...base,kind:'none',query:null,queryId:null,configs:[],hits:[],error:null};
   if(!await advance((_s,r)=>{r.steps[0].status='completed';r.steps[1].status=usesKnowledge?'running':'skipped'}))return;
   if(usesKnowledge){
    await stage('retrieve');
    // Initialize only after acceptance, so a rejected send leaves no separate
    // initialization transaction or request ledger entry behind.
    const initialized=await knowledge.initializeKnowledge({requestId:requestId+(scheduleOrigin?':scheduleKnowledge':':knowledge')});if(!initialized.success)fail(initialized.error_code??'INVALID_STATE','模拟资料初始化失败');
    const state=await repository.read();
    const query=message.text.match(/入职|考勤|制度|门禁|摄像头|设备/g)?.join(' ')??message.text.trim();
    const queryId=id();
    snapshot={...base,kind:'knowledge',status:'empty',query,queryId,
     configs:Object.values(state.libraries).map(l=>({libraryId:l.id,libraryName:l.name,revision:l.revision,config:structuredClone(l.config)})),hits:[],error:null};
    try {
     const found=searchState(state,{query,projectId:task.projectId??undefined},{queryId,beforeCandidates:()=>{
      try{faults?.consume(requestId,'knowledgeSearch')}catch{fail('RETRIEVAL_FAILED','知识检索失败，请重新尝试。')}
     }});
     snapshot.hits=found.hits.map((h):AnswerSource=>{
      const doc=need(state.documents[h.docId]),version=need(state.versions[h.versionId]);
      const chunk=need(version.chunks.find(c=>c.id===h.chunkId));
      return {...knowledgeHit(h),libraryName:need(state.libraries[h.libraryId]).name,documentName:doc.name,start:chunk.start,end:chunk.end,scope:structuredClone(version.scope),contentKind:version.contentKind};
     });
     snapshot.status=snapshot.hits.length?'hit':'empty';
    }catch(error){
     if((error as {code?:string}).code!=='RETRIEVAL_FAILED')throw error;
     snapshot.status='failed';snapshot.hits=[];snapshot.error={code:'RETRIEVAL_FAILED',message:'知识检索失败，请重新尝试。'};
     const failedSnapshot=structuredClone(snapshot);
     await advance((s,r)=>{
      markFailed(r,'RETRIEVAL_FAILED','retrieve');
      r.answer={id:answerId,text:'示例数据 · 知识检索失败，尚未生成分析结果。请重试；可打开知识库查看本次失败状态。',simulation:true,scope,sources:[],data:null,retrieval:{kind:'knowledge',status:'failed'}};
      s.answerSources[answerId]=failedSnapshot;
     });return;
    }
    if(!await advance((_s,r)=>{r.steps[1].status='completed'}))return;
   }
   // The existing, single wait remains after retrieval and before composing. All
   // additional observable stage holds are injected and outside transactions.
   await clock.sleep(250);
   if(!await advance((_s,r)=>{r.steps[2].status='running'}))return;
   await stage('compose');
   const savedSources=structuredClone(snapshot);
   await advance((s,r)=>{
    try{faults?.consume(requestId,'runBeforeComplete')}catch{markFailed(r,'INVALID_STATE','compose');return}
    if(savedSources.hits.some(h=>{
     const doc=s.documents[h.docId],version=s.versions[h.versionId];
     return !doc?.retrievalEnabled||doc.activeVersionId!==h.versionId||!version||!inScope(doc.scope,task.projectId)||!inScope(version.scope,task.projectId);
    })){markFailed(r,'SOURCE_UNAVAILABLE','compose');return}
    const answer:Answer={id:answerId,text:'请选择推荐场景后继续，本轮提供示例数据。',simulation:true,scope,sources:[],data:null,retrieval:{kind:'none'}};
    if(scheduleConfirmation){answer.text='模拟提示：需要用户前往会话确认，尚未办理申请、预订或创建工单。';}
    else if(officeIntent){
     const mutation=officeIntent.kind==='create'?office.create(s,{taskId:task.id,sourceRunId:runId,scenario:officeIntent.scenario,fields:officeIntent.fields}):office.update(s,officeIntent.continuation,task.id);
     answer.officeActionId=mutation.action.id;
     answer.text=mutation.action.result?.text??(mutation.action.state==='collecting'?'请补齐下方办公事项信息。':'信息已补齐，请核对后明确确认办理。未提交至实际业务系统。');
    }
    else if(kind==='device'&&!task.projectId)answer.text='请先选择项目，再进行设备或项目分析。';
    else if(kind==='business'){
     const metric=history.match(/销售额|销量|出货量/)?.[0],period=history.match(/\d{4}年\d{1,2}月|近六个月|本季度|季度|本月|上月/)?.[0];
     if(!metric||!period)answer.text='请明确统计指标（销量、销售额或出货量）和时间范围。';
     else {const rows=fixtures.sales.filter(x=>(!task.projectId||x.projectId===task.projectId)&&x.metric===metric&&x.period===period);answer.data=rows.length?rows:null;answer.text=rows.length?`示例数据 · ${task.projectId?fixtures.projects.find(p=>p.id===task.projectId)?.name:'公司级'} · ${period} · ${metric}合计 ${rows.reduce((v,x)=>v+x.value,0)} ${rows[0].unit}。未读取真实业务系统或附件。`:'当前范围和时间暂无示例数据，请选择示例时间范围。'}
    }else if(savedSources.kind==='knowledge'){
     answer.retrieval={kind:'knowledge',status:savedSources.status};
     answer.sources=savedSources.hits.map(knowledgeHit);
     if(!savedSources.hits.length)answer.text='当前范围内暂无可用资料，请补充资料后重试。';
     else {
      const evidence=savedSources.hits.map((h,i)=>`${i+1}. ${h.documentName}：${h.text}`).join('\n');
      answer.text=message.mode==='deep'
       ?`示例数据\n\n分析\n已按当前项目范围检索启用资料，共找到 ${savedSources.hits.length} 个相关分块。以下内容仅整理这些资料，尚未检查真实设备或业务系统，不能据此确认实际故障原因。\n\n依据\n${evidence}\n\n建议\n示例建议：按所列资料逐项核对现场情况，记录检查结果；若仍无法确认原因，补充实际信息并由负责人员复核。`
       :`示例数据 · 资料要点\n${savedSources.hits.map(h=>h.text.trim().slice(0,180)).join('\n')}\n可打开知识库查看对应依据。`;
      answer.data={summary:answer.text};
     }
    }
    if(message.attachmentIds.length)answer.text+=' 附件已本地保存；分析使用示例数据，未读取实际全文。';
    r.answer=answer;r.status='completed';r.steps[2].status='completed';
    s.answerSources[answerId]=savedSources;
   },officeIntent||scheduleOrigin?()=>faults?.consume(requestId,'beforeCommit'):undefined);
  }catch(error){
   recovering=true;
   // If the page/database has closed this write also fails; its persisted run is
   // recovered by resumePending. Otherwise expose the failure instead of hanging.
   try{await advance((_s,r)=>{const current=r.steps.find(step=>step.status==='running')?.id as RunStageId|undefined;markFailed(r,typeof (error as {code?:unknown}).code==='string'?(error as {code:string}).code:(error as {name?:string}).name==='QuotaExceededError'?'STORAGE_FULL':'INVALID_STATE',current??'compose')})}catch(persistenceError){
    if(scheduleOrigin){const code=(persistenceError as {name?:string})?.name==='QuotaExceededError'?'STORAGE_FULL':'INVALID_STATE';persistenceErrors.set(runId,{runId,code,message:code==='STORAGE_FULL'?'本机存储空间不足，运行结果保存失败，失败状态也未能保存。记录仍显示上次保存的运行中状态；请释放空间后刷新页面恢复，再从定时任务重新模拟。':'运行结果保存失败，失败状态也未能保存。记录仍显示上次保存的运行中状态；请恢复本地存储后刷新页面恢复，再从定时任务重新模拟。'});}
   }
  }
 };
 const svc:V2Services={
 ...createTicketAdapter({repository,fixtures,clock,faults}),
 ...createScheduleAdapter({repository,fixtures,clock,faults,runProgress},owner,execute,steps,persistenceErrors),
 ...createSkillAdapter({repository,fixtures,clock,faults}),
 ...knowledge,
 createOfficeAction:p=>write(p,s=>office.create(s,p),officeSignature('createOfficeAction',p)),
 updateOfficeAction:p=>write(p,s=>office.update(s,p),officeSignature('updateOfficeAction',p)),
 readOfficeAction:p=>wrap(p,async()=>structuredClone(office.read(await repository.read(),p.itemId))),
 confirmOfficeAction:p=>write(p,s=>office.confirm(s,p),officeSignature('confirmOfficeAction',p)),
 cancelOfficeAction:p=>write(p,s=>office.cancel(s,p),officeSignature('cancelOfficeAction',p)),
 login:p=>wrap(p,async()=>{if(p.username!==demoCredentials.username||p.password!==demoCredentials.password)fail('VALIDATION','用户名或密码错误');return {user:{id:'demo-admin',displayName:'演示管理员'},simulation:true}}),
 listOptions:p=>wrap(p,async()=>structuredClone({experts:fixtures.experts,projects:fixtures.projects,scenarios:fixtures.scenarios})),
 createDraft:p=>write(p,s=>draft(s,p.expertId,p.projectId??null,p.mode)),
 readDraft:p=>wrap(p,async()=>need((await repository.read()).drafts[p.draftId])),
 saveDraft:p=>write(p,s=>{const d=need(s.drafts[p.draftId]);revision(d,p.expectedRevision);config(d.expertId,d.projectId,p.mode);d.text=p.text;d.mode=p.mode;d.revision++;return d}),
 switchContext:p=>write(p,s=>{const d=need(s.drafts[p.draftId]);revision(d,p.expectedRevision);config(p.expertId,p.projectId,d.mode);return d.expertId===p.expertId&&d.projectId===p.projectId?{draft:d,changed:false}:{draft:draft(s,p.expertId,p.projectId,d.mode),changed:true}}),
 uploadAttachment:async p=>{
  const bytes=new Uint8Array(await p.file.arrayBuffer()),ext=p.file.name.split('.').pop()?.toLowerCase()??'',text=new TextDecoder().decode(bytes);
  let valid=bytes.length>0&&bytes.length<=20*1024*1024;
  if(['txt','md','csv'].includes(ext)){try{valid=valid&&!!new TextDecoder('utf-8',{fatal:true}).decode(bytes).trim()}catch{valid=false}}
  else {const sig:Record<string,boolean>={pdf:text.startsWith('%PDF-'),doc:bytes.slice(0,8).join() ==='208,207,17,224,161,177,26,225',xls:bytes.slice(0,8).join()==='208,207,17,224,161,177,26,225',docx:text.startsWith('PK')&&text.includes('word/document.xml'),xlsx:text.startsWith('PK')&&text.includes('xl/workbook.xml'),jpg:bytes[0]===255&&bytes[1]===216,jpeg:bytes[0]===255&&bytes[1]===216,png:bytes.slice(0,8).join()==='137,80,78,71,13,10,26,10',webp:text.startsWith('RIFF')&&text.slice(8,12)==='WEBP'};valid=valid&&!!sig[ext]}
  if(!valid)return wrap(p,async()=>fail('VALIDATION','文件格式、编码或签名无效；文件须非空且不超过20 MiB'));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
  return write(p,s=>{const d=need(s.drafts[p.draftId]);revision(d,p.expectedRevision);if(d.attachmentIds.length>=5)fail('VALIDATION','每条消息最多5个附件');const a:Attachment & {blob:Blob}={id:id(),name:p.file.name,type:ext,bytes:p.file.size,status:'ready',ownerTaskId:null,draftId:d.id,blob:p.file};s.attachments[a.id]=a;d.attachmentIds.push(a.id);d.revision++;return {attachment:attachmentDto(a),draft:d}},JSON.stringify({...p,file:{name:p.file.name,hash}}));
 },
 removeAttachment:p=>write(p,s=>{const d=need(s.drafts[p.draftId]);revision(d,p.expectedRevision);if(!d.attachmentIds.includes(p.attachmentId))fail('VALIDATION','附件不属于当前草稿');d.attachmentIds=d.attachmentIds.filter(x=>x!==p.attachmentId);d.revision++;return d}),
 readAttachment:p=>wrap(p,async()=>attachmentDto(need((await repository.read()).attachments[p.attachmentId]))),
 downloadAttachment:p=>wrap(p,async()=>{const a=need((await repository.read()).attachments[p.attachmentId]);return {name:a.name,type:a.type,blob:a.blob}}),
 send:async p=>{
  const result=await write(p,s=>{
   const d=need(s.drafts[p.draftId]);revision(d,p.expectedRevision);config(p.expertId,p.projectId??null,p.mode);
   if(!p.text.trim()||[...p.text.trim()].length>2000||p.expertId!==d.expertId||(p.projectId??null)!==d.projectId||(p.taskId&&p.taskId!==d.taskId))fail('VALIDATION','文字须为1—2000字且与当前会话配置一致');
   if(new Set(p.attachmentIds).size!==p.attachmentIds.length||p.attachmentIds.some(a=>!d.attachmentIds.includes(a)||s.attachments[a]?.draftId!==d.id))fail('VALIDATION','附件不属于当前草稿');
   if(p.scenarioId&&!fixtures.scenarios.some(x=>x.id===p.scenarioId&&x.expertId===d.expertId))fail('VALIDATION','场景与专家不匹配');
   const officeIntent=office.intent(s,{taskId:d.taskId,expertId:d.expertId,text:p.text.trim(),scenario:p.scenarioId?fixtures.scenarios.find(x=>x.id===p.scenarioId)?.officeScenario:undefined,explicitScenario:p.scenarioId!==undefined,office:p.office});
   const taskId=d.taskId??id(),messageId=id(),runId=id();
   if(!s.tasks[taskId])s.tasks[taskId]={id:taskId,title:p.text.trim().slice(0,40),expertId:d.expertId,projectId:d.projectId,revision:1,updatedAt:time()};
   else{s.tasks[taskId].revision++;s.tasks[taskId].updatedAt=time()}
   s.messages[messageId]={id:messageId,taskId,runId,text:p.text.trim(),mode:p.mode,attachmentIds:p.attachmentIds,createdAt:time()};
   s.runs[runId]={id:runId,taskId,messageId,status:'processing',steps:steps(),answer:null,error_code:null,retryable:false,revision:1,requestId:p.requestId,scenarioId:p.scenarioId,officeIntent,owner};
   p.attachmentIds.forEach(a=>{s.attachments[a].ownerTaskId=taskId;s.attachments[a].draftId=null});
   d.taskId=taskId;d.text='';d.attachmentIds=[];d.mode=p.mode;d.revision++;return {taskId,messageId,runId};
  });if(result.data)void execute(result.data.runId,p.requestId);return result;
 },
 readSources:p=>wrap(p,async()=>{
  const state=await repository.read(),snapshot=state.answerSources[p.answerId];
  if(snapshot)return structuredClone(snapshot);
  const run=need(Object.values(state.runs).find(r=>r.answer?.id===p.answerId));
  const answer=run.answer!;
  return {answerId:answer.id,taskId:run.taskId,runId:run.id,scope:structuredClone(answer.scope),kind:'legacy',status:'unknown',query:null,queryId:null,configs:null,hits:(answer.sources as unknown[]).filter(isKnowledgeHit).map(knowledgeHit),error:null};
 }),
 readRun:p=>wrap(p,async()=>runDto(need((await repository.read()).runs[p.runId]))),
 listTasks:async p=>{let total=0;const r=await wrap(p,async()=>{if(!Number.isInteger(p.page)||p.page<1||!Number.isInteger(p.page_size)||p.page_size<1||p.page_size>100)fail('VALIDATION','分页参数无效');const all=Object.values((await repository.read()).tasks).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));total=all.length;return {items:all.slice((p.page-1)*p.page_size,p.page*p.page_size)}});return {...r,pagination:{page:p.page,page_size:p.page_size,total}}},
 readTask:p=>wrap(p,async()=>{const s=await repository.read();return {task:need(s.tasks[p.taskId]),messages:Object.values(s.messages).filter(m=>m.taskId===p.taskId),runs:Object.values(s.runs).filter(r=>r.taskId===p.taskId).map(runDto),draft:need(Object.values(s.drafts).find(d=>d.taskId===p.taskId)),officeActions:Object.values(s.officeActions).filter(a=>a.taskId===p.taskId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)),officeEvents:Object.values(s.officeEvents).filter(e=>e.taskId===p.taskId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt))}}),
 resumePending:p=>write(p,s=>{const interruptedRunIds:string[]=[];Object.values(s.runs).forEach(r=>{if(r.status==='processing'&&r.owner!==owner){r.status='interrupted';r.steps=r.steps.map(step=>({...step,status:step.status==='running'?'interrupted':step.status==='pending'?'skipped':step.status}));r.retryable=r.origin!=='schedule';r.error_code='INTERRUPTED';if(r.origin==='schedule')syncScheduleRun(s,r,clock.now());r.revision++;interruptedRunIds.push(r.id)}});return {interruptedRunIds}}),
 retryRun:async p=>{const result=await write(p,s=>{const r=need(s.runs[p.runId]);if(r.origin==='schedule')fail('INVALID_STATE','请从定时任务重新模拟，创建新的独立会话');revision(r,p.expectedRevision);if(!['failed','interrupted'].includes(r.status))fail('INVALID_STATE','当前运行不可重试');r.status='processing';r.steps=steps();r.answer=null;r.error_code=null;r.retryable=false;r.revision++;r.owner=owner;r.requestId=p.requestId;return {taskId:r.taskId,messageId:r.messageId,runId:r.id}});if(result.data)void execute(result.data.runId,p.requestId);return result}
 };return svc;
}
