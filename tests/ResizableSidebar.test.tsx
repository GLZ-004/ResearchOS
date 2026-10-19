import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import ResizableSidebar from '../src/components/ResizableSidebar';

beforeEach(() => { localStorage.clear(); Object.defineProperty(window,'innerWidth',{value:1120,writable:true}); });

it('键盘调节受范围限制，切换页面后记住宽度，小窗口保留详情空间', () => {
  const view=render(<ResizableSidebar>项目</ResizableSidebar>);
  const handle=screen.getByRole('separator',{name:'调整侧栏宽度'});
  fireEvent.keyDown(handle,{key:'End'});
  expect(handle).toHaveAttribute('aria-valuenow','360');
  fireEvent.keyDown(handle,{key:'ArrowRight'});
  expect(handle).toHaveAttribute('aria-valuenow','360');
  fireEvent.keyDown(handle,{key:'ArrowLeft'});
  expect(handle).toHaveAttribute('aria-valuenow','350');
  view.unmount();
  render(<ResizableSidebar>项目</ResizableSidebar>);
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow','350');
  window.innerWidth=560; fireEvent(window,new Event('resize'));
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow','252');
  fireEvent.keyDown(screen.getByRole('separator'),{key:'Home'});
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow','200');
});

it('偏好无法存储时仍可调整，损坏的偏好回到默认宽度', () => {
  localStorage.setItem('researchos.sidebar-width','invalid');
  const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('不可用');});
  try {
    render(<ResizableSidebar>项目</ResizableSidebar>);
    const handle=screen.getByRole('separator');
    expect(handle).toHaveAttribute('aria-valuenow','248');
    fireEvent.keyDown(handle,{key:'ArrowRight'});
    expect(handle).toHaveAttribute('aria-valuenow','258');
  } finally {spy.mockRestore();}
});
