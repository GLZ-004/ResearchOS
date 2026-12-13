import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { monthLabel } from '../../services/experiments';

export default function MonthPicker({ year, month, years, months, onSelect, onToday }: {
  year: number; month: number; years: number[]; months: string[];
  onSelect: (year: number, month: number) => void; onToday: () => void;
}) {
  const [open,setOpen]=useState(false);
  const [cursorYear,setCursorYear]=useState(year);
  const root=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const popup=useRef<HTMLDivElement>(null);
  const current=`${year}-${String(month+1).padStart(2,'0')}`;
  const options=Array.from(new Set([...years, year, cursorYear])).sort((a,b)=>b-a);
  function close() { setOpen(false); trigger.current?.focus(); }
  useLayoutEffect(()=>{
    if (!open || !popup.current || !trigger.current) return;
    const rect=trigger.current.getBoundingClientRect();
    const box=popup.current;
    box.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-box.offsetWidth-8))}px`;
    box.style.top=String(Math.max(8, Math.min(rect.bottom+4,innerHeight-box.offsetHeight-8)))+"px";
  },[open]);
  useEffect(()=>{ if (open) setCursorYear(year); },[open,year]);
  useEffect(() => {
    if (!open) return;
    popup.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    function outside(event: PointerEvent) { if (!root.current?.contains(event.target as Node)) setOpen(false); }
    document.addEventListener('pointerdown',outside);
    return () => document.removeEventListener('pointerdown',outside);
  },[open]);
  return <div className="month-picker-root" ref={root}>
    <button ref={trigger} type="button" className="calendar-title" aria-haspopup="dialog" aria-expanded={open} title="选择年月" onClick={() => setOpen(!open)}>
      {monthLabel(current)}<span className="picker-caret" aria-hidden="true">▾</span>
    </button>
    {open && <div ref={popup} className="month-picker" role="dialog" aria-label="选择月份" onKeyDown={event => { if (event.key==='Escape') { event.preventDefault(); close(); } }}>
      <div className="month-picker-head">
        <button type="button" className="text-button" aria-label="上一年" onClick={() => setCursorYear(value => value-1)}>‹</button>
        <select aria-label="年份" value={cursorYear} onChange={event => setCursorYear(Number(event.target.value))}>
          {options.map(value => <option key={value} value={value}>{value} 年</option>)}
        </select>
        <button type="button" className="text-button" aria-label="下一年" onClick={() => setCursorYear(value => value+1)}>›</button>
      </div>
      <div className="month-picker-grid">
        {Array.from({ length: 12 }, (_, index) => index).map(index => {
          const value=`${cursorYear}-${String(index+1).padStart(2,'0')}`;
          return <button type="button" key={value} aria-pressed={value===current} data-has-records={months.includes(value)}
            onClick={() => { onSelect(cursorYear,index); close(); }}>{index+1} 月</button>;
        })}
      </div>
      <button type="button" className="text-button month-picker-today" onClick={() => { onToday(); close(); }}>回到今天</button>
    </div>}
  </div>;
}
