# Glossary

One row per concept. Code names are generic and stable and are used in code, the database, file formats and talk with the AI. UI names can change at any time: change the label in `src/ui/labels.ts` and the UI name here, nothing else. A code name only changes when the concept itself changes, and then it is a decision in `docs/decisions/`.

When Magnus uses a UI word, look it up here to find the code name before touching code.

| UI name | Code name | Where defined | Notes / old names |
| --- | --- | --- | --- |
| Project | `project` | `src-tauri/src/db.rs`, `src/api/types.ts` | A "person" you write to. Not: contact, thread, channel. |
| Archived / Archive | `project.archived` | `db.rs` | Read-only, notes and prompts kept. Not: deleted, hidden. |
| (no label) | `chat` | `src/features/chat/` | The list of items in one project, oldest at the top. Not: conversation, feed. |
| (no label) | `item` | `db.rs` | Anything in a chat: a note or a voice card. Not: message, entry. |
| Note | `note` (`item.kind = note`) | `db.rs` | Text plus attachments. Not: message, post. |
| (no label) | `attachment` | `db.rs` | An image or file on a note. Not: upload, asset. |
| active note | `active` (`item.used_by` is null) | `db.rs` | Not in a prompt yet. Editable and deletable. |
| Used in <prompt> | `used_by` (prompt id) | `db.rs` | Part of a prompt. Grey with a lock, read-only. Not: greyed, sent. |
| N used notes / Collapse / N earlier prompts | `usedGroup` | `src/features/chat/Feed.tsx` | Used notes collapsed per prompt. Only the latest group shows by default. |
| Build prompt | `buildPrompt` | `src-tauri/src/prompts.rs` | Collects every active note in the project. Not: export, generate. |
| Prompt | `prompt` | `prompts.rs` | Result of a build or a voice session. Not: export, bundle. |
| Copy prompt | `prompt.kind = text` | `prompts.rs` | No media. Markdown copied as text, also saved as `.md`. |
| Save and copy zip | `prompt.kind = zip` | `prompts.rs` | Media: `prompt.md` + `media/`, saved and put on the clipboard as a file. Old: Save zip. |
| (file name) | `promptName` | `prompts.rs` | `Project_YYYY-MM-DD_HH-MM`, local time, hyphens (Windows). Not: title. |
| (file card) | `FileCard` | `src/features/prompts/FileCard.tsx` | Draggable prompt file. Double-click opens. |
| Prompt folder | `promptFolder` | `src-tauri/src/settings.rs` | Default `Documents\Feedback\Prompts`. |
| Prompts | `promptArchive` | `src/features/prompts/` | The section listing prompts. Not: history, library. |
| All projects | `promptFilter` | `src/features/prompts/PromptsView.tsx` | One-line project filter in Prompts. |
| n d left | `expiresAt` | `prompts.rs` | 30 days after creation unless pinned. Not: TTL. |
| Pin / Pinned | `pinned` | `db.rs` | Keeps a prompt until deleted. Not: star. |
| Delete all | `delAll` dialog, `deletePrompts` | `src/features/shared/Layers.tsx`, `actions.ts` | Deletes the prompts in view (project filter). Pinned stay unless ticked. Same rules as Delete. |
| Delete | `deletePrompt` | `prompts.rs` | Notes become active again; a voice prompt also removes its voice card. |
| Voice session | `voiceSession` | `src-tauri/src/voice.rs`, `src/features/voice/` | A recording. Becomes its own prompt. Not: dictation. |
| Recording / Transcribing / Review | `voiceOverlay`, `phase` | `src/features/voice/VoiceOverlay.tsx` | Full-window blurred view. |
| Voice session (card) | `item.kind = voice` | `db.rs` | Grey chat item that links to its prompt. Draggable. |
| Paste or drop screenshots | `dropzone` | `VoiceOverlay.tsx` | |
| screenshot | `capture` | `voice.rs` | Stamped with its timecode. Not: snapshot. |
| 00:12 | `ms` / `startMs` | `voice.rs`, `whisper.rs` | Time since the session started. Not: timestamp. |
| Live transcript | `live` | `voice.rs` (8 s Whisper chunks) | |
| Whisper transcript | `segments`, `source` | `voice.rs` (source: whisper, api, live) | |
| (no label) | `Segment` | `whisper.rs` | One sentence with its start timecode. |
| Mark up | `markup` | `src/features/markup/MarkupEditor.tsx`, `db::set_markup` | Red/green pen, arrow, box, circle, text, eraser. Original in `attachment.base_path`, drawing in `attachment.strokes`. Not: annotation. |
| Marked up | `basePath` set / `capture.marked` | `db.rs`, `voice.rs` | Label on drawn images. |
| Transcribe again | `transcribeAgain` | `voice.rs`, `prompts::replace_transcript` | Voice prompts with a kept recording (`hasAudio`, 30 days). |
| Record from any app | `recordShortcut` | `settings.rs`, `background.rs` | Global shortcut, default Ctrl+Alt+R. Records into `lastProject` (the chat opened last). |
| (recording pill) | `recordPill` | `src/features/voice/RecordPill.tsx`, window `pill` | Small movable always-on-top window while recording from another app. Session `origin = pill`. |
| (tray) | `tray` | `src-tauri/src/background.rs` | Tray icon and menu. Its texts live in `background.rs` (drawn by Windows, not the web UI). |
| Start with Windows | `startWithWindows` | `settings.rs`, `platform::set_autostart` | Windows Run key, starts `--hidden` (tray only). |
| Updates | `updater` | `src-tauri/src/updater.rs`, `src/features/updates/` | Only `main` (decision 0001). No channels in the UI. |
| Theme | `theme` | `src/ui/theme.ts` | Windows / Light / Dark, in Settings (decision 0003). |
| Whisper on this PC | `whisper` (engine `local`) | `src-tauri/src/whisper.rs` | Shared by all apps: `%LOCALAPPDATA%\Whisper\bin` + `\models`, only what is missing is downloaded (decision 0004). |
| OpenAI API | engine `api`, `apiFallback` | `whisper.rs` | One key for all apps: Credential Manager service `Whisper`, user `openai-api-key` (`platform::api_key`; the old `Feedback` entry is moved). |
