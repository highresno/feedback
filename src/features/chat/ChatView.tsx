// A project chat: header with search and Build prompt, the feed, the composer and the selection bar.
import { useEffect, useRef, useState } from "react";
import { fileUrl } from "../../api";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { listEnter } from "../../lib/lists";
import {
  activeNotes,
  currentProject,
  setState,
  useStore,
} from "../../state/store";
import {
  addFiles,
  archiveProject,
  copySelected,
  openBuild,
  openDialog,
  removePending,
  replacePending,
  sendNote,
  setDraft,
} from "../../state/actions";
import { openMarkup } from "../markup/MarkupEditor";
import { Avatar } from "../shared/Avatar";
import { Feed } from "./Feed";
import { startVoice, voiceOpen } from "../voice/voice";
import { SearchBox } from "./SearchBox";

export const COMPOSER_ID = "ta";
const NONE: never[] = [];

function Composer({
  projectName,
  onDrag,
}: {
  projectName: string;
  onDrag: boolean;
}) {
  const pid = useStore((s) => s.projectId);
  const draft = useStore((s) =>
    s.projectId ? (s.drafts[s.projectId] ?? "") : "",
  );
  const pending = useStore((s) =>
    s.projectId ? (s.pending[s.projectId] ?? NONE) : NONE,
  );
  const ta = useRef<HTMLTextAreaElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = ta.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = Math.min(300, t.scrollHeight) + "px";
  }, [draft]);
  useEffect(() => ta.current?.focus(), [pid]);
  const canSend = !!draft.trim() || pending.length > 0;
  return (
    <div className="comp">
      <div className={"box" + (onDrag ? " drag" : "")}>
        <div className="atts">
          {pending.map((a) =>
            a.kind === "image" ? (
              <div className="att" key={a.id}>
                <img
                  src={fileUrl(a.path)}
                  alt={L.chat.attachedImage}
                  title={L.markup.open}
                  style={{ cursor: "pointer" }}
                  onClick={() =>
                    openMarkup({
                      id: a.id,
                      fileName: a.fileName,
                      onSaved: replacePending,
                    })
                  }
                />
                <button
                  className="x"
                  type="button"
                  aria-label={L.chat.remove}
                  onClick={() => void removePending(a.id)}
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
            ) : (
              <div className="att f" key={a.id}>
                <Icon name="file" size={14} />
                {a.fileName}
                <button
                  className="x"
                  type="button"
                  aria-label={L.chat.remove}
                  onClick={() => void removePending(a.id)}
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
            ),
          )}
        </div>
        <div className="crow">
          <button
            className="ib"
            type="button"
            aria-label={L.chat.attach}
            title={L.chat.attach}
            onClick={() => pick.current?.click()}
          >
            <Icon name="plus" />
          </button>
          <textarea
            id={COMPOSER_ID}
            ref={ta}
            rows={1}
            placeholder={L.chat.placeholder(projectName)}
            aria-label={L.chat.note}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (listEnter(e)) {
                setDraft(e.currentTarget.value);
                return;
              }
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void sendNote();
              }
            }}
            onPaste={(e) => {
              if (voiceOpen()) return;
              const files = [...e.clipboardData.files];
              if (files.length) {
                e.preventDefault();
                void addFiles(files);
              }
            }}
          />
          <button
            className="ib"
            type="button"
            aria-label={L.voice.record}
            title={L.voice.record}
            onClick={() => void startVoice()}
          >
            <Icon name="mic" />
          </button>
          <button
            className="send"
            type="button"
            aria-label={L.chat.sendLabel}
            title={L.chat.send}
            disabled={!canSend}
            onClick={() => void sendNote()}
          >
            <Icon name="up" size={18} />
          </button>
        </div>
      </div>
      <input
        ref={pick}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void addFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function SelectionBar() {
  const selected = useStore((s) => s.selected);
  const items = useStore((s) => s.items);
  if (!selected.length) return null;
  const deletable = selected.filter((id) => {
    const it = items.find((x) => x.id === id);
    return it && !it.usedBy;
  });
  return (
    <div
      className="selbar"
      role="toolbar"
      aria-label={L.chat.selected(selected.length)}
    >
      <b>{L.chat.selected(selected.length)}</b>
      <button
        className="btn sec sm"
        type="button"
        onClick={() => void copySelected()}
      >
        <Icon name="copy" size={14} />
        {L.chat.copy}
      </button>
      <button
        className="btn sec sm"
        type="button"
        data-seldel
        disabled={!deletable.length}
        title={deletable.length ? undefined : L.chat.lockedNotes}
        onClick={() => openDialog({ kind: "delMany", ids: deletable })}
      >
        <Icon name="trash" size={14} />
        {L.chat.deleteN(deletable.length, selected.length)}
      </button>
      <button
        className="ib sm"
        type="button"
        aria-label={L.chat.clearSel}
        title={L.chat.clearSel}
        onClick={() => setState({ selected: [] })}
      >
        <Icon name="x" size={15} />
      </button>
    </div>
  );
}

export function ChatView() {
  const p = useStore(currentProject);
  const active = useStore((s) => activeNotes(s).length);
  const selecting = useStore((s) => s.selected.length > 0);
  const [drag, setDrag] = useState(false);
  if (!p) return null;
  return (
    <section
      className={"chat" + (selecting ? " selecting" : "")}
      onDragOver={(e) => {
        if (p.archived) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);
      }}
      onDrop={(e) => {
        if (p.archived) return;
        e.preventDefault();
        setDrag(false);
        void addFiles([...e.dataTransfer.files]);
      }}
    >
      <div className="chd" data-tauri-drag-region>
        <button
          className="avb"
          type="button"
          aria-label={L.chat.changeIcon}
          title={L.chat.changeIcon}
          onClick={() => openDialog({ kind: "icon", projectId: p.id })}
        >
          <Avatar name={p.name} icon={p.icon} />
        </button>
        <div className="tx" data-tauri-drag-region>
          <b data-tauri-drag-region>{p.name}</b>
          <span data-tauri-drag-region>{L.chat.activeNotes(active)}</span>
        </div>
        <SearchBox />
        <button
          className="btn primary pill"
          type="button"
          disabled={!active || p.archived}
          title={active ? undefined : L.chat.writeFirst}
          onClick={() => void openBuild()}
        >
          <Icon name="layers" size={16} />
          <span className="lbl">{L.chat.build}</span>
        </button>
      </div>
      <Feed />
      {p.archived ? (
        <div className="comp">
          <div className="arcbar">
            <Icon name="archive" size={16} />
            <span>{L.chat.archived(p.name)}</span>
            <button
              className="btn sec sm"
              type="button"
              onClick={() => void archiveProject(p.id, false)}
            >
              {L.chat.unarchive}
            </button>
          </div>
        </div>
      ) : (
        <Composer projectName={p.name} onDrag={drag} />
      )}
      <SelectionBar />
    </section>
  );
}
