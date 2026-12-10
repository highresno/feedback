//! Transcription: whisper.cpp's official Windows build (`whisper-cli.exe`) on this PC, downloaded on
//! first use together with the model, or the OpenAI API. Both return sentences with start timecodes.
use crate::{paths, platform};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    /// Milliseconds from the start of the recording
    pub start_ms: i64,
    pub text: String,
}

const UA: &str = "Feedback-app";

/// HTTP with timeouts, so a stalled connection fails instead of hanging.
fn http() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(15))
        .timeout_read(std::time::Duration::from_secs(60))
        .build()
}
/// The newest releases, pre-releases included: whisper.cpp publishes the Windows binaries on its
/// build releases (`bNNNN`), while the tagged `v1.x` releases only carry the source code.
const RELEASES: &str = "https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=30";
const ASSET: &str = "whisper-bin-x64.zip";

/// Settings store a language name or code; Whisper wants a code.
pub fn lang_code(l: &str) -> &'static str {
    match l.trim().to_lowercase().as_str() {
        "norwegian" | "no" | "nb" | "norsk" => "no",
        "english" | "en" => "en",
        _ => "auto",
    }
}

pub fn model_path(model: &str) -> PathBuf {
    paths::whisper_models_dir().join(format!("ggml-{model}.bin"))
}

fn exe_name() -> &'static str {
    if cfg!(windows) {
        "whisper-cli.exe"
    } else {
        "whisper-cli"
    }
}

/// whisper-cli inside the downloaded release (its folder layout has changed between releases).
// The plain (CPU) build lives in `Whisper\bin\cpu`, the NVIDIA (CUDA) build in `Whisper\bin\cuda`.
// The CUDA build is tried first; if it fails once, `bin\cuda\.failed` makes every app skip it.
fn cpu_dir() -> PathBuf {
    paths::whisper_dir().join("bin").join("cpu")
}
fn cuda_dir() -> PathBuf {
    paths::whisper_dir().join("bin").join("cuda")
}
fn cuda_failed() -> bool {
    cuda_dir().join(".failed").exists()
}

static CLI: Mutex<Option<PathBuf>> = Mutex::new(None);

/// The CPU whisper-cli: always there once Whisper is set up.
pub fn cli_path() -> Option<PathBuf> {
    if let Some(p) = CLI.lock().unwrap().clone() {
        if p.exists() {
            return Some(p);
        }
    }
    let p = find(&cpu_dir(), exe_name(), 4);
    *CLI.lock().unwrap() = p.clone();
    p
}

/// The NVIDIA whisper-cli, unless it is missing or failed before.
fn cuda_cli() -> Option<PathBuf> {
    if cuda_failed() {
        return None;
    }
    find(&cuda_dir(), exe_name(), 4)
}

fn forget_cli() {
    *CLI.lock().unwrap() = None;
}

fn find(dir: &Path, name: &str, depth: u32) -> Option<PathBuf> {
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let p = e.path();
        if p.is_dir() && depth > 0 {
            if let Some(f) = find(&p, name, depth - 1) {
                return Some(f);
            }
        } else if p.file_name().map(|n| n == name).unwrap_or(false) {
            return Some(p);
        }
    }
    None
}

/// An NVIDIA card whose driver can run the CUDA 12 build (driver 528 or newer).
fn has_nvidia() -> bool {
    if !cfg!(windows) {
        return false;
    }
    platform::command("nvidia-smi")
        .args(["--query-gpu=driver_version", "--format=csv,noheader"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .next()?
                .split('.')
                .next()?
                .trim()
                .parse::<u32>()
                .ok()
        })
        .is_some_and(|major| major >= 528)
}

pub fn ready(model: &str) -> bool {
    cli_path().is_some() && model_path(model).exists()
}

// ---------- download ----------

#[derive(Serialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DownloadState {
    pub running: bool,
    /// The model being downloaded
    pub model: String,
    pub pct: f32,
    pub detail: String,
    pub error: Option<String>,
}

pub static DOWNLOAD: Mutex<DownloadState> = Mutex::new(DownloadState {
    running: false,
    model: String::new(),
    pct: 0.0,
    detail: String::new(),
    error: None,
});

fn set_dl(pct: f32, detail: &str) {
    let mut d = DOWNLOAD.lock().unwrap();
    d.pct = pct;
    d.detail = detail.into();
}

/// Starts downloading what is missing on a background thread (no-op if ready or already running).
pub fn ensure_in_background(model: &str) {
    if ready(model) {
        return;
    }
    {
        let mut d = DOWNLOAD.lock().unwrap();
        if d.running {
            return;
        }
        *d = DownloadState {
            running: true,
            model: model.to_string(),
            ..Default::default()
        };
    }
    let model = model.to_string();
    std::thread::spawn(move || {
        let r = ensure(&model);
        let mut d = DOWNLOAD.lock().unwrap();
        d.running = false;
        d.error = r.err();
    });
}

fn ensure(model: &str) -> Result<(), String> {
    let dir = paths::whisper_dir();
    std::fs::create_dir_all(paths::whisper_models_dir()).map_err(|e| e.to_string())?;
    // Another app may be downloading into the shared folder right now
    let _lock = SharedLock::take(&dir, model)?;
    let mut releases: Option<serde_json::Value> = None;
    let mut rels = || -> Result<serde_json::Value, String> {
        if releases.is_none() {
            set_dl(0.0, "Finding Whisper");
            releases = Some(
                http()
                    .get(RELEASES)
                    .set("User-Agent", UA)
                    .call()
                    .map_err(|e| format!("Could not reach GitHub to download Whisper: {e}"))?
                    .into_json()
                    .map_err(|e| e.to_string())?,
            );
        }
        Ok(releases.clone().unwrap())
    };
    if cli_path().is_none() {
        if !cfg!(windows) {
            return Err("Whisper on this PC is only set up automatically on Windows.".into());
        }
        let r = rels()?;
        let url = find_asset(&r, is_cpu_asset)
            .ok_or("The Whisper download was not found on GitHub.")?
            .to_string();
        install(&url, &cpu_dir(), 0.0, 0.05, "Downloading Whisper")?;
        forget_cli();
        if cli_path().is_none() {
            return Err("The Whisper download did not contain whisper-cli.exe.".into());
        }
    }
    // The NVIDIA build is a bonus: if it can't be fetched, the CPU build is used
    let model_from = if find(&cuda_dir(), exe_name(), 4).is_none() && !cuda_failed() && has_nvidia()
    {
        if let Some(url) = rels()
            .ok()
            .and_then(|r| find_asset(&r, is_cuda_asset).map(String::from))
        {
            if let Err(e) = install(
                &url,
                &cuda_dir(),
                0.05,
                0.4,
                "Downloading Whisper for NVIDIA",
            ) {
                eprintln!("{e}");
            }
        }
        0.4
    } else {
        0.05
    };
    let mp = model_path(model);
    if !mp.exists() {
        let url =
            format!("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-{model}.bin");
        let part = mp.with_extension(format!("part{}", std::process::id()));
        download(
            &url,
            &part,
            model_from,
            1.0,
            &format!("Downloading the {model} model"),
        )?;
        std::fs::rename(&part, &mp).map_err(|e| e.to_string())?;
    }
    set_dl(1.0, "Ready");
    Ok(())
}

/// A lock file in the shared Whisper folder, so two apps never download the same thing at once.
/// The second app waits; a lock older than 30 minutes is treated as left behind by a crash.
struct SharedLock(PathBuf);

impl SharedLock {
    fn take(dir: &Path, model: &str) -> Result<Self, String> {
        let path = dir.join(".downloading");
        let start = std::time::Instant::now();
        loop {
            match std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
            {
                Ok(_) => return Ok(SharedLock(path)),
                Err(_) => {
                    let stale = std::fs::metadata(&path)
                        .and_then(|m| m.modified())
                        .ok()
                        .and_then(|t| t.elapsed().ok())
                        .is_some_and(|a| a > std::time::Duration::from_secs(1800));
                    if stale {
                        let _ = std::fs::remove_file(&path);
                        continue;
                    }
                    if start.elapsed() > std::time::Duration::from_secs(3600) {
                        return Err("Another app has been setting up Whisper for an hour.".into());
                    }
                    set_dl(
                        0.0,
                        &format!("Waiting for another app to download Whisper ({model})"),
                    );
                    std::thread::sleep(std::time::Duration::from_secs(1));
                }
            }
        }
    }
}

impl Drop for SharedLock {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Moves Whisper from Feedback's own folder (before it was shared) into `%LOCALAPPDATA%\Whisper`,
/// so nothing is downloaded twice.
pub fn move_old_folder() {
    let old = paths::old_whisper_dir();
    if !old.exists() || old == paths::whisper_dir() {
        return;
    }
    let models = paths::whisper_models_dir();
    let _ = std::fs::create_dir_all(&models);
    let bin = paths::whisper_dir().join("bin");
    if old.join("bin").exists() && !bin.exists() {
        let _ = std::fs::create_dir_all(&bin);
        let _ = std::fs::rename(old.join("bin"), cpu_dir());
    }
    if let Ok(dir) = std::fs::read_dir(&old) {
        for e in dir.flatten() {
            let name = e.file_name();
            let n = name.to_string_lossy();
            if n.starts_with("ggml-") && n.ends_with(".bin") && !models.join(&name).exists() {
                let _ = std::fs::rename(e.path(), models.join(&name));
            }
        }
    }
    let _ = std::fs::remove_dir_all(&old);
    forget_cli();
}

/// Before the NVIDIA build, the CPU build sat directly in `Whisper\bin`: move it to `bin\cpu`.
pub fn move_flat_bin() {
    let bin = paths::whisper_dir().join("bin");
    if !bin.exists() || cpu_dir().exists() || cuda_dir().exists() {
        return;
    }
    let tmp = paths::whisper_dir().join("bin-flat");
    if std::fs::rename(&bin, &tmp).is_ok() {
        let _ = std::fs::create_dir_all(&bin);
        let _ = std::fs::rename(&tmp, cpu_dir());
    }
    forget_cli();
}

/// The plain Windows x64 build.
fn is_cpu_asset(name: &str) -> bool {
    name == ASSET
}

/// The NVIDIA build for CUDA 12 on x64 (named `whisper-bin-win-cuda-12.x-x64.zip` now,
/// `whisper-cublas-12.x-bin-x64.zip` in older releases).
fn is_cuda_asset(name: &str) -> bool {
    let n = name.to_lowercase();
    (n.contains("cuda-12") || n.contains("cublas-12")) && n.ends_with("x64.zip")
}

/// The download link of the newest release that has a matching asset.
fn find_asset(releases: &serde_json::Value, wanted: fn(&str) -> bool) -> Option<&str> {
    releases.as_array()?.iter().find_map(|r| {
        r["assets"]
            .as_array()?
            .iter()
            .find(|x| x["name"].as_str().is_some_and(wanted))?["browser_download_url"]
            .as_str()
    })
}

/// Downloads a zip and unpacks it into `dest` (replaced as a whole when done).
fn install(url: &str, dest: &Path, from: f32, to: f32, label: &str) -> Result<(), String> {
    let dir = paths::whisper_dir();
    let id = std::process::id();
    let zip = dir.join(format!("download-{id}.zip"));
    download(url, &zip, from, to, label)?;
    let tmp = dir.join(format!("unpack-{id}"));
    let _ = std::fs::remove_dir_all(&tmp);
    let f = std::fs::File::open(&zip).map_err(|e| e.to_string())?;
    let unpacked = zip::ZipArchive::new(f)
        .and_then(|mut z| z.extract(&tmp))
        .map_err(|e| format!("Could not unpack Whisper: {e}"));
    let _ = std::fs::remove_file(&zip);
    unpacked?;
    if let Some(p) = dest.parent() {
        std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
    }
    let _ = std::fs::remove_dir_all(dest);
    std::fs::rename(&tmp, dest).map_err(|e| format!("Could not set up Whisper: {e}"))
}

fn download(url: &str, dest: &Path, from: f32, to: f32, label: &str) -> Result<(), String> {
    let r = http()
        .get(url)
        .set("User-Agent", UA)
        .call()
        .map_err(|e| format!("{label} failed: {e}"))?;
    let total: f32 = r
        .header("Content-Length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0.0);
    let mut rd = r.into_reader();
    let mut f = std::fs::File::create(dest).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 1 << 16];
    let mut got = 0f32;
    loop {
        let n = rd
            .read(&mut buf)
            .map_err(|e| format!("{label} failed: {e}"))?;
        if n == 0 {
            break;
        }
        f.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        got += n as f32;
        let p = if total > 0.0 { got / total } else { 0.0 };
        set_dl(from + (to - from) * p, label);
    }
    Ok(())
}

// ---------- transcribe ----------

/// Runs whisper-cli on a 16 kHz WAV. `cancel` stops it; `on_progress` gets 0..1.
pub fn transcribe(
    wav: &Path,
    model: &str,
    lang: &str,
    cancel: &AtomicBool,
    on_progress: impl Fn(f32),
) -> Result<Vec<Segment>, String> {
    let cli = cli_path().ok_or("Whisper is not installed yet.")?;
    let mp = model_path(model);
    if !mp.exists() {
        return Err(format!("The Whisper {model} model is not downloaded yet."));
    }
    // NVIDIA first; if that build fails (driver, missing DLLs), mark it and use the CPU from now on
    if let Some(gpu) = cuda_cli() {
        match run_cli(&gpu, wav, &mp, lang, cancel, &on_progress) {
            Ok(s) => return Ok(s),
            Err(e) if e == "cancelled" => return Err(e),
            Err(e) => {
                let _ = std::fs::write(cuda_dir().join(".failed"), &e);
            }
        }
    }
    run_cli(&cli, wav, &mp, lang, cancel, &on_progress)
}

fn run_cli(
    cli: &Path,
    wav: &Path,
    mp: &Path,
    lang: &str,
    cancel: &AtomicBool,
    on_progress: &dyn Fn(f32),
) -> Result<Vec<Segment>, String> {
    let out_base = wav.with_extension("");
    // whisper-cli opens files with narrow-char paths on Windows: run it from %LOCALAPPDATA% with
    // relative paths, so letters like æøå in the Windows user name do not break it.
    let root = if std::env::var("FEEDBACK_ROOT").is_ok() {
        paths::root()
    } else {
        paths::local()
    };
    let rel = |p: &Path| {
        p.strip_prefix(&root)
            .map(|r| r.to_path_buf())
            .unwrap_or_else(|_| p.to_path_buf())
    };
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().min(8))
        .unwrap_or(4);
    let mut child = platform::command(cli)
        .arg("-m")
        .arg(rel(mp))
        .arg("-f")
        .arg(rel(wav))
        .args([
            "-l",
            lang_code(lang),
            "-oj",
            "-pp",
            "-t",
            &threads.to_string(),
        ])
        .arg("-of")
        .arg(rel(&out_base))
        .current_dir(&root)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("Whisper could not start: {e}"))?;
    let stderr = child.stderr.take().unwrap();
    let log = std::sync::Arc::new(Mutex::new(String::new()));
    let log2 = log.clone();
    let progress = std::sync::Arc::new(Mutex::new(0f32));
    let progress2 = progress.clone();
    let reader = std::thread::spawn(move || {
        for line in std::io::BufReader::new(stderr)
            .lines()
            .map_while(Result::ok)
        {
            if let Some(p) = line.split("progress =").nth(1) {
                if let Ok(v) = p.trim().trim_end_matches('%').trim().parse::<f32>() {
                    *progress2.lock().unwrap() = v / 100.0;
                }
            } else {
                let mut l = log2.lock().unwrap();
                l.push_str(&line);
                l.push('\n');
            }
        }
    });
    let status = loop {
        if cancel.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("cancelled".into());
        }
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? {
            break s;
        }
        on_progress(*progress.lock().unwrap());
        std::thread::sleep(std::time::Duration::from_millis(150));
    };
    let _ = reader.join();
    let json_path = out_base.with_extension("json");
    if !status.success() {
        let l = log.lock().unwrap();
        let tail: String = l
            .lines()
            .rev()
            .take(6)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n");
        return Err(format!("Whisper stopped with an error.\n{tail}"));
    }
    let text =
        std::fs::read_to_string(&json_path).map_err(|e| format!("Whisper gave no result: {e}"))?;
    let _ = std::fs::remove_file(&json_path);
    on_progress(1.0);
    parse_cli_json(&text)
}

/// whisper-cli `-oj` output: `transcription[].offsets.from` (ms) and `.text`.
pub fn parse_cli_json(s: &str) -> Result<Vec<Segment>, String> {
    let v: serde_json::Value =
        serde_json::from_str(s).map_err(|e| format!("Whisper's result could not be read: {e}"))?;
    let list = v["transcription"].as_array().cloned().unwrap_or_default();
    Ok(list
        .iter()
        .filter_map(|x| {
            let text = x["text"].as_str()?.trim().to_string();
            let start = x["offsets"]["from"].as_i64().unwrap_or(0);
            clean(text).map(|text| Segment {
                start_ms: start,
                text,
            })
        })
        .collect::<Vec<_>>())
    .map(drop_repeats)
}

/// Whisper can get stuck repeating one sentence over silence or noise. The same sentence twice
/// or more in a row is kept once.
pub fn drop_repeats(segs: Vec<Segment>) -> Vec<Segment> {
    let norm = |t: &str| {
        t.to_lowercase()
            .chars()
            .filter(|c| c.is_alphanumeric() || c.is_whitespace())
            .collect::<String>()
    };
    let mut out: Vec<Segment> = Vec::new();
    for s in segs {
        if out.last().is_some_and(|l| norm(&l.text) == norm(&s.text)) {
            continue;
        }
        out.push(s);
    }
    out
}

/// Drops Whisper's markers for silence and noise.
fn clean(t: String) -> Option<String> {
    let t = t.trim();
    if t.is_empty()
        || (t.starts_with('[') && t.ends_with(']'))
        || (t.starts_with('(') && t.ends_with(')'))
    {
        None
    } else {
        Some(t.to_string())
    }
}

/// OpenAI's transcription API (`whisper-1`, segment timecodes). Max 25 MB, about 13 minutes of audio.
pub fn transcribe_api(wav: &Path, lang: &str) -> Result<Vec<Segment>, String> {
    let key = platform::api_key().ok_or("No OpenAI API key is saved. Add it in Settings.")?;
    let audio = std::fs::read(wav).map_err(|e| e.to_string())?;
    if audio.len() > 25 * 1024 * 1024 {
        return Err("The recording is too long for the OpenAI API (25 MB).".into());
    }
    let boundary = format!("----feedback{}", crate::db::new_id().replace('-', ""));
    let mut body: Vec<u8> = Vec::new();
    let mut field = |name: &str, value: &str| {
        body.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
    };
    field("model", "whisper-1");
    field("response_format", "verbose_json");
    field("timestamp_granularities[]", "segment");
    let code = lang_code(lang);
    if code != "auto" {
        field("language", code);
    }
    body.extend(
        format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n")
            .as_bytes(),
    );
    body.extend(&audio);
    body.extend(format!("\r\n--{boundary}--\r\n").as_bytes());
    let r = http()
        .post("https://api.openai.com/v1/audio/transcriptions")
        .set("Authorization", &format!("Bearer {key}"))
        .set(
            "Content-Type",
            &format!("multipart/form-data; boundary={boundary}"),
        )
        .send_bytes(&body);
    let v: serde_json::Value = match r {
        Ok(r) => r.into_json().map_err(|e| e.to_string())?,
        Err(ureq::Error::Status(code, r)) => {
            let msg = r.into_string().unwrap_or_default();
            return Err(format!("The OpenAI API said no ({code}): {msg}"));
        }
        Err(e) => return Err(format!("Could not reach the OpenAI API: {e}")),
    };
    parse_api_json(&v)
}

pub fn parse_api_json(v: &serde_json::Value) -> Result<Vec<Segment>, String> {
    let segs = v["segments"]
        .as_array()
        .ok_or("The OpenAI API gave no segments.")?;
    Ok(segs
        .iter()
        .filter_map(|s| {
            let text = s["text"].as_str()?.to_string();
            let start = (s["start"].as_f64().unwrap_or(0.0) * 1000.0) as i64;
            clean(text).map(|text| Segment {
                start_ms: start,
                text,
            })
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_cli_json() {
        let j = r#"{"transcription":[
          {"timestamps":{"from":"00:00:00,000","to":"00:00:04,200"},"offsets":{"from":0,"to":4200},"text":" Ok, nå tester jeg."},
          {"offsets":{"from":4200,"to":6000},"text":" [BLANK_AUDIO]"},
          {"offsets":{"from":6000,"to":9000},"text":" Knappen blir grå."}]}"#;
        let s = parse_cli_json(j).unwrap();
        assert_eq!(s.len(), 2);
        assert_eq!(
            s[1],
            Segment {
                start_ms: 6000,
                text: "Knappen blir grå.".into()
            }
        );
    }

    #[test]
    fn reads_api_json() {
        let v = serde_json::json!({"segments":[{"start":1.5,"text":" Hei."}]});
        assert_eq!(parse_api_json(&v).unwrap()[0].start_ms, 1500);
    }

    #[test]
    fn language_codes() {
        assert_eq!(lang_code("Norwegian"), "no");
        assert_eq!(lang_code("en"), "en");
        assert_eq!(lang_code("Detect automatically"), "auto");
    }

    #[test]
    fn finds_the_windows_build_in_a_build_release() {
        let rels = serde_json::json!([
            {"tag_name": "v1.9.5", "assets": [{"name": "whisper-v1.9.5.tar.gz", "browser_download_url": "a"}]},
            {"tag_name": "b5454", "assets": [
                {"name": "whisper-blas-bin-x64.zip", "browser_download_url": "b"},
                {"name": "whisper-bin-x64.zip", "browser_download_url": "c"}
            ]}
        ]);
        assert_eq!(super::find_asset(&rels, super::is_cpu_asset), Some("c"));
        assert!(super::is_cuda_asset("whisper-bin-win-cuda-12.4.0-x64.zip"));
        assert!(super::is_cuda_asset("whisper-cublas-12.2.0-bin-x64.zip"));
        assert!(!super::is_cuda_asset("whisper-bin-win-cuda-13.4-arm64.zip"));
        assert!(!super::is_cuda_asset("whisper-bin-x64.zip"));
    }
}

#[cfg(test)]
mod repeat_tests {
    use super::*;

    #[test]
    fn a_sentence_repeated_in_a_row_is_kept_once() {
        let seg = |ms, t: &str| Segment {
            start_ms: ms,
            text: t.into(),
        };
        let out = drop_repeats(vec![
            seg(0, "Og det er en som skal gjøre det."),
            seg(2000, "og det er en som skal gjøre det"),
            seg(4000, "Hei."),
            seg(6000, "Og det er en som skal gjøre det."),
        ]);
        assert_eq!(out.len(), 3);
        assert_eq!(out[1].start_ms, 4000);
    }
}
