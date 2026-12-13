import { invoke } from '@tauri-apps/api/core';
import type { Sample, Snapshot } from '../types';

const ordered=<T extends {sort_order:number;id:string}>(rows:T[])=>[...rows].sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));

export function sampleText(data:Snapshot,sample:Sample,stageIds:readonly string[]):string {
  const stages=ordered(data.stages.filter(stage=>stage.sample_id===sample.id));
  const chosen=new Set(stageIds);
  const lines=[`项目：${data.projects.find(project=>project.id===sample.project_id)?.name || '未填写'}`,`样品：${sample.name}`,`成分：${sample.composition || '未填写'}`,'',`经历阶段：${stages.length?`已选 ${stages.filter(stage=>chosen.has(stage.id)).length} / 共 ${stages.length} 个`:'无'}`];
  stages.forEach((stage,index)=>{
    if(!chosen.has(stage.id)) return;
    lines.push('',`阶段 ${index+1}：${stage.title}`);
    if(stage.branch_name) lines.push(`分支：${stage.branch_name}`);
    const parent=stages.findIndex(row=>row.id===stage.parent_stage_id);
    if(parent>=0) lines.push(`上一步：阶段 ${parent+1}`);
    lines.push(`日期：${stage.stage_date || '未填写'}`,`描述：${stage.description || '未填写'}`,'参数：');
    const parameters=ordered(data.stage_parameters.filter(parameter=>parameter.stage_id===stage.id));
    if(!parameters.length) lines.push('  无');
    parameters.forEach(parameter=>lines.push(`  ${parameter.name}：${parameter.value}${parameter.unit?` ${parameter.unit}`:''}`));
  });
  // Windows 记事本和其他文本编辑器均可识别；原有多行内容统一为 CRLF。
  return `${lines.join('\n').replace(/\r\n|\r/g,'\n').replace(/\n/g,'\r\n')}\r\n`;
}

export function sampleFilename(name:string):string {
  let stem=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/g,'').trim().slice(0,100).replace(/[. ]+$/g,'');
  if(!stem) stem='样品';
  if(/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(stem)) stem=`_${stem}`;
  return `${stem}.txt`;
}

export async function exportSampleText(data:Snapshot,sample:Sample,stageIds:readonly string[]):Promise<string|null> {
  return invoke<string|null>('export_sample_txt',{defaultName:sampleFilename(sample.name),contents:sampleText(data,sample,stageIds)});
}
