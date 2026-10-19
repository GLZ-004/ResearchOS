# 阶段 2 验证记录

日期：2026-10-18。环境沿用阶段 1：Windows x64 10.0.26200；Node 22.17.1 / npm 10.9.2；Rust/Cargo 1.98.0 MSVC；VS Build Tools 2022、SDK 10.0.26100.0、WebView2 155.0.4283.62。官方 SQL 插件 JS/Rust 实际解析版本 2.6.0，SQLx 0.8.6。

## 范围

新增五表迁移、数据类型和基础 CRUD/事务。两页改为数据库读取并移除演示数据；新增编辑界面、拖拽、排序菜单、备份与安装包未实现。两份原始需求文件未修改。

修改文件包括 package.json/lock、src-tauri/Cargo.toml/lock、capabilities/default.json、src-tauri/src/lib.rs、src/App.tsx、两页组件、styles.css、README、tests/App.test.tsx 和 visual-smoke.cjs。新增 database.rs/database_tests.rs、001_initial.sql、src/types.ts、src/services/database.ts、tests/database.test.ts、tests/native-persistence.cjs 与独立测试配置；删除 src/demo.ts。

## 自动化结果

- 前端 7/7，通过空状态、真实快照关联展示、加载/失败/重试、两入口、组折叠/键盘、初始化去重、浏览器拒绝访问。
- Rust/SQLite 6/6，覆盖五表 CRUD、重开与迁移数据不重置、事务回滚、外键/级联/删除确认、文本值、重复记录、输入校验、同批父子创建、未来迁移/失败迁移/篡改校验和与未知新版本。
- npm run build、cargo check --offline、cargo fmt --check 均通过；npm 安装审计 0 漏洞。

## 原生应用实测

使用 `tests/tauri.persistence.conf.json` 合并配置，将测试标识设为 `com.researchos.phase2-verification`，与正式数据库完全分开。其测试文件位于 `%APPDATA%\com.researchos.phase2-verification\researchos.db`。

1. 启动独立测试应用，官方插件真实创建数据库并迁移。
2. 在原生 WebView2 中调用实际 TypeScript 服务，通过 Tauri IPC 创建五表记录，更新任务；验证自由文本和失败批次回滚。
3. 保存快照，正常关闭窗口，确认原进程退出。
4. 用相同测试配置重新启动新的原生进程。
5. 读取快照，与关闭前全部字段比较一致；确认两页渲染持久化任务及样品阶段参数。
6. 核对项目删除影响为 1 样品/1 阶段/1 参数，删除测试项目和测试任务，确认测试库业务表为空。
7. 使用正常 `npm run tauri dev` 启动正式标识，读取正式空库；确认无演示数据、两页空状态、三个窗口宽度布局。没有向正式库写测试记录。

产物：`artifacts/phase-2/native-status.png`、`native-samples.png` 为重启后的真实 WebView2 截图；`native-empty-status.png`、`native-empty-samples.png` 为正式新库截图；`restart-snapshot.json` 只包含独立测试数据。

可选复现需要本机已安装 Playwright/Edge。本次复用 `C:\Users\ASUS\.agents\skills\powerpoint\node_modules\playwright` 模块，没有将 Playwright 加入应用依赖。关闭现有开发窗口，终端 A：

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9223'
npm.cmd run tauri -- dev --config D:\ReserchOS\tests\tauri.persistence.conf.json
```

等待编译和窗口加载完毕，终端 B：

```powershell
$env:PLAYWRIGHT_MODULE = 'C:\Users\ASUS\.agents\skills\powerpoint\node_modules\playwright'
node tests/native-persistence.cjs seed
```

手动关闭应用并等待终端 A 退出；终端 A 用同样命令重启后，终端 B：

```powershell
node tests/native-persistence.cjs verify
```

seed 要求测试库初始为空；脚本校验应用标识，拒绝向正式库写入。verify 校验后清理测试记录。测试中断时保留测试库和快照，检查后再继续，不要删除正式数据库。正常开发不需要设置远程调试参数；测试结束关闭该终端即可。

## 注意与未测项目

- 官方插件的 load 失败会消费迁移定义，Rust 使用前再次运行同一来源的版本/校验和检查，防止重试绕过失败迁移。
- 外键 PRAGMA 按业务连接启用且确认，未放入迁移事务当作全局开关。
- 没有使用连接池的独立 SQL 调用拼接 BEGIN/COMMIT；事务内查询使用同一个连接。
- npm/Rust 下载在工具沙箱内受网络限制，下载和实际原生验证在授权环境执行。没有改动系统代理；Cargo 下载临时绕过不可用本机代理。
- 一次原生检查早于首次编译结束，CDP 连接被拒绝；等窗口完成加载后重跑通过。这是测试时序，不是应用启动失败。
- 磁盘写满、断电、备份恢复、安装包、完整页面 CRUD/排序交互尚未验证，不属于本阶段完成声明。

官方依据：[Tauri SQL 插件](https://v2.tauri.app/plugin/sql/)、[插件连接与路径源码](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/sql/src/wrapper.rs)、[插件加载/迁移源码](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/sql/src/commands.rs)。实现同时检查了本机安装的 2.6.0 源码。
