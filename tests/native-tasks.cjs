const { chromium }=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const phase=process.argv[2];
if (!['seed','verify','normal'].includes(phase)) throw Error('Expected seed, verify or normal');
(async()=>{
  fs.mkdirSync('artifacts/phase-3',{recursive:true});
  const browser=await chromium.connectOverCDP('http://127.0.0.1:9223');
  try {
    const page=browser.contexts()[0].pages().find(p=>p.url().startsWith('http://127.0.0.1:1420'));
    assert.ok(page);
    assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('plugin:app|identifier')),phase==='normal'?'com.researchos.desktop':'com.researchos.phase2-verification','Only write to isolated test DB');
    await page.getByRole('button',{name:/正在进行 \d+/}).waitFor();
    const snapshot=()=>page.evaluate(async()=>(await import('/src/services/database.ts')).loadSnapshot());
    if (phase==='normal') {
      const before=await snapshot();
      assert.equal(await page.getByRole('navigation').getByRole('button').count(),2);
      await page.getByRole('button',{name:'+ 新建任务',exact:true}).click();
      await page.getByRole('textbox',{name:'任务名称',exact:true}).waitFor();
      await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
      await page.screenshot({path:'artifacts/phase-3/normal-bat-startup.png'});
      await page.getByRole('button',{name:'样品',exact:true}).click();
      assert.ok(await page.getByRole('button',{name:'+ 新建项目',exact:true}).isEnabled());
      assert.deepEqual(await snapshot(),before,'Normal launcher verification must not modify user data');
      console.log('PASS normal: BAT launched; task editor opens/cancels; sample create entry enabled; normal database unchanged.');
      return;
    }
    const row=name=>page.locator('li.task-row').filter({has:page.getByRole('button',{name,exact:true})});
    const menu=async(name,item)=>{
      await page.getByRole('button',{name:`更多操作：${name}`,exact:true}).click();
      await page.getByRole('menuitem',{name:item,exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('.status-page')?.getAttribute('aria-busy')==='false');
    };
    async function create(name) {
      await page.getByRole('button',{name:'+ 新建任务',exact:true}).click();
      await page.getByRole('textbox',{name:'任务名称',exact:true}).fill(name);
      await page.getByRole('textbox',{name:'备注',exact:true}).fill(`记录 ${name}\n第二行`);
      await page.getByRole('button',{name:'创建任务',exact:true}).click();
      await page.getByRole('button',{name,exact:true}).waitFor();
    }
    if(phase==='seed') {
      assert.equal((await snapshot()).tasks.length,0,'Test DB must start empty');
      await create('任务 A');await create('任务 B');await create('任务 C');
      await page.getByRole('button',{name:'任务 A',exact:true}).dblclick();
      await page.getByRole('textbox',{name:'任务名称',exact:true}).fill('任务 A 已编辑');await page.keyboard.press('Enter');
      await page.getByRole('button',{name:'任务 A 已编辑',exact:true}).waitFor();
      await menu('任务 A 已编辑','编辑');
      await page.getByRole('textbox',{name:'备注',exact:true}).fill('SPS 记录\n1300–1400 °C');
      await page.getByRole('button',{name:'保存修改',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
      await menu('任务 C','上移');
      assert.deepEqual((await snapshot()).tasks.filter(t=>t.status==='todo').map(t=>t.title),['任务 A 已编辑','任务 C','任务 B']);
      await page.getByRole('button',{name:'更改状态：任务 A 已编辑（待办）',exact:true}).click();
      await page.keyboard.press('Home');await page.keyboard.press('Enter');
      await page.getByRole('button',{name:'正在进行 1',exact:true}).waitFor();
      // 真正的 Chromium 鼠标拖动，而非向服务直接发送移动请求。
      await row('任务 B').hover();
      await page.getByRole('button',{name:'拖动任务：任务 B',exact:true}).dragTo(page.getByRole('region',{name:'已完成',exact:true}));
      await page.getByRole('button',{name:'已完成 1',exact:true}).waitFor();
      await create('任务 D');
      await row('任务 D').hover();
      await page.getByRole('button',{name:'拖动任务：任务 D',exact:true}).dragTo(row('任务 C'),{targetPosition:{x:100,y:2}});
      await page.waitForFunction(()=>document.querySelector('.status-page')?.getAttribute('aria-busy')==='false');
      assert.deepEqual((await snapshot()).tasks.filter(t=>t.status==='todo').map(t=>t.title),['任务 D','任务 C']);
      for(const state of ['待办','正在进行','已完成','正在进行']) await menu('任务 A 已编辑',`移动到${state}`);
      await menu('任务 C','删除任务');await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal((await snapshot()).tasks.length,4);
      await menu('任务 C','删除任务');await page.getByRole('button',{name:'确认删除',exact:true}).click();await row('任务 C').waitFor({state:'hidden'});
      await page.getByRole('button',{name:'+ 新建任务',exact:true}).click();
      await page.getByRole('textbox',{name:'任务名称',exact:true}).fill('应取消');await page.keyboard.press('Escape');
      assert.equal((await snapshot()).tasks.length,3);
      await page.screenshot({path:'artifacts/phase-3/native-tasks.png'});
      for(const width of [1120,800,640]) {
        await page.setViewportSize({width,height:600});
        await page.getByRole('button',{name:'更多操作：任务 B',exact:true}).click();
        const box=await page.getByRole('menu').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=600,'Menu must fit viewport');
        await page.keyboard.press('Escape');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await page.screenshot({path:'artifacts/phase-3/native-tasks-640.png'});
      fs.writeFileSync('artifacts/phase-3/restart-snapshot.json',JSON.stringify(await snapshot(),null,2));
      console.log('PASS seed: UI create/edit/multiline notes/status/menu reorder/native cross-group and same-group mouse drag/delete confirmation/Esc/menu keyboard/three window widths.');
    } else {
      const expected=JSON.parse(fs.readFileSync('artifacts/phase-3/restart-snapshot.json','utf8'));
      assert.deepEqual(await snapshot(),expected);
      await page.getByText('SPS 记录\n1300–1400 °C',{exact:true}).waitFor();
      await page.screenshot({path:'artifacts/phase-3/native-restarted.png'});
      for(const task of expected.tasks) {await menu(task.title,'删除任务');await page.getByRole('button',{name:'确认删除',exact:true}).click();await row(task.title).waitFor({state:'hidden'});}
      assert.equal((await snapshot()).tasks.length,0);
      console.log('PASS verify: all fields, order, status and notes survive actual native process restart; test records removed through UI.');
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
