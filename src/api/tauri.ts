// The real backend: Tauri commands in src-tauri/src/lib.rs.
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  getCurrentWindow,
  currentMonitor,
  LogicalPosition,
  LogicalSize,
} from "@tauri-apps/api/window";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import type { Backend, Notice, UpdateProgress } from "./types";

let dragIcon: Promise<string> | null = null;

export const tauriBackend: Backend = {
  listProjects: () => invoke("list_projects"),
  projectSummaries: () => invoke("project_summaries"),
  createProject: (name, icon) => invoke("create_project", { name, icon }),
  updateProject: (id, patch) => invoke("update_project", { id, patch }),
  listItems: (projectId) => invoke("list_items", { projectId }),
  addNote: (projectId, text, attachmentIds) =>
    invoke("add_note", { projectId, text, attachmentIds }),
  updateNote: (id, text) => invoke("update_note", { id, text }),
  deleteNotes: (ids) => invoke("delete_notes", { ids }),
  saveAttachment: async (file) =>
    invoke("save_attachment", new Uint8Array(await file.arrayBuffer()), {
      headers: { "x-name": encodeURIComponent(file.name || "pasted.png") },
    }),
  discardAttachment: (id) => invoke("discard_attachment", { id }),
  saveMarkup: async (id, strokes, image) => {
    const json = new TextEncoder().encode(strokes);
    const img = image
      ? new Uint8Array(await image.arrayBuffer())
      : new Uint8Array();
    const body = new Uint8Array(4 + json.length + img.length);
    new DataView(body.buffer).setUint32(0, json.length, true);
    body.set(json, 4);
    body.set(img, 4 + json.length);
    return invoke("save_markup", body, { headers: { "x-id": id } });
  },
  markupSource: async (id) => {
    const buf = new Uint8Array(
      await invoke<ArrayBuffer>("markup_source", { id }),
    );
    const n = new DataView(buf.buffer, buf.byteOffset).getUint32(0, true);
    return {
      strokes: new TextDecoder().decode(buf.subarray(4, 4 + n)),
      image: new Blob([buf.subarray(4 + n)]),
    };
  },
  transcribeAgain: (id) => invoke("prompt_transcribe_again", { id }),
  transcribeAgainStatus: () => invoke("transcribe_again_status"),
  saveAttachmentCopy: (id) => invoke("save_attachment_copy", { id }),
  promptPlan: (projectId) => invoke("prompt_plan", { projectId }),
  buildPrompt: (projectId) => invoke("build_prompt", { projectId }),
  listPrompts: () => invoke("list_prompts"),
  copyPrompt: (id) => invoke("copy_prompt", { id }),
  copyFiles: (paths) => invoke("copy_files", { paths }),
  setPromptPinned: (id, pinned) => invoke("set_prompt_pinned", { id, pinned }),
  deletePrompt: (id) => invoke("delete_prompt", { id }),
  voice: {
    start: (projectId) => invoke("voice_start", { projectId }),
    status: () => invoke("voice_status"),
    pause: (paused) => invoke("voice_pause", { paused }),
    addCapture: (attachmentId) => invoke("voice_add_capture", { attachmentId }),
    removeCapture: (attachmentId) =>
      invoke("voice_remove_capture", { attachmentId }),
    stop: () => invoke("voice_stop"),
    useLive: () => invoke("voice_use_live"),
    discard: () => invoke("voice_discard"),
    save: () => invoke("voice_save"),
    setProject: (projectId) => invoke("voice_set_project", { projectId }),
    captureClipboard: () => invoke("voice_capture_clipboard"),
  },
  transcriptionInfo: (model) => invoke("transcription_info", { model }),
  whisperDownload: (model) => invoke("whisper_download", { model }),
  setApiKey: (key) => invoke("set_api_key", { key }),
  getSettings: () => invoke("get_settings"),
  saveSettings: (value) => invoke("save_settings", { value }),
  copyText: (text) => writeText(text),
  openPath: (path) => openPath(path),
  revealPath: (path) => revealItemInDir(path),
  startDrag: async (paths) => {
    dragIcon ??= invoke<string>("drag_icon_path");
    await startDrag({ item: paths, icon: await dragIcon });
  },
  fileUrl: (path) => convertFileSrc(path),
  on: (event, f) => void listen(event, (e) => f(e.payload as never)),
  pill: {
    fit: async (width, height, grow) => {
      const w = getCurrentWindow();
      const k = await w.scaleFactor();
      const pos = (await w.outerPosition()).toLogical(k);
      const size = (await w.outerSize()).toLogical(k);
      const x = Math.round(pos.x + size.width / 2 - width / 2);
      const y = grow === "up" ? pos.y + size.height - height : pos.y;
      await w.setSize(new LogicalSize(width, height));
      await w.setPosition(new LogicalPosition(x, y));
    },
    inTopHalf: async () => {
      const w = getCurrentWindow();
      const m = await currentMonitor();
      if (!m) return true;
      const pos = await w.outerPosition();
      return pos.y - m.position.y < m.size.height / 2;
    },
    drag: () => void getCurrentWindow().startDragging(),
  },
  window: {
    minimize: () => void getCurrentWindow().minimize(),
    toggleMaximize: () => void getCurrentWindow().toggleMaximize(),
    close: () => void getCurrentWindow().close(),
    startDragging: () => void getCurrentWindow().startDragging(),
  },
  update: {
    status: () => invoke("update_status"),
    check: () => invoke("update_check"),
    start: () => invoke("update_start"),
    cancel: () => invoke("update_cancel"),
    dismiss: () => invoke("update_dismiss"),
    ready: () => invoke("app_ready"),
    onProgress: (f) =>
      void listen<UpdateProgress>("update-progress", (e) => f(e.payload)),
    onFailed: (f) => void listen<Notice>("update-failed", (e) => f(e.payload)),
    onCancelled: (f) => void listen("update-cancelled", () => f()),
  },
};
