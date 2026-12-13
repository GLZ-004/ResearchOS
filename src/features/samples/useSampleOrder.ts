import { useDragFeedback } from '../../components/feedback';
import { useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { Mutation, Sample } from '../../types';

export type Placement = Extract<Mutation, {operation:'place_sample'}>;
type Edge = 'before' | 'after' | 'append';
type Target = { id:string; edge:Edge };

export function useSampleOrder(samples: Sample[], busy: boolean, onPlace:(change:Placement)=>void) {
  const feedback=useDragFeedback();
  const source = useRef<Sample | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);

  function finish() {
    feedback.finish();
    source.current=null;
    setDragId(null);
    setTarget(null);
  }

  function start(event:DragEvent, sample:Sample) {
    if (busy) { event.preventDefault(); return; }
    feedback.start(event,sample.name,'.sidebar-scroll');
    source.current=sample;
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('application/x-researchos-sample',sample.id);
    setDragId(sample.id);
  }

  // Use the complete project order even when the search box hides some siblings.
  function move(sample:Sample, projectId:string, anchor?:Sample, edge:Edge='append') {
    if (busy || sample.id===anchor?.id) return;
    const rows=samples.filter(row=>row.project_id===projectId);
    const old=rows.findIndex(row=>row.id===sample.id);
    const others=rows.filter(row=>row.id!==sample.id);
    const index=anchor?others.findIndex(row=>row.id===anchor.id):others.length;
    if (index<0) return;
    const slot=index+(edge==='after'?1:0);
    if (slot===old) return;
    onPlace({
      operation:'place_sample',sample_id:sample.id,from_project_id:sample.project_id,
      project_id:projectId,before_id:others[slot]?.id ?? null
    });
  }

  function dropZone(projectId:string, anchor?:Sample, zone='project') {
    const id=anchor?'sample:'+anchor.id:zone+':'+projectId;
    const edge=target?.id===id ? target.edge : undefined;
    function handle(event:DragEvent<HTMLElement>,commit:boolean) {
      const sample=source.current;
      if (!sample || busy) return;
      event.stopPropagation();
      if(sample.id===anchor?.id) {
        event.dataTransfer.dropEffect='none';
        setTarget(null);
        if(commit) finish();
        return;
      }
      event.preventDefault();
      const bounds=event.currentTarget.getBoundingClientRect();
      const side:Edge=!anchor?'append':event.clientY<bounds.top+bounds.height/2?'before':'after';
      event.dataTransfer.dropEffect='move';
      if(commit) {
        finish();
        move(sample,projectId,anchor,side);
        return;
      }
      if(side!==edge) setTarget({id,edge:side});
    }
    return {
      'data-drop':edge,
      onDragOver:(event:DragEvent<HTMLElement>)=>handle(event,false),
      onDrop:(event:DragEvent<HTMLElement>)=>handle(event,true),
      onDragLeave:(event:DragEvent<HTMLElement>)=>{
        if(!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
          setTarget(value=>value?.id===id?null:value);
        }
      }
    };
  }
  return {dragId, start, finish, dropZone, move};
}
