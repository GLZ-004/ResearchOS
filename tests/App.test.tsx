import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';

const { loadSnapshot } = vi.hoisted(() => ({ loadSnapshot: vi.fn() }));
vi.mock('../src/services/database', () => ({ loadSnapshot }));
const empty = { tasks: [], projects: [], samples: [], stages: [], stage_parameters: [], experiments: [] };

describe('阶段 2 数据库界面', () => {
  beforeEach(() => loadSnapshot.mockResolvedValue(empty));
  it('读取空数据库，仅保留三个页面和三个空分组，不显示演示内容', async () => {
    render(<App />);
    expect(await screen.findByRole('button', { name: '正在进行 0' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation')).getAllByRole('button')).toHaveLength(3);
    expect(screen.queryByText(/演示数据/)).not.toBeInTheDocument();
    expect(screen.queryByText('暂无任务')).not.toBeInTheDocument();
    expect(within(screen.getByRole('navigation')).getByRole('button',{name:'任务'})).toHaveAttribute('aria-current','page');
    expect(screen.getByText('本地')).toHaveAttribute('title','本地记录已载入');
    expect(screen.getByRole('button', { name: /新建任务/ })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /添加任务/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('region').map(region => region.getAttribute('aria-label'))).toEqual(['待办', '正在进行', '已完成']);
  });
  it('初始化失败明确报错，重试后读取真实数据', async () => {
    const user = userEvent.setup();
    loadSnapshot.mockRejectedValueOnce(new Error('磁盘不可写')).mockResolvedValue(empty);
    render(<App />);
    expect(screen.getByRole('status')).toHaveTextContent('正在打开本地数据库');
    expect(await screen.findByRole('alert')).toHaveTextContent('磁盘不可写');
    expect(screen.queryByText('暂无任务')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('button', { name: '正在进行 0' })).toBeInTheDocument();
  });
  it('读取持久化任务，分组独立折叠且支持键盘', async () => {
    const user = userEvent.setup();
    loadSnapshot.mockResolvedValue({ ...empty, tasks: [
      { id: 'task-1', title: '真实任务', description: '数据库备注', status: 'doing', sort_order: 0 },
    ] });
    render(<App />);
    const doing = await screen.findByRole('button', { name: '正在进行 1' });
    expect(screen.getByText('数据库备注')).toBeInTheDocument();
    await user.click(doing);
    expect(screen.queryByText('真实任务')).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.getByText('真实任务')).toBeInTheDocument();
  });
  it('数据库中的项目/样品/阶段/参数在两栏内关联显示', async () => {
    const user = userEvent.setup();
    loadSnapshot.mockResolvedValue({ ...empty,
      projects: [{ id: 'p1', name: '材料项目' }],
      samples: [{ id: 's1', project_id: 'p1', name: '样品 A', composition: 'Mo₂NiB₂-Cr' }],
      stages: [{ id: 'st1', sample_id: 's1', title: 'SPS 烧结', stage_date: null, description: '实测记录', sort_order: 0 }],
      stage_parameters: [{ id: 'pa1', stage_id: 'st1', name: '温度', value: '1300–1400', unit: '°C', sort_order: 0 }],
    });
    render(<App />);
    await screen.findByRole('button', { name: '正在进行 0' });
    await user.click(screen.getByRole('button', { name: '样品' }));
    expect(screen.getByText('请选择一个样品')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '材料项目' }));
    await user.click(screen.getByRole('button', { name: '样品 A' }));
    expect(screen.getByRole('heading', { name: '样品 A' })).toBeInTheDocument();
    expect(screen.getByText('Mo₂NiB₂-Cr')).toBeInTheDocument();
    await user.click(screen.getByText('SPS 烧结'));
    expect(screen.getByText('1300–1400')).toBeVisible();
    expect(screen.getByText('°C')).toBeVisible();
  });
});

it('跨页返回保持分组折叠，并可展开长备注',async()=>{
  const user=userEvent.setup();
  loadSnapshot.mockResolvedValue({...empty,tasks:[{id:'a',title:'长任务',status:'done',sort_order:0,description:'第一行\n第二行\n第三行'}]});
  render(<App/>);
  const title=await screen.findByRole('button',{name:'长任务'});
  expect(title).toHaveAttribute('aria-expanded','false');
  await user.click(title);
  expect(title).toHaveAttribute('aria-expanded','true');
  await user.click(screen.getByRole('button',{name:'已完成 1'}));
  await user.click(screen.getByRole('button',{name:'记录'}));
  await user.click(screen.getByRole('button',{name:'任务'}));
  expect(screen.getByRole('button',{name:'已完成 1'})).toHaveAttribute('aria-expanded','false');
});
