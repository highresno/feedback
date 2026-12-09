// New project (icon picked from the name as you type), rename, and change icon.
import { useMemo, useState } from "react";
import { L } from "../../ui/labels";
import { autoIcon, iconList, tablerNames } from "../../lib/iconSearch";
import { getState, useStore } from "../../state/store";
import {
  closeDialog,
  createProject,
  renameProject,
  setProjectIcon,
} from "../../state/actions";
import { Avatar } from "../shared/Avatar";
import { Dialog } from "../shared/Dialog";

const MAX = 84;

function IconPicker({
  selected,
  onPick,
  autoFocus,
  query,
  setQuery,
}: {
  selected: string | null;
  onPick: (icon: string) => void;
  autoFocus?: boolean;
  query: string;
  setQuery: (q: string) => void;
}) {
  const list = useMemo(() => iconList(query), [query]);
  const shown = list.slice(0, MAX);
  return (
    <div className="fld">
      <span>{L.dialogs.iconLabel}</span>
      <input
        className="inp"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={L.dialogs.searchIcons(tablerNames().length)}
        aria-label={L.dialogs.searchIconsLabel}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (shown[0]) onPick(shown[0]);
          }
        }}
      />
      <div className="icgrid" role="listbox" aria-label={L.dialogs.icons}>
        {!shown.length && (
          <p className="muted" style={{ gridColumn: "1/-1", margin: "8px 0" }}>
            {L.dialogs.noIcons}
          </p>
        )}
        {shown.map((n) => (
          <button
            key={n}
            type="button"
            className={"icb" + (n === selected ? " on" : "")}
            title={n}
            aria-label={n}
            aria-pressed={n === selected}
            onClick={() => onPick(n)}
          >
            <i className={"ti ti-" + n} aria-hidden="true" />
          </button>
        ))}
        {list.length > MAX && (
          <p
            className="muted"
            style={{ gridColumn: "1/-1", fontSize: 12, margin: "4px 0 0" }}
          >
            {L.dialogs.moreIcons(list.length - MAX)}
          </p>
        )}
      </div>
    </div>
  );
}

export function NewProjectDialog() {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  // Until the user picks one, the icon follows the name
  const icon = picked ?? (query.trim() ? null : autoIcon(name));
  const submit = async () => {
    const n = name.trim();
    if (!n) return setError(L.dialogs.nameMissing);
    if (
      getState().projects.some((p) => p.name.toLowerCase() === n.toLowerCase())
    )
      return setError(L.dialogs.nameTaken);
    try {
      await createProject(n, icon);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <Dialog label={L.dialogs.newProject} onSubmit={() => void submit()}>
      <h3>{L.dialogs.newProject}</h3>
      <div className="icprev">
        <Avatar name={name.trim() || "?"} icon={icon} />
        <label className="fld" style={{ flex: 1 }}>
          <span>{L.dialogs.name}</span>
          <input
            className="inp"
            autoFocus
            autoComplete="off"
            placeholder={L.dialogs.namePlaceholder}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
          />
        </label>
      </div>
      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}
      <IconPicker
        selected={icon}
        onPick={setPicked}
        query={query}
        setQuery={setQuery}
      />
      <div className="bn">
        <button className="btn ghost" type="button" onClick={closeDialog}>
          {L.dialogs.cancel}
        </button>
        <button className="btn primary" type="submit">
          {L.dialogs.create}
        </button>
      </div>
    </Dialog>
  );
}

export function RenameDialog({ projectId }: { projectId: string }) {
  const p = useStore((s) => s.projects.find((x) => x.id === projectId));
  const [name, setName] = useState(p?.name ?? "");
  const [error, setError] = useState("");
  if (!p) return null;
  const submit = async () => {
    const v = name.trim();
    if (!v) return setError(L.dialogs.nameMissing);
    if (
      getState().projects.some(
        (x) => x.id !== p.id && x.name.toLowerCase() === v.toLowerCase(),
      )
    )
      return setError(L.dialogs.nameTaken);
    try {
      await renameProject(p.id, v);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <Dialog label={L.dialogs.rename} onSubmit={() => void submit()}>
      <h3>{L.dialogs.rename}</h3>
      <label className="fld">
        <span>{L.dialogs.name}</span>
        <input
          className="inp"
          autoFocus
          autoComplete="off"
          value={name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}
      <p className="muted" style={{ fontSize: 13 }}>
        {L.dialogs.renameHint}
      </p>
      <div className="bn">
        <button className="btn ghost" type="button" onClick={closeDialog}>
          {L.dialogs.cancel}
        </button>
        <button className="btn primary" type="submit">
          {L.dialogs.renameYes}
        </button>
      </div>
    </Dialog>
  );
}

export function IconDialog({ projectId }: { projectId: string }) {
  const p = useStore((s) => s.projects.find((x) => x.id === projectId));
  const [icon, setIcon] = useState<string | null>(p?.icon ?? null);
  const [query, setQuery] = useState("");
  if (!p) return null;
  return (
    <Dialog label={L.dialogs.icon}>
      <h3>{L.dialogs.icon}</h3>
      <div className="icprev">
        <Avatar name={p.name} icon={icon} />
        <b>{p.name}</b>
      </div>
      <IconPicker
        selected={icon}
        onPick={setIcon}
        autoFocus
        query={query}
        setQuery={setQuery}
      />
      <div className="bn">
        <button
          className="btn ghost"
          type="button"
          onClick={() => void setProjectIcon(p.id, null)}
        >
          {L.dialogs.useInitials}
        </button>
        <span className="grow" />
        <button className="btn ghost" type="button" onClick={closeDialog}>
          {L.dialogs.cancel}
        </button>
        <button
          className="btn primary"
          type="button"
          onClick={() => void setProjectIcon(p.id, icon)}
        >
          {L.dialogs.save}
        </button>
      </div>
    </Dialog>
  );
}
