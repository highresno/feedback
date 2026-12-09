// The standard round update button with its popover, plus the unsaved-work question and the restart overlay.
import { useEffect, useState } from "react";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { rel } from "../../lib/format";
import { useStore } from "../../state/store";
import { saveSettings } from "../../state/actions";
import type { Notice } from "../../api";
import * as U from "./updates";

const RING = 119.4;

function overall(p: { index: number; total: number; pct: number } | null) {
  return p ? Math.min(1, (p.index + p.pct) / p.total) : 0;
}

function useAgo(t: number | null | undefined) {
  const [, tick] = useState(0);
  useEffect(() => {
    const i = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(i);
  }, []);
  if (!t) return L.updates.justNow;
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 5
    ? L.updates.justNow
    : s < 60
      ? L.updates.secondsAgo(s)
      : L.updates.minutesAgo(Math.round(s / 60));
}

export function UpdateButton() {
  const u = U.useUpdates();
  const running = !!u.progress;
  const pending = u.status?.pending ?? [];
  const dot = !running && pending.length > 0 && u.dot;
  const label = running
    ? L.updates.updating
    : dot
      ? L.updates.available
      : L.updates.button;
  return (
    <>
      <button
        className="rbtn"
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={u.pop}
        onClick={(e) => {
          e.stopPropagation();
          U.togglePop();
        }}
      >
        {running && (
          <svg className="ringsvg" viewBox="0 0 42 42" aria-hidden="true">
            <circle
              cx="21"
              cy="21"
              r="19"
              fill="none"
              stroke="var(--surface-overlay)"
              strokeWidth="2"
            />
            <circle
              cx="21"
              cy="21"
              r="19"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={RING}
              strokeDashoffset={RING * (1 - overall(u.progress))}
            />
          </svg>
        )}
        <span className={running ? "spin" : ""} style={{ display: "block" }}>
          <Icon name="refresh" size={17} />
        </span>
        {dot && <span className="dot" />}
      </button>
      {u.pop && <Popover />}
    </>
  );
}

function NoticeBox({ n, installed }: { n: Notice; installed: string }) {
  const u = U.useUpdates();
  const text = {
    offline: [L.updates.offline, L.updates.offlineBody(installed)],
    build: [L.updates.buildFailed, L.updates.buildFailedBody(installed)],
    crash: [
      L.updates.crashed,
      L.updates.crashedBody(installed, U.short(n.hash)),
    ],
  }[n.kind];
  return (
    <div className="alert" role="alert">
      <b>{text[0]}</b>
      <p>{text[1]}</p>
      {n.log && u.showLog && <pre>{n.log}</pre>}
      <div className="bn">
        {n.kind !== "crash" && (
          <button
            className="btn sec sm"
            type="button"
            onClick={() =>
              void (n.kind === "offline" ? U.checkNow() : U.start())
            }
          >
            {L.updates.tryAgain}
          </button>
        )}
        {n.log && (
          <button className="btn ghost sm" type="button" onClick={U.toggleLog}>
            {u.showLog ? L.updates.hideLog : L.updates.showLog}
          </button>
        )}
        <button
          className="btn ghost sm"
          type="button"
          onClick={() => void U.dismiss()}
        >
          {L.updates.dismiss}
        </button>
      </div>
    </div>
  );
}

function Popover() {
  const u = U.useUpdates();
  const auto = useStore((s) => s.settings?.autoUpdate ?? false);
  const ago = useAgo(u.status?.checkedAt);
  const st = u.status;
  if (!st) return null;
  const installed = U.short(st.installed.hash);
  const pending = st.pending;
  const p = u.progress;
  return (
    <div
      className="pop"
      role="dialog"
      aria-label={L.updates.title}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="hd">
        <b>{L.updates.title}</b>
        {st.enabled && (
          <span>
            {L.updates.checked} {ago}
          </span>
        )}
      </div>
      {u.notice && <NoticeBox n={u.notice} installed={installed} />}
      {!st.enabled ? (
        <div className="st">
          <p>{L.updates.devBuild}</p>
          <p>{installed}</p>
        </div>
      ) : p && u.target ? (
        <>
          <div className="st">
            <b>{L.updates.updatingTo(U.short(u.target.hash))}</b>
            <p>{u.target.message}</p>
          </div>
          <div className="prog" style={{ width: "100%" }} aria-live="polite">
            <div className="top2">
              <b>{L.updates.steps[p.step]}</b>
              <span className="tnum">{Math.round(overall(p) * 100)}%</span>
            </div>
            <div className="bar">
              <i style={{ width: overall(p) * 100 + "%" }} />
            </div>
            <div className="sub2">
              <span>{p.detail}</span>
              <span>{L.updates.step(p.index + 1, p.total)}</span>
            </div>
          </div>
          <button
            className="btn sec full"
            type="button"
            onClick={U.cancel}
            disabled={p.step === "restart"}
          >
            {L.updates.cancel}
          </button>
        </>
      ) : !pending.length ? (
        <>
          <div className="ok">
            <span className="mk">
              <Icon name="check" size={16} />
            </span>
            <div className="st">
              <b>{L.updates.upToDate}</b>
              <p>{st.installed.message}</p>
              <p>
                {installed}
                {st.installed.time ? " · " + rel(st.installed.time) : ""}
              </p>
            </div>
          </div>
          <button
            className="btn sec full"
            type="button"
            onClick={() => void U.checkNow()}
            disabled={u.checking}
          >
            {u.checking ? (
              <>
                <span className="spin">
                  <Icon name="refresh" size={15} />
                </span>
                {L.updates.checking}
              </>
            ) : (
              L.updates.check
            )}
          </button>
        </>
      ) : (
        <>
          <div className="st">
            <b>{L.updates.newChanges(pending.length)}</b>
          </div>
          <ul className="cl">
            {pending.slice(0, 3).map((c) => (
              <li key={c.hash}>
                <b>{c.message}</b>
                <span>
                  {U.short(c.hash)} · {rel(c.time)}
                  {st.bad.includes(c.hash) ? L.updates.crashedBefore : ""}
                </span>
              </li>
            ))}
            {pending.length > 3 && (
              <li>
                <span>{L.updates.older(pending.length - 3)}</span>
              </li>
            )}
          </ul>
          <button
            className="btn primary full"
            type="button"
            onClick={() => void U.start()}
          >
            {L.updates.update}
          </button>
          <div className="center">
            <button className="btn ghost sm" type="button" onClick={U.notNow}>
              {L.updates.notNow}
            </button>
          </div>
        </>
      )}
      {st.enabled && (
        <>
          <hr className="rule" />
          <div className="row">
            <div className="t">
              <b>{L.updates.auto}</b>
            </div>
            <button
              className="tg"
              type="button"
              role="switch"
              aria-checked={auto}
              aria-label={L.updates.auto}
              onClick={() => void saveSettings({ autoUpdate: !auto })}
            />
          </div>
        </>
      )}
      <hr className="rule" />
      <button
        className="disc"
        type="button"
        aria-expanded={u.histOpen}
        onClick={U.toggleHist}
      >
        <span>{L.updates.history}</span>
        <Icon name="chev" size={16} />
      </button>
      {u.histOpen && (
        <ul className="hist">
          {st.history.map((x) => (
            <li key={x.time + x.hash}>
              <span>
                {rel(x.time)} · {U.short(x.hash)}
              </span>
              {x.messages.map((m, i) => (
                <b key={i}>{m}</b>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The unsaved-work question and the full-window restart overlay. */
export function UpdateLayers() {
  const u = U.useUpdates();
  return (
    <>
      {u.unsavedAsk && (
        <div className="scrim">
          <div
            className="dlg"
            role="dialog"
            aria-modal="true"
            aria-label={L.updates.unsavedTitle}
          >
            <h3>{L.updates.unsavedTitle}</h3>
            <p>{L.updates.unsavedBody}</p>
            <div className="bn">
              <button
                className="btn ghost"
                type="button"
                onClick={() => U.answerUnsaved(false)}
              >
                {L.dialogs.cancel}
              </button>
              <button
                className="btn primary"
                type="button"
                onClick={() => U.answerUnsaved(true)}
              >
                {L.updates.saveAndUpdate}
              </button>
            </div>
          </div>
        </div>
      )}
      {u.progress?.step === "restart" && (
        <div className="over">
          <div className="in2">
            <div className="ring" />
            <b>{L.updates.restarting}</b>
            <span>{L.updates.opening(U.short(u.target?.hash ?? ""))}</span>
          </div>
        </div>
      )}
    </>
  );
}
