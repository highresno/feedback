//! Feedback in the background: tray icon, start with Windows, the global record shortcut, the
//! recording pill (a small always-on-top window) and screenshots copied while recording.
use crate::db::{self, Res};
use crate::{paths, platform, settings, voice, AppState};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// Tray menu text. The tray is drawn by Windows, outside the web UI, so these live here instead of
/// `src/ui/labels.ts`.
const TRAY_TIP: &str = "Feedback";
const TRAY_OPEN: &str = "Open Feedback";
const TRAY_RECORD: &str = "Start recording";
const TRAY_STOP: &str = "Stop recording";
const TRAY_QUIT: &str = "Quit Feedback";

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    tray(app)?;
    if let Err(e) = make_pill(app) {
        eprintln!("Could not make the recording pill: {e}");
    }
    let shortcut = with_db(app, |c| Ok(settings::load(c)?.record_shortcut)).unwrap_or_default();
    if let Err(e) = register_shortcut(app, &shortcut) {
        eprintln!("{e}");
    }
    apply_autostart(app);
    watch_clipboard(app.clone());
    if !std::env::args().any(|a| a == "--hidden") {
        show_main(app);
    }
    Ok(())
}

fn with_db<T>(app: &AppHandle, f: impl FnOnce(&mut rusqlite::Connection) -> Res<T>) -> Res<T> {
    let st = app.state::<AppState>();
    let mut c = st
        .db
        .lock()
        .map_err(|_| "The database is busy. Try again.".to_string())?;
    f(&mut c)
}

// ---------- windows ----------

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn main_in_front(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .map(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false))
        .unwrap_or(false)
}

/// The pill window is made once at start (making windows later, from the shortcut handler, can
/// deadlock on Windows) and then only shown and hidden.
fn make_pill(app: &AppHandle) -> tauri::Result<()> {
    let b = WebviewWindowBuilder::new(app, "pill", WebviewUrl::App("index.html#pill".into()))
        .title("Feedback recording")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .inner_size(120.0, 46.0);
    let b = match app.primary_monitor().ok().flatten() {
        Some(m) => {
            let s = m.scale_factor();
            let x = m.position().x as f64 / s + m.size().width as f64 / s / 2.0 - 60.0;
            b.position(x, m.position().y as f64 / s + 8.0)
        }
        None => b.center(),
    };
    b.build()?;
    Ok(())
}

fn show_pill(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("pill") {
        let _ = w.show();
    }
    let _ = app.emit_to("pill", "voice-changed", ());
}

fn hide_pill(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("pill") {
        let _ = w.hide();
    }
}

/// Tells every window that a session started, ended or changed hands.
fn changed(app: &AppHandle) {
    let _ = app.emit("voice-changed", ());
}

// ---------- tray ----------

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", TRAY_OPEN, true, None::<&str>)?;
    let record = MenuItem::with_id(app, "record", TRAY_RECORD, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", TRAY_QUIT, true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &record, &sep, &quit])?;
    let rec = record.clone();
    let mut b = TrayIconBuilder::with_id("main")
        .tooltip(TRAY_TIP)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, e| match e.id.as_ref() {
            "open" => show_main(app),
            "record" => toggle(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = e
            {
                show_main(t.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.build(app)?;
    // Keep the menu's record item in step with the session
    std::thread::spawn(move || {
        let mut last = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(500));
            let now = voice::recording().is_some();
            if now != last {
                let _ = rec.set_text(if now { TRAY_STOP } else { TRAY_RECORD });
                last = now;
            }
        }
    });
    Ok(())
}

// ---------- start with Windows ----------

/// Only the installed app registers itself, never a development build.
fn apply_autostart(app: &AppHandle) {
    if !crate::updater::enabled() {
        return;
    }
    let on = with_db(app, |c| Ok(settings::load(c)?.start_with_windows)).unwrap_or(true);
    let exe = paths::app_dir().join("current").join(if cfg!(windows) {
        "feedback.exe"
    } else {
        "feedback"
    });
    let _ = platform::set_autostart(&exe, on);
}

pub fn settings_saved(
    app: &AppHandle,
    before: &settings::Settings,
    after: &settings::Settings,
) -> Res<()> {
    if before.start_with_windows != after.start_with_windows {
        apply_autostart(app);
    }
    if before.record_shortcut != after.record_shortcut {
        register_shortcut(app, &after.record_shortcut)?;
    }
    Ok(())
}

// ---------- the record shortcut ----------

/// "Ctrl+Alt+R" as shown in Settings to the parser's names ("Win" is "Super" there).
fn parse_shortcut(s: &str) -> Res<Shortcut> {
    let norm: Vec<String> = s
        .split('+')
        .map(|k| match k.trim() {
            "Win" => "Super".to_string(),
            k => k.to_string(),
        })
        .collect();
    norm.join("+")
        .parse::<Shortcut>()
        .map_err(|_| format!("{s} can't be used as a shortcut. Try another one."))
}

pub fn register_shortcut(app: &AppHandle, s: &str) -> Res<()> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if s.is_empty() {
        return Ok(());
    }
    gs.register(parse_shortcut(s)?)
        .map_err(|_| format!("{s} is already used by another app. Pick another shortcut."))
}

pub fn shortcut_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _sc, e| {
            if e.state() == ShortcutState::Pressed {
                toggle(app);
            }
        })
        .build()
}

/// The shortcut and the tray item: start a session, stop it, or bring a finished one forward.
pub fn toggle(app: &AppHandle) {
    match voice::phase() {
        None => start(app),
        Some((p, _, _)) if p == "recording" => {
            let _ = stop(app);
        }
        Some(_) => show_main(app),
    }
}

/// From another app the pill records into the last-used project; with Feedback in front the
/// window's own overlay is used.
fn start(app: &AppHandle) {
    if main_in_front(app) {
        let _ = app.emit_to("main", "voice-start", ());
        return;
    }
    let r = with_db(app, |c| {
        let st = settings::load(c)?;
        let last = db::setting(c, "lastProject")?;
        let projects = db::projects(c)?;
        let p = projects
            .iter()
            .find(|p| Some(&p.id) == last.as_ref() && !p.archived)
            .or_else(|| projects.iter().find(|p| !p.archived))
            .map(|p| p.id.clone());
        Ok((p, st))
    });
    let Ok((Some(pid), st)) = r else {
        show_main(app); // no project yet: the window asks for one
        return;
    };
    match voice::start(
        &pid,
        voice::Options {
            origin: "pill".into(),
            engine: st.engine,
            model: st.model,
            language: st.language,
            api_fallback: st.api_fallback,
        },
    ) {
        Ok(_) => {
            show_pill(app);
            changed(app);
        }
        Err(e) => {
            eprintln!("{e}");
            show_main(app);
        }
    }
}

/// Stops recording. From the pill: no screenshots = save and copy the text right away; with
/// screenshots = Feedback opens Review.
pub fn stop(app: &AppHandle) -> Res<()> {
    voice::stop()?;
    let Some((_, origin, _)) = voice::phase() else {
        return Ok(());
    };
    if origin != "pill" {
        return Ok(());
    }
    let _ = app.emit_to("pill", "voice-changed", ());
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(200));
        let Some((phase, origin, caps)) = voice::phase() else {
            hide_pill(&app);
            return;
        };
        if origin != "pill" {
            return; // opened in the window meanwhile
        }
        if phase != "review" {
            continue;
        }
        if caps == 0 {
            match crate::save_voice_session(&app) {
                Ok(pr) => {
                    let _ = app.emit_to("pill", "pill-done", pr.name);
                    let _ = app.emit_to("main", "prompts-changed", ());
                    std::thread::sleep(std::time::Duration::from_millis(1800));
                    hide_pill(&app);
                }
                Err(e) => {
                    eprintln!("{e}");
                    voice::set_origin("app");
                    hide_pill(&app);
                    show_main(&app);
                }
            }
        } else {
            voice::set_origin("app");
            hide_pill(&app);
            show_main(&app);
        }
        changed(&app);
        return;
    });
    Ok(())
}

// ---------- screenshots copied while recording ----------

/// Clipboard change counter already handled, per session (start time).
static SEEN: Mutex<(i64, u32)> = Mutex::new((0, 0));

fn watch_clipboard(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(400));
        let Some((started, _)) = voice::recording() else {
            continue;
        };
        let seq = platform::clipboard_seq();
        {
            let mut seen = SEEN.lock().unwrap();
            if seen.0 != started {
                *seen = (started, seq); // what was copied before the session is not added
                continue;
            }
            if seen.1 == seq {
                continue;
            }
            seen.1 = seq;
        }
        // Let the copying app finish writing all its formats first
        std::thread::sleep(std::time::Duration::from_millis(250));
        if add_clipboard_image(&app).unwrap_or(false) {
            let _ = app.emit("voice-capture", ());
        }
    });
}

/// Pixel fingerprints of the images added in this session (start time). The Snipping Tool writes
/// the clipboard more than once per screenshot, so the same picture is only added once.
static ADDED: Mutex<(i64, Vec<u64>)> = Mutex::new((0, Vec::new()));

fn fingerprint(png: &[u8]) -> Option<u64> {
    use std::hash::{Hash, Hasher};
    let img = image::load_from_memory(png).ok()?.to_rgb8();
    let mut h = std::collections::hash_map::DefaultHasher::new();
    img.dimensions().hash(&mut h);
    img.as_raw().hash(&mut h);
    Some(h.finish())
}

/// Adds the clipboard image as a capture. Ok(true) also when it was already added.
fn add_clipboard_image(app: &AppHandle) -> Res<bool> {
    let Some((started, _)) = voice::recording() else {
        return Ok(false);
    };
    let Some(png) = platform::clipboard_image_png() else {
        return Ok(false);
    };
    if let Some(fp) = fingerprint(&png) {
        let mut added = ADDED.lock().unwrap();
        if added.0 != started {
            *added = (started, Vec::new());
        }
        if added.1.contains(&fp) {
            return Ok(true);
        }
        added.1.push(fp);
    }
    let a = with_db(app, |c| {
        db::add_attachment(c, "screenshot.png", &png, &paths::media_dir())
    })?;
    match voice::add_capture(a.clone()) {
        Ok(_) => Ok(true),
        Err(e) => {
            let _ = with_db(app, |c| db::discard_attachment(c, &a.id));
            Err(e)
        }
    }
}

/// Ctrl+V of an image in the window: added once, even if the watcher already took it.
/// Returns false when the clipboard image could not be read here (the UI then uses the pasted file).
pub fn capture_clipboard(app: &AppHandle) -> Res<bool> {
    let Some((started, _)) = voice::recording() else {
        return Ok(false);
    };
    let seq = platform::clipboard_seq();
    {
        let mut seen = SEEN.lock().unwrap();
        if seen.0 == started && seen.1 == seq && seq != 0 {
            return Ok(true);
        }
        *seen = (started, seq);
    }
    add_clipboard_image(app)
}
