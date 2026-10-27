import { useRef, useState } from 'react';
import TaskDialog from '../tasks/TaskDialog';
import { categories } from '../../services/experiments';
import { tableSkeleton } from '../../services/recordBody';
import type { Experiment } from '../../types';

export default function RecordEditor({ draft, creating, busy, error, onClose, onSave }: {
  draft: Experiment; creating: boolean; busy: boolean; error: string | null;
  onClose: () => void; onSave: (record: Experiment) => Promise<void>;
}) {
  const [title,setTitle]=useState(draft.title);
  const [date,setDate]=useState(draft.record_date);
  const [time,setTime]=useState(draft.record_time);
  const [category,setCategory]=useState(draft.category);
  const [description,setDescription]=useState(draft.description);
  const [validation,setValidation]=useState<string | null>(null);
  const body=useRef<HTMLTextAreaElement>(null);
  function insertTable() {
    const skeleton=`\n${tableSkeleton}\n`;
    const area=body.current;
    if (!area) { setDescription(value => `${value}${skeleton}`); return; }
    const start=area.selectionStart ?? description.length;
    const end=area.selectionEnd ?? start;
    setDescription(`${description.slice(0,start)}${skeleton}${description.slice(end)}`);
    requestAnimationFrame(() => {
      area.focus();
      const caret=start+skeleton.length;
      area.setSelectionRange(caret,caret);
    });
  }
  return <TaskDialog title={creating ? '新建记录' : '编辑记录'} busy={busy} onClose={onClose}>
    <form onSubmit={event => {
      event.preventDefault(); if (busy) return;
      if (!title.trim()) { setValidation('标题不能为空'); return; }
      if (!date) { setValidation('请选择日期'); return; }
      if (!time) { setValidation('请选择时间'); return; }
      setValidation(null);
      void onSave({ ...draft, title: title.trim(), record_date: date, record_time: time, category: category.trim(), description });
    }}>
      <label>标题<input autoFocus value={title} disabled={busy} onChange={event => { setTitle(event.target.value); setValidation(null); }} /></label>
      <div className="record-fields">
        <label>日期<input type="date" value={date} disabled={busy} onChange={event => { setDate(event.target.value); setValidation(null); }} /></label>
        <label>时间<input type="time" value={time} disabled={busy} onChange={event => { setTime(event.target.value); setValidation(null); }} /></label>
      </div>
      <div className="record-field">
        <span className="record-field-label">类型</span>
        <div className="category-chips" role="group" aria-label="类型快捷选择">
          {categories.map(item => <button type="button" key={item} disabled={busy} aria-pressed={category === item} onClick={() => setCategory(category === item ? '' : item)}>{item}</button>)}
        </div>
        <input aria-label="类型" placeholder="可留空，或输入自定义类型" value={category} disabled={busy} onChange={event => setCategory(event.target.value)} />
      </div>
      <div className="record-body-tools">
        <button type="button" className="text-button" disabled={busy} onClick={insertTable}>插入表格</button>
        <span>用 | 分隔单元格，第二行写 ---，空行结束表格</span>
      </div>
      <label>正文<textarea ref={body} rows={9} value={description} placeholder="目的、步骤、现象、结果…" disabled={busy} onChange={event => setDescription(event.target.value)} /></label>
      {(validation || error) && <p role="alert" className="form-error">{validation || error}</p>}
      <div className="dialog-actions"><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="submit" className="primary" disabled={busy}>{busy ? '保存中…' : creating ? '创建记录' : '保存修改'}</button></div>
    </form>
  </TaskDialog>;
}
