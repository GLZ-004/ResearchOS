import { useEffect, useState } from 'react';
import TaskDialog from '../tasks/TaskDialog';
import {
  backupLabel, backupStatus, chooseBackupDirectory, fileName,
  manualBackup, pickBackupFile, restoreBackup, restoreBackupPath, sizeLabel,
} from '../../services/backup';
import type { BackupFile, RestoreResult } from '../../services/backup';
import { databasePath } from '../../services/database';
import type { Snapshot } from '../../types';

type Pending = { kind: 'path'; path: string } | { kind: 'backup'; file: BackupFile };

function message(reason: unknown) { return reason instanceof Error ? reason.message : String(reason); }
function pendingLabel(pending: Pending) {
  return pending.kind==='path' ? fileName(pending.path) : backupLabel(pending.file.name);
}

export default function BackupDialog({ snapshot, onRestored, onDone, onClose }: {
  snapshot: Snapshot; onRestored: (next: Snapshot) => void; onDone: (message: string) => void; onClose: () => void;
}) {
  const [directory,setDirectory]=useState<string | null>(null);
  const [database,setDatabase]=useState<string | null>(null);
  const [backups,setBackups]=useState<BackupFile[]>([]);
  const [pending,setPending]=useState<Pending | null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string | null>(null);
  const [notice,setNotice]=useState<string | null>(null);

  async function refresh() {
    const [status,path]=await Promise.all([backupStatus(),databasePath()]);
    setDirectory(status.directory); setBackups(status.backups); setDatabase(path);
  }
  useEffect(() => { refresh().catch(reason => setError(message(reason))); },[]);

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await action(); }
    catch (reason) { setError(message(reason)); }
    finally { setBusy(false); }
  }

  function backupNow() {
    void run(async () => {
      const path=await manualBackup();
      if (path) { setNotice(`已备份到 ${path}`); await refresh(); }
    });
  }

  function changeDirectory() {
    void run(async () => {
      const chosen=await chooseBackupDirectory();
      if (chosen) { setNotice(`备份目录已改为 ${chosen}`); await refresh(); }
    });
  }

  /** 直接打开文件选择窗口，选完再让用户确认覆盖。 */
  function startFileRestore() {
    setNotice(null);
    void run(async () => {
      const path=await pickBackupFile();
      if (path) setPending({ kind: 'path', path });
    });
  }

  function applyRestore(result: RestoreResult, label: string) {
    onRestored(result.snapshot);
    setPending(null);
    onDone(`已恢复「${label}」。恢复前的数据库另存为：${result.safety}`);
  }

  function confirmRestore() {
    if (!pending) return;
    void run(async () => {
      const label=pendingLabel(pending);
      if (pending.kind==='path') applyRestore(await restoreBackupPath(pending.path),label);
      else applyRestore(await restoreBackup(pending.file.name),label);
    });
  }

  const counts=`任务 ${snapshot.tasks.length} · 项目 ${snapshot.projects.length} · 样品 ${snapshot.samples.length} · 阶段 ${snapshot.stages.length} · 参数 ${snapshot.stage_parameters.length} · 实验记录 ${snapshot.experiments.length}`;
  const sameDrive=Boolean(database && directory && database.slice(0,2).toLowerCase()===directory.slice(0,2).toLowerCase());
  return <TaskDialog title="数据备份与恢复" busy={busy} onClose={onClose}>
    <dl className="backup-summary">
      <div><dt>当前数据库</dt><dd>{database || '读取中…'}</dd></div>
      <div><dt>当前内容</dt><dd>{counts}</dd></div>
      <div>
        <dt>备份目录</dt>
        <dd>
          <span className="backup-path">{directory || '读取中…'}</span>
          <button type="button" className="backup-change" disabled={busy} onClick={changeDirectory}>更改…</button>
          <span className="backup-note">启动时检查，每 24 小时最多一次，保留最新 3 份；手动备份也默认打开这个目录。</span>
          {sameDrive && <span className="backup-hint">注意：备份与数据库在同一块硬盘，建议选到其他硬盘或云盘目录。</span>}
        </dd>
      </div>
    </dl>
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="backup-notice">{notice}</p>}
    {pending
      ? <div className="backup-confirm">
        <p>将用「{pendingLabel(pending)}」覆盖当前数据库。恢复前会自动把当前数据库另存到备份目录；恢复失败会自动回滚。</p>
        {pending.kind==='path' && <p className="backup-source">{pending.path}</p>}
        <p className="muted">当前数据将被替换：{counts}。</p>
        <div className="dialog-actions">
          <button disabled={busy} onClick={() => setPending(null)}>取消</button>
          <button className="danger-text" disabled={busy} onClick={confirmRestore}>{busy ? '恢复中…' : '确认恢复'}</button>
        </div>
      </div>
      : <>
        <div className="backup-actions">
          <button className="primary" disabled={busy} onClick={backupNow}>备份到文件…</button>
          <button disabled={busy} onClick={startFileRestore}>从文件恢复…</button>
        </div>
        <h3 className="backup-section">已有备份</h3>
        {backups.length===0
          ? <p className="backup-empty">还没有备份。启动应用或点「备份到文件…」即可生成。</p>
          : <ol className="backup-list">
            {backups.map(file => <li key={file.name} className="backup-row">
              <span className="backup-name">{backupLabel(file.name)}</span>
              <span className="backup-size">{sizeLabel(file.bytes)}</span>
              <button disabled={busy} aria-label={`恢复${backupLabel(file.name)}`} onClick={() => { setNotice(null); setPending({ kind: 'backup', file }); }}>恢复</button>
            </li>)}
          </ol>}
        <div className="dialog-actions">
          <button disabled={busy} onClick={onClose}>关闭</button>
        </div>
      </>}
  </TaskDialog>;
}
