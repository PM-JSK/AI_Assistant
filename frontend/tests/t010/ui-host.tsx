// Test-only host: real V2Page and formal services, no mocked response or state machine.
import {createRoot} from 'react-dom/client';
import {MemoryRouter,useLocation} from 'react-router';
import {useEffect} from 'react';
import V2Page from '../../src/pages/V2Page';
import {createV2Services} from '../../src/services/v2';
import {openV2Repository} from '../../src/mocks/v2/repository';
import {createV2FaultController} from '../../src/mocks/v2/faults';
import {defaultV2Fixtures} from '../../src/mocks/v2/fixtures';

const name=sessionStorage.getItem('t010-host-db')??'t010-ui-'+crypto.randomUUID();
sessionStorage.setItem('t010-host-db',name);
const repository=await openV2Repository({databaseName:name});
const faults=createV2FaultController();
let armed:{method:string;error:'OperationError'|'QuotaExceededError'}|undefined;
const calls:{method:string;input:unknown}[]=[];
const service=createV2Services({repository,fixtures:structuredClone(defaultV2Fixtures),faults,clock:{now:Date.now,sleep:async()=>{}},runProgress:{beforeStage:async p=>{
 if(p.stageId==='compose'&&armed?.method==='compose'){faults.failNext({requestId:p.requestId,point:'beforeCommit',error:armed.error});armed=undefined}
}}});
const injected=new Proxy(service,{get(target,key:keyof typeof service){const method=target[key];if(typeof method!=='function')return method;return (p:{requestId:string})=>{
 if(['updateOfficeAction','confirmOfficeAction','cancelOfficeAction'].includes(String(key)))calls.push({method:String(key),input:structuredClone(p)});
 if(armed?.method===String(key)){faults.failNext({requestId:p.requestId,point:'beforeCommit',error:armed.error});armed=undefined}
 return (method as (p:unknown)=>unknown)(p);
}}});
// The bridge is confined to this test HTML and exposes real request execution.
Object.assign(window,{__t010:{arm:(method:string,error:'OperationError'|'QuotaExceededError')=>{armed={method,error}},read:()=>repository.read(),services:service,calls}});
function RouteRecord(){const location=useLocation();useEffect(()=>{sessionStorage.setItem('t010-host-route',location.pathname+location.search+location.hash)},[location]);return null}
createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={[sessionStorage.getItem('t010-host-route')??'/v2']}><RouteRecord/><V2Page services={injected}/></MemoryRouter>);
addEventListener('pagehide',()=>{void repository.close()},{once:true});
