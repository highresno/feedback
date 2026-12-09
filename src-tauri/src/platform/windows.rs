//! Windows clipboard file list (CF_HDROP), like Ctrl+C in Explorer.
use clipboard_win::{formats, Clipboard, Setter};
pub fn copy_files(paths: &[String]) -> Result<(), String> {
    let _clip =
        Clipboard::new_attempts(10).map_err(|e| format!("Could not open the clipboard: {e}"))?;
    formats::FileList
        .write_clipboard(paths)
        .map_err(|e| format!("Could not use the clipboard: {e}"))
}
