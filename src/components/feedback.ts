import { useEffect, useRef } from 'react';
import type { DragEvent } from 'react';

export function highlight(selector:string, id?:string) {
  requestAnimationFrame(()=>{
    const row=Array.from(document.querySelectorAll<HTMLElement>(selector))
      .find(node=>!id || Object.values(node.dataset).includes(id));
    if(!row) return;
    row.scrollIntoView?.({block:'nearest',inline:'nearest'});
    if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      row.animate?.([{backgroundColor:'#c8def6'},{backgroundColor:getComputedStyle(row).backgroundColor}],{duration:500});
  });
}

// The native drag image tracks the pointer even outside the window. Scroll on
// animation frames because browsers throttle dragover for stationary pointers.
export function useDragFeedback() {
  const cleanup=useRef<()=>void>(()=>{});
  useEffect(()=>()=>cleanup.current(),[]);
  function start(event:DragEvent, title:string, selector:string) {
    cleanup.current();
    const panel=event.currentTarget.closest<HTMLElement>(selector);
    if(!panel) return;
    const chip=document.createElement('div');
    chip.className='drag-preview';
    chip.textContent=title;
    document.body.append(chip);
    // Chromium can keep its own edge scrolling alive after Esc. During a drag
    // let only the frame loop scroll the panel, retaining its scrollbar gutter.
    const {overflow,scrollbarGutter}=panel.style;
    if(panel.scrollHeight>panel.clientHeight) panel.style.scrollbarGutter='stable';
    panel.style.overflow='hidden';
    event.dataTransfer.setDragImage?.(chip,16,16);
    let frame=0, dx=0, dy=0, last=0;
    let project:HTMLButtonElement|null=null;
    let timer=0;
    function expand(button:HTMLButtonElement|null) {
      if(project===button) return;
      clearTimeout(timer);
      project=button;
      if(button) timer=window.setTimeout(()=>{
        if(button.isConnected && button.getAttribute('aria-expanded')==='false') button.click();
      },500);
    }
    function tick(now:number) {
      const factor=last?Math.min(2,(now-last)/16):1;
      last=now;
      panel!.scrollTop+=dy*factor;
      panel!.scrollLeft+=dx*factor;
      frame=requestAnimationFrame(tick);
    }
    function stop() {
      expand(null);
      cancelAnimationFrame(frame);frame=0;last=0;
    }
    function over(e:globalThis.DragEvent) {
      if(!(e.target instanceof Element) || !panel!.contains(e.target)) {stop();return;}
      expand(e.target.closest('.project-row')?.querySelector<HTMLButtonElement>('.project-toggle[aria-expanded=false]') ?? null);
      const rect=panel!.getBoundingClientRect();
      const top=panel!.querySelector('.sidebar-top')?.getBoundingClientRect().bottom ?? rect.top;
      const speed=(distance:number)=>Math.max(0,Math.min(10,(40-distance)/4));
      dx=speed(rect.right-e.clientX)-speed(e.clientX-rect.left);
      dy=speed(rect.bottom-e.clientY)-speed(e.clientY-top);
      if((dx || dy) && !frame) frame=requestAnimationFrame(tick);
      if(!dx && !dy && frame) {cancelAnimationFrame(frame);frame=0;last=0;}
    }
    function leave(e:globalThis.DragEvent) {if(!e.relatedTarget) stop();}
    const image=requestAnimationFrame(()=>chip.remove());
    document.addEventListener('dragover',over,true);
    document.addEventListener('dragleave',leave,true);
    cleanup.current=()=>{
      stop();cancelAnimationFrame(image);chip.remove();
      panel.style.overflow=overflow;
      panel.style.scrollbarGutter=scrollbarGutter;
      cleanup.current=()=>{};
      document.removeEventListener('dragover',over,true);
      document.removeEventListener('dragleave',leave,true);
    };
  }
  return {start,finish:()=>cleanup.current()};
}
