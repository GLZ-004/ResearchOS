import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Stage, StageParameter } from '../../types';
import Dialog from '../../components/Dialog';

export interface StageDraft { stage:Stage; creating:boolean; focus?:string; parameters:StageParameter[] }
export default function StageEditor({draft,busy,error,onClose,onSave,positionFields,positionValid=true}: {
  draft:StageDraft; busy:boolean; error:string|null; onClose:()=>void;
  onSave:(stage:Stage,parameters:StageParameter[])=>Promise<void>;
  positionFields?:ReactNode;
  positionValid?:boolean;
}) {
  const [stage,setStage]=useState({...draft.stage});
  const [parameters,setParameters]=useState(draft.parameters.map(parameter=>({...parameter})));
  const [validation,setValidation]=useState<string|null>(null);
  function updateParameter(id:string,field:'name'|'value'|'unit',value:string) {
    setParameters(old=>old.map(parameter=>parameter.id===id?{...parameter,[field]:value}:parameter)); setValidation(null);
  }
  function move(index:number,offset:number) {
    setParameters(old=>{const next=[...old];[next[index],next[index+offset]]=[next[index+offset],next[index]];return next;});
  }
  const removed=draft.parameters.filter(old=>!parameters.some(parameter=>parameter.id===old.id)).length;
  const form=<form className="stage-editor" onSubmit={event=>{
      event.preventDefault(); if(busy || !positionValid) return;
      if(!stage.title.trim()) {setValidation('阶段名称不能为空');event.currentTarget.querySelector<HTMLInputElement>('[name=title]')?.focus();return;}
      if(parameters.some(parameter=>!parameter.name.trim())) {setValidation('参数名称不能为空，请填写名称或移除该行');
        event.currentTarget.querySelectorAll<HTMLInputElement>('[name=parameterName]')[parameters.findIndex(p=>!p.name.trim())]?.focus();
        return;}
      setValidation(null); void onSave({...stage,title:stage.title.trim(),branch_name:stage.branch_name?.trim()},parameters);
    }}>
      <div className="stage-form-body">
      {positionFields}
      <div className="stage-form-grid">
      <label>阶段名称<input name="title" autoFocus={!draft.focus} value={stage.title} disabled={busy} onChange={event=>{setStage(old=>({...old,title:event.target.value}));setValidation(null);}}/></label>
      {(positionFields || stage.parent_stage_id || stage.branch_name) && <label>分支名称（可选）<input value={stage.branch_name ?? ''} disabled={busy} onChange={event=>setStage(old=>({...old,branch_name:event.target.value}))}/></label>}
      <label>日期（可选）<input type="date" min="0001-01-01" max="9999-12-31" value={stage.stage_date || ''} disabled={busy} onChange={event=>setStage(old=>({...old,stage_date:event.target.value || null}))}/></label>
      </div>
      <label>描述<textarea autoFocus={draft.focus==='description'} rows={2} value={stage.description} disabled={busy} onChange={event=>setStage(old=>({...old,description:event.target.value}))}/></label>
      <fieldset className="parameter-editor" disabled={busy}>
        <legend>自定义参数 <span className="count">{parameters.length}</span></legend>
        {parameters.length>0 && <div className="parameter-columns" aria-hidden="true"><span>名称</span><span>值</span><span>单位</span></div>}
        {parameters.map((parameter,index)=><div className="parameter-draft" key={parameter.id}>
            <input name="parameterName" aria-label={`参数名称 ${index+1}`} value={parameter.name} onChange={event=>updateParameter(parameter.id,'name',event.target.value)}/>
            <input aria-label={`参数值 ${index+1}`} autoFocus={draft.focus==='value:'+parameter.id} value={parameter.value} onChange={event=>updateParameter(parameter.id,'value',event.target.value)}/>
            <input aria-label={`单位 ${index+1}`} value={parameter.unit} onChange={event=>updateParameter(parameter.id,'unit',event.target.value)}/>
          <div className="parameter-actions">

            <button type="button" aria-label={`上移参数 ${index+1}`} disabled={busy || index===0} onClick={()=>move(index,-1)} title="上移">↑</button>
            <button type="button" aria-label={`下移参数 ${index+1}`} disabled={busy || index===parameters.length-1} onClick={()=>move(index,1)} title="下移">↓</button>
            <button type="button" className="danger-text" aria-label={`移除参数 ${index+1}`} onClick={()=>setParameters(old=>old.filter(item=>item.id!==parameter.id))}>移除</button>
          </div>
        </div>)}
        <button type="button" className="text-button" onClick={event=>{
          const form=event.currentTarget.form;
          const id=crypto.randomUUID();
          setParameters(old=>[...old,{id,stage_id:stage.id,name:'',value:'',unit:'',sort_order:old.length}]);
          requestAnimationFrame(()=>form?.querySelectorAll<HTMLInputElement>('[name=parameterName]')[parameters.length]?.focus());
        }}>+ 添加参数</button>
      </fieldset>
      {removed>0 && <p className="draft-hint">保存后将移除 {removed} 个参数；取消可保留原记录。</p>}
      </div>
      <div className="stage-form-footer">
      {(validation || error) && <p role="alert" className="form-error">{validation || error}</p>}
      <div className="dialog-actions"><button type="button" disabled={busy} onClick={onClose}>取消</button><button className="primary" type="submit" disabled={busy || !positionValid}>{busy?'保存中…':draft.creating?'创建阶段':'保存修改'}</button></div>
      </div>
    </form>;
  return <Dialog inline={!draft.creating} className="stage-dialog" title={draft.creating?'添加阶段':'修改阶段'} busy={busy} onClose={onClose}>{form}</Dialog>;
}
