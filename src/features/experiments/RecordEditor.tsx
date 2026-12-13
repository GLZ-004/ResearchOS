import { useRef, useState } from 'react';
import type { ClipboardEvent } from 'react';
import Dialog from '../../components/Dialog';
import TableDialog from './TableDialog';
import { categories } from '../../services/experiments';
import { emptyTable, findTableAt, formatTable, tableFromPlainText } from '../../services/recordBody';
import type { TableData } from '../../services/recordBody';
import type { Experiment } from '../../types';

interface TableDraft { table: TableData; range: { start: number; end: number } }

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
  const [tableDraft,setTableDraft]=useState<TableDraft | null>(null);
  const [inTable,setInTable]=useState(false);
  const body=useRef<HTMLTextAreaElement>(null);

  function openTable() {
    const area=body.current;
    const offset=area ? area.selectionStart : description.length;
    const found=findTableAt(description,offset);
    if (found) setTableDraft({ table: { head: found.head, rows: found.rows }, range: { start: found.start, end: found.end } });
    else setTableDraft({ table: emptyTable(), range: { start: offset, end: offset } });
  }

  function applyTable(table: TableData) {
    if (!tableDraft) return;
    const { start, end }=tableDraft.range;
    const text=formatTable(table);
    setDescription(`${description.slice(0,start)}${text}${description.slice(end)}`);
    setTableDraft(null);
    requestAnimationFrame(() => {
      const area=body.current;
      if (!area) return;
      area.focus();
      const caret=start+text.length;
      area.setSelectionRange(caret,caret);
    });
  }

  /** 从 Excel / WPS 复制的制表符数据直接变成表格。 */
  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const table=tableFromPlainText(event.clipboardData.getData('text/plain'));
    if (!table) return;
    event.preventDefault();
    const area=event.currentTarget;
    const start=area.selectionStart;
    const end=area.selectionEnd;
    const text=formatTable(table);
    setDescription(`${description.slice(0,start)}${text}${description.slice(end)}`);
    requestAnimationFrame(() => {
      area.focus();
      const caret=start+text.length;
      area.setSelectionRange(caret,caret);
    });
  }

  return <>
    <Dialog className="record-editor" title={creating ? '新建记录' : '编辑记录'} busy={busy} onClose={onClose}>
    <form onSubmit={event => {
      event.preventDefault(); if (busy) return;
      if (!title.trim()) { setValidation('标题不能为空'); return; }
      if (!date) { setValidation('请选择日期'); return; }
      if (!time) { setValidation('请选择时间'); return; }
      setValidation(null);
      void onSave({ ...draft, title: title.trim(), record_date: date, record_time: time, category: category.trim(), description });
    }}>
      <div className="record-metadata"><label>标题<input autoFocus value={title} disabled={busy} onChange={event => { setTitle(event.target.value); setValidation(null); }} /></label>
      <div className="record-fields">
        <label>日期<input type="date" value={date} disabled={busy} onChange={event => { setDate(event.target.value); setValidation(null); }} /></label>
        <label>时间<input type="time" value={time} disabled={busy} onChange={event => { setTime(event.target.value); setValidation(null); }} /></label>
      </div>
      </div>
      <div className="record-field">
        <span className="record-field-label">类型</span>
        <div className="category-chips" role="group" aria-label="类型快捷选择">
          {categories.map(item => <button type="button" key={item} disabled={busy} aria-pressed={category === item} onClick={() => setCategory(category === item ? '' : item)}>{item}</button>)}
        </div>
        <input aria-label="类型" placeholder="可留空，或输入自定义类型" value={category} disabled={busy} onChange={event => setCategory(event.target.value)} />
      </div>
      <div className="record-body-tools">
        <button type="button" className="text-button" disabled={busy} onClick={openTable}>{inTable ? '编辑表格' : '插入表格'}</button>
        <span>{inTable ? '光标在表格里，点按钮直接改内容' : '可直接粘贴 Excel 或 WPS 表格'}</span>
      </div>
      <label className="record-writing">正文<textarea ref={body} rows={9} value={description} placeholder="目的、步骤、现象、结果…" disabled={busy}
        onChange={event => setDescription(event.target.value)}
        onPaste={handlePaste}
        onSelect={event => setInTable(Boolean(findTableAt(description,event.currentTarget.selectionStart)))} /></label>
      <div className="record-footer">
      {(validation || error) && <p role="alert" className="form-error">{validation || error}</p>}
      <div className="dialog-actions"><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="submit" className="primary" disabled={busy}>{busy ? '保存中…' : creating ? '创建记录' : '保存修改'}</button></div>
      </div>
    </form>
    </Dialog>
    {tableDraft && <TableDialog initial={tableDraft.table} editing={tableDraft.range.start!==tableDraft.range.end} onClose={() => setTableDraft(null)} onConfirm={applyTable} />}
  </>;
}
