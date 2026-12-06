import {parseDocument,isMap,isScalar,isAlias,visit} from 'yaml';
import type {SkillContent,SkillResource,SkillIssue,SkillFormField,SkillFormProjection,SkillValidation} from '../types/skills';
export const DEFAULT_SKILL_RAW='---\nname: new-skill\ndescription: ""\n---\n\n# 执行指引\n\n';
const issue=(code:string,message:string,path='SKILL.md',severity:'error'|'warning'='error'):SkillIssue=>({code,message,path,severity});
function parse(raw:string){
 const opening=/^\ufeff?---\r?\n/.exec(raw),start=opening?.[0].length??0,close=opening?/^---[ \t]*\r?$/gm:null;
 if(close)close.lastIndex=start;const end=close?.exec(raw);const source=end?raw.slice(start,end.index):'';
 const doc=parseDocument(source,{keepSourceTokens:true,uniqueKeys:true});let unsafe=false;
 visit(doc,(_key,node)=>{if(isAlias(node)||(node&&typeof node==='object'&&(('tag' in node&&node.tag)||('anchor' in node&&node.anchor))))unsafe=true});
 const good=!!opening&&!!end&&!doc.errors.length&&isMap(doc.contents)&&!unsafe;
 const body=end?end.index+end[0].length+(raw[end.index+end[0].length]==='\n'?1:0):raw.length;
 return {doc,start,end:end?.index??0,body,good};
}
function instructionSpan(raw:string,body:number){
 const headings:{start:number;end:number;level:number;title:string}[]=[];let fence='';let position=body;
 for(const line of raw.slice(body).match(/[^\n]*(?:\n|$)/g)??[]){if(!line)continue;const f=/^ {0,3}(`{3,}|~{3,})/.exec(line);if(f){if(!fence)fence=f[1];else if(f[1][0]===fence[0]&&f[1].length>=fence.length)fence=''}else if(!fence){const h=/^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*\r?\n?$/.exec(line);if(h)headings.push({start:position,end:position+line.length,level:h[1].length,title:h[2].replace(/[ \t]+#+[ \t]*$/,'').trim()})}position+=line.length}
 const targets=headings.filter(h=>h.title==='执行指引');if(targets.length!==1)return null;const h=targets[0];return [h.end,headings.find(x=>x.start>h.start&&x.level<=h.level)?.start??raw.length];
}
export function projectSkillForm(raw:string):SkillFormProjection{
 const p=parse(raw),form:SkillFormProjection={name:null,description:null,instructions:null,locked:[],issues:[]};
 if(!p.good){form.locked=['name','description','instructions'];form.issues=[issue('SKILL_FRONTMATTER','SKILL.md 的 YAML 头部无效或包含不支持的别名/标签')];return form}
 for(const key of ['name','description'] as const){const n=p.doc.get(key,true);if(n===undefined)form[key]='';else if(isScalar(n)&&typeof n.value==='string')form[key]=n.value;else form.locked.push(key)}
 const span=instructionSpan(raw,p.body);if(span)form.instructions=raw.slice(span[0],span[1]);else form.locked.push('instructions');
 for(const field of form.locked)form.issues.push(issue('FORM_MAPPING_LOCKED',`${field} 无法无损映射，请编辑原文`,'SKILL.md','warning'));return form;
}
export function patchSkillForm(raw:string,patch:Partial<Record<SkillFormField,string>>){
 const form=projectSkillForm(raw);if(Object.keys(patch).some(k=>form.locked.includes(k as SkillFormField)))return {raw,form,issues:[issue('FORM_MAPPING_LOCKED','含无法映射字段，请编辑原文')]};
 const p=parse(raw),edits:{start:number;end:number;text:string}[]=[],nl=raw.includes('\r\n')?'\r\n':'\n';
 for(const key of ['name','description'] as const){const value=patch[key];if(value===undefined||value===form[key])continue;const n=p.doc.get(key,true);if(isScalar(n)&&n.range){let text=JSON.stringify(value);const candidate=parseDocument('value: '+value);if(n.type==='PLAIN'&&!candidate.errors.length&&candidate.get('value')===value&&!/[\n\r]/.test(value))text=value;if(n.type==='QUOTE_SINGLE'&&!/[\r\n]/.test(value))text="'"+value.replace(/'/g,"''")+"'";if(n.type==='BLOCK_LITERAL'||n.type==='BLOCK_FOLDED'){const token=n.srcToken;const comment=token?.type==='block-scalar'?token.props.map(t=>t.type==='space'||t.type==='comment'?t.source:'').join(''):'';text+=comment+nl;}edits.push({start:p.start+n.range[0],end:p.start+n.range[1],text})}else edits.push({start:p.end,end:p.end,text:`${key}: ${JSON.stringify(value)}${nl}`})}
 if(patch.instructions!==undefined&&patch.instructions!==form.instructions){const span=instructionSpan(raw,p.body);if(span)edits.push({start:span[0],end:span[1],text:patch.instructions+(span[1]<raw.length&&!patch.instructions.endsWith('\n')?nl:'')})}
 for(const e of edits.sort((a,b)=>b.start-a.start))raw=raw.slice(0,e.start)+e.text+raw.slice(e.end);return {raw,form:projectSkillForm(raw),issues:[]};
}
export function resourceIssues(content:SkillContent):SkillIssue[]{
 const issues:SkillIssue[]=[],seen=new Map<string,string>();let bytes=new Blob([content.raw]).size,count=1;seen.set('SKILL.md','file');
 for(const r of content.resources){const path=r.path,key=path.replace(/\/$/,'').normalize('NFC');if(!path||path.includes('\\')||path.includes('\0')||/^[A-Za-z]:/.test(path)||path.startsWith('/')||key.split('/').some(x=>!x||x==='.'||x==='..')||(r.kind==='file'&&path.endsWith('/'))){issues.push(issue('UNSAFE_PATH',`${path}：路径不安全`,path));continue}if(seen.has(key)||[...seen].some(([k,v])=>key.startsWith(k+'/')&&v==='file'||k.startsWith(key+'/')&&r.kind==='file'))issues.push(issue('DUPLICATE_PATH',`${path}：路径重复或与文件目录冲突`,path));seen.set(key,r.kind);if(r.kind==='file'){count++;bytes+=r.blob.size}}
 if(count>200||bytes>50*1024**2)issues.push(issue('PACKAGE_LIMIT','技能包最多 200 文件、展开总量 50 MiB'));return issues;
}
export function validateSkillContent(content:SkillContent):SkillValidation{
 const form=projectSkillForm(content.raw),issues=[...form.issues,...resourceIssues(content)],p=parse(content.raw);const add=(code:string,message:string)=>issues.push(issue(code,message));
 if(!content.displayName.trim())add('SKILL_DISPLAY_NAME','请填写显示名称');if(!['office','operations'].includes(content.category))add('SKILL_CATEGORY','请选择有效分类');
 if(p.good){const n=form.name?.normalize('NFKC')??'';if(!n||[...n].length>64||!/^[\p{L}\p{N}-]+$/u.test(n)||n!==n.toLowerCase()||n.startsWith('-')||n.endsWith('-')||n.includes('--'))add('SKILL_NAME','name 须为 1–64 个小写字母、数字或汉字，可用单连字符分隔');if(!form.description?.trim()||[...form.description].length>1024)add('SKILL_DESCRIPTION','description 必须为非空字符串，最多 1024 字符');
 const allowed=['name','description','compatibility','license','allowed-tools','metadata'];if(isMap(p.doc.contents))for(const pair of p.doc.contents.items){const k=String(isScalar(pair.key)?pair.key.value:'');if(!allowed.includes(k))issues.push(issue('UNKNOWN_FIELD',`保留扩展字段 ${k}`,'SKILL.md','warning'));else if(!['name','description'].includes(k)){const v=p.doc.get(k);if(k==='metadata'?(!isMap(p.doc.get(k,true))||(isMap(v)&&v.items.some(pair=>!isScalar(pair.key)||typeof pair.key.value!=='string'||!isScalar(pair.value)||typeof pair.value.value!=='string'))):typeof v!=='string'||k==='compatibility'&&[...v].length>500)add('SKILL_OPTIONAL_FIELD',`${k} 类型或长度不合规`)}}
 }
 if(!content.raw.slice(p.body).trim())add('SKILL_BODY','执行正文不能为空');return {valid:!issues.some(x=>x.severity==='error'),issues};
}
export function addSkillResources(content:SkillContent,incoming:SkillResource[]){let next={...content,resources:[...content.resources]};const issues:SkillIssue[]=[];for(const r of incoming){const candidate={...next,resources:[...next.resources,r]},errors=r.kind==='file'&&/\.zip$/i.test(r.path)?[issue('RESOURCE_ZIP','整包 ZIP 请使用列表导入入口',r.path)]:resourceIssues(candidate);if(errors.length)issues.push(...errors);else next=candidate}return {content:next,issues}}
export function removeSkillResource(content:SkillContent,path:string):SkillContent{if(path==='SKILL.md')return content;const key=path.replace(/\/$/,'');const directory=content.resources.find(r=>r.path.replace(/\/$/,'')===key)?.kind==='directory';return {...content,resources:content.resources.filter(r=>r.path.replace(/\/$/,'')!==key&&!(directory&&r.path.startsWith(key+'/')))}}
