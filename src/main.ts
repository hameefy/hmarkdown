// HMarkdown - application controller: tabs, editing and saving, toolbar,
// keyboard, theme, printing/PDF, auto-reload, links and images.

import "katex/dist/katex.min.css";
import "./styles/app.css";
import "./styles/print.css";
import ghLight from "github-markdown-css/github-markdown-light.css?inline";
import ghDark from "github-markdown-css/github-markdown-dark.css?inline";
import hlLight from "highlight.js/styles/github.css?inline";
import hlDark from "highlight.js/styles/github-dark.css?inline";
import sampleDoc from "./sample.md?raw";

import { renderMarkdown, setUserMacros, DEFAULT_MACROS_FILE, isRemoteUrl, isNetworkPath, resolveRelative } from "./renderer";
import { renderMermaid, openDiagramViewer } from "./mermaidView";
import { prepareDiagram } from "./mermaidSource";
import { FindBar } from "./find";
import { SplitView } from "./editor/split";
import { ask, dialogOpen } from "./dialog";
import * as os from "./platform";
import type { EditorState } from "@codemirror/state";

type ThemeMode = "auto" | "light" | "dark";
type Theme = "light" | "dark";

interface Tab {
  id: number;
  path: string; // full path (desktop) or file name (browser)
  name: string;
  dir: string; // folder of the file, "" when unknown
  content: string; // the text shown, with "\n" line endings
  saved: string; // the text last known to be on disk
  encoding: os.Encoding;
  eol: os.Eol;
  lossy: boolean; // the file could not be decoded completely
  untitled: boolean; // not a file yet (new document, sample)
  editing: boolean; // split view open
  state: EditorState | null; // editor cursor and undo history
  editorTop: number;
  onDisk: os.LoadedFile | null; // an outside change waiting for the writer's decision
  saving: Promise<boolean> | null;
  renderTimer: number;
  renderMs: number;
  title: string;
  el: HTMLElement; // <article class="markdown-body">
  wrap: HTMLElement; // .hmd-doc
  scrollTop: number;
  remoteAllowed: boolean;
  watched: boolean;
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const docsEl = $("#hmd-docs");
const tabsEl = $("#hmd-tabs");
const welcomeEl = $("#hmd-welcome");
const toastEl = $("#hmd-toast");
const dropEl = $("#hmd-drop");

const tabs: Tab[] = [];
let active: Tab | null = null;
let nextId = 1;
let macrosPath = "";

const find = new FindBar($("#hmd-find"), () => active?.el ?? null);
const split = new SplitView(
  { pane: $("#hmd-editor"), host: $("#hmd-cm"), bar: $("#hmd-formatbar"), splitter: $("#hmd-splitter"), preview: docsEl },
  (text) => onEdit(text),
);
/** The tab whose text is in the editor. */
let shown: Tab | null = null;

const isDirty = (tab: Tab): boolean => tab.content !== tab.saved;
const lineCount = (text: string): number => text.split("\n").length;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

let toastTimer = 0;
function toast(msg: string, ms = 2200): void {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastEl.hidden = true), ms);
}

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() || p;
}
function dirName(p: string): string {
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return i > 0 ? p.slice(0, i) : "";
}
function samePath(a: string, b: string): boolean {
  return a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
}
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

function store<T>(key: string, value?: T): T | null {
  try {
    if (value !== undefined) localStorage.setItem("hmd." + key, JSON.stringify(value));
    const v = localStorage.getItem("hmd." + key);
    return v === null ? null : (JSON.parse(v) as T);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

let themeMode: ThemeMode = store<ThemeMode>("theme") ?? "auto";
let forcedTheme: Theme | null = null; // used while printing

function effectiveTheme(): Theme {
  if (forcedTheme) return forcedTheme;
  if (themeMode === "auto") return os.systemPrefersDark() ? "dark" : "light";
  return themeMode;
}

function applyTheme(): Theme {
  const t = effectiveTheme();
  document.documentElement.dataset.theme = t;
  $("#hmd-css-markdown").textContent = t === "dark" ? ghDark : ghLight;
  $("#hmd-css-code").textContent = t === "dark" ? hlDark : hlLight;
  const btn = $("#btn-theme");
  btn.dataset.mode = themeMode;
  btn.title = `Theme: ${themeMode === "auto" ? "follow Windows" : themeMode} (Ctrl+Shift+L)`;
  return t;
}

async function refreshDiagrams(): Promise<void> {
  if (active) await renderMermaid(active.el, effectiveTheme());
}

function cycleTheme(): void {
  themeMode = themeMode === "auto" ? "light" : themeMode === "light" ? "dark" : "auto";
  store("theme", themeMode);
  applyTheme();
  void refreshDiagrams();
  toast(`Theme: ${themeMode === "auto" ? "follow Windows" : themeMode}`);
}

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (themeMode === "auto") { applyTheme(); void refreshDiagrams(); }
});

// ---------------------------------------------------------------------------
// Zoom (document text only; the toolbar keeps its size)
// ---------------------------------------------------------------------------

let zoom = store<number>("zoom") ?? 1;
function setZoom(z: number): void {
  zoom = Math.min(Math.max(Math.round(z * 10) / 10, 0.5), 3);
  document.documentElement.style.setProperty("--hmd-zoom", String(zoom));
  store("zoom", zoom);
}

// ---------------------------------------------------------------------------
// Rendering a tab
// ---------------------------------------------------------------------------

async function renderTab(tab: Tab): Promise<void> {
  clearTimeout(tab.renderTimer);
  tab.renderTimer = 0;
  const started = performance.now();
  const { html, mermaid, macros, title, warnings } = renderMarkdown(tab.content, tab.name);
  tab.title = title;
  const opened = Array.from(tab.el.querySelectorAll("details"), (d) => d.open);
  tab.el.innerHTML = html;
  tab.el.querySelectorAll("details").forEach((d, i) => { if (opened[i] !== undefined) d.open = opened[i]; });
  for (const el of Array.from(tab.el.querySelectorAll<HTMLElement>(".hmd-mermaid[data-mermaid-index]"))) {
    el.dataset.source = mermaid[Number(el.dataset.mermaidIndex)] ?? "";
    el.dataset.prepared = prepareDiagram(el.dataset.source, macros);
  }
  postProcess(tab);

  const warn = tab.wrap.querySelector<HTMLElement>(".hmd-warnings")!;
  warn.hidden = warnings.length === 0;
  warn.textContent = warnings.join("  •  ");

  tab.renderMs = performance.now() - started;
  if (tab === active) {
    split.setPreview(tab.el, lineCount(tab.content));
    // Remembered diagrams appear at once; new ones when Mermaid has drawn them.
    await renderMermaid(tab.el, effectiveTheme());
  }
}

/** Update the preview shortly after typing stops; slower documents wait longer. */
function scheduleRender(tab: Tab): void {
  clearTimeout(tab.renderTimer);
  const delay = Math.min(Math.max(2 * tab.renderMs, 120), 900);
  tab.renderTimer = window.setTimeout(() => void refreshPreview(tab), delay);
}

async function refreshPreview(tab: Tab): Promise<void> {
  const done = renderTab(tab);
  if (tab === active) {
    split.sync("editor");
    find.refresh(false);
  }
  await done;
}

function postProcess(tab: Tab): void {
  // Images: local paths resolved next to the file; remote images held back.
  // Local images load at once (not lazily), so a missing one is reported straight away.
  let blocked = 0;
  tab.wrap.querySelector<HTMLElement>(".hmd-missing-banner")!.hidden = true;
  for (const img of Array.from(tab.el.querySelectorAll("img"))) {
    const src = img.getAttribute("src") ?? "";
    if (isNetworkPath(src)) {
      // Another computer (\\server or //server): never fetched, not even on request.
      noteMissingImage(tab, img, src);
      img.removeAttribute("src");
    } else if (isRemoteUrl(src)) {
      if (tab.remoteAllowed) watchRemoteImage(tab, img, src);
      else {
        img.dataset.remoteSrc = src;
        img.removeAttribute("src");
        img.classList.add("hmd-img-blocked");
        img.title = `Remote image blocked: ${src}`;
        blocked++;
      }
    } else if (src && !/^(data|blob|asset|https?):/i.test(src) && tab.dir) {
      img.addEventListener("error", () => noteMissingImage(tab, img, src), { once: true });
      img.src = os.localFileUrl(resolveRelative(tab.dir, src));
    } else if (!src && tab.dir) {
      // The sanitiser removes full computer paths such as C:/Users/...
      noteMissingImage(tab, img, img.alt || "a picture without a usable path");
    }
  }
  const banner = tab.wrap.querySelector<HTMLElement>(".hmd-remote-banner")!;
  banner.hidden = blocked === 0;
  banner.querySelector("button")!.hidden = false;
  banner.querySelector(".hmd-remote-count")!.textContent =
    `${blocked} remote image${blocked === 1 ? " is" : "s are"} blocked to keep HMarkdown offline.`;

  // External links: show where they go.
  for (const a of Array.from(tab.el.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    const href = a.getAttribute("href")!;
    if (isRemoteUrl(href)) a.title = a.title || href;
  }
}

/** A picture that is absent, outside the document's folder, or damaged. */
function noteMissingImage(tab: Tab, img: HTMLImageElement, src: string): void {
  if (!img.isConnected) return; // the document was rendered again meanwhile
  let name = src;
  try { name = decodeURIComponent(src); } catch { /* keep the path as written */ }
  img.dataset.missing = name;
  const missing = tab.el.querySelectorAll<HTMLImageElement>("img[data-missing]");
  const names = [...new Set(Array.from(missing, (i) => i.dataset.missing!))];
  const banner = tab.wrap.querySelector<HTMLElement>(".hmd-missing-banner")!;
  banner.querySelector(".hmd-missing-title")!.textContent =
    `${names.length} picture${names.length === 1 ? "" : "s"} could not be shown:`;
  banner.querySelector(".hmd-missing-list")!.textContent =
    names.slice(0, 5).join(", ") + (names.length > 5 ? ` and ${names.length - 5} more` : "");
  banner.hidden = false;
}

function loadRemoteImages(tab: Tab): void {
  tab.remoteAllowed = true;
  tab.wrap.querySelector<HTMLElement>(".hmd-remote-banner")!.hidden = true;
  for (const img of Array.from(tab.el.querySelectorAll<HTMLImageElement>("img[data-remote-src]"))) {
    watchRemoteImage(tab, img, img.dataset.remoteSrc!);
    img.src = img.dataset.remoteSrc!;
    img.classList.remove("hmd-img-blocked");
    img.removeAttribute("title");
  }
}

/** A remote picture that was asked for and did not arrive is reported, not left blank. */
function watchRemoteImage(tab: Tab, img: HTMLImageElement, src: string): void {
  img.addEventListener("error", () => {
    if (!img.isConnected) return; // the document was rendered again meanwhile
    img.dataset.failed = "";
    img.title = `Could not load: ${src}`;
    const n = tab.el.querySelectorAll("img[data-failed]").length;
    const banner = tab.wrap.querySelector<HTMLElement>(".hmd-remote-banner")!;
    banner.querySelector(".hmd-remote-count")!.textContent =
      `${n} remote image${n === 1 ? "" : "s"} could not be loaded. Check that the address starts ` +
      "with https:// and leads to a picture, and that you are online.";
    banner.querySelector("button")!.hidden = true;
    banner.hidden = false;
  }, { once: true });
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

function createTab(path: string, data: os.FileData, untitled = false): Tab {
  const wrap = document.createElement("div");
  wrap.className = "hmd-doc";
  wrap.hidden = true;
  wrap.innerHTML = `
    <div class="hmd-warnings" hidden></div>
    <div class="hmd-missing-banner" role="status" hidden>
      <span><strong class="hmd-missing-title"></strong> <span class="hmd-missing-list"></span><br>
      A Markdown file does not contain its pictures. Put them beside this file, in the same folders, then press F5.</span>
    </div>
    <div class="hmd-remote-banner" hidden>
      <span class="hmd-remote-count"></span>
      <button type="button" class="hmd-load-remote">Load remote images</button>
    </div>
    <article class="markdown-body"></article>`;
  docsEl.appendChild(wrap);
  const tab: Tab = {
    id: nextId++,
    path,
    name: baseName(path),
    dir: os.isTauri && !untitled ? dirName(path) : "",
    content: data.content,
    saved: data.content,
    encoding: data.encoding,
    eol: data.eol,
    lossy: data.lossy,
    untitled,
    editing: false,
    state: null,
    editorTop: 0,
    onDisk: null,
    saving: null,
    renderTimer: 0,
    renderMs: 0,
    title: "",
    el: wrap.querySelector("article")!,
    wrap,
    scrollTop: 0,
    remoteAllowed: false,
    watched: false,
  };
  wrap.querySelector(".hmd-load-remote")!.addEventListener("click", () => loadRemoteImages(tab));
  tabs.push(tab);
  return tab;
}

function drawTabs(): void {
  tabsEl.innerHTML = "";
  for (const t of tabs) {
    const b = document.createElement("div");
    b.className = "hmd-tab" + (t === active ? " active" : "");
    b.title = t.path;
    b.setAttribute("role", "tab");
    b.innerHTML = `<span class="hmd-tab-dirty" title="Not saved">&#9679;</span><span class="hmd-tab-name"></span><button class="hmd-tab-close" title="Close (Ctrl+W)">&times;</button>`;
    b.dataset.id = String(t.id);
    b.classList.toggle("dirty", isDirty(t));
    b.querySelector(".hmd-tab-name")!.textContent = t.name;
    b.addEventListener("mousedown", (e) => {
      if (e.button === 1) { e.preventDefault(); void closeTab(t); }
    });
    b.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest(".hmd-tab-close")) void closeTab(t);
      else void activate(t);
    });
    tabsEl.appendChild(b);
  }
  welcomeEl.hidden = tabs.length > 0;
  document.body.classList.toggle("hmd-has-docs", tabs.length > 0);
  saveSession();
}

/** Show which documents have changes that are not saved, without rebuilding the tabs. */
function markDirty(): void {
  for (const t of tabs) {
    tabsEl.querySelector(`[data-id="${t.id}"]`)?.classList.toggle("dirty", isDirty(t));
  }
  const tab = active;
  $<HTMLButtonElement>("#btn-save").disabled = !tab || !(isDirty(tab) || tab.untitled);
  $("#btn-edit").setAttribute("aria-pressed", String(!!tab?.editing));
  const title = tab ? `${isDirty(tab) ? "\u2022 " : ""}${tab.name} — HMarkdown` : "HMarkdown";
  if (title !== windowTitle) void os.setWindowTitle((windowTitle = title));
}
let windowTitle = "";

/** Messages above the panes: a change made outside, or a file that cannot be saved as it is. */
function updateNotice(): void {
  const tab = active;
  const disk = $("#hmd-disk-banner");
  disk.hidden = !tab?.onDisk;
  if (tab?.onDisk) {
    disk.querySelector("span")!.textContent =
      `${tab.name} was changed by another program while you have changes that are not saved.`;
  }
  $("#hmd-lossy-banner").hidden = !(tab?.lossy && tab.editing);
}

/** Keep the editor state of the tab that is leaving the screen. */
function stashEditor(): void {
  if (!shown || !split.editor) return;
  shown.state = split.editor.state;
  shown.editorTop = split.editor.view.scrollDOM.scrollTop;
  shown = null;
}

async function activate(tab: Tab): Promise<void> {
  if (active && active !== tab) {
    active.scrollTop = docsEl.scrollTop;
    active.wrap.hidden = true;
    stashEditor();
  }
  active = tab;
  tab.wrap.hidden = false;
  drawTabs();
  split.setPreview(tab.el, lineCount(tab.content));
  if (tab.editing) await showEditor(tab);
  else split.hide();
  if (active !== tab) return; // another tab was chosen while the editor loaded
  docsEl.scrollTop = tab.scrollTop;
  markDirty();
  updateNotice();
  await renderMermaid(tab.el, effectiveTheme());
  find.refresh();
}

// ---------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------

/** Put the tab's text into the editor, with its own cursor and undo history. */
async function showEditor(tab: Tab): Promise<void> {
  const editor = await split.load();
  if (active !== tab) return;
  split.show();
  if (shown === tab) return;
  stashEditor();
  tab.state ??= editor.createState(tab.content);
  editor.setState(tab.state);
  shown = tab;
  const top = tab.editorTop;
  requestAnimationFrame(() => { if (shown === tab) editor.view.scrollDOM.scrollTop = top; });
}

/** Ctrl+E: open or close the split view, keeping the reading position. */
async function toggleEdit(): Promise<void> {
  const tab = active;
  if (!tab) return;
  if (tab.editing) {
    const editor = split.editor;
    if (!editor) return; // still loading
    const line = editor.lineAt(editor.view.scrollDOM.scrollTop);
    tab.editing = false;
    stashEditor();
    if (tab.renderTimer) await renderTab(tab);
    // Another tab may have been chosen meanwhile: the panes are then its own.
    if (active !== tab) return;
    split.hide();
    await nextFrame();
    if (active !== tab) return;
    split.scrollPreviewTo(line);
    find.refresh(false);
  } else {
    const line = split.previewLine();
    const fresh = !tab.state;
    tab.editing = true;
    await showEditor(tab);
    if (active !== tab) return;
    await nextFrame();
    if (active !== tab) return;
    const editor = split.editor!;
    if (fresh) {
      // Put the cursor where the writer was reading.
      const n = Math.min(Math.floor(line) + 1, editor.state.doc.lines);
      editor.view.dispatch({ selection: { anchor: editor.state.doc.line(n).from } });
    }
    editor.focus();
    await split.reveal(line);
  }
  markDirty();
  updateNotice();
}

/** Every change made in the editor. */
function onEdit(text: string): void {
  const tab = shown;
  if (!tab) return;
  tab.content = text;
  split.typed();
  split.setPreview(tab.el, lineCount(text));
  markDirty();
  scheduleRender(tab);
}

/** Put text from disk into a tab (editor, undo history and preview). */
async function setContent(tab: Tab, text: string): Promise<void> {
  if (tab === shown) {
    split.editor!.replaceText(text); // calls onEdit
  } else if (tab.state) {
    tab.state = split.updateState(tab.state, text);
  }
  tab.content = text;
  const wasActive = tab === active;
  const top = wasActive ? docsEl.scrollTop : tab.scrollTop;
  await renderTab(tab);
  if (wasActive) {
    docsEl.scrollTop = top;
    find.refresh(false);
  } else tab.scrollTop = top;
}

/**
 * The file on disk has been read again. Without unsaved changes the new version
 * is shown; otherwise the writer chooses, and nothing is thrown away meanwhile.
 */
async function applyDisk(tab: Tab, file: os.LoadedFile, quiet = false): Promise<void> {
  tab.encoding = file.encoding;
  tab.eol = file.eol;
  tab.lossy = file.lossy;
  if (file.content === tab.saved) {
    tab.onDisk = null;
    if (!quiet) await renderTab(tab); // F5: new macros or pictures
  } else if (file.content === tab.content || !isDirty(tab)) {
    const changed = file.content !== tab.content;
    tab.onDisk = null;
    tab.saved = file.content;
    await setContent(tab, file.content);
    if (changed && quiet) toast(`${tab.name} updated`);
  } else {
    tab.onDisk = file;
  }
  markDirty();
  updateNotice();
}

function useDiskVersion(tab: Tab): void {
  if (!tab.onDisk) return;
  tab.saved = tab.onDisk.content;
  tab.onDisk = null;
  void setContent(tab, tab.saved).then(() => { markDirty(); updateNotice(); });
  toast(tab.state || tab === shown ? "Loaded the version on disk (Ctrl+Z brings yours back)" : "Loaded the version on disk");
}

function keepMyVersion(tab: Tab): void {
  if (!tab.onDisk) return;
  tab.saved = tab.onDisk.content; // known now, so saving may replace it
  tab.onDisk = null;
  markDirty();
  updateNotice();
}

let untitledCount = 0;
async function newDocument(): Promise<void> {
  untitledCount++;
  const name = untitledCount === 1 ? "Untitled.md" : `Untitled ${untitledCount}.md`;
  const tab = createTab(name, os.textData(""), true);
  await renderTab(tab);
  await activate(tab);
  await toggleEdit();
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

/** Save (or "save as"); resolves to false if nothing was written. */
function save(tab: Tab, as = false): Promise<boolean> {
  tab.saving ??= doSave(tab, as)
    .catch((e) => {
      toast(`Could not save ${tab.name}: ${(e as Error).message ?? e}`, 7000);
      return false;
    })
    .finally(() => (tab.saving = null));
  return tab.saving;
}

async function doSave(tab: Tab, as: boolean): Promise<boolean> {
  if (!as && !tab.untitled && !tab.lossy && !isDirty(tab)) return true; // nothing to write
  let path = tab.path;
  let other: Tab | undefined;
  if (tab.lossy && !as) {
    const go = await ask(
      "Save a copy instead",
      `${tab.name} is not valid UTF-8 text, so saving over it could damage some characters. Save a UTF-8 copy under another name.`,
      [{ value: "copy", label: "Save a copy…", kind: "primary" }, { value: "cancel", label: "Cancel" }],
      "cancel",
    );
    if (go !== "copy") return false;
    as = true;
  }
  if (as || tab.untitled) {
    const suggestion = tab.untitled || !tab.dir ? tab.name : tab.path;
    const picked = await os.pickSavePath(suggestion);
    if (!picked) return false;
    path = picked;
    if (tab.lossy && samePath(path, tab.path)) {
      toast("Choose another name, so that the original file is kept.", 6000);
      return false;
    }
    other = tabs.find((t) => t !== tab && !t.untitled && samePath(t.path, path));
    if (other && isDirty(other)) {
      toast(`${other.name} is open with unsaved changes. Choose another name.`, 6000);
      return false;
    }
  }

  const text = tab.content;
  const encoding = tab.lossy ? "utf-8" : tab.encoding;
  const moved = tab.untitled || !samePath(path, tab.path);
  // A plain save may only replace the version this window has seen.
  let result = await os.saveFile(path, text, encoding, tab.eol, as || tab.untitled ? null : tab.saved);
  if (result === "conflict") {
    const choice = await ask(
      "The file has changed on disk",
      `Another program changed ${tab.name} after you opened it. Saving now replaces that version with yours.`,
      [{ value: "overwrite", label: "Replace it with mine", kind: "danger" }, { value: "cancel", label: "Cancel" }],
      "cancel",
    );
    if (choice !== "overwrite") {
      // Show the outside version's banner. (Not reloadTab: it waits for this save.)
      await applyDisk(tab, await os.readFile(path), true).catch(() => {});
      return false;
    }
    result = await os.saveFile(path, text, encoding, tab.eol, null);
  }

  tab.saved = text;
  tab.encoding = encoding;
  tab.lossy = false;
  tab.onDisk = null;
  if (moved) {
    // The file now belongs to this tab; no other tab may go on saving to it.
    const rivals = tabs.filter((t) => t !== tab && !t.untitled && samePath(t.path, path));
    for (const rival of rivals) await surrender(rival, text);
    if (tab.watched) void os.unwatchFile(tab.path);
    tab.path = path;
    tab.name = baseName(path);
    tab.dir = os.isTauri ? dirName(path) : "";
    tab.untitled = false;
    tab.watched = os.isTauri;
    if (tab.watched) os.watchFile(path).catch(() => (tab.watched = false));
    drawTabs();
    await renderTab(tab); // pictures are found relative to the new folder
  }
  markDirty();
  updateNotice();
  toast(`Saved ${tab.name}`);
  return true;
}

/**
 * Another tab has just been saved over this tab's file, which now holds `written`.
 * The tab is closed, unless it has text of its own (typed while the file was being
 * written): that is kept, as an unsaved document without a file.
 */
async function surrender(tab: Tab, written: string): Promise<void> {
  if (!isDirty(tab) || tab.content === written) {
    tab.saved = tab.content; // nothing of its own to lose
    await closeTab(tab);
    if (!tabs.includes(tab)) return;
  }
  if (tab.watched) void os.unwatchFile(tab.path);
  tab.watched = false;
  tab.untitled = true;
  tab.saved = written;
  tab.onDisk = null;
  drawTabs();
  updateNotice();
  toast(`${tab.name} was replaced on disk. The text of the other tab is not saved: save it under another name.`, 9000);
}

/** Ask what to do with unsaved changes; true when the document may be closed. */
async function maySafelyClose(tab: Tab): Promise<boolean> {
  if (tab.saving) await tab.saving;
  if (!isDirty(tab)) return true;
  await activate(tab);
  const choice = await ask(
    "Save your changes?",
    `${tab.name} has changes that are not saved.`,
    [
      { value: "save", label: "Save", kind: "primary" },
      { value: "discard", label: "Don't save", kind: "danger" },
      { value: "cancel", label: "Cancel" },
    ],
    "cancel",
  );
  if (choice === "discard") return true;
  // Typing can continue while the file is being written: stay open if it did.
  return choice === "save" && (await save(tab)) && !isDirty(tab);
}

async function mayCloseWindow(): Promise<boolean> {
  if (dialogOpen()) return false;
  const discarded = new Map<Tab, string>(); // text the writer chose not to keep
  for (const tab of [...tabs]) {
    if (!(await maySafelyClose(tab))) return false;
    if (isDirty(tab)) discarded.set(tab, tab.content);
  }
  // A document dealt with earlier may have been edited while a later one was saving.
  return tabs.every((t) => !isDirty(t) || discarded.get(t) === t.content);
}

async function closeTab(tab: Tab): Promise<void> {
  if (!tabs.includes(tab) || dialogOpen() || !(await maySafelyClose(tab))) return;
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  clearTimeout(tab.renderTimer);
  if (shown === tab) shown = null;
  tabs.splice(i, 1);
  tab.wrap.remove();
  if (tab.watched) void os.unwatchFile(tab.path); // the back end counts the tabs
  if (active === tab) {
    active = null;
    const next = tabs[Math.min(i, tabs.length - 1)];
    if (next) await activate(next);
    else {
      split.setPreview(null, 1);
      split.hide();
      drawTabs();
      markDirty();
      updateNotice();
      find.close();
    }
  } else drawTabs();
}

function cycleTab(dir: 1 | -1): void {
  if (!active || tabs.length < 2) return;
  const i = tabs.indexOf(active);
  void activate(tabs[(i + dir + tabs.length) % tabs.length]);
}

async function openDocument(file: os.LoadedFile, watch: boolean): Promise<Tab> {
  const existing = tabs.find((t) => !t.untitled && samePath(t.path, file.path));
  if (existing && os.isTauri) {
    await applyDisk(existing, file, true);
    await activate(existing);
    return existing;
  }
  const tab = createTab(file.path, file);
  await renderTab(tab);
  await activate(tab);
  if (watch) {
    tab.watched = true;
    os.watchFile(file.path).catch(() => (tab.watched = false));
  }
  return tab;
}

async function openPaths(paths: string[]): Promise<void> {
  for (const p of paths) {
    try {
      await openDocument(await os.readFile(p), true);
    } catch (e) {
      toast(`Could not open ${baseName(p)}: ${(e as Error).message ?? e}`, 5000);
    }
  }
}

async function openItems(items: (string | os.LoadedFile)[]): Promise<void> {
  const paths = items.filter((x): x is string => typeof x === "string");
  for (const f of items) if (typeof f !== "string") await openDocument(f, false);
  if (paths.length) await openPaths(paths);
}

async function reloadTab(tab: Tab, quiet = false): Promise<void> {
  if (!os.isTauri || tab.untitled) {
    await renderTab(tab);
    return;
  }
  try {
    if (tab.saving) await tab.saving; // our own save is not an outside change
    await applyDisk(tab, await os.readFile(tab.path), quiet);
  } catch (e) {
    if (!quiet) toast(`Could not reload ${tab.name}: ${(e as Error).message ?? e}`, 5000);
  }
}

// Session: re-open the same tabs if the window is reloaded.
function saveSession(): void {
  if (!os.isTauri) return;
  try {
    sessionStorage.setItem("hmd.session", JSON.stringify(tabs.filter((t) => !t.untitled).map((t) => t.path)));
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Printing and PDF export: always A4, light theme, page numbers only.
// ---------------------------------------------------------------------------

async function preparePrint(): Promise<() => void> {
  const tab = active!;
  if (tab.renderTimer) await renderTab(tab);
  const wasDark = effectiveTheme() === "dark";
  forcedTheme = "light";
  applyTheme();
  if (wasDark) await renderMermaid(tab.el, "light");
  // Open collapsed sections so their content is printed.
  const closed = Array.from(tab.el.querySelectorAll("details:not([open])")) as HTMLDetailsElement[];
  closed.forEach((d) => (d.open = true));
  // The empty margin boxes stop the print dialog adding its own date and title header.
  $("#hmd-page-style").textContent = `@page {
    @top-left { content: ""; }
    @top-center { content: ""; }
    @top-right { content: ""; }
    @bottom-center { content: ""; }
    @bottom-left { content: ""; }
    @bottom-right { content: counter(page) " / " counter(pages); }
  }`;
  await nextFrame();
  return () => {
    closed.forEach((d) => (d.open = false));
    forcedTheme = null;
    applyTheme();
    if (wasDark) void renderMermaid(tab.el, "dark");
  };
}

let printing = false;
async function printDocument(): Promise<void> {
  if (!active || printing) return;
  printing = true;
  const restore = await preparePrint();
  const done = () => { window.removeEventListener("afterprint", done); restore(); printing = false; };
  window.addEventListener("afterprint", done);
  window.print();
  // Fallback when afterprint is not delivered.
  setTimeout(() => { if (printing) done(); }, 120000);
}

async function exportPdf(): Promise<void> {
  if (!active || printing) return;
  printing = true;
  const restore = await preparePrint();
  try {
    const name = active.name.replace(/\.[^.]+$/, "") + ".pdf";
    const out = await os.exportPdf(name);
    if (out) toast(`Saved ${baseName(out)}`, 3500);
  } catch (e) {
    toast(`PDF export failed: ${(e as Error).message ?? e}`, 6000);
  } finally {
    restore();
    printing = false;
  }
}

// ---------------------------------------------------------------------------
// Clicks inside documents: links, copy buttons, diagrams.
// ---------------------------------------------------------------------------

docsEl.addEventListener("click", async (e) => {
  const target = e.target as HTMLElement;

  const copy = target.closest<HTMLButtonElement>(".hmd-copy");
  if (copy) {
    const code = copy.parentElement?.querySelector("pre")?.innerText ?? "";
    await navigator.clipboard.writeText(code.replace(/\n$/, ""));
    copy.textContent = "Copied";
    setTimeout(() => (copy.textContent = "Copy"), 1200);
    return;
  }

  const diagram = target.closest<HTMLElement>(".hmd-mermaid:not(.hmd-mermaid-error)");
  if (diagram && !target.closest("a")) {
    const svg = diagram.querySelector("svg");
    if (svg) openDiagramViewer(svg);
    return;
  }

  const a = target.closest<HTMLAnchorElement>("a[href]");
  if (!a || !active) return;
  e.preventDefault();
  const href = a.getAttribute("href")!;
  if (href.startsWith("#")) {
    const id = decodeURIComponent(href.slice(1));
    const el = active.el.querySelector(`[id="${CSS.escape(id)}"]`) ?? active.el.querySelector(`a[name="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ block: "start" });
    return;
  }
  if (/^(https?:|mailto:)/i.test(href)) {
    void os.openExternal(href);
    return;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^[a-zA-Z]:[\\/]/.test(href)) {
    toast(`Link type not opened: ${href}`);
    return;
  }
  if (!os.isTauri || !active.dir) return;
  const [file, anchor] = href.split("#");
  if (isNetworkPath(file)) {
    toast("Links to other computers on the network are not opened.", 5000);
    return;
  }
  const full = resolveRelative(active.dir, file);
  if (/\.(md|markdown|mdown|mkd|mkdn|mdwn|mmd|mermaid|txt)$/i.test(full)) {
    await openPaths([full]);
    if (anchor) active?.el.querySelector(`[id="${CSS.escape(decodeURIComponent(anchor))}"]`)?.scrollIntoView();
  } else {
    await openLocalFile(full);
  }
});

async function openLocalFile(path: string): Promise<void> {
  try {
    const outcome = await os.openWithSystem(path);
    if (outcome !== "opened") {
      const where = outcome === "shown" ? " It is shown in its folder." : "";
      toast(`${baseName(path)} was not opened, to be safe.${where}`, 6000);
    }
  } catch (e) {
    toast(`Could not open ${baseName(path)}: ${(e as Error).message ?? e}`, 6000);
  }
}

// ---------------------------------------------------------------------------
// Toolbar and keyboard
// ---------------------------------------------------------------------------

async function openDialog(): Promise<void> {
  const picked = await os.pickFiles();
  await openItems(picked as (string | os.LoadedFile)[]);
}

async function showSample(): Promise<void> {
  const existing = tabs.find((t) => t.path === "HMarkdown sample.md");
  if (existing) return activate(existing);
  const tab = createTab("HMarkdown sample.md", os.textData(sampleDoc), true);
  await renderTab(tab);
  await activate(tab);
}

async function reloadAll(): Promise<void> {
  await loadUserMacros();
  // Re-read every open file so new macros apply everywhere.
  for (const t of [...tabs]) await reloadTab(t);
  toast(tabs.length > 1 ? `Reloaded ${tabs.length} files and math macros` : "Reloaded");
}

$("#btn-new").addEventListener("click", () => void newDocument());
$("#btn-open").addEventListener("click", () => void openDialog());
$("#btn-save").addEventListener("click", () => { if (active) void save(active); });
$("#btn-edit").addEventListener("click", () => void toggleEdit());
$("#welcome-new").addEventListener("click", () => void newDocument());
$("#disk-load").addEventListener("click", () => { if (active) useDiskVersion(active); });
$("#disk-keep").addEventListener("click", () => { if (active) keepMyVersion(active); });
$("#btn-print").addEventListener("click", () => void printDocument());
$("#btn-pdf").addEventListener("click", () => void exportPdf());
$("#btn-theme").addEventListener("click", cycleTheme);
$("#btn-find").addEventListener("click", () => find.open());
$("#btn-help").addEventListener("click", () => void showSample());
$("#btn-macros").addEventListener("click", () => {
  if (macrosPath) void openLocalFile(macrosPath);
  else toast("The macros file is available in the desktop app.");
});
$("#welcome-open").addEventListener("click", () => void openDialog());
$("#welcome-sample").addEventListener("click", () => void showSample());

window.addEventListener("keydown", (e) => {
  if (dialogOpen()) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  // Keys not handled here reach the editor when it has the focus.
  const inEditor = !!document.activeElement?.closest("#hmd-editor");
  let handled = true;
  if (ctrl && e.altKey) handled = false; // AltGr on many keyboards types characters
  else if (ctrl && !e.shiftKey && k === "o") void openDialog();
  else if (ctrl && !e.shiftKey && k === "n") void newDocument();
  else if (ctrl && !e.shiftKey && k === "s") { if (active) void save(active); }
  else if (ctrl && e.shiftKey && k === "s") { if (active) void save(active, true); }
  else if (ctrl && !e.shiftKey && k === "e") void toggleEdit();
  else if (ctrl && !e.shiftKey && k === "w") { if (active) void closeTab(active); }
  else if (ctrl && k === "tab") cycleTab(e.shiftKey ? -1 : 1);
  else if (ctrl && k === "pagedown") cycleTab(1);
  else if (ctrl && k === "pageup") cycleTab(-1);
  else if (ctrl && !e.shiftKey && k === "f") { if (inEditor) split.editor!.find(); else find.open(); }
  else if (!inEditor && (k === "f3" || (ctrl && k === "g"))) find.next(e.shiftKey ? -1 : 1);
  else if (ctrl && !e.shiftKey && k === "p") void printDocument();
  else if (ctrl && e.shiftKey && k === "e") void exportPdf();
  else if (ctrl && e.shiftKey && k === "l") cycleTheme();
  else if (k === "f5" || (ctrl && k === "r")) void reloadAll();
  else if (ctrl && (k === "=" || k === "+")) setZoom(zoom + 0.1);
  else if (ctrl && k === "-") setZoom(zoom - 0.1);
  else if (ctrl && k === "0") setZoom(1);
  else if (k === "escape" && find.isOpen && !inEditor) find.close();
  else if (k === "f1") void showSample();
  // Swallow other browser shortcuts that make no sense here.
  else if (ctrl && !e.shiftKey && (inEditor ? ["j", "t"] : ["h", "j", "u", "t", "d", "l"]).includes(k)) {}
  else handled = false;
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}, true);

window.addEventListener("wheel", (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  setZoom(zoom + (e.deltaY < 0 ? 0.1 : -0.1));
}, { passive: false });

// No browser context menu (Back/Refresh/Inspect); text copying still works with Ctrl+C.
window.addEventListener("contextmenu", (e) => {
  if (!(e.target as HTMLElement).closest("input, .cm-content")) e.preventDefault();
});

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------

async function loadUserMacros(): Promise<void> {
  try {
    const { content, path } = await os.loadMacros(DEFAULT_MACROS_FILE);
    macrosPath = path;
    const err = setUserMacros(content);
    if (err) toast(err, 6000);
  } catch (e) {
    setUserMacros(DEFAULT_MACROS_FILE);
    toast(`Could not read math macros: ${(e as Error).message ?? e}`, 5000);
  }
}

async function start(): Promise<void> {
  applyTheme();
  setZoom(zoom);
  drawTabs();
  await loadUserMacros();

  await os.onOpenFiles((paths) => void openPaths(paths));
  // Tools often save in several steps (truncate, write, rename): wait until the
  // file has been quiet for a moment before reloading.
  const pending = new Map<string, number>();
  await os.onFileChanged((path) => {
    const k = path.toLowerCase();
    clearTimeout(pending.get(k));
    pending.set(k, window.setTimeout(() => {
      pending.delete(k);
      for (const t of tabs) if (samePath(t.path, path)) void reloadTab(t, true);
    }, 250));
  });
  await os.onDrop((items) => void openItems(items), (on) => (dropEl.hidden = !on));
  await os.onCloseRequested(mayCloseWindow);
  if (!os.isTauri) {
    window.addEventListener("beforeunload", (e) => { if (tabs.some(isDirty)) e.preventDefault(); });
  }

  let initial = await os.launchFiles();
  if (initial.length === 0 && os.isTauri) {
    try { initial = JSON.parse(sessionStorage.getItem("hmd.session") ?? "[]"); } catch { initial = []; }
  }
  if (initial.length) await openPaths(initial);
  else if (!os.isTauri && new URLSearchParams(location.search).has("sample")) await showSample();
}

void start();

// Exposed for automated tests in a browser.
(window as unknown as { hmd: unknown }).hmd = {
  openText: (name: string, text: string) => openDocument({ path: name, ...os.textData(text) }, false),
  split,
  printDocument,
  tabs,
};
