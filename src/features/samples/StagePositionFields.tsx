import { chooseLocation, stageRoutes } from '../../services/samples';
import type { LocationChoice, LocationMode, StageTree } from '../../services/samples';
import type { Stage } from '../../types';

interface Props {
  stages:Stage[]; tree:StageTree; value:LocationChoice; disabled:boolean;
  fixedAnchor?:boolean; onChange:(choice:LocationChoice)=>void;
}
export default function StagePositionFields({stages,tree,value,disabled,fixedAnchor,onChange}:Props) {
  const available=stages.filter(stage=>tree.parents.has(stage.id));
  const routes=stageRoutes(stages,tree);
  const labels=new Map(stages.map((s,i)=>[s.id,`${i+1}. ${s.title}${routes.labels.get(s.id)?' · '+routes.labels.get(s.id):''}${s.stage_date?' · '+s.stage_date:''}`]));
  const children=tree.children.get(value.anchor) ?? [];
  return <fieldset className="stage-position" disabled={disabled}>
    <legend>放置位置</legend>
    {fixedAnchor?<p>{labels.get(value.anchor) ?? '样品起点'}</p>:
      <label>参照阶段<select value={value.mode==='root'?'':value.anchor} onChange={event=>{
        const anchor=event.target.value;
        onChange(chooseLocation(tree,anchor,anchor?(value.mode==='root'?'after':value.mode):'root'));
      }}><option value="">样品起点（独立路线）</option>
        {available.map(s=><option value={s.id} key={s.id}>{labels.get(s.id)}</option>)}
      </select></label>}
    {value.mode!=='root' && <label>位置<select value={value.mode} onChange={event=>onChange(chooseLocation(tree,value.anchor,event.target.value as LocationMode))}>
      <option value="before">在此阶段前插入</option><option value="after">在此阶段后插入</option>
      <option value="branch">从此阶段另开分支</option>
      {!fixedAnchor && <><option value="above">并列在上方</option><option value="below">并列在下方</option></>}
    </select></label>}
    {value.mode==='after' && children.length>1 && <label>后续路线<select value={value.next} onChange={event=>onChange({...value,next:event.target.value})}>
      <option value="">请选择要插入的路线</option>{children.map(s=><option key={s.id} value={s.id}>{labels.get(s.id)}</option>)}
    </select></label>}
    {value.mode==='after' && value.next && <p>下一步接到「{stages.find(s=>s.id===value.next)?.title}」。</p>}
  </fieldset>;
}
