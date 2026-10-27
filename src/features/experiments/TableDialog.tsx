import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import TaskDialog from '../tasks/TaskDialog';
import type { TableData } from '../../services/recordBody';

const MAX_COLUMNS=8;
const MAX_ROWS=30;

export default function TableDialog({ initial, editing, onClose, onConfirm }: {
  initial: TableData; editing: boolean; onClose: () => void; onConfirm: (table: TableData) => void;
}) {
  const [head,setHead]=useState(initial.head);
  const [rows,setRows]=useState(initial.rows);
  const grid=useRef<HTMLDivElement>(null);
  const columns=head.length;

  function updateHead(index: number, value: string) {
    setHead(old => old.map((cell,column) => column===index ? value : cell));
  }
  function updateCell(row: number, index: number, value: string) {
    setRows(old => old.map((cells,line) => line===row ? cells.map((cell,column) => column===index ? value : cell) : cells));
  }
  function addColumn() {
    if (columns>=MAX_COLUMNS) return;
    setHead(old => [...old,'']);
    setRows(old => old.map(cells => [...cells,'']));
  }
  function removeColumn() {
    if (columns<=1) return;
    setHead(old => old.slice(0,-1));
    setRows(old => old.map(cells => cells.slice(0,-1)));
  }
  function addRow() {
    if (rows.length>=MAX_ROWS) return;
    setRows(old => [...old,Array.from({ length: columns }, () => '')]);
  }
  function removeRow() {
    setRows(old => (old.length ? old.slice(0,-1) : old));
  }
  function focusCell(row: number, column: number) {
    grid.current?.querySelector<HTMLInputElement>(`[data-cell="${row}-${column}"]`)?.focus();
  }
  function handleKey(event: KeyboardEvent<HTMLInputElement>, row: number, column: number) {
    if (event.key==='Tab') {
      event.preventDefault();
      const flat=row*columns+column+(event.shiftKey ? -1 : 1);
      if (flat<0 || flat>=(rows.length+1)*columns) return;
      focusCell(Math.floor(flat/columns),flat%columns);
    }
    if (event.key==='Enter') {
      event.preventDefault();
      if (row<rows.length) focusCell(row+1,column);
    }
  }

  return <TaskDialog title={editing ? '编辑表格' : '插入表格'} busy={false} onClose={onClose} className="table-dialog">
    <div className="table-tools">
      <span>{columns} 列 · {rows.length} 行数据</span>
      <button type="button" onClick={addRow}>+ 行</button>
      <button type="button" onClick={removeRow} disabled={rows.length===0}>− 行</button>
      <button type="button" onClick={addColumn} disabled={columns>=MAX_COLUMNS}>+ 列</button>
      <button type="button" onClick={removeColumn} disabled={columns<=1}>− 列</button>
    </div>
    <div className="table-grid" ref={grid} style={{ gridTemplateColumns: `repeat(${columns}, minmax(72px, 1fr))` }}>
      {head.map((cell,index) => <input key={`head-${index}`} className="table-cell table-head-cell" data-cell={`0-${index}`}
        value={cell} placeholder="表头" aria-label={`表头 ${index+1}`}
        onChange={event => updateHead(index,event.target.value)} onKeyDown={event => handleKey(event,0,index)} />)}
      {rows.map((row,line) => row.map((cell,index) => <input key={`cell-${line}-${index}`} className="table-cell"
        data-cell={`${line+1}-${index}`} value={cell} aria-label={`第 ${line+1} 行第 ${index+1} 列`}
        onChange={event => updateCell(line,index,event.target.value)} onKeyDown={event => handleKey(event,line+1,index)} />))}
    </div>
    <p className="table-hint">Tab 跳到下一格，Enter 下一行；也可以直接从 Excel 复制一块区域粘到正文里。</p>
    <div className="dialog-actions">
      <button type="button" onClick={onClose}>取消</button>
      <button type="button" className="primary" onClick={() => onConfirm({ head, rows })}>{editing ? '保存表格' : '插入表格'}</button>
    </div>
  </TaskDialog>;
}
