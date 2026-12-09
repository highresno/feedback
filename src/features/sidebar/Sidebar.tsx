// Project list on the left, with Prompts and Settings at the bottom.
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { DAY, dayLabel, hm } from "../../lib/format";
import { setState, useStore } from "../../state/store";
import { openDialog, openProject } from "../../state/actions";
import type { Project } from "../../api";
import { Avatar } from "../shared/Avatar";

function ProjectRow({ p }: { p: Project }) {
  const on = useStore((s) => s.view === "chat" && s.projectId === p.id);
  const sum = useStore((s) => s.summaries[p.id]);
  const last = sum?.lastAt ?? null;
  const preview = !sum?.lastKind
    ? L.sidebar.noNotes
    : sum.lastKind === "voice"
      ? L.sidebar.voice
      : sum.lastText ||
        (sum.lastKind === "image" ? L.sidebar.image : L.sidebar.file);
  const act = sum?.activeCount ?? 0;
  return (
    <button
      className={"pi" + (on ? " on" : "")}
      type="button"
      title={p.name}
      onClick={() => void openProject(p.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        setState({
          menu: { kind: "project", id: p.id, x: e.clientX, y: e.clientY },
        });
      }}
    >
      <Avatar name={p.name} icon={p.icon} />
      <span className="tx">
        <span className="r1">
          <b>{p.name}</b>
          <span>
            {last ? (Date.now() - last < DAY ? hm(last) : dayLabel(last)) : ""}
          </span>
        </span>
        <span className="r1">
          <span className="r2">{preview}</span>
          {act > 0 && (
            <span className="badge" title={L.sidebar.activeNotes(act)}>
              {act}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

export function Sidebar() {
  const projects = useStore((s) => s.projects);
  const view = useStore((s) => s.view);
  const promptCount = useStore((s) => s.prompts.length);
  const showArchived = useStore((s) => s.showArchived);
  const live = projects.filter((p) => !p.archived);
  const archived = projects.filter((p) => p.archived);
  return (
    <aside className="side" aria-label={L.sidebar.projects}>
      <div className="sidetop" data-tauri-drag-region>
        <span className="app" data-tauri-drag-region>
          <span className="logo">
            <Icon name="msg" size={14} />
          </span>
          {L.app}
        </span>
      </div>
      <div className="sidedyn">
        <div className="hd">
          <b>{L.sidebar.projects}</b>
          <button
            className="ib sm"
            type="button"
            aria-label={L.sidebar.newProject}
            title={L.sidebar.newProject}
            onClick={() => openDialog({ kind: "newProject" })}
          >
            <Icon name="plus" size={16} />
          </button>
        </div>
        <div className="plist">
          {live.map((p) => (
            <ProjectRow key={p.id} p={p} />
          ))}
          {archived.length > 0 && (
            <button
              className="disc arcdisc"
              type="button"
              aria-expanded={showArchived}
              onClick={() => setState({ showArchived: !showArchived })}
            >
              <span>{L.sidebar.archived(archived.length)}</span>
              <Icon name="chev" size={14} />
            </button>
          )}
          {showArchived && archived.map((p) => <ProjectRow key={p.id} p={p} />)}
        </div>
        <div className="ft">
          <button
            className={"nv" + (view === "prompts" ? " on" : "")}
            type="button"
            title={L.sidebar.prompts}
            onClick={() => setState({ view: "prompts", promptDetail: false })}
          >
            <Icon name="layers" />
            <span>{L.sidebar.prompts}</span>
            <span className="c">{promptCount}</span>
          </button>
          <button
            className="nv"
            type="button"
            title={L.sidebar.settings}
            onClick={() => openDialog({ kind: "settings" })}
          >
            <Icon name="settings" />
            <span>{L.sidebar.settings}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
