// Native experiment-record verification. Runs only on an isolated COPY of the built EXE,
// so the dedicated database never touches the normal user database.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {spawn,execFile}=require('node:child_process');const {promisify}=require('node:util');const exec=promisify(execFile);
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const artifactDir=path.resolve('artifacts/experiment-records');
fs.mkdirSync(artifactDir,{recursive:true});
const folder=fs.mkdtempSync(path.join(artifactDir,'native-copy-'));
fs.copyFileSync(path.join('src-tauri/target/release/researchos.exe'),path.join(folder,'ResearchOS.exe'));
const port=9231;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const log=label=>console.log(`[${new Date().toISOString()}] ${label}`);
setTimeout(()=>{console.error('TIMEOUT: native verification exceeded 240 s');process.exit(2);},240000).unref();
const today=new Date();
const pad=value=>String(value).padStart(2,'0');
const todayText=`${today.getFullYear()}-${pad(today.getMonth()+1)}-${pad(today.getDate())}`;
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
  const database=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('db_initialize'));
  assert.equal(path.normalize(database),path.join(folder,'researchos.db'),'Database stays beside the isolated EXE');
  return {app,browser,page};
 }catch(error){if(browser)await browser.close();app.kill();throw error;}
}
async function read(){return instance.page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('db_snapshot'));}
async function close(){
 const current=instance;instance=undefined;
 if(current.app.exitCode===null){
  // 优先正常关闭窗口，让 SQLite 走正常退出路径；失败再强制结束，避免脚本挂住。
  const powershell=process.env.SystemRoot?path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'):'powershell.exe';
  try{await exec(powershell,['-NoProfile','-Command',`$p=Get-Process -Id ${current.app.pid} -ErrorAction Stop; if (-not $p.CloseMainWindow()) { throw 'Could not close isolated test window' }`],{windowsHide:true,timeout:10000});}
  catch(error){console.log('graceful close unavailable:',error.message);}
 }
 await current.browser.close().catch(()=>{});
 for(let i=0;i<60&&current.app.exitCode===null;i++)await delay(100);
 if(current.app.exitCode===null)current.app.kill();
 await delay(300);
}
async function createRecord({title,time,description}){
 const page=instance.page;
 await page.getByRole('button',{name:'+ 新建记录',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'新建记录'});
 await dialog.getByLabel('标题').fill(title);
 await dialog.getByLabel('日期').fill(todayText);
 await dialog.getByLabel('时间').fill(time);
 await dialog.getByRole('button',{name:'合成',exact:true}).click();
 if(description)await dialog.getByLabel('正文').fill(description);
 await dialog.getByRole('button',{name:'创建记录',exact:true}).click();
 await dialog.waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.querySelector('.records-page')?.getAttribute('aria-busy')==='false');
}
(async()=>{
 try {
  log('launch');
  instance=await launch();
  const page=instance.page;
  const initial=await read();
  log('empty database, open records page');
  assert.equal(initial.experiments.length,0,'Fresh dedicated database starts empty');
  await page.getByRole('button',{name:'记录',exact:true}).click();
  await page.getByText('还没有实验记录',{exact:true}).waitFor();

  log('create first record');
  await createRecord({title:'SPS 烧结',time:'09:00',description:'1200 ℃ 保温 10 min\n第二行保留'});
  log('create second record');
  await createRecord({title:'硬度测试',time:'19:00'});
  log('read snapshot');
  let snapshot=await read();
  assert.equal(snapshot.experiments.length,2);
  const [morning,evening]=[...snapshot.experiments].sort((a,b)=>a.record_time.localeCompare(b.record_time));
  assert.deepEqual([morning.record_date,morning.record_time,morning.title],[todayText,'09:00','SPS 烧结']);
  assert.equal(morning.description,'1200 ℃ 保温 10 min\n第二行保留');
  assert.equal(evening.category,'合成');
  log('screenshot list view');
  await page.screenshot({path:path.join(artifactDir,'list-view.png')});
  await page.getByRole('button',{name:morning.title,exact:true}).click();
  await page.getByText(/1200 ℃ 保温 10 min/).waitFor();

  // 日历：有记录的今天上色，点击后显示当天两条记录。
  log('switch to calendar');
  await page.getByRole('button',{name:'日历',exact:true}).click();
  const cell=page.getByRole('button',{name:new RegExp(`^${today.getMonth()+1} 月 ${Number(todayText.slice(8,10))} 日，2 条记录$`)});
  await cell.waitFor();
  assert.equal(await cell.getAttribute('data-has-records'),'true');
  assert.equal(await cell.getAttribute('data-today'),'true');
  await cell.click();
  const panel=page.getByRole('region',{name:`${todayText} 的实验记录`});
  await panel.getByText('SPS 烧结',{exact:true}).waitFor();
  log('screenshot calendar');
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(artifactDir,'calendar-view.png')});
  log('month navigation');
  await page.getByRole('button',{name:'上个月',exact:true}).click();
  await page.getByRole('button',{name:'今天',exact:true}).click();
  await cell.waitFor();

  // 复制：日期改为今天，时间沿用原记录；保存后共三条。
  log('copy record');
  await page.getByRole('button',{name:'列表',exact:true}).click();
  await page.getByRole('button',{name:'记录操作：SPS 烧结',exact:true}).click();
  await page.getByRole('menuitem',{name:'复制到今天的日期',exact:true}).click();
  const copy=page.getByRole('dialog',{name:'新建记录'});
  assert.equal(await copy.getByLabel('标题').inputValue(),'SPS 烧结');
  assert.equal(await copy.getByLabel('日期').inputValue(),todayText);
  assert.equal(await copy.getByLabel('时间').inputValue(),'09:00');
  await copy.getByRole('button',{name:'创建记录',exact:true}).click();
  await copy.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('.records-page')?.getAttribute('aria-busy')==='false');
  snapshot=await read();
  assert.equal(snapshot.experiments.length,3,'Copied record is a separate row');
  const copies=snapshot.experiments.filter(record=>record.title==='SPS 烧结');
  assert.equal(copies.length,2);
  assert.notEqual(copies[0].id,copies[1].id);

  // 删除副本：先确认对话框，再删除。
  log('delete copy');
  await page.getByRole('button',{name:'记录操作：SPS 烧结'}).first().click();
  await page.getByRole('menuitem',{name:'删除记录',exact:true}).click();
  const removal=page.getByRole('dialog',{name:'删除记录'});
  await removal.getByText(/确定删除「SPS 烧结」/).waitFor();
  await removal.getByRole('button',{name:'确认删除',exact:true}).click();
  await removal.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('.records-page')?.getAttribute('aria-busy')==='false');
  snapshot=await read();
  assert.equal(snapshot.experiments.length,2,'Only the copy is removed');

  const before=JSON.parse(JSON.stringify(snapshot));
  log('close for restart');
  await close();
  log('relaunch for restart persistence');
  instance=await launch();
  assert.deepEqual(await read(),before,'Records survive a native restart');
  await instance.page.getByRole('button',{name:'记录',exact:true}).click();
  await instance.page.getByRole('button',{name:'日历',exact:true}).click();
  await instance.page.screenshot({path:path.join(artifactDir,'calendar-restarted.png')});
  await close();

  fs.writeFileSync(path.join(artifactDir,'native-result.json'),JSON.stringify({passed:true,version,create:true,timeToMinute:true,calendarColoring:true,copyToToday:true,deleteConfirmed:true,restartPersistence:true,count:2},null,2));
  console.log('PASS native experiment records: create with minute-precision time; calendar coloring by record day; copy to today; confirmed delete; native restart persistence.');
 } finally {if(instance){await instance.browser.close().catch(()=>{});instance.app.kill();}}
})().catch(error=>{console.error(error);process.exitCode=1;});
