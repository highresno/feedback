//! Self-update from `main` (decisions 0001, 0002): check with git ls-remote, fetch, build only what
//! changed, run a quick self-test, then hand over to `feedback-updater` which swaps the exe while
//! the app is closed and rolls back if the new build does not report healthy.
use crate::paths;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

pub const COMMIT: &str = env!("FEEDBACK_COMMIT");
const BRANCH: &str = "main";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub hash: String,
    pub message: String,
    pub time: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub time: i64,
    pub hash: String,
    pub messages: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    /// "crash", "build", "offline"
    pub kind: String,
    pub hash: String,
    pub message: String,
    pub log: Option<String>,
}

/// Persisted in `state/update.json`.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
struct Saved {
    last_run_hash: Option<String>,
    history: Vec<HistoryEntry>,
    bad: Vec<String>,
    last_artifacts: Option<u32>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// False in development builds that do not run from the installed folder
    pub enabled: bool,
    pub installed: Change,
    pub pending: Vec<Change>,
    pub history: Vec<HistoryEntry>,
    pub bad: Vec<String>,
    pub checked_at: Option<i64>,
    pub notice: Option<Notice>,
    pub running: bool,
}

#[derive(Default)]
pub struct Updater {
    pub cancel: AtomicBool,
    pub running: AtomicBool,
    pub pending: Mutex<Vec<Change>>,
    pub checked_at: Mutex<Option<i64>>,
    pub notice: Mutex<Option<Notice>>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub step: String,
    pub index: u32,
    pub total: u32,
    pub pct: f32,
    pub detail: String,
}

fn state_file() -> PathBuf {
    paths::state_dir().join("update.json")
}
fn load() -> Saved {
    std::fs::read_to_string(state_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}
fn store(s: &Saved) {
    if let Ok(j) = serde_json::to_string_pretty(s) {
        let _ = std::fs::write(state_file(), j);
    }
}

/// Runs from `%LOCALAPPDATA%\Feedback\app\current`, as installed by setup.ps1.
pub fn enabled() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .map(|d| d == paths::app_dir().join("current"))
        .unwrap_or(false)
        && paths::src_dir().join(".git").exists()
}

fn cmd(program: &str) -> Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // npm is a .cmd script on Windows
        let mut c = if program == "npm" {
            let mut c = Command::new("cmd");
            c.args(["/C", "npm"]);
            c
        } else {
            Command::new(program)
        };
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        c
    }
    #[cfg(not(windows))]
    {
        Command::new(program)
    }
}

fn git(args: &[&str]) -> Result<String, String> {
    let out = cmd("git")
        .arg("-C")
        .arg(paths::src_dir())
        .args(args)
        .output()
        .map_err(|e| format!("git is not available: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

/// First line only, without code prefixes like `hr_update:` or tags like `[skip ci]`.
pub fn clean_message(m: &str) -> String {
    let first = m.lines().next().unwrap_or("").trim();
    let mut s = first.replace("[skip ci]", "").replace("[ci skip]", "");
    if let Some(i) = s.find(':') {
        let head = &s[..i];
        if !head.is_empty()
            && head.len() < 24
            && head
                .chars()
                .all(|c| c.is_ascii_lowercase() || "_-()".contains(c))
        {
            s = s[i + 1..].to_string();
        }
    }
    s.trim().to_string()
}

fn log_range(range: &str) -> Vec<Change> {
    git(&["log", "--no-merges", "--format=%H%x1f%s%x1f%ct", range])
        .unwrap_or_default()
        .lines()
        .filter_map(|l| {
            let p: Vec<&str> = l.split('\u{1f}').collect();
            (p.len() == 3).then(|| Change {
                hash: p[0].into(),
                message: clean_message(p[1]),
                time: p[2].parse::<i64>().unwrap_or(0) * 1000,
            })
        })
        .collect()
}

fn installed_change() -> Change {
    log_range(&format!("-1 {COMMIT}"))
        .into_iter()
        .next()
        .unwrap_or(Change {
            hash: COMMIT.into(),
            message: String::new(),
            time: 0,
        })
}

/// Called once at start: records a successful update in the history and picks up a rollback notice.
pub fn on_start(u: &Updater) {
    if !enabled() {
        return;
    }
    let mut s = load();
    let rb = paths::state_dir().join("rollback.json");
    if let Ok(t) = std::fs::read_to_string(&rb) {
        let _ = std::fs::remove_file(&rb);
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) {
            let bad = v["bad"].as_str().unwrap_or("").to_string();
            if !bad.is_empty() && !s.bad.contains(&bad) {
                s.bad.push(bad.clone());
            }
            *u.notice.lock().unwrap() = Some(Notice {
                kind: "crash".into(),
                hash: bad.clone(),
                message: String::new(),
                log: None,
            });
            report_issue(
                &format!("Crashed on launch: {}", short(&bad)),
                "The new version did not start within 15 seconds. The app went back automatically.",
            );
        }
    }
    if s.last_run_hash.as_deref() != Some(COMMIT) {
        if let Some(prev) = s.last_run_hash.clone() {
            let msgs: Vec<String> = log_range(&format!("{prev}..{COMMIT}"))
                .into_iter()
                .map(|c| c.message)
                .collect();
            s.history.insert(
                0,
                HistoryEntry {
                    time: crate::db::now_ms(),
                    hash: COMMIT.into(),
                    messages: if msgs.is_empty() {
                        vec![installed_change().message]
                    } else {
                        msgs
                    },
                },
            );
            s.history.truncate(50);
        }
        s.last_run_hash = Some(COMMIT.into());
    }
    store(&s);
}

pub fn status(u: &Updater) -> Status {
    let s = load();
    Status {
        enabled: enabled(),
        installed: if enabled() {
            installed_change()
        } else {
            Change {
                hash: COMMIT.into(),
                message: String::new(),
                time: 0,
            }
        },
        pending: u.pending.lock().unwrap().clone(),
        history: s.history,
        bad: s.bad,
        checked_at: *u.checked_at.lock().unwrap(),
        notice: u.notice.lock().unwrap().clone(),
        running: u.running.load(Ordering::SeqCst),
    }
}

/// Compares the remote `main` with the installed commit. Cheap: one `git ls-remote`.
pub fn check(u: &Updater) -> Result<Status, String> {
    if !enabled() {
        return Ok(status(u));
    }
    let line = git(&["ls-remote", "origin", &format!("refs/heads/{BRANCH}")])
        .map_err(|_| "offline".to_string())?;
    let head = line.split_whitespace().next().unwrap_or("").to_string();
    *u.checked_at.lock().unwrap() = Some(crate::db::now_ms());
    let known = u.pending.lock().unwrap().first().map(|c| c.hash.clone());
    if head.is_empty() || head == COMMIT {
        u.pending.lock().unwrap().clear();
    } else if known.as_deref() != Some(head.as_str()) {
        git(&["fetch", "--quiet", "origin", BRANCH]).map_err(|_| "offline".to_string())?;
        let list = log_range(&format!("{COMMIT}..{head}"));
        *u.pending.lock().unwrap() = list;
    }
    Ok(status(u))
}

fn short(h: &str) -> &str {
    &h[..h.len().min(7)]
}

fn emit(app: &AppHandle, step: &str, index: u32, pct: f32, detail: String) {
    let _ = app.emit(
        "update-progress",
        Progress {
            step: step.into(),
            index,
            total: 4,
            pct,
            detail,
        },
    );
}

fn fail(app: &AppHandle, u: &Updater, kind: &str, target: &str, log: String) {
    let log_path = paths::state_dir().join("last-build.log");
    let _ = std::fs::write(&log_path, &log);
    if kind == "build" {
        report_issue(&format!("Build failed: {}", short(target)), &log);
    }
    let n = Notice {
        kind: kind.into(),
        hash: target.into(),
        message: String::new(),
        log: Some(log),
    };
    *u.notice.lock().unwrap() = Some(n.clone());
    u.running.store(false, Ordering::SeqCst);
    let _ = app.emit("update-failed", n);
}

/// Runs a command, streaming output into the log. Returns Err on failure or cancel.
fn run_logged(
    c: &mut Command,
    log: &mut String,
    u: &Updater,
    mut on_line: impl FnMut(&str),
) -> Result<(), String> {
    c.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    let err = child.stderr.take().unwrap();
    let err_thread = std::thread::spawn(move || {
        let mut s = String::new();
        for l in BufReader::new(err).lines().map_while(Result::ok) {
            s.push_str(&l);
            s.push('\n');
        }
        s
    });
    for l in BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
    {
        if u.cancel.load(Ordering::SeqCst) {
            let _ = child.kill();
            return Err("cancelled".into());
        }
        on_line(&l);
        if !l.starts_with('{') {
            log.push_str(&l);
            log.push('\n');
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    log.push_str(&err_thread.join().unwrap_or_default());
    if u.cancel.load(Ordering::SeqCst) {
        return Err("cancelled".into());
    }
    if status.success() {
        Ok(())
    } else {
        Err("failed".into())
    }
}

/// The whole update on a background thread. Ends by exiting the app, or with an `update-failed` event.
pub fn start(app: AppHandle, u: &'static Updater) {
    if u.running.swap(true, Ordering::SeqCst) {
        return;
    }
    u.cancel.store(false, Ordering::SeqCst);
    *u.notice.lock().unwrap() = None;
    std::thread::spawn(move || {
        let src = paths::src_dir();
        let mut log = String::new();
        let cancelled = |app: &AppHandle| {
            u.running.store(false, Ordering::SeqCst);
            let _ = app.emit("update-cancelled", ());
        };

        // 1. Fetching changes
        emit(&app, "fetch", 0, 0.1, "Connecting to GitHub".into());
        if git(&["fetch", "--quiet", "origin", BRANCH]).is_err() {
            u.running.store(false, Ordering::SeqCst);
            let n = Notice {
                kind: "offline".into(),
                ..Default::default()
            };
            *u.notice.lock().unwrap() = Some(n.clone());
            let _ = app.emit("update-failed", n);
            return;
        }
        let target = git(&["rev-parse", "FETCH_HEAD"]).unwrap_or_default();
        let changed = git(&["diff", "--name-only", COMMIT, &target]).unwrap_or_default();
        let files = changed.lines().count();
        if let Err(e) = git(&["checkout", "--quiet", "--force", "--detach", &target]) {
            return fail(&app, u, "build", &target, e);
        }
        emit(&app, "fetch", 0, 1.0, format!("{files} files changed"));
        if u.cancel.load(Ordering::SeqCst) {
            return cancelled(&app);
        }

        // 2. Building what changed
        let deps_changed = changed
            .lines()
            .any(|l| l.ends_with("package.json") || l.ends_with("package-lock.json"))
            || !src.join("node_modules").exists();
        if deps_changed {
            emit(&app, "build", 1, 0.02, "Installing packages".into());
            if let Err(e) = run_logged(cmd("npm").arg("ci").current_dir(&src), &mut log, u, |_| {})
            {
                return if e == "cancelled" {
                    cancelled(&app)
                } else {
                    fail(&app, u, "build", &target, log)
                };
            }
        }
        emit(&app, "build", 1, 0.05, "Building the window".into());
        if let Err(e) = run_logged(
            cmd("npm").args(["run", "build:ui"]).current_dir(&src),
            &mut log,
            u,
            |_| {},
        ) {
            return if e == "cancelled" {
                cancelled(&app)
            } else {
                fail(&app, u, "build", &target, log)
            };
        }
        let mut saved = load();
        let expected = saved.last_artifacts.unwrap_or(40).max(1) as f32;
        let (mut seen, mut rebuilt) = (0u32, 0u32);
        let res = run_logged(
            cmd("cargo")
                .args([
                    "build",
                    "--release",
                    "--message-format=json-render-diagnostics",
                ])
                .current_dir(&src),
            &mut log,
            u,
            |l| {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(l) {
                    if v["reason"] == "compiler-artifact" {
                        seen += 1;
                        if v["fresh"] == false {
                            rebuilt += 1;
                        }
                        let pct = 0.1 + 0.9 * (seen as f32 / expected).min(1.0);
                        emit(
                            &app,
                            "build",
                            1,
                            pct,
                            format!(
                                "{rebuilt} changed part{}",
                                if rebuilt == 1 { "" } else { "s" }
                            ),
                        );
                    }
                }
            },
        );
        if let Err(e) = res {
            return if e == "cancelled" {
                cancelled(&app)
            } else {
                fail(&app, u, "build", &target, log)
            };
        }
        saved.last_artifacts = Some(seen);
        store(&saved);

        // 3. Running quick tests
        emit(&app, "test", 2, 0.3, "Quick tests".into());
        let rel = src.join("target").join("release");
        let exe = rel.join(exe_name("feedback"));
        let ok = cmd(exe.to_string_lossy().as_ref())
            .arg("--self-test")
            .output()
            .map(|o| {
                log.push_str(&String::from_utf8_lossy(&o.stdout));
                log.push_str(&String::from_utf8_lossy(&o.stderr));
                o.status.success()
            })
            .unwrap_or(false);
        if !ok {
            log.push_str("\nThe self-test failed.\n");
            return fail(&app, u, "build", &target, log);
        }
        if u.cancel.load(Ordering::SeqCst) {
            return cancelled(&app);
        }
        emit(&app, "test", 2, 1.0, "Quick tests passed".into());

        // 4. Restarting: stage the new files and hand over to the helper
        emit(
            &app,
            "restart",
            3,
            0.2,
            "The app reopens in a moment".into(),
        );
        let staging = paths::app_dir().join("staging");
        let _ = std::fs::remove_dir_all(&staging);
        if let Err(e) = stage(&rel, &staging) {
            log.push_str(&e);
            return fail(&app, u, "build", &target, log);
        }
        let helper = paths::state_dir().join(exe_name("feedback-updater-run"));
        if let Err(e) = std::fs::copy(staging.join(exe_name("feedback-updater")), &helper) {
            log.push_str(&e.to_string());
            return fail(&app, u, "build", &target, log);
        }
        let spawned = spawn_helper(&helper, &target);
        if spawned.is_err() {
            return fail(
                &app,
                u,
                "build",
                &target,
                "Could not start the update helper.".into(),
            );
        }
        emit(
            &app,
            "restart",
            3,
            1.0,
            format!("Opening {}", short(&target)),
        );
        std::thread::sleep(std::time::Duration::from_millis(400));
        app.exit(0);
    });
}

fn exe_name(base: &str) -> String {
    if cfg!(windows) {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

/// Starts the helper on its own, so it keeps running after this app exits (also when the app was
/// started inside a job object that would otherwise close its children with it).
fn spawn_helper(helper: &Path, target: &str) -> std::io::Result<std::process::Child> {
    let args = [
        "--root".to_string(),
        paths::root().to_string_lossy().into_owned(),
        "--pid".to_string(),
        std::process::id().to_string(),
        "--hash".to_string(),
        target.to_string(),
    ];
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP, plus CREATE_BREAKAWAY_FROM_JOB when allowed
        let base = 0x0000_0008 | 0x0000_0200;
        Command::new(helper)
            .args(&args)
            .creation_flags(base | 0x0100_0000)
            .spawn()
            .or_else(|_| {
                Command::new(helper)
                    .args(&args)
                    .creation_flags(base)
                    .spawn()
            })
    }
    #[cfg(not(windows))]
    {
        Command::new(helper).args(&args).spawn()
    }
}

/// Copies the built exe and helper into `app/staging`.
fn stage(rel: &Path, staging: &Path) -> Result<(), String> {
    std::fs::create_dir_all(staging).map_err(|e| e.to_string())?;
    for f in [exe_name("feedback"), exe_name("feedback-updater")] {
        std::fs::copy(rel.join(&f), staging.join(&f))
            .map_err(|e| format!("Could not copy {f}: {e}"))?;
    }
    Ok(())
}

/// The new version calls this once its window is up; the helper waits for this file.
pub fn mark_healthy() {
    let _ = std::fs::write(paths::state_dir().join(format!("health-{COMMIT}")), "ok");
}

/// Sends a failure back to the AI as a GitHub issue. Best effort: needs `gh` logged in.
pub fn report_issue(title: &str, body: &str) {
    let title = title.to_string();
    let body = format!("{body}\n\n---\nReported automatically by Feedback's updater.");
    std::thread::spawn(move || {
        let f = paths::state_dir().join("issue-body.txt");
        if std::fs::write(&f, &body).is_err() {
            return;
        }
        let _ = cmd("gh")
            .args(["issue", "create", "--title", &title, "--body-file"])
            .arg(&f)
            .current_dir(paths::src_dir())
            .output();
    });
}

#[cfg(test)]
mod tests {
    use super::clean_message;
    #[test]
    fn cleans_messages() {
        assert_eq!(
            clean_message("hr_update: Faster scrolling [skip ci]\n\nbody"),
            "Faster scrolling"
        );
        assert_eq!(
            clean_message("Ctrl+Z: undo works in text"),
            "Ctrl+Z: undo works in text"
        );
    }
}
