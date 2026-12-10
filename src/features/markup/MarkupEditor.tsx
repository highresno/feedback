// Mark up: draw on a screenshot before it goes into a prompt (after Protonium's Sketch: red usually
// removes, green usually adds). The original stays on disk, so the drawing can be changed later.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../../api";
import type { Attachment } from "../../api";
import { toast } from "../../state/actions";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";

type Pen = "red" | "green";
type Tool = "free" | "arrow" | "box" | "circle" | "text" | "erase";
type Pt = [number, number];
/** One mark, in image pixels. `w` is the line width. */
export interface Stroke {
  pen: Pen;
  kind: Exclude<Tool, "erase">;
  pts: Pt[];
  w: number;
  text?: string;
}

const PEN: Record<Pen, string> = { red: "#E5484D", green: "#2BA84A" };

// ---------- which image is open ----------

interface Target {
  id: string;
  fileName: string;
  onSaved: (a: Attachment) => void;
}
let target: Target | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
/** Opens the editor for an image attachment. `onSaved` gets the updated attachment. */
export function openMarkup(t: Target) {
  target = t;
  emit();
}
export const markupOpen = () => !!target;
function close() {
  target = null;
  emit();
}
const useTarget = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => target,
  );

// ---------- drawing ----------

function paint(g: CanvasRenderingContext2D, s: Stroke) {
  const col = PEN[s.pen];
  g.strokeStyle = col;
  g.fillStyle = col;
  g.lineWidth = s.w;
  g.lineCap = "round";
  g.lineJoin = "round";
  const [a, b] = s.pts;
  if (s.kind === "text") {
    g.font = `600 ${s.w * 4.5}px system-ui, sans-serif`;
    g.textBaseline = "top";
    (s.text ?? "")
      .split("\n")
      .forEach((l, i) => g.fillText(l, a[0], a[1] + i * s.w * 5.5));
    return;
  }
  g.beginPath();
  if (s.kind === "box")
    g.roundRect(
      Math.min(a[0], b[0]),
      Math.min(a[1], b[1]),
      Math.abs(b[0] - a[0]),
      Math.abs(b[1] - a[1]),
      s.w * 1.5,
    );
  else if (s.kind === "circle")
    g.ellipse(
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
      Math.abs(b[0] - a[0]) / 2 || 1,
      Math.abs(b[1] - a[1]) / 2 || 1,
      0,
      0,
      Math.PI * 2,
    );
  else if (s.kind === "arrow") {
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    const an = Math.atan2(b[1] - a[1], b[0] - a[0]),
      len = s.w * 4;
    for (const d of [-0.45, 0.45]) {
      g.moveTo(b[0], b[1]);
      g.lineTo(b[0] - len * Math.cos(an + d), b[1] - len * Math.sin(an + d));
    }
  } else {
    const p = s.pts;
    g.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length - 1; i++)
      g.quadraticCurveTo(
        p[i][0],
        p[i][1],
        (p[i][0] + p[i + 1][0]) / 2,
        (p[i][1] + p[i + 1][1]) / 2,
      );
    const l = p[p.length - 1];
    g.lineTo(l[0], l[1]);
  }
  g.stroke();
}

function segDist(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l = dx * dx + dy * dy;
  let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** True when `p` is within `d` of the mark (eraser). */
function near(s: Stroke, p: Pt, d: number) {
  const [a, b] = s.pts;
  if (s.kind === "text") {
    const lines = (s.text ?? "").split("\n");
    const w = Math.max(...lines.map((l) => l.length)) * s.w * 2.6,
      h = s.w * 5.5 * lines.length;
    return (
      p[0] >= a[0] - d &&
      p[0] <= a[0] + w + d &&
      p[1] >= a[1] - d &&
      p[1] <= a[1] + h + d
    );
  }
  let pts = s.pts;
  if (s.kind === "box") pts = [a, [b[0], a[1]], b, [a[0], b[1]], a];
  if (s.kind === "circle") {
    const cx = (a[0] + b[0]) / 2,
      cy = (a[1] + b[1]) / 2,
      rx = Math.abs(b[0] - a[0]) / 2,
      ry = Math.abs(b[1] - a[1]) / 2;
    pts = Array.from({ length: 49 }, (_, i): Pt => {
      const t = (i / 48) * Math.PI * 2;
      return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
    });
  }
  if (pts.length === 1) return segDist(p, pts[0], pts[0]) < d + s.w;
  for (let i = 0; i < pts.length - 1; i++)
    if (segDist(p, pts[i], pts[i + 1]) < d + s.w) return true;
  return false;
}

const parse = (json: string): Stroke[] => {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

// ---------- the editor ----------

export function MarkupEditor() {
  const t = useTarget();
  return t ? <Editor key={t.id} t={t} /> : null;
}

function Editor({ t }: { t: Target }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [pen, setPen] = useState<Pen>("red");
  const [tool, setTool] = useState<Tool>("free");
  const [text, setText] = useState<{ p: Pt; x: number; y: number } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textEl = useRef<HTMLTextAreaElement>(null);
  const draft = useRef<Stroke | null>(null);
  const scale = useRef(1);
  const [, relayout] = useState(0);

  // Load the original image and the earlier drawing
  useEffect(() => {
    let url = "";
    api
      .markupSource(t.id)
      .then(({ image, strokes }) => {
        url = URL.createObjectURL(image);
        const im = new Image();
        im.onload = () => {
          setStrokes(parse(strokes));
          setImg(im);
        };
        im.src = url;
      })
      .catch((e) => {
        toast({ title: L.toast.error, body: String(e) });
        close();
      });
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [t.id]);

  useEffect(() => {
    const f = () => relayout((n) => n + 1);
    addEventListener("resize", f);
    return () => removeEventListener("resize", f);
  }, []);

  const draw = () => {
    const c = canvas.current;
    if (!c || !img) return;
    const g = c.getContext("2d")!;
    const k = scale.current * (window.devicePixelRatio || 1);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    g.setTransform(k, 0, 0, k, 0, 0);
    for (const s of strokes) paint(g, s);
    if (draft.current) paint(g, draft.current);
  };

  // Fit the image into the stage
  useEffect(() => {
    const st = stage.current,
      c = canvas.current;
    if (!st || !c || !img) return;
    const W = st.clientWidth - 32,
      H = st.clientHeight - 80;
    scale.current = Math.min(W / img.naturalWidth, H / img.naturalHeight, 1);
    const w = Math.round(img.naturalWidth * scale.current),
      h = Math.round(img.naturalHeight * scale.current),
      dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = h * dpr;
    c.style.width = w + "px";
    c.style.height = h + "px";
    draw();
  });

  const pt = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return [
      (e.clientX - r.left) / scale.current,
      (e.clientY - r.top) / scale.current,
    ];
  };

  const commitText = () => {
    const v = textEl.current?.value.trim();
    if (text && v)
      setStrokes((s) => [
        ...s,
        { pen, kind: "text", pts: [text.p], text: v, w: 4 / scale.current },
      ]);
    setText(null);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const p = pt(e),
      w = 4 / scale.current;
    if (tool === "text") {
      commitText();
      const r = canvas.current!.getBoundingClientRect();
      setText({ p, x: e.clientX - r.left, y: e.clientY - r.top - 4 });
      return;
    }
    if (tool === "erase") {
      const erase = (q: Pt) =>
        setStrokes((s) => s.filter((x) => !near(x, q, 12 / scale.current)));
      erase(p);
      const mv = (ev: PointerEvent) => erase(pt(ev));
      const up = () => {
        removeEventListener("pointermove", mv);
        removeEventListener("pointerup", up);
      };
      addEventListener("pointermove", mv);
      addEventListener("pointerup", up);
      return;
    }
    // Ctrl = arrow, Shift = box, Alt = circle, whatever tool is picked
    const kindFor = (ev: {
      ctrlKey: boolean;
      shiftKey: boolean;
      altKey: boolean;
      metaKey: boolean;
    }) =>
      ev.ctrlKey || ev.metaKey
        ? "arrow"
        : ev.shiftKey
          ? "box"
          : ev.altKey
            ? "circle"
            : (tool as Stroke["kind"]);
    let kind = kindFor(e);
    const raw: Pt[] = [p];
    let sm = p;
    const mv = (ev: PointerEvent) => {
      const q = pt(ev);
      kind = kindFor(ev);
      if (kind === "free") {
        sm = [sm[0] + (q[0] - sm[0]) * 0.45, sm[1] + (q[1] - sm[1]) * 0.45];
        raw.push(sm);
        draft.current = { pen, kind, pts: raw.slice(), w };
      } else draft.current = { pen, kind, pts: [p, q], w };
      draw();
    };
    // Releasing the mouse outside the image still finishes the stroke
    const up = (ev: PointerEvent) => {
      removeEventListener("pointermove", mv);
      removeEventListener("pointerup", up);
      const q = pt(ev);
      let s: Stroke;
      if (kind === "free") {
        raw.push(q);
        s = { pen, kind, pts: raw, w };
      } else s = { pen, kind, pts: [p, q], w };
      draft.current = null;
      setStrokes((x) => [...x, s]);
    };
    addEventListener("pointermove", mv);
    addEventListener("pointerup", up);
  };

  const pick = (x: Pen | Tool) => {
    commitText();
    if (x === "red" || x === "green") {
      setPen(x);
      if (tool === "erase") setTool("free");
    } else setTool(x);
  };

  const done = async () => {
    if (!img || busy) return;
    const v = textEl.current?.value.trim();
    const all =
      text && v
        ? [
            ...strokes,
            {
              pen,
              kind: "text" as const,
              pts: [text.p],
              text: v,
              w: 4 / scale.current,
            },
          ]
        : strokes;
    setBusy(true);
    let blob: Blob | null = null;
    if (all.length) {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      for (const s of all) paint(g, s);
      const jpg = /\.jpe?g$/i.test(t.fileName);
      blob = await new Promise<Blob | null>((res) =>
        c.toBlob(res, jpg ? "image/jpeg" : "image/png", 0.92),
      );
    }
    try {
      const a = await api.saveMarkup(
        t.id,
        all.length ? JSON.stringify(all) : "",
        blob,
      );
      t.onSaved(a);
      close();
    } catch (e) {
      setBusy(false);
      toast({ title: L.toast.error, body: String(e) });
    }
  };

  // Keys: R G P A B O T E pick tools, X swaps pens, Ctrl+Z undoes, Enter is Done, Esc cancels
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).classList?.contains("edtext")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopPropagation();
        setStrokes((s) => s.slice(0, -1));
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const m: Record<string, Pen | Tool> = {
        r: "red",
        g: "green",
        p: "free",
        a: "arrow",
        b: "box",
        o: "circle",
        t: "text",
        e: "erase",
      };
      if (k === "escape") close();
      else if (k === "enter") void done();
      else if (k === "x") pick(pen === "red" ? "green" : "red");
      else if (m[k]) pick(m[k]);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  });

  const T = (
    x: Pen | Tool,
    label: string,
    key: string,
    inner: React.ReactNode,
  ) => (
    <button
      className={"skt" + (x === "red" || x === "green" ? " " + x : "")}
      type="button"
      aria-pressed={x === "red" || x === "green" ? pen === x : tool === x}
      aria-label={label}
      title={`${label} (${key})`}
      onClick={() => pick(x)}
    >
      {inner}
    </button>
  );

  return (
    <div
      className="ed"
      role="dialog"
      aria-modal="true"
      aria-label={L.markup.dialog}
    >
      <div className="edbar" role="toolbar" aria-label={L.markup.tools}>
        <span className="ttl">{L.markup.title}</span>
        {T("red", L.markup.red, "R", <span className="pen" />)}
        {T("green", L.markup.green, "G", <span className="pen" />)}
        <span className="sep" />
        {T("free", L.markup.free, "P", <Icon name="pencil" size={16} />)}
        {T("arrow", L.markup.arrow, "A", <Icon name="arrow" size={16} />)}
        {T("box", L.markup.box, "B", <Icon name="box" size={16} />)}
        {T("circle", L.markup.circle, "O", <Icon name="circle" size={16} />)}
        {T("text", L.markup.text, "T", <Icon name="type" size={16} />)}
        {T("erase", L.markup.eraser, "E", <Icon name="eraser" size={16} />)}
        <span className="sep" />
        <button
          className="skt"
          type="button"
          aria-label={L.markup.undo}
          title={L.markup.undo}
          disabled={!strokes.length}
          onClick={() => setStrokes((s) => s.slice(0, -1))}
        >
          <Icon name="undo" size={16} />
        </button>
        <button
          className="skt"
          type="button"
          aria-label={L.markup.clear}
          title={L.markup.clear}
          disabled={!strokes.length}
          onClick={() => setStrokes([])}
        >
          <Icon name="trash" size={16} />
        </button>
        <span className="sp" />
        <button className="btn ghost" type="button" onClick={close}>
          {L.markup.cancel}
        </button>
        <button
          className="btn primary"
          type="button"
          disabled={!img || busy}
          onClick={() => void done()}
        >
          {L.markup.done}
        </button>
      </div>
      <div className="edstage" ref={stage}>
        <div
          className={
            "edwrap" +
            (tool === "text" ? " text" : tool === "erase" ? " erase" : "")
          }
        >
          <canvas
            ref={canvas}
            aria-label={L.markup.canvas}
            onPointerDown={onDown}
          />
          {text && (
            <textarea
              ref={textEl}
              className="edtext"
              rows={1}
              autoFocus
              aria-label={L.markup.textBox}
              style={{ left: text.x, top: text.y, color: PEN[pen] }}
              onInput={(e) => {
                const el = e.currentTarget;
                el.rows = Math.max(1, el.value.split("\n").length);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  commitText();
                } else if (e.key === "Escape") setText(null);
              }}
            />
          )}
        </div>
        <div className="edhint">
          <span>
            <i className="r">{L.markup.hintRed}</i> {L.markup.hintRemove} ·{" "}
            <i className="g">{L.markup.hintGreen}</i> {L.markup.hintAdd}
          </span>
          <span>
            <kbd>X</kbd> {L.markup.hintKeys[0]} <kbd>Ctrl</kbd>{" "}
            {L.markup.hintKeys[1]} <kbd>Shift</kbd> {L.markup.hintKeys[2]}{" "}
            <kbd>Alt</kbd> {L.markup.hintKeys[3]}
          </span>
        </div>
      </div>
    </div>
  );
}
