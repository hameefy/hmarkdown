// Formatting commands as pure functions of (text, selection). The editor applies
// the result as one transaction, so each command is a single undo step.

export interface Change { from: number; to: number; insert: string }
export interface Edit {
  changes: Change[]; // in positions of the original text, sorted, not overlapping
  anchor: number; // selection after the change
  head: number;
}

/** Length of the run of `ch` that ends at `pos` (step -1) or starts at it (step 1). */
function run(text: string, pos: number, ch: string, step: 1 | -1): number {
  let n = 0;
  for (let i = step === 1 ? pos : pos - 1; i >= 0 && i < text.length && text[i] === ch; i += step) n++;
  return n;
}

/** Is a run of this length a pair of the marker? (`***x***` is bold and italic.) */
function hasMarker(mark: string, len: number): boolean {
  if (mark === "*") return len === 1 || len === 3;
  if (mark === "**") return len >= 2;
  return len === mark.length;
}

/** Bold, italic, code, inline math: add the markers around the selection, or remove them. */
export function toggleWrap(text: string, from: number, to: number, mark: string): Edit {
  const n = mark.length;
  // Keep surrounding spaces outside the markers: "**word** " renders, "**word **" does not.
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  const ch = mark[0];

  // Markers just outside the selection.
  const before = run(text, from, ch, -1);
  const after = run(text, to, ch, 1);
  if (hasMarker(mark, Math.min(before, after))) {
    return {
      changes: [{ from: from - n, to: from, insert: "" }, { from: to, to: to + n, insert: "" }],
      anchor: from - n,
      head: to - n,
    };
  }
  // Markers selected together with the text.
  if (to - from >= 2 * n && hasMarker(mark, Math.min(run(text, from, ch, 1), run(text, to, ch, -1)))) {
    return {
      changes: [{ from, to: from + n, insert: "" }, { from: to - n, to, insert: "" }],
      anchor: from,
      head: to - 2 * n,
    };
  }
  return {
    changes: from === to
      ? [{ from, to, insert: mark + mark }]
      : [{ from, to: from, insert: mark }, { from: to, to, insert: mark }],
    anchor: from + n,
    head: to + n,
  };
}

/** Set the selected lines to heading level 1-6; the same level again removes it. */
export function setHeading(text: string, from: number, to: number, level: number): Edit {
  const prefix = "#".repeat(level) + " ";
  const lines: { start: number; old: string }[] = [];
  let start = text.lastIndexOf("\n", from - 1) + 1;
  if (from === 0) start = 0;
  for (;;) {
    const nl = text.indexOf("\n", start);
    const end = nl === -1 ? text.length : nl;
    const line = text.slice(start, end);
    lines.push({ start, old: /^#{1,6}(?:[ \t]+|$)/.exec(line)?.[0] ?? "" });
    // A selection that stops at the start of a line does not include that line.
    if (nl === -1 || nl + 1 >= to) break;
    start = nl + 1;
  }
  const remove = lines.every((l) => l.old.trimEnd() === prefix.trimEnd());
  const insert = remove ? "" : prefix;
  const changes = lines.map((l) => ({ from: l.start, to: l.start + l.old.length, insert }));
  const map = (pos: number): number => {
    let delta = 0;
    for (const c of changes) {
      if (pos < c.from) break;
      if (pos <= c.to) return c.from + delta + c.insert.length;
      delta += c.insert.length - (c.to - c.from);
    }
    return pos + delta;
  };
  return { changes, anchor: map(from), head: map(to) };
}

/**
 * Replace the selection by a block that stands on its own, with a blank line
 * before and after. `selFrom`/`selTo` are offsets inside `block`.
 */
function insertBlock(text: string, from: number, to: number, block: string, selFrom: number, selTo: number): Edit {
  const head = text.slice(0, from);
  const tail = text.slice(to);
  const lead = head === "" || head.endsWith("\n\n") ? "" : head.endsWith("\n") ? "\n" : "\n\n";
  const trail = tail.startsWith("\n\n") ? "" : tail.startsWith("\n") || tail === "" ? "\n" : "\n\n";
  return {
    changes: [{ from, to, insert: lead + block + trail }],
    anchor: from + lead.length + selFrom,
    head: from + lead.length + selTo,
  };
}

/** A $$ … $$ equation; the selection (if any) becomes its body. */
export function displayMath(text: string, from: number, to: number): Edit {
  const body = text.slice(from, to).trim();
  return insertBlock(text, from, to, `$$\n${body}\n$$`, 3, 3 + body.length);
}

export function link(text: string, from: number, to: number): Edit {
  const label = text.slice(from, to) || "text";
  const url = "url";
  const insert = `[${label}](${url})`;
  // Select whatever the writer still has to type.
  const sel = from === to ? [1, 1 + label.length] : [label.length + 3, label.length + 3 + url.length];
  return { changes: [{ from, to, insert }], anchor: from + sel[0], head: from + sel[1] };
}

export const TABLE_TEMPLATE = `| Method | Iterations | Time (s) |
|:-------|-----------:|---------:|
|        |            |          |
|        |            |          |`;

export const MERMAID_TEMPLATE = `\`\`\`mermaid
flowchart TD
    A[Choose x0, set k = 0] --> B{Stopping test met?}
    B -- yes --> C[Return xk]
    B -- no --> D[Compute direction dk]
    D --> E[Line search for step ak]
    E --> F[Update x, set k = k + 1]
    F --> B
\`\`\``;

/** Insert a template; `select` is the piece the writer is likely to change first. */
export function insertTemplate(text: string, from: number, to: number, template: string, select: string): Edit {
  const at = Math.max(template.indexOf(select), 0);
  return insertBlock(text, to, to, template, at, at + select.length);
}
