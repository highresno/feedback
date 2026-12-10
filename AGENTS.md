# Feedback

Windows desktop app (Tauri 2: React + TypeScript UI in `src/`, Rust core in `src-tauri/`, updater helper in `updater/`). Personal use by Magnus. UI text in English. Talk to Magnus in Norwegian.

## Commands
- Format: `npx prettier --write src && cargo fmt --all`
- Check (must pass before you finish): `npm run check` (tsc + vite build + cargo check)
- Run the UI in a browser with fake data: `npm run dev` (no Tauri needed, uses `src/api/mock.ts`)
- Run one Rust test: `cargo test -p feedback <name>`

## Workflow
- Use the `app-workflow` skill. Light lane for small changes, full lane for new features. `SPEC.md` is the frozen v1 spec.
- This app has ONE branch: `main`. Magnus's PC updates straight from it (decision 0001). Push only code that passes `npm run check`.
- First line of every commit = one plain English sentence about what Magnus will notice in the app ("Used notes stay collapsed after a restart"). Commits are the release notes. Rebase, never merge.
- Never build the full app in the cloud. `npm run check` is enough; his PC builds it.
- Read `GLOSSARY.md` before naming anything. All visible text lives in `src/ui/labels.ts` (only exception: the tray menu in `background.rs`).
- Check `COMPONENTS.md` before building UI. Search for existing code before adding anything similar.
- Code that only works on Windows goes in `src-tauri/src/platform/windows.rs`, with a stub in `other.rs`.

## Gotchas
- The webview cannot read local files directly: use `fileUrl()` in `src/api/index.ts` (Tauri asset protocol, scope `$LOCALAPPDATA/Feedback/**`).
- Prompt names and markdown are made in Rust (`src-tauri/src/prompts.rs`) only. The UI asks `promptPlan` for a preview.

## Decisions
- See `docs/decisions/`. Accepted decisions are binding. If a task conflicts with one, stop and say so.
