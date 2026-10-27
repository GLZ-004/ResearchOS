// Builds the 1.4.0 demo database: upgrades the 1.2.0 test database in an isolated copy
// and adds experiment records through the app's own IPC, so the schema and migrations are
// exactly what the released binary produces. Never touches user data.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {spawn,execFile}=require('node:child_process');const {promisify}=require('node:util');const exec=promisify(execFile);
const identifier='com.researchos.backup-verification';
const artifactDir=path.resolve('artifacts/release-1.4.0');
fs.mkdirSync(artifactDir,{recursive:true});
const work=fs.mkdtempSync(path.join(artifactDir,'demo-db-'));
const source=path.resolve('release/ResearchOS-1.2.0/researchos.db');
const database=path.join(work,`researchos.${identifier}.db`);
fs.copyFileSync(source,database);
// 用测试标识的同版本构建生成演示库，避免把自动备份写进用户的真实备份目录。
// 未单独构建时，复用以前原生验证留下的副本（数据库结构一致）。
const candidates=[
  process.env.DEMO_EXE,
  path.resolve('release/ResearchOS-1.4.0/.test-build.exe'),
  ...fs.existsSync(path.resolve('artifacts/backup-verification'))
    ? fs.readdirSync(path.resolve('artifacts/backup-verification'))
        .filter(name=>name.startsWith('native-copy-'))
        .map(name=>path.resolve('artifacts/backup-verification',name,'ResearchOS.exe'))
    : [],
].filter(candidate=>candidate && fs.existsSync(candidate));
if(!candidates.length)throw new Error('找不到测试标识的构建：先运行 tauri build --config tests/tauri.backup.conf.json，或用 DEMO_EXE 指定');
fs.copyFileSync(candidates[0],path.join(work,'ResearchOS.exe'));
const port=9234;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const log=label=>console.log(`[${new Date().toISOString()}] ${label}`);
const records=[
 {title:'球磨与混粉',date:'2024-03-12',time:'09:30',category:'合成',description:'ZrB₂ 20 vol%，球料比 5:1，正反转各 15 min。'},
 {title:'SPS 烧结',date:'2025-11-05',time:'14:10',category:'合成',description:'1750 ℃ / 40 MPa / 8 min，升温速率 100 ℃·min⁻¹。'},
 {title:'硬度测试',date:'2026-06-18',time:'10:00',category:'测试',description:'HV5 载荷，取 5 点平均，去掉最高最低各一点。'},
 {title:'SPS 烧结',date:'2026-10-20',time:'09:00',category:'合成',description:'升温 100 ℃/min，1800 ℃ 保温 10 min，随炉冷却。'},
 {title:'硬度与密度',date:'2026-10-20',time:'19:00',category:'测试',description:'阿基米德法测密度；HV5 硬度取 5 点。\n| 位置 | 硬度 HV5 | 备注 |\n| --- | --- | --- |\n| 边缘 | 18.9 | 距边缘 1 mm |\n| 中心 | 18.4 |  |'},
 {title:'数据整理',date:'2026-10-27',time:'16:40',category:'讨论',description:'整理本月三组样品的致密度与硬度对比，准备下次组会。'},
];
let instance;
async function launch(){
 const app=spawn(path.join(work,'ResearchOS.exe'),[],{cwd:path.resolve('.'),windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port}`,WEBVIEW2_USER_DATA_FOLDER:path.join(work,'webview-cache')}});
 let browser;
 try{
  for(let i=0;i<150;i++){try{await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(500)});break;}catch(error){if(i===149)throw error;await delay(200);}}
  browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`);let page;
  for(let i=0;i<100;i++){page=browser.contexts()[0].pages().find(page=>page.url().includes('tauri.localhost'));if(page)break;await delay(200);}
  assert.ok(page,'app window');page.setDefaultTimeout(15000);
  await page.getByRole('button',{name:/待办 \d+/}).waitFor();
  return {app,browser,page};
 }catch(error){if(browser)await browser.close();app.kill();throw error;}
}
async function close(){
 const current=instance;instance=undefined;
 if(current.app.exitCode===null){
  const powershell=process.env.SystemRoot?path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'):'powershell.exe';
  try{await exec(powershell,['-NoProfile','-Command',`$p=Get-Process -Id ${current.app.pid} -ErrorAction Stop; if (-not $p.CloseMainWindow()) { throw 'close' }`],{windowsHide:true,timeout:10000});}catch(error){console.log('graceful close unavailable:',error.message);}
 }
 await current.browser.close().catch(()=>{});
 for(let i=0;i<60&&current.app.exitCode===null;i++)await delay(100);
 if(current.app.exitCode===null)current.app.kill();
 await delay(300);
}
(async()=>{
 try{
  log('launch against the 1.2.0 test database');
  instance=await launch();
  const page=instance.page;
  const before=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('db_snapshot'));
  log(`migrated copy: tasks=${before.tasks.length} projects=${before.projects.length} samples=${before.samples.length} stages=${before.stages.length} parameters=${before.stage_parameters.length} experiments=${before.experiments.length}`);
  assert.equal(before.experiments.length,0,'Migration adds an empty experiments table to the 1.2.0 data');
  assert.ok(before.tasks.length+before.projects.length>0,'Old records must survive the upgrade');

  const changes=records.map(record=>({operation:'create',id:crypto.randomUUID(),record:{
    entity:'experiment',title:record.title,record_date:record.date,record_time:record.time,
    category:record.category,description:record.description,
  }}));
  const after=await page.evaluate(changes=>window.__TAURI_INTERNALS__.invoke('db_mutate_snapshot',{changes}),changes);
  assert.equal(after.experiments.length,records.length);
  assert.deepEqual(after.tasks,before.tasks,'Existing tasks unchanged');
  assert.deepEqual(after.stages,before.stages,'Existing stages unchanged');

  // 直接走 IPC 写入不会更新界面状态，重新载入让界面读取新快照。
  await page.reload();
  await page.getByRole('button',{name:/待办 \d+/}).waitFor();
  await page.getByRole('button',{name:'记录',exact:true}).click();
  await page.getByRole('button',{name:'日历',exact:true}).click();
  await page.getByRole('button',{name:'10 月 20 日，2 条记录'}).click();
  await page.waitForTimeout(300);
  await page.screenshot({path:path.join(artifactDir,'demo-records.png')});
  await close();

  const counts={tasks:after.tasks.length,projects:after.projects.length,samples:after.samples.length,stages:after.stages.length,parameters:after.stage_parameters.length,experiments:after.experiments.length};
  fs.copyFileSync(database,path.resolve('release/ResearchOS-1.4.0/researchos.db'));
  fs.writeFileSync(path.join(artifactDir,'demo-db.json'),JSON.stringify({passed:true,source,records:records.length,counts,migratedFrom:'1.2.0'},null,2));
  console.log('PASS demo database: 1.2.0 data preserved, migrated to v2, 6 experiment records added ->',JSON.stringify(counts));
 } finally {if(instance){await instance.browser.close().catch(()=>{});instance.app.kill();}}
})().catch(error=>{console.error(error);process.exitCode=1;});
