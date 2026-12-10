// Fake backend for `npm run dev` in a plain browser. Nothing is saved; reload to start over.
// It copies what the Rust core does closely enough to try the UI. The real prompt text is made in src-tauri/src/prompts.rs.
import type {
  Attachment,
  Backend,
  Item,
  MediaEntry,
  Plan,
  Project,
  Prompt,
  Settings,
  UpdateStatus,
  Segment,
  TranscribeAgain,
  VoiceStatus,
} from "./types";
import { DAY, HOUR, MIN, hm, pad, ymd } from "../lib/format";

const uid = () => Math.random().toString(36).slice(2, 10);
const wait = <T>(v: T, ms = 60) =>
  new Promise<T>((r) => setTimeout(() => r(structuredClone(v)), ms));

function fakeShot(n: number, label: string): string {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 800;
  const g = c.getContext("2d")!;
  const hue = [255, 205, 20, 150, 320][n % 5];
  const rr = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  };
  g.fillStyle = "#141418";
  g.fillRect(0, 0, 1280, 800);
  g.fillStyle = "#1f1f25";
  g.fillRect(0, 0, 1280, 52);
  g.fillStyle = "#e9e9ef";
  g.font = "600 20px system-ui,sans-serif";
  g.fillText(label, 24, 34);
  g.fillStyle = "#1a1a1f";
  g.fillRect(0, 52, 250, 748);
  for (let i = 0; i < 9; i++) {
    g.fillStyle = i === 2 ? `hsl(${hue} 50% 30%)` : "#26262d";
    rr(16, 76 + i * 50, 218, 36, 8);
  }
  for (let i = 0; i < 3; i++) {
    g.fillStyle = "#202027";
    rr(280 + i * 325, 90, 300, 190, 14);
    g.fillStyle = `hsl(${hue + i * 25} 60% ${45 + i * 6}%)`;
    rr(300 + i * 325, 110, 120, 14, 7);
  }
  g.fillStyle = "#202027";
  rr(280, 310, 975, 450, 14);
  g.fillStyle = `hsl(${hue} 70% 65%)`;
  rr(1100, 700, 130, 40, 10);
  return c.toDataURL("image/jpeg", 0.82);
}

const now = Date.now();
const day0 = new Date();
day0.setHours(0, 0, 0, 0);
const t0 = day0.getTime();

const shot = (n: number, label: string): Attachment => {
  const src = fakeShot(n, label);
  return {
    id: uid(),
    kind: "image",
    fileName: "screenshot.png",
    path: src,
    bytes: Math.round(src.length * 0.75),
    basePath: null,
    strokes: null,
  };
};

const projects: Project[] = [
  {
    id: "p1",
    name: "Protonium",
    icon: "atom",
    archived: false,
    createdAt: t0 - 60 * DAY,
  },
  {
    id: "p2",
    name: "Photocraft",
    icon: "photo",
    archived: false,
    createdAt: t0 - 50 * DAY,
  },
  {
    id: "p3",
    name: "Feedback",
    icon: "message-circle",
    archived: false,
    createdAt: t0 - DAY,
  },
];

const note = (
  id: string,
  projectId: string,
  createdAt: number,
  text: string,
  attachments: Attachment[] = [],
): Item => ({
  id,
  projectId,
  kind: "note",
  text,
  createdAt,
  usedBy: null,
  attachments,
  voiceMs: null,
  voiceCaptures: null,
});

let items: Item[] = [
  note(
    "n1",
    "p1",
    t0 - 2 * DAY + 13 * HOUR + 52 * MIN,
    "Sketch-verktøyet mister siste strek hvis jeg slipper musa utenfor lerretet.",
  ),
  note(
    "n2",
    "p1",
    t0 - 2 * DAY + 14 * HOUR + 3 * MIN,
    "Inspector viser feil element etter at jeg har scrollet i workboardet.",
    [shot(4, "Inspector")],
  ),
  note(
    "n3",
    "p1",
    t0 - 2 * DAY + 14 * HOUR + 11 * MIN,
    "Ctrl+Z i tekstfeltet angrer hele skissen i stedet for teksten.",
  ),
  note(
    "n4",
    "p1",
    t0 - DAY + 16 * HOUR + 40 * MIN,
    "Eksportknappen gjør ingenting første gang man trykker. Andre gang funker det.",
  ),
  note(
    "n7",
    "p1",
    now - 38 * MIN,
    "Sidepanelet hopper når eksportdialogen lukkes. Sånn ser det ut:",
    [shot(1, "Export")],
  ),
  note(
    "n8",
    "p1",
    now - 12 * MIN,
    "Kan vi ha en snarvei for å bytte mellom rød og grønn penn i tekstmodus også?\n- rød fjerner\n- grønn legger til",
  ),
  note(
    "n5",
    "p2",
    t0 - 41 * DAY + 8 * HOUR + 50 * MIN,
    "Oppdateringsknappen må vise hva som er nytt, ikke bare hash.",
  ),
  note(
    "n6",
    "p2",
    t0 - 27 * DAY + 9 * HOUR + 58 * MIN,
    "Penselstørrelse med Ctrl + høyreklikk og dra, som i Photoshop.",
  ),
  note(
    "n9",
    "p2",
    t0 - 3 * DAY + 11 * HOUR,
    "Lagvinduet bør huske bredden sin mellom økter.",
  ),
];
let prompts: Prompt[] = [];
const pending = new Map<string, Attachment>();
let again: TranscribeAgain = {
  promptId: "",
  running: false,
  progress: { pct: 0, detail: "" },
  error: null,
};

let settings: Settings = {
  promptFolder: "C:\\Users\\Magnus\\Documents\\Feedback\\Prompts",
  theme: "system",
  recordShortcut: "Ctrl+Alt+R",
  engine: "local",
  model: "small",
  language: "no",
  apiFallback: false,
  autoUpdate: false,
  startWithWindows: true,
};

const promptName = (project: string, t: number) =>
  project
    .replace(/[\\/:*?"<>|]/g, "")
    .trim()
    .replace(/\s+/g, "-") +
  "_" +
  ymd(t) +
  "_" +
  hm(t).replace(":", "-");

function mediaFor(notes: Item[]): [string, MediaEntry][] {
  let n = 0;
  return notes.flatMap((it) =>
    it.attachments.map((a): [string, MediaEntry] => {
      n++;
      const name =
        "media/" + pad(n) + (a.kind === "image" ? ".png" : "_" + a.fileName);
      return [it.id, { name, src: a.path, kind: a.kind }];
    }),
  );
}

function markdown(
  name: string,
  project: string,
  notes: Item[],
  media: [string, MediaEntry][],
) {
  let md = `# ${name}\n\nProject: ${project}\nNotes: ${notes.length}`;
  if (notes.length)
    md += ` (${hm(notes[0].createdAt)} to ${hm(notes[notes.length - 1].createdAt)})`;
  if (media.length)
    md += `\nMedia: ${media.length} file${media.length === 1 ? "" : "s"} in media/, linked inline where they belong`;
  md += "\n\n---\n";
  let n = 0;
  for (const it of notes) {
    md += `\n**${ymd(it.createdAt)} ${hm(it.createdAt)}**\n${it.text}\n`;
    for (const [id, m] of media)
      if (id === it.id) {
        n++;
        md +=
          m.kind === "image"
            ? `![Image ${n}](${m.name})\n`
            : `[File ${n}: ${m.name.split("_").slice(1).join("_")}](${m.name})\n`;
      }
  }
  return md;
}

const active = (projectId: string) =>
  items
    .filter((i) => i.projectId === projectId && i.kind === "note" && !i.usedBy)
    .sort((a, b) => a.createdAt - b.createdAt);

function plan(projectId: string, t = Date.now()): Plan {
  const p = projects.find((x) => x.id === projectId)!;
  const notes = active(projectId);
  const media = mediaFor(notes);
  const name = promptName(p.name, t);
  return {
    name,
    kind: media.length ? "zip" : "text",
    noteCount: notes.length,
    mediaCount: media.length,
    noteIds: notes.map((n) => n.id),
    markdown: markdown(name, p.name, notes, media),
  };
}

function build(projectId: string, t = Date.now()): Prompt {
  const p = projects.find((x) => x.id === projectId)!;
  const pl = plan(projectId, t);
  const media = mediaFor(active(projectId)).map(([, m]) => m);
  const r: Prompt = {
    id: uid(),
    projectId,
    projectName: p.name,
    name: pl.name,
    kind: pl.kind,
    createdAt: t,
    pinned: false,
    path:
      settings.promptFolder +
      "\\" +
      pl.name +
      (pl.kind === "zip" ? ".zip" : ".md"),
    markdown: pl.markdown,
    media,
    noteCount: pl.noteCount,
    durationMs: null,
    bytes:
      pl.markdown.length +
      media.reduce((a, m) => a + Math.round(m.src.length * 0.75), 0),
    hasAudio: false,
  };
  for (const it of items) if (pl.noteIds.includes(it.id)) it.usedBy = r.id;
  prompts.unshift(r);
  return r;
}

// Seed prompts like the prototype: one zip in Protonium, one text and one pinned in Photocraft
{
  const hold = items.filter(
    (i) => !["n1", "n2", "n3"].includes(i.id) && i.projectId === "p1",
  );
  hold.forEach((i) => (i.usedBy = "hold"));
  build("p1", t0 - 2 * DAY + 14 * HOUR + 20 * MIN);
  hold.forEach((i) => (i.usedBy = null));
  const n9 = items.find((i) => i.id === "n9")!;
  const n6 = items.find((i) => i.id === "n6")!;
  n9.usedBy = n6.usedBy = "hold";
  build("p2", t0 - 41 * DAY + 9 * HOUR).pinned = true;
  n6.usedBy = null;
  build("p2", t0 - 27 * DAY + 10 * HOUR + 5 * MIN);
  n9.usedBy = null;
}

const fakeUpdate: UpdateStatus = {
  enabled: true,
  installed: {
    hash: "e41b9c0",
    message:
      "Feedback stores projects, notes and prompts and can update itself from main",
    time: now - 22 * MIN,
  },
  pending: [],
  history: [
    {
      time: now - 22 * MIN,
      hash: "e41b9c0",
      messages: [
        "Feedback stores projects, notes and prompts and can update itself from main",
      ],
    },
  ],
  bad: [],
  checkedAt: now,
  notice: null,
  running: false,
};

const summaries = () =>
  projects.map((p) => {
    const l = items
      .filter((i) => i.projectId === p.id)
      .sort((a, b) => a.createdAt - b.createdAt);
    const last = l[l.length - 1];
    return {
      projectId: p.id,
      activeCount: active(p.id).length,
      lastAt: last?.createdAt ?? null,
      lastText: last?.text ?? null,
      lastKind: last
        ? last.kind === "voice"
          ? "voice"
          : last.attachments.length && !last.text
            ? "image"
            : "note"
        : null,
    };
  });

// ---------- voice (simulated: no microphone, a scripted transcript) ----------

const SCRIPT: [number, string][] = [
  [0, "Ok, nå tester jeg eksportflyten i Protonium."],
  [4200, "Jeg åpner prosjektet og trykker på eksport."],
  [9000, "Her ser du at knappen blir grå, men ingenting skjer."],
  [14500, "Nå tar jeg et bilde av dette, fordi sånn ser det ut."],
  [20000, "Dialogen kommer først etter fem sekunder, og da er den tom."],
  [26000, "Jeg prøver igjen med et mindre bilde."],
  [30500, "Det samme skjer, så det er ikke størrelsen."],
  [35500, "Sidepanelet hopper også litt når dialogen lukkes."],
];

const idle: VoiceStatus = {
  active: false,
  projectId: "",
  startedAt: 0,
  origin: "",
  phase: "",
  paused: false,
  elapsedMs: 0,
  level: 0,
  noSound: false,
  live: [],
  captures: [],
  download: { running: false, pct: 1, detail: "", error: null },
  whisperReady: true,
  progress: { pct: 0, detail: "" },
  segments: [],
  source: "",
  notice: null,
};
let v: VoiceStatus = { ...idle };
let clock = { acc: 0, since: 0 };
let stopAt = 0;
const spoken = (ms: number): Segment[] =>
  SCRIPT.filter(([t]) => t + 3000 <= ms).map(([startMs, text]) => ({
    startMs,
    text,
  }));
const elapsed = () =>
  clock.acc +
  (v.paused || v.phase !== "recording" ? 0 : Date.now() - clock.since);

function voiceStatus(): VoiceStatus {
  if (!v.active) return v;
  if (v.phase === "recording") {
    v.elapsedMs = elapsed();
    v.level = v.paused ? 0 : 0.15 + Math.random() * 0.7;
    // Live text arrives in 8 second pieces, like the real app
    v.live = spoken(Math.floor(v.elapsedMs / 8000) * 8000);
  }
  if (v.phase === "transcribing") {
    const p = Math.min(1, (Date.now() - stopAt) / 2600);
    v.progress = {
      pct: p,
      detail: p < 0.15 ? "Loading the small model" : "Transcribing",
    };
    if (p >= 1)
      v = {
        ...v,
        phase: "review",
        segments: spoken(v.elapsedMs + 3000),
        source: "whisper",
      };
  }
  return v;
}

const mmssT = (ms: number) =>
  pad(Math.floor(ms / 60000)) + ":" + pad(Math.floor(ms / 1000) % 60);

function saveVoice(): Prompt {
  const p = projects.find((x) => x.id === v.projectId)!;
  const name = promptName(p.name, v.startedAt);
  const caps = [...v.captures].sort((a, b) => a.ms - b.ms);
  const place = (ms: number) => {
    let i = -1;
    v.segments.forEach((s, k) => s.startMs <= ms && (i = k));
    return i;
  };
  const media: MediaEntry[] = [];
  const add = (c: (typeof caps)[number]) => {
    const file = `media/${pad(media.length + 1)}_${mmssT(c.ms).replace(":", "-")}.png`;
    media.push({ name: file, src: c.path, kind: c.kind });
    return `![Screenshot at ${mmssT(c.ms)}](${file})\n`;
  };
  let md = `# ${name}\n\nVoice session · ${p.name} · ${mmssT(v.elapsedMs)} · ${caps.length} screenshot${caps.length === 1 ? "" : "s"}\nStarted ${ymd(v.startedAt)} ${hm(v.startedAt)}. Timecodes count from the start of the recording.\nTranscript: ${v.source === "whisper" ? "Whisper (small)" : "live"}\n\n---\n\n`;
  caps.filter((c) => place(c.ms) < 0).forEach((c) => (md += add(c)));
  v.segments.forEach((s, i) => {
    md += `[${mmssT(s.startMs)}] ${s.text}\n`;
    caps.filter((c) => place(c.ms) === i).forEach((c) => (md += add(c)));
  });
  const r: Prompt = {
    id: uid(),
    projectId: p.id,
    projectName: p.name,
    name,
    kind: "voice",
    createdAt: v.startedAt,
    pinned: false,
    path: settings.promptFolder + "\\" + name + (media.length ? ".zip" : ".md"),
    markdown: md,
    media,
    noteCount: 0,
    durationMs: v.elapsedMs,
    bytes: md.length,
    hasAudio: true,
  };
  prompts.unshift(r);
  items.push({
    ...note(uid(), p.id, v.startedAt, ""),
    kind: "voice",
    usedBy: r.id,
    voiceMs: v.elapsedMs,
    voiceCaptures: caps.length,
  });
  if (!media.length) void navigator.clipboard.writeText(md).catch(() => {});
  v = { ...idle };
  return r;
}

const mockListeners = new Map<string, ((p: unknown) => void)[]>();
const mockEmit = (event: string, p?: unknown) =>
  mockListeners.get(event)?.forEach((f) => f(p));

export const mockBackend: Backend = {
  listProjects: () => wait(projects),
  projectSummaries: () => wait(summaries()),
  createProject: (name, icon) => {
    if (!name.trim()) return Promise.reject("Give the project a name.");
    if (
      projects.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())
    )
      return Promise.reject(
        "A project with that name exists. Pick another name.",
      );
    const p: Project = {
      id: uid(),
      name: name.trim(),
      icon,
      archived: false,
      createdAt: Date.now(),
    };
    projects.unshift(p);
    return wait(p);
  },
  updateProject: (id, patch) => {
    const p = projects.find((x) => x.id === id)!;
    if (
      patch.name !== undefined &&
      projects.some(
        (x) => x !== p && x.name.toLowerCase() === patch.name!.toLowerCase(),
      )
    )
      return Promise.reject(
        "A project with that name exists. Pick another name.",
      );
    Object.assign(p, patch);
    return wait(p);
  },
  listItems: (projectId) =>
    wait(
      items
        .filter((i) => i.projectId === projectId)
        .sort((a, b) => a.createdAt - b.createdAt),
    ),
  addNote: (projectId, text, ids) => {
    const it = note(
      uid(),
      projectId,
      Date.now(),
      text,
      ids.map((id) => pending.get(id)!).filter(Boolean),
    );
    ids.forEach((id) => pending.delete(id));
    items.push(it);
    return wait(it);
  },
  updateNote: (id, text) => {
    const it = items.find((i) => i.id === id)!;
    if (it.usedBy) return Promise.reject("Used notes are locked.");
    it.text = text;
    return wait(it);
  },
  deleteNotes: (ids) => {
    const before = items.length;
    items = items.filter((i) => !(ids.includes(i.id) && !i.usedBy));
    return wait(before - items.length);
  },
  saveAttachment: (file) =>
    new Promise((res) => {
      const r = new FileReader();
      r.onload = () => {
        const a: Attachment = {
          id: uid(),
          kind: file.type.startsWith("image/") ? "image" : "file",
          fileName: file.name || "pasted.png",
          path: String(r.result),
          bytes: file.size,
          basePath: null,
          strokes: null,
        };
        pending.set(a.id, a);
        res(a);
      };
      r.readAsDataURL(file);
    }),
  discardAttachment: (id) => {
    pending.delete(id);
    return wait(undefined);
  },
  saveMarkup: async (id, strokes, image) => {
    const a =
      pending.get(id) ??
      items.flatMap((i) => i.attachments).find((x) => x.id === id);
    if (!a) throw new Error("Attachment not found");
    if (!image) {
      a.path = a.basePath ?? a.path;
      a.basePath = null;
      a.strokes = null;
    } else {
      a.basePath ??= a.path;
      a.path = await new Promise<string>((res) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result));
        r.readAsDataURL(image);
      });
      a.strokes = strokes;
    }
    v.captures = v.captures.map((c) =>
      c.attachmentId === id ? { ...c, path: a.path, marked: !!a.basePath } : c,
    );
    return wait({ ...a }, 50);
  },
  markupSource: async (id) => {
    const a =
      pending.get(id) ??
      items.flatMap((i) => i.attachments).find((x) => x.id === id);
    if (!a) throw new Error("Attachment not found");
    const image = await (await fetch(a.basePath ?? a.path)).blob();
    return { image, strokes: a.strokes ?? "" };
  },
  transcribeAgain: (id) => {
    again = {
      promptId: id,
      running: true,
      progress: { pct: 0, detail: "Transcribing" },
      error: null,
    };
    const t0 = Date.now();
    const tick = setInterval(() => {
      const pct = Math.min(1, (Date.now() - t0) / 2500);
      again = { ...again, progress: { pct, detail: "Transcribing" } };
      if (pct >= 1) {
        clearInterval(tick);
        again = { ...again, running: false };
      }
    }, 100);
    return wait(undefined);
  },
  transcribeAgainStatus: () => wait({ ...again }, 5),
  saveAttachmentCopy: () =>
    wait("C:\\Users\\Magnus\\Downloads\\screenshot.png"),
  promptPlan: (projectId) => wait(plan(projectId)),
  buildPrompt: (projectId) => wait(build(projectId), 300),
  listPrompts: () => {
    prompts = prompts.filter(
      (r) => r.pinned || r.createdAt + 30 * DAY > Date.now(),
    );
    return wait(prompts);
  },
  copyPrompt: (id) => {
    const r = prompts.find((x) => x.id === id);
    return r && r.kind === "text"
      ? navigator.clipboard.writeText(r.markdown).catch(() => {})
      : wait(undefined);
  },
  copyFiles: () => wait(undefined),
  setPromptPinned: (id, pinned) => {
    const r = prompts.find((x) => x.id === id)!;
    r.pinned = pinned;
    return wait(r);
  },
  deletePrompt: (id) => {
    prompts = prompts.filter((r) => r.id !== id);
    items = items.filter((i) => !(i.kind === "voice" && i.usedBy === id));
    for (const i of items) if (i.usedBy === id) i.usedBy = null;
    return wait(undefined);
  },
  voice: {
    start: (projectId) => {
      v = {
        ...idle,
        active: true,
        projectId,
        startedAt: Date.now(),
        origin: location.hash === "#pill" ? "pill" : "app",
        phase: "recording",
      };
      clock = { acc: 0, since: Date.now() };
      return wait(voiceStatus(), 10);
    },
    status: () => wait(voiceStatus(), 5),
    pause: (paused) => {
      if (paused) clock.acc = elapsed();
      else clock.since = Date.now();
      v.paused = paused;
      return wait(undefined, 5);
    },
    addCapture: (attachmentId) => {
      const a = pending.get(attachmentId)!;
      const c = {
        attachmentId,
        ms: elapsed(),
        kind: a.kind,
        fileName: a.fileName,
        path: a.path,
        marked: false,
      };
      v.captures = [...v.captures, c];
      return wait(c, 5);
    },
    removeCapture: (attachmentId) => {
      v.captures = v.captures.filter((c) => c.attachmentId !== attachmentId);
      return wait(undefined, 5);
    },
    stop: () => {
      v.elapsedMs = elapsed();
      v.phase = "transcribing";
      stopAt = Date.now();
      return wait(undefined, 5);
    },
    useLive: () => {
      v = { ...v, phase: "review", segments: v.live, source: "live" };
      return wait(undefined, 5);
    },
    discard: () => {
      v = { ...idle };
      return wait(undefined, 5);
    },
    save: () => wait(saveVoice(), 200),
    setProject: (projectId) => {
      v.projectId = projectId;
      return wait(undefined, 5);
    },
    captureClipboard: () => wait(false, 5),
  },
  transcriptionInfo: () =>
    wait({ whisperReady: false, download: idle.download, hasApiKey: false }),
  whisperDownload: () => wait(undefined),
  setApiKey: () => wait(undefined),
  getSettings: () => wait(settings),
  saveSettings: (s) => {
    settings = { ...s };
    return wait(settings);
  },
  copyText: (t) => navigator.clipboard.writeText(t).catch(() => {}),
  openPath: (p) => {
    console.info("open", p);
    return wait(undefined);
  },
  revealPath: (p) => {
    console.info("reveal", p);
    return wait(undefined);
  },
  startDrag: (paths) => {
    console.info("drag", paths);
    return wait(undefined);
  },
  fileUrl: (p) => p,
  on: (event, f) => {
    const l = mockListeners.get(event) ?? [];
    mockListeners.set(event, [...l, f as (p: unknown) => void]);
  },
  pill: {
    fit: () => wait(undefined),
    inTopHalf: () => wait(true),
    drag() {},
  },
  window: {
    minimize() {},
    toggleMaximize() {},
    close() {},
    startDragging() {},
  },
  update: {
    status: () => wait(fakeUpdate),
    check: () => wait({ ...fakeUpdate, checkedAt: Date.now() }, 600),
    start: () => wait(undefined),
    cancel: () => wait(undefined),
    dismiss: () => wait(undefined),
    ready: () => wait(undefined),
    onProgress() {},
    onFailed() {},
    onCancelled() {},
  },
};

// In a plain browser, /#pill shows the recording pill with a simulated session
if (typeof location !== "undefined" && location.hash === "#pill")
  void mockBackend.listProjects().then((p) => {
    if (p[0])
      void mockBackend.voice
        .start(p[0].id)
        .then(() => mockEmit("voice-changed"));
  });
