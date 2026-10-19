import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export interface MenuItem { label: string; action: () => void; disabled?: boolean; danger?: boolean }
export default function TaskMenu({ label, children, items, disabled, className = '' }: { label: string; children: ReactNode; items: MenuItem[]; disabled: boolean; className?: string }) {
  const [open,setOpen] = useState(false);
  const root=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const menu=useRef<HTMLDivElement>(null);
  function close() { setOpen(false); trigger.current?.focus(); }
  useLayoutEffect(()=>{
    if (!open || !menu.current || !trigger.current) return;
    const rect=trigger.current.getBoundingClientRect();
    const popup=menu.current;
    popup.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-popup.offsetWidth-8))}px`;
    popup.style.top=`${Math.max(8,rect.bottom+popup.offsetHeight+8>innerHeight?rect.top-popup.offsetHeight-4:rect.bottom+4)}px`;
  },[open]);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    function outside(event: PointerEvent) { if (!root.current?.contains(event.target as Node)) setOpen(false); }
    document.addEventListener('pointerdown',outside);
    return () => document.removeEventListener('pointerdown',outside);
  },[open]);
  return <div ref={root} className={`task-menu ${className}`}>
    <button ref={trigger} className="icon-button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>{children}</button>
    {open && <div ref={menu} className="task-popover" role="menu" aria-label={label} onKeyDown={event => {
      const buttons=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
      const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key==='Escape') { event.preventDefault();close(); }
      if (event.key==='Tab') {close();}
      if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
        event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
        buttons[next]?.focus();
      }
    }}>
      {items.map(item => <button type="button" role="menuitem" key={item.label} disabled={item.disabled} className={item.danger?'danger-text':''} onClick={() => {close();item.action();}}>{item.label}</button>)}
    </div>}
  </div>;
}
