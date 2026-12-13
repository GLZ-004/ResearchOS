import { useEffect, useRef, useState } from 'react';

export interface Notice<T = never> {
  message: string;
  undo?: T;
  failed?: boolean;
}

interface Props<T> {
  notice: Notice<T>;
  busy: boolean;
  onDismiss: () => void;
  onUndo?: (change:T) => void;
}

export default function ActionNotice<T>({notice,busy,onDismiss,onUndo}:Props<T>) {
  const [hovered,setHovered]=useState(false);
  const [focused,setFocused]=useState(false);
  const dismiss=useRef(onDismiss);
  dismiss.current=onDismiss;
  useEffect(()=>{
    if (busy || notice.failed || hovered || focused) return;
    const timer=window.setTimeout(()=>dismiss.current(),notice.undo?9000:3500);
    return ()=>window.clearTimeout(timer);
  },[notice,busy,hovered,focused]);
  const undo=notice.undo;
  return <div className="action-notice" onMouseEnter={()=>setHovered(true)}
    onMouseLeave={()=>setHovered(false)} onFocus={()=>setFocused(true)}
    onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget)) setFocused(false);}}>
    <span role={notice.failed?'alert':'status'}>{notice.message}</span>
    {undo && onUndo && <button disabled={busy} onClick={()=>onUndo(undo)}>撤销</button>}
    <button className="icon-button" aria-label="关闭提示" onClick={onDismiss}>×</button>
  </div>;
}
