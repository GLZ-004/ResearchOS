import Menu from '../../components/Menu';
import { MoreIcon } from '../../components/Icons';
import type { Stage, StageParameter } from '../../types';

interface Props {
  stage: Stage;
  branch: string;
  number: number;
  parameters: StageParameter[];
  busy: boolean;
  onCopy:(stage:Stage)=>void;
  onMove:()=>void;
  canMove:boolean;
  onDelete:(stage:Stage)=>void;
  onEdit: (stage:Stage,focus?:string)=>void;
}

export default function StageDetails({stage,branch,number,parameters,busy,onCopy,onMove,canMove,onDelete,onEdit}:Props) {
  const values=parameters.filter(p=>p.stage_id===stage.id)
    .sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
  return <section className="stage-readonly" aria-label="阶段详情" aria-live="polite">
    <div className="stage-heading">
      <h3>{String(number).padStart(2,'0')} · {stage.title}</h3>
      {branch && <span className="stage-branch">{branch}</span>}
      <div className="stage-actions">
        <button disabled={busy} onClick={()=>onEdit(stage)}>编辑阶段</button>
        <button disabled={busy} onClick={()=>onCopy(stage)}>复制阶段</button>
        <Menu label="更多阶段操作" disabled={busy} items={[
          {label:'移动阶段',disabled:!canMove,action:onMove},
          {label:'删除阶段',danger:true,action:()=>onDelete(stage)}
        ]}><MoreIcon/></Menu>
      </div>
    </div>
    {stage.description && <p><button className="edit-value" title="编辑描述" disabled={busy}
      onClick={()=>onEdit(stage,'description')}>{stage.description}</button></p>}
    {values.length>0 && <table className="stage-values">
      <thead><tr><th scope="col">参数</th><th scope="col">记录值</th></tr></thead>
      <tbody>{values.map(p=><tr key={p.id}><th scope="row">{p.name}</th>
        <td><button className="edit-value" title="编辑参数值" disabled={busy} onClick={()=>onEdit(stage,'value:'+p.id)}>
          {p.value || '未填写'}{p.unit && <> <span>{p.unit}</span></>}</button></td></tr>)}</tbody>
    </table>}
    {!stage.description && !values.length && <p>暂无描述或参数，点击「编辑阶段」补充记录。</p>}
  </section>;
}
