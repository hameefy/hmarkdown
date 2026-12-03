// Mermaid diagrams: rendering (theme-aware) and a click-to-zoom/pan viewer.
import mermaid from "mermaid";

let initialisedTheme = "";
let counter = 0;

function init(theme: "light" | "dark"): void {
  if (initialisedTheme === theme) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict", // no click handlers, no HTML/JS in labels
    theme: theme === "dark" ? "dark" : "default",
    fontFamily: '-apple-system, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
    flowchart: { htmlLabels: false },
  });
  initialisedTheme = theme;
}

/** Render every pending (or stale-themed) diagram inside root. */
export async function renderMermaid(root: HTMLElement, theme: "light" | "dark"): Promise<void> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>(".hmd-mermaid"));
  if (blocks.length === 0) return;
  init(theme);
  for (const block of blocks) {
    if (block.dataset.renderedTheme === theme) continue;
    const source = block.dataset.source ?? "";
    const id = `hmd-mermaid-${++counter}`;
    try {
      const { svg } = await mermaid.render(id, source);
      block.innerHTML = svg;
      block.classList.remove("hmd-mermaid-error");
      block.title = "Click to open full screen (zoom and pan)";
      const expand = document.createElement("button");
      expand.type = "button";
      expand.className = "hmd-expand";
      expand.textContent = "\u2922 Expand";
      expand.title = "Open full screen: scroll to zoom, drag to move";
      block.appendChild(expand);
    } catch (e) {
      block.classList.add("hmd-mermaid-error");
      const msg = (e as Error).message ?? String(e);
      block.innerHTML = "";
      const head = document.createElement("div");
      head.className = "hmd-mermaid-errmsg";
      head.textContent = `Mermaid error: ${msg}`;
      const pre = document.createElement("pre");
      pre.textContent = source;
      block.append(head, pre);
      document.getElementById("d" + id)?.remove(); // mermaid's leftover temp node
    }
    block.dataset.renderedTheme = theme;
  }
}

// ---------------------------------------------------------------------------
// Zoom / pan viewer
// ---------------------------------------------------------------------------

export function openDiagramViewer(svgSource: SVGSVGElement): void {
  const overlay = document.createElement("div");
  overlay.className = "hmd-viewer";
  overlay.innerHTML = `
    <div class="hmd-viewer-bar">
      <button data-act="in" title="Zoom in (+)">+</button>
      <button data-act="out" title="Zoom out (-)">&minus;</button>
      <button data-act="fit" title="Fit (0)">Fit</button>
      <span class="hmd-viewer-hint">Scroll to zoom, drag to move, Esc to close</span>
      <button data-act="close" title="Close (Esc)">&times;</button>
    </div>
    <div class="hmd-viewer-stage"></div>`;
  const stage = overlay.querySelector<HTMLElement>(".hmd-viewer-stage")!;
  const svg = svgSource.cloneNode(true) as SVGSVGElement;
  svg.removeAttribute("style");
  svg.style.maxWidth = "none";
  const box = svgSource.getBoundingClientRect();
  svg.setAttribute("width", String(box.width));
  svg.setAttribute("height", String(box.height));
  const wrap = document.createElement("div");
  wrap.className = "hmd-viewer-content";
  wrap.appendChild(svg);
  stage.appendChild(wrap);
  document.body.appendChild(overlay);

  let scale = 1, tx = 0, ty = 0;
  const apply = () => { wrap.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`; };
  const fit = () => {
    const s = stage.getBoundingClientRect();
    scale = Math.min((s.width - 40) / box.width, (s.height - 40) / box.height, 4);
    tx = (s.width - box.width * scale) / 2;
    ty = (s.height - box.height * scale) / 2;
    apply();
  };
  const zoomAt = (factor: number, cx: number, cy: number) => {
    const ns = Math.min(Math.max(scale * factor, 0.1), 20);
    tx = cx - ((cx - tx) * ns) / scale;
    ty = cy - ((cy - ty) * ns) / scale;
    scale = ns;
    apply();
  };
  const centre = () => { const s = stage.getBoundingClientRect(); return [s.width / 2, s.height / 2] as const; };

  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  let drag: { x: number; y: number } | null = null;
  stage.addEventListener("pointerdown", (e) => { drag = { x: e.clientX - tx, y: e.clientY - ty }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener("pointermove", (e) => { if (drag) { tx = e.clientX - drag.x; ty = e.clientY - drag.y; apply(); } });
  stage.addEventListener("pointerup", () => { drag = null; });

  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "+" || e.key === "=") zoomAt(1.25, ...centre());
    else if (e.key === "-") zoomAt(0.8, ...centre());
    else if (e.key === "0") fit();
  };
  document.addEventListener("keydown", onKey, true);
  overlay.querySelector(".hmd-viewer-bar")!.addEventListener("click", (e) => {
    const act = (e.target as HTMLElement).closest("button")?.dataset.act;
    if (act === "in") zoomAt(1.25, ...centre());
    else if (act === "out") zoomAt(0.8, ...centre());
    else if (act === "fit") fit();
    else if (act === "close") close();
  });
  fit();
}
