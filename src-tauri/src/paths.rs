//! Where Feedback keeps things on disk. One place, so every module agrees.
use std::path::PathBuf;

/// `%LOCALAPPDATA%\Feedback`, or `FEEDBACK_ROOT` when set (tests, dev).
pub fn root() -> PathBuf {
    if let Ok(r) = std::env::var("FEEDBACK_ROOT") {
        return PathBuf::from(r);
    }
    local().join("Feedback")
}

pub fn data_dir() -> PathBuf {
    root().join("data")
}
pub fn media_dir() -> PathBuf {
    data_dir().join("media")
}
/// Voice session recordings, kept 30 days with their prompt (not in the zip).
pub fn audio_dir() -> PathBuf {
    data_dir().join("audio")
}
/// Whisper shared by all of Magnus's apps: `%LOCALAPPDATA%\Whisper\bin` (whisper-cli.exe) and
/// `...\models` (ggml-*.bin). Each app only downloads what is missing. Under `FEEDBACK_ROOT` in tests.
pub fn whisper_dir() -> PathBuf {
    if std::env::var("FEEDBACK_ROOT").is_ok() {
        return root().join("whisper");
    }
    local().join("Whisper")
}
pub fn whisper_models_dir() -> PathBuf {
    whisper_dir().join("models")
}
/// Feedback's own Whisper folder before it was shared (moved on start).
pub fn old_whisper_dir() -> PathBuf {
    root().join("whisper")
}
/// `%LOCALAPPDATA%`: the common parent of Feedback's data and the shared Whisper folder.
pub fn local() -> PathBuf {
    dirs::data_local_dir().unwrap_or_else(std::env::temp_dir)
}
pub fn db_path() -> PathBuf {
    data_dir().join("feedback.db")
}
/// Git checkout the app is built from (made by setup.ps1).
pub fn src_dir() -> PathBuf {
    root().join("src")
}
pub fn app_dir() -> PathBuf {
    root().join("app")
}
pub fn state_dir() -> PathBuf {
    root().join("state")
}
pub fn default_prompt_folder() -> PathBuf {
    dirs::document_dir()
        .unwrap_or_else(|| root())
        .join("Feedback")
        .join("Prompts")
}

pub fn ensure() -> std::io::Result<()> {
    for d in [data_dir(), media_dir(), audio_dir(), state_dir()] {
        std::fs::create_dir_all(d)?;
    }
    Ok(())
}
