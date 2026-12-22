// The source editor (CodeMirror 6). Loaded only when it is first needed, so
// opening a file in preview stays fast. One view is shared by all tabs; each tab
// keeps its own EditorState, hence its own cursor and undo history.

import { EditorState, Prec, type Extension } from "@codemirror/state";
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  drawSelection, highlightSpecialChars, rectangularSelection,
  Decoration, ViewPlugin, type DecorationSet, type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxHighlighting, HighlightStyle, bracketMatching, indentUnit, syntaxTree } from "@codemirror/language";
import { search, searchKeymap, highlightSelectionMatches, openSearchPanel } from "@codemirror/search";
import { tags as t } from "@lezer/highlight";
import { mathSyntax } from "./mathSyntax";
import * as fmt from "./format";

export type FormatCommand =
  | "bold" | "italic" | "code" | "link" | "math" | "equation" | "table" | "mermaid"
  | "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

/** Colours come from CSS variables (app.css), so the editor follows the theme. */
const highlight = HighlightStyle.define([
  { tag: t.heading, color: "var(--ed-heading)", fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--ed-link)" },
  { tag: t.monospace, color: "var(--ed-code)" },
  { tag: t.special(t.string), color: "var(--ed-math)" },
  { tag: t.quote, color: "var(--ui-muted)" },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName, t.meta, t.comment], color: "var(--ui-muted)" },
]);

// Spell-checking is for the prose: no red lines under LaTeX, code or addresses.
const NOT_PROSE = new Set(["InlineMath", "BlockMath", "FencedCode", "CodeBlock", "InlineCode", "URL"]);
const noSpelling = Decoration.mark({ attributes: { spellcheck: "false" } });

function quietRanges(view: EditorView): DecorationSet {
  const marks: ReturnType<typeof noSpelling.range>[] = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from, to,
      enter: (node) => {
        if (!NOT_PROSE.has(node.name)) return;
        if (node.to > node.from) marks.push(noSpelling.range(node.from, node.to));
        return false;
      },
    });
  }
  return Decoration.set(marks, true);
}

const proseSpellingOnly = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = quietRanges(view); }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
        this.decorations = quietRanges(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

function format(view: EditorView, command: FormatCommand): boolean {
  if (view.state.readOnly) return false;
  const text = view.state.doc.toString();
  const { from, to } = view.state.selection.main;
  let edit: fmt.Edit;
  switch (command) {
    case "bold": edit = fmt.toggleWrap(text, from, to, "**"); break;
    case "italic": edit = fmt.toggleWrap(text, from, to, "*"); break;
    case "code": edit = fmt.toggleWrap(text, from, to, "`"); break;
    case "math": edit = fmt.toggleWrap(text, from, to, "$"); break;
    case "link": edit = fmt.link(text, from, to); break;
    case "equation": edit = fmt.displayMath(text, from, to); break;
    case "table": edit = fmt.insertTemplate(text, from, to, fmt.TABLE_TEMPLATE, "Method"); break;
    case "mermaid": edit = fmt.insertTemplate(text, from, to, fmt.MERMAID_TEMPLATE, "Choose x0, set k = 0"); break;
    default: edit = fmt.setHeading(text, from, to, Number(command[1]));
  }
  view.dispatch({
    changes: edit.changes,
    selection: { anchor: edit.anchor, head: edit.head },
    scrollIntoView: true,
    userEvent: "input.format",
  });
  view.focus();
  return true;
}

const formatKeys = Prec.high(keymap.of([
  { key: "Mod-b", run: (v) => format(v, "bold") },
  { key: "Mod-i", run: (v) => format(v, "italic") },
  { key: "Mod-k", run: (v) => format(v, "link") },
  { key: "Mod-m", run: (v) => format(v, "math") },
  { key: "Mod-Shift-m", run: (v) => format(v, "equation") },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ key: `Mod-${n}`, run: (v: EditorView) => format(v, `h${n}` as FormatCommand) })),
  { key: "Mod-h", run: openSearchPanel },
]));

export interface EditorHooks {
  onChange(text: string): void;
  onScroll(): void;
}

/**
 * The smallest single change that turns `old` into `text`. Used when the file
 * changed on disk: the cursor stays put and Ctrl+Z brings the old text back.
 */
export function difference(old: string, text: string): { from: number; to: number; insert: string } {
  const max = Math.min(old.length, text.length);
  let a = 0;
  while (a < max && old[a] === text[a]) a++;
  let b = 0;
  while (b < max - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
  return { from: a, to: old.length - b, insert: text.slice(a, text.length - b) };
}

export class Editor {
  readonly view: EditorView;
  private extensions: Extension;

  constructor(parent: HTMLElement, hooks: EditorHooks) {
    this.extensions = [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      EditorState.allowMultipleSelections.of(true),
      rectangularSelection(),
      bracketMatching(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search({ top: true }),
      indentUnit.of("  "),
      EditorView.lineWrapping,
      markdown({ base: markdownLanguage, extensions: mathSyntax }),
      syntaxHighlighting(highlight),
      proseSpellingOnly,
      formatKeys,
      keymap.of([...searchKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap]),
      EditorView.contentAttributes.of({ spellcheck: "true", "aria-label": "Markdown source" }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) hooks.onChange(u.state.doc.toString());
      }),
    ];
    this.view = new EditorView({ parent, state: this.createState("") });
    this.view.scrollDOM.addEventListener("scroll", () => hooks.onScroll(), { passive: true });
  }

  createState(text: string): EditorState {
    return EditorState.create({ doc: text, extensions: this.extensions });
  }

  get state(): EditorState { return this.view.state; }
  setState(state: EditorState): void { this.view.setState(state); }
  replaceText(text: string): void {
    this.view.dispatch({ changes: difference(this.view.state.doc.toString(), text) });
  }
  format(command: FormatCommand): void { format(this.view, command); }
  find(): void { openSearchPanel(this.view); }
  focus(): void { this.view.focus(); }

  /** Fractional source line (0-based) at the top of the editor. */
  lineAt(scrollTop: number): number {
    const view = this.view;
    const y = Math.max(scrollTop - view.documentPadding.top, 0);
    const block = view.lineBlockAtHeight(y);
    const line = view.state.doc.lineAt(block.from).number - 1;
    const part = block.height > 0 ? Math.min(Math.max((y - block.top) / block.height, 0), 1) : 0;
    return line + part;
  }

  /**
   * Scroll so that the fractional line is at the top. Heights of lines that were
   * never on screen are only estimates, so the line is brought into view first
   * and the position is then corrected with its measured height.
   */
  async scrollToLine(line: number): Promise<void> {
    const view = this.view;
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const n = Math.min(Math.max(Math.floor(line), 0), view.state.doc.lines - 1);
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(n + 1).from, { y: "start", yMargin: 0 }) });
    for (let pass = 0; pass < 2; pass++) {
      await frame();
      view.scrollDOM.scrollTop = this.offsetOfLine(line);
    }
  }

  /** Scroll position that puts the fractional line at the top. */
  offsetOfLine(line: number): number {
    const view = this.view;
    const n = Math.min(Math.max(Math.floor(line), 0), view.state.doc.lines - 1);
    const block = view.lineBlockAt(view.state.doc.line(n + 1).from);
    const top = block.top + (line - n) * block.height;
    return line <= 0 ? 0 : top + view.documentPadding.top;
  }
}
