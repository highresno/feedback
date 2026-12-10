// Settings: prompt folder, theme, recording shortcut, start with Windows, and transcription.
import { useEffect, useState } from "react";
import { api } from "../../api";
import { L } from "../../ui/labels";
import type { Settings, TranscriptionInfo } from "../../api";
import { useStore } from "../../state/store";
import { attempt, closeDialog, saveSettings, toast } from "../../state/actions";
import { Dialog } from "../shared/Dialog";

const THEMES: Settings["theme"][] = ["system", "light", "dark"];
const ENGINES: Settings["engine"][] = ["local", "api"];
const MODELS = ["base", "small", "medium"] as const;
const LANGS = ["no", "en", "auto"] as const;

function useTranscriptionInfo(model: string) {
  const [info, setInfo] = useState<TranscriptionInfo | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .transcriptionInfo(model)
        .then((i) => live && setInfo(i))
        .catch(() => {});
    void load();
    const t = window.setInterval(load, 1000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [model]);
  return info;
}

function ApiKey({ saved }: { saved: boolean }) {
  const [key, setKey] = useState("");
  const store = async (k: string) => {
    try {
      await api.setApiKey(k);
      setKey("");
      if (k) toast({ title: L.settings.apiKeySaved }, 1800);
    } catch (e) {
      toast({ title: L.toast.error, body: String(e) });
    }
  };
  return (
    <div className="fld">
      <span>{L.settings.apiKey}</span>
      <div style={{ display: "flex", gap: "var(--space-2)" }}>
        <input
          className="inp"
          style={{ flex: 1 }}
          type="password"
          autoComplete="off"
          aria-label={L.settings.apiKey}
          placeholder={saved ? "••••••••" : L.settings.apiKeyPlaceholder}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button
          className="btn sec"
          type="button"
          disabled={!key.trim()}
          onClick={() => void store(key.trim())}
        >
          {L.settings.saveKey}
        </button>
        {saved && (
          <button
            className="btn ghost"
            type="button"
            onClick={() => void store("")}
          >
            {L.settings.removeKey}
          </button>
        )}
      </div>
      {saved && (
        <span className="muted" style={{ fontSize: 12 }}>
          {L.settings.apiKeySaved}
        </span>
      )}
    </div>
  );
}

const DEFAULT_SHORTCUT = "Ctrl+Alt+R";

/** "Record from any app": click, then press the new shortcut (Esc cancels). */
function ShortcutField({ value }: { value: string }) {
  const [capturing, setCapturing] = useState(false);
  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setCapturing(false);
      if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
      const mods = [
        e.ctrlKey && "Ctrl",
        e.altKey && "Alt",
        e.shiftKey && "Shift",
        e.metaKey && "Win",
      ].filter(Boolean) as string[];
      if (!mods.length) return; // a shortcut needs at least one modifier
      const key = e.code.startsWith("Key")
        ? e.code.slice(3)
        : e.code.startsWith("Digit")
          ? e.code.slice(5)
          : e.key.length === 1
            ? e.key.toUpperCase()
            : e.key;
      setCapturing(false);
      void saveSettings({ recordShortcut: [...mods, key].join("+") });
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [capturing]);
  return (
    <div className="fld">
      <span>{L.settings.shortcut}</span>
      <div
        style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}
      >
        <button
          className={"btn sec keyb" + (capturing ? " cap" : "")}
          type="button"
          aria-label={L.settings.shortcutChange}
          onClick={() => setCapturing(!capturing)}
        >
          {capturing
            ? L.settings.shortcutPress
            : value.split("+").map((k) => <kbd key={k}>{k}</kbd>)}
        </button>
        {value !== DEFAULT_SHORTCUT && !capturing && (
          <button
            className="btn ghost sm"
            type="button"
            onClick={() =>
              void saveSettings({ recordShortcut: DEFAULT_SHORTCUT })
            }
          >
            {L.settings.shortcutReset}
          </button>
        )}
      </div>
    </div>
  );
}

export function SettingsDialog() {
  const s = useStore((x) => x.settings);
  const info = useTranscriptionInfo(s?.model ?? "small");
  if (!s) return null;
  const lang = (LANGS as readonly string[]).includes(s.language)
    ? s.language
    : "no";
  const dl = info?.download;
  const whisperLine = info?.whisperReady
    ? L.settings.whisperReady
    : dl?.running
      ? L.settings.whisperDownloading(dl.pct)
      : L.settings.whisperMissing;
  return (
    <Dialog label={L.settings.title}>
      <h3>{L.settings.title}</h3>
      <div className="fld">
        <span>{L.settings.folder}</span>
        <div style={{ display: "flex", gap: "var(--space-2)" }}>
          <input
            className="inp"
            style={{ flex: 1 }}
            readOnly
            value={s.promptFolder}
            aria-label={L.settings.folder}
          />
          <button
            className="btn sec"
            type="button"
            onClick={() => void attempt(() => api.openPath(s.promptFolder))}
          >
            {L.prompts.showFolder}
          </button>
        </div>
      </div>
      <div className="fld">
        <span>{L.settings.theme}</span>
        <div className="seg" role="radiogroup" aria-label={L.settings.theme}>
          {THEMES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={s.theme === t}
              onClick={() => void saveSettings({ theme: t })}
            >
              {L.settings.themes[t]}
            </button>
          ))}
        </div>
      </div>
      <ShortcutField value={s.recordShortcut} />
      <div className="row">
        <div className="t">
          <b>{L.settings.startWithWindows}</b>
          <span>{L.settings.startWithWindowsHint}</span>
        </div>
        <button
          className="tg"
          type="button"
          role="switch"
          aria-checked={s.startWithWindows}
          aria-label={L.settings.startWithWindows}
          onClick={() =>
            void saveSettings({ startWithWindows: !s.startWithWindows })
          }
        />
      </div>
      <div className="fld">
        <span>{L.settings.transcription}</span>
        <div
          className="seg"
          role="radiogroup"
          aria-label={L.settings.transcription}
        >
          {ENGINES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={s.engine === t}
              onClick={() => void saveSettings({ engine: t })}
            >
              {L.settings.engines[t]}
            </button>
          ))}
        </div>
      </div>
      {s.engine === "local" && (
        <>
          <label className="fld">
            <span>{L.settings.model}</span>
            <select
              className="inp"
              value={s.model}
              onChange={(e) => void saveSettings({ model: e.target.value })}
            >
              {MODELS.map((m) => (
                <option key={m} value={m}>
                  {L.settings.models[m]}
                </option>
              ))}
            </select>
            <span
              className="muted"
              style={{
                fontSize: 12,
                display: "flex",
                gap: 8,
                alignItems: "center",
              }}
            >
              {whisperLine}
              {info && !info.whisperReady && !dl?.running && (
                <button
                  className="btn ghost sm"
                  type="button"
                  onClick={() =>
                    void attempt(() => api.whisperDownload(s.model))
                  }
                >
                  {L.settings.downloadNow}
                </button>
              )}
            </span>
          </label>
          <div className="row">
            <div className="t">
              <b>{L.settings.fallback}</b>
              <span>{L.settings.fallbackHint}</span>
            </div>
            <button
              className="tg"
              type="button"
              role="switch"
              aria-checked={s.apiFallback}
              aria-label={L.settings.fallback}
              onClick={() => void saveSettings({ apiFallback: !s.apiFallback })}
            />
          </div>
        </>
      )}
      {(s.engine === "api" || s.apiFallback) && (
        <ApiKey saved={!!info?.hasApiKey} />
      )}
      <label className="fld">
        <span>{L.settings.language}</span>
        <select
          className="inp"
          value={lang}
          onChange={(e) => void saveSettings({ language: e.target.value })}
        >
          {LANGS.map((l) => (
            <option key={l} value={l}>
              {L.settings.languages[l]}
            </option>
          ))}
        </select>
      </label>
      <div className="bn">
        <button className="btn primary" type="button" onClick={closeDialog}>
          {L.settings.done}
        </button>
      </div>
    </Dialog>
  );
}
