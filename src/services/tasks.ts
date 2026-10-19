import { invoke } from '@tauri-apps/api/core';
import type { Task, TaskStatus } from '../types';

export type TaskOperation =
  | { action: 'create'; id: string; title: string; description: string }
  | { action: 'edit'; id: string; title: string; description: string }
  | { action: 'move'; id: string; status: TaskStatus; before_id: string | null }
  | { action: 'delete'; id: string; confirmed: boolean };

// App 已完成数据库初始化；Rust 在同一事务中读写并返回已提交的真实列表。
export function taskAction(operation: TaskOperation): Promise<Task[]> {
  return invoke<Task[]>('task_action', { operation });
}
