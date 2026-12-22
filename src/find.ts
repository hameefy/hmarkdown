// Find in page (Ctrl+F). Uses the CSS Custom Highlight API, so the document's
// DOM is never modified (KaTeX and Mermaid output stay intact) and matches may
// span formatting, e.g. "con**jugate**".

interface TextMap {
  text: string;
  nodes: { node: Text; start: number }[];
}

function collectText(root: HTMLElement): TextMap {
  const nodes: { node: Text; start: number }[] = [];
  let text = "";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (p.closest(".katex-mathml, svg, script, style, .hmd-code-lang, .hmd-copy")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push({ node: n as Text, start: text.length });
    text += (n as Text).data;
  }
  return { text, nodes };
}

function locate(map: TextMap, offset: number, isEnd: boolean): [Text, number] {
  // Binary search for the text node that contains offset.
  let lo = 0, hi = map.nodes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const s = map.nodes[mid].start;
    if (s < offset || (!isEnd && s === offset)) lo = mid; else hi = mid - 1;
  }
  const { node, start } = map.nodes[lo];
  return [node, Math.min(offset - start, node.length)];
}

export class FindBar {
  private bar: HTMLElement;
  private input: HTMLInputElement;
  private count: HTMLElement;
  private caseBox: HTMLInputElement;
  private ranges: Range[] = [];
  private current = -1;
  private getRoot: () => HTMLElement | null;
  private supported = typeof CSS !== "undefined" && "highlights" in CSS;

  constructor(bar: HTMLElement, getRoot: () => HTMLElement | null) {
    this.bar = bar;
    this.getRoot = getRoot;
    this.input = bar.querySelector("input[type=search]")!;
    this.count = bar.querySelector(".hmd-find-count")!;
    this.caseBox = bar.querySelector("input[type=checkbox]")!;
    let timer = 0;
    this.input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => this.search(), 120);
    });
    this.caseBox.addEventListener("change", () => this.search());
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); }
      else if (e.key === "Escape") { e.preventDefault(); this.close(); }
    });
    bar.querySelector("[data-act=prev]")!.addEventListener("click", () => this.step(-1));
    bar.querySelector("[data-act=next]")!.addEventListener("click", () => this.step(1));
    bar.querySelector("[data-act=close]")!.addEventListener("click", () => this.close());
  }

  get isOpen(): boolean { return !this.bar.hidden; }

  open(): void {
    this.bar.hidden = false;
    const sel = window.getSelection()?.toString().trim();
    if (sel && !sel.includes("\n") && sel.length < 200) this.input.value = sel;
    this.input.focus();
    this.input.select();
    this.search();
  }

  close(): void {
    this.bar.hidden = true;
    this.clear();
  }

  /** Re-run the search after the document changed (tab switch, reload, typing). */
  refresh(scroll = true): void { if (this.isOpen) this.search(scroll); }

  next(dir: 1 | -1 = 1): void {
    if (!this.isOpen) this.open(); else this.step(dir);
  }

  private clear(): void {
    this.ranges = [];
    this.current = -1;
    if (this.supported) { CSS.highlights.delete("hmd-find"); CSS.highlights.delete("hmd-find-current"); }
    this.count.textContent = "";
  }

  private search(scroll = true): void {
    const root = this.getRoot();
    const query = this.input.value;
    this.clear();
    if (!root || !query) return;
    const map = collectText(root);
    const hay = this.caseBox.checked ? map.text : map.text.toLowerCase();
    const needle = this.caseBox.checked ? query : query.toLowerCase();
    for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) {
      const r = new Range();
      const [sn, so] = locate(map, i, false);
      const [en, eo] = locate(map, i + needle.length, true);
      r.setStart(sn, so);
      r.setEnd(en, eo);
      this.ranges.push(r);
      if (this.ranges.length >= 5000) break;
    }
    if (this.supported && this.ranges.length) CSS.highlights.set("hmd-find", new Highlight(...this.ranges));
    if (this.ranges.length === 0) {
      this.count.textContent = "No results";
      return;
    }
    // Start from the first match below the current scroll position.
    const top = 80;
    const firstVisible = this.ranges.findIndex((r) => r.getBoundingClientRect().top >= top);
    this.current = (firstVisible === -1 ? 0 : firstVisible) - 1;
    this.step(1, scroll);
  }

  private step(dir: 1 | -1, scroll = true): void {
    if (this.ranges.length === 0) return;
    this.current = (this.current + dir + this.ranges.length) % this.ranges.length;
    const r = this.ranges[this.current];
    if (this.supported) CSS.highlights.set("hmd-find-current", new Highlight(r));
    this.count.textContent = `${this.current + 1} of ${this.ranges.length}`;
    if (!scroll) return;
    const el = (r.startContainer.parentElement as HTMLElement | null);
    // Open collapsed <details> that contain the match.
    for (let d = el?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
    const rect = r.getBoundingClientRect();
    const scroller = document.getElementById("hmd-docs")!;
    const s = scroller.getBoundingClientRect();
    if (rect.top < s.top + 40 || rect.bottom > s.bottom - 40) {
      scroller.scrollTop += rect.top - s.top - s.height / 3;
    }
  }
}
