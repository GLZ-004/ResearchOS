import { useState } from 'react';
import type { Snapshot, StagePosition } from '../../types';
import StagePositionFields from './StagePositionFields';
import { chooseLocation, resolveLocation, stageTree } from '../../services/samples';
import type { StageCopyDraft } from '../../services/samples';
import Dialog from '../../components/Dialog';

export default function StageCopyDialog({draft,data,busy,error,onClose,onCopy}: {
  draft:StageCopyDraft; data:Snapshot; busy:boolean; error:string|null;
  onClose:()=>void; onCopy:(targetId:string,position:StagePosition)=>Promise<void>;
}) {
  const [targetId,setTargetId]=useState(draft.source.sample_id);
  const stages=data.stages.filter(stage=>stage.sample_id===targetId).sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
  const tree=stageTree(stages);
  const [choice,setChoice]=useState(()=>chooseLocation(tree,draft.source.id,'below'));
  const position=resolveLocation(tree,choice);
  const target=data.samples.find(sample=>sample.id===targetId);
  const sourceSample=data.samples.find(sample=>sample.id===draft.source.sample_id);
  const sourceProject=data.projects.find(project=>project.id===sourceSample?.project_id);
  return <Dialog title="复制阶段" busy={busy} onClose={onClose}>
    <form onSubmit={event=>{event.preventDefault();if(!busy && target && position) void onCopy(target.id,position);}}>
      <p className="copy-source">将「{draft.source.title}」完整复制为独立的新阶段。</p>
      <p className="draft-hint">来源：{sourceProject?.name} / {sourceSample?.name}，含 {draft.parameters.length} 个参数。保留阶段名称、日期、描述及参数内容和顺序。</p>
      <label>目标样品<select autoFocus value={targetId} disabled={busy} onChange={event=>{
        const id=event.target.value;
        setTargetId(id);
        setChoice(chooseLocation(tree,id===draft.source.sample_id?draft.source.id:'',id===draft.source.sample_id?'below':'root'));
      }}>
        {data.projects.map(project=>{
          const sameProjects=data.projects.filter(other=>other.name===project.name);
          const projectLabel=project.name+(sameProjects.length>1?`（同名第 ${sameProjects.findIndex(other=>other.id===project.id)+1} 个）`:'');
          return <optgroup key={project.id} label={projectLabel}>
          {data.samples.filter(sample=>sample.project_id===project.id).map((sample,_,siblings)=>{
            const sameNames=siblings.filter(sibling=>sibling.name===sample.name);
            const suffix=sameNames.length>1?`（同名第 ${sameNames.findIndex(sibling=>sibling.id===sample.id)+1} 个）`:'';
            return <option key={sample.id} value={sample.id}>{sample.name}{suffix}{sample.id===draft.source.sample_id?'（当前样品）':''}</option>;
          })}
        </optgroup>;})}
      </select></label>
      {target?.composition && <p className="copy-composition">目标成分：{target.composition}</p>}
      <StagePositionFields stages={stages} tree={tree} disabled={busy} value={choice} onChange={setChoice}/>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions"><button type="button" disabled={busy} onClick={onClose}>取消</button><button className="primary" type="submit" disabled={busy || !target || !position}>{busy?'复制中…':'确认复制'}</button></div>
    </form>
  </Dialog>;
}
