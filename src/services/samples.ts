import type { Mutation, Stage, StageParameter, WriteRecord } from '../types';

type Update = { operation:'update'; id:string; record:Extract<WriteRecord,{entity:'stage'}> };
export interface StageCopyDraft {source:Stage;id:string;parameters:StageParameter[]}
export function copyStageChanges(draft:StageCopyDraft,targetId:string,stages:Stage[]):Mutation[] {
  const siblings=stages.filter(stage=>stage.sample_id===targetId).sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
  const sameSample=targetId===draft.source.sample_id;
  const order=sameSample?draft.source.sort_order+1:Math.max(-1,...siblings.map(stage=>stage.sort_order))+1;
  const copy={...draft.source,id:draft.id,sample_id:targetId,sort_order:order};
  const changes=stageChanges(copy,true,draft.parameters,[]);
  if(sameSample) {
    const sourceIndex=siblings.findIndex(stage=>stage.id===draft.source.id);
    let previous=order;
    siblings.slice(sourceIndex+1).forEach(stage=>{
      const next=Math.max(stage.sort_order,previous+1);
      if(next!==stage.sort_order) changes.push({operation:'update',id:stage.id,record:{...stageRecord(stage),sort_order:next}});
      previous=next;
    });
  }
  return changes;
}
function stageRecord(stage: Stage): Extract<WriteRecord,{entity:'stage'}> {
  return {entity:'stage',sample_id:stage.sample_id,title:stage.title.trim(),stage_date:stage.stage_date || null,description:stage.description,sort_order:stage.sort_order};
}
export function stageChanges(stage: Stage, creating: boolean, parameters: StageParameter[], original: StageParameter[]): Mutation[] {
  const changes: Mutation[]=[creating
    ? {operation:'create',id:stage.id,record:stageRecord(stage)}
    : {operation:'update',id:stage.id,record:stageRecord(stage)}];
  parameters.forEach((parameter,index)=>{
    const record: WriteRecord={entity:'stage_parameter',stage_id:stage.id,name:parameter.name.trim(),value:parameter.value,unit:parameter.unit,sort_order:index};
    changes.push(original.some(old=>old.id===parameter.id)
      ? {operation:'update',id:parameter.id,record}
      : {operation:'create',id:parameter.id,record});
  });
  original.filter(old=>!parameters.some(parameter=>parameter.id===old.id)).forEach(old=>changes.push({operation:'delete',entity:'stage_parameter',id:old.id,confirmed:true}));
  return changes;
}
export function reorderChanges(stages: Stage[], id: string, direction: number): Update[] {
  const ordered=[...stages].sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
  const index=ordered.findIndex(stage=>stage.id===id), next=index+direction;
  if(index<0 || next<0 || next>=ordered.length) return [];
  [ordered[index],ordered[next]]=[ordered[next],ordered[index]];
  return ordered.map((stage,index)=>({operation:'update',id:stage.id,record:{...stageRecord(stage),sort_order:index}}));
}

export function moveStageChanges(stages: Stage[], id: string, beforeId: string | null): Update[] {
  const source=stages.find(stage=>stage.id===id);
  if(!source || beforeId===id) return [];
  const siblings=stages.filter(stage=>stage.sample_id===source.sample_id).sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
  if(beforeId!==null && !siblings.some(stage=>stage.id===beforeId)) return [];
  const next=siblings.filter(stage=>stage.id!==id);
  next.splice(beforeId===null?next.length:next.findIndex(stage=>stage.id===beforeId),0,source);
  if(next.every((stage,index)=>stage.id===siblings[index].id)) return [];
  return next.map((stage,index)=>({operation:'update',id:stage.id,record:{...stageRecord(stage),sort_order:index}}));
}
