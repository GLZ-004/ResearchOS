// Native verification for backups and the calendar month picker.
// Runs only on an isolated COPY of the built EXE with a dedicated test identifier,
// so neither the user database nor the user backup directory is touched.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {spawn,execFile}=require('node:child_process');const {promisify}=require('node:util');const exec=promisify(execFile);
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const identifier='com.researchos.backup-verification';
const artifactDir=path.resolve('artifacts/backup-verification');
fs.mkdirSync(artifactDir,{recursive:true});
const folder=fs.mkdtempSync(path.join(artifactDir,'native-copy-'));
fs.copyFileSync(path.join('src-tauri/target/release/researchos.exe'),path.join(folder,'ResearchOS.exe'));
const databaseFile=path.join(folder,`researchos.${identifier}.db`);
const port=9232;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const log=label=>console.log(`[${new Date().toISOString()}] ${label}`);
const today=new Date();
const pad=value=>String(value).padStart(2,'0');
const todayText=`${today.getFullYear()}-${pad(today.getMonth()+1)}-${pad(today.getDate())}`;
const todayMonth=`${today.getFullYear()} 年 ${today.getMonth()+1} 月`;
setTimeout(()=>{console.error('TIMEOUT: native backup verification exceeded 300 s');process.exit(2);},300000).unref();
let instance;
async function launch(){
 const app=spawn(path.join(folder,'ResearchOS.exe'),[],{cwd:path.resolve('.'),windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port}`,WEBVIEW2_USER_DATA_FOLDER:path.join(folder,'webview-test-cache')}});
 let browser;
 try {
  for(let i=0;i<150;i++){try {await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(500)});break;}catch(error){if(i===149)throw error;await delay(200);}}
  browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`);let page;
  for(let i=0;i<100;i++){page=browser.contexts()[0].pages().find(page=>page.url().includes('tauri.localhost'));if(page)break;await delay(200);}
  assert.ok(page,'Production UI uses built-in assets');page.setDefaultTimeout(15000);
  await page.getByRole('button',{name:/待办 \d+/}).waitFor();
  assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|version')),version);
  assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')),identifier);
  const database=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('db_initialize'));
  assert.equal(path.normalize(database),databaseFile,'Database stays beside the isolated EXE');
  return {app,browser,page};
 }catch(error){if(browser)await browser.close();app.kill();throw error;}
}
async function close(){
 const current=instance;instance=undefined;
 if(current.app.exitCode===null){
  const powershell=process.env.SystemRoot?path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'):'powershell.exe';
  try{await exec(powershell,['-NoProfile','-Command',`$p=Get-Process -Id ${current.app.pid} -ErrorAction Stop; if (-not $p.CloseMainWindow()) { throw 'Could not close isolated test window' }`],{windowsHide:true,timeout:10000});}
  catch(error){console.log('graceful close unavailable:',error.message);}
 }
 await current.browser.close().catch(()=>{});
 for(let i=0;i<60&&current.app.exitCode===null;i++)await delay(100);
 if(current.app.exitCode===null)current.app.kill();
 await delay(300);
}
const invoke=(command,args)=>instance.page.evaluate(([command,args])=>window.__TAURI_INTERNALS__.invoke(command,args),[command,args]);
async function createRecord({title,time}){
 const page=instance.page;
 await page.getByRole('button',{name:'+ 新建记录',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'新建记录'});
 await dialog.getByLabel('标题').fill(title);
 await dialog.getByLabel('日期').fill(todayText);
 await dialog.getByLabel('时间').fill(time);
 await dialog.getByRole('button',{name:'合成',exact:true}).click();
 await dialog.getByRole('button',{name:'创建记录',exact:true}).click();
 await dialog.waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.querySelector('.records-page')?.getAttribute('aria-busy')==='false');
}
async function openBackupDialog(){
 const page=instance.page;
 await page.getByRole('button',{name:'数据备份与恢复',exact:true}).click();
 return page.getByRole('dialog',{name:'数据备份与恢复'});
}
(async()=>{
 try {
  log('launch');
  instance=await launch();
  const page=instance.page;
  assert.equal(fs.existsSync(databaseFile),true,'Fresh isolated database created beside the EXE');
  assert.equal((await invoke('db_snapshot')).experiments.length,0);

  log('wait for automatic backup');
  let status=null;
  for(let i=0;i<100;i++){
   status=await invoke('backup_list');
   if(status.backups.length>0)break;
   await delay(200);
  }
  assert.ok(status.backups.length>0,'Startup should create the first automatic backup');
  assert.ok(status.directory.includes(identifier),'Backups stay in the isolated configuration directory');
  assert.ok(path.basename(status.directory)==='backups','Automatic backups live in their own folder');
  const first=status.backups[0];
  assert.match(first.name,/^researchos-auto-\d{8}-\d{6}\.db$/);
  assert.ok(fs.existsSync(first.path));
  console.log('auto backup:',first.name,first.bytes,'bytes');

  log('create records');
  await page.getByRole('button',{name:'记录',exact:true}).click();
  await createRecord({title:'SPS 烧结',time:'09:00'});
  await createRecord({title:'硬度测试',time:'19:00'});
  assert.equal((await invoke('db_snapshot')).experiments.length,2);

  log('calendar month picker jumps to an earlier year');
  await page.getByRole('button',{name:'日历',exact:true}).click();
  await page.getByRole('button',{name:todayMonth,exact:true}).click();
  const picker=page.getByRole('dialog',{name:'选择月份'});
  await picker.getByRole('button',{name:'上一年',exact:true}).click();
  await picker.getByRole('button',{name:'上一年',exact:true}).click();
  await picker.getByRole('button',{name:'上一年',exact:true}).click();
  const earlierYear=today.getFullYear()-3;
  await page.screenshot({path:path.join(artifactDir,'month-picker.png')});
  await picker.getByRole('button',{name:'4 月',exact:true}).click();
  await page.getByRole('button',{name:`${earlierYear} 年 4 月`,exact:true}).waitFor();
  await page.getByRole('button',{name:`${earlierYear} 年 4 月`,exact:true}).click();
  await page.getByRole('dialog',{name:'选择月份'}).getByLabel('年份').selectOption(String(today.getFullYear()));
  await page.getByRole('dialog',{name:'选择月份'}).getByRole('button',{name:'回到今天',exact:true}).click();
  await page.getByRole('button',{name:todayMonth,exact:true}).waitFor();

  log('backup dialog shows the automatic backup');
  let dialog=await openBackupDialog();
  await dialog.getByText(/自动备份/).first().waitFor();
  await page.screenshot({path:path.join(artifactDir,'backup-dialog.png')});
  assert.equal(await dialog.getByText(databaseFile,{exact:true}).count(),1,'Dialog shows the current database path');

  log('restore the empty backup from the list');
  await dialog.getByRole('button',{name:/^恢复自动备份/}).first().click();
  await dialog.getByText(/覆盖当前数据库/).waitFor();
  await dialog.getByRole('button',{name:'确认恢复',exact:true}).click();
  await dialog.getByRole('button',{name:'恢复中…',exact:true}).waitFor({state:'detached'});
  assert.match(await dialog.getByRole('status').innerText(),/已恢复备份；恢复前的数据库保存在/);
  assert.equal((await invoke('db_snapshot')).experiments.length,0,'Restoring the empty backup clears the records');
  const afterFirst=(await invoke('backup_list')).backups;
  assert.ok(afterFirst.some(file=>file.name.startsWith('researchos-before-restore-')),'Restore keeps a safety copy of the previous database');

  log('restore the safety copy to get the records back');
  await dialog.getByRole('button',{name:/^恢复恢复前保存/}).first().click();
  await dialog.getByText(/覆盖当前数据库/).waitFor();
  await dialog.getByRole('button',{name:'确认恢复',exact:true}).click();
  await dialog.getByRole('button',{name:'恢复中…',exact:true}).waitFor({state:'detached'});
  assert.equal((await invoke('db_snapshot')).experiments.length,2,'Restoring the safety copy brings the records back');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'列表',exact:true}).click();
  await page.getByRole('button',{name:'SPS 烧结',exact:true}).waitFor();
  await page.screenshot({path:path.join(artifactDir,'restored-records.png')});

  const before=await invoke('db_snapshot');
  const autoCount=(await invoke('backup_list')).backups.filter(file=>file.name.startsWith('researchos-auto-')).length;
  log('restart to confirm persistence and no duplicate automatic backup');
  await close();
  instance=await launch();
  assert.deepEqual(await invoke('db_snapshot'),before,'Records survive a native restart');
  const autoAfter=(await invoke('backup_list')).backups.filter(file=>file.name.startsWith('researchos-auto-')).length;
  assert.equal(autoAfter,autoCount,'Within 24 hours no second automatic backup is written');
  await close();

  fs.writeFileSync(path.join(artifactDir,'native-result.json'),JSON.stringify({passed:true,version,identifier,autoBackup:first.name,safetyCopies:afterFirst.filter(file=>file.name.startsWith('researchos-before-restore-')).length,restoredRecords:2,restartPersistence:true,autoBackupSkippedWithinDay:true},null,2));
  console.log('PASS native backup: automatic backup in dedicated folder; restore from list with safety copy; restore back; calendar jumps years; restart persistence; no duplicate automatic backup.');
 } finally {if(instance){await instance.browser.close().catch(()=>{});instance.app.kill();}}
})().catch(error=>{console.error(error);process.exitCode=1;});
