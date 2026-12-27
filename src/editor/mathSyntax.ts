// Teaches the editor's Markdown parser about LaTeX mathematics, so that _, * or
// a leading "-" inside a formula are not coloured as Markdown.

import type { MarkdownConfig } from "@lezer/markdown";
import { tags as t } from "@lezer/highlight";

const DOLLAR = 36, BACKSLASH = 92;

/** Position of the closing delimiter in `s` that is not escaped, or -1. */
function findClose(s: string, close: string, from: number): number {
  for (let i = s.indexOf(close, from); i !== -1; i = s.indexOf(close, i + 1)) {
    let bs = 0;
    while (i - bs - 1 >= 0 && s.charCodeAt(i - bs - 1) === BACKSLASH) bs++;
    if (bs % 2 === 0) return i;
  }
  return -1;
}

export const mathSyntax: MarkdownConfig = {
  defineNodes: [
    { name: "InlineMath", style: t.special(t.string) },
    { name: "BlockMath", block: true, style: t.special(t.string) },
  ],
  parseInline: [{
    name: "InlineMath",
    before: "Escape",
    parse(cx, next, pos) {
      let open = "", close = "";
      if (next === DOLLAR) open = close = cx.char(pos + 1) === DOLLAR ? "$$" : "$";
      else if (next === BACKSLASH && cx.char(pos + 1) === 40) { open = "\\("; close = "\\)"; }
      else if (next === BACKSLASH && cx.char(pos + 1) === 91) { open = "\\["; close = "\\]"; }
      else return -1;
      const rest = cx.slice(pos + open.length, cx.end);
      let end = findClose(rest, close, 0);
      if (open === "$") {
        // The renderer's rule: no space just inside the dollars, no digit after.
        if (!rest || /^\s/.test(rest)) return -1;
        while (end !== -1 && (/\s/.test(rest[end - 1] ?? "") || /\d/.test(rest[end + 1] ?? ""))) {
          end = findClose(rest, close, end + 1);
        }
      }
      if (end <= 0) return -1;
      return cx.addElement(cx.elt("InlineMath", pos, pos + open.length + end + close.length));
    },
  }],
  parseBlock: [{
    name: "BlockMath",
    before: "FencedCode",
    parse(cx, line) {
      const first = line.text.slice(line.pos).trimEnd();
      const close = first.startsWith("$$") ? "$$" : first.startsWith("\\[") ? "\\]" : "";
      if (!close) return false;
      const start = cx.lineStart + line.pos;
      const sameLine = findClose(first, close, 2);
      // Text after the closing delimiter: leave the line to the inline parser.
      if (sameLine !== -1 && sameLine + 2 < first.length) return false;
      let end = cx.lineStart + line.text.trimEnd().length;
      if (sameLine === -1) {
        // TeX allows no blank line in a formula, so a blank line ends an unfinished one.
        while (cx.nextLine()) {
          const text = line.text.slice(line.pos).trimEnd();
          if (!text) break;
          end = cx.lineStart + line.text.trimEnd().length;
          if (findClose(text, close, 0) !== -1) { cx.nextLine(); break; }
        }
      } else cx.nextLine();
      cx.addElement(cx.elt("BlockMath", start, end));
      return true;
    },
    endLeaf(_cx, line) {
      const s = line.text.slice(line.pos);
      return (s.startsWith("$$") || s.startsWith("\\[")) && (s.trim() === "$$" || s.trim() === "\\[");
    },
  }],
};
