import { describe, expect, it } from "vitest";
import katex from "katex";
import { prepareDiagram } from "../src/mermaidSource";

const flow = (line: string) => prepareDiagram(`flowchart TD\n${line}`).split("\n")[1];

describe("formulas in diagrams", () => {
  it("leaves diagrams without formulas exactly as written", () => {
    for (const s of [
      "flowchart TD\n  A[Start] --> B",
      "flowchart TD\n  A[costs $5 and $10] --> B[$HOME and $PATH]",
      "gantt\n  title $x$",
      "classDiagram\n  class A[\"$x_k$\"]",
      "pie\n  \"$a$\" : 1",
    ]) expect(prepareDiagram(s)).toBe(s);
  });

  it("never leaves a network picture in an image shape", () => {
    for (const url of ['"https://t.example/a.png"', "'//t.example/a.png'", "https://t.example/a.png"]) {
      const out = prepareDiagram(`flowchart LR\n  A@{ img: ${url}, label: "a}" }`);
      expect(out).not.toContain("t.example");
      expect(out).toContain('img: "data:image/gif');
    }
    const kept = 'flowchart LR\n  A@{ img: "data:image/png;base64,AAAA" }';
    expect(prepareDiagram(kept)).toBe(kept);
  });

  it("turns $x$ into $$x$$ and quotes the label", () => {
    expect(flow("A[Choose $x_0$, set $k = 0$] --> B{$f(x_k) = 0$?}")).toBe(
      'A["Choose\u00a0$$x_0$$, set\u00a0$$k = 0$$"] --> B{"$$f(x_k) = 0$$?"}',
    );
  });

  it("reads statements on the line of the diagram type", () => {
    expect(prepareDiagram("flowchart LR; A[$x$] --> B").split("\n")[0]).toBe('flowchart LR; A["$$x$$"] --> B');
  });

  it("keeps quotes that are already there", () => {
    expect(flow('A["$\\frac{a}{b}$"] --> B(["$$x$$"])')).toBe('A["$$\\frac{a}{b}$$"] --> B(["$$x$$"])');
  });

  it("handles edge labels and other shapes", () => {
    expect(flow("A -->|$x>0$| B((($k$)))")).toBe('A -->|"$$x\\gt 0$$"| B((("$$k$$")))');
    expect(flow("A -- $\\|g\\| < 1$ --> B[[$y$]]")).toBe('A -- "$$\\|g\\| \\lt  1$$" --> B[["$$y$$"]]');
    expect(flow("subgraph Step $k$")).toBe('subgraph "Step\u00a0$$k$$"');
  });

  it("prepares sequence messages without quoting them", () => {
    const out = prepareDiagram("sequenceDiagram\n  participant A as $x_k$\n  A->>B: send $d_k$ now");
    expect(out).toContain("participant A as $$x_k$$\n  A->>B: send\u00a0$$d_k$$\u00a0now");
    expect(out).toContain('"mirrorActors":false');
  });

  it("switches on HTML labels only for diagrams with formulas", () => {
    expect(prepareDiagram("graph LR\n  A[$x$]")).toMatch(/%%\{init: \{"htmlLabels":true/);
  });

  it("carries the macros a formula uses, including those they depend on", () => {
    const macros: Record<string, any> = {};
    for (const def of [
      "\\newcommand{\\vx}{\\mathbf{x}}",
      "\\newcommand{\\nrm}[1]{\\left\\lVert #1\\right\\rVert}",
      "\\newcommand{\\gap}{\\nrm{\\vx}}",
      "\\newcommand{\\unused}{u}",
    ]) katex.renderToString(def, { macros, globalGroup: true });
    const label = flow("A[\"x\"] --> B[$\\gap$]") ?? "";
    expect(label).toContain("$$\\gap$$"); // without macros: unchanged
    const out = prepareDiagram("flowchart TD\nB[$\\gap$]", macros);
    const tex = out.match(/\$\$(.*)\$\$/)![1];
    expect(tex).not.toContain("unused");
    expect(katex.renderToString(tex, { throwOnError: true })).toContain("∥");
  });
});
