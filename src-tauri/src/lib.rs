mod database;
mod export;
mod stage_placement;
mod storage;
mod tasks;

use database::{DeleteImpact, Entity, Mutation, Snapshot};
use sqlx::SqlitePool;
use storage::{BackupStatus, PortableStorage, StoragePaths};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

async fn pool(storage: &PortableStorage) -> Result<SqlitePool, String> {
    storage.pool().await
}

#[derive(serde::Serialize)]
struct RestoreResult {
    /// 恢复后的完整快照，界面据此直接刷新，不需要再次读取。
    snapshot: Snapshot,
    /// 恢复前自动保存的当前数据库，失败时可供手工回退。
    safety: String,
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

#[tauri::command]
async fn backup_auto(
    instances: tauri::State<'_, PortableStorage>,
) -> Result<Option<String>, String> {
    instances
        .auto_backup()
        .await
        .map(|path| path.map(|path| path.to_string_lossy().into_owned()))
}

#[tauri::command]
async fn backup_list(instances: tauri::State<'_, PortableStorage>) -> Result<BackupStatus, String> {
    instances.list_backups().await
}

/// 让用户挑一个文件夹作为自动备份、恢复副本和手动备份的默认位置。
#[tauri::command]
async fn backup_choose_directory(
    window: tauri::WebviewWindow,
    instances: tauri::State<'_, PortableStorage>,
) -> Result<Option<String>, String> {
    let current = instances.backups().await?;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("选择备份文件夹")
            .set_directory(current)
            .blocking_pick_folder()
    })
    .await
    .map_err(|error| format!("选择备份目录失败：{error}"))?;
    let Some(folder) = picked else {
        return Ok(None);
    };
    let path = folder
        .into_path()
        .map_err(|error| format!("无法读取所选文件夹：{error}"))?;
    let directory = instances.set_backup_directory(&path).await?;
    Ok(Some(directory.to_string_lossy().into_owned()))
}

#[tauri::command]
async fn backup_manual(
    window: tauri::WebviewWindow,
    instances: tauri::State<'_, PortableStorage>,
) -> Result<Option<String>, String> {
    let default_name = format!("researchos-backup-{}.db", instances.timestamp().await?);
    let start = instances.backups().await?;
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("备份数据库")
            .add_filter("SQLite 数据库", &["db"])
            .set_directory(start)
            .set_file_name(default_name)
            .blocking_save_file()
    })
    .await
    .map_err(|error| format!("备份失败：{error}"))?;
    let Some(file) = chosen else { return Ok(None) };
    let path = file
        .into_path()
        .map_err(|error| format!("无法读取保存位置：{error}"))?;
    if !path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("db"))
    {
        return Err("请将备份保存为 .db 文件，再重新备份。".into());
    }
    instances.backup_to(&path).await?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

async fn finish_restore(
    instances: &PortableStorage,
    source: std::path::PathBuf,
) -> Result<RestoreResult, String> {
    let safety = instances.restore_from(&source).await?;
    Ok(RestoreResult {
        snapshot: database::snapshot(&pool(instances).await?).await?,
        safety: safety.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
async fn backup_restore(
    instances: tauri::State<'_, PortableStorage>,
    name: String,
) -> Result<RestoreResult, String> {
    // 只接受备份目录内的文件名，避免任意路径写入。
    if name.contains(['/', '\\']) || name.contains("..") || name.trim().is_empty() {
        return Err("备份文件名无效。".into());
    }
    let source = instances.backups().await?.join(name);
    finish_restore(&instances, source).await
}

/// 只负责选文件，恢复由用户在确认弹窗里同意后再调用 `backup_restore_path`。
#[tauri::command]
async fn backup_pick_file(
    window: tauri::WebviewWindow,
    instances: tauri::State<'_, PortableStorage>,
) -> Result<Option<String>, String> {
    let start = instances.backups().await?;
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("选择备份文件")
            .set_directory(start)
            .add_filter("SQLite 数据库", &["db"])
            .blocking_pick_file()
    })
    .await
    .map_err(|error| format!("选择备份文件失败：{error}"))?;
    let Some(file) = chosen else { return Ok(None) };
    Ok(Some(
        file.into_path()
            .map_err(|error| format!("无法读取备份位置：{error}"))?
            .to_string_lossy()
            .into_owned(),
    ))
}

#[tauri::command]
async fn backup_restore_path(
    instances: tauri::State<'_, PortableStorage>,
    path: String,
) -> Result<RestoreResult, String> {
    if path.trim().is_empty() {
        return Err("备份文件路径无效。".into());
    }
    finish_restore(&instances, std::path::PathBuf::from(path)).await
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let paths = (|| {
                let exe = std::env::current_exe().map_err(|e| format!("无法定位 EXE：{e}"))?;
                let database = storage::database_path(&exe, &app.config().identifier)?;
                let config = app.path().app_config_dir().map_err(|e| e.to_string())?;
                let legacy = config.join("researchos.db");
                let backups = config.join("backups");
                Ok(StoragePaths {
                    database,
                    legacy,
                    config,
                    backups,
                })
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
            backup_auto,
            backup_list,
            backup_choose_directory,
            backup_manual,
            backup_restore,
            backup_pick_file,
            backup_restore_path,
            export::export_sample_txt
        ])
        .run(tauri::generate_context!())
        .expect("ResearchOS 启动失败");
}
