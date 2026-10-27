import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type { Snapshot } from '../src/types';

const db=vi.hoisted(()=>({loadSnapshot:vi.fn(),databasePath:vi.fn(),mutateSnapshot:vi.fn(),deleteImpact:vi.fn()}));
vi.mock('../src/services/database',()=>db);
const backup=vi.hoisted(()=>({autoBackup:vi.fn(),backupStatus:vi.fn(),manualBackup:vi.fn(),restoreBackup:vi.fn(),restoreBackupPath:vi.fn(),pickBackupFile:vi.fn(),chooseBackupDirectory:vi.fn()}));
vi.mock('../src/services/backup',async importOriginal=>({
  ...(await importOriginal<typeof import('../src/services/backup')>()),
  ...backup,
}));
const timed={created_at:'2026-10-01T00:00:00.000Z',updated_at:'2026-10-01T00:00:00.000Z'};
const base:Snapshot={tasks:[],projects:[],samples:[],stages:[],stage_parameters:[],experiments:[]};
const files=[
  {name:'researchos-auto-20261027-163000.db',path:'C:\\数据\\backups\\researchos-auto-20261027-163000.db',bytes:2048},
  {name:'researchos-before-restore-20261026-090000.db',path:'C:\\数据\\backups\\researchos-before-restore-20261026-090000.db',bytes:512},
];
async function open() {
  const user=userEvent.setup(); render(<App/>);
  await screen.findByRole('button',{name:'待办 0'});
  await user.click(screen.getByRole('button',{name:'数据备份与恢复'}));
  return {user,dialog:screen.getByRole('dialog',{name:'数据备份与恢复'})};
}
describe('数据备份与恢复',()=>{
  beforeEach(()=>{
    vi.resetAllMocks();
    db.loadSnapshot.mockResolvedValue(structuredClone(base));
    db.databasePath.mockResolvedValue('E:\\程序\\researchos.db');
    backup.autoBackup.mockResolvedValue(null);
    backup.backupStatus.mockResolvedValue({directory:'C:\\数据\\backups',backups:structuredClone(files)});
  });

  it('展示数据库位置、当前内容与自动备份列表',async()=>{
    const {dialog}=await open();
    expect(within(dialog).getByText('E:\\程序\\researchos.db')).toBeInTheDocument();
    expect(within(dialog).getByText(/任务 0 · 项目 0/)).toBeInTheDocument();
    expect(within(dialog).getByText('C:\\数据\\backups')).toBeInTheDocument();
    expect(within(dialog).getByText('自动备份 2026-10-27 16:30')).toBeInTheDocument();
    expect(within(dialog).getByText('恢复前保存 2026-10-26 09:00')).toBeInTheDocument();
    expect(within(dialog).getByText('2 KB')).toBeInTheDocument();
    expect(within(dialog).getByText('512 B')).toBeInTheDocument();
  });

  it('可以更改备份目录，并把已有备份一起移动过去',async()=>{
    backup.backupStatus
      .mockResolvedValueOnce({directory:'C:\\数据\\backups',backups:structuredClone(files)})
      .mockResolvedValue({directory:'D:\\备份盘\\ResearchOS',backups:structuredClone(files)});
    backup.chooseBackupDirectory.mockResolvedValue('D:\\备份盘\\ResearchOS');
    const {user,dialog}=await open();
    expect(within(dialog).getByText('C:\\数据\\backups')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button',{name:'更改…'}));
    await waitFor(()=>expect(backup.chooseBackupDirectory).toHaveBeenCalledTimes(1));
    expect(await within(dialog).findByRole('status')).toHaveTextContent('备份目录已改为 D:\\备份盘\\ResearchOS');
    expect(within(dialog).getByText('D:\\备份盘\\ResearchOS')).toBeInTheDocument();
    expect(within(dialog).queryByText(/同一块硬盘/)).not.toBeInTheDocument();
  });

  it('取消选择备份目录时不改动当前目录',async()=>{
    backup.chooseBackupDirectory.mockResolvedValue(null);
    const {user,dialog}=await open();
    await user.click(within(dialog).getByRole('button',{name:'更改…'}));
    await waitFor(()=>expect(backup.chooseBackupDirectory).toHaveBeenCalledTimes(1));
    expect(within(dialog).queryByRole('status')).not.toBeInTheDocument();
    expect(within(dialog).getByText('C:\\数据\\backups')).toBeInTheDocument();
  });

  it('备份目录与数据库同盘时给出提示',async()=>{
    db.databasePath.mockResolvedValue('C:\\程序\\researchos.db');
    backup.backupStatus.mockResolvedValue({directory:'C:\\数据\\backups',backups:[]});
    const {dialog}=await open();
    expect(within(dialog).getByText(/同一块硬盘/)).toBeInTheDocument();
  });

  it('底部「关闭」按钮可以直接退出对话框',async()=>{
    const {user,dialog}=await open();
    expect(within(dialog).getByRole('button',{name:'关闭'})).toBeEnabled();
    await user.click(within(dialog).getByRole('button',{name:'关闭'}));
    expect(screen.queryByRole('dialog',{name:'数据备份与恢复'})).not.toBeInTheDocument();
    expect(screen.getByRole('button',{name:'待办 0'})).toBeInTheDocument();
  });

  it('备份到文件成功后显示保存路径，列表立刻出现刚做的手动备份',async()=>{
    backup.manualBackup.mockResolvedValue('C:\\数据\\backups\\researchos-backup-20261027-170000.db');
    backup.backupStatus
      .mockResolvedValueOnce({directory:'C:\\数据\\backups',backups:structuredClone(files)})
      .mockResolvedValue({directory:'C:\\数据\\backups',backups:[
        {name:'researchos-backup-20261027-170000.db',path:'C:\\数据\\backups\\researchos-backup-20261027-170000.db',bytes:4096},
        ...structuredClone(files),
      ]});
    const {user,dialog}=await open();
    await user.click(within(dialog).getByRole('button',{name:'备份到文件…'}));
    await waitFor(()=>expect(backup.manualBackup).toHaveBeenCalledTimes(1));
    expect(await within(dialog).findByRole('status')).toHaveTextContent('已备份到 C:\\数据\\backups');
    expect(backup.backupStatus).toHaveBeenCalledTimes(2);
    expect(await within(dialog).findByText('手动备份 2026-10-27 17:00')).toBeInTheDocument();
    expect(within(dialog).getByRole('button',{name:'恢复手动备份 2026-10-27 17:00'})).toBeEnabled();
  });

  it('恢复前展示覆盖风险，成功后弹出可关闭的「恢复完成」窗口',async()=>{
    backup.restoreBackup.mockResolvedValue({
      snapshot:{...base,experiments:[{...timed,id:'restored',title:'恢复出来的记录',record_date:'2026-10-20',record_time:'10:00',category:'',description:''}]},
      safety:'C:\\数据\\backups\\researchos-before-restore-20261027-170100.db',
    });
    const {user,dialog}=await open();
    await user.click(within(dialog).getByRole('button',{name:'恢复自动备份 2026-10-27 16:30'}));
    expect(within(dialog).getByText(/覆盖当前数据库/)).toBeInTheDocument();
    expect(within(dialog).getByText(/恢复前会自动把当前数据库另存/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button',{name:'确认恢复'}));
    await waitFor(()=>expect(backup.restoreBackup).toHaveBeenCalledWith('researchos-auto-20261027-163000.db'));
    const done=await screen.findByRole('dialog',{name:'恢复完成'});
    expect(done).toHaveTextContent('已恢复「自动备份 2026-10-27 16:30」');
    expect(done).toHaveTextContent('C:\\数据\\backups\\researchos-before-restore-20261027-170100.db');
    expect(screen.queryByRole('dialog',{name:'数据备份与恢复'})).not.toBeInTheDocument();
    await user.click(within(done).getByRole('button',{name:'关闭'}));
    expect(screen.queryByRole('dialog',{name:'恢复完成'})).not.toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:'记录'}));
    expect(screen.getByRole('button',{name:'恢复出来的记录'})).toBeInTheDocument();
  });

  it('取消确认不写入数据库，恢复失败保留对话框并显示原因',async()=>{
    backup.restoreBackup.mockRejectedValue(new Error('备份文件校验失败：数据库损坏'));
    const {user,dialog}=await open();
    await user.click(within(dialog).getByRole('button',{name:'恢复自动备份 2026-10-27 16:30'}));
    await user.click(within(dialog).getByRole('button',{name:'取消'}));
    expect(backup.restoreBackup).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button',{name:'恢复自动备份 2026-10-27 16:30'}));
    await user.click(within(dialog).getByRole('button',{name:'确认恢复'}));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('数据库损坏');
    expect(backup.restoreBackup).toHaveBeenCalledTimes(1);
  });

  it('「从文件恢复…」直接打开文件选择窗口，选完再确认',async()=>{
    backup.pickBackupFile.mockResolvedValue('D:\\外部\\我的备份.db');
    backup.restoreBackupPath.mockResolvedValue({snapshot:structuredClone(base),safety:'C:\\数据\\backups\\researchos-before-restore-20261027-170200.db'});
    const {user,dialog}=await open();
    await user.click(within(dialog).getByRole('button',{name:'从文件恢复…'}));
    await waitFor(()=>expect(backup.pickBackupFile).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByText(/将用「我的备份\.db」覆盖当前数据库/)).toBeInTheDocument();
    expect(within(dialog).getByText('D:\\外部\\我的备份.db')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button',{name:'确认恢复'}));
    await waitFor(()=>expect(backup.restoreBackupPath).toHaveBeenCalledWith('D:\\外部\\我的备份.db'));
    expect(await screen.findByRole('dialog',{name:'恢复完成'})).toBeInTheDocument();
  });

  it('取消文件选择时不进入确认',async()=>{
    backup.pickBackupFile.mockResolvedValue(null);
    const {user,dialog}=await open();
    await user.click(within(dialog).getByRole('button',{name:'从文件恢复…'}));
    await waitFor(()=>expect(backup.pickBackupFile).toHaveBeenCalledTimes(1));
    expect(within(dialog).queryByText(/覆盖当前数据库/)).not.toBeInTheDocument();
    expect(backup.restoreBackupPath).not.toHaveBeenCalled();
  });

  it('自动备份失败时页头提示，点开可看到原因',async()=>{
    backup.autoBackup.mockRejectedValue(new Error('备份目录不可写'));
    const user=userEvent.setup(); render(<App/>);
    await screen.findByRole('button',{name:'待办 0'});
    const failed=await screen.findByRole('button',{name:'数据备份与恢复'});
    await waitFor(()=>expect(failed).toHaveTextContent('备份失败'));
    expect(failed).toHaveAttribute('title','备份目录不可写');
    await user.click(failed);
    expect(await screen.findByRole('dialog',{name:'数据备份与恢复'})).toBeInTheDocument();
  });
});
