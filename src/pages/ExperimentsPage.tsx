import ActionNotice, { type Notice } from '../components/ActionNotice';
import { highlight } from '../components/feedback';
import { useViewState, useScrollMemory } from '../components/ViewMemory';
import { useMemo, useRef, useState } from 'react';
import { Chevron } from '../components/Icons';
import Dialog from '../components/Dialog';
import MonthPicker from '../features/experiments/MonthPicker';
import RecordCalendar from '../features/experiments/RecordCalendar';
import RecordEditor from '../features/experiments/RecordEditor';
import RecordRow from '../features/experiments/RecordRow';
import { mutateSnapshot } from '../services/database';
import {
  copyDraft, deleteChanges, emptyRecord, groupByMonth, monthKey,
  parseDate, recordChanges, dateString, weekdayName, timeString, todayString,
} from '../services/experiments';
import type { Experiment, Mutation, Snapshot } from '../types';

type Draft = { record: Experiment; creating: boolean };

export default function ExperimentsPage({ data, onDataChange, onBusyChange }: {
  data: Snapshot; onDataChange: (next: Snapshot) => void; onBusyChange?: (busy: boolean) => void;
}) {
  const today=todayString();
  const [view,setView]=useViewState<'list' | 'calendar'>('records.view','list');
  const [cursor,setCursor]=useViewState("records.cursor",() => { const { year, month }=parseDate(today); return { year, month }; });
  const [selected,setSelected]=useViewState<string | null>("records.selected",null);
  const scroll=useScrollMemory("records.scroll."+view);
  const panel=useRef<HTMLElement>(null);
  const [collapsed,setCollapsed]=useViewState<string[]>("records.collapsed",[]);
  const [draft,setDraft]=useState<Draft | null>(null);
  const [deleting,setDeleting]=useState<Experiment | null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string | null>(null);
  const [notice,setNotice]=useState<Notice<Experiment>|null>(null);
  const saving=useRef(false);
  const records=data.experiments;

  function lock(value: boolean) { saving.current=value; setBusy(value); onBusyChange?.(value); }

  async function perform(changes: Mutation[], after?: (next: Snapshot) => void) {
    if (saving.current || changes.length===0) return;
    lock(true); setError(null);
    try {
      const next=await mutateSnapshot(changes);
      setNotice({message:deleting?'已删除记录':'记录已保存',undo:draft && !draft.creating?draft.record:undefined});
      onDataChange(next); setDraft(null); setDeleting(null); after?.(next);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { lock(false); }
  }

  function create(date?: string) {
    setError(null);
    setDraft({ record: emptyRecord(date ?? (view==="calendar" ? selected : null) ?? todayString(), timeString()), creating: true });
  }
  function edit(record: Experiment) { setError(null); setDraft({ record: { ...record }, creating: false }); }
  function duplicate(record: Experiment) { setError(null); setDraft({ record: copyDraft(record), creating: true }); }

  async function save(record: Experiment) {
    if (!draft) return;
    await perform(recordChanges(record, draft.creating), () => {
      highlight('[data-record-id]',record.id);
      // 保存后跟随记录到它所在的月份与日期，避免新建后看不到结果。
      const { year, month }=parseDate(record.record_date);
      setCursor({ year, month }); setSelected(record.record_date);
      setCollapsed(old => old.filter(key => key!==monthKey(record.record_date)));
    });
  }

  function shiftMonth(step: number) {
    const next=new Date(cursor.year,cursor.month+step,1);
    jumpTo(next.getFullYear(),next.getMonth());
  }
  function pickDate(date:string) {
    const {year,month}=parseDate(date);
    setCursor({year,month});
    setSelected(date);
    requestAnimationFrame(()=>{
      if (panel.current && window.innerWidth<940) {
        panel.current.querySelector('h2')?.scrollIntoView?.({block:'start'});
      }
    });
  }
  function pickToday() { pickDate(todayString()); }
  function jumpTo(year: number, month: number) {
    setCursor({ year, month });
    // 选中日期不属于新月份时清空，避免下方仍显示别处的内容。
    setSelected(current => current && parseDate(current).year===year && parseDate(current).month===month ? current : null);
  }

  const {groups,byDate,months,years}=useMemo(()=>{
    const groups=groupByMonth(records);
    const byDate=new Map<string,Experiment[]>();
    for(const group of groups) for(const item of group.records) {
      const list=byDate.get(item.record_date);
      if(list) list.push(item);
      else byDate.set(item.record_date,[item]);
    }
    const months=groups.map(group=>group.key);
    return {groups,byDate,months,years:Array.from(new Set(months.map(key=>Number(key.slice(0,4)))))};
  },[records]);
  const month=monthKey(dateString(cursor.year,cursor.month,1));
  const activeDates=Array.from(byDate.keys()).filter(date=>monthKey(date)===month);
  const dayRecords=selected?byDate.get(selected) ?? []:[];
  const row=(record: Experiment,index:number,list:Experiment[]) => <RecordRow key={record.id} record={record} busy={busy}
    showDate={view==='list' && list[index-1]?.record_date!==record.record_date}
    onEdit={() => edit(record)} onCopy={() => duplicate(record)} onDelete={() => { setError(null); setDeleting(record); }} />;

  return <div ref={scroll} className={view==="calendar"?"records-page calendar-view":"records-page"} aria-busy={busy}>
    <div className="page-heading">
      <h1>实验记录</h1>
      <div className="records-actions">
        <div className="view-switch" role="group" aria-label="切换视图">
          <button aria-pressed={view==='list'} disabled={busy} onClick={() => setView('list')}>列表</button>
          <button aria-pressed={view==='calendar'} disabled={busy} onClick={() => setView('calendar')}>日历</button>
        </div>
        <button className="primary" disabled={busy} onClick={() => create()}>{view==='list'?'+ 新建记录':selected?`+ 在 ${selected} 新建`:`+ 今天新建 · ${today}`}</button>
      </div>
    </div>
    {error && !draft && !deleting && <p role="alert" className="form-error page-error">{error}</p>}
    {view==='list'
      ? groups.length===0
        ? <div className="empty-state"><p>还没有实验记录</p><span>记录每天做的事，之后可以在日历里按日期回看</span></div>
        : groups.map(group => {
          const open=!collapsed.includes(group.key);
          return <section key={group.key} className="record-month" role="region" aria-label={group.label}>
            <h2><button className="group-toggle" aria-expanded={open} aria-controls={`month-${group.key}`} onClick={() => setCollapsed(old => open ? [...old, group.key] : old.filter(key => key!==group.key))}>
              <Chevron open={open} /><span>{group.label}</span><span className="count">{group.records.length}</span>
            </button></h2>
            {open && <ol className="record-list" id={`month-${group.key}`}>{group.records.map(row)}</ol>}
          </section>;
        })
      : <div className="calendar-layout">
        <div className="calendar">
          <div className="calendar-head">
            <MonthPicker year={cursor.year} month={cursor.month} years={years} months={months} onSelect={jumpTo} onToday={pickToday} />
            <button className="text-button" aria-label="上个月" disabled={busy} onClick={() => shiftMonth(-1)}>‹</button>
            <button className="text-button" aria-label="下个月" disabled={busy} onClick={() => shiftMonth(1)}>›</button>
            <button className="text-button" disabled={busy} onClick={pickToday}>今天</button>
          </div>
          <RecordCalendar records={byDate} year={cursor.year} month={cursor.month} today={today} selected={selected} busy={busy} onSelect={pickDate} />
        </div>
        {selected ? <section key={selected} ref={panel} className="calendar-day-panel" aria-label={`${selected} 的实验记录`}>
          <h2>{Number(selected.slice(5, 7))} 月 {Number(selected.slice(8, 10))} 日 · {dayRecords.length} 条</h2>
          {dayRecords.length
            ? <ol className="record-list">{dayRecords.map(row)}</ol>
            : <p className="calendar-empty">这一天还没有记录。<button className="text-button" disabled={busy} onClick={() => create(selected)}>在这天新建记录</button></p>}
        </section> : <section className="calendar-day-panel" aria-label="本月记录概览">
          <h2>本月记录 <span className="count">{activeDates.length} 天</span></h2>
          {!activeDates.length && <p className="calendar-empty">本月暂无记录，选择日期即可补录。</p>}
          {activeDates.map(date=><button key={date} className="day-link" onClick={()=>pickDate(date)}>
            <span>{Number(date.slice(8))} 日 · {weekdayName(date)}</span>
            <span>{byDate.get(date)!.length} 条</span><Chevron open={false}/>
          </button>)}
        </section>}
      </div>}
    {notice && !draft && !deleting && <ActionNotice notice={notice} busy={busy} onDismiss={()=>setNotice(null)}
      onUndo={record=>void perform(recordChanges(record,false),()=>{
        setCursor(parseDate(record.record_date));setSelected(record.record_date);
        setCollapsed(old=>old.filter(key=>key!==monthKey(record.record_date)));
        setNotice({message:'已撤销更改'});highlight('[data-record-id]',record.id);
      })}/>}
    {draft && <RecordEditor key={draft.record.id} draft={draft.record} creating={draft.creating} busy={busy} error={error}
      onClose={() => { setDraft(null); setError(null); }} onSave={save} />}
    {deleting && <Dialog title="删除记录" busy={busy} onClose={() => { setDeleting(null); setError(null); }}>
      <p>确定删除「{deleting.title}」？此操作无法撤销。</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions">
        <button disabled={busy} onClick={() => { setDeleting(null); setError(null); }}>取消</button>
        <button className="danger-text" disabled={busy} onClick={() => { if (deleting) void perform(deleteChanges(deleting.id)); }}>{busy ? '删除中…' : '确认删除'}</button>
      </div>
    </Dialog>}
  </div>;
}
