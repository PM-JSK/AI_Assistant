import type {State,V2Repository} from '../../types/v2';
const empty=():State=>({schedules:{},scheduleRuns:{},skills:{},skillVersions:{},skillHistorySnapshots:{},skillsInitialized:false,officeActions:{},officeEvents:{},tickets:{},ticketEvents:{},answerSources:{},drafts:{},tasks:{},messages:{},runs:{},attachments:{},requests:{},libraries:{},documents:{},versions:{},fields:{},knowledgeInitialized:false});
// Normalize old records in memory only. Reads never persist migrations or change revisions.
function normalize(value:Partial<State>|undefined):State {
 const state=Object.assign(empty(),value);
 for(const version of Object.values(state.versions))version.contentKind??='legacy_unknown';
 for(const run of Object.values(state.runs))if(run.answer&&!run.answer.retrieval)run.answer.retrieval={kind:'legacy',status:'unknown'};
 return state;
}
export async function openV2Repository({databaseName}:{databaseName:string}):Promise<V2Repository>{
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open(databaseName,1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const transact=<T,>(change:(s:State)=>T,beforeCommit?:()=>void)=>new Promise<T>((resolve,reject)=>{
  const tx=db.transaction('state','readwrite'),store=tx.objectStore('state');let value:T;let failure:unknown;
  const r=store.get('current');r.onsuccess=()=>{try{const s:State=normalize(r.result);value=structuredClone(change(s));store.put(s,'current');beforeCommit?.()}catch(e){failure=e;tx.abort()}};
  tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(failure??tx.error);tx.onerror=()=>{failure??=tx.error};
 });
 const read=()=>new Promise<State>((resolve,reject)=>{const r=db.transaction('state').objectStore('state').get('current');r.onsuccess=()=>resolve(normalize(r.result));r.onerror=()=>reject(r.error)});
 return {transact,read,close:async()=>db.close(),inspectCounts:async()=>{const s=await read();return {schedules:Object.keys(s.schedules).length,scheduleRuns:Object.keys(s.scheduleRuns).length,skills:Object.keys(s.skills).length,skillVersions:Object.keys(s.skillVersions).length,skillHistorySnapshots:Object.keys(s.skillHistorySnapshots).length,tasks:Object.keys(s.tasks).length,messages:Object.keys(s.messages).length,runs:Object.keys(s.runs).length,drafts:Object.keys(s.drafts).length,attachments:Object.keys(s.attachments).length,knowledgeDocuments:Object.keys(s.documents).length,officeActions:Object.keys(s.officeActions).length,officeEvents:Object.keys(s.officeEvents).length,officeReceipts:Object.values(s.officeActions).filter(a=>a.receipt!==null).length,tickets:Object.keys(s.tickets).length,ticketEvents:Object.keys(s.ticketEvents).length}}};
}
