// The prompt as a real file: drag it into ChatGPT, Claude or a folder, double-click to open it.
import { api } from "../../api";
import type { Prompt } from "../../api";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { bytes } from "../../lib/format";
import { attempt, dragPrompt, isZip } from "../../state/actions";

/** The prompt as a file: drag it into ChatGPT, Claude or a folder, double-click to open it. */
export function FileCard({ r }: { r: Prompt }) {
  const zip = isZip(r);
  const file = r.name + (zip ? ".zip" : ".md");
  const open = () => void attempt(() => api.openPath(r.path));
  return (
    <div
      className="fcard"
      draggable
      tabIndex={0}
      role="button"
      aria-label={L.prompts.fileAria(file)}
      title={L.prompts.fileTip}
      onDragStart={(e) => {
        e.preventDefault();
        dragPrompt(r);
      }}
      onDoubleClick={open}
      onKeyDown={(e) => e.key === "Enter" && open()}
    >
      <span className="fi">
        <Icon name={zip ? "zip" : "file"} size={26} />
      </span>
      <span className="ft2">
        <b>{file}</b>
        <span>{L.prompts.fileSub(bytes(r.bytes))}</span>
      </span>
      <Icon name="dragdots" size={18} />
    </div>
  );
}
