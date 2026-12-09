//! SQLite storage: projects, items (notes and voice cards), attachments, prompts, settings.
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub type Res<T> = Result<T, String>;
pub fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub icon: Option<String>,
    pub archived: bool,
    pub created_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    /// "image" or "file"
    pub kind: String,
    pub file_name: String,
    pub path: String,
    pub bytes: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub project_id: String,
    /// "note" or "voice"
    pub kind: String,
    pub text: String,
    pub created_at: i64,
    pub used_by: Option<String>,
    pub attachments: Vec<Attachment>,
    pub voice_ms: Option<i64>,
    pub voice_captures: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MediaEntry {
    /// Path inside the zip, like `media/01.png`
    pub name: String,
    /// Source file on disk (for thumbnails)
    pub src: String,
    pub kind: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Prompt {
    pub id: String,
    pub project_id: String,
    pub project_name: String,
    pub name: String,
    /// "text", "zip" or "voice"
    pub kind: String,
    pub created_at: i64,
    pub pinned: bool,
    /// The saved .md or .zip file
    pub path: String,
    pub markdown: String,
    pub media: Vec<MediaEntry>,
    pub note_count: i64,
    pub duration_ms: Option<i64>,
    /// Size of the saved file on disk (0 if it is gone)
    #[serde(default)]
    pub bytes: u64,
}

pub fn open(path: &Path) -> Res<Connection> {
    let c = Connection::open(path).map_err(err)?;
    c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")
        .map_err(err)?;
    migrate(&c)?;
    Ok(c)
}

fn migrate(c: &Connection) -> Res<()> {
    let v: i64 = c
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(err)?;
    if v < 1 {
        c.execute_batch(
            "CREATE TABLE project(id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT, archived INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
             CREATE TABLE prompt(id TEXT PRIMARY KEY, project_id TEXT NOT NULL, project_name TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
               created_at INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, path TEXT NOT NULL, markdown TEXT NOT NULL, media_json TEXT NOT NULL DEFAULT '[]',
               note_count INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER);
             CREATE TABLE item(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES project(id), kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
               created_at INTEGER NOT NULL, used_by TEXT REFERENCES prompt(id) ON DELETE SET NULL, voice_ms INTEGER, voice_captures INTEGER);
             CREATE INDEX item_project ON item(project_id, created_at);
             CREATE TABLE attachment(id TEXT PRIMARY KEY, item_id TEXT REFERENCES item(id) ON DELETE CASCADE, kind TEXT NOT NULL, file_name TEXT NOT NULL,
               path TEXT NOT NULL, bytes INTEGER NOT NULL, sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
             CREATE TABLE setting(key TEXT PRIMARY KEY, value TEXT NOT NULL);
             PRAGMA user_version=1;",
        )
        .map_err(err)?;
    }
    Ok(())
}

// ---------- projects ----------

pub fn projects(c: &Connection) -> Res<Vec<Project>> {
    let mut s = c
        .prepare("SELECT id,name,icon,archived,created_at FROM project ORDER BY created_at")
        .map_err(err)?;
    let rows = s
        .query_map([], |r| {
            Ok(Project {
                id: r.get(0)?,
                name: r.get(1)?,
                icon: r.get(2)?,
                archived: r.get::<_, i64>(3)? != 0,
                created_at: r.get(4)?,
            })
        })
        .map_err(err)?;
    rows.collect::<Result<_, _>>().map_err(err)
}

pub fn project(c: &Connection, id: &str) -> Res<Project> {
    projects(c)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "Project not found".into())
}

pub fn create_project(c: &Connection, name: &str, icon: Option<String>) -> Res<Project> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Give the project a name.".into());
    }
    if projects(c)?
        .iter()
        .any(|p| p.name.eq_ignore_ascii_case(name))
    {
        return Err("A project with that name exists. Pick another name.".into());
    }
    let p = Project {
        id: new_id(),
        name: name.into(),
        icon,
        archived: false,
        created_at: now_ms(),
    };
    c.execute(
        "INSERT INTO project(id,name,icon,archived,created_at) VALUES(?1,?2,?3,0,?4)",
        params![p.id, p.name, p.icon, p.created_at],
    )
    .map_err(err)?;
    Ok(p)
}

#[derive(Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPatch {
    pub name: Option<String>,
    /// Some(None) clears the icon
    #[serde(default, with = "double_option")]
    pub icon: Option<Option<String>>,
    pub archived: Option<bool>,
}

mod double_option {
    use serde::{Deserialize, Deserializer};
    pub fn deserialize<'de, D: Deserializer<'de>>(
        d: D,
    ) -> Result<Option<Option<String>>, D::Error> {
        Ok(Some(Option::deserialize(d)?))
    }
}

pub fn update_project(c: &Connection, id: &str, p: ProjectPatch) -> Res<Project> {
    if let Some(n) = &p.name {
        let n = n.trim();
        if n.is_empty() {
            return Err("Give the project a name.".into());
        }
        if projects(c)?
            .iter()
            .any(|x| x.id != id && x.name.eq_ignore_ascii_case(n))
        {
            return Err("A project with that name exists. Pick another name.".into());
        }
        c.execute("UPDATE project SET name=?1 WHERE id=?2", params![n, id])
            .map_err(err)?;
    }
    if let Some(icon) = p.icon {
        c.execute("UPDATE project SET icon=?1 WHERE id=?2", params![icon, id])
            .map_err(err)?;
    }
    if let Some(a) = p.archived {
        c.execute(
            "UPDATE project SET archived=?1 WHERE id=?2",
            params![a as i64, id],
        )
        .map_err(err)?;
    }
    project(c, id)
}

// ---------- items ----------

fn attachments_for(c: &Connection, item_id: &str) -> Res<Vec<Attachment>> {
    let mut s = c
        .prepare(
            "SELECT id,kind,file_name,path,bytes FROM attachment WHERE item_id=?1 ORDER BY sort",
        )
        .map_err(err)?;
    let rows = s
        .query_map([item_id], |r| {
            Ok(Attachment {
                id: r.get(0)?,
                kind: r.get(1)?,
                file_name: r.get(2)?,
                path: r.get(3)?,
                bytes: r.get(4)?,
            })
        })
        .map_err(err)?;
    rows.collect::<Result<_, _>>().map_err(err)
}

const ITEM_COLS: &str = "id,project_id,kind,text,created_at,used_by,voice_ms,voice_captures";

fn item_row(r: &rusqlite::Row) -> rusqlite::Result<Item> {
    Ok(Item {
        id: r.get(0)?,
        project_id: r.get(1)?,
        kind: r.get(2)?,
        text: r.get(3)?,
        created_at: r.get(4)?,
        used_by: r.get(5)?,
        attachments: vec![],
        voice_ms: r.get(6)?,
        voice_captures: r.get(7)?,
    })
}

pub fn items(c: &Connection, project_id: &str) -> Res<Vec<Item>> {
    let mut s = c
        .prepare(&format!(
            "SELECT {ITEM_COLS} FROM item WHERE project_id=?1 ORDER BY created_at, rowid"
        ))
        .map_err(err)?;
    let mut list: Vec<Item> = s
        .query_map([project_id], item_row)
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    for it in &mut list {
        it.attachments = attachments_for(c, &it.id)?;
    }
    Ok(list)
}

pub fn item(c: &Connection, id: &str) -> Res<Item> {
    let mut it = c
        .query_row(
            &format!("SELECT {ITEM_COLS} FROM item WHERE id=?1"),
            [id],
            item_row,
        )
        .optional()
        .map_err(err)?
        .ok_or("Note not found")?;
    it.attachments = attachments_for(c, id)?;
    Ok(it)
}

/// Last item per project, for the sidebar preview and badge.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub project_id: String,
    pub active_count: i64,
    pub last_at: Option<i64>,
    pub last_text: Option<String>,
    pub last_kind: Option<String>,
}

pub fn summaries(c: &Connection) -> Res<Vec<ProjectSummary>> {
    let mut out = vec![];
    for p in projects(c)? {
        let active: i64 = c
            .query_row(
                "SELECT COUNT(*) FROM item WHERE project_id=?1 AND kind='note' AND used_by IS NULL",
                [&p.id],
                |r| r.get(0),
            )
            .map_err(err)?;
        let last: Option<(i64, String, String)> = c
            .query_row(
                "SELECT created_at,text,kind FROM item WHERE project_id=?1 ORDER BY created_at DESC, rowid DESC LIMIT 1",
                [&p.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(err)?;
        out.push(ProjectSummary {
            project_id: p.id,
            active_count: active,
            last_at: last.as_ref().map(|l| l.0),
            last_text: last.as_ref().map(|l| l.1.clone()),
            last_kind: last.map(|l| l.2),
        });
    }
    Ok(out)
}

pub fn add_note(
    c: &Connection,
    project_id: &str,
    text: &str,
    attachment_ids: &[String],
) -> Res<Item> {
    let p = project(c, project_id)?;
    if p.archived {
        return Err("This project is archived.".into());
    }
    if text.trim().is_empty() && attachment_ids.is_empty() {
        return Err("Write something or add a file.".into());
    }
    let id = new_id();
    c.execute(
        "INSERT INTO item(id,project_id,kind,text,created_at) VALUES(?1,?2,'note',?3,?4)",
        params![id, project_id, text.trim_end(), now_ms()],
    )
    .map_err(err)?;
    for (i, a) in attachment_ids.iter().enumerate() {
        c.execute(
            "UPDATE attachment SET item_id=?1, sort=?2 WHERE id=?3 AND item_id IS NULL",
            params![id, i as i64, a],
        )
        .map_err(err)?;
    }
    item(c, &id)
}

pub fn update_note(c: &Connection, id: &str, text: &str) -> Res<Item> {
    let it = item(c, id)?;
    if it.used_by.is_some() {
        return Err("This note is used in a prompt and is locked.".into());
    }
    if text.trim().is_empty() && it.attachments.is_empty() {
        return Err("A note cannot be empty. Delete it instead.".into());
    }
    c.execute(
        "UPDATE item SET text=?1 WHERE id=?2",
        params![text.trim_end(), id],
    )
    .map_err(err)?;
    item(c, id)
}

/// Deletes active notes. Used notes are locked and skipped. Returns how many were deleted.
pub fn delete_notes(c: &Connection, ids: &[String]) -> Res<usize> {
    let mut n = 0;
    for id in ids {
        let Ok(it) = item(c, id) else { continue };
        if it.used_by.is_some() {
            continue;
        }
        for a in &it.attachments {
            let _ = std::fs::remove_file(&a.path);
        }
        c.execute("DELETE FROM item WHERE id=?1", [id])
            .map_err(err)?;
        n += 1;
    }
    Ok(n)
}

// ---------- attachments ----------

pub fn add_attachment(
    c: &Connection,
    file_name: &str,
    bytes: &[u8],
    dir: &Path,
) -> Res<Attachment> {
    let id = new_id();
    let clean: String = file_name
        .chars()
        .map(|ch| if r#"\/:*?"<>|"#.contains(ch) { '_' } else { ch })
        .collect();
    let clean = if clean.trim().is_empty() {
        "file".to_string()
    } else {
        clean
    };
    let ext = Path::new(&clean)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let kind = if ["png", "jpg", "jpeg", "gif", "webp", "bmp"].contains(&ext.as_str()) {
        "image"
    } else {
        "file"
    };
    std::fs::create_dir_all(dir).map_err(err)?;
    let path = dir.join(format!("{id}_{clean}"));
    std::fs::write(&path, bytes).map_err(err)?;
    let a = Attachment {
        id,
        kind: kind.into(),
        file_name: clean,
        path: path.to_string_lossy().into(),
        bytes: bytes.len() as i64,
    };
    c.execute(
        "INSERT INTO attachment(id,item_id,kind,file_name,path,bytes,created_at) VALUES(?1,NULL,?2,?3,?4,?5,?6)",
        params![a.id, a.kind, a.file_name, a.path, a.bytes, now_ms()],
    )
    .map_err(err)?;
    Ok(a)
}

/// Removes an attachment that was added to the composer but not sent.
pub fn discard_attachment(c: &Connection, id: &str) -> Res<()> {
    let path: Option<String> = c
        .query_row(
            "SELECT path FROM attachment WHERE id=?1 AND item_id IS NULL",
            [id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    if let Some(p) = path {
        let _ = std::fs::remove_file(p);
        c.execute("DELETE FROM attachment WHERE id=?1", [id])
            .map_err(err)?;
    }
    Ok(())
}

/// Attachments never sent (app closed with files in the composer) are removed after a day.
pub fn clean_orphans(c: &Connection) -> Res<()> {
    let cutoff = now_ms() - 24 * 3600 * 1000;
    let mut s = c
        .prepare("SELECT id FROM attachment WHERE item_id IS NULL AND created_at < ?1")
        .map_err(err)?;
    let ids: Vec<String> = s
        .query_map([cutoff], |r| r.get(0))
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    for id in ids {
        discard_attachment(c, &id)?;
    }
    Ok(())
}

pub fn attachment(c: &Connection, id: &str) -> Res<Attachment> {
    c.query_row(
        "SELECT id,kind,file_name,path,bytes FROM attachment WHERE id=?1",
        [id],
        |r| {
            Ok(Attachment {
                id: r.get(0)?,
                kind: r.get(1)?,
                file_name: r.get(2)?,
                path: r.get(3)?,
                bytes: r.get(4)?,
            })
        },
    )
    .map_err(err)
}

// ---------- settings ----------

pub fn setting(c: &Connection, key: &str) -> Res<Option<String>> {
    c.query_row("SELECT value FROM setting WHERE key=?1", [key], |r| {
        r.get(0)
    })
    .optional()
    .map_err(err)
}
pub fn set_setting(c: &Connection, key: &str, value: &str) -> Res<()> {
    c.execute(
        "INSERT INTO setting(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![key, value],
    )
    .map_err(err)?;
    Ok(())
}
