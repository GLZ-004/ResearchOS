# 阶段 1 实施计划

开发依据：根目录 ResearchOS_REQUIREMENTS.md 和 ResearchOS_STATUS_DESIGN_ADDENDUM.md。状态页布局以补充文档为准；本次仅执行阶段 1。

1. 检查 Windows、Node/npm、Rust MSVC、C++ Build Tools、Windows SDK、WebView2 和 VS Code。
2. 手动初始化 Tauri 2 + React + TypeScript + Vite，保留根目录需求文件，不加入 SQL 或其他业务插件。
3. App 提供两个一级页面及常驻演示说明；StatusPage 展示纵向三个任务分组和独立折叠；SamplesPage 提供 260px 左侧项目/样品树、空选择提示与右侧静态详情。仅使用 React 内存状态切换演示，不实现业务写入。
4. CSS 使用冷白、中性灰、局部蓝灰/灰绿状态 SVG，系统中文字体，22px 页标题、14px 列表、920px 状态内容上限。所有折叠和选择使用原生按钮与清晰焦点。未实现的写操作禁用并注明阶段边界。
5. 运行类型检查、前端构建、UI 交互检查、Rust/Tauri 检查，实际执行 npm run tauri dev 并检查 Windows 窗口。记录真实结果；不将浏览器预览等同桌面验证。
6. README 提供 VS Code 启动步骤、阶段限制、环境检查与测试记录。不推进阶段 2。

文件职责：package/tsconfig/vite 配置开发命令；src-tauri 管理原生窗口；src/App.tsx 管理两页面导航；src/pages 管理各静态页面；src/demo.ts 存放明确标识的演示内容；src/styles.css 管理界面样式；tests 管理阶段 1 UI 验证。
