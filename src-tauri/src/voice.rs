//! The voice session: record, live transcript, captures with timecodes, final transcript, review.
//! One session at a time. The UI polls `status()` a few times a second.
use crate::audio::{self, Recorder, Tap};
use crate::db::Attachment;
use crate::whisper::{self, Segment};
use crate::{paths, platform};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// New audio is sent to Whisper for the live transcript in pieces of this length.
const LIVE_CHUNK_MS: i64 = 8_000;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Capture {
    pub attachment_id: String,
    pub ms: i64,
    pub kind: String,
    pub file_name: String,
    pub path: String,
    /// Drawn on in Review
    #[serde(default)]
    pub marked: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub pct: f32,
    pub detail: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub active: bool,
    pub project_id: String,
    pub started_at: i64,
    /// "app" (the overlay in the window) or "pill" (started with the shortcut from another app)
    pub origin: String,
    /// "recording", "transcribing" or "review"
    pub phase: String,
    pub paused: bool,
    pub elapsed_ms: i64,
    pub level: f32,
    /// The microphone has given no signal for a while (muted or off)
    pub no_sound: bool,
    pub live: Vec<Segment>,
    pub captures: Vec<Capture>,
    /// Whisper download while recording (first use)
    pub download: whisper::DownloadState,
    pub whisper_ready: bool,
    pub progress: Progress,
    /// The final transcript (review)
    pub segments: Vec<Segment>,
    /// "whisper", "api" or "live"
    pub source: String,
    /// Why the live transcript was used, or the microphone error
    pub notice: Option<String>,
}

struct Shared {
    phase: String,
    live: Vec<Segment>,
    progress: Progress,
    segments: Vec<Segment>,
    source: String,
    notice: Option<String>,
}

struct Session {
    project_id: String,
    started_at: i64,
    origin: String,
    engine: String,
    model: String,
    language: String,
    api_fallback: bool,
    recorder: Option<Recorder>,
    duration_ms: i64,
    wav: PathBuf,
    captures: Vec<Capture>,
    shared: Arc<Mutex<Shared>>,
    /// Recording stopped: the live thread transcribes the last piece, then ends
    live_stop: Arc<AtomicBool>,
    /// Stops all Whisper work at once (discard, "Use the live transcript")
    cancel: Arc<AtomicBool>,
}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);

pub struct Options {
    pub origin: String,
    pub engine: String,
    pub model: String,
    pub language: String,
    pub api_fallback: bool,
}

pub fn start(project_id: &str, o: Options) -> Result<Status, String> {
    let mut g = SESSION.lock().unwrap();
    if g.is_some() {
        return Err("A voice session is already running.".into());
    }
    let recorder = Recorder::start()?;
    let id = crate::db::new_id();
    let shared = Arc::new(Mutex::new(Shared {
        phase: "recording".into(),
        live: vec![],
        progress: Progress::default(),
        segments: vec![],
        source: String::new(),
        notice: None,
    }));
    let live_stop = Arc::new(AtomicBool::new(false));
    let cancel = Arc::new(AtomicBool::new(false));
    // The live transcript always uses local Whisper, also with the API engine.
    whisper::ensure_in_background(&o.model);
    spawn_live(
        recorder.tap(),
        shared.clone(),
        live_stop.clone(),
        cancel.clone(),
        o.model.clone(),
        o.language.clone(),
        id.clone(),
    );
    *g = Some(Session {
        project_id: project_id.into(),
        started_at: crate::db::now_ms(),
        origin: o.origin,
        engine: o.engine,
        model: o.model,
        language: o.language,
        api_fallback: o.api_fallback,
        recorder: Some(recorder),
        duration_ms: 0,
        wav: paths::audio_dir().join(format!("session-{id}.wav")),
        captures: vec![],
        shared,
        live_stop,
        cancel,
    });
    drop(g);
    status()
}

/// Every LIVE_CHUNK_MS of new audio goes through Whisper on a background thread. If the PC is slow the
/// text lags; the final transcript is always made from the whole recording.
fn spawn_live(
    tap: Tap,
    shared: Arc<Mutex<Shared>>,
    stop: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
    model: String,
    lang: String,
    id: String,
) {
    std::thread::spawn(move || {
        let wav = paths::audio_dir().join(format!("live-{id}.wav"));
        let mut cut = 0i64;
        while !cancel.load(Ordering::SeqCst) {
            let last = stop.load(Ordering::SeqCst);
            if !last {
                std::thread::sleep(std::time::Duration::from_millis(400));
            }
            let now = tap.elapsed_ms();
            let wanted = if last { 500 } else { LIVE_CHUNK_MS };
            if now - cut < wanted || !whisper::ready(&model) {
                if last {
                    break;
                }
                continue;
            }
            let samples = tap.slice(cut, now);
            if audio::is_silent(&samples) {
                cut = now;
                if last {
                    break;
                }
                continue;
            }
            if audio::write_wav(&wav, &samples).is_err() {
                continue;
            }
            if let Ok(segs) = whisper::transcribe(&wav, &model, &lang, &cancel, |_| {}) {
                let mut s = shared.lock().unwrap();
                s.live.extend(segs.into_iter().map(|x| Segment {
                    start_ms: x.start_ms + cut,
                    text: x.text,
                }));
            }
            cut = now;
            if last {
                break;
            }
        }
        let _ = std::fs::remove_file(&wav);
    });
}

pub fn status() -> Result<Status, String> {
    let g = SESSION.lock().unwrap();
    let Some(s) = g.as_ref() else {
        return Ok(Status {
            active: false,
            project_id: String::new(),
            started_at: 0,
            origin: String::new(),
            phase: String::new(),
            paused: false,
            elapsed_ms: 0,
            level: 0.0,
            no_sound: false,
            live: vec![],
            captures: vec![],
            download: Default::default(),
            whisper_ready: false,
            progress: Default::default(),
            segments: vec![],
            source: String::new(),
            notice: None,
        });
    };
    let sh = s.shared.lock().unwrap();
    let (elapsed, level, paused, mic_error, no_sound) = match &s.recorder {
        Some(r) => (
            r.elapsed_ms(),
            r.level(),
            r.paused(),
            r.error(),
            r.no_sound(),
        ),
        None => (s.duration_ms, 0.0, false, None, false),
    };
    Ok(Status {
        active: true,
        project_id: s.project_id.clone(),
        started_at: s.started_at,
        origin: s.origin.clone(),
        phase: sh.phase.clone(),
        paused,
        elapsed_ms: elapsed,
        level,
        no_sound,
        live: sh.live.clone(),
        captures: s.captures.clone(),
        download: whisper::DOWNLOAD.lock().unwrap().clone(),
        whisper_ready: whisper::ready(&s.model),
        progress: sh.progress.clone(),
        segments: sh.segments.clone(),
        source: sh.source.clone(),
        notice: mic_error.or_else(|| sh.notice.clone()),
    })
}

fn with<T>(f: impl FnOnce(&mut Session) -> Result<T, String>) -> Result<T, String> {
    let mut g = SESSION.lock().unwrap();
    let s = g.as_mut().ok_or("No voice session is running.")?;
    f(s)
}

pub fn set_paused(p: bool) -> Result<(), String> {
    with(|s| {
        if let Some(r) = &s.recorder {
            r.set_paused(p);
        }
        Ok(())
    })
}

/// The session's start time and origin while it is recording (paused counts as recording).
pub fn recording() -> Option<(i64, String)> {
    let g = SESSION.lock().unwrap();
    let s = g.as_ref()?;
    s.recorder.as_ref()?;
    Some((s.started_at, s.origin.clone()))
}

/// The phase and origin of the running session, if any.
pub fn phase() -> Option<(String, String, usize)> {
    let g = SESSION.lock().unwrap();
    let s = g.as_ref()?;
    let p = s.shared.lock().unwrap().phase.clone();
    Some((p, s.origin.clone(), s.captures.len()))
}

/// The pill hands a session over to the window (Review), or the other way round.
pub fn set_origin(origin: &str) {
    if let Some(s) = SESSION.lock().unwrap().as_mut() {
        s.origin = origin.into();
    }
}

/// The project switcher in the recording pill.
pub fn set_project(project_id: &str) -> Result<(), String> {
    with(|s| {
        s.project_id = project_id.into();
        Ok(())
    })
}

/// Registers a saved attachment as a capture at the current timecode.
pub fn add_capture(a: Attachment) -> Result<Capture, String> {
    with(|s| {
        let r = s.recorder.as_ref().ok_or("The recording has stopped.")?;
        let c = Capture {
            attachment_id: a.id,
            ms: r.elapsed_ms(),
            kind: a.kind,
            file_name: a.file_name,
            path: a.path,
            marked: a.base_path.is_some(),
        };
        s.captures.push(c.clone());
        Ok(c)
    })
}

/// A capture was marked up: the prompt uses the new file.
pub fn update_capture(a: &Attachment) {
    if let Some(s) = SESSION.lock().unwrap().as_mut() {
        for c in s.captures.iter_mut().filter(|c| c.attachment_id == a.id) {
            c.path = a.path.clone();
            c.marked = a.base_path.is_some();
        }
    }
}

/// Removes a capture. Returns its attachment id so the caller can delete the file.
pub fn remove_capture(attachment_id: &str) -> Result<(), String> {
    with(|s| {
        s.captures.retain(|c| c.attachment_id != attachment_id);
        Ok(())
    })
}

/// Stops recording and makes the final transcript on a background thread.
pub fn stop() -> Result<(), String> {
    let (r, wav, shared, cancel, engine, model, lang, api_fallback) = with(|s| {
        if s.shared.lock().unwrap().phase != "recording" {
            return Err("The recording has already stopped.".into());
        }
        let r = s
            .recorder
            .take()
            .ok_or("The recording has already stopped.")?;
        s.duration_ms = r.elapsed_ms();
        s.live_stop.store(true, Ordering::SeqCst);
        s.shared.lock().unwrap().phase = "transcribing".into();
        Ok((
            r,
            s.wav.clone(),
            s.shared.clone(),
            s.cancel.clone(),
            s.engine.clone(),
            s.model.clone(),
            s.language.clone(),
            s.api_fallback,
        ))
    })?;
    std::thread::spawn(move || {
        let set = |pct: f32, detail: String| {
            shared.lock().unwrap().progress = Progress { pct, detail };
        };
        let samples = r.finish();
        if let Err(e) = audio::write_wav(&wav, &samples) {
            let mut sh = shared.lock().unwrap();
            if sh.phase == "transcribing" {
                sh.segments = sh.live.clone();
                sh.source = "live".into();
                sh.notice = Some(format!("Could not save the recording: {e}"));
                sh.phase = "review".into();
            }
            return;
        }
        if cancel.load(Ordering::SeqCst) {
            let _ = std::fs::remove_file(&wav); // discarded meanwhile
            return;
        }
        let t = Transcriber {
            engine: &engine,
            model: &model,
            lang: &lang,
            api_fallback,
            cancel: &cancel,
        };
        let (result, source, notice) = match t.run(&wav, &set) {
            Ok(r) => r,
            Err(_) => return, // cancelled
        };
        let mut sh = shared.lock().unwrap();
        if sh.phase != "transcribing" {
            return; // "Use the live transcript" was pressed meanwhile
        }
        sh.segments = if source == "live" {
            sh.live.clone()
        } else {
            result
        };
        sh.source = source.into();
        sh.notice = notice;
        sh.phase = "review".into();
    });
    Ok(())
}

/// The final transcript of a recording: local Whisper (downloaded if needed) or the OpenAI API,
/// with the API as fallback when allowed. Also used to transcribe a saved session again.
pub struct Transcriber<'a> {
    pub engine: &'a str,
    pub model: &'a str,
    pub lang: &'a str,
    pub api_fallback: bool,
    pub cancel: &'a AtomicBool,
}

impl Transcriber<'_> {
    /// Ok((segments, source, notice)); source "live" means it failed and `notice` says why.
    /// Err only when cancelled.
    pub fn run(
        &self,
        wav: &std::path::Path,
        set: &dyn Fn(f32, String),
    ) -> Result<(Vec<Segment>, &'static str, Option<String>), ()> {
        let (model, lang, cancel) = (self.model, self.lang, self.cancel);
        if audio::wav_is_silent(wav) {
            let msg = "No sound was recorded. Check that the microphone is on and not muted.";
            return Ok((Vec::new(), "live", Some(msg.into())));
        }
        let local = || -> Result<Vec<Segment>, String> {
            // A download of another model may be running: wait for it, then fetch ours.
            for _ in 0..3 {
                whisper::ensure_in_background(model);
                while whisper::DOWNLOAD.lock().unwrap().running {
                    if cancel.load(Ordering::SeqCst) {
                        return Err("cancelled".into());
                    }
                    let d = whisper::DOWNLOAD.lock().unwrap().clone();
                    set(d.pct * 0.3, d.detail);
                    std::thread::sleep(std::time::Duration::from_millis(200));
                }
                let d = whisper::DOWNLOAD.lock().unwrap().clone();
                if whisper::ready(model) {
                    break;
                }
                if d.model == model {
                    return Err(d
                        .error
                        .unwrap_or_else(|| "Whisper could not be set up.".into()));
                }
            }
            if !whisper::ready(model) {
                return Err("Whisper could not be set up.".into());
            }
            set(0.3, format!("Loading the {model} model"));
            whisper::transcribe(wav, model, lang, cancel, |p| {
                set(0.3 + p * 0.7, "Transcribing".into())
            })
        };
        let api = || {
            set(0.3, "Sending to the OpenAI API".into());
            whisper::transcribe_api(wav, lang)
        };
        Ok(if self.engine == "api" {
            match api() {
                Ok(s) => (s, "api", None),
                Err(e) => (vec![], "live", Some(e)),
            }
        } else {
            match local() {
                Ok(s) => (s, "whisper", None),
                Err(e) if e == "cancelled" => return Err(()),
                Err(e) if self.api_fallback && platform::api_key().is_some() => match api() {
                    Ok(s) => (
                        s,
                        "api",
                        Some(format!("Whisper failed, so the OpenAI API was used. {e}")),
                    ),
                    Err(e2) => (vec![], "live", Some(format!("{e}\n{e2}"))),
                },
                Err(e) => (vec![], "live", Some(e)),
            }
        })
    }
}

/// Skips the wait and reviews the live transcript.
pub fn use_live() -> Result<(), String> {
    with(|s| {
        let mut sh = s.shared.lock().unwrap();
        if sh.phase != "transcribing" {
            return Err("The transcript is not being made right now.".into());
        }
        s.cancel.store(true, Ordering::SeqCst);
        sh.segments = sh.live.clone();
        sh.source = "live".into();
        sh.phase = "review".into();
        Ok(())
    })
}

/// Ends the session. Returns the capture attachment ids (to delete) when discarding.
pub fn discard() -> Vec<String> {
    let Some(mut s) = SESSION.lock().unwrap().take() else {
        return vec![];
    };
    s.live_stop.store(true, Ordering::SeqCst);
    s.cancel.store(true, Ordering::SeqCst);
    if let Some(r) = s.recorder.take() {
        let _ = r.finish();
    }
    let _ = std::fs::remove_file(&s.wav);
    s.captures.into_iter().map(|c| c.attachment_id).collect()
}

/// Everything save needs, taken out of the session (which ends).
pub struct Finished {
    pub project_id: String,
    pub started_at: i64,
    pub duration_ms: i64,
    pub source_label: String,
    pub segments: Vec<Segment>,
    pub captures: Vec<Capture>,
    pub wav: PathBuf,
}

pub fn finish() -> Result<Finished, String> {
    let g = SESSION.lock().unwrap();
    let s = g.as_ref().ok_or("No voice session is running.")?;
    let sh = s.shared.lock().unwrap();
    if sh.phase != "review" {
        return Err("The transcript is not ready yet.".into());
    }
    let source_label = match sh.source.as_str() {
        "whisper" => format!("Whisper ({})", s.model),
        "api" => "OpenAI API".into(),
        _ => "live".into(),
    };
    let f = Finished {
        project_id: s.project_id.clone(),
        started_at: s.started_at,
        duration_ms: s.duration_ms,
        source_label,
        segments: sh.segments.clone(),
        captures: s.captures.clone(),
        wav: s.wav.clone(),
    };
    Ok(f)
}

/// Ends the session after it was saved.
pub fn end() {
    *SESSION.lock().unwrap() = None;
}

/// Removes recordings left behind when the app closed during a session.
pub fn clean_leftovers() {
    let Ok(dir) = std::fs::read_dir(paths::audio_dir()) else {
        return;
    };
    for e in dir.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with("session-") || name.starts_with("live-") {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// "Transcribe again" in Prompts: one at a time, polled by the UI.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Again {
    pub prompt_id: String,
    pub running: bool,
    pub progress: Progress,
    pub error: Option<String>,
}

pub static AGAIN: Mutex<Again> = Mutex::new(Again {
    prompt_id: String::new(),
    running: false,
    progress: Progress {
        pct: 0.0,
        detail: String::new(),
    },
    error: None,
});

/// Runs the transcriber on a kept recording; `save` gets the segments and the source label.
pub fn transcribe_again(
    prompt_id: &str,
    wav: PathBuf,
    o: Options,
    save: impl FnOnce(&[Segment], &str) -> Result<(), String> + Send + 'static,
) -> Result<(), String> {
    {
        let mut a = AGAIN.lock().unwrap();
        if a.running {
            return Err("Another session is being transcribed. Try again when it is done.".into());
        }
        *a = Again {
            prompt_id: prompt_id.into(),
            running: true,
            ..Default::default()
        };
    }
    std::thread::spawn(move || {
        let set = |pct: f32, detail: String| {
            AGAIN.lock().unwrap().progress = Progress { pct, detail };
        };
        let cancel = AtomicBool::new(false);
        let t = Transcriber {
            engine: &o.engine,
            model: &o.model,
            lang: &o.language,
            api_fallback: o.api_fallback,
            cancel: &cancel,
        };
        let r = match t.run(&wav, &set) {
            Ok((segs, "whisper", _)) => save(&segs, &format!("Whisper ({})", o.model)),
            Ok((segs, "api", _)) => save(&segs, "OpenAI API"),
            Ok((_, _, notice)) => Err(notice.unwrap_or_else(|| "Transcribing failed.".into())),
            Err(()) => Err("Cancelled.".into()),
        };
        let mut a = AGAIN.lock().unwrap();
        a.running = false;
        a.error = r.err();
    });
    Ok(())
}
