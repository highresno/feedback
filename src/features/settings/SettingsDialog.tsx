// Settings for step 1: prompt folder and theme. Voice and shortcut settings arrive with voice sessions (step 2 and 3).
import { api } from "../../api";
import { L } from "../../ui/labels";
import type { Settings } from "../../api";
import { useStore } from "../../state/store";
import { attempt, closeDialog, saveSettings } from "../../state/actions";
import { Dialog } from "../shared/Dialog";

const THEMES: Settings["theme"][] = ["system", "light", "dark"];

export function SettingsDialog() {
  const s = useStore((x) => x.settings);
  if (!s) return null;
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
      <div className="bn">
        <button className="btn primary" type="button" onClick={closeDialog}>
          {L.settings.done}
        </button>
      </div>
    </Dialog>
  );
}
