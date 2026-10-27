import { useState } from 'react';
import TaskMenu from '../tasks/TaskMenu';
import { MoreIcon } from '../../components/Icons';
import { weekdayName } from '../../services/experiments';
import { recordPreview } from '../../services/recordBody';
import RecordBody from './RecordBody';
import type { Experiment } from '../../types';

export default function RecordRow({ record, busy, onEdit, onCopy, onDelete }: {
  record: Experiment; busy: boolean; onEdit: () => void; onCopy: () => void; onDelete: () => void;
}) {
  const [expanded,setExpanded]=useState(false);
  const preview=recordPreview(record.description);
  return <li className="record-row" data-record-id={record.id}>
    <div className="record-date">
      <span className="record-day">{Number(record.record_date.slice(8, 10))}</span>
      <span className="record-weekday">{weekdayName(record.record_date)}</span>
    </div>
    <div className="record-content">
      <button className="record-title-button" aria-expanded={record.description ? expanded : undefined} disabled={busy} onClick={() => setExpanded(!expanded)}>{record.title}</button>
      <p className="record-meta">
        <span className="record-time">{record.record_time}</span>
        {record.category && <span className="record-category">{record.category}</span>}
      </p>
      {record.description && (expanded
        ? <RecordBody text={record.description} />
        : <p className="record-note clamp">{preview || '（表格内容，展开查看）'}</p>)}
    </div>
    <TaskMenu className="record-menu" label={`记录操作：${record.title}`} disabled={busy} items={[
      { label: '编辑', action: onEdit },
      { label: '复制到今天的日期', action: onCopy },
      { label: '删除记录', danger: true, action: onDelete },
    ]}><MoreIcon /></TaskMenu>
  </li>;
}
