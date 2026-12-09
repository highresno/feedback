// One backend for the whole UI: the Tauri app, or fake data when the UI runs in a plain browser (npm run dev).
import type { Backend } from "./types";
import { tauriBackend } from "./tauri";
import { mockBackend } from "./mock";

const inTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const api: Backend = inTauri ? tauriBackend : mockBackend;
export const isMock = !inTauri;

/** Local files (attachments, media) as URLs the webview can show. */
export const fileUrl = (path: string) => api.fileUrl(path);

export type * from "./types";
