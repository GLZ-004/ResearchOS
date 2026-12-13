// Native phase-4 UI verification. Writes only to a dedicated test application database.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const mode=process.argv[2] || 'seed';
const artifact='artifacts/phase-4';
(async()=>{
  fs.mkdirSync(artifact,{recursive:true});
  const browser=await chromium.connectOverCDP('http://127.0.0.1:9224');
  try {
    const page=browser.contexts()[0].pages().find(p=>p.url().startsWith('http://127.0.0.1:1420'));
    assert.ok(page,'Native test page is open');
    assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')),'com.researchos.phase4-verification','Never write to normal user DB');
    const snapshot=()=>page.evaluate(async()=>(await import('/src/services/database.ts')).loadSnapshot());
    const mutate=changes=>page.evaluate(async changes=>(await import('/src/services/database.ts')).mutateSnapshot(changes),changes);
    await page.getByRole('button',{name:/待办 \d+/}).waitFor();
    if(mode==='verify') {
      const before=JSON.parse(fs.readFileSync(`${artifact}/restart-snapshot.json`,'utf8'));
      assert.deepEqual(await snapshot(),before,'All fields/order/IDs survive native process restart');
      await page.getByRole('button',{name:'样品',exact:true}).click();
      await page.getByRole('button',{name:'阶段4材料',exact:true}).click();
      await page.getByRole('button',{name:'Cr-025',exact:true}).click();
      await page.locator('.stage-select').first().click();
      await page.screenshot({path:`${artifact}/native-restarted.png`});
      await page.getByRole('button',{name:'项目操作：阶段4材料',exact:true}).click();
      await page.getByRole('menuitem',{name:'删除项目',exact:true}).click();
      await page.getByText(/1 个样品、1 个阶段、2 个参数/).waitFor();
      await page.screenshot({path:`${artifact}/project-delete-impact.png`});
      await page.getByRole('button',{name:'确认删除',exact:true}).click();
      await page.getByText('暂无项目',{exact:true}).waitFor();
      const after=await snapshot();
      assert.equal(after.samples.length,0);assert.equal(after.stages.length,0);assert.equal(after.stage_parameters.length,0);
      assert.deepEqual(after.tasks,before.tasks,'Project cascade must not touch independent tasks');
      await mutate(after.tasks.map(t=>({operation:'delete',entity:'task',id:t.id,confirmed:true})));
      console.log('PASS native restart: exact snapshot preserved; project deletion impact confirmed; cascade clears descendants and preserves tasks; dedicated test records cleaned.');
      return;
    }
    const initial=await snapshot();
    assert.equal(initial.projects.length,0,'Seed expects an empty dedicated test DB');
    await mutate([{operation:'create',record:{entity:'task',title:'阶段4独立任务',description:'不随项目删除',status:'todo',sort_order:0}}]);
    await page.getByRole('button',{name:'样品',exact:true}).click();
    const save=async name=>{
      await page.getByRole('button',{name,exact:true}).click();
      await page.getByRole('dialog').waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.querySelector('.samples-page')?.getAttribute('aria-busy')==='false');
    };
    const menu=async(label,item)=>{
      await page.getByRole('button',{name:label,exact:true}).click();
      await page.getByRole('menuitem',{name:item,exact:true}).click();
    };
    await page.getByRole('button',{name:'+ 新建项目',exact:true}).click();
    await page.getByRole('textbox',{name:'项目名称',exact:true}).fill('阶段4临时名称');
    await page.keyboard.press('Enter');
    await page.getByRole('button',{name:'阶段4临时名称',exact:true}).waitFor();
    await menu('项目操作：阶段4临时名称','重命名项目');
    await page.getByRole('textbox',{name:'项目名称',exact:true}).fill('阶段4材料');
    await save('保存修改');
    for(let i=0;i<2;i++) {
      await menu('项目操作：阶段4材料','新建样品');
      await page.getByRole('textbox',{name:'样品名称',exact:true}).fill('Cr-025');
      await page.getByRole('textbox',{name:'成分',exact:true}).fill('Mo₂NiB₂-Cr, x = 2.5');
      await save('创建样品');
    }
    let data=await snapshot();
    assert.equal(data.samples.length,2);assert.equal(data.samples[0].name,data.samples[1].name);
    await page.getByRole('button',{name:'编辑样品',exact:true}).click();
    await page.getByRole('textbox',{name:'样品名称',exact:true}).fill('Cr-050');
    await save('保存修改');
    await page.getByRole('button',{name:'Cr-025',exact:true}).click();
    for(let i=0;i<2;i++) {
      await page.getByRole('button',{name:'+ 添加阶段',exact:true}).click();
      await page.getByRole('textbox',{name:'阶段名称',exact:true}).fill('SPS');
      await page.getByLabel('日期（可选）',{exact:true}).fill(i===0?'2025-12-01':'2020-01-01');
      await page.getByRole('textbox',{name:'描述',exact:true}).fill('重复阶段与历史补录\n第二行');
      await page.getByRole('button',{name:'+ 添加参数',exact:true}).click();
      await page.getByRole('textbox',{name:'参数名称 1',exact:true}).fill('烧结温度');
      await page.getByRole('textbox',{name:'参数值 1',exact:true}).fill('1300–1400 / 未测');
      await page.getByRole('textbox',{name:'单位 1',exact:true}).fill('°C');
      if(i===0) {
        await page.getByRole('button',{name:'+ 添加参数',exact:true}).click();
        await page.getByRole('textbox',{name:'参数名称 2',exact:true}).fill('保压时间');
        await page.getByRole('textbox',{name:'参数值 2',exact:true}).fill('15');
        await page.getByRole('textbox',{name:'单位 2',exact:true}).fill('min');
        for(const width of [1440,1120,800,640]) {
          await page.setViewportSize({width,height:760});
          assert.ok(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth),'No dialog horizontal overflow');
          await page.screenshot({path:`${artifact}/stage-editor-${width}.png`});
        }
      }
      await save('创建阶段');
    }
    data=await snapshot();
    assert.deepEqual(data.stages.map(s=>s.stage_date),['2025-12-01','2020-01-01'],'Dates do not force reorder');
    await menu('阶段操作：SPS（2）','移动阶段');
    await page.getByRole('combobox',{name:'参照阶段'}).selectOption(data.stages[0].id);
    await page.getByRole('combobox',{name:'位置',exact:true}).selectOption('before');
    await save('确认移动');
    await page.waitForFunction(()=>document.querySelector('.samples-page').getAttribute('aria-busy')==='false');
    data=await snapshot();
    assert.deepEqual(data.stages.map(s=>s.stage_date),['2020-01-01','2025-12-01']);
    await menu('阶段操作：SPS（2）','修改阶段');
    await page.getByRole('textbox',{name:'阶段名称',exact:true}).fill('SPS 烧结与参数编辑');
    await page.getByRole('button',{name:'上移参数 2',exact:true}).click();
    await page.getByRole('textbox',{name:'参数值 1',exact:true}).fill('20–30');
    await page.screenshot({path:`${artifact}/parameter-reorder-640.png`});
    await save('保存修改');
    data=await snapshot();
    const retained=data.stages.find(s=>s.title==='SPS 烧结与参数编辑');
    assert.deepEqual(data.stage_parameters.filter(p=>p.stage_id===retained.id).map(p=>[p.name,p.value]),[['保压时间','20–30'],['烧结温度','1300–1400 / 未测']]);
    await menu('阶段操作：SPS 烧结与参数编辑（2）','修改阶段');
    await page.getByRole('button',{name:'移除参数 1',exact:true}).click();
    await page.getByRole('button',{name:'+ 添加参数',exact:true}).click();
    await page.getByRole('textbox',{name:'参数名称 2',exact:true}).fill('气氛');
    await page.getByRole('textbox',{name:'参数值 2',exact:true}).fill('Ar / 未测');
    await page.getByLabel('日期（可选）',{exact:true}).fill('');
    await save('保存修改');
    data=await snapshot();
    assert.equal(data.stages.find(s=>s.id===retained.id).stage_date,null);
    assert.deepEqual(data.stage_parameters.filter(p=>p.stage_id===retained.id).map(p=>[p.name,p.value]),[['烧结温度','1300–1400 / 未测'],['气氛','Ar / 未测']]);
    await menu('阶段操作：SPS 烧结与参数编辑（2）','修改阶段');
    await page.getByRole('button',{name:'移除参数 1',exact:true}).click();
    await page.keyboard.press('Escape');
    assert.deepEqual(await snapshot(),data,'Cancelling parameter removal must not write');
    await menu('阶段操作：SPS（1）','删除阶段');
    await page.getByText(/0 个样品、0 个阶段、1 个参数/).waitFor();
    await page.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal((await snapshot()).stages.length,2);
    await menu('阶段操作：SPS（1）','删除阶段');
    await page.getByRole('button',{name:'确认删除',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.stage-record').length===1);
    await menu('样品操作：Cr-050','删除样品');
    await page.getByText(/0 个样品、0 个阶段、0 个参数/).waitFor();
    await page.getByRole('button',{name:'确认删除',exact:true}).click();
    await page.getByRole('button',{name:'Cr-050',exact:true}).waitFor({state:'hidden'});
    for(const width of [1440,1120,800,640]) {
      await page.setViewportSize({width,height:760});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await page.locator('.sample-detail').evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert.equal(await page.locator('.samples-page').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
      await page.screenshot({path:`${artifact}/native-samples-${width}.png`});
    }
    fs.writeFileSync(`${artifact}/restart-snapshot.json`,JSON.stringify(await snapshot(),null,2));
    console.log('PASS native seed: project/sample CRUD; duplicate names; stage create/edit/reorder; historical dates; text parameters and order; delete cancel/confirm; four-width dialogs and two-column layouts.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
