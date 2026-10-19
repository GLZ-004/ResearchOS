import { useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { Chevron } from '../components/Icons';
import ResizableSidebar from '../components/ResizableSidebar';
import type { Mutation, Snapshot, Stage } from '../types';
import { deleteImpact, mutateSnapshot } from '../services/database';
import { copyStageChanges, moveStageChanges, reorderChanges, stageChanges } from '../services/samples';
import type { StageCopyDraft } from '../services/samples';
import StageCopyDialog from '../features/samples/StageCopyDialog';
import SampleExportDialog from '../features/samples/SampleExportDialog';
import { exportSampleText } from '../services/sampleExport';
import TaskDialog from '../features/tasks/TaskDialog';
import TaskMenu from '../features/tasks/TaskMenu';
import RecordEditor from '../features/samples/RecordEditor';
import type { RecordDraft } from '../features/samples/RecordEditor';
import StageEditor from '../features/samples/StageEditor';
import type { StageDraft } from '../features/samples/StageEditor';

type DeleteTarget = {entity:'project'|'sample'|'stage';id:string;name:string;impact:Awaited<ReturnType<typeof deleteImpact>>|null};
function More() {return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><circle cx="3" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="13" cy="8" r="1.2"/></svg>;}
const ordered=<T extends {sort_order:number;id:string}>(rows:T[])=>[...rows].sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));

export default function SamplesPage({data,onDataChange,onBusyChange}: {
  data:Snapshot; onDataChange?:(data:Snapshot)=>void; onBusyChange?:(busy:boolean)=>void;
}) {
  const [expanded,setExpanded]=useState<string[]>([]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [openStages,setOpenStages]=useState<string[]>([]);
  const [editor,setEditor]=useState<RecordDraft|null>(null);
  const [stageEditor,setStageEditor]=useState<StageDraft|null>(null);
  const [copying,setCopying]=useState<StageCopyDraft|null>(null);
  const [exporting,setExporting]=useState(false);
  const [exportNotice,setExportNotice]=useState<string|null>(null);
  const [deleting,setDeleting]=useState<DeleteTarget|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const saving=useRef(false);
  const draggingStage=useRef<string|null>(null);
  const [draggedStageId,setDraggedStageId]=useState<string|null>(null);
  const [stageDropTarget,setStageDropTarget]=useState<{beforeId:string|null}|null>(null);
  const selected=data.samples.find(sample=>sample.id===selectedId);
  const stages=ordered(data.stages.filter(stage=>stage.sample_id===selectedId));
  function lock(value:boolean) {saving.current=value;setBusy(value);onBusyChange?.(value);}
  function close() {if(saving.current) return;setEditor(null);setStageEditor(null);setCopying(null);setDeleting(null);setExporting(false);setError(null);}
  async function exportText(stageIds:string[]) {
    if(saving.current || !selected) return;
    lock(true);setError(null);setExportNotice(null);
    try {
      const path=await exportSampleText(data,selected,stageIds);
      if(path) {setExporting(false);setExportNotice(`已导出：${path}`);}
    } catch(reason) {setError(reason instanceof Error?reason.message:String(reason));}
    finally {lock(false);}
  }
  function editRecord(draft:RecordDraft) {setError(null);setEditor(draft);}
  function newSample(projectId:string) {editRecord({kind:'sample',id:crypto.randomUUID(),creating:true,name:'',composition:'',projectId});}
  async function perform(changes:Mutation[],after?:(next:Snapshot)=>void) {
    if(saving.current || changes.length===0) return;
    lock(true);setError(null);
    try {
      const next=await mutateSnapshot(changes);
      onDataChange?.(next);
      setSelectedId(old=>next.samples.some(sample=>sample.id===old)?old:null);
      setExpanded(old=>old.filter(id=>next.projects.some(project=>project.id===id)));
      setOpenStages(old=>old.filter(id=>next.stages.some(stage=>stage.id===id)));
      setEditor(null);setStageEditor(null);setCopying(null);setDeleting(null);
      after?.(next);
    } catch(reason) {setError(reason instanceof Error?reason.message:String(reason));}
    finally {lock(false);}
  }
  function endStageDrag() {draggingStage.current=null;setDraggedStageId(null);setStageDropTarget(null);}
  function stageInsertion(event:DragEvent<HTMLElement>,index:number) {
    const rect=event.currentTarget.getBoundingClientRect();
    return event.clientY<rect.top+rect.height/2?stages[index].id:stages[index+1]?.id || null;
  }
  function listInsertion(event:DragEvent<HTMLOListElement>) {
    const cards=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-stage-id]'));
    return cards.find(card=>{const rect=card.getBoundingClientRect();return event.clientY<rect.top+rect.height/2;})?.dataset.stageId || null;
  }
  function overStage(event:DragEvent,beforeId:string|null) {
    if(saving.current || !draggingStage.current || !stages.some(stage=>stage.id===draggingStage.current)) return;
    event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';
    setStageDropTarget(moveStageChanges(stages,draggingStage.current,beforeId).length?{beforeId}:null);
  }
  function dropStage(event:DragEvent,beforeId:string|null) {
    if(saving.current || !draggingStage.current) return;
    event.preventDefault();event.stopPropagation();
    const changes=moveStageChanges(stages,draggingStage.current,beforeId);
    endStageDrag();void perform(changes);
  }
  function scrollStageDrag(event:DragEvent<HTMLElement>) {
    if(saving.current || !draggingStage.current) return;
    const panel=event.currentTarget,rect=panel.getBoundingClientRect();
    if(event.clientY<rect.top+48) panel.scrollTop-=16;
    else if(event.clientY>rect.bottom-48) panel.scrollTop+=16;
  }
  async function askDelete(target:Omit<DeleteTarget,'impact'>) {
    if(saving.current) return;
    setDeleting({...target,impact:null});setError(null);lock(true);
    try {const impact=await deleteImpact(target.entity,target.id);setDeleting({...target,impact});}
    catch(reason) {setError(reason instanceof Error?reason.message:String(reason));}
    finally {lock(false);}
  }
  function editStage(stage:Stage,creating=false) {
    setError(null);setStageEditor({stage,creating,parameters:ordered(data.stage_parameters.filter(parameter=>parameter.stage_id===stage.id))});
  }
  function copyStage(source:Stage) {
    const id=crypto.randomUUID();setError(null);
    setCopying({source:{...source},id,parameters:ordered(data.stage_parameters.filter(parameter=>parameter.stage_id===source.id)).map(parameter=>({...parameter,id:crypto.randomUUID(),stage_id:id}))});
  }
  const noun=deleting?.entity==='project'?'项目':deleting?.entity==='sample'?'样品':'阶段';
  return <div className="samples-page" aria-busy={busy}>
    <ResizableSidebar>
      <h1 className="sidebar-heading">项目 / 样品</h1>
      {data.projects.length===0 && <p className="muted sidebar-empty">暂无项目</p>}
      {data.projects.map(project=>{
        const open=expanded.includes(project.id);
        const samples=data.samples.filter(sample=>sample.project_id===project.id);
        return <div className="project" key={project.id}>
          <div className="tree-row">
            <button className="project-toggle" disabled={busy} aria-expanded={open} aria-controls={`project-${project.id}`} onClick={()=>setExpanded(old=>open?old.filter(id=>id!==project.id):[...old,project.id])}><Chevron open={open}/><span title={project.name}>{project.name}</span></button>
            <TaskMenu label={`项目操作：${project.name}`} disabled={busy} className="tree-menu" items={[
              {label:'新建样品',action:()=>newSample(project.id)},
              {label:'重命名项目',action:()=>editRecord({kind:'project',id:project.id,creating:false,name:project.name,composition:''})},
              {label:'删除项目',danger:true,action:()=>void askDelete({entity:'project',id:project.id,name:project.name})},
            ]}><More/></TaskMenu>
          </div>
          {open && <ul id={`project-${project.id}`} className="sample-list">
            {!samples.length && <li className="sidebar-empty muted">暂无样品</li>}
            {samples.map(sample=><li className="tree-row" key={sample.id}>
              <button className="sample-button" disabled={busy} aria-current={selectedId===sample.id?'true':undefined} onClick={()=>{endStageDrag();setSelectedId(sample.id);setError(null);setExportNotice(null);}}>{sample.name}</button>
              <TaskMenu label={`样品操作：${sample.name}`} disabled={busy} className="tree-menu" items={[
                {label:'编辑样品',action:()=>editRecord({kind:'sample',id:sample.id,creating:false,name:sample.name,composition:sample.composition,projectId:project.id})},
                {label:'删除样品',danger:true,action:()=>void askDelete({entity:'sample',id:sample.id,name:sample.name})},
              ]}><More/></TaskMenu>
            </li>)}
            <li><button className="text-button add-sample" disabled={busy} onClick={()=>newSample(project.id)}>+ 新建样品</button></li>
          </ul>}
        </div>;
      })}
      <button className="text-button new-project" disabled={busy} onClick={()=>editRecord({kind:'project',id:crypto.randomUUID(),creating:true,name:'',composition:''})}>+ 新建项目</button>
    </ResizableSidebar>
    <section className="sample-detail" aria-label="样品详情" onDragOverCapture={scrollStageDrag}>
      {error && !editor && !stageEditor && !copying && !deleting && !exporting && <p role="alert" className="form-error page-error">{error}</p>}
      {exportNotice && <p role="status" className="export-notice">{exportNotice}</p>}
      {!selected?<div className="empty-state"><p>请选择一个样品</p><span>从左侧项目中选择，查看成分与实验阶段。</span></div>:<div className="detail-content">
        <div className="page-heading"><h1>{selected.name}</h1><div className="sample-heading-actions"><button className="export-action" disabled={busy} onClick={()=>{setError(null);setExportNotice(null);setExporting(true);}}>导出 TXT</button><button disabled={busy} onClick={()=>editRecord({kind:'sample',id:selected.id,creating:false,name:selected.name,composition:selected.composition,projectId:selected.project_id})}>编辑样品</button></div></div>
        <dl className="composition"><dt>成分</dt><dd>{selected.composition || '未填写'}</dd></dl>
        <h2 className="stages-title">实验阶段 <span className="count">· {stages.length}</span></h2>
        {!stages.length?<p className="muted">暂无实验阶段</p>:<ol className="stages" onDragOver={event=>overStage(event,listInsertion(event))} onDrop={event=>dropStage(event,listInsertion(event))}>{stages.map((stage,index)=><li data-stage-id={stage.id} className={`stage-record${draggedStageId===stage.id?' stage-dragging':''}${stageDropTarget?.beforeId===stage.id?' stage-drop-before':''}${stageDropTarget && stageDropTarget.beforeId===null && index===stages.length-1?' stage-drop-after':''}`} key={stage.id} onDragOver={event=>overStage(event,stageInsertion(event,index))} onDrop={event=>dropStage(event,stageInsertion(event,index))}>
          <button type="button" className="stage-drag-handle icon-button" draggable={!busy && stages.length>1} disabled={busy || stages.length<2} aria-label={`拖动阶段：${stage.title}（${index+1}）`} title="拖动排序，或通过更多菜单上移 / 下移"
            onDragStart={event=>{
              if(saving.current || stages.length<2) {event.preventDefault();return;}
              draggingStage.current=stage.id;setDraggedStageId(stage.id);
              event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-researchos-stage',stage.id);
            }} onDragEnd={endStageDrag}>
            <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true" fill="currentColor"><circle cx="4" cy="5" r="1"/><circle cx="10" cy="5" r="1"/><circle cx="4" cy="9" r="1"/><circle cx="10" cy="9" r="1"/><circle cx="4" cy="13" r="1"/><circle cx="10" cy="13" r="1"/></svg>
          </button>
          <details open={openStages.includes(stage.id)} onToggle={event=>{
            const open=event.currentTarget.open;
            setOpenStages(old=>old.includes(stage.id)===open?old:open?[...old,stage.id]:old.filter(id=>id!==stage.id));
          }}>
            <summary><span className="stage-number">{index+1}</span><span className="stage-title">{stage.title}</span><span className="stage-date">{stage.stage_date || '未填写日期'}</span><span className="stage-chevron"><Chevron open={false}/></span></summary>
            <div className="stage-body">{stage.description && <p>{stage.description}</p>}<dl className="parameters">{ordered(data.stage_parameters.filter(parameter=>parameter.stage_id===stage.id)).map(parameter=><div key={parameter.id}><dt>{parameter.name}</dt><dd>{parameter.value}{parameter.unit?` ${parameter.unit}`:''}</dd></div>)}</dl></div>
          </details>
          {!openStages.includes(stage.id) && (stage.description.trim() || data.stage_parameters.some(parameter=>parameter.stage_id===stage.id)) && <p className="stage-preview">{(stage.description.trim() || ordered(data.stage_parameters.filter(parameter=>parameter.stage_id===stage.id)).map(parameter=>`${parameter.name} ${parameter.value}${parameter.unit?` ${parameter.unit}`:''}`).join(' · ')).replace(/\s*\n\s*/g,' · ')}</p>}
          <TaskMenu label={`阶段操作：${stage.title}（${index+1}）`} disabled={busy} className="stage-menu" items={[
            {label:'编辑阶段',action:()=>editStage(stage)},
            {label:'复制阶段',action:()=>copyStage(stage)},
            {label:'上移阶段',disabled:index===0,action:()=>void perform(reorderChanges(stages,stage.id,-1))},
            {label:'下移阶段',disabled:index===stages.length-1,action:()=>void perform(reorderChanges(stages,stage.id,1))},
            {label:'删除阶段',danger:true,action:()=>void askDelete({entity:'stage',id:stage.id,name:stage.title})},
          ]}><More/></TaskMenu>
        </li>)}</ol>}
        <button className="primary add-stage" disabled={busy} onClick={()=>editStage({id:crypto.randomUUID(),sample_id:selected.id,title:'',stage_date:null,description:'',sort_order:Math.max(-1,...stages.map(stage=>stage.sort_order))+1,created_at:'',updated_at:''},true)}>+ 添加阶段</button>
      </div>}
    </section>
    {exporting && selected && <SampleExportDialog key={selected.id} sample={selected} stages={stages} busy={busy} error={error} onClose={close} onExport={exportText}/>}
    {editor && <RecordEditor key={editor.id} draft={editor} busy={busy} error={error} onClose={close} onSave={async(name,composition)=>{
      const record=editor.kind==='project'?{entity:'project' as const,name}:{entity:'sample' as const,project_id:editor.projectId!,name,composition};
      await perform([{operation:editor.creating?'create':'update',id:editor.id,record}],()=>{
        if(editor.kind==='sample') {setSelectedId(editor.id);setExpanded(old=>old.includes(editor.projectId!)?old:[...old,editor.projectId!]);}
        else if(editor.creating) setExpanded(old=>[...old,editor.id]);
      });
    }}/>}
    {stageEditor && <StageEditor key={stageEditor.stage.id} draft={stageEditor} busy={busy} error={error} onClose={close} onSave={async(stage,parameters)=>{
      await perform(stageChanges(stage,stageEditor.creating,parameters,stageEditor.parameters),()=>setOpenStages(old=>old.includes(stage.id)?old:[...old,stage.id]));
    }}/>}
    {copying && <StageCopyDialog key={copying.id} draft={copying} data={data} busy={busy} error={error} onClose={close} onCopy={async targetId=>{
      await perform(copyStageChanges(copying,targetId,data.stages),next=>{
        const target=next.samples.find(sample=>sample.id===targetId);
        if(target) {setSelectedId(target.id);setExpanded(old=>old.includes(target.project_id)?old:[...old,target.project_id]);setOpenStages(old=>[...old,copying.id]);}
      });
    }}/>}
    {deleting && <TaskDialog title={`删除${noun}`} busy={busy} onClose={close}>
      <p>确定删除「{deleting.name}」？</p>
      {deleting.impact?<p className="delete-impact">此操作将删除该{noun}，以及关联的 {deleting.impact.samples} 个样品、{deleting.impact.stages} 个阶段、{deleting.impact.stage_parameters} 个参数，无法撤销。</p>:<p className="delete-impact">{busy?'正在查询关联记录…':'未能查询关联记录，请重试。'}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions"><button disabled={busy} onClick={close}>取消</button>{!deleting.impact?<button disabled={busy} onClick={()=>void askDelete(deleting)}>重新查询</button>:<button className="danger-text" disabled={busy} onClick={()=>void perform([{operation:'delete',entity:deleting.entity,id:deleting.id,confirmed:true}])}>{busy?'删除中…':'确认删除'}</button>}</div>
    </TaskDialog>}
  </div>;
}
