// Runs only against the dedicated native export profile. Never writes the user's database.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile);
const out=path.resolve('artifacts/export');
const nativeDialog=(action,filePath)=>exec('pwsh.exe',['-NoProfile','-File',path.resolve('tests/export-save-dialog.ps1'),'-Action',action,...(filePath?['-FilePath',filePath]:[])],{windowsHide:true,timeout:30000});
(async()=>{
  fs.mkdirSync(path.join(out,'自由选择的文件夹'),{recursive:true});
  const browser=await chromium.connectOverCDP('http://127.0.0.1:9226');
  let projectId;
  try {
    const page=browser.contexts()[0].pages().find(p=>p.url().startsWith('http://127.0.0.1:1420'));
    assert.ok(page);
    assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')),'com.researchos.export-verification');
    await page.reload();
    const snapshot=()=>page.evaluate(async()=>(await import('/src/services/database.ts')).loadSnapshot());
    const mutate=changes=>page.evaluate(async changes=>(await import('/src/services/database.ts')).mutateSnapshot(changes),changes);
    await page.getByRole('button',{name:/待办 \d+/}).waitFor();
    const initial=await snapshot();
    for(const project of initial.projects.filter(project=>project.name==='TXT 导出独立验证')) {
      await mutate([{operation:'delete',entity:'project',id:project.id,confirmed:true}]);
    }
    projectId=randomUUID();const sampleId=randomUUID();
    const stageIds=Array.from({length:18},()=>randomUUID());
    await mutate([
      {operation:'create',id:projectId,record:{entity:'project',name:'TXT 导出独立验证'}},
      {operation:'create',id:sampleId,record:{entity:'sample',project_id:projectId,name:'Cr-025 导出测试',composition:'Mo₂NiB₂\n多行成分'}},
      ...stageIds.map((id,index)=>({operation:'create',id,record:{entity:'stage',sample_id:sampleId,title:index===0?'SPS 烧结与一个用于验证长文本正常换行的很长阶段名称':'重复阶段',stage_date:index===0?'2026-10-19':null,description:`第 ${index+1} 阶段记录\n第二行描述`,sort_order:index}})),
      {operation:'create',id:randomUUID(),record:{entity:'stage_parameter',stage_id:stageIds[0],name:'温度',value:'1200–1300 / 未测',unit:'℃',sort_order:0}},
      {operation:'create',id:randomUUID(),record:{entity:'stage_parameter',stage_id:stageIds[2],name:'气氛',value:'Ar',unit:'',sort_order:0}},
    ]);
    await page.reload();
    await page.getByRole('button',{name:'样品',exact:true}).click();
    await page.getByRole('button',{name:'TXT 导出独立验证',exact:true}).click();
    await page.getByRole('button',{name:'Cr-025 导出测试',exact:true}).click();
    const before=await snapshot();
    await page.getByRole('button',{name:'导出 TXT',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'导出样品 TXT',exact:true});
    assert.equal(await dialog.getByRole('checkbox').count(),18);
    for(const width of [1440,1120,800,640]) {
      await page.setViewportSize({width,height:600});
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),'No dialog overflow');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No page overflow');
      await page.screenshot({path:path.join(out,`native-selection-${width}.png`)});
    }
    await dialog.getByRole('button',{name:'取消全选',exact:true}).click();
    assert.ok(await dialog.getByRole('button',{name:'选择位置并导出',exact:true}).isDisabled());
    await dialog.getByRole('checkbox').nth(0).check();
    await dialog.getByRole('checkbox').nth(2).check();
    await dialog.getByRole('button',{name:'选择位置并导出',exact:true}).click();
    const controls=await nativeDialog('inspect');fs.writeFileSync(path.join(out,'native-save-controls.json'),controls.stdout);
    await nativeDialog('cancel');
    await dialog.getByRole('button',{name:'选择位置并导出',exact:true}).waitFor();
    assert.ok(await dialog.getByRole('checkbox').nth(0).isChecked());
    assert.ok(await dialog.getByRole('checkbox').nth(2).isChecked());
    assert.equal(await page.getByRole('status').count(),0);
    const chosen=path.join(out,'自由选择的文件夹','自定义阶段记录.txt');
    await dialog.getByRole('button',{name:'选择位置并导出',exact:true}).click();
    await nativeDialog('save',chosen);
    await dialog.waitFor({state:'hidden'});
    const text=fs.readFileSync(chosen,'utf8');
    assert.ok(text.startsWith('\ufeff'));assert.ok(text.includes('成分：Mo₂NiB₂\r\n多行成分'));
    assert.ok(text.includes('阶段 1：'));assert.ok(text.includes('阶段 3：'));assert.ok(!text.includes('阶段 2：'));
    assert.ok(text.includes('  温度：1200–1300 / 未测 ℃'));assert.ok(text.includes('  气氛：Ar'));
    assert.ok((await page.getByRole('status').innerText()).includes(chosen));
    assert.deepEqual(await snapshot(),before,'Export never changes database');
    // All stages + existing file: exercise the system overwrite confirmation.
    await page.getByRole('button',{name:'导出 TXT',exact:true}).click();
    await dialog.getByRole('button',{name:'选择位置并导出',exact:true}).click();
    await nativeDialog('save',chosen);
    await dialog.waitFor({state:'hidden'});
    assert.ok(fs.readFileSync(chosen,'utf8').includes('阶段 18：'));
    assert.deepEqual(await snapshot(),before);
    await page.screenshot({path:path.join(out,'native-export-success.png')});
    fs.writeFileSync(path.join(out,'native-result.json'),JSON.stringify({passed:true,stages:18,partialSelection:[1,3],customPath:chosen,bom:true,overwrite:true,databaseUnchanged:true},null,2));
    await mutate([{operation:'delete',entity:'project',id:projectId,confirmed:true}]);projectId=undefined;
    console.log('PASS native export: 4 widths; 18-stage selection; cancel retains choices; partial/all exports; custom Chinese folder/name; UTF-8 BOM; native overwrite confirmation; database unchanged; test records cleaned.');
  } finally {
    // Any failed-run records remain only in the dedicated test profile for diagnosis.
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
