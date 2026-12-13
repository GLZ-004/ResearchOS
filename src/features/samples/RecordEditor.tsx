import { useState } from 'react';
import Dialog from '../../components/Dialog';

export interface RecordDraft {
  compositionOnly?:boolean; kind:'project' | 'sample'; id:string; creating:boolean; name:string; composition:string; projectId?:string;
}
export default function RecordEditor({draft,busy,error,onClose,onSave}: {
  draft:RecordDraft; busy:boolean; error:string|null; onClose:()=>void;
  onSave:(name:string,composition:string)=>Promise<void>;
}) {
  const [name,setName]=useState(draft.name);
  const [composition,setComposition]=useState(draft.composition);
  const [validation,setValidation]=useState<string|null>(null);
  const noun=draft.kind==='project'?'项目':'样品';
  const rename=draft.kind==='project' && !draft.creating;
  return <Dialog inline={rename || draft.compositionOnly} title={`${draft.creating?'新建':draft.kind==='project'?'重命名':'编辑'}${noun}`} busy={busy} onClose={onClose}>
    <form onSubmit={event=>{
      event.preventDefault(); if(busy) return;
      if(!name.trim()) {setValidation('名称不能为空');return;}
      setValidation(null); void onSave(name.trim(),composition);
    }}>
      {!draft.compositionOnly && <label>{noun}名称<input autoFocus value={name} disabled={busy} onChange={event=>{setName(event.target.value);setValidation(null);}} /></label>}
      {draft.kind==='sample' && <label>成分<textarea autoFocus={draft.compositionOnly} rows={3} value={composition} disabled={busy} onChange={event=>setComposition(event.target.value)}/></label>}
      {(validation || error) && <p role="alert" className="form-error">{validation || error}</p>}
      <div className="dialog-actions"><button type="button" disabled={busy} onClick={onClose}>取消</button><button className="primary" type="submit" disabled={busy}>{busy?'保存中…':draft.creating?`创建${noun}`:'保存修改'}</button></div>
    </form>
  </Dialog>;
}
