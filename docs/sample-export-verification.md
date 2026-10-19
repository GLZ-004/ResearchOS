# 样品 TXT 导出验证

日期：2026-10-19。范围：按样品选择阶段导出可读 TXT。备份恢复与安装包未包含在本次修改中。

## 使用

1. 在样品页选择样品，点击详情标题旁「导出 TXT」。
2. 默认勾选全部阶段，可逐项选择、全选或取消全选。阶段按现有顺序显示序号、名称、日期，同名阶段也可区分；有阶段时不能零选导出，无阶段则仅导出基本信息。
3. 点击「选择位置并导出」，在 Windows 系统保存窗口自由选择文件夹和文件名。默认名称为样品名称.txt，非法文件名字符被替换；扩展名需为 .txt。已有文件由系统询问是否替换。
4. 保存成功显示完整路径；取消系统保存窗口保留阶段选择，不显示成功。写入失败显示原因，保留选择便于重试。

内容包括所属项目、样品名称、成分，以及选中阶段的名称、日期、描述、全部参数名称/值/单位。按当前阶段与参数顺序排列，保留原始阶段编号、自由文本、Unicode 和多行文字。编码为 UTF-8 BOM，换行为 CRLF。导出使用当前已加载并保存的记录快照，不修改数据库。

## 实现

- `src/services/sampleExport.ts`：按样品和阶段 ID 筛选、稳定排序、文本格式、默认文件名及导出 IPC。
- `src/features/samples/SampleExportDialog.tsx`：阶段多选、全选/取消全选、计数和错误/提交状态。
- `src/pages/SamplesPage.tsx`、`src/styles.css`：入口、导出锁、成功路径、保持两栏与现有样式。
- `src-tauri/src/export.rs`：由 Tauri 官方 dialog 插件打开系统另存为窗口；不接受前端指定写入路径。使用同目录临时文件完整写入并同步后再替换目标，失败清理临时文件并保留已有文件。
- `src-tauri/src/lib.rs`、`Cargo.toml`、`Cargo.lock`：注册插件与导出命令，新增 dialog 2.8.3，使用已存在的 tempfile 作为运行依赖；最低 Rust 版本随插件调整为 1.90（本机 1.98）。前端无需新增依赖或文件系统权限。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| 新增前端测试的首次运行 | 3 项均因缺少「导出 TXT」按钮失败，随后实现通过 |
| 新增 Rust 测试的首次运行 | 写入与取消测试因未实现而失败，随后实现通过 |
| npm test | 6 文件、28 项通过；含部分导出、默认全选、取消全选、零选禁用、取消不保存、失败保留选择、重复提交锁、无阶段导出、多行中文、阶段/参数顺序和跨样品隔离 |
| npm run build | TypeScript 检查与 Vite 生产构建通过 |
| cargo test --lib --offline | 15 项通过；新增 4 项验证自选中文目录/文件名、UTF-8 BOM、替换、取消、非 TXT 拒绝、无效目录、替换失败清理、锁定目标文件失败保留原内容 |
| cargo check --offline | 通过 |
| cargo fmt -- --check | 通过 |
| 原生桌面 1440/1120/800/640px | 18 阶段选择列表可滚动，长标题换行，页面及弹窗无横向溢出 |
| 原生部分选择 | 只选择第 1、3 阶段，实际 TXT 仅包含它们及所属参数，保留编号、多行内容与中文 |
| 原生另存为取消 | 不生成导出结果，勾选状态保留，不显示成功 |
| 原生自定义保存 | 保存到 artifacts/export/自由选择的文件夹/自定义阶段记录.txt，内容逐项核对且含 BOM |
| 原生全选与覆盖 | 18 阶段全部导出，已有文件出现系统「确认另存为」并确认后替换成功 |
| 数据安全 | 整个原生导出过程前后数据库快照完全相同；测试项目及其样品/阶段/参数已清理 |
| 代码审查 | 独立只读审查未发现阻塞问题 |

原生验证使用独立标识 `com.researchos.export-verification`，没有读取或修改正常用户数据库。脚本 `tests/native-export.cjs` 在写入前检查标识；Windows UI Automation 辅助脚本只操作标题为「ResearchOS 导出验证」的测试窗口，输出路径限定在 artifacts/export 内。

复现：设置临时 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9226`，执行 `npm run tauri dev -- --config tests/tauri.export.conf.json`；随后设置 `PLAYWRIGHT_MODULE` 指向本机已安装的 Playwright 并运行 `node tests/native-export.cjs`。不需要为正常使用启用调试端口。

截图与结果：`artifacts/export/native-selection-*.png`、`native-export-success.png`、`native-result.json`。未进行物理断电或真实磁盘写满模拟。构建有原先的 Rust linker_messages 提示和沙箱硬链接缓存回退提示，均未影响通过。
