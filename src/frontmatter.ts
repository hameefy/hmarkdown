// YAML front matter (the --- block at the top of SKILL.md and similar files),
// shown as a small table above the document.
import { load } from "js-yaml";

export interface FrontMatterSplit {
  frontMatter: Record<string, unknown> | null;
  body: string;
  error?: string;
}

const FM = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

export function splitFrontMatter(text: string): FrontMatterSplit {
  const m = text.match(FM);
  if (!m) return { frontMatter: null, body: text };
  const body = text.slice(m[0].length);
  try {
    const data = load(m[1]); // js-yaml load() is the safe schema by default
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return { frontMatter: data as Record<string, unknown>, body };
    }
    return { frontMatter: null, body: text };
  } catch (e) {
    return { frontMatter: null, body: text, error: (e as Error).message.split("\n")[0] };
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function show(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return esc(v.toISOString().slice(0, 10));
  if (Array.isArray(v)) {
    return v.every((x) => typeof x !== "object" || x === null)
      ? v.map((x) => `<code>${esc(String(x))}</code>`).join(" ")
      : `<pre>${esc(JSON.stringify(v, null, 2))}</pre>`;
  }
  if (typeof v === "object") return `<pre>${esc(JSON.stringify(v, null, 2))}</pre>`;
  return esc(String(v));
}

export function frontMatterTable(data: Record<string, unknown>): string {
  const rows = Object.entries(data)
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${show(v)}</td></tr>`)
    .join("");
  return `<table class="hmd-frontmatter" data-line="0"><tbody>${rows}</tbody></table>\n`;
}
