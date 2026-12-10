// The recording pill: a small always-on-top window while recording from another app (Ctrl+Alt+R).
// A drag handle and a pulsing red line; click the line for time, project, screenshots, Pause and Stop.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, fileUrl } from "../../api";
import type { Project } from "../../api";
import { mmss } from "../../lib/format";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { Avatar } from "../shared/Avatar";
import * as V from "./voice";

export function RecordPill() {
  const { status: s, levels } = V.useVoice();
  const [open, setOpen] = useState(false);
  const [projOpen, setProjOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [flash, setFlash] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [shortcut, setShortcut] = useState("Ctrl+Alt+R");
  const root = useRef<HTMLDivElement>(null);
  const shots = useRef(0);

  useEffect(() => {
    void V.resumeVoice();
    api.on("voice-changed", () => {
      setDone(null);
      void V.resumeVoice();
    });
    api.on<string>("pill-done", (name) => setDone(name));
    void api.getSettings().then((x) => setShortcut(x.recordShortcut));
  }, []);

  // A new screenshot makes the line and the counter flash
  const n = s?.captures.length ?? 0;
  useEffect(() => {
    if (n > shots.current) {
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 900);
      shots.current = n;
      return () => clearTimeout(t);
    }
    shots.current = n;
  }, [n]);

  const recording = s?.phase === "recording";
  const noSound = recording && !!s?.noSound;
  const expanded = open || projOpen || !recording || !!done || noSound;

  // Controls open away from the nearest screen edge (below in the top half, above in the bottom)
  useEffect(() => {
    if (expanded) void api.pill.inTopHalf().then((top) => setUp(!top));
  }, [expanded]);

  // The window is exactly as big as what is shown
  const size = useRef("");
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const w = Math.ceil(r.width),
      h = Math.ceil(r.height);
    if (size.current === `${w}x${h}`) return;
    size.current = `${w}x${h}`;
    void api.pill.fit(w, h, up ? "up" : "down");
  });

  if (!s?.active && !done) return <div ref={root} className="pillwin-root" />;

  const toggleOpen = () => {
    setOpen(!open);
    setProjOpen(false);
  };
  const openProjects = async () => {
    if (!projOpen)
      setProjects((await api.listProjects()).filter((p) => !p.archived));
    setProjOpen(!projOpen);
  };
  const project = projects.find((p) => p.id === s?.projectId);
  const last = s?.captures[n - 1];
  const bars = Array.from(
    { length: 10 },
    (_, i) => levels[levels.length - 10 + i] ?? 0,
  );

  let bar;
  if (done)
    bar = (
      <>
        <Icon name="check" size={15} />
        <span>{L.pill.copied}</span>
      </>
    );
  else if (s && !recording)
    bar = (
      <>
        <span className="spin">
          <Icon name="refresh" size={15} />
        </span>
        <span>{L.pill.transcribing}</span>
        <span className="tnum">{Math.round((s.progress.pct || 0) * 100)}%</span>
      </>
    );
  else if (s)
    bar = (
      <>
        <span className={"recdot" + (s.paused ? " off" : "")} />
        <span className="timer tnum">{mmss(s.elapsedMs)}</span>
        {noSound ? (
          <span className="mnosound" role="alert" title={L.voice.noSound}>
            <Icon name="mic" size={15} />
            {L.pill.noSound}
          </span>
        ) : (
          <div
            className={"wave sm" + (s.paused ? " off" : "")}
            aria-hidden="true"
          >
            {bars.map((l, i) => (
              <i
                key={i}
                style={{ height: (s.paused ? 12 : 12 + l * 88) + "%" }}
              />
            ))}
          </div>
        )}
        <button
          className="mproj"
          type="button"
          aria-haspopup="listbox"
          aria-expanded={projOpen}
          title={L.pill.project}
          onClick={() => void openProjects()}
        >
          <ProjectName id={s.projectId} project={project} />
          <Icon name="chev" size={13} />
        </button>
        <span
          className={"mcap" + (flash ? " flash" : "")}
          title={L.pill.shotsHint}
        >
          {last?.kind === "image" ? (
            <img src={fileUrl(last.path)} alt="" />
          ) : (
            <Icon name="image" size={15} />
          )}
          <span className="tnum">{n}</span>
        </span>
        <button
          className="ib sm"
          type="button"
          aria-label={s.paused ? L.voice.resume : L.voice.pause}
          title={s.paused ? L.voice.resume : L.voice.pause}
          onClick={() => V.pause(!s.paused)}
        >
          <Icon name={s.paused ? "play" : "pause"} size={16} />
        </button>
        <button
          className="mstop"
          type="button"
          aria-label={L.voice.stop}
          title={L.pill.stopKey(shortcut)}
          onClick={() => {
            setOpen(false);
            setProjOpen(false);
            V.stop();
          }}
        >
          <Icon name="stop" size={14} />
          {L.voice.stop}
        </button>
      </>
    );

  const menu = projOpen && (
    <div className="apm mpm" role="listbox" aria-label={L.pill.project}>
      {projects.map((p) => (
        <button
          key={p.id}
          type="button"
          role="option"
          aria-selected={p.id === s?.projectId}
          onClick={() => {
            setProjOpen(false);
            void api.voice.setProject(p.id).then(() => V.resumeVoice());
          }}
        >
          <Avatar name={p.name} icon={p.icon} />
          <span className="nm">{p.name}</span>
          {p.id === s?.projectId && <Icon name="check" size={14} />}
        </button>
      ))}
    </div>
  );

  return (
    <div ref={root} className={"pillwin-root" + (up ? " up" : "")}>
      <div
        className={
          "mini" +
          (expanded ? " open" : "") +
          (flash ? " ping" : "") +
          (s?.paused ? " paused" : "") +
          (noSound ? " nosound" : "")
        }
        role="status"
        aria-label={L.pill.label}
      >
        <span className="mpill">
          <span
            className="mhandle"
            title={L.pill.drag}
            aria-hidden="true"
            onPointerDown={(e) => {
              e.preventDefault();
              api.pill.drag();
            }}
          >
            <Icon name="dragdots" size={14} />
          </span>
          <button
            className="mline"
            type="button"
            aria-label={open ? L.pill.hide : L.pill.show}
            aria-expanded={open}
            onClick={toggleOpen}
          >
            <i />
          </button>
        </span>
      </div>
      {expanded && <div className="mfull">{bar}</div>}
      {menu}
    </div>
  );
}

/** The project name, fetched once when the switcher has not loaded the list yet. */
function ProjectName({ id, project }: { id: string; project?: Project }) {
  const [p, setP] = useState<Project | undefined>(project);
  useEffect(() => {
    if (project) return setP(project);
    void api.listProjects().then((l) => setP(l.find((x) => x.id === id)));
  }, [id, project]);
  if (!p) return null;
  return (
    <>
      <Avatar name={p.name} icon={p.icon} />
      <span>{p.name}</span>
    </>
  );
}
