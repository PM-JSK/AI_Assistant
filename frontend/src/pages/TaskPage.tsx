import {errorMessage} from '../services/errorMessage'
import {useEffect,useRef,useState} from 'react'
import {api,type Detail} from '../services/api'
import Sources from '../components/Sources'
export default function TaskPage({id,mode,onCreated,onUpdate}:{id:string;mode:string;onCreated:(id:string)=>void;onUpdate:()=>void}){
 const [detail,setDetail]=useState<Detail|null>(null),[text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[fresh,setFresh]=useState(false)
 const scroll=useRef<HTMLDivElement>(null),follow=useRef(true),composition=useRef(false),ended=useRef(0),lock=useRef(false),alive=useRef(true),request=useRef<{text:string;key:string}|null>(null)
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 useEffect(()=>{
  if(!id)return
  let cancelled=false,timer:ReturnType<typeof setTimeout>
  async function load(){try{
   const d=await api.detail(id)
   if(cancelled)return
   setDetail(d)
   const last=d.messages.at(-1)
   const job=d.active_job || (last?.role==='user'&&last.job_id?await api.job(last.job_id):null)
   if(cancelled)return
   setBusy(!!job&&['queued','running'].includes(job.status))
   if(job?.status==='failed')setError(errorMessage(job.error))
   if(job&&['queued','running'].includes(job.status))timer=setTimeout(load,2000)
  }catch(e){if(!cancelled)setError(errorMessage((e as Error).message))}}
  void load();return()=>{cancelled=true;clearTimeout(timer)}
 },[id])
 useEffect(()=>{if(follow.current){scroll.current?.scrollTo({top:scroll.current.scrollHeight});setFresh(false)}else setFresh(true)},[detail?.messages.length])
 async function send(){
  const value=text.trim();if(!value||lock.current||busy)return
  if([...value].length>2000){setError('内容不能超过 2000 字。');return}
  lock.current=true;setBusy(true);setError('')
  if(request.current?.text!==value)request.current={text:value,key:crypto.randomUUID()}
  try{
   const result=await api.send(id,value,request.current.key)
   request.current=null;onUpdate()
   if(!alive.current)return
   setText('')
   if(!id){onCreated(result.task_id);return}
   const d=await api.detail(id);if(alive.current)setDetail(d)
   let job=await api.job(result.job_id)
   while(alive.current&&['queued','running'].includes(job.status)){await new Promise(r=>setTimeout(r,2000));if(!alive.current)return;job=await api.job(job.id)}
   if(!alive.current)return
   setDetail(await api.detail(id));onUpdate()
   if(job.status==='failed')setError(errorMessage(job.error))
  }catch(e){if(alive.current)setError(errorMessage((e as Error).message))}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return <div className="task"><div className="mode">{mode==='simulated'?'模拟模式　未调用真实模型':mode==='real'?'知识库问答　真实模式':'正在读取服务模式…'}</div><div className="messages" ref={scroll} onScroll={()=>{const s=scroll.current!;follow.current=s.scrollHeight-s.scrollTop-s.clientHeight<=40;if(follow.current)setFresh(false)}}><div className="reading">{!id?<div className="empty"><h1>今天想完成什么？</h1></div>:!detail?<p role="status">正在读取任务…</p>:detail.messages.map(m=><article key={m.id} className={'message '+m.role}><div className="meta">{m.role==='user'?'你':'AI 助手'}{m.is_simulated&&<span className="badge">模拟回复</span>}</div><p>{m.text}</p><Sources sources={m.sources} evidence={m.conflict_evidence}/></article>)}{busy&&<p role="status">正在处理…</p>}{error&&<p role="alert">{error}</p>}</div></div>{fresh&&<button className="new-reply" onClick={()=>{follow.current=true;scroll.current?.scrollTo({top:scroll.current.scrollHeight});setFresh(false)}}>有新回复</button>}<form className="composer" onSubmit={e=>{e.preventDefault();void send()}}><div className="box"><textarea aria-label="任务内容" placeholder="描述你想完成的任务…" value={text} onChange={e=>{setText(e.target.value);e.target.style.height='auto';e.target.style.height=Math.min(e.target.scrollHeight,240)+'px'}} onCompositionStart={()=>{composition.current=true}} onCompositionEnd={()=>{composition.current=false;ended.current=Date.now()}} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){if(composition.current||e.nativeEvent.isComposing)return;if(Date.now()-ended.current<500){e.preventDefault();ended.current=0;return}e.preventDefault();void send()}}}/><button className="send" aria-label="发送" disabled={busy||!text.trim()}>↑</button></div></form></div>
}
