import {createV2Services} from '../../src/services/v2';
import {openV2Repository} from '../../src/mocks/v2/repository';
import {defaultV2Fixtures} from '../../src/mocks/v2/fixtures';
import {createV2FaultController} from '../../src/mocks/v2/faults';
// Test-only dynamic invocation permits collection before the contracted methods exist.
export async function runTicketCase(which:string, env:{phase:string;databaseName:string}) {
 const assert=(v:unknown,m:string)=>{if(!v)throw new Error(`T013-${which}: ${m}`)};
 const stable=(x:any):string=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
 const eq=(a:any,b:any,m:string)=>assert(stable(a)===stable(b),`${m}: actual=${stable(a)} expected=${stable(b)}`);
 const id=()=>crypto.randomUUID(), fixtures=structuredClone(defaultV2Fixtures), faults=createV2FaultController();
 let repository=await openV2Repository({databaseName:env.databaseName}); const extras:typeof repository[]=[];
 let now=Date.parse('2026-12-06T01:10:00Z');const clock={now:()=>now,sleep:async()=>{}};
 let service:any=createV2Services({repository,fixtures,faults,clock});
 const invoke=async(m:string,p:any={},s=service)=>{assert(typeof s[m]==='function',`尚未实现正式服务 ${m}`);const input={requestId:id(),...p},r=await s[m](input);assert(r.request_id===input.requestId&&r.metadata?.simulation===true&&Number.isFinite(Date.parse(r.timestamp)),m+'信封');return r};
 const ok=async(m:string,p:any={},s=service)=>{const r=await invoke(m,p,s);assert(r.success===true&&r.error===null&&r.error_code===null&&r.data!==null,`${m}应成功 ${stable(r)}`);return r.data};
 const bad=async(m:string,p:any,code='VALIDATION',s=service)=>{const r=await invoke(m,p,s);assert(!r.success&&r.data===null&&r.error_code===code&&r.error?.code===code&&r.error.message,`${m}应拒绝${code}: ${stable(r)}`);return r};
 const basic=(patch:any={})=>({title:'入口摄像头离线',projectId:'project-0',device:{kind:'catalog',catalogId:'device-0-0'},issue:'09:10起无画面',priority:'normal',files:[],...patch});
 const temp={kind:'temporary',name:'临时摄像头',number:'TEMP-9'};
 const create=(patch:any={})=>ok('createTicket',{input:basic(patch)});
 const read=(d:any)=>ok('readTicket',{ticketId:typeof d==='string'?d:d.id});
 const args=(d:any,p:any={})=>({ticketId:d.id,expectedRevision:d.revision,...p});
 const mutate=(m:string,d:any,p:any={})=>ok(m,args(d,p));
 const progress={recovery:'stable',result:'持续观察无掉线',files:[]};
 const assigned=async(patch:any={})=>mutate('assignTicket',await create(patch),{ownerId:'person-0-0'});
 const processing=async(patch:any={})=>mutate('startTicket',await assigned(patch));
 const list=(filters:any={})=>ok('listTickets',{page:1,page_size:100,filters});
 const noWrite=async(m:string,p:any,code='VALIDATION')=>{const before=await repository.read();await bad(m,p,code);eq(await repository.read(),before,m+'拒绝零写入')};
 const inputOf=(d:any,patch:any={})=>basic({title:d.title,issue:d.issue,priority:d.priority,projectId:d.projectId,device:d.device.kind==='catalog'?{kind:'catalog',catalogId:d.device.catalogId}:{kind:'temporary',name:d.device.name,number:d.device.number},...patch});
 const timeline=(d:any)=>{eq(d.timeline.length,d.revision,'一版本一事件');for(const [i,e]of d.timeline.entries()){eq([e.ticketId,e.revision],[d.id,i+1],'时间线关联顺序');assert(e.id&&e.actor?.id&&e.actor?.displayName&&e.actor.simulation&&Number.isFinite(Date.parse(e.createdAt)),'事件身份时间');if(i===0)eq(e.before,null,'创建before空');else eq(e.before,d.timeline[i-1].after,'前后快照连续')}const {id:_id,number,revision,createdAt,updatedAt,simulation,timeline:_tl,...snapshot}=d;eq(d.timeline.at(-1).after,snapshot,'末事件当前值');eq(d.timeline.at(-1).createdAt,updatedAt,'更新时间一致')};
 const reopen=async()=>{await repository.close();repository=await openV2Repository({databaseName:env.databaseName});service=createV2Services({repository,fixtures,faults,clock})};
 try {
 if(which==='01'){
  eq((await list()).stats.total,0,'初始工单空');const d=await create();eq([d.status,d.ownerId,d.device.verified,d.recovery,d.revision,d.priority],['unassigned',null,true,'unrecovered',1,'normal'],'创建默认');assert(d.simulation&&/^WO-20261206-\d{3,}$/.test(d.number),'模拟编号');eq((await read(d)),d,'读回');timeline(d);
  for(const filters of [{keyword:d.title},{keyword:d.number.toLowerCase()},{keyword:'c-03'},{projectId:'project-0'},{status:'unassigned'},{priority:'normal'},{catalogId:'device-0-0'},{ownerId:null}])eq((await list(filters)).items.map((x:any)=>x.id),[d.id],'各筛选');eq((await list({projectId:'project-1',status:'unassigned'})).items,[],'组合筛选');
 }
 if(which==='02'){
  for(const patch of [{title:' '},{issue:' '},{projectId:''},{projectId:'missing'},{device:{kind:'catalog',catalogId:'device-1-0'}},{device:{kind:'temporary',name:' ',number:''}},{priority:'bad'}])await noWrite('createTicket',{input:basic(patch)});
  const d=await create();for(const ownerId of ['','missing','person-1-0'])await noWrite('assignTicket',args(d,{ownerId}));
  for(const p of ['project-0','project-1']){const o=await ok('listTicketOptions',{projectId:p});assert(o.devices.length&&o.people.length,'默认目录非空');assert([...o.devices,...o.people].every((x:any)=>x.projectId===p),'选项项目隔离')}
 }
 if(which==='03'){
  const catalog=await ok('listTicketOptions',{projectId:'project-0'});let d=await processing({device:temp});eq([d.device.verified,d.device.verifiedAt,d.device.verifiedBy],[false,null,null],'待核实');await noWrite('closeTicket',args(d,progress),'INVALID_STATE');d=await mutate('verifyTicketDevice',d,{device:temp,confirmed:true});assert(d.device.verified&&d.device.verifiedAt&&d.device.verifiedBy.simulation,'核实');d=await mutate('closeTicket',d,progress);eq(d.status,'closed','直接关闭');eq(await ok('listTicketOptions',{projectId:'project-0'}),catalog,'不新增正式设备');timeline(d);
 }
 if(which==='04'){
  let d=await create();for(const [m,p] of [['startTicket',{}],['closeTicket',progress],['appendTicketProgress',progress],['transferTicket',{ownerId:'person-0-1',reason:'交接'}]] as [string,any][])await noWrite(m,args(d,p),'INVALID_STATE');d=await mutate('assignTicket',d,{ownerId:'person-0-0'});eq(d.status,'assigned','待处理');await noWrite('assignTicket',args(d,{ownerId:'person-0-1'}),'INVALID_STATE');d=await mutate('startTicket',d);eq(d.status,'processing','处理中');eq(d.timeline.map((e:any)=>e.action),['created','assigned','started'],'顺序');timeline(d);
 }
 if(which==='05'){
  for(const [device,recovery,result]of [[temp,'stable','结果'],[{kind:'catalog',catalogId:'device-0-0'},'unrecovered','结果'],[{kind:'catalog',catalogId:'device-0-0'},'temporary','结果'],[{kind:'catalog',catalogId:'device-0-0'},'stable',' ']] as any[]){const d=await processing({device});await noWrite('closeTicket',args(d,{recovery,result,files:[]}),'INVALID_STATE');eq((await read(d)).status,'processing','条件不全不关闭')}
 }
 if(which==='06'){
  let d=await processing();for(const [recovery,result]of [['unrecovered','已检查供电'],['temporary','重连成功待观察'],['stable','持续观察无掉线']]){d=await mutate('appendTicketProgress',d,{recovery,result,files:[]});eq([d.status,d.recovery,d.result],['processing',recovery,result],'进展');}d=await mutate('closeTicket',d,progress);eq([d.status,d.result],['closed',progress.result],'正常关闭');timeline(d);eq(d.timeline.filter((e:any)=>e.action==='progressed').map((e:any)=>e.after.recovery),['unrecovered','temporary','stable'],'恢复留痕');
 }
 if(which==='07'){
  let d=await mutate('appendTicketProgress',await processing(),{...progress,recovery:'temporary'});for(const p of [{ownerId:'',reason:'交接'},{ownerId:'person-0-1',reason:' '},{ownerId:'person-0-0',reason:'交接'},{ownerId:'person-1-0',reason:'交接'}])await noWrite('transferTicket',args(d,p));const before=d;d=await mutate('transferTicket',d,{ownerId:'person-0-1',reason:'交接夜班继续观察'});eq([d.status,d.ownerId,d.result,d.recovery],['processing','person-0-1',before.result,before.recovery],'转派不丢结果');eq(d.timeline.slice(0,-1),before.timeline,'历史不丢');eq([d.timeline.at(-1).before.ownerId,d.timeline.at(-1).after.ownerId,d.timeline.at(-1).reason],['person-0-0','person-0-1','交接夜班继续观察'],'转派双方原因');timeline(d);
  const a=await assigned();eq((await mutate('transferTicket',a,{ownerId:'person-0-1',reason:'调整排班'})).status,'assigned','待处理转派保持状态');
 }
 if(which==='08'){
  for(const build of [()=>create({device:temp}),()=>assigned(),()=>processing()]){const d=await build();await noWrite('cancelTicket',args(d,{reason:' ',confirmed:true}));await noWrite('cancelTicket',args(d,{reason:'重复报障',confirmed:false}));const end=await mutate('cancelTicket',d,{reason:'重复报障',confirmed:true});eq([end.status,end.cancelReason,end.device,end.issue,end.result],['cancelled','重复报障',d.device,d.issue,d.result],'取消保历史');timeline(end)}eq((await list({status:'cancelled'})).stats.cancelled,3,'取消筛选');eq((await list({status:'closed'})).stats.total,0,'不计关闭');
 }
 if(which==='09'){
  const ended=[await mutate('closeTicket',await processing(),progress),await mutate('cancelTicket',await create({device:temp}),{reason:'误报',confirmed:true})];for(const d of ended)for(const [m,p]of [['editTicket',{input:inputOf(d)}],['assignTicket',{ownerId:'person-0-0'}],['startTicket',{}],['verifyTicketDevice',{device:temp,confirmed:true}],['appendTicketProgress',progress],['transferTicket',{ownerId:'person-0-1',reason:'交接'}],['closeTicket',progress],['cancelTicket',{reason:'重复',confirmed:true}]] as [string,any][])await noWrite(m,args(d,p),'INVALID_STATE');
 }
 if(which==='10'){
  let d=await mutate('appendTicketProgress',await processing(),progress);for(const device of [temp,{kind:'catalog',catalogId:'device-0-0'},{kind:'catalog',catalogId:'device-0-1'},temp,{...temp,number:'TEMP-10'}]){const old=d;d=await mutate('editTicket',d,{input:inputOf(d,{device})});eq([d.device.verified,d.device.verifiedAt,d.device.verifiedBy,d.recovery,d.result,d.ownerId,d.status],[false,null,null,'unrecovered','','person-0-0','processing'],'身份重置');eq(d.timeline.slice(0,-1),old.timeline,'旧记录不丢');await noWrite('closeTicket',args(d,progress),'INVALID_STATE');d=await mutate('verifyTicketDevice',d,{device,confirmed:true});d=await mutate('appendTicketProgress',d,progress)}
  d=await mutate('verifyTicketDevice',d,{device:{...temp,number:'TEMP-11'},confirmed:true});eq([d.device.verified,d.recovery,d.result],[true,'unrecovered',''],'修正核实仅核实新身份');timeline(d);
 }
 if(which==='11'){
  let d=await assigned();await noWrite('editTicket',args(d,{input:inputOf(d,{projectId:'project-1'})}));d=await mutate('editTicket',d,{input:inputOf(d,{projectId:'project-1',device:{kind:'catalog',catalogId:'device-1-0'}})});eq([d.ownerId,d.status,d.device.verified,d.recovery],[null,'unassigned',false,'unrecovered'],'改项目重置');d=await mutate('assignTicket',d,{ownerId:'person-1-0'});d=await mutate('startTicket',d);await noWrite('editTicket',args(d,{input:basic()}),'INVALID_STATE');d=await mutate('verifyTicketDevice',d,{device:{kind:'catalog',catalogId:'device-1-0'},confirmed:true});d=await mutate('appendTicketProgress',d,progress);d=await mutate('editTicket',d,{input:inputOf(d,{title:'仅改标题'})});eq([d.device.verified,d.recovery,d.result],[true,'stable',progress.result],'非身份不重置');
 }
 const actions=async()=>{
  const a=await processing(), b=await assigned(), c=await create();return [
   ['createTicket',{input:basic()}],['editTicket',args(a,{input:inputOf(a,{title:'修改标题'})})],['assignTicket',args(c,{ownerId:'person-0-0'})],['startTicket',args(b)],['verifyTicketDevice',args(a,{device:{kind:'catalog',catalogId:'device-0-0'},confirmed:true})],['appendTicketProgress',args(a,progress)],['transferTicket',args(a,{ownerId:'person-0-1',reason:'交接'})],['closeTicket',args(a,progress)],['cancelTicket',args(a,{reason:'重复',confirmed:true})]
  ] as [string,any][];
 };
 if(which==='12'){
  for(let i=0;i<9;i++){const [m,p]= (await actions())[i],requestId=id(),input={...p,requestId};if(m!=='createTicket'){await noWrite(m,{...p,expectedRevision:undefined},'REVISION_CONFLICT');await noWrite(m,{...p,expectedRevision:0},'REVISION_CONFLICT')}const first=await ok(m,input),before=await repository.read();eq(await ok(m,input),first,'同键返回原结果');eq(await repository.read(),before,'重放零写');await bad(m,{...input,...(m==='createTicket'?{input:basic({title:'异参'})}:{expectedRevision:999})});eq(await repository.read(),before,'异参零写');await bad('createTicket',{requestId,input:basic({title:'跨方法'})});}
  const input={requestId:id(),input:basic()};const before=(await list()).stats.total;const [a,b]=await Promise.all([ok('createTicket',input),ok('createTicket',input)]);eq(a,b,'并发同键');eq((await list()).stats.total,before+1,'仅一单');
 }
 if(which==='13'){
  const d=await create(),r2=await openV2Repository({databaseName:env.databaseName});extras.push(r2);const s2=createV2Services({repository:r2,fixtures,faults,clock});const results=await Promise.all([invoke('editTicket',args(d,{input:inputOf(d,{title:'甲'})})),invoke('editTicket',args(d,{input:inputOf(d,{title:'乙'})}),s2)]);eq(results.filter(x=>x.success).length,1,'一方成功');eq(results.find(x=>!x.success).error_code,'REVISION_CONFLICT','另一方冲突');let latest=await read(d);latest=await mutate('editTicket',latest,{input:inputOf(latest,{title:'重读修正'})});eq(latest.title,'重读修正','恢复');
 }
 if(which==='14'){
  for(const error of ['QuotaExceededError','OperationError'] as const)for(let i=0;i<9;i++){const [m,p]=(await actions())[i],requestId=id(),before=await repository.read();faults.failNext({requestId,point:'beforeCommit',error});await bad(m,{...p,requestId},error==='QuotaExceededError'?'STORAGE_FULL':'INVALID_STATE');eq(await repository.read(),before,'故障完整回滚');const done=await ok(m,{...p,requestId});timeline(done)}
 }
 if(which==='15'){
  if(env.phase==='before-reload'){const ds=[await processing(),await mutate('closeTicket',await processing(),progress),await mutate('cancelTicket',await create(),{reason:'重复',confirmed:true})];sessionStorage.setItem('t013-refresh',JSON.stringify(ds))}else{for(const d of JSON.parse(sessionStorage.getItem('t013-refresh')!))eq(await read(d),d,'真实刷新全字段一致')}
 }
 if(which==='16'){
  await bad('readTicket',{ticketId:'missing'},'NOT_FOUND');for(const projectId of ['','missing'])await bad('listTicketOptions',{projectId});for(const [page,page_size]of [[0,10],[1,0],[1,101],[1.5,1]])await bad('listTickets',{page,page_size});for(const filters of [{status:'bad'},{priority:'bad'}])await bad('listTickets',{page:1,page_size:10,filters});
  const ds=[];for(let i=0;i<3;i++){now++;ds.push(await create({title:'排序'+i}))}const got=[];for(let page=1;page<=4;page++){const r=await invoke('listTickets',{page,page_size:1});eq(r.pagination.total,3,'匹配总数');got.push(...r.data.items.map((x:any)=>x.id));assert(r.data.items.every((x:any)=>!('timeline'in x)),'列表不带时间线');}eq(got,ds.reverse().map(x=>x.id),'分页倒序');const before=await repository.read();await list({ownerId:'missing'});await read(ds[0]);await ok('listTicketOptions',{projectId:'project-0'});eq(await repository.read(),before,'读取零写');
 }
 if(which==='17'){
  await create();const before=await list();const histories=[];const send=async(text:string,expertId:string,projectId?:string,taskId?:string)=>{const draft=taskId?(await ok('readTask',{taskId})).draft:await ok('createDraft',{expertId,projectId,mode:'quick'});const sent=await ok('send',{draftId:draft.id,expectedRevision:draft.revision,text,expertId,projectId,mode:'quick',attachmentIds:[],...(taskId?{taskId}:{})});let run:any;const deadline=performance.now()+8000;do{run=await ok('readRun',{runId:sent.runId});if(run.status!=='processing')break;assert(performance.now()<deadline,'等待终态超时');await new Promise<void>(r=>requestAnimationFrame(()=>r()))}while(true);assert(run.status==='completed'&&run.answer?.simulation&&run.answer.text,'模拟回答完成');return {...sent,run}};
  for(const [text,expertId,projectId]of [['考勤制度怎么规定？','expert-0',undefined],['门禁设备离线问题怎么解决','expert-1','project-0'],['查询2026年11月销量','expert-2',undefined]]){const s=await send(text!,expertId!,projectId);histories.push(await ok('readTask',{taskId:s.taskId}))}
  const office=await send('帮我申请一台显示器','expert-0');const completed=await send('办公','expert-0',undefined,office.taskId);const action=await ok('readOfficeAction',{itemId:completed.run.answer.officeActionId});const receipt=await ok('confirmOfficeAction',{itemId:action.id,expectedRevision:action.confirmationRevision});assert(receipt.action.state==='completed','办公完成');eq(await list(),before,'全部对话办公无工单变动');await reopen();for(const h of histories){const after=await ok('readTask',{taskId:h.task.id});eq(after.messages,h.messages,'历史消息');eq(after.runs,h.runs,'历史回答')}
 }
 if(which==='18'){
  const baseline=await repository.inspectCounts(),file={name:'现场.log',type:'text/plain',bytes:12};let d=await create({files:[file]});d=await mutate('editTicket',d,{input:inputOf(d,{files:[{...file,name:'追加.png'}]})});eq(d.files,[file,{...file,name:'追加.png'}],'只追加元信息');for(const badFile of [{...file,name:''},{...file,bytes:-1},{...file,bytes:1.2}])await noWrite('createTicket',{input:basic({files:[badFile]})});const after=await repository.inspectCounts();for(const key of ['attachments','drafts','knowledgeDocuments','tasks'])eq((after as any)[key],(baseline as any)[key],'元信息不新增'+key);
  const original=clock.now;clock.now=()=>NaN;await noWrite('createTicket',{input:basic()},'INVALID_STATE');clock.now=original;
  await noWrite('verifyTicketDevice',args(d,{device:temp,confirmed:false}));
  const emptyFixtures:any={...fixtures,ticketCatalog:{devices:[],people:[]}};const empty=createV2Services({repository,fixtures:emptyFixtures,faults,clock});eq(await ok('listTicketOptions',{projectId:'project-0'},empty),{devices:[],people:[]},'注入空目录不回退');
  // Version-1 compatibility is exercised by a real raw IDB write, never a fake repository.
  await repository.close();
  const raw=async(value?:any)=>{const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open(env.databaseName,1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});try{return await new Promise<any>((resolve,reject)=>{const tx=db.transaction('state',value===undefined?'readonly':'readwrite'),store=tx.objectStore('state');let result:any;const req=value===undefined?store.get('current'):store.put(value,'current');req.onsuccess=()=>{result=req.result};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}};
  const old=await raw();delete old.tickets;delete old.ticketEvents;await raw(old);await reopen();eq((await list()).items,[],'旧库补空');eq(await raw(),old,'只读迁移不落盘');await create();const migrated=await raw();for(const k of Object.keys(old).filter(k=>k!=='requests'))eq(migrated[k],old[k],'迁移保留'+k);
  await repository.close();const corrupted={...migrated,tickets:{broken:{id:'broken',status:'unknown'}}};await raw(corrupted);await reopen();await bad('listTickets',{page:1,page_size:100},'INVALID_STATE');eq(await raw(),corrupted,'损坏历史不静默丢弃');
 }
 return {ok:true,case:which};
 }finally{for(const r of extras)await r.close();await repository.close()}
}
