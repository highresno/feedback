// Updates from main (decision 0001): checks every 15 s, builds on this PC, restarts. State for the round button.
import { useSyncExternalStore } from "react";
import { api } from "../../api";
import type { Change, Notice, UpdateProgress, UpdateStatus } from "../../api";
import { getState, hasUnsaved } from "../../state/store";
import { closeToast, toast } from "../../state/actions";
import { L } from "../../ui/labels";
import { voiceOpen } from "../voice/voice";

export interface UpdState {
  status: UpdateStatus | null;
  pop: boolean;
  dot: boolean;
  checking: boolean;
  progress: UpdateProgress | null;
  target: Change | null;
  notice: Notice | null;
  showLog: boolean;
  histOpen: boolean;
  unsavedAsk: boolean;
}

let u: UpdState = {
  status: null,
  pop: false,
  dot: false,
  checking: false,
  progress: null,
  target: null,
  notice: null,
  showLog: false,
  histOpen: false,
  unsavedAsk: false,
};
const listeners = new Set<() => void>();
function set(p: Partial<UpdState>) {
  u = { ...u, ...p };
  listeners.forEach((l) => l());
}
export const useUpdates = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => u,
  );

export const short = (h: string) => h.slice(0, 7);

let seenTop = "";
let autoTimer = 0;

function apply(status: UpdateStatus) {
  set({ status, notice: u.notice ?? status.notice });
  const top = status.pending[0]?.hash ?? "";
  if (!top || top === seenTop || u.progress) return;
  seenTop = top;
  if (status.bad.includes(top)) return;
  const msg = status.pending[0].message;
  if (
    getState().settings?.autoUpdate &&
    !hasUnsaved(getState()) &&
    !voiceOpen()
  ) {
    toast({
      title: L.updates.autoIn,
      body: msg,
      actions: [{ label: L.updates.stop, run: stopAuto }],
    });
    autoTimer = window.setTimeout(() => {
      closeToast();
      void start(true);
    }, 3000);
  } else {
    set({ dot: true });
    toast({
      title: L.updates.newVersion,
      body: msg,
      actions: [
        {
          label: L.updates.view,
          run: () => (closeToast(), set({ pop: true, dot: false })),
        },
        { label: L.updates.notNow, run: closeToast },
      ],
    });
  }
}

function stopAuto() {
  clearTimeout(autoTimer);
  closeToast();
  set({ dot: true });
}

export async function initUpdates() {
  api.update.onProgress((p) => set({ progress: p }));
  api.update.onFailed((n) =>
    set({ progress: null, target: null, notice: n, pop: true }),
  );
  api.update.onCancelled(() => {
    set({ progress: null, target: null, pop: false });
    toast({
      title: L.updates.cancelled,
      body: L.updates.cancelledBody(short(u.status?.installed.hash ?? "")),
    });
  });
  const status = await api.update.status();
  // A pending notice from the last run (a crash rollback) opens the popover
  set({ status, notice: status.notice, pop: !!status.notice });
  // The window loaded, so this version is healthy
  await api.update.ready();
  if (!status.enabled) return;
  const poll = async () => {
    try {
      apply(await api.update.check());
    } catch {
      /* offline: the popover shows it on a manual check */
    }
  };
  void poll();
  window.setInterval(poll, 15_000);
}

export async function checkNow() {
  set({ checking: true });
  try {
    const s = await api.update.check();
    set({ status: s, notice: s.notice });
  } catch {
    set({ notice: { kind: "offline", hash: "", message: "", log: null } });
  }
  set({ checking: false });
}

/** Starts the update. With unsaved work it asks first (unless confirmed). */
export async function start(quiet = false, confirmed = false) {
  const s = u.status;
  if (!s || !s.pending.length || u.progress) return;
  // A voice session cannot survive a restart
  if (voiceOpen()) {
    toast({ title: L.updates.waiting, body: L.updates.finishVoice });
    return;
  }
  if (hasUnsaved(getState()) && !confirmed) {
    if (quiet) {
      toast({
        title: L.updates.waiting,
        body: s.pending[0].message,
        actions: [
          {
            label: L.updates.saveAndUpdate,
            run: () => (closeToast(), void start(false, true)),
          },
          { label: L.updates.notNow, run: closeToast },
        ],
      });
      return;
    }
    set({ unsavedAsk: true });
    return;
  }
  // Drafts and attachments are already kept in local storage, so they come back after the restart
  set({
    unsavedAsk: false,
    notice: null,
    dot: false,
    pop: !quiet,
    target: s.pending[0],
    progress: { step: "fetch", index: 0, total: 4, pct: 0, detail: "" },
  });
  await api.update.start();
}

export const cancel = () => void api.update.cancel();
export const togglePop = () => set({ pop: !u.pop, dot: u.pop ? u.dot : false });
export const closePop = () => u.pop && set({ pop: false });
export const toggleHist = () => set({ histOpen: !u.histOpen });
export const toggleLog = () => set({ showLog: !u.showLog });
export const answerUnsaved = (yes: boolean) =>
  yes ? void start(false, true) : set({ unsavedAsk: false });
export async function dismiss() {
  set({ notice: null, showLog: false });
  await api.update.dismiss();
}
export const notNow = () => set({ pop: false });
