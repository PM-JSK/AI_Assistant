// Independent verification host only. Formal UI/services/IndexedDB; no fake result.
import {createRoot} from 'react-dom/client';
import {MemoryRouter,useLocation} from 'react-router';
import {useEffect} from 'react';
import V2Page from '../../src/pages/V2Page';
import '../../src/style.css';
import {createV2Services} from '../../src/services/v2';
import {openV2Repository} from '../../src/mocks/v2/repository';
import {createV2FaultController} from '../../src/mocks/v2/faults';
import {defaultV2Fixtures} from '../../src/mocks/v2/fixtures';
const databaseName=sessionStorage.getItem('t012-ui-db')??'t012-ui-'+crypto.randomUUID();sessionStorage.setItem('t012-ui-db',databaseName);
const repository=await openV2Repository({databaseName}),faults=createV2FaultController();
const services=createV2Services({repository,fixtures:structuredClone(defaultV2Fixtures),faults,clock:{now:Date.now,sleep:async()=>{}}});
let armed:{method:string;error:'QuotaExceededError'|'OperationError'}|undefined;
const calls:{method:string;input:unknown}[]=[];
const proxy=new Proxy(services,{get(target,key:keyof typeof services){const fn=target[key];if(typeof fn!=='function')return fn;return (p:{requestId:string})=>{calls.push({method:String(key),input:structuredClone(p)});if(armed?.method===String(key)){faults.failNext({requestId:p.requestId,point:'beforeCommit',error:armed.error});armed=undefined}return (fn as (p:unknown)=>unknown)(p)}}});
Object.assign(window,{__t012:{services,read:()=>repository.read(),arm:(method:string,error:'QuotaExceededError'|'OperationError')=>{armed={method,error}},calls}});
function Route(){const l=useLocation();useEffect(()=>sessionStorage.setItem('t012-ui-route',l.pathname+l.hash),[l]);return null}
createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={[sessionStorage.getItem('t012-ui-route')??'/v2#scheduled']}><Route/><V2Page services={proxy}/></MemoryRouter>);
addEventListener('pagehide',()=>{void repository.close()},{once:true});
