mod database;
mod export;
mod storage;
mod tasks;

use database::{DeleteImpact, Entity, Mutation, Snapshot};
use sqlx::SqlitePool;
use storage::{PortableStorage, StoragePaths};
use tauri::Manager;

async fn pool(storage: &PortableStorage) -> Result<SqlitePool, String> {
    storage.pool().await
}

#[tauri::command]
async fn db_initialize(storage: tauri::State<'_, PortableStorage>) -> Result<String, String> {
    storage.pool().await?;
    Ok(storage.path()?.to_string_lossy().into_owned())
}

#[tauri::command]
async fn db_snapshot(instances: tauri::State<'_, PortableStorage>) -> Result<Snapshot, String> {
    database::snapshot(&pool(&instances).await?)
        .await
        .map_err(|e| format!("读取数据库失败：{e}"))
}

#[tauri::command]
async fn db_mutate(
    instances: tauri::State<'_, PortableStorage>,
    changes: Vec<Mutation>,
) -> Result<Vec<String>, String> {
    database::mutate(&pool(&instances).await?, changes)
        .await
        .map_err(|e| format!("保存数据库失败：{e}"))
}

#[tauri::command]
async fn db_mutate_snapshot(
    instances: tauri::State<'_, PortableStorage>,
    changes: Vec<Mutation>,
) -> Result<Snapshot, String> {
    database::mutate_snapshot(&pool(&instances).await?, changes)
        .await
        .map_err(|e| format!("保存数据库失败：{e}"))
}

#[tauri::command]
async fn db_delete_impact(
    instances: tauri::State<'_, PortableStorage>,
    entity: Entity,
    id: String,
) -> Result<DeleteImpact, String> {
    database::delete_impact(&pool(&instances).await?, entity, &id)
        .await
        .map_err(|e| format!("查询删除影响失败：{e}"))
}

#[tauri::command]
async fn task_action(
    instances: tauri::State<'_, PortableStorage>,
    operation: tasks::TaskOperation,
) -> Result<Vec<database::Task>, String> {
    tasks::apply(&pool(&instances).await?, operation)
        .await
        .map_err(|e| format!("任务保存失败：{e}"))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let paths = (|| {
                let exe = std::env::current_exe().map_err(|e| format!("无法定位 EXE：{e}"))?;
                let database = storage::database_path(&exe, &app.config().identifier)?;
                let legacy = app
                    .path()
                    .app_config_dir()
                    .map_err(|e| e.to_string())?
                    .join("researchos.db");
                Ok(StoragePaths { database, legacy })
            })();
            app.manage(PortableStorage::new(paths));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_initialize,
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
