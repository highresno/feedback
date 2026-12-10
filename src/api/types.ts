// Shapes returned by the Rust core (src-tauri/src/db.rs). Field names are camelCase on both sides.

export interface Project {
  id: string;
  name: string;
  icon: string | null;
  archived: boolean;
  createdAt: number;
}

export interface ProjectSummary {
  projectId: string;
  activeCount: number;
  lastAt: number | null;
  lastText: string | null;
  lastKind: string | null;
}

export interface Attachment {
  id: string;
  kind: "image" | "file";
  fileName: string;
  /** The marked-up copy when the image was drawn on */
  path: string;
  bytes: number;
  /** The original image when it was marked up */
  basePath: string | null;
  /** Markup strokes (JSON), to edit the drawing again */
  strokes: string | null;
}

export interface Item {
  id: string;
  projectId: string;
  kind: "note" | "voice";
  text: string;
  createdAt: number;
  usedBy: string | null;
  attachments: Attachment[];
  voiceMs: number | null;
  voiceCaptures: number | null;
}

export interface MediaEntry {
  name: string;
  src: string;
  kind: "image" | "file";
}

export interface Prompt {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  kind: "text" | "zip" | "voice";
  createdAt: number;
  pinned: boolean;
  path: string;
  markdown: string;
  media: MediaEntry[];
  noteCount: number;
  durationMs: number | null;
  /** Size of the saved file */
  bytes: number;
  /** Voice prompt whose recording is still kept (Transcribe again) */
  hasAudio: boolean;
}

export interface Plan {
  name: string;
  kind: "text" | "zip";
  noteCount: number;
  mediaCount: number;
  noteIds: string[];
  markdown: string;
}

export interface Settings {
  promptFolder: string;
  theme: "system" | "light" | "dark";
  recordShortcut: string;
  engine: "local" | "api";
  model: string;
  language: string;
  apiFallback: boolean;
  autoUpdate: boolean;
  startWithWindows: boolean;
}

export interface Change {
  hash: string;
  message: string;
  time: number;
}

export interface HistoryEntry {
  time: number;
  hash: string;
  messages: string[];
}

export interface Notice {
  kind: "crash" | "build" | "offline";
  hash: string;
  message: string;
  log: string | null;
}

export interface UpdateStatus {
  enabled: boolean;
  installed: Change;
  pending: Change[];
  history: HistoryEntry[];
  bad: string[];
  checkedAt: number | null;
  notice: Notice | null;
  running: boolean;
}

export interface UpdateProgress {
  step: "fetch" | "build" | "test" | "restart";
  index: number;
  total: number;
  pct: number;
  detail: string;
}

export interface Segment {
  startMs: number;
  text: string;
}

export interface Capture {
  attachmentId: string;
  ms: number;
  kind: "image" | "file";
  fileName: string;
  path: string;
  marked: boolean;
}

export interface DownloadState {
  running: boolean;
  pct: number;
  detail: string;
  error: string | null;
}

export interface VoiceStatus {
  active: boolean;
  projectId: string;
  startedAt: number;
  /** "app": the overlay in the window; "pill": started with the shortcut from another app */
  origin: "" | "app" | "pill";
  phase: "" | "recording" | "transcribing" | "review";
  paused: boolean;
  elapsedMs: number;
  level: number;
  /** The microphone has given no signal for a while (muted or off) */
  noSound: boolean;
  live: Segment[];
  captures: Capture[];
  download: DownloadState;
  whisperReady: boolean;
  progress: { pct: number; detail: string };
  segments: Segment[];
  source: "" | "whisper" | "api" | "live";
  notice: string | null;
}

export interface TranscriptionInfo {
  whisperReady: boolean;
  download: DownloadState;
  hasApiKey: boolean;
}

export interface ProjectPatch {
  name?: string;
  icon?: string | null;
  archived?: boolean;
}

/** Everything the UI needs from the backend. Implemented by tauri.ts (the app) and mock.ts (browser preview). */
export interface Backend {
  listProjects(): Promise<Project[]>;
  projectSummaries(): Promise<ProjectSummary[]>;
  createProject(name: string, icon: string | null): Promise<Project>;
  updateProject(id: string, patch: ProjectPatch): Promise<Project>;
  listItems(projectId: string): Promise<Item[]>;
  addNote(
    projectId: string,
    text: string,
    attachmentIds: string[],
  ): Promise<Item>;
  updateNote(id: string, text: string): Promise<Item>;
  deleteNotes(ids: string[]): Promise<number>;
  saveAttachment(file: File): Promise<Attachment>;
  discardAttachment(id: string): Promise<void>;
  /** Saves a drawing on an image. No strokes (image null) puts the original back. */
  saveMarkup(
    id: string,
    strokes: string,
    image: Blob | null,
  ): Promise<Attachment>;
  /** The original image and its strokes, for the markup editor */
  markupSource(id: string): Promise<{ image: Blob; strokes: string }>;
  transcribeAgain(promptId: string): Promise<void>;
  transcribeAgainStatus(): Promise<TranscribeAgain>;
  saveAttachmentCopy(id: string): Promise<string>;
  promptPlan(projectId: string): Promise<Plan>;
  buildPrompt(projectId: string): Promise<Prompt>;
  listPrompts(): Promise<Prompt[]>;
  copyPrompt(id: string): Promise<void>;
  copyFiles(paths: string[]): Promise<void>;
  setPromptPinned(id: string, pinned: boolean): Promise<Prompt>;
  deletePrompt(id: string): Promise<void>;
  voice: {
    start(projectId: string): Promise<VoiceStatus>;
    status(): Promise<VoiceStatus>;
    pause(paused: boolean): Promise<void>;
    addCapture(attachmentId: string): Promise<Capture>;
    removeCapture(attachmentId: string): Promise<void>;
    stop(): Promise<void>;
    useLive(): Promise<void>;
    discard(): Promise<void>;
    save(): Promise<Prompt>;
    setProject(projectId: string): Promise<void>;
    /** Ctrl+V of an image: true when the backend took it from the clipboard itself */
    captureClipboard(): Promise<boolean>;
  };
  transcriptionInfo(model: string): Promise<TranscriptionInfo>;
  whisperDownload(model: string): Promise<void>;
  setApiKey(key: string): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<Settings>;
  copyText(text: string): Promise<void>;
  openPath(path: string): Promise<void>;
  revealPath(path: string): Promise<void>;
  startDrag(paths: string[]): Promise<void>;
  fileUrl(path: string): string;
  /** Backend events: voice-start, voice-changed, voice-capture, prompts-changed, pill-done */
  on<T = unknown>(event: string, f: (payload: T) => void): void;
  /** The recording pill's own window */
  pill: {
    /** Resizes around the window's centre; "up" keeps the bottom edge in place */
    fit(width: number, height: number, grow: "down" | "up"): Promise<void>;
    /** True when the pill sits in the top half of its screen */
    inTopHalf(): Promise<boolean>;
    drag(): void;
  };
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    startDragging(): void;
  };
  update: {
    status(): Promise<UpdateStatus>;
    check(): Promise<UpdateStatus>;
    start(): Promise<void>;
    cancel(): Promise<void>;
    dismiss(): Promise<void>;
    ready(): Promise<void>;
    onProgress(f: (p: UpdateProgress) => void): void;
    onFailed(f: (n: Notice) => void): void;
    onCancelled(f: () => void): void;
  };
}

export interface TranscribeAgain {
  promptId: string;
  running: boolean;
  progress: { pct: number; detail: string };
  error: string | null;
}
