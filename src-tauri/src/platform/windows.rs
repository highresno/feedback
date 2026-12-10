//! Windows-only pieces: clipboard file list (CF_HDROP) and images, hidden child processes,
//! Credential Manager, start with Windows.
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

/// One OpenAI key shared by all of Magnus's apps (Credential Manager service "Whisper").
fn key_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new("Whisper", "openai-api-key").map_err(|e| e.to_string())
}

/// The OpenAI API key from Windows Credential Manager. A key saved by an older Feedback (its own
/// entry) is moved to the shared one.
pub fn api_key() -> Option<String> {
    let shared = key_entry().ok()?;
    if let Some(k) = shared.get_password().ok().filter(|k| !k.is_empty()) {
        return Some(k);
    }
    let old = keyring::Entry::new("Feedback", "openai-api-key").ok()?;
    let k = old.get_password().ok().filter(|k| !k.is_empty())?;
    if shared.set_password(&k).is_ok() {
        let _ = old.delete_credential();
    }
    Some(k)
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

/// Changes every time anything is copied. Used to notice new screenshots while recording.
pub fn clipboard_seq() -> u32 {
    clipboard_win::raw::seq_num().map(|n| n.get()).unwrap_or(0)
}

/// The image on the clipboard as PNG bytes (Win+Shift+S puts both PNG and a bitmap there).
pub fn clipboard_image_png() -> Option<Vec<u8>> {
    use clipboard_win::{formats::RawData, raw, Getter};
    let _clip = Clipboard::new_attempts(10).ok()?;
    if let Some(png) = raw::register_format("PNG") {
        if raw::is_format_avail(png.get()) {
            let mut out = Vec::new();
            if RawData(png.get()).read_clipboard(&mut out).is_ok() && !out.is_empty() {
                return Some(out);
            }
        }
    }
    if !raw::is_format_avail(formats::CF_DIB) {
        return None;
    }
    let mut bmp = Vec::new();
    formats::Bitmap.read_clipboard(&mut bmp).ok()?;
    // Screenshot bitmaps often have an empty alpha channel: drop it so the image is not invisible
    let img = image::load_from_memory_with_format(&bmp, image::ImageFormat::Bmp).ok()?;
    let mut out = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(img.to_rgb8())
        .write_to(&mut out, image::ImageFormat::Png)
        .ok()?;
    Some(out.into_inner())
}

const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

/// Starts `exe --hidden` when Windows starts (the tray icon only), or stops doing so.
pub fn set_autostart(exe: &std::path::Path, on: bool) -> Result<(), String> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(RUN_KEY)
        .map_err(|e| e.to_string())?;
    if on {
        key.set_value("Feedback", &format!("\"{}\" --hidden", exe.display()))
            .map_err(|e| e.to_string())
    } else {
        let _ = key.delete_value("Feedback");
        Ok(())
    }
}
