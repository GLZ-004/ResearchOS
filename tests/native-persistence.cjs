// Connect only to a test-launched WebView2, never the user's normal database.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const phase = process.argv[2];
if (!['seed', 'verify', 'empty'].includes(phase)) throw Error('Usage: node tests/native-persistence.cjs seed|verify|empty');
(async () => {
  fs.mkdirSync('artifacts/phase-2', { recursive: true });
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
  try {
    const page = browser.contexts()[0].pages().find(p => p.url().startsWith('http://127.0.0.1:1420'));
    assert.ok(page, 'ResearchOS WebView2 page must exist');
    const identifier = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:app|identifier'));
    assert.equal(identifier, phase === 'empty' ? 'com.researchos.desktop' : 'com.researchos.phase2-verification', 'Refuse to modify a normal user database');
    await page.getByRole('button', { name: /正在进行 \d+/ }).waitFor();
    if (phase === 'empty') {
      const snapshot = await page.evaluate(async () => (await import('/src/services/database.ts')).loadSnapshot());
      assert.ok(Object.values(snapshot).every(rows => rows.length === 0), 'New user database must not be seeded');
      await page.screenshot({ path: 'artifacts/phase-2/native-empty-status.png' });
      await page.getByRole('button', { name: '样品', exact: true }).click();
      await page.getByText('暂无项目', { exact: true }).waitFor();
      await page.getByText('请选择一个样品', { exact: true }).waitFor();
      for (const width of [1120, 800, 640]) {
        await page.setViewportSize({ width, height: 600 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}`);
      }
      await page.screenshot({ path: 'artifacts/phase-2/native-empty-samples.png' });
      console.log('PASS empty: standard app identifier, plugin database initialization, no demo records, both empty pages, 640/800/1120px layout.');
      return;
    }
    if (phase === 'seed') {
      const snapshot = await page.evaluate(async () => {
        const db = await import('/src/services/database.ts');
        const before = await db.loadSnapshot();
        if (Object.values(before).some(rows => rows.length)) throw Error('Test database must start empty');
        const task = await db.createRecord({ entity: 'task', title: '重启持久化测试', description: '多行\n备注', status: 'doing', sort_order: 4 });
        const project = await db.createRecord({ entity: 'project', name: '验证材料' });
        const sample = await db.createRecord({ entity: 'sample', project_id: project, name: 'Cr-025', composition: 'Mo₂NiB₂-Cr, x = 2.5' });
        const stage = await db.createRecord({ entity: 'stage', sample_id: sample, title: 'SPS 烧结', stage_date: '2026-10-18', description: '真实 SQLite 测试', sort_order: 0 });
        await db.createRecord({ entity: 'stage_parameter', stage_id: stage, name: '温度', value: '1300–1400 / 未测', unit: '°C', sort_order: 0 });
        await db.updateRecord(task, { entity: 'task', title: '重启持久化测试', description: '更新后\n保持备注', status: 'doing', sort_order: 7 });
        const committed = await db.loadSnapshot();
        try {
          await db.mutate([
            { operation: 'create', record: { entity: 'task', title: '必须回滚', description: '', status: 'todo', sort_order: 0 } },
            { operation: 'create', record: { entity: 'sample', project_id: 'missing', name: '悬空样品', composition: '' } },
          ]);
          throw Error('Invalid batch unexpectedly succeeded');
        } catch (error) {
          if (!String(error).includes('FOREIGN KEY')) throw error;
        }
        if (JSON.stringify(await db.loadSnapshot()) !== JSON.stringify(committed)) throw Error('Batch failed to roll back');
        return committed;
      });
      fs.writeFileSync('artifacts/phase-2/restart-snapshot.json', JSON.stringify(snapshot, null, 2));
      await page.reload();
      await page.getByText('重启持久化测试', { exact: true }).waitFor();
      console.log('PASS seed: official plugin initialization, five-table IPC CRUD, parameter text, transaction rollback, reload.');
    } else {
      const expected = JSON.parse(fs.readFileSync('artifacts/phase-2/restart-snapshot.json', 'utf8'));
      const actual = await page.evaluate(async () => (await import('/src/services/database.ts')).loadSnapshot());
      assert.deepEqual(actual, expected, 'All fields must survive a native process restart');
      await page.getByText('重启持久化测试', { exact: true }).waitFor();
      await page.screenshot({ path: 'artifacts/phase-2/native-status.png' });
      await page.getByRole('button', { name: '样品', exact: true }).click();
      await page.getByRole('button', { name: '验证材料', exact: true }).click();
      await page.getByRole('button', { name: 'Cr-025', exact: true }).click();
      await page.getByText('SPS 烧结', { exact: true }).click();
      await page.getByText('1300–1400 / 未测 °C', { exact: true }).waitFor();
      await page.screenshot({ path: 'artifacts/phase-2/native-samples.png' });
      await page.evaluate(async () => {
        const db = await import('/src/services/database.ts');
        const data = await db.loadSnapshot();
        const project = data.projects[0].id;
        const impact = await db.deleteImpact('project', project);
        if (impact.samples !== 1 || impact.stages !== 1 || impact.stage_parameters !== 1) throw Error('Incorrect cascade counts');
        await db.deleteRecord('project', project, true);
        await db.deleteRecord('task', data.tasks[0].id, true);
        if (Object.values(await db.loadSnapshot()).some(rows => rows.length)) throw Error('Test cleanup failed');
      });
      console.log('PASS verify: actual native process restart preserved exact five-table snapshot; rendered persisted data; cascade counts and cleanup passed.');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
