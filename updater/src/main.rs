//! feedback-updater --root <dir> --pid <pid> --hash <commit>
//!
//! Started by Feedback right before it exits. Waits for that process to end, swaps the exe files in
//! `app/current` (the old ones are kept in `app/previous`), starts the new version and waits for
//! `state/health-<hash>`. If that file does not appear in time, the new version is stopped, the
//! previous files are put back and started, and `state/rollback.json` tells it why.
//!
//! Files are swapped one by one instead of renaming the whole folder: a folder cannot be renamed
//! while any process (such as a lingering WebView2 helper) still has it as its working folder.
#![cfg_attr(windows, windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::{Duration, Instant};

const HEALTH_TIMEOUT: Duration = Duration::from_secs(30);
const FILES: [&str; 2] = if cfg!(windows) {
    ["feedback.exe", "feedback-updater.exe"]
} else {
    ["feedback", "feedback-updater"]
};

fn arg(name: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter()
        .position(|x| x == name)
        .and_then(|i| a.get(i + 1).cloned())
}

fn log(root: &Path, msg: &str) {
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(root.join("state").join("updater.log"))
    {
        let t = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let _ = writeln!(f, "{t} {msg}");
    }
}

/// Starts the app on its own, so it does not depend on this helper or whoever started it.
fn launch(root: &Path, dir: &Path) -> Option<Child> {
    let exe = dir.join(FILES[0]);
    let mut c = Command::new(&exe);
    c.current_dir(dir);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB
        c.creation_flags(0x0000_0008 | 0x0000_0200 | 0x0100_0000);
        if let Ok(ch) = c.spawn() {
            log(root, "started the app");
            return Some(ch);
        }
        // Breaking away is not allowed in some job objects: try without it
        c.creation_flags(0x0000_0008 | 0x0000_0200);
    }
    match c.spawn() {
        Ok(ch) => {
            log(root, "started the app");
            Some(ch)
        }
        Err(e) => {
            log(root, &format!("could not start {}: {e}", exe.display()));
            None
        }
    }
}

/// Waits until the old app has exited (its exe is unlocked and single-instance is free).
fn wait_for_exit(pid: u32, max: Duration) -> bool {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::Threading::{OpenProcess, WaitForSingleObject};
        const SYNCHRONIZE: u32 = 0x0010_0000;
        let h = OpenProcess(SYNCHRONIZE, 0, pid);
        if h.is_null() {
            return true; // already gone
        }
        let r = WaitForSingleObject(h, max.as_millis() as u32);
        CloseHandle(h);
        r == 0
    }
    #[cfg(not(windows))]
    {
        let _ = (pid, max);
        std::thread::sleep(Duration::from_secs(1));
        true
    }
}

/// Moves `from` over `to`, retrying while the target is still locked.
fn replace(from: &Path, to: &Path, wait: Duration, copy: bool) -> bool {
    let start = Instant::now();
    loop {
        let ok = if copy {
            std::fs::copy(from, to).is_ok()
        } else {
            std::fs::rename(from, to).is_ok()
        };
        if ok {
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
    let (current, previous, staging) = (
        app.join("current"),
        app.join("previous"),
        app.join("staging"),
    );
    let health = root.join("state").join(format!("health-{hash}"));
    log(&root, &format!("update to {hash}"));

    if let Some(pid) = arg("--pid").and_then(|p| p.parse().ok()) {
        if !wait_for_exit(pid, Duration::from_secs(30)) {
            log(
                &root,
                "the old app is still running after 30 s; swapping anyway",
            );
        }
    }

    // Keep the old files, then put the new ones in place
    let _ = std::fs::remove_dir_all(&previous);
    let _ = std::fs::create_dir_all(&previous);
    for f in FILES {
        if !replace(
            &current.join(f),
            &previous.join(f),
            Duration::from_secs(5),
            true,
        ) {
            log(
                &root,
                &format!("could not keep a copy of {f}; starting the old version"),
            );
            launch(&root, &current);
            return;
        }
    }
    for f in FILES {
        if !replace(
            &staging.join(f),
            &current.join(f),
            Duration::from_secs(30),
            false,
        ) {
            log(
                &root,
                &format!("could not put the new {f} in place; restoring"),
            );
            restore(&previous, &current);
            launch(&root, &current);
            return;
        }
    }
    log(&root, "files swapped");

    // Start the new version and wait for its health marker
    let _ = std::fs::remove_file(&health);
    let mut child = launch(&root, &current);
    let start = Instant::now();
    while start.elapsed() < HEALTH_TIMEOUT {
        if health.exists() {
            log(&root, "healthy");
            return;
        }
        if let Some(c) = child.as_mut() {
            if let Ok(Some(st)) = c.try_wait() {
                log(&root, &format!("the new version exited early ({st})"));
                break;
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
    restore(&previous, &current);
    let _ = std::fs::write(
        root.join("state").join("rollback.json"),
        format!("{{\"bad\":\"{hash}\"}}"),
    );
    launch(&root, &current);
}

fn restore(previous: &Path, current: &Path) {
    for f in FILES {
        replace(
            &previous.join(f),
            &current.join(f),
            Duration::from_secs(10),
            true,
        );
    }
}
