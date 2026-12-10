// One note in the chat: text (with lists), images, files and its time. Used notes are locked.
import { useEffect, useRef } from "react";
import { fileUrl } from "../../api";
import type { Item } from "../../api";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { hm } from "../../lib/format";
import { listEnter, textBlocks } from "../../lib/lists";
import { getState, setState, useStore } from "../../state/store";
import {
  copyImage,
  copyText,
  openDialog,
  refresh,
  saveEdit,
  saveImage,
  selectNote,
} from "../../state/actions";
import { openMarkup } from "../markup/MarkupEditor";

export function NoteText({ text }: { text: string }) {
  const blocks = textBlocks(text);
  if (blocks.length === 1 && blocks[0].kind === "p") return <p>{text}</p>;
  return (
    <div className="txt">
      {blocks.map((b, i) =>
        b.kind === "p" ? (
          <p key={i}>{b.text}</p>
        ) : b.kind === "ul" ? (
          <ul key={i}>
            {b.items.map((x, j) => (
              <li key={j}>{x}</li>
            ))}
          </ul>
        ) : (
          <ol key={i}>
            {b.items.map((x, j) => (
              <li key={j}>{x}</li>
            ))}
          </ol>
        ),
      )}
    </div>
  );
}

function EditNote({ it }: { it: Item }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const t = ref.current!;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }, []);
  const save = () => void saveEdit(it.id, ref.current!.value);
  return (
    <div className="note edit">
      <textarea
        ref={ref}
        aria-label={L.chat.editNote}
        defaultValue={it.text}
        onKeyDown={(e) => {
          if (listEnter(e)) return;
          if (e.key === "Escape") setState({ editing: null });
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            save();
          }
        }}
      />
      <div className="bn">
        <button
          className="btn ghost sm"
          type="button"
          onClick={() => setState({ editing: null })}
        >
          {L.chat.cancel}
        </button>
        <button className="btn primary sm" type="button" onClick={save}>
          {L.chat.save}
        </button>
      </div>
    </div>
  );
}

let copyTimer = 0;

export function NoteBubble({ it }: { it: Item }) {
  const editing = useStore((s) => s.editing === it.id);
  const selected = useStore((s) => s.selected.includes(it.id));
  const promptName = useStore((s) =>
    it.usedBy ? s.prompts.find((r) => r.id === it.usedBy)?.name : undefined,
  );
  if (editing) return <EditNote it={it} />;
  const used = !!it.usedBy;
  const imgs = it.attachments.filter((a) => a.kind === "image");
  const files = it.attachments.filter((a) => a.kind !== "image");

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".thumb,.btools")) return;
    clearTimeout(copyTimer);
    if (e.detail > 1) return;
    const order = [
      ...document.querySelectorAll<HTMLElement>("#col [data-ctx]"),
    ].map((x) => x.dataset.ctx!);
    if ((e.ctrlKey || e.metaKey) && e.shiftKey)
      return selectNote(it.id, "range", order);
    if (e.shiftKey || e.ctrlKey || e.metaKey)
      return selectNote(it.id, "toggle", order);
    if (getState().selected.length) return setState({ selected: [] });
    const b = e.currentTarget;
    // Wait a moment so a double-click (edit) does not also copy
    copyTimer = window.setTimeout(() => {
      if (!it.text) return;
      void copyText(it.text);
      b.classList.remove("copied");
      void b.offsetWidth;
      b.classList.add("copied");
    }, 230);
  };

  return (
    <div className={"note" + (used ? " used" : "") + (selected ? " sel" : "")}>
      <div className="nrow">
        <div
          className="bub"
          data-ctx={it.id}
          title={used ? L.chat.bubbleTipUsed : L.chat.bubbleTip}
          onClick={onClick}
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest(".thumb,.btools")) return;
            clearTimeout(copyTimer);
            if (!used) setState({ editing: it.id });
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setState({
              menu: { kind: "note", id: it.id, x: e.clientX, y: e.clientY },
            });
          }}
        >
          {imgs.length > 0 && (
            <span
              className="btools"
              role="toolbar"
              aria-label={L.chat.imageActions}
            >
              <button
                type="button"
                aria-label={L.chat.saveImage}
                title={L.chat.saveImage}
                onClick={() => void saveImage(imgs[0].id)}
              >
                <Icon name="download" size={15} />
              </button>
              <button
                type="button"
                aria-label={L.chat.openLarge}
                title={L.chat.openLarge}
                onClick={() =>
                  openDialog({
                    kind: "viewer",
                    src: fileUrl(imgs[0].path),
                    locked: used,
                  })
                }
              >
                <Icon name="expand" size={15} />
              </button>
              <button
                type="button"
                aria-label={L.chat.copyImage}
                title={L.chat.copyImage}
                onClick={() => void copyImage(fileUrl(imgs[0].path))}
              >
                <Icon name="copy" size={15} />
              </button>
            </span>
          )}
          {it.text && <NoteText text={it.text} />}
          {imgs.length > 0 && (
            <div className="imgs">
              {imgs.map((a) => (
                <button
                  key={a.id}
                  className="thumb"
                  type="button"
                  aria-label={used ? L.chat.viewImage : L.markup.open}
                  title={used ? undefined : L.markup.open}
                  onClick={() =>
                    // Active notes: draw on the image; used notes are locked, so just view it
                    used
                      ? openDialog({
                          kind: "viewer",
                          src: fileUrl(a.path),
                          locked: used,
                        })
                      : openMarkup({
                          id: a.id,
                          fileName: a.fileName,
                          onSaved: () => void refresh(),
                        })
                  }
                >
                  <img src={fileUrl(a.path)} alt="" />
                  {a.basePath && <span className="mk">{L.markup.marked}</span>}
                </button>
              ))}
            </div>
          )}
          {files.map((f) => (
            <span className="fchip" key={f.id}>
              <Icon name="file" size={14} />
              {f.fileName}
            </span>
          ))}
          <span className="bt tnum">
            {used && (
              <span title={L.chat.lockedTip(promptName ?? "")}>
                <Icon name="lock" size={12} />
              </span>
            )}
            {hm(it.createdAt)}
          </span>
        </div>
        {used ? (
          <span className="more" aria-hidden="true" />
        ) : (
          <button
            className="more"
            type="button"
            aria-label={L.chat.deleteNote}
            title={L.chat.delete}
            onClick={() => openDialog({ kind: "delNote", id: it.id })}
          >
            <Icon name="trash" size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
