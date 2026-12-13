import type { Experiment, Mutation } from '../types';

export const categories = ['合成', '表征', '测试', '讨论'];

const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad(value: number) { return String(value).padStart(2, '0'); }

export function dateString(year: number, month: number, day: number) {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

export function todayString(now = new Date()) {
  return dateString(now.getFullYear(), now.getMonth(), now.getDate());
}

export function timeString(now = new Date()) {
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** 只按本地日历日解析；不要用 new Date('YYYY-MM-DD')，那会按 UTC 解释并偏移一天。 */
export function parseDate(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month: month - 1, day };
}

export function weekdayName(date: string) {
  const { year, month, day } = parseDate(date);
  return weekdayNames[new Date(year, month, day).getDay()];
}

export function monthKey(date: string) { return date.slice(0, 7); }

export function monthLabel(key: string) {
  const [year, month] = key.split('-').map(Number);
  return `${year} 年 ${month} 月`;
}

export interface DayCell { date: string; day: number; inMonth: boolean }

/** 周一起始、固定 6 行；跨年跨月都由 Date 的日偏移计算，避免手工判断月份长度。 */
export function buildMonthGrid(year: number, month: number): DayCell[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => {
    const cell = new Date(year, month, 1 - offset + index);
    return {
      date: dateString(cell.getFullYear(), cell.getMonth(), cell.getDate()),
      day: cell.getDate(),
      inMonth: cell.getFullYear() === year && cell.getMonth() === month,
    };
  });
}

/** 日期倒序；同一天按时间正序，再按创建时间与 ID 保证稳定。 */
export function sortRecords(records: Experiment[]) {
  return [...records].sort((a, b) => {
    if (a.record_date !== b.record_date) return a.record_date < b.record_date ? 1 : -1;
    return a.record_time.localeCompare(b.record_time)
      || a.created_at.localeCompare(b.created_at)
      || a.id.localeCompare(b.id);
  });
}

export interface MonthGroup { key: string; label: string; records: Experiment[] }

export function groupByMonth(records: Experiment[]): MonthGroup[] {
  const groups = new Map<string, Experiment[]>();
  sortRecords(records).forEach(record => {
    const key = monthKey(record.record_date);
    const group=groups.get(key);
    if(group) group.push(record);
    else groups.set(key,[record]);
  });
  return [...groups].map(([key, list]) => ({ key, label: monthLabel(key), records: list }));
}

export function recordsForDate(records: Experiment[], date: string) {
  return sortRecords(records.filter(record => record.record_date === date));
}

export function emptyRecord(date: string, time: string): Experiment {
  return { id: crypto.randomUUID(), title: '', record_date: date, record_time: time, category: '', description: '', created_at: '', updated_at: '' };
}

/** 复制记录：保留标题、时间、类型与正文，日期改为今天；id 重新生成，尚未写入数据库。 */
export function copyDraft(record: Experiment, now = new Date()): Experiment {
  return { ...record, id: crypto.randomUUID(), record_date: todayString(now), created_at: '', updated_at: '' };
}

export function recordChanges(record: Experiment, creating: boolean): Mutation[] {
  const payload = {
    entity: 'experiment' as const,
    title: record.title.trim(),
    record_date: record.record_date,
    record_time: record.record_time,
    category: record.category.trim(),
    description: record.description,
  };
  return [creating
    ? { operation: 'create', id: record.id, record: payload }
    : { operation: 'update', id: record.id, record: payload }];
}

export function deleteChanges(id: string): Mutation[] {
  return [{ operation: 'delete', entity: 'experiment', id, confirmed: true }];
}
