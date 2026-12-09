//! Things that only work per operating system. Windows lives in windows.rs; other.rs keeps the
//! app compiling elsewhere so a Mac build can be added later.
#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use self::windows::*;

#[cfg(not(windows))]
mod other;
#[cfg(not(windows))]
pub use self::other::*;
