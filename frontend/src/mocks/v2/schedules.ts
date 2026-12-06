import type {V2Dependencies,ScheduleServices,ScheduleConfig,ScheduleEntity,ScheduleDetail,ScheduleRunItem,State,Request,Result,Run,SchedulePersistenceError} from '../../types/v2';
import {scheduleFail as fail,scheduleKeys,normalizeTiming,schedulePlan} from '../../services/schedulePlan';
const stable=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
const need=(s:State,id:string)=>s.schedules[id]??fail('NOT_FOUND','定时任务不存在，请重新读取');
const revision=(s:ScheduleEntity,r:number|undefined)=>{if(!Number.isInteger(r)||r!<=0||s.revision!==r)fail('REVISION_CONFLICT','任务已更新，请重新读取后重试')};
function normalize(c:ScheduleConfig,fixtures:V2Dependencies['fixtures']):ScheduleConfig {
 scheduleKeys(c,['name','expertId','projectId','prompt','timezone','timing']);
 if(typeof c.name!=='string'||!c.name.trim()||typeof c.prompt!=='string'||!c.prompt.trim()||[...c.prompt.trim()].length>2000||c.timezone!=='Asia/Shanghai'||!fixtures.experts.some(e=>e.id===c.expertId)||(c.projectId!==null&&!fixtures.projects.some(p=>p.id===c.projectId)))fail('VALIDATION','请填写名称、1—2000字内容，并选择有效专家、项目及北京时间计划');
 return {name:c.name.trim(),expertId:c.expertId,projectId:c.projectId,prompt:c.prompt.trim(),timezone:'Asia/Shanghai',timing:normalizeTiming(c.timing)};
}
const detail=(e:ScheduleEntity,now:number):ScheduleDetail=>({id:e.id,config:structuredClone(e.config),enabled:e.enabled,revision:e.revision,createdAt:e.createdAt,updatedAt:e.updatedAt,simulation:true,...schedulePlan(e.config.timing,e.enabled,now)});
const runDto=(r:ScheduleRunItem):ScheduleRunItem=>({runId:r.runId,scheduleId:r.scheduleId,taskId:r.taskId,status:r.status,startedAt:r.startedAt,finishedAt:r.finishedAt,summary:r.summary,error_code:r.error_code,snapshot:structuredClone(r.snapshot),simulation:true});
export function syncScheduleRun(s:State,r:Run,now:number):void {
 const row=s.scheduleRuns[r.id];if(!row||r.status==='processing')return;
 row.status=r.status==='completed'?'succeeded':'failed';row.finishedAt=new Date(Math.max(now,Date.parse(row.startedAt))).toISOString();row.error_code=r.error_code;
 const reasons:Record<string,string>={STORAGE_FULL:'本地存储空间不足',INTERRUPTED:'页面关闭或刷新导致中断',SOURCE_UNAVAILABLE:'引用资料已发生变化',RETRIEVAL_FAILED:'资料检索失败',INVALID_STATE:'模拟执行未完成'};
 row.summary=r.status==='completed'?`模拟结果：${r.answer?.text??'已完成'}`:`模拟失败：${reasons[r.error_code??'']??'执行未完成'}，请从定时任务重新模拟。`;
}
export function createScheduleAdapter(deps:V2Dependencies,owner:string,execute:(runId:string,requestId:string)=>Promise<void>,steps:()=>Run['steps'],persistenceErrors:Map<string,SchedulePersistenceError>):ScheduleServices {
 const {repository,fixtures,clock,faults}=deps;let last=0;
 const capture=()=>{const n=clock.now();if(!Number.isFinite(n)||!Number.isFinite(new Date(n).getTime()))fail('INVALID_STATE','当前时间不可用，请重试');last=n;return n};
 const envelope=async<T,>(p:Request,action:(setTime:(n:number)=>void)=>Promise<T>):Promise<Result<T>>=>{
  let timestamp=new Date(last).toISOString();
  try{if(typeof p.requestId!=='string'||!p.requestId.trim())fail('VALIDATION','请求标识不能为空');const data=await action(n=>{timestamp=new Date(n).toISOString()});return {success:true,data,error:null,error_code:null,message:'成功',timestamp,request_id:p.requestId,metadata:{simulation:true}}}
  catch(e){const err=e as {code?:string;name?:string;message?:string},code=typeof err.code==='string'?err.code:(err.name==='QuotaExceededError'?'STORAGE_FULL':'INVALID_STATE');return {success:false,data:null,error:{code,message:code==='STORAGE_FULL'?'本地存储空间不足，请释放空间后重试':err.code?err.message??'请重试':'本地模拟保存失败，请重试'},error_code:code,message:null,timestamp,request_id:p.requestId,metadata:{simulation:true}}}
 };
 const write=<P extends Request,T,>(method:string,p:P,prepare:()=>P,change:(s:State,p:P,now:number)=>T)=>envelope(p,async setTime=>{
  const input=prepare(),signature=stable({method,...input});
  const cached=(await repository.read()).requests[p.requestId];if(cached){if(cached.signature!==signature)fail('VALIDATION','请求键已用于不同内容');return structuredClone(cached.data) as T;}
  const now=capture();setTime(now);let changed=false;
  return repository.transact(s=>{const old=s.requests[p.requestId];if(old){if(old.signature!==signature)fail('VALIDATION','请求键已用于不同内容');return old.data as T;}const data=change(s,input,now);s.requests[p.requestId]={signature,data:structuredClone(data)};changed=true;return data;},()=>{if(changed)faults?.consume(p.requestId,'beforeCommit')});
 });
 const read=<T,>(p:Request,fn:(s:State,now:number)=>T)=>envelope(p,async setTime=>{const now=capture();setTime(now);return fn(await repository.read(),now)});
 const page=(p:{page:number;page_size:number})=>{if(!Number.isInteger(p.page)||p.page<1||!Number.isInteger(p.page_size)||p.page_size<1||p.page_size>100)fail('VALIDATION','分页参数无效')};
 return {
  saveSchedule:p=>write('saveSchedule',p,()=>{scheduleKeys(p,['requestId','scheduleId','expectedRevision','config']);return {...p,config:normalize(p.config,fixtures)}},(s,p,now)=>{
   const time=new Date(now).toISOString();let entity:ScheduleEntity;
   if(p.scheduleId!==undefined){entity=need(s,p.scheduleId);revision(entity,p.expectedRevision);if(stable(entity.config)!==stable(p.config)){entity.config=p.config;entity.revision++;entity.updatedAt=time;}}
   else{if(p.expectedRevision!==undefined)fail('VALIDATION','新建任务不能带版本');entity={id:crypto.randomUUID(),config:p.config,enabled:true,revision:1,createdAt:time,updatedAt:time,simulation:true};s.schedules[entity.id]=entity;}
   return detail(entity,now);
  }),
  setScheduleEnabled:p=>write('setScheduleEnabled',p,()=>{scheduleKeys(p,['requestId','scheduleId','expectedRevision','enabled']);if(typeof p.enabled!=='boolean')fail('VALIDATION','请选择启用状态');return p},(s,p,now)=>{const entity=need(s,p.scheduleId);revision(entity,p.expectedRevision);if(entity.enabled!==p.enabled){entity.enabled=p.enabled;entity.revision++;entity.updatedAt=new Date(now).toISOString();}return detail(entity,now)}),
  readSchedule:p=>read(p,(s,now)=>detail(need(s,p.scheduleId),now)),
  listSchedules:async p=>{let total=0;const result=await read(p,(s,now)=>{page(p);const all=Object.values(s.schedules).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));total=all.length;const enabled=all.filter(x=>x.enabled).length;return {items:all.slice((p.page-1)*p.page_size,p.page*p.page_size).map(e=>({id:e.id,name:e.config.name,expertId:e.config.expertId,projectId:e.config.projectId,enabled:e.enabled,revision:e.revision,simulation:true as const,...schedulePlan(e.config.timing,e.enabled,now)})),stats:{total,enabled,paused:total-enabled}}});return {...result,pagination:{page:p.page,page_size:p.page_size,total}}},
  listScheduleRuns:async p=>{let total=0;const warnings:SchedulePersistenceError[]=[];const result=await read(p,s=>{page(p);need(s,p.scheduleId);
   for(const [runId,warning] of persistenceErrors){const row=s.scheduleRuns[runId];if(!row||row.status!=='running'){persistenceErrors.delete(runId);continue;}if(row.scheduleId===p.scheduleId)warnings.push({...warning});}
   const all=Object.values(s.scheduleRuns).filter(r=>r.scheduleId===p.scheduleId).sort((a,b)=>b.startedAt.localeCompare(a.startedAt)||a.runId.localeCompare(b.runId));total=all.length;return {items:all.slice((p.page-1)*p.page_size,p.page*p.page_size).map(runDto)}});return {...result,metadata:{...result.metadata,...(warnings.length?{persistenceErrors:warnings}:{})},pagination:{page:p.page,page_size:p.page_size,total}}},
  runSchedule:async p=>{
   let accepted=false;
   const result=await write('runSchedule',p,()=>{scheduleKeys(p,['requestId','scheduleId','expectedRevision']);return p},(s,p,now)=>{
    const entity=need(s,p.scheduleId);revision(entity,p.expectedRevision);if(!entity.enabled)fail('INVALID_STATE','任务已暂停，请启用后重新模拟');const c=normalize(entity.config,fixtures);schedulePlan(c.timing,true,now);
    const taskId=crypto.randomUUID(),runId=crypto.randomUUID(),messageId=crypto.randomUUID(),draftId=crypto.randomUUID(),time=new Date(now).toISOString();
    s.tasks[taskId]={id:taskId,title:c.name,expertId:c.expertId,projectId:c.projectId,revision:1,updatedAt:time};
    s.messages[messageId]={id:messageId,taskId,runId,text:c.prompt,mode:'quick',attachmentIds:[],createdAt:time};
    s.drafts[draftId]={id:draftId,taskId,expertId:c.expertId,projectId:c.projectId,mode:'quick',text:'',attachmentIds:[],revision:1};
    s.runs[runId]={id:runId,taskId,messageId,status:'processing',steps:steps(),answer:null,error_code:null,retryable:false,revision:1,requestId:p.requestId,owner,origin:'schedule'};
    s.scheduleRuns[runId]={runId,scheduleId:entity.id,taskId,status:'running',startedAt:time,finishedAt:null,summary:'模拟运行中',error_code:null,snapshot:{scheduleId:entity.id,scheduleRevision:entity.revision,config:structuredClone(c)},simulation:true};accepted=true;return {runId,taskId};
   });if(result.data&&accepted)void execute(result.data.runId,p.requestId);return result;
  }
 };
}
