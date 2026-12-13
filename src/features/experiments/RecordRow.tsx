import { useState } from 'react';
import Menu from '../../components/Menu';
import { Chevron, EditIcon, MoreIcon } from '../../components/Icons';
import { weekdayName } from '../../services/experiments';
import { recordPreview } from '../../services/recordBody';
import RecordBody from './RecordBody';
import type { Experiment } from '../../types';

export default function RecordRow({ record, showDate, busy, onEdit, onCopy, onDelete }: {
  record: Experiment; showDate:boolean; busy: boolean; onEdit: () => void; onCopy: () => void; onDelete: () => void;
}) {
  const [expanded,setExpanded]=useState(false);
  const preview=recordPreview(record.description);
  return <li className="record-row" data-record-id={record.id}>
    <div className={showDate?"record-date":"record-date repeated-date"}>
      <span className="record-day">{Number(record.record_date.slice(8, 10))}</span>
      <span className="record-weekday">{weekdayName(record.record_date)}</span>
    </div>
    <div className="record-content">
      <button className="record-title-button" aria-expanded={expanded} title={expanded?'收起正文':'展开正文'} aria-keyshortcuts="F2"
        onKeyDown={event=>{if(!busy && event.key==='F2') onEdit();}} onDoubleClick={()=>{if(!busy) onEdit();}}
        onClick={() => setExpanded(!expanded)}>{record.title}<Chevron open={expanded}/></button>
      <p className="record-meta">
        <span className="record-time">{record.record_time}</span>
        {record.category && <span className="record-category">{record.category}</span>}
      </p>
      {!record.description && expanded && <button className="text-button empty-note" disabled={busy} onClick={onEdit}>添加正文</button>}
      {record.description && (expanded
        ? <RecordBody text={record.description} />
        : <p className="record-note clamp">{preview || '（表格内容，展开查看）'}</p>)}
    </div>
    <button className="icon-button row-edit" aria-label={`编辑记录：${record.title}`} disabled={busy} title="编辑记录 (F2)" onClick={onEdit}><EditIcon/></button>
    <Menu className="record-menu" label={`记录操作：${record.title}`} disabled={busy} items={[
      { label: '编辑', action: onEdit },
      { label: '复制到今天的日期', action: onCopy },
      { label: '删除记录', danger: true, action: onDelete },
    ]}><MoreIcon /></Menu>
  </li>;
}
