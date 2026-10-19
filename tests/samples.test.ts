import { describe, expect, it } from 'vitest';
import { copyStageChanges, stageChanges, reorderChanges, moveStageChanges } from '../src/services/samples';
import type { Stage, StageParameter } from '../src/types';

const stage: Stage = { id:'st', sample_id:'s', title:'SPS', stage_date:null, description:'', sort_order:7, created_at:'', updated_at:'' };
const parameter: StageParameter = { id:'pa', stage_id:'st', name:'温度', value:'1400', unit:'°C', sort_order:0 };
describe('样品事务构造', () => {
  it('跨样品完整复制并追加末尾，使用新ID，源对象保持原样',()=>{
    const source={...stage,stage_date:'2024-02-29',description:'第一行\n第二行'};
    const targets=[{...stage,id:'target-stage',sample_id:'target',sort_order:12}];
    const draft={source,id:'copy',parameters:[{...parameter,id:'copy-pa',stage_id:'copy',value:'1300–1400 / 未测'}]};
    const before=structuredClone({source,targets,draft});
    const changes=copyStageChanges(draft,'target',[source,...targets]);
    expect(changes).toEqual([
      {operation:'create',id:'copy',record:{entity:'stage',sample_id:'target',title:'SPS',stage_date:'2024-02-29',description:'第一行\n第二行',sort_order:13}},
      {operation:'create',id:'copy-pa',record:{entity:'stage_parameter',stage_id:'copy',name:'温度',value:'1300–1400 / 未测',unit:'°C',sort_order:0}},
    ]);
    expect({source,targets,draft}).toEqual(before);
    expect(copyStageChanges({...draft,parameters:[]},'empty',[source])).toEqual([
      {operation:'create',id:'copy',record:{entity:'stage',sample_id:'empty',title:'SPS',stage_date:'2024-02-29',description:'第一行\n第二行',sort_order:0}},
    ]);
  });
  it('同一样品副本紧跟源阶段，只移动后续冲突的阶段，不更新源阶段',()=>{
    const next={...stage,id:'next',sort_order:8};
    const changes=copyStageChanges({source:stage,id:'copy',parameters:[]},'s',[stage,next]);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({operation:'create',id:'copy',record:{sample_id:'s',sort_order:8}});
    expect(changes[1]).toMatchObject({operation:'update',id:'next',record:{sort_order:9}});
    expect(changes.some(change=>change.id==='st')).toBe(false);
  });
  it('阶段、参数编辑新增删除在一个批次，保留自由文本与草稿顺序', () => {
    const changes=stageChanges({...stage,title:'SPS',stage_date:'2024-02-29'},false,
      [{...parameter,id:'new',value:'未测 / 1300–1400'},{...parameter,value:'范围'}],
      [parameter,{...parameter,id:'removed'}]);
    expect(changes).toHaveLength(4);
    expect(changes[0]).toMatchObject({operation:'update',id:'st',record:{stage_date:'2024-02-29',sort_order:7}});
    expect(changes[1]).toMatchObject({operation:'create',id:'new',record:{value:'未测 / 1300–1400',sort_order:0}});
    expect(changes[2]).toMatchObject({operation:'update',id:'pa',record:{value:'范围',sort_order:1}});
    expect(changes[3]).toEqual({operation:'delete',entity:'stage_parameter',id:'removed',confirmed:true});
  });
  it('阶段顺序由用户控制，移动后连续编号且不改日期或父样品', () => {
    const second={...stage,id:'st2',stage_date:'2020-01-01',sort_order:9};
    const changes=reorderChanges([stage,second],'st2',-1);
    expect(changes.map(c=>c.id)).toEqual(['st2','st']);
    expect(changes.map(c=>c.record.sort_order)).toEqual([0,1]);
    expect(changes[0].record).toMatchObject({sample_id:'s',stage_date:'2020-01-01'});
    expect(reorderChanges([stage,second],'st',-1)).toEqual([]);
  });
});

describe('阶段拖动排序',()=>{
  const a={...stage,id:'a',sort_order:4,description:'保留多行\n记录'};
  const b={...stage,id:'b',sort_order:4,stage_date:'2020-01-01'};
  const c={...stage,id:'c',sort_order:20};
  it('可跨多个阶段向上或向下移动，按ID处理同名阶段且不修改输入',()=>{
    const foreign={...stage,id:'foreign',sample_id:'other'};
    const rows=[c,foreign,b,a];const original=structuredClone(rows);
    const up=moveStageChanges(rows,'c','a');
    expect(up.map(change=>change.id)).toEqual(['c','a','b']);
    expect(up.map(change=>change.record.sort_order)).toEqual([0,1,2]);
    expect(up[1].record.description).toBe(a.description);
    expect(up[2].record.stage_date).toBe(b.stage_date);
    expect(up.every(change=>change.record.sample_id==='s')).toBe(true);
    expect(moveStageChanges(rows,'a',null).map(change=>change.id)).toEqual(['b','c','a']);
    expect(rows).toEqual(original);
  });
  it('原位投放、无效ID或跨样品投放不生成写操作',()=>{
    const rows=[a,b,c,{...stage,id:'foreign',sample_id:'other'}];
    expect(moveStageChanges(rows,'a','a')).toEqual([]);
    expect(moveStageChanges(rows,'a','b')).toEqual([]);
    expect(moveStageChanges(rows,'c',null)).toEqual([]);
    expect(moveStageChanges(rows,'missing','a')).toEqual([]);
    expect(moveStageChanges(rows,'a','missing')).toEqual([]);
    expect(moveStageChanges(rows,'a','foreign')).toEqual([]);
    expect(moveStageChanges([a],'a',null)).toEqual([]);
  });
});
