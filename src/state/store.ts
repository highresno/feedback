// The one app state. Components read it with useStore(); actions change it and talk to the backend.
import { useSyncExternalStore } from "react";
import type {
  Attachment,
  Item,
  Plan,
  Project,
  ProjectSummary,
  Prompt,
  Settings,
} from "../api";

export type Dialog =
  | { kind: "newProject" }
  | { kind: "rename"; projectId: string }
  | { kind: "icon"; projectId: string }
  | { kind: "build"; plan: Plan; images: number; files: number }
  | { kind: "delNote"; id: string }
  | { kind: "delMany"; ids: string[] }
  | { kind: "delPrompt"; id: string }
  /** Delete all prompts shown in Prompts (the project filter, or all projects) */
  | { kind: "delAll"; projectId: string | null }
  | { kind: "settings" }
  | { kind: "viewer"; src: string; locked: boolean };

export interface ToastAction {
  label: string;
  run: () => void;
}
export interface Toast {
  title: string;
  body?: string;
  actions?: ToastAction[];
}

export type Menu =
  | { kind: "note"; id: string; x: number; y: number }
  | { kind: "project"; id: string; x: number; y: number };

export interface State {
  ready: boolean;
  view: "chat" | "prompts";
  projects: Project[];
  summaries: Record<string, ProjectSummary>;
  projectId: string | null;
  items: Item[];
  prompts: Prompt[];
  settings: Settings | null;
  drafts: Record<string, string>;
  pending: Record<string, Attachment[]>;
  query: string;
  editing: string | null;
  selected: string[];
  anchor: string | null;
  showOlder: boolean;
  openGroups: string[];
  showArchived: boolean;
  promptFilter: string | null;
  promptSel: string | null;
  promptDetail: boolean;
  filterOpen: boolean;
  dialog: Dialog | null;
  toast: Toast | null;
  menu: Menu | null;
  sideHidden: boolean;
}

const DRAFTS = "feedback-drafts";
const PENDING = "feedback-pending";

let state: State = {
  ready: false,
  view: "chat",
  projects: [],
  summaries: {},
  projectId: localStorage.getItem("feedback-project"),
  items: [],
  prompts: [],
  settings: null,
  drafts: JSON.parse(localStorage.getItem(DRAFTS) || "{}"),
  // Unsent text and attachments survive a restart (and an update)
  pending: JSON.parse(localStorage.getItem(PENDING) || "{}"),
  query: "",
  editing: null,
  selected: [],
  anchor: null,
  showOlder: false,
  openGroups: [],
  showArchived: false,
  promptFilter: null,
  promptSel: null,
  promptDetail: false,
  filterOpen: false,
  dialog: null,
  toast: null,
  menu: null,
  sideHidden: false,
};

const listeners = new Set<() => void>();

export const getState = () => state;

export function setState(
  patch: Partial<State> | ((s: State) => Partial<State>),
) {
  const p = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...p };
  if ("drafts" in p) localStorage.setItem(DRAFTS, JSON.stringify(state.drafts));
  if ("pending" in p)
    localStorage.setItem(PENDING, JSON.stringify(state.pending));
  if ("projectId" in p && state.projectId)
    localStorage.setItem("feedback-project", state.projectId);
  listeners.forEach((l) => l());
}

export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pick(state),
  );
}

// ---------- derived ----------

export const currentProject = (s: State) =>
  s.projects.find((p) => p.id === s.projectId) ?? null;
export const activeNotes = (s: State) =>
  s.items.filter((i) => i.kind === "note" && !i.usedBy);
export const hasUnsaved = (s: State) =>
  Object.values(s.drafts).some((v) => v.trim()) ||
  Object.values(s.pending).some((a) => a.length > 0);
