// Right-click menus for notes and projects.
import { useLayoutEffect, useRef } from "react";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { getState, setState, useStore } from "../../state/store";
import {
  archiveProject,
  copyText,
  openDialog,
  openPrompt,
} from "../../state/actions";

export function ContextMenu() {
  const menu = useStore((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m || !menu) return;
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(menu.x, innerWidth - r.width - 8) + "px";
    m.style.top = Math.min(menu.y, innerHeight - r.height - 8) + "px";
    m.querySelector("button")?.focus();
  }, [menu]);
  if (!menu) return null;
  const close = () => setState({ menu: null });
  const s = getState();

  if (menu.kind === "project") {
    const p = s.projects.find((x) => x.id === menu.id);
    if (!p) return null;
    return (
      <div className="menu" role="menu" ref={ref} aria-label={L.menu.project}>
        <button
          type="button"
          role="menuitem"
          onClick={() => openDialog({ kind: "icon", projectId: p.id })}
        >
          <Icon name="image" size={15} />
          {L.menu.changeIcon}
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => openDialog({ kind: "rename", projectId: p.id })}
        >
          <Icon name="pencil" size={15} />
          {L.menu.rename}
        </button>
        <hr />
        <button
          type="button"
          role="menuitem"
          onClick={() => (close(), void archiveProject(p.id, !p.archived))}
        >
          <Icon name="archive" size={15} />
          {p.archived ? L.menu.unarchive : L.menu.archive}
        </button>
      </div>
    );
  }

  const it = s.items.find((x) => x.id === menu.id);
  if (!it) return null;
  const used = !!it.usedBy;
  return (
    <div className="menu" role="menu" ref={ref} aria-label={L.menu.note}>
      {!used && (
        <button
          type="button"
          role="menuitem"
          onClick={() => setState({ menu: null, editing: it.id })}
        >
          <Icon name="pencil" size={15} />
          {L.menu.edit}
        </button>
      )}
      {it.text && (
        <button
          type="button"
          role="menuitem"
          onClick={() => (close(), void copyText(it.text))}
        >
          <Icon name="copy" size={15} />
          {L.menu.copyText}
        </button>
      )}
      {used && (
        <button
          type="button"
          role="menuitem"
          onClick={() => (close(), openPrompt(it.usedBy!))}
        >
          <Icon name="archive" size={15} />
          {L.menu.openPrompt}
        </button>
      )}
      {!used && (
        <>
          <hr />
          <button
            type="button"
            role="menuitem"
            className="dz"
            onClick={() => openDialog({ kind: "delNote", id: it.id })}
          >
            <Icon name="trash" size={15} />
            {L.menu.delete}
          </button>
        </>
      )}
    </div>
  );
}
