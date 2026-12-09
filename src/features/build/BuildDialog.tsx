// Build prompt: shows what goes in (all active notes), then copies the text or saves and copies the zip.
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import type { Plan } from "../../api";
import { closeDialog, commitBuild } from "../../state/actions";
import { Dialog } from "../shared/Dialog";

export function BuildDialog({
  plan,
  images,
  files,
}: {
  plan: Plan;
  images: number;
  files: number;
}) {
  const zip = plan.kind === "zip";
  return (
    <Dialog label={L.build.title} wide sticky>
      <div>
        <h3>{L.build.title}</h3>
        <div className="mono muted" style={{ marginTop: 2 }}>
          {plan.name}
          {zip ? ".zip" : ""}
        </div>
      </div>
      <div className="sumrow">
        <span className="s">
          <Icon name="msg" size={15} />
          <b>{plan.noteCount}</b> {L.build.notes(plan.noteCount)}
        </span>
        {images > 0 && (
          <span className="s">
            <Icon name="image" size={15} />
            <b>{images}</b> {L.build.images(images)}
          </span>
        )}
        {files > 0 && (
          <span className="s">
            <Icon name="file" size={15} />
            <b>{files}</b> {L.build.files(files)}
          </span>
        )}
        <span className="s">
          <Icon name={zip ? "zip" : "copy"} size={15} />
          {zip ? L.build.zip : L.build.text}
        </span>
      </div>
      <pre className="md">{plan.markdown}</pre>
      <div className="bn">
        <span
          className="grow muted"
          style={{ alignSelf: "center", fontSize: 13 }}
        >
          {L.build.all}
        </span>
        <button className="btn ghost" type="button" onClick={closeDialog}>
          {L.dialogs.cancel}
        </button>
        <button
          className="btn primary"
          type="button"
          autoFocus
          onClick={() => void commitBuild()}
        >
          <Icon name={zip ? "zip" : "copy"} size={16} />
          {zip ? L.build.saveZip : L.build.copy}
        </button>
      </div>
    </Dialog>
  );
}
