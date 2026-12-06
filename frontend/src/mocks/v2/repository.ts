import type {State,V2Repository} from '../../types/v2';
const empty=():State=>({drafts:{},tasks:{},messages:{},runs:{},attachments:{},requests:{},libraries:{},documents:{},versions:{},fields:{},knowledgeInitialized:false});
export async function openV2Repository({databaseName}:{databaseName:string}):Promise<V2Repository>{
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open(databaseName,1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const transact=<T,>(change:(s:State)=>T,beforeCommit?:()=>void)=>new Promise<T>((resolve,reject)=>{
  const tx=db.transaction('state','readwrite'),store=tx.objectStore('state');let value:T;let failure:unknown;
  const r=store.get('current');r.onsuccess=()=>{try{const s:State=Object.assign(empty(),r.result);value=structuredClone(change(s));store.put(s,'current');beforeCommit?.()}catch(e){failure=e;tx.abort()}};
  tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(failure??tx.error);tx.onerror=()=>{failure??=tx.error};
 });
 const read=()=>new Promise<State>((resolve,reject)=>{const r=db.transaction('state').objectStore('state').get('current');r.onsuccess=()=>resolve(Object.assign(empty(),r.result));r.onerror=()=>reject(r.error)});
 return {transact,read,close:async()=>db.close(),inspectCounts:async()=>{const s=await read();return {tasks:Object.keys(s.tasks).length,messages:Object.keys(s.messages).length,runs:Object.keys(s.runs).length,drafts:Object.keys(s.drafts).length,attachments:Object.keys(s.attachments).length,knowledgeDocuments:Object.keys(s.documents).length}}};
}
