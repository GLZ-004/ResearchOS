import { beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: bridge.invoke, isTauri: bridge.isTauri }));

describe('数据库服务初始化', () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); bridge.isTauri.mockReturnValue(true); bridge.invoke.mockResolvedValue({ tasks: [] }); });
  it('拒绝将浏览器当作数据库，不静默回退到演示或内存记录', async () => {
    bridge.isTauri.mockReturnValue(false);
    const db = await import('../src/services/database');
    await expect(db.loadSnapshot()).rejects.toThrow('浏览器预览无法访问本地数据库');
    expect(bridge.invoke).not.toHaveBeenCalled();
  });
  it('并发请求只打开一次数据库', async () => {
    const db = await import('../src/services/database');
    await Promise.all([db.loadSnapshot(), db.loadSnapshot()]);
    expect(bridge.invoke.mock.calls.filter(([command])=>command==='db_initialize')).toHaveLength(1);
    expect(bridge.invoke.mock.calls.filter(([command])=>command==='db_snapshot')).toHaveLength(2);
    expect(bridge.invoke.mock.calls[0]).toEqual(['db_initialize']);
  });
  it('初始化失败后允许重新加载，不报告保存成功', async () => {
    bridge.invoke.mockRejectedValueOnce('migration failed');
    const db = await import('../src/services/database');
    await expect(db.loadSnapshot()).rejects.toBe('migration failed');
    expect(bridge.invoke).toHaveBeenCalledTimes(1);
    await db.loadSnapshot();
    expect(bridge.invoke.mock.calls.filter(([command])=>command==='db_initialize')).toHaveLength(2);
  });
});
