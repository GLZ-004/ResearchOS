// Browser fixture validation; never opens or writes the user's database.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const out='artifacts/stage-copy';
const source={id:'source',sample_id:'s1',title:'SPS 烧结与长阶段名称的复制检查',stage_date:'2024-02-29',description:'第一行记录\n第二行：保留 Unicode 与自由文本',sort_order:0,created_at:'original',updated_at:'original'};
const parameters=[{id:'pa1',stage_id:'source',name:'温度',value:'1300–1400 / 未测',unit:'°C',sort_order:0},{id:'pa2',stage_id:'source',name:'气氛',value:'Ar',unit:'',sort_order:1}];
let fixture={tasks:[],experiments:[],projects:[{id:'p1',name:'材料研究'},{id:'p2',name:'阻氚涂层'}],samples:[{id:'s1',project_id:'p1',name:'Cr-025',composition:'Mo₂NiB₂-Cr'},{id:'s2',project_id:'p2',name:'Cr-050 · 第二批重复验证样品',composition:'同一成分自由文本与长名称检查'},{id:'s3',project_id:'p2',name:'Cr-050 · 第二批重复验证样品',composition:''}],stages:[source,{...source,id:'next',title:'后续阶段',sort_order:1},{...source,id:'target-stage',sample_id:'s2',title:'已有目标阶段',sort_order:8}],stage_parameters:parameters};
let failing=true;
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1120,height:760}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.exposeFunction('copyTestSave',changes=>{
      if(failing) throw new Error('测试保存失败，请重试');
      const next=structuredClone(fixture);
      for(const change of changes) {
        if(change.operation==='place_stage') {
          assert.deepEqual(change.position,{kind:'peer',anchor_id:source.id,before:false});
          const rows=next.stages.filter(row=>row.sample_id===change.sample_id && row.id!==change.id);
          const copy=next.stages.find(row=>row.id===change.id);
          rows.splice(1,0,copy);
          rows.forEach((row,index)=>{row.sort_order=index;});
          continue;
        }
        const key=change.record.entity==='stage'?'stages':'stage_parameters';
        const row={...change.record,id:change.id};delete row.entity;
        if(change.operation==='create') next[key].push(row);
        else next[key]=next[key].map(old=>old.id===change.id?{...old,...row}:old);
      }
      fixture=next;return next;
    });
    await page.route('**/src/services/database.ts*',route=>route.fulfill({contentType:'application/javascript',body:`export async function databasePath(){return "fixture"};export async function loadSnapshot(){return ${JSON.stringify(fixture)}}; export async function mutateSnapshot(changes){return window.copyTestSave(changes)}; export async function deleteImpact(){return {samples:0,stages:0,stage_parameters:0}}`}));
    await page.goto(process.env.UI_BASE_URL || 'http://127.0.0.1:1421');
    await page.getByRole('button',{name:'待办 0',exact:true}).waitFor();
    await page.getByRole('button',{name:'样品',exact:true}).click();
    await page.getByRole('button',{name:'材料研究',exact:true}).click();
    await page.getByRole('button',{name:'Cr-025',exact:true}).click();
    async function copyMenu(index=1) {
      await page.getByRole('button',{name:`阶段操作：${source.title}（${index}）`,exact:true}).click();
      await page.getByRole('menuitem',{name:'复制阶段',exact:true}).click();
    }
    await copyMenu();
    assert.equal(await page.getByRole('combobox',{name:'目标样品',exact:true}).inputValue(),'s1');
    assert.equal(await page.locator('select optgroup[label="阻氚涂层"] option').count(),2);
    await page.getByRole('combobox',{name:'目标样品',exact:true}).selectOption('s2');
    for(const width of [1440,1120,800,640,560]) {
      await page.setViewportSize({width,height:width>=1120?760:600});
      assert.ok(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth));
      await page.screenshot({path:`${out}/copy-dialog-${width}.png`});
    }
    await page.getByRole('button',{name:'确认复制',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'测试保存失败'}).waitFor();
    assert.equal(await page.getByRole('combobox',{name:'目标样品',exact:true}).inputValue(),'s2');
    await page.screenshot({path:`${out}/copy-error-560.png`});
    assert.equal(fixture.stages.length,3);
    failing=false;
    await page.getByRole('button',{name:'确认复制',exact:true}).click();
    await page.getByRole('heading',{name:fixture.samples[1].name,exact:true}).waitFor();
    const copy=fixture.stages.find(stage=>stage.id!=='target-stage' && stage.sample_id==='s2');
    assert.ok(copy);assert.notEqual(copy.id,source.id);assert.equal(copy.sort_order,9);
    assert.equal(copy.description,source.description);assert.equal(copy.stage_date,source.stage_date);
    const copiedParams=fixture.stage_parameters.filter(parameter=>parameter.stage_id===copy.id);
    assert.deepEqual(copiedParams.map(p=>[p.name,p.value,p.unit]),parameters.map(p=>[p.name,p.value,p.unit]));
    assert.ok(copiedParams.every(p=>!parameters.some(original=>original.id===p.id)));
    assert.deepEqual(fixture.stages.find(stage=>stage.id===source.id),source);
    await page.setViewportSize({width:1120,height:760});
    await page.screenshot({path:`${out}/copied-target-1120.png`});
    await page.getByRole('button',{name:`阶段操作：${source.title}（2）`,exact:true}).click();
    await page.getByRole('menuitem',{name:'修改阶段',exact:true}).click();
    await page.getByRole('textbox',{name:'阶段名称',exact:true}).fill('独立修改副本');
    await page.getByRole('textbox',{name:'参数值 1',exact:true}).fill('1500');
    await page.getByRole('button',{name:'保存修改',exact:true}).click();
    await page.getByRole('dialog').waitFor({state:'hidden'});
    assert.equal(fixture.stages.find(stage=>stage.id===copy.id).title,'独立修改副本');
    assert.equal(fixture.stage_parameters.find(parameter=>parameter.id===copiedParams[0].id).value,'1500');
    assert.deepEqual(fixture.stages.find(stage=>stage.id===source.id),source);
    assert.deepEqual(fixture.stage_parameters.filter(parameter=>parameter.stage_id===source.id),parameters);
    await page.getByRole('button',{name:'Cr-025',exact:true}).click();
    await copyMenu();
    await page.keyboard.press('Escape');
    assert.equal(fixture.stages.length,4);
    await copyMenu();
    await page.getByRole('button',{name:'确认复制',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.stage-record').length===3);
    const same=fixture.stages.filter(stage=>stage.sample_id==='s1').sort((a,b)=>a.sort_order-b.sort_order);
    assert.deepEqual(same.map(stage=>stage.title),[source.title,source.title,'后续阶段']);
    assert.deepEqual(same.map(stage=>stage.sort_order),[0,1,2]);
    assert.deepEqual(same[0],source);
    assert.equal(await page.locator('.stage-record').nth(1).locator('.stage-select').getAttribute('aria-pressed'),'true');
    await page.screenshot({path:`${out}/same-sample-copy-1120.png`});
    assert.deepEqual(errors,[]);
    console.log('PASS copy UI fixtures: grouped targets; duplicate names; 5 widths; failure/retry; cancel; full cross-project copy; independent copy editing; unchanged source; same-sample insertion and opened copy.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
