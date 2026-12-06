import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {OfficeAction,OfficeEvent,OfficePatch,OfficeScenario,Result,V2Services} from '../types/v2';
import Dialog from './V2Dialog';
import Icon from './V2Icon';
import './v2-office.css';

type Field={key:string;label:string;type?:'number'|'date'|'time';integer?:boolean;multiline?:boolean;hint?:string};
export const officeLabels:Record<OfficeScenario,string>={onboarding:'入职跟踪',policy:'制度导航',material:'物料申请',permission:'系统权限申请',memory:'内存适配申请',meeting:'会议室预订'};
const fields:Record<OfficeScenario,Field[]>={
 onboarding:[{key:'employeeName',label:'人员姓名'},{key:'startDate',label:'入职日期',type:'date'}],
 policy:[{key:'topic',label:'查询主题'}],
 material:[{key:'materialName',label:'物料名称'},{key:'quantity',label:'数量',type:'number',integer:true},{key:'purpose',label:'申请用途',multiline:true}],
 permission:[{key:'systemName',label:'系统名称'},{key:'permission',label:'权限项'},{key:'reason',label:'申请原因',multiline:true}],
 memory:[{key:'computerModel',label:'电脑型号'},{key:'currentMemoryGB',label:'当前内存容量（GB）',type:'number'},{key:'targetMemoryGB',label:'目标容量（GB）',type:'number'},{key:'purpose',label:'申请用途',multiline:true}],
 meeting:[{key:'date',label:'日期',type:'date'},{key:'startTime',label:'开始时间',type:'time'},{key:'endTime',label:'结束时间',type:'time'},{key:'attendees',label:'参会人数',type:'number',integer:true},{key:'location',label:'地点',multiline:true}],
};
const statuses={collecting:'待补充',awaiting_confirmation:'待确认',completed:'已完成',cancelled:'已取消'};
const readValues=(a:OfficeAction):Record<string,string>=>Object.fromEntries(Object.entries(a.fields).map(([key,value])=>[key,value===null?'':String(value)]));
type OfficeOperation='保存信息'|'确认办理'|'取消办理'|'读取事项';
// Service messages are diagnostic text; only display copy owned by this UI.
const officeErrorMessage=(code:string|undefined,operation:OfficeOperation):string=>{
 if(code==='REVISION_CONFLICT')return '事项信息已更新，请重新读取并核对后再试。未保存输入已保留。';
 if(code==='STORAGE_FULL')return '本机存储空间不足，暂时无法保存。请释放设备空间后重试，当前输入已保留。';
 if(code==='NOT_FOUND')return '未找到此办公事项，请重新打开原对话；若仍不存在，请发起新事项。';
 if(code==='VALIDATION')return '信息格式不正确，请检查表单中的日期、时间及数值后重试。';
 return operation+'未完成，请重试；如仍失败，请重新打开本对话核对事项状态。';
};
const unwrap=<T,>(r:Result<T>):T=>{if(!r.success)throw Object.assign(new Error('Office operation failed'),{code:r.error?.code??r.error_code});return r.data!};
export function OfficeSummary({action}:{action:OfficeAction}){return <dl className="v2-office-summary">{fields[action.scenario].map(field=><div key={field.key}><dt>{field.label}</dt><dd>{String((action.fields as Record<string,unknown>)[field.key]??'待补充')}</dd></div>)}</dl>}
export default function V2OfficeCard({action,events,services,disabled,onRefresh,onDirtyChange}:{action:OfficeAction;events:OfficeEvent[];services:V2Services;disabled:boolean;onRefresh:()=>Promise<void>;onDirtyChange:(id:string,dirty:boolean)=>void}){
 const [editor,setEditor]=useState(false),[discard,setDiscard]=useState(false),[cancel,setCancel]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[notice,setNotice]=useState('');
 const [values,setValues]=useState(()=>readValues(action)),[base,setBase]=useState(action),[errors,setErrors]=useState<Record<string,string>>({});
 const dirty=JSON.stringify(values)!==JSON.stringify(readValues(base));
 const root=useRef<HTMLElement>(null),form=useRef<HTMLFormElement>(null),mounted=useRef(true),working=useRef(false);
 const onDirty=useRef(onDirtyChange);onDirty.current=onDirtyChange;
 const query=action.scenario==='onboarding'||action.scenario==='policy';
 const terminal=action.state==='completed'||action.state==='cancelled';
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{onDirty.current(action.id,dirty);return()=>onDirty.current(action.id,false)},[action.id,dirty]);
 useEffect(()=>{if(!dirty){setBase(action);setValues(readValues(action))}},[action,dirty]);
 const perform=async(operation:OfficeOperation,fn:()=>Promise<void>)=>{if(working.current)return;working.current=true;setBusy(true);setError('');setNotice('');try{await fn()}catch(e){if(mounted.current){const code=e&&typeof e==='object'&&'code' in e&&typeof e.code==='string'?e.code:undefined;setError(officeErrorMessage(code,operation));setConflict(code==='REVISION_CONFLICT')}}finally{working.current=false;if(mounted.current)setBusy(false)}};
 const reload=()=>perform('读取事项',async()=>{await onRefresh();if(mounted.current){const fresh=unwrap(await services.readOfficeAction({requestId:crypto.randomUUID(),itemId:action.id}));setBase(fresh);if(!dirty)setValues(readValues(fresh));setConflict(false);setNotice('已读取最新信息，未保存输入仍保留。请核对后再保存。')}});
 const save=(e:FormEvent)=>{e.preventDefault();if(working.current)return;const nextErrors:Record<string,string>={},patch:Record<string,string|number|null>={};
  for(const field of fields[action.scenario]){const value=values[field.key]?.trim()??'';patch[field.key]=value===''?null:field.type==='number'?Number(value):value;
   if(value&&field.type==='number'&&(!Number.isFinite(Number(value))||Number(value)<=0||(field.integer&&!Number.isInteger(Number(value)))))nextErrors[field.key]=field.integer?'请输入大于 0 的整数':'请输入大于 0 的容量';
   if(value&&field.type==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))nextErrors[field.key]='请输入有效日期';
   if(value&&field.type==='time'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))nextErrors[field.key]='请输入有效时间';
  }
  if(action.scenario==='meeting'&&values.startTime&&values.endTime&&values.endTime<=values.startTime)nextErrors.endTime='结束时间须晚于开始时间';
  setErrors(nextErrors);if(Object.keys(nextErrors).length){form.current?.querySelector<HTMLElement>('[name="'+Object.keys(nextErrors)[0]+'"]')?.focus();return}
  void perform('保存信息',async()=>{unwrap(await services.updateOfficeAction({requestId:crypto.randomUUID(),itemId:action.id,expectedRevision:base.revision,patch:patch as OfficePatch}));await onRefresh();if(mounted.current){setBase({...base,fields:patch} as OfficeAction);setValues(Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,v===null?'':String(v)])));setEditor(false);setErrors({});setConflict(false);setNotice('信息已保存。');root.current?.focus({preventScroll:true})}});
 };
 const closeEditor=()=>{if(busy)return;if(dirty)setDiscard(true);else setEditor(false)};
 const isStale=dirty&&base.revision!==action.revision;
 const feedback=<>{error&&<div className="v2-office-error" role="alert">{error}{conflict&&<button type="button" disabled={busy} onClick={reload}>重新读取（保留输入）</button>}</div>}{isStale&&!conflict&&<div className="v2-office-notice" role="status">信息已在其他操作中更新。未保存输入仍在，请先重新读取。<button type="button" disabled={busy} onClick={reload}>重新读取（保留输入）</button></div>}<span className="v2-office-feedback" role="status">{busy?'正在保存…':notice}</span></>;
 const formContent=<form ref={form} className="v2-office-form" onSubmit={save} noValidate>
  <div className="v2-office-fields">{fields[action.scenario].map(field=>{const id=action.id+'-'+field.key;const common={id,name:field.key,value:values[field.key]??'',disabled:busy||disabled,autoComplete:'off',onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>{setValues({...values,[field.key]:e.target.value});setErrors({...errors,[field.key]:''})},'aria-invalid':!!errors[field.key],'aria-describedby':errors[field.key]?id+'-error':undefined};return <label className={field.multiline?'v2-office-wide':''} key={field.key} htmlFor={id}><span>{field.label}{action.missingFields.includes(field.key)&&<small>待补充</small>}</span>{field.multiline?<textarea {...common} rows={2} placeholder={'填写'+field.label+'…'}/>:<input {...common} type={field.type??'text'} inputMode={field.type==='number'?'decimal':undefined} step={field.type==='number'?(field.integer?1:'any'):undefined} placeholder={'填写'+field.label+'…'}/>} {errors[field.key]&&<span id={id+'-error'} className="v2-office-field-error">{errors[field.key]}</span>}</label>})}</div>
  {feedback}<div className="v2-office-actions"><button type="submit" className="primary" disabled={busy||disabled||isStale}>{busy?'正在保存…':query?'保存并查询':editor?'保存修改':'保存信息'}</button>{editor?<button type="button" disabled={busy} onClick={closeEditor}>取消编辑</button>:<button type="button" disabled={busy||disabled} onClick={()=>setCancel(true)}>取消办理</button>}</div>
 </form>;
 return <section ref={root} tabIndex={-1} className="v2-office-card" aria-label={officeLabels[action.scenario]} data-office-id={action.id}>
  <div className="v2-office-heading"><span className="v2-office-symbol"><Icon name={query?'search':action.scenario==='meeting'?'clock':'file'}/></span><h2>{officeLabels[action.scenario]}</h2><span className={'v2-office-state '+action.state}>{statuses[action.state]}</span></div>
  {action.state==='collecting'?<><p className="v2-muted">请补充{action.missingFields.map(key=>fields[action.scenario].find(f=>f.key===key)?.label??key).join('、')}。{query?'信息齐全后展示示例查询结果。':'信息齐全后，请核对并确认办理。'}</p>{formContent}</>:<>
   {action.state==='awaiting_confirmation'&&<p className="v2-muted">请核对以下信息，确认后生成本对话的示例办理记录。</p>}
   <OfficeSummary action={action}/>
   {action.result&&<div className="v2-office-result"><strong><Icon name="check"/>{query?'示例查询结果':'示例办理完成'}</strong>{action.receipt&&<p className="v2-office-receipt">示例办理编号 <span translate="no">{action.receipt}</span></p>}<p>{action.result.text}</p></div>}
   {action.state==='cancelled'&&<p className="v2-office-notice">本次办理已取消，未生成办理结果。</p>}
   {!editor&&feedback}
   {!terminal&&<div className="v2-office-actions"><button className="primary" disabled={busy||disabled} onClick={()=>void perform('确认办理',async()=>{unwrap(await services.confirmOfficeAction({requestId:crypto.randomUUID(),itemId:action.id,expectedRevision:action.confirmationRevision!}));await onRefresh();if(mounted.current){setConflict(false);setNotice('已保存示例结果。重复确认会返回同一编号，不会再次办理。');root.current?.focus({preventScroll:true})}})}><Icon name="check"/>确认办理</button><button disabled={busy||disabled} onClick={()=>{setBase(action);setValues(readValues(action));setErrors({});setError('');setEditor(true)}}>修改信息</button><button disabled={busy||disabled} onClick={()=>setCancel(true)}>取消办理</button></div>}
  </>}
  <p className="v2-office-boundary">示例数据，仅保留在当前对话，未提交至实际业务系统。</p>
  {events.length>0&&<details className="v2-office-history"><summary>办理记录 <span>{events.length}</span></summary><ol>{events.map(event=><li key={event.id}><div><strong>{({created:'已创建事项',updated:'已保存信息',completed:'已确认办理',cancelled:'已取消办理'})[event.kind]}</strong><time dateTime={event.createdAt}>{new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(event.createdAt))}</time></div><OfficeSummary action={event.snapshot}/>{event.snapshot.receipt&&<p>示例办理编号 {event.snapshot.receipt}</p>}{event.snapshot.result&&<p>{event.snapshot.result.text}</p>}</li>)}</ol></details>}
  {editor&&<Dialog title={'修改'+officeLabels[action.scenario]} className="v2-office-dialog" onClose={closeEditor}><div className="v2-dialog-heading"><h2>修改{officeLabels[action.scenario]}</h2><button className="v2-icon-button" disabled={busy} aria-label="关闭编辑" onClick={closeEditor}><Icon name="x"/></button></div><p className="v2-muted">保存后请重新核对确认，原确认信息随之失效。</p>{formContent}</Dialog>}
  {discard&&<Dialog title="放弃未保存修改？" onClose={()=>setDiscard(false)}><h2>放弃未保存修改？</h2><p>已保存的信息会保留，本次输入将被放弃。</p><footer><button onClick={()=>setDiscard(false)}>继续编辑</button><button className="primary" onClick={()=>{setValues(readValues(action));setBase(action);setDiscard(false);setEditor(false)}}>放弃修改</button></footer></Dialog>}
  {cancel&&<Dialog title="取消本次办理？" onClose={()=>{if(!busy)setCancel(false)}}><h2>取消本次办理？</h2><p>取消后保留现有信息，不生成办理结果。需要再次办理时可发起新事项。</p>{error&&<p role="alert" className="v2-office-field-error">{error}</p>}<footer><button disabled={busy} onClick={()=>setCancel(false)}>继续办理</button><button className="primary" disabled={busy} onClick={()=>void perform('取消办理',async()=>{unwrap(await services.cancelOfficeAction({requestId:crypto.randomUUID(),itemId:action.id,expectedRevision:action.revision}));await onRefresh();if(mounted.current){setValues(readValues(action));setBase(action);setCancel(false);setEditor(false);setConflict(false);root.current?.focus({preventScroll:true})}})}>{busy?'正在取消…':'确认取消办理'}</button></footer></Dialog>}
 </section>;
}
