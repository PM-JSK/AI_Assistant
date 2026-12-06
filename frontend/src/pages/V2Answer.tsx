import type {ReactNode} from 'react';
import type {Message,Run} from '../types/v2';
import Icon from './V2Icon';

const stepLabels:Record<string,string>={pending:'待处理',running:'处理中',completed:'已完成',failed:'失败',skipped:'未执行',interrupted:'已中断'};
export default function V2Answer({message,run,expertName,scopeLabel,busy,onRetry,onSources,children}:{children?:ReactNode;message:Message;run?:Run;expertName:string;scopeLabel:string;busy:boolean;onRetry:()=>void;onSources:(answerId:string)=>void}){
 const processing=run?.status==='processing';
 const current=run?.steps.find(step=>step.status==='running');
 const status=processing?(current?.label??'正在准备…'):run?.status==='completed'?'处理完成':run?.status==='interrupted'?'处理已中断':'处理失败';
 return <div className="v2-answer">
  <div className="v2-answer-heading"><span className="v2-answer-symbol"><Icon name="spark"/></span><strong>{expertName}</strong><span className="v2-example-tag">示例数据</span></div>
  {run&&<details className="v2-run-steps" open={message.mode==='deep'}>
   <summary>处理摘要 <span aria-live="polite">{status}</span></summary>
   <ol>{run.steps.map(step=><li key={step.id} data-status={step.status}><Icon name={step.status==='completed'?'check':step.status==='failed'?'x':'clock'}/><span>{step.label}</span><span>{stepLabels[step.status]??'状态未记录'}</span></li>)}</ol>
  </details>}
  {processing&&<p role="status" className="v2-muted">{current?.label??'正在准备'}…</p>}
  {run?.answer&&<div className="v2-answer-text">{run.answer.text}</div>}
  {children}
  {run?.retryable&&<div className="v2-run-error" role="alert"><p>{run.error_code==='SOURCE_UNAVAILABLE'?'引用资料在处理期间已变化，请重新执行以读取当前可用资料。':run.error_code==='RETRIEVAL_FAILED'?'本次检索失败，原问题已保留，可重新执行。':run.status==='interrupted'?'处理已中断，原问题已保留。':'本次处理未完成，原问题已保留。'}</p><button disabled={busy} onClick={onRetry}>重新执行</button></div>}
  {run?.answer&&<><div className="v2-answer-scope">范围：{scopeLabel}</div>{(run.answer.retrieval.kind==='knowledge'||(run.answer.retrieval.kind==='legacy'&&run.answer.sources.length>0))&&<div className="v2-answer-actions"><button onClick={()=>onSources(run.answer!.id)}><Icon name="book"/>打开知识库<Icon name="chevron"/></button></div>}</>}
 </div>;
}
