// Theme lives in Settings (decision 0003): Windows (follows the system), Light or Dark.
import type { Settings } from "../api";

const media = window.matchMedia("(prefers-color-scheme: dark)");
let mode: Settings["theme"] =
  (localStorage.getItem("feedback-theme") as Settings["theme"]) || "system";

function apply() {
  const t = mode === "system" ? (media.matches ? "dark" : "light") : mode;
  document.documentElement.setAttribute("data-theme", t);
  document.documentElement.style.colorScheme = t;
}
media.addEventListener("change", apply);
apply();

export function setTheme(m: Settings["theme"]) {
  mode = m;
  // Cached so the first paint after a restart already has the right theme
  localStorage.setItem("feedback-theme", m);
  apply();
}
