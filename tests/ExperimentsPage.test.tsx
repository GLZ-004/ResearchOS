import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import App from '../src/App';
import type { Experiment, Snapshot } from '../src/types';
import { monthLabel, parseDate, todayString } from '../src/services/experiments';

const db=vi.hoisted(()=>({loadSnapshot:vi.fn(),mutateSnapshot:vi.fn(),deleteImpact:vi.fn()}));
vi.mock('../src/services/database',()=>db);
const timed={created_at:'2026-10-01T00:00:00.000Z',updated_at:'2026-10-01T00:00:00.000Z'};
const base:Snapshot={tasks:[],projects:[],samples:[],stages:[],stage_parameters:[],experiments:[]};
function record(overrides:Partial<Experiment> & Pick<Experiment,'id'>):Experiment {
  return {...timed,title:'样品烧结',record_date:'2026-10-15',record_time:'19:00',category:'合成',description:'',...overrides};
}
async function open(experiments:Experiment[]=[]) {
  db.loadSnapshot.mockResolvedValue({...base,experiments});
  const user=userEvent.setup(); render(<App/>);
  await screen.findByRole('button',{name:'待办 0'});
  await user.click(screen.getByRole('button',{name:'记录'}));
  return user;
}

describe('实验记录页',()=>{
  beforeEach(()=>{
    vi.resetAllMocks();
    db.loadSnapshot.mockResolvedValue(structuredClone(base));
    db.mutateSnapshot.mockResolvedValue(structuredClone(base));
    db.deleteImpact.mockResolvedValue({samples:0,stages:0,stage_parameters:0});
  });

  it('列表按月倒序分组，显示时间与类型，展开后显示完整正文',async()=>{
    const user=await open([
      record({id:'r1',description:'第一行\n第二行'}),
      record({id:'r2',title:'球磨',record_date:'2026-10-03',record_time:'09:30',category:'测试'}),
      record({id:'r3',title:'上月记录',record_date:'2026-09-28',record_time:'08:00'}),
    ]);
    const regions=screen.getAllByRole('region').map(region=>region.getAttribute('aria-label'));
    expect(regions).toEqual(['2026 年 10 月','2026 年 9 月']);
    expect(screen.getByText('19:00')).toBeInTheDocument();
    expect(screen.getByText('09:30')).toBeInTheDocument();
    const title=screen.getByRole('button',{name:'样品烧结'});
    expect(title).toHaveAttribute('aria-expanded','false');
    await user.click(title);
    expect(title).toHaveAttribute('aria-expanded','true');
    expect(screen.getByText(/第一行/)).toHaveClass('record-note');
    await user.click(screen.getByRole('button',{name:/2026 年 10 月/}));
    expect(screen.queryByText('19:00')).not.toBeInTheDocument();
  });

  it('空记录显示空状态和新建入口',async()=>{
    await open();
    expect(screen.getByText('还没有实验记录')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'+ 新建记录'})).toBeEnabled();
  });

  it('新建记录提交标题、日期、时间与类型，并在列表中显示',async()=>{
    db.mutateSnapshot.mockImplementation((changes:unknown)=>{const change=changes as {id:string;record:Record<string,string>}[];
      return Promise.resolve({...base,experiments:[{...timed,...change[0].record,id:change[0].id}]});});
    const user=await open();
    await user.click(screen.getByRole('button',{name:'+ 新建记录'}));
    const dialog=screen.getByRole('dialog',{name:'新建记录'});
    await user.type(within(dialog).getByLabelText('标题'),'SPS 烧结');
    fireEvent.change(within(dialog).getByLabelText('日期'),{target:{value:'2026-10-20'}});
    fireEvent.change(within(dialog).getByLabelText('时间'),{target:{value:'19:00'}});
    await user.click(within(dialog).getByRole('button',{name:'合成'}));
    expect(within(dialog).getByRole('button',{name:'合成'})).toHaveAttribute('aria-pressed','true');
    await user.click(within(dialog).getByRole('button',{name:'创建记录'}));
    await waitFor(()=>expect(db.mutateSnapshot).toHaveBeenCalledTimes(1));
    expect(db.mutateSnapshot.mock.calls[0][0]).toEqual([{operation:'create',id:expect.any(String),record:{
      entity:'experiment',title:'SPS 烧结',record_date:'2026-10-20',record_time:'19:00',category:'合成',description:'',
    }}]);
    expect(await screen.findByRole('button',{name:'SPS 烧结'})).toBeInTheDocument();
    expect(screen.getByText('2026 年 10 月')).toBeInTheDocument();
  });

  it('标题为空时提示且不写数据库',async()=>{
    const user=await open();
    await user.click(screen.getByRole('button',{name:'+ 新建记录'}));
    await user.click(screen.getByRole('button',{name:'创建记录'}));
    expect(screen.getByRole('alert')).toHaveTextContent('标题不能为空');
    expect(db.mutateSnapshot).not.toHaveBeenCalled();
  });

  it('复制记录预填原内容，日期改为今天，保存时提交新的日期',async()=>{
    const user=await open([record({id:'r1',title:'样品烧结',description:'保持原样'})]);
    await user.click(screen.getByRole('button',{name:'记录操作：样品烧结'}));
    await user.click(screen.getByRole('menuitem',{name:'复制到今天的日期'}));
    const dialog=screen.getByRole('dialog',{name:'新建记录'});
    expect(within(dialog).getByLabelText('标题')).toHaveValue('样品烧结');
    expect(within(dialog).getByLabelText('时间')).toHaveValue('19:00');
    expect(within(dialog).getByLabelText('日期')).toHaveValue(todayString());
    expect(within(dialog).getByLabelText('类型')).toHaveValue('合成');
    await user.click(within(dialog).getByRole('button',{name:'创建记录'}));
    await waitFor(()=>expect(db.mutateSnapshot).toHaveBeenCalledTimes(1));
    expect(db.mutateSnapshot.mock.calls[0][0][0]).toMatchObject({operation:'create',record:{
      title:'样品烧结',record_date:todayString(),record_time:'19:00',category:'合成',description:'保持原样',
    }});
  });

  it('删除需要确认，取消不写数据库',async()=>{
    const user=await open([record({id:'r1',title:'待删记录'})]);
    await user.click(screen.getByRole('button',{name:'记录操作：待删记录'}));
    await user.click(screen.getByRole('menuitem',{name:'删除记录'}));
    let dialog=screen.getByRole('dialog',{name:'删除记录'});
    expect(within(dialog).getByText(/确定删除「待删记录」/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button',{name:'取消'}));
    expect(db.mutateSnapshot).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button',{name:'记录操作：待删记录'}));
    await user.click(screen.getByRole('menuitem',{name:'删除记录'}));
    dialog=screen.getByRole('dialog',{name:'删除记录'});
    await user.click(within(dialog).getByRole('button',{name:'确认删除'}));
    await waitFor(()=>expect(db.mutateSnapshot).toHaveBeenCalledWith([{operation:'delete',entity:'experiment',id:'r1',confirmed:true}]));
  });

  it('跨年切月、选择相邻月及返回列表后不会误用旧日期',async()=>{
    vi.useFakeTimers({toFake:['Date'],now:new Date(2026,11,12,12)});
    onTestFinished(()=>{vi.useRealTimers();});
    const user=await open();
    const press=(name:string)=>user.click(screen.getByRole('button',{name}));
    await press('日历');
    await press('12 月 8 日，0 条记录');
    await press('下个月');
    expect(screen.queryByRole('region',{name:'2026-12-08 的实验记录'})).toBeNull();
    await press('+ 今天新建 · 2026-12-12');
    expect(screen.getByLabelText('日期')).toHaveValue('2026-12-12');
    await user.keyboard('{Escape}');
    await press('12 月 30 日，0 条记录');
    expect(screen.getByRole('button',{name:'2026 年 12 月'})).toBeVisible();
    await press('样品');await press('记录');
    await press('+ 在 2026-12-30 新建');
    expect(screen.getByLabelText('日期')).toHaveValue('2026-12-30');
    await user.keyboard('{Escape}');
    await press('列表');
    await press('+ 新建记录');
    expect(screen.getByLabelText('日期')).toHaveValue('2026-12-12');
  });

  it('日历视图区分有记录的日期与今天，并可查看当天记录',async()=>{
    const today=todayString();
    const { month }=parseDate(today);
    const user=await open([
      record({id:'r1',title:'今日上午',record_date:today,record_time:'09:00'}),
      record({id:'r2',title:'今日晚班',record_date:today,record_time:'19:00'}),
    ]);
    await user.click(screen.getByRole('button',{name:'日历'}));
    const cell=screen.getByRole('button',{name:`${month+1} 月 ${Number(today.slice(8,10))} 日，2 条记录`});
    expect(cell).toHaveAttribute('data-has-records','true');
    expect(cell).toHaveAttribute('data-today','true');
    expect(cell).toHaveAttribute('data-selected','false');
    expect(screen.getByText('今日上午')).toBeInTheDocument();
    await user.click(cell);
    expect(cell).toHaveAttribute('data-selected','true');
    const panel=screen.getByRole('region',{name:`${today} 的实验记录`});
    expect(within(panel).getByText('今日上午')).toBeInTheDocument();
    expect(within(panel).getByText('2 条',{exact:false})).toBeInTheDocument();
  });

  it('日历切到上个月与回到今天，并可按选中日期新建',async()=>{
    const today=todayString();
    const { year, month }=parseDate(today);
    const user=await open();
    await user.click(screen.getByRole('button',{name:'日历'}));
    expect(screen.getByRole('button',{name:monthLabel(`${year}-${String(month+1).padStart(2,'0')}`)})).toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:'上个月'}));
    const previous=new Date(year,month-1,1);
    expect(screen.getByRole('button',{name:monthLabel(`${previous.getFullYear()}-${String(previous.getMonth()+1).padStart(2,'0')}`)})).toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:'今天'}));
    expect(screen.getByRole('button',{name:monthLabel(`${year}-${String(month+1).padStart(2,'0')}`)})).toBeInTheDocument();
    const cell=screen.getByRole('button',{name:`${month+1} 月 ${Number(today.slice(8,10))} 日，0 条记录`});
    await user.click(cell);
    const panel=screen.getByRole('region',{name:`${today} 的实验记录`});
    await user.click(within(panel).getByRole('button',{name:'在这天新建记录'}));
    expect(screen.getByLabelText('日期')).toHaveValue(today);
  });

  it('年月选择器直接跳到几年前的月份，并标出有记录的月份',async()=>{
    vi.useFakeTimers({toFake:['Date'],now:new Date(2026,9,15,12)});
    onTestFinished(()=>{vi.useRealTimers();});
    const user=await open([
      record({id:'old',title:'2019 年的记录',record_date:'2019-03-05',record_time:'10:30'}),
      record({id:'now',record_date:'2026-10-15'}),
    ]);
    await user.click(screen.getByRole('button',{name:'日历'}));
    await user.click(screen.getByRole('button',{name:'2026 年 10 月'}));
    const picker=screen.getByRole('dialog',{name:'选择月份'});
    await user.selectOptions(within(picker).getByLabelText('年份'),'2019');
    const march=within(picker).getByRole('button',{name:'3 月'});
    expect(march).toHaveAttribute('data-has-records','true');
    expect(within(picker).getByRole('button',{name:'4 月'})).toHaveAttribute('data-has-records','false');
    await user.click(march);
    expect(screen.getByRole('button',{name:'2019 年 3 月'})).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'3 月 5 日，1 条记录'})).toHaveAttribute('data-has-records','true');
  });

  it('选择器可用上一年、下一年按钮调整年份，并回到今天',async()=>{
    const today=todayString();
    const { year, month }=parseDate(today);
    const user=await open([record({id:'r1',record_date:'2020-06-01',record_time:'08:00'})]);
    await user.click(screen.getByRole('button',{name:'日历'}));
    await user.click(screen.getByRole('button',{name:`${year} 年 ${month+1} 月`}));
    const picker=screen.getByRole('dialog',{name:'选择月份'});
    await user.click(within(picker).getByRole('button',{name:'上一年'}));
    await user.click(within(picker).getByRole('button',{name:'上一年'}));
    expect(within(picker).getByLabelText('年份')).toHaveValue(String(year-2));
    await user.click(within(picker).getByRole('button',{name:'6 月'}));
    expect(screen.getByRole('button',{name:`${year-2} 年 6 月`})).toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:`${year-2} 年 6 月`}));
    await user.click(within(screen.getByRole('dialog',{name:'选择月份'})).getByRole('button',{name:'回到今天'}));
    expect(screen.getByRole('button',{name:`${year} 年 ${month+1} 月`})).toBeInTheDocument();
  });

  it('跳到别的月份会清空不属于该月的选中日期',async()=>{
    vi.useFakeTimers({toFake:['Date'],now:new Date(2026,9,15,12)});
    onTestFinished(()=>{vi.useRealTimers();});
    const user=await open([record({id:'r1',record_date:'2026-10-15'})]);
    await user.click(screen.getByRole('button',{name:'日历'}));
    await user.click(screen.getByRole('button',{name:'10 月 15 日，1 条记录'}));
    expect(screen.getByRole('region',{name:'2026-10-15 的实验记录'})).toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:'2026 年 10 月'}));
    const picker=screen.getByRole('dialog',{name:'选择月份'});
    await user.click(within(picker).getByRole('button',{name:'9 月'}));
    expect(screen.queryByRole('region',{name:'2026-10-15 的实验记录'})).not.toBeInTheDocument();
  });

  it('正文里的表格在展开后渲染成表格，折叠时只显示文字预览',async()=>{
    const user=await open([record({id:'r1',title:'烧结记录',description:'结果如下\n| 参数 | 值 |\n| --- | --- |\n| 温度 | 1750 ℃ |'})]);
    expect(screen.getByText('结果如下')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:'烧结记录'}));
    const table=screen.getByRole('table');
    expect(within(table).getByRole('columnheader',{name:'参数'})).toBeInTheDocument();
    expect(within(table).getByRole('cell',{name:'1750 ℃'})).toBeInTheDocument();
  });

  it('用网格弹窗填表格，不写管道语法',async()=>{
    const user=await open();
    await user.click(screen.getByRole('button',{name:'+ 新建记录'}));
    const dialog=screen.getByRole('dialog',{name:'新建记录'});
    await user.click(within(dialog).getByRole('button',{name:'插入表格'}));
    const grid=screen.getByRole('dialog',{name:'插入表格'});
    expect(within(grid).getByLabelText('表头 1')).toHaveValue('项目');
    await user.type(within(grid).getByLabelText('第 1 行第 1 列'),'烧结');
    await user.type(within(grid).getByLabelText('第 1 行第 2 列'),'1750 ℃');
    await user.click(within(grid).getByRole('button',{name:'+ 行'}));
    await user.type(within(grid).getByLabelText('第 3 行第 1 列'),'冷却');
    await user.click(within(grid).getByRole('button',{name:'插入表格'}));
    const body=(within(dialog).getByLabelText('正文') as HTMLTextAreaElement).value;
    expect(body).toContain('| 项目 | 值 | 备注 |');
    expect(body).toContain('| 烧结 | 1750 ℃ |  |');
    expect(body).toContain('| 冷却 |  |  |');
    expect(screen.queryByRole('dialog',{name:'插入表格'})).not.toBeInTheDocument();
  });

  it('光标在表格里时可以打开网格改内容并替换原表格',async()=>{
    const user=await open([record({id:'r1',title:'烧结记录',description:'| 参数 | 值 |\n| --- | --- |\n| 温度 | 1750 |'})]);
    await user.click(screen.getByRole('button',{name:'记录操作：烧结记录'}));
    await user.click(screen.getByRole('menuitem',{name:'编辑'}));
    const dialog=screen.getByRole('dialog',{name:'编辑记录'});
    const body=within(dialog).getByLabelText('正文') as HTMLTextAreaElement;
    body.setSelectionRange(body.value.indexOf('1750'),body.value.indexOf('1750'));
    fireEvent.select(body);
    await user.click(within(dialog).getByRole('button',{name:'编辑表格'}));
    const grid=screen.getByRole('dialog',{name:'编辑表格'});
    expect(within(grid).getByLabelText('第 1 行第 2 列')).toHaveValue('1750');
    await user.clear(within(grid).getByLabelText('第 1 行第 2 列'));
    await user.type(within(grid).getByLabelText('第 1 行第 2 列'),'1800');
    await user.click(within(grid).getByRole('button',{name:'保存表格'}));
    expect((within(dialog).getByLabelText('正文') as HTMLTextAreaElement).value).toContain('| 温度 | 1800 |');
    expect((within(dialog).getByLabelText('正文') as HTMLTextAreaElement).value.match(/\| 参数 \| 值 \|/g)).toHaveLength(1);
  });

  it('从 Excel 复制的制表符文本粘贴后直接变成表格',async()=>{
    const user=await open();
    await user.click(screen.getByRole('button',{name:'+ 新建记录'}));
    const dialog=screen.getByRole('dialog',{name:'新建记录'});
    const body=within(dialog).getByLabelText('正文');
    fireEvent.paste(body,{clipboardData:{getData:()=>'参数\t值\n温度\t1750\n时间\t8 min'}});
    const text=(body as HTMLTextAreaElement).value;
    expect(text).toContain('| 参数 | 值 |');
    expect(text).toContain('| 温度 | 1750 |');
    expect(text).toContain('| 时间 | 8 min |');
  });

  it('保存期间锁定重复提交与页面切换，失败时保留输入',async()=>{
    let resolve!:(value:Snapshot)=>void;
    db.mutateSnapshot.mockImplementation(()=>new Promise<Snapshot>(done=>{resolve=done;}));
    const user=await open();
    await user.click(screen.getByRole('button',{name:'+ 新建记录'}));
    const dialog=screen.getByRole('dialog',{name:'新建记录'});
    await user.type(within(dialog).getByLabelText('标题'),'慢保存');
    await user.click(within(dialog).getByRole('button',{name:'创建记录'}));
    expect(within(dialog).getByRole('button',{name:'保存中…'})).toBeDisabled();
    expect(screen.getByRole('button',{name:'任务'})).toBeDisabled();
    resolve({...base,experiments:[record({id:'saved',title:'慢保存'})]});
    await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button',{name:'慢保存'})).toBeInTheDocument();
  });

  it('保存失败显示错误并保留输入，可重试',async()=>{
    db.mutateSnapshot.mockRejectedValueOnce(new Error('磁盘不可写'));
    const user=await open();
    await user.click(screen.getByRole('button',{name:'+ 新建记录'}));
    const dialog=screen.getByRole('dialog',{name:'新建记录'});
    await user.type(within(dialog).getByLabelText('标题'),'重试记录');
    await user.click(within(dialog).getByRole('button',{name:'创建记录'}));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('磁盘不可写');
    expect(within(dialog).getByLabelText('标题')).toHaveValue('重试记录');
    db.mutateSnapshot.mockResolvedValue({...base,experiments:[record({id:'retry',title:'重试记录'})]});
    await user.click(within(dialog).getByRole('button',{name:'创建记录'}));
    await waitFor(()=>expect(db.mutateSnapshot).toHaveBeenCalledTimes(2));
  });
});
