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
fn sample_tree_upgrade_transfer_and_reopen() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tree.db");
        let pool = open(&path).await;
        sqlx::raw_sql(include_str!("../migrations/001_initial.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../migrations/002_experiments.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql("INSERT INTO projects(id,name) VALUES ('p','来源'),('q','目标');
            INSERT INTO samples(id,project_id,name,composition) VALUES ('s','p','样品','Mo2NiB2'),('other','q','样品','');
            INSERT INTO stages(id,sample_id,title,sort_order) VALUES ('x','s','XRD',3),('sps','s','SPS',1),('density','s','密度',2),('o','other','外部阶段',0);
            INSERT INTO stage_parameters(id,stage_id,name,value,unit) VALUES ('param','x','步宽','0.02','°');")
            .execute(&pool).await.unwrap();
        sqlx::raw_sql(include_str!("../migrations/003_stage_tree.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../migrations/004_sample_order.sql"))
            .execute(&pool)
            .await
            .unwrap();
        let before = snapshot(&pool).await.unwrap();
        let link = |data: &Snapshot, id: &str| {
            data.stages
                .iter()
                .find(|s| s.id == id)
                .unwrap()
                .parent_stage_id
                .clone()
        };
        assert_eq!(link(&before, "x").as_deref(), Some("density"));
        assert_eq!(link(&before, "density").as_deref(), Some("sps"));
        assert_eq!(link(&before, "sps"), None);
        assert_eq!(link(&before, "o"), None);

        let edge = |parent: &str| {
            json!({"entity":"stage","sample_id":"s","title":"XRD","sort_order":3,
            "stage_date":"2026-11-20","description":"测试记录","parent_stage_id":parent,"branch_name":"物相分析"})
        };
        for invalid in ["o", "x"] {
            assert!(mutate(&pool, vec![update("x", edge(invalid))])
                .await
                .is_err());
        }
        assert!(mutate(&pool, vec![update("sps", edge("x"))]).await.is_err());
        assert_eq!(snapshot(&pool).await.unwrap(), before);
        mutate(&pool, vec![update("x", edge("sps"))]).await.unwrap();
        let mut legacy_update = edge("sps");
        let fields = legacy_update.as_object_mut().unwrap();
        fields.remove("parent_stage_id");
        fields.remove("branch_name");
        mutate(&pool, vec![update("x", legacy_update)])
            .await
            .unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let copied = mutate_snapshot(
            &pool,
            vec![change(
                json!({"operation":"copy_sample","id":id,"sample_id":"s","project_id":"q"}),
            )],
        )
        .await
        .unwrap();
        let copied_stages: Vec<_> = copied.stages.iter().filter(|s| s.sample_id == id).collect();
        assert_eq!(copied_stages.len(), 3);
        let fork = copied_stages.iter().find(|s| s.title == "SPS").unwrap();
        assert_eq!(
            copied_stages
                .iter()
                .filter(|s| s.parent_stage_id.as_ref() == Some(&fork.id))
                .count(),
            2
        );
        let x = copied_stages.iter().find(|s| s.title == "XRD").unwrap();
        assert_eq!(
            (
                &x.branch_name[..],
                x.stage_date.as_deref(),
                &x.description[..]
            ),
            ("物相分析", Some("2026-11-20"), "测试记录")
        );
        let param = copied
            .stage_parameters
            .iter()
            .find(|p| p.stage_id == x.id)
            .unwrap();
        assert_ne!(param.id, "param");
        assert_eq!(
            (&param.name[..], &param.value[..], &param.unit[..]),
            ("步宽", "0.02", "°")
        );
        assert!(mutate(
            &pool,
            vec![change(
                json!({"operation":"move_sample","sample_id":"s","project_id":"missing"})
            )]
        )
        .await
        .is_err());
        let moved = mutate_snapshot(
            &pool,
            vec![change(
                json!({"operation":"move_sample","sample_id":"s","project_id":"q"}),
            )],
        )
        .await
        .unwrap();
        assert_eq!(moved.stages, copied.stages);
        assert_eq!(moved.stage_parameters, copied.stage_parameters);
        assert_eq!(
            moved
                .samples
                .iter()
                .find(|s| s.id == "s")
                .unwrap()
                .project_id,
            "q"
        );
        pool.close().await;
        let pool = open(&path).await;
        assert_eq!(snapshot(&pool).await.unwrap(), moved);
        let pruned = mutate_snapshot(&pool, vec![delete("stage", "sps", true)])
            .await
            .unwrap();
        assert_eq!(link(&pruned, "x"), None);
        assert_eq!(link(&pruned, &x.id).as_ref(), Some(&fork.id));
        mutate(&pool, vec![delete("project", "q", true)])
            .await
            .unwrap();
        assert!(snapshot(&pool).await.unwrap().stages.is_empty());
        pool.close().await;
    });
}

#[test]
fn stage_placement_splices_one_stage_and_checks_the_selected_edge_atomically() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("placement.db");
        let pool = open(&path).await;
        migrate(&pool).await.unwrap();
        sqlx::raw_sql(
            "INSERT INTO projects(id,name) VALUES ('p','project');
            INSERT INTO samples(id,name,project_id) VALUES ('s','sample','p'),('other','other','p');
            INSERT INTO stages(id,sample_id,title,parent_stage_id,branch_name,sort_order) VALUES
            ('a','s','A',NULL,'',0),('b','s','B','a','',1),('c','s','C','b','C route',2),
            ('d','s','D','b','D route',3),('e','s','E','c','',4),('x','other','X',NULL,'',0);
            INSERT INTO stage_parameters(id,stage_id,name,value) VALUES ('pa','b','setting','10');",
        )
        .execute(&pool)
        .await
        .unwrap();
        let place = |id: &str, position: serde_json::Value| {
            change(json!({"operation":"place_stage","id":id,"sample_id":"s","position":position}))
        };
        let edge = |parent: Option<&str>, child: Option<&str>| json!({"kind":"edge","parent_id":parent,"child_id":child});
        let parents = |data: &Snapshot| {
            data.stages
                .iter()
                .filter(|s| s.sample_id == "s")
                .map(|s| (s.id.clone(), s.parent_stage_id.clone()))
                .collect::<std::collections::HashMap<_, _>>()
        };
        // Move the fork between its former descendant and that descendant's child.
        let moved = mutate_snapshot(&pool, vec![place("b", edge(Some("c"), Some("e")))])
            .await
            .unwrap();
        let links = parents(&moved);
        assert_eq!(links["b"].as_deref(), Some("c"));
        assert_eq!(links["c"].as_deref(), Some("a"));
        assert_eq!(links["d"].as_deref(), Some("a"));
        assert_eq!(links["e"].as_deref(), Some("b"));
        assert_eq!(moved.stage_parameters[0].stage_id, "b");
        for invalid in [
            edge(Some("c"), Some("d")),
            edge(Some("b"), None),
            edge(Some("x"), None),
        ] {
            assert!(
                mutate(&pool, vec![create(task("rollback")), place("b", invalid)])
                    .await
                    .is_err()
            );
            assert_eq!(snapshot(&pool).await.unwrap(), moved);
        }
        let first = mutate_snapshot(&pool, vec![place("d", edge(None, Some("a")))])
            .await
            .unwrap();
        assert_eq!(parents(&first)["d"], None);
        assert_eq!(parents(&first)["a"].as_deref(), Some("d"));
        let peer = mutate_snapshot(
            &pool,
            vec![place(
                "e",
                json!({"kind":"peer","anchor_id":"c","before":true}),
            )],
        )
        .await
        .unwrap();
        assert_eq!(parents(&peer)["e"], parents(&peer)["c"]);
        let kids: Vec<_> = peer
            .stages
            .iter()
            .filter(|s| s.parent_stage_id.as_deref() == Some("a"))
            .map(|s| s.id.as_str())
            .collect();
        assert_eq!(kids, ["e", "c"]);
        let new_root = mutate_snapshot(&pool, vec![place("e", json!({"kind":"root"}))])
            .await
            .unwrap();
        assert_eq!(parents(&new_root)["e"], None);
        let branch = mutate_snapshot(&pool, vec![place("e", edge(Some("a"), None))])
            .await
            .unwrap();
        assert_eq!(parents(&branch)["e"].as_deref(), Some("a"));
        pool.close().await;
        let pool = open(&path).await;
        assert_eq!(snapshot(&pool).await.unwrap(), branch);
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
            versions.last().unwrap().version + 1,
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
            migrations().last().unwrap().version + 1,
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

fn experiment(title: &str, date: &str, time: &str) -> serde_json::Value {
    json!({"entity":"experiment","title":title,"record_date":date,"record_time":time,"category":"合成","description":"多行\n记录 ' ; DROP TABLE experiments; --"})
}

fn experiment_change(title: &str, date: &str, time: &str) -> Mutation {
    create(experiment(title, date, time))
}

#[test]
fn experiment_records_survive_reopen_and_sort_by_date_then_time() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("experiments.db");
        let pool = open(&path).await;
        migrate(&pool).await.unwrap();
        assert!(snapshot(&pool).await.unwrap().experiments.is_empty());
        let early = mutate(
            &pool,
            vec![experiment_change("早班样品", "2026-10-15", "09:00")],
        )
        .await
        .unwrap()
        .remove(0);
        let late = mutate(
            &pool,
            vec![experiment_change("晚班样品", "2026-10-15", "19:00")],
        )
        .await
        .unwrap()
        .remove(0);
        let next_day = mutate(
            &pool,
            vec![experiment_change("次日复测", "2026-10-16", "08:30")],
        )
        .await
        .unwrap()
        .remove(0);
        let ordered: Vec<String> = snapshot(&pool)
            .await
            .unwrap()
            .experiments
            .into_iter()
            .map(|held| held.id)
            .collect();
        assert_eq!(ordered, vec![next_day.clone(), early, late]);
        // 日期与时间都精确到分钟，编辑器改到另一天时一并保存。
        mutate(
            &pool,
            vec![update(
                &next_day,
                experiment("次日复测", "2026-10-14", "19:05"),
            )],
        )
        .await
        .unwrap();
        let moved = snapshot(&pool).await.unwrap().experiments;
        assert_eq!(
            (moved[2].record_date.as_str(), moved[2].record_time.as_str()),
            ("2026-10-14", "19:05")
        );
        assert_eq!(moved[2].category, "合成");
        pool.close().await;
        let pool = open(&path).await;
        migrate(&pool).await.unwrap();
        assert_eq!(snapshot(&pool).await.unwrap().experiments.len(), 3);
        let impact = delete_impact(&pool, Entity::Experiment, &next_day)
            .await
            .unwrap();
        assert_eq!(
            (impact.samples, impact.stages, impact.stage_parameters),
            (0, 0, 0)
        );
        assert!(mutate(&pool, vec![delete("experiment", &next_day, false)])
            .await
            .is_err());
        let after = mutate_snapshot(&pool, vec![delete("experiment", &next_day, true)])
            .await
            .unwrap();
        assert_eq!(after.experiments.len(), 2);
        // 记录与项目、样品、任务彼此独立，删除记录不影响其他表。
        assert_eq!(after.samples.len(), 0);
        pool.close().await;
    });
}

#[test]
fn experiment_date_and_time_constraints_reject_invalid_values() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(&dir.path().join("experiment-constraints.db")).await;
        migrate(&pool).await.unwrap();
        for date in ["2025-02-29", "2026-02-30", "2026-13-01", "2026-1-05", ""] {
            assert!(
                mutate(&pool, vec![experiment_change("坏日期", date, "19:00")])
                    .await
                    .is_err(),
                "accepted invalid date {date}"
            );
        }
        for time in ["24:00", "19:60", "9:00", "19:0", "", "19-00", "19:00:00"] {
            assert!(
                mutate(&pool, vec![experiment_change("坏时间", "2026-10-15", time)])
                    .await
                    .is_err(),
                "accepted invalid time {time}"
            );
        }
        assert!(
            mutate(&pool, vec![experiment_change("   ", "2026-10-15", "19:00")])
                .await
                .is_err()
        );
        // 日期与时间都是必填字段：缺少任意一个在反序列化阶段就被拒绝。
        assert!(serde_json::from_value::<Mutation>(
            json!({"operation":"create","record":{"entity":"experiment","title":"缺时间","record_date":"2026-10-15"}})
        )
        .is_err());
        assert!(serde_json::from_value::<Mutation>(
            json!({"operation":"create","record":{"entity":"experiment","title":"缺日期","record_time":"19:00"}})
        )
        .is_err());
        let saved = mutate(
            &pool,
            vec![experiment_change("边界时间", "2024-02-29", "23:59")],
        )
        .await
        .unwrap();
        assert_eq!(saved.len(), 1);
        let records = snapshot(&pool).await.unwrap().experiments;
        assert_eq!(records[0].record_time, "23:59");
        pool.close().await;
    });
}

#[test]
fn sample_order_preserves_legacy_sort_and_survives_transfers_and_restart() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("order.db");
        let pool = open(&path).await;
        for migration in migrations().into_iter().take(3) {
            sqlx::raw_sql(migration.sql).execute(&pool).await.unwrap();
        }
        sqlx::raw_sql(
            "INSERT INTO projects(id,name) VALUES('p','甲'),('q','乙');
            INSERT INTO samples(id,project_id,name,created_at) VALUES
            ('a','p','同名','2'),('b','p','同名','1'),('c','p','同名','2'),('d','q','样品','1');
            INSERT INTO stages(id,sample_id,title) VALUES ('s','a','观察');
            INSERT INTO stage_parameters(id,stage_id,name,value) VALUES ('v','s','倍数','400');",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::raw_sql(include_str!("../migrations/004_sample_order.sql"))
            .execute(&pool)
            .await
            .unwrap();
        let ids = |s: &Snapshot, p: &str| {
            s.samples
                .iter()
                .filter(|r| r.project_id == p)
                .map(|r| r.id.clone())
                .collect::<Vec<_>>()
        };
        let place = |id: &str, src: &str, dest: &str, before: Option<&str>| {
            change(json!({
                "operation":"place_sample","sample_id":id,"from_project_id":src,"project_id":dest,"before_id":before
            }))
        };
        let initial = snapshot(&pool).await.unwrap();
        assert_eq!(ids(&initial, "p"), ["b", "a", "c"]);
        let first = mutate_snapshot(&pool, vec![place("c", "p", "p", Some("b"))])
            .await
            .unwrap();
        assert_eq!(ids(&first, "p"), ["c", "b", "a"]);
        let last = mutate_snapshot(&pool, vec![place("c", "p", "p", None)])
            .await
            .unwrap();
        assert_eq!(last, initial);
        assert!(
            mutate_snapshot(&pool, vec![place("a", "p", "q", Some("b"))])
                .await
                .is_err()
        );
        assert!(mutate_snapshot(&pool, vec![place("a", "q", "p", None)])
            .await
            .is_err());
        assert_eq!(snapshot(&pool).await.unwrap(), initial);
        let moved = mutate_snapshot(&pool, vec![place("a", "p", "q", Some("d"))])
            .await
            .unwrap();
        assert_eq!(ids(&moved, "q"), ["a", "d"]);
        assert_eq!(ids(&moved, "p"), ["b", "c"]);
        assert_eq!(moved.stages, initial.stages);
        assert_eq!(moved.stage_parameters, initial.stage_parameters);
        let copy = uuid::Uuid::new_v4().to_string();
        let after = mutate_snapshot(
            &pool,
            vec![
                change(
                    json!({"operation":"copy_sample","sample_id":"a","project_id":"p","id":copy}),
                ),
                change(json!({"operation":"move_sample","sample_id":"d","project_id":"p"})),
                update(
                    "b",
                    json!({"entity":"sample","project_id":"p","name":"重新命名","composition":""}),
                ),
            ],
        )
        .await
        .unwrap();
        assert_eq!(ids(&after, "p"), ["b", "c", copy.as_str(), "d"]);
        pool.close().await;
        let reopened = open(&path).await;
        assert_eq!(snapshot(&reopened).await.unwrap(), after);
        reopened.close().await;
    });
}
