// Small formatting helpers shared by the whole UI.
export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export const pad = (n: number) => String(n).padStart(2, "0");
export const hm = (t: number) => {
  const d = new Date(t);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
};
export const ymd = (t: number) => {
  const d = new Date(t);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
};
export const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return pad(Math.floor(s / 60)) + ":" + pad(s % 60);
};
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** "just now", "5 min ago", "3 h ago", "2 d ago" */
export const rel = (t: number) => {
  const d = Date.now() - t;
  if (d < 45_000) return "just now";
  if (d < HOUR) return Math.max(1, Math.round(d / MIN)) + " min ago";
  if (d < DAY) return Math.round(d / HOUR) + " h ago";
  return Math.round(d / DAY) + " d ago";
};

/** "Today", "Yesterday" or "Mon 8 Dec" */
export const dayLabel = (t: number) => {
  const a = new Date(t);
  const b = new Date();
  const da = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const db = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  const n = Math.round((db - da) / DAY);
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  return a.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
};

export const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");

export const bytes = (b: number) =>
  b < 1024
    ? b + " B"
    : b < 1_048_576
      ? Math.round(b / 1024) + " KB"
      : (b / 1_048_576).toFixed(1) + " MB";

/** Days left before a prompt is deleted (30 days unless pinned). */
export const daysLeft = (createdAt: number) =>
  Math.max(0, Math.ceil((createdAt + 30 * DAY - Date.now()) / DAY));
