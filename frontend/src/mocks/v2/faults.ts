import type {V2FaultController} from '../../types/v2';
export function createV2FaultController():V2FaultController{
 const pending=new Map<string,string>();
 return {failNext:p=>{pending.set(p.requestId+':'+p.point,p.error)},clear:()=>pending.clear(),consume:(id,point)=>{const key=id+':'+point,e=pending.get(key);if(e){pending.delete(key);throw new DOMException('模拟保存失败',e)}}};
}
