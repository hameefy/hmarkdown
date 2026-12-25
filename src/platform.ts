// Everything that touches the operating system goes through this module.
// Inside the Tauri app it calls the Rust back end; in a plain browser (used for
// development and testing) it falls back to browser equivalents.

import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type Encoding = "utf-8" | "utf-8-bom" | "utf-16le" | "utf-16be";
export type Eol = "lf" | "crlf" | "cr";

export interface FileData {
  content: string; // "\n" line endings
  encoding: Encoding;
  eol: Eol;
  lossy: boolean; // some bytes could not be decoded
}

export interface LoadedFile extends FileData {
  path: string;
}

export const defaultEol: Eol = navigator.userAgent.includes("Windows") ? "crlf" : "lf";

/** Text that did not come from the back end (browser mode, sample, new document). */
export function textData(content: string): FileData {
  const eol: Eol = content.includes("\r\n") ? "crlf" : content.includes("\n") ? "lf" : defaultEol;
  return { content: content.replace(/\r\n?/g, "\n"), encoding: "utf-8", eol, lossy: false };
}

export const MD_EXTENSIONS = ["md", "markdown", "mdown", "mkd", "mkdn", "mdwn", "txt", "mmd", "mermaid"];

/** Files passed on the command line when the app started (file association). */
export async function launchFiles(): Promise<string[]> {
  if (!isTauri) return [];
  return invoke<string[]>("launch_files");
}

export async function readFile(path: string): Promise<LoadedFile> {
  if (!isTauri) throw new Error("Reading by path needs the desktop app.");
  const data = await invoke<FileData>("read_text_file", { path });
  return { path, ...data };
}

/**
 * Save a document. With `expected`, nothing is written if the file on disk no
 * longer holds that text ("conflict"). In a browser the file is downloaded.
 */
export async function saveFile(
  path: string,
  content: string,
  encoding: Encoding,
  eol: Eol,
  expected: string | null,
): Promise<"saved" | "conflict"> {
  if (isTauri) return invoke("save_text_file", { path, content, encoding, eol, expected });
  const text = eol === "crlf" ? content.replace(/\n/g, "\r\n") : content;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  a.download = path.split(/[\\/]/).pop() || "document.md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return "saved";
}

/** Ask where to save; null when the writer cancels. */
export async function pickSavePath(defaultPath: string): Promise<string | null> {
  if (!isTauri) return defaultPath;
  const mermaid = /\.(mmd|mermaid)$/i.test(defaultPath);
  return saveDialog({
    defaultPath,
    filters: [
      mermaid ? { name: "Mermaid diagram", extensions: ["mmd", "mermaid"] } : { name: "Markdown", extensions: ["md", "markdown"] },
      { name: "Text", extensions: ["txt"] },
    ],
  });
}

/** Called when the window is about to close; returning false keeps it open. */
export async function onCloseRequested(mayClose: () => Promise<boolean>): Promise<void> {
  if (isTauri) {
    await getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await mayClose())) event.preventDefault();
    });
  }
}

/** Ask the user for files to open. */
export async function pickFiles(): Promise<LoadedFile[] | string[]> {
  if (isTauri) {
    const picked = await openDialog({
      multiple: true,
      filters: [
        { name: "Markdown", extensions: MD_EXTENSIONS },
        { name: "All files", extensions: ["*"] },
      ],
    });
    if (!picked) return [];
    return Array.isArray(picked) ? picked : [picked];
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = MD_EXTENSIONS.map((e) => "." + e).join(",");
    input.onchange = async () => {
      const out: LoadedFile[] = [];
      for (const f of Array.from(input.files ?? [])) out.push({ path: f.name, ...textData(await f.text()) });
      resolve(out);
    };
    input.click();
  });
}

/** Start/stop watching a file for changes made by other programs. */
export async function watchFile(path: string): Promise<void> {
  if (isTauri) await invoke("watch_file", { path });
}
export async function unwatchFile(path: string): Promise<void> {
  if (isTauri) await invoke("unwatch_file", { path });
}

export async function onFileChanged(cb: (path: string) => void): Promise<void> {
  if (isTauri) await listen<string>("file-changed", (e) => cb(e.payload));
}

/** Files sent from a second launch (double-click while HMarkdown is open). */
export async function onOpenFiles(cb: (paths: string[]) => void): Promise<void> {
  if (isTauri) await listen<string[]>("open-files", (e) => cb(e.payload));
}

/** Files dropped onto the window. */
export async function onDrop(cb: (files: (string | LoadedFile)[]) => void, setHover: (on: boolean) => void): Promise<void> {
  if (isTauri) {
    await getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "enter" || e.payload.type === "over") setHover(true);
      else if (e.payload.type === "leave") setHover(false);
      else if (e.payload.type === "drop") { setHover(false); cb(e.payload.paths); }
    });
    return;
  }
  window.addEventListener("dragover", (e) => { e.preventDefault(); setHover(true); });
  window.addEventListener("dragleave", (e) => { if (!e.relatedTarget) setHover(false); });
  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    setHover(false);
    const out: LoadedFile[] = [];
    for (const f of Array.from(e.dataTransfer?.files ?? [])) out.push({ path: f.name, ...textData(await f.text()) });
    cb(out);
  });
}

/** URL the web view can load a local image from (asset protocol). */
export function localFileUrl(path: string): string {
  return isTauri ? convertFileSrc(path) : path;
}

export async function openExternal(url: string): Promise<void> {
  if (isTauri) await openUrl(url);
  else window.open(url, "_blank", "noopener");
}

/**
 * Open a local file with its Windows program. The back end does this only for
 * documents, pictures and the like; for any other type it shows the file in its
 * folder ("shown", or "refused" if that fails), so a link never runs a program.
 */
export async function openWithSystem(path: string): Promise<"opened" | "shown" | "refused"> {
  return isTauri ? invoke("open_linked_file", { path }) : "opened";
}

export async function setWindowTitle(title: string): Promise<void> {
  document.title = title;
  if (isTauri) await getCurrentWindow().setTitle(title);
}

/** The user's KaTeX macros file (created with examples on first use). */
export async function loadMacros(fallback: string): Promise<{ content: string; path: string }> {
  if (!isTauri) return { content: fallback, path: "" };
  return invoke("load_macros", { defaultContent: fallback });
}

/** One-click PDF export through WebView2's PrintToPdf. */
export async function exportPdf(suggestedName: string): Promise<string | null> {
  if (!isTauri) { window.print(); return null; }
  const target = await saveDialog({
    defaultPath: suggestedName,
    filters: [{ name: "PDF document", extensions: ["pdf"] }],
  });
  if (!target) return null;
  await invoke("export_pdf", { path: target });
  return target;
}

export function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}
