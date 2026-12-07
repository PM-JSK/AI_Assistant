import {useEffect,useRef,type ReactNode} from 'react';

/** Native modal supplies background inertness; explicit cycling also keeps Tab off body. */
export default function V2Dialog({title,onClose,children,className=''}:{title:string;onClose:()=>void;children:ReactNode;className?:string}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const dialog=ref.current!;
  const opener=document.activeElement as HTMLElement|null;
  dialog.showModal();
  return()=>{dialog.close();if(opener?.isConnected)opener.focus({preventScroll:true})};
 },[]);
 return <dialog ref={ref} className={'v2-dialog '+className} aria-label={title} onCancel={e=>{e.preventDefault();onClose()}} onKeyDown={e=>{
  if(e.key!=='Tab')return;
  const items=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')).filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&el.getClientRects().length>0);
  const first=items[0],last=items[items.length-1];
  // Preserve DOM order for focused headings and browser-focusable scroll regions.
  const active=document.activeElement;
  if(!items.includes(active as HTMLElement)){
   const nearby=items.filter(el=>active&&Boolean(active.compareDocumentPosition(el)&(e.shiftKey?Node.DOCUMENT_POSITION_PRECEDING:Node.DOCUMENT_POSITION_FOLLOWING)));
   e.preventDefault();(e.shiftKey?nearby[nearby.length-1]??last:nearby[0]??first)?.focus();
  }
  else if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}
  else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
 }}>{children}</dialog>;
}
