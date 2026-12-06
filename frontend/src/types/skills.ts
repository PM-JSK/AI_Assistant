import type {Request,Result} from './v2';
export type SkillState = 'draft'|'enabled'|'disabled';
export type SkillCategory = 'office'|'operations'; // 办公服务 / 设备运维
export type SkillResource = {path:string;kind:'file';blob:Blob}|{path:string;kind:'directory'};
export type SkillContent = {displayName:string;category:SkillCategory;raw:string;resources:SkillResource[]};
export type SkillIssue = {path:string;line?:number;code:string;message:string;severity:'error'|'warning'};
export type SkillValidation = {valid:boolean;issues:SkillIssue[]};
export type SkillFormField = 'name'|'description'|'instructions';
export type SkillFormProjection = {name:string|null;description:string|null;instructions:string|null;
  locked:SkillFormField[];issues:SkillIssue[]};
export type SkillDraft = {revision:number;content:SkillContent;validation:SkillValidation;updatedAt:string};
export type SkillVersion = {id:string;skillId:string;number:number;sourceRevision:number;
  content:SkillContent;validation:SkillValidation;createdAt:string};
export type SkillSummary = {id:string;displayName:string;description:string;category:SkillCategory;
  state:SkillState;revision:number;validVersionId:string|null;hasDraft:boolean;createdAt:string;updatedAt:string};
export type SkillDetail = {skill:SkillSummary;draft:SkillDraft|null;validVersion:SkillVersion|null};
export type SkillHistorySnapshot = {id:string;skillId:string;versionId:string;displayName:string;createdAt:string;simulation:true};
export type SkillWrite = Request & {skillId:string;expectedRevision:number};
export type SkillFileTarget = {kind:'draft'}|{kind:'version';versionId:string};
export interface SkillServices {
  listSkills(p:Request & {query?:string;category?:SkillCategory;state?:SkillState;page?:number;page_size?:number}):Promise<Result<{items:SkillSummary[]}>>;
  readSkill(p:Request & {skillId:string}):Promise<Result<SkillDetail>>;
  createSkill(p:Request & {content:SkillContent}):Promise<Result<SkillDetail>>;
  importSkillPreview(p:Request & {file:File}):Promise<Result<{content:SkillContent;validation:SkillValidation;wrapper:string|null}>>;
  saveSkill(p:SkillWrite & {content:SkillContent}):Promise<Result<SkillDetail>>;
  applySkill(p:SkillWrite & {content:SkillContent}):Promise<Result<SkillDetail>>;
  enableSkill(p:SkillWrite):Promise<Result<SkillDetail>>;
  disableSkill(p:SkillWrite):Promise<Result<SkillDetail>>;
  deleteSkill(p:SkillWrite & {confirmed:boolean}):Promise<Result<{skillId:string;deleted:true}>>;
  exportSkill(p:Request & {skillId:string;target?:'valid'|'draft'}):Promise<Result<{name:string;type:'application/zip';blob:Blob;target:'valid'|'draft';versionId:string|null}>>;
  readSkillFile(p:Request & {skillId:string;target:SkillFileTarget;path:string}):Promise<Result<{path:string;type:string;bytes:number;blob:Blob;text:string|null}>>;
  readSkillVersion(p:Request & {versionId:string}):Promise<Result<SkillVersion>>;
  readSkillHistorySnapshot(p:Request & {snapshotId:string}):Promise<Result<SkillHistorySnapshot>>;
}
