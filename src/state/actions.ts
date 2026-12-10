// Everything the user can do. Each action updates the state and calls the backend.
import { api } from "../api";
import type { Attachment, Prompt, Settings } from "../api";
import { L } from "../ui/labels";
import { setTheme } from "../ui/theme";
import { daysLeft } from "../lib/format";
import {
  activeNotes,
  currentProject,
  getState,
  setState,
  type Dialog,
  type Toast,
} from "./store";

// ---------- toast and errors ----------

let toastTimer = 0;
export function toast(t: Toast, ms?: number) {
  clearTimeout(toastTimer);
  setState({ toast: t });
  toastTimer = window.setTimeout(
    () => setState({ toast: null }),
    ms ?? (t.actions ? 9000 : 4500),
  );
}
export const closeToast = () => setState({ toast: null });

/** Runs a backend call and shows a toast if it fails. */
export async function attempt<T>(f: () => Promise<T>): Promise<T | undefined> {
  try {
    return await f();
  } catch (e) {
    toast({ title: L.toast.error, body: String(e) });
    return undefined;
  }
}

export const openDialog = (d: Dialog) => setState({ dialog: d, menu: null });
export const closeDialog = () => setState({ dialog: null });

// ---------- loading ----------

export async function loadAll() {
  const [projects, summaries, prompts, settings] = await Promise.all([
    api.listProjects(),
    api.projectSummaries(),
    api.listPrompts(),
    api.getSettings(),
  ]);
  setTheme(settings.theme);
  const s = getState();
  const keep = projects.find((p) => p.id === s.projectId && !p.archived);
  const projectId =
    keep?.id ??
    projects.find((p) => !p.archived)?.id ??
    projects[0]?.id ??
    null;
  setState({
    projects,
    summaries: Object.fromEntries(summaries.map((x) => [x.projectId, x])),
    prompts,
    settings,
    projectId,
    ready: true,
  });
  if (projectId) await loadItems(projectId);
}

async function loadItems(projectId: string) {
  const items = await api.listItems(projectId);
  if (getState().projectId === projectId) setState({ items });
}

async function refreshSide() {
  const [projects, summaries, prompts] = await Promise.all([
    api.listProjects(),
    api.projectSummaries(),
    api.listPrompts(),
  ]);
  setState({
    projects,
    summaries: Object.fromEntries(summaries.map((x) => [x.projectId, x])),
    prompts,
  });
}

export async function refresh() {
  const id = getState().projectId;
  await Promise.all([refreshSide(), id ? loadItems(id) : Promise.resolve()]);
}

// ---------- projects ----------

export async function openProject(id: string) {
  setState({
    view: "chat",
    projectId: id,
    selected: [],
    editing: null,
    items: [],
    showOlder: false,
    openGroups: [],
  });
  await attempt(() => loadItems(id));
}

export async function createProject(name: string, icon: string | null) {
  const p = await api.createProject(name, icon);
  setState({ dialog: null });
  await refreshSide();
  await openProject(p.id);
}

export async function renameProject(id: string, name: string) {
  await api.updateProject(id, { name });
  setState({ dialog: null });
  await refreshSide();
}

export async function setProjectIcon(id: string, icon: string | null) {
  await attempt(() => api.updateProject(id, { icon }));
  setState({ dialog: null });
  await refreshSide();
}

export async function archiveProject(id: string, archived: boolean) {
  const p = await attempt(() => api.updateProject(id, { archived }));
  if (!p) return;
  await refreshSide();
  const s = getState();
  if (archived) {
    if (s.projectId === id) {
      const next = s.projects.find((x) => !x.archived);
      if (next) await openProject(next.id);
    }
    toast({
      title: L.toast.archived(p.name),
      body: L.toast.archivedBody,
      actions: [
        {
          label: L.toast.undo,
          run: () => void archiveProject(id, false).then(() => openProject(id)),
        },
      ],
    });
  } else {
    toast({ title: L.toast.back(p.name) }, 1800);
  }
}

// ---------- notes ----------

export function setDraft(text: string) {
  const id = getState().projectId;
  if (id) setState((s) => ({ drafts: { ...s.drafts, [id]: text } }));
}

export async function addFiles(files: File[]) {
  const id = getState().projectId;
  if (!id || !files.length) return;
  for (const f of files) {
    const a = await attempt(() => api.saveAttachment(f));
    if (a)
      setState((s) => ({
        pending: { ...s.pending, [id]: [...(s.pending[id] ?? []), a] },
      }));
  }
}

/** A composer image was marked up: show the new file. */
export function replacePending(a: Attachment) {
  const id = getState().projectId;
  if (!id) return;
  setState((s) => ({
    pending: {
      ...s.pending,
      [id]: (s.pending[id] ?? []).map((x) => (x.id === a.id ? a : x)),
    },
  }));
}

export async function removePending(attachmentId: string) {
  const id = getState().projectId;
  if (!id) return;
  setState((s) => ({
    pending: {
      ...s.pending,
      [id]: (s.pending[id] ?? []).filter((a) => a.id !== attachmentId),
    },
  }));
  await attempt(() => api.discardAttachment(attachmentId));
}

export async function sendNote() {
  const s = getState();
  const id = s.projectId;
  if (!id) return;
  const text = (s.drafts[id] ?? "").trim();
  const att = s.pending[id] ?? [];
  if (!text && !att.length) return;
  setState((x) => ({
    drafts: { ...x.drafts, [id]: "" },
    pending: { ...x.pending, [id]: [] },
  }));
  const it = await attempt(() =>
    api.addNote(
      id,
      text,
      att.map((a) => a.id),
    ),
  );
  if (!it) {
    // Give the text back so nothing is lost
    setState((x) => ({
      drafts: { ...x.drafts, [id]: text },
      pending: { ...x.pending, [id]: att },
    }));
    return;
  }
  await refresh();
}

export async function saveEdit(id: string, text: string) {
  const it = getState().items.find((x) => x.id === id);
  setState({ editing: null });
  if (
    !it ||
    (!text.trim() && !it.attachments.length) ||
    text.trim() === it.text
  )
    return;
  await attempt(() => api.updateNote(id, text.trim()));
  await refresh();
}

export async function deleteNotes(ids: string[]) {
  setState({ dialog: null, selected: [] });
  await attempt(() => api.deleteNotes(ids));
  await refresh();
}

export async function copyText(text: string, title: string = L.toast.copied) {
  await attempt(() => api.copyText(text));
  toast({ title }, 1400);
}

export function selectedText() {
  const s = getState();
  return s.items
    .filter((i) => s.selected.includes(i.id) && i.text)
    .map((i) => i.text)
    .join("\n\n");
}

export async function copySelected() {
  const n = getState().selected.length;
  await copyText(selectedText(), L.toast.copiedN(n));
  setState({ selected: [] });
}

/** Click, Shift-click (toggle) and Ctrl+Shift-click (range) on a note bubble. */
export function selectNote(
  id: string,
  mode: "toggle" | "range",
  order: string[],
) {
  const s = getState();
  if (mode === "range" && s.anchor) {
    const a = order.indexOf(s.anchor);
    const z = order.indexOf(id);
    if (a >= 0 && z >= 0) {
      const add = order
        .slice(Math.min(a, z), Math.max(a, z) + 1)
        .filter((x) => !s.selected.includes(x));
      setState({ selected: [...s.selected, ...add], anchor: id });
      return;
    }
  }
  setState({
    anchor: id,
    selected: s.selected.includes(id)
      ? s.selected.filter((x) => x !== id)
      : [...s.selected, id],
  });
}

export async function saveImage(attachmentId: string) {
  const path = await attempt(() => api.saveAttachmentCopy(attachmentId));
  if (path)
    toast(
      { title: L.toast.imageSaved, body: L.toast.imageSavedBody(path) },
      3000,
    );
}

export async function copyImage(src: string) {
  try {
    const blob = await (await fetch(src)).blob();
    const bm = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bm.width;
    c.height = bm.height;
    c.getContext("2d")!.drawImage(bm, 0, 0);
    const png = await new Promise<Blob>((res, rej) =>
      c.toBlob((b) => (b ? res(b) : rej()), "image/png"),
    );
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    toast({ title: L.toast.imageCopied }, 1400);
  } catch (e) {
    toast({ title: L.toast.error, body: String(e) });
  }
}

// ---------- prompts ----------

export async function openBuild() {
  const s = getState();
  const p = currentProject(s);
  if (!p) return;
  const plan = await attempt(() => api.promptPlan(p.id));
  if (!plan) return;
  const att = activeNotes(s).flatMap((n) => n.attachments);
  const images = att.filter((a) => a.kind === "image").length;
  openDialog({ kind: "build", plan, images, files: att.length - images });
}

export async function commitBuild() {
  const p = currentProject(getState());
  if (!p) return;
  setState({ dialog: null });
  const r = await attempt(() => api.buildPrompt(p.id));
  if (!r) return;
  await refresh();
  const open = { label: L.toast.open, run: () => openPrompt(r.id) };
  if (r.kind === "zip")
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

export function openPrompt(id: string) {
  const s = getState();
  const r = s.prompts.find((x) => x.id === id);
  setState({
    view: "prompts",
    promptSel: id,
    promptDetail: true,
    toast: null,
    promptFilter:
      r && s.promptFilter && s.promptFilter !== r.projectId
        ? null
        : s.promptFilter,
  });
}

export const isZip = (r: Prompt) =>
  r.kind === "zip" || (r.kind === "voice" && r.media.length > 0);

export async function copyPromptFile(r: Prompt) {
  await attempt(() => api.copyPrompt(r.id));
  toast(
    {
      title: isZip(r) ? L.toast.zipCopied : L.toast.promptCopied,
      body: r.name,
    },
    2200,
  );
}

export async function togglePin(r: Prompt) {
  const n = await attempt(() => api.setPromptPinned(r.id, !r.pinned));
  if (!n) return;
  await refreshSide();
  toast(
    n.pinned
      ? { title: L.toast.pinned, body: L.toast.pinnedBody(n.name) }
      : {
          title: L.toast.unpinned,
          body: L.toast.unpinnedBody(n.name, daysLeft(n.createdAt)),
        },
  );
}

export async function deletePrompt(id: string) {
  const r = getState().prompts.find((x) => x.id === id);
  setState({ dialog: null, promptDetail: false });
  if (!r) return;
  await attempt(() => api.deletePrompt(id));
  await refresh();
  toast({
    title: L.toast.promptDeleted,
    body: L.toast.promptDeletedBody(r.projectName),
  });
}

/** "Delete all": each prompt is deleted like a single one (notes become active again). */
export async function deletePrompts(ids: string[]) {
  setState({ dialog: null, promptDetail: false, promptSel: null });
  let n = 0;
  for (const id of ids)
    if (await attempt(() => api.deletePrompt(id).then(() => true))) n++;
  await refresh();
  toast({ title: L.toast.promptsDeleted(n), body: L.toast.promptsDeletedBody });
}

/** Drag the real prompt file (zip or .md) out of the app, into a chat or a folder. */
export function dragPrompt(r: Prompt) {
  void attempt(() => api.startDrag([r.path]));
}

// ---------- settings ----------

export async function saveSettings(patch: Partial<Settings>) {
  const cur = getState().settings;
  if (!cur) return;
  const next = { ...cur, ...patch };
  setState({ settings: next });
  if (patch.theme) setTheme(patch.theme);
  const saved = await attempt(() => api.saveSettings(next));
  // Refused (for example a shortcut another app uses): show what is really stored
  setState({ settings: saved ?? cur });
  if (!saved && patch.theme) setTheme(cur.theme);
}

export const toggleSide = () =>
  setState((s) => ({ sideHidden: !s.sideHidden }));
