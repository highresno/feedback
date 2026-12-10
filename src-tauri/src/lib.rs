//! Tauri commands. Each command is a thin wrapper over db.rs, prompts.rs, settings.rs or updater.rs.
mod audio;
mod background;
mod db;
mod paths;
mod platform;
mod prompts;
mod settings;
mod updater;
mod voice;
mod whisper;

use db::{Attachment, Item, Project, ProjectPatch, ProjectSummary, Prompt, Res};
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use tauri::Manager;

pub struct AppState {
    db: Mutex<Connection>,
}

static UPDATER: LazyLock<updater::Updater> = LazyLock::new(updater::Updater::default);

type S<'a> = tauri::State<'a, AppState>;

fn with<T>(s: &S, f: impl FnOnce(&mut Connection) -> Res<T>) -> Res<T> {
    let mut c =
        s.db.lock()
            .map_err(|_| "The database is busy. Try again.".to_string())?;
    f(&mut c)
}

// ---------- projects ----------

#[tauri::command]
fn list_projects(s: S) -> Res<Vec<Project>> {
    with(&s, |c| db::projects(c))
}
#[tauri::command]
fn project_summaries(s: S) -> Res<Vec<ProjectSummary>> {
    with(&s, |c| db::summaries(c))
}
#[tauri::command]
fn create_project(s: S, name: String, icon: Option<String>) -> Res<Project> {
    with(&s, |c| db::create_project(c, &name, icon))
}
#[tauri::command]
fn update_project(s: S, id: String, patch: ProjectPatch) -> Res<Project> {
    with(&s, |c| db::update_project(c, &id, patch))
}

// ---------- notes ----------

#[tauri::command]
fn list_items(s: S, project_id: String) -> Res<Vec<Item>> {
    with(&s, |c| {
        // The project opened last is where the record shortcut records
        db::set_setting(c, "lastProject", &project_id)?;
        db::items(c, &project_id)
    })
}
#[tauri::command]
fn add_note(s: S, project_id: String, text: String, attachment_ids: Vec<String>) -> Res<Item> {
    with(&s, |c| db::add_note(c, &project_id, &text, &attachment_ids))
}
#[tauri::command]
fn update_note(s: S, id: String, text: String) -> Res<Item> {
    with(&s, |c| db::update_note(c, &id, &text))
}
#[tauri::command]
fn delete_notes(s: S, ids: Vec<String>) -> Res<usize> {
    with(&s, |c| db::delete_notes(c, &ids))
}

/// Raw body = file bytes, header `x-name` = URI-encoded file name. Avoids JSON-encoding images.
#[tauri::command]
fn save_attachment(s: S, request: tauri::ipc::Request) -> Res<Attachment> {
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .unwrap_or_else(|| "file".into());
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected file bytes".into());
    };
    with(&s, |c| {
        db::add_attachment(c, &name, bytes, &paths::media_dir())
    })
}
/// Mark up. Raw body = 4-byte little-endian length of the strokes JSON, the JSON, then the flattened
/// image (empty to remove the drawing). Header `x-id` = attachment id.
#[tauri::command]
fn save_markup(s: S, request: tauri::ipc::Request) -> Res<Attachment> {
    let id = request
        .headers()
        .get("x-id")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("Expected image bytes".into());
    };
    let n = body
        .get(..4)
        .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize)
        .ok_or("Empty markup")?;
    let strokes = body.get(4..4 + n).ok_or("Broken markup")?;
    let image = &body[4 + n..];
    let a = with(&s, |c| {
        db::set_markup(c, &id, &String::from_utf8_lossy(strokes), image)
    })?;
    voice::update_capture(&a);
    Ok(a)
}
/// The original image of an attachment (before markup) and its strokes, for the markup editor.
#[tauri::command]
fn markup_source(s: S, id: String) -> Res<tauri::ipc::Response> {
    let a = with(&s, |c| db::attachment(c, &id))?;
    let img = std::fs::read(a.base_path.as_ref().unwrap_or(&a.path)).map_err(db::err)?;
    let strokes = a.strokes.unwrap_or_default().into_bytes();
    let mut out = (strokes.len() as u32).to_le_bytes().to_vec();
    out.extend(strokes);
    out.extend(img);
    Ok(tauri::ipc::Response::new(out))
}
#[tauri::command]
fn discard_attachment(s: S, id: String) -> Res<()> {
    with(&s, |c| db::discard_attachment(c, &id))
}
/// Image hover tool "Save image": copies it to Downloads and returns the new path.
#[tauri::command]
fn save_attachment_copy(s: S, id: String) -> Res<String> {
    let a = with(&s, |c| db::attachment(c, &id))?;
    let dir = dirs::download_dir().unwrap_or_else(paths::root);
    let mut target = dir.join(&a.file_name);
    let mut i = 2;
    while target.exists() {
        let p = PathBuf::from(&a.file_name);
        let stem = p
            .file_stem()
            .map(|x| x.to_string_lossy().to_string())
            .unwrap_or_default();
        let ext = p
            .extension()
            .map(|x| format!(".{}", x.to_string_lossy()))
            .unwrap_or_default();
        target = dir.join(format!("{stem} ({i}){ext}"));
        i += 1;
    }
    std::fs::copy(&a.path, &target).map_err(db::err)?;
    Ok(target.to_string_lossy().into())
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into()
}

// ---------- prompts ----------

#[tauri::command]
fn prompt_plan(s: S, project_id: String) -> Res<prompts::Plan> {
    with(&s, |c| prompts::plan(c, &project_id))
}
/// Builds the prompt and puts it on the clipboard: text for text prompts, the zip file for zips.
#[tauri::command]
fn build_prompt(app: tauri::AppHandle, s: S, project_id: String) -> Res<Prompt> {
    let pr = with(&s, |c| {
        let folder = PathBuf::from(settings::load(c)?.prompt_folder);
        prompts::build(c, &project_id, &folder)
    })?;
    copy_prompt_to_clipboard(&app, &pr)?;
    Ok(pr)
}
fn copy_prompt_to_clipboard(app: &tauri::AppHandle, pr: &Prompt) -> Res<()> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    // No media: the prompt is plain text. With media: the zip file itself.
    if pr.media.is_empty() {
        app.clipboard()
            .write_text(pr.markdown.clone())
            .map_err(db::err)
    } else {
        platform::copy_files(&[pr.path.clone()])
    }
}
#[tauri::command]
fn list_prompts(s: S) -> Res<Vec<Prompt>> {
    with(&s, |c| prompts::list(c))
}
#[tauri::command]
fn copy_prompt(app: tauri::AppHandle, s: S, id: String) -> Res<()> {
    let pr = with(&s, |c| prompts::get(c, &id))?;
    copy_prompt_to_clipboard(&app, &pr)
}
#[tauri::command]
fn copy_files(paths: Vec<String>) -> Res<()> {
    platform::copy_files(&paths)
}
/// A small picture shown under the cursor while a prompt file is dragged out of the app.
#[tauri::command]
fn drag_icon_path() -> Res<String> {
    let p = paths::state_dir().join("drag-icon.png");
    if !p.exists() {
        std::fs::write(&p, include_bytes!("../icons/64x64.png")).map_err(db::err)?;
    }
    Ok(p.to_string_lossy().into_owned())
}
#[tauri::command]
fn set_prompt_pinned(s: S, id: String, pinned: bool) -> Res<Prompt> {
    with(&s, |c| prompts::set_pinned(c, &id, pinned))
}
/// "Transcribe again": runs Whisper (or the API) on the kept recording, then rewrites the prompt.
#[tauri::command]
fn prompt_transcribe_again(app: tauri::AppHandle, s: S, id: String) -> Res<()> {
    let wav = prompts::audio_path(&id);
    if !wav.exists() {
        return Err("The recording is no longer kept (recordings are kept 30 days).".into());
    }
    let st = with(&s, |c| settings::load(c))?;
    let pid = id.clone();
    voice::transcribe_again(
        &id,
        wav,
        voice::Options {
            origin: String::new(),
            engine: st.engine,
            model: st.model,
            language: st.language,
            api_fallback: st.api_fallback,
        },
        move |segs, source| {
            let st = app.state::<AppState>();
            let c = st
                .db
                .lock()
                .map_err(|_| "The database is busy.".to_string())?;
            prompts::replace_transcript(&c, &pid, source, segs).map(|_| ())
        },
    )
}
#[tauri::command]
fn transcribe_again_status() -> voice::Again {
    voice::AGAIN.lock().unwrap().clone()
}
#[tauri::command]
fn delete_prompt(s: S, id: String) -> Res<()> {
    with(&s, |c| prompts::delete(c, &id))
}

// ---------- voice ----------

#[tauri::command]
fn voice_start(s: S, project_id: String) -> Res<voice::Status> {
    let st = with(&s, |c| {
        let p = db::project(c, &project_id)?;
        if p.archived {
            return Err("This project is archived.".into());
        }
        settings::load(c)
    })?;
    voice::start(
        &project_id,
        voice::Options {
            origin: "app".into(),
            engine: st.engine,
            model: st.model,
            language: st.language,
            api_fallback: st.api_fallback,
        },
    )
}
#[tauri::command]
fn voice_status() -> Res<voice::Status> {
    voice::status()
}
#[tauri::command]
fn voice_pause(paused: bool) -> Res<()> {
    voice::set_paused(paused)
}
/// The UI saves the file with `save_attachment` first, then registers it here with the current timecode.
#[tauri::command]
fn voice_add_capture(s: S, attachment_id: String) -> Res<voice::Capture> {
    let a = with(&s, |c| db::attachment(c, &attachment_id))?;
    voice::add_capture(a)
}
#[tauri::command]
fn voice_remove_capture(s: S, attachment_id: String) -> Res<()> {
    voice::remove_capture(&attachment_id)?;
    with(&s, |c| db::discard_attachment(c, &attachment_id))
}
#[tauri::command]
fn voice_stop(app: tauri::AppHandle) -> Res<()> {
    background::stop(&app)
}
#[tauri::command]
fn voice_set_project(s: S, project_id: String) -> Res<()> {
    with(&s, |c| db::set_setting(c, "lastProject", &project_id))?;
    voice::set_project(&project_id)
}
/// Ctrl+V of an image while recording: true when the backend added it from the clipboard.
#[tauri::command]
fn voice_capture_clipboard(app: tauri::AppHandle) -> Res<bool> {
    background::capture_clipboard(&app)
}
#[tauri::command]
fn voice_use_live() -> Res<()> {
    voice::use_live()
}
#[tauri::command]
fn voice_discard(s: S) -> Res<()> {
    let ids = voice::discard();
    with(&s, |c| {
        for id in &ids {
            db::discard_attachment(c, id)?;
        }
        Ok(())
    })
}
/// Saves the reviewed session as a prompt and puts it on the clipboard (text, or the zip file).
#[tauri::command]
fn voice_save(app: tauri::AppHandle) -> Res<Prompt> {
    save_voice_session(&app)
}
pub(crate) fn save_voice_session(app: &tauri::AppHandle) -> Res<Prompt> {
    let s = app.state::<AppState>();
    let f = voice::finish()?;
    let pr = with(&s, |c| {
        let folder = PathBuf::from(settings::load(c)?.prompt_folder);
        let caps: Vec<(String, prompts::VoiceCapture)> = f
            .captures
            .iter()
            .map(|x| {
                (
                    x.attachment_id.clone(),
                    prompts::VoiceCapture {
                        ms: x.ms,
                        kind: x.kind.clone(),
                        file_name: x.file_name.clone(),
                        path: x.path.clone(),
                    },
                )
            })
            .collect();
        prompts::save_voice(
            c,
            &f.project_id,
            f.started_at,
            f.duration_ms,
            &f.source_label,
            &f.segments,
            &caps,
            &f.wav,
            &folder,
        )
    })?;
    voice::end();
    copy_prompt_to_clipboard(app, &pr)?;
    Ok(pr)
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TranscriptionInfo {
    whisper_ready: bool,
    download: whisper::DownloadState,
    has_api_key: bool,
}
#[tauri::command]
fn transcription_info(model: String) -> TranscriptionInfo {
    TranscriptionInfo {
        whisper_ready: whisper::ready(&model),
        download: whisper::DOWNLOAD.lock().unwrap().clone(),
        has_api_key: platform::api_key().is_some(),
    }
}
#[tauri::command]
fn whisper_download(model: String) {
    whisper::ensure_in_background(&model);
}
#[tauri::command]
fn set_api_key(key: String) -> Res<()> {
    platform::set_api_key(key.trim())
}

// ---------- settings ----------

#[tauri::command]
fn get_settings(s: S) -> Res<settings::Settings> {
    with(&s, |c| settings::load(c))
}
#[tauri::command]
fn save_settings(
    app: tauri::AppHandle,
    s: S,
    value: settings::Settings,
) -> Res<settings::Settings> {
    let before = with(&s, |c| settings::load(c))?;
    // A shortcut that cannot be used is refused before anything is stored
    if before.record_shortcut != value.record_shortcut {
        background::register_shortcut(&app, &value.record_shortcut).inspect_err(|_| {
            let _ = background::register_shortcut(&app, &before.record_shortcut);
        })?;
    }
    let after = with(&s, |c| settings::save(c, &value))?;
    background::settings_saved(&app, &before, &after)?;
    Ok(after)
}

// ---------- updates ----------

#[tauri::command]
fn update_status() -> updater::Status {
    updater::status(&UPDATER)
}
#[tauri::command]
async fn update_check() -> Res<updater::Status> {
    tauri::async_runtime::spawn_blocking(|| updater::check(&UPDATER))
        .await
        .map_err(db::err)?
}
#[tauri::command]
fn update_start(app: tauri::AppHandle) {
    updater::start(app, &UPDATER);
}
#[tauri::command]
fn update_cancel() {
    UPDATER
        .cancel
        .store(true, std::sync::atomic::Ordering::SeqCst);
}
#[tauri::command]
fn update_dismiss() {
    *UPDATER.notice.lock().unwrap() = None;
}
#[tauri::command]
fn app_ready() {
    updater::mark_healthy();
}

/// `feedback.exe --self-test`: opens a copy of the real database and runs migrations. Used by the updater.
fn self_test() -> i32 {
    let dir = std::env::temp_dir().join(format!("feedback-selftest-{}", db::new_id()));
    let _ = std::fs::create_dir_all(&dir);
    let copy = dir.join("feedback.db");
    if paths::db_path().exists() {
        if let Err(e) = std::fs::copy(paths::db_path(), &copy) {
            eprintln!("copy failed: {e}");
            return 1;
        }
    }
    let r = db::open(&copy).and_then(|c| {
        db::projects(&c)?;
        settings::load(&c)?;
        Ok(())
    });
    let _ = std::fs::remove_dir_all(&dir);
    match r {
        Ok(()) => {
            println!("self-test ok {}", updater::COMMIT);
            0
        }
        Err(e) => {
            eprintln!("self-test failed: {e}");
            1
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if std::env::args().any(|a| a == "--self-test") {
        std::process::exit(self_test());
    }
    paths::ensure().expect("Could not create the Feedback data folder");
    voice::clean_leftovers();
    std::thread::spawn(|| {
        whisper::move_flat_bin();
        whisper::move_old_folder();
    });
    let conn = db::open(&paths::db_path()).expect("Could not open the Feedback database");
    let _ = db::clean_orphans(&conn);
    let mut conn = conn;
    let _ = prompts::purge_expired(&mut conn);

    tauri::Builder::default()
        // Starting Feedback again (shortcut, Start menu) shows the running one
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            background::show_main(app)
        }))
        .plugin(background::shortcut_plugin())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_drag::init())
        .manage(AppState {
            db: Mutex::new(conn),
        })
        // Closing the window keeps Feedback running in the tray
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if w.label() == "main" {
                    api.prevent_close();
                    let _ = w.hide();
                }
            }
        })
        .setup(|app| {
            updater::on_start(&UPDATER);
            background::setup(app.handle())?;
            // Expired prompts are removed every hour while the app runs
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(3600));
                let st = handle.state::<AppState>();
                if let Ok(mut c) = st.db.lock() {
                    let _ = prompts::purge_expired(&mut c);
                };
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            project_summaries,
            create_project,
            update_project,
            list_items,
            add_note,
            update_note,
            delete_notes,
            save_attachment,
            discard_attachment,
            save_markup,
            markup_source,
            prompt_transcribe_again,
            transcribe_again_status,
            save_attachment_copy,
            prompt_plan,
            build_prompt,
            list_prompts,
            copy_prompt,
            copy_files,
            drag_icon_path,
            voice_start,
            voice_status,
            voice_pause,
            voice_add_capture,
            voice_remove_capture,
            voice_stop,
            voice_set_project,
            voice_capture_clipboard,
            voice_use_live,
            voice_discard,
            voice_save,
            transcription_info,
            whisper_download,
            set_api_key,
            set_prompt_pinned,
            delete_prompt,
            get_settings,
            save_settings,
            update_status,
            update_check,
            update_start,
            update_cancel,
            update_dismiss,
            app_ready
        ])
        .run(tauri::generate_context!())
        .expect("error while running Feedback");
}
