// HMarkdown - application controller: tabs, toolbar, keyboard, theme,
// printing/PDF, auto-reload, links and images.

import "katex/dist/katex.min.css";
import "./styles/app.css";
import "./styles/print.css";
import ghLight from "github-markdown-css/github-markdown-light.css?inline";
import ghDark from "github-markdown-css/github-markdown-dark.css?inline";
import hlLight from "highlight.js/styles/github.css?inline";
import hlDark from "highlight.js/styles/github-dark.css?inline";
import sampleDoc from "./sample.md?raw";

import { renderMarkdown, setUserMacros, DEFAULT_MACROS_FILE, isRemoteUrl, resolveRelative } from "./renderer";
import { renderMermaid, openDiagramViewer } from "./mermaidView";
import { FindBar } from "./find";
import * as os from "./platform";

type ThemeMode = "auto" | "light" | "dark";
type Theme = "light" | "dark";

interface Tab {
  id: number;
  path: string; // full path (desktop) or file name (browser)
  name: string;
  dir: string; // folder of the file, "" when unknown
  content: string;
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
  const { html, mermaid, title, warnings } = renderMarkdown(tab.content, tab.name);
  tab.title = title;
  tab.el.innerHTML = html;
  for (const el of Array.from(tab.el.querySelectorAll<HTMLElement>(".hmd-mermaid[data-mermaid-index]"))) {
    el.dataset.source = mermaid[Number(el.dataset.mermaidIndex)] ?? "";
  }
  postProcess(tab);

  const warn = tab.wrap.querySelector<HTMLElement>(".hmd-warnings")!;
  warn.hidden = warnings.length === 0;
  warn.textContent = warnings.join("  •  ");

  if (tab === active) await renderMermaid(tab.el, effectiveTheme());
}

function postProcess(tab: Tab): void {
  // Images: local paths resolved next to the file; remote images held back.
  // Local images load at once (not lazily), so a missing one is reported straight away.
  let blocked = 0;
  tab.wrap.querySelector<HTMLElement>(".hmd-missing-banner")!.hidden = true;
  for (const img of Array.from(tab.el.querySelectorAll("img"))) {
    const src = img.getAttribute("src") ?? "";
    if (isRemoteUrl(src)) {
      if (!tab.remoteAllowed) {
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
  for (const img of Array.from(tab.el.querySelectorAll<HTMLImageElement>("img[data-remote-src]"))) {
    img.src = img.dataset.remoteSrc!;
    img.classList.remove("hmd-img-blocked");
    img.removeAttribute("title");
  }
  tab.wrap.querySelector<HTMLElement>(".hmd-remote-banner")!.hidden = true;
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

function createTab(path: string, content: string): Tab {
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
    dir: os.isTauri ? dirName(path) : "",
    content,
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
    b.innerHTML = `<span class="hmd-tab-name"></span><button class="hmd-tab-close" title="Close (Ctrl+W)">&times;</button>`;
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

async function activate(tab: Tab): Promise<void> {
  if (active && active !== tab) {
    active.scrollTop = docsEl.scrollTop;
    active.wrap.hidden = true;
  }
  active = tab;
  tab.wrap.hidden = false;
  drawTabs();
  docsEl.scrollTop = tab.scrollTop;
  void os.setWindowTitle(`${tab.name} — HMarkdown`);
  await renderMermaid(tab.el, effectiveTheme());
  find.refresh();
}

async function closeTab(tab: Tab): Promise<void> {
  const i = tabs.indexOf(tab);
  if (i < 0) return;
  tabs.splice(i, 1);
  tab.wrap.remove();
  if (tab.watched && !tabs.some((t) => samePath(t.path, tab.path))) void os.unwatchFile(tab.path);
  if (active === tab) {
    active = null;
    const next = tabs[Math.min(i, tabs.length - 1)];
    if (next) await activate(next);
    else { drawTabs(); void os.setWindowTitle("HMarkdown"); find.close(); }
  } else drawTabs();
}

function cycleTab(dir: 1 | -1): void {
  if (!active || tabs.length < 2) return;
  const i = tabs.indexOf(active);
  void activate(tabs[(i + dir + tabs.length) % tabs.length]);
}

async function openDocument(path: string, content: string, watch: boolean): Promise<Tab> {
  const existing = tabs.find((t) => samePath(t.path, path));
  if (existing && os.isTauri) {
    if (existing.content !== content) { existing.content = content; await renderTab(existing); }
    await activate(existing);
    return existing;
  }
  const tab = createTab(path, content);
  await renderTab(tab);
  await activate(tab);
  if (watch) {
    tab.watched = true;
    os.watchFile(path).catch(() => (tab.watched = false));
  }
  return tab;
}

async function openPaths(paths: string[]): Promise<void> {
  for (const p of paths) {
    try {
      const f = await os.readFile(p);
      await openDocument(f.path, f.content, true);
    } catch (e) {
      toast(`Could not open ${baseName(p)}: ${(e as Error).message ?? e}`, 5000);
    }
  }
}

async function openItems(items: (string | os.LoadedFile)[]): Promise<void> {
  const paths = items.filter((x): x is string => typeof x === "string");
  for (const f of items) if (typeof f !== "string") await openDocument(f.path, f.content, false);
  if (paths.length) await openPaths(paths);
}

async function reloadTab(tab: Tab, quiet = false): Promise<void> {
  if (!os.isTauri) {
    await renderTab(tab);
    return;
  }
  try {
    const f = await os.readFile(tab.path);
    if (f.content === tab.content && quiet) return;
    const wasActive = tab === active;
    const top = wasActive ? docsEl.scrollTop : tab.scrollTop;
    tab.content = f.content;
    await renderTab(tab);
    if (wasActive) {
      docsEl.scrollTop = top;
      find.refresh();
    } else tab.scrollTop = top;
    if (quiet) toast(`${tab.name} updated`);
  } catch (e) {
    if (!quiet) toast(`Could not reload ${tab.name}: ${(e as Error).message ?? e}`, 5000);
  }
}

// Session: re-open the same tabs if the window is reloaded.
function saveSession(): void {
  if (!os.isTauri) return;
  try {
    sessionStorage.setItem("hmd.session", JSON.stringify(tabs.map((t) => t.path)));
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Printing and PDF export: always A4, light theme, file name + page numbers.
// ---------------------------------------------------------------------------

async function preparePrint(): Promise<() => void> {
  const tab = active!;
  const wasDark = effectiveTheme() === "dark";
  forcedTheme = "light";
  applyTheme();
  if (wasDark) await renderMermaid(tab.el, "light");
  // Open collapsed sections so their content is printed.
  const closed = Array.from(tab.el.querySelectorAll("details:not([open])")) as HTMLDetailsElement[];
  closed.forEach((d) => (d.open = true));
  const label = tab.name.replace(/["\\]/g, "");
  // The empty margin boxes stop the print dialog adding its own date and title header.
  $("#hmd-page-style").textContent = `@page {
    @top-left { content: ""; }
    @top-center { content: ""; }
    @top-right { content: ""; }
    @bottom-center { content: ""; }
    @bottom-left { content: "${label}"; }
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
  const full = resolveRelative(active.dir, file);
  if (/\.(md|markdown|mdown|mkd|mkdn|mdwn|mmd|mermaid|txt)$/i.test(full)) {
    await openPaths([full]);
    if (anchor) active?.el.querySelector(`[id="${CSS.escape(decodeURIComponent(anchor))}"]`)?.scrollIntoView();
  } else {
    void os.openWithSystem(full);
  }
});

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
  const tab = createTab("HMarkdown sample.md", sampleDoc);
  tab.dir = "";
  await renderTab(tab);
  await activate(tab);
}

async function reloadAll(): Promise<void> {
  await loadUserMacros();
  // Re-read every open file so new macros apply everywhere.
  for (const t of tabs) await reloadTab(t);
  toast(tabs.length > 1 ? `Reloaded ${tabs.length} files and math macros` : "Reloaded");
}

$("#btn-open").addEventListener("click", () => void openDialog());
$("#btn-print").addEventListener("click", () => void printDocument());
$("#btn-pdf").addEventListener("click", () => void exportPdf());
$("#btn-theme").addEventListener("click", cycleTheme);
$("#btn-find").addEventListener("click", () => find.open());
$("#btn-help").addEventListener("click", () => void showSample());
$("#btn-macros").addEventListener("click", () => {
  if (macrosPath) void os.openWithSystem(macrosPath);
  else toast("The macros file is available in the desktop app.");
});
$("#welcome-open").addEventListener("click", () => void openDialog());
$("#welcome-sample").addEventListener("click", () => void showSample());

window.addEventListener("keydown", (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  let handled = true;
  if (ctrl && !e.shiftKey && k === "o") void openDialog();
  else if (ctrl && !e.shiftKey && k === "w") { if (active) void closeTab(active); }
  else if (ctrl && k === "tab") cycleTab(e.shiftKey ? -1 : 1);
  else if (ctrl && k === "pagedown") cycleTab(1);
  else if (ctrl && k === "pageup") cycleTab(-1);
  else if (ctrl && !e.shiftKey && k === "f") find.open();
  else if (k === "f3" || (ctrl && k === "g")) find.next(e.shiftKey ? -1 : 1);
  else if (ctrl && !e.shiftKey && k === "p") void printDocument();
  else if (ctrl && e.shiftKey && k === "e") void exportPdf();
  else if (ctrl && e.shiftKey && k === "l") cycleTheme();
  else if (k === "f5" || (ctrl && k === "r")) void reloadAll();
  else if (ctrl && (k === "=" || k === "+")) setZoom(zoom + 0.1);
  else if (ctrl && k === "-") setZoom(zoom - 0.1);
  else if (ctrl && k === "0") setZoom(1);
  else if (k === "escape" && find.isOpen) find.close();
  else if (k === "f1") void showSample();
  // Swallow other browser shortcuts that make no sense in a document viewer.
  else if (ctrl && ["h", "j", "u", "s", "n", "t", "d", "e", "l"].includes(k) && !e.shiftKey) {}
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
  if (!(e.target as HTMLElement).closest("input")) e.preventDefault();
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
  openText: (name: string, text: string) => openDocument(name, text, false),
  printDocument,
  tabs,
};
