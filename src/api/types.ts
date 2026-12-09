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
  path: string;
  bytes: number;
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
  saveAttachmentCopy(id: string): Promise<string>;
  promptPlan(projectId: string): Promise<Plan>;
  buildPrompt(projectId: string): Promise<Prompt>;
  listPrompts(): Promise<Prompt[]>;
  copyPrompt(id: string): Promise<void>;
  copyFiles(paths: string[]): Promise<void>;
  setPromptPinned(id: string, pinned: boolean): Promise<Prompt>;
  deletePrompt(id: string): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSettings(s: Settings): Promise<Settings>;
  copyText(text: string): Promise<void>;
  openPath(path: string): Promise<void>;
  revealPath(path: string): Promise<void>;
  startDrag(paths: string[]): Promise<void>;
  fileUrl(path: string): string;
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
