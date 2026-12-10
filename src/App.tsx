// The window: sidebar, chat or Prompts, the corner buttons and the floating layers.
import { useEffect } from "react";
import { Icon } from "./ui/Icon";
import { L } from "./ui/labels";
import { getState, setState, useStore } from "./state/store";
import { closeDialog, copySelected, toggleSide } from "./state/actions";
import { Sidebar } from "./features/sidebar/Sidebar";
import { ChatView } from "./features/chat/ChatView";
import { SEARCH_ID } from "./features/chat/SearchBox";
import { COMPOSER_ID } from "./features/chat/ChatView";
import { PromptsView } from "./features/prompts/PromptsView";
import { UpdateButton } from "./features/updates/UpdateButton";
import { closePop, useUpdates } from "./features/updates/updates";
import { WindowControls } from "./features/shared/WindowControls";
import { Layers } from "./features/shared/Layers";
import { VoiceOverlay } from "./features/voice/VoiceOverlay";
import { voiceOpen } from "./features/voice/voice";
import { MarkupEditor, markupOpen } from "./features/markup/MarkupEditor";
import { openDialog } from "./state/actions";

function FirstRun() {
  return (
    <div className="empty">
      <div className="in">
        <span className="glyph">
          <Icon name="msg" size={24} />
        </span>
        <b>{L.chat.startTitle}</b>
        <p>{L.chat.start}</p>
        <button
          className="btn primary"
          type="button"
          onClick={() => openDialog({ kind: "newProject" })}
        >
          <Icon name="plus" size={16} />
          {L.sidebar.newProject}
        </button>
      </div>
    </div>
  );
}

function useKeys() {
  const upd = useUpdates();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (markupOpen()) return; // the markup editor has its own keys
      const s = getState();
      const ae = document.activeElement as HTMLElement | null;
      const typing = ae?.tagName === "TEXTAREA" || ae?.tagName === "INPUT";
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.code === "Space" || e.key.toLowerCase() === "f")
      ) {
        e.preventDefault();
        if (s.view !== "chat" && s.projects.length) setState({ view: "chat" });
        requestAnimationFrame(() => {
          const i = document.getElementById(
            SEARCH_ID,
          ) as HTMLInputElement | null;
          i?.focus();
          i?.select();
        });
        return;
      }
      // Tab hides and shows the sidebar (when nothing else has focus, or from the note field)
      if (
        e.key === "Tab" &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !s.dialog &&
        !s.menu &&
        !upd.pop &&
        !upd.unsavedAsk
      ) {
        if (!ae || ae === document.body || ae.id === COMPOSER_ID) {
          e.preventDefault();
          toggleSide();
          return;
        }
      }
      if (voiceOpen()) return;
      if (e.key === "Escape") {
        if (s.menu) return setState({ menu: null });
        if (s.filterOpen) return setState({ filterOpen: false });
        if (s.dialog && s.dialog.kind !== "build") return closeDialog();
        if (s.dialog) return closeDialog();
        if (upd.pop) return closePop();
        if (s.selected.length) return setState({ selected: [] });
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "c" &&
        s.selected.length &&
        !s.dialog &&
        !typing
      ) {
        e.preventDefault();
        void copySelected();
        return;
      }
      if (e.key === "Delete" && s.selected.length && !s.dialog && !typing) {
        e.preventDefault();
        document
          .querySelector<HTMLButtonElement>("[data-seldel]:not([disabled])")
          ?.click();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [upd.pop, upd.unsavedAsk]);
}

export function App() {
  const ready = useStore((s) => s.ready);
  const view = useStore((s) => s.view);
  const hasProjects = useStore((s) => s.projects.length > 0);
  const sideHidden = useStore((s) => s.sideHidden);
  useKeys();
  if (!ready) return <div className="win" />;
  const sideLabel = sideHidden ? L.sidebar.show : L.sidebar.hide;
  return (
    <div
      className="win"
      onMouseDown={(e) => {
        const t = e.target as HTMLElement;
        const s = getState();
        // Clicks outside close the context menu, the update popover and the project filter
        if (s.menu && !t.closest(".menu")) setState({ menu: null });
        if (!t.closest(".pop") && !t.closest(".rbtn") && !t.closest(".toast"))
          closePop();
        if (s.filterOpen && !t.closest(".apj")) setState({ filterOpen: false });
      }}
    >
      <button
        className="ib sm sidebtn"
        type="button"
        aria-label={sideLabel}
        title={sideLabel}
        onClick={toggleSide}
      >
        <Icon name="side" size={17} />
      </button>
      <div className="corner">
        <UpdateButton />
        <WindowControls />
      </div>
      <div className={"main" + (sideHidden ? " noside" : "")}>
        <Sidebar />
        <main style={{ minHeight: 0, display: "grid" }}>
          {view === "prompts" ? (
            <PromptsView />
          ) : hasProjects ? (
            <ChatView />
          ) : (
            <FirstRun />
          )}
        </main>
      </div>
      <VoiceOverlay />
      <MarkupEditor />
      <Layers />
    </div>
  );
}
