//! Windows-only pieces: clipboard file list (CF_HDROP), hidden child processes, Credential Manager.
use clipboard_win::{formats, Clipboard, Setter};
use std::os::windows::process::CommandExt;
use std::process::Command;

/// Puts files on the clipboard like Ctrl+C in Explorer.
pub fn copy_files(paths: &[String]) -> Result<(), String> {
    let _clip =
        Clipboard::new_attempts(10).map_err(|e| format!("Could not open the clipboard: {e}"))?;
    formats::FileList
        .write_clipboard(paths)
        .map_err(|e| format!("Could not use the clipboard: {e}"))
}

/// A child process that does not flash a console window.
pub fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut c = Command::new(program);
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    c
}

fn key_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new("Feedback", "openai-api-key").map_err(|e| e.to_string())
}

/// The OpenAI API key from Windows Credential Manager.
pub fn api_key() -> Option<String> {
    key_entry()
        .ok()?
        .get_password()
        .ok()
        .filter(|k| !k.is_empty())
}

/// Stores the key in Windows Credential Manager. An empty key removes it.
pub fn set_api_key(key: &str) -> Result<(), String> {
    let e = key_entry()?;
    if key.is_empty() {
        let _ = e.delete_credential();
        return Ok(());
    }
    e.set_password(key).map_err(|e| e.to_string())
}
