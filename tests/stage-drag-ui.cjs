// Browser fixture only. Never opens a real ResearchOS database.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const snapshot={tasks:[],experiments:[],projects:[{id:'p',name:'材料工艺'}],samples:[{id:'s',project_id:'p',name:'0Cr',composition:'Mo–Ni–B–Cr'}],stages:['a','b','c','d'].map((id,index)=>({id,sample_id:'s',title:index%2?'SPS':'球磨',stage_date:`2026-10-${16+index}`,description:`自由记录 ${id}\n保留描述和参数`,sort_order:index,created_at:'',updated_at:''})),stage_parameters:[{id:'pa',stage_id:'d',name:'任意条件',value:'未测 / 待核对',unit:'',sort_order:0}]};
(async()=>{
 fs.mkdirSync('artifacts/stage-drag',{recursive:true});
 const browser=await chromium.launch({channel:'msedge',headless:true});
 let page;
 try {
  page=await browser.newPage({viewport:{width:1120,height:760}});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
  await page.addInitScript(()=>{window.__dragEvents=[];for(const type of ['dragstart','dragover','drop','dragend'])document.addEventListener(type,event=>{window.__dragEvents.push({type,id:event.target.closest?.('[data-stage-id]')?.dataset.stageId,y:event.clientY});},true);});
  await page.route('**/src/services/database.ts*',route=>route.fulfill({contentType:'application/javascript',body:`
   let data=JSON.parse(localStorage.getItem('stage-drag-fixture') || ${JSON.stringify(JSON.stringify(snapshot))});
   window.__stageWrites=[];
   export async function databasePath(){return "fixture"};export async function loadSnapshot(){return structuredClone(data)}
   export async function mutateSnapshot(changes){
    window.__stageWrites.push(changes);
    if(window.__failStageSave){window.__failStageSave=false;throw new Error('排序保存失败：测试错误')}
    const move=changes[0];
    if(changes.length!==1 || move.operation!=='place_stage' || move.position.kind!=='edge') throw new Error('Unexpected mutation');
    const rows=data.stages.filter(stage=>stage.id!==move.id);
    const index=move.position.child_id?rows.findIndex(stage=>stage.id===move.position.child_id):rows.length;
    if(index<0 || (rows[index-1]?.id ?? null)!==move.position.parent_id) throw new Error('Invalid target');
    rows.splice(index,0,data.stages.find(stage=>stage.id===move.id));
    data.stages=rows.map((stage,sort_order)=>({...stage,sort_order,parent_stage_id:rows[sort_order-1]?.id ?? null}));
    localStorage.setItem('stage-drag-fixture',JSON.stringify(data));return structuredClone(data);
   }
   export async function deleteImpact(){throw new Error('Not used in drag fixture')}
  `}));
  const ids=()=>page.locator('[data-stage-id]').evaluateAll(rows=>rows.map(row=>row.dataset.stageId));
  const card=id=>page.locator(`[data-stage-id="${id}"]`);
  const handle=id=>card(id).getByRole('button',{name:/拖动阶段/});
  async function select(){await page.getByRole('button',{name:'样品',exact:true}).click();await page.getByRole('button',{name:'材料工艺',exact:true}).click();await page.getByRole('button',{name:'0Cr',exact:true}).click();}
  await page.goto(process.env.UI_BASE_URL || 'http://127.0.0.1:1421');await page.getByRole('button',{name:'待办 0',exact:true}).waitFor();await select();
  await card('d').locator('.stage-select').click();await page.locator('.stage-readonly').waitFor({state:'visible'});
  console.log('Drag d before a');await handle('d').dragTo(card('a'),{targetPosition:{x:8,y:24}});
  await page.waitForFunction(()=>document.querySelector('[data-stage-id]')?.dataset.stageId==='d',null,{timeout:10000});
  assert.deepEqual(await ids(),['d','a','b','c']);
  assert.ok(await card('d').locator('.stage-select').evaluate(el=>el.getAttribute('aria-pressed')==='true'));
  assert.ok(await page.locator('.stage-readonly').getByText('未测 / 待核对',{exact:true}).isVisible());
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('stage-drag-fixture')));
  assert.deepEqual(saved.stage_parameters,snapshot.stage_parameters);
  for(const original of snapshot.stages){const stage=saved.stages.find(stage=>stage.id===original.id);for(const key of ['id','sample_id','title','description','stage_date'])assert.equal(stage[key],original[key]);}
  await page.reload();await page.getByRole('button',{name:'待办 0',exact:true}).waitFor();await select();assert.deepEqual(await ids(),['d','a','b','c']);
  const last=await card('c').boundingBox();await handle('d').dragTo(card('c'),{targetPosition:{x:last.width-8,y:last.height/2}});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-stage-id]')).map(el=>el.dataset.stageId).join(',')==='a,b,c,d',null,{timeout:10000});
  assert.deepEqual(await ids(),['a','b','c','d']);
  const count=await page.evaluate(()=>window.__stageWrites.length);
  await handle('a').dragTo(card('b'),{targetPosition:{x:8,y:24}});
  assert.equal(await page.evaluate(()=>window.__stageWrites.length),count);
  await page.evaluate(()=>{window.__failStageSave=true;});
  console.log('Drag d before a');await handle('d').dragTo(card('a'),{targetPosition:{x:8,y:24}});
  await page.getByRole('alert').filter({hasText:'排序保存失败'}).waitFor();assert.deepEqual(await ids(),['a','b','c','d']);
  assert.equal(await page.locator('.stage-drop-before,.stage-drop-after,.stage-dragging').count(),0);
  console.log('Drag d before a');await handle('d').dragTo(card('a'),{targetPosition:{x:8,y:24}});
  await page.waitForFunction(()=>document.querySelector('[data-stage-id]')?.dataset.stageId==='d',null,{timeout:10000});
  console.log('Drag retry done; menu fallback');await card('d').getByRole('button',{name:'阶段操作：SPS（1）',exact:true}).click();
  await page.getByRole('menuitem',{name:'移动阶段',exact:true}).click();
  await page.getByRole('combobox',{name:'参照阶段'}).selectOption('a');
  await page.getByRole('button',{name:'确认移动'}).click();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-stage-id]')).map(el=>el.dataset.stageId).join(',')==='a,d,b,c',null,{timeout:10000});
  await page.mouse.move(1100,720);await page.screenshot({path:'artifacts/stage-drag/desktop.png'});
  await page.setViewportSize({width:640,height:600});
  assert.ok(await page.locator('.sample-detail').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.screenshot({path:'artifacts/stage-drag/compact.png'});
  assert.deepEqual(errors,[]);
  console.log('PASS: real pointer drag up/down across multiple stages; reload persistence; expanded content and free parameters preserved; no-op avoids writes; failure keeps original order; retry and menu sorting; 640px layout.');
 } catch(error) {if(page){await page.keyboard.press('Escape').catch(()=>{});console.error(JSON.stringify(await page.evaluate(()=>({ids:Array.from(document.querySelectorAll('[data-stage-id]')).map(el=>el.dataset.stageId),events:window.__dragEvents?.slice(-12),writes:window.__stageWrites})).catch(()=>({})),null,2));await page.screenshot({path:'artifacts/stage-drag/failure.png'}).catch(()=>{});}throw error;} finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
