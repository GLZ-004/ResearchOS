import { useState } from 'react';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StatusPage from '../src/pages/StatusPage';
import type { Task } from '../src/types';

const { taskAction } = vi.hoisted(() => ({ taskAction: vi.fn() }));
vi.mock('../src/services/tasks', () => ({ taskAction }));
const task: Task = { id:'t1', title:'初始任务', description:'原备注', status:'todo', sort_order:0, created_at:'2026-10-18T00:00:00Z',updated_at:'2026-10-18T00:00:00Z' };
function Harness({ initial = [] }: { initial?: Task[] }) {
  const [tasks,setTasks] = useState(initial);
  return <StatusPage tasks={tasks} onTasksChange={setTasks} />;
}
describe('阶段 3 任务管理', () => {
  beforeEach(() => { vi.resetAllMocks(); });
  it('空分组默认收起，键盘可展开空提示；已有任务分组保持展开', async () => {
    const user=userEvent.setup();render(<Harness initial={[task]} />);
    expect(screen.getByRole('button',{name:'待办 1'})).toHaveAttribute('aria-expanded','true');
    const doing=screen.getByRole('button',{name:'正在进行 0'});
    expect(doing).toHaveAttribute('aria-expanded','false');
    expect(screen.getByRole('button',{name:'已完成 0'})).toHaveAttribute('aria-expanded','false');
    expect(screen.queryByText('暂无任务')).not.toBeInTheDocument();
    doing.focus();await user.keyboard('{Enter}');
    expect(within(screen.getByRole('region',{name:'正在进行'})).getByText('暂无任务')).toBeVisible();
    await user.keyboard('{Enter}');
    expect(screen.queryByText('暂无任务')).not.toBeInTheDocument();
    expect(screen.getByRole('button',{name:'初始任务'})).toBeVisible();
  });
  it('创建默认待办，trim 名称且阻止空名称，提交后才关闭编辑器', async () => {
    const user=userEvent.setup();taskAction.mockResolvedValue([{...task,title:'新任务'}]);
    render(<Harness />);await user.click(screen.getByRole('button',{name:'+ 新建任务'}));
    await user.click(screen.getByRole('button',{name:'创建任务'}));
    expect(screen.getByRole('alert')).toHaveTextContent('名称不能为空');expect(taskAction).not.toHaveBeenCalled();
    await user.type(screen.getByRole('textbox',{name:'任务名称'}),'  新任务  ');
    await user.keyboard('{Enter}');await screen.findByText('新任务');
    expect(taskAction).toHaveBeenCalledWith(expect.objectContaining({action:'create',title:'新任务'}));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'待办 1'})).toBeInTheDocument();
  });
  it('保存失败保留内容，重试复用 ID，快速双击只提交一次', async () => {
    const user=userEvent.setup();let reject!: (error:Error)=>void;
    taskAction.mockImplementationOnce(()=>new Promise((_resolve,r)=>{reject=r;})).mockResolvedValue([{...task,title:'保留草稿'}]);
    render(<Harness />);await user.click(screen.getByRole('button',{name:'+ 新建任务'}));
    await user.type(screen.getByRole('textbox',{name:'任务名称'}),'保留草稿');
    await user.dblClick(screen.getByRole('button',{name:'创建任务'}));expect(taskAction).toHaveBeenCalledTimes(1);
    reject(new Error('磁盘写入失败'));await screen.findByText(/磁盘写入失败/);
    expect(screen.getByRole('textbox',{name:'任务名称'})).toHaveValue('保留草稿');
    await user.click(screen.getByRole('button',{name:'创建任务'}));await screen.findByText('保留草稿');
    expect(taskAction.mock.calls[0][0].id).toBe(taskAction.mock.calls[1][0].id);
  });
  it('空备注按标题展开，F2 行内修改，移动后可回到原分组和相对位置',async()=>{
    const user=userEvent.setup();const first={...task,description:''},second={...task,id:'t2',title:'下一项',sort_order:1};
    render(<Harness initial={[first,second]}/>);
    await user.click(screen.getByRole('button',{name:first.title}));
    expect(screen.getByRole('button',{name:'添加备注'})).toBeVisible();
    await user.keyboard('{F2}');
    expect(screen.getByLabelText('任务名称').closest('.task-edit-row')).toBeTruthy();
    await user.keyboard('{Escape}');
    taskAction.mockResolvedValueOnce([{...first,status:'done'},second]).mockResolvedValueOnce([first,second]);
    await user.click(screen.getByRole('button',{name:'更多操作：初始任务'}));
    await user.click(screen.getByRole('menuitem',{name:'移动到已完成'}));
    await user.click(await screen.findByRole('button',{name:'撤销'}));
    expect(taskAction).toHaveBeenLastCalledWith({action:'move',id:'t1',status:'todo',before_id:'t2'});
  });
  it('双击任务打开行内编辑器，Esc 取消，名称和备注一并保存', async () => {
    const user=userEvent.setup();taskAction.mockResolvedValue([{...task,title:'修改任务'}]);render(<Harness initial={[task]} />);
    await user.click(screen.getByRole('button',{name:'初始任务'}));expect(screen.queryByText('原备注')).not.toBeInTheDocument();
    await user.dblClick(screen.getByRole('button',{name:'初始任务'}));
    expect(screen.getByRole('dialog',{name:'编辑任务'})).toBeInTheDocument();
    expect(screen.getByRole('textbox',{name:'任务名称'})).toHaveValue('初始任务');
    expect(screen.getByRole('textbox',{name:'备注'})).toHaveValue('原备注');
    expect(screen.queryByRole('button',{name:'保存名称'})).not.toBeInTheDocument();
    await user.clear(screen.getByRole('textbox',{name:'任务名称'}));await user.type(screen.getByRole('textbox',{name:'任务名称'}),'取消内容{Escape}');
    expect(screen.getByRole('button',{name:'初始任务'})).toBeInTheDocument();expect(taskAction).not.toHaveBeenCalled();
    await user.dblClick(screen.getByRole('button',{name:'初始任务'}).closest('li')!);await user.clear(screen.getByRole('textbox',{name:'任务名称'}));
    await user.clear(screen.getByRole('textbox',{name:'备注'}));await user.type(screen.getByRole('textbox',{name:'备注'}),'新备注');
    await user.type(screen.getByRole('textbox',{name:'任务名称'}),'修改任务{Enter}');await screen.findByRole('button',{name:'修改任务'});
    expect(taskAction).toHaveBeenCalledWith({action:'edit',id:task.id,title:'修改任务',description:'新备注'});
  });
  it('状态图标和菜单可移动，菜单提供非拖拽排序与多行备注编辑', async () => {
    const user=userEvent.setup();const second={...task,id:'t2',title:'第二任务',sort_order:1};
    taskAction.mockResolvedValue([{...task,status:'doing'},second]);render(<Harness initial={[task,second]} />);
    await user.click(screen.getByRole('button',{name:'更改状态：初始任务（待办）'}));await user.click(screen.getByRole('menuitem',{name:'正在进行'}));
    await screen.findByRole('button',{name:'正在进行 1'});
    await user.click(screen.getByRole('button',{name:'更多操作：第二任务'}));
    expect(screen.getByRole('menuitem',{name:'上移'})).toBeInTheDocument();expect(screen.getByRole('menuitem',{name:'下移'})).toBeInTheDocument();
    expect(screen.queryByRole('menuitem',{name:'编辑名称'})).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem',{name:'编辑备注'})).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem',{name:'编辑'}));expect(screen.getByRole('textbox',{name:'备注'}).tagName).toBe('TEXTAREA');
    await user.keyboard('{Escape}');expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('删除前确认，取消不写入，失败保留原记录', async () => {
    const user=userEvent.setup();taskAction.mockRejectedValue(new Error('删除失败'));render(<Harness initial={[task]} />);
    await user.click(screen.getByRole('button',{name:'更多操作：初始任务'}));await user.click(screen.getByRole('menuitem',{name:'删除任务'}));
    expect(screen.getByRole('dialog')).toHaveTextContent('初始任务');await user.click(screen.getByRole('button',{name:'取消'}));expect(taskAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button',{name:'更多操作：初始任务'}));await user.click(screen.getByRole('menuitem',{name:'删除任务'}));
    await user.click(screen.getByRole('button',{name:'确认删除'}));await screen.findByText(/删除失败/);expect(screen.getByRole('button',{name:'初始任务'})).toBeInTheDocument();
  });
  it('拖动投放请求和非拖拽操作共用排序接口，写入失败不改计数', async () => {
    const user=userEvent.setup();taskAction.mockRejectedValue(new Error('排序失败'));render(<Harness initial={[task]} />);
    const transfer={setData:vi.fn(),getData:()=>task.id,effectAllowed:'',dropEffect:''};
    fireEvent.dragStart(screen.getByRole('button',{name:'拖动任务：初始任务'}),{dataTransfer:transfer});
    fireEvent.dragOver(screen.getByRole('region',{name:'正在进行'}),{dataTransfer:transfer});
    fireEvent.drop(screen.getByRole('region',{name:'正在进行'}),{dataTransfer:transfer});
    await waitFor(()=>expect(taskAction).toHaveBeenCalledWith({action:'move',id:task.id,status:'doing',before_id:null}));
    await screen.findByText(/排序失败/);expect(screen.getByRole('button',{name:'待办 1'})).toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:'更多操作：初始任务'}));expect(within(screen.getByRole('menu')).getAllByRole('menuitem').length).toBeGreaterThan(3);
  });
  it('菜单键盘可访问，Escape 恢复焦点；备注保存失败保留多行修改', async () => {
    const user=userEvent.setup();taskAction.mockRejectedValue(new Error('备注保存失败'));render(<Harness initial={[task]} />);
    const trigger=screen.getByRole('button',{name:'更多操作：初始任务'});
    await user.click(trigger);expect(screen.getByRole('menuitem',{name:'编辑'})).toHaveFocus();
    await user.keyboard('{ArrowDown}');expect(screen.getByRole('menuitem',{name:'移动到正在进行'})).toHaveFocus();
    await user.keyboard('{Escape}');expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}{Enter}');
    const notes=screen.getByRole('textbox',{name:'备注'});await user.clear(notes);await user.type(notes,'修改第一行{Enter}第二行');
    await user.click(screen.getByRole('button',{name:'保存修改'}));await screen.findByText('备注保存失败');
    expect(notes).toHaveValue('修改第一行\n第二行');
    expect(screen.getByText('原备注')).toBeInTheDocument();
  });
});
