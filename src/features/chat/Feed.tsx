// The chat feed. Used notes stay collapsed: only the latest prompt shows as one line, older ones hide behind "N earlier prompts".
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { Item, Prompt } from "../../api";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { dayLabel, hm, mmss, plural } from "../../lib/format";
import { currentProject, setState, useStore } from "../../state/store";
import { dragPrompt, isZip, openPrompt } from "../../state/actions";
import { NoteBubble } from "./NoteBubble";

function PromptLink({ r }: { r: Prompt }) {
  return (
    <button
      type="button"
      draggable
      title={L.chat.promptLink}
      onClick={() => openPrompt(r.id)}
      onDragStart={(e) => {
        e.preventDefault();
        dragPrompt(r);
      }}
    >
      <Icon name={isZip(r) ? "zip" : "file"} size={14} />
      {r.name}
    </button>
  );
}

function VoiceCard({ it, r }: { it: Item; r: Prompt | undefined }) {
  return (
    <div className="note used">
      <div
        className="bub vcard"
        draggable={!!r}
        onDragStart={(e) => {
          e.preventDefault();
          if (r) dragPrompt(r);
        }}
      >
        <span className="vi">
          <Icon name="mic" size={16} />
        </span>
        <span>
          <b>{L.chat.voiceSession}</b>
          <span className="tnum">
            {mmss(it.voiceMs ?? 0)} ·{" "}
            {plural(it.voiceCaptures ?? 0, "screenshot")} · {hm(it.createdAt)}
          </span>
          {r && (
            <span className="vfn">
              <Icon name={isZip(r) ? "zip" : "file"} size={12} />
              {r.name}
              {isZip(r) ? ".zip" : ""}
            </span>
          )}
        </span>
        {r && (
          <button
            className="btn ghost sm"
            type="button"
            onClick={() => openPrompt(r.id)}
          >
            {L.chat.openPrompt}
          </button>
        )}
      </div>
    </div>
  );
}

function Empty({
  icon,
  title,
  body,
}: {
  icon: "search" | "pencil";
  title: string;
  body: string;
}) {
  return (
    <div className="empty" style={{ minHeight: "50vh" }}>
      <div className="in">
        <span className="glyph">
          <Icon name={icon} size={22} />
        </span>
        <b>{title}</b>
        <p>{body}</p>
      </div>
    </div>
  );
}

export function Feed() {
  const items = useStore((s) => s.items);
  const prompts = useStore((s) => s.prompts);
  const query = useStore((s) => s.query.trim().toLowerCase());
  const showOlder = useStore((s) => s.showOlder);
  const openGroups = useStore((s) => s.openGroups);
  const project = useStore(currentProject);
  const feed = useRef<HTMLDivElement>(null);
  const count = useRef(0);

  // Stay at the bottom when a note arrives, keep the scroll position otherwise
  useLayoutEffect(() => {
    const f = feed.current;
    if (!f) return;
    if (items.length !== count.current) f.scrollTop = f.scrollHeight;
    count.current = items.length;
  }, [items]);

  const list = query
    ? items.filter(
        (i) => i.kind === "note" && i.text.toLowerCase().includes(query),
      )
    : items;
  let body: ReactNode;
  if (query && !list.length)
    body = (
      <Empty
        icon="search"
        title={L.chat.noMatchTitle}
        body={L.chat.noMatch(project?.name ?? "", query)}
      />
    );
  else if (!list.length)
    body = (
      <Empty icon="pencil" title={L.chat.emptyTitle} body={L.chat.empty} />
    );
  else {
    const fold = !query;
    const prompt = (id: string | null) => prompts.find((r) => r.id === id);
    const latest = fold
      ? ([...list].reverse().find((x) => x.usedBy && x.kind === "note")
          ?.usedBy ?? null)
      : null;
    const older = fold
      ? new Set(
          list
            .filter((x) => x.usedBy && x.kind === "note" && x.usedBy !== latest)
            .map((x) => x.usedBy),
        ).size
      : 0;
    const out: ReactNode[] = [];
    if (older)
      out.push(
        <div className="divider fold" key="older">
          <button
            type="button"
            onClick={() => setState({ showOlder: !showOlder })}
            title={showOlder ? L.chat.hideEarlier : L.chat.showEarlier}
          >
            <Icon name={showOlder ? "chev" : "chevr"} size={14} />
            {showOlder ? L.chat.hideEarlier : L.chat.earlier(older)}
          </button>
        </div>,
      );
    let lastDay = "";
    list.forEach((it, i) => {
      // Voice cards always show; only note groups hide behind "N earlier prompts"
      if (
        fold &&
        !showOlder &&
        it.usedBy &&
        it.kind === "note" &&
        it.usedBy !== latest
      )
        return;
      const next = list[i + 1];
      const lastOfGroup = !!it.usedBy && (!next || next.usedBy !== it.usedBy);
      const r = prompt(it.usedBy);
      const folded =
        fold &&
        !!it.usedBy &&
        it.kind === "note" &&
        !openGroups.includes(it.usedBy);
      if (folded) {
        if (lastOfGroup && r) {
          const n = list.filter((x) => x.usedBy === it.usedBy).length;
          out.push(
            <div className="divider fold" key={"g" + r.id}>
              <button
                type="button"
                title={L.chat.showNotes}
                onClick={() => setState({ openGroups: [...openGroups, r.id] })}
              >
                <Icon name="chevr" size={14} />
                {L.chat.usedNotes(n)}
              </button>
              <PromptLink r={r} />
            </div>,
          );
        }
        return;
      }
      const dl = dayLabel(it.createdAt);
      if (dl !== lastDay) {
        out.push(
          <div className="day" key={"d" + it.id}>
            <span>
              <Icon name="cal" size={13} />
              {dl}
            </span>
          </div>,
        );
        lastDay = dl;
      }
      out.push(
        it.kind === "voice" ? (
          <VoiceCard key={it.id} it={it} r={r} />
        ) : (
          <NoteBubble key={it.id} it={it} />
        ),
      );
      if (lastOfGroup && r && r.kind !== "voice")
        out.push(
          <div className={"divider" + (fold ? " fold" : "")} key={"e" + r.id}>
            {fold && (
              <button
                type="button"
                title={L.chat.collapse}
                onClick={() =>
                  setState({ openGroups: openGroups.filter((x) => x !== r.id) })
                }
              >
                <Icon name="chev" size={14} />
                {L.chat.collapse}
              </button>
            )}
            <PromptLink r={r} />
          </div>,
        );
    });
    body = out;
  }
  return (
    <div className="feed" ref={feed}>
      <div className="col" id="col">
        {body}
      </div>
    </div>
  );
}
