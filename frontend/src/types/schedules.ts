import type {Request,Result} from './v2';
export type ScheduleTiming = {kind:'once';at:string}|{kind:'weekly';weekdays:number[];time:string}|{kind:'interval';start:string;every:number;unit:'minute'|'hour'|'day'};
export interface ScheduleConfig {name:string;expertId:string;projectId:string|null;prompt:string;timezone:'Asia/Shanghai';timing:ScheduleTiming}
export interface SchedulePlan {plan:string;nextPlannedAt:string|null;planState:'upcoming'|'past'|'paused';computedAt:string}
export interface ScheduleEntity {id:string;config:ScheduleConfig;enabled:boolean;revision:number;createdAt:string;updatedAt:string;simulation:true}
export interface ScheduleDetail extends ScheduleEntity,SchedulePlan {}
export interface ScheduleListItem extends SchedulePlan {id:string;name:string;expertId:string;projectId:string|null;enabled:boolean;revision:number;simulation:true}
export interface ScheduleRunSnapshot {scheduleId:string;scheduleRevision:number;config:ScheduleConfig}
export interface ScheduleRunItem {runId:string;scheduleId:string;taskId:string;status:'running'|'succeeded'|'failed';startedAt:string;finishedAt:string|null;summary:string;error_code:string|null;snapshot:ScheduleRunSnapshot;simulation:true}
// Transient delivery warning; never a persisted run status or result.
export interface SchedulePersistenceError {runId:string;code:'STORAGE_FULL'|'INVALID_STATE';message:string}
export interface ScheduleServices {
 listSchedules(p:Request & {page:number;page_size:number}):Promise<Result<{items:ScheduleListItem[];stats:{total:number;enabled:number;paused:number}}>>;
 readSchedule(p:Request & {scheduleId:string}):Promise<Result<ScheduleDetail>>;
 saveSchedule(p:Request & {scheduleId?:string;expectedRevision?:number;config:ScheduleConfig}):Promise<Result<ScheduleDetail>>;
 setScheduleEnabled(p:Request & {scheduleId:string;expectedRevision:number;enabled:boolean}):Promise<Result<ScheduleDetail>>;
 runSchedule(p:Request & {scheduleId:string;expectedRevision:number}):Promise<Result<{runId:string;taskId:string}>>;
 listScheduleRuns(p:Request & {scheduleId:string;page:number;page_size:number}):Promise<Result<{items:ScheduleRunItem[]}>>;
}
