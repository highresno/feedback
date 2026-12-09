# 0002: The app is built on Magnus's PC

Date: 2026-12-09
Status: Accepted

## Context
Tauri apps compile Rust. A GitHub-built exe would take minutes per change.

## Decision
`scripts/setup.ps1` installs the toolchain once and clones the repo to `%LOCALAPPDATA%\Feedback\src`. Each update fetches, builds only what changed with the incremental cache, runs a quick self-test, and swaps the exe with `feedback-updater`.

## Why
Changes reach Magnus in tens of seconds. No code signing or download hosting is needed.
