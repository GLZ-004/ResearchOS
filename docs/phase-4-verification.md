# 阶段 4：样品功能验证

日期：2026-10-18。范围为既定样品功能，不包含阶段 5 的备份恢复或安装包。

## 已实现

- 项目新建、重命名、删除；点击仅展开／折叠，允许多个项目展开。
- 项目下新建样品，自动选中；编辑名称和自由文本成分，删除样品。
- 阶段新增、编辑、删除、上移／下移；名称允许重复，日期可空，可补录历史日期，顺序由用户决定。
- 阶段表单中自由添加、修改、移除、上移／下移参数；参数值为自由文本，不转换数值，单位可空。
- 阶段与参数草稿一次事务保存，取消／Escape 不写入，失败保留输入；保存中锁定重复提交与导航。
- 删除项目／样品／阶段前查询关联记录数量并要求确认；查询失败只能重试或取消。
- 保持两栏、现有 macOS × Notion 样式、轻量菜单与模态表单，无新依赖、附件或第三页面。

## 文件

- `src/pages/SamplesPage.tsx`：树形导航、选中详情、菜单、删除确认、事务结果回写。
- `src/features/samples/RecordEditor.tsx`、`StageEditor.tsx`：项目／样品及阶段／参数表单。
- `src/services/samples.ts`：阶段参数批次与阶段排序；`src/services/database.ts`：新事务快照 IPC 封装。
- `src-tauri/src/database.rs`、`lib.rs`：复用原有写入规则；增加写入和结果读取共用事务的 `db_mutate_snapshot`，提交成功才返回结果；旧接口保留显式失败回滚。
- `src/App.tsx`：样品数据回写与共享写入锁；`src/styles.css`：树菜单、阶段菜单、参数草稿与删除影响样式。
- `tests/SamplesPage.test.tsx`、`samples.test.ts`、`src-tauri/src/database_tests.rs`：新增回归。
- `tests/native-samples.cjs`、`tauri.samples.conf.json`：独立原生测试；`native-launcher.cjs`：正常 BAT 配置只读验证。
- `tests/ui-design.cjs`：兼容新数据库导出，保留旧视觉检查；`native-tasks.cjs` 更新正常配置样品入口的预期。

现有迁移、数据库位置、任务业务命令和 BAT 内容未修改。

## 实际检查结果

| 检查 | 实际结果 |
| --- | --- |
| `npm.cmd test` | 5 个文件、22 项通过 |
| `npm.cmd run build` | TypeScript 与 Vite 生产构建通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib --offline` | 11 项真实 SQLite 测试通过，独立临时数据库 |
| `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | 通过 |
| 独立原生配置：项目、样品 | 创建、重命名／编辑、同名样品、删除通过 |
| 独立原生配置：阶段 | 重复名称、日期不强制排序、上移、编辑、日期清空、取消／确认删除通过 |
| 独立原生配置：参数 | 文本与范围、单位、新增、编辑、排序、移除并新增替换、取消移除不写入通过 |
| 真实进程关闭并重启 | 所有 ID、名称、成分、阶段、日期、描述、参数、顺序及时间字段与关闭前完整快照一致 |
| 项目级联删除 | 确认前展示 1 个样品、1 个阶段、2 个参数；确认后关联记录全清除，独立任务保留 |
| 原生布局 | 640／800／1120／1440px 两栏与阶段表单均无横向溢出；对话框长内容可纵向滚动 |
| 浏览器视觉回归 | 560–1440px 五种宽度、长文本、空页、30 条任务滚动、底部菜单、减少动态效果和对比度检查通过 |
| 失败路径 | UI 测试验证失败保留输入、稳定草稿 ID、关联数量失败禁止确认、查询重试；SQLite 测试验证批次失败整体回滚 |
| 原 BAT 正常配置 | 启动成功；项目表单能打开和取消；操作前后完整用户快照一致 |
| 独立只读代码审查 | 未发现阻断或重要缺陷；审查未写入数据库 |

原生独立测试使用 `com.researchos.phase4-verification` 标识，脚本写入前断言标识，测试记录最终通过确认删除清理。正常用户库只做快照读取与打开／取消表单，未写入演示记录。

已查看 `native-samples-1120.png` 与 `stage-editor-640.png`，确认详情层级与参数表单；重启及删除影响截图也已保存。原生构建仍有此前的 linker stdout 库生成提示，不影响运行。

## 复现

在没有其他服务占用 1420 端口时启动独立配置：

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9224'
npm.cmd run tauri dev -- --config tests/tauri.samples.conf.json
```

另一终端运行：

```powershell
$env:PLAYWRIGHT_MODULE = 'C:\Users\ASUS\.agents\skills\powerpoint\node_modules\playwright'
node tests/native-samples.cjs seed
```

关闭独立应用及其开发服务，再按同一配置启动，然后运行 `node tests/native-samples.cjs verify`。该步骤比对 `artifacts/phase-4/restart-snapshot.json` 后经 UI 确认删除测试项目，断言独立任务仍在，最后清理测试任务。

正常配置 BAT 只读验证另使用调试端口 9225 与 `node tests/native-launcher.cjs`。日常启动无需设置任何调试变量。

验证结束后已关闭本次启动的测试与正常配置进程；再次检查 1420 端口无监听，可直接使用原 BAT 启动。

截图：`artifacts/phase-4/`；附加浏览器回归：`artifacts/phase-4/visual/`。参数表单内容超过窗口时可滚动，保存按钮位于表单末尾。

## 本阶段边界

阶段与参数通过上移／下移排序，未增加拖拽；项目和样品不增加原需求没有的排序字段。展开与选择偏好仍只保存在内存。备份恢复和安装包留到阶段 5；未进行磁盘写满的真实硬件模拟。
