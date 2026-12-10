# Record from any app (step 3)

## Spec
Prototype: `docs/prototype/index.html` (Demo > "Record from another app"), SPEC.md "Voice".

Acceptance criteria:
- [ ] Ctrl+Alt+R (changeable in Settings) starts recording from any app into the last opened project; Feedback stays hidden and the recording pill appears.
- [ ] With Feedback in front, the shortcut opens the normal voice overlay instead.
- [ ] The pill: drag handle + pulsing red line; click the line for time, waveform, project switcher, screenshot count, Pause, Stop. Opens below in the top half of the screen, above in the bottom half.
- [ ] Images copied while recording (Win+Shift+S) are added as screenshots; the line and counter flash.
- [ ] Stop (button or shortcut): no screenshots = transcript saved and copied, pill says "Prompt copied" and hides; with screenshots = Feedback opens Review.
- [ ] Closing the window keeps Feedback in the tray. Tray: click opens, menu has Open, Start/Stop recording, Quit.
- [ ] Starts with Windows (hidden, tray only), switchable in Settings. Starting Feedback again shows the running one.

Out of scope:
- Markup and re-transcribe (step 4). Mac/Linux.

Logic the prototype does not show:
- Last opened project = the project whose chat was opened last (`lastProject` setting); falls back to the first active project; no project = the window opens.
- Only images copied after the session started are added. A pasted image that the watcher already took is not added twice.
- A shortcut another app already uses is refused with an error and the old one stays.
- Only the installed app (`app\current`) writes the Windows Run key.

## Plan
Files to touch:
- `src-tauri/src/background.rs` (new): tray, shortcut, pill window, clipboard watcher, autostart.
- `voice.rs` (origin, set_project, recording/phase), `lib.rs`, `settings.rs`, `platform/*` (clipboard image, Run key).
- `src/features/voice/RecordPill.tsx` (new), `voice.ts`, `main.tsx`, `SettingsDialog.tsx`, api files, `labels.ts`, `app.css`.

Reused from the app:
- Prototype pill CSS (`.mini`, `.mpill`, `.mfull`, `.mproj`, `.mcap`, `.mstop`), `Avatar`, voice store and polling.

Risks:
- Transparent always-on-top window and global shortcut are only testable on Windows.
- Clipboard bitmaps with empty alpha: converted to RGB.
