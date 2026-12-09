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
| Delete | `deletePrompt` | `prompts.rs` | Notes become active again; a voice prompt also removes its voice card. |
| Voice session | `voiceSession` | (step 2) | A recording. Becomes its own prompt. Not: dictation. |
| Recording / Review | `voiceOverlay` | (step 2) | Full-window blurred view. |
| Voice session (card) | `item.kind = voice` | `db.rs` | Grey chat item that links to its prompt. Draggable. |
| Paste or drop screenshots | `dropzone` | (step 2) | |
| screenshot | `capture` | (step 2) | Stamped with its timecode. Not: snapshot. |
| 00:12 | `timecodeMs` | (step 2) | Time since the session started. Not: timestamp. |
| Live transcript | `liveTranscript` | (step 2) | |
| Whisper transcript | `finalTranscript` | (step 2) | |
| (no label) | `segment` | (step 2) | One sentence with its start timecode. |
| Mark up | `markup` | (step 4) | Red/green pen, arrow, box, circle, text, eraser. Not: annotation. |
| Record from any app | `recordShortcut` | `settings.rs` | Global shortcut, default Ctrl+Alt+R (step 3). |
| (recording pill) | `recordPill` | (step 3) | Small movable pill while recording from another app. |
| Updates | `updater` | `src-tauri/src/updater.rs`, `src/features/updates/` | Only `main` (decision 0001). No channels in the UI. |
| Theme | `theme` | `src/ui/theme.ts` | Windows / Light / Dark, in Settings (decision 0003). |
