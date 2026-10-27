export type RecordBlock =
  | { type: 'text'; text: string }
  | { type: 'table'; head: string[]; rows: string[][] };

export interface TableData { head: string[]; rows: string[][] }

/** 表格的默认尺寸：3 列，表头 + 2 行空数据。 */
export function emptyTable(): TableData {
  return { head: ['项目', '值', '备注'], rows: [['', '', ''], ['', '', '']] };
}

function isTableLine(line: string) {
  const trimmed=line.trim();
  return trimmed.length>2 && trimmed.startsWith('|') && trimmed.endsWith('|');
}

function cells(line: string) {
  return line
    .trim()
    .slice(1,-1)
    .split(/(?<!\\)\|/)
    .map(cell => cell.trim().replace(/\\\|/g,'|'));
}

function isDivider(line: string) {
  return cells(line).every(cell => /^:?-{2,}:?$/.test(cell));
}

function table(lines: string[]): RecordBlock | null {
  if (lines.length<2 || !isDivider(lines[1])) return null;
  const head=cells(lines[0]);
  if (!head.length) return null;
  const rows=lines.slice(2).map(line => {
    const row=cells(line);
    // 列数不齐时按表头补空，避免渲染出参差不齐的表格。
    return Array.from({ length: head.length }, (_, index) => row[index] ?? '');
  });
  return { type: 'table', head, rows };
}

/** 把网格内容序列化成正文里的管道表；单元格里的 `|` 会被转义。 */
export function formatTable(data: TableData): string {
  const line=(values: string[]) => `| ${values
    .map(value => value.replace(/\r?\n/g,' ').trim().replace(/\|/g,'\\|'))
    .join(' | ')} |`;
  const divider=`| ${data.head.map(() => '---').join(' | ')} |`;
  return [line(data.head), divider, ...data.rows.map(line)].join('\n');
}

/** 找出光标所在的那张表格在正文中的字符范围，供「编辑表格」替换原内容。 */
export function findTableAt(text: string, offset: number) {
  const lines=text.split('\n');
  const starts: number[]=[];
  let position=0;
  for (const line of lines) { starts.push(position); position+=line.length+1; }
  const lineIndex=lines.findIndex((line, index) => offset>=starts[index] && offset<=starts[index]+line.length);
  if (lineIndex<0 || !isTableLine(lines[lineIndex])) return null;
  let first=lineIndex;
  while (first>0 && isTableLine(lines[first-1])) first-=1;
  let last=lineIndex;
  while (last+1<lines.length && isTableLine(lines[last+1])) last+=1;
  const parsed=table(lines.slice(first,last+1));
  if (!parsed || parsed.type!=='table') return null;
  return { start: starts[first], end: starts[last]+lines[last].length, head: parsed.head, rows: parsed.rows };
}

/** 从 Excel / WPS 复制的制表符文本转成表格；不是表格数据时返回 null。 */
export function tableFromPlainText(text: string): TableData | null {
  if (!text.includes('\t')) return null;
  const trimTrailing=(values: string[]) => {
    const copy=[...values];
    while (copy.length>1 && copy[copy.length-1]==='') copy.pop();
    return copy;
  };
  const rows=text
    .split(/\r?\n/)
    .map(line => line.replace(/\r$/,''))
    .filter(line => line.trim().length>0)
    .map(line => trimTrailing(line.split('\t').map(cell => cell.trim())));
  if (!rows.length || rows[0].length<2) return null;
  const columns=rows[0].length;
  return {
    head: rows[0],
    rows: rows.slice(1).map(row => Array.from({ length: columns }, (_, index) => row[index] ?? '')),
  };
}


/**
 * 把记录正文拆成文本段和表格段。
 * 表格规则：连续以 `|` 开头并结尾的行，第二行是 `---` 分隔行；不满足就当作普通文本。
 */
export function parseRecordBody(text: string): RecordBlock[] {
  const lines=text.split(/\r?\n/);
  const blocks: RecordBlock[]=[];
  let buffer: string[]=[];
  function flush() {
    const content=buffer.join('\n').trim();
    if (content) blocks.push({ type: 'text', text: content });
    buffer=[];
  }
  for (let index=0; index<lines.length; index+=1) {
    if (!isTableLine(lines[index])) { buffer.push(lines[index]); continue; }
    const group: string[]=[];
    while (index<lines.length && isTableLine(lines[index])) { group.push(lines[index]); index+=1; }
    index-=1;
    const parsed=table(group);
    if (parsed) { flush(); blocks.push(parsed); }
    else buffer.push(...group);
  }
  flush();
  return blocks;
}

/** 折叠预览用：把表格行压成一行文字，避免预览里出现一堆竖线。 */
export function recordPreview(text: string) {
  return text
    .split(/\r?\n/)
    .filter(line => !isTableLine(line))
    .join('\n')
    .trim();
}
