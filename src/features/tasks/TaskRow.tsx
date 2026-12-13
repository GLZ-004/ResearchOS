import { useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import type { Task, TaskStatus } from '../../types';
import { Chevron, EditIcon, MoreIcon, StatusIcon } from '../../components/Icons';
import Menu from '../../components/Menu';

export const taskGroups: { status: TaskStatus; name: string }[] = [
  { status:'todo',name:'待办' },{ status:'doing',name:'正在进行' },{ status:'done',name:'已完成' },
];
export default function TaskRow({ editor, task, busy, index, siblings, onEdit, onDelete, onMove, onDragStart, onDragEnd, onDrop, onDragOver, dropBefore }: {
  editor?:ReactNode; task: Task; busy: boolean; index: number; siblings: Task[];
  onEdit: () => void; onDelete: () => void;
  onMove: (status: TaskStatus,beforeId: string | null) => void;
  onDragStart: (event: DragEvent) => void; onDragEnd: () => void;
  onDrop: (event: DragEvent) => void; onDragOver: (event: DragEvent) => void; dropBefore: boolean;
}) {
  const longNote=task.description.length>80 || task.description.split('\n').length>2;
  const [expanded,setExpanded]=useState(Boolean(task.description) && !longNote);
  const statusName=taskGroups.find(group=>group.status===task.status)!.name;
  const statusItems=taskGroups.map(group => ({ label:group.name, disabled:task.status===group.status, action:()=>onMove(group.status,null) }));
  if(editor) return <li className="task-edit-row" data-task-id={task.id}>{editor}</li>;
  return <li data-task-id={task.id} className={`task-row ${task.status}${dropBefore?' drop-before':''}`} onDrop={onDrop} onDragOver={onDragOver} onDoubleClick={event=>{
    if (busy) return;
    const target=event.target as Element;
    if (target.closest('button,[role="menu"]') && !target.closest('.task-title')) return;
    onEdit();
  }}>
    <button className="drag-handle icon-button" draggable={!busy} disabled={busy} aria-label={`拖动任务：${task.title}`} title="拖动排序，或通过更多菜单上移 / 下移" onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true" fill="currentColor"><circle cx="4" cy="5" r="1"/><circle cx="10" cy="5" r="1"/><circle cx="4" cy="9" r="1"/><circle cx="10" cy="9" r="1"/><circle cx="4" cy="13" r="1"/><circle cx="10" cy="13" r="1"/></svg>
    </button>
    <Menu label={`更改状态：${task.title}（${statusName}）`} items={statusItems} disabled={busy}><StatusIcon status={task.status}/></Menu>
    <div className="task-content">
      <button className="task-title" aria-expanded={expanded}
        title={expanded?'收起备注':'展开备注'} aria-keyshortcuts="F2"
        onKeyDown={event=>{if(!busy && event.key==='F2') onEdit();}}
        onClick={()=>setExpanded(!expanded)}>
        {task.title}<Chevron open={expanded}/>
      </button>
      {task.description && (longNote || expanded) && <p className={expanded?'task-note':'task-note clamp'}>{task.description}</p>}
      {!task.description && expanded && <button className="text-button empty-note" disabled={busy} onClick={onEdit}>添加备注</button>}
    </div>
    <button className="icon-button row-edit" title="编辑任务 (F2)" aria-label={`编辑任务：${task.title}`} disabled={busy} onClick={onEdit}><EditIcon/></button>
    <Menu className="more-menu" label={`更多操作：${task.title}`} disabled={busy} items={[
      {label:'编辑',action:onEdit},
      {label:'上移',disabled:index===0,action:()=>onMove(task.status,siblings[index-1].id)},
      {label:'下移',disabled:index===siblings.length-1,action:()=>onMove(task.status,siblings[index+2]?.id || null)},
      ...taskGroups.filter(group=>group.status!==task.status).map(group=>({label:`移动到${group.name}`,action:()=>onMove(group.status,null)})),
      {label:'删除任务',danger:true,action:onDelete},
    ]}>
      <MoreIcon />
    </Menu>
  </li>;
}
