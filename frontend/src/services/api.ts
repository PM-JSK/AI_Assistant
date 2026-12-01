import axios from 'axios'
export interface Task {id:string;title:string}
export interface Source {section_id:string;version_id:string;title:string;path:string;content_snapshot:string}
export interface Message {job_id:string|null;id:string;role:string;text:string;is_simulated:boolean;sources:Source[];conflict_evidence:{quote:string}[]}
export interface Job {id:string;status:string;error:string|null}
export interface Detail {task:Task;messages:Message[];active_job:Job|null}
const client=axios.create({baseURL:import.meta.env.VITE_API_BASE_URL || '/api',timeout:10000,withCredentials:true})
client.interceptors.response.use(r=>r,e=>{
 if(e.response?.status===401) window.dispatchEvent(new Event('session-expired'))
 return Promise.reject(new Error(e.response?.data?.error || '连接失败，请重试'))
})
async function read<T>(path:string):Promise<T>{return (await client.get(path)).data.data}
export interface KnowledgeDocument {id:string;filename:string;enabled:boolean;active_version_id:string|null}
export interface KnowledgeDetail extends KnowledgeDocument {active_version:{id:string;content:string;status:string;error:string|null}|null;latest_attempt:{id:string;status:string;error:string|null}|null;sections:{id:string;title:string;path:string;content:string}[];chunks:{id:string;section_id:string;content:string}[];qa_pairs:{id:string;section_id:string;question:string;answer:string}[]}
export const api={
 documents:()=>read<{items:KnowledgeDocument[]}>('/documents'),
 document:(id:string)=>read<KnowledgeDetail>('/documents/'+encodeURIComponent(id)),
 upload:async(file:File,key:string)=>{const body=new FormData();body.append('file',file);return (await client.post('/documents',body,{headers:{'X-Request-ID':key}})).data.data as {document_id:string;job_id:string}},
 enabled:async(id:string,enabled:boolean)=>client.patch('/documents/'+encodeURIComponent(id)+'/enabled',{enabled},{headers:{'X-Request-ID':crypto.randomUUID()}}),
 current:()=>read<{account_id:string}>('/sessions/current'),
 login:async(username:string,password:string)=>(await client.post('/sessions',{username,password})).data.data as {account_id:string},
 logout:()=>client.delete('/sessions/current'),
 health:()=>read<{reply_mode:string}>('/health'),
 tasks:()=>read<{items:Task[]}>('/tasks'),
 detail:(id:string)=>read<Detail>('/tasks/'+encodeURIComponent(id)),
 job:(id:string)=>read<Job>('/jobs/'+encodeURIComponent(id)),
 send:async(id:string,text:string,key:string)=>(await client.post(id?'/tasks/'+encodeURIComponent(id)+'/messages':'/tasks',{text},{headers:{'X-Request-ID':key}})).data.data as {task_id:string;job_id:string}
}
