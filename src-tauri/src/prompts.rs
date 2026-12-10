//! Build prompt: the only place that makes prompt names, markdown, .md and .zip files.
use crate::db::{self, err, Item, MediaEntry, Prompt, Res};
use crate::whisper::Segment;
use chrono::{Local, TimeZone};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const KEEP_DAYS: i64 = 30;
const DAY_MS: i64 = 24 * 3600 * 1000;

/// `Project_YYYY-MM-DD_HH-MM`, local time, hyphens because Windows file names cannot hold colons.
pub fn prompt_name(project: &str, at_ms: i64) -> String {
    let t = Local
        .timestamp_millis_opt(at_ms)
        .single()
        .unwrap_or_else(Local::now);
    let safe: String = project
        .chars()
        .map(|c| {
            if r#"\/:*?"<>|"#.contains(c) || c.is_whitespace() {
                '-'
            } else {
                c
            }
        })
        .collect();
    format!("{}_{}", safe, t.format("%Y-%m-%d_%H-%M"))
}

fn hm(ms: i64) -> String {
    Local
        .timestamp_millis_opt(ms)
        .single()
        .map(|t| t.format("%H:%M").to_string())
        .unwrap_or_default()
}
fn ymd_hm(ms: i64) -> String {
    Local
        .timestamp_millis_opt(ms)
        .single()
        .map(|t| t.format("%Y-%m-%d %H:%M").to_string())
        .unwrap_or_default()
}

/// Every active note in the project, oldest first.
pub fn active_notes(c: &Connection, project_id: &str) -> Res<Vec<Item>> {
    Ok(db::items(c, project_id)?
        .into_iter()
        .filter(|i| i.kind == "note" && i.used_by.is_none())
        .collect())
}

fn media_for(notes: &[Item]) -> Vec<(String, MediaEntry)> {
    let mut out = vec![];
    let mut n = 0;
    for it in notes {
        for a in &it.attachments {
            n += 1;
            let ext = Path::new(&a.file_name)
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .unwrap_or_else(|| "bin".into());
            let name = if a.kind == "image" {
                format!("media/{n:02}.{ext}")
            } else {
                format!("media/{n:02}_{}", a.file_name)
            };
            out.push((
                it.id.clone(),
                MediaEntry {
                    name,
                    src: a.path.clone(),
                    kind: a.kind.clone(),
                },
            ));
        }
    }
    out
}

pub fn markdown(
    name: &str,
    project: &str,
    notes: &[Item],
    media: &[(String, MediaEntry)],
) -> String {
    let mut md = format!("# {name}\n\nProject: {project}\nNotes: {}", notes.len());
    if let (Some(f), Some(l)) = (notes.first(), notes.last()) {
        md += &format!(" ({} to {})", hm(f.created_at), hm(l.created_at));
    }
    if !media.is_empty() {
        md += &format!(
            "\nMedia: {} file{} in media/, linked inline where they belong",
            media.len(),
            if media.len() == 1 { "" } else { "s" }
        );
    }
    md += "\n\n---\n";
    let mut n = 0;
    for it in notes {
        md += &format!("\n**{}**\n{}\n", ymd_hm(it.created_at), it.text);
        for (_, m) in media.iter().filter(|(id, _)| *id == it.id) {
            n += 1;
            if m.kind == "image" {
                md += &format!("![Image {n}]({})\n", m.name);
            } else {
                let orig = m.name.splitn(2, '_').nth(1).unwrap_or(&m.name);
                md += &format!("[File {n}: {orig}]({})\n", m.name);
            }
        }
    }
    md
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub name: String,
    pub kind: String,
    pub note_count: usize,
    pub media_count: usize,
    pub note_ids: Vec<String>,
    pub markdown: String,
}

pub fn plan(c: &Connection, project_id: &str) -> Res<Plan> {
    let p = db::project(c, project_id)?;
    let notes = active_notes(c, project_id)?;
    let name = prompt_name(&p.name, db::now_ms());
    let media = media_for(&notes);
    Ok(Plan {
        markdown: markdown(&name, &p.name, &notes, &media),
        kind: if media.is_empty() { "text" } else { "zip" }.into(),
        note_count: notes.len(),
        media_count: media.len(),
        note_ids: notes.iter().map(|n| n.id.clone()).collect(),
        name,
    })
}

/// Picks a free file name in the folder: `name.ext`, then `name (2).ext`, ...
fn free_path(folder: &Path, name: &str, ext: &str) -> PathBuf {
    let mut p = folder.join(format!("{name}.{ext}"));
    let mut i = 2;
    while p.exists() {
        p = folder.join(format!("{name} ({i}).{ext}"));
        i += 1;
    }
    p
}

fn mmss(ms: i64) -> String {
    let s = ms.max(0) / 1000;
    format!("{:02}:{:02}", s / 60, s % 60)
}

/// A screenshot or file added during a voice session, at `ms` into the recording.
pub struct VoiceCapture {
    pub ms: i64,
    pub kind: String,
    pub file_name: String,
    pub path: String,
}

/// Index of the sentence being spoken at `ms` (the last one that started before it), or None before the first.
pub fn place(segments: &[Segment], ms: i64) -> Option<usize> {
    segments.iter().rposition(|s| s.start_ms <= ms)
}

/// Voice prompt markdown and its media, captures placed after the sentence they belong to.
pub fn voice_markdown(
    name: &str,
    project: &str,
    started_at: i64,
    duration_ms: i64,
    source: &str,
    segments: &[Segment],
    captures: &[VoiceCapture],
) -> (String, Vec<MediaEntry>) {
    let shots = captures.len();
    let mut md = format!(
        "# {name}\n\nVoice session · {project} · {} · {shots} screenshot{}\nStarted {}. Timecodes count from the start of the recording.\nTranscript: {source}",
        mmss(duration_ms),
        if shots == 1 { "" } else { "s" },
        ymd_hm(started_at),
    );
    if shots > 0 {
        md += &format!(
            "\nMedia: {shots} file{} in media/, linked inline where they belong",
            if shots == 1 { "" } else { "s" }
        );
    }
    md += "\n\n---\n\n";
    let mut media = vec![];
    let mut add = |md: &mut String, c: &VoiceCapture| {
        let n = media.len() + 1;
        let tc = mmss(c.ms);
        let ext = Path::new(&c.file_name)
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_else(|| "png".into());
        let file = if c.kind == "image" {
            format!("media/{n:02}_{}.{ext}", tc.replace(':', "-"))
        } else {
            format!("media/{n:02}_{}_{}", tc.replace(':', "-"), c.file_name)
        };
        if c.kind == "image" {
            *md += &format!("![Screenshot at {tc}]({file})\n");
        } else {
            *md += &format!("[File at {tc}: {}]({file})\n", c.file_name);
        }
        media.push(MediaEntry {
            name: file,
            src: c.path.clone(),
            kind: c.kind.clone(),
        });
    };
    let mut sorted: Vec<&VoiceCapture> = captures.iter().collect();
    sorted.sort_by_key(|c| c.ms);
    for c in sorted.iter().filter(|c| place(segments, c.ms).is_none()) {
        add(&mut md, c);
    }
    for (i, s) in segments.iter().enumerate() {
        md += &format!("[{}] {}\n", mmss(s.start_ms), s.text);
        for c in sorted.iter().filter(|c| place(segments, c.ms) == Some(i)) {
            add(&mut md, c);
        }
    }
    (md, media)
}

/// Saves a finished voice session as a prompt plus a voice card in the chat. The captures' attachments
/// move onto the voice card; the audio is kept as `data/audio/<prompt id>.wav`.
#[allow(clippy::too_many_arguments)]
pub fn save_voice(
    c: &mut Connection,
    project_id: &str,
    started_at: i64,
    duration_ms: i64,
    source: &str,
    segments: &[Segment],
    captures: &[(String, VoiceCapture)],
    wav: &Path,
    folder: &Path,
) -> Res<Prompt> {
    let p = db::project(c, project_id)?;
    let name = prompt_name(&p.name, started_at);
    let caps: Vec<VoiceCapture> = captures
        .iter()
        .map(|(_, v)| VoiceCapture {
            ms: v.ms,
            kind: v.kind.clone(),
            file_name: v.file_name.clone(),
            path: v.path.clone(),
        })
        .collect();
    let (md, media) = voice_markdown(
        &name,
        &p.name,
        started_at,
        duration_ms,
        source,
        segments,
        &caps,
    );
    std::fs::create_dir_all(folder)
        .map_err(|e| format!("Could not create the prompt folder: {e}"))?;
    let path = if media.is_empty() {
        let path = free_path(folder, &name, "md");
        std::fs::write(&path, &md).map_err(err)?;
        path
    } else {
        let path = free_path(folder, &name, "zip");
        write_zip(&path, &md, &media)?;
        path
    };
    let pr = Prompt {
        id: db::new_id(),
        project_id: p.id.clone(),
        project_name: p.name.clone(),
        name,
        kind: "voice".into(),
        created_at: started_at,
        pinned: false,
        path: path.to_string_lossy().into(),
        markdown: md,
        media,
        note_count: 0,
        duration_ms: Some(duration_ms),
        bytes: file_size(&path.to_string_lossy()),
        has_audio: false,
    };
    let item_id = db::new_id();
    let tx = c.transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO prompt(id,project_id,project_name,name,kind,created_at,pinned,path,markdown,media_json,note_count,duration_ms)
         VALUES(?1,?2,?3,?4,'voice',?5,0,?6,?7,?8,0,?9)",
        params![
            pr.id, pr.project_id, pr.project_name, pr.name, pr.created_at, pr.path, pr.markdown,
            serde_json::to_string(&pr.media).map_err(err)?, duration_ms
        ],
    )
    .map_err(err)?;
    tx.execute(
        "INSERT INTO item(id,project_id,kind,text,created_at,used_by,voice_ms,voice_captures) VALUES(?1,?2,'voice','',?3,?4,?5,?6)",
        params![item_id, project_id, started_at, pr.id, duration_ms, captures.len() as i64],
    )
    .map_err(err)?;
    for (i, (att_id, cap)) in captures.iter().enumerate() {
        tx.execute(
            "UPDATE attachment SET item_id=?1, sort=?2, ms=?3 WHERE id=?4",
            params![item_id, i as i64, cap.ms, att_id],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)?;
    let mut pr = pr;
    if wav.exists() {
        let dest = audio_path(&pr.id);
        if std::fs::rename(wav, &dest).is_err() && std::fs::copy(wav, &dest).is_ok() {
            let _ = std::fs::remove_file(wav);
        }
        pr.has_audio = dest.exists();
    }
    Ok(pr)
}

/// The captures of a saved voice prompt, in the order they were added.
pub fn voice_captures(c: &Connection, prompt_id: &str) -> Res<Vec<VoiceCapture>> {
    let mut s = c
        .prepare(
            "SELECT a.ms, a.kind, a.file_name, a.path FROM attachment a JOIN item i ON a.item_id=i.id
             WHERE i.used_by=?1 AND i.kind='voice' ORDER BY a.sort",
        )
        .map_err(err)?;
    let v = s
        .query_map([prompt_id], |r| {
            Ok(VoiceCapture {
                ms: r.get::<_, Option<i64>>(0)?.unwrap_or(0),
                kind: r.get(1)?,
                file_name: r.get(2)?,
                path: r.get(3)?,
            })
        })
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    Ok(v)
}

/// "Transcribe again": rewrites a voice prompt (file, markdown, media) with a new transcript.
pub fn replace_transcript(
    c: &Connection,
    id: &str,
    source: &str,
    segments: &[Segment],
) -> Res<Prompt> {
    let pr = get(c, id)?;
    if pr.kind != "voice" {
        return Err("Only voice sessions can be transcribed again.".into());
    }
    let caps = voice_captures(c, id)?;
    let (md, media) = voice_markdown(
        &pr.name,
        &pr.project_name,
        pr.created_at,
        pr.duration_ms.unwrap_or(0),
        source,
        segments,
        &caps,
    );
    // Same file as before, so links and drags keep working
    let path = Path::new(&pr.path);
    if media.is_empty() {
        std::fs::write(path, &md).map_err(err)?;
    } else {
        write_zip(path, &md, &media)?;
    }
    c.execute(
        "UPDATE prompt SET markdown=?1, media_json=?2 WHERE id=?3",
        params![md, serde_json::to_string(&media).map_err(err)?, id],
    )
    .map_err(err)?;
    get(c, id)
}

/// Recordings are kept 30 days, also for pinned prompts (the transcript stays).
pub fn purge_old_audio() {
    let Ok(dir) = std::fs::read_dir(crate::paths::audio_dir()) else {
        return;
    };
    let max = std::time::Duration::from_millis((KEEP_DAYS * DAY_MS) as u64);
    for e in dir.flatten() {
        let old = e
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > max);
        if old {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// Where a voice prompt keeps its recording.
pub fn audio_path(prompt_id: &str) -> PathBuf {
    crate::paths::audio_dir().join(format!("{prompt_id}.wav"))
}

pub fn write_zip(path: &Path, md: &str, media: &[MediaEntry]) -> Res<()> {
    let f = std::fs::File::create(path).map_err(err)?;
    let mut z = zip::ZipWriter::new(f);
    let opt = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    z.start_file("prompt.md", opt).map_err(err)?;
    z.write_all(md.as_bytes()).map_err(err)?;
    for m in media {
        let bytes = std::fs::read(&m.src).map_err(|e| format!("Could not read {}: {e}", m.src))?;
        z.start_file(m.name.as_str(), opt).map_err(err)?;
        z.write_all(&bytes).map_err(err)?;
    }
    z.finish().map_err(err)?;
    Ok(())
}

/// Builds the prompt from every active note, saves the file and marks the notes used.
pub fn build(c: &mut Connection, project_id: &str, folder: &Path) -> Res<Prompt> {
    let p = db::project(c, project_id)?;
    let notes = active_notes(c, project_id)?;
    if notes.is_empty() {
        return Err("There are no active notes to build from.".into());
    }
    let now = db::now_ms();
    let name = prompt_name(&p.name, now);
    let media = media_for(&notes);
    let md = markdown(&name, &p.name, &notes, &media);
    std::fs::create_dir_all(folder)
        .map_err(|e| format!("Could not create the prompt folder: {e}"))?;
    let entries: Vec<MediaEntry> = media.into_iter().map(|(_, m)| m).collect();
    let (kind, path) = if entries.is_empty() {
        let path = free_path(folder, &name, "md");
        std::fs::write(&path, &md).map_err(err)?;
        ("text", path)
    } else {
        let path = free_path(folder, &name, "zip");
        write_zip(&path, &md, &entries)?;
        ("zip", path)
    };
    let pr = Prompt {
        id: db::new_id(),
        project_id: p.id.clone(),
        project_name: p.name.clone(),
        name,
        kind: kind.into(),
        created_at: now,
        pinned: false,
        path: path.to_string_lossy().into(),
        markdown: md,
        media: entries,
        note_count: notes.len() as i64,
        duration_ms: None,
        bytes: file_size(&path.to_string_lossy()),
        has_audio: false,
    };
    let tx = c.transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO prompt(id,project_id,project_name,name,kind,created_at,pinned,path,markdown,media_json,note_count,duration_ms)
         VALUES(?1,?2,?3,?4,?5,?6,0,?7,?8,?9,?10,NULL)",
        params![
            pr.id, pr.project_id, pr.project_name, pr.name, pr.kind, pr.created_at, pr.path, pr.markdown,
            serde_json::to_string(&pr.media).map_err(err)?, pr.note_count
        ],
    )
    .map_err(err)?;
    for n in &notes {
        tx.execute(
            "UPDATE item SET used_by=?1 WHERE id=?2",
            params![pr.id, n.id],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(pr)
}

fn prompt_row(r: &rusqlite::Row) -> rusqlite::Result<Prompt> {
    let media_json: String = r.get(9)?;
    Ok(Prompt {
        id: r.get(0)?,
        project_id: r.get(1)?,
        project_name: r.get(2)?,
        name: r.get(3)?,
        kind: r.get(4)?,
        created_at: r.get(5)?,
        pinned: r.get::<_, i64>(6)? != 0,
        path: r.get(7)?,
        markdown: r.get(8)?,
        media: serde_json::from_str(&media_json).unwrap_or_default(),
        note_count: r.get(10)?,
        duration_ms: r.get(11)?,
        bytes: 0,
        has_audio: false,
    })
    .map(|mut p| {
        p.bytes = file_size(&p.path);
        p.has_audio = p.kind == "voice" && audio_path(&p.id).exists();
        p
    })
}

fn file_size(path: &str) -> u64 {
    std::fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}
const PROMPT_COLS: &str =
    "id,project_id,project_name,name,kind,created_at,pinned,path,markdown,media_json,note_count,duration_ms";

pub fn get(c: &Connection, id: &str) -> Res<Prompt> {
    c.query_row(
        &format!("SELECT {PROMPT_COLS} FROM prompt WHERE id=?1"),
        [id],
        prompt_row,
    )
    .optional()
    .map_err(err)?
    .ok_or_else(|| "Prompt not found".into())
}

/// All prompts, newest first. Expired ones (30 days, not pinned) are deleted first.
pub fn list(c: &mut Connection) -> Res<Vec<Prompt>> {
    purge_expired(c)?;
    let mut s = c
        .prepare(&format!(
            "SELECT {PROMPT_COLS} FROM prompt ORDER BY created_at DESC"
        ))
        .map_err(err)?;
    let rows = s.query_map([], prompt_row).map_err(err)?;
    rows.collect::<Result<_, _>>().map_err(err)
}

pub fn purge_expired(c: &mut Connection) -> Res<usize> {
    let cutoff = db::now_ms() - KEEP_DAYS * DAY_MS;
    let ids: Vec<String> = {
        let mut s = c
            .prepare("SELECT id FROM prompt WHERE pinned=0 AND created_at < ?1")
            .map_err(err)?;
        let v = s
            .query_map([cutoff], |r| r.get(0))
            .map_err(err)?
            .collect::<Result<Vec<String>, _>>()
            .map_err(err)?;
        v
    };
    for id in &ids {
        delete(c, id)?;
    }
    purge_old_audio();
    Ok(ids.len())
}

pub fn set_pinned(c: &Connection, id: &str, pinned: bool) -> Res<Prompt> {
    c.execute(
        "UPDATE prompt SET pinned=?1 WHERE id=?2",
        params![pinned as i64, id],
    )
    .map_err(err)?;
    get(c, id)
}

/// Deletes the prompt file and record. Its notes become active again; a voice prompt also loses its voice card.
pub fn delete(c: &mut Connection, id: &str) -> Res<()> {
    let pr = get(c, id)?;
    let voice_files: Vec<String> = {
        let mut s = c
            .prepare("SELECT a.path, a.base_path FROM attachment a JOIN item i ON a.item_id=i.id WHERE i.used_by=?1 AND i.kind='voice'")
            .map_err(err)?;
        let v = s
            .query_map([id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(err)?;
        v.into_iter()
            .flat_map(|(p, b)| std::iter::once(p).chain(b))
            .collect()
    };
    let tx = c.transaction().map_err(err)?;
    tx.execute("DELETE FROM item WHERE used_by=?1 AND kind='voice'", [id])
        .map_err(err)?;
    tx.execute("UPDATE item SET used_by=NULL WHERE used_by=?1", [id])
        .map_err(err)?;
    tx.execute("DELETE FROM prompt WHERE id=?1", [id])
        .map_err(err)?;
    tx.commit().map_err(err)?;
    let _ = std::fs::remove_file(&pr.path);
    for f in voice_files {
        let _ = std::fs::remove_file(f);
    }
    let _ = std::fs::remove_file(audio_path(id));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(ms: i64, t: &str) -> Segment {
        Segment {
            start_ms: ms,
            text: t.into(),
        }
    }

    #[test]
    fn voice_captures_follow_their_sentence() {
        let segs = [
            seg(0, "Ok, nå tester jeg."),
            seg(9000, "Knappen blir grå."),
            seg(20000, "Ferdig."),
        ];
        let cap = |ms, f: &str| VoiceCapture {
            ms,
            kind: "image".into(),
            file_name: f.into(),
            path: "x".into(),
        };
        let caps = [cap(14_500, "a.png"), cap(0, "b.jpg")];
        let (md, media) = voice_markdown(
            "P_2026-12-09_22-00",
            "P",
            0,
            25_000,
            "Whisper (small)",
            &segs,
            &caps,
        );
        assert_eq!(place(&segs, 14_500), Some(1));
        assert_eq!(media[0].name, "media/01_00-00.jpg");
        assert_eq!(media[1].name, "media/02_00-14.png");
        let i_seg = md.find("[00:09] Knappen").unwrap();
        let i_cap = md.find("![Screenshot at 00:14]").unwrap();
        let i_next = md.find("[00:20] Ferdig").unwrap();
        assert!(i_seg < i_cap && i_cap < i_next);
        assert!(md.contains("Media: 2 files in media/"));
    }

    #[test]
    fn name_has_no_colons() {
        let n = prompt_name("My App", 1_765_290_000_000);
        assert!(!n.contains(':'));
        assert!(n.starts_with("My-App_"));
    }

    #[test]
    fn build_marks_notes_used_and_delete_frees_them() {
        let dir = std::env::temp_dir().join(format!("fb-test-{}", db::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut c = db::open(&dir.join("t.db")).unwrap();
        let p = db::create_project(&c, "Proto", None).unwrap();
        let a = db::add_attachment(&c, "shot.png", b"png", &dir.join("media")).unwrap();
        db::add_note(&c, &p.id, "first", &[]).unwrap();
        db::add_note(&c, &p.id, "second", &[a.id.clone()]).unwrap();
        let pl = plan(&c, &p.id).unwrap();
        assert_eq!(pl.kind, "zip");
        assert_eq!(pl.note_count, 2);
        let pr = build(&mut c, &p.id, &dir.join("out")).unwrap();
        assert!(Path::new(&pr.path).exists());
        assert!(pr.markdown.contains("![Image 1](media/01.png)"));
        assert!(active_notes(&c, &p.id).unwrap().is_empty());
        delete(&mut c, &pr.id).unwrap();
        assert_eq!(active_notes(&c, &p.id).unwrap().len(), 2);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn markup_keeps_the_original_and_can_be_removed() {
        let dir = std::env::temp_dir().join(format!("fb-test-{}", db::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let c = db::open(&dir.join("t.db")).unwrap();
        let a = db::add_attachment(&c, "shot.png", b"orig", &dir.join("media")).unwrap();
        let m = db::set_markup(&c, &a.id, "[{}]", b"drawn").unwrap();
        assert_eq!(m.base_path.as_deref(), Some(a.path.as_str()));
        assert_eq!(std::fs::read(&m.path).unwrap(), b"drawn");
        let m2 = db::set_markup(&c, &a.id, "[{},{}]", b"drawn2").unwrap();
        assert!(!Path::new(&m.path).exists(), "old marked copy removed");
        assert_eq!(m2.base_path.as_deref(), Some(a.path.as_str()));
        let back = db::set_markup(&c, &a.id, "", b"").unwrap();
        assert_eq!(back.path, a.path);
        assert!(back.base_path.is_none() && back.strokes.is_none());
        assert!(!Path::new(&m2.path).exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn transcribe_again_rewrites_the_voice_prompt() {
        let dir = std::env::temp_dir().join(format!("fb-test-{}", db::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut c = db::open(&dir.join("t.db")).unwrap();
        let p = db::create_project(&c, "Proto", None).unwrap();
        let a = db::add_attachment(&c, "shot.png", b"png", &dir.join("media")).unwrap();
        let cap = VoiceCapture {
            ms: 5_000,
            kind: "image".into(),
            file_name: a.file_name.clone(),
            path: a.path.clone(),
        };
        let pr = save_voice(
            &mut c,
            &p.id,
            0,
            10_000,
            "live",
            &[seg(0, "gammel tekst")],
            &[(a.id.clone(), cap)],
            &dir.join("none.wav"),
            &dir.join("out"),
        )
        .unwrap();
        let caps = voice_captures(&c, &pr.id).unwrap();
        assert_eq!(caps[0].ms, 5_000);
        let new = replace_transcript(
            &c,
            &pr.id,
            "Whisper (small)",
            &[seg(0, "ny"), seg(4_000, "tekst")],
        )
        .unwrap();
        assert_eq!(new.path, pr.path);
        assert!(new
            .markdown
            .contains("[00:04] tekst\n![Screenshot at 00:05]"));
        assert!(new.markdown.contains("Transcript: Whisper (small)"));
        let _ = std::fs::remove_dir_all(dir);
    }
}
