// HMarkdown rendering engine.
// Markdown text -> sanitised HTML string, plus post-processing on the live DOM
// (local images, remote-image blocking, Mermaid diagrams, heading anchors).

import markdownit from "markdown-it";
import type { MarkdownIt, Token } from "markdown-it";
import footnote from "markdown-it-footnote";
import { tex } from "@mdit/plugin-tex";
import { alert } from "@mdit/plugin-alert";
import { tasklist } from "@mdit/plugin-tasklist";
import katex from "katex";
import "katex/contrib/copy-tex"; // copying a rendered equation copies its LaTeX
import DOMPurify from "dompurify";
import hljs from "./highlight";
import { splitFrontMatter, frontMatterTable } from "./frontmatter";

// ---------------------------------------------------------------------------
// Math macros. One shared object: \newcommand in the user's macros file or in a
// document persists for the rest of that document (KaTeX globalGroup).
// ---------------------------------------------------------------------------

export const DEFAULT_MACROS_FILE = String.raw`% HMarkdown math macros (KaTeX).
% Every definition here is available in all your Markdown files.
% Write one definition per line. Lines starting with % are comments.
% Edit this file, save it, then press F5 in HMarkdown to reload.
\newcommand{\R}{\mathbb{R}}
\newcommand{\N}{\mathbb{N}}
\newcommand{\Z}{\mathbb{Z}}
\newcommand{\C}{\mathbb{C}}
\newcommand{\norm}[1]{\left\lVert #1 \right\rVert}
\newcommand{\abs}[1]{\left\lvert #1 \right\rvert}
\newcommand{\inner}[2]{\left\langle #1, #2 \right\rangle}
\newcommand{\argmin}{\operatorname*{arg\,min}}
\newcommand{\argmax}{\operatorname*{arg\,max}}
\newcommand{\T}{^{\top}}
`;

let baseMacros: Record<string, string> = {};
let macrosError = "";

/**
 * Parse the user's macro file (called at start-up and on F5). Each line is
 * defined separately, so one mistake does not disable the others, and
 * \newcommand silently replaces commands KaTeX already has (such as \R).
 */
export function setUserMacros(preamble: string): string {
  const macros: Record<string, string> = {};
  const problems: string[] = [];
  const lines = preamble.split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.replace(/(^|[^\\])%.*$/, "$1").trim();
    if (!line) return;
    const define = (src: string) =>
      katex.renderToString(src, { macros, globalGroup: true, throwOnError: true });
    try {
      define(line);
    } catch (e) {
      const msg = (e as Error).message;
      if (/attempting to redefine/.test(msg)) {
        try {
          define(line.replace(/\\(newcommand|providecommand)\b/, "\\renewcommand"));
          return;
        } catch (e2) {
          problems.push(`line ${i + 1}: ${(e2 as Error).message}`);
          return;
        }
      }
      problems.push(`line ${i + 1}: ${msg.replace(/^KaTeX parse error: /, "")}`);
    }
  });
  baseMacros = macros;
  macrosError = problems.length ? `Math macros file: ${problems.join("; ")}` : "";
  return macrosError;
}

// ---------------------------------------------------------------------------
// Heading anchors (GitHub-style slugs) so [links](#section) and TOCs work.
// ---------------------------------------------------------------------------

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/<[^>]*>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function headingAnchors(md: MarkdownIt): void {
  md.core.ruler.push("hmd_anchors", (state) => {
    const seen = new Map<string, number>();
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type !== "heading_open") continue;
      const inline = tokens[i + 1];
      const text = (inline.children ?? [])
        .filter((c: Token) => c.type === "text" || c.type === "code_inline")
        .map((c: Token) => c.content)
        .join("");
      let slug = slugify(text) || "section";
      const n = seen.get(slug) ?? 0;
      seen.set(slug, n + 1);
      if (n > 0) slug = `${slug}-${n}`;
      t.attrSet("id", slug);
    }
  });
}

// ---------------------------------------------------------------------------
// Code fences: Mermaid placeholders, highlighted code, line-annotated blocks.
// ---------------------------------------------------------------------------

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

let mermaidSources: string[] = [];

function fenceRenderer(md: MarkdownIt): void {
  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const lang = token.info.trim().split(/\s+/)[0].toLowerCase();
    const code = token.content;
    if (lang === "mermaid") {
      // The source is kept out of the HTML (the sanitiser rejects attributes
      // containing "-->") and attached to the element after sanitising.
      const n = mermaidSources.push(code) - 1;
      return `<div class="hmd-mermaid" data-mermaid-index="${n}"><pre class="hmd-mermaid-pending">${escapeHtml(code)}</pre></div>\n`;
    }
    let body: string;
    if (lang && hljs.getLanguage(lang)) {
      body = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    } else {
      body = escapeHtml(code);
    }
    const label = lang ? `<span class="hmd-code-lang">${escapeHtml(lang)}</span>` : "";
    return `<div class="hmd-code">${label}<pre><code class="hljs${lang ? " language-" + escapeHtml(lang) : ""}">${body}</code></pre></div>\n`;
  };
}

// ---------------------------------------------------------------------------
// $$...$$ in the middle of a paragraph (common in AI-written Markdown) is shown
// as display math, as GitHub does. $$ at the start of a line is handled by the
// KaTeX plugin's block rule.
// ---------------------------------------------------------------------------

function inlineDisplayMath(md: MarkdownIt, renderMath: (tex: string, display: boolean) => string): void {
  md.inline.ruler.after("escape", "hmd_display_dollars", (state, silent) => {
    const { src, pos, posMax } = state;
    if (src.charCodeAt(pos) !== 0x24 || src.charCodeAt(pos + 1) !== 0x24) return false;
    let end = pos + 2;
    for (;;) {
      end = src.indexOf("$$", end);
      if (end === -1 || end >= posMax) return false;
      let bs = 0;
      for (let i = end - 1; i >= pos + 2 && src.charCodeAt(i) === 0x5c; i--) bs++;
      if (bs % 2 === 0) break;
      end += 1;
    }
    const content = src.slice(pos + 2, end);
    if (!content.trim()) return false;
    if (!silent) {
      const token = state.push("hmd_display_math", "math", 0);
      token.content = content;
      token.markup = "$$";
    }
    state.pos = end + 2;
    return true;
  });
  md.renderer.rules.hmd_display_math = (tokens, idx) => renderMath(tokens[idx].content, true);
}

// ---------------------------------------------------------------------------
// Source line numbers (data-line) on block elements, so that the preview can be
// scrolled together with the editor.
// ---------------------------------------------------------------------------

/** Lines of the file that come before the Markdown body (front matter). */
let lineOffset = 0;

function sourceLines(md: MarkdownIt): void {
  md.core.ruler.push("hmd_lines", (state) => {
    for (const t of state.tokens) {
      if (t.map && t.nesting >= 0 && t.type !== "inline") t.attrSet("data-line", String(t.map[0] + lineOffset));
    }
  });
  // These renderers ignore token attributes, so the number is added to their first tag.
  for (const name of ["fence", "code_block", "math_block"]) {
    const render = md.renderer.rules[name];
    if (!render) continue;
    md.renderer.rules[name] = (tokens, idx, options, env, self) => {
      const html = render(tokens, idx, options, env, self);
      const line = tokens[idx].attrGet("data-line");
      if (line === null || /^\s*<[^>]*\sdata-line=/.test(html)) return html;
      return html.replace(/^(\s*<[a-zA-Z][^>]*?)(\/?>)/, `$1 data-line="${line}"$2`);
    };
  }
}

// ---------------------------------------------------------------------------
// The markdown-it instance.
// ---------------------------------------------------------------------------

function createMarkdown(): MarkdownIt {
  const md = markdownit({
    html: true, // raw HTML allowed, then sanitised by DOMPurify below
    linkify: true,
    typographer: false,
    breaks: false,
  });
  // Our fence renderer must be installed first: the KaTeX plugin wraps it to
  // handle ```math fences.
  fenceRenderer(md);
  // Every formula of a document is rendered with that document's macro table
  // (the user's macros plus any \newcommand made earlier in the same document).
  const renderMath = (content: string, displayMode: boolean) =>
    katex.renderToString(content, {
      displayMode,
      throwOnError: false,
      errorColor: "#d1242f",
      strict: "ignore",
      trust: false, // no \href, \includegraphics etc.
      globalGroup: true,
      macros: documentMacros,
    });
  md.use(tex, {
    delimiters: "all", // $..$, $$..$$, \(..\), \[..\]
    mathFence: true, // ```math fences
    render: renderMath,
  });
  inlineDisplayMath(md, renderMath);
  md.use(footnote);
  md.use(tasklist, { disabled: true });
  md.use(alert);
  headingAnchors(md);
  sourceLines(md);
  return md;
}

// Macro table of the document being rendered: a fresh copy of the user's macros
// for each document, so definitions never leak between files.
let documentMacros: Record<string, string> = {};
const md = createMarkdown();

// ---------------------------------------------------------------------------
// Sanitising. Scripts never run; nothing can reach the network on its own.
// ---------------------------------------------------------------------------

const FORBID_TAGS = [
  "script", "style", "link", "meta", "base", "iframe", "frame", "frameset",
  "object", "embed", "applet", "form", "button", "textarea", "select",
  "video", "audio", "source", "track", "image", "use", "feimage", "foreignobject",
];
const FORBID_ATTR = ["srcset", "background", "ping", "poster", "formaction", "action", "xlink:href"];

DOMPurify.addHook("uponSanitizeAttribute", (_node, data) => {
  // Block CSS url(...) in inline styles (could otherwise fetch remote content).
  if (data.attrName === "style" && /url\s*\(|expression\s*\(|@import/i.test(data.attrValue)) {
    data.keepAttr = false;
  }
});

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  // Task-list checkboxes are the only <input> allowed, and they stay read-only.
  if (node.tagName === "INPUT") {
    if ((node.getAttribute("type") ?? "").toLowerCase() !== "checkbox") {
      node.remove();
      return;
    }
    node.setAttribute("disabled", "");
  }
});

function sanitize(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    FORBID_TAGS,
    FORBID_ATTR,
    ADD_TAGS: ["input"],
    ADD_ATTR: ["checked", "disabled"],
    ALLOW_UNKNOWN_PROTOCOLS: false,
  });
}

// ---------------------------------------------------------------------------
// Public API.
// ---------------------------------------------------------------------------

export interface RenderResult {
  html: string;
  /** Mermaid sources, indexed by data-mermaid-index. */
  mermaid: string[];
  /** The document's math macros, for formulas inside diagrams. */
  macros: Record<string, unknown>;
  title: string;
  warnings: string[];
}

/** Render a Markdown (or .mmd Mermaid) document to sanitised HTML. */
export function renderMarkdown(source: string, fileName = ""): RenderResult {
  const warnings: string[] = [];
  if (macrosError) warnings.push(macrosError);
  documentMacros = { ...baseMacros };

  let text = source.replace(/^﻿/, "");
  if (/\.(mmd|mermaid)$/i.test(fileName)) {
    text = "```mermaid\n" + text + "\n```\n";
  }

  const { frontMatter, body, error } = splitFrontMatter(text);
  if (error) warnings.push(`Front matter could not be read: ${error}`);

  mermaidSources = [];
  // (An .mmd file is wrapped in a fence whose first line stands for source line 0.)
  lineOffset = /\.(mmd|mermaid)$/i.test(fileName) ? 0 : text.split("\n").length - body.split("\n").length;
  const rendered = md.render(body);
  // The copy button is added after sanitising (DOMPurify removes <button>).
  const clean = sanitize(rendered).replace(
    /<div class="hmd-code"[^>]*>(<span class="hmd-code-lang">[^<]*<\/span>)?/g,
    (m) => m + '<button class="hmd-copy" type="button" title="Copy code">Copy</button>',
  );
  const fm = frontMatter ? frontMatterTable(frontMatter) : "";

  const h1 = body.match(/^#\s+(.+)$/m);
  const title = (frontMatter && typeof frontMatter.title === "string" && frontMatter.title) ||
    (h1 ? h1[1].replace(/[*_`$]/g, "").trim() : "");
  return { html: fm + clean, mermaid: mermaidSources, macros: documentMacros, title, warnings };
}

export function isRemoteUrl(url: string): boolean {
  return /^(https?:)?\/\//i.test(url);
}

/**
 * Does a link or picture path written in a document name another computer
 * (\\server\share or //server/share)? Merely opening one contacts that computer.
 */
export function isNetworkPath(written: string): boolean {
  let path = written;
  try { path = decodeURIComponent(written); } catch { /* keep it as written */ }
  return /^\s*[\\/]{2}/.test(path);
}

/** Pure helper used by the DOM post-processor and by tests. */
export function resolveRelative(baseDir: string, rel: string): string {
  const sep = baseDir.includes("\\") ? "\\" : "/";
  const decoded = decodeURIComponent(rel.split(/[?#]/)[0]);
  if (/^[a-zA-Z]:[\\/]/.test(decoded) || decoded.startsWith("/") || decoded.startsWith("\\\\")) {
    return decoded;
  }
  const parts = baseDir.split(/[\\/]/);
  for (const p of decoded.split(/[\\/]/)) {
    if (p === "" || p === ".") continue;
    if (p === "..") parts.pop();
    else parts.push(p);
  }
  return parts.join(sep);
}
