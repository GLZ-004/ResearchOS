use super::*;
use serde_json::json;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

fn op(value: serde_json::Value) -> TaskOperation {
    serde_json::from_value(value).unwrap()
}
fn create(id: &str, title: &str) -> TaskOperation {
    op(json!({"action":"create","id":id,"title":title,"description":"备注\n第二行"}))
}
fn movement(id: &str, status: &str, before: Option<&str>) -> TaskOperation {
    op(json!({"action":"move","id":id,"status":status,"before_id":before}))
}
fn group(data: &[Task], status: &str) -> Vec<String> {
    data.iter()
        .filter(|t| t.status == status)
        .map(|t| t.title.clone())
        .collect()
}
fn contiguous(data: &[Task]) {
    for status in ["todo", "doing", "done"] {
        for (i, t) in data.iter().filter(|t| t.status == status).enumerate() {
            assert_eq!(t.sort_order, i as i64);
        }
    }
}
async fn open(path: &std::path::Path) -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .max_connections(3)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(true)
                .foreign_keys(true),
        )
        .await
        .unwrap();
    crate::database::ensure_migrated(&pool).await.unwrap();
    pool
}

#[test]
fn create_edit_delete_validate_and_retry_without_duplicates() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(&dir.path().join("tasks.db")).await;
        let id = uuid::Uuid::new_v4().to_string();
        let data = apply(&pool, create(&id, "  A  ")).await.unwrap();
        assert_eq!(data[0].title, "A");
        assert_eq!(data[0].status, "todo");
        assert_eq!(data[0].sort_order, 0);
        let created = data[0].created_at.clone();
        assert_eq!(apply(&pool, create(&id, "A")).await.unwrap().len(), 1);
        assert!(apply(&pool, create(&id, "不同请求")).await.is_err());
        assert!(
            apply(&pool, create(&uuid::Uuid::new_v4().to_string(), "　\n "))
                .await
                .is_err()
        );
        let data=apply(&pool,op(json!({"action":"edit","id":id,"title":"新名称","description":"Unicode °C\n' ; DROP TABLE tasks; --"}))).await.unwrap();
        assert_eq!(data[0].created_at, created);
        assert_eq!(data[0].title, "新名称");
        assert!(data[0].description.contains("DROP TABLE"));
        assert!(apply(
            &pool,
            op(json!({"action":"delete","id":id,"confirmed":false}))
        )
        .await
        .is_err());
        assert_eq!(
            apply(
                &pool,
                op(json!({"action":"delete","id":id,"confirmed":true}))
            )
            .await
            .unwrap()
            .len(),
            0
        );
        assert!(apply(&pool, movement("missing", "done", None))
            .await
            .is_err());
        pool.close().await;
    });
}

#[test]
fn move_reorder_repeat_and_reopen_preserve_exact_state() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("order.db");
        let pool = open(&path).await;
        let ids = (0..3)
            .map(|_| uuid::Uuid::new_v4().to_string())
            .collect::<Vec<_>>();
        for (id, title) in ids.iter().zip(["A", "B", "C"]) {
            apply(&pool, create(id, title)).await.unwrap();
        }
        let data = apply(&pool, movement(&ids[2], "todo", Some(&ids[0])))
            .await
            .unwrap();
        assert_eq!(group(&data, "todo"), ["C", "A", "B"]);
        contiguous(&data);
        let data = apply(&pool, movement(&ids[0], "doing", None))
            .await
            .unwrap();
        assert_eq!(group(&data, "todo"), ["C", "B"]);
        contiguous(&data);
        let data = apply(&pool, movement(&ids[1], "doing", Some(&ids[0])))
            .await
            .unwrap();
        assert_eq!(group(&data, "doing"), ["B", "A"]);
        contiguous(&data);
        for i in 0..30 {
            let data = apply(
                &pool,
                movement(&ids[2], ["todo", "doing", "done"][i % 3], None),
            )
            .await
            .unwrap();
            contiguous(&data);
        }
        let before = crate::database::snapshot(&pool).await.unwrap();
        pool.close().await;
        let pool = open(&path).await;
        assert_eq!(crate::database::snapshot(&pool).await.unwrap(), before);
        let data = apply(&pool, movement(&ids[2], "todo", None)).await.unwrap();
        assert_eq!(group(&data, "todo"), ["C"]);
        contiguous(&data);
        pool.close().await;
    });
}

#[test]
fn reorder_error_rolls_back_all_rows_and_invalid_anchor_is_rejected() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(&dir.path().join("failure.db")).await;
        let ids = (0..3)
            .map(|_| uuid::Uuid::new_v4().to_string())
            .collect::<Vec<_>>();
        for (id, title) in ids.iter().zip(["A", "B", "C"]) {
            apply(&pool, create(id, title)).await.unwrap();
        }
        let before = crate::database::snapshot(&pool).await.unwrap();
        assert!(apply(&pool, movement(&ids[0], "done", Some(&ids[1])))
            .await
            .is_err());
        sqlx::query("CREATE TRIGGER reject_sort BEFORE UPDATE ON tasks WHEN NEW.sort_order=1 BEGIN SELECT RAISE(ABORT,'simulated disk write failure'); END").execute(&pool).await.unwrap();
        assert!(apply(&pool, movement(&ids[2], "todo", Some(&ids[0])))
            .await
            .is_err());
        assert_eq!(crate::database::snapshot(&pool).await.unwrap(), before);
        pool.close().await;
    });
}

#[test]
fn concurrent_creates_append_without_duplicate_order() {
    tauri::async_runtime::block_on(async {
        let dir = tempfile::tempdir().unwrap();
        let pool = open(&dir.path().join("concurrent.db")).await;
        let mut pending = Vec::new();
        for i in 0..8 {
            let p = pool.clone();
            pending.push(tauri::async_runtime::spawn(async move {
                apply(
                    &p,
                    create(&uuid::Uuid::new_v4().to_string(), &format!("task {i}")),
                )
                .await
            }));
        }
        for task in pending {
            task.await.unwrap().unwrap();
        }
        let data = crate::database::snapshot(&pool).await.unwrap();
        assert_eq!(data.tasks.len(), 8);
        contiguous(&data.tasks);
        pool.close().await;
    });
}
