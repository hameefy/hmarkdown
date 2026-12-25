// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isNetworkPath, renderMarkdown } from "../src/renderer";

function lines(source: string, name = "a.md"): [string, number][] {
  const el = document.createElement("div");
  el.innerHTML = renderMarkdown(source, name).html;
  return Array.from(el.querySelectorAll<HTMLElement>("[data-line]"), (e) => [e.tagName, Number(e.dataset.line)]);
}

describe("source line numbers in the preview", () => {
  it("counts the front matter", () => {
    expect(lines("---\ntitle: T\n---\n\n# H\n\ntext")).toEqual([["TABLE", 0], ["H1", 4], ["P", 6]]);
  });
  it("marks code, equations and diagrams", () => {
    const found = lines("```py\nx\n```\n\n$$\ny\n$$\n\n```mermaid\ngraph TD\n```\n\n```math\nz\n```");
    expect(found.map(([, n]) => n)).toEqual([0, 4, 8, 12]);
  });
  it("keeps the copy button on code blocks", () => {
    expect(renderMarkdown("text\n\n```py\nx\n```", "a.md").html).toContain('class="hmd-copy"');
  });
  it("numbers an .mmd diagram from line 0", () => {
    expect(lines("graph TD\nA-->B", "a.mmd")).toEqual([["DIV", 0]]);
  });
});

describe("paths that name another computer", () => {
  it("are recognised however they are written", () => {
    for (const p of ["\\\\server\\share\\a.pdf", "%5C%5Cserver%5Cshare", "//server/share/x.png", "/%2Fserver", " \\/server"]) {
      expect(isNetworkPath(p), p).toBe(true);
    }
  });
  it("leaves ordinary paths alone", () => {
    for (const p of ["a.pdf", "figures/x.png", "..\\b.md", "/rooted.png", "50%.txt"]) {
      expect(isNetworkPath(p), p).toBe(false);
    }
  });
});
