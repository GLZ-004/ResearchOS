import { parseRecordBody } from '../../services/recordBody';

export default function RecordBody({ text }: { text: string }) {
  return <div className="record-body">{parseRecordBody(text).map((block, index) => block.type==='table'
    ? <table key={index} className="record-table">
      <thead><tr>{block.head.map((cell, column) => <th key={column}>{cell}</th>)}</tr></thead>
      <tbody>{block.rows.map((row, line) => <tr key={line}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
    </table>
    : <p key={index} className="record-note">{block.text}</p>)}</div>;
}
