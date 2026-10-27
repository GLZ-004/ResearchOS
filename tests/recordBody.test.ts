import { describe, expect, it } from 'vitest';
import {
  findTableAt, formatTable, parseRecordBody, recordPreview, tableFromPlainText,
} from '../src/services/recordBody';

describe('记录正文的表格解析', () => {
  it('纯文本保持为一个段落', () => {
    expect(parseRecordBody('第一行\n第二行')).toEqual([{ type: 'text', text: '第一行\n第二行' }]);
  });
  it('识别表头、分隔行与数据行', () => {
    const body=['| 参数 | 值 |','| --- | --- |','| 温度 | 1750 |','| 时间 | 8 min |'].join('\n');
    expect(parseRecordBody(body)).toEqual([{
      type:'table',
      head:['参数','值'],
      rows:[['温度','1750'],['时间','8 min']],
    }]);
  });
  it('表格前后可以有普通文字，按出现顺序拆分', () => {
    const body=['烧结记录','| 项目 | 值 |','| --- | --- |','| 温度 | 1750 |','冷却方式：随炉'].join('\n');
    expect(parseRecordBody(body)).toEqual([
      { type:'text', text:'烧结记录' },
      { type:'table', head:['项目','值'], rows:[['温度','1750']] },
      { type:'text', text:'冷却方式：随炉' },
    ]);
  });
  it('缺少分隔行时按普通文本处理，不生成表格', () => {
    const body=['| 只是文字 |','| 还是文字 |'].join('\n');
    expect(parseRecordBody(body)).toEqual([{ type:'text', text:'| 只是文字 |\n| 还是文字 |' }]);
  });
  it('列数不足时按表头补空单元格', () => {
    const body=['| A | B | C |','| --- | --- | --- |','| 1 |'].join('\n');
    expect(parseRecordBody(body)).toEqual([{ type:'table', head:['A','B','C'], rows:[['1','','']] }]);
  });
  it('允许冒号对齐写法', () => {
    const body=['| A | B |','|:---|---:|','| 1 | 2 |'].join('\n');
    expect(parseRecordBody(body)[0]).toMatchObject({ type:'table', rows:[['1','2']] });
  });
  it('预览折叠时去掉表格行', () => {
    const body=['开始','| A | B |','| --- | --- |','| 1 | 2 |','结束'].join('\n');
    expect(recordPreview(body)).toBe('开始\n结束');
    expect(recordPreview('| A | B |\n| --- | --- |\n| 1 | 2 |')).toBe('');
  });
});

describe('表格网格的序列化与定位', () => {
  it('formatTable 生成可直接解析的管道表，并转义竖线', () => {
    expect(formatTable({ head:['A','B'], rows:[['1','2']] })).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(formatTable({ head:['a|b'], rows:[] })).toBe('| a\\|b |\n| --- |');
  });
  it('序列化后再解析能还原同样的内容', () => {
    const data={ head:['位置','硬度'], rows:[['边缘','18.9'],['中心','18.4']] };
    expect(parseRecordBody(formatTable(data))[0]).toEqual({ type:'table', ...data });
  });
  it('findTableAt 返回光标所在表格的范围，别处返回 null', () => {
    const text=['说明','| A | B |','| --- | --- |','| 1 | 2 |','结束'].join('\n');
    const found=findTableAt(text,text.indexOf('1 | 2'));
    expect(found).not.toBeNull();
    expect(found!.head).toEqual(['A','B']);
    expect(text.slice(found!.start,found!.end)).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(findTableAt(text,0)).toBeNull();
    expect(findTableAt(text,text.length)).toBeNull();
  });
  it('制表符文本转成表格，去掉行尾空列', () => {
    expect(tableFromPlainText('参数\t值\n温度\t1750\n时间\t8\t')).toEqual({
      head:['参数','值'],
      rows:[['温度','1750'],['时间','8']],
    });
    expect(tableFromPlainText('普通文本')).toBeNull();
    expect(tableFromPlainText('只有一列\n第二行')).toBeNull();
  });
});
