import { describe, expect, it } from "vitest";
import * as fmt from "../src/editor/format";

/** "a [bold] b": the brackets mark the selection. */
function run(marked: string, command: (t: string, from: number, to: number) => fmt.Edit): string {
  const from = marked.indexOf("[");
  const to = marked.indexOf("]") - 1;
  const text = marked.slice(0, from) + marked.slice(from + 1, to + 1) + marked.slice(to + 2);
  const edit = command(text, from, to);
  let out = "", last = 0;
  for (const c of edit.changes) {
    out += text.slice(last, c.from) + c.insert;
    last = c.to;
  }
  out += text.slice(last);
  const a = Math.min(edit.anchor, edit.head), b = Math.max(edit.anchor, edit.head);
  return out.slice(0, a) + "[" + out.slice(a, b) + "]" + out.slice(b);
}

const wrap = (mark: string) => (t: string, f: number, to: number) => fmt.toggleWrap(t, f, to, mark);

describe("toggleWrap", () => {
  it("adds and removes the markers", () => {
    expect(run("a [word] b", wrap("**"))).toBe("a **[word]** b");
    expect(run("a **[word]** b", wrap("**"))).toBe("a [word] b");
    expect(run("a [**word**] b", wrap("**"))).toBe("a [word] b");
    expect(run("a [] b", wrap("$"))).toBe("a $[]$ b");
    expect(run("a $[]$ b", wrap("$"))).toBe("a [] b");
  });
  it("tells italic from bold", () => {
    expect(run("**[x]**", wrap("*"))).toBe("***[x]***");
    expect(run("***[x]***", wrap("*"))).toBe("**[x]**");
    expect(run("***[x]***", wrap("**"))).toBe("*[x]*");
    expect(run("[**x**]", wrap("*"))).toBe("*[**x**]*");
  });
  it("leaves surrounding spaces outside", () => {
    expect(run("a[ word ]b", wrap("**"))).toBe("a **[word]** b");
  });
  it("does not treat $$ as inline math", () => {
    expect(run("$$[x]$$", wrap("$"))).toBe("$$$[x]$$$");
  });
});

describe("setHeading", () => {
  const h = (n: number) => (t: string, f: number, to: number) => fmt.setHeading(t, f, to, n);
  it("sets, changes and removes the level", () => {
    expect(run("Ti[]tle", h(2))).toBe("## Ti[]tle");
    expect(run("## Ti[]tle", h(3))).toBe("### Ti[]tle");
    expect(run("### Ti[]tle", h(3))).toBe("Ti[]tle");
    expect(run("[]", h(1))).toBe("# []");
  });
  it("applies to every selected line, but not to the line after the selection", () => {
    expect(run("x\n[one\n# two\n]three", h(2))).toBe("x\n## [one\n## two\n]three");
  });
  it("works on the first line when the cursor is at the very start", () => {
    expect(run("[]a\nb", h(1))).toBe("# []a\nb");
  });
});

describe("blocks", () => {
  it("surrounds an equation with blank lines", () => {
    expect(run("Text[]", fmt.displayMath)).toBe("Text\n\n$$\n[]\n$$\n");
    expect(run("a\n[x = 1]\nb", fmt.displayMath)).toBe("a\n\n$$\n[x = 1]\n$$\n\nb");
  });
  it("inserts a template with the first field selected", () => {
    const out = run("[]", (t, f, to) => fmt.insertTemplate(t, f, to, fmt.TABLE_TEMPLATE, "Method"));
    expect(out.startsWith("| [Method] |")).toBe(true);
  });
  it("makes a link and selects what is still to be typed", () => {
    expect(run("[]", fmt.link)).toBe("[[text]](url)");
    expect(run("see [this]", fmt.link)).toBe("see [this]([url])");
  });
});
