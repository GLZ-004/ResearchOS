use crate::database;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    Connection, SqliteConnection, SqlitePool,
};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::async_runtime::Mutex;

pub struct StoragePaths {
    pub database: PathBuf,
    pub legacy: PathBuf,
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
}

impl PortableStorage {
    pub fn new(paths: Result<StoragePaths, String>) -> Self {
        Self {
            paths,
            pool: Mutex::new(None),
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
    if let Err(error) = validate(&pool).await {
        pool.close().await;
        return Err(error);
    }
    Ok(pool)
}

#[cfg(test)]
mod tests;
