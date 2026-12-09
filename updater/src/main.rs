//! feedback-updater --root <dir> --pid <pid> --hash <commit>
//!
//! Started by Feedback right before it exits. Waits until the running exe is unlocked, moves
//! `app/current` to `app/previous` and `app/staging` to `app/current`, starts the new version and
//! waits for `state/health-<hash>`. If that file does not appear in time, the new version is
//! stopped, the previous one is put back and started, and `state/rollback.json` tells it why.
#![cfg_attr(windows, windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::{Duration, Instant};

const HEALTH_TIMEOUT: Duration = Duration::from_secs(15);

fn arg(name: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter()
        .position(|x| x == name)
        .and_then(|i| a.get(i + 1).cloned())
}

fn exe(dir: &Path) -> PathBuf {
    dir.join(if cfg!(windows) {
        "feedback.exe"
    } else {
        "feedback"
    })
}

fn log(root: &Path, msg: &str) {
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(root.join("state").join("updater.log"))
    {
        let _ = writeln!(f, "{msg}");
    }
}

fn launch(dir: &Path) -> Option<Child> {
    Command::new(exe(dir)).current_dir(dir).spawn().ok()
}

/// Renames with retries: the old exe stays locked for a moment after the app exits.
fn rename_retry(from: &Path, to: &Path, wait: Duration) -> bool {
    let start = Instant::now();
    loop {
        if std::fs::rename(from, to).is_ok() {
            return true;
        }
        if start.elapsed() > wait {
            return false;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

fn main() {
    let (Some(root), Some(hash)) = (arg("--root"), arg("--hash")) else {
        return;
    };
    let root = PathBuf::from(root);
    let app = root.join("app");
    let (current, previous, staging, failed) = (
        app.join("current"),
        app.join("previous"),
        app.join("staging"),
        app.join("failed"),
    );
    let health = root.join("state").join(format!("health-{hash}"));
    log(&root, &format!("update to {hash}"));

    // Swap: current -> previous, staging -> current
    let parked = app.join("previous-new");
    let _ = std::fs::remove_dir_all(&parked);
    if !rename_retry(&current, &parked, Duration::from_secs(30)) {
        log(
            &root,
            "could not move the current version; starting it again",
        );
        launch(&current);
        return;
    }
    let _ = std::fs::remove_dir_all(&previous);
    let _ = std::fs::rename(&parked, &previous);
    if !rename_retry(&staging, &current, Duration::from_secs(5)) {
        log(&root, "could not move the new version in place; restoring");
        let _ = std::fs::rename(&previous, &current);
        launch(&current);
        return;
    }

    // Start the new version and wait for its health marker
    let _ = std::fs::remove_file(&health);
    let mut child = launch(&current);
    let start = Instant::now();
    while start.elapsed() < HEALTH_TIMEOUT {
        if health.exists() {
            log(&root, "healthy");
            return;
        }
        if let Some(c) = child.as_mut() {
            if let Ok(Some(_)) = c.try_wait() {
                break; // exited early: crashed
            }
        }
        std::thread::sleep(Duration::from_millis(200));
    }

    // Roll back
    log(&root, "no health marker; rolling back");
    if let Some(mut c) = child {
        let _ = c.kill();
        let _ = c.wait();
    }
    let _ = std::fs::remove_dir_all(&failed);
    if rename_retry(&current, &failed, Duration::from_secs(10)) {
        let _ = std::fs::rename(&previous, &current);
    }
    let _ = std::fs::write(
        root.join("state").join("rollback.json"),
        format!("{{\"bad\":\"{hash}\"}}"),
    );
    launch(&current);
}
