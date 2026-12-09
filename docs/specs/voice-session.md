# Voice session (step 2)

## Spec
Prototype: `docs/prototype/index.html` (mic button in the composer, the overlay `renderVoice`, Settings).

Acceptance criteria:
- [ ] The mic button next to the note field opens the overlay for the open project and starts recording at once.
- [ ] Recording shows a red dot, a timer, a live waveform from the real microphone, Pause/Resume, Stop and Discard (with confirmation).
- [ ] Live transcript: text appears while talking, a few seconds behind, with timecodes.
- [ ] Ctrl+V anywhere or a drop on the dropzone adds screenshots and files. Each gets the timecode when it was added and can be removed (with confirmation).
- [ ] Stop: "Transcribing" with real progress. Whisper (whisper.cpp) makes the final transcript with timecodes in the chosen language.
- [ ] First use: Whisper and the chosen model are downloaded once, with progress, to `%LOCALAPPDATA%\Feedback\whisper`.
- [ ] If Whisper fails or is missing: the OpenAI API is used when that is on in Settings; otherwise the live transcript is used and a notice says why. "Use the live transcript" skips the wait.
- [ ] Review: transcript lines with timecodes; each screenshot sits after the sentence being spoken when it was added, removable.
- [ ] Save: "Copy prompt" (no screenshots, text on the clipboard) or "Save and copy zip". It becomes a `voice` prompt and a voice card in the chat (draggable, shows the file name).
- [ ] The audio (`.wav`) is kept outside the zip in `data\audio` and deleted with its prompt (30 days unless pinned).
- [ ] Settings: Transcription (Whisper on this PC / OpenAI API), Whisper model (base / small / medium), Use the API if Whisper fails, OpenAI API key (stored in Windows Credential Manager), Spoken language (Norwegian / English / Detect automatically).

Out of scope (later steps):
- Global shortcut, recording pill, tray, clipboard screenshots from other apps (step 3).
- Drawing on screenshots and Transcribe again (step 4). The review text says nothing about drawing yet.

Logic the prototype does not show:
- Audio is recorded in Rust (cpal), downmixed and resampled to 16 kHz mono WAV, which is what Whisper wants.
- Live transcript: every ~8 s of new audio is transcribed on a background thread with the same Whisper model; lines are shifted by the chunk start. If the PC is too slow, chunks queue and the live text lags; the final pass is always complete.
- Whisper runs as `whisper-cli.exe` (official Windows build from ggml-org/whisper.cpp releases), no C++ build on Magnus's PC. JSON output gives segment timecodes.
- Paused time is not recorded, so timecodes are "time spoken", matching the timer.
- Captures before the first sentence go at the top.
- An unsaved session survives nothing: closing the app discards it (the update dialog counts it as unsaved work).

## Plan
Files to touch:
- Rust: `audio.rs` (recorder thread, levels, WAV), `whisper.rs` (download, run, parse, live chunks), `voice.rs` (session state, save as prompt), `platform/windows.rs` (API key in Credential Manager), `prompts.rs` (voice markdown, delete audio), `settings.rs`, `paths.rs`, `lib.rs` (commands, events).
- UI: `src/features/voice/` (VoiceOverlay, Recording, Transcribing, Review, useVoice store), composer mic button, Settings fields, labels, types, mock.

Reused from the app:
- Attachments (`save_attachment`) for captures, `prompts::write_zip`, `free_path`, clipboard copy, toast, Dialog/Confirm, `.voice` CSS from the prototype, voice card in `Feed.tsx`.

Check per step:
1. `cargo check` + unit tests for WAV resampling, Whisper JSON parsing, capture placement and voice markdown.
2. UI in the browser with the mock backend (fake audio levels and transcript), screenshots light and dark.
3. `npm run check` before push.

Risks:
- Not testable in the cloud: microphone, whisper-cli download and run. Errors are shown in the overlay with the message, never silent.
- Whisper release asset names can change: the download picks the `whisper-bin-x64.zip` asset from the latest release and finds `whisper-cli.exe` inside.
