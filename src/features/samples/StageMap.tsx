import { useDragFeedback } from '../../components/feedback';
import { MoreIcon } from '../../components/Icons';
import { useScrollMemory, useViewState } from '../../components/ViewMemory';
import StageDetails from './StageDetails';
import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { chooseLocation, resolveLocation, stageRoutes, stageTree } from '../../services/samples';
import type { LocationChoice, LocationMode } from '../../services/samples';
import type { Stage, StageParameter, StagePosition } from '../../types';
import Dialog from '../../components/Dialog';
import Menu from '../../components/Menu';
import StagePositionFields from './StagePositionFields';

interface Props {
  editor?:React.ReactNode;
  stages:Stage[]; parameters:StageParameter[]; busy:boolean; error:string|null; openId:string|null;
  onOpen:(id:string|null)=>void; onAdd:(stage:Stage)=>void; onEdit:(stage:Stage,focus?:string)=>void;
  onCopy:(stage:Stage)=>void; onDelete:(stage:Stage)=>void;
  onMove:(id:string,position:StagePosition)=>Promise<boolean>;
}
const dropLabels={before:'插入前面',after:'插入后面',branch:'另开分支',above:'并列在上方',below:'并列在下方',root:'作为独立起点'};
function dropMode(event:DragEvent<HTMLElement>):LocationMode {
  const rect=event.currentTarget.getBoundingClientRect();
  if(event.clientX<rect.left+rect.width*.32) return 'before';
  if(event.clientX>=rect.right-rect.width*.32) return 'after';
  if(event.clientY<rect.top+rect.height*.25) return 'above';
  if(event.clientY>rect.bottom-rect.height*.25) return 'below';
  return 'branch';
}

export default function StageMap({editor,stages,parameters,busy,error,openId,onOpen,onAdd,onEdit,onCopy,onDelete,onMove}:Props) {
  const tree=stageTree(stages);
  const [layout,setLayout]=useViewState<'map'|'list'>('samples.layout','map');
  const list=layout==='list';
  const viewport=useScrollMemory('stages.scroll.'+stages[0].sample_id+'.'+layout);
  const active=stages.find(stage=>stage.id===openId);
  const {indexes,labels}=stageRoutes(stages,tree);
  const route=new Set<string>();
  for(let id=openId;id && !route.has(id);id=tree.parents.get(id) ?? null) route.add(id);
  const feedback=useDragFeedback();
  const dragging=useRef<string|null>(null);
  const [dragId,setDragId]=useState<string|null>(null);
  const [drop,setDrop]=useState<{id:string;mode:LocationMode}|null>(null);
  const [move,setMove]=useState<{id:string;choice:LocationChoice}|null>(null);
  const destinationTree=move?stageTree(stages,move.id):null;
  const destination=move && destinationTree?resolveLocation(destinationTree,move.choice):null;
  const activeIndex=active?indexes.get(active.id):null;
  useEffect(()=>{
    const panel=viewport.current;
    const node=panel?.querySelector<HTMLElement>('.is-open');
    if(!panel || !node) return;
    function reveal() {
      if(!panel || !node) return;
      const bounds=panel.getBoundingClientRect(),rect=node.getBoundingClientRect();
      if(rect.left<bounds.left || rect.right>bounds.right) panel.scrollLeft+=rect.left-bounds.left+(rect.width-panel.clientWidth)/2;
      if(rect.top<bounds.top || rect.bottom>bounds.bottom) panel.scrollTop+=rect.top-bounds.top+(rect.height-panel.clientHeight)/2;
    }
    reveal();
    if(typeof ResizeObserver==='undefined') return;
    const observer=new ResizeObserver(reveal);
    observer.observe(panel);
    return ()=>observer.disconnect();
  },[openId,layout,activeIndex,viewport]);
  function endDrag() {feedback.finish();dragging.current=null;setDragId(null);setDrop(null);}
  function startDrag(event:DragEvent<HTMLElement>,id:string) {
    if(busy || stages.length<2) {event.preventDefault();return;}
    feedback.start(event,stages.find(stage=>stage.id===id)!.title,'.stage-map');
    dragging.current=id;setDragId(id);
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('application/x-researchos-stage',id);
  }
  function handleDrag(event:DragEvent<HTMLElement>,anchor:string,mode:LocationMode,commit:boolean) {
    const id=dragging.current;
    if(busy || !id) return;
    if(id===anchor) {event.dataTransfer.dropEffect='none';setDrop(null);return;}
    event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';
    if(!commit) {
      if(drop?.id!==anchor || drop.mode!==mode) setDrop({id:anchor,mode});
      return;
    }
    const remaining=stageTree(stages,id);
    const choice=chooseLocation(remaining,anchor,mode);
    const position=resolveLocation(remaining,choice);
    endDrag();
    if(position?.kind==='edge' && tree.parents.get(id)===position.parent_id) {
      const children=tree.children.get(id) ?? [];
      if(children.length===1 && children[0].id===position.child_id) return;
    }
    if(position) void onMove(id,position);
    else setMove({id,choice});
  }
  function moveStage(id:string) {setMove({id,choice:chooseLocation(tree,'','root')});}
  function draw(stage:Stage) {
    const open=openId===stage.id;
    const children=tree.children.get(stage.id) ?? [];
    const number=indexes.get(stage.id);
    const parent=tree.parents.get(stage.id);
    const label=list?labels.get(stage.id):stage.branch_name;
    return <li key={stage.id} className={route.has(stage.id)?'map-route on-route':'map-route'}>
      <div data-stage-id={stage.id} className={`map-node stage-record${open?' is-open':''}${dragId===stage.id?' stage-dragging':''}${drop?.id===stage.id?' stage-drop-'+drop.mode:''}`}
        onDragOver={e=>handleDrag(e,stage.id,dropMode(e),false)} onDrop={e=>handleDrag(e,stage.id,dropMode(e),true)}
        onDragLeave={e=>{if(!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDrop(old=>old?.id===stage.id?null:old);}}>
        <button type="button" className="stage-select" aria-pressed={open} disabled={busy}
          aria-label={`查看阶段：${stage.title}（${number}）`}
          draggable={!busy && stages.length>1} onDragStart={e=>startDrag(e,stage.id)} onDragEnd={endDrag}
          onClick={()=>onOpen(open?null:stage.id)}>
          <span className="stage-index">{String(number).padStart(2,'0')}</span>
          {label && <span className="route-label" title={label}>{label}</span>}
          <span className="stage-title" title={stage.title}>{stage.title}</span>
          <span className="stage-date">{stage.stage_date || '未填日期'}</span>
          {list && <span className="stage-parent">{parent?`上一步 · ${indexes.get(parent)}`:'起点'}</span>}
        </button>
        <button type="button" className="stage-drag-handle icon-button" aria-label={`拖动阶段：${stage.title}（${number}）`}
          title="拖动此阶段到目标卡片" draggable={!busy && stages.length>1} disabled={busy || stages.length<2}
          onDragStart={event=>startDrag(event,stage.id)}
          onDragEnd={endDrag}>⠿</button>
        <Menu label={`阶段操作：${stage.title}（${number}）`} disabled={busy} className="stage-menu" items={[
          {label:'添加阶段',action:()=>onAdd(stage)},
          {label:'修改阶段',action:()=>onEdit(stage)},
          {label:'复制阶段',action:()=>onCopy(stage)},
          {label:'移动阶段',disabled:stages.length<2,action:()=>moveStage(stage.id)},
          {label:'删除阶段',danger:true,action:()=>onDelete(stage)},
        ]}><MoreIcon/></Menu>
        {drop?.id===stage.id && <span className="stage-drop-label">{dropLabels[drop.mode]}</span>}
      </div>
      {!list && children.length>0 && <ul className="map-children">{children.map(draw)}</ul>}
    </li>;
  }
  return <>
    <div className="stage-toolbar">
      <h2 className="stages-title">实验阶段 <span className="count">· {stages.length}</span></h2>
      <div className="view-switch" role="group" aria-label="阶段视图">
        <button type="button" aria-pressed={!list} onClick={()=>setLayout('map')}>导图</button>
        <button type="button" aria-pressed={list} onClick={()=>setLayout('list')}>列表</button>
      </div>
      <button type="button" className="primary" disabled={busy}
        title={active?`在「${active.title}」后添加阶段`:'添加阶段'} onClick={()=>onAdd(active ?? stages[stages.length-1])}>+ 添加阶段</button>
    </div>
    {error && !move && <p className="form-error" role="alert">{error}</p>}
    <div className={list?'stage-map linear':'stage-map'} ref={viewport} role="region" aria-label={list?'实验阶段列表':'实验阶段导图'} tabIndex={0}>
      {dragId && <div className="map-root-drop" data-target={drop?.mode==='root'}
        onDragLeave={()=>setDrop(null)} onDragOver={e=>handleDrag(e,'','root',false)} onDrop={e=>handleDrag(e,'','root',true)}>拖到此处作为独立起点</div>}
      <ul className="map-roots">{(list?stages:tree.roots).map(draw)}</ul>
    </div>
    {editor ?? (active?<StageDetails key={active.id} stage={active} branch={labels.get(active.id) ?? ''} number={indexes.get(active.id)!}
      parameters={parameters} busy={busy} onEdit={onEdit} onCopy={onCopy} onDelete={onDelete} onMove={()=>moveStage(active.id)} canMove={stages.length>1}/>
      :<p className="stage-tip">选择阶段查看描述和参数。拖动阶段可调整位置，原有后续阶段会留在原路线。</p>)}
    {move && destinationTree && <Dialog title="移动阶段" busy={busy} onClose={()=>setMove(null)}>
      <p className="copy-source">移动「{stages.find(s=>s.id===move.id)?.title}」，其原有后续阶段留在原路线。</p>
      <StagePositionFields stages={stages} tree={destinationTree} value={move.choice} disabled={busy} onChange={choice=>setMove({...move,choice})}/>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button disabled={busy} onClick={()=>setMove(null)}>取消</button>
        <button className="primary" disabled={busy || !destination} onClick={async()=>{if(destination && await onMove(move.id,destination)) setMove(null);}}>确认移动</button></div>
    </Dialog>}
  </>;
}
