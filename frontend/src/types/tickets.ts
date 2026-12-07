import type {Request,Result} from './v2';
export type TicketStatus='unassigned'|'assigned'|'processing'|'closed'|'cancelled';
export type TicketPriority='normal'|'high'|'urgent';
export type TicketRecovery='unrecovered'|'temporary'|'stable';
export interface TicketCatalogDevice {id:string;projectId:string;name:string;number:string}
export interface TicketPerson {id:string;projectId:string;name:string}
export interface TicketCatalog {devices:TicketCatalogDevice[];people:TicketPerson[]}
export type TicketDeviceInput =
 | {kind:'catalog';catalogId:string}
 | {kind:'temporary';name:string;number:string};
export interface TicketDevice {
 kind:'catalog'|'temporary';catalogId:string|null;name:string;number:string;
 verified:boolean;verifiedAt:string|null;verifiedBy:TicketActor|null;
}
export interface TicketActor {id:string;displayName:string;simulation:true}
// 仅原型中的附件名称/元信息；不保存或暗示已保存原文件。
export interface TicketFileInfo {name:string;type:string;bytes:number}
export interface TicketBasicInput {
 title:string;projectId:string;device:TicketDeviceInput;issue:string;
 priority:TicketPriority;files:TicketFileInfo[];
}
export interface TicketSnapshot {
 title:string;projectId:string;device:TicketDevice;issue:string;
 priority:TicketPriority;files:TicketFileInfo[];ownerId:string|null;
 status:TicketStatus;recovery:TicketRecovery;result:string;cancelReason:string|null;
}
export type TicketAction='created'|'edited'|'assigned'|'started'|'verified'|
 'progressed'|'transferred'|'closed'|'cancelled';
export interface TicketEvent {
 id:string;ticketId:string;action:TicketAction;revision:number;
 createdAt:string;actor:TicketActor;reason:string|null;
 before:TicketSnapshot|null;after:TicketSnapshot;
}
export interface TicketDetail extends TicketSnapshot {
 id:string;number:string;revision:number;createdAt:string;updatedAt:string;
 simulation:true;timeline:TicketEvent[];
}
export interface TicketListItem {
 id:string;number:string;title:string;projectId:string;device:TicketDevice;
 priority:TicketPriority;ownerId:string|null;status:TicketStatus;
 recovery:TicketRecovery;createdAt:string;updatedAt:string;revision:number;simulation:true;
}
export interface TicketFilters {
 keyword?:string;projectId?:string;status?:TicketStatus;priority?:TicketPriority;
 catalogId?:string;ownerId?:string|null;
}
export interface TicketStats {
 total:number;unassigned:number;assigned:number;processing:number;closed:number;cancelled:number;
}
export type TicketWrite=Request & {ticketId:string;expectedRevision:number};
export interface TicketServices {
 listTicketOptions(p:Request & {projectId:string}):
  Promise<Result<{devices:TicketCatalogDevice[];people:TicketPerson[]}>>;
 listTickets(p:Request & {page:number;page_size:number;filters?:TicketFilters}):
  Promise<Result<{items:TicketListItem[];stats:TicketStats}>>;
 readTicket(p:Request & {ticketId:string}):Promise<Result<TicketDetail>>;
 createTicket(p:Request & {input:TicketBasicInput}):Promise<Result<TicketDetail>>;
 editTicket(p:TicketWrite & {input:TicketBasicInput}):Promise<Result<TicketDetail>>;
 assignTicket(p:TicketWrite & {ownerId:string}):Promise<Result<TicketDetail>>;
 startTicket(p:TicketWrite):Promise<Result<TicketDetail>>;
 verifyTicketDevice(p:TicketWrite & {device:TicketDeviceInput;confirmed:true}):
  Promise<Result<TicketDetail>>;
 appendTicketProgress(p:TicketWrite & {recovery:TicketRecovery;result:string;files:TicketFileInfo[]}):
  Promise<Result<TicketDetail>>;
 transferTicket(p:TicketWrite & {ownerId:string;reason:string}):Promise<Result<TicketDetail>>;
 closeTicket(p:TicketWrite & {recovery:TicketRecovery;result:string;files:TicketFileInfo[]}):
  Promise<Result<TicketDetail>>;
 cancelTicket(p:TicketWrite & {reason:string;confirmed:true}):Promise<Result<TicketDetail>>;
}

export type TicketEntity = Omit<TicketDetail,'timeline'>;
