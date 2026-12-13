import { stageRoutes, stageTree } from '../../services/samples';
import { useState } from 'react';
import type { Sample, Stage } from '../../types';
import Dialog from '../../components/Dialog';

export default function SampleExportDialog({sample,stages,busy,error,onClose,onExport}: {
  sample:Sample;stages:Stage[];busy:boolean;error:string|null;onClose:()=>void;onExport:(stageIds:string[])=>Promise<void>;
}) {
  const tree=stageTree(stages);
  const {indexes,labels}=stageRoutes(stages,tree);
  const [selected,setSelected]=useState(()=>stages.map(stage=>stage.id));
  return <Dialog title="导出样品 TXT" busy={busy} onClose={onClose}>
    <p className="copy-source">{sample.name}</p>
    {stages.length?<>
      <div className="export-selection-tools"><span>已选 {selected.length} / {stages.length} 个阶段</span><button disabled={busy} onClick={()=>setSelected(stages.map(stage=>stage.id))}>全选</button><button disabled={busy} onClick={()=>setSelected([])}>取消全选</button></div>
      <fieldset className="export-stage-list" disabled={busy}><legend className="visually-hidden">选择导出的阶段</legend>
        {stages.map((stage,index)=><label className="export-stage-option" key={stage.id}>
          <input type="checkbox" checked={selected.includes(stage.id)} onChange={event=>setSelected(old=>event.target.checked?[...old,stage.id]:old.filter(id=>id!==stage.id))}/>
          <span><span>{index+1}. {stage.title}</span><span className="export-stage-date">{labels.get(stage.id) || '主路线'} · {tree.parents.get(stage.id)?`上一步 ${indexes.get(tree.parents.get(stage.id)!)}`:'起点'} · {stage.stage_date || '未填写日期'}</span></span>
        </label>)}
      </fieldset>
      <p className="draft-hint">导出样品基本信息及选中阶段的描述和全部参数，保持原有顺序。</p>
    </>:<p className="draft-hint">暂无阶段，将仅导出样品基本信息。</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="dialog-actions"><button disabled={busy} onClick={onClose}>取消</button><button className="primary" disabled={busy || (stages.length>0 && selected.length===0)} onClick={()=>void onExport(selected)}>{busy?'导出中…':'选择位置并导出'}</button></div>
  </Dialog>;
}
