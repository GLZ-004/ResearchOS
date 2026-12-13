use super::*;
use crate::database::{self, Mutation};
use serde_json::json;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};

fn paths(root: &Path) -> StoragePaths {
    StoragePaths {
        database: root.join("程序目录/researchos.db"),
        legacy: root.join("旧数据/researchos.db"),
        config: root.join("配置目录"),
        backups: root.join("备份目录"),
    }
}
fn storage(root: &Path) -> PortableStorage {
    PortableStorage::new(Ok(paths(root)))
}
async fn fixture(path: &Path, label: &str) -> SqlitePool {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(true)
                .journal_mode(SqliteJournalMode::Wal),
        )
        .await
        .unwrap();
    database::ensure_migrated(&pool).await.unwrap();
    let t = uuid::Uuid::new_v4().to_string();
    let p = uuid::Uuid::new_v4().to_string();
    let s = uuid::Uuid::new_v4().to_string();
    let st = uuid::Uuid::new_v4().to_string();
    let pa = uuid::Uuid::new_v4().to_string();
    let changes:Vec<Mutation>=serde_json::from_value(json!([
        {"operation":"create","id":t,"record":{"entity":"task","title":label,"description":"备注\n中文","status":"doing","sort_order":0}},
        {"operation":"create","id":p,"record":{"entity":"project","name":"项目"}},
        {"operation":"create","id":s,"record":{"entity":"sample","project_id":p,"name":"样品","composition":"Mo₂NiB₂"}},
        {"operation":"create","id":st,"record":{"entity":"stage","sample_id":s,"title":"烧结","stage_date":"2026-10-19","description":"多行\n描述","sort_order":0}},
        {"operation":"create","id":pa,"record":{"entity":"stage_parameter","stage_id":st,"name":"温度","value":"1200–1300 / 未测","unit":"℃","sort_order":0}}
    ])).unwrap();
    database::mutate(&pool, changes).await.unwrap();
    pool
}

#[test]
fn resolves_next_to_exe_and_keeps_test_profiles_separate() {
    let exe = Path::new("D:/中文 软件/ResearchOS.exe");
    assert_eq!(
        database_path(exe, "com.researchos.desktop").unwrap(),
        exe.parent().unwrap().join("researchos.db")
    );
    let test = database_path(exe, "com.researchos.export-verification").unwrap();
    assert_eq!(test.parent(), exe.parent());
    assert_ne!(
        test.file_name(),
        Some(std::ffi::OsStr::new("researchos.db"))
    );
    assert!(database_path(Path::new("/"), "com.researchos.desktop").is_err());
}

#[test]
fn migrates_full_committed_wal_snapshot_and_keeps_source_unchanged() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let old = fixture(&p.legacy, "旧库已提交的记录").await;
        assert!(p.legacy.with_extension("db-wal").exists());
        let before = database::snapshot(&old).await.unwrap();
        let original = std::fs::read(&p.legacy).unwrap();
        let state = storage(root.path());
        let pool = state.pool().await.unwrap();
        assert_eq!(database::snapshot(&pool).await.unwrap(), before);
        assert_eq!(database::snapshot(&old).await.unwrap(), before);
        assert_eq!(std::fs::read(&p.legacy).unwrap(), original);
        pool.close().await;
        old.close().await;
        let pool = storage(root.path()).pool().await.unwrap();
        assert_eq!(database::snapshot(&pool).await.unwrap(), before);
        pool.close().await;
    });
}

#[test]
fn existing_portable_database_wins_without_reading_or_overwriting_legacy() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        let local = fixture(&p.database, "同目录数据").await;
        let expected = database::snapshot(&local).await.unwrap();
        local.close().await;
        std::fs::create_dir_all(p.legacy.parent().unwrap()).unwrap();
        std::fs::write(&p.legacy, b"invalid legacy should never be opened").unwrap();
        let pool = storage(root.path()).pool().await.unwrap();
        assert_eq!(database::snapshot(&pool).await.unwrap(), expected);
        pool.close().await;
    });
}

#[test]
fn failed_migration_leaves_no_empty_database_and_can_retry_after_fix() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        std::fs::create_dir_all(p.legacy.parent().unwrap()).unwrap();
        std::fs::write(&p.legacy, b"broken source").unwrap();
        let state = storage(root.path());
        assert!(state.pool().await.is_err());
        assert!(!p.database.exists());
        assert_eq!(std::fs::read(&p.legacy).unwrap(), b"broken source");
        assert_eq!(
            std::fs::read_dir(p.database.parent().unwrap())
                .unwrap()
                .count(),
            0
        );
        std::fs::remove_file(&p.legacy).unwrap();
        let old = fixture(&p.legacy, "重试成功").await;
        old.close().await;
        let pool = state.pool().await.unwrap();
        assert_eq!(
            database::snapshot(&pool).await.unwrap().tasks[0].title,
            "重试成功"
        );
        pool.close().await;
    });
}

#[test]
fn clean_start_is_empty_concurrent_initialization_is_shared_and_move_keeps_data() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = std::sync::Arc::new(storage(root.path()));
        let a = state.clone();
        let b = state.clone();
        let first = tauri::async_runtime::spawn(async move { a.pool().await.unwrap() });
        let second = tauri::async_runtime::spawn(async move { b.pool().await.unwrap() });
        let pool = first.await.unwrap();
        let other = second.await.unwrap();
        assert_eq!(
            database::snapshot(&pool).await.unwrap(),
            database::Snapshot::default()
        );
        let changes = serde_json::from_value(
            json!([{"operation":"create","record":{"entity":"project","name":"移动后保留"}}]),
        )
        .unwrap();
        database::mutate(&pool, changes).await.unwrap();
        let expected = database::snapshot(&other).await.unwrap();
        // Model a fully exited process: SQLx pool close can drop a late-returning
        // SQLite worker asynchronously, while Windows still holds its file.
        while pool.size() > 0 {
            pool.acquire().await.unwrap().close().await.unwrap();
        }
        pool.close().await;
        let folder = root.path().join("移动后的目录");
        std::fs::create_dir(&folder).unwrap();
        std::fs::rename(&p.database, folder.join("researchos.db")).unwrap();
        let moved = PortableStorage::new(Ok(StoragePaths {
            database: folder.join("researchos.db"),
            legacy: p.legacy,
            config: p.config,
            backups: p.backups,
        }));
        let pool = moved.pool().await.unwrap();
        assert_eq!(database::snapshot(&pool).await.unwrap(), expected);
        pool.close().await;
    });
}

#[test]
fn invalid_existing_database_and_unwritable_folder_do_not_fall_back_to_old_location() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        std::fs::write(&p.database, b"not a database").unwrap();
        assert!(storage(root.path()).pool().await.is_err());
        assert_eq!(std::fs::read(&p.database).unwrap(), b"not a database");
        let unavailable = PortableStorage::new(Ok(StoragePaths {
            database: root.path().join("missing/researchos.db"),
            legacy: p.legacy,
            config: p.config,
            backups: p.backups,
        }));
        assert!(unavailable.pool().await.is_err());
        assert!(!root.path().join("missing").exists());
    });
}

#[test]
fn separate_instances_racing_first_migration_do_not_overwrite_destination() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let old = fixture(&p.legacy, "并发迁移保留全部数据").await;
        let expected = database::snapshot(&old).await.unwrap();
        let a = storage(root.path());
        let b = storage(root.path());
        let first = tauri::async_runtime::spawn(async move { a.pool().await.unwrap() });
        let second = tauri::async_runtime::spawn(async move { b.pool().await.unwrap() });
        let a = first.await.unwrap();
        let b = second.await.unwrap();
        assert_eq!(database::snapshot(&a).await.unwrap(), expected);
        assert_eq!(database::snapshot(&b).await.unwrap(), expected);
        a.close().await;
        b.close().await;
        old.close().await;
        assert_eq!(
            std::fs::read_dir(p.database.parent().unwrap())
                .unwrap()
                .count(),
            1
        );
    });
}

#[test]
fn newer_legacy_version_is_rejected_without_publishing_or_modifying_source() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let old = fixture(&p.legacy, "来自未来版本的数据").await;
        sqlx::query("INSERT INTO _sqlx_migrations (version,description,success,checksum,execution_time) SELECT 99,'future',success,checksum,execution_time FROM _sqlx_migrations WHERE version=1").execute(&old).await.unwrap();
        let before = database::snapshot(&old).await.unwrap();
        assert!(storage(root.path())
            .pool()
            .await
            .unwrap_err()
            .contains("迁移校验失败"));
        assert!(!p.database.exists());
        assert_eq!(database::snapshot(&old).await.unwrap(), before);
        assert_eq!(
            std::fs::read_dir(p.database.parent().unwrap())
                .unwrap()
                .count(),
            0
        );
        old.close().await;
    });
}

#[test]
fn candidate_handles_are_closed_before_publish_or_cleanup() {
    tauri::async_runtime::block_on(async {
        for iteration in 0..40 {
            let root = tempfile::tempdir().unwrap();
            let p = paths(root.path());
            std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
            let old = fixture(&p.legacy, "句柄关闭验证").await;
            let future_version = iteration % 2 == 0;
            if future_version {
                sqlx::query("INSERT INTO _sqlx_migrations (version,description,success,checksum,execution_time) SELECT 99,'future',success,checksum,execution_time FROM _sqlx_migrations WHERE version=1").execute(&old).await.unwrap();
            }
            let state = storage(root.path());
            let opened = state.pool().await;
            if future_version {
                assert!(opened.unwrap_err().contains("迁移校验失败"));
                assert!(!p.database.exists());
            } else {
                let pool = opened.unwrap();
                assert_eq!(
                    database::snapshot(&pool).await.unwrap().tasks[0].title,
                    "句柄关闭验证"
                );
                pool.close().await;
            }
            assert_eq!(
                std::fs::read_dir(p.database.parent().unwrap())
                    .unwrap()
                    .count(),
                if future_version { 0 } else { 1 },
                "temporary candidate must be closed and removed on iteration {iteration}"
            );
            old.close().await;
        }
    });
}

async fn read_snapshot(path: &Path) -> database::Snapshot {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(false),
        )
        .await
        .unwrap();
    let snapshot = database::snapshot(&pool).await.unwrap();
    pool.close().await;
    snapshot
}

fn auto_files(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with("researchos-auto-"))
        .collect();
    names.sort();
    names
}

fn task_record(title: &str) -> Mutation {
    serde_json::from_value(json!({
        "operation":"create",
        "record":{"entity":"task","title":title,"description":"备份测试","status":"todo","sort_order":0}
    }))
    .unwrap()
}

#[test]
fn auto_backup_writes_valid_snapshot_and_skips_within_a_day() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = storage(root.path());
        let pool = state.pool().await.unwrap();
        database::mutate(&pool, vec![task_record("自动备份内容")])
            .await
            .unwrap();
        let expected = database::snapshot(&pool).await.unwrap();
        pool.close().await;

        let backup = state
            .auto_backup()
            .await
            .unwrap()
            .expect("首次启动应生成自动备份");
        assert!(backup.starts_with(&p.backups), "自动备份写在独立目录");
        assert_eq!(auto_files(&p.backups).len(), 1);
        assert_eq!(read_snapshot(&backup).await, expected);

        // 距上次不足 24 小时：不再生成，也不额外清理。
        assert_eq!(state.auto_backup().await.unwrap(), None);
        assert_eq!(auto_files(&p.backups).len(), 1);
    });
}

#[test]
fn prune_keeps_newest_three_auto_backups_and_never_safety_copies() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("备份目录");
    std::fs::create_dir_all(&folder).unwrap();
    for stamp in [
        "20250101-080000",
        "20250102-080000",
        "20250103-080000",
        "20250104-080000",
        "20250105-080000",
    ] {
        std::fs::write(folder.join(format!("researchos-auto-{stamp}.db")), b"x").unwrap();
    }
    let safety = folder.join("researchos-before-restore-20240101-080000.db");
    std::fs::write(&safety, b"y").unwrap();
    prune_auto(&folder, 3);
    assert_eq!(
        auto_files(&folder),
        vec![
            "researchos-auto-20250103-080000.db",
            "researchos-auto-20250104-080000.db",
            "researchos-auto-20250105-080000.db",
        ]
    );
    assert!(safety.exists(), "恢复前备份不参与自动清理");
}

#[test]
fn manual_backup_replaces_existing_file_and_creates_missing_folder() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = storage(root.path());
        let pool = state.pool().await.unwrap();
        database::mutate(&pool, vec![task_record("手动备份内容")])
            .await
            .unwrap();
        let expected = database::snapshot(&pool).await.unwrap();
        let target = root.path().join("用户选择的文件夹/researchos-backup.db");
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::write(&target, b"old content must be replaced").unwrap();
        state.backup_to(&target).await.unwrap();
        assert_eq!(read_snapshot(&target).await, expected);
        let leftovers = std::fs::read_dir(target.parent().unwrap()).unwrap().count();
        assert_eq!(leftovers, 1, "不留下临时文件");
        pool.close().await;
    });
}

#[test]
fn restoring_the_safety_copy_brings_the_previous_records_back() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = storage(root.path());
        let pool = state.pool().await.unwrap();
        // 空库先做一份自动备份，等价于应用首次启动时的行为。
        let empty = state.auto_backup().await.unwrap().expect("自动备份");
        database::mutate(&pool, vec![task_record("备份前两条之一")])
            .await
            .unwrap();
        database::mutate(&pool, vec![task_record("备份前两条之二")])
            .await
            .unwrap();
        assert_eq!(database::snapshot(&pool).await.unwrap().tasks.len(), 2);
        pool.close().await;

        let safety = state.restore_from(&empty).await.unwrap();
        assert_eq!(
            database::snapshot(&state.pool().await.unwrap())
                .await
                .unwrap()
                .tasks
                .len(),
            0,
            "恢复空备份后应为空"
        );
        assert_eq!(
            read_snapshot(&safety).await.tasks.len(),
            2,
            "安全副本含恢复前的两条"
        );

        state.restore_from(&safety).await.unwrap();
        assert_eq!(
            database::snapshot(&state.pool().await.unwrap())
                .await
                .unwrap()
                .tasks
                .len(),
            2,
            "从安全副本恢复应拿回两条记录"
        );
    });
}

#[test]
fn backup_directory_can_be_chosen_and_is_remembered() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = storage(root.path());
        let pool = state.pool().await.unwrap();
        database::mutate(&pool, vec![task_record("备份目录测试")])
            .await
            .unwrap();
        pool.close().await;
        let backup = state.auto_backup().await.unwrap().expect("自动备份");
        assert!(backup.starts_with(&p.backups));

        let chosen = root.path().join("我的备份/外置硬盘");
        std::fs::create_dir_all(&chosen).unwrap();
        assert_eq!(state.set_backup_directory(&chosen).await.unwrap(), chosen);
        assert!(
            chosen.join(backup.file_name().unwrap()).exists(),
            "已有备份应一起移动到新目录"
        );
        assert_eq!(auto_files(&p.backups).len(), 0, "旧目录不再保留这些备份");
        let status = state.list_backups().await.unwrap();
        assert_eq!(status.directory, chosen.to_string_lossy());
        assert_eq!(status.backups.len(), 1);

        // 设置写入 settings.json，重新打开应用仍然使用新目录。
        assert!(p.config.join("settings.json").exists());
        let reopened = storage(root.path());
        assert_eq!(reopened.backups().await.unwrap(), chosen);
    });
}

#[test]
fn backup_directory_rejects_missing_folder_and_keeps_existing_choice() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = storage(root.path());
        let missing = root.path().join("不存在");
        assert!(state
            .set_backup_directory(&missing)
            .await
            .unwrap_err()
            .contains("文件夹"));
        assert_eq!(state.backups().await.unwrap(), p.backups);

        // 目标里已有同名文件时不覆盖，原备份留在原目录。
        let chosen = root.path().join("已有文件的目录");
        std::fs::create_dir_all(&chosen).unwrap();
        std::fs::create_dir_all(&p.backups).unwrap();
        std::fs::write(chosen.join("researchos-auto-20260101-000000.db"), b"keep").unwrap();
        std::fs::write(
            p.backups.join("researchos-auto-20260101-000000.db"),
            b"mine",
        )
        .unwrap();
        state.set_backup_directory(&chosen).await.unwrap();
        assert_eq!(
            std::fs::read(chosen.join("researchos-auto-20260101-000000.db")).unwrap(),
            b"keep",
            "同名文件不能被覆盖"
        );
        assert_eq!(
            std::fs::read(p.backups.join("researchos-auto-20260101-000000.db")).unwrap(),
            b"mine",
            "未移动成功的备份仍留在原目录"
        );
    });
}

#[test]
fn manual_backup_in_the_folder_is_listed_and_never_pruned() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = storage(root.path());
        let pool = state.pool().await.unwrap();
        database::mutate(&pool, vec![task_record("手动备份可见")])
            .await
            .unwrap();
        std::fs::create_dir_all(&p.backups).unwrap();
        let target = p.backups.join("researchos-backup-20260101-080000.db");
        state.backup_to(&target).await.unwrap();
        pool.close().await;

        let status = state.list_backups().await.unwrap();
        assert_eq!(status.backups.len(), 1, "刚做的手动备份应立刻出现在列表里");
        assert_eq!(
            status.backups[0].name,
            "researchos-backup-20260101-080000.db"
        );

        prune_auto(&p.backups, 0);
        assert!(target.exists(), "自动清理只处理自动备份，不能删手动备份");
    });
}

#[test]
fn restore_uses_backup_and_keeps_safety_copy() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = storage(root.path());
        let pool = state.pool().await.unwrap();
        database::mutate(&pool, vec![task_record("备份时的任务")])
            .await
            .unwrap();
        let expected = database::snapshot(&pool).await.unwrap();
        let backup = root.path().join("外部备份/researchos-backup.db");
        std::fs::create_dir_all(backup.parent().unwrap()).unwrap();
        state.backup_to(&backup).await.unwrap();
        database::mutate(&pool, vec![task_record("备份之后新增")])
            .await
            .unwrap();
        assert_eq!(database::snapshot(&pool).await.unwrap().tasks.len(), 2);
        pool.close().await;

        let safety = state.restore_from(&backup).await.unwrap();
        assert!(safety.starts_with(&p.backups), "恢复前备份放在备份目录");
        assert_eq!(
            database::snapshot(&state.pool().await.unwrap())
                .await
                .unwrap(),
            expected,
            "恢复后与备份内容完全一致"
        );
        assert_eq!(
            read_snapshot(&safety).await.tasks.len(),
            2,
            "安全副本保留恢复前的两条"
        );
        let leftovers = std::fs::read_dir(p.database.parent().unwrap())
            .unwrap()
            .filter(|entry| {
                let name = entry
                    .as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .into_owned();
                name.starts_with('.')
            })
            .count();
        assert_eq!(leftovers, 0, "不留下暂存文件");
    });
}

#[test]
fn restore_rejects_live_corrupt_and_newer_files_without_losing_data() {
    tauri::async_runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        let p = paths(root.path());
        std::fs::create_dir_all(p.database.parent().unwrap()).unwrap();
        let state = storage(root.path());
        let pool = state.pool().await.unwrap();
        database::mutate(&pool, vec![task_record("必须保留")])
            .await
            .unwrap();
        let expected = database::snapshot(&pool).await.unwrap();
        let live = p.database.clone();
        assert!(state
            .restore_from(&live)
            .await
            .unwrap_err()
            .contains("正在使用"));

        let corrupt = root.path().join("损坏备份.db");
        std::fs::write(&corrupt, b"not a sqlite database").unwrap();
        assert!(state
            .restore_from(&corrupt)
            .await
            .unwrap_err()
            .contains("校验失败"));
        assert!(state
            .restore_from(&root.path().join("不存在.db"))
            .await
            .unwrap_err()
            .contains("不存在"));

        // 来自更新版本的备份必须被拒绝，不能被降级覆盖。
        let future = root.path().join("更新版本.db");
        state.backup_to(&future).await.unwrap();
        let future_pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(SqliteConnectOptions::new().filename(&future))
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO _sqlx_migrations (version,description,success,checksum,execution_time) \
             VALUES (99,'future',1,X'00',0)",
        )
        .execute(&future_pool)
        .await
        .unwrap();
        future_pool.close().await;
        assert!(state
            .restore_from(&future)
            .await
            .unwrap_err()
            .contains("校验失败"));

        assert_eq!(
            database::snapshot(&state.pool().await.unwrap())
                .await
                .unwrap(),
            expected,
            "失败的恢复不能改动当前数据"
        );
    });
}

#[test]
fn portable_v1_v2_v3_upgrade_preserves_order_and_reopens_and_restores_original() {
    tauri::async_runtime::block_on(async {
        for version in [1, 2, 3] {
            let root = tempfile::tempdir().unwrap();
            let p = paths(root.path());
            let folder = p.database.parent().unwrap();
            std::fs::create_dir_all(folder).unwrap();
            std::fs::File::create_new(&p.database).unwrap();
            let old = connect(&p.database, 1).await.unwrap();
            let migrations = database::migrations()
                .into_iter()
                .take(version)
                .map(|m| {
                    sqlx::migrate::Migration::new(
                        m.version,
                        m.description.into(),
                        sqlx::migrate::MigrationType::ReversibleUp,
                        m.sql.into(),
                        false,
                    )
                })
                .collect::<Vec<_>>();
            sqlx::migrate::Migrator {
                migrations: std::borrow::Cow::Owned(migrations),
                ..sqlx::migrate::Migrator::DEFAULT
            }
            .run(&old)
            .await
            .unwrap();
            sqlx::raw_sql("INSERT INTO tasks(id,title) VALUES ('t','原任务');
                INSERT INTO projects(id,name) VALUES ('p','项目');
                INSERT INTO samples(id,project_id,name,composition) VALUES ('s','p','样品','Al₂O₃');
                INSERT INTO stages(id,sample_id,title,sort_order) VALUES ('b','s','观察',9),('a','s','观察',2);
                INSERT INTO stage_parameters(id,stage_id,name,value,unit) VALUES ('v','b','宽度','12','µm');")
                .execute(&old).await.unwrap();
            if version >= 2 {
                sqlx::query("INSERT INTO experiments(id,title,record_date,record_time,description) VALUES ('e','日志','2024-02-29','12:34','原文')")
                    .execute(&old).await.unwrap();
            }
            old.close().await;
            let copies = || {
                std::fs::read_dir(folder)
                    .unwrap()
                    .flatten()
                    .filter(|e| {
                        e.file_name()
                            .to_string_lossy()
                            .starts_with("researchos-before-upgrade-")
                    })
                    .map(|e| e.path())
                    .collect::<Vec<_>>()
            };
            let pool = storage(root.path()).pool().await.unwrap();
            let original = database::snapshot(&pool).await.unwrap();
            assert_eq!(original.tasks[0].title, "原任务");
            assert_eq!(original.samples[0].composition, "Al₂O₃");
            assert_eq!(original.stages[0].parent_stage_id, None);
            assert_eq!(
                original.stages[1].parent_stage_id.as_deref(),
                if version < 3 { Some("a") } else { None }
            );
            assert_eq!(original.stage_parameters[0].unit, "µm");
            assert_eq!(original.experiments.len(), usize::from(version >= 2));
            if version >= 2 {
                assert_eq!(original.experiments[0].description, "原文");
            }
            let changes = serde_json::from_value(json!([
                {"operation":"update","id":"s","record":{"entity":"sample","project_id":"p","name":"新名称","composition":"Al₂O₃"}}
            ])).unwrap();
            let saved = database::mutate_snapshot(&pool, changes).await.unwrap();
            assert_eq!(saved.samples[0].name, "新名称");
            pool.close().await;
            let app = storage(root.path());
            let reopened = app.pool().await.unwrap();
            assert_eq!(database::snapshot(&reopened).await.unwrap(), saved);
            assert_eq!(copies().len(), 1);
            let backup = copies().pop().unwrap();
            let before = std::fs::read(&backup).unwrap();
            let source = connect(&backup, 1).await.unwrap();
            let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations")
                .fetch_one(&source)
                .await
                .unwrap();
            assert_eq!(count, version as i64);
            source.close().await;
            app.restore_from(&backup).await.unwrap();
            assert_eq!(std::fs::read(&backup).unwrap(), before);
            let restored = app.pool().await.unwrap();
            assert_eq!(database::snapshot(&restored).await.unwrap(), original);
            restored.close().await;
        }
    });
}
