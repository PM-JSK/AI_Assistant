import type {Request, Result} from './v2';
export type ContentKind='builtin'|'upload_preview'|'legacy_unknown';
export interface Scope {company:boolean;projectIds:string[]}
export interface RetrievalConfig {mode:'fulltext'|'vector'|'hybrid';topK:number;threshold:number;vectorWeight:number;rerank:boolean}
export type ChunkConfig = {strategy:'general';size:number;overlap:number}|{strategy:'hierarchical'}|{strategy:'parentChild';parentSize:number;childSize:number}|{strategy:'table';rows:number;repeatHeader:boolean};
export interface Library {id:string;name:string;revision:number;config:RetrievalConfig}
export interface Field {id:string;libraryId:string;name:string;type:'text'|'number'|'date'|'select';options:string[];enabled:boolean;revision:number}
export type FieldValues=Record<string,string|number|null>;
export interface KnowledgeDocument {id:string;libraryId:string;name:string;revision:number;status:'parsing'|'failed'|'pending'|'enabled'|'disabled';retrievalEnabled:boolean;activeVersionId:string|null;candidateVersionId:string|null;scope:Scope;tags:string[];fieldValues:FieldValues;error_code:string|null}
export interface KnowledgeChunk {id:string;start:number;end:number;text:string}
export interface KnowledgeVersion {contentKind:ContentKind;id:string;docId:string;revision:number;fullText:string;config:ChunkConfig;scope:Scope;chunks:KnowledgeChunk[];previewRevision:number|null;original:{name:string;type:string;bytes:number};simulation:true}
export interface DocumentDetail {document:KnowledgeDocument;activeVersion:KnowledgeVersion|null;candidateVersion:KnowledgeVersion|null}
export interface UploadItem {index:number;name:string;docId:string|null;versionId:string|null;status:'pending'|'failed';error_code:string|null;message:string|null}
export interface KnowledgeFixtures {libraries:{id:string;name:string}[];documents:{id:string;libraryId:string;name:string;scope:Scope;text:string;enabled:boolean}[];uploadText:string;parseFailures:string[]}
export interface KnowledgeFilters {tags?:string[];fields?:{fieldId:string;value:string|number|null}[]}
export interface KnowledgeHit {libraryId:string;docId:string;versionId:string;chunkId:string;text:string;score:number;rank:number;rerankScore?:number;rerankRank?:number}
export interface SearchResult {queryId:string;simulation:true;configs:{libraryId:string;config:RetrievalConfig}[];hits:KnowledgeHit[]}
export interface KnowledgeState {libraries:Record<string,Library>;documents:Record<string,KnowledgeDocument>;versions:Record<string,KnowledgeVersion & {blob:Blob}>;fields:Record<string,Field>;knowledgeInitialized:boolean}
type Call<P,T>=(p:Request & P)=>Promise<Result<T>>;
type DocumentWrite={docId:string;expectedRevision:number};
type FieldWrite={fieldId:string;expectedRevision:number};
export interface KnowledgeServices {
 initializeKnowledge:Call<object,{initialized:true}>;
 listLibraries:Call<object,{items:Library[]}>;
 createLibrary:Call<{name:string},Library>;
 listDocuments:Call<{libraryId:string;filters?:KnowledgeFilters},{items:KnowledgeDocument[]}>;
 readDocument:Call<{docId:string},DocumentDetail>;
 readVersion:Call<{versionId:string},KnowledgeVersion>;
 downloadKnowledgeOriginal:Call<{versionId:string},{name:string;type:string;blob:Blob}>;
 uploadKnowledge:Call<{libraryId:string;files:File[]},{items:UploadItem[]}>;
 retryKnowledge:Call<DocumentWrite & {file?:File},DocumentDetail>;
 saveChunkConfig:Call<DocumentWrite & {config:ChunkConfig},DocumentDetail>;
 previewKnowledge:Call<DocumentWrite,{document:KnowledgeDocument;version:KnowledgeVersion}>;
 saveKnowledgeScope:Call<DocumentWrite & {scope:Scope},DocumentDetail>;
 saveKnowledgeMetadata:Call<DocumentWrite & {tags:string[];fieldValues:FieldValues},DocumentDetail>;
 enableKnowledge:Call<DocumentWrite & {previewRevision:number},DocumentDetail>;
 disableKnowledge:Call<DocumentWrite,DocumentDetail>;
 saveRetrievalConfig:Call<{libraryId:string;expectedRevision:number;config:RetrievalConfig},Library>;
 listFields:Call<{libraryId:string},{items:Field[]}>;
 createField:Call<{libraryId:string;name:string;type:Field['type'];options:string[]},Field>;
 updateField:Call<FieldWrite & {name:string;options:string[]},Field>;
 setFieldEnabled:Call<FieldWrite & {enabled:boolean},Field>;
 deleteField:Call<FieldWrite,{deletedId:string}>;
 search:Call<{libraryId?:string;query:string;projectId?:string;filters?:KnowledgeFilters},SearchResult>;
}
