// One prompt: the draggable file card, actions, zip contents, the markdown and its images.
import { api, fileUrl } from "../../api";
import type { Prompt } from "../../api";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { dayLabel, daysLeft, hm, mmss, plural } from "../../lib/format";
import { setState } from "../../state/store";
import {
  attempt,
  copyPromptFile,
  copyText,
  isZip,
  openDialog,
  togglePin,
} from "../../state/actions";
import { FileCard } from "./FileCard";
import { TranscribeAgain } from "./TranscribeAgain";

export function kindLabel(r: Prompt) {
  if (r.kind === "voice")
    return (
      L.prompts.kind.voice +
      " · " +
      mmss(r.durationMs ?? 0) +
      " · " +
      plural(r.media.length, "screenshot")
    );
  return L.prompts.summary(r.noteCount, r.media.length, L.prompts.kind[r.kind]);
}

export function PromptDetail({ r }: { r: Prompt }) {
  const zip = isZip(r);
  const n = daysLeft(r.createdAt);
  const imgs = r.media.filter((m) => m.kind === "image");
  return (
    <div className="w">
      <button
        className="btn ghost sm backbtn"
        type="button"
        style={{ alignSelf: "flex-start" }}
        onClick={() => setState({ promptDetail: false })}
      >
        <Icon name="back" size={14} />
        {L.prompts.back}
      </button>
      <FileCard r={r} />
      <div>
        <div className="sub">
          {r.projectName} · {kindLabel(r)} · {dayLabel(r.createdAt)}{" "}
          {hm(r.createdAt)} · {L.prompts.keep(r.pinned, n)}
        </div>
      </div>
      <div className="bn">
        {zip ? (
          <>
            <button
              className="btn sec"
              type="button"
              onClick={() => void copyPromptFile(r)}
            >
              <Icon name="zip" size={16} />
              {L.prompts.copyZip}
            </button>
            <button
              className="btn sec"
              type="button"
              onClick={() => void attempt(() => api.revealPath(r.path))}
            >
              <Icon name="folder" size={16} />
              {L.prompts.showFolder}
            </button>
            <button
              className="btn sec"
              type="button"
              onClick={() => void copyText(r.markdown, L.toast.mdCopied)}
            >
              <Icon name="copy" size={16} />
              {L.prompts.copyMd}
            </button>
          </>
        ) : (
          <button
            className="btn sec"
            type="button"
            onClick={() => void copyText(r.markdown, L.toast.promptCopied)}
          >
            <Icon name="copy" size={16} />
            {L.prompts.copyPrompt}
          </button>
        )}
        <TranscribeAgain r={r} />
        <button
          className="btn sec"
          type="button"
          aria-pressed={r.pinned}
          onClick={() => void togglePin(r)}
        >
          <Icon name="pin" size={16} />
          {r.pinned ? L.prompts.unpin : L.prompts.pin}
        </button>
        <button
          className="btn danger"
          type="button"
          onClick={() => openDialog({ kind: "delPrompt", id: r.id })}
        >
          <Icon name="trash" size={16} />
          {L.prompts.delete}
        </button>
      </div>
      {zip && (
        <div className="tree" aria-label={L.prompts.zipContents}>
          <div>
            <Icon name="zip" size={14} />
            {r.name}.zip
          </div>
          <div className="in">
            <Icon name="file" size={14} />
            prompt.md
          </div>
          {r.media.length > 0 && (
            <div className="in">
              <Icon name="folder" size={14} />
              media/
            </div>
          )}
          {r.media.map((m) => (
            <div className="in" style={{ paddingLeft: 44 }} key={m.name}>
              <Icon name={m.kind === "image" ? "image" : "file"} size={14} />
              {m.name.replace("media/", "")}
            </div>
          ))}
        </div>
      )}
      <span className="lab">{zip ? L.prompts.promptMd : L.prompts.prompt}</span>
      <pre className="md">{r.markdown}</pre>
      {imgs.length > 0 && (
        <>
          <span className="lab">{L.prompts.media}</span>
          <div className="gal">
            {imgs.map((m) => (
              <figure key={m.name}>
                <button
                  className="thumb"
                  type="button"
                  aria-label={L.prompts.view(m.name)}
                  onClick={() =>
                    openDialog({
                      kind: "viewer",
                      src: fileUrl(m.src),
                      locked: true,
                    })
                  }
                >
                  <img src={fileUrl(m.src)} alt="" />
                </button>
                <figcaption>{m.name.replace("media/", "")}</figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
