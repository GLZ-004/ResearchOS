use crate::database::{Task, TaskStatus};
use serde::Deserialize;
use sqlx::{Connection, SqliteConnection, SqlitePool};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum TaskOperation {
    Create {
        id: String,
        title: String,
        description: String,
    },
    Edit {
        id: String,
        title: String,
        description: String,
    },
    Move {
        id: String,
        status: TaskStatus,
        before_id: Option<String>,
    },
    Delete {
        id: String,
        confirmed: bool,
    },
}

pub async fn apply(pool: &SqlitePool, operation: TaskOperation) -> Result<Vec<Task>, String> {
    let mut connection = crate::database::acquire(pool).await?;
    let mut tx = connection
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(|e| format!("无法开始保存：{e}"))?;
    match execute(&mut tx, operation).await {
        Ok(tasks) => {
            tx.commit().await.map_err(|e| format!("提交失败：{e}"))?;
            Ok(tasks)
        }
        Err(error) => {
            tx.rollback()
                .await
                .map_err(|e| format!("{error}；回滚失败：{e}"))?;
            Err(error)
        }
    }
}

async fn read(connection: &mut SqliteConnection) -> Result<Vec<Task>, String> {
    sqlx::query_as("SELECT * FROM tasks ORDER BY status,sort_order,id")
        .fetch_all(connection)
        .await
        .map_err(|e| e.to_string())
}
fn title(value: &str) -> Result<&str, String> {
    let value = value.trim();
    if value.is_empty() {
        Err("名称不能为空".into())
    } else {
        Ok(value)
    }
}

async fn execute(
    connection: &mut SqliteConnection,
    operation: TaskOperation,
) -> Result<Vec<Task>, String> {
    let mut tasks = read(connection).await?;
    match operation {
        TaskOperation::Create {
            id,
            title: input,
            description,
        } => {
            let id = uuid::Uuid::parse_str(&id)
                .map_err(|_| "任务 ID 必须为 UUID")?
                .to_string();
            let input = title(&input)?;
            if let Some(existing) = tasks.iter().find(|t| t.id == id) {
                if existing.title != input || existing.description != description {
                    return Err("任务 ID 已存在，未覆盖原记录".into());
                }
                return Ok(tasks); // 同一创建请求重试，不再次创建或覆盖状态/顺序。
            }
            let order = tasks
                .iter()
                .filter(|t| t.status == "todo")
                .map(|t| t.sort_order)
                .max()
                .map_or(0, |n| n + 1);
            sqlx::query(
                "INSERT INTO tasks(id,title,description,status,sort_order) VALUES(?,?,?,'todo',?)",
            )
            .bind(id)
            .bind(input)
            .bind(description)
            .bind(order)
            .execute(&mut *connection)
            .await
            .map_err(|e| e.to_string())?;
            tasks = read(connection).await?;
        }
        TaskOperation::Edit {
            id,
            title: input,
            description,
        } => {
            let input = title(&input)?;
            let result=sqlx::query("UPDATE tasks SET title=?,description=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(input).bind(description).bind(id).execute(&mut *connection).await.map_err(|e|e.to_string())?;
            if result.rows_affected() != 1 {
                return Err("任务已不存在，修改未保存".into());
            }
            return read(connection).await;
        }
        TaskOperation::Move {
            id,
            status,
            before_id,
        } => {
            let status = match status {
                TaskStatus::Todo => "todo",
                TaskStatus::Doing => "doing",
                TaskStatus::Done => "done",
            };
            let index = tasks
                .iter()
                .position(|t| t.id == id)
                .ok_or("任务已不存在，移动未保存")?;
            if before_id.as_deref() == Some(&id) {
                if tasks[index].status != status {
                    return Err("目标任务不在指定状态中".into());
                }
                return Ok(tasks);
            }
            let mut moving = tasks.remove(index);
            moving.status = status.into();
            let target = if let Some(before) = before_id {
                tasks
                    .iter()
                    .position(|t| t.id == before && t.status == status)
                    .ok_or("排序位置已失效，请重试")?
            } else {
                tasks
                    .iter()
                    .rposition(|t| t.status == status)
                    .map_or(tasks.len(), |i| i + 1)
            };
            tasks.insert(target, moving);
        }
        TaskOperation::Delete { id, confirmed } => {
            if !confirmed {
                return Err("删除任务前必须确认".into());
            }
            let result = sqlx::query("DELETE FROM tasks WHERE id=?")
                .bind(&id)
                .execute(&mut *connection)
                .await
                .map_err(|e| e.to_string())?;
            if result.rows_affected() != 1 {
                return Err("任务已不存在，未执行删除".into());
            }
            tasks.retain(|t| t.id != id);
        }
    }
    // 只更新真正改变的排序/状态，保留其他字段及无关任务的更新时间。
    for status in ["todo", "doing", "done"] {
        for (order, task) in tasks.iter().filter(|t| t.status == status).enumerate() {
            sqlx::query("UPDATE tasks SET status=?,sort_order=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND (status<>? OR sort_order<>?)")
                .bind(status).bind(order as i64).bind(&task.id).bind(status).bind(order as i64).execute(&mut *connection).await.map_err(|e|e.to_string())?;
        }
    }
    read(connection).await
}

#[cfg(test)]
#[path = "task_tests.rs"]
mod tests;
