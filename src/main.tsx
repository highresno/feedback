import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/nunito/400.css";
import "@fontsource/nunito/500.css";
import "@fontsource/nunito/600.css";
import "@fontsource/nunito/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@tabler/icons-webfont/dist/tabler-icons.min.css";
import "./ui/theme";
import "./ui/styles.css";
import "./ui/app.css";
import { App } from "./App";
import { loadAll, toast } from "./state/actions";
import { initUpdates } from "./features/updates/updates";
import { initVoiceEvents, resumeVoice } from "./features/voice/voice";
import { RecordPill } from "./features/voice/RecordPill";
import { L } from "./ui/labels";

// The same page runs in two windows: the app, and the recording pill (#pill)
const isPill = location.hash === "#pill";
if (isPill) document.documentElement.classList.add("pillwin");

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isPill ? <RecordPill /> : <App />}</StrictMode>,
);

// No browser menu on right-click; the app has its own menus
addEventListener("contextmenu", (e) => {
  if (!(e.target as HTMLElement).closest("input,textarea")) e.preventDefault();
});

if (!isPill) {
  loadAll().catch((e) => toast({ title: L.toast.error, body: String(e) }));
  initUpdates().catch(() => {});
  resumeVoice().catch(() => {});
  initVoiceEvents();
}
