// Preparing a Mermaid diagram's source just before it is drawn. The document
// itself is never changed.
//
// Pictures from the network are never fetched, and mathematics is made to work:
// Mermaid understands only $$…$$, and its parser trips over the brackets of LaTeX
// in an unquoted label. So the source of a diagram that contains formulas is
// rewritten, and a diagram without formulas is passed through untouched.

/** KaTeX's macro table, as filled by \newcommand. */
export type MathMacros = Record<string, unknown>;

/** Diagram types in which formulas come out right (class diagrams cut them off). */
const WITH_MATH = /^(flowchart(-elk)?|graph|sequenceDiagram|stateDiagram(-v2)?|mindmap)\b/;
const FLOWCHART_LIKE = /^(flowchart(-elk)?|graph|mindmap)\b/;

const PLACEHOLDER = /HMDMATH(\d+)X/g;
const HAS_PLACEHOLDER = /HMDMATH\d+X/;
const NBSP = "\u00a0";

export function prepareDiagram(source: string, macros: MathMacros = {}): string {
  return prepareMath(withoutRemotePictures(source), macros);
}

/** A transparent 1×1 picture. */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** Image shapes, A@{ img: "…" }, are fetched while drawing: allow embedded data only. */
function withoutRemotePictures(source: string): string {
  return source.replace(/@\{(?:"[^"]*"|'[^']*'|[^}"'])*\}/g, (shape) =>
    shape.replace(
      /(\bimg["']?\s*:\s*)(?:"([^"]*)"|'([^']*)'|([^,}\s]+))/g,
      (m, key, a, b, c) => (/^data:/i.test(a ?? b ?? c ?? "") ? m : `${key}"${BLANK}"`),
    ),
  );
}

function prepareMath(source: string, macros: MathMacros): string {
  if (!source.includes("$")) return source;
  const lines = source.split("\n");
  const start = firstStatement(lines);
  const type = lines[start]?.trim() ?? "";
  if (!WITH_MATH.test(type)) return source;

  const formulas: string[] = [];
  const flowchart = FLOWCHART_LIKE.test(type);
  let mathActor = false;

  for (let i = start; i < lines.length; i++) {
    // The first line may carry statements after the diagram type: graph TD; A --> B
    const head = i === start ? (lines[i].match(/^[^;]*;?/)?.[0] ?? "") : "";
    const rest = lines[i].slice(head.length);
    if (/^\s*(%%|click\b|style\b|classDef\b|linkStyle\b)/.test(rest)) continue;
    const masked = mask(rest, formulas);
    if (!HAS_PLACEHOLDER.test(masked)) continue;
    if (/^\s*(participant|actor)\b/.test(masked)) mathActor = true;
    lines[i] = head + (flowchart ? keepSpaces(quoteFlowchartLabels(masked)) : keepSpacesInText(masked));
  }
  if (formulas.length === 0) return source;

  const body = lines
    .join("\n")
    .replace(PLACEHOLDER, (_m, n) => `$$${forMermaid(withDefinitions(formulas[Number(n)], macros))}$$`);

  // Formulas are HTML, so these diagrams need HTML labels. The directive goes last,
  // which keeps the line numbers in Mermaid's error messages correct.
  const config: Record<string, unknown> = { htmlLabels: true, flowchart: { htmlLabels: true } };
  // Mermaid leaves the repeated (bottom) box of a participant named by a formula empty.
  if (mathActor) config.sequence = { mirrorActors: false };
  return `${body.replace(/\n+$/, "")}\n%%{init: ${JSON.stringify(config)}}%%\n`;
}

/** Index of the line naming the diagram type (after front matter, comments, directives). */
function firstStatement(lines: string[]): number {
  let i = 0;
  if (lines[0]?.trim() === "---") {
    i = 1;
    while (i < lines.length && lines[i].trim() !== "---") i++;
    i++;
  }
  while (i < lines.length && (/^\s*%%/.test(lines[i]) || lines[i].trim() === "")) i++;
  return i;
}

/**
 * Replace each formula of a line by a harmless word, remembering the formula.
 * The delimiter rules are those of the document: no space just inside single
 * dollars and no digit after the closing one, so "$5 and $10" stays text.
 */
function mask(line: string, formulas: string[]): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] === "\\" && line[i + 1] === "$") {
      out += "\\$";
      i += 2;
      continue;
    }
    if (line[i] === "$") {
      const open = line[i + 1] === "$" ? "$$" : "$";
      const from = i + open.length;
      let end = closing(line, open, from);
      if (open === "$") {
        if (/\s/.test(line[from] ?? " ")) end = -1;
        while (end !== -1 && (/\s/.test(line[end - 1]) || /\d/.test(line[end + 1] ?? ""))) {
          end = closing(line, open, end + 1);
        }
      }
      if (end > from && !(open === "$" && crossesLabels(line.slice(from, end)))) {
        out += `HMDMATH${formulas.push(line.slice(from, end).trim()) - 1}X`;
        i = end + open.length;
        continue;
      }
      out += open;
      i = from;
      continue;
    }
    out += line[i++];
  }
  return out;
}

/**
 * Whether two dollars belong to different labels, as in A[$5] --> B[$HOME]:
 * the text between them has an arrow, or closes a bracket it never opened.
 */
function crossesLabels(text: string): boolean {
  if (/-->|---|==>|-\.->/.test(text)) return true;
  let depth = 0;
  for (const [bracket] of text.replace(/\\./g, "").matchAll(/[[\](){}]/g)) {
    depth += "[({".includes(bracket) ? 1 : -1;
    if (depth < 0) return true;
  }
  return false;
}

/** Position of the next delimiter that is not escaped, or -1. */
function closing(s: string, delimiter: string, from: number): number {
  for (let i = s.indexOf(delimiter, from); i !== -1; i = s.indexOf(delimiter, i + 1)) {
    let slashes = 0;
    while (s[i - slashes - 1] === "\\") slashes++;
    if (slashes % 2 === 0) return i;
  }
  return -1;
}

/** Quote the labels that hold a formula, so that A[$f(x)$] is valid Mermaid. */
function quoteFlowchartLabels(line: string): string {
  return outsideQuotes(line, (part) =>
    part
      // edge labels: |label|
      .replace(/\|([^|]*)\|/g, (m, t) => (HAS_PLACEHOLDER.test(t) ? `|"${t}"|` : m))
      // edge labels: -- label -->, == label ==>, -. label .->
      .replace(
        /(?<![-=.<])(--|==|-\.)(\s+)([^|"[\](){}]*?)(\s+)(-->|---|--[ox]|==>|===|\.->|\.-)/g,
        (m, a, s1, t, s2, b) => (HAS_PLACEHOLDER.test(t) && !/--|==/.test(t) ? `${a}${s1}"${t}"${s2}${b}` : m),
      )
      // node labels: id[..], id(..), id{..} and the doubled and slanted shapes
      .replace(
        /(\(\(\(|\(\(|\(\[|\[\(|\[\[|\{\{|\[\/|\[\\|\[|\(|\{|(?<=\w)>)([^[\](){}"|]*?HMDMATH\d+X[^[\](){}"|]*?)(\)\)\)|\)\)|\]\)|\)\]|\]\]|\}\}|\/\]|\\\]|\]|\)|\})/g,
        '$1"$2"$3',
      )
      // subgraph titles without brackets
      .replace(/^(\s*subgraph\s+)([^["]*?HMDMATH\d+X[^["]*?)\s*$/, '$1"$2"'),
  );
}

/** Apply `change` to the parts of a line that are not inside "…". */
function outsideQuotes(line: string, change: (part: string) => string): string {
  return line
    .split(/("[^"]*")/)
    .map((part, i) => (i % 2 ? part : change(part)))
    .join("");
}

/** Mermaid lays text and formulas out as separate boxes, which drops ordinary spaces. */
function spaced(label: string): string {
  if (!HAS_PLACEHOLDER.test(label)) return label;
  return label
    .replace(/(?<=\S) +(?=HMDMATH\d+X)/g, NBSP)
    .replace(/(?<=HMDMATH\d+X) +(?=\S)/g, NBSP);
}

/** Flowcharts: every label with a formula is quoted by now. */
function keepSpaces(line: string): string {
  return line.replace(/"[^"]*"/g, spaced);
}

/** Sequence and state diagrams: the text after ":" or "as", or in quotes. */
function keepSpacesInText(line: string): string {
  const m = line.match(/^([^:"]*:\s*|\s*(?:participant|actor)\s+.*?\sas\s+)(.*)$/);
  return m ? m[1] + spaced(m[2]) : keepSpaces(line);
}

/** Put in front of a formula the user's macros that it uses. */
function withDefinitions(tex: string, macros: MathMacros): string {
  const definitions: string[] = [];
  const seen = new Set<string>();
  const collect = (text: string) => {
    for (const [name] of text.matchAll(/\\(?:[A-Za-z]+|.)/g)) {
      if (seen.has(name) || !Object.prototype.hasOwnProperty.call(macros, name)) continue;
      seen.add(name);
      const macro = macros[name] as string | { tokens: { text: string }[]; numArgs: number };
      let body: string;
      let args = 0;
      if (typeof macro === "string") {
        body = macro;
      } else if (macro && Array.isArray(macro.tokens)) {
        // KaTeX stores the body as tokens in reverse order.
        body = [...macro.tokens]
          .reverse()
          .map((t) => (/^\\[A-Za-z]+$/.test(t.text) ? `${t.text} ` : t.text))
          .join("");
        args = macro.numArgs;
      } else continue;
      collect(body);
      const params = Array.from({ length: args }, (_, i) => `#${i + 1}`).join("");
      definitions.push(`\\def${name}${params}{${body}}`);
    }
  };
  collect(tex);
  return definitions.join("") + tex;
}

/** Spell differently what Mermaid would alter on the way to KaTeX. */
function forMermaid(tex: string): string {
  const rows = tex.includes("\\begin{"); // inside an environment, \\ ends a row
  return tex.replace(/\\\\|\\;|\\[<>]|[<>;"]/g, (m) => {
    switch (m) {
      case "\\\\": return rows ? "\\cr " : "\\newline "; // \\ arrives as a single backslash
      case "\\;": return "\\thickspace "; // ; ends a statement
      case ";": return "\\char59 ";
      case "<": return "\\lt "; // < and > arrive as &lt; and &gt;
      case ">": return "\\gt ";
      case '"': return "''"; // would end the quoted label
      default: return m;
    }
  });
}
