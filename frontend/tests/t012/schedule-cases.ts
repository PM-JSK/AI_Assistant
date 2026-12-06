import { createV2Services } from '../../src/services/v2';
import { openV2Repository } from '../../src/mocks/v2/repository';
import { defaultV2Fixtures } from '../../src/mocks/v2/fixtures';
import { createV2FaultController } from '../../src/mocks/v2/faults';
// Real production adapter and IndexedDB. Dynamic calls allow pre-implementation collection.
export async function runScheduleCase(which: string, env: { phase: string; databaseName: string }) {
  const assert = (v: unknown, label: string) => { if (!v) throw new Error(`T012-${which}: ${label}`); };
  const stable = (v: any): string => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x);
  const equal = (a: any, b: any, label: string) => assert(stable(a) === stable(b), `${label}\nactual=${stable(a)}\nexpected=${stable(b)}`);
  const id = () => crypto.randomUUID();
  let repository = await openV2Repository({ databaseName: env.databaseName });
  const extras: typeof repository[] = [];
  const fixtures = structuredClone(defaultV2Fixtures), faults = createV2FaultController();
  let now = Date.parse('2026-12-06T00:00:00.000Z');
  let hold = false;
  const sleepers: (() => void)[] = [];
  const clock = { now: () => now, sleep: () => hold ? new Promise<void>(resolve => sleepers.push(resolve)) : Promise.resolve() };
  let service: any = createV2Services({ repository, fixtures, faults, clock });
  const invoke = async (method: string, params: any = {}, target = service) => {
    const input = { requestId: id(), ...params };
    assert(typeof target[method] === 'function', `尚未实现正式服务 ${method}`);
    const r = await target[method](input);
    assert(r.request_id === input.requestId && r.metadata?.simulation === true, `${method} 信封关联/模拟标记`);
    assert(Number.isFinite(Date.parse(r.timestamp)), `${method} 有效响应时间`);
    return r;
  };
  const ok = async (method: string, params: any = {}, target = service) => {
    const r = await invoke(method, params, target);
    assert(r.success === true && r.data !== null && r.error === null && r.error_code === null, `${method} 应成功 ${stable(r)}`); return r.data;
  };
  const bad = async (method: string, params: any, code = 'VALIDATION', target = service) => {
    const r = await invoke(method, params, target);
    assert(r.success === false && r.data === null && r.error_code === code && r.error?.code === code && r.error.message, `${method} 应拒绝 ${code} ${stable(r)}`); return r;
  };
  const counts = async (): Promise<any> => repository.inspectCounts();
  const reopen = async () => { await repository.close(); repository = await openV2Repository({ databaseName: env.databaseName }); service = createV2Services({ repository, fixtures, faults, clock }); };
  const config = (timing: any = {kind:'weekly',weekdays:[1,5],time:'09:00'}, extra: any = {}) => ({name:'巡检摘要',expertId:fixtures.experts[0].id,projectId:null,prompt:'考勤制度怎么规定？',timezone:'Asia/Shanghai',timing,...extra});
  const create = (c = config(), extra: any = {}) => ok('saveSchedule',{config:c,...extra});
  const read = (scheduleId: string) => ok('readSchedule',{scheduleId});
  const list = (page=1,page_size=100) => ok('listSchedules',{page,page_size});
  const records = (scheduleId: string) => ok('listScheduleRuns',{scheduleId,page:1,page_size:100});
  const change = (d: any,c: any, extra: any = {}, target = service) => ok('saveSchedule',{scheduleId:d.id,expectedRevision:d.revision,config:c,...extra},target);
  const enable = (d: any,enabled: boolean,extra: any = {}) => ok('setScheduleEnabled',{scheduleId:d.id,expectedRevision:d.revision,enabled,...extra});
  const run = (d: any,extra: any = {}) => ok('runSchedule',{scheduleId:d.id,expectedRevision:d.revision,...extra});
  const terminal = async (runId: string) => {
    const end = performance.now()+8000;
    for (;;) {
      const r = await ok('readRun',{runId});
      if (r.status !== 'processing') return r;
      assert(performance.now()<end,'运行未在8秒内进入终态');
      await new Promise<void>(resolve => requestAnimationFrame(()=>resolve()));
    }
  };
  const finish = async (d: any, extra: any = {}) => { const accepted=await run(d,extra); const result=await terminal(accepted.runId); return {...accepted,result}; };
  const noSideEffects = (before: any,after: any) => { for(const k of ['officeActions','officeEvents','tickets','ticketEvents']) equal(after[k],before[k],`${k}零变更`); };
  try {
    if(which==='01') {
      equal((await list()).stats,{total:0,enabled:0,paused:0},'新库空统计'); const baseline=await counts();
      for(const timing of [{kind:'once',at:'2026-12-07T09:00'},{kind:'weekly',weekdays:[5,1,1],time:'09:00'},{kind:'interval',start:'2026-12-07T08:00',every:2,unit:'hour'}]) {
        let d=await create(config(timing)); assert(d.enabled&&d.revision===1,'新建默认启用版本1');
        const normalized={...config(timing),timing:timing.kind==='weekly'?{...timing,weekdays:[1,5]}:timing}; equal(d.config,normalized,'保存配置');
        d=await change(d,{...d.config,name:'修改后的巡检',projectId:fixtures.projects[0].id}); const original=d.config;
        const unsaved=structuredClone(original); unsaved.name='取消的值'; equal((await read(d.id)).config,original,'取消编辑不写');
        await reopen(); equal((await read(d.id)).config,original,'新实例持久读回');
        const item=(await list()).items.find((x:any)=>x.id===d.id); equal([item.name,item.projectId,item.plan],[d.config.name,d.config.projectId,d.plan],'列表与详情');
      }
      const after=await counts(); for(const k of ['tasks','messages','drafts','runs'])equal(after[k],baseline[k],'保存不建'+k);
    }
    if(which==='02') {
      const invalid:any[]=[{name:' '},{prompt:' '},{prompt:'字'.repeat(2001)},{expertId:''},{expertId:'missing'},{projectId:'missing'},{projectId:undefined},{timezone:'UTC'},{taskId:'existing'},{existingTaskId:'existing'},{mode:'deep'},{attachmentIds:[]}];
      for(const timing of [{kind:'once',at:''},{kind:'once',at:'2026-02-29T09:00'},{kind:'once',at:'2026-12-07T24:00'},{kind:'once',at:'2026-12-07T09:00Z'},{kind:'once',at:'2026-12-07T09:00:00'},{kind:'weekly',weekdays:[],time:'09:00'},{kind:'weekly',weekdays:[0],time:'09:00'},{kind:'weekly',weekdays:[8],time:'09:00'},{kind:'weekly',weekdays:[1.5],time:'09:00'},{kind:'weekly',weekdays:[1],time:'9:00'},{kind:'weekly',weekdays:[1],time:'09:60'},{kind:'unknown'}]) invalid.push({timing});
      for(const every of [null,'',0,-1,1.5,Number.MAX_SAFE_INTEGER+1,Number.MAX_SAFE_INTEGER])invalid.push({timing:{kind:'interval',start:'2026-12-07T08:00',every,unit:'day'}});
      invalid.push({timing:{kind:'interval',start:'',every:1,unit:'hour'}},{timing:{kind:'interval',start:'2026-12-07T08:00',every:1,unit:'week'}});
      const before=await counts(); for(const patch of invalid)await bad('saveSchedule',{config:config(undefined,patch)}); equal(await counts(),before,'所有非法输入零新增');
      await bad('saveSchedule',{config:config(),expectedRevision:1});
      const d=await create(config({kind:'once',at:'2028-02-29T09:00'},{name:' 名称 ',prompt:'字'.repeat(2000)})); equal(d.config.name,'名称','trim');
      await bad('saveSchedule',{scheduleId:d.id,config:d.config},'REVISION_CONFLICT');
      await create(config({kind:'weekly',weekdays:[7,6,5,4,3,2,1],time:'09:00'}));
    }
    if(which==='03') {
      now=Date.parse('2026-12-07T01:00:00.000Z');
      const cases=[{timing:{kind:'once',at:'2026-12-07T09:00'},plan:'单次 · 2026-12-07 09:00（北京时间）',next:null},{timing:{kind:'weekly',weekdays:[3,1],time:'09:00'},plan:'重复 · 周一、周三 09:00（北京时间）',next:'2026-12-09T01:00:00.000Z'},{timing:{kind:'interval',start:'2026-12-07T08:00',every:1,unit:'hour'},plan:'间隔 · 自 2026-12-07 08:00 起每 1 小时（北京时间）',next:'2026-12-07T02:00:00.000Z'}];
      for(const c of cases){ now=Date.parse('2026-12-07T01:00:00.000Z'); const d=await create(config(c.timing)); equal(d.nextPlannedAt,new Date(now).toISOString(),'等时包含'); equal(d.plan,c.plan,'计划文本'); equal(d.computedAt,new Date(now).toISOString(),'计算时间'); now++; const after=await read(d.id);equal(after.nextPlannedAt,c.next,'晚1ms');equal(after.planState,c.next?'upcoming':'past','计划状态');equal(after.revision,d.revision,'读不改revision');const paused=await enable(after,false);equal([paused.nextPlannedAt,paused.planState],[null,'paused'],'暂停优先'); }
      now=Date.parse('2026-12-06T16:30:00.000Z'); // Beijing Monday 00:30, LA Sunday
      const week=await create(config({kind:'weekly',weekdays:[7],time:'00:00'}));equal(week.nextPlannedAt,'2026-12-12T16:00:00.000Z','跨周且不依宿主时区');
      for(const [unit,next] of [['minute','2026-12-07T00:02:00.000Z'],['hour','2026-12-07T02:00:00.000Z'],['day','2026-12-09T00:00:00.000Z']]){now=Date.parse('2026-12-07T00:00:00.001Z');const d=await create(config({kind:'interval',start:'2026-12-07T08:00',every:2,unit}));equal(d.nextPlannedAt,next,'单位节拍');now=Date.parse('2026-12-06T00:00:00Z');equal((await read(d.id)).nextPlannedAt,'2026-12-07T00:00:00.000Z','开始前');}
      now=Date.parse('0098-01-01T00:00:00.000Z');const old=await create(config({kind:'once',at:'0099-01-01T08:00'}));equal(old.nextPlannedAt,'0099-01-01T00:00:00.000Z','低年份不变1900');
      const before=await counts(); const originalNow=clock.now; for(const value of [NaN,Infinity,1e20]){clock.now=()=>value;await bad('listSchedules',{page:1,page_size:100},'INVALID_STATE');}clock.now=()=>{throw new Error('clock unavailable')};await bad('saveSchedule',{config:config()},'INVALID_STATE');clock.now=originalNow;equal(await counts(),before,'故障时钟零写');
    }
    if(which==='04') {
      const a=await create(),b=await create(),c=await create();const first=await finish(a);equal(first.result.status,'completed','启用可执行');
      let paused=await enable(a,false); equal((await list(1,1)).stats,{total:3,enabled:2,paused:1},'统计不受分页影响');const before=await counts();await bad('runSchedule',{scheduleId:a.id,expectedRevision:paused.revision},'INVALID_STATE');equal(await counts(),before,'暂停拒绝无新增');equal((await records(a.id)).items.length,1,'旧记录保留');
      paused=await change(paused,{...paused.config,name:'暂停后编辑'});equal(paused.enabled,false,'保存保留暂停');const same=await enable(paused,false);equal(same.revision,paused.revision,'等值启停无新版本');await enable(paused,true);equal((await list()).stats,{total:3,enabled:3,paused:0},'恢复统计');assert(b.id!==c.id,'可同名多计划');
    }
    if(which==='05') {
      let d=await create();const old=structuredClone(d);const a=await finish(d);d=await change(d,config(undefined,{expertId:fixtures.experts[2].id,projectId:fixtures.projects[0].id,prompt:'查询2026年11月销量'}));const b=await finish(d);
      assert(a.taskId!==b.taskId&&a.runId!==b.runId,'两次动作两会话');const items=(await records(d.id)).items;equal(items.length,2,'两记录');
      for(const [accepted,source] of [[a,old],[b,d]]){const task=await ok('readTask',{taskId:accepted.taskId});equal(task.messages.length,1,'只有本次初始消息');equal(task.messages[0].text,source.config.prompt,'本次prompt');equal(task.messages[0].attachmentIds,[],'无附件继承');equal(task.messages[0].mode,'quick','固定quick');equal([task.task.expertId,task.task.projectId],[source.config.expertId,source.config.projectId],'本次专家项目');equal(task.draft.text,'','新空草稿');equal(task.runs.length,1,'本次唯一run');const rec=items.find((r:any)=>r.runId===accepted.runId);equal(rec.snapshot,{scheduleId:d.id,scheduleRevision:source.revision,config:source.config},'不可变快照');equal(rec.taskId,accepted.taskId,'正确关联');assert(rec.simulation&&rec.summary.includes('模拟')&&rec.startedAt&&rec.finishedAt,'完整记录');}
      const tasks=await ok('listTasks',{page:1,page_size:100});assert(tasks.items.some((t:any)=>t.id===a.taskId)&&tasks.items.some((t:any)=>t.id===b.taskId),'历史列表包含两个会话');
    }
    if(which==='06') {
      // Nonzero sentinels prove preservation, not merely an empty-count assertion.
      await repository.transact((s:any)=>{s.officeActions['t012-sentinel']={id:'t012-sentinel',receipt:'EXISTING',createdAt:'2026-12-01T00:00:00Z'};s.officeEvents['t012-event']={id:'t012-event'};s.tickets['t012-ticket']={id:'t012-ticket'};s.ticketEvents['t012-ticket-event']={id:'t012-ticket-event'};});
      const before=await repository.read();
      for(const prompt of ['帮我申请一台显示器','申请系统权限','申请电脑内存升级','预订明天的会议室']){const d=await create(config(undefined,{prompt}));const a=await finish(d);equal(a.result.status,'completed','办公提示为完成');assert(a.result.answer?.simulation===true,'回答标记模拟');assert(/确认/.test(a.result.answer.text),'提示用户确认');assert(!a.result.answer.officeActionId&&!/办理成功|预订成功|申请成功/.test(a.result.answer.text),'不自动办理');const task=await ok('readTask',{taskId:a.taskId});equal(task.officeActions,[],'当前会话没有办公事项');noSideEffects(before,await repository.read());}
      for(const extra of [{expertId:fixtures.experts[1].id,projectId:fixtures.projects[0].id,prompt:'设备异常，请创建工单'},{expertId:fixtures.experts[1].id,projectId:null,prompt:'设备离线怎么办'},{prompt:'无法识别的XYZ请求'}]){await finish(await create(config(undefined,extra)));noSideEffects(before,await repository.read());}
    }
    if(which==='07') {
      const requestId=id(),c=config();const d=await create(c,{requestId});const baseline=await counts();const replay=await create(c,{requestId});equal(replay,d,'保存重放原DTO');equal(await counts(),baseline,'重放零新增');await bad('saveSchedule',{requestId,config:{...c,name:'异参'}});
      const same=await change(d,d.config);equal(same.revision,d.revision,'等值保存');const other=await openV2Repository({databaseName:env.databaseName});extras.push(other);const s2:any=createV2Services({repository:other,fixtures,faults,clock});const updated=await change(d,{...c,name:'新版本'});await bad('saveSchedule',{scheduleId:d.id,expectedRevision:d.revision,config:{...c,name:'旧覆盖'}},'REVISION_CONFLICT',s2);equal((await read(d.id)).config.name,'新版本','不丢新值');
      const rid=id(),accepted=await finish(updated,{requestId:rid});const paused=await enable(updated,false);const before=await counts();equal(await run(updated,{requestId:rid}),{taskId:accepted.taskId,runId:accepted.runId},'暂停后原键重放');equal(await counts(),before,'不重复执行');await bad('runSchedule',{requestId:rid,scheduleId:d.id,expectedRevision:paused.revision});await bad('setScheduleEnabled',{requestId:rid,scheduleId:d.id,expectedRevision:paused.revision,enabled:true});
    }
    if(which==='08') {
      for(const error of ['QuotaExceededError','OperationError'] as const){const code=error==='QuotaExceededError'?'STORAGE_FULL':'INVALID_STATE';const createRequest=id(),initial=await repository.read();faults.failNext({requestId:createRequest,point:'beforeCommit',error});await bad('saveSchedule',{requestId:createRequest,config:config()},code);equal(await repository.read(),initial,'创建失败原子回滚');let d=await create(config(),{requestId:createRequest});for(const method of ['saveSchedule','setScheduleEnabled','runSchedule']){const requestId=id();const params=method==='saveSchedule'?{scheduleId:d.id,expectedRevision:d.revision,config:{...d.config,name:'保存失败'}}:method==='setScheduleEnabled'?{scheduleId:d.id,expectedRevision:d.revision,enabled:false}:{scheduleId:d.id,expectedRevision:d.revision};const before=await repository.read();faults.failNext({requestId,point:'beforeCommit',error});await bad(method,{...params,requestId},code);equal(await repository.read(),before,'整个state及request原子回滚');const retried=await ok(method,{...params,requestId});if(method==='runSchedule')await terminal(retried.runId);else d=retried;if(!d.enabled)d=await enable(d,true);}}
    }
    if(which==='09') {
      const d=await create(),requestId=id();faults.failNext({requestId,point:'runBeforeComplete',error:'OperationError'});const a=await finish(d,{requestId});equal(a.result.status,'failed','受理后失败');equal(a.result.error_code,'INVALID_STATE','失败原因');const failed=(await records(d.id)).items[0];equal([failed.taskId,failed.status,failed.error_code],[a.taskId,'failed','INVALID_STATE'],'失败关联');assert(failed.summary.includes('模拟')&&failed.finishedAt,'失败摘要及时间');await bad('retryRun',{runId:a.runId,expectedRevision:a.result.revision},'INVALID_STATE');const b=await finish(d);assert(a.taskId!==b.taskId,'重试新会话');equal((await records(d.id)).items.length,2,'旧失败留存');
      // Completion transaction failure differs from acceptance rollback.
      for (const error of ['QuotaExceededError','OperationError'] as const) {
        let release!:()=>void; let arrive!:()=>void;
        const reached=new Promise<void>(r=>arrive=r), gate=new Promise<void>(r=>release=r);
        const requestId=id();
        service=createV2Services({repository,fixtures,faults,clock,runProgress:{beforeStage:async p=>{if(p.requestId===requestId&&p.stageId==='compose'){arrive();await gate;}}}});
        const accepted=await run(d,{requestId});
        let timer:ReturnType<typeof setTimeout>|undefined;
        try {await Promise.race([reached,new Promise<never>((_r,reject)=>{timer=setTimeout(()=>reject(new Error('compose stage未到达')),8000)})]);}
        finally{if(timer)clearTimeout(timer);}
        faults.failNext({requestId,point:'beforeCommit',error});release();
        const failed=await terminal(accepted.runId);equal([failed.status,failed.error_code],['failed',error==='QuotaExceededError'?'STORAGE_FULL':'INVALID_STATE'],'完成事务失败映射');assert(!failed.answer,'不能持久成功回答');
        const row=(await records(d.id)).items.find((r:any)=>r.runId===accepted.runId);equal([row.status,row.taskId],['failed',accepted.taskId],'完成失败记录与会话一致');
      }
      const failingClock={now:()=>now,sleep:async()=>{throw new Error('sleep failed')}};
      service=createV2Services({repository,fixtures,faults,clock:failingClock});const clockFailure=await finish(d);equal([clockFailure.result.status,clockFailure.result.error_code],['failed','INVALID_STATE'],'受理后时钟失败持久化');

    }
    if(which==='10') {
      hold=true;const d=await create();const accepted=await run(d);equal((await ok('readRun',{runId:accepted.runId})).status,'processing','挂起处理中');const r2=await openV2Repository({databaseName:env.databaseName});extras.push(r2);const s2:any=createV2Services({repository:r2,fixtures,faults,clock});const resumed=await ok('resumePending',{},s2);assert(resumed.interruptedRunIds.includes(accepted.runId),'识别中断');const interrupted=await ok('readRun',{runId:accepted.runId},s2);equal([interrupted.status,interrupted.error_code],['interrupted','INTERRUPTED'],'中断原因');const records2=await ok('listScheduleRuns',{scheduleId:d.id,page:1,page_size:100},s2);equal([records2.items[0].status,records2.items[0].taskId],['failed',accepted.taskId],'记录联动');hold=false;sleepers.splice(0).forEach(resolve=>resolve());const newRun=await ok('runSchedule',{scheduleId:d.id,expectedRevision:d.revision},s2);assert(newRun.taskId!==accepted.taskId,'新动作新会话');await terminal(newRun.runId);equal((await ok('readRun',{runId:accepted.runId})).status,'interrupted','迟到结果不覆盖');
    }
    if(which==='11') {
      const key='t012-reload';if(env.phase==='before-reload'){const d=await create();const a=await finish(d);sessionStorage.setItem(key,JSON.stringify({d,a}));}else{const {d,a}=JSON.parse(sessionStorage.getItem(key)!);equal((await read(d.id)).config,d.config,'刷新配置');equal(await ok('readRun',{runId:a.runId}),a.result,'刷新运行');equal((await records(d.id)).items[0].taskId,a.taskId,'刷新关联');equal((await ok('readTask',{taskId:a.taskId})).messages.length,1,'刷新不自动执行');equal((await counts()).tasks,1,'无新增会话');}
    }
    if(which==='12') {
      for(const expert of fixtures.experts){now++;const d=await create(config(undefined,{expertId:expert.id,projectId:fixtures.projects[0].id}));const a=await finish(d);const task=await ok('readTask',{taskId:a.taskId});equal(task.task.expertId,expert.id,'三专家原样冻结');equal(task.task.projectId,fixtures.projects[0].id,'项目冻结');}
      const first=await invoke('listSchedules',{page:1,page_size:2}),second=await invoke('listSchedules',{page:2,page_size:2});equal(first.pagination.total,3,'全量分页');equal(new Set([...first.data.items,...second.data.items].map((x:any)=>x.id)).size,3,'分页不漏不重');equal((await list(9,2)).items,[],'越界空');
      const before=await repository.read();for(const p of [{page:0,page_size:1},{page:1,page_size:101},{page:1.5,page_size:1}])await bad('listSchedules',p);for(const method of ['readSchedule','listScheduleRuns'])await bad(method,{scheduleId:'missing',page:1,page_size:10},'NOT_FOUND');equal(await repository.read(),before,'读取无副作用');
      // Legacy state/current lacks only the newly introduced dictionaries.
      await repository.transact((s:any)=>{delete s.schedules;delete s.scheduleRuns;});
      const legacy=await repository.read();await reopen();const normalized:any=await repository.read();
      for(const key of ['tasks','messages','runs','drafts','requests','skills','libraries','officeActions'])equal(normalized[key],(legacy as any)[key],`旧库保留${key}`);
      equal((await list()).stats,{total:0,enabled:0,paused:0},'缺调度字段兼容空库');

    }
    return {ok:true,which};
  } finally { hold=false;sleepers.splice(0).forEach(resolve=>resolve());await repository.close();for(const repo of extras)await repo.close(); }
}
