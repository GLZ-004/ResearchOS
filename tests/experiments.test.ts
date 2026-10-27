import { describe, expect, it, vi } from 'vitest';
import type { Experiment } from '../src/types';
import {
  buildMonthGrid, copyDraft, dateString, deleteChanges, emptyRecord, groupByMonth,
  monthLabel, recordChanges, recordsForDate, sortRecords, timeString, todayString, weekdayName,
} from '../src/services/experiments';

function record(overrides: Partial<Experiment> & Pick<Experiment, 'id'>): Experiment {
  return {
    title: '样品制备', record_date: '2026-10-15', record_time: '09:00', category: '合成',
    description: '', created_at: '2026-10-15T01:00:00.000Z', updated_at: '2026-10-15T01:00:00.000Z',
    ...overrides,
  };
}

describe('实验记录：日期与时间', () => {
  it('按本地日历日格式化，月和日补零，不受 UTC 影响', () => {
    expect(dateString(2026, 0, 5)).toBe('2026-01-05');
    expect(todayString(new Date(2026, 9, 7, 23, 30))).toBe('2026-10-07');
    expect(timeString(new Date(2026, 9, 7, 9, 5))).toBe('09:05');
    expect(timeString(new Date(2026, 9, 7, 19, 0))).toBe('19:00');
    expect(timeString(new Date(2026, 9, 7, 0, 0))).toBe('00:00');
  });
  it('默认使用当前本地日期与分钟', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 27, 19, 5, 30));
    expect(todayString()).toBe('2026-10-27');
    expect(timeString()).toBe('19:05');
    vi.useRealTimers();
  });
  it('星期按本地日历日计算', () => {
    expect(weekdayName('2026-10-01')).toBe('周四');
    expect(weekdayName('2026-10-27')).toBe('周二');
    expect(weekdayName('2026-01-04')).toBe('周日');
  });
});

describe('实验记录：月历网格', () => {
  it('周一起始，跨月日期标记为非本月', () => {
    const grid = buildMonthGrid(2026, 9);
    expect(grid).toHaveLength(42);
    expect(grid[0]).toMatchObject({ date: '2026-09-28', day: 28, inMonth: false });
    expect(grid[3]).toMatchObject({ date: '2026-10-01', day: 1, inMonth: true });
    expect(grid[41]).toMatchObject({ date: '2026-11-08', day: 8, inMonth: false });
    expect(grid.filter(cell => cell.inMonth)).toHaveLength(31);
  });
  it('当月 1 日恰为周一时第一格就是本月 1 日', () => {
    const grid = buildMonthGrid(2026, 5);
    expect(grid[0]).toMatchObject({ date: '2026-06-01', inMonth: true });
  });
  it('闰年 2 月包含 29 日，平年不包含', () => {
    const leap = buildMonthGrid(2024, 1).filter(cell => cell.inMonth).map(cell => cell.day);
    expect(leap).toContain(29);
    expect(leap).toHaveLength(29);
    const flat = buildMonthGrid(2026, 1).filter(cell => cell.inMonth).map(cell => cell.day);
    expect(flat).not.toContain(29);
    expect(flat).toHaveLength(28);
  });
  it('12 月网格跨到次年 1 月且不误判为本月', () => {
    const grid = buildMonthGrid(2026, 11);
    const nextYear = grid.filter(cell => cell.date.startsWith('2027-01'));
    expect(nextYear.length).toBeGreaterThan(0);
    expect(nextYear.every(cell => !cell.inMonth)).toBe(true);
    expect(grid.filter(cell => cell.inMonth).every(cell => cell.date.startsWith('2026-12'))).toBe(true);
  });
});

describe('实验记录：排序与分组', () => {
  it('日期倒序，同一天按时间正序，再按创建时间稳定', () => {
    const evening = record({ id: 'b', record_time: '19:00' });
    const morning = record({ id: 'c', record_time: '09:00' });
    const later = record({ id: 'a', record_date: '2026-10-16', record_time: '08:00' });
    const tie = record({ id: 'a-early', record_time: '19:00', created_at: '2026-10-15T00:30:00.000Z' });
    expect(sortRecords([evening, later, morning, tie]).map(item => item.id)).toEqual(['a', 'c', 'a-early', 'b']);
  });
  it('按月倒序分组并给出中文月份标题', () => {
    const groups = groupByMonth([
      record({ id: 'sep', record_date: '2026-09-30' }),
      record({ id: 'oct-2', record_date: '2026-10-20' }),
      record({ id: 'oct-1', record_date: '2026-10-02' }),
    ]);
    expect(groups.map(group => group.key)).toEqual(['2026-10', '2026-09']);
    expect(groups[0].label).toBe('2026 年 10 月');
    expect(groups[0].records.map(item => item.id)).toEqual(['oct-2', 'oct-1']);
    expect(monthLabel('2026-01')).toBe('2026 年 1 月');
  });
  it('按日期筛选当天记录并保持时间顺序', () => {
    const day = [record({ id: 'x', record_time: '19:00' }), record({ id: 'y', record_time: '08:15' })];
    expect(recordsForDate([...day, record({ id: 'z', record_date: '2026-10-14' })], '2026-10-15').map(item => item.id)).toEqual(['y', 'x']);
    expect(recordsForDate(day, '2026-10-01')).toEqual([]);
  });
});

describe('实验记录：编辑与复制', () => {
  it('复制保留标题、时间、类型与正文，只把日期改为今天并生成新 ID', () => {
    const source = record({ id: 'source', title: '球磨 4h', description: '正转 15min', record_time: '19:00' });
    const draft = copyDraft(source, new Date(2026, 9, 27, 8, 0));
    expect(draft.record_date).toBe('2026-10-27');
    expect(draft.record_time).toBe('19:00');
    expect(draft).toMatchObject({ title: '球磨 4h', category: '合成', description: '正转 15min' });
    expect(draft.id).not.toBe('source');
    expect(source.record_date).toBe('2026-10-15');
  });
  it('新建草稿使用传入的日期与时间，标题为空', () => {
    const draft = emptyRecord('2026-10-15', '19:00');
    expect(draft).toMatchObject({ title: '', record_date: '2026-10-15', record_time: '19:00', category: '', description: '' });
    expect(draft.id).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('写入时去掉标题与类型两端空白，日期时间原样提交', () => {
    const draft = record({ id: 'd1', title: '  SPS 烧结  ', category: ' 表征 ', record_time: '19:05' });
    expect(recordChanges(draft, true)).toEqual([{
      operation: 'create', id: 'd1',
      record: { entity: 'experiment', title: 'SPS 烧结', record_date: '2026-10-15', record_time: '19:05', category: '表征', description: '' },
    }]);
    expect(recordChanges(draft, false)[0]).toMatchObject({ operation: 'update', id: 'd1' });
    expect(deleteChanges('d1')).toEqual([{ operation: 'delete', entity: 'experiment', id: 'd1', confirmed: true }]);
  });
});
