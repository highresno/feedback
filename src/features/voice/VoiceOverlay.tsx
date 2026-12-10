// The voice session overlay: Recording, Transcribing and Review, as in the prototype.
import { useEffect, useRef, useState } from "react";
import { fileUrl } from "../../api";
import type { Capture, Segment, VoiceStatus } from "../../api";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { hm, mmss } from "../../lib/format";
import { useStore } from "../../state/store";
import * as V from "./voice";
import { openMarkup } from "../markup/MarkupEditor";

/** Captures go after the sentence being spoken when they were added; before the first sentence they go on top. */
function place(segments: Segment[], ms: number) {
  let i = -1;
  segments.forEach((s, k) => {
    if (s.startMs <= ms) i = k;
  });
  return i;
}

function CaptureThumb({
  c,
  removable,
  markable = false,
}: {
  c: Capture;
  removable: boolean;
  /** Review: click a screenshot to draw on it */
  markable?: boolean;
}) {
  const canMark = markable && c.kind === "image";
  const inner = (
    <>
      {c.kind === "image" ? (
        <img src={fileUrl(c.path)} alt={L.voice.shotAt(mmss(c.ms))} />
      ) : (
        <span className="fchip">
          <Icon name="file" size={14} />
          {c.fileName}
        </span>
      )}
      <span className="mk">
        {mmss(c.ms)}
        {c.marked ? " · " + L.markup.marked.toLowerCase() : ""}
      </span>
    </>
  );
  return (
    <span className="capw" style={{ width: 160 }}>
      {canMark ? (
        <button
          className="thumb"
          type="button"
          style={{ width: "100%" }}
          aria-label={L.markup.open}
          title={L.markup.open}
          onClick={() =>
            openMarkup({
              id: c.attachmentId,
              fileName: c.fileName,
              onSaved: () => void V.refreshStatus(),
            })
          }
        >
          {inner}
        </button>
      ) : (
        <span className="thumb" style={{ width: "100%" }}>
          {inner}
        </span>
      )}
      {removable && (
        <button
          className="x"
          type="button"
          aria-label={L.voice.removeShot}
          title={L.voice.removeShot}
          onClick={() => V.ask({ kind: "remove", id: c.attachmentId })}
        >
          <Icon name="x" size={13} />
        </button>
      )}
    </span>
  );
}

function Transcript({
  segments,
  captures,
  live,
}: {
  segments: Segment[];
  captures: Capture[];
  live: boolean;
}) {
  const caps = (i: number) => {
    const list = captures.filter((c) => place(segments, c.ms) === i);
    return list.length ? (
      <div className="cap-inline">
        {list.map((c) => (
          <CaptureThumb key={c.attachmentId} c={c} removable markable={!live} />
        ))}
      </div>
    ) : null;
  };
  return (
    <>
      {caps(-1)}
      {!segments.length && (
        <p className="muted">{live ? L.voice.listening : L.voice.empty}</p>
      )}
      {segments.map((s, i) => (
        <div key={s.startMs + ":" + i}>
          <div
            className={
              "seg-line" + (live && i === segments.length - 1 ? " cur" : "")
            }
          >
            <span className="tc">{mmss(s.startMs)}</span>
            <span className="w">{s.text}</span>
          </div>
          {caps(i)}
        </div>
      ))}
    </>
  );
}

function Recording({
  s,
  projectName,
}: {
  s: VoiceStatus;
  projectName: string;
}) {
  const { levels } = V.useVoice();
  const box = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  // Follow the newest text unless the user scrolled up
  useEffect(() => {
    const b = box.current;
    if (b && b.scrollHeight - b.scrollTop - b.clientHeight < 80)
      b.scrollTop = b.scrollHeight;
  }, [s.live.length, s.captures.length]);
  const bars = Array.from(
    { length: 24 },
    (_, i) => levels[levels.length - 24 + i] ?? 0,
  );
  const dl = s.download;
  return (
    <>
      <div className="vhd">
        <span className={"recdot" + (s.paused ? " off" : "")} />
        <div className="st">
          <b>{s.paused ? L.voice.paused : L.voice.recording}</b>
          <span>{L.voice.started(projectName, hm(s.startedAt))}</span>
        </div>
        <span className="timer">{mmss(s.elapsedMs)}</span>
        <div className={"wave" + (s.paused ? " off" : "")} aria-hidden="true">
          {bars.map((l, i) => (
            <i
              key={i}
              style={{ height: (s.paused ? 12 : 12 + l * 88) + "%" }}
            />
          ))}
        </div>
        <span className="sp" />
        <button
          className="btn sec"
          type="button"
          onClick={() => V.pause(!s.paused)}
        >
          <Icon name={s.paused ? "play" : "pause"} size={16} />
          {s.paused ? L.voice.resume : L.voice.pause}
        </button>
        <button className="btn primary" type="button" onClick={V.stop}>
          <Icon name="stop" size={16} />
          {L.voice.stop}
        </button>
      </div>
      <div className="vbody">
        <div className="vtx" ref={box}>
          <div className="lab">{L.voice.live}</div>
          {s.noSound && (
            <div className="alert warn" role="alert">
              <p>{L.voice.noSound}</p>
            </div>
          )}
          {s.notice && (
            <div className="alert warn" role="alert">
              <p>{s.notice}</p>
            </div>
          )}
          {dl.running && (
            <p className="muted">{L.voice.downloading(dl.pct, dl.detail)}</p>
          )}
          {dl.error && !s.whisperReady && (
            <p className="muted">{L.voice.downloadFailed(dl.error)}</p>
          )}
          <Transcript segments={s.live} captures={s.captures} live />
          {s.live.length > 0 && (
            <p className="muted" style={{ fontSize: 12 }}>
              {L.voice.liveLag}
            </p>
          )}
        </div>
        <div
          className={"drop" + (over ? " over" : "")}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void V.addCaptures([...e.dataTransfer.files]);
          }}
        >
          <div className="dz">
            <Icon name="upload" size={28} />
            <b>{L.voice.dropTitle}</b>
            <span>
              <kbd>Ctrl</kbd>+<kbd>V</kbd> {L.voice.dropBody}
            </span>
          </div>
          <div className="caps">
            {s.captures.map((c) => (
              <div className="capi" key={c.attachmentId}>
                <CaptureThumb c={c} removable />
                <span className="tcb">
                  <span>{mmss(c.ms)}</span>
                  <span>{c.fileName}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="vft">
        <button
          className="btn ghost"
          type="button"
          onClick={() => V.ask({ kind: "discard" })}
        >
          {L.voice.discard}
        </button>
        <span className="grow" />
      </div>
    </>
  );
}

function Transcribing({
  s,
  projectName,
  engine,
}: {
  s: VoiceStatus;
  projectName: string;
  engine: string;
}) {
  const pct = Math.round(s.progress.pct * 100);
  return (
    <>
      <div className="vhd">
        <span className="recdot off" />
        <div className="st">
          <b>{L.voice.transcribing}</b>
          <span>
            {projectName} · {mmss(s.elapsedMs)}
          </span>
        </div>
      </div>
      <div className="vbody" style={{ gridTemplateColumns: "1fr" }}>
        <div className="prog" aria-live="polite">
          <div className="top2">
            <b>
              {engine === "api" ? L.voice.whisperApi : L.voice.whisperLocal}
            </b>
            <span className="tnum">{pct}%</span>
          </div>
          <div className="bar">
            <i style={{ width: pct + "%" }} />
          </div>
          <div className="sub2">
            <span>{s.progress.detail}</span>
            <span>{L.voice.timecodes}</span>
          </div>
        </div>
      </div>
      <div className="vft">
        <span className="grow" />
        <button className="btn ghost" type="button" onClick={V.useLive}>
          {L.voice.useLive}
        </button>
      </div>
    </>
  );
}

function Review({ s, projectName }: { s: VoiceStatus; projectName: string }) {
  const { saving } = V.useVoice();
  const zip = s.captures.length > 0;
  const fileName =
    projectName.replace(/[\\/:*?"<>|\s]/g, "-") +
    "_" +
    promptStamp(s.startedAt) +
    (zip ? ".zip" : "");
  return (
    <>
      <div className="vhd">
        <span className="recdot off" />
        <div className="st">
          <b>{L.voice.review}</b>
          <span className="mono">{fileName}</span>
        </div>
        <span className="sp" />
        <span className="muted tnum" style={{ fontSize: 13 }}>
          {mmss(s.elapsedMs)} · {L.voice.shots(s.captures.length)}
        </span>
      </div>
      <div className="vbody">
        <div className="review">
          <div className="w">
            {s.notice && (
              <div
                className="alert warn"
                role="alert"
                style={{ marginBottom: "var(--space-4)" }}
              >
                <b>{L.voice.liveUsed}</b>
                <p>{s.notice}</p>
              </div>
            )}
            <div className="lab" style={{ marginBottom: "var(--space-3)" }}>
              {L.voice.source[s.source]}
            </div>
            <Transcript
              segments={s.segments}
              captures={s.captures}
              live={false}
            />
          </div>
        </div>
      </div>
      <div className="vft">
        <button
          className="btn ghost"
          type="button"
          onClick={() => V.ask({ kind: "discard" })}
        >
          {L.voice.discard}
        </button>
        <span className="grow" />
        <button
          className="btn primary"
          type="button"
          disabled={saving}
          onClick={() => void V.save()}
        >
          <Icon name={zip ? "zip" : "copy"} size={16} />
          {zip ? L.voice.saveZip : L.voice.copyPrompt}
        </button>
      </div>
    </>
  );
}

/** Display only; the real file name is made in Rust (prompts.rs). */
function promptStamp(t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
}

function ConfirmBox() {
  const { confirm, status } = V.useVoice();
  if (!confirm || !status) return null;
  const cap =
    confirm.kind === "remove"
      ? status.captures.find((c) => c.attachmentId === confirm.id)
      : null;
  return (
    <div className="scrim" style={{ zIndex: 700 }}>
      <div className="dlg" role="dialog" aria-modal="true">
        {confirm.kind === "discard" ? (
          <>
            <h3>{L.voice.discardTitle}</h3>
            <p>{L.voice.discardBody(status.captures.length)}</p>
            <div className="bn">
              <button
                className="btn ghost"
                type="button"
                autoFocus
                onClick={() => V.ask(null)}
              >
                {L.voice.keep}
              </button>
              <button
                className="btn dangerfill"
                type="button"
                onClick={() => void V.discard()}
              >
                {L.voice.discard}
              </button>
            </div>
          </>
        ) : (
          cap && (
            <>
              <h3>{L.voice.removeTitle}</h3>
              {cap.kind === "image" && (
                <img
                  src={fileUrl(cap.path)}
                  alt=""
                  style={{
                    width: "100%",
                    borderRadius: "var(--radius-md)",
                    display: "block",
                  }}
                />
              )}
              <p>{L.voice.removeBody(mmss(cap.ms))}</p>
              <div className="bn">
                <button
                  className="btn ghost"
                  type="button"
                  autoFocus
                  onClick={() => V.ask(null)}
                >
                  {L.dialogs.cancel}
                </button>
                <button
                  className="btn dangerfill"
                  type="button"
                  onClick={() => void V.removeCapture(cap.attachmentId)}
                >
                  {L.voice.remove}
                </button>
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
}

export function VoiceOverlay() {
  const { status } = V.useVoice();
  const project = useStore((st) =>
    st.projects.find((p) => p.id === status?.projectId),
  );
  const engine = useStore((st) => st.settings?.engine ?? "local");
  // Ctrl+V anywhere adds screenshots while recording
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (V.voiceStatus()?.phase !== "recording") return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) {
        e.preventDefault();
        void V.addCaptures(files, true);
      }
    };
    addEventListener("paste", onPaste);
    return () => removeEventListener("paste", onPaste);
  }, []);
  if (!status?.active) return null;
  const name = project?.name ?? "";
  return (
    <div
      className="voice"
      role="dialog"
      aria-modal="true"
      aria-label={L.voice.label}
    >
      <div className="vp">
        {status.phase === "recording" && (
          <Recording s={status} projectName={name} />
        )}
        {status.phase === "transcribing" && (
          <Transcribing s={status} projectName={name} engine={engine} />
        )}
        {status.phase === "review" && <Review s={status} projectName={name} />}
      </div>
      <ConfirmBox />
    </div>
  );
}
