import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Snapshot } from '../types';

export interface BackupFile { name: string; path: string; bytes: number }
export interface BackupStatus { directory: string; backups: BackupFile[] }
export interface RestoreResult { snapshot: Snapshot; safety: string }

function ensure() {
  if (!isTauri()) throw new Error('请使用桌面应用执行备份与恢复；浏览器预览无法访问本地文件。');
}

export async function backupStatus(): Promise<BackupStatus> {
  ensure();
  return invoke<BackupStatus>('backup_list');
}

/** 启动时调用：距上次自动备份不足 24 小时会直接返回 null，不阻塞启动。 */
export async function autoBackup(): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>('backup_auto');
}

export async function manualBackup(): Promise<string | null> {
  ensure();
  return invoke<string | null>('backup_manual');
}

/** 选择备份目录；取消时返回 null，现有备份会一起移动过去。 */
export async function chooseBackupDirectory(): Promise<string | null> {
  ensure();
  return invoke<string | null>('backup_choose_directory');
}

export async function restoreBackup(name: string): Promise<RestoreResult> {
  ensure();
  return invoke<RestoreResult>('backup_restore', { name });
}

/** 只打开文件选择窗口，返回选中的路径；恢复要等用户在界面上确认。 */
export async function pickBackupFile(): Promise<string | null> {
  ensure();
  return invoke<string | null>('backup_pick_file');
}

export async function restoreBackupPath(path: string): Promise<RestoreResult> {
  ensure();
  return invoke<RestoreResult>('backup_restore_path', { path });
}

export function fileName(path: string) {
  return path.split(/[\\/]/).pop() || path;
}

/** 备份文件名内嵌本地时间戳，直接解析成可读标签，避免再做时区换算。 */
export function backupLabel(name: string): string {
  const match=/^researchos-(auto|backup|before-restore)-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.db$/.exec(name);
  if (!match) return name;
  const [,kind,year,month,day,hour,minute]=match;
  const prefix=kind==='auto'?'自动备份':kind==='backup'?'手动备份':'恢复前保存';
  return `${prefix} ${year}-${month}-${day} ${hour}:${minute}`;
}

export function sizeLabel(bytes: number): string {
  if (bytes>=1024*1024) return `${(bytes/1024/1024).toFixed(1)} MB`;
  if (bytes>=1024) return `${Math.round(bytes/1024)} KB`;
  return `${bytes} B`;
}
