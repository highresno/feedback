//! App settings stored in the `setting` table, with defaults in one place.
use crate::db::{self, Res};
use crate::paths;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub prompt_folder: String,
    /// "system", "light" or "dark"
    pub theme: String,
    pub record_shortcut: String,
    /// "local" (Whisper on this PC) or "api"
    pub engine: String,
    pub model: String,
    pub language: String,
    pub api_fallback: bool,
    pub auto_update: bool,
    pub start_with_windows: bool,
}

fn defaults() -> Settings {
    Settings {
        prompt_folder: paths::default_prompt_folder().to_string_lossy().into(),
        theme: "system".into(),
        record_shortcut: "Ctrl+Alt+R".into(),
        engine: "local".into(),
        model: "small".into(),
        language: "no".into(),
        api_fallback: false,
        auto_update: false,
        start_with_windows: true,
    }
}

pub fn load(c: &Connection) -> Res<Settings> {
    let d = defaults();
    let s = |k: &str, v: String| -> Res<String> { Ok(db::setting(c, k)?.unwrap_or(v)) };
    let b = |k: &str, v: bool| -> Res<bool> {
        Ok(db::setting(c, k)?.map(|x| x == "true").unwrap_or(v))
    };
    Ok(Settings {
        prompt_folder: s("promptFolder", d.prompt_folder)?,
        theme: s("theme", d.theme)?,
        record_shortcut: s("recordShortcut", d.record_shortcut)?,
        engine: s("engine", d.engine)?,
        model: s("model", d.model)?,
        // Older settings stored the name ("Norwegian"); Whisper wants the code
        language: crate::whisper::lang_code(&s("language", d.language)?).into(),
        api_fallback: b("apiFallback", d.api_fallback)?,
        auto_update: b("autoUpdate", d.auto_update)?,
        start_with_windows: b("startWithWindows", d.start_with_windows)?,
    })
}

pub fn save(c: &Connection, s: &Settings) -> Res<Settings> {
    db::set_setting(c, "promptFolder", &s.prompt_folder)?;
    db::set_setting(c, "theme", &s.theme)?;
    db::set_setting(c, "recordShortcut", &s.record_shortcut)?;
    db::set_setting(c, "engine", &s.engine)?;
    db::set_setting(c, "model", &s.model)?;
    db::set_setting(c, "language", &s.language)?;
    db::set_setting(
        c,
        "apiFallback",
        if s.api_fallback { "true" } else { "false" },
    )?;
    db::set_setting(
        c,
        "autoUpdate",
        if s.auto_update { "true" } else { "false" },
    )?;
    db::set_setting(
        c,
        "startWithWindows",
        if s.start_with_windows {
            "true"
        } else {
            "false"
        },
    )?;
    load(c)
}
