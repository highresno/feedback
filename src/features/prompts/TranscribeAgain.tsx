// "Transcribe again" for a voice prompt whose recording is still kept (30 days).
import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import type { Prompt, TranscribeAgain as Again } from "../../api";
import { Icon } from "../../ui/Icon";
import { L } from "../../ui/labels";
import { attempt, refresh, toast } from "../../state/actions";

export function TranscribeAgain({ r }: { r: Prompt }) {
  const [st, setSt] = useState<Again | null>(null);
  const timer = useRef(0);
  const mine = st?.running && st.promptId === r.id;

  const poll = async () => {
    const s = await api.transcribeAgainStatus().catch(() => null);
    setSt(s);
    if (s && !s.running) {
      clearInterval(timer.current);
      timer.current = 0;
      if (s.promptId !== r.id) return;
      if (s.error) toast({ title: L.prompts.againFailed, body: s.error });
      else {
        toast(
          { title: L.prompts.againDone, body: L.prompts.againDoneBody },
          2400,
        );
        await refresh();
      }
    }
  };
  const watch = () => {
    clearInterval(timer.current);
    timer.current = window.setInterval(() => void poll(), 300);
  };

  // Pick up a run that is still going (the detail was closed and opened again)
  useEffect(() => {
    void api.transcribeAgainStatus().then((s) => {
      setSt(s);
      if (s.running && s.promptId === r.id) watch();
    });
    return () => clearInterval(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id]);

  if (!r.hasAudio) return null;
  return (
    <button
      className="btn sec"
      type="button"
      title={L.prompts.againHint}
      disabled={!!st?.running}
      onClick={async () => {
        const ok = await attempt(() =>
          api.transcribeAgain(r.id).then(() => true),
        );
        if (ok) {
          setSt({
            promptId: r.id,
            running: true,
            progress: { pct: 0, detail: "" },
            error: null,
          });
          watch();
        }
      }}
    >
      <Icon name="refresh" size={16} />
      {mine ? L.prompts.againRunning(st!.progress.pct) : L.prompts.again}
    </button>
  );
}
