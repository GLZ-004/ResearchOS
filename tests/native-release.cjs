// Release verification runs only on an isolated COPY of the packaged EXE and DB.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {spawn,execFile}=require('node:child_process');const {promisify}=require('node:util');const exec=promisify(execFile);
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const releaseDir=path.resolve(`release/ResearchOS-${version}`);
const artifactDir=path.resolve(`artifacts/release-${version}`);
const expected=JSON.parse(fs.readFileSync(path.join(artifactDir,'expected-snapshot.json'),'utf8'));
const folder=fs.mkdtempSync(path.join(artifactDir,'native-copy-'));
for(const name of ['ResearchOS.exe','researchos.db'])fs.copyFileSync(path.join(releaseDir,name),path.join(folder,name));
const normalize=snapshot=>Object.fromEntries(Object.entries(snapshot).map(([key,rows])=>[key,[...rows].sort((a,b)=>a.id.localeCompare(b.id))]));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let instance;
async function launch(){
 const app=spawn(path.join(folder,'ResearchOS.exe'),[],{cwd:path.resolve('.'),windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9237',WEBVIEW2_USER_DATA_FOLDER:path.join(folder,'webview-test-cache')}});
 let browser;
 try {
  for(let i=0;i<100;i++){try {await fetch('http://127.0.0.1:9237/json/version',{signal:AbortSignal.timeout(500)});break;}catch(error){if(i===99)throw error;await delay(200);}}
  browser=await chromium.connectOverCDP('http://127.0.0.1:9237');let page;
  for(let i=0;i<100;i++){page=browser.contexts()[0].pages().find(page=>page.url().includes('tauri.localhost'));if(page)break;await delay(200);}
  assert.ok(page,'Production UI uses built-in assets');page.setDefaultTimeout(10000);
  await page.getByRole('button',{name:/待办 \d+/,exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|version')),version);
  assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')),'com.researchos.desktop');
  const database=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('db_initialize'));
  assert.equal(path.normalize(database),path.join(folder,'researchos.db'));
  return {app,browser,page};
 }catch(error){if(browser)await browser.close();app.kill();throw error;}
}
async function read(){return instance.page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('db_snapshot'));}
async function close(){
 const current=instance;instance=undefined;
 await exec('pwsh.exe',['-NoProfile','-Command',`$releaseProcess=Get-Process -Id ${current.app.pid} -ErrorAction Stop; if (-not $releaseProcess.CloseMainWindow()) { throw 'Could not close isolated release test window' }`],{windowsHide:true,timeout:10000});
 await current.browser.close();for(let i=0;i<60&&current.app.exitCode===null;i++)await delay(100);assert.notEqual(current.app.exitCode,null);await delay(300);
}
(async()=>{
 try {
  instance=await launch();assert.deepEqual(normalize(await read()),normalize(expected));
  const selected=expected.samples.find(sample=>expected.stages.filter(stage=>stage.sample_id===sample.id).length>1);assert.ok(selected);
  const project=expected.projects.find(project=>project.id===selected.project_id);
  const page=instance.page;await page.getByRole('button',{name:'样品',exact:true}).click();await page.getByRole('button',{name:project.name,exact:true}).click();await page.getByRole('button',{name:selected.name,exact:true}).click();
  const stages=expected.stages.filter(stage=>stage.sample_id===selected.id).sort((a,b)=>a.sort_order-b.sort_order||a.id.localeCompare(b.id));
  const first=stages[0],last=stages.at(-1);const card=id=>page.locator(`[data-stage-id="${id}"]`);
  await card(last.id).getByRole('button',{name:/拖动阶段/}).dragTo(card(first.id),{targetPosition:{x:70,y:4}});
  await page.waitForFunction(id=>document.querySelector('[data-stage-id]')?.dataset.stageId===id,last.id,{timeout:10000});
  const after=await read();assert.deepEqual(normalize(after).stage_parameters,normalize(expected).stage_parameters);
  for(const original of expected.stages){const actual=after.stages.find(stage=>stage.id===original.id);for(const key of ['id','sample_id','title','description','stage_date'])assert.equal(actual[key],original[key]);}
  await page.screenshot({path:path.join(artifactDir,'native-release.png')});
  await close();instance=await launch();assert.deepEqual(normalize(await read()),normalize(after));await close();
  fs.writeFileSync(path.join(artifactDir,'native-result.json'),JSON.stringify({passed:true,version,productionAssets:true,packagedDataMatches:true,workingDirectoryIndependent:true,nativeStageDrag:true,restartPersistence:true,counts:Object.fromEntries(Object.entries(expected).map(([key,rows])=>[key,rows.length]))},null,2));
  console.log('PASS packaged release: version; built-in assets; exact seeded snapshot; database beside EXE; actual native stage drag; preserved descriptions/parameters; native restart persistence.');
 } finally {if(instance){await instance.browser.close().catch(()=>{});instance.app.kill();}}
})().catch(error=>{console.error(error);process.exitCode=1;});
