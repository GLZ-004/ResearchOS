import { describe, expect, it } from 'vitest';
import { copyStageChanges, stageChanges, chooseLocation, resolveLocation, stageTree, undoStageMove } from '../src/services/samples';
import type { Stage, StageParameter } from '../src/types';

const stage: Stage = { id:'st', sample_id:'s', title:'SPS', stage_date:null, description:'', sort_order:7, created_at:'', updated_at:'' };
const parameter: StageParameter = { id:'pa', stage_id:'st', name:'温度', value:'1400', unit:'°C', sort_order:0 };
describe('样品事务构造', () => {
  it('撤销阶段移动会依序接回多个分支和更深的后续节点',()=>{
    const stages=[null,'a','b','b','d','d','a'].map((parent_stage_id,i)=>({
      ...stage,id:'abcdefg'[i],parent_stage_id,sort_order:i,
    }));
    const tree=stageTree(stages);
    expect(undoStageMove(tree,stages[1])).toEqual([
      {operation:'place_stage',sample_id:'s',id:'b',position:{kind:'edge',parent_id:'a',child_id:'c'}},
      {operation:'place_stage',sample_id:'s',id:'d',position:{kind:'edge',parent_id:'b',child_id:null}},
      {operation:'place_stage',sample_id:'s',id:'e',position:{kind:'edge',parent_id:'d',child_id:null}},
      {operation:'place_stage',sample_id:'s',id:'f',position:{kind:'edge',parent_id:'d',child_id:null}},
    ]);
    expect(undoStageMove(tree,stages[2])[0]).toMatchObject({position:{kind:'peer',anchor_id:'d',before:true}});
    expect(undoStageMove(tree,stages[6])[0]).toMatchObject({position:{kind:'edge',parent_id:'a',child_id:null}});
  });
  it('跨样品完整复制并追加末尾，使用新ID，源对象保持原样',()=>{
    const source={...stage,stage_date:'2024-02-29',description:'第一行\n第二行'};
    const targets=[{...stage,id:'target-stage',sample_id:'target',sort_order:12}];
    const draft={source,id:'copy',parameters:[{...parameter,id:'copy-pa',stage_id:'copy',value:'1300–1400 / 未测'}]};
    const before=structuredClone({source,targets,draft});
    const position={kind:'edge' as const,parent_id:'target-stage',child_id:null};
    const changes=copyStageChanges(draft,'target',[source,...targets],position);
    expect(changes).toEqual([
      {operation:'create',id:'copy',record:{entity:'stage',sample_id:'target',parent_stage_id:null,branch_name:'',title:'SPS',stage_date:'2024-02-29',description:'第一行\n第二行',sort_order:13}},
      {operation:'create',id:'copy-pa',record:{entity:'stage_parameter',stage_id:'copy',name:'温度',value:'1300–1400 / 未测',unit:'°C',sort_order:0}},
      {operation:'place_stage',id:'copy',sample_id:'target',position},
    ]);
    expect({source,targets,draft}).toEqual(before);
    expect(copyStageChanges({...draft,parameters:[]},'empty',[source],{kind:'root'})).toEqual([
      {operation:'create',id:'copy',record:{entity:'stage',sample_id:'empty',parent_stage_id:null,branch_name:'',title:'SPS',stage_date:'2024-02-29',description:'第一行\n第二行',sort_order:0}},
    ]);
  });
  it('同一样品复制到指定并列位置，仅创建一个阶段并保留原阶段的后续路线',()=>{
    const children=['density','xrd'].map(id=>({...stage,id,parent_stage_id:stage.id}));
    const position={kind:'peer' as const,anchor_id:stage.id,before:false};
    const changes=copyStageChanges({source:stage,id:'copy',parameters:[]},'s',[stage,...children],position);
    expect(changes.map(row=>row.operation)).toEqual(['create','place_stage']);
    expect(changes[1]).toEqual({operation:'place_stage',id:'copy',sample_id:'s',position});
  });
  it('阶段、参数编辑新增删除在一个批次，保留自由文本与草稿顺序', () => {
    const changes=stageChanges({...stage,title:'SPS',stage_date:'2024-02-29'},false,
      [{...parameter,id:'new',value:'未测 / 1300–1400'},{...parameter,value:'范围'}],
      [parameter,{...parameter,id:'removed'}]);
    expect(changes).toHaveLength(4);
    expect(changes[0]).toMatchObject({operation:'update',id:'st',record:{stage_date:'2024-02-29'}});
    expect(changes[1]).toMatchObject({operation:'create',id:'new',record:{value:'未测 / 1300–1400',sort_order:0}});
    expect(changes[2]).toMatchObject({operation:'update',id:'pa',record:{value:'范围',sort_order:1}});
    expect(changes[3]).toEqual({operation:'delete',entity:'stage_parameter',id:'removed',confirmed:true});
  });
  it('分叉后插入必须选定连线；移动时允许选中原阶段的后代',()=>{
    const rows=[
      {...stage,id:'a',parent_stage_id:null},{...stage,id:'b',parent_stage_id:'a'},
      {...stage,id:'c',parent_stage_id:'b'},{...stage,id:'d',parent_stage_id:'b'},
    ];
    const tree=stageTree(rows);
    const fork=chooseLocation(tree,'b','after');
    expect(resolveLocation(tree,fork)).toBeNull();
    expect(resolveLocation(tree,{...fork,next:'c'})).toEqual({kind:'edge',parent_id:'b',child_id:'c'});
    const remaining=stageTree(rows,'b');
    expect(resolveLocation(remaining,chooseLocation(remaining,'c','before'))).toEqual({kind:'edge',parent_id:'a',child_id:'c'});
    expect(resolveLocation(remaining,chooseLocation(remaining,'d','branch'))).toEqual({kind:'edge',parent_id:'d',child_id:null});
    expect(resolveLocation(remaining,chooseLocation(remaining,'b','below'))).toBeNull();
  });
});
