import type { Mutation, Stage, StageParameter, StagePosition, WriteRecord } from '../types';


type RecordChange = Extract<Mutation,{operation:'create'|'update'|'delete'}>;
export function stageTree(stages:Stage[], movingId?:string) {
  const sorted=[...stages].sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
  const children=new Map<string|null,Stage[]>();
  const parents=new Map<string,string|null>();
  sorted.forEach((stage,index)=>{
    const parent=stage.parent_stage_id===undefined ? sorted[index-1]?.id ?? null : stage.parent_stage_id;
    const group=children.get(parent) ?? [];
    group.push(stage);
    children.set(parent,group);
    parents.set(stage.id,parent);
  });
  if(movingId && parents.has(movingId)) {
    const parent=parents.get(movingId)!;
    const siblings=children.get(parent)!;
    const promoted=children.get(movingId) ?? [];
    siblings.splice(siblings.findIndex(row=>row.id===movingId),1,...promoted);
    promoted.forEach(row=>parents.set(row.id,parent));
    children.delete(movingId);
    parents.delete(movingId);
  }
  return {children,parents,roots:children.get(null) ?? []};
}

export type StageTree = ReturnType<typeof stageTree>;
// Removing a stage promotes its children into its old slot. Reinsert over
// the first child, then reattach each additional branch in the same transaction.
export function undoStageMove(tree:StageTree,stage:Stage):Mutation[] {
  const result:Mutation[]=[];
  const place=(id:string,position:StagePosition)=>result.push({operation:'place_stage',id,sample_id:stage.sample_id,position});
  const parent_id=tree.parents.get(stage.id) ?? null;
  const siblings=tree.children.get(parent_id) ?? [];
  const next=siblings[siblings.findIndex(row=>row.id===stage.id)+1];
  const children=tree.children.get(stage.id) ?? [];
  if(!children.length && next) place(stage.id,{kind:'peer',anchor_id:next.id,before:true});
  else place(stage.id,{kind:'edge',parent_id,child_id:children[0]?.id ?? null});
  const pending=children.slice(1);
  for(const row of pending) {
    place(row.id,{kind:'edge',parent_id:tree.parents.get(row.id)!,child_id:null});
    // Moving this child also promotes its own successors.
    for(const child of tree.children.get(row.id) ?? []) pending.push(child);
  }
  return result;
}

export type LocationMode='before'|'after'|'branch'|'above'|'below'|'root';
export interface LocationChoice { anchor:string; mode:LocationMode; next:string }
export function chooseLocation(tree:StageTree,anchor:string,mode:LocationMode):LocationChoice {
  const children=tree.children.get(anchor) ?? [];
  return {anchor,mode,next:children.length===1?children[0].id:''};
}
export function resolveLocation(tree:StageTree,choice:LocationChoice):StagePosition|null {
  if(choice.mode==='root') return {kind:'root'};
  if(!tree.parents.has(choice.anchor)) return null;
  switch(choice.mode) {
    case 'before': return {kind:'edge',parent_id:tree.parents.get(choice.anchor)!,child_id:choice.anchor};
    case 'above': case 'below': return {kind:'peer',anchor_id:choice.anchor,before:choice.mode==='above'};
    case 'after': {
      const children=tree.children.get(choice.anchor) ?? [];
      if(children.length && !children.some(child=>child.id===choice.next)) return null;
      return {kind:'edge',parent_id:choice.anchor,child_id:choice.next || null};
    }
    case 'branch': return {kind:'edge',parent_id:choice.anchor,child_id:null};
  }
}
export interface StageCopyDraft {source:Stage;id:string;parameters:StageParameter[]}
export function insertStageChanges(stage:Stage,parameters:StageParameter[],position:StagePosition):Mutation[] {
  const changes:Mutation[]=stageChanges({...stage,parent_stage_id:null},true,parameters,[]);
  if(position.kind!=='root') changes.push({operation:'place_stage',id:stage.id,sample_id:stage.sample_id,position});
  return changes;
}
export function copyStageChanges(draft:StageCopyDraft,targetId:string,stages:Stage[],position:StagePosition):Mutation[] {
  const siblings=stages.filter(stage=>stage.sample_id===targetId);
  return insertStageChanges({...draft.source,id:draft.id,sample_id:targetId,branch_name:'',
    sort_order:Math.max(-1,...siblings.map(stage=>stage.sort_order))+1},draft.parameters,position);
}
function stageRecord(stage: Stage,creating:boolean): Extract<WriteRecord,{entity:'stage'}> {
  return {entity:'stage',sample_id:stage.sample_id,...(creating?{parent_stage_id:stage.parent_stage_id ?? null,sort_order:stage.sort_order}:{}),branch_name:stage.branch_name ?? '',title:stage.title.trim(),stage_date:stage.stage_date || null,description:stage.description};
}
export function stageChanges(stage: Stage, creating: boolean, parameters: StageParameter[], original: StageParameter[]): RecordChange[] {
  const changes: RecordChange[]=[creating
    ? {operation:'create',id:stage.id,record:stageRecord(stage,creating)}
    : {operation:'update',id:stage.id,record:stageRecord(stage,creating)}];
  parameters.forEach((parameter,index)=>{
    const record: WriteRecord={entity:'stage_parameter',stage_id:stage.id,name:parameter.name.trim(),value:parameter.value,unit:parameter.unit,sort_order:index};
    changes.push(original.some(old=>old.id===parameter.id)
      ? {operation:'update',id:parameter.id,record}
      : {operation:'create',id:parameter.id,record});
  });
  original.filter(old=>!parameters.some(parameter=>parameter.id===old.id)).forEach(old=>changes.push({operation:'delete',entity:'stage_parameter',id:old.id,confirmed:true}));
  return changes;
}

/** 依赖父子关系而非阶段名称。未命名的分叉用节点编号区分。 */
export function stageRoutes(stages:Stage[],tree=stageTree(stages)) {
  const indexes=new Map(stages.map((stage,i)=>[stage.id,i+1]));
  const labels=new Map<string,string>();
  const pending=tree.roots.map(stage=>({stage,branch:''}));
  while(pending.length) {
    const {stage,branch}=pending.pop()!;
    const siblings=tree.children.get(tree.parents.get(stage.id) ?? null);
    const part=stage.branch_name || (siblings && siblings.length>1?`路线 ${indexes.get(stage.id)}`:'');
    const label=[branch,part].filter(Boolean).join(' › ');
    labels.set(stage.id,label);
    for(const child of tree.children.get(stage.id) ?? []) pending.push({stage:child,branch:label});
  }
  return {indexes,labels};
}
