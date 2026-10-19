// Copies and launches ONLY the portable verification build in isolated artifact folders.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const out=path.resolve('artifacts/portable');
const filename='researchos.com.researchos.portable-verification.db';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function launch(folder) {
  const app=spawn(path.join(folder,'ResearchOS.exe'),[],{cwd:path.resolve('.'),env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=9228',WEBVIEW2_USER_DATA_FOLDER:path.join(folder,'webview2-test-cache')},windowsHide:true,stdio:'ignore'});
  let browser;
  try {
    for(let attempt=0;attempt<100;attempt++) {
      try {await fetch('http://127.0.0.1:9228/json/version',{signal:AbortSignal.timeout(500)});break} catch(error) {if(attempt===99)throw error;await delay(200)}
    }
    browser=await chromium.connectOverCDP('http://127.0.0.1:9228');
    let page;
    for(let attempt=0;attempt<100;attempt++) {
      page=browser.contexts()[0].pages().find(p=>p.url().startsWith('http://127.0.0.1:1420'));
      if(page)break;await delay(200);
    }
    assert.ok(page,'Dev UI loaded in copied EXE');
    assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')),'com.researchos.portable-verification','Never test a production build');
    await page.getByRole('button',{name:/待办 \d+/}).waitFor();
    const actual=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('db_initialize'));
    assert.equal(path.normalize(actual),path.join(folder,filename),'Database must follow EXE, not working directory');
    return {app,browser,page};
  } catch(error) {if(browser)await browser.close();app.kill();throw error}
}
async function close(instance) {
  await exec('pwsh.exe',['-NoProfile','-File',path.resolve('tests/close-portable-window.ps1'),'-ProcessId',String(instance.app.pid)],{windowsHide:true,timeout:10000});
  await instance.browser.close();
  for(let i=0;i<50 && instance.app.exitCode===null;i++)await delay(100);
  assert.notEqual(instance.app.exitCode,null,'App exited before moving data');
  await delay(400);
}
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const first=fs.mkdtempSync(path.join(out,'原软件目录-'));
  const moved=`${first}-整体移动后`;
  fs.copyFileSync('src-tauri/target/debug/researchos.exe',path.join(first,'ResearchOS.exe'));
  let instance;
  try {
    instance=await launch(first);
    const snapshot=page=>page.evaluate(async()=>(await import('/src/services/database.ts')).loadSnapshot());
    const changes=[
      {operation:'create',id:crypto.randomUUID(),record:{entity:'task',title:'同目录重启移动测试',description:'完整保留\n多行备注',status:'doing',sort_order:0}},
      {operation:'create',id:crypto.randomUUID(),record:{entity:'project',name:'移动整个文件夹'}}
    ];
    await instance.page.evaluate(async changes=>(await import('/src/services/database.ts')).mutateSnapshot(changes),changes);
    const before=await snapshot(instance.page);
    assert.ok(before.tasks.some(task=>task.title==='同目录重启移动测试'));
    await instance.page.screenshot({path:path.join(out,'portable-first.png')});
    await close(instance);instance=undefined;
    assert.ok(fs.existsSync(path.join(first,filename)));
    instance=await launch(first);
    assert.deepEqual(await snapshot(instance.page),before,'Exact snapshot survives native restart');
    await close(instance);instance=undefined;
    assert.ok(first.startsWith(out+path.sep) && moved.startsWith(out+path.sep));
    for(let attempt=0;attempt<75;attempt++) {
      try {fs.renameSync(first,moved);break} catch(error) {if(attempt===74)throw error;await delay(200)}
    }
    // Replacing the EXE simulates an update while keeping all data files.
    fs.copyFileSync('src-tauri/target/debug/researchos.exe',path.join(moved,'ResearchOS.exe'));
    instance=await launch(moved);
    assert.deepEqual(await snapshot(instance.page),before,'Exact snapshot survives folder move and EXE replacement');
    await instance.page.screenshot({path:path.join(out,'portable-moved-replaced.png')});
    await close(instance);instance=undefined;
    fs.writeFileSync(path.join(out,'native-result.json'),JSON.stringify({passed:true,databaseAlongsideExe:true,workingDirectoryIgnored:true,restart:true,folderMove:true,exeReplacement:true,folder:moved},null,2));
    console.log('PASS native portable: non-EXE working directory; Chinese folder; exact snapshot after restart, whole-folder move and EXE replacement.');
  } finally {if(instance){await instance.browser.close();instance.app.kill()}}
})().catch(error=>{console.error(error);process.exitCode=1});
