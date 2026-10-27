import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export default function TaskDialog({ title, busy, onClose, children, className = '' }: { title: string; busy: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  const dialog=useRef<HTMLDialogElement>(null);
  const onCloseRef=useRef(onClose);onCloseRef.current=onClose;
  useEffect(() => {
    const element=dialog.current!;
    const previous=document.activeElement as HTMLElement | null;
    element.showModal();
    return () => {element.close();previous?.focus();};
  },[]);
  return <dialog ref={dialog} className={`task-dialog ${className}`} aria-label={title} onCancel={event => {event.preventDefault();if (!busy) onCloseRef.current();}} onKeyDown={event => {
    if (event.key==='Escape') {event.preventDefault();if (!busy) onCloseRef.current();}
  }}>
    <h2>{title}</h2>{children}
  </dialog>;
}
