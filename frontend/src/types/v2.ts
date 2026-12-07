import type {TicketServices,TicketCatalog,TicketEntity,TicketEvent} from './tickets';
export * from './tickets';
import type {ScheduleServices,ScheduleEntity,ScheduleRunItem,SchedulePersistenceError} from './schedules';
export * from './schedules';
import type {SkillServices,SkillContent,SkillSummary,SkillDraft,SkillVersion,SkillHistorySnapshot} from './skills';
export * from './skills';
import type {KnowledgeServices,KnowledgeState,KnowledgeFixtures,Scope,RetrievalConfig,KnowledgeHit,ContentKind} from './knowledge';
export * from './knowledge';
export type Mode = 'quick' | 'deep';
export type OfficeScenario = 'onboarding'|'policy'|'material'|'permission'|'memory'|'meeting';
export type OfficeState = 'collecting'|'awaiting_confirmation'|'completed'|'cancelled';
export interface OfficeFieldsByScenario {
 onboarding:{employeeName:string|null;startDate:string|null};
 policy:{topic:string|null};
 material:{materialName:string|null;quantity:number|null;purpose:string|null};
 permission:{systemName:string|null;permission:string|null;reason:string|null};
 memory:{computerModel:string|null;currentMemoryGB:number|null;targetMemoryGB:number|null;purpose:string|null};
 meeting:{date:string|null;startTime:string|null;endTime:string|null;attendees:number|null;location:string|null};
}
export type OfficePatch = Partial<OfficeFieldsByScenario[OfficeScenario]>;
export type OfficeAction = {[K in OfficeScenario]: {
 id:string;taskId:string;sourceRunId:string|null;scenario:K;fields:OfficeFieldsByScenario[K];missingFields:string[];state:OfficeState;
 revision:number;confirmationRevision:number|null;cancelledFromRevision:number|null;receipt:string|null;
 result:{kind:'query'|'receipt';text:string}|null;createdAt:string;updatedAt:string;simulation:true;
}}[OfficeScenario];
export interface OfficeEvent {id:string;itemId:string;taskId:string;kind:'created'|'updated'|'completed'|'cancelled';createdAt:string;snapshot:OfficeAction}
export interface OfficeMutation {action:OfficeAction;event:OfficeEvent}
export interface OfficeContinuation {itemId:string;expectedRevision:number;patch?:OfficePatch}
export type OfficeRunIntent = {kind:'create';scenario:OfficeScenario;fields:OfficePatch}|{kind:'update';continuation:OfficeContinuation};

export interface Draft {id:string;taskId:string|null;expertId:string;projectId:string|null;mode:Mode;text:string;attachmentIds:string[];revision:number}
export interface Attachment {id:string;name:string;type:string;bytes:number;status:'ready';ownerTaskId:string|null;draftId:string|null}
export interface TaskSummary {id:string;title:string;expertId:string;projectId:string|null;revision:number;updatedAt:string}
export interface Message {id:string;taskId:string;runId:string;text:string;mode:Mode;attachmentIds:string[];createdAt:string}
export type RetrievalState = {kind:'none'} | {kind:'knowledge';status:'hit'|'empty'|'failed'} | {kind:'legacy';status:'unknown'};
export type Answer = {id:string;text:string;simulation:true;scope:Scope;data:unknown|null;officeActionId?:string} & (
 {retrieval:Exclude<RetrievalState,{kind:'legacy'}>;sources:KnowledgeHit[]} |
 {retrieval:{kind:'legacy';status:'unknown'};sources:unknown[]}
);
export interface SourceLibraryConfig {libraryId:string;libraryName:string;revision:number;config:RetrievalConfig}
export interface AnswerSource extends KnowledgeHit {libraryName:string;documentName:string;start:number;end:number;scope:Scope;contentKind:ContentKind}
export type RetrievalError = {code:'RETRIEVAL_FAILED';message:string};
export type AnswerSources = {answerId:string;taskId:string;runId:string;scope:Scope} & (
 {kind:'none';query:null;queryId:null;configs:[];hits:[];error:null} |
 {kind:'knowledge';status:'hit'|'empty'|'failed';query:string;queryId:string;configs:SourceLibraryConfig[];hits:AnswerSource[];error:RetrievalError|null} |
 {kind:'legacy';status:'unknown';query:null;queryId:null;configs:null;hits:KnowledgeHit[];error:null}
);
export type RunStepStatus='pending'|'running'|'completed'|'failed'|'skipped'|'interrupted';
export type RunStageId='scope'|'retrieve'|'compose';
export interface V2RunProgress {beforeStage(p:{requestId:string;runId:string;stageId:RunStageId}):Promise<void>}
export interface Run {id:string;taskId:string;messageId:string;status:'processing'|'completed'|'failed'|'interrupted';steps:{id:string;label:string;status:RunStepStatus}[];answer:Answer|null;error_code:string|null;retryable:boolean;revision:number}
export interface Result<T> {success:boolean;data:T|null;error:{code:string;message:string}|null;error_code:string|null;message:string|null;timestamp:string;request_id:string;metadata:{simulation:true;persistenceErrors?:SchedulePersistenceError[]};pagination?:{page:number;page_size:number;total:number}}
export interface V2Fixtures {ticketCatalog?:TicketCatalog;skills?:SkillContent[];knowledgeV2?:KnowledgeFixtures;experts:{id:string;name:string}[];projects:{id:string;name:string}[];scenarios:{id:string;expertId:string;prompt:string;kind:'knowledge'|'device'|'business'|'office';officeScenario?:OfficeScenario;recommendation?:boolean}[];knowledge:{id:string;projectIds:string[];company:boolean;enabled:boolean;text:string}[];sales:{projectId:string;period:string;metric:string;value:number;unit:string}[]}
export interface State extends KnowledgeState {schedules:Record<string,ScheduleEntity>;scheduleRuns:Record<string,ScheduleRunItem>;skills:Record<string,{skill:SkillSummary;draft:SkillDraft|null}>;skillVersions:Record<string,SkillVersion>;skillHistorySnapshots:Record<string,SkillHistorySnapshot>;skillsInitialized:boolean;officeActions:Record<string,OfficeAction>;officeEvents:Record<string,OfficeEvent>;tickets:Record<string,TicketEntity>;ticketEvents:Record<string,TicketEvent>;answerSources:Record<string,AnswerSources>;drafts:Record<string,Draft>;tasks:Record<string,TaskSummary>;messages:Record<string,Message>;runs:Record<string,Run & {requestId:string;origin?:'schedule';scenarioId?:string;officeIntent?:OfficeRunIntent;owner:string}>;attachments:Record<string,Attachment & {blob:Blob}>;requests:Record<string,{signature:string;data:unknown}>}
export interface V2Repository {transact<T>(change:(state:State)=>T,beforeCommit?:()=>void):Promise<T>;read():Promise<State>;close():Promise<void>;inspectCounts():Promise<Record<string,number>>}
export type V2FaultInput = {requestId:string;point:'beforeCommit'|'runBeforeComplete';error:'QuotaExceededError'|'OperationError'} | {requestId:string;point:'knowledgeSearch'|'versionRead';error:'OperationError'};
export interface V2FaultController {failNext(input:V2FaultInput):void;clear():void;consume(requestId:string,point:string):void}
export interface V2Dependencies {repository:V2Repository;fixtures:V2Fixtures;clock:{now():number;sleep(ms:number):Promise<void>};faults?:V2FaultController;runProgress?:V2RunProgress}
export type Request = {requestId:string};
export type DraftWrite = Request & {draftId:string;expectedRevision:number};
export type Sent = {taskId:string;messageId:string;runId:string};
export interface V2Services extends KnowledgeServices,SkillServices,ScheduleServices,TicketServices {
 createOfficeAction(p:Request & {taskId:string;scenario:OfficeScenario;fields?:OfficePatch}):Promise<Result<OfficeMutation>>;
 updateOfficeAction(p:Request & {itemId:string;expectedRevision:number;patch:OfficePatch}):Promise<Result<OfficeMutation>>;
 readOfficeAction(p:Request & {itemId:string}):Promise<Result<OfficeAction>>;
 confirmOfficeAction(p:Request & {itemId:string;expectedRevision:number}):Promise<Result<OfficeMutation>>;
 cancelOfficeAction(p:Request & {itemId:string;expectedRevision:number}):Promise<Result<OfficeMutation>>;
 login(p:Request & {username:string;password:string}):Promise<Result<{user:{id:string;displayName:string};simulation:true}>>;
 listOptions(p:Request):Promise<Result<Pick<V2Fixtures,'experts'|'projects'|'scenarios'>>>;
 createDraft(p:Request & {expertId:string;projectId?:string;mode:Mode}):Promise<Result<Draft>>;
 readDraft(p:Request & {draftId:string}):Promise<Result<Draft>>;
 saveDraft(p:DraftWrite & {text:string;mode:Mode}):Promise<Result<Draft>>;
 switchContext(p:DraftWrite & {expertId:string;projectId:string|null}):Promise<Result<{draft:Draft;changed:boolean}>>;
 uploadAttachment(p:DraftWrite & {file:File}):Promise<Result<{attachment:Attachment;draft:Draft}>>;
 removeAttachment(p:DraftWrite & {attachmentId:string}):Promise<Result<Draft>>;
 readAttachment(p:Request & {attachmentId:string}):Promise<Result<Attachment>>;
 downloadAttachment(p:Request & {attachmentId:string}):Promise<Result<{name:string;type:string;blob:Blob}>>;
 send(p:DraftWrite & {taskId?:string;text:string;expertId:string;projectId?:string;mode:Mode;attachmentIds:string[];scenarioId?:string;office?:OfficeContinuation}):Promise<Result<Sent>>;
 readSources(p:Request & {answerId:string}):Promise<Result<AnswerSources>>;
 readRun(p:Request & {runId:string}):Promise<Result<Run>>;
 listTasks(p:Request & {page:number;page_size:number}):Promise<Result<{items:TaskSummary[]}>>;
 readTask(p:Request & {taskId:string}):Promise<Result<{task:TaskSummary;messages:Message[];runs:Run[];draft:Draft;officeActions:OfficeAction[];officeEvents:OfficeEvent[]}>>;
 resumePending(p:Request):Promise<Result<{interruptedRunIds:string[]}>>;
 retryRun(p:Request & {runId:string;expectedRevision:number}):Promise<Result<Sent>>;
}
