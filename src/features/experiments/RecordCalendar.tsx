import { buildMonthGrid, monthLabel, recordsForDate } from '../../services/experiments';
import type { Experiment } from '../../types';

const weekdays = ['一', '二', '三', '四', '五', '六', '日'];

export default function RecordCalendar({ records, year, month, today, selected, busy, onSelect }: {
  records: Experiment[]; year: number; month: number; today: string; selected: string | null;
  busy: boolean; onSelect: (date: string) => void;
}) {
  const key = `${year}-${String(month + 1).padStart(2, '0')}`;
  return <div className="calendar">
    <div className="calendar-weekdays" aria-hidden="true">
      {weekdays.map(day => <span key={day}>{day}</span>)}
    </div>
    <div className="calendar-grid" aria-label={`${monthLabel(key)} 日历`}>
      {buildMonthGrid(year, month).map(cell => {
        const dayRecords = recordsForDate(records, cell.date);
        return <button type="button" key={cell.date} className="calendar-day"
          data-has-records={dayRecords.length > 0} data-today={cell.date === today}
          data-selected={cell.date === selected} data-outside={!cell.inMonth}
          aria-pressed={cell.date === selected}
          aria-label={`${Number(cell.date.slice(5, 7))} 月 ${cell.day} 日，${dayRecords.length} 条记录`}
          disabled={busy} onClick={() => onSelect(cell.date)}>
          <span className="calendar-date">{cell.day}</span>
          {dayRecords.length > 0 && <>
            <span className="calendar-chips">
              {dayRecords.slice(0, 2).map(record => <span key={record.id} className="calendar-chip">
                <span className="calendar-chip-time">{record.record_time}</span>{record.title}
              </span>)}
              {dayRecords.length > 2 && <span className="calendar-chip-more">还有 {dayRecords.length - 2} 条</span>}
            </span>
            <span className="calendar-dots" aria-hidden="true">
              {dayRecords.slice(0, 4).map(record => <span key={record.id} />)}
            </span>
          </>}
        </button>;
      })}
    </div>
  </div>;
}
