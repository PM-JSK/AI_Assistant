import type {OfficeAction,OfficeEvent,OfficeMutation,OfficePatch,OfficeScenario,OfficeContinuation,OfficeRunIntent,State} from '../../types/v2';

const fail=(code:string,message:string):never=>{throw Object.assign(new Error(message),{code})};
const schemas={
 onboarding:{employeeName:'text',startDate:'date'},policy:{topic:'text'},
 material:{materialName:'text',quantity:'integer',purpose:'text'},
 permission:{systemName:'text',permission:'text',reason:'text'},
 memory:{computerModel:'text',currentMemoryGB:'number',targetMemoryGB:'number',purpose:'text'},
 meeting:{date:'date',startTime:'time',endTime:'time',attendees:'integer',location:'text'},
} as const;
const titles:Record<OfficeScenario,string>={onboarding:'入职跟踪',policy:'制度导航',material:'物料申请',permission:'系统权限申请',memory:'内存适配申请',meeting:'会议室预订'};
const query=(scenario:OfficeScenario)=>scenario==='onboarding'||scenario==='policy';
const calendarDate=(value:string)=>{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const [year,month,day]=value.split('-').map(Number);
 const max=[31,year%4===0&&(year%100!==0||year%400===0)?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
 return year>0&&!!max&&day>=1&&day<=max;
};
// The signature preserves malformed numeric values as distinct from clearing a
// field, so an invalid replay cannot reuse a prior successful null patch.
export const officeSignature=(method:string,input:unknown)=>method+':'+JSON.stringify(input,(_key,value)=>{
 if(typeof value==='number'&&!Number.isFinite(value))return {invalidNumber:String(value)};
 return value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))):value;
});
export const isOfficeKnowledgeQuestion=(text:string)=>/如何|怎么|怎样|流程|规定|政策|条件|考勤制度查询|入职流程查询/.test(text);

function fieldsFor(scenario:OfficeScenario,old:OfficePatch|undefined,patch:OfficePatch|undefined):OfficeAction['fields'] {
 if(!Object.hasOwn(schemas,scenario))fail('VALIDATION','请选择有效的办公场景');
 if(patch!==undefined&&(!patch||typeof patch!=='object'||Array.isArray(patch)))fail('VALIDATION','办公字段须为表单内容');
 const schema=schemas[scenario] as Record<string,string>;
 const fields:Record<string,string|number|null>={...Object.fromEntries(Object.keys(schema).map(k=>[k,null])),...old};
 for(const [key,value] of Object.entries(patch??{})){
  if(!Object.hasOwn(schema,key))fail('VALIDATION','包含不属于本场景的字段');
  if(value===undefined)continue;
  if(value===null){fields[key]=null;continue}
  const type=schema[key];
  if(type==='number'||type==='integer'){
   if(typeof value!=='number'||!Number.isFinite(value)||value<=0||(type==='integer'&&!Number.isInteger(value)))fail('VALIDATION',type==='integer'?'数量和人数须为正整数':'内存容量须为大于零的数值');
   fields[key]=value;
  }else{
   if(typeof value!=='string')fail('VALIDATION','文字字段须填写文字');
   const trimmed=(value as string).trim();
   if(trimmed&&type==='date'&&!calendarDate(trimmed))fail('VALIDATION','日期须为有效的 YYYY-MM-DD');
   if(trimmed&&type==='time'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed))fail('VALIDATION','时间须为有效的 HH:mm');
   fields[key]=trimmed||null;
  }
 }
 if(scenario==='meeting'&&fields.startTime!==null&&fields.endTime!==null&&fields.endTime<=fields.startTime)fail('VALIDATION','结束时间须晚于开始时间');
 return fields as OfficeAction['fields'];
}

export function createOfficeOperations({expertId,id,time}:{expertId:string;id:()=>string;time:()=>string}){
 const task=(s:State,taskId:string)=>{
  const t=s.tasks[taskId];if(!t)return fail('NOT_FOUND','任务不存在，请重新读取');
  if(t.expertId!==expertId)fail('VALIDATION','请在知识与办公助手中办理办公事项');
  return t;
 };
 const read=(s:State,itemId:string)=>{
  const a=s.officeActions[itemId];if(!a)return fail('NOT_FOUND','办公事项不存在，请重新读取');
  return a;
 };
 const revision=(a:OfficeAction,expected:number)=>{
  if(!Number.isInteger(expected)||expected<=0||a.revision!==expected)fail('REVISION_CONFLICT','办公事项已更新，请重新读取后重试');
 };
 const latest=(s:State,a:OfficeAction):OfficeMutation=>{
  const event=Object.values(s.officeEvents).filter(e=>e.itemId===a.id).at(-1);
  if(!event)return fail('INVALID_STATE','办公历史不完整，请重新读取');
  return {action:structuredClone(a),event:structuredClone(event)};
 };
 const record=(s:State,a:OfficeAction,kind:OfficeEvent['kind']):OfficeMutation=>{
  const event:OfficeEvent={id:id(),itemId:a.id,taskId:a.taskId,kind,createdAt:a.updatedAt,snapshot:structuredClone(a)};
  s.officeActions[a.id]=a;s.officeEvents[event.id]=event;
  const t=task(s,a.taskId);t.updatedAt=a.updatedAt;t.revision++;
  return {action:structuredClone(a),event:structuredClone(event)};
 };
 const settle=(a:OfficeAction)=>{
  a.missingFields=Object.entries(a.fields).filter(([,value])=>value===null).map(([key])=>key);
  a.receipt=null;a.result=null;a.confirmationRevision=null;
  if(a.missingFields.length)a.state='collecting';
  else if(a.scenario==='onboarding'||a.scenario==='policy'){
   a.state='completed';
   a.result={kind:'query',text:a.scenario==='onboarding'
    ?`示例结果 · ${a.fields.employeeName}，入职日期 ${a.fields.startDate}。请按清单准备入职材料、联系入职负责人确认报到安排。未读取实际人事系统。`
    :`示例结果 · ${a.fields.topic}。请在公司制度目录查找对应条目，并向制度负责人核对当前有效规定。未读取实际制度系统。`};
  }else{a.state='awaiting_confirmation';a.confirmationRevision=a.revision}
 };
 const create=(s:State,p:{taskId:string;scenario:OfficeScenario;fields?:OfficePatch;sourceRunId?:string}):OfficeMutation=>{
  task(s,p.taskId);
  const fields=fieldsFor(p.scenario,undefined,p.fields),now=time();
  const a={id:id(),taskId:p.taskId,sourceRunId:p.sourceRunId??null,scenario:p.scenario,fields,missingFields:[],state:'collecting',revision:1,confirmationRevision:null,cancelledFromRevision:null,receipt:null,result:null,createdAt:now,updatedAt:now,simulation:true} as OfficeAction;
  settle(a);return record(s,a,'created');
 };
 const checkUpdate=(s:State,p:OfficeContinuation,taskId?:string)=>{
  const a=read(s,p.itemId);task(s,a.taskId);
  if(taskId!==undefined&&a.taskId!==taskId)fail('VALIDATION','办公事项不属于当前对话');
  if(a.state==='completed'||a.state==='cancelled')fail('INVALID_STATE','该事项已结束，请新建事项');
  revision(a,p.expectedRevision);
  return {action:a,fields:fieldsFor(a.scenario,a.fields,p.patch)};
 };
 const update=(s:State,p:OfficeContinuation,taskId?:string):OfficeMutation=>{
  const {action,fields}=checkUpdate(s,p,taskId);
  if(JSON.stringify(fields)===JSON.stringify(action.fields))return latest(s,action);
  const a={...action,fields,revision:action.revision+1,updatedAt:time()} as OfficeAction;
  settle(a);return record(s,a,'updated');
 };
 const confirm=(s:State,p:{itemId:string;expectedRevision:number}):OfficeMutation=>{
  const a=read(s,p.itemId);task(s,a.taskId);
  if(a.state==='cancelled'||a.state==='completed'&&query(a.scenario))fail('INVALID_STATE','该事项无需确认或已取消');
  if(a.state==='completed'){
   if(!Number.isInteger(p.expectedRevision)||p.expectedRevision<=0||p.expectedRevision!==a.confirmationRevision)fail('REVISION_CONFLICT','确认信息已更新，请重新读取');
   return latest(s,a);
  }
  revision(a,p.expectedRevision);
  if(a.state!=='awaiting_confirmation')fail('INVALID_STATE','请先补齐必填信息');
  if(a.confirmationRevision!==p.expectedRevision)fail('REVISION_CONFLICT','确认信息已更新，请重新读取');
  const receipt='OFFICE-'+id();
  const completed:OfficeAction={...a,state:'completed',receipt,result:{kind:'receipt',text:`示例结果 · ${titles[a.scenario]}已记录。示例办理编号：${receipt}。未提交至实际业务系统。`},revision:a.revision+1,updatedAt:time()};
  return record(s,completed,'completed');
 };
 const cancel=(s:State,p:{itemId:string;expectedRevision:number}):OfficeMutation=>{
  const a=read(s,p.itemId);task(s,a.taskId);
  if(a.state==='completed')fail('INVALID_STATE','已结束的事项不能取消');
  if(a.state==='cancelled'){
   if(!Number.isInteger(p.expectedRevision)||p.expectedRevision<=0||![a.revision,a.cancelledFromRevision].includes(p.expectedRevision))fail('REVISION_CONFLICT','取消信息已更新，请重新读取');
   return latest(s,a);
  }
  revision(a,p.expectedRevision);
  return record(s,{...a,state:'cancelled',revision:a.revision+1,cancelledFromRevision:a.revision,confirmationRevision:null,receipt:null,result:null,updatedAt:time()},'cancelled');
 };
 const intent=(s:State,p:{taskId:string|null;expertId:string;text:string;scenario?:OfficeScenario;explicitScenario:boolean;office?:OfficeContinuation}):OfficeRunIntent|undefined=>{
  if(p.office!==undefined){
   if(p.explicitScenario)fail('VALIDATION','办公补充与新场景不能同时选择');
   if(!p.office||typeof p.office!=='object')fail('VALIDATION','请选择要补充的办公事项');
   const a=read(s,p.office.itemId);
   if(a.taskId!==p.taskId)fail('VALIDATION','办公事项不属于当前对话');
   checkUpdate(s,p.office,a.taskId);return {kind:'update',continuation:structuredClone(p.office)};
  }
  if(p.expertId!==expertId)return;
  let scenario=p.scenario;
  if(!scenario){
   if(p.explicitScenario||isOfficeKnowledgeQuestion(p.text))return;
   const matches:OfficeScenario[]=[];
   if(/入职跟踪/.test(p.text))matches.push('onboarding');
   if(/制度导航/.test(p.text))matches.push('policy');
   if(/申请/.test(p.text)){
    if(/显示器|物料/.test(p.text))matches.push('material');
    if(/权限/.test(p.text))matches.push('permission');
    if(/内存/.test(p.text))matches.push('memory');
   }
   if(/预订|预约/.test(p.text)&&/会议室/.test(p.text))matches.push('meeting');
   if(matches.length>1)return;
   scenario=matches[0];
  }
  if(scenario)return {kind:'create',scenario,fields:scenario==='material'&&/一台显示器/.test(p.text)?{materialName:'显示器',quantity:1}:{}};
  if(p.text.trim()==='办公'&&p.taskId){
   const pending=Object.values(s.officeActions).filter(a=>a.taskId===p.taskId&&(a.state==='collecting'||a.state==='awaiting_confirmation'));
   const a=pending[0];
   if(pending.length===1&&a.scenario==='material'&&a.missingFields.length===1&&a.missingFields[0]==='purpose')return {kind:'update',continuation:{itemId:a.id,expectedRevision:a.revision,patch:{purpose:'办公'}}};
  }
 };
 return {read,create,update,confirm,cancel,intent};
}
