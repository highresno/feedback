// Prompts: every built prompt for 30 days (pinned ones for good), filtered by project from a one-line dropdown.
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { daysLeft } from "../../lib/format";
import { setState, useStore } from "../../state/store";
import { openDialog } from "../../state/actions";
import type { Project, Prompt } from "../../api";
import { Avatar } from "../shared/Avatar";
import { PromptDetail, kindLabel } from "./PromptDetail";

const AllIcon = () => (
  <span className="av">
    <Icon name="layers" size={14} />
  </span>
);

function Row({ r, on }: { r: Prompt; on: boolean }) {
  const n = daysLeft(r.createdAt);
  return (
    <button
      className={"ai" + (on ? " on" : "")}
      type="button"
      onClick={() => setState({ promptSel: r.id, promptDetail: true })}
    >
      <span className="k">
        <Icon
          name={r.kind === "voice" ? "mic" : r.kind === "zip" ? "zip" : "file"}
          size={16}
        />
      </span>
      <span className="tx">
        <b>{r.name}</b>
        <span>
          {r.projectName} · {kindLabel(r)}
        </span>
      </span>
      {r.pinned ? (
        <span className="exp">
          <Icon name="pin" size={13} />
          {L.prompts.pinned}
        </span>
      ) : (
        <span className={"exp" + (n <= 3 ? " soon" : "")}>
          <Icon name="clock" size={13} />
          {L.prompts.daysLeft(n)}
        </span>
      )}
    </button>
  );
}

function ProjectFilter({
  all,
  projects,
}: {
  all: Prompt[];
  projects: Project[];
}) {
  const filter = useStore((s) => s.promptFilter);
  const open = useStore((s) => s.filterOpen);
  const ids = [...new Set(all.map((r) => r.projectId))];
  if (ids.length < 2) return null;
  const project = (id: string) =>
    projects.find((p) => p.id === id) ?? {
      name: all.find((r) => r.projectId === id)?.projectName ?? "?",
      icon: null,
    };
  const cur = filter ? project(filter) : null;
  const count = filter
    ? all.filter((r) => r.projectId === filter).length
    : all.length;
  const option = (
    id: string,
    label: string,
    av: React.ReactNode,
    n: number,
  ) => (
    <button
      key={id || "all"}
      type="button"
      role="option"
      aria-selected={(filter ?? "") === id}
      onClick={() =>
        setState({
          promptFilter: id || null,
          promptSel: null,
          filterOpen: false,
        })
      }
    >
      {av}
      <span className="nm">{label}</span>
      <span className="ct">{n}</span>
      {(filter ?? "") === id && <Icon name="check" size={14} />}
    </button>
  );
  return (
    <div className="apj">
      <button
        type="button"
        className="apb"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setState({ filterOpen: !open })}
      >
        {cur ? <Avatar name={cur.name} icon={cur.icon} /> : <AllIcon />}
        <span className="nm">{cur ? cur.name : L.prompts.allProjects}</span>
        <span className="ct">{count}</span>
        <Icon name="chev" size={14} />
      </button>
      {open && (
        <div className="apm" role="listbox" aria-label={L.prompts.project}>
          {option("", L.prompts.allProjects, <AllIcon />, all.length)}
          {ids.map((id) => {
            const p = project(id);
            return option(
              id,
              p.name,
              <Avatar name={p.name} icon={p.icon} />,
              all.filter((r) => r.projectId === id).length,
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PromptsView() {
  const prompts = useStore((s) => s.prompts);
  const projects = useStore((s) => s.projects);
  const filter = useStore((s) => s.promptFilter);
  const sel = useStore((s) => s.promptSel);
  const detail = useStore((s) => s.promptDetail);
  const all = [...prompts].sort((a, b) => b.createdAt - a.createdAt);
  const list = filter ? all.filter((r) => r.projectId === filter) : all;
  if (!list.length)
    return (
      <div className="empty">
        <div className="in">
          <span className="glyph">
            <Icon name="archive" size={22} />
          </span>
          <b>{L.prompts.emptyTitle}</b>
          <p>{L.prompts.empty}</p>
        </div>
      </div>
    );
  const current = list.find((r) => r.id === sel) ?? list[0];
  const pinned = list.filter((r) => r.pinned);
  const rest = list.filter((r) => !r.pinned);
  return (
    <div className={"arch" + (detail ? " det" : "")}>
      <div className="alist" role="list">
        <ProjectFilter all={all} projects={projects} />
        <button
          className="btn ghost sm adel"
          type="button"
          onClick={() => openDialog({ kind: "delAll", projectId: filter })}
        >
          <Icon name="trash" size={14} />
          {L.prompts.deleteAll}
        </button>
        {pinned.length > 0 && <h5>{L.prompts.pinned}</h5>}
        {pinned.map((r) => (
          <Row key={r.id} r={r} on={r.id === current.id} />
        ))}
        {rest.length > 0 && <h5>{L.prompts.last30}</h5>}
        {rest.map((r) => (
          <Row key={r.id} r={r} on={r.id === current.id} />
        ))}
      </div>
      <div className="adet">
        <PromptDetail r={current} />
      </div>
    </div>
  );
}
