---
title: HMarkdown quick start
version: 0.2.0
time needed: about 15 minutes
---

# HMarkdown — Quick Start Guide

HMarkdown is a simple viewer and editor for Markdown (`.md`) files. It shows them the way GitHub does,
with **mathematics**, **diagrams** and **highlighted code**, and it works completely offline.

> [!TIP]
> Open **this file** in HMarkdown as your first test. If the equations, the diagram and the
> pictures below look right, the main features are working.

## 1. What you need, and what to download

- A computer with **Windows 10 or 11 (64-bit)**.
- **Microsoft Edge WebView2**, which is built into Windows 11 and already present on most
  Windows 10 computers. The installer downloads it if it is missing (internet needed that once).
  The portable zip does not.
- Nothing else: no LaTeX, Python or other software, and no internet connection to use it.

Download from the [Releases page](https://github.com/hameefy/hmarkdown/releases):

| File | What it is | When to use it |
|--|--|--|
| `HMarkdown_0.2.0_x64-setup.exe` | Installer | Normal use (recommended) |
| `HMarkdown_0.2.0_x64_portable.zip` | Just `HMarkdown.exe`, no installation | USB stick or quick try |

## 2. Install (2 minutes)

1. Download `HMarkdown_0.2.0_x64-setup.exe`.
2. Double-click it. If you already have an older version, this updates it; your math macros are kept.
3. Windows may say **"Windows protected your PC"**. This appears because the installer is not
   code-signed yet. Click **More info → Run anyway**.
4. Click through the installer. No administrator password is needed; HMarkdown is installed
   for your Windows account only, and appears in the **Start menu**.

## 3. Open a file

There are four ways:

- **Double-click** a `.md` file (after step 4 below).
- **Right-click** a file → **Open with** → **HMarkdown**.
- In HMarkdown, press <kbd>Ctrl</kbd>+<kbd>O</kbd> (or the folder button) and choose one or more files.
- **Drag** files from Explorer onto the HMarkdown window.

Each file opens in its own **tab**. Opening another file while HMarkdown is running adds a tab
to the same window.

## 4. Make HMarkdown the default for `.md` files

Windows asks you to confirm this yourself, once:

1. Right-click any `.md` file → **Open with** → **Choose another app**.
2. Select **HMarkdown** and click **Always**.

From then on, double-clicking a Markdown file opens it in HMarkdown.

## 5. A five-minute tour

| Try this | How |
|--|--|
| Find a word | <kbd>Ctrl</kbd>+<kbd>F</kbd>, type, then <kbd>Enter</kbd> / <kbd>Shift</kbd>+<kbd>Enter</kbd> for next / previous, <kbd>Esc</kbd> to close |
| Light / dark theme | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> (cycles: follow Windows → light → dark) |
| Bigger / smaller text | <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd>, reset with <kbd>Ctrl</kbd>+<kbd>0</kbd> (or <kbd>Ctrl</kbd>+mouse wheel) |
| Zoom into a diagram | Click the diagram or its **Expand** button; scroll to zoom, drag to move, <kbd>Esc</kbd> to close |
| Copy code | Hover over a code block and click **Copy** |
| Copy an equation as LaTeX | Select the equation and press <kbd>Ctrl</kbd>+<kbd>C</kbd>, then paste into a `.tex` file |
| Print | <kbd>Ctrl</kbd>+<kbd>P</kbd> |
| Save as PDF | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> (or the PDF button) |
| Edit the file | <kbd>Ctrl</kbd>+<kbd>E</kbd> (see section 9) |
| Switch / close tabs | <kbd>Ctrl</kbd>+<kbd>Tab</kbd> / <kbd>Ctrl</kbd>+<kbd>W</kbd> |
| See every feature | <kbd>F1</kbd> opens the built-in sample document |

## 6. Mathematics

Write LaTeX between dollar signs. Inline: `$f(x)=\tfrac12 x^\top A x - b^\top x$` gives
$f(x)=\tfrac12 x^\top A x - b^\top x$. On its own line, between `$$`, it is displayed:

$$
x_{k+1} = x_k + \alpha_k d_k, \qquad d_k = -\nabla f(x_k) + \beta_k d_{k-1} \tag{1}
$$

`\( … \)` and `\[ … \]` also work, as do ```` ```math ```` blocks.

### Your own macros

Click the **Σ** button in the toolbar. It opens your macros file in Notepad. Add one definition per
line, for example:

```tex
\newcommand{\R}{\mathbb{R}}
\newcommand{\norm}[1]{\left\lVert #1 \right\rVert}
```

Save the file and press <kbd>F5</kbd> in HMarkdown. Then $\norm{x}_2$ and $x \in \R^n$ work in
every document. A few macros (`\R`, `\norm`, `\abs`, `\argmin`, `\T`) are already included.

## 7. Diagrams

Write a `mermaid` code block:

````markdown
```mermaid
flowchart LR
  A[Open file] --> B{Looks right?}
  B -- yes --> C[Done]
  B -- no --> D[Report the problem]
```
````

which shows as:

```mermaid
flowchart LR
  A[Open file] --> B{Looks right?}
  B -- yes --> C[Done]
  B -- no --> D[Report the problem]
```

Labels can hold mathematics, written as in the rest of the document:

```mermaid
flowchart LR
  A[Choose $x_0$] --> B{$\|g_k\| \le \varepsilon$?}
  B -- no --> C["Step: $x_{k+1} = x_k + \alpha_k d_k$"]
  C --> B
```

This works in flowcharts, sequence and state diagrams and mind maps, but not in other diagram
types. In a sequence diagram, do not use `;` outside the dollar signs, because Mermaid reads it as
the end of a line.

Files ending in `.mmd` open directly as a diagram.

## 8. Pictures, sharing and offline use

**A Markdown file does not contain its pictures.** It only stores the path to each one, for
example `![Results](figures/results.png)`. HMarkdown looks for that file starting from the folder
that holds your `.md` file.

Pictures stored there show normally. Here is one from this folder:

![HMarkdown showing mathematics](screenshot-math.png)

### Sending a document that has pictures

Send the pictures **with** the document, in the same folders:

```text
my-report/
├── report.md
└── figures/
    └── results.png
```

1. Right-click the folder → **Compress to ZIP file**, and send the zip.
2. The person who receives it right-clicks the zip → **Extract All…**, then opens the `.md` file
   from the extracted folder. Opening it from inside the zip usually leaves the pictures missing.

- Keep pictures in the same folder as the document, or in folders inside it. Paths such as
  `../figures/` or `C:\Users\...` are not reliable.
- If a picture cannot be shown, a yellow bar names it. Add the file, then press <kbd>F5</kbd>.
- If the reader only needs to **read** the document, send a PDF instead
  (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>): the pictures are inside it.
- Math macros that you added yourself stay on your computer. If a document uses them, send the
  definitions too.

### Pictures from the internet

They are blocked so HMarkdown never goes online by itself. A yellow bar offers
**Load remote images** for that one document. This one should be blocked:

![A remote picture](https://example.com/remote-picture.png)

## 9. Editing

Press <kbd>Ctrl</kbd>+<kbd>E</kbd> (or the pencil button). The source appears on the left and the
preview on the right; they scroll together, and you can drag the divider. Press
<kbd>Ctrl</kbd>+<kbd>E</kbd> again to go back to reading.

- **Save** with <kbd>Ctrl</kbd>+<kbd>S</kbd>. A blue dot on the tab means there are unsaved changes.
- **New document:** <kbd>Ctrl</kbd>+<kbd>N</kbd>. **Save a copy:** <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>.
- **Toolbar:** bold, italic, heading, link, code, inline math, display equation, table, diagram.
- **Find and replace:** <kbd>Ctrl</kbd>+<kbd>F</kbd> while typing in the editor.
- If another program changes the file while you have unsaved changes, a yellow bar asks whether to
  load its version or keep yours. After loading, <kbd>Ctrl</kbd>+<kbd>Z</kbd> in the editor brings
  your text back.

## 10. Checklist: test the app

Work through this list after installing. Note anything that does not behave as described.

- [ ] The installer runs (after **More info → Run anyway**) and HMarkdown is in the Start menu
- [ ] This guide opens; the equations, the diagram and the screenshot picture appear
- [ ] Equation (1) shows its number on the right
- [ ] The remote picture in section 8 is blocked, with a yellow bar offering **Load remote images**
- [ ] <kbd>Ctrl</kbd>+<kbd>F</kbd> finds the word `diagram` and counts the matches
- [ ] Clicking the diagram (or **Expand**) opens it full screen; zoom and drag work
- [ ] <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> switches to dark and back
- [ ] **Auto-reload:** open this file in Notepad as well, change a sentence, save; HMarkdown updates by itself
- [ ] **Edit:** <kbd>Ctrl</kbd>+<kbd>E</kbd> on a copy of a file; type, and the preview follows; scroll either side and the other keeps pace
- [ ] **Save:** <kbd>Ctrl</kbd>+<kbd>S</kbd>, then open the file in Notepad and check the change is there
- [ ] **Unsaved changes:** type something and close the window; you are asked to save
- [ ] **Two editors:** with unsaved text in HMarkdown, change the file in Notepad and save; a yellow bar asks which version to keep
- [ ] **New document:** <kbd>Ctrl</kbd>+<kbd>N</kbd>, type, <kbd>Ctrl</kbd>+<kbd>S</kbd>, choose a name
- [ ] **Second file:** double-click another `.md` file while HMarkdown is open; it opens as a new tab
- [ ] **Print:** <kbd>Ctrl</kbd>+<kbd>P</kbd> shows a light, A4 preview with only the page number at the bottom, and no date or title at the top
- [ ] **Missing picture:** open `docs/examples/missing-picture.md`; a yellow bar names the picture that cannot be shown
- [ ] **Save as PDF:** <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>, choose a name, then open the PDF
- [ ] **Macros:** in `docs/examples/links-and-macros.md`, add the `\argmid` macro it describes with the Σ button, save, press <kbd>F5</kbd>; the red formula becomes correct
- [ ] **Links:** open `docs/examples/links-and-macros.md`; the links to other files open new tabs, the section link scrolls, and the web link opens your browser

## 11. If something goes wrong

| Problem | What to do |
|--|--|
| "Windows protected your PC" | Normal for an unsigned installer: **More info → Run anyway** |
| The window stays blank | HMarkdown needs Microsoft Edge WebView2 (built into Windows 11). On Windows 10, run the installer again while online; it installs WebView2 automatically |
| Double-clicking `.md` opens another program | Repeat step 4 (**Open with → Choose another app → HMarkdown → Always**) |
| A picture is missing, or a bar says it could not be shown | The picture file did not come with the document, or is in a different folder. See section 8 |
| An equation shows red text | That is a LaTeX error in the file; hover over it to see the message |
| "Math macros file: line …" message | A line in your macros file has a mistake; fix it, save, press <kbd>F5</kbd> |
| Save as PDF reports an error | Please note the exact message. Meanwhile use <kbd>Ctrl</kbd>+<kbd>P</kbd> and choose **Save as PDF** as the printer |

**Uninstall:** Windows **Settings → Apps → Installed apps → HMarkdown → Uninstall**.
Your macros file stays in `%APPDATA%\com.hameefy.hmarkdown\`; delete that folder too if you want
everything gone.

## 12. Reporting a problem

Write down:

1. What you did (for example, "pressed Ctrl+Shift+E on QUICKSTART.md"),
2. What you expected,
3. What happened instead, with a screenshot (<kbd>Win</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>) and any error text.
