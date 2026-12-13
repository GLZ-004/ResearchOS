import { useState } from 'react';
import type { Project, Sample } from '../../types';
import Dialog from '../../components/Dialog';

interface Props {
  sample:Sample; projects:Project[]; mode:'move'|'copy'; busy:boolean; error:string|null;
  onClose:()=>void; onSubmit:(projectId:string)=>Promise<void>;
}
export default function SampleTransferDialog({sample,projects,mode,busy,error,onClose,onSubmit}:Props) {
  const targets=projects.filter(p=>mode==='copy' || p.id!==sample.project_id);
  const [target,setTarget]=useState(targets.find(p=>p.id!==sample.project_id)?.id ?? targets[0]?.id ?? '');
  const verb=mode==='move'?'移动':'复制';
  return <Dialog title={verb+'样品'} busy={busy} onClose={onClose}>
    <form onSubmit={event=>{event.preventDefault();if(target && !busy) void onSubmit(target);}}>
      <p className="copy-source">{verb}「{sample.name}」及其全部实验阶段、分支和参数。</p>
      <label>目标项目<select autoFocus value={target} disabled={busy} onChange={event=>setTarget(event.target.value)}>
        {targets.map(project=>{
          const namesakes=projects.filter(p=>p.name===project.name);
          const suffix=namesakes.length>1?`（同名第 ${namesakes.findIndex(p=>p.id===project.id)+1} 个）`:'';
          return <option value={project.id} key={project.id}>{project.name}{suffix}{project.id===sample.project_id?'（当前项目）':''}</option>;
        })}
      </select></label>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions"><button type="button" disabled={busy} onClick={onClose}>取消</button>
        <button className="primary" disabled={busy || !target}>{busy?verb+'中…':'确认'+verb}</button></div>
    </form>
  </Dialog>;
}
