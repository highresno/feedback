# Feedback: v1 spec

Frozen 2026-12-09 after Magnus approved the prototype ("godkjent"). Changes after this point are deliberate and recorded in `docs/decisions/`.

Approved prototype: `docs/prototype/index.html` (also published as the "Feedback prototype" artifact). Where this spec and the prototype disagree, this spec wins; where the spec is silent, the prototype is the reference.

## Goal

A Windows desktop app where Magnus leaves quick feedback notes for each app he is building, as if chatting with that app. Nobody answers. When he is ready, one button turns the notes into a prompt he pastes or drags into ChatGPT, Claude or a coding agent. Voice sessions with screenshots become prompts too.

Success: going from "I noticed something" to "the agent has a clear prompt with screenshots" takes seconds and never loses a note.

## User and platform

- One user, Magnus, on Windows 11. UI text in English, notes in any language (mostly Norwegian).
- Tauri 2 desktop app: TypeScript + React UI, Rust core. Windows only in v1. Code that is specific to Windows (clipboard files, tray, drag-out, global shortcut) lives in its own Rust module so Mac/Linux can be added later.
- Updates only from `main` (no experimental channel). Built locally on his PC.

## Screens and flows

### Sidebar
- Logo, project list (icon tile, name, last time, preview of last note, active-note badge), Archived section (collapsed), Prompts, Settings. Tab toggles the sidebar.
- Right-click a project: Change icon, Rename, Archive / Unarchive.
- New project: name field; the icon is picked automatically from the name (first Tabler icon match, trying shorter prefixes) until he picks one himself. No match: initials.

### Project chat
- Header: project icon (click = change icon), name, "N active notes", search (Ctrl+Space, current project only), Build prompt, round update button. No title bar.
- Notes: violet gradient bubbles when active, dark bubbles with a lock when used. Time inside the bubble, pill day separators.
- Click a bubble copies its text. Double-click edits (active only). Hover shows delete on the right (active only). Right-click menu: Edit, Copy text, Open prompt, Delete.
- Shift/Ctrl-click toggles selection, Ctrl+Shift-click selects a range. Selection bar: Copy, Delete (active only), Esc clears. Ctrl+C copies, Delete deletes.
- Composer: wide, two lines tall, Enter sends, Shift+Enter new line. "- " and "1. " lines become lists and Shift+Enter continues them. Paste or drop images and files as attachments; attachments can be removed before sending.
- Images: hover tools save, open large, copy.
- Used notes are always collapsed: only the latest prompt group shows, as one line "N used notes" + prompt file chip. Clicking the line expands that group ("Collapse" closes it). Older groups hide behind "N earlier prompts". Search shows everything.
- Archived project: read-only with an Unarchive bar.

### Build prompt
- Takes every active note in the project, oldest first.
- Dialog lists the notes and the result type, button "Copy prompt" (no media) or "Save and copy zip" (media).
- Text prompt: markdown copied to the clipboard as text, also saved as `<name>.md` in the prompt folder.
- Zip prompt: `<name>.zip` with `prompt.md` and `media/NN.ext`, saved to the prompt folder and put on the clipboard as a file (Ctrl+V into any chat).
- `prompt.md` starts with a short header (project, note count and time range, and for zips one line saying images are in `media/` and linked inline).
- Notes become used (grey, locked) and link to the prompt.
- Name: `Project_YYYY-MM-DD_HH-MM` (local time, hyphens, same everywhere).

### Prompt file card
- Shown in the chat divider and in Prompts. Drag it out like a browser download (real file: ChatGPT, Claude, Explorer). Double-click opens it with the default program.

### Prompts
- One-line project filter at the top ("All projects" + each project with counts, opens as an overlay list).
- Sections Pinned and Last 30 days, newest first, "n d left" (warning colour at 3 days or less).
- Detail: file card, meta, Show in folder, Copy prompt / Copy prompt.md, Pin, Delete; zip tree and media thumbnails; prompt text.
- Prompts expire 30 days after creation unless pinned (checked at start and every hour). Deleting a prompt makes its notes active again; deleting a voice prompt removes its voice card.

### Voice (steps 2 to 4)
- In-app: mic button opens the blurred overlay: timer, waveform, live transcript, dropzone for screenshots and files (Ctrl+V), each capture stamped with its timecode, removable with confirmation. Pause, Stop, Discard.
- Stop: Whisper (whisper.cpp, local, model downloaded on first use, default `small`, language Norwegian, changeable) makes the final transcript with timecodes. Optional OpenAI API fallback.
- Captures are placed after the segment being spoken when they were added.
- Review: draw on screenshots (Protonium Sketch tools: red/green pen, arrow, box, circle, text, eraser, X swaps pens), then "Copy prompt" (no screenshots) or "Save and copy zip". Each session becomes its own prompt and a voice card in the chat (draggable, shows the file name).
- Audio is not in the zip. It is kept locally for 30 days so the session can be transcribed again from Prompts.
- Global shortcut (default Ctrl+Alt+R, changeable in Settings) starts and stops recording from any app, for the last-used project. Feedback stays hidden; a small movable pill (drag handle + pulsing red line) shows it is recording. Clicking the line opens the controls next to it: time, project switcher, screenshot count, Pause, Stop. Images copied to the clipboard while recording (Win+Shift+S) are added automatically.
- Stop from the pill: no screenshots = text copied at once and saved; with screenshots = Feedback opens Review.
- The app starts with Windows and lives in the tray.

### Settings
- Prompt folder, theme (Windows / Light / Dark), recording shortcut, transcription engine and model, API fallback and key (Windows Credential Manager), language.

### Updates
- Round button top-right with the standard popover from the `app-updates` skill, adapted: one channel (`main`), so no channel selector and no channel names in history. Update automatically switch, Update history (collapsed).
- Checks `git ls-remote` every 15 s. Local build: Fetching changes, Building what changed ("N of M changed parts"), Running quick tests, Restarting. Health marker within 10 s or automatic rollback; the bad commit is flagged. Build failures and crashes are reported as a GitHub issue in `highresno/feedback` with the log.

## Data model

SQLite at `%LOCALAPPDATA%\Feedback\data\feedback.db`, attachment files in `data\media\`.

- `project(id, name, icon, archived, created_at, sort)`
- `item(id, project_id, kind['note'|'voice'], text, created_at, used_by → prompt.id null, voice_ms, voice_captures)`
- `attachment(id, item_id, kind['image'|'file'], file_name, path, bytes, sort)`
- `prompt(id, project_id, project_name, name, kind['text'|'zip'|'voice'], created_at, pinned, path, markdown, media_count, duration_ms)`
- `setting(key, value)`

Ids are UUID strings. Times are Unix milliseconds. `item.used_by` is the only link from notes to prompts, so deleting a prompt sets it back to null.

## Tech stack

- Tauri 2, React 19, TypeScript, Vite. Fonts Nunito + JetBrains Mono and Tabler icons bundled locally (no CDN). UI icons are inline SVG (one icon map).
- Rust: rusqlite (bundled), zip, uuid, chrono, serde. Windows: clipboard file list via `clipboard-win`, drag-out via `tauri-plugin-drag`, open/reveal via `tauri-plugin-opener`.
- Updater: a small separate Rust binary (`feedback-updater`) that swaps builds while the app is closed and rolls back on a failed health check.
- Install: one PowerShell line runs `scripts/setup.ps1`, which installs Git, Node, Rust, VS Build Tools and GitHub CLI if missing, clones the repo to `%LOCALAPPDATA%\Feedback\src`, builds, installs to `%LOCALAPPDATA%\Feedback\app\current` and creates Start menu and desktop shortcuts named "Feedback".

## Build order

1. Projects, notes, Build prompt (text and zip), zip on the clipboard, drag-out, Prompts, Settings basics, updater and setup script.
2. In-app voice session and Whisper.
3. Global shortcut, recording pill, tray and autostart, clipboard screenshots.
4. Markup on screenshots and transcribe again.

Each step is tested by Magnus through the update button before the next starts.

## Not in v1

- Mac and Linux builds.
- Saving prompts as plain folders and "Copy path".
- Search across all projects.
- Sync between machines, sharing, accounts.

## v2 list

- Mac build. Search across projects. Folder prompts + Copy path. Note templates. Sending a prompt straight to a coding agent.
