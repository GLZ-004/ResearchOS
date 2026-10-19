mod database;
mod export;
mod tasks;

use database::{DeleteImpact, Entity, Mutation, Snapshot};
use sqlx::SqlitePool;
use tauri_plugin_sql::{DbInstances, DbPool};

async fn pool(instances: &DbInstances) -> Result<SqlitePool, String> {
    let instances = instances.0.read().await;
    let pool = match instances.get(database::DATABASE_URL) {
        Some(DbPool::Sqlite(pool)) => pool.clone(),
        _ => return Err("数据库尚未打开，请重试".into()),
    };
    // 官方插件 load 在迁移失败后会消费迁移定义；每次使用前再次校验迁移，
    // 确保重试不会绕过失败的版本或校验和错误。
    database::ensure_migrated(&pool)
        .await
        .map_err(|e| format!("数据库迁移失败：{e}"))?;
    Ok(pool)
}

#[tauri::command]
async fn db_snapshot(instances: tauri::State<'_, DbInstances>) -> Result<Snapshot, String> {
    database::snapshot(&pool(&instances).await?)
        .await
        .map_err(|e| format!("读取数据库失败：{e}"))
}

#[tauri::command]
async fn db_mutate(
    instances: tauri::State<'_, DbInstances>,
    changes: Vec<Mutation>,
) -> Result<Vec<String>, String> {
    database::mutate(&pool(&instances).await?, changes)
        .await
        .map_err(|e| format!("保存数据库失败：{e}"))
}

#[tauri::command]
async fn db_mutate_snapshot(
    instances: tauri::State<'_, DbInstances>,
    changes: Vec<Mutation>,
) -> Result<Snapshot, String> {
    database::mutate_snapshot(&pool(&instances).await?, changes)
        .await
        .map_err(|e| format!("保存数据库失败：{e}"))
}

#[tauri::command]
async fn db_delete_impact(
    instances: tauri::State<'_, DbInstances>,
    entity: Entity,
    id: String,
) -> Result<DeleteImpact, String> {
    database::delete_impact(&pool(&instances).await?, entity, &id)
        .await
        .map_err(|e| format!("查询删除影响失败：{e}"))
}

#[tauri::command]
async fn task_action(
    instances: tauri::State<'_, DbInstances>,
    operation: tasks::TaskOperation,
) -> Result<Vec<database::Task>, String> {
    tasks::apply(&pool(&instances).await?, operation)
        .await
        .map_err(|e| format!("任务保存失败：{e}"))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(database::DATABASE_URL, database::migrations())
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            db_snapshot,
            db_mutate,
            db_mutate_snapshot,
            db_delete_impact,
            task_action,
            export::export_sample_txt
        ])
        .run(tauri::generate_context!())
        .expect("ResearchOS 启动失败");
}
