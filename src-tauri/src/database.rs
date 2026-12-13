use serde::{Deserialize, Serialize};
use sqlx::{Acquire, Connection, QueryBuilder, Sqlite, SqliteConnection, SqlitePool};
use tauri_plugin_sql::{Migration, MigrationKind};

pub fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "initial_core_tables",
            sql: include_str!("../migrations/001_initial.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "experiment_records",
            sql: include_str!("../migrations/002_experiments.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "sample_stage_tree",
            sql: include_str!("../migrations/003_stage_tree.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "sample_order",
            sql: include_str!("../migrations/004_sample_order.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

pub async fn ensure_migrated(pool: &SqlitePool) -> Result<(), sqlx::migrate::MigrateError> {
    let list = migrations()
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
    sqlx::migrate::Migrator {
        migrations: std::borrow::Cow::Owned(list),
        ..sqlx::migrate::Migrator::DEFAULT
    }
    .run(pool)
    .await
}

#[derive(Debug, Serialize, sqlx::FromRow, PartialEq)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub description: String,
    pub status: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Serialize, sqlx::FromRow, PartialEq)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Serialize, sqlx::FromRow, PartialEq)]
pub struct Sample {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub composition: String,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Serialize, sqlx::FromRow, PartialEq)]
pub struct Stage {
    pub id: String,
    pub sample_id: String,
    pub parent_stage_id: Option<String>,
    pub branch_name: String,
    pub title: String,
    pub stage_date: Option<String>,
    pub description: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Serialize, sqlx::FromRow, PartialEq)]
pub struct StageParameter {
    pub id: String,
    pub stage_id: String,
    pub name: String,
    pub value: String,
    pub unit: String,
    pub sort_order: i64,
}
#[derive(Debug, Serialize, sqlx::FromRow, PartialEq)]
pub struct Experiment {
    pub id: String,
    pub title: String,
    pub record_date: String,
    pub record_time: String,
    pub category: String,
    pub description: String,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Default, Serialize, PartialEq)]
pub struct Snapshot {
    pub tasks: Vec<Task>,
    pub projects: Vec<Project>,
    pub samples: Vec<Sample>,
    pub stages: Vec<Stage>,
    pub stage_parameters: Vec<StageParameter>,
    pub experiments: Vec<Experiment>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Entity {
    Task,
    Project,
    Sample,
    Stage,
    StageParameter,
    Experiment,
}
impl Entity {
    fn table(self) -> &'static str {
        match self {
            Self::Task => "tasks",
            Self::Project => "projects",
            Self::Sample => "samples",
            Self::Stage => "stages",
            Self::StageParameter => "stage_parameters",
            Self::Experiment => "experiments",
        }
    }
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    Todo,
    Doing,
    Done,
}
impl Default for TaskStatus {
    fn default() -> Self {
        Self::Todo
    }
}

// An omitted parent preserves the edge on older update payloads; explicit null makes a root.
fn supplied_parent<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(deserializer).map(Some)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "entity", rename_all = "snake_case", deny_unknown_fields)]
pub enum WriteRecord {
    Task {
        title: String,
        #[serde(default)]
        description: String,
        #[serde(default)]
        status: TaskStatus,
        #[serde(default)]
        sort_order: i64,
    },
    Project {
        name: String,
    },
    Sample {
        project_id: String,
        name: String,
        #[serde(default)]
        composition: String,
    },
    Stage {
        sample_id: String,
        #[serde(default, deserialize_with = "supplied_parent")]
        parent_stage_id: Option<Option<String>>,
        #[serde(default)]
        branch_name: Option<String>,
        title: String,
        #[serde(default)]
        stage_date: Option<String>,
        #[serde(default)]
        description: String,
        #[serde(default)]
        sort_order: Option<i64>,
    },
    StageParameter {
        stage_id: String,
        name: String,
        #[serde(default)]
        value: String,
        #[serde(default)]
        unit: String,
        #[serde(default)]
        sort_order: i64,
    },
    Experiment {
        title: String,
        record_date: String,
        record_time: String,
        #[serde(default)]
        category: String,
        #[serde(default)]
        description: String,
    },
}
#[derive(Debug, Deserialize)]
#[serde(tag = "operation", rename_all = "snake_case", deny_unknown_fields)]
pub enum Mutation {
    PlaceStage {
        id: String,
        sample_id: String,
        position: crate::stage_placement::Position,
    },
    PlaceSample {
        sample_id: String,
        from_project_id: String,
        project_id: String,
        before_id: Option<String>,
    },
    MoveSample {
        sample_id: String,
        project_id: String,
    },
    CopySample {
        sample_id: String,
        project_id: String,
        id: String,
    },
    Create {
        #[serde(default)]
        id: Option<String>,
        record: WriteRecord,
    },
    Update {
        id: String,
        record: WriteRecord,
    },
    Delete {
        entity: Entity,
        id: String,
        confirmed: bool,
    },
}

enum Value {
    Text(String),
    Nullable(Option<String>),
    Integer(i64),
}
use Value::{Integer, Nullable, Text};
type Fields = Vec<(&'static str, Value)>;
fn name(value: String) -> Result<Value, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err("名称不能为空".into());
    }
    Ok(Text(trimmed.into()))
}
impl WriteRecord {
    // 表和字段名完全由枚举产生，用户内容一律作为绑定参数。
    fn fields(self) -> Result<(Entity, Fields), String> {
        Ok(match self {
            Self::Task {
                title,
                description,
                status,
                sort_order,
            } => (
                Entity::Task,
                vec![
                    ("title", name(title)?),
                    ("description", Text(description)),
                    (
                        "status",
                        Text(
                            match status {
                                TaskStatus::Todo => "todo",
                                TaskStatus::Doing => "doing",
                                TaskStatus::Done => "done",
                            }
                            .into(),
                        ),
                    ),
                    ("sort_order", Integer(sort_order)),
                ],
            ),
            Self::Project { name: n } => (Entity::Project, vec![("name", name(n)?)]),
            Self::Sample {
                project_id,
                name: n,
                composition,
            } => (
                Entity::Sample,
                vec![
                    ("project_id", Text(project_id)),
                    ("name", name(n)?),
                    ("composition", Text(composition)),
                ],
            ),
            Self::Stage {
                sample_id,
                parent_stage_id,
                branch_name,
                title,
                stage_date,
                description,
                sort_order,
            } => {
                let mut fields = vec![
                    ("sample_id", Text(sample_id)),
                    ("title", name(title)?),
                    ("stage_date", Nullable(stage_date)),
                    ("description", Text(description)),
                ];
                if let Some(order) = sort_order {
                    fields.push(("sort_order", Integer(order)));
                }
                if let Some(parent) = parent_stage_id {
                    fields.push(("parent_stage_id", Nullable(parent)));
                }
                if let Some(branch) = branch_name {
                    fields.push(("branch_name", Text(branch.trim().into())));
                }
                (Entity::Stage, fields)
            }
            Self::StageParameter {
                stage_id,
                name: n,
                value,
                unit,
                sort_order,
            } => (
                Entity::StageParameter,
                vec![
                    ("stage_id", Text(stage_id)),
                    ("name", name(n)?),
                    ("value", Text(value)),
                    ("unit", Text(unit)),
                    ("sort_order", Integer(sort_order)),
                ],
            ),
            Self::Experiment {
                title,
                record_date,
                record_time,
                category,
                description,
            } => (
                Entity::Experiment,
                vec![
                    ("title", name(title)?),
                    ("record_date", Text(record_date)),
                    ("record_time", Text(record_time)),
                    ("category", Text(category)),
                    ("description", Text(description)),
                ],
            ),
        })
    }
}
fn bind(query: &mut QueryBuilder<'_, Sqlite>, value: Value) {
    match value {
        Text(v) => {
            query.push_bind(v);
        }
        Nullable(v) => {
            query.push_bind(v);
        }
        Integer(v) => {
            query.push_bind(v);
        }
    }
}

pub(crate) async fn acquire(
    pool: &SqlitePool,
) -> Result<sqlx::pool::PoolConnection<Sqlite>, String> {
    let mut connection = pool.acquire().await.map_err(|e| e.to_string())?;
    // SQLite 的 foreign_keys 是每连接设置；不能只在迁移事务里执行 PRAGMA。
    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&mut *connection)
        .await
        .map_err(|e| e.to_string())?;
    let enabled: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
        .fetch_one(&mut *connection)
        .await
        .map_err(|e| e.to_string())?;
    if enabled != 1 {
        return Err("无法启用数据库外键约束".into());
    }
    Ok(connection)
}

pub async fn snapshot(pool: &SqlitePool) -> Result<Snapshot, String> {
    let mut connection = acquire(pool).await?;
    let mut tx = connection.begin().await.map_err(|e| e.to_string())?;
    let result = read_snapshot(&mut tx).await?;
    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(result)
}

async fn read_snapshot(connection: &mut SqliteConnection) -> Result<Snapshot, String> {
    let result = Snapshot {
        tasks: sqlx::query_as("SELECT * FROM tasks ORDER BY status,sort_order,id")
            .fetch_all(&mut *connection)
            .await
            .map_err(|e| e.to_string())?,
        projects: sqlx::query_as("SELECT * FROM projects ORDER BY created_at,id")
            .fetch_all(&mut *connection)
            .await
            .map_err(|e| e.to_string())?,
        samples: sqlx::query_as("SELECT * FROM samples ORDER BY project_id,sort_order,id")
            .fetch_all(&mut *connection)
            .await
            .map_err(|e| e.to_string())?,
        stages: sqlx::query_as("SELECT * FROM stages ORDER BY sample_id,sort_order,id")
            .fetch_all(&mut *connection)
            .await
            .map_err(|e| e.to_string())?,
        stage_parameters: sqlx::query_as(
            "SELECT * FROM stage_parameters ORDER BY stage_id,sort_order,id",
        )
        .fetch_all(&mut *connection)
        .await
        .map_err(|e| e.to_string())?,
        experiments: sqlx::query_as(
            "SELECT * FROM experiments ORDER BY record_date DESC,record_time,created_at,id",
        )
        .fetch_all(&mut *connection)
        .await
        .map_err(|e| e.to_string())?,
    };
    Ok(result)
}

pub async fn mutate(pool: &SqlitePool, changes: Vec<Mutation>) -> Result<Vec<String>, String> {
    let mut connection = acquire(pool).await?;
    let mut tx = connection.begin().await.map_err(|e| e.to_string())?;
    match apply_changes(&mut tx, changes).await {
        Ok(ids) => {
            tx.commit().await.map_err(|e| e.to_string())?;
            Ok(ids)
        }
        Err(error) => {
            tx.rollback()
                .await
                .map_err(|e| format!("{error}；回滚失败：{e}"))?;
            Err(error)
        }
    }
}

/// 写入和结果读取共用事务；失败不返回部分更新的界面快照。
pub async fn mutate_snapshot(
    pool: &SqlitePool,
    changes: Vec<Mutation>,
) -> Result<Snapshot, String> {
    let mut connection = acquire(pool).await?;
    let mut tx = connection
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(|e| e.to_string())?;
    let result = async {
        apply_changes(&mut tx, changes).await?;
        read_snapshot(&mut tx).await
    }
    .await;
    match result {
        Ok(snapshot) => {
            tx.commit().await.map_err(|e| e.to_string())?;
            Ok(snapshot)
        }
        Err(error) => {
            tx.rollback()
                .await
                .map_err(|e| format!("{error}；回滚失败：{e}"))?;
            Err(error)
        }
    }
}

async fn apply_changes(
    connection: &mut SqliteConnection,
    changes: Vec<Mutation>,
) -> Result<Vec<String>, String> {
    let mut ids = Vec::new();
    for change in changes {
        let result = match change {
            Mutation::PlaceStage {
                id,
                sample_id,
                position,
            } => crate::stage_placement::place(connection, &sample_id, id, position).await,
            Mutation::PlaceSample {
                sample_id,
                from_project_id,
                project_id,
                before_id,
            } => {
                place_sample(
                    connection,
                    sample_id,
                    &from_project_id,
                    &project_id,
                    before_id,
                )
                .await
            }
            Mutation::MoveSample {
                sample_id,
                project_id,
            } => {
                let result = sqlx::query("UPDATE samples SET project_id=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?")
                    .bind(project_id).bind(&sample_id).execute(&mut *connection).await.map_err(|e| e.to_string())?;
                if result.rows_affected() == 0 {
                    return Err("样品不存在".into());
                }
                Ok(sample_id)
            }
            Mutation::CopySample {
                sample_id,
                project_id,
                id,
            } => copy_sample(connection, &sample_id, &project_id, &id).await,
            Mutation::Create { id, record } => save(connection, id, record, true).await,
            Mutation::Update { id, record } => save(connection, Some(id), record, false).await,
            Mutation::Delete {
                entity,
                id,
                confirmed,
            } => {
                if !confirmed {
                    Err("删除前必须确认；关联数量可通过 deleteImpact 查询".into())
                } else {
                    let sql = format!("DELETE FROM {} WHERE id = ?", entity.table());
                    match sqlx::query(&sql).bind(&id).execute(&mut *connection).await {
                        Ok(result) if result.rows_affected() == 1 => Ok(id),
                        Ok(_) => Err("记录不存在，未执行删除".into()),
                        Err(e) => Err(e.to_string()),
                    }
                }
            }
        };
        ids.push(result?);
    }
    Ok(ids)
}

// The caller holds the mutation transaction. A stale target rolls back the transfer.
// Leave gaps in the source project on transfer, as with deletion.
async fn place_sample(
    connection: &mut SqliteConnection,
    sample: String,
    source: &str,
    target: &str,
    before: Option<String>,
) -> Result<String, String> {
    if before.as_ref() == Some(&sample) {
        return Err("无法把样品放在自身之前".into());
    }
    if source != target {
        let result=sqlx::query("UPDATE samples SET project_id=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND project_id=?")
            .bind(target).bind(&sample).bind(source).execute(&mut *connection).await.map_err(|e| e.to_string())?;
        if result.rows_affected() != 1 {
            return Err("样品所属项目已变化，请重新选择".into());
        }
    }
    let mut rows: Vec<(String, i64)> = sqlx::query_as(
        "SELECT id,sort_order FROM samples WHERE project_id=? ORDER BY sort_order,id",
    )
    .bind(target)
    .fetch_all(&mut *connection)
    .await
    .map_err(|e| e.to_string())?;
    let old = rows
        .iter()
        .position(|(id, _)| id == &sample)
        .ok_or("找不到该项目中的样品")?;
    let row = rows.remove(old);
    let index = match before {
        Some(anchor) => rows
            .iter()
            .position(|(id, _)| id == &anchor)
            .ok_or("目标位置已变化，请重新选择")?,
        None => rows.len(),
    };
    if index == old {
        return Ok(sample);
    }
    rows.insert(index, row);
    for (position, (id, order)) in rows.into_iter().enumerate() {
        if order != position as i64 {
            sqlx::query("UPDATE samples SET sort_order=? WHERE id=?")
                .bind(position as i64)
                .bind(id)
                .execute(&mut *connection)
                .await
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(sample)
}

async fn copy_sample(
    connection: &mut SqliteConnection,
    source: &str,
    project: &str,
    id: &str,
) -> Result<String, String> {
    let id = uuid::Uuid::parse_str(id)
        .map_err(|_| "样品副本 ID 无效")?
        .to_string();
    let result = sqlx::query("INSERT INTO samples (id,project_id,name,composition) SELECT ?,?,name,composition FROM samples WHERE id=?")
        .bind(&id).bind(project).bind(source).execute(&mut *connection).await.map_err(|e| e.to_string())?;
    if result.rows_affected() == 0 {
        return Err("源样品不存在".into());
    }

    // Read parents first so every new edge refers to an already copied stage.
    let stages: Vec<Stage> = sqlx::query_as(
        "WITH RECURSIVE tree(id,depth) AS (
        SELECT id,0 FROM stages WHERE sample_id=? AND parent_stage_id IS NULL
        UNION ALL SELECT s.id,t.depth+1 FROM stages s JOIN tree t ON s.parent_stage_id=t.id
    ) SELECT stages.* FROM stages JOIN tree USING(id) ORDER BY tree.depth",
    )
    .bind(source)
    .fetch_all(&mut *connection)
    .await
    .map_err(|e| e.to_string())?;
    let mut copies = std::collections::HashMap::new();
    for stage in stages {
        let copy = uuid::Uuid::new_v4().to_string();
        let parent = stage.parent_stage_id.as_ref().and_then(|p| copies.get(p));
        sqlx::query("INSERT INTO stages (id,sample_id,parent_stage_id,branch_name,title,stage_date,description,sort_order) VALUES (?,?,?,?,?,?,?,?)")
            .bind(&copy).bind(&id).bind(parent).bind(stage.branch_name).bind(stage.title)
            .bind(stage.stage_date).bind(stage.description).bind(stage.sort_order)
            .execute(&mut *connection).await.map_err(|e| e.to_string())?;
        let parameters: Vec<StageParameter> =
            sqlx::query_as("SELECT * FROM stage_parameters WHERE stage_id=?")
                .bind(&stage.id)
                .fetch_all(&mut *connection)
                .await
                .map_err(|e| e.to_string())?;
        for parameter in parameters {
            sqlx::query("INSERT INTO stage_parameters (id,stage_id,name,value,unit,sort_order) VALUES (?,?,?,?,?,?)")
                .bind(uuid::Uuid::new_v4().to_string()).bind(&copy).bind(parameter.name)
                .bind(parameter.value).bind(parameter.unit).bind(parameter.sort_order)
                .execute(&mut *connection).await.map_err(|e| e.to_string())?;
        }
        copies.insert(stage.id, copy);
    }
    Ok(id)
}

async fn save(
    connection: &mut SqliteConnection,
    id: Option<String>,
    record: WriteRecord,
    creating: bool,
) -> Result<String, String> {
    let (entity, fields) = record.fields()?;
    let id = match id {
        Some(id) if creating => uuid::Uuid::parse_str(&id)
            .map_err(|_| "新记录 ID 必须为 UUID".to_string())?
            .to_string(),
        Some(id) => id,
        None => uuid::Uuid::new_v4().to_string(),
    };
    let mut query = QueryBuilder::<Sqlite>::new(if creating { "INSERT INTO " } else { "UPDATE " });
    query.push(entity.table());
    if creating {
        query.push(" (id");
        for (column, _) in &fields {
            query.push(",").push(*column);
        }
        query.push(") VALUES (").push_bind(id.clone());
        for (_, value) in fields {
            query.push(",");
            bind(&mut query, value);
        }
        query.push(")");
    } else {
        query.push(" SET ");
        for (index, (column, value)) in fields.into_iter().enumerate() {
            if index > 0 {
                query.push(",");
            }
            query.push(column).push("=");
            bind(&mut query, value);
        }
        if !matches!(entity, Entity::StageParameter) {
            query.push(",updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')");
        }
        query.push(" WHERE id=").push_bind(id.clone());
    }
    let result = query
        .build()
        .execute(connection)
        .await
        .map_err(|e| e.to_string())?;
    if result.rows_affected() != 1 {
        return Err("记录不存在，未执行更新".into());
    }
    Ok(id)
}

#[derive(Debug, Serialize, Default)]
pub struct DeleteImpact {
    pub samples: i64,
    pub stages: i64,
    pub stage_parameters: i64,
}
pub async fn delete_impact(
    pool: &SqlitePool,
    entity: Entity,
    id: &str,
) -> Result<DeleteImpact, String> {
    let mut connection = acquire(pool).await?;
    let mut tx = connection.begin().await.map_err(|e| e.to_string())?;
    let exists: i64 = sqlx::query_scalar(&format!(
        "SELECT count(*) FROM {} WHERE id=?",
        entity.table()
    ))
    .bind(id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;
    if exists == 0 {
        return Err("记录不存在".into());
    }
    let (samples,stages,parameters) = match entity {
        Entity::Project => (
            "SELECT count(*) FROM samples WHERE project_id=?",
            "SELECT count(*) FROM stages WHERE sample_id IN (SELECT id FROM samples WHERE project_id=?)",
            "SELECT count(*) FROM stage_parameters WHERE stage_id IN (SELECT id FROM stages WHERE sample_id IN (SELECT id FROM samples WHERE project_id=?))"),
        Entity::Sample => ("SELECT 0 WHERE ? IS NOT NULL","SELECT count(*) FROM stages WHERE sample_id=?","SELECT count(*) FROM stage_parameters WHERE stage_id IN (SELECT id FROM stages WHERE sample_id=?)"),
        Entity::Stage => ("SELECT 0 WHERE ? IS NOT NULL","SELECT 0 WHERE ? IS NOT NULL","SELECT count(*) FROM stage_parameters WHERE stage_id=?"),
        _ => ("SELECT 0 WHERE ? IS NOT NULL","SELECT 0 WHERE ? IS NOT NULL","SELECT 0 WHERE ? IS NOT NULL"),
    };
    let impact = DeleteImpact {
        samples: sqlx::query_scalar(samples)
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| e.to_string())?,
        stages: sqlx::query_scalar(stages)
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| e.to_string())?,
        stage_parameters: sqlx::query_scalar(parameters)
            .bind(id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| e.to_string())?,
    };
    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(impact)
}

#[cfg(test)]
#[path = "database_tests.rs"]
mod tests;
