import { useEffect, useState } from 'react';
import StatusPage from './pages/StatusPage';
import SamplesPage from './pages/SamplesPage';
import { loadSnapshot } from './services/database';
import type { Snapshot } from './types';

export default function App() {
  const [page, setPage] = useState<'status' | 'samples'>('status');
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [taskBusy, setTaskBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setError(null);
    loadSnapshot().then(result => { if (active) setData(result); }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { active = false; };
  }, [attempt]);
  const localStatus=error?'本地记录不可用':!data?'正在读取本地记录…':taskBusy?'正在处理…':'本地记录已载入';
  return <div className="app">
    <header className="app-header">
      <span className="brand">ResearchOS</span>
      <nav className="app-nav" aria-label="主导航">
        <button disabled={taskBusy} aria-current={page === 'status' ? 'page' : undefined} onClick={() => setPage('status')}>任务</button>
        <button disabled={taskBusy} aria-current={page === 'samples' ? 'page' : undefined} onClick={() => setPage('samples')}>样品</button>
      </nav>
      <span className="app-context" aria-live="polite" aria-label={localStatus} title={localStatus} data-state={error?'error':!data||taskBusy?'busy':'ready'}>{error?'记录异常':!data?'读取中':taskBusy?'处理中':'本地'}</span>
    </header>
    <main>{error ? <div className="database-message" role="alert"><h1>无法打开本地记录</h1><p>{error}</p><button onClick={() => setAttempt(value => value + 1)}>重试</button></div>
      : !data ? <div className="database-message" role="status">正在打开本地数据库…</div>
      : page === 'status' ? <StatusPage tasks={data.tasks} onTasksChange={tasks=>setData(current=>current?{...current,tasks}:current)} onBusyChange={setTaskBusy} /> : <SamplesPage data={data} onDataChange={setData} onBusyChange={setTaskBusy} />}</main>
  </div>;
}
