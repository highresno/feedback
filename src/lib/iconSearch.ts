// Project icons: the Tabler webfont, searchable by name.
export const POPULAR = [
  "atom",
  "photo",
  "message-circle",
  "bug",
  "brush",
  "code",
  "device-desktop",
  "rocket",
  "bulb",
  "palette",
  "camera",
  "music",
  "book",
  "briefcase",
  "home",
  "heart",
  "star",
  "flame",
  "leaf",
  "world",
  "map-pin",
  "car",
  "plane",
  "shopping-cart",
  "chart-bar",
  "database",
  "server",
  "cloud",
  "lock",
  "key",
  "tool",
  "settings",
  "puzzle",
  "pencil",
  "writing",
  "microphone",
  "video",
  "device-gamepad-2",
  "school",
  "users",
  "user",
  "calendar",
  "clock",
  "mail",
  "phone",
  "robot",
  "brand-github",
  "terminal-2",
  "layout",
  "components",
  "vector",
  "typography",
  "color-swatch",
  "photo-edit",
  "wand",
  "sparkles",
  "target",
  "flag",
  "trophy",
  "building-store",
  "coffee",
  "paw",
  "plant-2",
  "pizza",
  "stethoscope",
  "currency-dollar",
  "headphones",
  "notebook",
  "cube",
];

let all: string[] | null = null;

/** Every icon name, read from the loaded Tabler stylesheet. */
export function tablerNames(): string[] {
  if (all) return all;
  const out = new Set<string>();
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const r of Array.from(rules)) {
      const sel = (r as CSSStyleRule).selectorText;
      if (!sel || !sel.startsWith(".ti-")) continue;
      for (const part of sel.split(",")) {
        const m = /^\.ti-([a-z0-9-]+)::?before$/.exec(part.trim());
        if (m) out.add(m[1]);
      }
    }
  }
  if (out.size) all = [...out];
  return all ?? POPULAR;
}

export function iconList(q: string): string[] {
  q = q.trim().toLowerCase();
  if (!q) return POPULAR;
  const words = q.split(/\s+/);
  return tablerNames()
    .filter((n) => words.every((w) => n.includes(w)))
    .sort(
      (a, b) =>
        (a === q ? 0 : 1) - (b === q ? 0 : 1) ||
        (a.startsWith(q) ? 0 : 1) - (b.startsWith(q) ? 0 : 1) ||
        a.length - b.length,
    );
}

/** Name to icon search: try each word, then shorter prefixes (at least 3 letters). First hit wins. */
export function nameQuery(name: string): string {
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9æøå]+/)
    .filter((w) => w.length > 1);
  for (const w of words)
    for (let k = w.length; k >= 3; k--) {
      const q = w.slice(0, k);
      if (iconList(q).length) return q;
    }
  return "";
}

export const autoIcon = (name: string): string | null => {
  const q = nameQuery(name);
  return q ? iconList(q)[0] : null;
};
