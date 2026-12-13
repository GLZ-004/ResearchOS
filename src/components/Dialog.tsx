import { createContext, useContext, useLayoutEffect, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export const EditingContext=createContext<(editing:boolean)=>void>(()=>{});

export default function Dialog({ title, busy, onClose, children, inline=false, className = '' }: { title: string; busy: boolean; onClose: () => void; children: ReactNode; inline?: boolean; className?: string }) {
  const dialog=useRef<HTMLDialogElement>(null);
  const onCloseRef=useRef(onClose);onCloseRef.current=onClose;
  const region=useRef<HTMLDivElement>(null);
  const setEditing=useContext(EditingContext);
  useLayoutEffect(()=>{
    if(!inline) return;
    setEditing(true);
    region.current?.scrollIntoView?.({block:'nearest'});
    return ()=>setEditing(false);
  },[inline,setEditing]);
  useEffect(() => {
    if(inline) return;
    const element=dialog.current!;
    const previous=document.activeElement as HTMLElement | null;
    element.showModal();
    return () => {element.close();previous?.focus();};
  },[inline]);
  function shortcut(event:KeyboardEvent,container:HTMLElement|null) {
    if(event.isComposing || event.defaultPrevented) return;
    if(event.key==='Escape') {
      event.preventDefault();
      if(!busy) onCloseRef.current();
    } else if((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='s') {
      event.preventDefault();
      if(!busy) container?.querySelector('form')?.requestSubmit();
    }
  }
  useEffect(()=>{
    if(!inline) return;
    function keyDown(event:KeyboardEvent) {
      if(event.target instanceof Element && !region.current?.contains(event.target)
        && event.target.closest('input,textarea,select,[role="menu"]')) return;
      shortcut(event,region.current);
    }
    document.addEventListener('keydown',keyDown);
    return ()=>document.removeEventListener('keydown',keyDown);
  },[inline,busy]);
  if(inline) return <div ref={region} role="dialog" aria-label={title} className={`inline-editor ${className}`}>
    {children}
  </div>;
  return <dialog ref={dialog} className={`task-dialog ${className}`} aria-label={title} onCancel={event => {event.preventDefault();if (!busy) onCloseRef.current();}} onKeyDown={event=>shortcut(event.nativeEvent,event.currentTarget)}>
    <h2>{title}</h2>{children}
  </dialog>;
}
