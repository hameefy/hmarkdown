<p align="center"><img src="public/logo.svg" width="128" alt="HMarkdown logo"></p>

# HMarkdown

A simple, fully offline Markdown viewer and editor for Windows. It shows `.md` files the way
GitHub does, with mathematics, diagrams and highlighted code, and it never connects
to the internet.

<p align="center">
  <img src="docs/screenshot-math.png" width="49%" alt="Mathematics in HMarkdown">
  <img src="docs/screenshot-dark.png" width="49%" alt="Mermaid diagrams in the dark theme">
</p>

Inspired by [SimpleMarkdownViewer](https://github.com/KrunchMuffin/SimpleMarkdownViewer) (MIT).
HMarkdown is a separate implementation built with Tauri 2.

New here? Read the **[Quick Start Guide](docs/QUICKSTART.md)**, and open it in HMarkdown as your first test.

## Editing

Files open in preview. Press <kbd>Ctrl</kbd>+<kbd>E</kbd> (or the pencil button) for the split view.

- Source and preview scroll together, and the preview updates as you type
- **New** (<kbd>Ctrl</kbd>+<kbd>N</kbd>), **Save** (<kbd>Ctrl</kbd>+<kbd>S</kbd>), **Save as**
  (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>); encoding (UTF-8, UTF-16) and line endings are kept
- A blue dot marks unsaved changes, and closing asks before anything is lost
- If another program changes a file you are editing, you choose which version to keep
- Toolbar and shortcuts:

| Keys | Action | Keys | Action |
|--|--|--|--|
| <kbd>Ctrl</kbd>+<kbd>B</kbd> | Bold | <kbd>Ctrl</kbd>+<kbd>I</kbd> | Italic |
| <kbd>Ctrl</kbd>+<kbd>1</kbd> … <kbd>6</kbd> | Heading level | <kbd>Ctrl</kbd>+<kbd>K</kbd> | Link |
| <kbd>Ctrl</kbd>+<kbd>M</kbd> | Inline math | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd> | Display equation |
| <kbd>Ctrl</kbd>+<kbd>F</kbd> or <kbd>Ctrl</kbd>+<kbd>H</kbd> | Find and replace | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Y</kbd> | Undo / redo |

## Features

- GitHub-style rendering, light and dark (follows the Windows setting; <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> to switch)
- Mathematics with KaTeX: `$…$`, `$$…$$`, `\(…\)`, `\[…\]` and ```` ```math ```` blocks, `\tag{}` numbering,
  your own macros (`\R`, `\norm{x}`, `\argmin`, …), and copying an equation copies its LaTeX
- Mermaid diagrams (flowcharts, sequence, class, state, Gantt, …); click a diagram (or its **Expand**
  button) to open it full screen with zoom and pan.
  `.mmd` files open as diagrams
- Highlighted code (Python, MATLAB, LaTeX, Julia, PowerShell, Bash, C/C++, R, JSON, YAML, …) with a Copy button
- Find in page (<kbd>Ctrl</kbd>+<kbd>F</kbd>), with match count, case option, and matches inside collapsed sections
- Print (<kbd>Ctrl</kbd>+<kbd>P</kbd>) and one-click PDF export (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>): A4, light theme,
  file name and page numbers in the footer, code, equations and diagrams kept whole
- Tabs; files open in the running window
- Auto-reload: when another program (an editor, Claude Code, a script) changes an open file,
  the view updates and keeps your place
- YAML front matter (the `---` block at the top of a file) is shown as a small table
- File association for `.md`, `.markdown`, `.mdown`, `.mkd` and `.mmd`
- GitHub alerts (`> [!NOTE]`), task lists, footnotes, tables, `<details>`, `<sub>`, `<sup>`, `<kbd>`

## Privacy

HMarkdown is fully offline. Every script, style and font is inside the app. The window's
Content Security Policy blocks network access, and there is no update checker and no
telemetry. Remote images in a document (`https://…`) are blocked until you click
**Load remote images** for that document. Scripts inside Markdown files never run.

A link to a file on your computer opens documents, pictures, text, data, sound and video only.
Anything else, such as a program or script, is never run; it is shown in its folder. Links and
pictures that point to another computer on the network are not opened.

## What you need

Windows 10 or 11 (64-bit) with the Microsoft Edge WebView2 runtime, which Windows 11 includes.
The installer downloads it if it is missing; the portable zip does not. No other software is needed.

## Sharing documents with pictures

A Markdown file stores only the *path* to each picture. When you send a document, send its picture
files too, in the same folders (a zip of the whole folder is easiest), or send a PDF instead
(<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>). See the
[Quick Start Guide](docs/QUICKSTART.md#8-pictures-sharing-and-offline-use).

## Installing

1. Download `HMarkdown_x.y.z_x64-setup.exe` from the
   [Releases page](https://github.com/hameefy/hmarkdown/releases) (or from the latest
   *Build HMarkdown for Windows* run under **Actions → Artifacts**).
2. Run it. No administrator rights are needed; it installs for your user only.
   The installer is not code-signed yet, so Windows SmartScreen may show
   *"Windows protected your PC"*: click **More info → Run anyway**.
3. To make HMarkdown the default for Markdown files: right-click any `.md` file →
   **Open with → Choose another app → HMarkdown**, tick **Always**. Windows asks you to
   confirm this once per file type; apps are not allowed to set themselves as default.

There is also a portable zip containing only `HMarkdown.exe` (Windows 10/11 with the
WebView2 runtime, which Windows 11 always has).

## Keyboard shortcuts

| Keys | Action | Keys | Action |
|--|--|--|--|
| <kbd>Ctrl</kbd>+<kbd>O</kbd> | Open files | <kbd>Ctrl</kbd>+<kbd>W</kbd> | Close tab |
| <kbd>Ctrl</kbd>+<kbd>F</kbd> | Find | <kbd>F3</kbd> / <kbd>Shift</kbd>+<kbd>F3</kbd> | Next / previous match |
| <kbd>Ctrl</kbd>+<kbd>P</kbd> | Print | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> | Export PDF |
| <kbd>Ctrl</kbd>+<kbd>Tab</kbd> | Next tab | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> | Theme |
| <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd> | Text size | <kbd>F5</kbd> | Reload file and macros |
| <kbd>Ctrl</kbd>+<kbd>E</kbd> | Editor on / off | <kbd>Ctrl</kbd>+<kbd>N</kbd> | New document |
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | Save | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Save as |
| <kbd>F1</kbd> | Sample document | | |

## Math macros

Click the **Σ** button to open your macros file
(`%APPDATA%\com.hameefy.hmarkdown\macros.tex`). Write one definition per line, e.g.

```tex
\newcommand{\R}{\mathbb{R}}
\newcommand{\norm}[1]{\left\lVert #1 \right\rVert}
\newcommand{\argmin}{\operatorname*{arg\,min}}
```

Save the file and press <kbd>F5</kbd> in HMarkdown.

## Building from source

Requirements: Node.js 22+, Rust (stable, via [rustup](https://rustup.rs)), and on Windows the
"Desktop development with C++" workload of Visual Studio Build Tools.

```powershell
npm ci
npm test                   # front-end unit tests (cargo test in src-tauri for the rest)
npm run tauri dev          # run with live reload while developing
npm run tauri build        # installer in src-tauri\target\release\bundle\nsis\
```

Pushing to GitHub builds the installer automatically (`.github/workflows/build-windows.yml`);
pushing a tag such as `v0.1.0` also publishes a release.

The front end alone can be tried in a browser with `npm run dev`, then
<http://127.0.0.1:1420/?sample>.

### Project layout

```
src/                 front end (TypeScript)
  main.ts            tabs, saving, toolbar, keyboard, theme, printing, links, images
  editor/            CodeMirror editor, formatting, math colouring, split view and scroll sync
  dialog.ts          questions about unsaved changes
  renderer.ts        markdown-it + KaTeX + sanitising (DOMPurify)
  mermaidView.ts     diagrams and the zoom/pan viewer
  find.ts            find bar (CSS Custom Highlight API)
  frontmatter.ts     YAML front matter table
  platform.ts        calls into the Rust back end (with browser fallbacks)
  styles/            window chrome and print stylesheet
src-tauri/           back end (Rust)
  src/lib.rs         commands, single instance, navigation guard
  src/watch.rs       auto-reload file watcher
  src/files.rs       reading and safe saving (encoding, line endings, atomic replace)
  src/pdf.rs         PDF export via WebView2 PrintToPdf
  tauri.conf.json    window, CSP, installer and file associations
design/              icon source: make_icon.py turns the hand-drawn "hmd" into the 3D icon
tests/               front-end unit tests (Vitest)
docs/                quick start guide, examples and screenshots
```

## Roadmap

- **0.3 — Extras:** folder sidebar, export to HTML, export diagrams as SVG/PNG, recent files

## Credits

Built with [Tauri](https://tauri.app), [CodeMirror](https://codemirror.net), [markdown-it](https://github.com/markdown-it/markdown-it),
[KaTeX](https://katex.org), [Mermaid](https://mermaid.js.org), [highlight.js](https://highlightjs.org),
[DOMPurify](https://github.com/cure53/DOMPurify), [github-markdown-css](https://github.com/sindresorhus/github-markdown-css)
and [@mdit plugins](https://mdit-plugins.github.io).
The icon is drawn from Hassan Mohammad's hand-written "hmd" sketch; its math symbols are
Latin Modern Math glyphs (GUST Font Licence).

## Licence

MIT © 2026 Hassan Mohammad
