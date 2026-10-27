export type RecordBlock =
  | { type: 'text'; text: string }
  | { type: 'table'; head: string[]; rows: string[][] };

/** 编辑器「插入表格」用的骨架：表头 + 分隔行 + 一行空单元格。 */
export const tableSkeleton = '| 项目 | 值 | 备注 |\n| --- | --- | --- |\n|  |  |  |';

function isTableLine(line: string) {
  const trimmed=line.trim();
  return trimmed.length>2 && trimmed.startsWith('|') && trimmed.endsWith('|');
}

function cells(line: string) {
  return line.trim().slice(1,-1).split('|').map(cell => cell.trim());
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
