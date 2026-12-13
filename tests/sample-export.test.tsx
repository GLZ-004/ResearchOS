import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import type { Snapshot } from '../src/types';

const mocks=vi.hoisted(()=>({loadSnapshot:vi.fn(),mutateSnapshot:vi.fn(),deleteImpact:vi.fn(),invoke:vi.fn()}));
vi.mock('../src/services/database',()=>mocks);
const backupMock=vi.hoisted(()=>({autoBackup:vi.fn()}));
vi.mock('../src/services/backup',()=>backupMock);
vi.mock('@tauri-apps/api/core',()=>({invoke:mocks.invoke,isTauri:()=>true}));
const timed={created_at:'',updated_at:''};
const fixture:Snapshot={tasks:[],projects:[{...timed,id:'p',name:'材料'}],samples:[{...timed,id:'s',project_id:'p',name:'Cr/025:*?',composition:'Mo₂NiB₂\n自由文本'}],stages:[
  {...timed,id:'b',sample_id:'s',title:'重复阶段',stage_date:null,description:'不应导出的描述',sort_order:2},
  {...timed,id:'a',sample_id:'s',title:'重复阶段',stage_date:'2026-10-19',description:'第一行\n第二行',sort_order:0},
  {...timed,id:'other',sample_id:'other',title:'其他样品阶段',stage_date:null,description:'',sort_order:0},
],stage_parameters:[
  {id:'a2',stage_id:'a',name:'气氛',value:'Ar / 未测',unit:'',sort_order:1},
  {id:'a1',stage_id:'a',name:'温度',value:'1200–1300',unit:'℃',sort_order:0},
  {id:'b1',stage_id:'b',name:'不导出参数',value:'隐藏',unit:'',sort_order:0},
],experiments:[]};
beforeEach(()=>{vi.resetAllMocks();backupMock.autoBackup.mockResolvedValue(null);mocks.loadSnapshot.mockResolvedValue(structuredClone(fixture));mocks.invoke.mockResolvedValue('D:\\导出\\实验记录.txt');});
async function openExport() {
  const user=userEvent.setup();render(<App/>);
  await screen.findByRole('button',{name:'待办 0'});
  await user.click(screen.getByRole('button',{name:'样品'}));
  await user.click(screen.getByRole('button',{name:'材料'}));
  await user.click(screen.getByRole('button',{name:'Cr/025:*?'}));
  await user.click(screen.getByRole('button',{name:'导出 TXT'}));
  return {user,dialog:screen.getByRole('dialog',{name:'导出样品 TXT'})};
}
it('默认全选，支持取消全选和部分选择；仅导出选中阶段及其参数，保留文本与顺序',async()=>{
  const {user,dialog}=await openExport();
  const boxes=within(dialog).getAllByRole('checkbox');
  expect(boxes).toHaveLength(2);boxes.forEach(box=>expect(box).toBeChecked());
  expect(boxes[0]).toHaveAccessibleName('1. 重复阶段 主路线 · 起点 · 2026-10-19');
  await user.click(within(dialog).getByRole('button',{name:'取消全选'}));
  expect(within(dialog).getByRole('button',{name:'选择位置并导出'})).toBeDisabled();
  await user.click(boxes[0]);
  await user.click(within(dialog).getByRole('button',{name:'选择位置并导出'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const [command,args]=mocks.invoke.mock.calls[0];
  expect(command).toBe('export_sample_txt');
  expect(args.defaultName).toBe('Cr_025___.txt');
  expect(args.contents).toContain('项目：材料\r\n样品：Cr/025:*?\r\n成分：Mo₂NiB₂\r\n自由文本');
  expect(args.contents).toContain('阶段 1：重复阶段\r\n日期：2026-10-19\r\n描述：第一行\r\n第二行');
  expect(args.contents).toContain('  温度：1200–1300 ℃\r\n  气氛：Ar / 未测');
  expect(args.contents).not.toMatch(/不应导出|不导出参数|其他样品阶段/);
  expect(screen.getByRole('status')).toHaveTextContent('实验记录.txt');
  expect(mocks.mutateSnapshot).not.toHaveBeenCalled();
});
it('全选后按原顺序导出；原生保存取消和写入失败均保留选择，重试期间锁定重复操作',async()=>{
  const {user,dialog}=await openExport();
  await user.click(within(dialog).getByRole('button',{name:'取消全选'}));
  await user.click(within(dialog).getByRole('button',{name:'全选'}));
  mocks.invoke.mockResolvedValueOnce(null);
  await user.click(within(dialog).getByRole('button',{name:'选择位置并导出'}));
  expect(await screen.findByRole('button',{name:'选择位置并导出'})).toBeEnabled();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(mocks.invoke.mock.calls[0][1].contents.indexOf('阶段 1')).toBeLessThan(mocks.invoke.mock.calls[0][1].contents.indexOf('阶段 2'));
  mocks.invoke.mockRejectedValueOnce('磁盘写入失败');
  await user.click(within(dialog).getByRole('button',{name:'选择位置并导出'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('磁盘写入失败');
  within(dialog).getAllByRole('checkbox').forEach(box=>expect(box).toBeChecked());
  let resolve!:(path:string)=>void;
  mocks.invoke.mockImplementationOnce(()=>new Promise<string>(r=>{resolve=r;}));
  await user.click(within(dialog).getByRole('button',{name:'选择位置并导出'}));
  expect(within(dialog).getByRole('button',{name:'导出中…'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'任务'})).toBeDisabled();
  within(dialog).getAllByRole('checkbox').forEach(box=>expect(box).toBeDisabled());
  resolve('D:\\export.txt');
  await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
it('无阶段时可导出基本信息；取消选择窗口不调用文件保存',async()=>{
  mocks.loadSnapshot.mockResolvedValue({...fixture,stages:[],stage_parameters:[]});
  const {user,dialog}=await openExport();
  expect(within(dialog).getByText('暂无阶段，将仅导出样品基本信息。')).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button',{name:'取消'}));
  expect(mocks.invoke).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button',{name:'导出 TXT'}));
  await user.click(screen.getByRole('button',{name:'选择位置并导出'}));
  await waitFor(()=>expect(mocks.invoke).toHaveBeenCalledTimes(1));
  expect(mocks.invoke.mock.calls[0][1].contents).toContain('经历阶段：无');
});


it('同名阶段显示所属分支、上一步及原编号',async()=>{
  const origin=fixture.stages[1];
  const branches=['A 组','B 组'].map((branch_name,i)=>({...origin,id:'branch'+i,
    title:'处理',branch_name,parent_stage_id:origin.id,sort_order:i+1}));
  const children=branches.map((branch,i)=>({...origin,id:'child'+i,parent_stage_id:branch.id,sort_order:i+3}));
  mocks.loadSnapshot.mockResolvedValue({...fixture,stages:[{...origin,parent_stage_id:null},...branches,...children]});
  const {dialog}=await openExport();
  const choices=within(dialog).getAllByRole('checkbox');
  expect(choices[3]).toHaveAccessibleName(/4. 重复阶段 A 组 · 上一步 2/);
  expect(choices[4]).toHaveAccessibleName(/5. 重复阶段 B 组 · 上一步 3/);
});
