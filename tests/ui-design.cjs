// Browser-only fixture injection for visual QA. Never opens or writes a user database.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const outputDir=process.env.UI_ARTIFACT_DIR || 'artifacts/ui-design';
const longTitle='核对 Mo₂NiB₂-Cr 系列样品的 SPS 烧结记录、称量数据与 XRD 表征结果';
const sampleName='Cr-025 · 第二批重复验证样品';
const stageTitle='SPS 烧结与长阶段标题的换行检查';
const snapshot={
  experiments:[],
  tasks:[
    {id:'ui-1',title:longTitle,description:'核对样品编号与实验条件。\n温度 1300–1400 °C，压力 30 MPa。',status:'todo',sort_order:0},
    {id:'ui-2',title:'整理 Cr 占位偏好相关文献',description:'记录不同成分的对比依据。',status:'doing',sort_order:0},
    {id:'ui-3',title:'完成配料质量计算',description:'计算结果已复核。',status:'done',sort_order:0},
  ],
  projects:[{id:'p1',name:'Mo₂NiB₂ 基材料与多组分复合体系研究'},{id:'p2',name:'阻氚涂层'}],
  samples:[{id:'s1',project_id:'p1',name:sampleName,composition:'Mo₂NiB₂-Cr, x = 2.5；对比不同工艺条件下的相组成与显微组织。'}],
  stages:[{id:'st1',sample_id:'s1',title:stageTitle,stage_date:'2026-10-18',description:'保持阶段记录紧凑，展开后查看详细实验条件。\n支持补录历史阶段与重复阶段。',sort_order:0}],
  stage_parameters:[{id:'pa1',stage_id:'st1',name:'烧结温度',value:'1300–1400',unit:'°C',sort_order:0},{id:'pa2',stage_id:'st1',name:'保压时间',value:'15',unit:'min',sort_order:1},{id:'pa3',stage_id:'st1',name:'较长的实验条件参数名称',value:'未测 / pending verification',unit:'',sort_order:2}],
};
let fixture=snapshot;
function contrast(a,b) {
  const luminance=color=>{
    const rgb=color.match(/[\d.]+/g).slice(0,3).map(x=>{const v=Number(x)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
    return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
  };
  const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
(async()=>{
  fs.mkdirSync(outputDir,{recursive:true});
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/src/services/database.ts*',route=>route.fulfill({contentType:'application/javascript',body:`export async function databasePath(){return "fixture"};export async function loadSnapshot(){return ${JSON.stringify(fixture)}}; export async function mutateSnapshot(){throw new Error('测试保存失败')}; export async function deleteImpact(){return {samples:0,stages:0,stage_parameters:0}}`}));
    await page.route('**/src/services/tasks.ts*',route=>route.fulfill({contentType:'application/javascript',body:'export async function taskAction(){throw new Error("测试保存失败：请稍后重试。")}'}));
    await page.goto(process.env.UI_BASE_URL || 'http://127.0.0.1:1420');await page.getByRole('button',{name:'待办 1',exact:true}).waitFor();
    for(const width of [1440,1120,800,640,560]) {
      await page.setViewportSize({width,height:width>=1120?760:600});
      assert.deepEqual(await page.getByRole('region').evaluateAll(rows=>rows.map(r=>r.getAttribute('aria-label'))),['待办','正在进行','已完成']);
      assert.equal(await page.getByRole('button',{name:/新建任务/}).count(),1);
      assert.equal(await page.getByRole('button',{name:/添加任务/}).count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:`${outputDir}/status-${width}.png`});
    }
    await page.setViewportSize({width:640,height:600});
    const colors=await page.evaluate(()=>({
      note:getComputedStyle(document.querySelector('.task-note')).color,
      done:getComputedStyle(document.querySelector('.task-row.done .task-title')).color,
      white:getComputedStyle(document.body).getPropertyValue('--surface').trim(),
      primary:getComputedStyle(document.querySelector('.primary')).backgroundColor,
    }));
    assert.ok(contrast(colors.note,'rgb(255,255,255)')>=4.5);
    assert.ok(contrast(colors.done,'rgb(255,255,255)')>=4.5);
    assert.ok(contrast('rgb(255,255,255)',colors.primary)>=4.5);
    await page.getByRole('button',{name:'+ 新建任务',exact:true}).click();
    await page.getByRole('textbox',{name:'任务名称',exact:true}).fill('保留未保存输入');
    await page.getByRole('textbox',{name:'备注',exact:true}).fill('第一行\n第二行');
    await page.getByRole('button',{name:'创建任务',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'测试保存失败'}).waitFor();
    assert.equal(await page.getByRole('textbox',{name:'任务名称',exact:true}).inputValue(),'保留未保存输入');
    await page.screenshot({path:`${outputDir}/dialog-error-640.png`});
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:`更多操作：${longTitle}`,exact:true}).focus();await page.keyboard.press('Enter');
    await page.getByRole('menuitem',{name:'编辑',exact:true}).waitFor();await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'移动到正在进行');
    await page.screenshot({path:`${outputDir}/menu-640.png`});await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'样品',exact:true}).click();
    await page.getByRole('button',{name:snapshot.projects[0].name,exact:true}).click();
    await page.getByRole('button',{name:'阻氚涂层',exact:true}).click();
    await page.getByRole('button',{name:sampleName,exact:true}).click();await page.getByText(stageTitle,{exact:true}).click();
    for(const width of [1440,1120,800,640,560]) {
      await page.setViewportSize({width,height:width>=1120?760:600});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await page.locator('.sample-detail').evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert.equal(await page.locator('.samples-page').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
      await page.screenshot({path:`${outputDir}/samples-${width}.png`});
    }
    await page.setViewportSize({width:1120,height:760});
    const separator=page.getByRole('separator',{name:'调整侧栏宽度'});
    const grip=await separator.boundingBox();
    await page.mouse.move(grip.x+grip.width/2,grip.y+100);
    await page.mouse.down();await page.mouse.move(grip.x+200,grip.y+100);await page.mouse.up();
    assert.equal(await separator.getAttribute('aria-valuenow'),'360');
    await separator.focus();await page.keyboard.press('Home');
    assert.equal(await separator.getAttribute('aria-valuenow'),'200');
    await separator.dblclick();
    assert.equal(await separator.getAttribute('aria-valuenow'),'248');
    await page.getByText(stageTitle,{exact:true}).click();
    await page.locator('.stage-readonly').waitFor({state:'detached'});
    await page.getByText(stageTitle,{exact:true}).click();
    await page.locator('.stage-readonly').waitFor({state:'visible'});
    await page.screenshot({path:`${outputDir}/samples-refined-1120.png`});
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await page.locator('.sample-button').first().evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
    fixture={tasks:[],experiments:[],projects:[],samples:[],stages:[],stage_parameters:[]};
    await page.setViewportSize({width:1120,height:760});
    await page.reload();
    await page.getByRole('button',{name:'待办 0',exact:true}).waitFor();
    assert.equal(await page.getByText('暂无任务',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'正在进行 0',exact:true}).getAttribute('aria-expanded'),'false');
    await page.getByRole('button',{name:'正在进行 0',exact:true}).click();
    await page.getByText('暂无任务',{exact:true}).waitFor();
    await page.screenshot({path:`${outputDir}/status-empty-1120.png`});
    await page.getByRole('button',{name:'样品',exact:true}).click();
    await page.getByText('请选择一个样品',{exact:true}).waitFor();
    await page.screenshot({path:`${outputDir}/samples-empty-1120.png`});
    fixture={...snapshot,tasks:Array.from({length:30},(_,index)=>({...snapshot.tasks[index%3],id:`dense-${index}`,sort_order:index}))};
    await page.setViewportSize({width:640,height:600});
    await page.reload();
    await page.getByRole('button',{name:'待办 10',exact:true}).waitFor();
    assert.ok(await page.locator('.status-page').evaluate(el=>el.scrollHeight>el.clientHeight));
    await page.locator('.status-page').evaluate(el=>el.scrollTop=el.scrollHeight);
    await page.getByRole('region',{name:'已完成',exact:true}).getByRole('button',{name:/更多操作/}).last().focus();
    await page.keyboard.press('Enter');
    const bounds=await page.getByRole('menu').boundingBox();
    assert.ok(bounds && bounds.y>=0 && bounds.y+bounds.height<=600);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:`${outputDir}/status-dense-menu-640.png`});
    // Sparse working state matching the user's screenshots, still using fixture data only.
    fixture={...snapshot,tasks:[{...snapshot.tasks[0],title:'SPS制备 Cr–0、0.25',description:''},{...snapshot.tasks[1],title:'调研 MoNiB 在有机燃料部件的应用前景',description:'',status:'todo',sort_order:1}]};
    await page.setViewportSize({width:1120,height:760});await page.reload();
    await page.getByRole('button',{name:'待办 2',exact:true}).waitFor();
    assert.equal(await page.getByText('暂无任务',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'正在进行 0',exact:true}).getAttribute('aria-expanded'),'false');
    const taskButtonColor=await page.getByRole('button',{name:'+ 新建任务',exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor);
    const taskButtonHeight=await page.getByRole('button',{name:'+ 新建任务',exact:true}).evaluate(el=>el.getBoundingClientRect().height);
    assert.equal(await page.locator('.app-header').evaluate(el=>el.getBoundingClientRect().height),48);
    for(const row of await page.locator('.task-row').all()) assert.equal(await row.evaluate(el=>el.getBoundingClientRect().height),44);
    await page.mouse.move(1100,720);await page.screenshot({path:`${outputDir}/tasks-refined-1120.png`});
    await page.getByRole('button',{name:'样品',exact:true}).click();
    await page.getByRole('button',{name:snapshot.projects[0].name,exact:true}).click();
    await page.getByRole('button',{name:sampleName,exact:true}).click();
    const addStage=page.getByRole('button',{name:'+ 添加阶段',exact:true});
    assert.equal(await addStage.evaluate(el=>getComputedStyle(el).backgroundColor),taskButtonColor);
    assert.equal(await addStage.evaluate(el=>el.getBoundingClientRect().height),taskButtonHeight);
    await page.screenshot({path:`${outputDir}/samples-collapsed-1120.png`});
    assert.deepEqual(errors,[]);
    console.log(`PASS: five desktop widths (560–1440); task/sample long text; two-column samples; unified creation buttons; compact empty groups; 48px toolbar; 44px task rows; one create entry; ordered groups; keyboard menu; error draft retention; reduced motion; empty pages; 30-task scrolling and bottom menu; text/button contrast >=4.5:1 (notes ${contrast(colors.note,'rgb(255,255,255)').toFixed(2)}).`);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
