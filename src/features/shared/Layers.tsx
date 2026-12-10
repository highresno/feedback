// Everything that floats above the app: the open dialog, the context menu, the toast and the update overlays.
import { L } from "../../ui/labels";
import { Icon } from "../../ui/Icon";
import { currentProject, useStore } from "../../state/store";
import { useState } from "react";
import {
  closeDialog,
  deleteNotes,
  deletePrompt,
  deletePrompts,
} from "../../state/actions";
import { BuildDialog } from "../build/BuildDialog";
import {
  IconDialog,
  NewProjectDialog,
  RenameDialog,
} from "../projects/ProjectDialogs";
import { SettingsDialog } from "../settings/SettingsDialog";
import { UpdateLayers } from "../updates/UpdateButton";
import { ContextMenu } from "./ContextMenu";
import { Dialog } from "./Dialog";
import { Toast } from "./Toast";

/** Delete all prompts in view. Pinned ones stay unless the box is ticked. */
function DeleteAllDialog({ projectId }: { projectId: string | null }) {
  const prompts = useStore((s) => s.prompts);
  const [withPinned, setWithPinned] = useState(false);
  const shown = prompts.filter((r) => !projectId || r.projectId === projectId);
  const pinned = shown.filter((r) => r.pinned).length;
  const ids = shown.filter((r) => withPinned || !r.pinned).map((r) => r.id);
  const name = projectId ? (shown[0]?.projectName ?? null) : null;
  return (
    <Dialog label={L.dialogs.delAll(ids.length, name)}>
      <h3>{L.dialogs.delAll(ids.length, name)}</h3>
      <p>{L.dialogs.delAllBody}</p>
      {pinned > 0 && (
        <label className="chkrow">
          <input
            type="checkbox"
            checked={withPinned}
            onChange={(e) => setWithPinned(e.target.checked)}
          />
          {L.dialogs.delAllPinned(pinned)}
        </label>
      )}
      <div className="bn">
        <button
          className="btn ghost"
          type="button"
          autoFocus
          onClick={closeDialog}
        >
          {L.dialogs.cancel}
        </button>
        <button
          className="btn dangerfill"
          type="button"
          disabled={!ids.length}
          onClick={() => void deletePrompts(ids)}
        >
          {L.dialogs.delAllYes(ids.length)}
        </button>
      </div>
    </Dialog>
  );
}

function Confirm({
  title,
  body,
  yes,
  onYes,
}: {
  title: string;
  body: string;
  yes: string;
  onYes: () => void;
}) {
  return (
    <Dialog label={title}>
      <h3>{title}</h3>
      <p>{body}</p>
      <div className="bn">
        <button className="btn ghost" type="button" onClick={closeDialog}>
          {L.dialogs.cancel}
        </button>
        <button
          className="btn dangerfill"
          type="button"
          autoFocus
          onClick={onYes}
        >
          {yes}
        </button>
      </div>
    </Dialog>
  );
}

function OpenDialog() {
  const d = useStore((s) => s.dialog);
  const project = useStore(currentProject);
  const selectedCount = useStore((s) => s.selected.length);
  const prompts = useStore((s) => s.prompts);
  if (!d) return null;
  switch (d.kind) {
    case "newProject":
      return <NewProjectDialog />;
    case "rename":
      return <RenameDialog projectId={d.projectId} />;
    case "icon":
      return <IconDialog projectId={d.projectId} />;
    case "build":
      return <BuildDialog plan={d.plan} images={d.images} files={d.files} />;
    case "settings":
      return <SettingsDialog />;
    case "delNote":
      return (
        <Confirm
          title={L.dialogs.delNote}
          body={L.dialogs.delNoteBody(project?.name ?? "")}
          yes={L.dialogs.delNoteYes}
          onYes={() => void deleteNotes([d.id])}
        />
      );
    case "delMany":
      return (
        <Confirm
          title={L.dialogs.delMany(d.ids.length)}
          body={L.dialogs.delManyBody(
            project?.name ?? "",
            selectedCount > d.ids.length,
          )}
          yes={L.dialogs.delManyYes}
          onYes={() => void deleteNotes(d.ids)}
        />
      );
    case "delPrompt": {
      const r = prompts.find((x) => x.id === d.id);
      if (!r) return null;
      return (
        <Confirm
          title={L.dialogs.delPrompt(r.name)}
          body={
            r.kind === "voice"
              ? L.dialogs.delPromptVoice
              : L.dialogs.delPromptBody(r.noteCount, r.projectName)
          }
          yes={L.dialogs.delPromptYes}
          onYes={() => void deletePrompt(r.id)}
        />
      );
    }
    case "delAll":
      return <DeleteAllDialog projectId={d.projectId} />;
    case "viewer":
      return (
        <Dialog
          label={L.dialogs.image}
          wide
          style={{ padding: "var(--space-3)" }}
        >
          <img
            src={d.src}
            alt=""
            style={{
              width: "100%",
              borderRadius: "var(--radius-md)",
              display: "block",
            }}
          />
          <div className="bn">
            <span
              className="grow muted"
              style={{
                alignSelf: "center",
                fontSize: 13,
                display: "flex",
                gap: 6,
                alignItems: "center",
              }}
            >
              {d.locked && (
                <>
                  <Icon name="lock" size={13} />
                  {L.dialogs.locked}
                </>
              )}
            </span>
            <button
              className="btn sec"
              type="button"
              autoFocus
              onClick={closeDialog}
            >
              {L.dialogs.close}
            </button>
          </div>
        </Dialog>
      );
  }
}

export function Layers() {
  return (
    <div id="layers">
      <OpenDialog />
      <ContextMenu />
      <Toast />
      <UpdateLayers />
    </div>
  );
}
