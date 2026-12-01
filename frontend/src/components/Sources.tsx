import {useState} from 'react'
import type {Source} from '../services/api'
export default function Sources({sources,evidence}:{sources:Source[];evidence:{quote:string}[]}){
 const [open,setOpen]=useState(false)
 if(!sources.length)return null
 return <div><button aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'收起来源':'查看来源'} · {sources.length}</button><div className={'sources '+(open?'open':'')} inert={!open}><div>{sources.map(s=><section key={s.version_id+s.section_id}><strong>{s.title}</strong><div>{s.path}</div><p>{s.content_snapshot}</p></section>)}{evidence.map((e,i)=><blockquote key={i}>{e.quote}</blockquote>)}</div></div></div>
}
