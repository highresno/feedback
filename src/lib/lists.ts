// "- " and "1. " lines become lists. Shift+Enter continues a list, Shift+Enter on an empty item ends it.
export const LIST_LINE = /^(\s*)([-*•]|\d+[.)])\s(.*)$/;

export type TextBlock =
  | { kind: "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] };

export function textBlocks(t: string): TextBlock[] {
  const out: TextBlock[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) out.push({ kind: "p", text: buf.join("\n") });
    buf = [];
  };
  for (const line of t.split("\n")) {
    const m = LIST_LINE.exec(line);
    if (!m) {
      buf.push(line);
      continue;
    }
    flush();
    const kind = /\d/.test(m[2]) ? "ol" : "ul";
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.items.push(m[3]);
    else out.push({ kind, items: [m[3]] });
  }
  flush();
  return out;
}

/** Handles Shift+Enter inside a list line. Returns true when it changed the text. */
export function listEnter(
  e: React.KeyboardEvent<HTMLTextAreaElement>,
): boolean {
  const ta = e.currentTarget;
  if (
    e.key !== "Enter" ||
    !e.shiftKey ||
    e.nativeEvent.isComposing ||
    ta.selectionStart !== ta.selectionEnd
  )
    return false;
  const v = ta.value;
  const pos = ta.selectionStart;
  const ls = v.lastIndexOf("\n", pos - 1) + 1;
  const m = LIST_LINE.exec(v.slice(ls, pos));
  if (!m) return false;
  e.preventDefault();
  if (!m[3].trim()) ta.setRangeText("", ls, pos, "end");
  else {
    const n = /^\d+/.exec(m[2]);
    const marker = n ? +n[0] + 1 + m[2].slice(n[0].length) : m[2];
    ta.setRangeText("\n" + m[1] + marker + " ", pos, pos, "end");
  }
  return true;
}
