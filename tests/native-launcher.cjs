// Read-only normal-profile smoke test; never saves or deletes user records.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const browser=await chromium.connectOverCDP('http://127.0.0.1:9225');
  try {
    const page=browser.contexts()[0].pages().find(p=>p.url().startsWith('http://127.0.0.1:1420'));
    assert.ok(page);
    assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')),'com.researchos.desktop');
    await page.getByRole('button',{name:/待办 \d+/}).waitFor();
    const read=()=>page.evaluate(async()=>(await import('/src/services/database.ts')).loadSnapshot());
    const before=await read();
    await page.getByRole('button',{name:'样品',exact:true}).click();
    assert.ok(await page.getByRole('button',{name:'+ 新建项目',exact:true}).isEnabled());
    await page.getByRole('button',{name:'+ 新建项目',exact:true}).click();
    await page.getByRole('textbox',{name:'项目名称',exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({state:'hidden'});
    assert.deepEqual(await read(),before,'User records must remain unchanged');
    fs.mkdirSync('artifacts/phase-4',{recursive:true});
    await page.screenshot({path:'artifacts/phase-4/normal-bat-startup.png'});
    console.log('PASS original BAT: normal native profile opened; sample entry enabled; project dialog opens/cancels; user snapshot unchanged.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
