# Mark up and Transcribe again (step 4)

## Spec
Prototype: `docs/prototype/index.html` (markup editor), SPEC.md "Voice" and "Prompts".

Acceptance criteria:
- [ ] Clicking an image in Review, on an active note, or in the composer opens Mark up: red/green pen, free draw, arrow, box, circle, text, eraser, undo, clear. Keys R G P A B O T E, X swaps pens, Ctrl/Shift/Alt draw arrow/box/circle, Ctrl+Z, Enter = Done, Esc = Cancel.
- [ ] Done saves a drawn copy that prompts use; the original is kept, so opening it again shows the drawing editable. Clearing all and Done puts the original back.
- [ ] Marked images show "Marked up". Images on used notes only open the viewer.
- [ ] Prompts: a voice prompt whose recording is kept shows "Transcribe again" (progress in the button). It rewrites the same file, markdown and media with the current transcription settings.
- [ ] Recordings are deleted after 30 days, also for pinned prompts.

Out of scope:
- Re-placing screenshots by hand. Markup on files that are not images.

Logic the prototype does not show:
- Strokes are stored as JSON in `attachment.strokes`, the original in `attachment.base_path`; capture timecodes in `attachment.ms` (sessions saved before step 4 place screenshots at 00:00 when transcribed again).
- The editor reads the original through `markup_source` (bytes), so the canvas is not blocked by the asset protocol.

## Plan
Files to touch:
- `db.rs` (migration 2, `set_markup`), `prompts.rs` (`voice_captures`, `replace_transcript`, `purge_old_audio`), `voice.rs` (`Transcriber`, `transcribe_again`, `update_capture`), `lib.rs`.
- `src/features/markup/MarkupEditor.tsx` (new), `src/features/prompts/TranscribeAgain.tsx` (new), `VoiceOverlay.tsx`, `NoteBubble.tsx`, `ChatView.tsx`, `App.tsx`, api files, labels.

Risks:
- Large screenshots: flattened at full size in the webview, sent as raw bytes.
