// The voice session in the UI: starts it, polls the backend while it is open, adds captures, saves.
import { useSyncExternalStore } from "react";
import { api } from "../../api";
import type { VoiceStatus } from "../../api";
import { getState } from "../../state/store";
import {
  attempt,
  openPrompt,
  refresh,
  toast,
  closeToast,
} from "../../state/actions";
import { L } from "../../ui/labels";

export type Confirm =
  | { kind: "discard" }
  | { kind: "remove"; id: string }
  | null;

interface VoiceUi {
  status: VoiceStatus | null;
  /** Recent loudness values for the waveform, newest last */
  levels: number[];
  confirm: Confirm;
  saving: boolean;
}

let ui: VoiceUi = { status: null, levels: [], confirm: null, saving: false };
const listeners = new Set<() => void>();
function set(p: Partial<VoiceUi>) {
  ui = { ...ui, ...p };
  listeners.forEach((l) => l());
}
export const useVoice = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => ui,
  );
export const voiceOpen = () => !!ui.status?.active;
export const voiceStatus = () => ui.status;

const BARS = 24;
let timer = 0;

async function poll() {
  try {
    const s = await api.voice.status();
    if (!s.active) return stopPolling(null);
    const levels =
      s.phase === "recording"
        ? [...ui.levels, s.paused ? 0 : s.level].slice(-BARS)
        : ui.levels;
    set({ status: s, levels });
  } catch {
    /* keep polling */
  }
}

function stopPolling(status: VoiceStatus | null) {
  clearInterval(timer);
  timer = 0;
  set({ status, levels: [], confirm: null, saving: false });
}

export async function startVoice() {
  const pid = getState().projectId;
  if (!pid || ui.status?.active) return;
  const s = await attempt(() => api.voice.start(pid));
  if (!s) return;
  set({ status: s, levels: [] });
  clearInterval(timer);
  timer = window.setInterval(poll, 150);
}

/** Fetches the session again now (after a markup, for example). */
export const refreshStatus = () => poll();

export const pause = (p: boolean) =>
  void attempt(() => api.voice.pause(p)).then(poll);
export const stop = () => void attempt(() => api.voice.stop()).then(poll);
export const useLive = () => void attempt(() => api.voice.useLive()).then(poll);
export const ask = (c: Confirm) => {
  // Pause while the discard question is open, like the prototype
  if (
    c?.kind === "discard" &&
    ui.status?.phase === "recording" &&
    !ui.status.paused
  )
    pause(true);
  set({ confirm: c });
};

export async function discard() {
  await attempt(() => api.voice.discard());
  stopPolling(null);
}

export async function removeCapture(id: string) {
  set({ confirm: null });
  await attempt(() => api.voice.removeCapture(id));
  await poll();
}

/** Ctrl+V or drop while recording: each file is saved, then stamped with the current timecode. */
export async function addCaptures(files: File[], pasted = false) {
  if (ui.status?.phase !== "recording") return;
  // A pasted screenshot may already have been added when it was copied (Win+Shift+S)
  if (
    pasted &&
    files.every((f) => f.type.startsWith("image/")) &&
    (await api.voice.captureClipboard().catch(() => false))
  )
    return void (await poll());
  for (const f of files) {
    const a = await attempt(() => api.saveAttachment(f));
    if (a) await attempt(() => api.voice.addCapture(a.id));
  }
  await poll();
}

export async function save() {
  set({ saving: true });
  const r = await attempt(() => api.voice.save());
  if (!r) return set({ saving: false });
  stopPolling(null);
  await refresh();
  const open = { label: L.toast.open, run: () => openPrompt(r.id) };
  if (r.media.length)
    toast({
      title: L.toast.zipCopied,
      body: L.toast.zipCopiedBody(r.name),
      actions: [
        { label: L.toast.showFolder, run: () => void api.revealPath(r.path) },
        open,
      ],
    });
  else
    toast({
      title: L.toast.promptCopied,
      body: L.toast.promptCopiedBody(r.name),
      actions: [open, { label: L.toast.dismiss, run: closeToast }],
    });
}

// A session started elsewhere (the shortcut, the pill) or left open by a reload is picked up
export async function resumeVoice() {
  const s = await api.voice.status().catch(() => null);
  if (s?.active) {
    set({ status: s });
    if (!timer) timer = window.setInterval(poll, 150);
  } else if (timer) stopPolling(null);
}

/** The window's side of the record shortcut and the pill. */
export function initVoiceEvents() {
  // The shortcut was pressed while Feedback was in front: record here, in the open project
  api.on("voice-start", () => {
    if (!getState().dialog) void startVoice();
  });
  api.on("voice-changed", () => void resumeVoice());
  api.on("prompts-changed", () => void refresh());
}
