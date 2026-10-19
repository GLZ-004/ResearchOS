# 阶段 3 验证记录

日期：2026-10-18。严格沿用两份原始需求中的状态纵向分组及任务字段；未实现阶段 4 样品 CRUD、阶段 5 备份恢复/打包。

## 修改内容

- StatusPage 接入任务创建、编辑、删除、状态切换及排序。TaskRow 提供单击展开备注、双击名称行内编辑、SVG 拖动手柄及状态/更多菜单；TaskEditor/TaskDialog 提供多行备注和原生模态确认。
- App 同步已提交任务快照，保存期间禁用页面切换；CSS 增加焦点、轻量菜单/输入、失败信息和投放位置提示，菜单限制在可视窗口。
- 新增 src/services/tasks.ts 和 Rust tasks.rs；task_action 在同一 BEGIN IMMEDIATE 事务中读取当前任务并执行变更、规范组内顺序，提交后返回真实数据。失败整体回滚，不提前改变前端列表。
- 创建使用稳定 UUID 及同步前端锁，防止双击/重试重复；同 ID 不同内容冲突时报错，不覆盖原记录。菜单与拖动使用同一个移动接口。
- tauri.conf.json 将 dragDropEnabled 设为 false，使 Windows WebView2 能接收 HTML5 页面拖动。没有增加文件拖放或附件功能。
- 原 SQLite migration 未修改，没有新增字段、表或重建用户数据库；Start-ResearchOS.bat 无需修改即可继续使用。

主要新增文件：src/features/tasks/TaskRow.tsx、TaskMenu.tsx、TaskEditor.tsx、TaskDialog.tsx，src/services/tasks.ts，src-tauri/src/tasks.rs、task_tests.rs，tests/StatusPage.test.tsx、native-tasks.cjs。修改 App/StatusPage/CSS、Rust lib/database 的命令注册与连接入口、Tauri 配置、测试 setup/App 断言和 README。

## 实际自动化结果

| 命令 | 结果 |
| --- | --- |
| npm test | 3 文件，14 项全部通过 |
| npm run build | TypeScript 检查与 Vite 生产构建通过 |
| cargo test --manifest-path src-tauri/Cargo.toml --lib --offline | 10 项全部通过 |
| cargo check --manifest-path src-tauri/Cargo.toml --offline | 通过 |
| cargo fmt --manifest-path src-tauri/Cargo.toml -- --check | 通过 |

新增前端测试先在阶段 2 页面上运行，6 项均因缺少操作失败，然后实现并验证通过。任务事务测试先由未实现入口返回错误，4 项失败，然后实现后与原 6 项数据层测试一起通过。

前端覆盖：必填/trim/default todo、双击重复提交、失败草稿保留及 UUID 复用、单击备注折叠、名称 Enter/Escape、菜单状态移动、多行备注、删除取消/失败保留、拖动失败计数不变、菜单方向键与 Escape 焦点恢复、备注保存失败仍保留多行修改。jsdom 的 dialog 方法仅做环境补全，真实模态行为另经原生测试验证。

SQLite 覆盖：新增/改名/删除、状态和同组顺序、跨状态移动 30 次、连续 sort_order、关闭连接重开后全部字段相等、创建请求幂等、空名/无效位置/不存在记录拒绝、并发 8 次创建无重复位置、SQL 触发器模拟排序中途写失败后完整回滚，以及阶段 2 的迁移/外键等回归测试。

## 原生测试

使用独立标识 com.researchos.phase2-verification 的测试库，未向正式数据库注入任务。

tests/native-tasks.cjs seed 通过 Playwright CDP 操作真正的 WebView2：

1. 通过表单创建 A/B/C，双击改名 A，菜单保存多行备注。
2. 菜单上移 C；状态图标菜单通过 Home/Enter 将 A 移到正在进行。
3. 使用真实鼠标 dragTo，将 B 跨组拖到已完成；创建 D，再同组拖到 C 前，核对数据库位置。
4. 通过菜单反复切换 A 的状态；取消删除 C 时记录保持，确认删除才移除。
5. 新建表单按 Escape 取消，不产生记录。
6. 1120/800/640px 核对列表无横向溢出，菜单在视口内，Escape 关闭。
7. 保存完整任务快照，关闭原生窗口、等待进程与开发命令正常退出，再重新启动。

tests/native-tasks.cjs verify 通过：对比重启后的完整快照，名称/多行备注/状态/顺序/创建和更新时间全部一致；随后通过删除确认界面清理测试任务，测试库为空。

重新通过 Start-ResearchOS.bat 启动正常标识，以 normal 模式只读验证：任务创建窗口可打开/Escape 取消，样品新建仍禁用，前后数据库快照一致。测试窗口关闭后 BAT 正常退出。

复现方式沿用阶段 2 的独立测试启动配置与临时 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223；配置 PLAYWRIGHT_MODULE 后运行 `node tests/native-tasks.cjs seed`，手动关闭/重启应用，再运行 `node tests/native-tasks.cjs verify`。测试脚本拒绝向正式标识写入。normal 模式仅验证正常 BAT 启动，不修改记录。正常使用 BAT 不需要设置调试参数。

截图：artifacts/phase-3/native-tasks.png、native-tasks-640.png、native-restarted.png、normal-bat-startup.png。快照只含独立测试任务。

## 保留边界与限制

- 样品新增编辑等仍禁用；备份恢复和安装包仍未实现。
- 折叠状态只在内存中保存，未新增设置表或第三个页面。
- 未做真实磁盘写满/断电测试；失败保护通过拒绝写入测试和 SQLite 事务失败注入验证。
- 开发编译仍有原有中文 linker stdout 警告，不影响启动；无新增依赖。

实现参考：[SQLite 事务](https://www.sqlite.org/lang_transaction.html)、[Tauri Windows 拖动配置](https://v2.tauri.app/reference/config/)、[HTML 拖动事件](https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API)。
