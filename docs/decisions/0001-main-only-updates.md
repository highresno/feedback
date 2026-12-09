# 0001: Updates come only from main

Date: 2026-12-09
Status: Accepted

## Context
The standard update system for Magnus's apps has Stable (`main`) and Experimental (`experimental`) channels. Magnus wants this app to always run the newest code.

## Decision
One branch, `main`. The app checks it every 15 seconds and the popover has no channel selector. Crash rollback and build-failure protection stay.

## Why
Fewer steps for Magnus. Safety comes from the build check before pushing, the quick test before restart and automatic rollback after a crash.
