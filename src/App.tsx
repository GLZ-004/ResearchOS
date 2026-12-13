import { ViewMemory } from './components/ViewMemory';
import { useEffect, useRef, useState } from 'react';
import StatusPage from './pages/StatusPage';
import SamplesPage from './pages/SamplesPage';
import ExperimentsPage from './pages/ExperimentsPage';
import BackupDialog from './features/backup/BackupDialog';
import Dialog, { EditingContext } from './components/Dialog';
import { loadSnapshot } from './services/database';
import { autoBackup } from './services/backup';
import type { Snapshot } from './types';

export default function App() {
  const [revision,setRevision]=useState(0);
  const [page, setPage] = useState<'status' | 'samples' | 'records'>('status');
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing,setEditing]=useState(false);
  const [busy, setBusy] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const autoTried = useRef(false);
  useEffect(() => {
    let active = true;
    setError(null);
    loadSnapshot().then(result => { if (active) setData(result); }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => {
    if (!data || autoTried.current) return;
    autoTried.current = true;
    // 自动备份失败不阻塞使用，只在页头提示，点开对话框可看原因。
    autoBackup().then(() => setBackupError(null))
      .catch(reason => setBackupError(reason instanceof Error ? reason.message : String(reason)));
  }, [data]);
  const localStatus=error?'本地记录不可用':!data?'正在读取本地记录…':busy?'正在处理…':editing?'请先保存或取消当前编辑':'本地记录已载入';
  return <div className="app">
    <header className="app-header">
      <span className="brand">ResearchOS</span>
      <nav className="app-nav" aria-label="主导航">
        <button disabled={busy || editing} title={editing?'请先保存或取消当前编辑':undefined} aria-current={page === 'status' ? 'page' : undefined} onClick={() => setPage('status')}>任务</button>
        <button disabled={busy || editing} title={editing?'请先保存或取消当前编辑':undefined} aria-current={page === 'samples' ? 'page' : undefined} onClick={() => setPage('samples')}>样品</button>
        <button disabled={busy || editing} title={editing?'请先保存或取消当前编辑':undefined} aria-current={page === 'records' ? 'page' : undefined} onClick={() => setPage('records')}>记录</button>
      </nav>
      <button className={`text-button header-backup${backupError ? ' failed' : ''}`} disabled={busy || editing} aria-label="数据备份与恢复" title={editing?'请先保存或取消当前编辑':backupError || '数据备份与恢复'} onClick={() => setBackupOpen(true)}>{backupError ? '备份失败' : '备份'}</button>
      <span className="app-context" aria-live="polite" aria-label={localStatus} title={localStatus} data-state={error?'error':!data||busy?'busy':'ready'}>{error?'记录异常':!data?'读取中':busy?'处理中':editing?'编辑中':'本地'}</span>
    </header>
    <main>{error ? <div className="database-message" role="alert"><h1>无法打开本地记录</h1><p>{error}</p><button onClick={() => setAttempt(value => value + 1)}>重试</button></div>
      : !data ? <div className="database-message" role="status">正在打开本地数据库…</div>
      : <EditingContext.Provider value={setEditing}><ViewMemory key={revision}>{page === 'status' ? <StatusPage tasks={data.tasks} onTasksChange={tasks=>setData(current=>current?{...current,tasks}:current)} onBusyChange={setBusy} /> : page === 'samples' ? <SamplesPage data={data} onDataChange={setData} onBusyChange={setBusy} /> : <ExperimentsPage data={data} onDataChange={setData} onBusyChange={setBusy} />}</ViewMemory></EditingContext.Provider>}</main>
    {backupOpen && data && <BackupDialog snapshot={data} onRestored={next=>{setRevision(old=>old+1);setData(next);}} onDone={message=>{setBackupOpen(false);setRestoreNotice(message);}} onClose={() => setBackupOpen(false)} />}
    {restoreNotice && <Dialog title="恢复完成" busy={false} onClose={() => setRestoreNotice(null)}>
      <p>{restoreNotice}</p>
      <p className="muted">界面已切换为恢复出来的数据。</p>
      <div className="dialog-actions"><button className="primary" onClick={() => setRestoreNotice(null)}>关闭</button></div>
    </Dialog>}
  </div>;
}
