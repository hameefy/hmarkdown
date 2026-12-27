// The split view: source editor on the left, preview on the right, a movable
// divider, and synchronised scrolling between the two (see scrollmap.ts).

import type { Editor, FormatCommand } from "./editor";
import type { EditorState } from "@codemirror/state";
import { buildKnots, interpolate, type Knot } from "./scrollmap";

type Pane = "editor" | "preview";

export interface SplitParts {
  pane: HTMLElement; // #hmd-editor
  host: HTMLElement; // where CodeMirror goes
  bar: HTMLElement; // formatting toolbar
  splitter: HTMLElement;
  preview: HTMLElement; // #hmd-docs, the preview's scroll container
}

export class SplitView {
  editor: Editor | null = null;
  private module: typeof import("./editor") | null = null;
  private parts: SplitParts;
  /** The pane the writer is using; only its scrolling moves the other one. */
  private driver: Pane = "editor";
  private held = false; // while both panes are being positioned
  private article: HTMLElement | null = null;
  private lines = 1;
  private anchors: Knot[] | null = null;
  private resize: ResizeObserver;

  constructor(parts: SplitParts, private onChange: (text: string) => void) {
    this.parts = parts;
    this.resize = new ResizeObserver(() => {
      this.anchors = null;
      this.sync("editor");
    });
    const claim = (el: HTMLElement, pane: Pane) => {
      for (const type of ["pointerenter", "pointerdown", "wheel", "keydown", "focusin"]) {
        el.addEventListener(type, () => (this.driver = pane), { passive: true, capture: true });
      }
    };
    claim(parts.pane, "editor");
    claim(parts.preview, "preview");
    parts.preview.addEventListener("scroll", () => this.sync("preview"), { passive: true });
    parts.bar.addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection
    parts.bar.addEventListener("click", (e) => {
      const cmd = (e.target as HTMLElement).closest("button")?.dataset.cmd;
      if (cmd) this.editor?.format(cmd as FormatCommand);
    });
    this.initSplitter();
  }

  get isOpen(): boolean { return !this.parts.pane.hidden; }

  /** Load CodeMirror the first time it is needed. */
  async load(): Promise<Editor> {
    if (!this.editor) {
      this.module ??= await import("./editor");
      this.editor ??= new this.module.Editor(this.parts.host, {
        onChange: (text) => this.onChange(text),
        onScroll: () => this.sync("editor"),
      });
    }
    return this.editor;
  }

  /** Apply new file content to a state that is not on screen. */
  updateState(state: EditorState, text: string): EditorState {
    return state.update({ changes: this.module!.difference(state.doc.toString(), text) }).state;
  }

  /** The document whose preview is shown. */
  setPreview(article: HTMLElement | null, lines: number): void {
    if (article !== this.article) {
      this.resize.disconnect();
      if (article) this.resize.observe(article);
      this.article = article;
    }
    this.lines = lines;
    this.anchors = null;
  }

  show(): void {
    this.parts.pane.hidden = this.parts.splitter.hidden = false;
    document.body.classList.add("hmd-editing");
    this.anchors = null;
  }

  hide(): void {
    this.parts.pane.hidden = this.parts.splitter.hidden = true;
    document.body.classList.remove("hmd-editing");
    this.anchors = null;
  }

  private collect(): Knot[] {
    if (this.anchors) return this.anchors;
    const out: Knot[] = [];
    if (this.article) {
      const top = this.parts.preview.getBoundingClientRect().top - this.parts.preview.scrollTop;
      for (const el of Array.from(this.article.querySelectorAll<HTMLElement>("[data-line]"))) {
        // Footnotes are moved to the end; hidden blocks have no position.
        if (el.closest(".footnotes") || el.getClientRects().length === 0) continue;
        out.push([Number(el.dataset.line), el.getBoundingClientRect().top - top]);
      }
    }
    return (this.anchors = out);
  }

  private knots(): Knot[] {
    const p = this.parts.preview;
    let lineMax = this.lines;
    if (this.isOpen && this.editor) {
      const s = this.editor.view.scrollDOM;
      lineMax = this.editor.lineAt(s.scrollHeight - s.clientHeight);
    }
    return buildKnots(this.collect(), lineMax, p.scrollHeight - p.clientHeight);
  }

  /** Source line at the top of the preview. */
  previewLine(): number {
    return interpolate(this.knots(), this.parts.preview.scrollTop, 1);
  }

  scrollPreviewTo(line: number): void {
    this.parts.preview.scrollTop = interpolate(this.knots(), line);
  }

  /** Move the other pane to match `from`, if that is the pane being used. */
  sync(from: Pane): void {
    if (!this.isOpen || !this.editor || this.held || from !== this.driver) return;
    const scroller = this.editor.view.scrollDOM;
    if (from === "editor") {
      // Without an editor scroll bar there is nothing to follow.
      if (scroller.scrollHeight <= scroller.clientHeight) return;
      this.scrollPreviewTo(this.editor.lineAt(scroller.scrollTop));
    } else {
      scroller.scrollTop = this.editor.offsetOfLine(this.previewLine());
    }
  }

  /** Put the same source line at the top of both panes (when the editor opens). */
  async reveal(line: number): Promise<void> {
    if (!this.editor) return;
    this.held = true;
    try {
      await this.editor.scrollToLine(line);
      this.anchors = null;
      this.scrollPreviewTo(line);
    } finally {
      this.driver = "editor";
      this.held = false;
    }
  }

  /** Text was typed: the editor leads again. */
  typed(): void { this.driver = "editor"; }

  private initSplitter(): void {
    const { splitter } = this.parts;
    const set = (share: number) => {
      const s = Math.min(Math.max(share, 0.2), 0.8);
      document.documentElement.style.setProperty("--hmd-split", `${(s * 100).toFixed(1)}%`);
      splitter.setAttribute("aria-valuenow", String(Math.round(s * 100)));
      this.anchors = null;
      try { localStorage.setItem("hmd.split", String(s)); } catch { /* ignore */ }
      return s;
    };
    let share = set(Number(localStorage.getItem("hmd.split")) || 0.5);
    splitter.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      splitter.setPointerCapture(e.pointerId);
    });
    splitter.addEventListener("pointermove", (e) => {
      if (splitter.hasPointerCapture(e.pointerId)) share = set(e.clientX / window.innerWidth);
    });
    splitter.addEventListener("dblclick", () => (share = set(0.5)));
    splitter.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") share = set(share - 0.02);
      else if (e.key === "ArrowRight") share = set(share + 0.02);
    });
  }
}
