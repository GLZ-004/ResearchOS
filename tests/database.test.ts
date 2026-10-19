import { beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({ load: vi.fn(), invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: bridge.load } }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: bridge.invoke, isTauri: bridge.isTauri }));

describe('数据库服务初始化', () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); bridge.isTauri.mockReturnValue(true); bridge.invoke.mockResolvedValue({ tasks: [] }); });
  it('拒绝将浏览器当作数据库，不静默回退到演示或内存记录', async () => {
    bridge.isTauri.mockReturnValue(false);
    const db = await import('../src/services/database');
    await expect(db.loadSnapshot()).rejects.toThrow('浏览器预览无法访问本地数据库');
    expect(bridge.load).not.toHaveBeenCalled();
  });
  it('并发请求只打开一次数据库', async () => {
    bridge.load.mockResolvedValue({});
    const db = await import('../src/services/database');
    await Promise.all([db.loadSnapshot(), db.loadSnapshot()]);
    expect(bridge.load).toHaveBeenCalledTimes(1);
    expect(bridge.load).toHaveBeenCalledWith('sqlite:researchos.db');
  });
  it('初始化失败后允许重新加载，不报告保存成功', async () => {
    bridge.load.mockRejectedValueOnce('migration failed').mockResolvedValue({});
    const db = await import('../src/services/database');
    await expect(db.loadSnapshot()).rejects.toBe('migration failed');
    expect(bridge.invoke).not.toHaveBeenCalled();
    await db.loadSnapshot();
    expect(bridge.load).toHaveBeenCalledTimes(2);
  });
});
