import ActionNotice, { type Notice } from '../components/ActionNotice';
import { highlight } from '../components/feedback';
import type { Placement } from '../features/samples/useSampleOrder';
import { useMemo, useRef, useState } from 'react';
import StagePositionFields from '../features/samples/StagePositionFields';
import StageMap from '../features/samples/StageMap';
import SampleTransferDialog from '../features/samples/SampleTransferDialog';
import { SidebarIcon } from '../components/Icons';
import { useScrollMemory, useViewState } from '../components/ViewMemory';
import SampleTree from '../features/samples/SampleTree';
import type { Transfer } from '../features/samples/SampleTree';
import type { Mutation, Snapshot, Stage } from '../types';
import { deleteImpact, mutateSnapshot } from '../services/database';
import { chooseLocation, copyStageChanges, insertStageChanges, resolveLocation, stageChanges, stageTree, undoStageMove } from '../services/samples';
import type { LocationChoice, StageCopyDraft } from '../services/samples';
import StageCopyDialog from '../features/samples/StageCopyDialog';
import SampleExportDialog from '../features/samples/SampleExportDialog';
import { exportSampleText } from '../services/sampleExport';
import Dialog from '../components/Dialog';
import RecordEditor from '../features/samples/RecordEditor';
import type { RecordDraft } from '../features/samples/RecordEditor';
import StageEditor from '../features/samples/StageEditor';
import type { StageDraft } from '../features/samples/StageEditor';

type DeleteTarget = {entity:'project'|'sample'|'stage';id:string;name:string;impact:Awaited<ReturnType<typeof deleteImpact>>|null};
const ordered=<T extends {sort_order:number;id:string}>(rows:T[])=>[...rows].sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));

export default function SamplesPage({data,onDataChange,onBusyChange}: {
  data:Snapshot; onDataChange?:(data:Snapshot)=>void; onBusyChange?:(busy:boolean)=>void;
}) {
  const [expanded,setExpanded]=useViewState<string[]>('samples.expanded',[]);
  const [selectedId,setSelectedId]=useViewState<string|null>('samples.selected',null);
  const [openId,setOpenId]=useViewState<string|null>('samples.open',null);
  const [query,setQuery]=useViewState('samples.search','');
  const [hidden,setHidden]=useViewState('samples.hidden',false);
  const scroll=useScrollMemory('sample.scroll.'+selectedId);
  const [transfer,setTransfer]=useState<Transfer|null>(null);
  const [editor,setEditor]=useState<RecordDraft|null>(null);
  const [addPosition,setAddPosition]=useState<LocationChoice|null>(null);
  const [stageEditor,setStageEditor]=useState<StageDraft|null>(null);
  const [copying,setCopying]=useState<StageCopyDraft|null>(null);
  const [exporting,setExporting]=useState(false);
  const [exportNotice,setExportNotice]=useState<string|null>(null);
  const [deleting,setDeleting]=useState<DeleteTarget|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<Notice<Placement|Mutation[]>|null>(null);
  const [busy,setBusy]=useState(false);
  const rename=editor?.kind==='project' && !editor.creating;
  const inlineStage=stageEditor && !stageEditor.creating;
  const editing=!!(rename || inlineStage || editor?.compositionOnly);
  const locked=busy || editing;
  const saving=useRef(false);
  const selected=data.samples.find(sample=>sample.id===selectedId);
  const stages=useMemo(()=>ordered(data.stages.filter(stage=>stage.sample_id===selectedId)),[data.stages,selectedId]);
  const tree=useMemo(()=>stageTree(stages),[stages]);
  const insertion=addPosition?resolveLocation(tree,addPosition):null;
  function lock(value:boolean) {saving.current=value;setBusy(value);onBusyChange?.(value);}
  function close() {if(saving.current) return;setEditor(null);setStageEditor(null);setCopying(null);setDeleting(null);setExporting(false);setTransfer(null);setError(null);}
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
  async function perform(changes:Mutation[],after?:(next:Snapshot)=>void,fail:(message:string)=>void=setError) {
    if(saving.current || changes.length===0) return false;
    lock(true);setError(null);
    try {
      const next=await mutateSnapshot(changes);
      setNotice({message:deleting?'已删除'+noun:copying?'已复制阶段':transfer?(transfer.mode==='move'?'已移动样品':'已复制样品'):'已保存'});
      onDataChange?.(next);
      if(!next.samples.some(sample=>sample.id===selectedId)) {
        setSelectedId(null);setHidden(false);
      }
      setExpanded(old=>old.filter(id=>next.projects.some(project=>project.id===id)));
      setOpenId(old=>next.stages.some(stage=>stage.id===old)?old:null);
      setTransfer(null);
      setEditor(null);setStageEditor(null);setCopying(null);setDeleting(null);
      after?.(next);
      return true;
    } catch(reason) {fail(reason instanceof Error?reason.message:String(reason));return false;}
    finally {lock(false);}
  }
  function placeSample(change:Placement, undoing=false) {
    const source=data.samples.filter(row=>row.project_id===change.from_project_id);
    const index=source.findIndex(row=>row.id===change.sample_id);
    if(index<0 || saving.current) return;
    const undo:Placement={
      operation:'place_sample',sample_id:change.sample_id,from_project_id:change.project_id,
      project_id:change.from_project_id,before_id:source[index+1]?.id ?? null
    };
    void perform([change],next=>{
      const dest=next.projects.find(row=>row.id===change.project_id);
      const position=next.samples.filter(row=>row.project_id===change.project_id)
        .findIndex(row=>row.id===change.sample_id)+1;
      if(change.from_project_id!==change.project_id) setQuery('');
      setExpanded(old=>old.includes(change.project_id)?old:[...old,change.project_id]);
      setNotice({
        message:undoing?'已恢复样品位置':`「${source[index].name}」已移至「${dest?.name}」第 ${position} 位`,
        undo:undoing?undefined:undo
      });
      requestAnimationFrame(()=>{
        const moved=Array.from(document.querySelectorAll<HTMLElement>('[data-sample-id]'))
          .find(node=>node.dataset.sampleId===change.sample_id);
        moved?.scrollIntoView?.({block:'nearest'});
        moved?.querySelector('button')?.focus({preventScroll:true});
        if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
          moved?.animate?.([{backgroundColor:'#c8def6'},{backgroundColor:'transparent'}],{duration:550});
      });
    },message=>setNotice({message:`样品位置未更改。${message}`,failed:true,undo:undoing?change:undefined}));
  }
  async function askDelete(target:Omit<DeleteTarget,'impact'>) {
    if(saving.current) return;
    setDeleting({...target,impact:null});setError(null);lock(true);
    try {const impact=await deleteImpact(target.entity,target.id);setDeleting({...target,impact});}
    catch(reason) {setError(reason instanceof Error?reason.message:String(reason));}
    finally {lock(false);}
  }
  function editStage(stage:Stage,creating=false,focus?:string) {
    if(!creating) setOpenId(stage.id);
    setError(null);setStageEditor({stage,creating,focus,parameters:ordered(data.stage_parameters.filter(parameter=>parameter.stage_id===stage.id))});
  }
  function addStage(parent:Stage|null) {
    if(!selected) return;
    setAddPosition(chooseLocation(tree,parent?.id ?? '',parent?'after':'root'));
    editStage({id:crypto.randomUUID(),sample_id:selected.id,parent_stage_id:parent?.id ?? null,branch_name:'',
      title:'',stage_date:null,description:'',sort_order:Math.max(-1,...stages.map(stage=>stage.sort_order))+1,created_at:'',updated_at:''},true);
  }
  function copyStage(source:Stage) {
    const id=crypto.randomUUID();setError(null);
    setCopying({source:{...source},id,parameters:ordered(data.stage_parameters.filter(parameter=>parameter.stage_id===source.id)).map(parameter=>({...parameter,id:crypto.randomUUID(),stage_id:id}))});
  }
  const noun=deleting?.entity==='project'?'项目':deleting?.entity==='sample'?'样品':'阶段';
  const collapsed=hidden && !!selected;
  const recordForm=editor && <RecordEditor key={editor.id} draft={editor} busy={busy} error={error} onClose={close} onSave={async(name,composition)=>{
      const record=editor.kind==='project'?{entity:'project' as const,name}:{entity:'sample' as const,project_id:editor.projectId!,name,composition};
      await perform([{operation:editor.creating?'create':'update',id:editor.id,record}],()=>{
        if(!editor.compositionOnly) setQuery('');
        if(!editor.creating) {
          const record=editor.kind==='sample'
            ?{entity:'sample' as const,project_id:editor.projectId!,name:editor.name,composition:editor.composition}
            :{entity:'project' as const,name:editor.name};
          setNotice({message:editor.kind==='project'?'项目已重命名':'样品已保存',undo:[{operation:'update',id:editor.id,record}]});
        }
        if(editor.compositionOnly) highlight('.composition');
        if(editor.kind==='sample') {if(editor.id!==selectedId)setOpenId(null);setSelectedId(editor.id);setExpanded(old=>old.includes(editor.projectId!)?old:[...old,editor.projectId!]);}
        else if(editor.creating) setExpanded(old=>[...old,editor.id]);
      });
    }}/>;
  const stageForm=stageEditor && <StageEditor key={stageEditor.stage.id} draft={stageEditor}
      positionFields={stageEditor.creating && stages.length>0 && addPosition?<StagePositionFields stages={stages} fixedAnchor={openId!==null && openId===stageEditor.stage.parent_stage_id} tree={tree} disabled={busy} value={addPosition} onChange={setAddPosition}/>:undefined}
      positionValid={!stageEditor.creating || !!insertion} busy={busy} error={error} onClose={close} onSave={async(stage,parameters)=>{
      if(stageEditor.creating && !insertion) return;
      const changes=stageEditor.creating && insertion?insertStageChanges(stage,parameters,insertion):stageChanges(stage,false,parameters,stageEditor.parameters);
      await perform(changes,()=>{
        setOpenId(stage.id);
        setNotice({message:stageEditor.creating?'已添加阶段':'阶段已保存',
          undo:stageEditor.creating?undefined:stageChanges(stageEditor.stage,false,stageEditor.parameters,parameters)});
        highlight('[data-stage-id]',stage.id);
      });
    }}/>;
  function undo(change:Placement|Mutation[]) {
    if(!Array.isArray(change)) {placeSample(change,true);return;}
    void perform(change,()=>{
      setNotice({message:'已撤销更改'});
      const first=change[0];
      if(first.operation==='place_stage') highlight('[data-stage-id]',first.id);
    },message=>setNotice({message:`撤销失败。${message}`,failed:true,undo:change}));
  }
  return <div className={collapsed?'samples-page sidebar-hidden':'samples-page'} aria-busy={busy}>
    {!collapsed && <SampleTree rename={rename && editor?{id:editor.id,form:recordForm}:undefined} onPlace={placeSample} data={data} query={query} setQuery={setQuery} busy={locked} selectedId={selectedId}
      expanded={expanded} setExpanded={setExpanded} onHide={()=>setHidden(!!selected)}
      editRecord={editRecord} askDelete={askDelete} setTransfer={draft=>{setError(null);setTransfer(draft);}}
      onSelect={id=>{
        if(selectedId!==id) {setOpenId(null);setNotice(null);}
        setSelectedId(id);setError(null);setExportNotice(null);
      }}/>}
    <section className="sample-detail" aria-label="样品详情" ref={scroll}>
      {error && (!selected || !stages.length) && !transfer && !editor && !stageEditor && !copying && !deleting && !exporting && <p role="alert" className="form-error page-error">{error}</p>}
      {exportNotice && <p role="status" className="export-notice">{exportNotice}</p>}
      {!selected?<div className="empty-state"><p>请选择一个样品</p><span>从左侧项目中选择，查看成分与实验阶段。</span></div>:<div className="detail-content" key={selected.id}>
        <div className="page-heading"><div className="sample-heading-name">
          {collapsed && <button type="button" className="icon-button" aria-label="展开侧栏" title="展开项目与样品" onClick={()=>setHidden(false)}><SidebarIcon/></button>}
          <h1>{selected.name}</h1></div><div className="sample-heading-actions"><button className="export-action" disabled={locked} onClick={()=>{setError(null);setExportNotice(null);setExporting(true);}}>导出 TXT</button><button disabled={locked} onClick={()=>editRecord({kind:'sample',id:selected.id,creating:false,name:selected.name,composition:selected.composition,projectId:selected.project_id})}>编辑样品</button></div></div>
        {editor?.compositionOnly?recordForm:<dl className="composition"><dt>成分</dt><dd>
          <button className="composition-value" title="编辑成分" aria-label={`编辑成分：${selected.composition || '未填写'}`}
            disabled={locked} onClick={()=>editRecord({kind:'sample',id:selected.id,creating:false,name:selected.name,
              composition:selected.composition,projectId:selected.project_id,compositionOnly:true})}>{selected.composition || '未填写'}</button>
        </dd></dl>}
        {stages.length?<StageMap stages={stages} parameters={data.stage_parameters} editor={inlineStage?stageForm:null} busy={locked} openId={openId}
          error={stageEditor || copying || transfer || deleting || editor || exporting?null:error}
          onOpen={id=>{setOpenId(id);setError(null);}} onAdd={addStage} onCopy={copyStage} onEdit={(stage,focus)=>editStage(stage,false,focus)}
          onMove={(id,position)=>perform([{operation:'place_stage',sample_id:selected.id,id,position}],()=>{
            const stage=stages.find(row=>row.id===id)!;
            setNotice({message:`已移动「${stage.title}」`,undo:undoStageMove(tree,stage)});
            highlight('[data-stage-id]',id);
          })}
          onDelete={stage=>void askDelete({entity:'stage',id:stage.id,name:stage.title})}/>
          :<><div className="stage-toolbar"><h2 className="stages-title">实验阶段 <span className="count">· 0</span></h2>
            <button className="primary" disabled={locked} onClick={()=>addStage(null)}>+ 添加阶段</button></div><p className="muted">暂无实验阶段</p></>}

      </div>}
    </section>
    {notice && !editor && !stageEditor && !exporting && !copying && !transfer && !deleting && <ActionNotice notice={notice} busy={busy} onDismiss={()=>setNotice(null)}
      onUndo={undo}/>}
    {transfer && <SampleTransferDialog sample={transfer.sample} mode={transfer.mode} projects={data.projects} busy={busy} error={error} onClose={close}
      onSubmit={async projectId=>{await perform([transfer.mode==='move'
        ?{operation:'move_sample',sample_id:transfer.sample.id,project_id:projectId}
        :{operation:'copy_sample',id:transfer.id,sample_id:transfer.sample.id,project_id:projectId}],()=>{
        if(transfer.mode==='move') {
          const rows=data.samples.filter(row=>row.project_id===transfer.sample.project_id);
          const index=rows.findIndex(row=>row.id===transfer.sample.id);
          setNotice({message:'已移动样品',undo:{operation:'place_sample',sample_id:transfer.sample.id,from_project_id:projectId,
            project_id:transfer.sample.project_id,before_id:rows[index+1]?.id ?? null}});
        }
        highlight('[data-sample-id]',transfer.id);
        setQuery("");setSelectedId(transfer.id);setOpenId(null);setExportNotice(null);
        setExpanded(old=>old.includes(projectId)?old:[...old,projectId]);
      });}}/>}
    {exporting && selected && <SampleExportDialog key={selected.id} sample={selected} stages={stages} busy={busy} error={error} onClose={close} onExport={exportText}/>}
    {!editing && recordForm}
    {stageEditor?.creating && stageForm}
    {copying && <StageCopyDialog key={copying.id} draft={copying} data={data} busy={busy} error={error} onClose={close} onCopy={async (targetId,position)=>{
      await perform(copyStageChanges(copying,targetId,data.stages,position),next=>{
        const target=next.samples.find(sample=>sample.id===targetId);
        if(target) {setQuery("");setSelectedId(target.id);setExpanded(old=>old.includes(target.project_id)?old:[...old,target.project_id]);setOpenId(copying.id);setExportNotice(null);}
      });
    }}/>}
    {deleting && <Dialog title={`删除${noun}`} busy={busy} onClose={close}>
      <p>确定删除「{deleting.name}」？</p>
      {deleting.entity==='stage' && <p>后续阶段及其参数将保留，并接到原阶段的上一步。</p>}
      {deleting.impact?<p className="delete-impact">此操作将删除该{noun}，以及关联的 {deleting.impact.samples} 个样品、{deleting.impact.stages} 个阶段、{deleting.impact.stage_parameters} 个参数，无法撤销。</p>:<p className="delete-impact">{busy?'正在查询关联记录…':'未能查询关联记录，请重试。'}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions"><button disabled={busy} onClick={close}>取消</button>{!deleting.impact?<button disabled={busy} onClick={()=>void askDelete(deleting)}>重新查询</button>:<button className="danger-text" disabled={busy} onClick={()=>void perform([{operation:'delete',entity:deleting.entity,id:deleting.id,confirmed:true}])}>{busy?'删除中…':'确认删除'}</button>}</div>
    </Dialog>}
  </div>;
}
