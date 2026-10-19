import { useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { Chevron } from '../components/Icons';
import type { Task, TaskStatus } from '../types';
import { taskAction } from '../services/tasks';
import type { TaskOperation } from '../services/tasks';
import TaskRow, { taskGroups } from '../features/tasks/TaskRow';
import TaskEditor from '../features/tasks/TaskEditor';
import TaskDialog from '../features/tasks/TaskDialog';

type Editor = { id: string; creating: boolean; title: string; description: string };
export default function StatusPage({ tasks, onTasksChange, onBusyChange }: { tasks: Task[]; onTasksChange: (tasks: Task[]) => void; onBusyChange?: (busy: boolean) => void }) {
  const [collapsed,setCollapsed]=useState<string[]>(()=>taskGroups.filter(group=>!tasks.some(task=>task.status===group.status)).map(group=>group.status));
  const [editor,setEditor]=useState<Editor | null>(null);
  const [deleting,setDeleting]=useState<Task | null>(null);
  const [busy,setBusy]=useState(false);
  const saving=useRef(false);
  const [error,setError]=useState<string | null>(null);
  const dragging=useRef<string | null>(null);
  const [dropTarget,setDropTarget]=useState<{status: TaskStatus; beforeId: string | null} | null>(null);

  async function perform(operation: TaskOperation): Promise<boolean> {
    if (saving.current) return false;
    saving.current=true;setBusy(true);onBusyChange?.(true);setError(null);
    try {
      const updated=await taskAction(operation);
      onTasksChange(updated);
      if (operation.action==='move') setCollapsed(old=>old.filter(status=>status!==operation.status));
      if (operation.action==='create') setCollapsed(old=>old.filter(status=>status!=='todo'));
      return true;
    } catch (reason) {setError(reason instanceof Error?reason.message:String(reason));return false;}
    finally {saving.current=false;setBusy(false);onBusyChange?.(false);}
  }
  function create() {setError(null);setEditor({id:crypto.randomUUID(),creating:true,title:'',description:''});}
  function move(id: string,status: TaskStatus,beforeId: string | null) {void perform({action:'move',id,status,before_id:beforeId});}
  function dragOver(event: DragEvent,status: TaskStatus,beforeId: string | null) {
    if (!dragging.current || busy) return;
    event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='move';setDropTarget({status,beforeId});
  }
  function drop(event: DragEvent,status: TaskStatus,beforeId: string | null) {
    if (!dragging.current || busy) return;
    event.preventDefault();event.stopPropagation();
    const id=dragging.current;
    dragging.current=null;setDropTarget(null);move(id,status,beforeId);
  }
  function before(event: DragEvent,siblings: Task[],index: number) {
    const rect=event.currentTarget.getBoundingClientRect();
    return event.clientY<rect.top+rect.height/2?siblings[index].id:siblings[index+1]?.id || null;
  }
  return <div className="status-page" aria-busy={busy}>
    <div className="page-heading"><h1>任务</h1><button className="primary" disabled={busy} onClick={create}>+ 新建任务</button></div>
    {error && !editor && !deleting && <p role="alert" className="form-error page-error">{error}</p>}
    {taskGroups.map(group=>{
      const open=!collapsed.includes(group.status);
      const siblings=tasks.filter(task=>task.status===group.status).sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
      return <section key={group.status} role="region" aria-label={group.name} className={`task-group${dropTarget?.status===group.status?' drop-group':''}`} onDragOver={event=>dragOver(event,group.status,null)} onDrop={event=>drop(event,group.status,null)}>
        <h2><button className="group-toggle" aria-label={`${group.name} ${siblings.length}`} aria-expanded={open} aria-controls={`group-${group.status}`} onClick={()=>setCollapsed(old=>open?[...old,group.status]:old.filter(status=>status!==group.status))}>
          <Chevron open={open}/><span>{group.name}</span><span className="count">{siblings.length}</span>
        </button></h2>
        {open && <ul className="task-list" id={`group-${group.status}`}>
          {!siblings.length && <li className="task-empty">暂无任务</li>}
          {siblings.map((task,index)=><TaskRow key={task.id} task={task} index={index} siblings={siblings} busy={busy}
            onEdit={()=>{setError(null);setEditor({id:task.id,creating:false,title:task.title,description:task.description});}}
            onDelete={()=>{setError(null);setDeleting(task);}}
            onMove={(status,beforeId)=>move(task.id,status,beforeId)}
            onDragStart={event=>{if(busy){event.preventDefault();return;}dragging.current=task.id;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-researchos-task',task.id);}}
            onDragEnd={()=>{dragging.current=null;setDropTarget(null);}}
            onDragOver={event=>dragOver(event,group.status,before(event,siblings,index))}
            onDrop={event=>drop(event,group.status,before(event,siblings,index))}
            dropBefore={dropTarget?.status===group.status && dropTarget.beforeId===task.id}
          />)}
        </ul>}
        {dropTarget?.status===group.status && !dropTarget.beforeId && <div className="drop-end" aria-hidden="true"/>}
      </section>;
    })}
    {editor && <TaskEditor key={editor.id} initialTitle={editor.title} initialDescription={editor.description} creating={editor.creating} busy={busy} error={error} onClose={()=>{setEditor(null);setError(null);}} onSave={async(title,description)=>{
      if (await perform({action:editor.creating?'create':'edit',id:editor.id,title,description})) setEditor(null);
    }}/>}
    {deleting && <TaskDialog title="删除任务" busy={busy} onClose={()=>{setDeleting(null);setError(null);}}>
      <p>确定删除「{deleting.title}」？此操作无法撤销。</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions"><button disabled={busy} onClick={()=>{setDeleting(null);setError(null);}}>取消</button><button className="danger-text" disabled={busy} onClick={async()=>{if(await perform({action:'delete',id:deleting.id,confirmed:true})) setDeleting(null);}}>{busy?'删除中…':'确认删除'}</button></div>
    </TaskDialog>}
  </div>;
}
