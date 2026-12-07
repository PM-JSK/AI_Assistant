import type {V2Dependencies,TicketServices,TicketActor,TicketDeviceInput,TicketDevice,TicketBasicInput,TicketFileInfo,TicketSnapshot,TicketEntity,TicketDetail,TicketEvent,TicketAction,TicketStatus,TicketPriority,TicketRecovery,State,Request,Result,TicketWrite} from '../../types/v2';

const statuses:TicketStatus[]=['unassigned','assigned','processing','closed','cancelled'];
const priorities:TicketPriority[]=['normal','high','urgent'];
const recoveries:TicketRecovery[]=['unrecovered','temporary','stable'];
const actor:TicketActor={id:'demo-admin',displayName:'演示管理员',simulation:true};
const fail=(code:string,message:string):never=>{throw Object.assign(new Error(message),{code})};
const text=(v:unknown,label:string):string=>typeof v==='string'?v.trim():fail('VALIDATION',`请填写有效${label}`);
const required=(v:unknown,label:string)=>text(v,label)||fail('VALIDATION',`请填写${label}`);
const stable=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):typeof x==='string'?x.trim():x);
const snapshot=(t:TicketEntity):TicketSnapshot=>({title:t.title,projectId:t.projectId,device:structuredClone(t.device),issue:t.issue,priority:t.priority,files:structuredClone(t.files),ownerId:t.ownerId,status:t.status,recovery:t.recovery,result:t.result,cancelReason:t.cancelReason});
const detail=(s:State,t:TicketEntity):TicketDetail=>({...snapshot(t),id:t.id,number:t.number,revision:t.revision,createdAt:t.createdAt,updatedAt:t.updatedAt,simulation:true,timeline:Object.values(s.ticketEvents).filter(e=>e.ticketId===t.id).sort((a,b)=>a.revision-b.revision).map(e=>structuredClone(e))});
const identity=(projectId:string,d:TicketDevice)=>stable([projectId,d.kind,...(d.kind==='catalog'?[d.catalogId]:[d.name,d.number])]);
const files=(value:TicketFileInfo[]):TicketFileInfo[]=>{
 if(!Array.isArray(value))fail('VALIDATION','附件信息无效');
 return value.map(f=>{if(!f||typeof f.type!=='string'||!Number.isSafeInteger(f.bytes)||f.bytes<0)fail('VALIDATION','附件信息无效');return {name:required(f.name,'文件名称'),type:f.type.trim(),bytes:f.bytes}});
};
// Reject unrecognized historical records without repairing or overwriting them.
function validState(s:State){
 if(!s.tickets||!s.ticketEvents||typeof s.tickets!=='object'||typeof s.ticketEvents!=='object'||Array.isArray(s.tickets)||Array.isArray(s.ticketEvents))fail('INVALID_STATE','工单历史无法读取，请恢复有效数据后重试');
 for(const [key,t]of Object.entries(s.tickets))if(!t||t.id!==key||!statuses.includes(t.status)||!priorities.includes(t.priority)||!recoveries.includes(t.recovery)||!Number.isSafeInteger(t.revision)||t.revision<1||!t.device||!['catalog','temporary'].includes(t.device.kind)||typeof t.device.verified!=='boolean'||!Array.isArray(t.files)||typeof t.number!=='string'||typeof t.projectId!=='string'||typeof t.issue!=='string'||typeof t.device.name!=='string'||typeof t.device.number!=='string'||!(t.ownerId===null||typeof t.ownerId==='string')||!(t.cancelReason===null||typeof t.cancelReason==='string')||t.simulation!==true||typeof t.title!=='string'||typeof t.result!=='string'||!Number.isFinite(Date.parse(t.createdAt))||!Number.isFinite(Date.parse(t.updatedAt)))fail('INVALID_STATE','工单历史无法读取，请恢复有效数据后重试');
 for(const [key,e]of Object.entries(s.ticketEvents))if(!e||e.id!==key||!s.tickets[e.ticketId]||!e.after||!e.actor||!Number.isSafeInteger(e.revision))fail('INVALID_STATE','工单时间线无法读取，请恢复有效数据后重试');
}
export function createTicketAdapter({repository,fixtures,clock,faults}:V2Dependencies):TicketServices{
 const defaults={devices:[{id:'device-0-0',projectId:'project-0',name:'黄龙景区 / 入口摄像头',number:'C-03'},{id:'device-0-1',projectId:'project-0',name:'黄龙景区 / 游客中心门禁',number:'A-02'},{id:'device-1-0',projectId:'project-1',name:'海鹰科技园 / 东门门禁',number:'A-01'},{id:'device-1-1',projectId:'project-1',name:'海鹰科技园 / 地库摄像头',number:'C-08'}],people:[['王工','李工','周工'],['陈工','张工','刘工']].flatMap((names,i)=>names.map((name,j)=>({id:`person-${i}-${j}`,projectId:`project-${i}`,name})))};
 const catalog=structuredClone(fixtures.ticketCatalog??{devices:defaults.devices.filter(d=>fixtures.projects.some(p=>p.id===d.projectId)),people:defaults.people.filter(d=>fixtures.projects.some(p=>p.id===d.projectId))});
 let lastTime=new Date(0).toISOString();
 const time=()=>{const n=clock.now();if(!Number.isFinite(n)||!Number.isFinite(new Date(n).getTime()))fail('INVALID_STATE','当前时间不可用，请重试');return lastTime=new Date(n).toISOString()};
 const project=(v:unknown)=>{const id=required(v,'项目');if(!fixtures.projects.some(p=>p.id===id))fail('VALIDATION','请选择有效项目');return id};
 const device=(input:TicketDeviceInput,projectId:string):TicketDevice=>{
  if(!input||!['catalog','temporary'].includes(input.kind))fail('VALIDATION','请选择或填写设备');
  if(input.kind==='catalog'){const id=required(input.catalogId,'设备');const d=catalog.devices.find(d=>d.id===id&&d.projectId===projectId);if(!d)fail('VALIDATION','请选择本项目设备');return {kind:'catalog',catalogId:d!.id,name:d!.name,number:d!.number,verified:false,verifiedAt:null,verifiedBy:null}}
  const name=text(input.name,'设备名称'),number=text(input.number,'设备编号');if(!name&&!number)fail('VALIDATION','请填写设备名称或编号');return {kind:'temporary',catalogId:null,name,number,verified:false,verifiedAt:null,verifiedBy:null};
 };
 const basic=(input:TicketBasicInput)=>{if(!input)fail('VALIDATION','请填写工单信息');const projectId=project(input.projectId),priority=input.priority??'normal';if(!priorities.includes(priority))fail('VALIDATION','请选择有效优先级');return {title:required(input.title,'工单标题'),projectId,device:device(input.device,projectId),issue:required(input.issue,'异常描述'),priority,files:files(input.files)}};
 const person=(v:unknown,projectId:string)=>{const id=required(v,'负责人');if(!catalog.people.some(p=>p.id===id&&p.projectId===projectId))fail('VALIDATION','请选择本项目负责人');return id};
 const wrap=async<T,>(p:Request,op:()=>Promise<T>):Promise<Result<T>>=>{
  try{required(p.requestId,'请求标识');return {success:true,data:await op(),error:null,error_code:null,message:'成功',timestamp:lastTime,request_id:p.requestId,metadata:{simulation:true}}}
  catch(e){const error=e as {code?:unknown;name?:string;message?:string};const code=typeof error.code==='string'?error.code:error.name==='QuotaExceededError'?'STORAGE_FULL':'INVALID_STATE';const message=typeof error.code==='string'?error.message??'工单未保存，请重试':code==='STORAGE_FULL'?'存储空间不足，工单未保存，请释放空间后重试':'工单操作未完成，请重新读取后重试';return {success:false,data:null,error:{code,message},error_code:code,message:null,timestamp:lastTime,request_id:p.requestId,metadata:{simulation:true}}}
 };
 const write=<P extends Request>(method:string,p:P,change:(s:State,at:string)=>TicketDetail)=>wrap(p,()=>{
  const requestId=required(p.requestId,'请求标识'),signature=stable({method,...p,requestId});let committed=false;
  return repository.transact(s=>{const old=s.requests[requestId];if(old){if(old.signature!==signature)fail('VALIDATION','请求键已用于不同内容，请重新提交');return old.data as TicketDetail}validState(s);const at=time(),data=change(s,at);s.requests[requestId]={signature,data:structuredClone(data)};committed=true;return data},()=>{if(committed)faults?.consume(requestId,'beforeCommit')});
 });
 const event=(s:State,t:TicketEntity,action:TicketAction,before:TicketSnapshot|null,reason:string|null)=>{const e:TicketEvent={id:crypto.randomUUID(),ticketId:t.id,action,revision:t.revision,createdAt:t.updatedAt,actor:structuredClone(actor),reason,before,after:snapshot(t)};s.ticketEvents[e.id]=e;return detail(s,t)};
 const mutate=<P extends TicketWrite>(method:string,action:TicketAction,p:P,change:(t:TicketEntity,at:string)=>string|null)=>write(method,p,(s,at)=>{
  const t=s.tickets[required(p.ticketId,'工单编号')];if(!t)fail('NOT_FOUND','工单不存在，请重新读取');
  if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<1||p.expectedRevision!==t.revision)fail('REVISION_CONFLICT','工单已更新，请重新读取后重试');
  if(['closed','cancelled'].includes(t.status))fail('INVALID_STATE','工单已结束，只能查看历史');
  const before=snapshot(t),reason=change(t,at);t.revision++;t.updatedAt=at;return event(s,t,action,before,reason);
 });
 const state=(t:TicketEntity,allowed:TicketStatus[])=>{if(!allowed.includes(t.status))fail('INVALID_STATE','当前工单状态不能执行此操作，请先分派并开始处理')};
 const reset=(t:TicketEntity)=>{t.device.verified=false;t.device.verifiedAt=null;t.device.verifiedBy=null;t.recovery='unrecovered';t.result=''};
 const verified=(t:TicketEntity,at:string)=>{t.device.verified=true;t.device.verifiedAt=at;t.device.verifiedBy=structuredClone(actor)};
 const progress=(p:{recovery:TicketRecovery;result:string;files:TicketFileInfo[]})=>{if(!recoveries.includes(p.recovery))fail('VALIDATION','请选择有效恢复状态');return {recovery:p.recovery,result:text(p.result,'处理结果'),files:files(p.files)}};
 return {
  listTicketOptions:p=>wrap(p,async()=>{const id=project(p.projectId);return structuredClone({devices:catalog.devices.filter(d=>d.projectId===id),people:catalog.people.filter(d=>d.projectId===id)})}),
  listTickets:async p=>{let total=0;const result=await wrap(p,async()=>{
   if(!Number.isInteger(p.page)||p.page<1||!Number.isInteger(p.page_size)||p.page_size<1||p.page_size>100)fail('VALIDATION','分页参数无效');
   const f=p.filters??{};if(typeof f!=='object'||Array.isArray(f))fail('VALIDATION','筛选参数无效');
   for(const [k,v]of Object.entries(f)){if(!['keyword','projectId','status','priority','catalogId','ownerId'].includes(k)||!(typeof v==='string'||k==='ownerId'&&v===null))fail('VALIDATION','筛选参数无效')}
   if(f.status!==undefined&&!statuses.includes(f.status)||f.priority!==undefined&&!priorities.includes(f.priority))fail('VALIDATION','筛选状态无效');
   const s=await repository.read();validState(s);const keyword=f.keyword?.trim().toLowerCase();const all=Object.values(s.tickets).filter(t=>(!keyword||[t.number,t.title,t.device.name,t.device.number].some(v=>v.toLowerCase().includes(keyword)))&&(f.projectId===undefined||t.projectId===f.projectId.trim())&&(f.status===undefined||t.status===f.status)&&(f.priority===undefined||t.priority===f.priority)&&(f.catalogId===undefined||t.device.catalogId===f.catalogId.trim())&&(f.ownerId===undefined||t.ownerId===(f.ownerId===null?null:f.ownerId.trim()))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));
   total=all.length;const stats={total,unassigned:0,assigned:0,processing:0,closed:0,cancelled:0};for(const t of all)stats[t.status]++;
   return {items:all.slice((p.page-1)*p.page_size,p.page*p.page_size).map(t=>({id:t.id,number:t.number,title:t.title,projectId:t.projectId,device:structuredClone(t.device),priority:t.priority,ownerId:t.ownerId,status:t.status,recovery:t.recovery,createdAt:t.createdAt,updatedAt:t.updatedAt,revision:t.revision,simulation:true as const})),stats};
  });return {...result,...(result.success?{pagination:{page:p.page,page_size:p.page_size,total}}:{})}},
  readTicket:p=>wrap(p,async()=>{const s=await repository.read();validState(s);const t=s.tickets[required(p.ticketId,'工单编号')];if(!t)fail('NOT_FOUND','工单不存在，请重新读取');return detail(s,t)}),
  createTicket:p=>write('createTicket',p,(s,at)=>{const input=basic(p.input);const date=new Date(Date.parse(at)+8*3600000).toISOString().slice(0,10).replaceAll('-','');const prefix=`WO-${date}-`;const serial=1+Math.max(0,...Object.values(s.tickets).filter(t=>t.number.startsWith(prefix)).map(t=>Number(t.number.slice(prefix.length))));const t:TicketEntity={...input,id:crypto.randomUUID(),number:prefix+String(serial).padStart(3,'0'),revision:1,createdAt:at,updatedAt:at,simulation:true,ownerId:null,status:'unassigned',recovery:'unrecovered',result:'',cancelReason:null};if(t.device.kind==='catalog')verified(t,at);s.tickets[t.id]=t;return event(s,t,'created',null,null)}),
  editTicket:p=>mutate('editTicket','edited',p,t=>{if(t.status==='processing'&&p.input?.projectId.trim()!==t.projectId)fail('INVALID_STATE','处理中不能修改项目');const input=basic(p.input),projectChanged=input.projectId!==t.projectId,changed=identity(t.projectId,t.device)!==identity(input.projectId,input.device),oldDevice=t.device;t.title=input.title;t.issue=input.issue;t.priority=input.priority;t.files.push(...input.files);t.projectId=input.projectId;t.device=changed?input.device:oldDevice;if(changed)reset(t);if(projectChanged){t.ownerId=null;t.status='unassigned'}return null}),
  assignTicket:p=>mutate('assignTicket','assigned',p,t=>{state(t,['unassigned']);t.ownerId=person(p.ownerId,t.projectId);t.status='assigned';return null}),
  startTicket:p=>mutate('startTicket','started',p,t=>{state(t,['assigned']);person(t.ownerId,t.projectId);t.status='processing';return null}),
  verifyTicketDevice:p=>mutate('verifyTicketDevice','verified',p,(t,at)=>{if(p.confirmed!==true)fail('VALIDATION','请明确确认设备核实结果');const d=device(p.device,t.projectId);if(identity(t.projectId,t.device)!==identity(t.projectId,d)){t.device=d;reset(t)}verified(t,at);return null}),
  appendTicketProgress:p=>mutate('appendTicketProgress','progressed',p,t=>{state(t,['processing']);const value=progress(p);t.recovery=value.recovery;t.result=value.result;t.files.push(...value.files);return null}),
  transferTicket:p=>mutate('transferTicket','transferred',p,t=>{state(t,['assigned','processing']);const ownerId=person(p.ownerId,t.projectId),reason=required(p.reason,'转派原因');if(ownerId===t.ownerId)fail('VALIDATION','请选择另一位负责人');t.ownerId=ownerId;return reason}),
  closeTicket:p=>mutate('closeTicket','closed',p,t=>{state(t,['processing']);const value=progress(p),missing=[];if(!t.device.verified)missing.push('请先核实设备');if(value.recovery!=='stable')missing.push('请确认设备稳定恢复');if(!value.result)missing.push('请填写处理结果');if(missing.length)fail('INVALID_STATE',missing.join('；'));t.recovery=value.recovery;t.result=value.result;t.files.push(...value.files);t.status='closed';return null}),
  cancelTicket:p=>mutate('cancelTicket','cancelled',p,t=>{if(p.confirmed!==true)fail('VALIDATION','请确认取消工单');const reason=required(p.reason,'取消原因');t.status='cancelled';t.cancelReason=reason;return reason})
 };
}
