import { useScrollMemory } from './ViewMemory';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

const storageKey='researchos.sidebar-width';
const minimum=200;
const maximum=()=>Math.max(minimum,Math.min(360,Math.floor(window.innerWidth*.45)));
const clamp=(value:number,max:number)=>Math.max(minimum,Math.min(max,value));

export default function ResizableSidebar({children}:{children:ReactNode}) {
  const scroll = useScrollMemory("samples.sidebar.scroll");
  const [limit,setLimit]=useState(maximum);
  const [width,setWidth]=useState(()=>{
    try {const saved=Number(localStorage.getItem(storageKey));return clamp(Number.isFinite(saved)&&saved>0?saved:248,maximum());}
    catch {return clamp(248,maximum());}
  });
  const drag=useRef<{pointerId:number;x:number;width:number}|null>(null);
  useEffect(()=>{
    const resize=()=>{const max=maximum();setLimit(max);setWidth(old=>clamp(old,max));};
    window.addEventListener('resize',resize);
    return ()=>window.removeEventListener('resize',resize);
  },[]);
  function update(value:number) {
    const next=clamp(value,maximum());setWidth(next);
    try {localStorage.setItem(storageKey,String(next));} catch { /* Width remains usable without storage. */ }
  }
  return <aside className="sample-sidebar" aria-label="项目与样品" style={{width}}>
    <div ref={scroll} className="sidebar-scroll" id="sample-navigation">{children}</div>
    <div className="sidebar-resize" role="separator" tabIndex={0} aria-label="调整侧栏宽度" aria-orientation="vertical" aria-controls="sample-navigation" aria-valuemin={minimum} aria-valuemax={limit} aria-valuenow={width} aria-valuetext={`${width} 像素`} title="拖动调整宽度，方向键微调，双击恢复默认"
      onDoubleClick={()=>update(248)}
      onKeyDown={event=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();update(event.key==='Home'?minimum:event.key==='End'?limit:width+(event.key==='ArrowLeft'?-10:10));
      }}
      onPointerDown={event=>{
        if(event.button!==0) return;
        event.preventDefault();event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current={pointerId:event.pointerId,x:event.clientX,width};
      }}
      onPointerMove={event=>{if(drag.current?.pointerId===event.pointerId) update(drag.current.width+event.clientX-drag.current.x);}}
      onPointerUp={event=>{if(drag.current?.pointerId===event.pointerId) {drag.current=null;event.currentTarget.releasePointerCapture(event.pointerId);}}}
      onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}} />
  </aside>;
}
