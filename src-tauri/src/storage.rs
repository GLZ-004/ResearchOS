use crate::database;
use serde::{Deserialize, Serialize};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    Connection, SqliteConnection, SqlitePool,
};
use std::{
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};
use tauri::async_runtime::Mutex;

/// 自动备份间隔与保留份数。超出保留数量的自动备份会被清理，手动备份不受影响。
pub const AUTO_BACKUP_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
pub const AUTO_BACKUP_KEEP: usize = 3;
const AUTO_PREFIX: &str = "researchos-auto-";
const MANUAL_PREFIX: &str = "researchos-backup-";
const SAFETY_PREFIX: &str = "researchos-before-restore-";
const SETTINGS_FILE: &str = "settings.json";

pub struct StoragePaths {
    pub database: PathBuf,
    pub legacy: PathBuf,
    /// 存放 settings.json 的配置目录。
    pub config: PathBuf,
    /// 用户未指定备份目录时的默认位置。
    pub backups: PathBuf,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    backup_directory: Option<PathBuf>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct BackupFile {
    pub name: String,
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct BackupStatus {
    pub directory: String,
    pub backups: Vec<BackupFile>,
}

pub fn database_path(executable: &Path, identifier: &str) -> Result<PathBuf, String> {
    let folder = executable
        .parent()
        .filter(|folder| !folder.as_os_str().is_empty())
        .ok_or("无法确定 EXE 所在文件夹")?;
    if executable.file_name().is_none() {
        return Err("无法确定 EXE 文件名".into());
    }
    let filename = if identifier == "com.researchos.desktop" {
        "researchos.db".into()
    } else {
        // 同一编译目录中的独立验证配置必须使用自己的库，不能碰正式用户数据。
        let safe: String = identifier
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '.' || c == '-' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        format!("researchos.{safe}.db")
    };
    Ok(folder.join(filename))
}

pub struct PortableStorage {
    paths: Result<StoragePaths, String>,
    pool: Mutex<Option<SqlitePool>>,
    backup_dir: Mutex<Option<PathBuf>>,
}

impl PortableStorage {
    pub fn new(paths: Result<StoragePaths, String>) -> Self {
        Self {
            paths,
            pool: Mutex::new(None),
            backup_dir: Mutex::new(None),
        }
    }
    pub fn path(&self) -> Result<&Path, String> {
        Ok(&self.paths.as_ref().map_err(Clone::clone)?.database)
    }
    pub async fn pool(&self) -> Result<SqlitePool, String> {
        let paths = self.paths.as_ref().map_err(Clone::clone)?;
        let mut slot = self.pool.lock().await;
        if let Some(pool) = slot.as_ref().filter(|pool| !pool.is_closed()) {
            database::ensure_migrated(pool)
                .await
                .map_err(|e| format!("数据库迁移校验失败：{e}"))?;
            return Ok(pool.clone());
        }
        let pool = initialize(paths).await.map_err(|error| {
            format!(
                "无法使用 EXE 同目录数据库 {}：{error}。请确认软件文件夹可写；不要删除已有数据库。",
                paths.database.display()
            )
        })?;
        *slot = Some(pool.clone());
        Ok(pool)
    }

    /// 当前备份目录：用户在设置里选过的优先，否则用默认位置。
    pub async fn backups(&self) -> Result<PathBuf, String> {
        let paths = self.paths.as_ref().map_err(Clone::clone)?;
        let mut slot = self.backup_dir.lock().await;
        if let Some(directory) = slot.as_ref() {
            return Ok(directory.clone());
        }
        let directory = read_settings(&paths)
            .backup_directory
            .filter(|directory| !directory.as_os_str().is_empty())
            .unwrap_or(paths.backups.clone());
        *slot = Some(directory.clone());
        Ok(directory)
    }

    /// 切换备份目录：先确认可写，再迁移已有的自动备份与恢复副本（不覆盖同名文件）。
    pub async fn set_backup_directory(&self, target: &Path) -> Result<PathBuf, String> {
        let paths = self.paths.as_ref().map_err(Clone::clone)?;
        if !target.is_dir() {
            return Err("请选择一个文件夹作为备份目录。".into());
        }
        let probe = target.join(format!(".researchos-probe-{}.tmp", uuid::Uuid::new_v4()));
        std::fs::write(&probe, b"ok").map_err(|e| format!("该文件夹不可写：{e}"))?;
        let _ = std::fs::remove_file(&probe);
        let current = self.backups().await?;
        if same_path(&current, target) {
            return Ok(current);
        }
        if current.is_dir() {
            let entries =
                std::fs::read_dir(&current).map_err(|e| format!("无法读取现有备份目录：{e}"))?;
            for entry in entries {
                let entry = entry.map_err(|e| e.to_string())?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if !is_backup_name(&name) {
                    continue;
                }
                let destination = target.join(&name);
                if destination.try_exists().unwrap_or(false) {
                    continue;
                }
                move_file(&entry.path(), &destination)?;
            }
        }
        write_settings(
            &paths,
            &Settings {
                backup_directory: Some(target.to_path_buf()),
            },
        )?;
        *self.backup_dir.lock().await = Some(target.to_path_buf());
        Ok(target.to_path_buf())
    }

    /// 备份文件名用的本地时间戳，格式 `YYYYMMDD-HHMMSS`。
    pub async fn timestamp(&self) -> Result<String, String> {
        timestamp(&self.pool().await?).await
    }

    /// 启动时调用：距上次自动备份超过 24 小时才生成，失败由调用方提示。
    pub async fn auto_backup(&self) -> Result<Option<PathBuf>, String> {
        let folder = self.backups().await?;
        std::fs::create_dir_all(&folder).map_err(|e| format!("无法创建备份目录：{e}"))?;
        if let Some(newest) = newest_auto(&folder)? {
            if let Ok(modified) = newest.metadata().and_then(|meta| meta.modified()) {
                if SystemTime::now()
                    .duration_since(modified)
                    .unwrap_or_default()
                    < AUTO_BACKUP_INTERVAL
                {
                    return Ok(None);
                }
            }
        }
        let pool = self.pool().await?;
        let target = folder.join(format!("{AUTO_PREFIX}{}.db", timestamp(&pool).await?));
        snapshot_to(&pool, &target).await?;
        prune_auto(&folder, AUTO_BACKUP_KEEP);
        Ok(Some(target))
    }

    pub async fn backup_to(&self, target: &Path) -> Result<(), String> {
        snapshot_to(&self.pool().await?, target).await
    }

    pub async fn list_backups(&self) -> Result<BackupStatus, String> {
        let folder = self.backups().await?;
        let directory = folder.to_string_lossy().into_owned();
        if !folder.try_exists().map_err(|e| e.to_string())? {
            return Ok(BackupStatus {
                directory,
                backups: Vec::new(),
            });
        }
        let mut found: Vec<(SystemTime, BackupFile)> = Vec::new();
        for entry in std::fs::read_dir(&folder).map_err(|e| format!("无法读取备份目录：{e}"))?
        {
            let entry = entry.map_err(|e| e.to_string())?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_backup_name(&name) {
                continue;
            }
            let metadata = entry.metadata().map_err(|e| e.to_string())?;
            if !metadata.is_file() {
                continue;
            }
            found.push((
                metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH),
                BackupFile {
                    path: entry.path().to_string_lossy().into_owned(),
                    name,
                    bytes: metadata.len(),
                },
            ));
        }
        found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.name.cmp(&a.1.name)));
        Ok(BackupStatus {
            directory,
            backups: found.into_iter().map(|(_, file)| file).collect(),
        })
    }

    /// 用备份文件替换当前数据库。返回「恢复前保存的当前数据库」路径，供界面提示。
    pub async fn restore_from(&self, source: &Path) -> Result<PathBuf, String> {
        let paths = self.paths.as_ref().map_err(Clone::clone)?;
        if same_path(source, &paths.database) {
            return Err("请选择备份文件，而不是当前正在使用的数据库。".into());
        }
        if !source.is_file() {
            return Err("备份文件不存在或不是文件。".into());
        }
        let database = paths.database.clone();
        let staging_folder = database.parent().ok_or("无法确定数据库目录")?;
        let staged = staging_folder.join(format!(".restore-{}.db", uuid::Uuid::new_v4()));
        let _ = std::fs::remove_file(&staged);
        std::fs::copy(source, &staged).map_err(|e| format!("无法读取备份文件：{e}"))?;
        // 备份可能在旧版本上生成：先在副本上迁移到当前版本并完整校验，原文件与当前数据库都不动。
        if let Err(error) = stage_validate(&staged).await {
            let _ = std::fs::remove_file(&staged);
            return Err(format!("备份文件校验失败：{error}"));
        }

        let pool = self.pool().await?;
        let backup_folder = self.backups().await?;
        std::fs::create_dir_all(&backup_folder).map_err(|e| format!("无法创建备份目录：{e}"))?;
        // 校验通过后才保存当前数据库；这一步失败就不允许覆盖。
        let safety = backup_folder.join(format!("{SAFETY_PREFIX}{}.db", timestamp(&pool).await?));
        if let Err(error) = snapshot_to(&pool, &safety).await {
            let _ = std::fs::remove_file(&staged);
            return Err(format!("恢复前保存当前数据库失败：{error}"));
        }

        let previous = staging_folder.join(".restore-previous.db");
        let _ = std::fs::remove_file(&previous);
        let had_database = database.try_exists().map_err(|e| e.to_string())?;
        let mut slot = self.pool.lock().await;
        if let Some(existing) = slot.take() {
            // Windows 不能在连接仍打开时替换文件：先关闭所有连接。
            if let Ok(connection) = existing.acquire().await {
                let _ = connection.close().await;
            }
            existing.close().await;
        }
        let swapped = {
            let database = database.clone();
            let previous = previous.clone();
            let staged = staged.clone();
            tauri::async_runtime::spawn_blocking(move || {
                swap_files(&database, &previous, &staged, had_database)
            })
            .await
            .map_err(|e| format!("恢复失败：{e}"))?
        };
        if let Err(error) = swapped {
            let _ = std::fs::remove_file(&staged);
            if had_database && !database.try_exists().unwrap_or(false) {
                let _ = rename_retry(&previous, &database);
            }
            *slot = Some(initialize(&paths).await?);
            return Err(error);
        }
        match initialize(&paths).await {
            Ok(reopened) => {
                *slot = Some(reopened);
                remove_retry(&previous);
                Ok(safety)
            }
            Err(error) => {
                // 新库打不开（损坏或版本异常）：换回原来的数据库，保证数据不丢。
                let _ = std::fs::remove_file(&database);
                for suffix in ["-wal", "-shm"] {
                    let _ = std::fs::remove_file(with_suffix(&database, suffix));
                }
                if had_database {
                    rename_retry(&previous, &database)
                        .map_err(|e| format!("恢复失败且无法还原原数据库：{e}"))?;
                }
                *slot = Some(initialize(&paths).await?);
                Err(format!("恢复失败：{error}；已还原为原来的数据库。"))
            }
        }
    }
}

async fn connect(path: &Path, max_connections: u32) -> Result<SqlitePool, String> {
    SqlitePoolOptions::new()
        .max_connections(max_connections)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(false)
                .foreign_keys(true)
                .busy_timeout(Duration::from_secs(10)),
        )
        .await
        .map_err(|e| e.to_string())
}

async fn validate(pool: &SqlitePool) -> Result<(), String> {
    database::ensure_migrated(pool)
        .await
        .map_err(|e| format!("数据库版本或迁移校验失败：{e}"))?;
    let checks: Vec<String> = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_all(pool)
        .await
        .map_err(|e| e.to_string())?;
    if checks != ["ok"] {
        return Err("数据库完整性检查失败".into());
    }
    if !sqlx::query("PRAGMA foreign_key_check")
        .fetch_all(pool)
        .await
        .map_err(|e| e.to_string())?
        .is_empty()
    {
        return Err("数据库关联检查失败".into());
    }
    database::snapshot(pool).await?;
    Ok(())
}

// 便携版原地升级之前保留旧格式。VACUUM INTO 同时包含 WAL 内已提交的记录。
// 旧配置目录的导入、备份还原均在临时副本上迁移，不需要在这里重复备份。
async fn protect_legacy_database(pool: &SqlitePool, database: &Path) -> Result<(), String> {
    let tracked: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='_sqlx_migrations')",
    )
    .fetch_one(pool)
    .await
    .map_err(|e| e.to_string())?;
    if tracked {
        let version: i64 =
            sqlx::query_scalar("SELECT COALESCE(MAX(version),0) FROM _sqlx_migrations")
                .fetch_one(pool)
                .await
                .map_err(|e| e.to_string())?;
        if matches!(version, 1..=3) {
            let stamp = timestamp(pool).await?;
            let target = database.with_file_name(format!(
                "researchos-before-upgrade-{stamp}-{}.db",
                uuid::Uuid::new_v4().simple()
            ));
            snapshot_to(pool, &target).await.map_err(|e| {
                format!("升级前备份失败，数据库未升级。请检查软件目录的可写权限与可用空间。{e}")
            })?;
        }
    }
    Ok(())
}

async fn initialize(paths: &StoragePaths) -> Result<SqlitePool, String> {
    if !paths.database.try_exists().map_err(|e| e.to_string())? {
        let folder = paths.database.parent().ok_or("无法确定数据库目录")?;
        let temporary = tempfile::NamedTempFile::new_in(folder)
            .map_err(|e| format!("无法在软件文件夹创建数据文件：{e}"))?;
        let has_legacy = paths.legacy.try_exists().map_err(|e| e.to_string())?;
        if has_legacy {
            let mut source = SqliteConnection::connect_with(
                &SqliteConnectOptions::new()
                    .filename(&paths.legacy)
                    .read_only(true)
                    .create_if_missing(false),
            )
            .await
            .map_err(|e| format!("无法读取旧数据库 {}：{e}", paths.legacy.display()))?;
            // SQLite 自己生成包含 WAL 已提交数据的一致快照，不能直接复制主库文件。
            let result = sqlx::query("VACUUM INTO ?")
                .bind(
                    temporary
                        .path()
                        .to_str()
                        .ok_or("数据库路径不是有效 Unicode")?,
                )
                .execute(&mut source)
                .await;
            let closed = source.close().await;
            result.map_err(|e| format!("旧数据库迁移失败，原文件已保留：{e}"))?;
            closed.map_err(|e| e.to_string())?;
        }
        // 空文件由 SQLite 初始化；有旧库时仅在副本上进行版本/完整性检查。
        let candidate = connect(temporary.path(), 1).await?;
        let result = validate(&candidate).await;
        // Windows cannot rename/delete an open SQLite file. Acquire the sole
        // connection after validation and await the worker's graceful shutdown;
        // Pool::close alone can hard-close a connection still being returned.
        let closed = match candidate.acquire().await {
            Ok(connection) => connection.close().await.map_err(|e| e.to_string()),
            Err(error) => Err(error.to_string()),
        };
        candidate.close().await;
        result?;
        closed.map_err(|e| format!("临时数据库关闭失败：{e}"))?;
        temporary.as_file().sync_all().map_err(|e| e.to_string())?;
        // 不覆盖其他进程先创建的同目录数据库，失败时临时文件自动清理。
        if let Err(error) = temporary.persist_noclobber(&paths.database) {
            if !paths.database.try_exists().map_err(|e| e.to_string())? {
                return Err(error.to_string());
            }
        }
    }
    let pool = connect(&paths.database, 5).await?;
    if let Err(error) = protect_legacy_database(&pool, &paths.database).await {
        pool.close().await;
        return Err(error);
    }
    if let Err(error) = validate(&pool).await {
        pool.close().await;
        return Err(error);
    }
    Ok(pool)
}

async fn timestamp(pool: &SqlitePool) -> Result<String, String> {
    sqlx::query_scalar("SELECT strftime('%Y%m%d-%H%M%S','now','localtime')")
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())
}

fn auto_entries(folder: &Path) -> Result<Vec<std::fs::DirEntry>, String> {
    let mut entries = Vec::new();
    if !folder.try_exists().map_err(|e| e.to_string())? {
        return Ok(entries);
    }
    for entry in std::fs::read_dir(folder).map_err(|e| format!("无法读取备份目录：{e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with(AUTO_PREFIX) && name.ends_with(".db") {
            entries.push(entry);
        }
    }
    // 文件名内嵌时间戳，名称倒序即最新在前。
    entries.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
    Ok(entries)
}

fn newest_auto(folder: &Path) -> Result<Option<std::fs::DirEntry>, String> {
    Ok(auto_entries(folder)?.into_iter().next())
}

fn prune_auto(folder: &Path, keep: usize) {
    for entry in auto_entries(folder)
        .unwrap_or_default()
        .into_iter()
        .skip(keep)
    {
        let _ = std::fs::remove_file(entry.path());
    }
}

fn is_backup_name(name: &str) -> bool {
    (name.starts_with(AUTO_PREFIX)
        || name.starts_with(MANUAL_PREFIX)
        || name.starts_with(SAFETY_PREFIX))
        && name.ends_with(".db")
}

fn settings_path(paths: &StoragePaths) -> PathBuf {
    paths.config.join(SETTINGS_FILE)
}

fn read_settings(paths: &StoragePaths) -> Settings {
    std::fs::read(settings_path(paths))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn write_settings(paths: &StoragePaths, settings: &Settings) -> Result<(), String> {
    std::fs::create_dir_all(&paths.config).map_err(|e| format!("无法创建设置目录：{e}"))?;
    let file = settings_path(paths);
    let temporary = file.with_file_name(format!(".{SETTINGS_FILE}.{}", uuid::Uuid::new_v4()));
    let bytes = serde_json::to_vec_pretty(settings).map_err(|e| e.to_string())?;
    std::fs::write(&temporary, bytes).map_err(|e| format!("保存备份目录设置失败：{e}"))?;
    rename_retry(&temporary, &file).map_err(|error| {
        let _ = std::fs::remove_file(&temporary);
        format!("保存备份目录设置失败：{error}")
    })
}

/// 跨盘移动无法直接改名，退回「复制后删除」。
fn move_file(from: &Path, to: &Path) -> Result<(), String> {
    match std::fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::CrossesDevices => {
            std::fs::copy(from, to).map_err(|e| format!("无法把备份移到新目录：{e}"))?;
            let _ = std::fs::remove_file(from);
            Ok(())
        }
        Err(_) => rename_retry(from, to).map_err(|e| format!("无法把备份移到新目录：{e}")),
    }
}

/// Windows 上杀毒软件或索引服务可能短暂占用刚写好的文件，改名需要退避重试。
fn rename_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut last = None;
    for attempt in 0..40u64 {
        match std::fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(error) => {
                last = Some(error);
                std::thread::sleep(Duration::from_millis(25 * (attempt.min(4) + 1)));
            }
        }
    }
    Err(last.expect("至少尝试过一次改名"))
}

/// 删除同样可能被短暂占用；删不掉时保留文件，下次恢复时会再清理。
fn remove_retry(path: &Path) {
    for _ in 0..10 {
        if !path.try_exists().unwrap_or(false) {
            return;
        }
        if std::fs::remove_file(path).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// 把校验过的暂存文件换成正式数据库；失败时不留下半成品。
fn swap_files(
    database: &Path,
    previous: &Path,
    staged: &Path,
    had_database: bool,
) -> Result<(), String> {
    for suffix in ["-wal", "-shm"] {
        let _ = std::fs::remove_file(with_suffix(database, suffix));
    }
    if had_database {
        rename_retry(database, previous).map_err(|e| format!("无法暂存当前数据库：{e}"))?;
    }
    rename_retry(staged, database).map_err(|e| format!("无法写入恢复的数据库：{e}"))
}

/// 用 `VACUUM INTO` 生成一致快照（包含 WAL 中已提交的数据），校验后原子替换目标文件。
async fn snapshot_to(pool: &SqlitePool, target: &Path) -> Result<(), String> {
    let folder = target.parent().ok_or("无法确定备份文件夹")?;
    std::fs::create_dir_all(folder).map_err(|e| format!("无法创建备份文件夹：{e}"))?;
    let name = target.file_name().ok_or("备份文件名无效")?;
    let partial = folder.join(format!(
        ".{}.{}.partial",
        name.to_string_lossy(),
        uuid::Uuid::new_v4()
    ));
    let _ = std::fs::remove_file(&partial);
    // VACUUM INTO 要求目标文件不存在，因此先写到同目录临时名再改名。
    let partial_text = partial
        .to_str()
        .ok_or("备份路径不是有效 Unicode")?
        .to_string();
    if let Err(error) = sqlx::query("VACUUM INTO ?")
        .bind(partial_text)
        .execute(pool)
        .await
    {
        let _ = std::fs::remove_file(&partial);
        return Err(format!("生成备份失败：{error}"));
    }
    if let Err(error) = verify_file(&partial).await {
        let _ = std::fs::remove_file(&partial);
        return Err(error);
    }
    let source = partial.clone();
    let destination = target.to_path_buf();
    let renamed =
        tauri::async_runtime::spawn_blocking(move || rename_retry(&source, &destination)).await;
    match renamed {
        Ok(Ok(())) => Ok(()),
        Ok(Err(error)) => {
            let _ = std::fs::remove_file(&partial);
            Err(format!("保存备份文件失败：{error}"))
        }
        Err(error) => {
            let _ = std::fs::remove_file(&partial);
            Err(format!("保存备份文件失败：{error}"))
        }
    }
}

async fn verify_file(path: &Path) -> Result<(), String> {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(path)
                .read_only(true)
                .create_if_missing(false),
        )
        .await
        .map_err(|e| format!("校验备份失败：{e}"))?;
    let result = async {
        let checks: Vec<String> = sqlx::query_scalar("PRAGMA integrity_check")
            .fetch_all(&pool)
            .await
            .map_err(|e| format!("校验备份失败：{e}"))?;
        if checks != ["ok"] {
            return Err("备份文件完整性检查失败".to_string());
        }
        let tables: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN \
             ('tasks','projects','samples','stages','stage_parameters')",
        )
        .fetch_one(&pool)
        .await
        .map_err(|e| format!("校验备份失败：{e}"))?;
        if tables < 5 {
            return Err("备份文件不是 ResearchOS 数据库".into());
        }
        Ok(())
    }
    .await;
    pool.close().await;
    result
}

/// 在副本上迁移到当前版本并完整校验；备份文件本身不改动。
async fn stage_validate(path: &Path) -> Result<(), String> {
    let candidate = connect(path, 1).await?;
    let result = validate(&candidate).await;
    let closed = match candidate.acquire().await {
        Ok(connection) => connection.close().await.map_err(|e| e.to_string()),
        Err(error) => Err(error.to_string()),
    };
    candidate.close().await;
    result?;
    closed
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(suffix);
    PathBuf::from(name)
}

fn same_path(left: &Path, right: &Path) -> bool {
    match (left.canonicalize(), right.canonicalize()) {
        (Ok(left), Ok(right)) => left == right,
        _ => left == right,
    }
}

#[cfg(test)]
mod tests;
