# macOS × Notion 界面改版验证

日期：2026-10-18。依据 `2026-10-18-macos-notion-ui-proposal.md` 完成第一版视觉实现。

## 实现范围

- `src/styles.css`：浅灰工具条、分段导航、石墨色主按钮、30px 页面标题、统一中性灰色板；优化侧栏、阶段与参数布局、菜单、输入框、对话框及危险确认按钮。
- `src/App.tsx`：为现有导航增加组件类名，页面切换逻辑保持原样。
- 样品侧栏按宽度使用 248／232／224／200px；窄窗口阶段日期换行，标题与编辑按钮分行。保持左右两栏。
- 焦点和拖动使用独立蓝色，避免主按钮改为石墨色后失去明确的落点提示。
- `tests/ui-design.cjs`：支持独立截图输出目录，增加 560px、空页面、30 条任务滚动和底部菜单检查。

未改动任务事件处理、数据库服务、Rust、迁移或 Tauri 窗口配置。原生窗口最小宽度仍是配置中的 640px；560px 是额外的浏览器布局检查。

## 实际结果

| 检查 | 结果 |
| --- | --- |
| `npm.cmd test` | 3 个文件，14 项通过 |
| `npm.cmd run build` | TypeScript 检查、Vite 生产构建通过 |
| 1440／1120／800／640／560px | 状态与样品页面无横向溢出；样品详情内部无横向溢出，保持两栏 |
| 任务入口与分组 | 唯一新建入口；待办 → 正在进行 → 已完成 |
| 长文本 | 中英文、化学式、备注、阶段标题、参数名和值可正常换行 |
| 菜单与失败弹窗 | 键盘方向键正常；保存失败后名称与备注保留 |
| 减少动态效果 | 过渡关闭 |
| 文字和主按钮对比度 | 所检查备注、完成任务与主按钮文字达到 4.5:1；备注对比度 6.12:1 |
| 空数据 | 状态三个空分组、样品空详情正常 |
| 30 条任务 | 内容区可滚动，滚动到底部后菜单完整位于窗口内 |
| 浏览器运行错误 | 无 pageerror |

已查看 1120px 状态、1120px 样品、560px 样品与 640px 错误弹窗截图，确认字号、层级、长文本换行和弹窗布局。

本次未重跑 Tauri 原生窗口和真实数据库重启验证；截图来自 Edge 浏览器注入的独立测试快照，不能视为原生窗口验证。没有向用户数据库写入示例记录。

初次测试受沙箱临时目录重命名权限及 Edge 启动限制影响，分别出现 EPERM 和浏览器关闭；在正常权限环境重跑后，前端测试和视觉检查通过。Vite 预览服务与浏览器在相同权限环境运行，以避免跨沙箱 localhost 连接超时。

## 预览与复现

截图位于 `artifacts/macos-notion/`，旧版 `artifacts/ui-design/` 保留用于对照。

- `status-1120.png`、`samples-1120.png`：常用窗口宽度。
- `status-560.png`、`samples-560.png`：额外窄窗口检查。
- `dialog-error-640.png`、`menu-640.png`：错误反馈和菜单。
- `status-empty-1120.png`、`samples-empty-1120.png`：空页面。
- `status-dense-menu-640.png`：30 条任务及底部菜单。

启动 `npm.cmd run dev` 后，在安装有 Playwright 和 Edge 的环境执行：

```powershell
$env:PLAYWRIGHT_MODULE = 'C:\Users\ASUS\.agents\skills\powerpoint\node_modules\playwright'
$env:UI_ARTIFACT_DIR = 'artifacts/macos-notion'
node tests/ui-design.cjs
```

Playwright 仅用于验证，未增加产品依赖。
