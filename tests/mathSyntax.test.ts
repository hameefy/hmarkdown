import { describe, expect, it } from "vitest";
import { parser, GFM } from "@lezer/markdown";
import { mathSyntax } from "../src/editor/mathSyntax";

const md = parser.configure([GFM, mathSyntax]);

/** The nodes found, as "Name:text". */
function nodes(source: string, ...names: string[]): string[] {
  const out: string[] = [];
  md.parse(source).iterate({
    enter: (n) => { if (names.includes(n.name)) out.push(`${n.name}:${source.slice(n.from, n.to)}`); },
  });
  return out;
}

describe("math in the editor", () => {
  it("is not coloured as emphasis", () => {
    expect(nodes("Let $x_k + y_k$ and \\(a*b*c\\).", "InlineMath", "Emphasis"))
      .toEqual(["InlineMath:$x_k + y_k$", "InlineMath:\\(a*b*c\\)"]);
  });
  it("leaves prices alone", () => {
    expect(nodes("It costs $5 and $10 today.", "InlineMath")).toEqual([]);
    expect(nodes("an escaped \\$x\\$ sign", "InlineMath")).toEqual([]);
  });
  it("keeps a display block whole, whatever its lines start with", () => {
    const block = "$$\nf(x)\n- g(x)\n= 0\n$$";
    expect(nodes(`Text\n${block}\n\n*after*`, "BlockMath", "BulletList", "SetextHeading1", "Emphasis"))
      .toEqual([`BlockMath:${block}`, "Emphasis:*after*"]);
  });
  it("lets \\[ on its own line end a paragraph", () => {
    const block = "\\[\nf(x)\n- g(x)\n\\]";
    expect(nodes(`Text\n${block}`, "BlockMath", "BulletList")).toEqual([`BlockMath:${block}`]);
  });
  it("ends an unfinished block at a blank line", () => {
    expect(nodes("$$\nx\n\n# Title", "BlockMath", "ATXHeading1"))
      .toEqual(["BlockMath:$$\nx", "ATXHeading1:# Title"]);
  });
  it("works inside quotes and lists", () => {
    expect(nodes("> $$\n> x_1\n> $$\n\n- $a_b$", "BlockMath", "InlineMath").length).toBe(2);
  });
});
