# Components

Check here before building UI. Reuse these; add a row when you add a shared piece. Styles are the approved prototype CSS in `src/ui/styles.css` (do not restyle there), additions go in `src/ui/app.css`.

## Building blocks

| Piece | Where | Use it for |
| --- | --- | --- |
| `Icon` | `src/ui/Icon.tsx` | Every UI icon (Lucide outline, 1.5px). Add new paths to the map. Project icons are Tabler, see `Avatar`. |
| `L` (labels) | `src/ui/labels.ts` | Every visible text. Never write UI text in a component. |
| `setTheme` | `src/ui/theme.ts` | Windows / Light / Dark. Called from Settings. |
| `Avatar` | `src/features/shared/Avatar.tsx` | Project icon tile (Tabler icon or initials). |
| `Dialog` | `src/features/shared/Dialog.tsx` | Scrim + dialog box. `onSubmit` makes it a form, `sticky` ignores scrim clicks, `wide` for big content. |
| `Confirm` | `src/features/shared/Layers.tsx` | Delete questions (danger button). |
| `Toast` / `toast()` | `src/features/shared/Toast.tsx`, `src/state/actions.ts` | Short feedback after an action, with up to two buttons. |
| `ContextMenu` | `src/features/shared/ContextMenu.tsx` | Right-click menus for notes and projects (`state.menu`). |
| `WindowControls` | `src/features/shared/WindowControls.tsx` | Minimize, maximize, close (no system title bar). |
| `Layers` | `src/features/shared/Layers.tsx` | The open dialog (`state.dialog`), menus, toast, update overlays. Add new dialogs to its switch. |

## Features

| Piece | Where | Notes |
| --- | --- | --- |
| `Sidebar` | `src/features/sidebar/Sidebar.tsx` | Projects, Archived, Prompts, Settings. |
| `ChatView`, `Composer`, `SelectionBar` | `src/features/chat/ChatView.tsx` | Header, composer (Enter sends, Shift+Enter new line), multi-select bar. |
| `Feed` | `src/features/chat/Feed.tsx` | Day separators, collapsed used notes, prompt links (drag out). |
| `NoteBubble`, `NoteText` | `src/features/chat/NoteBubble.tsx` | One note; `NoteText` renders "- " and "1. " lists. |
| `SearchBox` | `src/features/chat/SearchBox.tsx` | Ctrl+Space, open project only. |
| `PromptsView` | `src/features/prompts/PromptsView.tsx` | List with the one-line project filter. |
| `PromptDetail`, `FileCard` | `src/features/prompts/` | Detail pane; the draggable prompt file. |
| `TranscribeAgain` | `src/features/prompts/TranscribeAgain.tsx` | Button with progress for voice prompts that still have their recording. |
| `MarkupEditor`, `openMarkup()` | `src/features/markup/MarkupEditor.tsx` | Draw on an image attachment. Rendered once in `App`; open it with the attachment id and an `onSaved` callback. |
| `BuildDialog` | `src/features/build/BuildDialog.tsx` | Preview from `promptPlan`, then build. |
| `NewProjectDialog`, `RenameDialog`, `IconDialog` | `src/features/projects/ProjectDialogs.tsx` | `IconPicker` lives here too. |
| `SettingsDialog` | `src/features/settings/SettingsDialog.tsx` | Prompt folder, theme, recording shortcut (`ShortcutField`), start with Windows, transcription. |
| `VoiceOverlay` | `src/features/voice/VoiceOverlay.tsx` | Recording, Transcribing, Review. State and polling in `voice.ts`. |
| `RecordPill` | `src/features/voice/RecordPill.tsx` | The pill window (`index.html#pill`). Sizes its window to its content via `api.pill.fit`. |
| `UpdateButton`, `UpdateLayers` | `src/features/updates/UpdateButton.tsx` | Standard round update button and popover. Logic in `updates.ts`. |

## State and helpers

| Piece | Where | Notes |
| --- | --- | --- |
| `useStore`, `setState` | `src/state/store.ts` | One app state. Select small values; never return a new array or object from a selector. |
| actions | `src/state/actions.ts` | Everything the user can do. `attempt()` wraps backend calls and shows errors. |
| `api` | `src/api/index.ts` | The backend: Tauri in the app, `mock.ts` in a plain browser. |
| `fileUrl` | `src/api/index.ts` | Local files as image URLs. |
| format helpers | `src/lib/format.ts` | Times, day labels, sizes, plurals, days left. |
| list helpers | `src/lib/lists.ts` | List parsing and Shift+Enter list continuation. |
| icon search | `src/lib/iconSearch.ts` | Tabler names, search, icon from a project name. |
