use super::*;
use crate::database::{self, Mutation};
use serde_json::json;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};

fn paths(root: &Path) -> StoragePaths {
    StoragePaths {
        database: root.join("程序目录/researchos.db"),
        legacy: root.join("旧数据/researchos.db"),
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
