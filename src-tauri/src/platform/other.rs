//! Stand-ins so the app compiles outside Windows. Nothing here is used on Magnus's PC.
use std::process::Command;

pub fn copy_files(_paths: &[String]) -> Result<(), String> {
    Err("Copying files to the clipboard only works on Windows for now.".into())
}

pub fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    Command::new(program)
}

/// Read from `FEEDBACK_OPENAI_KEY` for development; Windows uses Credential Manager.
pub fn api_key() -> Option<String> {
    std::env::var("FEEDBACK_OPENAI_KEY")
        .ok()
        .filter(|k| !k.is_empty())
}

pub fn set_api_key(_key: &str) -> Result<(), String> {
    Err("Saving the API key only works on Windows for now.".into())
}

pub fn clipboard_seq() -> u32 {
    0
}

pub fn clipboard_image_png() -> Option<Vec<u8>> {
    None
}

pub fn set_autostart(_exe: &std::path::Path, _on: bool) -> Result<(), String> {
    Ok(())
}
