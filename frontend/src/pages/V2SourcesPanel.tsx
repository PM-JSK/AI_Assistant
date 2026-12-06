import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {AnswerSource,AnswerSources,KnowledgeHit,KnowledgeVersion,V2Services} from '../types/v2';
import Dialog from './V2Dialog';
import Icon from './V2Icon';
import './v2-sources.css';

type Props={answerId:string;services:V2Services;positions:Map<string,number>;projects:{id:string;name:string}[];onClose:()=>void};
type SourceReference=KnowledgeHit & Partial<Omit<AnswerSource,keyof KnowledgeHit>>;
const requestId=()=>crypto.randomUUID();
const score=(value:number)=>new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
export default function V2SourcesPanel({answerId,services,positions,projects,onClose}:Props){
 const [snapshot,setSnapshot]=useState<AnswerSources>(),[sourceError,setSourceError]=useState(''),[reload,setReload]=useState(0);
 const [hit,setHit]=useState<SourceReference>(),[version,setVersion]=useState<KnowledgeVersion>(),[versionError,setVersionError]=useState(''),[reading,setReading]=useState(false);
 const [downloadBusy,setDownloadBusy]=useState(false),[downloadError,setDownloadError]=useState('');
 const [mobile,setMobile]=useState(()=>matchMedia('(max-width:760px)').matches);
 const body=useRef<HTMLDivElement>(null),mark=useRef<HTMLElement>(null),close=useRef<HTMLButtonElement>(null),back=useRef<HTMLButtonElement>(null);
 const returnHit=useRef<string|null>(null),selection=useRef(0),mounted=useRef(true);
 useEffect(()=>{const media=matchMedia('(max-width:760px)');const change=()=>setMobile(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change)},[]);
 useEffect(()=>{const opener=document.activeElement as HTMLElement|null;mounted.current=true;close.current?.focus({preventScroll:true});return()=>{mounted.current=false;if(opener?.isConnected)opener.focus({preventScroll:true})}},[]);
 useEffect(()=>{let active=true;void services.readSources({requestId:requestId(),answerId}).then(result=>{if(!active)return;if(result.success&&result.data)setSnapshot(result.data);else setSourceError(result.error?.message??'来源读取失败，请重试。')}).catch(()=>{if(active)setSourceError('来源读取失败，请重试。')});return()=>{active=false}},[services,answerId,reload]);
 useLayoutEffect(()=>{if(!hit&&snapshot&&body.current){body.current.scrollTop=positions.get(answerId)??0;Array.from(body.current.querySelectorAll<HTMLButtonElement>('[data-source-hit]')).find(button=>button.dataset.sourceHit===returnHit.current)?.focus({preventScroll:true})}},[hit,snapshot,answerId,positions]);
 useLayoutEffect(()=>{if(!hit)return;back.current?.focus({preventScroll:true});if(!version||!mark.current||!body.current)return;const rect=mark.current.getBoundingClientRect(),container=body.current.getBoundingClientRect();body.current.scrollTop+=rect.top-container.top-32},[hit,version]);
 const openVersion=async(next:SourceReference)=>{
  const token=++selection.current;
  setHit(next);setVersion(undefined);setVersionError('');setDownloadError('');setDownloadBusy(false);setReading(true);
  if(body.current)body.current.scrollTop=0;
  try{
   const result=await services.readVersion({requestId:requestId(),versionId:next.versionId});
   if(!mounted.current||token!==selection.current)return;
   const value=result.data,chunk=value?.chunks.find(item=>item.id===next.chunkId);
   // Legacy references have no offsets; use only the exact saved version's chunk.
   const start=next.start??chunk?.start,end=next.end??chunk?.end;
   if(!result.success||!value||value.id!==next.versionId||value.docId!==next.docId||!chunk||start===undefined||end===undefined||chunk.start!==start||chunk.end!==end||start<0||end<=start||end>value.fullText.length||value.fullText.slice(start,end)!==next.text||chunk.text!==next.text){setVersionError('该历史版本或分块不可用。可返回检索结果查看已保存片段，或重新读取此版本。');return}
   setVersion(value);
  }catch{if(mounted.current&&token===selection.current)setVersionError('该历史版本或分块不可用。请重试读取，或返回检索结果。')}
  finally{if(mounted.current&&token===selection.current)setReading(false)}
 };
 const download=async()=>{
  if(!hit)return;const token=selection.current;setDownloadBusy(true);setDownloadError('');
  try{const result=await services.downloadKnowledgeOriginal({requestId:requestId(),versionId:hit.versionId});if(!mounted.current||token!==selection.current)return;if(!result.success||!result.data)throw Error('原文件暂不可用，请重试下载。');const url=URL.createObjectURL(result.data.blob),link=document.createElement('a');link.href=url;link.download=result.data.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){if(mounted.current&&token===selection.current)setDownloadError((e as Error).message)}finally{if(mounted.current&&token===selection.current)setDownloadBusy(false)}
 };
 const scope=(value:AnswerSource['scope'])=>value.company?'公司通用':value.projectIds.map(id=>projects.find(project=>project.id===id)?.name??id).join('、');
 const selectedChunk=version?.chunks.find(chunk=>chunk.id===hit?.chunkId);
 const contentKind=hit?.contentKind??version?.contentKind;
 const title=hit?(contentKind==='builtin'?'示例文档全文':contentKind==='upload_preview'?'预设预览':'历史预设预览'):'知识检索结果';
 const panel=<aside className="v2-source-panel" aria-label="回答知识来源" onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();event.preventDefault();onClose()}}}>
  <div className="v2-source-heading"><h2>{title}</h2><button ref={close} className="v2-icon-button" aria-label="关闭知识来源" onClick={onClose}><Icon name="x"/></button></div>
  <div className="v2-source-body" ref={body} onScroll={event=>{if(!hit)positions.set(answerId,event.currentTarget.scrollTop)}}>
   {hit?<>
    <button ref={back} className="v2-source-back" onClick={()=>{selection.current++;setHit(undefined);setVersion(undefined);setVersionError('');setDownloadError('');setDownloadBusy(false)}}><Icon name="back"/>返回检索结果</button>
    <h3>{hit.documentName??version?.original.name??`文档 ${hit.docId}`}</h3><p className="v2-source-meta">{hit.libraryName??`知识库 ${hit.libraryId}`}<br/>版本 {hit.versionId}<br/>分块 {hit.chunkId}</p>
    {contentKind!=='builtin'&&<p className="v2-source-notice v2-source-warning">{contentKind==='upload_preview'?'以下为预设内容，未提取上传文件全文。':'来源类型未记录，以下为历史预设预览，不代表上传文件实际全文。'}</p>}
    {contentKind!=='builtin'&&<button disabled={downloadBusy} onClick={()=>void download()}>{downloadBusy?'正在下载…':'下载原文件'}</button>}
    {downloadError&&<p role="alert" className="v2-source-error">{downloadError}</p>}
    {reading&&<p role="status">正在读取原版本…</p>}
    {versionError&&<div className="v2-source-error" role="alert"><p>{versionError}</p><button onClick={()=>void openVersion(hit)}>重新读取原版本</button></div>}
    {version&&selectedChunk&&<div className="v2-source-full">{version.fullText.slice(0,selectedChunk.start)}<mark ref={mark}>{version.fullText.slice(selectedChunk.start,selectedChunk.end)}</mark>{version.fullText.slice(selectedChunk.end)}</div>}
   </>:<>
    <p className="v2-source-notice">本次回答的来源快照，不会重新执行检索。<br/>相关度与排名为示例数据。</p>
    {!snapshot&&!sourceError&&<p role="status">正在读取知识来源…</p>}
    {sourceError&&<div className="v2-source-error" role="alert"><p>{sourceError}</p><button onClick={()=>{setSourceError('');setReload(value=>value+1)}}>重新读取来源</button></div>}
    {snapshot?.kind==='legacy'&&<>
     <p className="v2-source-notice v2-source-warning">历史来源信息不完整，当时的检索配置未保存。以下仅显示已保存的来源引用，不会重新检索或使用当前资料补充。</p>
     {!snapshot.hits.length&&<p className="v2-source-empty">没有可读取的历史来源引用，无法确认当时是否执行检索。</p>}
     {snapshot.hits.map((item,index)=><button className="v2-source-hit" key={item.versionId+item.chunkId} data-source-hit={item.versionId+item.chunkId} onClick={()=>{positions.set(answerId,body.current?.scrollTop??0);returnHit.current=item.versionId+item.chunkId;void openVersion(item)}}>
      <span className="v2-source-hit-title"><Icon name="file"/><strong>历史文档 {index+1}</strong></span>
      <span className="v2-source-meta">知识库 {item.libraryId}<br/>文档 {item.docId}<br/>版本 {item.versionId}<br/>分块 {item.chunkId}</span>
      <span className="v2-source-excerpt">{item.text}</span>
      <span className="v2-source-scores"><span>已保存相关度 {score(item.score)}</span><span>原排名 {item.rank}</span>{item.rerankScore!==undefined&&item.rerankRank!==undefined?<><span>重排分数 {score(item.rerankScore)}</span><span>重排后排名 {item.rerankRank}</span></>:<span>重排信息未记录</span>}</span>
      <span className="v2-source-hit-action">查看已保存版本并定位分块<Icon name="arrow"/></span>
     </button>)}
    </>}
    {snapshot?.kind==='none'&&<p className="v2-source-empty">此回答未执行知识检索。</p>}
    {snapshot?.kind==='knowledge'&&<>
     <div className="v2-source-query">检索问题：{snapshot.query}</div>
     {snapshot.status==='empty'&&<div className="v2-source-empty" role="status"><Icon name="search"/><h3>没有命中资料</h3><p>当前范围暂无可用资料。请检查文档是否启用，或选择对应项目后重新提问。</p></div>}
     {snapshot.status==='failed'&&<div className="v2-source-error" role="alert"><h3>检索失败</h3><p>{snapshot.error?.message??'本次未能读取知识资料。'}</p><p>关闭面板后可在原回答处重新执行。</p></div>}
     {snapshot.hits.map((item,index)=><button className="v2-source-hit" key={item.versionId+item.chunkId} data-source-hit={item.versionId+item.chunkId} onClick={()=>{positions.set(answerId,body.current?.scrollTop??0);returnHit.current=item.versionId+item.chunkId;void openVersion(item)}}>
      <span className="v2-source-hit-title"><Icon name="file"/><strong>{item.documentName}</strong></span>
      <span className="v2-source-meta">{item.libraryName} / {scope(item.scope)}<br/>版本 {item.versionId}<br/>分块 {item.chunkId}</span>
      <span className="v2-source-excerpt">{item.text}</span>
      <span className="v2-source-scores"><span>相关度 {score(item.score)}</span><span>原排名 {item.rank}</span>{item.rerankScore!==undefined&&item.rerankRank!==undefined?<><span>重排分数 {score(item.rerankScore)}</span><span>重排后排名 {item.rerankRank}</span></>:<span>未重排</span>}</span>
      <span className="v2-source-meta">跨库结果顺序 {index+1}</span><span className="v2-source-hit-action">{item.contentKind==='builtin'?'查看全文并定位分块':'查看预设预览并定位分块'}<Icon name="arrow"/></span>
     </button>)}
     <details className="v2-source-config"><summary>本次检索配置</summary>{snapshot.configs.map(item=><div key={item.libraryId}><strong>{item.libraryName}</strong><p>{({fulltext:'全文检索',vector:'向量检索',hybrid:'混合检索'})[item.config.mode]}　返回 {item.config.topK} 项　阈值 {score(item.config.threshold)}{item.config.mode==='hybrid'?'　向量权重 '+score(item.config.vectorWeight):''}<br/>{item.config.rerank?'已开启重排':'未重排'}　配置版本 {item.revision}</p></div>)}</details>
    </>}
   </>}
  </div>
 </aside>;
 return mobile?<Dialog title="回答知识来源" onClose={onClose} className="v2-source-dialog">{panel}</Dialog>:panel;
}
