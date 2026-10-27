import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Mutation, Snapshot, WriteRecord, Entity } from '../types';

let opening: Promise<string> | undefined;
async function openDatabase() {
  if (!isTauri()) throw new Error('请使用 npm run tauri dev 启动桌面应用；浏览器预览无法访问本地数据库。');
  // StrictMode 和并发读取共享初始化；失败清除 Promise，允许重试。
  opening ??= invoke<string>('db_initialize').catch(error => { opening = undefined; throw error; });
  return opening;
}

export async function loadSnapshot(): Promise<Snapshot> {
  await openDatabase();
  return invoke<Snapshot>('db_snapshot');
}

/** 当前数据库的完整路径，用于备份对话框展示。 */
export async function databasePath(): Promise<string> {
  return openDatabase();
}

/** 每个批次由 Rust 在同一连接的事务中提交；失败不会留下部分写入。 */
export async function mutate(changes: Mutation[]): Promise<string[]> {
  await openDatabase();
  return invoke<string[]>('db_mutate', { changes });
}

export async function mutateSnapshot(changes: Mutation[]): Promise<Snapshot> {
  await openDatabase();
  return invoke<Snapshot>('db_mutate_snapshot', { changes });
}

export async function createRecord(record: WriteRecord): Promise<string> {
  return (await mutate([{ operation: 'create', record }]))[0];
}
export async function updateRecord(id: string, record: WriteRecord): Promise<void> {
  await mutate([{ operation: 'update', id, record }]);
}
/** 调用方必须先显示删除确认；级联影响数量由 deleteImpact 提供。 */
export async function deleteRecord(entity: Entity, id: string, confirmed: boolean): Promise<void> {
  await mutate([{ operation: 'delete', entity, id, confirmed }]);
}
export async function deleteImpact(entity: Entity, id: string): Promise<{ samples: number; stages: number; stage_parameters: number }> {
  await openDatabase();
  return invoke('db_delete_impact', { entity, id });
}
