import type {ScheduleTiming,SchedulePlan} from '../types/schedules';
export const scheduleFail=(code:string,message:string):never=>{throw Object.assign(new Error(message),{code})};
const invalid=():never=>scheduleFail('VALIDATION','请检查北京时间、星期及间隔配置');
export function scheduleKeys(value:unknown,keys:string[]):asserts value is Record<string,unknown> {
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))invalid();
}
export function wallTime(value:string):number {
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))return invalid();
 const [y,m,d,h,min]=value.split(/[-T:]/).map(Number);
 if(y<1||m<1||m>12||d<1||h>23||min>59)return invalid();
 const date=new Date(0);date.setUTCFullYear(y,m-1,d);date.setUTCHours(h,min,0,0);
 if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)return invalid();
 return date.getTime()-28800000;
}
export function normalizeTiming(t:ScheduleTiming):ScheduleTiming {
 scheduleKeys(t,['kind','at','weekdays','time','start','every','unit']);
 if(t.kind==='once'){scheduleKeys(t,['kind','at']);wallTime(t.at);return {kind:'once',at:t.at};}
 if(t.kind==='weekly'){
  scheduleKeys(t,['kind','weekdays','time']);
  if(!Array.isArray(t.weekdays)||!t.weekdays.length||t.weekdays.some(n=>!Number.isInteger(n)||n<1||n>7)||typeof t.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.time))return invalid();
  return {kind:'weekly',weekdays:[...new Set(t.weekdays)].sort((a,b)=>a-b),time:t.time};
 }
 if(t.kind==='interval'){
  scheduleKeys(t,['kind','start','every','unit']);const start=wallTime(t.start);
  if(!['minute','hour','day'].includes(t.unit)||!Number.isSafeInteger(t.every)||t.every<=0)return invalid();
  const delta=t.every*({minute:60000,hour:3600000,day:86400000}[t.unit]);
  if(!Number.isSafeInteger(delta)||!Number.isFinite(new Date(start+delta).getTime()))return invalid();
  return {kind:'interval',start:t.start,every:t.every,unit:t.unit};
 }
 return invalid();
}
export function schedulePlan(t:ScheduleTiming,enabled:boolean,now:number):SchedulePlan {
 let candidate:number|null=null,plan:string;
 if(t.kind==='once'){const at=wallTime(t.at);candidate=at>=now?at:null;plan=`单次 · ${t.at.replace('T',' ')}（北京时间）`;}
 else if(t.kind==='weekly'){
  plan=`重复 · ${t.weekdays.map(n=>'周'+['一','二','三','四','五','六','日'][n-1]).join('、')} ${t.time}（北京时间）`;
  const date=new Date(now+28800000);date.setUTCHours(0,0,0,0);const [h,m]=t.time.split(':').map(Number);
  for(let i=0;i<=7;i++){const day=new Date(date.getTime()+i*86400000),at=day.getTime()+h*3600000+m*60000-28800000;if(t.weekdays.includes(day.getUTCDay()||7)&&at>=now){candidate=at;break;}}
 }else{
  const start=wallTime(t.start),delta=t.every*({minute:60000,hour:3600000,day:86400000}[t.unit]);candidate=now<=start?start:start+Math.ceil((now-start)/delta)*delta;
  plan=`间隔 · 自 ${t.start.replace('T',' ')} 起每 ${t.every} ${{minute:'分钟',hour:'小时',day:'天'}[t.unit]}（北京时间）`;
 }
 if(candidate!==null&&!Number.isFinite(new Date(candidate).getTime()))return invalid();
 return {plan,nextPlannedAt:enabled&&candidate!==null?new Date(candidate).toISOString():null,planState:!enabled?'paused':candidate===null?'past':'upcoming',computedAt:new Date(now).toISOString()};
}
