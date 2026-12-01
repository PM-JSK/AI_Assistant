import {useState} from 'react'
import type {Source} from '../services/api'
export default function Sources({sources,evidence}:{sources:Source[];evidence:{quote:string;section_id?:string;version_id?:string}[]}){
 const [open,setOpen]=useState(false)
 if(!sources.length)return null
 return <div><button aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'收起来源':'查看来源'} · {sources.length}</button><div className={'sources '+(open?'open':'')} inert={!open}><div>{sources.map(s=><section id={'source-'+s.version_id+s.section_id} key={s.version_id+s.section_id}><strong>{s.title}</strong><div>{s.path}</div><p>{s.content_snapshot}</p></section>)}{evidence.map((e,i)=><div key={i}><blockquote>{e.quote}</blockquote>{e.section_id&&<button onClick={()=>document.getElementById('source-'+e.version_id+e.section_id)?.scrollIntoView({block:'center'})}>定位依据 {i+1} · {sources.find(s=>s.section_id===e.section_id&&s.version_id===e.version_id)?.path}</button>}</div>)}</div></div></div>
}
