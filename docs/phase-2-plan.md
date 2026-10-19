# 阶段 2：SQLite 持久化

依据根目录两份需求；仅推进阶段 2。状态纵向分组、样品两栏保持。

- 官方 SQL 插件注册版本 1 迁移；数据库位于插件的 Windows 应用配置/数据目录，不使用源代码或安装目录。首次加载才迁移，失败显示错误并允许重试。
- 五张表、必要外键/索引、非空名称、状态/顺序检查；时间为 UTC ISO 8601，日期可空；不将参数值转换为数值。
- Rust 通过官方插件共享的 SQLx 连接池执行参数化查询；一个批次使用一个事务连接，出错整体回滚。每次业务事务显式验证外键开启。
- TypeScript 业务类型与数据访问服务；React 页面读取数据库快照，移除演示数据与演示说明，提供加载/失败/空状态。CRUD 仅建立数据层接口，不提前实现阶段 3/4 表单、菜单或排序交互。
- 测试先验证空状态/错误处理预期；数据库测试使用独立临时文件，覆盖五表 CRUD、Unicode/重复名称/自由参数文本、关联/外键、事务回滚、迁移失败、重开保留数据与迁移不重置。
- 实际启动 Tauri，检查插件初始化、数据库文件及空状态；编译/类型检查/UI 测试通过后更新 README 和阶段记录，等待用户继续。

主要文件：src-tauri/migrations/001_initial.sql、src-tauri/src/database.rs、src-tauri/src/database_tests.rs、src-tauri/src/lib.rs、src/types.ts、src/services/database.ts、src/App.tsx、src/pages/*、tests/*。
