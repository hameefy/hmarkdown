# Changelog

## 0.2.0 (December 2026)

HMarkdown is now an editor as well as a viewer. Files still open in preview only.

- **Split view** (<kbd>Ctrl</kbd>+<kbd>E</kbd>): the Markdown source on the left and the preview on the
  right, scrolling together, with a divider you can drag. The preview updates as you type.
- **New, Save, Save as** (<kbd>Ctrl</kbd>+<kbd>N</kbd>, <kbd>Ctrl</kbd>+<kbd>S</kbd>,
  <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>). A file keeps its encoding and line endings.
- **Your work is protected.** Closing a tab or the window with unsaved changes asks first. If another
  program changes a file you are editing, you choose which version to keep.
- **Formatting toolbar and shortcuts:** bold, italic, heading, link, code, inline math, display
  equation, table and Mermaid flowchart.
- **Find and replace** in the editor (<kbd>Ctrl</kbd>+<kbd>F</kbd>).
- Mathematics is coloured as mathematics in the source.
- **Mathematics inside diagrams.** Write `$…$` or `$$…$$` in the labels of flowcharts, sequence
  and state diagrams and mind maps. Your math macros work there too.
- A remote picture that cannot be loaded is now reported, and the sample document uses a real one.
- **Page footer** in print and PDF now shows only the page number, not the file name.
- **Safer links.** Clicking a link to a local file opens only documents, pictures, text, data, sound
  and video. Programs, scripts and all other types are never run; they are shown in their folder.
  Links and pictures that point to another computer on the network are not opened. Diagrams can no
  longer load pictures from the internet.

To update, run the new installer over the old version. Your math macros are kept.

## 0.1.1 (December 2026)

- **Missing pictures are now reported.** A yellow bar names each picture that cannot be shown and
  says what to do.
- **Cleaner printing.** The print dialog no longer adds its own date and title at the top of the
  page; only the HMarkdown footer (file name and page numbers) is printed.
- **Toolbar.** Removed a tiny stray scrollbar next to the buttons.
- **User guide.** New notes on requirements and on sharing documents that contain pictures.

To update, run the new installer over the old version. Your math macros are kept.

## 0.1.0 (3 December 2026)

First release: GitHub-style viewer with mathematics, Mermaid diagrams, highlighted code, find,
tabs, auto-reload, printing and PDF export, working fully offline.
