import { useState } from 'react';
import type { DragEvent } from 'react';
import type { Task, TaskStatus } from '../../types';
import { StatusIcon } from '../../components/Icons';
import TaskMenu from './TaskMenu';

export const taskGroups: { status: TaskStatus; name: string }[] = [
  { status:'todo',name:'待办' },{ status:'doing',name:'正在进行' },{ status:'done',name:'已完成' },
];
export default function TaskRow({ task, busy, index, siblings, onEdit, onDelete, onMove, onDragStart, onDragEnd, onDrop, onDragOver, dropBefore }: {
  task: Task; busy: boolean; index: number; siblings: Task[];
  onEdit: () => void; onDelete: () => void;
  onMove: (status: TaskStatus,beforeId: string | null) => void;
  onDragStart: (event: DragEvent) => void; onDragEnd: () => void;
  onDrop: (event: DragEvent) => void; onDragOver: (event: DragEvent) => void; dropBefore: boolean;
}) {
  const [expanded,setExpanded]=useState(true);
  const statusName=taskGroups.find(group=>group.status===task.status)!.name;
  const statusItems=taskGroups.map(group => ({ label:group.name, disabled:task.status===group.status, action:()=>onMove(group.status,null) }));
  return <li data-task-id={task.id} className={`task-row ${task.status}${dropBefore?' drop-before':''}`} onDrop={onDrop} onDragOver={onDragOver} onDoubleClick={event=>{
    if (busy) return;
    const target=event.target as Element;
    if (target.closest('button,[role="menu"]') && !target.closest('.task-title')) return;
    onEdit();
  }}>
    <button className="drag-handle icon-button" draggable={!busy} disabled={busy} aria-label={`拖动任务：${task.title}`} title="拖动排序，或通过更多菜单上移 / 下移" onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true" fill="currentColor"><circle cx="4" cy="5" r="1"/><circle cx="10" cy="5" r="1"/><circle cx="4" cy="9" r="1"/><circle cx="10" cy="9" r="1"/><circle cx="4" cy="13" r="1"/><circle cx="10" cy="13" r="1"/></svg>
    </button>
    <TaskMenu label={`更改状态：${task.title}（${statusName}）`} items={statusItems} disabled={busy}><StatusIcon status={task.status}/></TaskMenu>
    <div className="task-content">
      <button className="task-title" aria-expanded={task.description?expanded:undefined} disabled={busy} onClick={()=>setExpanded(!expanded)}>{task.title}</button>
      {expanded && task.description && <p className="task-note">{task.description}</p>}
    </div>
    <TaskMenu className="more-menu" label={`更多操作：${task.title}`} disabled={busy} items={[
      {label:'编辑',action:onEdit},
      {label:'上移',disabled:index===0,action:()=>onMove(task.status,siblings[index-1].id)},
      {label:'下移',disabled:index===siblings.length-1,action:()=>onMove(task.status,siblings[index+2]?.id || null)},
      ...taskGroups.filter(group=>group.status!==task.status).map(group=>({label:`移动到${group.name}`,action:()=>onMove(group.status,null)})),
      {label:'删除任务',danger:true,action:onDelete},
    ]}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true"><circle cx="4" cy="9" r="1.3"/><circle cx="9" cy="9" r="1.3"/><circle cx="14" cy="9" r="1.3"/></svg>
    </TaskMenu>
  </li>;
}
