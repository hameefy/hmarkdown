// A small in-app question with two or three answers (unsaved changes, overwrite).

export interface Choice<T extends string> {
  value: T;
  label: string;
  kind?: "primary" | "danger";
}

let open = false;
export const dialogOpen = (): boolean => open;

/** Show the question; Escape gives `cancel`. */
export function ask<T extends string>(
  title: string,
  message: string,
  choices: Choice<T>[],
  cancel: T,
): Promise<T> {
  open = true;
  const overlay = document.createElement("div");
  overlay.className = "hmd-modal";
  overlay.innerHTML = `
    <div class="hmd-modal-box" role="alertdialog" aria-modal="true" aria-labelledby="hmd-modal-title">
      <h2 id="hmd-modal-title"></h2><p></p><div class="hmd-modal-buttons"></div>
    </div>`;
  overlay.querySelector("h2")!.textContent = title;
  overlay.querySelector("p")!.textContent = message;
  const row = overlay.querySelector(".hmd-modal-buttons")!;
  const returnFocus = document.activeElement as HTMLElement | null;

  return new Promise<T>((resolve) => {
    const done = (value: T) => {
      open = false;
      overlay.remove();
      window.removeEventListener("keydown", onKey, true);
      returnFocus?.focus();
      resolve(value);
    };
    const buttons = choices.map((c) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = c.label;
      b.dataset.value = c.value;
      if (c.kind) b.className = c.kind;
      b.addEventListener("click", () => done(c.value));
      row.appendChild(b);
      return b;
    });
    // While the question is up, no shortcut reaches the document behind it.
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); done(cancel); }
      else if (e.key === "Tab") {
        e.preventDefault();
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      } else if (e.key !== "Enter" && e.key !== " ") e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    document.body.appendChild(overlay);
    // Enter must never destroy anything: start on the primary (safe) answer, else on Cancel.
    (buttons.find((b) => b.className === "primary") ?? buttons.find((b) => b.dataset.value === cancel))?.focus();
  });
}
