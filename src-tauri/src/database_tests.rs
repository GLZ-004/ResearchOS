use super::*;
use serde_json::json;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

fn change(value: serde_json::Value) -> Mutation {
    serde_json::from_value(value).unwrap()
}
fn create(record: serde_json::Value) -> Mutation {
    change(json!({"operation":"create","record":record}))
}
fn update(id: &str, record: serde_json::Value) -> Mutation {
    change(json!({"operation":"update","id":id,"record":record}))
}
fn delete(entity: &str, id: &str, confirmed: bool) -> Mutation {
    change(json!({"operation":"delete","entity":entity,"id":id,"confirmed":confirmed}))
}
fn field(mut record: serde_json::Value, key: &str, value: &str) -> serde_json::Value {
    record[key] = json!(value);
    record
}
async fn open(path: &std::path::Path) -> SqlitePool {
    SqlitePoolOptions::new()
        .max_connections(3)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(true)
                .foreign_keys(true),
        )
        .await
        .unwrap()
}
async fn migrate(pool: &SqlitePool) -> Result<(), sqlx::migrate::MigrateError> {
    ensure_migrated(pool).await
}
fn task(title: &str) -> serde_json::Value {
    json!({"entity":"task","title":title,"description":"多行\n备注 ' ; DROP TABLE tasks; --","status":"todo","sort_order":0})
}

#[test]
fn sample_batch_snapshot_is_atomic_and_survives_reopen() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample-batch.db");
        let pool = open(&path).await;
        migrate(&pool).await.unwrap();
        let p = uuid::Uuid::new_v4().to_string();
        let s = uuid::Uuid::new_v4().to_string();
        let st = uuid::Uuid::new_v4().to_string();
        let pa = uuid::Uuid::new_v4().to_string();
        let before = mutate_snapshot(&pool, vec![
            change(json!({"operation":"create","id":p,"record":{"entity":"project","name":"材料"}})),
            change(json!({"operation":"create","id":s,"record":{"entity":"sample","project_id":p,"name":"Cr-025","composition":"Mo₂NiB₂"}})),
            change(json!({"operation":"create","id":st,"record":{"entity":"stage","sample_id":s,"title":"SPS","stage_date":null,"sort_order":0}})),
            change(json!({"operation":"create","id":pa,"record":{"entity":"stage_parameter","stage_id":st,"name":"温度","value":"1300–1400 / 未测","unit":"°C","sort_order":0}})),
        ]).await.unwrap();
        assert_eq!(before.samples.len(), 1);
        assert_eq!(before.stage_parameters[0].value, "1300–1400 / 未测");
        assert!(mutate_snapshot(
            &pool,
            vec![
                update(&p, json!({"entity":"project","name":"不应保存"})),
                create(json!({"entity":"stage_parameter","stage_id":st,"name":"   "})),
            ]
        )
        .await
        .is_err());
        assert_eq!(snapshot(&pool).await.unwrap(), before);
        pool.close().await;
        let pool = open(&path).await;
        migrate(&pool).await.unwrap();
        assert_eq!(snapshot(&pool).await.unwrap(), before);
        let impact = delete_impact(&pool, Entity::Project, &p).await.unwrap();
        assert_eq!(
            (impact.samples, impact.stages, impact.stage_parameters),
            (1, 1, 1)
        );
        assert!(mutate_snapshot(&pool, vec![delete("project", &p, false)])
            .await
            .is_err());
        assert_eq!(snapshot(&pool).await.unwrap(), before);
        let after = mutate_snapshot(&pool, vec![delete("project", &p, true)])
            .await
            .unwrap();
        assert_eq!(after, Snapshot::default());
        pool.close().await;
    });
}

#[test]
fn five_tables_crud_and_reopen_keep_data() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("research.db");
        let pool = open(&path).await;
        migrate(&pool).await.unwrap();
        assert!(snapshot(&pool).await.unwrap().tasks.is_empty());
        let t = mutate(&pool, vec![create(task("  科研任务  "))])
            .await
            .unwrap()
            .remove(0);
        let p = mutate(
            &pool,
            vec![create(json!({"entity":"project","name":"材料"}))],
        )
        .await
        .unwrap()
        .remove(0);
        let sample = json!({"entity":"sample","project_id":p,"name":"Cr-025","composition":"Mo₂NiB₂-Cr, x = 2.5"});
        let s = mutate(&pool, vec![create(sample.clone())])
            .await
            .unwrap()
            .remove(0);
        mutate(&pool, vec![create(sample.clone())]).await.unwrap(); // 重名、相同成分允许
        let stage = json!({"entity":"stage","sample_id":s,"title":"烧结","stage_date":"2024-02-29","description":"", "sort_order":9});
        let st = mutate(&pool, vec![create(stage.clone()), create(stage.clone())])
            .await
            .unwrap()
            .remove(0);
        let parameter = json!({"entity":"stage_parameter","stage_id":st,"name":"温度","value":"1300–1400 / 未测","unit":"°C","sort_order":0});
        let pa = mutate(&pool, vec![create(parameter.clone())])
            .await
            .unwrap()
            .remove(0);
        mutate(&pool, vec![
            update(&t, json!({"entity":"task","title":"已修改","description":"备注","status":"doing","sort_order":7})),
            update(&p, json!({"entity":"project","name":"新材料"})),
            update(&s, field(sample,"name","新样品")),
            update(&st, field(stage,"title","新阶段")),
            update(&pa, field(parameter,"value","未测")),
        ]).await.unwrap();
        let before = snapshot(&pool).await.unwrap();
        assert_eq!(before.tasks[0].title, "已修改");
        assert_eq!(before.tasks[0].status, "doing");
        assert_eq!(before.projects[0].name, "新材料");
        assert!(before.samples.iter().any(|sample| sample.name == "新样品"));
        assert!(before.stages.iter().any(|stage| stage.title == "新阶段"));
        assert_eq!(before.stage_parameters[0].value, "未测");
        assert!(before.tasks[0].created_at.ends_with('Z'));
        pool.close().await;
        let pool = open(&path).await;
        migrate(&pool).await.unwrap(); // 同版本启动不可重置
        assert_eq!(snapshot(&pool).await.unwrap(), before);
        mutate(
            &pool,
            vec![
                delete("stage_parameter", &pa, true),
                delete("stage", &st, true),
                delete("sample", &s, true),
                delete("project", &p, true),
                delete("task", &t, true),
            ],
        )
        .await
        .unwrap();
        assert_eq!(snapshot(&pool).await.unwrap(), Snapshot::default());
        pool.close().await;
    });
}

#[test]
fn forward_migration_preserves_records_and_foreign_keys_are_per_connection() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = SqlitePoolOptions::new()
            .max_connections(3)
            .connect_with(
                SqliteConnectOptions::new()
                    .filename(dir.path().join("upgrade.db"))
                    .create_if_missing(true)
                    .foreign_keys(false),
            )
            .await
            .unwrap();
        migrate(&pool).await.unwrap();
        mutate(&pool, vec![create(task("升级后保留"))])
            .await
            .unwrap();
        assert!(mutate(
            &pool,
            vec![create(
                json!({"entity":"sample","project_id":"missing","name":"孤立"})
            )]
        )
        .await
        .is_err());
        let before = snapshot(&pool).await.unwrap();
        let mut versions = migrations()
            .into_iter()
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
        versions.push(sqlx::migrate::Migration::new(
            2,
            "test_forward_upgrade".into(),
            sqlx::migrate::MigrationType::ReversibleUp,
            "CREATE INDEX test_task_title_index ON tasks(title);".into(),
            false,
        ));
        let migrator = sqlx::migrate::Migrator {
            migrations: std::borrow::Cow::Owned(versions),
            ..sqlx::migrate::Migrator::DEFAULT
        };
        migrator.run(&pool).await.unwrap();
        migrator.run(&pool).await.unwrap();
        assert_eq!(snapshot(&pool).await.unwrap(), before);
        assert!(ensure_migrated(&pool).await.is_err()); // 旧版本不能忽略未知新迁移
        pool.close().await;
    });
}

#[test]
fn invalid_write_rolls_back_entire_batch_and_foreign_keys_hold() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(&dir.path().join("rollback.db")).await;
        migrate(&pool).await.unwrap();
        let orphan =
            json!({"entity":"sample","project_id":"missing","name":"样品","composition":""});
        assert!(
            mutate(&pool, vec![create(task("不能留下")), create(orphan)])
                .await
                .is_err()
        );
        assert_eq!(snapshot(&pool).await.unwrap(), Snapshot::default());
        assert!(mutate(&pool, vec![create(task("\u{3000} \n"))])
            .await
            .is_err());
        assert!(mutate(
            &pool,
            vec![create(
                json!({"entity":"task","title":"非法顺序","status":"todo","sort_order":-1})
            )]
        )
        .await
        .is_err());
        assert!(mutate(&pool, vec![update("missing", task("不存在"))])
            .await
            .is_err());
        assert!(mutate(&pool, vec![delete("task", "missing", true)])
            .await
            .is_err());
        assert!(mutate(&pool, vec![create(json!({"entity":"stage","sample_id":"missing","title":"记录","stage_date":"2025-02-29","sort_order":0}))]).await.is_err());
        pool.close().await;
    });
}

#[test]
fn cascade_requires_confirmation_reports_counts_and_preserves_tasks() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(&dir.path().join("cascade.db")).await;
        migrate(&pool).await.unwrap();
        mutate(&pool, vec![create(task("独立任务"))]).await.unwrap();
        let p = mutate(
            &pool,
            vec![create(json!({"entity":"project","name":"项目"}))],
        )
        .await
        .unwrap()
        .remove(0);
        let s = mutate(
            &pool,
            vec![create(
                json!({"entity":"sample","project_id":p,"name":"样品"}),
            )],
        )
        .await
        .unwrap()
        .remove(0);
        let st = mutate(
            &pool,
            vec![create(
                json!({"entity":"stage","sample_id":s,"title":"制备"}),
            )],
        )
        .await
        .unwrap()
        .remove(0);
        mutate(
            &pool,
            vec![create(
                json!({"entity":"stage_parameter","stage_id":st,"name":"说明","value":"未测"}),
            )],
        )
        .await
        .unwrap();
        let impact = delete_impact(&pool, Entity::Project, &p).await.unwrap();
        assert_eq!(
            (impact.samples, impact.stages, impact.stage_parameters),
            (1, 1, 1)
        );
        assert!(mutate(&pool, vec![delete("project", &p, false)])
            .await
            .is_err());
        assert_eq!(snapshot(&pool).await.unwrap().samples.len(), 1);
        mutate(&pool, vec![delete("project", &p, true)])
            .await
            .unwrap();
        let data = snapshot(&pool).await.unwrap();
        assert_eq!(data.tasks.len(), 1);
        assert!(
            data.samples.is_empty() && data.stages.is_empty() && data.stage_parameters.is_empty()
        );
        let errors: Vec<(String, i64, String, i64)> = sqlx::query_as("PRAGMA foreign_key_check")
            .fetch_all(&pool)
            .await
            .unwrap();
        assert!(errors.is_empty());
        pool.close().await;
    });
}

#[test]
fn stable_order_and_atomic_migration_failure() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(&dir.path().join("migration.db")).await;
        migrate(&pool).await.unwrap();
        mutate(&pool, vec![create(task("B")), create(task("A"))])
            .await
            .unwrap();
        let before = snapshot(&pool).await.unwrap();
        assert!(before.tasks[0].id < before.tasks[1].id);
        let migration = sqlx::migrate::Migration::new(
            2,
            "broken".into(),
            sqlx::migrate::MigrationType::ReversibleUp,
            "CREATE TABLE should_rollback (id TEXT); INSERT INTO not_a_table VALUES(1);".into(),
            false,
        );
        let migrator = sqlx::migrate::Migrator {
            migrations: std::borrow::Cow::Owned(vec![migration]),
            ignore_missing: true,
            ..sqlx::migrate::Migrator::DEFAULT
        };
        assert!(migrator.run(&pool).await.is_err());
        let count: i64 =
            sqlx::query_scalar("SELECT count(*) FROM sqlite_master WHERE name='should_rollback'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(count, 0);
        assert_eq!(snapshot(&pool).await.unwrap(), before);
        pool.close().await;
    });
}

#[test]
fn related_creates_are_atomic_and_date_status_constraints_hold() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(&dir.path().join("related.db")).await;
        migrate(&pool).await.unwrap();
        let p = uuid::Uuid::new_v4().to_string();
        let s = uuid::Uuid::new_v4().to_string();
        let project = change(
            json!({"operation":"create","id":p,"record":{"entity":"project","name":"同批项目"}}),
        );
        let sample = change(
            json!({"operation":"create","id":s,"record":{"entity":"sample","project_id":p,"name":"同批样品"}}),
        );
        mutate(&pool, vec![project, sample]).await.unwrap();
        for date in ["2025-02-29", "2026-02-30", "bad-date", "2026-13-01", ""] {
            assert!(
                mutate(
                    &pool,
                    vec![create(
                        json!({"entity":"stage","sample_id":s,"title":"历史阶段","stage_date":date})
                    )]
                )
                .await
                .is_err(),
                "accepted invalid date {date}"
            );
        }
        mutate(
            &pool,
            vec![create(
                json!({"entity":"stage","sample_id":s,"title":"历史阶段","stage_date":null}),
            )],
        )
        .await
        .unwrap();
        assert!(serde_json::from_value::<Mutation>(json!({"operation":"create","record":{"entity":"task","title":"非法状态","status":"other"}})).is_err());
        assert!(mutate(
            &pool,
            vec![change(
                json!({"operation":"create","id":p,"record":{"entity":"project","name":"重复 ID"}})
            )]
        )
        .await
        .is_err());
        assert!(mutate(&pool,vec![change(json!({"operation":"create","id":"not-a-uuid","record":{"entity":"project","name":"非法 ID"}}))]).await.is_err());
        let before = snapshot(&pool).await.unwrap();
        assert_eq!(before.projects.len(), 1);
        assert_eq!(before.samples.len(), 1);
        assert_eq!(before.stages.len(), 1);
        // 人为篡改迁移历史后必须失败，不能把部分结构当成成功初始化。
        sqlx::query("UPDATE _sqlx_migrations SET checksum = X'00' WHERE version=1")
            .execute(&pool)
            .await
            .unwrap();
        assert!(ensure_migrated(&pool).await.is_err());
        assert!(ensure_migrated(&pool).await.is_err());
        assert_eq!(snapshot(&pool).await.unwrap(), before);
        pool.close().await;
    });
}
