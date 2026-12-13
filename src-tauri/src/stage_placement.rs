use serde::Deserialize;
use sqlx::SqliteConnection;
use std::collections::HashMap;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Position {
    Root,
    Edge {
        parent_id: Option<String>,
        child_id: Option<String>,
    },
    Peer {
        anchor_id: String,
        before: bool,
    },
}

type Children = HashMap<Option<String>, Vec<String>>;

fn locate(groups: &Children, id: &str) -> Result<(Option<String>, usize), String> {
    groups
        .iter()
        .find_map(|(parent, children)| {
            children
                .iter()
                .position(|child| child == id)
                .map(|index| (parent.clone(), index))
        })
        .ok_or_else(|| "阶段位置已变化，请重新选择位置".into())
}

fn relocate(groups: &mut Children, id: &str, position: Position) -> Result<(), String> {
    let (old_parent, slot) = locate(groups, id)?;
    // Promote the immediate successors in place. A former descendant is now a valid destination.
    let successors = groups.remove(&Some(id.to_owned())).unwrap_or_default();
    groups
        .get_mut(&old_parent)
        .unwrap()
        .splice(slot..=slot, successors);
    match position {
        Position::Root => groups.entry(None).or_default().push(id.into()),
        Position::Peer { anchor_id, before } => {
            let (parent, index) = locate(groups, &anchor_id)?;
            groups
                .get_mut(&parent)
                .unwrap()
                .insert(index + usize::from(!before), id.into());
        }
        Position::Edge {
            parent_id,
            child_id,
        } => {
            if let Some(parent) = &parent_id {
                locate(groups, parent)?;
            }
            if let Some(child) = child_id {
                let (actual_parent, index) = locate(groups, &child)?;
                if actual_parent != parent_id {
                    return Err("所选连线已变化，请重新选择位置".into());
                }
                groups.get_mut(&parent_id).unwrap()[index] = id.into();
                groups.insert(Some(id.to_owned()), vec![child]);
            } else {
                groups.entry(parent_id).or_default().push(id.into());
            }
        }
    }
    groups.retain(|_, rows| !rows.is_empty());
    Ok(())
}

// Called inside the mutation transaction. Placement writes only links and order, leaving record content intact.
pub async fn place(
    connection: &mut SqliteConnection,
    sample: &str,
    id: String,
    position: Position,
) -> Result<String, String> {
    let rows: Vec<(String, Option<String>, i64)> = sqlx::query_as(
        "SELECT id,parent_stage_id,sort_order FROM stages WHERE sample_id=? ORDER BY sort_order,id",
    )
    .bind(sample)
    .fetch_all(&mut *connection)
    .await
    .map_err(|e| e.to_string())?;
    let mut groups = Children::new();
    let mut previous = HashMap::new();
    for (stage, parent, order) in rows {
        groups
            .entry(parent.clone())
            .or_default()
            .push(stage.clone());
        previous.insert(stage, (parent, order));
    }
    let original = groups.clone();
    relocate(&mut groups, &id, position)?;
    if original == groups {
        return Ok(id);
    }

    // Write parents first so SQLite's cycle constraint is valid at every intermediate update.
    let mut pending: Vec<_> = groups
        .remove(&None)
        .unwrap_or_default()
        .into_iter()
        .rev()
        .map(|root| (root, None))
        .collect();
    let mut order = 0;
    while let Some((stage, parent)) = pending.pop() {
        if previous[&stage] != (parent.clone(), order) {
            sqlx::query("UPDATE stages SET parent_stage_id=?,sort_order=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND sample_id=?")
                .bind(&parent).bind(order).bind(&stage).bind(sample)
                .execute(&mut *connection).await.map_err(|e|e.to_string())?;
        }
        let key = Some(stage);
        for child in groups.remove(&key).unwrap_or_default().into_iter().rev() {
            pending.push((child, key.clone()));
        }
        order += 1;
    }
    if order as usize != previous.len() {
        return Err("阶段关系不完整，移动已取消".into());
    }
    Ok(id)
}
